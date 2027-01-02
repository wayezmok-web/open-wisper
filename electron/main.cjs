'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  session,
  shell,
  systemPreferences,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createStaticServer } = require('./static-server.cjs');
const { pasteIntoActiveApp, focusTarget } = require('./inserter.cjs');
const {
  defaultOverlayPosition,
  bubbleNearField,
  anchorBounds,
  centerPosition,
} = require('./layout.cjs');
const {
  createContextWatcher,
  contextHelperPath,
  readActiveWindowId,
} = require('./context.cjs');

if (process.platform === 'linux') {
  // Lets Electron use the desktop portal for global shortcuts on Wayland.
  app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
}
app.setAppUserModelId('app.openwisper.desktop');

const isMac = process.platform === 'darwin';
const isDev = process.argv.includes('--dev');
const DEV_URL = 'http://127.0.0.1:3000';
// A fixed loopback port keeps the browser cache origin stable between launches,
// so the downloaded speech model does not need to be fetched again.
const APP_PORT = 47826;
const SHORTCUT = 'CommandOrControl+Shift+Space';
const ROOT_PAD = 8;
const WINDOW_SIZES = Object.freeze({
  bar: { width: 376, height: 88 },
  review: { width: 392, height: 216 },
  settings: { width: 372, height: 404 },
});
const DEFAULT_SETTINGS = Object.freeze({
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
  mode: 'polish',
  targetLanguage: 'en',
  hindiScript: false,
  spellings: '',
  speechModel: 'whisper-large-v3-turbo',
  textModel: 'qwen/qwen3.8-27b',
  chatModel: 'qwen/qwen3.8-27b',
  atriumUnlocked: false,
  atriumEnabled: false,
  atriumGatewayUrl: '',
  atriumEmail: '',
  atriumAccessCode: '',
  atriumRefreshToken: '',
  atriumSpeak: true,
  atriumVoiceLang: 'en-CA',
  atriumVoiceName: '',
  atriumVoiceVolume: 0.9,
  atriumVoiceRate: 1,
  atriumVoicePitch: 1,
});
const ATRIUM_VOICE_LANGS = new Set([
  'en-CA',
  'en-US',
  'en-GB',
  'fr-CA',
  'fr-FR',
  'es-ES',
  'de-DE',
  'hi-IN',
  'ar-SA',
  'zh-CN',
]);
const MIN_BUBBLE_SIZE = 44;
const MAX_BUBBLE_SIZE = 72;
const MIN_OPACITY = 0.4;
const MAX_OPACITY = 1;
const HISTORY_LIMIT = 500;
const RELEASES_API = 'https://api.github.com/repos/wayezmok-web/open-wisper/releases/latest';
const RELEASES_URL = 'https://github.com/wayezmok-web/open-wisper/releases/latest';
const VALID_PHASES = new Set([
  'idle',
  'permission',
  'requesting',
  'listening',
  'processing',
  'review',
  'inserting',
  'success',
  'fallback',
  'error',
  'settings',
]);

let staticServer = null;
let appBaseUrl = null;
let overlayWindow = null;
let studioWindow = null;
let tray = null;
let settings = { ...DEFAULT_SETTINGS };
let history = [];
let updateInfo = null;
let autoUpdateTimer = null;
let overlayReady = false;
let pendingCommand = null;
let pendingSettings = null;
let overlayState = { phase: 'idle', view: 'bubble' };
let isQuitting = false;
let clipboardRestoreTimer = null;
let hideTimer = null;
let contextWatcher = null;
let contextSupported = false;
let contextField = null;
let capturedTarget = null;
let windowIdRequest = 0;
let lastBubbleBounds = null;

/* ---------- Settings, history and labels ---------- */

function getShortcutLabel() {
  return isMac ? '⌘ + Shift + Space' : 'Ctrl + Shift + Space';
}

function getPasteLabel() {
  return isMac ? '⌘V' : 'Ctrl+V';
}

function getAppIconPath() {
  return path.join(__dirname, 'assets', 'icon.png');
}

function getTrayIconPath() {
  return path.join(__dirname, 'assets', isMac ? 'trayTemplate.png' : 'tray.png');
}

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function getHistoryPath() {
  return path.join(app.getPath('userData'), 'history.json');
}

function normalizeBubbleSize(value) {
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.bubbleSize;
  return Math.round(Math.min(MAX_BUBBLE_SIZE, Math.max(MIN_BUBBLE_SIZE, value)));
}

function normalizeOpacity(value) {
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.bubbleOpacity;
  return Math.round(Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, value)) * 100) / 100;
}

function normalizeBubbleShape(value) {
  return value === 'circle' || value === 'square' ? value : 'rounded';
}

function normalizeBubbleColor(value) {
  if (typeof value !== 'string') return '';
  const color = value.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : '';
}

function normalizeBubbleIcon(value) {
  return value === 'mic' ? 'mic' : 'waves';
}

function normalizeGroqKey(value) {
  if (typeof value !== 'string') return '';
  let key = value.replace(/\\_/g, '_');
  key = key.replace(/[\s\u200B-\u200F\u2060\uFEFF\u00A0"'`“”‘’<>]/g, '');
  if (/^bearer/i.test(key)) key = key.slice(6);
  const start = key.indexOf('gsk_');
  if (start > 0) key = key.slice(start);
  return key.replace(/[^\x21-\x7e]/g, '').slice(0, 300);
}

function normalizeLanguage(value) {
  if (typeof value !== 'string') return '';
  const code = value.trim().toLowerCase();
  return /^[a-z]{2,3}$/.test(code) ? code : '';
}

function normalizeMode(value) {
  return value === 'write' || value === 'translate' || value === 'polish' ? value : 'polish';
}

function normalizeTargetLanguage(value) {
  if (typeof value !== 'string') return 'en';
  const code = value.trim().toLowerCase();
  return code === 'hinglish' || /^[a-z]{2,3}$/.test(code) ? code : 'en';
}

function normalizeSpellings(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').slice(0, 4000);
}

function normalizeSpeechModel(value) {
  return value === 'whisper-large-v3' || value === 'whisper-large-v3-turbo'
    ? value
    : 'whisper-large-v3-turbo';
}

function normalizeTextModel(value) {
  if (typeof value !== 'string') return 'qwen/qwen3.8-27b';
  const id = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/.test(id) ? id : 'qwen/qwen3.8-27b';
}

function normalizeAtriumUrl(value) {
  if (typeof value !== 'string') return '';
  const raw = value.trim().slice(0, 300);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`.slice(0, 300);
  } catch {
    return '';
  }
}

function normalizeAtriumVoiceLang(value) {
  return typeof value === 'string' && ATRIUM_VOICE_LANGS.has(value) ? value : 'en-CA';
}

function normalizeAtriumText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeAtriumUnit(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.round(Math.min(max, Math.max(min, number)) * 1000) / 1000;
}

function loadSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(getSettingsPath(), 'utf8')) || {};
    return {
      bubbleSize: normalizeBubbleSize(parsed.bubbleSize),
      bubbleOpacity: normalizeOpacity(parsed.bubbleOpacity),
      bubbleShape: normalizeBubbleShape(parsed.bubbleShape),
      bubbleColor: normalizeBubbleColor(parsed.bubbleColor),
      bubbleIcon: normalizeBubbleIcon(parsed.bubbleIcon),
      bubbleGlow:
        typeof parsed.bubbleGlow === 'boolean' ? parsed.bubbleGlow : DEFAULT_SETTINGS.bubbleGlow,
      bubbleJiggle:
        typeof parsed.bubbleJiggle === 'boolean' ? parsed.bubbleJiggle : DEFAULT_SETTINGS.bubbleJiggle,
      autoUpdate:
        typeof parsed.autoUpdate === 'boolean' ? parsed.autoUpdate : DEFAULT_SETTINGS.autoUpdate,
      groqApiKey: normalizeGroqKey(parsed.groqApiKey),
      language: normalizeLanguage(parsed.language),
      mode: normalizeMode(parsed.mode),
      targetLanguage: normalizeTargetLanguage(parsed.targetLanguage),
      hindiScript: typeof parsed.hindiScript === 'boolean' ? parsed.hindiScript : false,
      spellings: normalizeSpellings(parsed.spellings),
      speechModel: normalizeSpeechModel(parsed.speechModel),
      textModel: normalizeTextModel(parsed.textModel),
      chatModel: normalizeTextModel(parsed.chatModel),
      atriumUnlocked: parsed.atriumUnlocked === true,
      atriumEnabled: parsed.atriumEnabled === true,
      atriumGatewayUrl: normalizeAtriumUrl(parsed.atriumGatewayUrl),
      atriumEmail: normalizeAtriumText(parsed.atriumEmail, 200),
      atriumAccessCode: normalizeAtriumText(parsed.atriumAccessCode, 200),
      atriumRefreshToken: normalizeAtriumText(parsed.atriumRefreshToken, 4000),
      atriumSpeak: parsed.atriumSpeak !== false,
      atriumVoiceLang: normalizeAtriumVoiceLang(parsed.atriumVoiceLang),
      atriumVoiceName: normalizeAtriumText(parsed.atriumVoiceName, 200),
      atriumVoiceVolume: normalizeAtriumUnit(parsed.atriumVoiceVolume, 0.9, 0, 1),
      atriumVoiceRate: normalizeAtriumUnit(parsed.atriumVoiceRate, 1, 0.5, 2),
      atriumVoicePitch: normalizeAtriumUnit(parsed.atriumVoicePitch, 1, 0, 2),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function persistSettings() {
  try {
    const file = getSettingsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(settings, null, 2));
  } catch (error) {
    console.error('[OpenWisper] could not save settings:', error);
  }
}

function loadHistory() {
  try {
    const parsed = JSON.parse(fs.readFileSync(getHistoryPath(), 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.text === 'string' && item.text.trim())
      .slice(0, HISTORY_LIMIT)
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        text: item.text,
        at: Number.isFinite(item.at) ? item.at : Date.now(),
      }));
  } catch {
    return [];
  }
}

function persistHistory() {
  try {
    const file = getHistoryPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(history, null, 2));
  } catch (error) {
    console.error('[OpenWisper] could not save the clipboard history:', error);
  }
}

function addHistory(text) {
  const value = typeof text === 'string' ? text : '';
  if (!value.trim()) return null;
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    text: value,
    at: Date.now(),
  };
  history.unshift(item);
  if (history.length > HISTORY_LIMIT) history.length = HISTORY_LIMIT;
  persistHistory();
  broadcastSettings();
  return item;
}

function updateHistory(id, text) {
  const value = typeof text === 'string' ? text : '';
  if (typeof id !== 'string' || !id || !value.trim()) return false;
  const item = history.find((entry) => entry.id === id);
  if (!item) return false;
  if (item.text === value) return true;
  item.text = value;
  item.at = Date.now();
  persistHistory();
  return true;
}

function appVersion() {
  try {
    return app.getVersion();
  } catch {
    return '0.0.0';
  }
}

function rendererSettings() {
  const available = Boolean(updateInfo && updateInfo.ok && updateInfo.updateAvailable);
  return {
    bubbleSize: settings.bubbleSize,
    bubbleOpacity: settings.bubbleOpacity,
    bubbleShape: settings.bubbleShape,
    bubbleColor: settings.bubbleColor,
    bubbleIcon: settings.bubbleIcon,
    bubbleGlow: settings.bubbleGlow,
    bubbleJiggle: settings.bubbleJiggle,
    autoUpdate: settings.autoUpdate,
    groqApiKey: settings.groqApiKey,
    language: settings.language,
    mode: settings.mode,
    targetLanguage: settings.targetLanguage,
    hindiScript: settings.hindiScript,
    spellings: settings.spellings,
    speechModel: settings.speechModel,
    textModel: settings.textModel,
    chatModel: settings.chatModel,
    atriumUnlocked: settings.atriumUnlocked,
    atriumEnabled: settings.atriumEnabled,
    atriumGatewayUrl: settings.atriumGatewayUrl,
    atriumEmail: settings.atriumEmail,
    atriumAccessCode: settings.atriumAccessCode,
    atriumRefreshToken: settings.atriumRefreshToken,
    atriumSpeak: settings.atriumSpeak,
    atriumVoiceLang: settings.atriumVoiceLang,
    atriumVoiceName: settings.atriumVoiceName,
    atriumVoiceVolume: settings.atriumVoiceVolume,
    atriumVoiceRate: settings.atriumVoiceRate,
    atriumVoicePitch: settings.atriumVoicePitch,
    historyCount: history.length,
    shortcutLabel: getShortcutLabel(),
    platform: process.platform,
    contextAware: contextSupported,
    version: appVersion(),
    updateAvailable: available,
    latestVersion: available && updateInfo.latest ? updateInfo.latest : '',
    updateUrl: available && updateInfo.url ? updateInfo.url : RELEASES_URL,
  };
}

function broadcastSettings() {
  const payload = rendererSettings();
  if (overlayWindow && overlayReady && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('desktop:settings', payload);
  }
  if (studioWindow && !studioWindow.isDestroyed()) {
    studioWindow.webContents.send('desktop:settings', payload);
  }
}

function setSettingPatch(patch) {
  if (!patch || typeof patch !== 'object') return rendererSettings();
  let changed = false;
  let autoUpdateEnabled = false;
  if (patch.bubbleSize !== undefined) {
    const next = normalizeBubbleSize(patch.bubbleSize);
    if (next !== settings.bubbleSize) {
      settings.bubbleSize = next;
      changed = true;
    }
  }
  if (patch.bubbleOpacity !== undefined) {
    const next = normalizeOpacity(patch.bubbleOpacity);
    if (next !== settings.bubbleOpacity) {
      settings.bubbleOpacity = next;
      changed = true;
    }
  }
  if (patch.bubbleShape !== undefined) {
    const next = normalizeBubbleShape(patch.bubbleShape);
    if (next !== settings.bubbleShape) {
      settings.bubbleShape = next;
      changed = true;
    }
  }
  if (patch.bubbleColor !== undefined) {
    const next = normalizeBubbleColor(patch.bubbleColor);
    if (next !== settings.bubbleColor) {
      settings.bubbleColor = next;
      changed = true;
    }
  }
  if (patch.bubbleIcon !== undefined) {
    const next = normalizeBubbleIcon(patch.bubbleIcon);
    if (next !== settings.bubbleIcon) {
      settings.bubbleIcon = next;
      changed = true;
    }
  }
  if (patch.bubbleGlow !== undefined) {
    const next = Boolean(patch.bubbleGlow);
    if (next !== settings.bubbleGlow) {
      settings.bubbleGlow = next;
      changed = true;
    }
  }
  if (patch.bubbleJiggle !== undefined) {
    const next = Boolean(patch.bubbleJiggle);
    if (next !== settings.bubbleJiggle) {
      settings.bubbleJiggle = next;
      changed = true;
    }
  }
  if (patch.autoUpdate !== undefined) {
    const next = Boolean(patch.autoUpdate);
    if (next !== settings.autoUpdate) {
      settings.autoUpdate = next;
      changed = true;
      autoUpdateEnabled = next;
    }
  }
  if (patch.groqApiKey !== undefined) {
    const next = normalizeGroqKey(patch.groqApiKey);
    if (next !== settings.groqApiKey) {
      settings.groqApiKey = next;
      changed = true;
    }
  }
  if (patch.language !== undefined) {
    const next = normalizeLanguage(patch.language);
    if (next !== settings.language) {
      settings.language = next;
      changed = true;
    }
  }
  if (patch.mode !== undefined) {
    const next = normalizeMode(patch.mode);
    if (next !== settings.mode) {
      settings.mode = next;
      changed = true;
    }
  }
  if (patch.targetLanguage !== undefined) {
    const next = normalizeTargetLanguage(patch.targetLanguage);
    if (next !== settings.targetLanguage) {
      settings.targetLanguage = next;
      changed = true;
    }
  }
  if (patch.hindiScript !== undefined) {
    const next = Boolean(patch.hindiScript);
    if (next !== settings.hindiScript) {
      settings.hindiScript = next;
      changed = true;
    }
  }
  if (patch.spellings !== undefined) {
    const next = normalizeSpellings(patch.spellings);
    if (next !== settings.spellings) {
      settings.spellings = next;
      changed = true;
    }
  }
  if (patch.speechModel !== undefined) {
    const next = normalizeSpeechModel(patch.speechModel);
    if (next !== settings.speechModel) {
      settings.speechModel = next;
      changed = true;
    }
  }
  if (patch.textModel !== undefined) {
    const next = normalizeTextModel(patch.textModel);
    if (next !== settings.textModel) {
      settings.textModel = next;
      changed = true;
    }
  }
  if (patch.chatModel !== undefined) {
    const next = normalizeTextModel(patch.chatModel);
    if (next !== settings.chatModel) {
      settings.chatModel = next;
      changed = true;
    }
  }
  if (patch.atriumUnlocked !== undefined) {
    const next = patch.atriumUnlocked === true;
    if (next !== settings.atriumUnlocked) {
      settings.atriumUnlocked = next;
      changed = true;
    }
  }
  if (patch.atriumEnabled !== undefined) {
    const next = patch.atriumEnabled === true;
    if (next !== settings.atriumEnabled) {
      settings.atriumEnabled = next;
      changed = true;
    }
  }
  if (patch.atriumGatewayUrl !== undefined) {
    const next = normalizeAtriumUrl(patch.atriumGatewayUrl);
    if (next !== settings.atriumGatewayUrl) {
      settings.atriumGatewayUrl = next;
      changed = true;
    }
  }
  if (patch.atriumEmail !== undefined) {
    const next = normalizeAtriumText(patch.atriumEmail, 200);
    if (next !== settings.atriumEmail) {
      settings.atriumEmail = next;
      changed = true;
    }
  }
  if (patch.atriumAccessCode !== undefined) {
    const next = normalizeAtriumText(patch.atriumAccessCode, 200);
    if (next !== settings.atriumAccessCode) {
      settings.atriumAccessCode = next;
      changed = true;
    }
  }
  if (patch.atriumRefreshToken !== undefined) {
    const next = normalizeAtriumText(patch.atriumRefreshToken, 4000);
    if (next !== settings.atriumRefreshToken) {
      settings.atriumRefreshToken = next;
      changed = true;
    }
  }
  if (patch.atriumSpeak !== undefined) {
    const next = patch.atriumSpeak !== false;
    if (next !== settings.atriumSpeak) {
      settings.atriumSpeak = next;
      changed = true;
    }
  }
  if (patch.atriumVoiceLang !== undefined) {
    const next = normalizeAtriumVoiceLang(patch.atriumVoiceLang);
    if (next !== settings.atriumVoiceLang) {
      settings.atriumVoiceLang = next;
      changed = true;
    }
  }
  if (patch.atriumVoiceName !== undefined) {
    const next = normalizeAtriumText(patch.atriumVoiceName, 200);
    if (next !== settings.atriumVoiceName) {
      settings.atriumVoiceName = next;
      changed = true;
    }
  }
  if (patch.atriumVoiceVolume !== undefined) {
    const next = normalizeAtriumUnit(patch.atriumVoiceVolume, 0.9, 0, 1);
    if (next !== settings.atriumVoiceVolume) {
      settings.atriumVoiceVolume = next;
      changed = true;
    }
  }
  if (patch.atriumVoiceRate !== undefined) {
    const next = normalizeAtriumUnit(patch.atriumVoiceRate, 1, 0.5, 2);
    if (next !== settings.atriumVoiceRate) {
      settings.atriumVoiceRate = next;
      changed = true;
    }
  }
  if (patch.atriumVoicePitch !== undefined) {
    const next = normalizeAtriumUnit(patch.atriumVoicePitch, 1, 0, 2);
    if (next !== settings.atriumVoicePitch) {
      settings.atriumVoicePitch = next;
      changed = true;
    }
  }
  if (changed) {
    persistSettings();
    broadcastSettings();
    applyOverlayState();
  }
  if (autoUpdateEnabled) void runAutoUpdateCheck();
  return rendererSettings();
}

/* ---------- Screen helpers ---------- */

function collapsedWindowSize() {
  const side = settings.bubbleSize + ROOT_PAD * 2;
  return { width: side, height: side };
}

function bubbleBaseBounds() {
  const size = collapsedWindowSize();
  if (contextField) {
    const center = {
      x: Math.round(contextField.x + contextField.width / 2),
      y: Math.round(contextField.y + contextField.height / 2),
    };
    const display = screen.getDisplayNearestPoint(center);
    const area = display.workArea;
    const position = bubbleNearField(contextField, size, area);
    return { x: position.x, y: position.y, width: size.width, height: size.height, area };
  }
  const area = screen.getPrimaryDisplay().workArea;
  const position = defaultOverlayPosition(area, size, 24);
  return { x: position.x, y: position.y, width: size.width, height: size.height, area };
}

function cursorWorkArea() {
  const cursor = screen.getCursorScreenPoint();
  return screen.getDisplayNearestPoint(cursor).workArea;
}

/** AT-SPI reports device pixels on X11; Electron uses device-independent pixels. */
function toDipRect(rect) {
  const point = {
    x: Math.round(rect.x + rect.width / 2),
    y: Math.round(rect.y + rect.height / 2),
  };
  let scale = 1;
  try {
    scale = screen.getDisplayNearestPoint(point).scaleFactor || 1;
  } catch {
    scale = 1;
  }
  if (scale === 1) {
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }
  return {
    x: rect.x / scale,
    y: rect.y / scale,
    width: rect.width / scale,
    height: rect.height / scale,
  };
}

/* ---------- Overlay window state ---------- */

function currentMode() {
  if (overlayState.view === 'settings' || overlayState.phase === 'settings') return 'settings';
  if (overlayState.phase === 'idle') return 'bubble';
  if (overlayState.phase === 'review' || overlayState.phase === 'fallback' || overlayState.phase === 'error') {
    return 'review';
  }
  return 'bar';
}

function withFixedBounds(bounds) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayWindow.setResizable(true);
  overlayWindow.setBounds({
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height),
  });
  overlayWindow.setResizable(false);
}

function showOverlayInactive() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayWindow.showInactive();
  try {
    overlayWindow.moveTop();
  } catch {
    // Some Linux window managers ignore moveTop; alwaysOnTop still applies.
  }
}

function cancelHide() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function queueBubbleHide() {
  if (hideTimer) return;
  hideTimer = setTimeout(() => {
    hideTimer = null;
    if (!overlayWindow || overlayWindow.isDestroyed() || isQuitting) return;
    if (currentMode() !== 'bubble') return;
    if (contextField) return;
    overlayWindow.hide();
  }, 90);
}

function applyOverlayState() {
  if (!overlayWindow || overlayWindow.isDestroyed() || isQuitting || !overlayReady) return;
  const mode = currentMode();

  if (mode === 'bubble') {
    const canShow = Boolean(contextField) && !overlayWindow.isFocused();
    if (!canShow) {
      if (!contextField) queueBubbleHide();
      else overlayWindow.hide();
      return;
    }
    cancelHide();
    const base = bubbleBaseBounds();
    lastBubbleBounds = base;
    withFixedBounds({ x: base.x, y: base.y, width: base.width, height: base.height });
    showOverlayInactive();
    return;
  }

  cancelHide();
  let bounds;
  if (mode === 'settings') {
    if (contextField && lastBubbleBounds) {
      bounds = anchorBounds(
        lastBubbleBounds,
        { width: lastBubbleBounds.width, height: lastBubbleBounds.height },
        WINDOW_SIZES.settings,
        lastBubbleBounds.area,
      );
    } else {
      bounds = centerPosition(cursorWorkArea(), WINDOW_SIZES.settings);
    }
  } else {
    const anchor = lastBubbleBounds || bubbleBaseBounds();
    lastBubbleBounds = anchor;
    const target = mode === 'review' ? WINDOW_SIZES.review : WINDOW_SIZES.bar;
    bounds = anchorBounds(
      anchor,
      { width: anchor.width, height: anchor.height },
      target,
      anchor.area,
    );
  }

  withFixedBounds(bounds);
  if (mode === 'settings') {
    overlayWindow.show();
    overlayWindow.focus();
  } else {
    showOverlayInactive();
  }
}

/* ---------- Text-field context ---------- */

function handleContextField(rawField) {
  if (overlayState.phase !== 'idle' || overlayState.view === 'settings') return;
  if (overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isFocused()) return;

  if (!rawField) {
    contextField = null;
    capturedTarget = null;
    windowIdRequest += 1;
    applyOverlayState();
    return;
  }

  const field = toDipRect(rawField);
  contextField = field;
  capturedTarget = { app: rawField.app || '', windowId: null };
  const request = ++windowIdRequest;
  readActiveWindowId({
    display: process.env.DISPLAY,
    onResult: (id) => {
      if (request !== windowIdRequest) return;
      if (capturedTarget) capturedTarget.windowId = id;
    },
  });
  applyOverlayState();
}

function handleContextUnsupported(reason) {
  console.warn('[OpenWisper] text-field detection is not available:', reason);
  contextSupported = false;
  contextField = null;
  capturedTarget = null;
  broadcastSettings();
  applyOverlayState();
}

function startContextWatcher() {
  const scriptPath = contextHelperPath({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
  });
  if (process.platform !== 'linux') {
    contextSupported = false;
    return;
  }
  contextSupported = true;
  contextWatcher = createContextWatcher({
    platform: process.platform,
    scriptPath,
    onField: handleContextField,
    onUnsupported: handleContextUnsupported,
  });
  if (!contextWatcher.started) {
    contextSupported = false;
    contextWatcher = null;
  }
}

/* ---------- Overlay window ---------- */

function sendOverlayCommand(command) {
  if (overlayWindow && overlayReady && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('desktop:command', command);
  } else {
    pendingCommand = command;
  }
}

function createOverlayWindow() {
  const start = bubbleBaseBounds();
  overlayReady = false;

  overlayWindow = new BrowserWindow({
    x: start.x,
    y: start.y,
    width: start.width,
    height: start.height,
    title: 'OpenWisper',
    icon: getAppIconPath(),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    hasShadow: false,
    show: false,
    acceptFirstMouse: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  try {
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
  } catch (error) {
    console.warn('[OpenWisper] could not enable all-workspace visibility:', error);
  }

  overlayWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  overlayWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  overlayWindow.webContents.on('render-process-gone', (_event, details) => {
    if (isQuitting) return;
    console.error('[OpenWisper] overlay renderer stopped:', details.reason);
    overlayReady = false;
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.reload();
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    overlayReady = false;
  });

  overlayWindow.loadURL(`${appBaseUrl}/overlay.html`).catch((error) => {
    console.error('[OpenWisper] could not load overlay:', error);
  });
}

function requestDictation() {
  if (!appBaseUrl || !overlayWindow || overlayWindow.isDestroyed()) return;
  const { phase, view } = overlayState;
  if (view === 'settings' || phase === 'settings') return;

  if (phase === 'listening') {
    sendOverlayCommand('stop');
    return;
  }
  if (phase === 'permission') {
    sendOverlayCommand('cancel');
    return;
  }
  if (phase !== 'idle') return;

  if (!overlayReady) {
    pendingCommand = 'start';
    return;
  }

  if (contextField) {
    lastBubbleBounds = bubbleBaseBounds();
    sendOverlayCommand('start');
    return;
  }
  if (contextSupported) return;

  // Without text-field detection, the shortcut shows the bubble at the screen edge.
  const area = cursorWorkArea();
  const size = collapsedWindowSize();
  const position = defaultOverlayPosition(area, size, 24);
  const base = { x: position.x, y: position.y, width: size.width, height: size.height, area };
  lastBubbleBounds = base;
  cancelHide();
  withFixedBounds({ x: base.x, y: base.y, width: base.width, height: base.height });
  showOverlayInactive();
  sendOverlayCommand('show');
}

/* ---------- Settings sheet ---------- */

function openSettings(section = 'main') {
  const command = section === 'history' ? 'history' : section === 'update' ? 'update' : 'settings';
  if (!overlayWindow || overlayWindow.isDestroyed() || !overlayReady) {
    pendingSettings = command;
    return;
  }
  if (!lastBubbleBounds) {
    try {
      lastBubbleBounds = bubbleBaseBounds();
    } catch {
      lastBubbleBounds = null;
    }
  }
  overlayState = { phase: 'settings', view: 'settings' };
  applyOverlayState();
  overlayWindow.show();
  overlayWindow.focus();
  sendOverlayCommand(command);
}

/* ---------- Tray and menus ---------- */

function updateTrayMenu() {
  if (!tray) return;

  let label = 'Dictate now';
  let enabled = true;
  if (overlayState.phase === 'listening') {
    label = 'Stop dictation';
  } else if (overlayState.phase === 'permission') {
    label = 'Cancel dictation';
  } else if (overlayState.phase === 'processing') {
    label = 'Transcribing…';
    enabled = false;
  } else if (overlayState.phase === 'requesting' || overlayState.phase === 'inserting') {
    label = 'Working…';
    enabled = false;
  } else if (
    overlayState.phase === 'review' ||
    overlayState.phase === 'fallback' ||
    overlayState.phase === 'error' ||
    overlayState.phase === 'success' ||
    overlayState.phase === 'settings'
  ) {
    enabled = false;
  }

  const menu = Menu.buildFromTemplate([
    {
      label: `${label}    ${getShortcutLabel()}`,
      enabled,
      click: () => requestDictation(),
    },
    { type: 'separator' },
    { label: 'Settings…', click: () => openSettings('main') },
    { label: 'Clipboard history…', click: () => openSettings('history') },
    { label: 'Check for updates…', click: () => openSettings('update') },
    { label: 'Open OpenWisper', click: () => openStudio() },
    { type: 'separator' },
    { label: 'Quit OpenWisper', click: () => app.quit() },
  ]);

  tray.setContextMenu(menu);
}

function createTray() {
  let image = nativeImage.createFromPath(getTrayIconPath());
  if (image.isEmpty()) {
    console.warn('[OpenWisper] tray icon is missing. Run "npm run desktop:icons" to rebuild assets.');
    image = nativeImage.createEmpty();
  } else if (isMac) {
    image.setTemplateImage(true);
  }

  tray = new Tray(image);
  tray.setToolTip(`OpenWisper — ${getShortcutLabel()} to dictate`);
  if (!isMac) {
    tray.on('click', () => requestDictation());
  }
  updateTrayMenu();
}

function buildApplicationMenu() {
  const template = [];
  if (isMac) {
    template.push({
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }

  template.push({
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ],
  });
  template.push({
    label: 'View',
    submenu: [
      { role: 'reload' },
      ...(isDev ? [{ role: 'toggleDevTools' }] : []),
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { role: 'togglefullscreen' },
    ],
  });
  template.push({
    label: 'Window',
    submenu: [{ role: 'minimize' }, { role: 'close' }],
  });
  template.push({
    label: 'Help',
    submenu: [
      { label: 'Dictate now', click: () => requestDictation() },
      { label: 'Settings…', click: () => openSettings('main') },
      { label: 'Open OpenWisper', click: () => openStudio() },
    ],
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- Main window (settings and clipboard) ---------- */

function openStudio() {
  if (studioWindow && !studioWindow.isDestroyed()) {
    if (studioWindow.isMinimized()) studioWindow.restore();
    studioWindow.show();
    studioWindow.focus();
    return;
  }
  if (!appBaseUrl) return;

  studioWindow = new BrowserWindow({
    width: 480,
    height: 720,
    minWidth: 360,
    minHeight: 520,
    title: 'OpenWisper',
    icon: getAppIconPath(),
    backgroundColor: '#f3eee3',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  if (isMac && app.dock) app.dock.show();

  studioWindow.once('ready-to-show', () => {
    if (!studioWindow || studioWindow.isDestroyed()) return;
    studioWindow.show();
    studioWindow.focus();
  });
  studioWindow.on('closed', () => {
    studioWindow = null;
    if (isMac && app.dock) app.dock.hide();
  });
  studioWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  studioWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedUrl(url)) event.preventDefault();
  });
  studioWindow.loadURL(`${appBaseUrl}/`).catch((error) => {
    console.error('[OpenWisper] could not load the main window:', error);
  });
}

/* ---------- Inserting text ---------- */

function restoreClipboard(insertedText, previousText) {
  if (clipboardRestoreTimer) {
    clearTimeout(clipboardRestoreTimer);
    clipboardRestoreTimer = null;
  }

  clipboardRestoreTimer = setTimeout(() => {
    clipboardRestoreTimer = null;
    try {
      if (clipboard.readText() !== insertedText) return;
      if (previousText) clipboard.writeText(previousText);
      else clipboard.clear();
    } catch (error) {
      console.error('[OpenWisper] could not restore clipboard:', error);
    }
  }, 900);
}

async function insertIntoActiveApp(rawText) {
  const text = typeof rawText === 'string' ? rawText : '';
  if (!text.trim()) {
    return { ok: false, inserted: false, copied: false, message: 'There is no text to insert.' };
  }

  let previousText = '';
  try {
    previousText = clipboard.readText();
    clipboard.writeText(text);
  } catch (error) {
    console.error('[OpenWisper] clipboard write failed:', error);
    return {
      ok: false,
      inserted: false,
      copied: false,
      message: 'The clipboard is not available. The text is kept in the clipboard history.',
    };
  }

  const target = capturedTarget;
  const hasTarget = Boolean(target && target.windowId);
  if (hasTarget) {
    const focus = await focusTarget(target, process.platform);
    if (!focus.ok) {
      return {
        ok: false,
        inserted: false,
        copied: true,
        message: `The original window is no longer available. The text is copied — press ${getPasteLabel()} to paste it.`,
      };
    }
  } else if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return {
      ok: false,
      inserted: false,
      copied: true,
      message: `Auto-insert is not available here. The text is copied — press ${getPasteLabel()} to paste it.`,
    };
  }

  // Give the window manager a moment to finish restoring the target window.
  // On Windows and macOS the bubble never takes focus, so the open text app
  // still has focus and receives the paste directly.
  if (hasTarget) await new Promise((resolve) => setTimeout(resolve, 120));

  const pasteResult = await pasteIntoActiveApp(process.platform);
  if (!pasteResult.ok) {
    console.warn('[OpenWisper] auto-paste failed:', pasteResult.details || pasteResult.message);
    return {
      ok: false,
      inserted: false,
      copied: true,
      message:
        pasteResult.message ||
        `Auto-insert did not work. Press ${getPasteLabel()} to paste the copied text.`,
    };
  }

  restoreClipboard(text, previousText);
  return { ok: true, inserted: true, copied: true, message: 'Inserted.' };
}

/* ---------- Updates ---------- */

function compareVersions(a, b) {
  const left = String(a).replace(/^v/i, '').split('.').map((part) => parseInt(part, 10) || 0);
  const right = String(b).replace(/^v/i, '').split('.').map((part) => parseInt(part, 10) || 0);
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

async function runAutoUpdateCheck() {
  if (!settings.autoUpdate) return;
  const info = await checkForUpdate();
  if (info.ok) {
    updateInfo = info;
    broadcastSettings();
  }
}

async function checkForUpdate() {
  const current = appVersion();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'OpenWisper' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
    const data = await response.json();
    const latest = String(data.tag_name || '').replace(/^v/i, '');
    if (!latest) throw new Error('The release has no tag.');
    const url =
      typeof data.html_url === 'string' && data.html_url.startsWith('https://github.com/wayezmok-web/open-wisper/')
        ? data.html_url
        : RELEASES_URL;
    return {
      ok: true,
      current,
      latest,
      updateAvailable: compareVersions(latest, current) > 0,
      url,
    };
  } catch (error) {
    return {
      ok: false,
      current,
      error: 'Could not check for updates. Check your internet connection and try again.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

/* ---------- IPC ---------- */

function isOverlaySender(event) {
  return Boolean(
    overlayWindow &&
      !overlayWindow.isDestroyed() &&
      event &&
      event.sender === overlayWindow.webContents,
  );
}

function isStudioSender(event) {
  return Boolean(
    studioWindow &&
      !studioWindow.isDestroyed() &&
      event &&
      event.sender === studioWindow.webContents,
  );
}

function isAppSender(event) {
  return isOverlaySender(event) || isStudioSender(event);
}

function isTrustedUrl(url) {
  if (!appBaseUrl || !url) return false;
  try {
    return new URL(url).origin === new URL(appBaseUrl).origin;
  } catch {
    return false;
  }
}

function configurePermissions() {
  const ses = session.defaultSession;
  const audioPermissions = new Set(['media', 'microphone', 'audioCapture']);

  ses.setPermissionRequestHandler((webContents, permission, callback, details = {}) => {
    const trusted =
      isTrustedUrl(webContents.getURL()) || isTrustedUrl(details.requestingUrl || '');
    const mediaTypes = Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
    const wantsAudio =
      audioPermissions.has(permission) &&
      (mediaTypes.length === 0 || mediaTypes.includes('audio'));
    callback(Boolean(trusted && wantsAudio));
  });

  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return audioPermissions.has(permission) && isTrustedUrl(requestingOrigin);
  });

  ses.setDevicePermissionHandler(() => false);
}

function setupIpc() {
  ipcMain.on('overlay:ready', (event) => {
    if (!isOverlaySender(event)) return;
    overlayReady = true;
    overlayWindow.webContents.send('desktop:settings', rendererSettings());

    const queued = pendingCommand;
    pendingCommand = null;
    const settingsCommand = pendingSettings;
    pendingSettings = null;

    if (settingsCommand) {
      overlayState = { phase: 'settings', view: 'settings' };
      applyOverlayState();
      overlayWindow.show();
      overlayWindow.focus();
      overlayWindow.webContents.send('desktop:command', settingsCommand);
      return;
    }

    if (queued) overlayWindow.webContents.send('desktop:command', queued);
    applyOverlayState();
  });

  ipcMain.on('overlay:phase', (event, payload) => {
    if (!isOverlaySender(event)) return;
    const phase =
      payload && typeof payload.phase === 'string' && VALID_PHASES.has(payload.phase)
        ? payload.phase
        : 'idle';
    const view = payload && payload.view === 'settings' ? 'settings' : 'bubble';
    overlayState = { phase, view };
    applyOverlayState();
    updateTrayMenu();
  });

  ipcMain.handle('desktop:get-settings', (event) => {
    if (!isAppSender(event)) return null;
    return rendererSettings();
  });

  ipcMain.handle('desktop:set-settings', (event, patch) => {
    if (!isAppSender(event)) return null;
    return setSettingPatch(patch);
  });

  ipcMain.handle('app:open-external', async (event, payload) => {
    if (!isAppSender(event) && !isOverlaySender(event)) return false;
    const url = payload && typeof payload.url === 'string' ? payload.url : '';
    if (!/^https:\/\/(console\.groq\.com\/keys|github\.com\/wayezmok-web\/open-wisper\/)/.test(url)) {
      return false;
    }
    try {
      await shell.openExternal(url);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('overlay:insert', async (event, payload) => {
    if (!isOverlaySender(event)) {
      return { ok: false, inserted: false, copied: false, message: 'Not allowed.' };
    }
    return insertIntoActiveApp(payload && payload.text);
  });

  ipcMain.handle('overlay:copy', (event, payload) => {
    if (!isAppSender(event)) return false;
    const text = payload && typeof payload.text === 'string' ? payload.text : '';
    try {
      clipboard.writeText(text);
      return true;
    } catch (error) {
      console.error('[OpenWisper] copy failed:', error);
      return false;
    }
  });

  ipcMain.handle('overlay:dismiss', async (event) => {
    if (!isOverlaySender(event)) return { ok: false };
    const target = capturedTarget;
    if (target && target.windowId) {
      try {
        await focusTarget(target, process.platform);
      } catch {
        // The original window may be gone; the bubble then stays hidden.
      }
    }
    return { ok: true };
  });

  ipcMain.handle('history:list', (event) => {
    if (!isAppSender(event)) return [];
    return history.slice();
  });

  ipcMain.handle('history:add', (event, payload) => {
    if (!isAppSender(event)) return null;
    return addHistory(payload && payload.text);
  });

  ipcMain.handle('history:update', (event, payload) => {
    if (!isAppSender(event)) return false;
    return updateHistory(payload && payload.id, payload && payload.text);
  });

  ipcMain.handle('history:clear', (event) => {
    if (!isAppSender(event)) return false;
    history = [];
    persistHistory();
    broadcastSettings();
    return true;
  });

  ipcMain.handle('mic:request', async (event) => {
    if (!isAppSender(event)) return { ok: false };
    if (process.platform === 'darwin') {
      try {
        const granted = await systemPreferences.askForMediaAccess('microphone');
        return { ok: Boolean(granted) };
      } catch {
        return { ok: false };
      }
    }
    return { ok: true };
  });

  ipcMain.handle('updates:check', async (event) => {
    if (!isAppSender(event)) {
      return { ok: false, current: appVersion(), error: 'Not allowed.' };
    }
    const info = await checkForUpdate();
    if (info.ok) {
      updateInfo = info;
      broadcastSettings();
    }
    return info;
  });

  ipcMain.handle('updates:open', async (event, payload) => {
    if (!isAppSender(event)) return false;
    const requested = payload && typeof payload.url === 'string' ? payload.url : '';
    const safe = requested.startsWith('https://github.com/wayezmok-web/open-wisper/')
      ? requested
      : RELEASES_URL;
    try {
      await shell.openExternal(safe);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.on('overlay:hide', (event) => {
    if (!isOverlaySender(event) || !overlayWindow || overlayWindow.isDestroyed()) return;
    if (overlayState.phase === 'idle' && !contextField) overlayWindow.hide();
  });

  ipcMain.on('app:open-studio', (event) => {
    if (isOverlaySender(event)) openStudio();
  });

  ipcMain.on('app:quit', (event) => {
    if (!isAppSender(event) && !isOverlaySender(event)) return;
    app.quit();
  });
}

/* ---------- App lifecycle ---------- */

function registerShortcut() {
  try {
    const registered = globalShortcut.register(SHORTCUT, requestDictation);
    if (!registered) {
      console.warn('[OpenWisper] global shortcut is already in use:', SHORTCUT);
    }
  } catch (error) {
    console.error('[OpenWisper] could not register global shortcut:', error);
  }
}

async function startApp() {
  settings = loadSettings();
  history = loadHistory();

  if (isDev) {
    appBaseUrl = DEV_URL;
  } else {
    staticServer = createStaticServer(path.join(__dirname, '..', 'dist'));
    appBaseUrl = await staticServer.listen(APP_PORT);
  }

  configurePermissions();
  setupIpc();
  buildApplicationMenu();
  if (isMac && app.dock) app.dock.hide();

  createOverlayWindow();
  createTray();
  registerShortcut();
  startContextWatcher();
  openStudio();
  broadcastSettings();

  if (settings.autoUpdate) {
    autoUpdateTimer = setTimeout(() => {
      autoUpdateTimer = null;
      void runAutoUpdateCheck();
    }, 1800);
  }
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (app.isReady()) openStudio();
    else app.whenReady().then(() => openStudio());
  });

  app.whenReady().then(startApp).catch((error) => {
    console.error('[OpenWisper] failed to start:', error);
    app.quit();
  });

  app.on('activate', () => {
    if (app.isReady()) openStudio();
  });

  // The tray keeps the app alive even when the main window is closed.
  app.on('window-all-closed', () => undefined);

  app.on('before-quit', () => {
    isQuitting = true;
    cancelHide();
    if (autoUpdateTimer) {
      clearTimeout(autoUpdateTimer);
      autoUpdateTimer = null;
    }
    if (clipboardRestoreTimer) clearTimeout(clipboardRestoreTimer);
    if (contextWatcher) {
      contextWatcher.stop();
      contextWatcher = null;
    }
    globalShortcut.unregisterAll();
    if (staticServer) {
      staticServer.close().catch(() => undefined);
      staticServer = null;
    }
  });
}
