import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { Icon } from './Icons';
import { Waveform } from './Waveform';
import { DEFAULT_MODEL, MODELS, MODEL_LIST, isModelId } from '../lib/models';
import type { ModelId, ModelOption } from '../lib/models';
import {
  STYLE_INFO,
  STYLE_LIST,
  applyStyle,
  countWords,
  sanitizeTranscript,
} from '../lib/cleanup';
import type { CleanupMode } from '../lib/cleanup';
import { blobToMono16k, describeAudioError } from '../lib/audio';
import { addHistory } from '../lib/history';
import { WhisperClient } from '../lib/transcribeClient';

type Phase = 'idle' | 'requesting' | 'recording' | 'processing';
type BusyStage = 'mic' | 'decode' | 'load' | 'download' | 'transcribe';

interface BusyState {
  stage: BusyStage;
  progress: number | null;
}

interface BusyCopy {
  title: string;
  note: string;
  showBar: boolean;
  progress: number | null;
}

interface Draft {
  rawText: string;
  text: string;
  style: CleanupMode;
}

interface Prefs {
  modelId: ModelId;
  style: CleanupMode;
}

const DRAFT_KEY = 'localflow.draft.v1';
const PREFS_KEY = 'localflow.prefs.v1';
const MIC_KEY = 'openwisper.micAllowed.v1';
const MAX_UPLOAD_BYTES = 150 * 1024 * 1024;
const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

function isCleanupMode(value: unknown): value is CleanupMode {
  return value === 'raw' || value === 'clean' || value === 'email' || value === 'bullets';
}

function loadDraft(): Draft | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(DRAFT_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as Partial<Draft>;
    if (typeof parsed.text !== 'string' || typeof parsed.rawText !== 'string') return null;
    if (!isCleanupMode(parsed.style)) return null;
    return { rawText: parsed.rawText, text: parsed.text, style: parsed.style };
  } catch {
    return null;
  }
}

function loadPrefs(): Prefs | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(PREFS_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as { modelId?: unknown; style?: unknown };
    if (!isModelId(parsed.modelId) || !isCleanupMode(parsed.style)) return null;
    return { modelId: parsed.modelId, style: parsed.style };
  } catch {
    return null;
  }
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

function micErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Microphone access was blocked. Allow the mic in your browser settings, or upload an audio file instead.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No microphone was found. Connect one, or upload an audio file instead.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The microphone is busy in another app. Close that app and try again.';
    default:
      return 'The microphone could not start. Upload an audio file, or try the sample instead.';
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

function describeBusy(busy: BusyState, model: ModelOption): BusyCopy {
  switch (busy.stage) {
    case 'mic':
      return {
        title: 'Opening the microphone…',
        note: 'If your browser asks for permission, choose Allow.',
        showBar: false,
        progress: null,
      };
    case 'decode':
      return {
        title: 'Reading the audio…',
        note: 'This happens on your device. Nothing is uploaded.',
        showBar: false,
        progress: null,
      };
    case 'download':
      return {
        title: `Downloading the ${model.label} model…`,
        note: 'One-time download. It is saved in this browser for next time.',
        showBar: true,
        progress: busy.progress,
      };
    case 'load':
      return {
        title: 'Warming up the model…',
        note: 'The first run takes a few extra seconds while the model loads.',
        showBar: true,
        progress: null,
      };
    case 'transcribe':
    default:
      return {
        title: 'Writing down your words…',
        note: 'The model is working on this device. Nothing is uploaded.',
        showBar: true,
        progress: null,
      };
  }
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
  if (!ok) throw new Error('Copy command was rejected.');
}

export function Studio() {
  const desktop = typeof window !== 'undefined' ? window.localflowDesktop : undefined;
  const [boot] = useState(() => ({ draft: loadDraft(), prefs: loadPrefs() }));

  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');

  const [busy, setBusy] = useState<BusyState | null>(null);
  const [rawText, setRawText] = useState(boot.draft?.rawText ?? '');
  const rawTextRef = useRef(rawText);
  const [text, setText] = useState(boot.draft?.text ?? '');
  const textRef = useRef(text);
  const [style, setStyle] = useState<CleanupMode>(boot.draft?.style ?? boot.prefs?.style ?? 'clean');
  const styleRef = useRef(style);
  const [modelId, setModelId] = useState<ModelId>(boot.prefs?.modelId ?? DEFAULT_MODEL);
  const modelIdRef = useRef(modelId);

  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [micPrompt, setMicPrompt] = useState(false);
  const [micBusy, setMicBusy] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timerIdRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const recStartRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const clientRef = useRef<WhisperClient | null>(null);
  const startRecordingRef = useRef<() => void>(() => undefined);
  const stopRecordingRef = useRef<() => void>(() => undefined);

  const isIdle = phase === 'idle';
  const isBusy = phase === 'requesting' || phase === 'processing';
  const model = MODELS[modelId];
  const wordCount = useMemo(() => countWords(text), [text]);
  const busyInfo = busy ? describeBusy(busy, model) : null;
  const time = formatTimer(elapsedMs);

  function getPhase(): Phase {
    return phaseRef.current;
  }

  function setPhaseBoth(next: Phase): void {
    phaseRef.current = next;
    setPhase(next);
  }

  function updateText(next: string): void {
    textRef.current = next;
    setText(next);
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

  function resetAfterFailure(message: string | null): void {
    if (message) setError(message);
    setBusy(null);
    setElapsedMs(0);
    setPhaseBoth('idle');
  }

  // Keep the last draft and preferences on this device only.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (!rawText && !text) {
          window.localStorage.removeItem(DRAFT_KEY);
        } else {
          window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ rawText, text, style }));
        }
      } catch {
        // Private browsing or full storage should not stop dictation.
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [rawText, text, style]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ modelId, style }));
    } catch {
      // Preferences are optional.
    }
  }, [modelId, style]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.repeat) return;
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'Space') {
        event.preventDefault();
        if (getPhase() === 'idle') startRecordingRef.current();
        else if (getPhase() === 'recording') stopRecordingRef.current();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      stopTimer();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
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
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const context = audioCtxRef.current;
      audioCtxRef.current = null;
      analyserRef.current = null;
      if (context) void context.close().catch(() => undefined);
      clientRef.current?.dispose();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startRecording(skipPrompt = false): Promise<void> {
    if (getPhase() !== 'idle') return;

    // In the desktop app, ask for the microphone the first time before capture starts.
    if (!skipPrompt && desktop?.isDesktop && !micAllowed()) {
      setMicPrompt(true);
      return;
    }

    setError(null);
    setCopied(false);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('This browser cannot use a microphone here. Use Upload audio or Try 11-sec demo instead.');
      return;
    }

    setPhaseBoth('requesting');
    setBusy({ stage: 'mic', progress: null });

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
      console.error('[OpenWisper] microphone access failed:', micError);
      const name = micError instanceof DOMException ? micError.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') setMicAllowedLocal(false);
      setMicPrompt(false);
      setBusy(null);
      setPhaseBoth('idle');
      setError(micErrorMessage(micError));
      return;
    }

    if (getPhase() !== 'requesting') {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;
    setMicPrompt(false);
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
            // The analyser can still read the stream while the context is suspended.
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
        resetRecorder('The microphone stopped unexpectedly. Please try again.');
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

      setBusy(null);
      setPhaseBoth('recording');
    } catch (setupError) {
      console.error('[OpenWisper] recorder setup failed:', setupError);
      resetRecorder('The microphone could not start recording. Please try again, or upload an audio file.');
    }
  }

  function cancelMicPrompt(): void {
    setMicPrompt(false);
  }

  async function allowStudioMic(): Promise<void> {
    if (micBusy) return;
    setMicBusy(true);
    try {
      const result = desktop?.requestMicPermission ? await desktop.requestMicPermission() : { ok: true };
      if (result && result.ok === false) {
        setMicPrompt(false);
        setError('Allow microphone access for OpenWisper in your system settings, then try again.');
        return;
      }
      setMicAllowedLocal(true);
      setMicPrompt(false);
      await startRecording(true);
    } catch {
      setMicPrompt(false);
      setError('The microphone permission could not be requested. Please try again.');
    } finally {
      setMicBusy(false);
    }
  }

  function resetRecorder(message: string | null): void {
    stopTimer();
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // Ignore a recorder that is already closed.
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
    resetAfterFailure(message);
  }

  function stopRecording(): void {
    if (getPhase() !== 'recording') return;
    const recorder = mediaRecorderRef.current;
    stopTimer();
    setBusy({ stage: 'decode', progress: null });
    setPhaseBoth('processing');

    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch (stopError) {
        console.error('[OpenWisper] could not stop recorder:', stopError);
        resetRecorder('The recording could not be finished. Please try again.');
      }
    } else {
      resetRecorder('The recording ended before any audio was captured. Please try again.');
    }
  }

  async function handleRecorderStop(): Promise<void> {
    const recorder = mediaRecorderRef.current;
    const chunks = chunksRef.current.slice();
    const mimeType = recorder?.mimeType || chunks[0]?.type || 'audio/webm';

    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onerror = null;
      recorder.onstop = null;
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
    stopTimer();

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    const context = audioCtxRef.current;
    audioCtxRef.current = null;
    analyserRef.current = null;
    if (context) {
      try {
        await context.close();
      } catch {
        // The context may already be closed.
      }
    }

    if (getPhase() !== 'processing') return;

    const blob = new Blob(chunks, { type: mimeType });
    if (!blob.size) {
      resetAfterFailure('No audio was captured. Try again and speak after the timer starts.');
      return;
    }

    try {
      const decoded = await blobToMono16k(blob);
      if (decoded.durationSec < 0.35) {
        resetAfterFailure('That recording was too short. Tap, speak, then tap again to stop.');
        return;
      }
      await runTranscription(decoded.samples);
    } catch (decodeError) {
      console.error('[OpenWisper] recording decode failed:', decodeError);
      resetAfterFailure(describeAudioError(decodeError));
    }
  }

  async function runTranscription(samples: Float32Array): Promise<void> {
    setPhaseBoth('processing');
    setBusy({ stage: 'load', progress: null });
    const activeModel = MODELS[modelIdRef.current];
    const client = getClient();

    try {
      const transcript = await client.transcribe(samples, activeModel.repo, activeModel.language, {
        onStage: (stage) => {
          if (stage === 'download') {
            setBusy((previous) =>
              previous?.stage === 'download'
                ? previous
                : { stage: 'download', progress: previous?.progress ?? null },
            );
          } else if (stage === 'load') {
            setBusy((previous) =>
              previous?.stage === 'download' ? previous : { stage: 'load', progress: null },
            );
          } else {
            setBusy({ stage: 'transcribe', progress: null });
          }
        },
        onProgress: (progress) => {
          setBusy({ stage: 'download', progress });
        },
      });

      const cleanedTranscript = sanitizeTranscript(transcript);
      if (!cleanedTranscript) {
        setError('No speech was found in that audio. Try again a little closer to the microphone.');
        return;
      }

      const currentText = textRef.current;
      const previousStyled = applyStyle(rawTextRef.current, styleRef.current);
      const hasManualEdits = currentText.trim().length > 0 && currentText !== previousStyled;

      const previousRaw = rawTextRef.current.trim();
      const nextRaw = previousRaw ? `${previousRaw}\n\n${cleanedTranscript}` : cleanedTranscript;
      rawTextRef.current = nextRaw;
      setRawText(nextRaw);
      setCopied(false);

      const takeText = applyStyle(cleanedTranscript, styleRef.current) || cleanedTranscript;
      if (hasManualEdits) {
        // Keep edits the user made in the text box and add the new take below them.
        const separator = styleRef.current === 'bullets' ? '\n' : '\n\n';
        updateText(`${currentText.trimEnd()}${separator}${takeText}`);
      } else {
        const styled = applyStyle(nextRaw, styleRef.current);
        updateText(styled || cleanedTranscript);
      }
      void addHistory(desktop, takeText);
    } catch (transcribeError) {
      console.error('[OpenWisper] transcription failed:', transcribeError);
      setError(
        transcribeError instanceof Error
          ? transcribeError.message
          : 'Transcription failed. Please try again.',
      );
    } finally {
      setBusy(null);
      setElapsedMs(0);
      setPhaseBoth('idle');
    }
  }

  async function handleFile(file: File): Promise<void> {
    if (getPhase() !== 'idle') return;
    setError(null);
    setCopied(false);

    if (file.size === 0) {
      setError('That file is empty. Choose a different audio file.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('That file is larger than 150 MB. Trim it or choose a shorter clip.');
      return;
    }

    setPhaseBoth('processing');
    setElapsedMs(0);
    setBusy({ stage: 'decode', progress: null });

    try {
      const decoded = await blobToMono16k(file);
      if (decoded.durationSec < 0.25) {
        setError('That audio file is too short to transcribe.');
        return;
      }
      await runTranscription(decoded.samples);
    } catch (fileError) {
      console.error('[OpenWisper] file decode failed:', fileError);
      setError(describeAudioError(fileError));
    } finally {
      if (getPhase() === 'processing') {
        setBusy(null);
        setPhaseBoth('idle');
      }
    }
  }

  async function handleDemo(): Promise<void> {
    if (getPhase() !== 'idle') return;
    setError(null);
    setCopied(false);
    setPhaseBoth('processing');
    setElapsedMs(0);
    setBusy({ stage: 'decode', progress: null });

    try {
      let sampleBlob: Blob;
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}demo.wav`);
        if (!response.ok) throw new Error('Sample request failed.');
        sampleBlob = await response.blob();
      } catch {
        setError('The sample audio could not be loaded. Check your connection, or upload your own clip.');
        return;
      }

      const decoded = await blobToMono16k(sampleBlob);
      await runTranscription(decoded.samples);
    } catch (demoError) {
      console.error('[OpenWisper] demo failed:', demoError);
      setError(describeAudioError(demoError));
    } finally {
      if (getPhase() === 'processing') {
        setBusy(null);
        setPhaseBoth('idle');
      }
    }
  }

  function handleRecordClick(): void {
    if (getPhase() === 'idle') void startRecording();
    else if (getPhase() === 'recording') stopRecording();
  }

  function handleModelChange(next: ModelId): void {
    if (getPhase() !== 'idle' || next === modelIdRef.current) return;
    modelIdRef.current = next;
    setModelId(next);
  }

  function handleStyleChange(next: CleanupMode): void {
    if (getPhase() !== 'idle' || next === styleRef.current) return;
    styleRef.current = next;
    setStyle(next);

    const raw = rawTextRef.current;
    if (raw.trim()) {
      const restyled = applyStyle(raw, next);
      updateText(restyled || sanitizeTranscript(raw));
    }
  }

  function handleTextChange(next: string): void {
    updateText(next);
    setCopied(false);
  }

  function handleClear(): void {
    if (getPhase() !== 'idle') return;
    rawTextRef.current = '';
    textRef.current = '';
    setRawText('');
    setText('');
    setError(null);
    setCopied(false);
    try {
      window.localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Draft removal is best-effort only.
    }
  }

  async function handleCopy(): Promise<void> {
    if (!text.trim()) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch (copyError) {
      console.error('[OpenWisper] clipboard copy failed:', copyError);
      try {
        fallbackCopy(text);
      } catch {
        setError('Copy failed. Select the text and copy it manually.');
      }
    }
  }

  function handleDownload(): void {
    if (!text.trim()) return;
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate(),
    ).padStart(2, '0')}`;
    const blob = new Blob([text.endsWith('\n') ? text : `${text}\n`], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `openwisper-${stamp}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleFileInput(event: ChangeEvent<HTMLInputElement>): void {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void handleFile(file);
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>): void {
    if (getPhase() !== 'idle') return;
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      setDragging(true);
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>): void {
    if (getPhase() !== 'idle') return;
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>): void {
    const nextTarget = event.relatedTarget as Node | null;
    if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
      setDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    if (getPhase() !== 'idle') return;
    const file = event.dataTransfer?.files?.[0];
    if (file) void handleFile(file);
  }

  startRecordingRef.current = () => {
    void startRecording();
  };
  stopRecordingRef.current = stopRecording;

  const liveLabel = isIdle ? 'READY' : phase === 'recording' ? 'LIVE' : phase === 'requesting' ? 'MIC' : 'BUSY';
  const timerNote = isIdle ? 'MIN : SEC' : phase === 'recording' ? 'REC' : phase === 'requesting' ? 'MIC' : 'STAND BY';
  const recordTitle =
    phase === 'recording'
      ? 'Listening… tap to stop'
      : phase === 'requesting'
        ? 'Waiting for the microphone…'
        : phase === 'processing'
          ? busy?.stage === 'transcribe'
            ? 'Turning speech into text…'
            : 'Working on your audio…'
          : 'Tap to start talking';
  const recordNote =
    phase === 'recording'
      ? 'Tap again when you are done.'
      : phase === 'requesting'
        ? 'Choose Allow in the browser prompt.'
        : phase === 'processing'
          ? 'The words will appear on the right.'
          : 'Or press Ctrl/⌘ + Shift + Space';
  const recordLabel =
    phase === 'requesting'
      ? 'Waiting for microphone permission'
      : phase === 'processing'
        ? 'Processing audio'
        : phase === 'recording'
          ? 'Stop recording and transcribe'
          : 'Start recording';

  return (
    <section className="studio-shell" id="studio" aria-label="Dictation studio">
      <div className="studio">
        <div className="studio-head">
          <div className="studio-kicker">
            <span className="studio-pulse" aria-hidden="true" />
            Dictation studio
          </div>
          <div className="studio-pills" aria-hidden="true">
            <span className="mini-pill">
              <span className="mini-dot" />
              On this device
            </span>
            <span className="mini-pill">No word limit</span>
          </div>
        </div>

        {micPrompt && (
          <div className="mic-prompt" role="dialog" aria-label="Microphone permission">
            <span className="mic-prompt-icon" aria-hidden="true">
              <Icon name="mic" size={17} />
            </span>
            <span className="mic-prompt-text">Use the microphone?</span>
            <button type="button" className="btn" onClick={cancelMicPrompt} disabled={micBusy}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void allowStudioMic()}
              disabled={micBusy}
            >
              Allow
            </button>
          </div>
        )}

        {error && (
          <div className="error-banner" role="alert">
            <Icon name="alert" size={18} />
            <p>{error}</p>
            <button
              type="button"
              className="error-close"
              onClick={() => setError(null)}
              aria-label="Dismiss message"
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        )}

        <div className="studio-grid">
          <div
            className={`rec-panel${dragging ? ' is-dragging' : ''}`}
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {dragging && (
              <div className="drop-veil">
                <Icon name="upload" size={28} />
                <span>Drop audio to transcribe</span>
              </div>
            )}

            <div className="rec-top">
              <span>VOICE INPUT</span>
              <span className={`live-tag${phase === 'recording' ? ' is-live' : ''}`}>
                <span className="live-dot" aria-hidden="true" />
                {liveLabel}
              </span>
            </div>

            <Waveform phase={phase} analyserRef={analyserRef} />

            <div className="timer-row">
              <div className="timer" aria-label={`Recording time ${time.main} ${time.tenths.slice(1)} seconds`}>
                {time.main}
                <span className="tenths">{time.tenths}</span>
              </div>
              <span className="timer-note">{timerNote}</span>
            </div>

            <div className="record-row">
              <div
                className={`record-orbit${phase === 'recording' ? ' is-recording' : ''}${
                  isBusy ? ' is-busy' : ''
                }`}
              >
                <button
                  type="button"
                  className={`record-btn${phase === 'recording' ? ' is-recording' : ''}`}
                  onClick={handleRecordClick}
                  disabled={isBusy}
                  aria-label={recordLabel}
                >
                  {isBusy ? (
                    <span className="btn-spinner" aria-hidden="true" />
                  ) : phase === 'recording' ? (
                    <Icon name="stop" size={26} />
                  ) : (
                    <Icon name="mic" size={31} />
                  )}
                </button>
              </div>
              <div className="record-copy">
                <strong>{recordTitle}</strong>
                <span>{recordNote}</span>
              </div>
            </div>

            <div className="rec-secondary">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={!isIdle}
              >
                <Icon name="upload" size={16} />
                Upload audio
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => void handleDemo()}
                disabled={!isIdle}
              >
                <Icon name="play" size={15} />
                Try 11-sec demo
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm,.aac,.flac"
              className="sr-only"
              tabIndex={-1}
              onChange={handleFileInput}
            />

            <div className="model-block">
              <div className="model-head">
                <span>Speech model</span>
                <span>downloads once</span>
              </div>
              <div className="model-options" role="group" aria-label="Speech model">
                {MODEL_LIST.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`model-option${option.id === modelId ? ' is-active' : ''}`}
                    onClick={() => handleModelChange(option.id)}
                    disabled={!isIdle}
                    aria-pressed={option.id === modelId}
                    title={option.blurb}
                  >
                    <strong>{option.label}</strong>
                    <small>{option.size}</small>
                  </button>
                ))}
              </div>
              <p className="model-note">
                {model.blurb} · {model.size}, downloaded the first time you use it.
              </p>
            </div>
          </div>

          <div className="editor-panel">
            <div className="editor-head">
              <div>
                <span className="section-label">Text output</span>
                <h2 className="editor-title">Your words</h2>
              </div>
              <span className="word-pill" aria-live="polite">
                {wordCount} {wordCount === 1 ? 'word' : 'words'}
              </span>
            </div>

            <div className="style-tabs" role="group" aria-label="Writing style">
              {STYLE_LIST.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`style-tab${style === item.id ? ' is-active' : ''}`}
                  onClick={() => handleStyleChange(item.id)}
                  disabled={!isIdle}
                  aria-pressed={style === item.id}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="editor-wrap" aria-busy={isBusy}>
              <textarea
                value={text}
                onChange={(event) => handleTextChange(event.target.value)}
                placeholder="Your words will land here. Tap the mic and start talking — or press Try 11-sec demo to see it work."
                aria-label="Transcript"
                spellCheck
              />

              {busyInfo && (
                <div className="editor-busy" role="status" aria-live="polite">
                  {busyInfo.showBar ? (
                    <span className="busy-orb" aria-hidden="true" />
                  ) : (
                    <span className="busy-orb is-static" aria-hidden="true">
                      <Icon name={busy?.stage === 'mic' ? 'mic' : 'audio'} size={18} />
                    </span>
                  )}
                  <strong>{busyInfo.title}</strong>
                  <span className="busy-note">{busyInfo.note}</span>
                  {busyInfo.showBar && (
                    <div
                      className={`progress-track${busyInfo.progress === null ? ' is-indeterminate' : ''}`}
                      role="progressbar"
                      aria-label={busyInfo.title}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={busyInfo.progress ?? undefined}
                    >
                      <div
                        className="progress-fill"
                        style={
                          busyInfo.progress !== null
                            ? { width: `${Math.max(3, busyInfo.progress)}%` }
                            : undefined
                        }
                      />
                    </div>
                  )}
                  {busy?.stage === 'download' && busyInfo.progress !== null && (
                    <span className="busy-percent">{busyInfo.progress}%</span>
                  )}
                </div>
              )}
            </div>

            <div className="editor-foot">
              <p className="style-hint">{STYLE_INFO[style].hint}</p>
              <div className="editor-actions">
                <button
                  type="button"
                  className="btn btn-quiet"
                  onClick={handleClear}
                  disabled={(!text && !rawText) || !isIdle}
                >
                  <Icon name="trash" size={15} />
                  Clear
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={handleDownload}
                  disabled={!text.trim() || !isIdle}
                >
                  <Icon name="download" size={16} />
                  .txt
                </button>
                <button
                  type="button"
                  className={`btn btn-primary${copied ? ' is-copied' : ''}`}
                  onClick={() => void handleCopy()}
                  disabled={!text.trim() || !isIdle}
                >
                  <Icon name={copied ? 'check' : 'copy'} size={16} />
                  {copied ? 'Copied' : 'Copy text'}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="studio-foot">
          <span className="foot-privacy">
            <Icon name="shield" size={14} />
            Your voice and text stay in this browser. Nothing is uploaded.
          </span>
          <span className="foot-note">First use needs internet for the model download.</span>
        </div>
      </div>

      <p className="sr-only" role="status">
        {phase === 'idle'
          ? 'Ready to transcribe.'
          : phase === 'recording'
            ? 'Recording started.'
            : phase === 'requesting'
              ? 'Waiting for microphone permission.'
              : 'Working on your audio.'}
      </p>
    </section>
  );
}
