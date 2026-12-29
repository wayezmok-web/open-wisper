export type CleanupMode = 'raw' | 'clean' | 'email' | 'bullets';

export const STYLE_LIST: { id: CleanupMode; label: string }[] = [
  { id: 'raw', label: 'Raw' },
  { id: 'clean', label: 'Clean' },
  { id: 'email', label: 'Email' },
  { id: 'bullets', label: 'Bullets' },
];

export const STYLE_INFO: Record<CleanupMode, { label: string; hint: string }> = {
  raw: {
    label: 'Raw',
    hint: 'Exactly what the model heard, with only spacing tidied.',
  },
  clean: {
    label: 'Clean',
    hint: 'Filler words removed, capitals fixed, and spoken punctuation added.',
  },
  email: {
    label: 'Email',
    hint: 'Cleaned up and grouped into short paragraphs, ready to paste into an email.',
  },
  bullets: {
    label: 'Bullets',
    hint: 'Cleaned up and split into one bullet per sentence for fast notes.',
  },
};

const FILLER_RE = /\b(?:u+m+|u+h+|e+r+m?|a+h+|h+m+|m+h+m+|you know|i mean)\b[,]?/gi;

// Multi-word commands must come before their single-word counterparts.
const SPOKEN_PUNCTUATION: [RegExp, string][] = [
  [/\b(?:new|next)\s+paragraph\b/gi, '\n\n'],
  [/\bnew\s+line\b/gi, '\n'],
  [/\bfull\s+stop\b/gi, '.'],
  [/\bquestion\s+mark\b/gi, '?'],
  [/\bexclamation\s+(?:mark|point)\b/gi, '!'],
  [/\bsemicolon\b/gi, ';'],
  [/\bcolon\b/gi, ':'],
  [/\bcomma\b/gi, ','],
  [/\bopen\s+(?:parenthesis|paren|bracket)\b/gi, '('],
  [/\bclose\s+(?:parenthesis|paren|bracket)\b/gi, ')'],
  [/\bopen\s+quote\b/gi, '“'],
  [/\bclose\s+quote\b/gi, '”'],
  [/\bellipsis\b/gi, '…'],
  [/\bperiod\b/gi, '.'],
];

const ABBREVIATION_RE =
  /\b(?:e\.g\.|i\.e\.|U\.S\.|U\.K\.|a\.m\.|p\.m\.|Mr\.|Mrs\.|Ms\.|Dr\.|Prof\.|Sr\.|Jr\.|St\.|vs\.)/g;

/** Remove non-speech markers that Whisper sometimes emits for silence. */
export function sanitizeTranscript(input: string): string {
  return input
    .replace(/\[(?:BLANK_AUDIO|SILENCE|MUSIC|APPLAUSE|LAUGHTER|INAUDIBLE)\]/gi, ' ')
    .replace(/\((?:silence|music|inaudible)\)/gi, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function tidySpacing(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+([,.;:!?…])/g, '$1')
    .replace(/([,;:!?])(?=[A-Za-z])/g, '$1 ')
    .replace(/([.!?])(?=[A-Z])/g, '$1 ')
    .replace(/^[\s,;:.!?]+/, '')
    .trim();
}

function fixPronouns(input: string): string {
  return input
    .replace(/\bi\b/g, 'I')
    .replace(/\bi'(m|ll|ve|d|re)\b/gi, (_match, tail: string) => `I'${tail.toLowerCase()}`);
}

function capitalizeSentences(input: string): string {
  return input.replace(
    /(^|[.!?…]\s+|\n+)([a-z])/g,
    (_match, lead: string, letter: string) => lead + letter.toUpperCase(),
  );
}

function ensureEndPunctuation(input: string): string {
  const text = input.trim();
  if (!text) return '';
  const last = text[text.length - 1];
  if (/[.!?:;…]/.test(last)) return text;
  if (last === ',') return `${text.slice(0, -1)}.`;
  return `${text}.`;
}

function cleanBase(input: string): string {
  let text = sanitizeTranscript(input);
  if (!text) return '';

  for (const [pattern, replacement] of SPOKEN_PUNCTUATION) {
    text = text.replace(pattern, replacement);
  }

  text = text.replace(FILLER_RE, ' ');
  text = tidySpacing(text);
  if (!text) return '';

  text = fixPronouns(text);
  text = capitalizeSentences(text);
  return ensureEndPunctuation(text);
}

/** Split text into sentences without breaking common abbreviations. */
export function splitSentences(input: string): string[] {
  const protectedText = input.replace(ABBREVIATION_RE, (match) => {
    return match.replace(/\./g, '\u0001');
  });

  return protectedText
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((part) => part.replace(/\u0001/g, '.').trim())
    .filter(Boolean);
}

function toParagraphs(sentences: string[]): string {
  if (sentences.length === 0) return '';
  const groupCount = Math.max(1, Math.ceil(sentences.length / 3));
  const baseSize = Math.floor(sentences.length / groupCount);
  const remainder = sentences.length % groupCount;
  const paragraphs: string[] = [];
  let cursor = 0;

  for (let group = 0; group < groupCount; group += 1) {
    const size = baseSize + (group < remainder ? 1 : 0);
    paragraphs.push(sentences.slice(cursor, cursor + size).join(' '));
    cursor += size;
  }

  return paragraphs.join('\n\n');
}

function toBullets(sentences: string[]): string {
  return sentences
    .map((sentence) => sentence.replace(/\.$/, '').trim())
    .filter(Boolean)
    .map((sentence) => `- ${sentence}`)
    .join('\n');
}

/** Turn a raw transcript into the selected output style using local rules only. */
export function applyStyle(rawInput: string, mode: CleanupMode): string {
  const raw = sanitizeTranscript(rawInput);
  if (!raw) return '';
  if (mode === 'raw') return raw;

  const cleaned = cleanBase(raw);
  if (!cleaned) return '';
  if (mode === 'clean') return cleaned;

  const sentences = splitSentences(cleaned);
  if (mode === 'email') return toParagraphs(sentences);
  return toBullets(sentences);
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}
