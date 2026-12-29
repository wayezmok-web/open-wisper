import { env, LogLevel, pipeline } from '@huggingface/transformers';
import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import type { WorkerRequest, WorkerResponse } from './workerProtocol';

// Models are fetched from Hugging Face once, then kept in the browser's Cache Storage.
// Inference runs through ONNX Runtime Web (WASM) inside this worker, never on a server.
env.logLevel = LogLevel.ERROR;
env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;

const scope = self as unknown as {
  postMessage(message: WorkerResponse): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

function post(message: WorkerResponse): void {
  scope.postMessage(message);
}

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  if (/failed to fetch|networkerror|network request|load failed|fetch/i.test(message)) {
    return 'The speech model could not be downloaded. Check your internet connection and try again.';
  }
  if (/out of memory|memory|allocation|out of bounds/i.test(message)) {
    return 'This browser ran out of memory. Close extra tabs, then try again.';
  }
  if (/cross-origin|sharedarraybuffer|worker|webassembly/i.test(message)) {
    return 'The speech engine could not start in this browser. Update your browser, or try the latest Chrome, Edge, or Firefox.';
  }
  const short = message.replace(/\s+/g, ' ').slice(0, 180);
  return `Transcription failed${short ? `: ${short}` : '.'}`;
}

const SAMPLE_RATE = 16000;
const MOONSHINE_CHUNK_SAMPLES = SAMPLE_RATE * 28;

let currentRepo = '';
let currentPipe: AutomaticSpeechRecognitionPipeline | null = null;

async function loadPipeline(repo: string, id: number): Promise<AutomaticSpeechRecognitionPipeline> {
  if (currentPipe && currentRepo === repo) return currentPipe;

  if (currentPipe) {
    try {
      await currentPipe.dispose();
    } catch {
      // Replacing the model is still safe if releasing the old one fails.
    }
    currentPipe = null;
    currentRepo = '';
  }

  post({ type: 'stage', id, stage: 'load' });

  let lastProgress = -1;
  let sawAggregateProgress = false;

  const pipe = await pipeline('automatic-speech-recognition', repo, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (info: { status: string; progress?: number; file?: string }) => {
      if (typeof info.progress !== 'number') return;
      const progress = Math.max(0, Math.min(100, Math.round(info.progress)));

      if (info.status === 'progress_total') {
        sawAggregateProgress = true;
      } else if (
        sawAggregateProgress ||
        info.status !== 'progress' ||
        !info.file ||
        !info.file.endsWith('.onnx')
      ) {
        return;
      }

      if (progress !== lastProgress) {
        lastProgress = progress;
        post({ type: 'progress', id, progress, file: info.file });
      }
    },
  });

  currentPipe = pipe;
  currentRepo = repo;
  return pipe;
}

function textFromOutput(output: { text: string } | { text: string }[]): string {
  return Array.isArray(output) ? output.map((item) => item.text).join(' ') : output.text;
}

async function runModel(
  pipe: AutomaticSpeechRecognitionPipeline,
  audio: Float32Array,
  repo: string,
  language: string | undefined,
): Promise<string> {
  // Moonshine is a small English model built for phones and other low-power
  // devices. It takes raw audio and does not accept Whisper's chunk options,
  // so split long audio into short pieces here.
  if (/moonshine/i.test(repo)) {
    if (audio.length <= MOONSHINE_CHUNK_SAMPLES) {
      return textFromOutput(await pipe(audio));
    }

    const parts: string[] = [];
    for (let start = 0; start < audio.length; start += MOONSHINE_CHUNK_SAMPLES) {
      const slice = audio.subarray(start, Math.min(start + MOONSHINE_CHUNK_SAMPLES, audio.length));
      if (slice.length < SAMPLE_RATE / 10) continue;
      const text = textFromOutput(await pipe(slice)).trim();
      if (text) parts.push(text);
    }
    return parts.join(' ');
  }

  // English-only Whisper checkpoints (repo names ending in `.en`) reject `task`
  // and `language`. Without those options, Whisper transcribes in English; the
  // multilingual model auto-detects the spoken language instead.
  const isEnglishOnly = repo.endsWith('.en');
  const output = await pipe(audio, {
    chunk_length_s: 30,
    stride_length_s: 5,
    ...(language && !isEnglishOnly ? { language, task: 'transcribe' as const } : {}),
  });
  return textFromOutput(output);
}

scope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (!request || request.type !== 'transcribe') return;

  const { id, audio, repo, language } = request;
  const startedAt = performance.now();

  try {
    const pipe = await loadPipeline(repo, id);
    post({ type: 'stage', id, stage: 'transcribe' });

    const text = await runModel(pipe, audio, repo, language);
    post({ type: 'result', id, text, elapsedMs: performance.now() - startedAt });
  } catch (error) {
    console.error('[OpenWisper] speech model error:', error);
    // Drop the broken pipeline so the next attempt starts clean.
    currentPipe = null;
    currentRepo = '';
    post({ type: 'error', id, message: friendlyError(error) });
  }
};
