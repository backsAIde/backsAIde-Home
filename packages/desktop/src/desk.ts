import { lookup } from 'node:dns/promises';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { app, clipboard, dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron';
import { askDrives, atHome, fitPlaces, networkPath, sameDevice, systemDrive, type BackupPlace, type Drives, HomeError, keysOk, markForeign, MAX_ATTACHMENT_BYTES, TRASH, RELEASES, type Home, type OutFile, type Updates } from '@backsaide/service';
import type { Login } from './login.js';
import type { Quick } from './quick.js';
import type { Desk, DeskName } from './shared.js';
import { choose as chooseLanguage } from './language.js';

/** Opened by a click inside a note. Everything else is shown in the file manager, so a note can never start a program. */
const HARMLESS = new Set(['.pdf', '.txt', '.csv', '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.odp', '.rtf', '.epub', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.avif', '.heic', '.mp3', '.wav', '.m4a', '.ogg', '.flac', '.mp4', '.mov', '.mkv', '.webm', '.zip']);
/** Works while the program is locked. */
const OPEN = new Set<string>(['about', 'frame', 'closed', 'stay']);

const bad = (): never => {
  throw new HomeError('invalid_input', 'Die Anfrage ist unvollständig.');
};
const str = (v: unknown, max = 2000): string => (typeof v === 'string' && v.length <= max ? v : bad());
const colour = (v: unknown): string => (/^#[0-9a-f]{6}$/i.test(str(v, 7)) ? (v as string) : bad());

/** Where attachments of mails lie while they are open in another program. Emptied at every start and end. */
export const openedDir = (): string => join(app.getPath('userData'), 'geoeffnet');

async function writeForeign(file: string, data: Uint8Array): Promise<void> {
  await writeFile(file, data);
  await markForeign(file);
}

/** Paths of the computer are chosen here, in the system's own dialogs; the page only learns the result. */
export function makeDesk(home: Home, win: BrowserWindow, onMenu: (id: number, own: { id: string; name: string }[]) => void, onClosed: () => void, onStay: () => void, quick: Quick, login: Login, again: () => void, updates: Updates, install: (file: string) => void): (name: unknown, args: unknown) => Promise<unknown> {
  let place: string | null = null;
  const choose = async (o: OpenDialogOptions): Promise<string[] | null> => {
    const r = await dialog.showOpenDialog(win, o);
    return r.canceled || r.filePaths.length === 0 ? null : r.filePaths;
  };
  const folder = async (title: string, buttonLabel: string): Promise<string | null> => (await choose({ title, buttonLabel, properties: ['openDirectory', 'createDirectory', 'dontAddToRecent'] }))?.[0] ?? null;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : bad());
  const mailFile = (id: unknown, dir: unknown, uid: unknown, n: unknown): ReturnType<typeof home.mailboxes.mail.file> => home.mailboxes.mail.file(str(id, 40), str(dir), num(uid), num(n));
  const chosen = (): string => place ?? bad();
  let drives: Drives | null = null;
  let offered: BackupPlace[] = [];
  const noteRoots = (): string[] => home.state().recent.map((r) => r.path);
  const take = async (dir: string): Promise<{ place: string; found: { encrypted: boolean } | null }> => {
    const found = await home.backupLook(dir);
    place = dir;
    return { place: dir, found: found && { encrypted: found.encrypted } };
  };

  const desk: { [K in DeskName]: (...a: unknown[]) => ReturnType<Desk[K]> } = {
    about: async () => ({ version: app.getVersion(), electron: process.versions.electron }),
    language: async (to) => {
      if (!(await chooseLanguage(app.getPath('userData'), str(to, 2)))) return bad();
      again();
      return true;
    },
    licences: async () => {
      const file = join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'LIZENZEN.txt');
      if (await shell.openPath(file)) shell.showItemInFolder(file);
      return true;
    },
    quickKeys: async (given) => {
      const keys = str(given, 40);
      const before = home.state().settings.quick.keys;
      // Checked before it is taken: Electron throws at a name it does not know.
      if (keys !== '' && !keysOk(keys)) throw new HomeError('invalid_input', 'Bitte zwei Haltetasten wie Strg und Alt zusammen mit einem Buchstaben drücken.');
      if (!quick.use(keys)) return false;
      await home.setQuick({ keys }).catch((e: unknown) => {
        quick.use(before);
        throw e;
      });
      return true;
    },
    clipFolder: async () => {
      shell.showItemInFolder(app.isPackaged ? join(process.resourcesPath, 'browser-erweiterung', 'manifest.json') : join(app.getAppPath(), '..', '..', 'packages', 'extension', 'manifest.json'));
      return true as const;
    },
    quickWorks: async () => quick.works,
    atLogin: async (on) => {
      if (typeof on === 'boolean') {
        login.set(on);
        // Without the place beside the clock it would open its window at every start.
        if (on && !home.state().settings.background) await home.setBackground(true);
      }
      return login.get();
    },
    vaultOpen: async () => {
      const dir = await folder('Notizordner öffnen', 'Diesen Ordner öffnen');
      if (dir === null) return null;
      await home.openVault(dir);
      return true;
    },
    vaultRecent: async (path) => {
      const known = home.state().recent.find((r) => r.path === path) ?? bad();
      await home.openVault(known.path);
      return true;
    },
    vaultCreate: async (name) => {
      const dir = await folder(`Wo soll „${str(name, 200)}“ liegen?`, 'Hier anlegen');
      if (dir === null) return null;
      await home.createVault(dir, str(name, 200));
      return true;
    },
    importFrom: async (kind) => {
      const src =
        kind === 'ordner'
          ? await folder('Ordner mit Notizen übernehmen', 'Übernehmen')
          : (await choose({ title: 'Datei übernehmen', buttonLabel: 'Übernehmen', properties: ['openFile', 'dontAddToRecent'], filters: [{ name: 'Notizen', extensions: ['zip', 'md', 'enex', 'jex', 'json', 'html', 'htm'] }] }))?.[0] ?? null;
      return src === null ? null : home.import(src);
    },
    pickFiles: async (note) => {
      const files = await choose({ title: 'Datei anhängen', buttonLabel: 'Anhängen', properties: ['openFile', 'multiSelections', 'dontAddToRecent'] });
      if (!files) return null;
      const out: string[] = [];
      for (const f of files) {
        if ((await stat(f)).size > MAX_ATTACHMENT_BYTES) throw new HomeError('too_large', `„${basename(f)}“ ist zu groß.`);
        out.push(await home.attach(str(note), basename(f), await readFile(f)));
      }
      return out;
    },
    backupPlaces: async () => {
      drives = await askDrives();
      offered = drives ? fitPlaces(drives, noteRoots(), systemDrive()) : [];
      return offered;
    },
    backupTake: async (path) => take((offered.find((p) => p.path === path) ?? bad()).path),
    backupAddress: async (typed) => {
      const a = networkPath(str(typed, 400));
      if (!a) throw new HomeError('invalid_input', 'Bitte die Adresse so schreiben: \\\\nas\\sicherung');
      // Windows signs in at whatever answers there: never at an address in the internet.
      // A short name may lead elsewhere, so it counts what it stands for.
      const found = await lookup(a.host, { all: true }).catch(() => {
        throw new HomeError('not_found', `„${a.host}“ ist im Netz nicht zu finden. Ist das Gerät an? Sonst hilft seine Adresse aus Zahlen.`);
      });
      if (found.length === 0 || !found.every((x) => atHome(x.address))) throw new HomeError('invalid_input', 'Das geht nur mit einem Gerät in deinem eigenen Netz.');
      if (!a.share) {
        void shell.openPath(a.path);
        return 'freigabe';
      }
      const there = await Promise.race([stat(a.path).then((s) => (s.isDirectory() ? 'da' : 'nein'), (e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? 'nein' : 'zu')), new Promise<'zu'>((r) => setTimeout(() => r('zu'), 12_000))]);
      if (there === 'nein') throw new HomeError('not_found', `„${a.path}“ gibt es nicht. Ist das Gerät an und der Name der Freigabe richtig?`);
      if (there === 'zu') {
        void shell.openPath(a.path);
        return 'anmelden';
      }
      return take(a.path);
    },
    backupSame: async () => {
      const p = place ?? home.state().settings.backup.place;
      drives ??= await askDrives();
      const d = drives;
      if (p === null) return false;
      if (d) return noteRoots().some((n) => sameDevice(d, n, p));
      if (process.platform === 'win32') return false;
      const device = (x: string): Promise<number | null> => stat(x).then((s) => s.dev, () => null);
      const there = await device(p);
      return there !== null && (await Promise.all(noteRoots().map(device))).includes(there);
    },
    backupChoose: async () => {
      const dir = await folder('Wohin soll gesichert werden? Stick, Platte oder NAS', 'Hierhin sichern');
      if (dir === null) return null;
      return take(dir);
    },
    backupSetup: async (encrypted) => {
      const r = await home.backupSetup(chosen(), typeof encrypted === 'boolean' ? encrypted : bad());
      place = null;
      return r;
    },
    backupConnect: async (key) => {
      await home.backupConnect(chosen(), key === null ? null : str(key, 200));
      place = null;
      return true;
    },
    reveal: async (raw) => {
      const path = str(raw);
      if (path === '' || path === TRASH) {
        const dir = path === '' ? home.vault.root : join(home.vault.root, TRASH);
        if (await shell.openPath(dir)) throw new HomeError('not_found', path === '' ? 'Der Ordner lässt sich nicht öffnen.' : 'Der Papierkorb ist leer.');
      } else shell.showItemInFolder(await home.vault.locate(path));
      return true;
    },
    openFile: async (raw) => {
      const path = str(raw);
      const file = home.vault.has(path) ? await home.vault.locate(path) : bad();
      if (!HARMLESS.has(extname(file).toLowerCase())) shell.showItemInFolder(file);
      else if (await shell.openPath(file)) throw new HomeError('not_found', 'Für diese Datei ist kein Programm eingerichtet.');
      return true;
    },
    openLink: async (raw) => {
      const u = URL.canParse(str(raw)) ? new URL(str(raw)) : bad();
      if (!['https:', 'http:', 'mailto:'].includes(u.protocol)) throw new HomeError('invalid_input', 'Diese Art von Verweis öffnet backsAIde Home nicht.');
      await shell.openExternal(u.href);
      return true;
    },
    mailPickFiles: async () => {
      const files = await choose({ title: 'Datei an die E-Mail anhängen', buttonLabel: 'Anhängen', properties: ['openFile', 'multiSelections', 'dontAddToRecent'] });
      if (!files) return null;
      const out: OutFile[] = [];
      try {
        for (const f of files) out.push(home.mailboxes.mail.addFile({ name: basename(f), type: '', size: (await stat(f)).size, load: () => readFile(f) }));
      } catch (e) {
        home.mailboxes.mail.dropFiles(out.map((f) => f.token));
        throw e;
      }
      return out;
    },
    mailSaveFile: async (id, folder, uid, n) => {
      const f = await mailFile(id, folder, uid, n);
      const r = await dialog.showSaveDialog(win, { title: 'Anhang speichern', buttonLabel: 'Speichern', defaultPath: join(app.getPath('downloads'), f.name), properties: ['dontAddToRecent', 'showOverwriteConfirmation'] });
      if (r.canceled || !r.filePath) return null;
      await writeForeign(r.filePath, f.content);
      return true;
    },
    mailOpenFile: async (id, folder, uid, n) => {
      const f = await mailFile(id, folder, uid, n);
      if (!HARMLESS.has(extname(f.name).toLowerCase())) return false;
      const dir = join(openedDir(), randomBytes(6).toString('hex'));
      await mkdir(dir, { recursive: true });
      await writeForeign(join(dir, f.name), f.content);
      if (await shell.openPath(join(dir, f.name))) throw new HomeError('not_found', 'Für diese Datei ist kein Programm eingerichtet. Du kannst sie speichern.');
      return true;
    },
    agentConnect: async (id) => {
      const r = await home.agents.connect(str(id, 40));
      if (r.copy !== null) await clipboard.writeText(r.copy);
      if (r.open !== null && (await shell.openPath(r.open))) shell.showItemInFolder(r.open);
      return r.copy !== null;
    },
    agentOther: async (name) => {
      const r = await home.agents.addOther(str(name, 200));
      if (r.copy !== null) await clipboard.writeText(r.copy);
      return true;
    },
    agentProject: async () => {
      const dir = await folder('In welchem Ordner soll der Agent arbeiten?', 'Diesen Ordner nehmen');
      if (dir !== null) await home.agents.addProject(dir);
      return dir;
    },
    paste: async (tab, bracketed) => {
      // Line breaks as a keyboard makes them, and nothing in it may end the paste early.
      const text = (await clipboard.readText()).slice(0, 1_000_000).replace(/\r?\n/g, '\r').replaceAll('\x1b', '');
      if (text) home.agents.sessions.write(str(tab, 40), bracketed === true ? `\x1b[200~${text}\x1b[201~` : text);
      return true;
    },
    menu: async (id, items) => {
      if (!Array.isArray(items) || items.length > 20) return bad();
      onMenu(num(id), items.map((x: unknown) => {
        const o = (typeof x === 'object' && x !== null ? x : bad()) as Record<string, unknown>;
        return { id: str(o.id, 40), name: str(o.name, 80) };
      }));
      return true;
    },
    copy: async (text) => {
      await clipboard.writeText(str(text, 2_000_000));
      return true;
    },
    updateState: async () => updates.state(),
    updateLook: async () => {
      await updates.look();
      const s = updates.state();
      if (!s.problem) await home.setUpdates({ last: s.last });
      return s;
    },
    // Not waited for: it takes minutes, and the news of it come as events.
    updateLoad: async () => {
      void updates.load().catch((e: unknown) => console.error(e));
      return true;
    },
    updateStop: async () => {
      updates.stop();
      return true;
    },
    updateInstall: async () => {
      install(await updates.package());
      return true;
    },
    updatePage: async () => {
      await shell.openExternal(RELEASES);
      return true;
    },
    frame: async (back, symbols) => {
      const color = colour(back);
      win.setBackgroundColor(color);
      if (process.platform !== 'darwin') win.setTitleBarOverlay({ color, symbolColor: colour(symbols), height: 37 });
      return true;
    },
    closed: async () => {
      onClosed();
      return true;
    },
    stay: async () => {
      onStay();
      return true;
    },
  };

  return async (name, args) => {
    if (typeof name !== 'string' || !Object.hasOwn(desk, name) || !Array.isArray(args)) return bad();
    if (home.locked && !OPEN.has(name)) throw new HomeError('locked', 'backsAIde Home ist gesperrt.');
    return (desk[name as DeskName] as (...a: unknown[]) => Promise<unknown>)(...(args as unknown[]));
  };
}
