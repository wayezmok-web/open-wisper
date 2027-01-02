import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icons';
import { Waveform } from './Waveform';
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
import { cleanGroqKey, readLocalGroqKey, transcribeWithGroq } from '../lib/groq';
import { normalizeLanguage, readLocalLanguage } from '../lib/languages';
import { readLocalWisprPrefs, shapeTranscript } from '../lib/wispr';
import type { WisprPrefs } from '../lib/wispr';
import { addHistory } from '../lib/history';
import {
  askAtrium,
  extractAtriumCommand,
  normalizeAtriumPrefs,
  readLocalAtriumPrefs,
  speakAtrium,
} from '../lib/atrium';

type Phase = 'idle' | 'prompt' | 'requesting' | 'recording' | 'processing' | 'review' | 'error';

const PREFS_KEY = 'localflow.prefs.v1';
const MIC_KEY = 'openwisper.micAllowed.v1';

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
  const api = typeof window !== 'undefined' ? window.localflowDesktop : undefined;
  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busyText, setBusyText] = useState('Transcribing…');
  const [copied, setCopied] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const pcmRef = useRef<PcmRecording | null>(null);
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
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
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
    setBusyText('Transcribing…');
    setCopied(false);
    setElapsedMs(0);
    setBothPhase('idle');
  }

  async function readSpeechConfig(): Promise<{ key: string; language: string; wispr: WisprPrefs }> {
    const fallback = readLocalWisprPrefs();
    if (api?.getSettings) {
      try {
        const current = await api.getSettings();
        return {
          key: cleanGroqKey(current?.groqApiKey),
          language: normalizeLanguage(current?.language),
          wispr: {
            mode: (current?.mode as WisprPrefs['mode']) ?? fallback.mode,
            targetLanguage: current?.targetLanguage ?? fallback.targetLanguage,
            hindiScript: current?.hindiScript ?? fallback.hindiScript,
            spellings: current?.spellings ?? fallback.spellings,
            speechModel: current?.speechModel ?? fallback.speechModel,
            textModel: current?.textModel ?? fallback.textModel,
            chatModel: current?.chatModel ?? fallback.chatModel,
          },
        };
      } catch {
        return { key: '', language: '', wispr: fallback };
      }
    }
    return { key: readLocalGroqKey(), language: readLocalLanguage(), wispr: fallback };
  }

  async function transcribeSamples(runId: number, samples: Float32Array): Promise<void> {
    const prefs = readPrefs();
    let cleaned = '';
    let lastError = '';

    const speechConfig = await readSpeechConfig();
    const groqKey = speechConfig.key;
    const language = speechConfig.language;
    if (runId !== runIdRef.current) return;

    if (groqKey) {
      setBusyText('Transcribing with Groq…');
      try {
        const transcript = await transcribeWithGroq(groqKey, samples, {
          language: language || undefined,
          model: speechConfig.wispr.speechModel,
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
          fail('Groq found no speech. Try again a little closer to the microphone.');
          return;
        }
      } catch (groqError) {
        if (runId !== runIdRef.current) return;
        fail(groqError instanceof Error ? groqError.message : 'Groq transcription failed.');
        return;
      }
    } else {
      // Quick is English only. Other languages use the small multilingual model.
      const order: ModelId[] =
        language && language !== 'en'
          ? ['global']
          : prefs.modelId === 'quick'
            ? ['quick', 'global']
            : ['global', 'quick'];
      if (!clientRef.current) clientRef.current = new WhisperClient();
      const client = clientRef.current;

      // Try the chosen model first. If it returns nothing (or fails), try the other
      // small model once before reporting that no speech was found.
      for (let index = 0; index < order.length; index += 1) {
        if (runId !== runIdRef.current) return;
        const model = MODELS[order[index]];
        setBusyText(index === 0 ? 'Transcribing…' : 'Trying the other speech model…');
        try {
          const transcript = await client.transcribe(samples, model.repo, language || model.language, {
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
          lastError = transcribeError instanceof Error ? transcribeError.message : 'Transcription failed.';
        }
      }

      if (runId !== runIdRef.current) return;

      if (!cleaned) {
        fail(lastError || 'No speech was found.');
        return;
      }
    }

    const atrium = normalizeAtriumPrefs(readLocalAtriumPrefs());
    const atriumCommand = extractAtriumCommand(cleaned);
    if (atrium.atriumUnlocked && atrium.atriumEnabled && atriumCommand) {
      setBusyText('Asking Atrium…');
      try {
        const answer = await askAtrium(atriumCommand, atrium, groqKey, speechConfig.wispr.chatModel);
        if (runId !== runIdRef.current) return;
        if (atrium.atriumSpeak) speakAtrium(answer.reply, atrium);
        void addHistory(api, answer.reply);
        await deliverToClipboard(answer.reply, runId);
        return;
      } catch (atriumError) {
        if (runId === runIdRef.current) {
          fail(atriumError instanceof Error ? atriumError.message : 'Atrium did not answer.');
        }
        return;
      }
    }

    let styled: string;
    try {
      setBusyText('Finishing the text…');
      styled =
        (await shapeTranscript(cleaned, {
          mode: speechConfig.wispr.mode,
          targetLanguage: speechConfig.wispr.targetLanguage,
          hindiScript: speechConfig.wispr.hindiScript,
          spellings: speechConfig.wispr.spellings,
          groqKey,
          textModel: speechConfig.wispr.textModel,
          localStyle: prefs.style,
        })) || applyStyle(cleaned, prefs.style) || cleaned;
    } catch (shapeError) {
      if (runId === runIdRef.current) {
        fail(shapeError instanceof Error ? shapeError.message : 'Could not finish the text.');
      }
      return;
    }
    if (runId !== runIdRef.current) return;
    void addHistory(api, styled);
    await deliverToClipboard(styled, runId);
  }

  // Put the text straight in the clipboard. No review box opens.
  async function deliverToClipboard(value: string, runId: number): Promise<void> {
    const textValue = value.trim();
    if (!textValue) {
      fail('There is no text to copy.');
      return;
    }
    try {
      if (api?.copyText) {
        const copiedOk = await api.copyText(textValue);
        if (!copiedOk) throw new Error('Copy failed.');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textValue);
      } else {
        fallbackCopy(textValue);
      }
    } catch {
      if (runId === runIdRef.current) fail('Copy failed. The text is saved in the clipboard list.');
      return;
    }
    if (runId !== runIdRef.current) return;
    close();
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
    setBusyText('Transcribing…');
    setBothPhase('requesting');

    if (hasNativeRecorder()) {
      const { recording, reason } = await startNativePcmRecording();
      if (!recording) {
        if (reason === 'permission') {
          try {
            await api?.requestMicPermission?.();
          } catch {
            // The system permission prompt may not be available.
          }
          fail('Allow the microphone for OpenWisper, then tap the mic again.');
        } else {
          fail('The microphone could not start. Check that no other app is using it.');
        }
        return;
      }
      if (runId !== runIdRef.current || getPhase() !== 'requesting') {
        recording.cancel();
        return;
      }
      setMicAllowedLocal(true);
      pcmRef.current = recording;
      analyserRef.current = null;
      recStartRef.current = performance.now();
      setElapsedMs(0);
      if (timerIdRef.current !== null) window.clearInterval(timerIdRef.current);
      timerIdRef.current = window.setInterval(() => {
        setElapsedMs(performance.now() - recStartRef.current);
      }, 100);
      setBothPhase('recording');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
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
      setBothPhase('recording');
    } catch {
      if (runId === runIdRef.current) fail('The microphone could not start recording.');
    }
  }

  async function stopRecording(): Promise<void> {
    if (getPhase() !== 'recording') return;
    stopTimer();
    setBusyText('Transcribing…');
    setBothPhase('processing');

    const recording = pcmRef.current;
    pcmRef.current = null;
    analyserRef.current = null;
    streamRef.current = null;
    if (!recording) {
      fail('No audio was captured.');
      return;
    }

    const runId = runIdRef.current;
    let samples: Float32Array;
    try {
      samples = await recording.stop();
    } catch {
      fail('The recording could not be finished.');
      return;
    }

    if (runId !== runIdRef.current) return;
    if (!samples.length) {
      fail('No audio was captured.');
      return;
    }
    const prepared = prepareSpeechSamples(samples);
    if (prepared.silent) {
      fail('Only silence was recorded. Check that nothing blocks the microphone, then try again.');
      return;
    }
    if (prepared.durationSec < 0.35) {
      fail('That was too short.');
      return;
    }
    void transcribeSamples(runId, prepared.samples);
  }

  async function confirmAndCopy(): Promise<void> {
    const value = text.trim();
    if (!value) return;
    try {
      if (api?.copyText) {
        const copiedOk = await api.copyText(text);
        if (!copiedOk) throw new Error('Copy failed.');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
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
      void stopRecording();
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
              <Waveform
                phase="recording"
                analyserRef={analyserRef}
                levelSource={() => pcmRef.current?.getLevel?.() ?? 0}
              />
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
            <p>{busyText}</p>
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
