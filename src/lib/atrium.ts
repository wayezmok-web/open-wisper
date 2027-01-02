import { cleanGroqKey } from './groq';
import { groqText } from './wispr';

/**
 * Permanent Atrium connection and speech controls.
 *
 * Atrium is linked by a built-in access code. The ATRIUM AI gateway checks the
 * code at POST /v1/openwisper. Dictation stays local until a transcript starts
 * with "Atrium" (or "Jarvis"); then the command after the wake word is sent to
 * Atrium. Older one-time codes remain accepted by the gateway.
 */
const ACCESS_CODE_HASH = 'df9d2a65fac831aaf109ee0949db030da1ce767d9a442db5b36ce1aa672b2bc5';
const ATRIUM_LINK_CODE = 'atrium-link-7c4e9f2a1b6d8e3f5a0c';
const ATRIUM_BRIDGE_URL = String(
  (import.meta.env?.VITE_ATRIUM_BRIDGE_URL as string | undefined) ||
    'https://atrium-ai-gateway.wayezmok.workers.dev',
).replace(/\/+$/, '');
const ATRIUM_SUPABASE_URL = 'https://vnrpmxlyisjaxjwmepzo.supabase.co';
const ATRIUM_SUPABASE_ANON_KEY = 'sb_publishable_Z6Ht6vCU_FOv6sT6I-MN8w_pde3GcmA';
const ATRIUM_PREFS_KEY = 'openwisper.atrium.v1';

export const ATRIUM_VOICE_LANGS: { code: string; label: string }[] = [
  { code: 'en-CA', label: 'English (Canada)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'fr-CA', label: 'French (Canada)' },
  { code: 'fr-FR', label: 'French' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'de-DE', label: 'German' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'ar-SA', label: 'Arabic' },
  { code: 'zh-CN', label: 'Chinese (Mandarin)' },
];

export interface AtriumPrefs {
  atriumUnlocked: boolean;
  atriumEnabled: boolean;
  atriumGatewayUrl: string;
  atriumEmail: string;
  atriumAccessCode: string;
  atriumRefreshToken: string;
  atriumSpeak: boolean;
  atriumVoiceLang: string;
  atriumVoiceName: string;
  atriumVoiceVolume: number;
  atriumVoiceRate: number;
  atriumVoicePitch: number;
}

export const DEFAULT_ATRIUM_PREFS: AtriumPrefs = {
  atriumUnlocked: true,
  atriumEnabled: true,
  atriumGatewayUrl: '',
  atriumEmail: '',
  atriumAccessCode: ATRIUM_LINK_CODE,
  atriumRefreshToken: '',
  atriumSpeak: true,
  atriumVoiceLang: 'en-CA',
  atriumVoiceName: '',
  atriumVoiceVolume: 0.9,
  atriumVoiceRate: 1,
  atriumVoicePitch: 1,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cleanString(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function normalizeGatewayUrl(value: unknown): string {
  const raw = cleanString(value, 300);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`.slice(0, 300);
  } catch {
    return '';
  }
}

function normalizeVoiceLang(value: unknown): string {
  const code = cleanString(value, 12);
  return ATRIUM_VOICE_LANGS.some((item) => item.code === code) ? code : DEFAULT_ATRIUM_PREFS.atriumVoiceLang;
}

export function normalizeAtriumPrefs(input: Partial<AtriumPrefs> | null | undefined): AtriumPrefs {
  const source = input && typeof input === 'object' ? input : {};
  const volume = Number(source.atriumVoiceVolume);
  const rate = Number(source.atriumVoiceRate);
  const pitch = Number(source.atriumVoicePitch);
  return {
    // The connection is permanent and built into this build.
    atriumUnlocked: true,
    atriumEnabled: true,
    atriumGatewayUrl: normalizeGatewayUrl(source.atriumGatewayUrl),
    atriumEmail: cleanString(source.atriumEmail, 200),
    atriumAccessCode: ATRIUM_LINK_CODE,
    atriumRefreshToken: cleanString(source.atriumRefreshToken, 4000),
    atriumSpeak: source.atriumSpeak !== false,
    atriumVoiceLang: normalizeVoiceLang(source.atriumVoiceLang),
    atriumVoiceName: cleanString(source.atriumVoiceName, 200),
    atriumVoiceVolume: Number.isFinite(volume)
      ? clamp(volume, 0, 1)
      : DEFAULT_ATRIUM_PREFS.atriumVoiceVolume,
    atriumVoiceRate: Number.isFinite(rate) ? clamp(rate, 0.5, 2) : DEFAULT_ATRIUM_PREFS.atriumVoiceRate,
    atriumVoicePitch: Number.isFinite(pitch) ? clamp(pitch, 0, 2) : DEFAULT_ATRIUM_PREFS.atriumVoicePitch,
  };
}

export function readLocalAtriumPrefs(): AtriumPrefs {
  try {
    const raw = window.localStorage.getItem(ATRIUM_PREFS_KEY);
    if (!raw) return { ...DEFAULT_ATRIUM_PREFS };
    return normalizeAtriumPrefs(JSON.parse(raw) as Partial<AtriumPrefs>);
  } catch {
    return { ...DEFAULT_ATRIUM_PREFS };
  }
}

export function writeLocalAtriumPrefs(patch: Partial<AtriumPrefs>): AtriumPrefs {
  const next = normalizeAtriumPrefs({ ...readLocalAtriumPrefs(), ...patch });
  try {
    window.localStorage.setItem(ATRIUM_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Local storage is optional.
  }
  return next;
}

/** Returns the command after "Atrium" or "Jarvis". Empty when the wake word is absent. */
export function extractAtriumCommand(transcript: string): string {
  const match = /^\s*(?:(?:hey|ok|okay)\s+)?(?:atrium|jarvis)\b[\s,.:;!?-]*(.*)$/i.exec(
    String(transcript || '').trim(),
  );
  return match ? (match[1] || '').trim() : '';
}

interface BridgeError {
  code?: unknown;
  message?: unknown;
}

interface BridgeReply {
  linked?: unknown;
  reply?: unknown;
  error?: BridgeError | string;
}

function bridgeErrorMessage(data: BridgeReply | null, status: number): string {
  const error = data?.error;
  const code = typeof error === 'object' && error ? String(error.code || '') : '';
  const detail =
    typeof error === 'string'
      ? error
      : typeof error?.message === 'string'
        ? error.message
        : '';
  if (status === 503 || code === 'not_configured') {
    return 'The Atrium gateway is not set up yet. Try again later.';
  }
  if (code === 'too_long') return 'That message is too long for Atrium. Make it shorter.';
  if (status === 429 || code === 'budget_exceeded' || code === 'rate_limited') {
    return 'Atrium is busy right now. Try again in a moment.';
  }
  return detail || 'Atrium could not answer. Try again.';
}

async function callBridge(body: Record<string, unknown>): Promise<{ response: Response; data: BridgeReply | null }> {
  let response: Response;
  try {
    response = await fetch(`${ATRIUM_BRIDGE_URL}/v1/openwisper`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach Atrium. Check your internet and try again.');
  }
  const data = (await response.json().catch(() => null)) as BridgeReply | null;
  return { response, data };
}

export async function verifyAccessCode(code: string): Promise<boolean> {
  const value = code.trim();
  if (!value) return false;

  // Older fixed access code, checked offline when SHA-256 is available.
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      const digest = await subtle.digest('SHA-256', new TextEncoder().encode(value));
      const hex = Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('');
      if (hex === ACCESS_CODE_HASH) return true;
    }
  } catch {
    // Use the gateway check below.
  }

  const { response, data } = await callBridge({ code: value, verify: true });
  if (response.ok) return data?.linked === true;
  if (response.status === 401) return false;
  throw new Error(bridgeErrorMessage(data, response.status));
}

async function accessCodeReply(message: string, code: string): Promise<string> {
  const { response, data } = await callBridge({ code, message });
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Atrium did not accept the access code. Create a new code in ATRIUM and save it here.');
    }
    throw new Error(bridgeErrorMessage(data, response.status));
  }
  const reply = typeof data?.reply === 'string' ? data.reply.trim() : '';
  if (!reply) throw new Error('Atrium sent an empty reply. Try again.');
  return reply;
}

export interface SpeechVoiceOption {
  name: string;
  lang: string;
}

export function getSpeechVoices(): SpeechVoiceOption[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  try {
    return window.speechSynthesis
      .getVoices()
      .map((voice) => ({ name: voice.name, lang: voice.lang }))
      .filter((voice) => Boolean(voice.name));
  } catch {
    return [];
  }
}

export function speakAtrium(text: string, prefs: AtriumPrefs): boolean {
  const clean = text.trim();
  if (!clean) return false;
  const normalized = normalizeAtriumPrefs(prefs);
  const api = typeof window !== 'undefined' ? window.localflowDesktop : undefined;
  if (api?.speakText) {
    try {
      if (api.speakText({
        text: clean,
        lang: normalized.atriumVoiceLang,
        voiceName: normalized.atriumVoiceName,
        volume: normalized.atriumVoiceVolume,
        rate: normalized.atriumVoiceRate,
        pitch: normalized.atriumVoicePitch,
      })) return true;
    } catch {
      // Fall back to the browser speech system below.
    }
  }
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    return false;
  }
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = normalized.atriumVoiceLang;
    utterance.volume = normalized.atriumVoiceVolume;
    utterance.rate = normalized.atriumVoiceRate;
    utterance.pitch = normalized.atriumVoicePitch;
    const voices = synth.getVoices();
    const chosen =
      voices.find((voice) => voice.name === normalized.atriumVoiceName) ||
      voices.find((voice) => voice.lang.toLowerCase() === normalized.atriumVoiceLang.toLowerCase()) ||
      voices.find((voice) =>
        voice.lang.toLowerCase().startsWith(normalized.atriumVoiceLang.slice(0, 2).toLowerCase()),
      );
    if (chosen) utterance.voice = chosen;
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function stopAtriumSpeech(): void {
  const api = typeof window !== 'undefined' ? window.localflowDesktop : undefined;
  try {
    api?.stopSpeaking?.();
  } catch {
    // Keep going to the browser speech system.
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Speech may not be available.
    }
  }
}

interface SupabaseTokens {
  accessToken: string;
  refreshToken: string;
}

async function supabaseToken(grantType: string, body: Record<string, string>): Promise<SupabaseTokens> {
  let response: Response;
  try {
    response = await fetch(`${ATRIUM_SUPABASE_URL}/auth/v1/token?grant_type=${grantType}`, {
      method: 'POST',
      headers: {
        apikey: ATRIUM_SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach Atrium. Check your internet and try again.');
  }
  const data = (await response.json().catch(() => null)) as
    | {
        access_token?: string;
        refresh_token?: string;
        error_description?: string;
        msg?: string;
        message?: string;
      }
    | null;
  if (!response.ok || !data?.access_token || !data?.refresh_token) {
    const detail = data?.error_description || data?.msg || data?.message || '';
    if (response.status === 400 || response.status === 401) {
      throw new Error(detail || 'Atrium did not accept the sign-in. Check the email and password.');
    }
    throw new Error(detail || 'Atrium sign-in failed. Try again in a moment.');
  }
  return { accessToken: data.access_token, refreshToken: data.refresh_token };
}

export async function signInAtrium(email: string, password: string): Promise<SupabaseTokens> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) throw new Error('Enter your Atrium email and password first.');
  return supabaseToken('password', { email: cleanEmail, password });
}

const ATRIUM_SYSTEM_PROMPT =
  'You are Sirius, the ATRIUM assistant. The user is speaking aloud in OpenWisper. ' +
  'Answer in two to four short sentences of plain text. Do not use Markdown, lists or code unless the user asks for them. ' +
  'State uncertainty clearly. Reply in the same language and style the user writes in.';

function parseChatText(data: unknown): string {
  const value = data as {
    message?: { content?: unknown };
    choices?: { message?: { content?: unknown } }[];
  } | null;
  const direct = value?.message?.content;
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const choice = value?.choices?.[0]?.message?.content;
  if (typeof choice === 'string' && choice.trim()) return choice.trim();
  return '';
}

async function gatewayReply(
  question: string,
  prefs: AtriumPrefs,
  accessToken: string,
): Promise<string> {
  const requestId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `req-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  let response: Response;
  try {
    response = await fetch(`${prefs.atriumGatewayUrl}/v1/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Request-Id': requestId,
      },
      body: JSON.stringify({
        conversationId: `openwisper-${requestId}`,
        task: 'conversation',
        stream: true,
        requestId,
        messages: [
          { role: 'system', content: ATRIUM_SYSTEM_PROMPT },
          { role: 'user', content: question },
        ],
      }),
    });
  } catch {
    throw new Error('Could not reach the Atrium gateway. Check the gateway URL and your internet.');
  }

  if (!response.ok) {
    let detail = '';
    try {
      const data = (await response.json()) as { message?: string; error?: string | { message?: string } };
      detail =
        typeof data?.error === 'string'
          ? data.error
          : data?.error?.message || data?.message || '';
    } catch {
      // The error reply was not JSON.
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error('Atrium did not accept the session. Reconnect your Atrium account in Settings.');
    }
    throw new Error(detail || `Atrium answered with error ${response.status}.`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    const data = await response.json().catch(() => null);
    const reply = parseChatText(data);
    if (!reply) throw new Error('Atrium sent an empty reply. Try again.');
    return reply;
  }

  const raw = await response.text();
  let deltas = '';
  let finalText = '';
  for (const block of raw.split(/\r?\n\r?\n+/)) {
    for (const line of block.split(/\r?\n/)) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      let frame: unknown;
      try {
        frame = JSON.parse(payload);
      } catch {
        continue;
      }
      const event = frame as {
        type?: string;
        delta?: unknown;
        message?: unknown;
        response?: unknown;
      };
      if (event.type === 'delta' && typeof event.delta === 'string') {
        deltas += event.delta;
      } else if (event.type === 'done' && event.response) {
        const done = parseChatText(event.response);
        if (done) finalText = done;
      } else if (event.type === 'error') {
        const detail =
          typeof event.message === 'string'
            ? event.message
            : (event as { error?: { message?: string } }).error?.message || '';
        throw new Error(detail || 'Atrium could not answer. Try again.');
      }
    }
  }
  const reply = (finalText || deltas).trim();
  if (!reply) throw new Error('Atrium sent an empty reply. Try again.');
  return reply;
}

export interface AtriumAnswer {
  reply: string;
  source: 'gateway' | 'groq';
  refreshToken?: string;
}

export async function askAtrium(
  question: string,
  prefsInput: AtriumPrefs,
  groqKey: string,
  chatModel: string,
): Promise<AtriumAnswer> {
  const text = question.trim();
  if (!text) throw new Error('Type a question first.');
  const prefs = normalizeAtriumPrefs(prefsInput);

  if (prefs.atriumAccessCode) {
    const reply = await accessCodeReply(text, prefs.atriumAccessCode);
    return { reply, source: 'gateway' };
  }

  if (prefs.atriumGatewayUrl) {
    if (!prefs.atriumRefreshToken) {
      throw new Error('Connect your Atrium account in Settings first.');
    }
    const tokens = await supabaseToken('refresh_token', { refresh_token: prefs.atriumRefreshToken });
    const reply = await gatewayReply(text, prefs, tokens.accessToken);
    return { reply, source: 'gateway', refreshToken: tokens.refreshToken };
  }

  const key = cleanGroqKey(groqKey);
  if (!key) {
    throw new Error('Add your Groq API key in Settings, or connect your Atrium gateway.');
  }
  const reply = await groqText(key, chatModel, ATRIUM_SYSTEM_PROMPT, text);
  return { reply: reply || 'Atrium sent an empty reply. Try again.', source: 'groq' };
}
