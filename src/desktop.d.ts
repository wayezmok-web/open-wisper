export {};

declare global {
  interface DesktopSettings {
    bubbleSize: number;
    bubbleOpacity: number;
    bubbleShape: string;
    bubbleColor: string;
    bubbleIcon: string;
    bubbleGlow: boolean;
    bubbleJiggle: boolean;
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

  interface SpeakPayload {
    text: string;
    lang: string;
    voiceName: string;
    volume: number;
    rate: number;
    pitch: number;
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
    apkUrl?: string;
    apkName?: string;
    message?: string;
    installing?: boolean;
    error?: string;
  }

  interface InstalledVersionInfo {
    versionName: string;
    versionCode: number;
  }

  interface AndroidUpdateState {
    state: string;
    message?: string;
    progress?: number;
    version?: string;
    latest?: string;
  }

  interface UpdateStartResult {
    ok: boolean;
    message?: string;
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
      bubbleShape?: string;
      bubbleColor?: string;
      bubbleIcon?: string;
      bubbleGlow?: boolean;
      bubbleJiggle?: boolean;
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
      atriumUnlocked?: boolean;
      atriumEnabled?: boolean;
      atriumGatewayUrl?: string;
      atriumEmail?: string;
      atriumAccessCode?: string;
      atriumRefreshToken?: string;
      atriumSpeak?: boolean;
      atriumVoiceLang?: string;
      atriumVoiceName?: string;
      atriumVoiceVolume?: number;
      atriumVoiceRate?: number;
      atriumVoicePitch?: number;
    }) => Promise<DesktopSettings | null>;
    onCommand: (callback: (command: string) => void) => () => void;
    onSettings: (callback: (settings: DesktopSettings) => void) => () => void;
    ready: () => void;
    phase: (payload: { phase: OverlayPhase; view: 'bubble' | 'bar' | 'review' | 'settings' }) => void;
    insertText: (text: string) => Promise<InsertTextResult>;
    quickInsert?: (text: string) => Promise<InsertTextResult>;
    copyText: (text: string) => Promise<boolean>;
    dismiss: () => Promise<{ ok: boolean }>;
    requestMicPermission: () => Promise<{ ok: boolean }>;
    getHistory: () => Promise<HistoryItem[]>;
    addHistory: (text: string) => Promise<HistoryItem | null>;
    updateHistory: (id: string, text: string) => Promise<boolean>;
    clearHistory: () => Promise<boolean>;
    checkUpdate: () => Promise<UpdateInfo>;
    openUpdate: (url: string) => Promise<boolean>;
    canInstallUpdates?: () => Promise<boolean>;
    openInstallPermissionSettings?: () => void;
    getInstalledVersion?: () => Promise<InstalledVersionInfo | null>;
    installUpdate?: (assetUrl: string, version: string) => Promise<UpdateStartResult>;
    getUpdateState?: () => Promise<AndroidUpdateState | null>;
    promptInstallPermission?: () => void;
    openStudio: () => void;
    openExternal?: (url: string) => void;
    hide: () => void;
    moveBubble?: (dx: number, dy: number) => void;
    endBubbleDrag?: () => void;
    getBubbleState?: () => Promise<BubbleState>;
    startBubble?: () => Promise<BubbleState>;
    stopBubble?: () => Promise<BubbleState>;
    openBubbleSettings?: () => void;
    requestBatteryExemption?: () => void;
    startNativeRecording?: () => NativeRecorderStartResult | Promise<NativeRecorderStartResult>;
    stopNativeRecording?: () => NativeRecorderStopResult | Promise<NativeRecorderStopResult>;
    cancelNativeRecording?: () => void;
    getNativeRecorderLevel?: () => number;
    speakText?: (payload: SpeakPayload) => boolean;
    stopSpeaking?: () => void;
    turnOff?: () => void;
    openFieldWatcherSettings?: () => void;
    openAppInfo?: () => void;
    quitApp?: () => void;
  }

  interface Window {
    localflowDesktop?: OpenWisperDesktopApi;
  }
}
