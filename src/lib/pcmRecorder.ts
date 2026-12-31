export const PCM_TARGET_RATE = 16_000;

type AudioContextCtor = typeof AudioContext;

export interface PcmRecording {
  analyser: AnalyserNode;
  /** Stop capture and return mono 16 kHz samples. Also stops the stream tracks. */
  stop: () => Float32Array;
  /** Stop capture and drop the audio. Also stops the stream tracks. */
  cancel: () => void;
}

function getAudioContextCtor(): AudioContextCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const legacy = window as unknown as { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? legacy.webkitAudioContext;
}

/** Mix one Float32 channel down to 16 kHz mono. */
export function resampleTo16k(samples: Float32Array, fromRate: number): Float32Array {
  if (!samples.length) return samples;
  if (!Number.isFinite(fromRate) || fromRate <= 0 || Math.abs(fromRate - PCM_TARGET_RATE) < 1) {
    return samples;
  }

  const ratio = fromRate / PCM_TARGET_RATE;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);

  if (ratio > 1) {
    // Average each group of input samples to avoid aliasing when downsampling.
    for (let index = 0; index < outLength; index += 1) {
      const start = Math.floor(index * ratio);
      const end = Math.min(samples.length, Math.max(start + 1, Math.floor((index + 1) * ratio)));
      let sum = 0;
      for (let cursor = start; cursor < end; cursor += 1) sum += samples[cursor];
      out[index] = sum / (end - start);
    }
  } else {
    for (let index = 0; index < outLength; index += 1) {
      const position = index * ratio;
      const left = Math.floor(position);
      const right = Math.min(samples.length - 1, left + 1);
      const fraction = position - left;
      out[index] = samples[left] * (1 - fraction) + samples[right] * fraction;
    }
  }

  return out;
}

/**
 * Record straight from the microphone stream as raw PCM through the Web Audio API.
 * This avoids MediaRecorder format and decode differences between browsers and
 * Android WebView. Whisper needs 16 kHz mono Float32 samples.
 */
export async function startPcmRecording(stream: MediaStream): Promise<PcmRecording> {
  const AudioCtor = getAudioContextCtor();
  if (!AudioCtor) {
    throw new Error('Web Audio is not supported here.');
  }

  const context = new AudioCtor();
  if (context.state === 'suspended') {
    try {
      await context.resume();
    } catch {
      // Capture still works on most systems even if resume fails.
    }
  }

  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.8;
  source.connect(analyser);

  const processor = context.createScriptProcessor(4096, 1, 1);
  const mute = context.createGain();
  mute.gain.value = 0;
  source.connect(processor);
  processor.connect(mute);
  mute.connect(context.destination);

  const chunks: Float32Array[] = [];
  let closed = false;

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    if (closed) return;
    const input = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));
  };

  function teardown(): void {
    if (closed) return;
    closed = true;
    processor.onaudioprocess = null;
    try {
      processor.disconnect();
    } catch {
      // Already disconnected.
    }
    try {
      source.disconnect();
    } catch {
      // Already disconnected.
    }
    try {
      mute.disconnect();
    } catch {
      // Already disconnected.
    }
    stream.getTracks().forEach((track) => track.stop());
    void context.close().catch(() => undefined);
  }

  return {
    analyser,
    stop(): Float32Array {
      const rate = context.sampleRate || 48_000;
      teardown();
      const total = chunks.reduce((count, chunk) => count + chunk.length, 0);
      const merged = new Float32Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.length;
      }
      return resampleTo16k(merged, rate);
    },
    cancel(): void {
      teardown();
      chunks.length = 0;
    },
  };
}
