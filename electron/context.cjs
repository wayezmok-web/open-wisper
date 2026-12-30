'use strict';

const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/** Path of the AT-SPI helper script, in dev and in a packaged app. */
function contextHelperPath({ isPackaged, resourcesPath }) {
  if (isPackaged) return path.join(resourcesPath, 'scripts', 'atspi-context.py');
  return path.join(path.dirname(__filename), '..', 'scripts', 'atspi-context.py');
}

/**
 * Start the Linux AT-SPI focus watcher. The helper prints one JSON object per
 * line: { supported: true, field: {x, y, width, height, role, app} } or
 * { supported: true, field: null }, and { supported: false, reason } when
 * accessibility is not available.
 */
function createContextWatcher({ platform, scriptPath, onField, onUnsupported }) {
  if (platform !== 'linux' || !scriptPath || !fs.existsSync(scriptPath)) {
    return { started: false, stop() {} };
  }

  let child = null;
  let buffer = '';
  let stopped = false;

  function handleLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') return;

    if (message.supported === false) {
      onUnsupported(typeof message.reason === 'string' ? message.reason : 'unsupported');
      return;
    }
    if (message.supported !== true) return;

    const field = message.field;
    if (
      field &&
      typeof field === 'object' &&
      Number.isFinite(field.x) &&
      Number.isFinite(field.y) &&
      Number.isFinite(field.width) &&
      Number.isFinite(field.height) &&
      field.width > 0 &&
      field.height > 0
    ) {
      onField({
        x: field.x,
        y: field.y,
        width: field.width,
        height: field.height,
        role: typeof field.role === 'string' ? field.role : '',
        app: typeof field.app === 'string' ? field.app : '',
      });
    } else if (field === null) {
      onField(null);
    }
  }

  try {
    child = spawn('python3', [scriptPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch {
    onUnsupported('python-missing');
    return { started: false, stop() {} };
  }

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      handleLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  });

  // Keep the last error lines for troubleshooting, but do not spam the log.
  let stderrTail = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk).slice(-400);
  });

  child.on('error', (error) => {
    if (stopped) return;
    console.warn('[OpenWisper] text-field watcher could not start:', error.message);
    onUnsupported('helper-error');
  });

  child.on('exit', () => {
    if (stopped) return;
    if (stderrTail.trim()) {
      console.warn('[OpenWisper] text-field watcher output:', stderrTail.trim());
    }
    onUnsupported('helper-exited');
  });

  return {
    started: true,
    stop() {
      stopped = true;
      try {
        child?.kill();
      } catch {
        // The process may already be gone.
      }
      child = null;
    },
  };
}

/** Read the active X11 window id. Returns null on Wayland or when xdotool is missing. */
function readActiveWindowId({ display, onResult }) {
  if (!display) {
    onResult(null);
    return;
  }
  execFile('xdotool', ['getactivewindow'], { timeout: 1500, windowsHide: true }, (error, stdout) => {
    if (error) {
      onResult(null);
      return;
    }
    const id = String(stdout).trim();
    onResult(/^\d+$/.test(id) ? id : null);
  });
}

module.exports = { createContextWatcher, contextHelperPath, readActiveWindowId };
