export {};

declare global {
  interface DesktopSettings {
    bubbleSize: number;
    bubbleOpacity: number;
    autoUpdate: boolean;
    groqApiKey: string;
    language: string;
    mode: string;
    targetLanguage: string;
    hindiScript: boolean;
    spellings: string;
    speechModel: string;
    textModel: string;
    chatModel: string;
    historyCount: number;
    shortcutLabel: string;
    platform: string;
    contextAware: boolean;
    version: string;
    updateAvailable: boolean;
    latestVersion: string;
    updateUrl: string;
  }

  interface InsertTextResult {
    ok: boolean;
    inserted: boolean;
    copied: boolean;
    needsPermission?: boolean;
    message?: string;
  }

  interface HistoryItem {
    id: string;
    text: string;
    at: number;
  }

  interface BubbleState {
    overlay: boolean;
    running: boolean;
    mic: boolean;
    battery?: boolean;
    enabled?: boolean;
    fieldWatch?: boolean;
  }

  interface NativeRecorderStartResult {
    ok: boolean;
    reason?: string;
  }

  interface NativeRecorderStopResult {
    ok: boolean;
    base64?: string;
    sampleRate?: number;
    bytes?: number;
    peak?: number;
    message?: string;
  }

  interface UpdateInfo {
    ok: boolean;
    current: string;
    latest?: string;
    updateAvailable?: boolean;
    url?: string;
    error?: string;
  }

  type OverlayPhase =
    | 'idle'
    | 'permission'
    | 'requesting'
    | 'listening'
    | 'processing'
    | 'review'
    | 'inserting'
    | 'success'
    | 'fallback'
    | 'error'
    | 'settings';

  interface OpenWisperDesktopApi {
    isDesktop: boolean;
    platform: string;
    getSettings: () => Promise<DesktopSettings | null>;
    setSettings: (patch: {
      bubbleSize?: number;
      bubbleOpacity?: number;
      autoUpdate?: boolean;
      groqApiKey?: string;
      language?: string;
      mode?: string;
      targetLanguage?: string;
      hindiScript?: boolean;
      spellings?: string;
      speechModel?: string;
      textModel?: string;
      chatModel?: string;
    }) => Promise<DesktopSettings | null>;
    onCommand: (callback: (command: string) => void) => () => void;
    onSettings: (callback: (settings: DesktopSettings) => void) => () => void;
    ready: () => void;
    phase: (payload: { phase: OverlayPhase; view: 'bubble' | 'bar' | 'review' | 'settings' }) => void;
    insertText: (text: string) => Promise<InsertTextResult>;
    copyText: (text: string) => Promise<boolean>;
    dismiss: () => Promise<{ ok: boolean }>;
    requestMicPermission: () => Promise<{ ok: boolean }>;
    getHistory: () => Promise<HistoryItem[]>;
    addHistory: (text: string) => Promise<HistoryItem | null>;
    updateHistory: (id: string, text: string) => Promise<boolean>;
    clearHistory: () => Promise<boolean>;
    checkUpdate: () => Promise<UpdateInfo>;
    openUpdate: (url: string) => Promise<boolean>;
    openStudio: () => void;
    openExternal?: (url: string) => void;
    hide: () => void;
    moveBubble?: (dx: number, dy: number) => void;
    getBubbleState?: () => Promise<BubbleState>;
    startBubble?: () => Promise<BubbleState>;
    stopBubble?: () => Promise<BubbleState>;
    openBubbleSettings?: () => void;
    requestBatteryExemption?: () => void;
    startNativeRecording?: () => NativeRecorderStartResult | Promise<NativeRecorderStartResult>;
    stopNativeRecording?: () => NativeRecorderStopResult | Promise<NativeRecorderStopResult>;
    cancelNativeRecording?: () => void;
    getNativeRecorderLevel?: () => number;
    turnOff?: () => void;
    openFieldWatcherSettings?: () => void;
    openAppInfo?: () => void;
    quitApp?: () => void;
  }

  interface Window {
    localflowDesktop?: OpenWisperDesktopApi;
  }
}
