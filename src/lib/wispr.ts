import { applyStyle, sanitizeTranscript, STYLE_LIST } from './cleanup';
import type { CleanupMode } from './cleanup';
import { cleanGroqKey, GroqError } from './groq';

/**
 * Dictation modes, model catalog, spellings and prompts.
 * Portions adapted from Wispr (https://github.com/DeepuExplainsAi/ALWAYSWISPR),
 * Copyright 2026 Deepu Gupta, licensed under the Apache License, Version 2.0.
 * See THIRD_PARTY_NOTICES.md.
 */

export type WisprMode = 'write' | 'polish' | 'translate';

export interface ModelOption {
  id: string;
  label: string;
  note: string;
}

export const WISPR_MODES: { id: WisprMode; label: string; hint: string }[] = [
  { id: 'write', label: 'Write', hint: 'Keep the words you spoke, with basic punctuation.' },
  { id: 'polish', label: 'Polish', hint: 'Clean up filler, fixes and punctuation with Groq.' },
  { id: 'translate', label: 'Translate', hint: 'Translate what you said into the language you pick.' },
];

export const SPEECH_MODELS: ModelOption[] = [
  { id: 'whisper-large-v3', label: 'Whisper Large v3', note: 'Most accurate, best for fast speech' },
  { id: 'whisper-large-v3-turbo', label: 'Whisper v3 Turbo', note: 'Fastest' },
];

export const TEXT_MODELS: ModelOption[] = [
  { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B', note: 'Best for Hinglish, translate and chat (default)' },
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', note: 'Backup when the default hits its limit' },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', note: 'Fastest replies' },
  { id: 'qwen/qwen3.6-27b', label: 'Qwen 3.6 27B', note: 'Strong multilingual' },
];

export const TEXT_MODEL_FALLBACKS = [
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3.6-27b',
];

export const TARGET_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hinglish', label: 'Hinglish' },
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'bn', label: 'Bengali' },
  { code: 'ta', label: 'Tamil' },
  { code: 'te', label: 'Telugu' },
  { code: 'mr', label: 'Marathi' },
  { code: 'gu', label: 'Gujarati' },
  { code: 'kn', label: 'Kannada' },
  { code: 'ml', label: 'Malayalam' },
  { code: 'pa', label: 'Punjabi' },
  { code: 'ur', label: 'Urdu' },
  { code: 'ne', label: 'Nepali' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'ru', label: 'Russian' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'ar', label: 'Arabic' },
  { code: 'id', label: 'Indonesian' },
];

export interface WisprPrefs {
  mode: WisprMode;
  targetLanguage: string;
  hindiScript: boolean;
  spellings: string;
  speechModel: string;
  textModel: string;
  chatModel: string;
}

export const DEFAULT_WISPR_PREFS: WisprPrefs = {
  mode: 'polish',
  targetLanguage: 'en',
  hindiScript: false,
  spellings: '',
  speechModel: 'whisper-large-v3',
  textModel: 'qwen/qwen3.8-27b',
  chatModel: 'qwen/qwen3.8-27b',
};

const WISPR_PREFS_KEY = 'openwisper.wispr.v1';

export function normalizeMode(value: unknown): WisprMode {
  return value === 'write' || value === 'translate' || value === 'polish' ? value : 'polish';
}

export function normalizeTargetLanguage(value: unknown): string {
  if (typeof value !== 'string') return 'en';
  const code = value.trim().toLowerCase();
  return TARGET_LANGUAGES.some((item) => item.code === code) ? code : 'en';
}

export function normalizeSpellings(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').slice(0, 4000);
}

export function normalizeSpeechModel(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_WISPR_PREFS.speechModel;
  const id = value.trim();
  return SPEECH_MODELS.some((item) => item.id === id) ? id : DEFAULT_WISPR_PREFS.speechModel;
}

export function normalizeTextModel(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_WISPR_PREFS.textModel;
  const id = value.trim();
  if (!/^[a-z0-9][a-z0-9._/-]{1,79}$/i.test(id)) return DEFAULT_WISPR_PREFS.textModel;
  return id;
}

export function normalizeWisprPrefs(input: Partial<WisprPrefs> | null | undefined): WisprPrefs {
  const source = input && typeof input === 'object' ? input : {};
  return {
    mode: normalizeMode(source.mode),
    targetLanguage: normalizeTargetLanguage(source.targetLanguage),
    hindiScript: typeof source.hindiScript === 'boolean' ? source.hindiScript : false,
    spellings: normalizeSpellings(source.spellings),
    speechModel: normalizeSpeechModel(source.speechModel),
    textModel: normalizeTextModel(source.textModel),
    chatModel: normalizeTextModel(source.chatModel),
  };
}

export function readLocalWisprPrefs(): WisprPrefs {
  try {
    const raw = window.localStorage.getItem(WISPR_PREFS_KEY);
    if (!raw) return { ...DEFAULT_WISPR_PREFS };
    return normalizeWisprPrefs(JSON.parse(raw) as Partial<WisprPrefs>);
  } catch {
    return { ...DEFAULT_WISPR_PREFS };
  }
}

export function writeLocalWisprPrefs(patch: Partial<WisprPrefs>): WisprPrefs {
  const next = normalizeWisprPrefs({ ...readLocalWisprPrefs(), ...patch });
  try {
    window.localStorage.setItem(WISPR_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Local storage is optional.
  }
  return next;
}

export function targetLanguageName(code: string): string {
  if (code === 'hinglish') return 'Hinglish';
  return TARGET_LANGUAGES.find((item) => item.code === code)?.label.replace(/\s*\(.*\)$/, '') ?? 'English';
}

/** Apply the "heard = correct" spellings list. */
export function applySpellings(text: string, spellings: string): string {
  let out = text;
  for (const line of normalizeSpellings(spellings).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const index = trimmed.indexOf('=');
    const heard = trimmed.slice(0, index).trim();
    const correct = trimmed.slice(index + 1).trim();
    if (!heard || !correct) continue;
    const pattern = heard
      .split(/\s+/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+');
    try {
      out = out.replace(new RegExp(`(?<![\\w])${pattern}(?![\\w])`, 'gi'), correct);
    } catch {
      // A pattern that cannot be built is skipped.
    }
  }
  return out;
}

const FORMAT = ' Return only the final text: no explanations, no markdown, no surrounding quotes.';
const GUARD = ' Never add facts, never answer questions, never reword more than needed.';

function languageInstruction(hindiScript: boolean): string {
  return hindiScript
    ? ' Write Hindi in Devanagari script (हिन्दी), keeping common English words in English letters.'
    : ' Write Hindi or Urdu words in Roman letters the way people type Hinglish on chat apps, keeping English words in English. Every other language keeps its own script.';
}

function polishPrompt(hindiScript: boolean): string {
  return (
    'You turn dictated speech into clean, well-organised text. Fix filler words, false starts and punctuation.' +
    ' Keep the speaker\'s meaning, tone, language and script exactly. Never translate.' +
    languageInstruction(hindiScript) +
    ' Example: "hey I wanted to check if you are free tomorrow at 5 no actually 8 pm" -> "Hey, I wanted to check if you are free tomorrow at 8 PM."' +
    FORMAT +
    GUARD
  );
}

const WRITE_PROMPT =
  'Keep the dictated text exactly as spoken. Only fix basic punctuation and filler words that break a sentence; do not reword, add or remove meaning.' +
  FORMAT +
  GUARD;

function translatePrompt(target: string, hindiScript: boolean): string {
  if (target === 'hinglish') {
    return (
      'Translate the dictated text into natural Hinglish (Hindi in Roman letters mixed with normal English words). ' +
      'Keep the tone and meaning.' +
      FORMAT +
      GUARD
    );
  }
  const name = targetLanguageName(target);
  const script =
    target === 'hi' && hindiScript
      ? ' Use Devanagari script for Hindi.'
      : target === 'hi'
        ? ' Use Devanagari script for Hindi.'
        : ` Use the native script of ${name}.`;
  return `Translate the dictated text into ${name}. Keep it natural and fluent, with the same tone.${script}${FORMAT}${GUARD}`;
}

const CHAT_SYSTEM =
  'You are OpenWisper AI, a friendly, sharp assistant inside the OpenWisper dictation app. ' +
  'The user is often mid-task in another app. Give direct, useful answers; short by default, longer only if asked. ' +
  'Use plain text with simple lists; no tables and no markdown symbols like ** or #. ' +
  'Questions are often dictated, so a name may be misspelled; answer for the intended one. ' +
  'When asked to write a message, email or caption, output just that text so it can be inserted. ' +
  'Reply in the same language and style the user writes in (English, Hinglish, Hindi or any other).';

function textModelChain(preferred: string): string[] {
  const chosen = normalizeTextModel(preferred);
  const chain: string[] = [];
  for (const id of [chosen, ...TEXT_MODEL_FALLBACKS]) {
    if (id && !chain.includes(id)) chain.push(id);
  }
  return chain;
}

const GROQ_API_BASE = 'https://api.groq.com/openai/v1';

async function groqChatCompletion(
  key: string,
  model: string,
  messages: { role: 'system' | 'user'; content: string }[],
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${GROQ_API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model, temperature: 0.2, messages }),
    });
  } catch {
    throw new GroqError('Could not reach Groq. Check your internet and try again.');
  }
  if (!response.ok) {
    let detail = '';
    try {
      const data = (await response.json()) as { error?: { message?: string } | string };
      detail = typeof data?.error === 'string' ? data.error : data?.error?.message ?? '';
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
      throw new GroqError('Groq is busy or the limit is reached. Try again in a moment.');
    }
    if (response.status === 404 || (response.status === 400 && /model/.test(low))) {
      throw new GroqError('This Groq model is not available on your key.');
    }
    if (response.status >= 500) {
      throw new GroqError('Groq is busy right now. Try again in a moment.');
    }
    throw new GroqError(detail || `Groq answered with error ${response.status}.`);
  }
  try {
    const data = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const content = data?.choices?.[0]?.message?.content;
    return typeof content === 'string' ? content.trim() : '';
  } catch {
    throw new GroqError('Groq sent a reply that could not be read.');
  }
}

/** Run a text task with a Groq model, falling back to the other free models. */
export async function groqText(
  rawKey: string,
  model: string,
  systemPrompt: string,
  userText: string,
): Promise<string> {
  const key = cleanGroqKey(rawKey);
  if (!key) throw new GroqError('Add your Groq API key in Settings first.', true);
  let lastError: GroqError | null = null;
  for (const candidate of textModelChain(model)) {
    try {
      const result = await groqChatCompletion(key, candidate, [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userText },
      ]);
      if (result) return result;
      lastError = new GroqError('Groq sent an empty reply. Try again.');
    } catch (error) {
      const groqError = error instanceof GroqError ? error : new GroqError('Groq text request failed.');
      if (groqError.auth) throw groqError;
      lastError = groqError;
    }
  }
  throw lastError ?? new GroqError('No Groq text model worked right now. Try again in a moment.');
}

/** Clean, polish or translate a transcript according to the selected mode. */
export async function shapeTranscript(
  rawInput: string,
  options: {
    mode: unknown;
    targetLanguage: unknown;
    hindiScript: unknown;
    spellings: unknown;
    groqKey: string;
    textModel: unknown;
    localStyle?: CleanupMode;
  },
): Promise<string> {
  const raw = sanitizeTranscript(rawInput);
  if (!raw) return '';
  const mode = normalizeMode(options.mode);
  const key = cleanGroqKey(options.groqKey);
  const hindiScript = Boolean(options.hindiScript);
  let out: string;

  if (mode === 'write') {
    out = raw;
    if (key) {
      try {
        out = (await groqText(key, String(options.textModel ?? ''), WRITE_PROMPT, raw)) || raw;
      } catch (error) {
        if (error instanceof GroqError && error.auth) throw error;
        out = raw;
      }
    }
  } else if (mode === 'translate') {
    if (!key) {
      throw new GroqError('Translate needs a Groq API key. Add one in Settings or switch to Polish.');
    }
    const target = normalizeTargetLanguage(options.targetLanguage);
    out = await groqText(key, String(options.textModel ?? ''), translatePrompt(target, hindiScript), raw);
  } else {
    if (key) {
      try {
        out = (await groqText(key, String(options.textModel ?? ''), polishPrompt(hindiScript), raw)) || raw;
      } catch (error) {
        if (error instanceof GroqError && error.auth) throw error;
        out = applyStyle(raw, options.localStyle && options.localStyle !== 'raw' ? options.localStyle : 'clean') || raw;
      }
    } else {
      out = applyStyle(raw, options.localStyle && options.localStyle !== 'raw' ? options.localStyle : 'clean') || raw;
    }
  }

  return applySpellings(out, normalizeSpellings(options.spellings));
}

export async function askAssistant(
  rawKey: string,
  model: string,
  question: string,
): Promise<string> {
  const text = question.trim();
  if (!text) throw new GroqError('Type a question first.');
  const answer = await groqText(rawKey, model, CHAT_SYSTEM, text);
  return answer || 'No reply came back. Try again.';
}

export const LOCAL_STYLES = STYLE_LIST;
