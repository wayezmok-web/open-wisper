export const GROQ_CONSOLE_URL = 'https://console.groq.com/keys';
const GROQ_API_BASE = 'https://api.groq.com/openai/v1';
const GROQ_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'];
const LOCAL_KEY = 'openwisper.groqKey.v1';

export class GroqError extends Error {
  auth: boolean;

  constructor(message: string, auth = false) {
    super(message);
    this.name = 'GroqError';
    this.auth = auth;
  }
}

/** Clean a pasted key: remove spaces, quotes, zero-width characters and a Bearer prefix. */
export function cleanGroqKey(input: unknown): string {
  if (typeof input !== 'string') return '';
  let key = input.replace(/\\_/g, '_');
  key = key.replace(/[\s\u200B-\u200F\u2060\uFEFF\u00A0"'`“”‘’<>]/g, '');
  if (/^bearer/i.test(key)) key = key.slice(6);
  const start = key.indexOf('gsk_');
  if (start > 0) key = key.slice(start);
  return key.replace(/[^\x21-\x7e]/g, '');
}

export function readLocalGroqKey(): string {
  try {
    return cleanGroqKey(window.localStorage.getItem(LOCAL_KEY) ?? '');
  } catch {
    return '';
  }
}

export function writeLocalGroqKey(key: string): void {
  try {
    const clean = cleanGroqKey(key);
    if (clean) window.localStorage.setItem(LOCAL_KEY, clean);
    else window.localStorage.removeItem(LOCAL_KEY);
  } catch {
    // Local storage is optional.
  }
}

/** Turn 16 kHz mono float samples into a 16-bit PCM WAV file for Groq. */
export function encodeWav(samples: Float32Array, sampleRate = 16_000): Blob {
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const write = (offset: number, text: string): void => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  write(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, dataLength, true);
  let offset = 44;
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(offset, value < 0 ? value * 0x8000 : value * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function verifyGroqKey(rawKey: string): Promise<{ ok: boolean; message: string }> {
  const key = cleanGroqKey(rawKey);
  if (!key) {
    return { ok: false, message: 'Paste your Groq API key first.' };
  }
  let response: Response;
  try {
    response = await fetch(`${GROQ_API_BASE}/models`, {
      headers: { Authorization: `Bearer ${key}` },
    });
  } catch {
    return { ok: false, message: 'Could not reach Groq. Check your internet and try again.' };
  }
  if (response.ok) {
    return { ok: true, message: 'Groq accepted this key. Speech now goes to Groq.' };
  }
  if (response.status === 401) {
    return {
      ok: false,
      message: 'Groq did not accept this key. Check or make a new key at console.groq.com/keys.',
    };
  }
  if (response.status === 403) {
    return { ok: false, message: 'Groq blocked this request (403). Check your account or network.' };
  }
  if (response.status === 429) {
    return { ok: false, message: 'Groq is busy right now. Try the key again in a moment.' };
  }
  return { ok: false, message: `Groq answered with error ${response.status}. Try again.` };
}

export interface GroqTranscribeOptions {
  language?: string;
  prompt?: string;
  model?: string;
  onStage?: (stage: 'upload' | 'fallback') => void;
}

async function requestGroq(
  key: string,
  wav: Blob,
  model: string,
  options: GroqTranscribeOptions,
): Promise<string> {
  const form = new FormData();
  form.append('file', wav, 'speech.wav');
  form.append('model', model);
  form.append('response_format', 'json');
  form.append('temperature', '0');
  if (options.language) form.append('language', options.language);
  if (options.prompt?.trim()) form.append('prompt', options.prompt.trim());

  let response: Response;
  try {
    response = await fetch(`${GROQ_API_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
  } catch {
    throw new GroqError('Could not reach Groq. Check your internet and try again.');
  }

  if (!response.ok) {
    let detail = '';
    try {
      const data = (await response.json()) as { error?: { message?: string } | string };
      detail =
        typeof data?.error === 'string' ? data.error : data?.error?.message ? data.error.message : '';
    } catch {
      // The error reply was not JSON.
    }
    const low = detail.toLowerCase();
    if (response.status === 401) {
      throw new GroqError('Groq did not accept this key. Check or make a new key in Settings.', true);
    }
    if (response.status === 403) {
      throw new GroqError('Groq blocked this request. Check your account or network.', true);
    }
    if (response.status === 429) {
      throw new GroqError(
        /per day|rpd|daily|tpd/.test(low)
          ? 'The free Groq limit for today is used up. Try again tomorrow or remove the key to use the local model.'
          : 'Groq is busy or the limit is reached. Try again in a moment.',
      );
    }
    if (response.status === 413) {
      throw new GroqError('That recording is too long for Groq. Try a shorter one.');
    }
    if (response.status === 404 || (response.status === 400 && /model/.test(low))) {
      throw new GroqError('This Groq speech model is not available on your key.');
    }
    if (response.status === 408 || response.status >= 500) {
      throw new GroqError('Groq is busy right now. Try again in a moment.');
    }
    throw new GroqError(detail || `Groq answered with error ${response.status}.`);
  }

  try {
    const data = (await response.json()) as { text?: unknown };
    return typeof data?.text === 'string' ? data.text : '';
  } catch {
    throw new GroqError('Groq sent a reply that could not be read.');
  }
}

/** Send the recording to Groq with the user's own key. Tries the fast model, then the full one. */
export async function transcribeWithGroq(
  rawKey: string,
  samples: Float32Array,
  options: GroqTranscribeOptions = {},
): Promise<string> {
  const key = cleanGroqKey(rawKey);
  if (!key) throw new GroqError('Add your Groq API key in Settings first.', true);
  if (!samples.length) throw new GroqError('No audio was captured.');

  const wav = encodeWav(samples);
  let lastError: GroqError | null = null;
  const models: string[] = [];
  const chosen = typeof options.model === 'string' ? options.model.trim() : '';
  if (GROQ_MODELS.includes(chosen)) models.push(chosen);
  for (const id of GROQ_MODELS) if (!models.includes(id)) models.push(id);

  for (let index = 0; index < models.length; index += 1) {
    const model = models[index];
    options.onStage?.(index === 0 ? 'upload' : 'fallback');
    try {
      const text = await requestGroq(key, wav, model, options);
      if (text.trim()) return text;
      lastError = new GroqError('Groq found no speech. Try again a little closer to the microphone.');
    } catch (error) {
      const groqError = error instanceof GroqError ? error : new GroqError('Groq transcription failed.');
      if (groqError.auth) throw groqError;
      lastError = groqError;
    }
  }

  throw lastError ?? new GroqError('Groq found no speech. Try again a little closer to the microphone.');
}

/** Fetch the model ids that are live on this Groq account. */
export async function fetchGroqModels(rawKey: string): Promise<string[]> {
  const key = cleanGroqKey(rawKey);
  if (!key) throw new GroqError('Add your Groq API key in Settings first.', true);
  let response: Response;
  try {
    response = await fetch(`${GROQ_API_BASE}/models`, {
      headers: { Authorization: `Bearer ${key}` },
    });
  } catch {
    throw new GroqError('Could not reach Groq. Check your internet and try again.');
  }
  if (!response.ok) {
    if (response.status === 401) {
      throw new GroqError('Groq did not accept this key. Check or make a new key in Settings.', true);
    }
    throw new GroqError(`Groq could not list models (error ${response.status}).`);
  }
  try {
    const data = (await response.json()) as { data?: { id?: unknown }[] };
    return (data?.data ?? [])
      .map((item) => (typeof item?.id === 'string' ? item.id : ''))
      .filter(Boolean);
  } catch {
    throw new GroqError('Groq sent a model list that could not be read.');
  }
}
