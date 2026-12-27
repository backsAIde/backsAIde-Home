import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { watch, type FSWatcher, type Stats } from 'node:fs';
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { dirOf, extractMeta, isJsonCanvasPath, isPinnwandPath, joinNotes, merge3, moveOnBoard, takePart, withoutPart, type NoteMeta } from '@backsaide/core';
import { errnoOf, HomeError } from './errors.js';
import { checkPath, exists, isInside, Queue, realTarget, retryBusy, TEMP_PREFIX, writeAtomic } from './fsutil.js';
import type { History } from './history.js';
import { isNote, NoteIndex, type IndexedNote } from './note-index.js';
import { relink } from './relink.js';

export const MAX_NOTE_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 500 * 1024 * 1024;
/** Same name as Obsidian uses, so both programs share one bin. */
export const TRASH = '.trash';

export interface NoteText {
  path: string;
  /** Always with `\n`; the file keeps its own line endings. */
  text: string;
  hash: string;
  mtime: number;
  ctime: number;
}

export interface WriteResult extends NoteText {
  /** Somebody else had changed the note meanwhile and both changes were put together. */
  merged: boolean;
}

export interface VaultFile {
  path: string;
  size: number;
  mtime: number;
  ctime: number;
}

export interface VaultChange {
  paths: string[];
  origin: 'home' | 'outside';
}

/** What is needed to take back a split or a merge, as long as nobody has changed the notes since. */
interface Step {
  id: string;
  /** Notes that were changed: what they were, and the hash of what they became. */
  back: { path: string; bytes: Buffer; hash: string }[];
  made: { path: string; hash: string } | null;
  binned: { inBin: string; path: string } | null;
}

const isTextFile = (p: string): boolean => isNote(p) || isPinnwandPath(p) || isJsonCanvasPath(p);
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const fold = (p: string): string => p.normalize('NFC').toLowerCase();
/** From so many reported names on, looking at everything once is quicker. */
const MAX_NAMES = 200;
/** Pause between own looks where the system reports nothing. */
const POLL_MS = 15_000;
const BOM = '\ufeff';

interface Decoded {
  text: string;
  crlf: boolean;
  bom: boolean;
}

/** Null when the bytes are not UTF-8: such a file is shown as unreadable and never written. */
function decode(bytes: Uint8Array): Decoded | null {
  let raw: string;
  try {
    raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
  const bom = raw.startsWith(BOM);
  if (bom) raw = raw.slice(1);
  const crlf = /\r\n/.test(raw) && !/(?<!\r)\n/.test(raw);
  return { text: crlf ? raw.replace(/\r\n/g, '\n') : raw, crlf, bom };
}

const encode = (text: string, like: Decoded | null): Buffer => Buffer.from((like?.bom ? BOM : '') + (like?.crlf ? text.replace(/\r?\n/g, '\r\n') : text), 'utf8');

/** One vault: a folder with Markdown files. The files are the truth, the index only knows about them. */
export class Vault extends EventEmitter<{ change: [VaultChange] }> {
  readonly index = new NoteIndex();
  readonly files = new Map<string, VaultFile>();
  readonly folders = new Set<string>();
  /** Notes that could not be read (not UTF-8, too large), with the reason. */
  readonly unreadable = new Map<string, string>();
  private readonly byLower = new Map<string, string>();
  private readonly queue = new Queue();
  /** Texts this program handed out, by hash: the common base when two sides changed a note. */
  private readonly bases = new Map<string, string>();
  private watcher: FSWatcher | null = null;
  private timer: NodeJS.Timeout | null = null;
  /** Names the system reported since the last look; null: everything has to be looked at. */
  private reported: Set<string> | null = new Set();
  private lastScan = 0;
  /** Set when the system reports nothing here (network drive, stick pulled out): then the program looks by itself. */
  private poll: NodeJS.Timeout | null = null;
  private closed = false;

  private constructor(
    readonly root: string,
    private readonly history: History | null,
    private readonly pollMs: number,
  ) {
    super();
  }

  static async open(folder: string, history: History | null = null, opts: { watch?: boolean; pollMs?: number } = {}): Promise<Vault> {
    const root = await realpath(folder).catch(() => {
      throw new HomeError('not_found', `Der Ordner „${folder}“ ist nicht da. Ist das Laufwerk angeschlossen?`);
    });
    if (!(await stat(root)).isDirectory()) throw new HomeError('invalid_input', 'Das ist kein Ordner.');
    const v = new Vault(root, history, opts.pollMs ?? POLL_MS);
    await v.scan();
    if (opts.watch !== false) v.startWatching();
    return v;
  }

  close(): Promise<void> {
    this.closed = true;
    this.watcher?.close();
    this.watcher = null;
    if (this.poll) clearTimeout(this.poll);
    this.poll = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    return this.queue.run(async () => undefined);
  }

  // ---- looking at the disk

  private startWatching(): void {
    const soon = (): void => {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const names = this.reported;
        this.reported = new Set();
        // Could not look now: the next report leads to a full look.
        void this.look(names).catch(() => void (this.reported = null));
      }, 200);
    };
    try {
      this.watcher = watch(this.root, { recursive: true }, (_e, name) => {
        const parts = name?.split(sep) ?? [];
        if (parts.some((p) => p.startsWith('.'))) return;
        if (name === null || (this.reported?.size ?? 0) >= MAX_NAMES) this.reported = null;
        this.reported?.add(parts.join('/'));
        soon();
      });
      this.watcher.on('error', () => this.lookByItself());
    } catch {
      this.lookByItself();
    }
  }

  /** Looks at the folder from time to time, on slow drives less often. */
  private lookByItself(): void {
    this.watcher?.close();
    this.watcher = null;
    if (this.closed || this.poll) return;
    let wait = this.pollMs;
    const next = (): void => {
      this.poll = setTimeout(() => {
        const start = Date.now();
        // Folder not there at the moment: the next access reports it, and the next look may find it again.
        void this.rescan()
          .catch(() => undefined)
          .then(() => {
            wait = Math.max(this.pollMs, (Date.now() - start) * 10);
            if (!this.closed) next();
          });
      }, wait);
    };
    next();
  }

  private async walk(): Promise<{ files: Map<string, Stats>; folders: Set<string> }> {
    const files = new Map<string, Stats>();
    const folders = new Set<string>();
    const visit = async (dir: string): Promise<void> => {
      const entries = await readdir(join(this.root, dir), { withFileTypes: true });
      const wait: Promise<void>[] = [];
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const path = dir ? `${dir}/${e.name}` : e.name;
        // Links to elsewhere are not followed: a vault never reaches outside its folder.
        if (e.isDirectory()) {
          folders.add(path);
          wait.push(visit(path));
        } else if (e.isFile())
          wait.push(
            lstat(join(this.root, path)).then(
              (s) => void files.set(path, s),
              (err: unknown) => {
                if (errnoOf(err) !== 'ENOENT') throw err;
              },
            ),
          );
      }
      await Promise.all(wait);
    };
    await visit('');
    return { files, folders };
  }

  private async scan(): Promise<string[]> {
    this.lastScan = Date.now();
    const now = await this.walk();
    const changed: string[] = [];
    for (const path of [...this.files.keys()])
      if (!now.files.has(path)) {
        this.forget(path);
        changed.push(path);
      }
    const todo = [...now.files].filter(([path, s]) => {
      const f = this.files.get(path);
      return !f || f.mtime !== s.mtimeMs || f.size !== s.size;
    });
    for (let i = 0; i < todo.length; i += 64)
      await Promise.all(
        todo.slice(i, i + 64).map(async ([path, s]) => {
          await this.learn(path, s);
          changed.push(path);
        }),
      );
    for (const f of [...this.folders]) if (!now.folders.has(f)) changed.push(f);
    for (const f of now.folders) if (!this.folders.has(f)) changed.push(f);
    this.folders.clear();
    for (const f of now.folders) this.folders.add(f);
    return changed;
  }

  /** Compares with the disk (another program may have written) and reports what changed. */
  rescan(): Promise<string[]> {
    return this.look(null);
  }

  /** The person comes back to the window. The system may have missed something, on a network drive above all. */
  async welcome(now = Date.now()): Promise<void> {
    if (now - this.lastScan > 60_000) await this.rescan();
  }

  private async look(names: Set<string> | null): Promise<string[]> {
    const changed = await this.queue.run(async () => (names && (await this.scanNames(names))) ?? this.scan());
    if (changed.length > 0) this.emit('change', { paths: changed, origin: 'outside' });
    return changed;
  }

  /** Looks only at the reported files. Null when folders came or went, or a name is spelled another way: then all is looked at. */
  private async scanNames(names: Set<string>): Promise<string[] | null> {
    const found: [string, Stats | null][] = [];
    for (const path of names) {
      const s = await lstat(this.abs(path)).catch((e: unknown) => {
        if (errnoOf(e) === 'ENOENT') return null;
        throw e;
      });
      if (s?.isDirectory() && this.folders.has(path)) continue;
      if (s ? !s.isFile() || (path.includes('/') && !this.folders.has(dirOf(path))) : this.folders.has(path)) return null;
      if (!this.files.has(path) && this.byLower.has(fold(path))) return null;
      found.push([path, s]);
    }
    const changed: string[] = [];
    for (const [path, s] of found) {
      const f = this.files.get(path);
      if (s ? f?.mtime === s.mtimeMs && f.size === s.size : !f) continue;
      if (s) await this.learn(path, s);
      else this.forget(path);
      changed.push(path);
    }
    return changed;
  }

  private async learn(path: string, s: Stats, known?: string): Promise<void> {
    this.unreadable.delete(path);
    if (isTextFile(path)) {
      let text = known;
      if (text === undefined) {
        if (s.size > MAX_NOTE_BYTES) this.unreadable.set(path, 'Die Notiz ist größer als 10 MB.');
        else {
          try {
            const d = decode(await readFile(this.abs(path)));
            if (d) text = d.text;
            else this.unreadable.set(path, 'Die Datei ist nicht in UTF-8 gespeichert.');
          } catch (e) {
            if (errnoOf(e) === 'ENOENT') return this.forget(path);
            this.unreadable.set(path, 'Die Datei lässt sich nicht lesen.');
          }
        }
      }
      if (text === undefined) {
        this.index.remove(path);
        this.index.addFile(path);
      } else this.index.set(path, text, s.mtimeMs, s.birthtimeMs || s.mtimeMs);
    } else this.index.addFile(path);
    this.files.set(path, { path, size: s.size, mtime: s.mtimeMs, ctime: s.birthtimeMs || s.mtimeMs });
    this.byLower.set(fold(path), path);
  }

  private forget(path: string): void {
    this.files.delete(path);
    this.unreadable.delete(path);
    this.index.remove(path);
    if (this.byLower.get(fold(path)) === path) this.byLower.delete(fold(path));
  }

  // ---- paths

  private abs(path: string): string {
    return join(this.root, ...path.split('/'));
  }

  /** Absolute path of a vault path, after making sure that no link on the way leads out of the vault. */
  async locate(path: string): Promise<string> {
    const checked = checkPath(path);
    // A file from a Mac may spell its umlauts decomposed; its own spelling is the one that opens it.
    const abs = this.abs(this.files.has(path) || this.folders.has(path) ? path : checked);
    if (!isInside(this.root, await realTarget(abs))) throw new HomeError('invalid_path', 'Dieser Pfad führt aus dem Notizordner hinaus.');
    return abs;
  }

  notePath(raw: string): string {
    const p = checkPath(raw);
    return isTextFile(p) ? p : checkPath(`${p}.md`);
  }

  /** The spelling on disk: Windows and macOS do not tell `Notiz.md` from `notiz.md`. */
  private existing(path: string): string {
    return this.files.has(path) ? path : (this.byLower.get(fold(path)) ?? path);
  }

  /** The path as it is written on disk. */
  spelled(path: string): string {
    return this.existing(path);
  }

  has(path: string): boolean {
    return this.files.has(this.existing(path));
  }

  /** Asks the disk as well: another program may have written a file that has not been noticed yet. */
  private async taken(path: string): Promise<boolean> {
    return this.has(path) || (await exists(await this.locate(path)));
  }

  private async freeName(path: string): Promise<string> {
    if (!(await this.taken(path))) return path;
    const dot = path.lastIndexOf('.');
    const cut = dot > path.lastIndexOf('/') ? dot : path.length;
    for (let i = 2; ; i++) {
      const p = `${path.slice(0, cut)} ${i}${path.slice(cut)}`;
      if (!(await this.taken(p))) return p;
    }
  }

  private remember(hash: string, text: string): void {
    this.bases.delete(hash);
    this.bases.set(hash, text);
    if (this.bases.size > 50) this.bases.delete(this.bases.keys().next().value as string);
  }

  // ---- reading

  async read(raw: string): Promise<NoteText> {
    const path = this.existing(this.notePath(raw));
    const { bytes, decoded, stats } = await this.load(path);
    const hash = sha(bytes);
    this.remember(hash, decoded.text);
    return { path, text: decoded.text, hash, mtime: stats.mtimeMs, ctime: stats.birthtimeMs || stats.mtimeMs };
  }

  private async load(path: string): Promise<{ bytes: Buffer; decoded: Decoded; stats: Stats }> {
    const abs = await this.locate(path);
    try {
      const stats = await stat(abs);
      if (stats.size > MAX_NOTE_BYTES) throw new HomeError('too_large', 'Diese Notiz ist größer als 10 MB und lässt sich hier nicht öffnen.');
      const bytes = await readFile(abs);
      const decoded = decode(bytes);
      if (!decoded) throw new HomeError('not_text', 'Diese Datei ist nicht in UTF-8 gespeichert. Sie bleibt unverändert.');
      return { bytes, decoded, stats };
    } catch (e) {
      if (errnoOf(e) === 'ENOENT') throw new HomeError('not_found', `Die Notiz „${path}“ gibt es nicht.`);
      throw e;
    }
  }

  // ---- writing

  /**
   * Saves a note. `base` is the hash the writer started from (null: the note must be new). When the file changed in the
   * meantime, both changes are put together; where they touch the same lines the save is refused and nothing is lost.
   * `keep`: the state before goes into the history even if one was kept just now.
   */
  write(raw: string, text: string, base: string | null, keep = false): Promise<WriteResult> {
    return this.change(async () => {
      const wanted = this.notePath(raw);
      const path = this.existing(wanted);
      let clean = text.replace(/\r\n/g, '\n');
      const old = await this.load(path).catch((e: unknown) => {
        if (e instanceof HomeError && e.code === 'not_found') return null;
        throw e;
      });
      let merged = false;
      if (base === null) {
        if (old) throw new HomeError('exists', `„${path}“ gibt es schon.`);
      } else if (old && sha(old.bytes) !== base) {
        const from = this.bases.get(base);
        // Lines of a board put together may be no board any more: there both versions are kept instead.
        const m = from === undefined || isJsonCanvasPath(path) ? null : merge3(from, old.decoded.text, clean);
        if (!m?.ok) throw new HomeError('conflict', 'Die Notiz wurde inzwischen an derselben Stelle auch woanders geändert.');
        merged = m.text !== clean;
        clean = m.text;
        await this.history?.keep(path, old.bytes, true);
      }
      if (keep && old) await this.history?.keep(path, old.bytes, true);
      return { ...(await this.put(path, clean, old)), merged };
    });
  }

  private async put(path: string, text: string, old: { bytes: Buffer; decoded: Decoded } | null): Promise<NoteText> {
    const bytes = encode(text, old?.decoded ?? null);
    if (bytes.length > MAX_NOTE_BYTES) throw new HomeError('too_large', 'Die Notiz ist größer als 10 MB.');
    const abs = await this.locate(path);
    const same = old?.bytes.equals(bytes) ?? false;
    if (!same) {
      if (old) await this.history?.keep(path, old.bytes, false);
      else await this.makeFolder(path);
      await writeAtomic(abs, bytes);
    }
    const s = await stat(abs);
    await this.learn(path, s, text);
    const hash = sha(bytes);
    this.remember(hash, text);
    if (!same) this.touched.add(path);
    return { path, text, hash, mtime: s.mtimeMs, ctime: s.birthtimeMs || s.mtimeMs };
  }

  private readonly touched = new Set<string>();

  /** One change at a time; what it touched is reported once at the end. */
  private async change<T>(fn: () => Promise<T>): Promise<T> {
    let paths: string[] = [];
    try {
      return await this.queue.run(async () => {
        try {
          return await fn();
        } finally {
          paths = [...this.touched];
          this.touched.clear();
        }
      });
    } finally {
      if (paths.length > 0) this.emit('change', { paths, origin: 'home' });
    }
  }

  /** Runs something that writes into the folder by itself. No save comes in between, and afterwards the disk is looked at. */
  exclusive<T>(fn: (keep: (path: string, bytes: Buffer) => Promise<void>) => Promise<T>): Promise<T> {
    return this.change(async () => {
      try {
        return await fn(async (path, bytes) => this.history?.keep(path, bytes, true));
      } finally {
        for (const p of await this.scan()) this.touched.add(p);
      }
    });
  }

  private async makeFolder(path: string): Promise<void> {
    const parts = path.split('/').slice(0, -1);
    if (parts.length === 0) return;
    await mkdir(this.abs(parts.join('/')), { recursive: true });
    for (let i = 1; i <= parts.length; i++) this.folders.add(parts.slice(0, i).join('/'));
  }

  /** The whole file, null when it is gone. */
  async bytes(path: string): Promise<Buffer | null> {
    return readFile(await this.locate(path)).catch((e: unknown) => {
      if (errnoOf(e) === 'ENOENT') return null;
      throw e;
    });
  }

  /** Puts an earlier state of a note back, byte for byte. The present state goes into the history. */
  putBack(raw: string, data: Buffer): Promise<string> {
    return this.change(async () => {
      const path = this.existing(this.notePath(raw));
      const old = await this.bytes(path);
      if (old?.equals(data)) return path;
      if (old) await this.history?.keep(path, old, true);
      return this.store(path, data);
    });
  }

  /** Another state of a file that is no note. The one before goes into the history. */
  replaceFile(raw: string, data: Buffer, ours: (old: Buffer) => boolean): Promise<string> {
    return this.change(async () => {
      const path = this.existing(checkPath(raw));
      const old = await this.bytes(path);
      if (!old) throw new HomeError('not_found', `„${path}“ gibt es nicht mehr.`);
      if (old.equals(data)) return path;
      // Looked at here once more: another program may have put something else there just now.
      if (!ours(old)) throw new HomeError('invalid_input', 'Diese Datei hat ein anderes Programm gemacht. Sie bleibt, wie sie ist.');
      await this.history?.keep(path, old, true);
      return this.store(path, data);
    });
  }

  private async store(path: string, data: Uint8Array): Promise<string> {
    const abs = await this.locate(path);
    await this.makeFolder(path);
    await writeAtomic(abs, data);
    await this.learn(path, await stat(abs));
    this.touched.add(path);
    return path;
  }

  createFolder(raw: string): Promise<string> {
    return this.change(async () => {
      const path = checkPath(raw);
      await mkdir(await this.locate(path), { recursive: true });
      await this.makeFolder(`${path}/x`);
      this.touched.add(path);
      return path;
    });
  }

  /** Stores a picture or file next to the notes; an existing file is never replaced. */
  addAttachment(folder: string, name: string, data: Uint8Array): Promise<string> {
    return this.change(async () => {
      if (data.length > MAX_ATTACHMENT_BYTES) throw new HomeError('too_large', 'Die Datei ist größer als 500 MB.');
      const wanted = checkPath(folder ? `${folder}/${name}` : name);
      const twin = this.files.get(this.existing(wanted));
      // The same picture pasted twice needs only one file.
      if (twin?.size === data.length && (await this.bytes(twin.path))?.equals(data)) return twin.path;
      return this.store(await this.freeName(wanted), data);
    });
  }

  /** Moves or renames a note, a file or a whole folder. Links that would break are corrected. */
  move(rawFrom: string, rawTo: string, opts: { relink?: boolean } = {}): Promise<{ path: string; relinked: string[]; failed: string[] }> {
    return this.change(async () => {
      const from = this.folders.has(checkPath(rawFrom)) ? checkPath(rawFrom) : this.existing(checkPath(rawFrom));
      const isFolder = this.folders.has(from);
      if (!isFolder && !this.files.has(from)) throw new HomeError('not_found', `„${from}“ gibt es nicht.`);
      const to = checkPath(!isFolder && isNote(from) && !isNote(rawTo) ? `${rawTo}.md` : rawTo);
      if (to === from) return { path: to, relinked: [], failed: [] };
      if (isFolder && to.toLowerCase().startsWith(`${from.toLowerCase()}/`)) throw new HomeError('invalid_path', 'Ein Ordner kann nicht in sich selbst verschoben werden.');
      const onlyCase = to.toLowerCase() === from.toLowerCase();
      if (!onlyCase && ((await this.taken(to)) || [...this.folders].some((f) => f.toLowerCase() === to.toLowerCase()))) throw new HomeError('exists', `„${to}“ gibt es schon.`);
      const moved = new Map([...this.files.keys()].filter((p) => p === from || (isFolder && p.startsWith(`${from}/`))).map((p) => [p, to + p.slice(from.length)]));
      const wanted = opts.relink === false ? null : this.index.resolutions(moved);
      const [a, b] = [await this.locate(from), await this.locate(to)];
      await this.makeFolder(to);
      await retryBusy(() => rename(a, b));
      const olds = [...moved].map(([p, q]) => ({ p, q, n: this.index.notes.get(p) }));
      for (const { p } of olds) this.forget(p);
      for (const { p, q, n } of olds) {
        await this.learn(q, await stat(this.abs(q)), n?.content);
        await this.history?.move(p, q);
        this.touched.add(p).add(q);
      }
      if (isFolder)
        for (const f of [...this.folders])
          if (f === from || f.startsWith(`${from}/`)) {
            this.folders.delete(f);
            this.folders.add(to + f.slice(from.length));
          }
      const relinked: string[] = [];
      const failed: string[] = [];
      for (const [path, want] of wanted ?? []) {
        const n = this.index.notes.get(path);
        const board = isJsonCanvasPath(path);
        if (!n || (!isNote(path) && !board)) continue;
        try {
          const links = (text: string, meta: NoteMeta): string => relink(text, meta, path, want, (t, s) => this.index.resolve(t, s), (t, s) => this.index.linkText(t, s));
          const text = board ? moveOnBoard(n.content, moved, links) : links(n.content, n.meta);
          if (text === null || text === n.content) continue;
          const old = await this.load(path);
          // Changed on disk since it was indexed: better a broken link than a lost text.
          if (old.decoded.text !== n.content) {
            failed.push(path);
            continue;
          }
          await this.put(path, text, old);
          relinked.push(path);
        } catch {
          failed.push(path);
        }
      }
      return { path: to, relinked, failed };
    });
  }

  /** Puts a note, file or folder into the bin inside the vault. Nothing is erased. */
  trash(raw: string): Promise<string> {
    return this.change(() => this.toBin(raw));
  }

  private async toBin(raw: string): Promise<string> {
    const p = checkPath(raw);
    const isFolder = this.folders.has(p);
    const path = isFolder ? p : this.existing(p);
    if (!isFolder && !this.files.has(path)) throw new HomeError('not_found', `„${path}“ gibt es nicht.`);
    const bin = join(this.root, TRASH);
    await mkdir(bin, { recursive: true });
    if (!isInside(this.root, await realpath(bin))) throw new HomeError('invalid_path', 'Der Papierkorb führt aus dem Notizordner hinaus.');
    let target = join(bin, basename(path));
    for (let i = 2; await exists(target); i++) {
      const name = basename(path);
      const dot = name.lastIndexOf('.');
      target = join(bin, dot > 0 && !isFolder ? `${name.slice(0, dot)} ${i}${name.slice(dot)}` : `${name} ${i}`);
    }
    const abs = await this.locate(path);
    await retryBusy(() => rename(abs, target));
    for (const f of [...this.files.keys()])
      if (f === path || (isFolder && f.startsWith(`${path}/`))) {
        this.forget(f);
        this.touched.add(f);
      }
    for (const f of [...this.folders]) if (f === path || f.startsWith(`${path}/`)) this.folders.delete(f);
    this.touched.add(path);
    return relative(this.root, target).split(sep).join('/');
  }

  // ---- a part of a note becomes one of its own, and two become one

  private lastStep: Step | null = null;

  /** `base`: the hash of the text the places mean. Both notes are written, or none stays changed. */
  splitOff(raw: string, base: string, from: number, to: number, wanted: string): Promise<{ path: string; step: string }> {
    return this.change(async () => {
      const path = this.existing(this.notePath(raw));
      const old = await this.load(path);
      if (sha(old.bytes) !== base) throw new HomeError('conflict', 'Die Notiz hat sich gerade geändert. Bitte noch einmal markieren.');
      const target = await this.freeName(this.notePath(wanted));
      const part = takePart(old.decoded.text, from, to, this.index.linkText(path, target));
      if (!part) throw new HomeError('invalid_input', 'Hier ist kein Text ausgewählt.');
      const made = await this.put(target, part.text, null);
      try {
        await this.history?.keep(path, old.bytes, true);
        const now = await this.put(path, withoutPart(old.decoded.text, part, this.index.linkText(target, path)), old);
        this.lastStep = { id: randomUUID(), back: [{ path, bytes: old.bytes, hash: now.hash }], made: { path: target, hash: made.hash }, binned: null };
      } catch (e) {
        await this.toBin(target).catch(() => undefined);
        throw e;
      }
      return { path: target, step: this.lastStep.id };
    });
  }

  /** Puts a note at the end of another and into the bin. Links to it then lead to the other one. */
  joinInto(rawFrom: string, rawInto: string, opts: { relink?: boolean } = {}): Promise<{ path: string; inBin: string; step: string; relinked: string[]; failed: string[] }> {
    return this.change(async () => {
      const [from, into] = [this.existing(this.notePath(rawFrom)), this.existing(this.notePath(rawInto))];
      if (from === into || !isNote(from) || !isNote(into)) throw new HomeError('invalid_input', 'Zusammenführen lassen sich zwei verschiedene Notizen.');
      const [a, b] = [await this.load(from), await this.load(into)];
      const resolve = (t: string, s: string): string | null => this.index.resolve(t, s);
      /** The links of a text that stands in `source`, those to the old note turned to the other one, seen from `at`. */
      const turned = (text: string, meta: NoteMeta, source: string, at = source): string => {
        const want = new Map<string, string>();
        for (const r of [...meta.links, ...meta.embeds]) {
          const to = r.target === '' ? null : resolve(r.target, source);
          if (to !== null) want.set(r.target, to === from ? into : to);
        }
        return relink(text, meta, at, want, resolve, (t, s) => this.index.linkText(t, s));
      };
      const text = joinNotes(turned(b.decoded.text, extractMeta(b.decoded.text), into), turned(a.decoded.text, extractMeta(a.decoded.text), from, into));
      if (text === null) throw new HomeError('invalid_input', 'Die Eigenschaften am Anfang einer der beiden Notizen sind nicht richtig geschrieben. Bitte zuerst dort berichtigen.');
      const back: Step['back'] = [];
      const set = async (path: string, next: string, old: { bytes: Buffer; decoded: Decoded }): Promise<void> => {
        await this.history?.keep(path, old.bytes, true);
        back.push({ path, bytes: old.bytes, hash: (await this.put(path, next, old)).hash });
      };
      const relinked: string[] = [];
      const failed: string[] = [];
      let inBin: string;
      try {
        await this.history?.keep(from, a.bytes, true);
        await set(into, text, b);
        const leads = (n: IndexedNote): boolean => [...n.meta.links, ...n.meta.embeds].some((r) => r.target !== '' && resolve(r.target, n.path) === from);
        const others = opts.relink === false ? [] : [...this.index.notes.values()].filter((n) => n.path !== from && n.path !== into && leads(n));
        for (const n of others) {
          try {
            const next = isJsonCanvasPath(n.path) ? moveOnBoard(n.content, new Map([[from, into]]), (t, m) => turned(t, m, n.path)) : isNote(n.path) ? turned(n.content, n.meta, n.path) : null;
            if (next === null || next === n.content) continue;
            const old = await this.load(n.path);
            // Changed on disk since it was read: better a broken link than a lost text.
            if (old.decoded.text !== n.content) failed.push(n.path);
            else {
              await set(n.path, next, old);
              relinked.push(n.path);
            }
          } catch {
            failed.push(n.path);
          }
        }
        inBin = await this.toBin(from);
      } catch (e) {
        const stuck: string[] = [];
        for (const s of back) await this.store(s.path, s.bytes).catch(() => stuck.push(s.path));
        // What it was is in the history of each: that was written before anything else.
        if (stuck.length > 0) throw new HomeError('busy', `Das Zusammenführen ist abgebrochen, und ${stuck.map((p) => `„${p}“`).join(', ')} ließ sich nicht zurücksetzen. Der frühere Stand steht im Verlauf.`);
        throw e;
      }
      this.lastStep = { id: randomUUID(), back, made: null, binned: { inBin, path: from } };
      return { path: into, inBin, step: this.lastStep.id, relinked, failed };
    });
  }

  /** Takes the last split or merge back. When one of the notes has changed since, nothing is touched. */
  stepBack(id: string): Promise<{ inBin: string | null; made: string | null }> {
    return this.change(async () => {
      const s = this.lastStep;
      if (s?.id !== id) throw new HomeError('not_found', 'Das lässt sich nicht mehr zurücknehmen. Der frühere Stand steht im Verlauf der Notiz.');
      for (const x of [...s.back, ...(s.made ? [s.made] : [])]) {
        const now = await this.bytes(x.path);
        if (!now || sha(now) !== x.hash) throw new HomeError('conflict', 'Eine der Notizen wurde inzwischen geändert. Der frühere Stand steht in ihrem Verlauf.');
      }
      if (s.binned && !(await exists(join(this.root, s.binned.inBin)))) throw new HomeError('not_found', 'Die alte Notiz liegt nicht mehr im Papierkorb.');
      this.lastStep = null;
      for (const x of s.back) {
        const now = await this.bytes(x.path);
        if (now) await this.history?.keep(x.path, now, true);
        await this.store(x.path, x.bytes);
      }
      if (s.binned) await this.fromBin(s.binned.inBin, s.binned.path);
      return { inBin: s.made && (await this.toBin(s.made.path)), made: s.made?.path ?? null };
    });
  }

  /** What lies in the bin, the latest first. Read only when somebody looks. */
  async bin(): Promise<{ name: string; folder: boolean; size: number; time: number }[]> {
    const dir = join(this.root, TRASH);
    const names = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const all = await Promise.all(names.filter((e) => e.isFile() || e.isDirectory()).map(async (e) => {
      const s = await lstat(join(dir, e.name)).catch(() => null);
      return s ? [{ name: e.name, folder: e.isDirectory(), size: e.isDirectory() ? 0 : s.size, time: s.ctimeMs }] : [];
    }));
    return all.flat().sort((a, b) => b.time - a.time);
  }

  /** The text of a note in the bin, null for anything else. */
  async binText(name: string): Promise<string | null> {
    const clean = checkPath(name);
    if (clean.includes('/') || !/\.(?:md|canvas)$/i.test(clean)) return null;
    const file = join(this.root, TRASH, name);
    const s = await lstat(file).catch(() => null);
    if (!s?.isFile() || s.size > MAX_NOTE_BYTES) return null;
    return decode(await readFile(file))?.text ?? null;
  }

  /** Takes something back out of the bin (undo right after deleting). */
  untrash(inBin: string, raw: string): Promise<string> {
    return this.change(() => this.fromBin(inBin, raw));
  }

  private async fromBin(inBin: string, raw: string): Promise<string> {
    const name = checkPath(inBin.replace(/^\.trash\//, ''));
    if (name.includes('/')) throw new HomeError('invalid_path', 'Das liegt nicht im Papierkorb.');
    const source = join(this.root, TRASH, name);
    if (!(await exists(source))) throw new HomeError('not_found', 'Das liegt nicht mehr im Papierkorb.');
    const path = await this.freeName(checkPath(raw));
    const abs = await this.locate(path);
    await this.makeFolder(path);
    await retryBusy(() => rename(source, abs));
    for (const p of await this.scan()) this.touched.add(p);
    this.touched.add(path);
    return path;
  }

  /** Leftovers of writes that a crash interrupted. Only our own names, only older than a day. */
  async cleanTemp(now = Date.now()): Promise<void> {
    for (const dir of ['', ...this.folders])
      for (const name of await readdir(this.abs(dir)).catch(() => []))
        if (name.startsWith(TEMP_PREFIX) && name.endsWith('.tmp')) {
          const file = join(this.abs(dir), name);
          const s = await lstat(file).catch(() => null);
          if (s?.isFile() && now - s.mtimeMs > 86_400_000) await rm(file, { force: true });
        }
  }
}
