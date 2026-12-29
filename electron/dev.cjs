'use strict';

const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const electronBinary = require('electron');
const viteBin = require.resolve('vite/bin/vite.js');
const devUrl = 'http://127.0.0.1:3000/overlay.html';

let vite = null;
let electronChild = null;
let readyTimer = null;
let shuttingDown = false;
let attempts = 0;

function stop(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (readyTimer) clearInterval(readyTimer);
  try {
    if (electronChild && !electronChild.killed) electronChild.kill();
  } catch {
    // The child may already be closed.
  }
  try {
    if (vite && !vite.killed) vite.kill();
  } catch {
    // Vite may already be closed.
  }
  setTimeout(() => process.exit(exitCode), 160);
}

function startElectron() {
  if (shuttingDown || electronChild) return;
  console.log('[OpenWisper] Vite is ready. Starting the desktop app...');
  electronChild = spawn(electronBinary, ['.', '--dev'], { cwd: root, stdio: 'inherit' });

  electronChild.on('exit', (code, signal) => {
    if (!shuttingDown) stop(signal ? 0 : code || 0);
  });
  electronChild.on('error', (error) => {
    console.error('[OpenWisper] Could not start Electron:', error);
    stop(1);
  });
}

function checkReady() {
  if (shuttingDown || electronChild) return;
  attempts += 1;

  const request = http.get(devUrl, { timeout: 1000 }, (response) => {
    response.resume();
    if (response.statusCode && response.statusCode < 500) {
      if (readyTimer) {
        clearInterval(readyTimer);
        readyTimer = null;
      }
      startElectron();
    }
  });
  request.on('error', () => undefined);
  request.on('timeout', () => request.destroy());

  if (attempts > 160) {
    console.error('[OpenWisper] Timed out waiting for the Vite dev server.');
    stop(1);
  }
}

vite = spawn(process.execPath, [viteBin, '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'inherit',
});

vite.on('error', (error) => {
  console.error('[OpenWisper] Could not start Vite:', error);
  stop(1);
});
vite.on('exit', (code) => {
  if (!shuttingDown) {
    console.error('[OpenWisper] Vite stopped before the desktop app closed.');
    stop(code || 1);
  }
});

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

checkReady();
readyTimer = setInterval(checkReady, 300);
