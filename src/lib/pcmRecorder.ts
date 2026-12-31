export const PCM_TARGET_RATE = 16_000;

type AudioContextCtor = typeof AudioContext;

export interface PcmRecording {
  /** Live analyser for the waveform. Null when the Android native recorder is used. */
  analyser: AnalyserNode | null;
  /** Current microphone level (0 to 1) when there is no analyser. */
  getLevel?: () => number;
  /** Stop capture and return mono 16 kHz samples. Also stops the stream tracks. */
  stop: () => Float32Array | Promise<Float32Array>;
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

function androidApi(): OpenWisperDesktopApi | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.localflowDesktop;
}

/** True when the Android app has the native microphone recorder. */
export function hasNativeRecorder(): boolean {
  const api = androidApi();
  return Boolean(api?.startNativeRecording && api?.stopNativeRecording);
}

function decodePcmBase64(base64: string, sampleRate: number): Float32Array {
  let binary = '';
  try {
    binary = window.atob(base64);
  } catch {
    return new Float32Array(0);
  }
  const count = Math.floor(binary.length / 2);
  const floats = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const low = binary.charCodeAt(index * 2);
    const high = binary.charCodeAt(index * 2 + 1);
    const value = ((low | (high << 8)) << 16) >> 16;
    floats[index] = value / 32768;
  }
  return resampleTo16k(floats, sampleRate);
}

/**
 * Start the Android native microphone recorder. This bypasses WebView audio
 * capture, which can give silence on some phones. Returns the reason when it
 * cannot start ("permission" or "unavailable").
 */
export async function startNativePcmRecording(): Promise<{
  recording: PcmRecording | null;
  reason: string;
}> {
  const api = androidApi();
  if (!api?.startNativeRecording || !api.stopNativeRecording) {
    return { recording: null, reason: 'unavailable' };
  }
  let started: NativeRecorderStartResult | undefined;
  try {
    started = await api.startNativeRecording();
  } catch {
    started = undefined;
  }
  if (!started?.ok) {
    return { recording: null, reason: started?.reason || 'unavailable' };
  }

  let finished = false;
  const recording: PcmRecording = {
    analyser: null,
    getLevel: () => {
      try {
        return Number(api.getNativeRecorderLevel?.() ?? 0);
      } catch {
        return 0;
      }
    },
    stop: async () => {
      if (finished) return new Float32Array(0);
      finished = true;
      let result: NativeRecorderStopResult | undefined;
      try {
        result = await api.stopNativeRecording?.();
      } catch {
        result = undefined;
      }
      if (!result?.ok || !result.base64) return new Float32Array(0);
      return decodePcmBase64(result.base64, result.sampleRate || PCM_TARGET_RATE);
    },
    cancel: () => {
      if (finished) return;
      finished = true;
      try {
        api.cancelNativeRecording?.();
      } catch {
        // The recorder may already be closed.
      }
    },
  };
  return { recording, reason: '' };
}

export interface PreparedSpeech {
  samples: Float32Array;
  durationSec: number;
  peak: number;
  silent: boolean;
}

/**
 * Trim silence at the start and end, then even out the level so quiet speech
 * is easier for the speech model to hear.
 */
export function prepareSpeechSamples(input: Float32Array, sampleRate = PCM_TARGET_RATE): PreparedSpeech {
  if (!input.length) {
    return { samples: input, durationSec: 0, peak: 0, silent: true };
  }

  let peak = 0;
  for (let index = 0; index < input.length; index += 1) {
    const value = Math.abs(input[index]);
    if (value > peak) peak = value;
  }

  if (peak < 0.0015) {
    return { samples: input, durationSec: input.length / sampleRate, peak, silent: true };
  }

  const threshold = Math.max(0.0015, peak * 0.04);
  let start = 0;
  while (start < input.length && Math.abs(input[start]) < threshold) start += 1;
  let end = input.length - 1;
  while (end > start && Math.abs(input[end]) < threshold) end -= 1;

  const pad = Math.round(sampleRate * 0.12);
  start = Math.max(0, start - pad);
  end = Math.min(input.length - 1, end + pad);

  const trimmed = input.slice(start, end + 1);
  const gain = Math.min(8, 0.9 / peak);
  const out = new Float32Array(trimmed.length);
  for (let index = 0; index < trimmed.length; index += 1) {
    const value = trimmed[index] * gain;
    out[index] = Math.max(-1, Math.min(1, value));
  }

  return { samples: out, durationSec: out.length / sampleRate, peak, silent: false };
}
