'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => undefined;
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('localflowDesktop', {
  isDesktop: true,
  platform: process.platform,
  getSettings: () => ipcRenderer.invoke('desktop:get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('desktop:set-settings', patch),
  onCommand: (callback) => subscribe('desktop:command', callback),
  onSettings: (callback) => subscribe('desktop:settings', callback),
  ready: () => ipcRenderer.send('overlay:ready'),
  phase: (payload) => ipcRenderer.send('overlay:phase', payload),
  insertText: (text) => ipcRenderer.invoke('overlay:insert', { text }),
  copyText: (text) => ipcRenderer.invoke('overlay:copy', { text }),
  dismiss: () => ipcRenderer.invoke('overlay:dismiss'),
  requestMicPermission: () => ipcRenderer.invoke('mic:request'),
  getHistory: () => ipcRenderer.invoke('history:list'),
  addHistory: (text) => ipcRenderer.invoke('history:add', { text }),
  updateHistory: (id, text) => ipcRenderer.invoke('history:update', { id, text }),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  checkUpdate: () => ipcRenderer.invoke('updates:check'),
  openUpdate: (url) => ipcRenderer.invoke('updates:open', { url }),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', { url }),
  openStudio: () => ipcRenderer.send('app:open-studio'),
  quitApp: () => ipcRenderer.send('app:quit'),
  hide: () => ipcRenderer.send('overlay:hide'),
});
