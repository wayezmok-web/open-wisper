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
  onCommand: (callback) => subscribe('desktop:command', callback),
  onSettings: (callback) => subscribe('desktop:settings', callback),
  ready: () => ipcRenderer.send('overlay:ready'),
  phase: (payload) => ipcRenderer.send('overlay:phase', payload),
  insertText: (text) => ipcRenderer.invoke('overlay:insert', { text }),
  copyText: (text) => ipcRenderer.invoke('overlay:copy', { text }),
  openStudio: () => ipcRenderer.send('app:open-studio'),
  hide: () => ipcRenderer.send('overlay:hide'),
});
