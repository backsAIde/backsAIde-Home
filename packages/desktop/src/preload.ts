import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Bridge } from './shared.js';

const EVENTS = new Set(['vault', 'state', 'closing', 'mail', 'mailto', 'target', 'key', 'agents', 'term', 'open', 'modules', 'under', 'chosen', 'voice', 'update']);

const bridge: Bridge = {
  call: (name, ...args) => ipcRenderer.invoke('home:call', name, args),
  desk: (name, ...args) => ipcRenderer.invoke('home:desk', name, args),
  pathOf: (file) => webUtils.getPathForFile(file),
  on: (event, fn) => {
    if (EVENTS.has(event)) ipcRenderer.on(`home:${event}`, (_e, data) => fn(data));
  },
};
contextBridge.exposeInMainWorld('home', bridge);
