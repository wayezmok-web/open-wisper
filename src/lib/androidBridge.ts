import { APP_VERSION, checkGitHubRelease } from './updates';
import { cleanGroqKey } from './groq';
import { normalizeLanguage } from './languages';
import { normalizeWisprPrefs } from './wispr';
import { normalizeAtriumPrefs } from './atrium';

/**
 * Native Android bridge objects are added by the app WebView and by the
 * floating bubble WebView with the same JavaScript name. The methods return
 * JSON strings or simple values. This file turns them into the same
 * window.localflowDesktop shape that the React code already uses on desktop.
 */
interface IosNative {
  getSettings: () => Promise<Record<string, unknown>>;
  setSettings: (options: Record<string, unknown>) => Promise<Record<string, unknown>>;
  getHistory: () => Promise<{ items?: unknown[] }>;
  addHistory: (options: { text: string }) => Promise<Record<string, unknown>>;
  updateHistory: (options: { id: string; text: string }) => Promise<{ ok?: boolean }>;
  clearHistory: () => Promise<{ ok?: boolean }>;
  copyText: (options: { text: string }) => Promise<{ ok?: boolean }>;
  openUrl: (options: { url: string }) => Promise<{ ok?: boolean }>;
  requestMicPermission: () => Promise<{ ok?: boolean }>;
  startNativeRecording: () => Promise<{ ok?: boolean; reason?: string }>;
  stopNativeRecording: () => Promise<Record<string, unknown>>;
  cancelNativeRecording: () => Promise<unknown> | void;
  speakText?: (payload: SpeakPayload) => Promise<{ ok?: boolean }> | { ok?: boolean };
  stopSpeaking?: () => Promise<unknown> | void;
  addListener?: (
    event: string,
    callback: (data: Record<string, unknown>) => void,
  ) => Promise<{ remove: () => void }>;
}

interface AndroidNative {
  getSettings: () => string;
  setSettings: (patchJson: string) => string;
  getHistory: () => string;
  addHistory: (text: string) => string;
  updateHistory: (id: string, text: string) => boolean;
  clearHistory: () => boolean;
  copyText: (text: string) => boolean;
  insertText?: (text: string) => string;
  quickInsert?: (text: string) => string;
  openUrl?: (url: string) => boolean;
  openUpdate?: (url: string) => boolean;
  canInstallUpdates?: () => boolean;
  openInstallPermissionSettings?: () => boolean;
  getInstalledVersion?: () => string;
  installUpdate?: (assetUrl: string, version: string) => string;
  getUpdateState?: () => string;
  promptInstallPermission?: () => void;
  requestMicPermission: () => boolean;
  phase?: (phase: string, view: string) => void;
  moveBubble?: (dx: number, dy: number) => void;
  endBubbleDrag?: () => void;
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
  speakText?: (payloadJson: string) => boolean;
  stopSpeaking?: () => void;
  turnOff?: () => void;
}

declare global {
  interface Window {
    localflowAndroid?: AndroidNative;
    Capacitor?: {
      getPlatform?: () => string;
      isNativePlatform?: () => boolean;
      Plugins?: { OpenWisperNative?: IosNative };
    };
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

function parseSettings(raw: string | undefined, platform = 'android'): DesktopSettings {
  const fallback: DesktopSettings = {
    bubbleSize: 52,
    bubbleOpacity: 0.92,
    bubbleShape: 'rounded',
    bubbleColor: '',
    bubbleIcon: 'waves',
    bubbleGlow: true,
    bubbleJiggle: true,
    autoUpdate: true,
    groqApiKey: '',
    language: '',
    ...normalizeWisprPrefs(null),
    ...normalizeAtriumPrefs(null),
    historyCount: 0,
    shortcutLabel: '',
    platform,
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
      bubbleShape:
        typeof parsed.bubbleShape === 'string' && ['rounded', 'circle', 'square'].includes(parsed.bubbleShape)
          ? parsed.bubbleShape
          : fallback.bubbleShape,
      bubbleColor: typeof parsed.bubbleColor === 'string' ? parsed.bubbleColor : fallback.bubbleColor,
      bubbleIcon: parsed.bubbleIcon === 'mic' ? 'mic' : fallback.bubbleIcon,
      bubbleGlow: typeof parsed.bubbleGlow === 'boolean' ? parsed.bubbleGlow : fallback.bubbleGlow,
      bubbleJiggle:
        typeof parsed.bubbleJiggle === 'boolean' ? parsed.bubbleJiggle : fallback.bubbleJiggle,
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
      ...normalizeAtriumPrefs(parsed),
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

export function parseInstalledVersion(raw: string | undefined): InstalledVersionInfo | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<InstalledVersionInfo>;
    const versionName = typeof parsed.versionName === 'string' ? parsed.versionName : '';
    const versionCode = Number.isFinite(parsed.versionCode) ? Number(parsed.versionCode) : 0;
    if (!versionName && !versionCode) return null;
    return { versionName, versionCode };
  } catch {
    return null;
  }
}

function parseUpdateStart(raw: string | undefined): UpdateStartResult {
  if (!raw) return { ok: false, message: 'The update did not start.' };
  try {
    const parsed = JSON.parse(raw) as Partial<UpdateStartResult>;
    return {
      ok: parsed.ok !== false,
      message: typeof parsed.message === 'string' ? parsed.message : undefined,
    };
  } catch {
    return { ok: false, message: 'The update did not start.' };
  }
}

function parseUpdateState(raw: string | undefined): AndroidUpdateState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AndroidUpdateState>;
    if (typeof parsed.state !== 'string') return null;
    return {
      state: parsed.state,
      message: typeof parsed.message === 'string' ? parsed.message : undefined,
      progress: Number.isFinite(parsed.progress) ? Number(parsed.progress) : undefined,
      version: typeof parsed.version === 'string' ? parsed.version : undefined,
      latest: typeof parsed.latest === 'string' ? parsed.latest : undefined,
    };
  } catch {
    return null;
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
    quickInsert: native.quickInsert
      ? (text) => {
          const raw = safeCall(() => native.quickInsert!(text));
          if (!raw) return Promise.resolve({ ok: false, inserted: false, copied: false, message: 'Could not send the text.' });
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
            return Promise.resolve({ ok: false, inserted: false, copied: false, message: 'Could not send the text.' });
          }
        }
      : undefined,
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
    checkUpdate: () => checkGitHubRelease(api),
    openUpdate: (url) => Promise.resolve(Boolean(safeCall(() => native.openUpdate?.(url)))),
    canInstallUpdates: native.canInstallUpdates
      ? () => Promise.resolve(Boolean(safeCall(() => native.canInstallUpdates!())))
      : undefined,
    openInstallPermissionSettings: native.openInstallPermissionSettings
      ? () => {
          safeCall(() => native.openInstallPermissionSettings!());
        }
      : undefined,
    getInstalledVersion: native.getInstalledVersion
      ? () => Promise.resolve(parseInstalledVersion(safeCall(() => native.getInstalledVersion!())))
      : undefined,
    installUpdate: native.installUpdate
      ? (assetUrl, version) =>
          Promise.resolve(
            parseUpdateStart(safeCall(() => native.installUpdate!(assetUrl, version))),
          )
      : undefined,
    getUpdateState: native.getUpdateState
      ? () => Promise.resolve(parseUpdateState(safeCall(() => native.getUpdateState!())))
      : undefined,
    promptInstallPermission: native.promptInstallPermission
      ? () => {
          safeCall(() => native.promptInstallPermission!());
        }
      : undefined,
    openStudio: () => undefined,
    openExternal: (url) => {
      if (native.openUrl) safeCall(() => native.openUrl!(url));
      else window.open(url, '_blank', 'noopener');
    },
    hide: () => undefined,
    moveBubble: (dx, dy) => native.moveBubble?.(dx, dy),
    endBubbleDrag: native.endBubbleDrag
      ? () => {
          safeCall(() => native.endBubbleDrag!());
        }
      : undefined,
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
    speakText: native.speakText
      ? (payload) => Boolean(safeCall(() => native.speakText!(JSON.stringify(payload))))
      : undefined,
    stopSpeaking: native.stopSpeaking
      ? () => {
          safeCall(() => native.stopSpeaking!());
        }
      : undefined,
    turnOff: native.turnOff
      ? () => {
          safeCall(() => native.turnOff!());
        }
      : undefined,
  };

  window.localflowDesktop = api;
}

/** Install the iPhone and iPad bridge backed by the Capacitor native plugin. */
export function installIosBridge(): void {
  if (typeof window === 'undefined' || window.localflowDesktop) return;
  const capacitor = window.Capacitor;
  const native = capacitor?.Plugins?.OpenWisperNative;
  if (!native || typeof native.getSettings !== 'function') return;
  const platform = capacitor?.getPlatform?.() || 'ios';

  let nativeLevel = 0;
  try {
    const listener = native.addListener?.('recorderLevel', (data) => {
      nativeLevel = Number(data?.level) || 0;
    });
    if (listener) void listener.catch(() => undefined);
  } catch {
    // The live level stays zero.
  }

  const api: OpenWisperDesktopApi = {
    isDesktop: false,
    platform,
    getSettings: async () => {
      try {
        return parseSettings(JSON.stringify(await native.getSettings()), platform);
      } catch {
        return parseSettings(undefined, platform);
      }
    },
    setSettings: async (patch) => {
      try {
        return parseSettings(JSON.stringify(await native.setSettings({ ...patch })), platform);
      } catch {
        return null;
      }
    },
    onCommand: () => () => undefined,
    onSettings: (callback) => {
      let active = true;
      let handle: { remove: () => void } | null = null;
      try {
        const listener = native.addListener?.('settingsChanged', () => {
          if (!active) return;
          native
            .getSettings()
            .then((raw) => {
              if (active && raw) callback(parseSettings(JSON.stringify(raw), platform));
            })
            .catch(() => undefined);
        });
        if (listener) {
          void listener
            .then((next) => {
              if (active) handle = next;
              else next.remove();
            })
            .catch(() => undefined);
        }
      } catch {
        // The settings still load at start.
      }
      return () => {
        active = false;
        handle?.remove();
        handle = null;
      };
    },
    ready: () => undefined,
    phase: () => undefined,
    insertText: async (text) => {
      let copied = false;
      try {
        copied = Boolean((await native.copyText({ text }))?.ok);
      } catch {
        copied = false;
      }
      return {
        ok: copied,
        inserted: false,
        copied,
        needsPermission: false,
        message: copied
          ? 'Copied. Paste it into your text field.'
          : 'The text could not be copied. Copy it from the clipboard list.',
      };
    },
    copyText: async (text) => {
      try {
        return Boolean((await native.copyText({ text }))?.ok);
      } catch {
        return false;
      }
    },
    dismiss: async () => ({ ok: true }),
    requestMicPermission: async () => {
      try {
        return { ok: Boolean((await native.requestMicPermission())?.ok) };
      } catch {
        return { ok: false };
      }
    },
    getHistory: async () => {
      try {
        const result = await native.getHistory();
        return parseHistory(JSON.stringify(result?.items ?? []));
      } catch {
        return [];
      }
    },
    addHistory: async (text) => {
      try {
        const item = parseItem(JSON.stringify(await native.addHistory({ text })));
        if (item) window.dispatchEvent(new Event('openwisper:history'));
        return item;
      } catch {
        return null;
      }
    },
    updateHistory: async (id, text) => {
      try {
        const changed = Boolean((await native.updateHistory({ id, text }))?.ok);
        if (changed) window.dispatchEvent(new Event('openwisper:history'));
        return changed;
      } catch {
        return false;
      }
    },
    clearHistory: async () => {
      try {
        const cleared = Boolean((await native.clearHistory())?.ok);
        window.dispatchEvent(new Event('openwisper:history'));
        return cleared;
      } catch {
        return false;
      }
    },
    checkUpdate: () => checkGitHubRelease(api),
    openUpdate: async (url) => {
      try {
        return Boolean((await native.openUrl({ url }))?.ok);
      } catch {
        return false;
      }
    },
    openStudio: () => undefined,
    openExternal: (url) => {
      try {
        void Promise.resolve(native.openUrl({ url })).catch(() => undefined);
      } catch {
        // The link stays closed.
      }
    },
    hide: () => undefined,
    startNativeRecording: () =>
      native
        .startNativeRecording()
        .then((result) => ({ ok: Boolean(result?.ok), reason: result?.reason || '' }))
        .catch(() => ({ ok: false, reason: 'unavailable' })),
    stopNativeRecording: async () => {
      try {
        const result = await native.stopNativeRecording();
        nativeLevel = 0;
        return {
          ok: Boolean(result?.ok),
          base64: typeof result?.base64 === 'string' ? result.base64 : undefined,
          sampleRate: Number(result?.sampleRate) || 16000,
          bytes: Number(result?.bytes) || 0,
          peak: Number(result?.peak) || 0,
          message: typeof result?.message === 'string' ? result.message : undefined,
        };
      } catch {
        nativeLevel = 0;
        return { ok: false, message: 'The recording could not be read.' };
      }
    },
    cancelNativeRecording: () => {
      nativeLevel = 0;
      try {
        void Promise.resolve(native.cancelNativeRecording()).catch(() => undefined);
      } catch {
        // The recorder may already be closed.
      }
    },
    getNativeRecorderLevel: () => nativeLevel,
    speakText: native.speakText
      ? (payload) => {
          try {
            void Promise.resolve(native.speakText!(payload)).catch(() => undefined);
            return true;
          } catch {
            return false;
          }
        }
      : undefined,
    stopSpeaking: native.stopSpeaking
      ? () => {
          try {
            void Promise.resolve(native.stopSpeaking!()).catch(() => undefined);
          } catch {
            // The speech engine may be gone.
          }
        }
      : undefined,
  };

  window.localflowDesktop = api;
}
