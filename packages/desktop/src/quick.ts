import { join } from 'node:path';
import { BrowserWindow, globalShortcut, ipcMain, nativeTheme, screen, type IpcMainInvokeEvent } from 'electron';
import { HomeError, type Home } from '@backsaide/service';
import { APP_ORIGIN, type Reply } from './shared.js';

/**
 * The small window for a quick note, opened by keys from anywhere. It has a bridge of its own that can do one thing:
 * hand over text. It stays hidden between two uses, so a half written note is still there.
 */
export class Quick {
  private win: BrowserWindow | null = null;
  private keys = '';

  constructor(
    private readonly home: Home,
    /** Shows the main window, for the password. */
    private readonly unlock: () => void,
    private readonly reply: (fn: () => Promise<unknown>) => Promise<Reply<unknown>>,
    private readonly hears: () => boolean,
  ) {
    const own = (e: IpcMainInvokeEvent): BrowserWindow => {
      if (!this.win || e.sender !== this.win.webContents || e.senderFrame?.origin !== APP_ORIGIN) throw new HomeError('invalid_input', 'Unbekannter Absender.');
      return this.win;
    };
    ipcMain.handle('quick:speech', (e, sound: unknown) =>
      this.reply(async () => {
        own(e);
        if (!(sound instanceof Uint8Array) || this.home.locked) throw new HomeError('invalid_input', 'Das geht gerade nicht.');
        return this.home.speech(sound);
      }),
    );
    ipcMain.handle('quick:save', (e, text: unknown, task: unknown) =>
      this.reply(async () => {
        const w = own(e);
        if (typeof text !== 'string' || text.length > 100_000 || typeof task !== 'boolean') throw new HomeError('invalid_input', 'Der Text ist zu lang.');
        await this.home.quickNote(text, task);
        w.hide();
      }),
    );
    ipcMain.on('quick:close', (e) => {
      if (e.sender === this.win?.webContents) this.win.hide();
    });
  }

  /** Whether the chosen keys work. False: another program has them. */
  get works(): boolean {
    return this.keys !== '';
  }

  /** Takes these keys for the whole computer ('' for none). False when another program has them; then the old ones stay. */
  use(keys: string): boolean {
    if (keys === this.keys) return true;
    if (keys && !globalShortcut.register(keys, () => this.toggle())) return false;
    if (this.keys) globalShortcut.unregister(this.keys);
    this.keys = keys;
    return true;
  }

  /** Locked, or the program ends: nothing that was typed stays. */
  drop(): void {
    this.win?.destroy();
    this.win = null;
  }

  toggle(): void {
    if (this.win?.isVisible()) return this.win.hide();
    if (this.home.locked || !this.home.state().vault) return this.unlock();
    const { theme, colour, own } = this.home.state().settings.appearance;
    const dark = theme === 'dunkel' || (theme !== 'hell' && nativeTheme.shouldUseDarkColors);
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const [width, height] = [Math.min(560, area.width), 214];
    const bounds = { width, height, x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + area.height / 5) };
    const url = `${APP_ORIGIN}/schnell.html?t=${dark ? 'dark' : 'light'}&c=${colour}&o=${encodeURIComponent(own)}&z=${this.home.state().settings.quick.to}${this.hears() ? '&v=1' : ''}`;
    if (!this.win) {
      const w = new BrowserWindow({
        ...bounds, show: false, frame: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Schnellnotiz', backgroundColor: dark ? '#1A1A1E' : '#FFFFFF',
        webPreferences: { preload: join(import.meta.dirname, 'quick-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      this.win = w;
      w.webContents.on('will-navigate', (e) => e.preventDefault());
      w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      w.on('hide', () => w.webContents.send('quick:hidden'));
      w.on('closed', () => {
        if (this.win === w) this.win = null;
      });
      w.once('ready-to-show', () => this.show(w));
      void w.loadURL(url);
      return;
    }
    this.win.setBounds(bounds);
    this.win.webContents.send('quick:shown', { t: dark ? 'dark' : 'light', c: colour, o: own, z: this.home.state().settings.quick.to, v: this.hears() });
    this.show(this.win);
  }

  private show(w: BrowserWindow): void {
    if (process.env.BACKSAIDE_HOME_UNSICHTBAR === '1') return w.showInactive();
    w.show();
    w.focus();
  }
}
