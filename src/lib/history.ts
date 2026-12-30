const HISTORY_KEY = 'openwisper.history.v1';
const HISTORY_LIMIT = 500;
const HISTORY_EVENT = 'openwisper:history';

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function notifyLocalChange(): void {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(HISTORY_EVENT));
  } catch {
    // Events are optional.
  }
}

export function onLocalHistoryChange(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const listener = () => callback();
  window.addEventListener(HISTORY_EVENT, listener);
  return () => window.removeEventListener(HISTORY_EVENT, listener);
}

function readLocalHistory(): HistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is HistoryItem =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as HistoryItem).text === 'string' &&
          (item as HistoryItem).text.trim().length > 0,
      )
      .slice(0, HISTORY_LIMIT)
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : makeId(),
        text: item.text,
        at: Number.isFinite(item.at) ? item.at : Date.now(),
      }));
  } catch {
    return [];
  }
}

function writeLocalHistory(items: HistoryItem[]): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, HISTORY_LIMIT)));
    }
  } catch {
    // Private browsing or full storage should not stop dictation.
  }
}

export async function loadHistory(api?: OpenWisperDesktopApi): Promise<HistoryItem[]> {
  if (api?.getHistory) {
    try {
      const list = await api.getHistory();
      if (Array.isArray(list)) return list;
    } catch {
      // Fall back to this device's local copy.
    }
  }
  return readLocalHistory();
}

export async function addHistory(api: OpenWisperDesktopApi | undefined, text: string): Promise<void> {
  const value = text.trim();
  if (!value) return;

  if (api?.addHistory) {
    try {
      const item = await api.addHistory(value);
      if (item) return;
    } catch {
      // Fall back to this device's local copy.
    }
  }

  const items = readLocalHistory();
  items.unshift({ id: makeId(), text: value, at: Date.now() });
  writeLocalHistory(items);
  notifyLocalChange();
}

export async function clearHistory(api?: OpenWisperDesktopApi): Promise<void> {
  if (api?.clearHistory) {
    try {
      const cleared = await api.clearHistory();
      if (cleared) {
        writeLocalHistory([]);
        notifyLocalChange();
        return;
      }
    } catch {
      // Fall back to this device's local copy.
    }
  }
  writeLocalHistory([]);
  notifyLocalChange();
}
