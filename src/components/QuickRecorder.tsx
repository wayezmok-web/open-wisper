import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';
import { Waveform } from './Waveform';
import { blobToMono16k, describeAudioError } from '../lib/audio';
import { applyStyle, sanitizeTranscript } from '../lib/cleanup';
import type { CleanupMode } from '../lib/cleanup';
import { DEFAULT_MODEL, MODELS, isModelId } from '../lib/models';
import type { ModelId } from '../lib/models';
import { WhisperClient } from '../lib/transcribeClient';
import { addHistory } from '../lib/history';

type Phase = 'idle' | 'prompt' | 'requesting' | 'recording' | 'processing' | 'review' | 'error';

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

function readPrefs(): { modelId: ModelId; style: CleanupMode } {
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
    // Defaults still work.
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

function setMicAllowedLocal(allowed: boolean): void {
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

function micError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Microphone access is blocked.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'No microphone was found.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'The microphone is busy.';
  return 'The microphone could not start.';
}

function formatTimer(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function fallbackCopy(value: string): void {
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(area);
  if (!ok) throw new Error('Copy failed.');
}

export function QuickRecorder() {
  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timerIdRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const recStartRef = useRef(0);
  const runIdRef = useRef(0);
  const clientRef = useRef<WhisperClient | null>(null);

  function getPhase(): Phase {
    return phaseRef.current;
  }

  function setBothPhase(next: Phase): void {
    phaseRef.current = next;
    setPhase(next);
  }

  function stopTimer(): void {
    if (timerIdRef.current !== null) {
      window.clearInterval(timerIdRef.current);
      timerIdRef.current = null;
    }
  }

  function releaseAudio(): void {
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
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const context = audioCtxRef.current;
    audioCtxRef.current = null;
    analyserRef.current = null;
    if (context) void context.close().catch(() => undefined);
  }

  function fail(message: string): void {
    runIdRef.current += 1;
    releaseAudio();
    setError(message);
    setBothPhase('error');
  }

  function close(): void {
    runIdRef.current += 1;
    releaseAudio();
    setText('');
    setError('');
    setCopied(false);
    setElapsedMs(0);
    setBothPhase('idle');
  }

  async function startRecording(): Promise<void> {
    if (getPhase() !== 'requesting' && getPhase() !== 'idle' && getPhase() !== 'review' && getPhase() !== 'error') {
      return;
    }
    runIdRef.current += 1;
    const runId = runIdRef.current;
    setError('');
    setText('');
    setCopied(false);
    setBothPhase('requesting');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      fail('This device cannot record audio here.');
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
    } catch (micErrorValue) {
      if (runId === runIdRef.current) {
        const name = micErrorValue instanceof DOMException ? micErrorValue.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') setMicAllowedLocal(false);
        fail(micError(micErrorValue));
      }
      return;
    }

    if (runId !== runIdRef.current || getPhase() !== 'requesting') {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    streamRef.current = stream;
    setMicAllowedLocal(true);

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
            // The waveform stays quiet; recording still works.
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
        if (runId === runIdRef.current) fail('Recording stopped unexpectedly.');
      };
      recorder.onstop = () => {
        void finishRecording(runId);
      };

      recorder.start(250);
      recStartRef.current = performance.now();
      setElapsedMs(0);
      if (timerIdRef.current !== null) window.clearInterval(timerIdRef.current);
      timerIdRef.current = window.setInterval(() => {
        setElapsedMs(performance.now() - recStartRef.current);
      }, 100);
      setBothPhase('recording');
    } catch {
      if (runId === runIdRef.current) fail('The microphone could not start recording.');
    }
  }

  function stopRecording(): void {
    if (getPhase() !== 'recording') return;
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      fail('No audio was captured.');
      return;
    }
    stopTimer();
    setBothPhase('processing');
    try {
      recorder.stop();
    } catch {
      fail('The recording could not be finished.');
    }
  }

  async function finishRecording(runId: number): Promise<void> {
    const recorder = mediaRecorderRef.current;
    const chunks = chunksRef.current.slice();
    const mimeType = recorder?.mimeType || chunks[0]?.type || 'audio/webm';
    releaseAudio();

    if (runId !== runIdRef.current || getPhase() !== 'processing') return;

    const blob = new Blob(chunks, { type: mimeType });
    if (!blob.size) {
      fail('No audio was captured.');
      return;
    }

    let samples: Float32Array;
    try {
      const decoded = await blobToMono16k(blob);
      if (decoded.durationSec < 0.35) {
        if (runId === runIdRef.current) fail('That was too short.');
        return;
      }
      samples = decoded.samples;
    } catch (decodeError) {
      if (runId === runIdRef.current) fail(describeAudioError(decodeError));
      return;
    }

    if (runId !== runIdRef.current || getPhase() !== 'processing') return;

    const prefs = readPrefs();
    const model = MODELS[prefs.modelId];
    if (!clientRef.current) clientRef.current = new WhisperClient();
    try {
      const transcript = await clientRef.current.transcribe(samples, model.repo, model.language, {
        onStage: () => undefined,
        onProgress: () => undefined,
      });
      if (runId !== runIdRef.current) return;
      const cleaned = sanitizeTranscript(transcript);
      if (!cleaned) {
        fail('No speech was found.');
        return;
      }
      const styled = applyStyle(cleaned, prefs.style) || cleaned;
      setText(styled);
      setBothPhase('review');
      void addHistory(undefined, styled);
    } catch (transcribeError) {
      if (runId === runIdRef.current) {
        fail(transcribeError instanceof Error ? transcribeError.message : 'Transcription failed.');
      }
    }
  }

  async function confirmAndCopy(): Promise<void> {
    const value = text.trim();
    if (!value) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else fallbackCopy(text);
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        close();
      }, 900);
    } catch {
      setError('Copy failed.');
    }
  }

  function toggle(): void {
    const current = getPhase();
    if (current === 'idle' || current === 'review' || current === 'error') {
      if (!micAllowed()) {
        setBothPhase('prompt');
        return;
      }
      void startRecording();
    } else if (current === 'prompt') {
      setBothPhase('idle');
    } else if (current === 'recording') {
      stopRecording();
    }
  }

  function allowMic(): void {
    setMicAllowedLocal(true);
    void startRecording();
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.repeat) return;
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'Space') {
        event.preventDefault();
        toggle();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      releaseAudio();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      clientRef.current?.dispose();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const busy = phase === 'requesting' || phase === 'processing';

  return (
    <div className="quick-dock">
      {phase === 'prompt' && (
        <div className="quick-card" role="dialog" aria-label="Microphone permission">
          <div className="quick-row">
            <p>Use the microphone?</p>
            <button type="button" className="btn btn-quiet" onClick={() => setBothPhase('idle')}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={allowMic}>
              Allow
            </button>
          </div>
        </div>
      )}

      {phase === 'recording' && (
        <div className="quick-card" role="group" aria-label="Recording">
          <div className="quick-row">
            <span className="quick-dot" aria-hidden="true" />
            <div className="quick-wave">
              <Waveform phase="recording" analyserRef={analyserRef} />
            </div>
            <span className="quick-timer">{formatTimer(elapsedMs)}</span>
            <button type="button" className="quick-icon-btn" onClick={close} aria-label="Cancel recording">
              <Icon name="x" size={15} />
            </button>
            <button type="button" className="quick-icon-btn is-stop" onClick={stopRecording} aria-label="Stop recording">
              <Icon name="stop" size={13} />
            </button>
          </div>
        </div>
      )}

      {phase === 'processing' && (
        <div className="quick-card" role="status">
          <div className="quick-row">
            <span className="quick-spinner" aria-hidden="true" />
            <p>Transcribing…</p>
            <button type="button" className="quick-icon-btn" onClick={close} aria-label="Cancel">
              <Icon name="x" size={15} />
            </button>
          </div>
        </div>
      )}

      {phase === 'review' && (
        <div className="quick-card" role="dialog" aria-label="Transcription review">
          <textarea
            className="quick-text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setCopied(false);
            }}
            rows={3}
            aria-label="Transcription"
            spellCheck
          />
          <div className="quick-row">
            <span className="quick-note">{copied ? 'Copied' : ''}</span>
            <button type="button" className="btn btn-quiet" onClick={close}>
              Decline
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void confirmAndCopy()}
              disabled={!text.trim()}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}

      {phase === 'error' && (
        <div className="quick-card" role="alert">
          <div className="quick-row">
            <p>{error}</p>
            <button type="button" className="btn btn-quiet" onClick={close}>
              Close
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void startRecording()}>
              Try again
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        className={`quick-mic${phase === 'recording' ? ' is-rec' : ''}`}
        onClick={toggle}
        disabled={busy}
        aria-label={phase === 'recording' ? 'Stop recording' : 'Start recording'}
        title="Dictate"
      >
        {busy ? (
          <span className="quick-spinner is-light" aria-hidden="true" />
        ) : phase === 'recording' ? (
          <Icon name="stop" size={20} />
        ) : (
          <Icon name="mic" size={22} />
        )}
      </button>
    </div>
  );
}
