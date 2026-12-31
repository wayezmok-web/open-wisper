export interface LanguageOption {
  code: string;
  label: string;
}

/** Speech languages for Groq and the local Whisper model. Empty code means auto detect. */
export const LANGUAGES: LanguageOption[] = [
  { code: '', label: 'Auto detect' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'it', label: 'Italian' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'nl', label: 'Dutch' },
  { code: 'ru', label: 'Russian' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'ar', label: 'Arabic' },
  { code: 'hi', label: 'Hindi' },
  { code: 'tr', label: 'Turkish' },
  { code: 'pl', label: 'Polish' },
  { code: 'uk', label: 'Ukrainian' },
  { code: 'vi', label: 'Vietnamese' },
  { code: 'id', label: 'Indonesian' },
  { code: 'sv', label: 'Swedish' },
  { code: 'el', label: 'Greek' },
  { code: 'he', label: 'Hebrew' },
  { code: 'cs', label: 'Czech' },
  { code: 'ro', label: 'Romanian' },
  { code: 'hu', label: 'Hungarian' },
  { code: 'th', label: 'Thai' },
  { code: 'ms', label: 'Malay' },
  { code: 'da', label: 'Danish' },
  { code: 'fi', label: 'Finnish' },
  { code: 'no', label: 'Norwegian' },
  { code: 'bn', label: 'Bengali' },
  { code: 'fa', label: 'Persian' },
  { code: 'ur', label: 'Urdu' },
  { code: 'tl', label: 'Filipino' },
];

const LOCAL_KEY = 'openwisper.language.v1';

export function normalizeLanguage(value: unknown): string {
  if (typeof value !== 'string') return '';
  const code = value.trim().toLowerCase();
  if (!code) return '';
  return LANGUAGES.some((item) => item.code === code) ? code : '';
}

export function languageLabel(code: string): string {
  return LANGUAGES.find((item) => item.code === code)?.label ?? 'Auto detect';
}

export function readLocalLanguage(): string {
  try {
    return normalizeLanguage(window.localStorage.getItem(LOCAL_KEY));
  } catch {
    return '';
  }
}

export function writeLocalLanguage(code: string): void {
  try {
    const clean = normalizeLanguage(code);
    if (clean) window.localStorage.setItem(LOCAL_KEY, clean);
    else window.localStorage.removeItem(LOCAL_KEY);
  } catch {
    // Local storage is optional.
  }
}
