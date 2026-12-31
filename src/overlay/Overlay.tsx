import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { Icon } from '../components/Icons';
import { Waveform } from '../components/Waveform';
import {
  hasNativeRecorder,
  prepareSpeechSamples,
  startNativePcmRecording,
  startPcmRecording,
} from '../lib/pcmRecorder';
import type { PcmRecording } from '../lib/pcmRecorder';
import { applyStyle, sanitizeTranscript } from '../lib/cleanup';
import type { CleanupMode } from '../lib/cleanup';
import { DEFAULT_MODEL, MODELS, isModelId } from '../lib/models';
import type { ModelId } from '../lib/models';
import { WhisperClient } from '../lib/transcribeClient';
import { cleanGroqKey, transcribeWithGroq } from '../lib/groq';
import { LANGUAGES, normalizeLanguage } from '../lib/languages';
import { readLocalWisprPrefs, shapeTranscript } from '../lib/wispr';

type UiPhase = Exclude<OverlayPhase, 'settings'>;
type SettingsSection = 'main' | 'history';

interface OverlayPrefs {
  modelId: ModelId;
  style: CleanupMode;
}

const PREFS_KEY = 'localflow.prefs.v1';
const MIC_KEY = 'openwisper.micAllowed.v1';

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

  const streamRef = useRef<MediaStream | null>(null);
  const pcmRef = useRef<PcmRecording | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const ignoreClickUntilRef = useRef(0);
  const dragRef = useRef<{ id: number; x: number; y: number; timer: number | null } | null>(null);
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
  const language = normalizeLanguage(settings?.language);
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

  function releaseStream(): void {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function abortRecorder(): void {
    stopTimer();
    const recording = pcmRef.current;
    pcmRef.current = null;
    analyserRef.current = null;
    if (recording) {
      try {
        recording.cancel();
      } catch {
        // The recorder may already be closed.
      }
    }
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

    if (hasNativeRecorder()) {
      const { recording, reason } = startNativePcmRecording();
      if (!recording) {
        if (reason === 'permission') {
          try {
            await api.requestMicPermission();
          } catch {
            // The system permission prompt may not be available.
          }
          showError(
            'Microphone permission needed',
            'Allow microphone access for OpenWisper in your system settings, then tap the bubble again.',
          );
        } else {
          showError(
            'Microphone unavailable',
            'The microphone could not start on this device. Check that no other app is using it and try again.',
          );
        }
        return;
      }
      if (runId !== runIdRef.current || getPhase() !== 'requesting') {
        recording.cancel();
        return;
      }
      setMicAllowed(true);
      pcmRef.current = recording;
      analyserRef.current = null;
      recStartRef.current = performance.now();
      setElapsedMs(0);
      if (timerIdRef.current !== null) window.clearInterval(timerIdRef.current);
      timerIdRef.current = window.setInterval(() => {
        setElapsedMs(performance.now() - recStartRef.current);
      }, 100);
      setUiPhase('listening');
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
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
      const recording = await startPcmRecording(stream);
      if (runId !== runIdRef.current || getPhase() !== 'requesting') {
        recording.cancel();
        streamRef.current = null;
        return;
      }
      pcmRef.current = recording;
      analyserRef.current = recording.analyser;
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
    stopTimer();
    setBusyText('Transcribing…');
    setUiPhase('processing');

    const recording = pcmRef.current;
    pcmRef.current = null;
    analyserRef.current = null;
    streamRef.current = null;
    if (!recording) {
      showError('Recording failed', 'The recording ended before audio was captured. Please try again.');
      return;
    }

    const runId = runIdRef.current;
    let samples: Float32Array;
    try {
      samples = recording.stop();
    } catch (stopError) {
      console.error('[OpenWisper overlay] could not finish recording:', stopError);
      showError('Recording failed', 'The recording could not be finished. Please try again.');
      return;
    }
    void handleCapturedSamples(samples, runId);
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

  async function handleCapturedSamples(samples: Float32Array, runId: number): Promise<void> {
    if (runId !== runIdRef.current || getPhase() !== 'processing') return;
    if (!samples.length) {
      showError('No audio captured', 'Click the bubble, speak, then press Stop.');
      return;
    }
    const prepared = prepareSpeechSamples(samples);
    if (prepared.silent) {
      showError(
        'No sound was recorded',
        'The microphone recorded only silence. Check that nothing blocks the microphone, then try again.',
      );
      return;
    }
    if (prepared.durationSec < 0.35) {
      showError('That was too short', 'Click the bubble, say a sentence, then press Stop.');
      return;
    }
    await runTranscription(prepared.samples, runId);
  }

  async function runTranscription(samples: Float32Array, runId: number): Promise<void> {
    const prefsAtStart = readPrefs();
    let cleaned = '';
    let lastError = '';

    const groqKey = cleanGroqKey(settings?.groqApiKey);
    const chosenLanguage = normalizeLanguage(settings?.language);
    const localWispr = readLocalWisprPrefs();
    const wispr = {
      mode: settings?.mode ?? localWispr.mode,
      targetLanguage: settings?.targetLanguage ?? localWispr.targetLanguage,
      hindiScript: settings?.hindiScript ?? localWispr.hindiScript,
      spellings: settings?.spellings ?? localWispr.spellings,
      speechModel: settings?.speechModel ?? localWispr.speechModel,
      textModel: settings?.textModel ?? localWispr.textModel,
    };

    if (groqKey) {
      setBusyText('Transcribing with Groq…');
      try {
        const transcript = await transcribeWithGroq(groqKey, samples, {
          language: chosenLanguage || undefined,
          model: wispr.speechModel,
          onStage: (stage) => {
            if (runId !== runIdRef.current) return;
            setBusyText(
              stage === 'fallback' ? 'Trying the other Groq speech model…' : 'Transcribing with Groq…',
            );
          },
        });
        if (runId !== runIdRef.current) return;
        cleaned = sanitizeTranscript(transcript);
        if (!cleaned) {
          showError('No speech found', 'Groq found no speech. Try again a little closer to the microphone.');
          return;
        }
      } catch (groqError) {
        if (runId !== runIdRef.current) return;
        console.error('[OpenWisper overlay] Groq transcription failed:', groqError);
        showError(
          'Groq transcription failed',
          groqError instanceof Error ? groqError.message : 'Please try again.',
        );
        return;
      }
    } else {
      setBusyText('Transcribing…');
      const client = getClient();
      // Quick is English only. Other languages use the small multilingual model.
      const order: ModelId[] =
        chosenLanguage && chosenLanguage !== 'en'
          ? ['global']
          : prefsAtStart.modelId === 'quick'
            ? ['quick', 'global']
            : ['global', 'quick'];

      // Try the chosen model first. If it returns nothing (or fails), try the other
      // small model once before reporting that no speech was found.
      for (let index = 0; index < order.length; index += 1) {
        if (runId !== runIdRef.current) return;
        const model = MODELS[order[index]];
        setBusyText(index === 0 ? 'Transcribing…' : 'Trying the other speech model…');
        try {
          const transcript = await client.transcribe(samples, model.repo, chosenLanguage || model.language, {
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
          cleaned = sanitizeTranscript(transcript);
          if (cleaned) break;
          lastError = '';
        } catch (transcribeError) {
          console.error('[OpenWisper overlay] transcription failed:', transcribeError);
          lastError =
            transcribeError instanceof Error ? transcribeError.message : 'Please try again.';
        }
      }

      if (runId !== runIdRef.current) return;

      if (!cleaned) {
        if (lastError) {
          showError('Transcription failed', lastError);
        } else {
          showError('No speech found', 'Try again a little closer to the microphone.');
        }
        return;
      }
    }

    const style = prefsAtStart.style;
    let styled: string;
    try {
      setBusyText('Finishing the text…');
      styled =
        (await shapeTranscript(cleaned, {
          mode: wispr.mode,
          targetLanguage: wispr.targetLanguage,
          hindiScript: wispr.hindiScript,
          spellings: wispr.spellings,
          groqKey,
          textModel: wispr.textModel,
          localStyle: style,
        })) || applyStyle(cleaned, style) || cleaned;
    } catch (shapeError) {
      if (runId !== runIdRef.current) return;
      showError(
        'Could not finish the text',
        shapeError instanceof Error ? shapeError.message : 'Please try again.',
      );
      return;
    }
    if (runId !== runIdRef.current) return;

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

    await deliverText(styled, runId);
  }

  // Send the text straight to the app or the clipboard. No review box opens.
  async function deliverText(text: string, runId: number): Promise<void> {
    if (api.platform === 'android') {
      try {
        const copied = await api.copyText(text);
        if (!copied) {
          showError('Copy failed', 'The text is kept in the clipboard history. Try again.');
          return;
        }
      } catch {
        showError('Copy failed', 'The text is kept in the clipboard history. Try again.');
        return;
      }
      if (runId !== runIdRef.current) return;
      setReviewText(text);
      setUiPhase('success');
      successTimerRef.current = window.setTimeout(() => {
        successTimerRef.current = null;
        if (getPhase() === 'success') {
          clearReview();
          setUiPhase('idle');
        }
      }, 900);
      return;
    }

    setUiPhase('inserting');
    let result: InsertTextResult;
    try {
      result = await api.insertText(text);
    } catch (insertError) {
      console.error('[OpenWisper overlay] insert request failed:', insertError);
      result = {
        ok: false,
        inserted: false,
        copied: true,
        message: 'The text could not be inserted. It is copied so you can paste it.',
      };
    }
    if (runId !== runIdRef.current || getPhase() !== 'inserting') return;

    if (result.inserted) {
      setReviewText(text);
      setUiPhase('success');
      successTimerRef.current = window.setTimeout(() => {
        successTimerRef.current = null;
        if (getPhase() === 'success') {
          clearReview();
          setUiPhase('idle');
        }
      }, 900);
    } else {
      setFallback({
        text,
        message: result.message || 'The text is copied. Paste it with your paste shortcut.',
      });
      setUiPhase('fallback');
    }
  }

  async function confirmInsert(): Promise<void> {
    if (getPhase() !== 'review') return;
    const text = reviewText;
    if (!text.trim()) return;

    if (api.platform === 'android') {
      // Android cannot type into other apps here. Copy the text and finish.
      if (text !== reviewOriginalRef.current && reviewHistoryIdRef.current) {
        try {
          if (typeof api.updateHistory === 'function') {
            await api.updateHistory(reviewHistoryIdRef.current, text);
          }
        } catch {
          // The original transcript stays in the history.
        }
      }
      try {
        const copied = await api.copyText(text);
        if (!copied) {
          showError('Copy failed', 'The text is kept here. Try Copy once more.');
          return;
        }
      } catch {
        showError('Copy failed', 'The text is kept here. Try Copy once more.');
        return;
      }
      setUiPhase('success');
      successTimerRef.current = window.setTimeout(() => {
        successTimerRef.current = null;
        if (getPhase() === 'success') {
          clearReview();
          setUiPhase('idle');
        }
      }, 900);
      return;
    }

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

  function updateSetting(patch: {
    bubbleSize?: number;
    bubbleOpacity?: number;
    autoUpdate?: boolean;
    language?: string;
  }): void {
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

  function clearLongPress(): void {
    const state = dragRef.current;
    if (state && state.timer !== null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }
  }

  function onBubblePointerDown(event: ReactPointerEvent<HTMLButtonElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.currentTarget;
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional.
    }
    clearLongPress();
    dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, timer: null };
    if (api.platform === 'android') {
      dragRef.current.timer = window.setTimeout(() => {
        const current = dragRef.current;
        if (!current) return;
        current.timer = null;
        ignoreClickUntilRef.current = Date.now() + 500;
        openSettings('main');
      }, 420);
    }
  }

  function onBubblePointerMove(event: ReactPointerEvent<HTMLButtonElement>): void {
    const state = dragRef.current;
    if (!state || state.id !== event.pointerId) return;
    if (!api.moveBubble) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (Math.hypot(dx, dy) < 6) return;
    if (state.timer !== null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }
    ignoreClickUntilRef.current = Date.now() + 500;
    api.moveBubble(dx, dy);
    state.x = event.clientX;
    state.y = event.clientY;
  }

  function onBubblePointerUp(event: ReactPointerEvent<HTMLButtonElement>): void {
    const state = dragRef.current;
    if (state && state.id === event.pointerId) clearLongPress();
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture was not set.
    }
    dragRef.current = null;
  }

  function onBubbleClick(): void {
    if (Date.now() < ignoreClickUntilRef.current) return;
    beginFlow();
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
    // Android sets the opacity on the bubble window itself. Other systems use CSS.
    const style = {
      '--bubble-size': `${bubbleSize}px`,
      '--bubble-opacity': api.platform === 'android' ? 1 : bubbleOpacity,
    } as CSSProperties;
    return (
      <div className="overlay-root root-bubble" style={style}>
        <button
          type="button"
          className={`bubble${api.moveBubble ? ' is-draggable' : ''}`}
          onClick={onBubbleClick}
          onPointerDown={onBubblePointerDown}
          onPointerMove={onBubblePointerMove}
          onPointerUp={onBubblePointerUp}
          onPointerCancel={onBubblePointerUp}
          onContextMenu={(event) => {
            event.preventDefault();
            openSettings('main');
          }}
          aria-label="Start voice dictation"
          title={
            api.platform === 'android'
              ? 'Tap to talk. Drag to move. Tap the gear for settings.'
              : `Dictate (${shortcutLabel})`
          }
        >
          <Icon name="mic" size={Math.round(bubbleSize * 0.42)} />
        </button>
        {api.platform === 'android' && api.moveBubble && (
          <button
            type="button"
            className="bubble-gear"
            onClick={(event) => {
              event.stopPropagation();
              openSettings('main');
            }}
            aria-label="Bubble settings"
            title="Settings"
          >
            <Icon name="settings" size={12} />
          </button>
        )}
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

              <label className="setting setting-select-row">
                <span>Language</span>
                <select
                  className="setting-select"
                  value={language}
                  onChange={(event) => updateSetting({ language: event.target.value })}
                  aria-label="Speech language"
                >
                  {LANGUAGES.map((item) => (
                    <option key={item.code || 'auto'} value={item.code}>
                      {item.label}
                    </option>
                  ))}
                </select>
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
                {(api.turnOff || api.quitApp) && (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      if (api.turnOff) api.turnOff();
                      else api.quitApp?.();
                    }}
                  >
                    <Icon name="power" size={14} />
                    Turn off
                  </button>
                )}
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
                  {api.platform === 'android' ? 'Copy' : 'Confirm'}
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
              <Waveform
                phase="recording"
                analyserRef={analyserRef}
                levelSource={() => pcmRef.current?.getLevel?.() ?? 0}
              />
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
              <span>{cleanGroqKey(settings?.groqApiKey) ? 'Groq' : 'On device'}</span>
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
            <p className="bar-label">{api.platform === 'android' ? 'Copied' : 'Inserted'}</p>
          </>
        )}
      </section>
    </div>
  );
}
