'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const listeners = new Map();
ipcRenderer.on('state', (e, { kind, data }) => (listeners.get(kind) || []).forEach((cb) => cb(data)));
ipcRenderer.on('stage', (e, { kind, data }) => (listeners.get('stage:' + kind) || []).forEach((cb) => cb(data)));
contextBridge.exposeInMainWorld('api', {
  invoke: (area, action, args) => ipcRenderer.invoke('invoke', area, action, args),
  on: (kind, cb) => { if (!listeners.has(kind)) listeners.set(kind, []); listeners.get(kind).push(cb); },
  pathForFile: (file) => webUtils.getPathForFile(file),
  report: (type, data) => { if (['ready', 'status', 'ended', 'error', 'preview', 'key'].includes(type)) ipcRenderer.send('stage:' + type, data); },
});
