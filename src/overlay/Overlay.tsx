import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icons';
import { Waveform } from '../components/Waveform';
import { blobToMono16k, describeAudioError } from '../lib/audio';
import { applyStyle, sanitizeTranscript } from '../lib/cleanup';
import type { CleanupMode } from '../lib/cleanup';
import { DEFAULT_MODEL, MODELS, isModelId } from '../lib/models';
import type { ModelId } from '../lib/models';
import { WhisperClient } from '../lib/transcribeClient';

type UiPhase = 'idle' | 'requesting' | 'recording' | 'processing' | 'success' | 'notice' | 'error';

interface Notice {
  tone: 'success' | 'notice' | 'error';
  title: string;
  message: string;
  preview?: string;
}

interface OverlayPrefs {
  modelId: ModelId;
  style: CleanupMode;
}

const PREFS_KEY = 'localflow.prefs.v1';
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
    <div className="overlay-root">
      <div className="panel-card fallback-card">
        <div className="panel-head">
          <span className="panel-brand">
            <span className="panel-dot" />
            OpenWisper
          </span>
        </div>
        <strong>This floating square runs in the desktop app.</strong>
        <p>
          Start it with <code>npm run desktop:dev</code>. The browser Studio is still available at
          the main page.
        </p>
      </div>
    </div>
  );
}

function DesktopOverlay({ api }: { api: OpenWisperDesktopApi }) {
  const [phase, setPhase] = useState<UiPhase>('idle');
  const phaseRef = useRef<UiPhase>('idle');
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [busyText, setBusyText] = useState('Working on your words…');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [copiedAgain, setCopiedAgain] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timerIdRef = useRef<number | null>(null);
  const successTimerRef = useRef<number | null>(null);
  const recStartRef = useRef(0);
  const clientRef = useRef<WhisperClient | null>(null);
  const commandHandlerRef = useRef<(command: 'start' | 'stop' | 'cancel') => void>(() => undefined);

  const time = formatTimer(elapsedMs);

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

  function goIdle(): void {
    clearSuccessTimer();
    stopTimer();
    abortRecorder();
    setElapsedMs(0);
    setCopiedAgain(false);
    setNotice(null);
    setUiPhase('idle');
  }

  function showError(title: string, message: string): void {
    clearSuccessTimer();
    stopTimer();
    setNotice({ tone: 'error', title, message });
    setUiPhase('error');
  }

  // Subscribe to commands and settings from the Electron main process.
  useEffect(() => {
    let active = true;
    const offCommand = api.onCommand((command) => commandHandlerRef.current(command));
    const offSettings = api.onSettings((next) => setSettings(next));

    api
      .getSettings()
      .then((next) => {
        if (active) setSettings(next);
      })
      .catch(() => undefined);
    api.ready();

    return () => {
      active = false;
      offCommand?.();
      offSettings?.();
    };
  }, [api]);

  // Tell the main process when to expand, collapse, or hide the floating window.
  useEffect(() => {
    api.phase({ phase, expanded: phase !== 'idle' });
  }, [api, phase]);

  // Release the microphone and worker when the overlay is torn down.
  useEffect(() => {
    return () => {
      clearSuccessTimer();
      stopTimer();
      abortRecorder();
      clientRef.current?.dispose();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startRecording(): Promise<void> {
    if (getPhase() !== 'idle' && getPhase() !== 'success' && getPhase() !== 'notice' && getPhase() !== 'error') {
      return;
    }

    clearSuccessTimer();
    setNotice(null);
    setCopiedAgain(false);
    setElapsedMs(0);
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
      if (getPhase() === 'requesting') showError('Microphone access failed', micErrorMessage(micError));
      return;
    }

    // The user may have cancelled while the permission prompt was open.
    if (getPhase() !== 'requesting') {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;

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
        abortRecorder();
        showError('Recording failed', 'The microphone stopped unexpectedly. Please try again.');
      };
      recorder.onstop = () => {
        void handleRecorderStop();
      };

      recorder.start(250);
      recStartRef.current = performance.now();
      setElapsedMs(0);
      if (timerIdRef.current !== null) window.clearInterval(timerIdRef.current);
      timerIdRef.current = window.setInterval(() => {
        setElapsedMs(performance.now() - recStartRef.current);
      }, 100);
      setUiPhase('recording');
    } catch (setupError) {
      console.error('[OpenWisper overlay] recorder setup failed:', setupError);
      abortRecorder();
      showError('Recording failed', 'The microphone could not start recording. Please try again.');
    }
  }

  function stopRecording(): void {
    if (getPhase() !== 'recording') return;
    const recorder = mediaRecorderRef.current;
    stopTimer();
    setBusyText('Reading the audio…');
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

  function cancelCurrent(): void {
    if (getPhase() === 'recording') {
      abortRecorder();
      goIdle();
    } else if (getPhase() === 'requesting') {
      // The pending getUserMedia result is stopped by startRecording's phase check.
      goIdle();
    } else if (getPhase() !== 'processing') {
      goIdle();
    }
  }

  async function handleRecorderStop(): Promise<void> {
    const recorder = mediaRecorderRef.current;
    const chunks = chunksRef.current.slice();
    const mimeType = recorder?.mimeType || chunks[0]?.type || 'audio/webm';

    detachRecorder();
    stopTimer();
    releaseStream();

    if (getPhase() !== 'processing') return;

    const blob = new Blob(chunks, { type: mimeType });
    if (!blob.size) {
      showError('No audio captured', 'Press the square, speak, then press Stop.');
      return;
    }

    try {
      const decoded = await blobToMono16k(blob);
      if (decoded.durationSec < 0.35) {
        showError('That was too short', 'Press the square, speak a sentence, then press Stop.');
        return;
      }
      await runTranscription(decoded.samples);
    } catch (decodeError) {
      console.error('[OpenWisper overlay] recording decode failed:', decodeError);
      showError('Audio not readable', describeAudioError(decodeError));
    }
  }

  async function runTranscription(samples: Float32Array): Promise<void> {
    setUiPhase('processing');
    setBusyText('Warming up the model…');

    const prefsAtStart = readPrefs();
    const model = MODELS[prefsAtStart.modelId];
    const client = getClient();

    try {
      const transcript = await client.transcribe(samples, model.repo, model.language, {
        onStage: (stage) => {
          if (stage === 'download') {
            setBusyText((previous) =>
              previous.startsWith('Downloading') ? previous : `Downloading the ${model.label} model…`,
            );
          } else if (stage === 'load') {
            setBusyText((previous) =>
              previous.startsWith('Downloading') ? previous : 'Warming up the model…',
            );
          } else {
            setBusyText('Writing it down…');
          }
        },
        onProgress: (progress) => {
          setBusyText(`Downloading the ${model.label} model… ${progress}%`);
        },
      });

      const cleaned = sanitizeTranscript(transcript);
      if (!cleaned) {
        showError('No speech found', 'Try again a little closer to the microphone.');
        return;
      }

      const style = readPrefs().style;
      const styled = applyStyle(cleaned, style) || cleaned;

      let result: InsertTextResult;
      try {
        result = await api.insertText(styled);
      } catch (insertError) {
        console.error('[OpenWisper overlay] insert request failed:', insertError);
        result = {
          ok: false,
          inserted: false,
          copied: false,
          message: 'The text could not be inserted. Copy it and paste it into your app.',
        };
      }

      if (result.inserted) {
        clearSuccessTimer();
        setNotice({
          tone: 'success',
          title: 'Inserted into your app',
          message: 'Your words are in the text field.',
          preview: styled,
        });
        setUiPhase('success');
        successTimerRef.current = window.setTimeout(() => {
          successTimerRef.current = null;
          if (getPhase() === 'success') goIdle();
        }, 1500);
      } else {
        setNotice({
          tone: 'notice',
          title: result.ok ? 'Copied to your clipboard' : 'Text is ready to paste',
          message: result.message || 'Press Ctrl+V in your app to paste it.',
          preview: styled,
        });
        setUiPhase('notice');
      }
    } catch (transcribeError) {
      console.error('[OpenWisper overlay] transcription failed:', transcribeError);
      showError(
        'Transcription failed',
        transcribeError instanceof Error ? transcribeError.message : 'Please try again.',
      );
    }
  }

  async function handleCopyAgain(): Promise<void> {
    const preview = notice?.preview;
    if (!preview) return;
    try {
      const copied = await api.copyText(preview);
      if (copied) {
        setCopiedAgain(true);
        setNotice((previous) =>
          previous
            ? {
                ...previous,
                title: 'Copied to your clipboard',
                message: `Press ${pasteHint} in your app to paste it.`,
                tone: 'notice',
              }
            : previous,
        );
      }
    } catch (copyError) {
      console.error('[OpenWisper overlay] copy failed:', copyError);
      setNotice((previous) =>
        previous
          ? {
              ...previous,
              tone: 'error',
              title: 'Copy failed',
              message: 'Open OpenWisper Studio from the tray menu to copy the text manually.',
            }
          : previous,
      );
    }
  }

  commandHandlerRef.current = (command) => {
    if (command === 'start') {
      void startRecording();
    } else if (command === 'stop') {
      stopRecording();
    } else if (command === 'cancel') {
      cancelCurrent();
    }
  };

  const shortcutLabel = settings?.shortcutLabel || (api.platform === 'darwin' ? '⌘ + Shift + Space' : 'Ctrl + Shift + Space');
  const compactShortcut = api.platform === 'darwin' ? '⌘ ⇧ Space' : 'Ctrl+Shift+Space';
  const pasteHint = api.platform === 'darwin' ? '⌘V' : 'Ctrl+V';

  if (phase === 'idle') {
    return (
      <div className="overlay-root">
        <div className="orb-card">
          <div className="orb-grip" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <button
            type="button"
            className="orb-mic"
            onClick={() => void startRecording()}
            aria-label="Start dictating"
            title={`Start dictating (${shortcutLabel})`}
          >
            <Icon name="mic" size={25} />
          </button>
          <span className="orb-shortcut">{compactShortcut}</span>
        </div>
      </div>
    );
  }

  const isRecording = phase === 'recording';
  const isRequesting = phase === 'requesting';
  const isProcessing = phase === 'processing';
  const isSuccess = phase === 'success';
  const wavePhase = isRecording ? 'recording' : isRequesting ? 'requesting' : isProcessing ? 'processing' : 'idle';
  const phaseLabel = isRecording
    ? 'Listening'
    : isRequesting
      ? 'Microphone'
      : isProcessing
        ? 'Thinking'
        : isSuccess
          ? 'Inserted'
          : phase === 'error'
            ? 'Notice'
            : 'Ready';

  return (
    <div className="overlay-root">
      <div className={`panel-card phase-${phase}`}>
        <div className="panel-head">
          <span className="panel-brand">
            <span className="panel-dot" />
            OpenWisper
          </span>
          <span className={`panel-phase${isRecording ? ' is-live' : ''}`}>
            <span className="panel-phase-dot" aria-hidden="true" />
            {phaseLabel}
          </span>
        </div>

        {(isRecording || isRequesting) && (
          <>
            <div className="panel-timer-row">
              <div className="panel-timer" aria-label={`Recording time ${time.main} ${time.tenths.slice(1)} seconds`}>
                {time.main}
                <span>{time.tenths}</span>
              </div>
              <p className="panel-tip">
                {isRecording ? 'Speak now. Press the shortcut again to stop.' : 'Allow the microphone to start.'}
              </p>
            </div>
            <div className="panel-wave">
              <Waveform phase={wavePhase} analyserRef={analyserRef} />
            </div>
            <div className="panel-actions">
              {isRecording ? (
                <button type="button" className="ov-btn ov-primary" onClick={stopRecording}>
                  <Icon name="stop" size={15} />
                  Stop &amp; insert
                </button>
              ) : (
                <span className="panel-hint">Waiting for permission…</span>
              )}
              <button type="button" className="ov-btn ov-ghost" onClick={cancelCurrent}>
                <Icon name="x" size={15} />
                Cancel
              </button>
            </div>
          </>
        )}

        {isProcessing && (
          <>
            <div className="panel-busy" role="status" aria-live="polite">
              <span className="ov-spinner" aria-hidden="true" />
              <div>
                <strong>{busyText}</strong>
                <p>First use downloads the model once. Nothing is uploaded.</p>
              </div>
            </div>
            <div className="panel-progress" aria-hidden="true">
              <span />
            </div>
            <div className="panel-actions">
              <span className="panel-hint">Keep the text field open. Your words will be inserted when ready.</span>
            </div>
          </>
        )}

        {!isRecording && !isRequesting && !isProcessing && notice && (
          <>
            <div className={`notice-head is-${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
              <span className="notice-icon" aria-hidden="true">
                <Icon name={notice.tone === 'success' ? 'check' : notice.tone === 'error' ? 'alert' : 'copy'} size={16} />
              </span>
              <div>
                <strong>{notice.title}</strong>
                <p>{notice.message}</p>
              </div>
            </div>

            {notice.preview && <div className="notice-preview">{notice.preview}</div>}

            <div className="panel-actions">
              {isSuccess ? (
                <span className="panel-hint">Done. The square will collapse in a moment.</span>
              ) : (
                <>
                  {notice.tone !== 'success' && notice.preview && (
                    <button type="button" className="ov-btn ov-primary" onClick={() => void handleCopyAgain()}>
                      <Icon name={copiedAgain ? 'check' : 'copy'} size={15} />
                      {copiedAgain ? 'Copied' : 'Copy text'}
                    </button>
                  )}
                  {notice.tone === 'error' ? (
                    <button type="button" className="ov-btn ov-ghost" onClick={() => void startRecording()}>
                      Try again
                    </button>
                  ) : null}
                  <button type="button" className="ov-btn ov-ghost" onClick={goIdle}>
                    <Icon name="x" size={15} />
                    Done
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
