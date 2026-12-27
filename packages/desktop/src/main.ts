import { LANG } from '@backsaide/core';
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, ipcMain, Menu, nativeTheme, Notification, powerMonitor, protocol, safeStorage, session, shell, Tray, type IpcMainInvokeEvent } from 'electron';
import { dispatch, Home, HomeError, SOURCE, Updates, webGet, type PageText, type SecretBox, type Source } from '@backsaide/service';
import { makeDesk, openedDir } from './desk.js';
import { atLogin } from './login.js';
import { mailFrame, uiFile, vaultFile, withPictures } from './files.js';
import { SAVE, windowsTask } from './planner.js';
import { Quick } from './quick.js';
import { Reader } from './reader.js';
import { terminals } from './pty.js';
import { APP_ORIGIN, FILE_SCHEME, type Reply } from './shared.js';

/** The installer starts the program with this word to have a running one save and end. */
const END = '--beenden';
/** Windows starts the program with this word when the person signs in: beside the clock, without its window. */
const QUIET = '--leise';
/** Longest wait for the page to save before the window closes anyway. */
const CLOSE_MS = 8000;
/** Pause between two looks at whether the daily search for a new version is due. */
const UPDATE_MS = 3_600_000;
/** Another source of new versions, for tests: named while building, or by a program that is not installed. */
const FEED = process.env.HOME_FEED || (app.isPackaged ? '' : (process.env.BACKSAIDE_HOME_FEED ?? ''));
/** Longest wait for a backup without a window to break off. */
const LEAVE_MS = 3000;

// A folder of its own for tests, so that a test never meets the person's settings.
// Windows knows nothing of it when it starts the program by itself, so there it stands on the command line.
const DATA = '--daten=';
const testDir = process.env.BACKSAIDE_HOME_DATEN ?? (process.argv.includes(SAVE) || process.argv.includes(QUIET) ? process.argv.find((a) => a.startsWith(DATA))?.slice(DATA.length) : undefined);
if (testDir) app.setPath('userData', testDir);

// Or Chromium would ask around in the network for a proxy at every start. What this program fetches goes there directly.
app.commandLine.appendSwitch('no-proxy-server');

protocol.registerSchemesAsPrivileged([
  { scheme: 'home', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: FILE_SCHEME, privileges: { standard: true, secure: true, stream: true } },
]);

const box: SecretBox = {
  // Without a keyring Linux would only hide the secret, not lock it: then it is not kept at all.
  seal: (s) => (safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') ? safeStorage.encryptString(s).toString('base64') : null),
  open: (s) => {
    try {
      return safeStorage.decryptString(Buffer.from(s, 'base64'));
    } catch {
      return null;
    }
  },
};

const SYMBOL = join(import.meta.dirname, process.platform === 'win32' ? 'symbol.ico' : process.platform === 'darwin' ? 'symbol-klein.png' : 'symbol.png');

async function reply(fn: () => Promise<unknown>): Promise<Reply<unknown>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    if (e instanceof HomeError) return { ok: false, code: e.code, message: e.message };
    console.error(e);
    return { ok: false, code: 'failed', message: 'Das hat nicht geklappt. Ist der Notizordner noch erreichbar und genug Platz frei?' };
  }
}

/** Attachments that were open in another program. One that is still held there goes at the next start. */
const emptyOpened = (): Promise<void> => rm(openedDir(), { recursive: true, force: true }).catch(() => undefined);

/** Name of the entry with which Windows starts the program; the uninstaller knows it too. */
const LOGIN = 'backsAIde Home';
/** The viewer for PDF that is part of Chromium, and the files of the vault it may show. A PDF that wants to go elsewhere stays. */
const VIEWER = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';
const isPdf = (url: string): boolean => url.startsWith(VIEWER) || (url.startsWith(`${FILE_SCHEME}://tresor/`) && /\.pdf(?:#[^/]*)?$/i.test(url));
const MAIL_FRAME = `${FILE_SCHEME}://mail/`;

const dataDir = (): string => join(app.getPath('userData'), 'home');

/** Started by Windows at the time of the backup: no window, only the backup, then the end. */
async function saveOnly(): Promise<void> {
  let home: Home | null = null;
  let leaving = false;
  // Neither the person nor an update waits for it: it is broken off, and the opened program makes up for what is due.
  app.on('second-instance', (_e, argv) => {
    if (argv.includes(SAVE) || argv.includes(QUIET) || leaving) return;
    leaving = true;
    if (!argv.includes(END)) app.relaunch({ args: app.isPackaged ? [] : [app.getAppPath()] });
    // One huge file on a slow NAS must not hold it up. Files are written whole or not at all.
    void Promise.race([home?.stop(true), new Promise((r) => setTimeout(r, LEAVE_MS))]).finally(() => app.exit(1));
  });
  home = await Home.start(dataDir(), box, { quiet: true });
  const problem = await home.backupMissed().then(() => null, (e: unknown) => (e instanceof HomeError ? e.message : 'Die Sicherung ist fehlgeschlagen.'));
  if (leaving) return;
  await home.stop();
  if (problem && Notification.isSupported()) {
    const n = new Notification({ title: 'Die Sicherung hat nicht geklappt', body: problem });
    const seen = new Promise<void>((r) => (n.once('show', () => r()), setTimeout(r, 5000)));
    n.show();
    await seen;
  }
  app.exit(problem ? 1 : 0);
}

async function start(): Promise<void> {
  await emptyOpened();
  const planner = process.platform === 'win32' ? windowsTask(app.getPath('userData'), testDir !== undefined, process.execPath, [...(app.isPackaged ? [] : [`"${app.getAppPath()}"`]), SAVE, ...(testDir ? [`"${DATA}${testDir}"`] : [])].join(' ')) : null;
  const reader = new Reader();
  // A window of its own: the other one may be busy with a picture, or be closed because the computer rests.
  const pages = new Reader();
  const readPage = async (p: { url: string; html: string }): Promise<PageText> => JSON.parse(await pages.read(new TextEncoder().encode(JSON.stringify(p)), 'seite', AbortSignal.timeout(60_000))) as PageText;
  // As a browser does it, without cookies and without saying which program this is.
  app.userAgentFallback = app.userAgentFallback.replace(/ (?:Electron|backsaide-?(?:home)?|backsAIde Home)\/\S+/gi, '');
  const home = await Home.start(dataDir(), box, { background: true, readText: (b, pdf, signal) => reader.read(b, pdf ? 'pdf' : 'bild', signal), clip: { read: readPage, get: webGet(app.userAgentFallback) }, planner, agents: { spawn: terminals('./pty/lib/index.js'), version: app.getVersion() } });
  protocol.handle('home', (req) => uiFile(import.meta.dirname, new URL(req.url)));
  protocol.handle(FILE_SCHEME, async (req) => {
    const url = new URL(req.url);
    if (url.host === 'mail') return mailFrame(home, url);
    return vaultFile(home, req, url).catch(() => new Response(null, { status: 404 }));
  });
  // The window itself never talks to the internet. Only a mail may load its pictures, after the person's click.
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, done) => {
    // Without a window it is Electron itself, fetching the dictionary that was switched on.
    const from = d.frame?.url ?? '';
    done({ cancel: d.webContentsId !== undefined && !(d.resourceType === 'image' && from.startsWith(MAIL_FRAME) && withPictures(new URL(from))) });
  });
  // Camera, location, notifications: the page needs none of them. Copying text is allowed, and the microphone for a
  // spoken note, only for the program's own page and only once the module for it is there.
  let mayListen = await home.modules.has('sprache');
  home.on('modules', () => void home.modules.has('sprache').then((is) => (mayListen = is)));
  // Node gives the origin of an own scheme as "null", so its parts are compared.
  const ownPage = (url: string): boolean => {
    const u = URL.parse(url);
    return !!u && `${u.protocol}//${u.host}` === APP_ORIGIN;
  };
  session.defaultSession.setPermissionRequestHandler((_w, permission, done, d) => {
    const sound = permission === 'media' && 'mediaTypes' in d && d.mediaTypes?.join() === 'audio' && d.isMainFrame && ownPage(d.requestingUrl);
    done(permission === 'clipboard-sanitized-write' || (sound && mayListen && !home.locked));
  });
  session.defaultSession.setPermissionCheckHandler((_w, permission, origin, d) => permission === 'clipboard-sanitized-write' || (permission === 'media' && d.mediaType === 'audio' && ownPage(origin) && mayListen && !home.locked));
  // On a Mac the keys for copying and pasting come from the menu.
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  // Off until the person switches it on: the dictionary comes from a server of Google.
  const spelling = (): void => {
    const on = !home.locked && home.state().settings.notes.spellcheck;
    if (on !== session.defaultSession.isSpellCheckerEnabled()) session.defaultSession.setSpellCheckerEnabled(on);
    if (on && process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages([...(LANG === 'en' ? ['en-GB'] : [LANG]), 'en-US'].filter((l) => session.defaultSession.availableSpellCheckerLanguages.includes(l)));
  };
  spelling();

  // The first picture already has the chosen ground, so nothing flashes white.
  const theme = home.state().settings.appearance.theme;
  const dark = theme === 'dunkel' || (theme !== 'hell' && nativeTheme.shouldUseDarkColors);
  const ground = dark ? '#1A1A1E' : '#FFFFFF';
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 640,
    minHeight: 420,
    show: false,
    title: 'backsAIde Home',
    backgroundColor: ground,
    titleBarStyle: 'hidden',
    ...(process.platform === 'linux' ? { icon: SYMBOL } : {}),
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 12 } } : {}),
    ...(process.platform === 'darwin' ? {} : { titleBarOverlay: { color: ground, symbolColor: dark ? '#B4B4BE' : '#4E4E58', height: 37 } }),
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true, plugins: true },
  });
  let mayClose = false;
  let timer: NodeJS.Timeout | null = null;
  // Closing the window is not the same as ending the program, once it may go on beside the clock.
  let ending = false;
  let toTheEnd = false;
  let atOnce = false;
  // Only when the program really ends: the person may still say no, for the sake of a mail or an agent.
  let again = false;
  app.on('will-quit', () => {
    // An AppImage is unpacked somewhere else each time; its own file is the one to start.
    if (again) app.relaunch({ args: process.argv.slice(1).filter((a) => a !== QUIET), ...(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE } : {}) });
  });
  const updates = new Updates(app.getVersion(), join(app.getPath('userData'), 'update'), webGet(app.userAgentFallback), process.platform === 'win32' && (app.isPackaged || FEED !== ''), () => send('update', updates.state()), FEED ? (JSON.parse(FEED) as Source) : SOURCE, FEED !== '');
  let setup: string | null = null;
  // After everything is saved and closed. It waits by itself until the program is gone, and starts the new one.
  app.on('quit', () => {
    if (setup && updates.stillGood()) spawn(setup, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
  });
  app.on('before-quit', () => (ending = true));
  const closeNow = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (tray && !toTheEnd) {
      win.hide();
      // Whoever opens it again needs the password again.
      if (!home.locked && home.state().settings.password) home.lock();
      return;
    }
    mayClose = true;
    win.close();
  };
  const show = (): void => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  let tray: Tray | null = null;
  const beside = (): void => {
    const on = home.state().settings.background;
    if (on === (tray !== null)) return;
    if (!on) {
      tray?.destroy();
      tray = null;
      return;
    }
    tray = new Tray(SYMBOL);
    tray.setToolTip('backsAIde Home');
    tray.on('click', show);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'backsAIde Home öffnen', click: show },
        { label: 'Sprachnotiz', click: () => (show(), win.webContents.send('home:voice', null)) },
        { label: 'Jetzt sichern', click: () => void home.backupRun().catch(() => undefined) },
        { type: 'separator' },
        { label: 'Beenden', click: () => app.quit() },
      ]),
    );
  };
  beside();
  const quick = new Quick(home, show, reply, () => mayListen);
  quick.use(home.quickKeys);
  win.once('closed', () => {
    quick.drop();
    reader.close();
    pages.close();
  });
  home.battery(powerMonitor.isOnBatteryPower());
  powerMonitor.on('on-battery', () => home.battery(true));
  powerMonitor.on('on-ac', () => home.battery(false));
  const args = [...(app.isPackaged ? [] : [`"${app.getAppPath()}"`]), QUIET, ...(testDir ? [`"${DATA}${testDir}"`] : [])];
  const name = testDir ? `${LOGIN} Test` : LOGIN;
  const login = atLogin(app, name, args, testDir !== undefined);
  // An AppImage has its version in its name: the entry follows the one that runs now.
  if (process.platform === 'linux' && login.get()) login.set(true);
  const quiet = process.argv.includes(QUIET) || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
  win.on('close', (e) => {
    if (mayClose) return;
    toTheEnd = ending;
    ending = false;
    e.preventDefault();
    if (timer) return;
    win.webContents.send('home:closing', { ends: tray === null || toTheEnd, atOnce });
    timer = setTimeout(closeNow, CLOSE_MS);
  });
  win.webContents.on('render-process-gone', () => {
    if (!mayClose) win.reload();
  });

  let menuAnswer: (id: number, own: { id: string; name: string }[]) => void = () => undefined;
  void updates.clear();
  const daily = (): void => {
    const u = home.state().settings.updates;
    if (u.daily && Updates.due(u.last)) void updates.look().then(() => (updates.state().problem === null ? home.setUpdates({ last: Date.now() }) : undefined)).catch((e: unknown) => console.error(e));
  };
  setTimeout(() => {
    void updates.tidy();
    daily();
  }, 20_000);
  setInterval(daily, UPDATE_MS);
  const desk = makeDesk(home, win, (id, own) => menuAnswer(id, own), closeNow, () => {
    if (timer) clearTimeout(timer);
    timer = null;
    again = false;
    setup = null;
    // Something is not saved: the question must be seen.
    if (!win.isVisible()) show();
  }, quick, login, () => {
    again = true;
    app.quit();
  }, updates, (file) => {
    setup = file;
    app.quit();
  });
  const own = (e: IpcMainInvokeEvent): void => {
    if (e.sender !== win.webContents || e.senderFrame?.origin !== APP_ORIGIN) throw new HomeError('invalid_input', 'Unbekannter Absender.');
  };
  ipcMain.handle('home:call', (e, name: unknown, args: unknown) => reply(async () => (own(e), dispatch(home, name, args))));
  ipcMain.handle('home:desk', (e, name: unknown, args: unknown) => reply(async () => (own(e), desk(name, args))));
  const send = (event: string, data: unknown): void => {
    if (!win.isDestroyed()) win.webContents.send(`home:${event}`, data);
  };
  home.on('vault', (c) => send('vault', c));
  home.on('mail', (unread) => send('mail', unread));
  home.on('modules', () => send('modules', null));
  home.on('term', (d) => send('term', d));
  let waiting = 0;
  home.on('agents', () => {
    send('agents', null);
    const now = home.agents.waiting;
    // Somebody waits for the person while they are in another window: the button in the task bar lights up.
    if (now > waiting && !win.isFocused()) win.flashFrame(true);
    waiting = now;
  });
  let wasBeside = home.state().settings.background;
  home.on('state', () => {
    spelling();
    beside();
    if (home.locked) quick.drop();
    // Not beside the clock any more: starting with Windows would open the window at every sign-in.
    const beside2 = home.state().settings.background;
    if (wasBeside && !beside2 && login.get()) login.set(false);
    wasBeside = beside2;
    send('state', null);
  });

  // Kept until it is gone, or a click on it would find nobody.
  const shown = new Set<Notification>();
  home.on('remind', (r) => {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: r.title, body: r.body, icon: SYMBOL });
    shown.add(n);
    n.on('click', () => {
      show();
      send('open', r.path ?? '');
    });
    for (const end of ['click', 'close', 'failed'] as const) n.on(end as 'close', () => shown.delete(n));
    n.show();
  });

  // The page never leaves the program and never opens a window.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-frame-navigate', (e) => {
    if (!e.isMainFrame && !e.url.startsWith(MAIL_FRAME) && !isPdf(e.url)) e.preventDefault();
  });
  // Links of a mail ask for a window: they go to the browser, addresses to a new mail.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    else if (/^mailto:/i.test(url)) send('mailto', url);
    return { action: 'deny' };
  });
  win.webContents.on('update-target-url', (_e, url) => send('target', /^(https?|mailto):/i.test(url) ? url : ''));
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown' || win.webContents.focusedFrame === win.webContents.mainFrame) return;
    if (!(i.control || i.alt || i.meta || /^(F\d+|Escape|Delete)$/.test(i.key)) || (i.control && /^[ac]$/i.test(i.key)) || (i.meta && process.platform === 'darwin' && /^[acqwh]$/i.test(i.key)) || (i.alt && i.key === 'F4')) return;
    e.preventDefault();
    send('key', { key: i.key, ctrlKey: i.control, altKey: i.alt, shiftKey: i.shift, metaKey: i.meta });
  });
  const showMenu = (p: Electron.ContextMenuParams, own: { id: string; name: string }[]): void => {
    const link = /^(https?|mailto):/i.test(p.linkURL) ? p.linkURL : '';
    if (!p.isEditable && !p.selectionText && !link && own.length === 0) return;
    const fix = p.dictionarySuggestions.map((s) => ({ label: s, click: () => win.webContents.replaceMisspelling(s) }));
    const word = p.misspelledWord;
    Menu.buildFromTemplate([
      ...own.map((o) => ({ label: o.name, click: () => send('chosen', o.id) })),
      ...(own.length > 0 ? [{ type: 'separator' as const }] : []),
      ...(link ? [{ label: link.startsWith('mailto:') ? 'E-Mail-Adresse kopieren' : 'Adresse des Links kopieren', click: () => clipboard.writeText(link.replace(/^mailto:/i, '')) }] : []),
      ...fix,
      ...(word ? [{ label: 'Zum Wörterbuch hinzufügen', click: () => void session.defaultSession.addWordToSpellCheckerDictionary(word) }, { type: 'separator' as const }] : []),
      ...(p.isEditable ? [{ label: 'Ausschneiden', role: 'cut' as const, enabled: p.editFlags.canCut }] : []),
      { label: 'Kopieren', role: 'copy', enabled: p.editFlags.canCopy },
      ...(p.isEditable ? [{ label: 'Einfügen', role: 'paste' as const }, { label: 'Ohne Formatierung einfügen', role: 'pasteAndMatchStyle' as const }] : []),
      { label: 'Alles markieren', role: 'selectAll' },
    ]).popup({ window: win });
  };
  // The page knows what lies under the mouse. When it does not answer, the usual menu comes all the same.
  let asked = 0;
  win.webContents.on('context-menu', (_e, p) => {
    const id = ++asked;
    let open = true;
    const show = (own: { id: string; name: string }[]): void => {
      if (open && id === asked) showMenu(p, own);
      open = false;
    };
    menuAnswer = (n, own) => void (n === id && show(own));
    send('under', { x: p.x, y: p.y, id });
    setTimeout(() => show([]), 250);
  });

  win.on('focus', () => {
    win.flashFrame(false);
    if (!home.locked && home.state().vault) home.vault.welcome().catch(() => undefined);
  });
  win.once('ready-to-show', () => {
    if (process.env.BACKSAIDE_HOME_UNSICHTBAR !== '1' && !(tray && quiet)) win.show();
  });
  app.on('second-instance', (_e, argv) => {
    // The running program looks after the fixed time by itself.
    if (argv.includes(SAVE) || argv.includes(QUIET)) return;
    if (!argv.includes(END)) return show();
    atOnce = true;
    app.quit();
  });
  let stopped = false;
  app.on('will-quit', (e) => {
    if (stopped) return;
    e.preventDefault();
    void Promise.all([home.stop(), emptyOpened()]).finally(() => {
      stopped = true;
      app.quit();
    });
  });
  // The dock of a Mac brings the window back.
  app.on('activate', show);
  await win.loadURL(`${APP_ORIGIN}/index.html`);
}

if (app.requestSingleInstanceLock() && !process.argv.includes(END)) {
  // The name the shortcut carries: without it Windows shows no messages of this program.
  app.setAppUserModelId('de.backsaide.home');
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(process.argv.includes(SAVE) ? saveOnly : start).catch((e: unknown) => {
    console.error(e);
    app.exit(1);
  });
} else app.quit();
