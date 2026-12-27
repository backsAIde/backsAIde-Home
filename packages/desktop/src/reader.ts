import { join } from 'node:path';
import { BrowserWindow, ipcMain, type IpcMainEvent } from 'electron';
import { READER_ORIGIN, type ReadKind } from './shared.js';

/** A file that takes longer is given up. */
const LONGEST_MS = 4 * 60_000;
/** After this without work the window goes: the recognition holds a few hundred megabytes. */
const IDLE_MS = 20_000;

/** Reads the text of pictures, PDFs and web pages in a hidden window of their own, one after the other. */
export class Reader {
  private win: Promise<BrowserWindow> | null = null;
  private idle: NodeJS.Timeout | null = null;
  private last = 0;

  /** Rejects when the file cannot be read or takes too long. With the signal the window is closed at once. */
  async read(bytes: Uint8Array, kind: ReadKind, signal: AbortSignal): Promise<string> {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const w = await (this.win ??= this.open());
    if (signal.aborted || w.isDestroyed()) {
      this.close();
      throw new Error('stopped');
    }
    const id = ++this.last;
    let end = (): void => undefined;
    try {
      const text = await new Promise<string | null>((ok, bad) => {
        const done = (e: IpcMainEvent, n: unknown, t: unknown): void => {
          if (e.sender === w.webContents && n === id) ok(typeof t === 'string' ? t : null);
        };
        const stop = (): void => {
          this.close();
          bad(new Error('stopped'));
        };
        const late = setTimeout(stop, LONGEST_MS);
        ipcMain.on('reader:done', done);
        signal.addEventListener('abort', stop, { once: true });
        w.once('closed', stop);
        w.webContents.once('render-process-gone', stop);
        end = () => {
          clearTimeout(late);
          ipcMain.off('reader:done', done);
          signal.removeEventListener('abort', stop);
          if (w.isDestroyed()) return;
          w.off('closed', stop);
          w.webContents.off('render-process-gone', stop);
        };
        w.webContents.send('reader:job', id, bytes, kind);
      });
      if (text === null) throw new Error('unreadable');
      return text;
    } finally {
      end();
      this.idle = setTimeout(() => this.close(), IDLE_MS);
    }
  }

  close(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    void this.win?.then((w) => w.destroy()).catch(() => undefined);
    this.win = null;
  }

  private async open(): Promise<BrowserWindow> {
    const w = new BrowserWindow({
      show: false, skipTaskbar: true, focusable: false, title: 'Texte lesen',
      webPreferences: { preload: join(import.meta.dirname, 'reader-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    try {
      const ready = new Promise<void>((ok, bad) => {
        const here = (e: IpcMainEvent): void => {
          if (e.sender !== w.webContents) return;
          ipcMain.off('reader:ready', here);
          ok();
        };
        ipcMain.on('reader:ready', here);
        w.once('closed', () => (ipcMain.off('reader:ready', here), bad(new Error('stopped'))));
      });
      await Promise.all([ready, w.loadURL(`${READER_ORIGIN}/index.html`)]);
      return w;
    } catch (e) {
      this.win = null;
      w.destroy();
      throw e;
    }
  }
}
