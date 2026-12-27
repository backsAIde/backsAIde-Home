import { contextBridge, ipcRenderer } from 'electron';
import type { ReaderBridge, ReadKind } from './shared.js';

const bridge: ReaderBridge = {
  work: (fn) => {
    ipcRenderer.on('reader:job', (_e, id: number, bytes: Uint8Array, kind: ReadKind) => {
      fn(bytes, kind).then(
        (text) => ipcRenderer.send('reader:done', id, text),
        () => ipcRenderer.send('reader:done', id, null),
      );
    });
    ipcRenderer.send('reader:ready');
  },
};
contextBridge.exposeInMainWorld('reader', bridge);
