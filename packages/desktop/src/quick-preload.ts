import { contextBridge, ipcRenderer } from 'electron';
import type { QuickBridge } from './shared.js';

const bridge: QuickBridge = {
  save: (text, task) => ipcRenderer.invoke('quick:save', text, task),
  speech: (sound) => ipcRenderer.invoke('quick:speech', sound),
  close: () => ipcRenderer.send('quick:close'),
  shown: (fn) => void ipcRenderer.on('quick:shown', (_e, look) => fn(look)),
  hidden: (fn) => void ipcRenderer.on('quick:hidden', () => fn()),
};
contextBridge.exposeInMainWorld('quick', bridge);
