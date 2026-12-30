import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Icon } from '../components/Icons';
import { Waveform } from '../components/Waveform';
import { blobToMono16k, describeAudioError } from '../lib/audio';
import { applyStyle, sanitizeTranscript } from '../lib/cleanup';
import type { CleanupMode } from '../lib/cleanup';
import { DEFAULT_MODEL, MODELS, isModelId } from '../lib/models';
import type { ModelId } from '../lib/models';
import { WhisperClient } from '../lib/transcribeClient';

type UiPhase = Exclude<OverlayPhase, 'settings'>;
type SettingsSection = 'main' | 'history';

interface OverlayPrefs {
  modelId: ModelId;
  style: CleanupMode;
}

const PREFS_KEY = 'localflow.prefs.v1';
const MIC_KEY = 'openwisper.micAllowed.v1';
const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

function isCleanupMode(value: unknown): value is CleanupMode {
  return value === 'raw' || value === 'clean' || value === 'email' || value === 'bullets';
}

function readPrefs(): OverlayPrefs {
  try {
    const stored = window.localStorage.getItem(PREFS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as { modelId?: unknown; style?: unknown };
      return {
        modelId: isModelId(parsed.modelId) ? parsed.modelId : DEFAULT_MODEL,
        style: isCleanupMode(parsed.style) ? parsed.style : 'clean',
      };
    }
  } catch {
    // Local storage is optional; defaults still work.
  }
  return { modelId: DEFAULT_MODEL, style: 'clean' };
}

function micAllowed(): boolean {
  try {
    return window.localStorage.getItem(MIC_KEY) === '1';
  } catch {
    return false;
  }
}

function setMicAllowed(allowed: boolean): void {
  try {
    if (allowed) window.localStorage.setItem(MIC_KEY, '1');
    else window.localStorage.removeItem(MIC_KEY);
  } catch {
    // Local storage is optional.
  }
}

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
}

function micErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Microphone access is blocked. Allow OpenWisper to use the microphone in your system settings, then try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No microphone was found. Connect one and try again.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The microphone is busy in another app. Close that app and try again.';
    default:
      return 'The microphone could not start. Check your system microphone settings and try again.';
  }
}

function formatTimer(ms: number): { main: string; tenths: string } {
  const totalTenths = Math.max(0, Math.floor(ms / 100));
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  return {
    main: `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`,
    tenths: `.${tenths}`,
  };
}

export function Overlay() {
  const api = typeof window !== 'undefined' ? window.localflowDesktop : undefined;
  if (!api) return <OverlayFallback />;
  return <DesktopOverlay api={api} />;
}

function OverlayFallback() {
  return (
    <div className="overlay-root root-bubble">
      <div className="fallback-card glass">
        <strong>OpenWisper</strong>
        <p>The floating bubble runs in the desktop app.</p>
      </div>
    </div>
  );
}

function DesktopOverlay({ api }: { api: OpenWisperDesktopApi }) {
  const [phase, setPhase] = useState<UiPhase>('idle');
  const phaseRef = useRef<UiPhase>('idle');
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [busyText, setBusyText] = useState('Transcribing…');
  const [reviewText, setReviewText] = useState('');
  const [errorState, setErrorState] = useState({ title: '', message: '' });
  const [fallback, setFallback] = useState<{ text: string; message: string } | null>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedReview, setCopiedReview] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timerIdRef = useRef<number | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const recStartRef = useRef(0);
  const runIdRef = useRef(0);
  const clientRef = useRef<WhisperClient | null>(null);
  const commandHandlerRef = useRef<(command: string) => void>(() => undefined);
  const reviewHistoryIdRef = useRef<string | null>(null);
  const reviewOriginalRef = useRef('');

  const time = formatTimer(elapsedMs);
  const bubbleSize = settings?.bubbleSize ?? 52;
  const bubbleOpacity = settings?.bubbleOpacity ?? 0.92;
  const sentPhase: OverlayPhase = settingsSection ? 'settings' : phase;
  const view: 'bubble' | 'bar' | 'review' | 'settings' = settingsSection
    ? 'settings'
    : phase === 'idle'
      ? 'bubble'
      : phase === 'review' || phase === 'fallback' || phase === 'error'
        ? 'review'
        : 'bar';

  function getPhase(): UiPhase {
    return phaseRef.current;
  }

  function setUiPhase(next: UiPhase): void {
    phaseRef.current = next;
    setPhase(next);
  }

  function clearSuccessTimer(): void {
    if (successTimerRef.current !== null) {
      window.clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
  }

  function clearCopyTimer(): void {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  function stopTimer(): void {
    if (timerIdRef.current !== null) {
      window.clearInterval(timerIdRef.current);
      timerIdRef.current = null;
    }
  }

  function getClient(): WhisperClient {
    if (!clientRef.current) clientRef.current = new WhisperClient();
    return clientRef.current;
  }

  function closeAudioGraph(): void {
    const context = audioCtxRef.current;
    audioCtxRef.current = null;
    analyserRef.current = null;
    if (context) void context.close().catch(() => undefined);
  }

  function releaseStream(): void {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    closeAudioGraph();
  }

  function detachRecorder(): void {
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
  }

  function abortRecorder(): void {
    stopTimer();
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // The recorder may already be closed.
      }
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
    releaseStream();
  }

  function clearReview(): void {
    setReviewText('');
    reviewHistoryIdRef.current = null;
    reviewOriginalRef.current = '';
    setFallback(null);
    setErrorState({ title: '', message: '' });
    setCopiedReview(false);
    setElapsedMs(0);
  }

  function showError(title: string, message: string): void {
    clearSuccessTimer();
    stopTimer();
    abortRecorder();
    setErrorState({ title, message });
    setFallback(null);
    setUiPhase('error');
  }

  async function refreshHistory(): Promise<void> {
    try {
      const list = await api.getHistory();
      setHistoryItems(Array.isArray(list) ? list : []);
    } catch {
      setHistoryItems([]);
    }
  }

  async function checkUpdates(): Promise<void> {
    setUpdateBusy(true);
    try {
      const info = await api.checkUpdate();
      setUpdateInfo(info);
    } catch {
      setUpdateInfo({ ok: false, current: '', error: 'Could not check for updates.' });
    } finally {
      setUpdateBusy(false);
    }
  }

  // Subscribe to commands and settings from the Electron main process.
  useEffect(() => {
    let active = true;
    const offCommand = api.onCommand((command) => commandHandlerRef.current(command));
    const offSettings = api.onSettings((next) => {
      if (next) setSettings(next);
    });

    api
      .getSettings()
      .then((next) => {
        if (active && next) setSettings(next);
      })
      .catch(() => undefined);
    api.ready();

    return () => {
      active = false;
      offCommand?.();
      offSettings?.();
    };
  }, [api]);

  // Tell the main process which shape the overlay window needs.
  useEffect(() => {
    api.phase({ phase: sentPhase, view });
  }, [api, sentPhase, view]);

  // Release the microphone and worker when the overlay is torn down.
  useEffect(() => {
    return () => {
      clearSuccessTimer();
      clearCopyTimer();
      stopTimer();
      runIdRef.current += 1;
      abortRecorder();
      clientRef.current?.dispose();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startRecording(): Promise<void> {
    if (!['idle', 'permission', 'requesting', 'review', 'fallback', 'error'].includes(getPhase())) {
      return;
    }

    clearSuccessTimer();
    runIdRef.current += 1;
    const runId = runIdRef.current;
    clearReview();
    setBusyText('Transcribing…');
    setUiPhase('requesting');

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showError('Microphone unavailable', 'This system cannot record from a microphone here.');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch (micError) {
      console.error('[OpenWisper overlay] microphone access failed:', micError);
      const name = micError instanceof DOMException ? micError.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') setMicAllowed(false);
      if (runId === runIdRef.current && getPhase() === 'requesting') {
        showError('Microphone access failed', micErrorMessage(micError));
      }
      return;
    }

    // The user may have cancelled while the permission request was open.
    if (runId !== runIdRef.current || getPhase() !== 'requesting') {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;
    setMicAllowed(true);

    try {
      const legacyWindow = window as unknown as { webkitAudioContext?: typeof AudioContext };
      const AudioCtor = window.AudioContext ?? legacyWindow.webkitAudioContext;
      if (AudioCtor) {
        const context = new AudioCtor();
        audioCtxRef.current = context;
        if (context.state === 'suspended') {
          try {
            await context.resume();
          } catch {
            // The waveform will stay quiet, but recording can still work.
          }
        }
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.8;
        source.connect(analyser);
        analyserRef.current = analyser;
      }

      const mimeType = pickMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        if (runId !== runIdRef.current) return;
        showError('Recording failed', 'The microphone stopped unexpectedly. Please try again.');
      };
      recorder.onstop = () => {
        void handleRecorderStop(runId);
      };

      recorder.start(250);
      recStartRef.current = performance.now();
      setElapsedMs(0);
      if (timerIdRef.current !== null) window.clearInterval(timerIdRef.current);
      timerIdRef.current = window.setInterval(() => {
        setElapsedMs(performance.now() - recStartRef.current);
      }, 100);
      setUiPhase('listening');
    } catch (setupError) {
      console.error('[OpenWisper overlay] recorder setup failed:', setupError);
      abortRecorder();
      showError('Recording failed', 'The microphone could not start recording. Please try again.');
    }
  }

  function beginFlow(): void {
    if (settingsSection) return;
    if (getPhase() !== 'idle') return;
    if (!micAllowed()) {
      setUiPhase('permission');
      return;
    }
    void startRecording();
  }

  async function allowMicrophone(): Promise<void> {
    if (getPhase() !== 'permission') return;
    setUiPhase('requesting');
    try {
      const result = await api.requestMicPermission();
      if (result && result.ok === false) {
        showError(
          'Microphone permission needed',
          'Allow microphone access for OpenWisper in your system settings, then try again.',
        );
        return;
      }
    } catch {
      // Non-macOS systems ask through the capture request itself.
    }
    setMicAllowed(true);
    await startRecording();
  }

  function stopRecording(): void {
    if (getPhase() !== 'listening') return;
    const recorder = mediaRecorderRef.current;
    stopTimer();
    setBusyText('Transcribing…');
    setUiPhase('processing');

    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch (stopError) {
        console.error('[OpenWisper overlay] could not stop recorder:', stopError);
        abortRecorder();
        showError('Recording failed', 'The recording could not be finished. Please try again.');
      }
    } else {
      abortRecorder();
      showError('Recording failed', 'The recording ended before audio was captured. Please try again.');
    }
  }

  function decline(): void {
    clearSuccessTimer();
    runIdRef.current += 1;
    abortRecorder();
    releaseStream();
    clearReview();
    void api.dismiss();
    setUiPhase('idle');
  }

  function cancelFlow(): void {
    const current = getPhase();
    if (current === 'listening' || current === 'requesting' || current === 'permission' || current === 'processing') {
      runIdRef.current += 1;
      if (current === 'processing') {
        clientRef.current?.dispose();
        clientRef.current = null;
      }
      abortRecorder();
      releaseStream();
      clearReview();
      void api.dismiss();
      setUiPhase('idle');
      return;
    }
    if (current === 'review' || current === 'fallback' || current === 'error') decline();
  }

  async function handleRecorderStop(runId: number): Promise<void> {
    const recorder = mediaRecorderRef.current;
    const chunks = chunksRef.current.slice();
    const mimeType = recorder?.mimeType || chunks[0]?.type || 'audio/webm';

    detachRecorder();
    stopTimer();
    releaseStream();

    if (runId !== runIdRef.current || getPhase() !== 'processing') return;

    const blob = new Blob(chunks, { type: mimeType });
    if (!blob.size) {
      showError('No audio captured', 'Click the bubble, speak, then press Stop.');
      return;
    }

    try {
      const decoded = await blobToMono16k(blob);
      if (runId !== runIdRef.current) return;
      if (decoded.durationSec < 0.35) {
        showError('That was too short', 'Click the bubble, say a sentence, then press Stop.');
        return;
      }
      await runTranscription(decoded.samples, runId);
    } catch (decodeError) {
      console.error('[OpenWisper overlay] recording decode failed:', decodeError);
      if (runId === runIdRef.current) showError('Audio not readable', describeAudioError(decodeError));
    }
  }

  async function runTranscription(samples: Float32Array, runId: number): Promise<void> {
    setBusyText('Transcribing…');
    const prefsAtStart = readPrefs();
    const model = MODELS[prefsAtStart.modelId];
    const client = getClient();

    try {
      const transcript = await client.transcribe(samples, model.repo, model.language, {
        onStage: (stage) => {
          if (runId !== runIdRef.current) return;
          if (stage === 'download') {
            setBusyText((previous) =>
              previous.startsWith('Downloading') ? previous : 'Getting the speech model…',
            );
          } else if (stage === 'load') {
            setBusyText('Loading the speech model…');
          } else {
            setBusyText('Transcribing…');
          }
        },
        onProgress: (progress) => {
          if (runId !== runIdRef.current) return;
          setBusyText(`Downloading the speech model… ${progress}%`);
        },
      });

      if (runId !== runIdRef.current) return;

      const cleaned = sanitizeTranscript(transcript);
      if (!cleaned) {
        showError('No speech found', 'Try again a little closer to the microphone.');
        return;
      }

      const style = readPrefs().style;
      const styled = applyStyle(cleaned, style) || cleaned;

      // Keep every dictation in the local clipboard history, even if it is declined.
      reviewOriginalRef.current = styled;
      reviewHistoryIdRef.current = null;
      try {
        if (typeof api.addHistory === 'function') {
          const item = await api.addHistory(styled);
          if (item && typeof item.id === 'string') reviewHistoryIdRef.current = item.id;
        }
      } catch {
        // History is best-effort; the review can continue without it.
      }
      if (runId !== runIdRef.current) return;

      setReviewText(styled);
      setBusyText('Transcribing…');
      setUiPhase('review');
    } catch (transcribeError) {
      console.error('[OpenWisper overlay] transcription failed:', transcribeError);
      if (runId !== runIdRef.current) return;
      showError(
        'Transcription failed',
        transcribeError instanceof Error ? transcribeError.message : 'Please try again.',
      );
    }
  }

  async function confirmInsert(): Promise<void> {
    if (getPhase() !== 'review') return;
    const text = reviewText;
    if (!text.trim()) return;

    setUiPhase('inserting');

    // If the user edited the text before confirming, save the final wording too.
    if (text !== reviewOriginalRef.current && reviewHistoryIdRef.current) {
      try {
        if (typeof api.updateHistory === 'function') {
          await api.updateHistory(reviewHistoryIdRef.current, text);
        }
      } catch {
        // The original transcript stays in the history.
      }
      if (getPhase() !== 'inserting') return;
    }

    let result: InsertTextResult;
    try {
      result = await api.insertText(text);
    } catch (insertError) {
      console.error('[OpenWisper overlay] insert request failed:', insertError);
      result = {
        ok: false,
        inserted: false,
        copied: true,
        message: 'The text could not be inserted. It is kept here so you can copy it.',
      };
    }

    if (getPhase() !== 'inserting') return;

    if (result.inserted) {
      setUiPhase('success');
      successTimerRef.current = window.setTimeout(() => {
        successTimerRef.current = null;
        if (getPhase() === 'success') {
          clearReview();
          setUiPhase('idle');
        }
      }, 1000);
    } else {
      setFallback({
        text,
        message: result.message || 'The text is copied. Paste it with your paste shortcut.',
      });
      setUiPhase('fallback');
    }
  }

  async function retryRecording(): Promise<void> {
    const current = getPhase();
    if (current !== 'review' && current !== 'fallback' && current !== 'error') return;
    clearReview();
    await startRecording();
  }

  async function copyCurrentText(text: string): Promise<void> {
    if (!text) return;
    try {
      const copied = await api.copyText(text);
      if (!copied) return;
      setCopiedReview(true);
      clearCopyTimer();
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedReview(false);
      }, 1400);
    } catch {
      // The text stays on screen.
    }
  }

  function finishFallback(): void {
    clearReview();
    void api.dismiss();
    setUiPhase('idle');
  }

  function closeError(): void {
    clearReview();
    void api.dismiss();
    setUiPhase('idle');
  }

  function openSettings(section: SettingsSection, runUpdate = false): void {
    const current = getPhase();
    if (current === 'requesting' || current === 'listening' || current === 'processing' || current === 'inserting') {
      return;
    }
    if (current !== 'idle') {
      clearSuccessTimer();
      runIdRef.current += 1;
      abortRecorder();
      clientRef.current?.dispose();
      clientRef.current = null;
      clearReview();
      setUiPhase('idle');
    }
    setSettingsSection(section);
    setUpdateInfo(null);
    void refreshHistory();
    if (runUpdate) void checkUpdates();
  }

  function closeSettings(): void {
    setSettingsSection(null);
    setUpdateInfo(null);
    setCopiedId(null);
  }

  function updateSetting(patch: { bubbleSize?: number; bubbleOpacity?: number; autoUpdate?: boolean }): void {
    setSettings((previous) => (previous ? { ...previous, ...patch } : previous));
    void api.setSettings(patch).then((next) => {
      if (next) setSettings(next);
    });
  }

  async function copyHistoryItem(item: HistoryItem): Promise<void> {
    try {
      const copied = await api.copyText(item.text);
      if (!copied) return;
      setCopiedId(item.id);
      clearCopyTimer();
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId(null);
      }, 1400);
    } catch {
      // The item stays in the list.
    }
  }

  async function clearHistory(): Promise<void> {
    try {
      const cleared = await api.clearHistory();
      if (cleared) setHistoryItems([]);
    } catch {
      // Keep the visible list.
    }
  }

  commandHandlerRef.current = (command) => {
    if (command === 'start') {
      if (settingsSection) closeSettings();
      beginFlow();
    } else if (command === 'stop') {
      stopRecording();
    } else if (command === 'cancel') {
      cancelFlow();
    } else if (command === 'settings') {
      openSettings('main');
    } else if (command === 'history') {
      openSettings('history');
    } else if (command === 'update') {
      openSettings('main', true);
    }
  };

  const shortcutLabel =
    settings?.shortcutLabel || (api.platform === 'darwin' ? '⌘ + Shift + Space' : 'Ctrl + Shift + Space');
  const shownUpdate: UpdateInfo | null =
    updateInfo ??
    (settings?.updateAvailable
      ? {
          ok: true,
          current: settings.version,
          latest: settings.latestVersion,
          updateAvailable: true,
          url: settings.updateUrl,
        }
      : null);

  if (view === 'bubble') {
    const style = {
      '--bubble-size': `${bubbleSize}px`,
      '--bubble-opacity': bubbleOpacity,
    } as CSSProperties;
    return (
      <div className="overlay-root root-bubble" style={style}>
        <button
          type="button"
          className="bubble"
          onClick={beginFlow}
          onContextMenu={(event) => {
            event.preventDefault();
            openSettings('main');
          }}
          aria-label="Start voice dictation"
          title={`Dictate (${shortcutLabel})`}
        >
          <Icon name="mic" size={Math.round(bubbleSize * 0.42)} />
        </button>
      </div>
    );
  }

  if (view === 'settings') {
    return (
      <div className="overlay-root root-sheet">
        <section className="sheet glass" role="dialog" aria-label="OpenWisper settings">
          {settingsSection === 'history' ? (
            <>
              <header className="sheet-head">
                <button type="button" className="text-btn" onClick={() => setSettingsSection('main')}>
                  Back
                </button>
                <span className="sheet-title">Clipboard</span>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => void clearHistory()}
                  disabled={historyItems.length === 0}
                >
                  Clear
                </button>
              </header>
              <div className="history-list">
                {historyItems.length === 0 ? (
                  <p className="empty">No texts yet.</p>
                ) : (
                  historyItems.map((item) => (
                    <div className="history-item" key={item.id}>
                      <p>{item.text}</p>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => void copyHistoryItem(item)}
                        aria-label="Copy text"
                        title="Copy"
                      >
                        <Icon name={copiedId === item.id ? 'check' : 'copy'} size={14} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <>
              <header className="sheet-head">
                <span className="sheet-title">OpenWisper</span>
                <button type="button" className="icon-btn" onClick={closeSettings} aria-label="Close settings">
                  <Icon name="x" size={15} />
                </button>
              </header>

              <label className="setting">
                <span className="setting-row">
                  <span>Size</span>
                  <span className="setting-value">{bubbleSize} px</span>
                </span>
                <input
                  type="range"
                  min={44}
                  max={72}
                  step={2}
                  value={bubbleSize}
                  onChange={(event) => updateSetting({ bubbleSize: Number(event.target.value) })}
                  aria-label="Bubble size"
                />
              </label>

              <label className="setting">
                <span className="setting-row">
                  <span>Opacity</span>
                  <span className="setting-value">{Math.round(bubbleOpacity * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={40}
                  max={100}
                  step={1}
                  value={Math.round(bubbleOpacity * 100)}
                  onChange={(event) => updateSetting({ bubbleOpacity: Number(event.target.value) / 100 })}
                  aria-label="Bubble opacity"
                />
              </label>

              <label className="setting toggle-row">
                <span>Auto-update</span>
                <input
                  type="checkbox"
                  checked={settings?.autoUpdate ?? true}
                  onChange={(event) => updateSetting({ autoUpdate: event.target.checked })}
                  aria-label="Auto-update"
                />
              </label>

              <div className="sheet-actions">
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    setSettingsSection('history');
                    void refreshHistory();
                  }}
                >
                  <Icon name="copy" size={14} />
                  Clipboard{historyItems.length ? ` (${historyItems.length})` : ''}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => void checkUpdates()}
                  disabled={updateBusy}
                >
                  <Icon name="download" size={14} />
                  {updateBusy ? 'Checking…' : 'Update'}
                </button>
              </div>

              {shownUpdate && (
                <p className={`sheet-note${shownUpdate.ok ? '' : ' is-error'}`}>
                  {shownUpdate.ok
                    ? shownUpdate.updateAvailable
                      ? `Version ${shownUpdate.latest} is available. `
                      : `Up to date (v${shownUpdate.current}).`
                    : shownUpdate.error}
                  {shownUpdate.ok && shownUpdate.updateAvailable && (
                    <button
                      type="button"
                      className="text-btn inline"
                      onClick={() => void api.openUpdate(shownUpdate.url || '')}
                    >
                      Download
                    </button>
                  )}
                </p>
              )}
            </>
          )}
        </section>
      </div>
    );
  }

  if (view === 'review') {
    return (
      <div className="overlay-root root-review">
        <section className={`review glass phase-${phase}`} role="dialog" aria-label="Transcription review">
          {phase === 'review' && (
            <>
              <textarea
                className="review-text"
                value={reviewText}
                onChange={(event) => setReviewText(event.target.value)}
                rows={3}
                autoFocus
                spellCheck
                aria-label="Transcription"
              />
              <div className="review-actions">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => void copyCurrentText(reviewText)}
                  aria-label="Copy transcription"
                  title="Copy"
                >
                  <Icon name={copiedReview ? 'check' : 'copy'} size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => void retryRecording()}
                  aria-label="Record again"
                  title="Record again"
                >
                  <Icon name="mic" size={15} />
                </button>
                <span className="spacer" />
                <button type="button" className="btn ghost" onClick={decline}>
                  Decline
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void confirmInsert()}
                  disabled={!reviewText.trim()}
                >
                  Confirm
                </button>
              </div>
            </>
          )}

          {phase === 'fallback' && fallback && (
            <>
              <p className="review-note">{fallback.message}</p>
              <div className="fallback-text">{fallback.text}</div>
              <div className="review-actions">
                <span className="spacer" />
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => void copyCurrentText(fallback.text)}
                >
                  <Icon name={copiedReview ? 'check' : 'copy'} size={14} />
                  Copy
                </button>
                <button type="button" className="btn primary" onClick={finishFallback}>
                  Done
                </button>
              </div>
            </>
          )}

          {phase === 'error' && (
            <>
              <div className="review-error" role="alert">
                <Icon name="alert" size={16} />
                <div>
                  <strong>{errorState.title}</strong>
                  <p>{errorState.message}</p>
                </div>
              </div>
              <div className="review-actions">
                <span className="spacer" />
                <button type="button" className="btn ghost" onClick={closeError}>
                  Close
                </button>
                <button type="button" className="btn primary" onClick={() => void retryRecording()}>
                  Try again
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    );
  }

  const isListening = phase === 'listening';
  const isRequesting = phase === 'requesting';
  const isProcessing = phase === 'processing';
  const isInserting = phase === 'inserting';
  const isSuccess = phase === 'success';

  return (
    <div className="overlay-root root-bar">
      <section className={`bar glass phase-${phase}`} role="group" aria-label="Voice dictation">
        {phase === 'permission' && (
          <>
            <span className="bar-mic" aria-hidden="true">
              <Icon name="mic" size={17} />
            </span>
            <p className="bar-label">Use the microphone?</p>
            <button type="button" className="btn ghost" onClick={cancelFlow}>
              Cancel
            </button>
            <button type="button" className="btn primary" onClick={() => void allowMicrophone()}>
              Allow
            </button>
          </>
        )}

        {isRequesting && (
          <>
            <span className="bar-mic" aria-hidden="true">
              <Icon name="mic" size={17} />
            </span>
            <p className="bar-label">Starting microphone…</p>
            <button type="button" className="round-btn" onClick={cancelFlow} aria-label="Cancel">
              <Icon name="x" size={15} />
            </button>
          </>
        )}

        {isListening && (
          <>
            <span className="rec-dot" aria-hidden="true" />
            <div className="bar-wave">
              <Waveform phase="recording" analyserRef={analyserRef} />
            </div>
            <span
              className="bar-timer"
              aria-label={`Recording time ${time.main} ${time.tenths.slice(1)} seconds`}
            >
              {time.main}
              <small>{time.tenths}</small>
            </span>
            <button
              type="button"
              className="round-btn"
              onClick={cancelFlow}
              aria-label="Cancel recording"
              title="Cancel"
            >
              <Icon name="x" size={15} />
            </button>
            <button
              type="button"
              className="round-btn is-stop"
              onClick={stopRecording}
              aria-label="Stop recording"
              title="Stop"
            >
              <Icon name="stop" size={13} />
            </button>
          </>
        )}

        {isProcessing && (
          <>
            <span className="ov-spinner" aria-hidden="true" />
            <div className="bar-text">
              <strong>{busyText}</strong>
              <span>On device</span>
            </div>
            <button
              type="button"
              className="round-btn"
              onClick={cancelFlow}
              aria-label="Cancel transcription"
              title="Cancel"
            >
              <Icon name="x" size={15} />
            </button>
          </>
        )}

        {isInserting && (
          <>
            <span className="ov-spinner" aria-hidden="true" />
            <p className="bar-label">Inserting…</p>
          </>
        )}

        {isSuccess && (
          <>
            <span className="success-mark" aria-hidden="true">
              <Icon name="check" size={18} />
            </span>
            <p className="bar-label">Inserted</p>
          </>
        )}
      </section>
    </div>
  );
}
