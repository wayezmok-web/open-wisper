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
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createStaticServer } = require('./static-server.cjs');
const { pasteIntoActiveApp } = require('./inserter.cjs');
const { defaultOverlayPosition, expandedBounds, fitPosition } = require('./layout.cjs');

if (process.platform === 'linux') {
  // Lets Electron use the desktop portal for global shortcuts on Wayland.
  app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
}
app.setAppUserModelId('app.openwisper.desktop');

const isMac = process.platform === 'darwin';
const isDev = process.argv.includes('--dev');
const DEV_URL = 'http://127.0.0.1:3000';
// A fixed loopback port keeps the browser cache origin stable between launches,
// so the downloaded Whisper model does not need to be fetched again.
const APP_PORT = 47826;
const SHORTCUT = 'CommandOrControl+Shift+Space';
const COLLAPSED = Object.freeze({ width: 108, height: 108 });
const EXPANDED = Object.freeze({ width: 376, height: 320 });
const DEFAULT_SETTINGS = Object.freeze({
  keepSquareVisible: true,
  autoInsert: true,
  overlayPosition: null,
});
const VALID_PHASES = new Set(['idle', 'requesting', 'recording', 'processing', 'success', 'notice', 'error']);

let staticServer = null;
let appBaseUrl = null;
let overlayWindow = null;
let studioWindow = null;
let tray = null;
let settings = { ...DEFAULT_SETTINGS };
let overlayReady = false;
let pendingCommand = null;
let overlayPhase = 'idle';
let overlayExpanded = false;
let isQuitting = false;
let clipboardRestoreTimer = null;
let moveSaveTimer = null;

/* ---------- Settings and labels ---------- */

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

function loadSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(getSettingsPath(), 'utf8'));
    const position = parsed && parsed.overlayPosition;
    return {
      keepSquareVisible:
        typeof parsed.keepSquareVisible === 'boolean'
          ? parsed.keepSquareVisible
          : DEFAULT_SETTINGS.keepSquareVisible,
      autoInsert:
        typeof parsed.autoInsert === 'boolean' ? parsed.autoInsert : DEFAULT_SETTINGS.autoInsert,
      overlayPosition:
        position && Number.isFinite(position.x) && Number.isFinite(position.y)
          ? { x: Math.round(position.x), y: Math.round(position.y) }
          : null,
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

function rendererSettings() {
  return {
    autoInsert: settings.autoInsert,
    keepSquareVisible: settings.keepSquareVisible,
    shortcutLabel: getShortcutLabel(),
    platform: process.platform,
  };
}

function broadcastSettings() {
  if (overlayWindow && overlayReady && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('desktop:settings', rendererSettings());
  }
}

function setSetting(key, value) {
  if (key !== 'keepSquareVisible' && key !== 'autoInsert') return;
  settings[key] = Boolean(value);
  persistSettings();
  updateTrayMenu();
  broadcastSettings();

  if (key === 'keepSquareVisible') {
    if (settings.keepSquareVisible) {
      showOverlay();
    } else if (overlayPhase === 'idle' && overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.hide();
    }
  }
}

/* ---------- Screen helpers ---------- */

function workAreaAt(x, y) {
  const display = screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) });
  return display.workArea;
}

function getBasePosition() {
  const fallback = defaultOverlayPosition(screen.getPrimaryDisplay().workArea, COLLAPSED);
  const candidate = settings.overlayPosition || fallback;
  const area = workAreaAt(candidate.x + COLLAPSED.width / 2, candidate.y + COLLAPSED.height / 2);
  return fitPosition(candidate, COLLAPSED, area);
}

function applyOverlayBounds(expanded) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const base = getBasePosition();
  const area = workAreaAt(base.x + COLLAPSED.width / 2, base.y + COLLAPSED.height / 2);
  const target = expanded
    ? expandedBounds(base, COLLAPSED, EXPANDED, area)
    : { x: base.x, y: base.y, width: COLLAPSED.width, height: COLLAPSED.height };

  if (
    !settings.overlayPosition ||
    settings.overlayPosition.x !== base.x ||
    settings.overlayPosition.y !== base.y
  ) {
    settings.overlayPosition = base;
    persistSettings();
  }

  overlayExpanded = expanded;
  overlayWindow.setResizable(true);
  overlayWindow.setBounds(target);
  overlayWindow.setResizable(false);
}

function handleOverlayMoved() {
  if (overlayExpanded || !overlayWindow || overlayWindow.isDestroyed() || isQuitting) return;
  if (moveSaveTimer) clearTimeout(moveSaveTimer);

  moveSaveTimer = setTimeout(() => {
    moveSaveTimer = null;
    if (overlayExpanded || !overlayWindow || overlayWindow.isDestroyed()) return;

    const bounds = overlayWindow.getBounds();
    const area = workAreaAt(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    const fitted = fitPosition({ x: bounds.x, y: bounds.y }, COLLAPSED, area);

    // Snap the square back on screen if it was dragged past an edge.
    if (fitted.x !== bounds.x || fitted.y !== bounds.y) {
      overlayWindow.setResizable(true);
      overlayWindow.setBounds({ x: fitted.x, y: fitted.y, ...COLLAPSED });
      overlayWindow.setResizable(false);
    }

    if (
      !settings.overlayPosition ||
      settings.overlayPosition.x !== fitted.x ||
      settings.overlayPosition.y !== fitted.y
    ) {
      settings.overlayPosition = fitted;
      persistSettings();
    }
  }, 180);
}

/* ---------- Overlay window ---------- */

function showOverlay() {
  if (!overlayWindow || overlayWindow.isDestroyed() || !overlayReady) return;
  overlayWindow.showInactive();
  try {
    overlayWindow.moveTop();
  } catch {
    // Some Linux window managers ignore moveTop; alwaysOnTop still applies.
  }
}

function sendOverlayCommand(command) {
  if (overlayWindow && overlayReady && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('desktop:command', command);
  } else {
    pendingCommand = command;
  }
}

function createOverlayWindow() {
  const base = getBasePosition();
  overlayReady = false;
  overlayExpanded = false;

  overlayWindow = new BrowserWindow({
    x: base.x,
    y: base.y,
    width: COLLAPSED.width,
    height: COLLAPSED.height,
    title: 'OpenWisper',
    icon: getAppIconPath(),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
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

  overlayWindow.on('moved', handleOverlayMoved);
  overlayWindow.on('move', handleOverlayMoved);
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

  if (
    overlayPhase === 'idle' ||
    overlayPhase === 'success' ||
    overlayPhase === 'notice' ||
    overlayPhase === 'error'
  ) {
    if (overlayReady) showOverlay();
    sendOverlayCommand('start');
  } else if (overlayPhase === 'recording') {
    sendOverlayCommand('stop');
  } else if (overlayPhase === 'requesting') {
    sendOverlayCommand('cancel');
  }
  // While processing, the shortcut intentionally does nothing.
}

/* ---------- Tray and menus ---------- */

function updateTrayMenu() {
  if (!tray) return;

  let label = 'Dictate now';
  let enabled = true;
  if (overlayPhase === 'recording') {
    label = 'Stop dictation';
  } else if (overlayPhase === 'requesting') {
    label = 'Cancel dictation';
  } else if (overlayPhase === 'processing') {
    label = 'Transcribing…';
    enabled = false;
  }

  const menu = Menu.buildFromTemplate([
    {
      label: `${label}    ${getShortcutLabel()}`,
      enabled,
      click: () => requestDictation(),
    },
    { type: 'separator' },
    {
      label: 'Show floating square',
      type: 'checkbox',
      checked: settings.keepSquareVisible,
      click: (item) => setSetting('keepSquareVisible', item.checked),
    },
    {
      label: 'Insert text automatically',
      type: 'checkbox',
      checked: settings.autoInsert,
      click: (item) => setSetting('autoInsert', item.checked),
    },
    { label: 'Open OpenWisper Studio', click: () => openStudio() },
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
      { label: 'Open OpenWisper Studio', click: () => openStudio() },
    ],
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- Studio window ---------- */

function openStudio() {
  if (studioWindow && !studioWindow.isDestroyed()) {
    if (studioWindow.isMinimized()) studioWindow.restore();
    studioWindow.show();
    studioWindow.focus();
    return;
  }
  if (!appBaseUrl) return;

  studioWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    title: 'OpenWisper Studio',
    icon: getAppIconPath(),
    backgroundColor: '#f3eee3',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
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
    console.error('[OpenWisper] could not load Studio:', error);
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
      message: 'The clipboard is not available. Open OpenWisper Studio from the tray menu to copy the text there.',
    };
  }

  if (!settings.autoInsert) {
    return {
      ok: true,
      inserted: false,
      copied: true,
      message: `Copied. Press ${getPasteLabel()} in your app to paste it.`,
    };
  }

  const pasteResult = await pasteIntoActiveApp(process.platform);
  if (!pasteResult.ok) {
    console.warn('[OpenWisper] auto-paste failed:', pasteResult.details || pasteResult.message);
    return {
      ok: false,
      inserted: false,
      copied: true,
      message:
        pasteResult.message ||
        `Auto-paste did not work. Press ${getPasteLabel()} to paste the copied text.`,
    };
  }

  restoreClipboard(text, previousText);
  return { ok: true, inserted: true, copied: true, message: 'Inserted.' };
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

    if (queued === 'start') showOverlay();
    if (queued) overlayWindow.webContents.send('desktop:command', queued);
    if (queued !== 'start') {
      if (settings.keepSquareVisible) showOverlay();
      else overlayWindow.hide();
    }
  });

  ipcMain.on('overlay:phase', (event, payload) => {
    if (!isOverlaySender(event)) return;
    const phase =
      payload && typeof payload.phase === 'string' && VALID_PHASES.has(payload.phase)
        ? payload.phase
        : 'idle';
    overlayPhase = phase;
    const expanded = Boolean(payload && payload.expanded) && phase !== 'idle';

    if (expanded) {
      applyOverlayBounds(true);
      showOverlay();
    } else if (phase === 'idle') {
      applyOverlayBounds(false);
      if (overlayReady) {
        if (settings.keepSquareVisible) showOverlay();
        else overlayWindow.hide();
      }
    } else {
      applyOverlayBounds(false);
    }

    updateTrayMenu();
  });

  ipcMain.handle('desktop:get-settings', (event) => {
    if (!isOverlaySender(event)) return null;
    return rendererSettings();
  });

  ipcMain.handle('overlay:insert', async (event, payload) => {
    if (!isOverlaySender(event)) {
      return { ok: false, inserted: false, copied: false, message: 'Not allowed.' };
    }
    return insertIntoActiveApp(payload && payload.text);
  });

  ipcMain.handle('overlay:copy', (event, payload) => {
    if (!isOverlaySender(event)) return false;
    const text = payload && typeof payload.text === 'string' ? payload.text : '';
    try {
      clipboard.writeText(text);
      return true;
    } catch (error) {
      console.error('[OpenWisper] copy failed:', error);
      return false;
    }
  });

  ipcMain.on('overlay:hide', (event) => {
    if (!isOverlaySender(event) || !overlayWindow || overlayWindow.isDestroyed()) return;
    if (overlayPhase === 'idle') overlayWindow.hide();
  });

  ipcMain.on('app:open-studio', (event) => {
    if (isOverlaySender(event)) openStudio();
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

  // The tray keeps the app alive even when the Studio window is closed.
  app.on('window-all-closed', () => undefined);

  app.on('before-quit', () => {
    isQuitting = true;
    if (clipboardRestoreTimer) clearTimeout(clipboardRestoreTimer);
    if (moveSaveTimer) clearTimeout(moveSaveTimer);
    globalShortcut.unregisterAll();
    if (staticServer) {
      staticServer.close().catch(() => undefined);
      staticServer = null;
    }
  });
}
