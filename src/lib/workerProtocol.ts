export interface TranscribeRequest {
  type: 'transcribe';
  id: number;
  audio: Float32Array;
  repo: string;
  language?: string;
}

export type WorkerRequest = TranscribeRequest;

export type WorkerResponse =
  | { type: 'stage'; id: number; stage: 'load' | 'transcribe' }
  | { type: 'progress'; id: number; progress: number; file?: string }
  | { type: 'result'; id: number; text: string; elapsedMs: number }
  | { type: 'error'; id: number; message: string };
