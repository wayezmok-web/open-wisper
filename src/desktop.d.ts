export {};

declare global {
  interface DesktopSettings {
    autoInsert: boolean;
    keepSquareVisible: boolean;
    shortcutLabel: string;
    platform: string;
  }

  interface InsertTextResult {
    ok: boolean;
    inserted: boolean;
    copied: boolean;
    message?: string;
  }

  interface OpenWisperDesktopApi {
    isDesktop: boolean;
    platform: string;
    getSettings: () => Promise<DesktopSettings>;
    onCommand: (callback: (command: 'start' | 'stop' | 'cancel') => void) => () => void;
    onSettings: (callback: (settings: DesktopSettings) => void) => () => void;
    ready: () => void;
    phase: (payload: {
      phase: 'idle' | 'requesting' | 'recording' | 'processing' | 'success' | 'notice' | 'error';
      expanded: boolean;
    }) => void;
    insertText: (text: string) => Promise<InsertTextResult>;
    copyText: (text: string) => Promise<boolean>;
    openStudio: () => void;
    hide: () => void;
  }

  interface Window {
    localflowDesktop?: OpenWisperDesktopApi;
  }
}
