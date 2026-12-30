'use strict';

const { execFile } = require('node:child_process');

function runCommand(file, args, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

/**
 * Commands that send the paste shortcut to whichever window has focus.
 * The clipboard is filled by the main process before these commands run.
 */
function getPastePlan(platform, env = process.env) {
  if (platform === 'win32') {
    const script =
      "$ws = New-Object -ComObject WScript.Shell; Start-Sleep -Milliseconds 90; $ws.SendKeys('^v')";
    return {
      label: 'Ctrl+V',
      attempts: [{ file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', script] }],
    };
  }

  if (platform === 'darwin') {
    return {
      label: '⌘V',
      attempts: [
        {
          file: 'osascript',
          args: ['-e', 'tell application "System Events" to keystroke "v" using command down'],
        },
      ],
    };
  }

  if (platform === 'linux') {
    const xdotool = { file: 'xdotool', args: ['key', '--clearmodifiers', 'ctrl+v'] };
    const wtype = { file: 'wtype', args: ['-M', 'ctrl', '-k', 'v', '-m', 'ctrl'] };
    const onWayland = Boolean(env.WAYLAND_DISPLAY) && !env.DISPLAY;
    return {
      label: 'Ctrl+V',
      attempts: onWayland ? [wtype, xdotool] : [xdotool, wtype],
    };
  }

  return null;
}

/**
 * Bring the captured target window back to the front before pasting. Only X11
 * window ids are supported today; when there is no usable target the caller
 * falls back to the clipboard.
 */
function getFocusPlan(target, platform, env = process.env) {
  if (platform !== 'linux') return null;
  if (!target || !target.windowId) return null;
  const onWayland = Boolean(env.WAYLAND_DISPLAY) && !env.DISPLAY;
  if (onWayland) return null;
  return [{ file: 'xdotool', args: ['windowactivate', '--sync', String(target.windowId)] }];
}

async function focusTarget(target, platform, runner = runCommand) {
  const plan = getFocusPlan(target, platform);
  if (!plan) return { ok: false, message: 'target-window-unavailable' };
  for (const attempt of plan) {
    try {
      await runner(attempt.file, attempt.args);
      return { ok: true, via: attempt.file };
    } catch {
      // Try the next plan entry.
    }
  }
  return { ok: false, message: 'focus-failed' };
}

/**
 * Send the paste shortcut to the focused app. Tries each available helper and
 * returns a clear message if none worked. No Electron imports here so this can
 * be tested with a fake command runner.
 */
async function pasteIntoActiveApp(platform, runner = runCommand) {
  const plan = getPastePlan(platform);
  if (!plan) {
    return {
      ok: false,
      copied: true,
      message: 'Auto-paste is not supported on this system. Press Ctrl+V to paste the copied text.',
    };
  }

  const failures = [];
  for (const attempt of plan.attempts) {
    try {
      await runner(attempt.file, attempt.args);
      return { ok: true, copied: true, via: attempt.file };
    } catch (error) {
      const code = error && (error.code || error.message || 'failed');
      failures.push(`${attempt.file}: ${code}`);
    }
  }

  let hint = '';
  if (platform === 'linux') {
    hint =
      ' On Linux, install xdotool for X11 or wtype for Wayland to enable auto-paste.';
  } else if (platform === 'darwin') {
    hint =
      ' Allow OpenWisper in System Settings → Privacy & Security → Accessibility to enable auto-paste.';
  } else if (platform === 'win32') {
    hint = ' Check that PowerShell is available and try again.';
  }

  return {
    ok: false,
    copied: true,
    message: `Auto-paste did not work.${hint} Your text is copied — press ${plan.label} to paste it.`,
    details: failures.join('; '),
  };
}

module.exports = { getPastePlan, pasteIntoActiveApp, getFocusPlan, focusTarget, runCommand };
