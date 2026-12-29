import type { WorkerRequest, WorkerResponse } from './workerProtocol';

export type ClientStage = 'load' | 'download' | 'transcribe';

export interface TranscribeCallbacks {
  onStage: (stage: ClientStage) => void;
  onProgress: (progress: number) => void;
}

interface PendingRequest {
  id: number;
  callbacks: TranscribeCallbacks;
  resolve: (text: string) => void;
  reject: (error: Error) => void;
}

/**
 * Small wrapper around the Whisper web worker.
 * One transcription runs at a time, which keeps memory use predictable.
 */
export class WhisperClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending: PendingRequest | null = null;

  private getWorker(): Worker {
    if (this.worker) return this.worker;

    const worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.handleMessage(event.data);
    worker.onerror = () => {
      const pending = this.pending;
      this.pending = null;
      this.worker?.terminate();
      this.worker = null;
      pending?.reject(
        new Error('The speech engine stopped unexpectedly. Reload the page and try again.'),
      );
    };
    this.worker = worker;
    return worker;
  }

  private handleMessage(message: WorkerResponse): void {
    const pending = this.pending;
    if (!pending || message.id !== pending.id) return;

    switch (message.type) {
      case 'stage':
        pending.callbacks.onStage(message.stage === 'transcribe' ? 'transcribe' : 'load');
        break;
      case 'progress':
        pending.callbacks.onStage('download');
        pending.callbacks.onProgress(message.progress);
        break;
      case 'result':
        this.pending = null;
        pending.resolve(message.text);
        break;
      case 'error':
        this.pending = null;
        pending.reject(new Error(message.message));
        break;
    }
  }

  transcribe(
    audio: Float32Array,
    repo: string,
    language: string | undefined,
    callbacks: TranscribeCallbacks,
  ): Promise<string> {
    if (this.pending) {
      return Promise.reject(new Error('A transcription is already running. Please wait for it to finish.'));
    }

    const id = this.nextId;
    this.nextId += 1;

    let worker: Worker;
    try {
      worker = this.getWorker();
    } catch (error) {
      console.error('[OpenWisper] could not create speech worker:', error);
      return Promise.reject(
        new Error('The speech engine could not start in this browser. Try Chrome, Edge, or Firefox.'),
      );
    }

    return new Promise<string>((resolve, reject) => {
      this.pending = { id, callbacks, resolve, reject };
      const request: WorkerRequest = { type: 'transcribe', id, audio, repo, language };

      try {
        // The audio buffer is copied to the worker instead of cloned, then released here.
        worker.postMessage(request, [audio.buffer]);
      } catch (error) {
        this.pending = null;
        reject(error instanceof Error ? error : new Error('Could not send audio to the speech engine.'));
      }
    });
  }

  dispose(): void {
    const pending = this.pending;
    this.pending = null;
    this.worker?.terminate();
    this.worker = null;
    pending?.reject(new Error('Transcription was cancelled.'));
  }
}
