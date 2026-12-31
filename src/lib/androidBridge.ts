import { APP_VERSION, checkForUpdates } from './updates';
import { cleanGroqKey } from './groq';
import { normalizeLanguage } from './languages';
import { normalizeWisprPrefs } from './wispr';

/**
 * Native Android bridge objects are added by the app WebView and by the
 * floating bubble WebView with the same JavaScript name. The methods return
 * JSON strings or simple values. This file turns them into the same
 * window.localflowDesktop shape that the React code already uses on desktop.
 */
interface AndroidNative {
  getSettings: () => string;
  setSettings: (patchJson: string) => string;
  getHistory: () => string;
  addHistory: (text: string) => string;
  updateHistory: (id: string, text: string) => boolean;
  clearHistory: () => boolean;
  copyText: (text: string) => boolean;
  insertText?: (text: string) => string;
  openUrl?: (url: string) => boolean;
  openUpdate?: (url: string) => boolean;
  requestMicPermission: () => boolean;
  phase?: (phase: string, view: string) => void;
  moveBubble?: (dx: number, dy: number) => void;
  ready?: () => void;
  dismiss?: () => boolean;
  getBubbleState?: () => string;
  startBubble?: () => string;
  stopBubble?: () => string;
  openBubbleSettings?: () => void;
  openFieldWatcherSettings?: () => boolean;
  openAppInfo?: () => boolean;
  requestBatteryExemption?: () => void;
  startNativeRecording?: () => string;
  stopNativeRecording?: () => string;
  cancelNativeRecording?: () => void;
  getNativeRecorderLevel?: () => number;
  turnOff?: () => void;
}

declare global {
  interface Window {
    localflowAndroid?: AndroidNative;
  }
}

const SETTINGS_EVENT = 'openwisper:settings-changed';

function safeCall<T>(callback: () => T): T | undefined {
  try {
    return callback();
  } catch {
    return undefined;
  }
}

function parseSettings(raw: string | undefined): DesktopSettings {
  const fallback: DesktopSettings = {
    bubbleSize: 52,
    bubbleOpacity: 0.92,
    autoUpdate: true,
    groqApiKey: '',
    language: '',
    ...normalizeWisprPrefs(null),
    historyCount: 0,
    shortcutLabel: '',
    platform: 'android',
    contextAware: false,
    version: APP_VERSION,
    updateAvailable: false,
    latestVersion: '',
    updateUrl: '',
  };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<DesktopSettings>;
    return {
      ...fallback,
      bubbleSize: Number.isFinite(parsed.bubbleSize) ? Number(parsed.bubbleSize) : fallback.bubbleSize,
      bubbleOpacity: Number.isFinite(parsed.bubbleOpacity)
        ? Number(parsed.bubbleOpacity)
        : fallback.bubbleOpacity,
      autoUpdate: typeof parsed.autoUpdate === 'boolean' ? parsed.autoUpdate : fallback.autoUpdate,
      groqApiKey: cleanGroqKey(parsed.groqApiKey),
      language: normalizeLanguage(parsed.language),
      ...normalizeWisprPrefs({
        mode: parsed.mode as 'write' | 'polish' | 'translate' | undefined,
        targetLanguage: parsed.targetLanguage,
        hindiScript: parsed.hindiScript,
        spellings: parsed.spellings,
        speechModel: parsed.speechModel,
        textModel: parsed.textModel,
        chatModel: parsed.chatModel,
      }),
      historyCount: Number.isFinite(parsed.historyCount) ? Number(parsed.historyCount) : 0,
      version: APP_VERSION,
    };
  } catch {
    return fallback;
  }
}

function parseHistory(raw: string | undefined): HistoryItem[] {
  if (!raw) return [];
  try {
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
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : `${Date.now()}`,
        text: item.text,
        at: Number.isFinite(item.at) ? item.at : Date.now(),
      }));
  } catch {
    return [];
  }
}

function parseItem(raw: string | undefined): HistoryItem | null {
  if (!raw) return null;
  try {
    const item = JSON.parse(raw) as Partial<HistoryItem>;
    if (!item || typeof item.text !== 'string' || !item.text.trim()) return null;
    return {
      id: typeof item.id === 'string' ? item.id : `${Date.now()}`,
      text: item.text,
      at: Number.isFinite(item.at) ? Number(item.at) : Date.now(),
    };
  } catch {
    return null;
  }
}

function parseBubbleState(raw: string | undefined): BubbleState {
  if (!raw) return { overlay: false, running: false, mic: false };
  try {
    const parsed = JSON.parse(raw) as Partial<BubbleState>;
    return {
      overlay: Boolean(parsed.overlay),
      running: Boolean(parsed.running),
      mic: Boolean(parsed.mic),
      battery: Boolean(parsed.battery),
      enabled: Boolean(parsed.enabled),
      fieldWatch: Boolean(parsed.fieldWatch),
    };
  } catch {
    return { overlay: false, running: false, mic: false, battery: true, enabled: false };
  }
}

export function installAndroidBridge(): void {
  if (typeof window === 'undefined' || window.localflowDesktop) return;
  const native = window.localflowAndroid;
  if (!native || typeof native.getSettings !== 'function') return;

  const api: OpenWisperDesktopApi = {
    isDesktop: false,
    platform: 'android',
    getSettings: () => Promise.resolve(parseSettings(safeCall(() => native.getSettings()))),
    setSettings: (patch) =>
      Promise.resolve(
        parseSettings(safeCall(() => native.setSettings(JSON.stringify(patch)))),
      ),
    onCommand: () => () => undefined,
    onSettings: (callback) => {
      const listener = () => callback(parseSettings(safeCall(() => native.getSettings())));
      window.addEventListener(SETTINGS_EVENT, listener);
      return () => window.removeEventListener(SETTINGS_EVENT, listener);
    },
    ready: () => native.ready?.(),
    phase: (payload) => native.phase?.(payload.phase, payload.view),
    insertText: (text) => {
      if (typeof native.insertText === 'function') {
        const raw = safeCall(() => native.insertText!(text));
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as Partial<InsertTextResult>;
            return Promise.resolve({
              ok: parsed.ok !== false,
              inserted: Boolean(parsed.inserted),
              copied: Boolean(parsed.copied),
              needsPermission: Boolean(parsed.needsPermission),
              message: typeof parsed.message === 'string' ? parsed.message : undefined,
            });
          } catch {
            // Fall through to the copy path below.
          }
        }
      }
      const copied = Boolean(safeCall(() => native.copyText(text)));
      return Promise.resolve({
        ok: copied,
        inserted: false,
        copied,
        needsPermission: true,
        message: copied
          ? 'Copied. The text did not go into the text box. Turn on text field detection in OpenWisper settings.'
          : 'The text could not go into the text box or the clipboard.',
      });
    },
    copyText: (text) => Promise.resolve(Boolean(safeCall(() => native.copyText(text)))),
    dismiss: () => Promise.resolve({ ok: Boolean(safeCall(() => (native.dismiss ? native.dismiss() : true))) }),
    requestMicPermission: () =>
      Promise.resolve({ ok: Boolean(safeCall(() => native.requestMicPermission())) }),
    getHistory: () => Promise.resolve(parseHistory(safeCall(() => native.getHistory()))),
    addHistory: (text) => {
      const item = parseItem(safeCall(() => native.addHistory(text)));
      if (item) window.dispatchEvent(new Event('openwisper:history'));
      return Promise.resolve(item);
    },
    updateHistory: (id, text) => {
      const changed = Boolean(safeCall(() => native.updateHistory(id, text)));
      if (changed) window.dispatchEvent(new Event('openwisper:history'));
      return Promise.resolve(changed);
    },
    clearHistory: () => {
      const cleared = Boolean(safeCall(() => native.clearHistory()));
      window.dispatchEvent(new Event('openwisper:history'));
      return Promise.resolve(cleared);
    },
    checkUpdate: () => checkForUpdates(undefined),
    openUpdate: (url) => Promise.resolve(Boolean(safeCall(() => native.openUpdate?.(url)))),
    openStudio: () => undefined,
    openExternal: (url) => {
      if (native.openUrl) safeCall(() => native.openUrl!(url));
      else window.open(url, '_blank', 'noopener');
    },
    hide: () => undefined,
    moveBubble: (dx, dy) => native.moveBubble?.(dx, dy),
    getBubbleState: native.getBubbleState
      ? () => Promise.resolve(parseBubbleState(safeCall(() => native.getBubbleState!())))
      : undefined,
    startBubble: native.startBubble
      ? () => Promise.resolve(parseBubbleState(safeCall(() => native.startBubble!())))
      : undefined,
    stopBubble: native.stopBubble
      ? () => Promise.resolve(parseBubbleState(safeCall(() => native.stopBubble!())))
      : undefined,
    openBubbleSettings: native.openBubbleSettings
      ? () => {
          safeCall(() => native.openBubbleSettings!());
        }
      : undefined,
    requestBatteryExemption: native.requestBatteryExemption
      ? () => {
          safeCall(() => native.requestBatteryExemption!());
        }
      : undefined,
    openFieldWatcherSettings: native.openFieldWatcherSettings
      ? () => {
          safeCall(() => native.openFieldWatcherSettings!());
        }
      : undefined,
    openAppInfo: native.openAppInfo
      ? () => {
          safeCall(() => native.openAppInfo!());
        }
      : undefined,
    startNativeRecording: native.startNativeRecording
      ? () => {
          const raw = safeCall(() => native.startNativeRecording!());
          if (!raw) return { ok: false, reason: 'unavailable' };
          try {
            const parsed = JSON.parse(raw) as { ok?: boolean; reason?: string };
            return { ok: Boolean(parsed.ok), reason: parsed.reason || '' };
          } catch {
            return { ok: false, reason: 'unavailable' };
          }
        }
      : undefined,
    stopNativeRecording: native.stopNativeRecording
      ? () => {
          const raw = safeCall(() => native.stopNativeRecording!());
          if (!raw) return { ok: false, message: 'No audio was captured.' };
          try {
            return JSON.parse(raw) as NativeRecorderStopResult;
          } catch {
            return { ok: false, message: 'The recording could not be read.' };
          }
        }
      : undefined,
    cancelNativeRecording: native.cancelNativeRecording
      ? () => {
          safeCall(() => native.cancelNativeRecording!());
        }
      : undefined,
    getNativeRecorderLevel: native.getNativeRecorderLevel
      ? () => Number(safeCall(() => native.getNativeRecorderLevel!()) ?? 0)
      : undefined,
    turnOff: native.turnOff
      ? () => {
          safeCall(() => native.turnOff!());
        }
      : undefined,
  };

  window.localflowDesktop = api;
}
