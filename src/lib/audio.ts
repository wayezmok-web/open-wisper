export const TARGET_SAMPLE_RATE = 16_000;

export interface DecodedAudio {
  samples: Float32Array;
  durationSec: number;
}

type AudioContextCtor = typeof AudioContext;
type OfflineAudioContextCtor = typeof OfflineAudioContext;

function getAudioContextCtor(): AudioContextCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const legacy = window as unknown as { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? legacy.webkitAudioContext;
}

function getOfflineAudioContextCtor(): OfflineAudioContextCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const legacy = window as unknown as {
    webkitOfflineAudioContext?: OfflineAudioContextCtor;
  };
  return window.OfflineAudioContext ?? legacy.webkitOfflineAudioContext;
}

/**
 * Decode a recording or uploaded audio file, then mix it down to one channel at 16 kHz.
 * Whisper expects 16 kHz mono audio.
 */
export async function blobToMono16k(blob: Blob): Promise<DecodedAudio> {
  const AudioCtor = getAudioContextCtor();
  const OfflineCtor = getOfflineAudioContextCtor();
  if (!AudioCtor || !OfflineCtor) {
    throw new Error('Web Audio is not supported in this browser.');
  }

  const buffer = await blob.arrayBuffer();
  const audioContext = new AudioCtor();

  try {
    const decoded = await audioContext.decodeAudioData(buffer);
    const durationSec = decoded.duration;
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      throw new Error('The audio is empty or could not be read.');
    }

    const frameCount = Math.max(1, Math.ceil(durationSec * TARGET_SAMPLE_RATE));
    const offline = new OfflineCtor(1, frameCount, TARGET_SAMPLE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);

    const rendered = await offline.startRendering();
    return {
      samples: rendered.getChannelData(0).slice(),
      durationSec,
    };
  } finally {
    try {
      await audioContext.close();
    } catch {
      // Closing an already-closed context is harmless.
    }
  }
}

export function describeAudioError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const name = error instanceof DOMException ? error.name : '';

  if (name === 'EncodingError' || /decode|unable to decode|empty or could not be read/i.test(message)) {
    return 'That audio could not be read. Try an MP3, WAV, M4A, OGG, or WebM file.';
  }
  if (/not supported/i.test(message)) {
    return 'This browser cannot read audio files here. Try Chrome, Edge, Firefox, or Safari.';
  }
  return 'The audio could not be opened. Try a different clip or record with the microphone.';
}
