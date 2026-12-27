import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { errnoOf, HomeError } from './errors.js';
import { isInside, realTarget, TEMP_PREFIX, writeAtomic } from './fsutil.js';
import { newRecoveryKey, readRecoveryKey } from './recovery-key.js';

/**
 * Backups in a folder the person chooses: a stick, an external disk or a share in the home network.
 *
 *   backsAIde-Home-Sicherung/
 *     LIESMICH.txt        what this is
 *     ziel.json           id, encrypted or not, a check value for the key
 *     inhalt/ab/abcd…     file contents, each only once (packed, encrypted when chosen)
 *     staende/<vault>/<time>.stand   list of all files of one backup
 *
 * Every backup is complete on its own, unchanged files cost nothing. The vault is only read.
 */
export const BACKUP_FOLDER = 'backsAIde-Home-Sicherung';

const zip = promisify(gzip);
const unzip = promisify(gunzip);
const OBJECT = /^[0-9a-f]{64}$/;
const STAND = /^(\d{13})\.stand$/;
const VAULT_ID = /^[0-9a-f]{32}$/;
/** No single file above this size is backed up; it is named in the result instead of failing everything. */
const MAX_FILE = 1024 * 1024 * 1024;
/** A manipulated backup must not fill the memory. A file may have grown a little while it was read. */
const MAX_UNPACKED = MAX_FILE + 64 * 1024 * 1024;

/** A lock not refreshed for this long belongs to a program that crashed. */
const LOCK_MS = 10 * 60_000;

export const KEEP = { days: 14, weeks: 8, months: 12 } as const;

interface TargetInfo {
  format: 1;
  id: string;
  encrypted: boolean;
  check: string;
}

interface StandFile {
  path: string;
  object: string;
  size: number;
  mtime: number;
}

interface Stand {
  format: 1;
  time: number;
  name: string;
  files: StandFile[];
}

export interface BackupInfo {
  id: string;
  vault: string;
  time: number;
}

export interface BackupResult {
  time: number;
  files: number;
  copied: number;
  bytes: number;
  /** Files that could not be read, with the reason. */
  skipped: { path: string; reason: string }[];
  removed: number;
}

export interface RestorePlan {
  time: number;
  added: string[];
  changed: string[];
  same: number;
  /** In the vault, not in the backup. They stay where they are. */
  untouched: number;
}

interface Keys {
  data: Buffer;
  name: Buffer;
}

const derive = (raw: Buffer, id: string): Keys => ({
  data: Buffer.from(hkdfSync('sha256', raw, id, 'backsaide-home:backup:data', 32)),
  name: Buffer.from(hkdfSync('sha256', raw, id, 'backsaide-home:backup:name', 32)),
});

const checkValue = (k: Keys): string => createHmac('sha256', k.name).update('check').digest('hex');

/** Bound to `label`, so no file of the backup can stand in for another. */
function seal(k: Keys, label: string, data: Uint8Array): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', k.data, iv).setAAD(Buffer.from(label));
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]);
}

function unseal(k: Keys, label: string, data: Buffer): Buffer {
  if (data.length < 28) throw new Error('short');
  const d = createDecipheriv('aes-256-gcm', k.data, data.subarray(0, 12)).setAAD(Buffer.from(label));
  d.setAuthTag(data.subarray(-16));
  return Buffer.concat([d.update(data.subarray(12, -16)), d.final()]);
}

const README = `Sicherung von backsAIde Home

In diesem Ordner liegen Sicherungen Ihrer Notizen. Bitte nichts darin umbenennen oder löschen.
Zum Zurückholen: backsAIde Home öffnen, Einstellungen, Sicherung, "Aus Sicherung zurückholen".
Ist die Sicherung verschlüsselt, wird dafür der ausgedruckte Wiederherstellungsschlüssel gebraucht.
`;

const damaged = (what: string): HomeError => new HomeError('backup_damaged', `Die Sicherung ist an einer Stelle beschädigt: ${what}`);

/** An opened backup folder. */
export class BackupTarget {
  private constructor(
    readonly dir: string,
    readonly info: TargetInfo,
    private readonly keys: Keys | null,
  ) {}

  /** What lies at the chosen place: null when no backup was ever made there. Throws when the place is not there. */
  static async look(place: string): Promise<{ id: string; encrypted: boolean } | null> {
    const s = await stat(place).catch(() => null);
    if (!s?.isDirectory()) throw new HomeError('backup_target', 'Das Sicherungsziel ist gerade nicht da. Stick eingesteckt? NAS eingeschaltet?');
    const info = await BackupTarget.readInfo(join(place, BACKUP_FOLDER));
    return info && { id: info.id, encrypted: info.encrypted };
  }

  private static async readInfo(dir: string): Promise<TargetInfo | null> {
    let text: string;
    try {
      text = await readFile(join(dir, 'ziel.json'), 'utf8');
    } catch (e) {
      if (errnoOf(e) === 'ENOENT') return null;
      throw e;
    }
    try {
      const j = JSON.parse(text) as Partial<TargetInfo>;
      if (j.format === 1 && typeof j.id === 'string' && VAULT_ID.test(j.id) && typeof j.encrypted === 'boolean' && typeof j.check === 'string') return j as TargetInfo;
    } catch {
      // reported below
    }
    throw damaged('ziel.json');
  }

  /** Prepares a new place. The recovery key is returned once and has to be kept by the person. */
  static async create(place: string, encrypted: boolean): Promise<{ target: BackupTarget; recoveryKey: string | null }> {
    if (await BackupTarget.look(place)) throw new HomeError('exists', 'An diesem Ort liegt schon eine Sicherung.');
    const dir = join(place, BACKUP_FOLDER);
    const id = randomBytes(16).toString('hex');
    const recoveryKey = encrypted ? newRecoveryKey() : null;
    const keys = recoveryKey ? derive(readRecoveryKey(recoveryKey), id) : null;
    const info: TargetInfo = { format: 1, id, encrypted, check: keys ? checkValue(keys) : '' };
    await mkdir(join(dir, 'inhalt'), { recursive: true });
    await mkdir(join(dir, 'staende'), { recursive: true });
    await writeAtomic(join(dir, 'LIESMICH.txt'), README.replace(/\n/g, '\r\n'));
    await writeAtomic(join(dir, 'ziel.json'), JSON.stringify(info, null, 2));
    return { target: new BackupTarget(dir, info, keys), recoveryKey };
  }

  static async open(place: string, recoveryKey: string | null): Promise<BackupTarget> {
    const dir = join(place, BACKUP_FOLDER);
    await BackupTarget.look(place);
    const info = await BackupTarget.readInfo(dir);
    if (!info) throw new HomeError('not_found', 'An diesem Ort liegt keine Sicherung von backsAIde Home.');
    // ziel.json lies open on the stick or NAS: whoever changes it must not turn an encrypted backup into a plain one.
    if (!info.encrypted && recoveryKey) throw new HomeError('backup_target', 'Diese Sicherung gibt sich als unverschlüsselt aus, es gibt aber einen Schlüssel dafür. Vielleicht hat sie jemand verändert. Es wurde nichts gesichert und nichts zurückgeholt.');
    if (!info.encrypted) return new BackupTarget(dir, info, null);
    if (!recoveryKey) throw new HomeError('backup_key', 'Diese Sicherung ist verschlüsselt. Bitte den Wiederherstellungsschlüssel eingeben.');
    const keys = derive(readRecoveryKey(recoveryKey), info.id);
    const want = Buffer.from(info.check, 'hex');
    const have = Buffer.from(checkValue(keys), 'hex');
    if (want.length !== have.length || !timingSafeEqual(want, have)) throw new HomeError('backup_key', 'Dieser Wiederherstellungsschlüssel gehört zu einer anderen Sicherung.');
    return new BackupTarget(dir, info, keys);
  }

  /** Refuses a backup inside the vault and a vault inside the backup. */
  static async assertApart(root: string, dir: string): Promise<void> {
    const [a, b] = [await realpath(root).catch(() => realTarget(root)), await realTarget(dir)];
    if (isInside(a, b) || isInside(b, a)) throw new HomeError('backup_target', 'Die Sicherung darf nicht im Notizordner selbst liegen. Bitte einen Stick, eine andere Platte oder das NAS wählen.');
  }

  // ---- contents

  private objectFile(name: string): string {
    return join(this.dir, 'inhalt', name.slice(0, 2), name);
  }

  private objectName(data: Uint8Array): string {
    return (this.keys ? createHmac('sha256', this.keys.name) : createHash('sha256')).update(data).digest('hex');
  }

  private async pack(label: string, data: Uint8Array): Promise<Buffer> {
    const z = await zip(data);
    return this.keys ? seal(this.keys, label, z) : z;
  }

  private async unpack(label: string, bytes: Buffer): Promise<Buffer> {
    try {
      return await unzip(this.keys ? unseal(this.keys, label, bytes) : bytes, { maxOutputLength: MAX_UNPACKED });
    } catch {
      throw damaged(label);
    }
  }

  private async getObject(name: string): Promise<Buffer> {
    if (!OBJECT.test(name)) throw damaged(name);
    const bytes = await readFile(this.objectFile(name)).catch((e: unknown) => {
      if (errnoOf(e) === 'ENOENT') throw damaged(name);
      throw e;
    });
    const data = await this.unpack(name, bytes);
    if (this.objectName(data) !== name) throw damaged(name);
    return data;
  }

  // ---- making a backup

  async run(vaultId: string, vaultName: string, root: string, now = Date.now(), signal?: AbortSignal): Promise<BackupResult> {
    if (!VAULT_ID.test(vaultId)) throw new HomeError('invalid_input', 'Unbekannter Notizordner.');
    await BackupTarget.assertApart(root, this.dir);
    const unlock = await this.lock();
    try {
      return await this.runLocked(vaultId, vaultName, root, now, signal);
    } finally {
      await unlock();
    }
  }

  /**
   * Two computers may back up to one NAS folder. Thinning out erases contents nobody lists, so it must never run while
   * another computer is between writing its contents and its list.
   */
  private async lock(): Promise<() => Promise<void>> {
    const file = join(this.dir, 'laeuft.lock');
    const mine = randomBytes(8).toString('hex');
    for (let i = 0; ; i++) {
      try {
        await writeFile(file, mine, { flag: 'wx' });
        break;
      } catch (e) {
        if (errnoOf(e) !== 'EEXIST') throw e;
        const s = await stat(file).catch(() => null);
        if (i > 1 || (s && Math.abs(Date.now() - s.mtimeMs) < LOCK_MS)) throw new HomeError('busy', 'Gerade läuft schon eine Sicherung an diesen Ort.');
        await rm(file, { force: true });
      }
    }
    const touch = (): Promise<void> => utimes(file, new Date(), new Date()).catch(() => undefined);
    await touch();
    const beat = setInterval(() => void touch(), LOCK_MS / 10);
    return async () => {
      clearInterval(beat);
      if ((await readFile(file, 'utf8').catch(() => '')) === mine) await rm(file, { force: true }).catch(() => undefined);
    };
  }

  private async runLocked(vaultId: string, vaultName: string, root: string, now: number, signal?: AbortSignal): Promise<BackupResult> {
    const previous = (await this.list(vaultId))[0];
    const before = new Map((previous ? await this.stand(previous).catch(() => null) : null)?.files.map((f) => [f.path, f]) ?? []);
    const present = await this.objects();
    const files: StandFile[] = [];
    const skipped: BackupResult['skipped'] = [];
    let copied = 0;
    let bytes = 0;
    for (const f of await listFiles(root)) {
      // What is copied already stays and is found by the next one.
      if (signal?.aborted) throw new HomeError('busy', 'Die Sicherung wurde unterbrochen.');
      try {
        if (f.size > MAX_FILE) {
          skipped.push({ path: f.path, reason: 'größer als 1 GB' });
          continue;
        }
        const old = before.get(f.path);
        if (old && old.size === f.size && old.mtime === f.mtime && present.has(old.object)) {
          files.push(old);
          continue;
        }
        const data = await readFile(join(root, ...f.path.split('/')));
        const object = this.objectName(data);
        if (!present.has(object)) {
          await this.putObject(object, data);
          present.add(object);
          copied++;
          bytes += data.length;
        }
        files.push({ path: f.path, object, size: data.length, mtime: f.mtime });
      } catch (e) {
        // Deleted while the backup ran: not part of it. Locked by another program: named in the result.
        if (errnoOf(e) === 'ENOENT' && !(await stat(join(root, ...f.path.split('/'))).catch(() => null))) {
          await this.assertThere();
          continue;
        }
        if (!['EACCES', 'EPERM', 'EBUSY'].includes(errnoOf(e))) throw e;
        await this.assertThere();
        skipped.push({ path: f.path, reason: 'gerade nicht lesbar' });
      }
    }
    // Never two backups under one time, and never one older than the last (clock set back).
    const time = Math.max(now, (previous?.time ?? 0) + 1);
    const id = `${time}.stand`;
    const label = `${vaultId}/${id}`;
    const stand: Stand = { format: 1, time, name: vaultName, files };
    const dir = join(this.dir, 'staende', vaultId);
    await mkdir(dir, { recursive: true });
    await writeAtomic(join(dir, id), await this.pack(label, Buffer.from(JSON.stringify(stand))));
    await this.stand({ id, vault: vaultId, time });
    const removed = await this.thin(vaultId, time);
    return { time, files: files.length, copied, bytes, skipped, removed };
  }

  /** Writes one content and reads it back: a worn-out stick is noticed now and not on the day it is needed. */
  private async putObject(name: string, data: Uint8Array): Promise<void> {
    const file = this.objectFile(name);
    await mkdir(join(this.dir, 'inhalt', name.slice(0, 2)), { recursive: true });
    await writeAtomic(file, await this.pack(name, data));
    await this.getObject(name);
  }

  private async assertThere(): Promise<void> {
    if (!(await stat(join(this.dir, 'ziel.json')).catch(() => null))) throw new HomeError('backup_target', 'Das Sicherungsziel ist während der Sicherung verschwunden.');
  }

  private async objects(): Promise<Set<string>> {
    const out = new Set<string>();
    const dirs = (await readdir(join(this.dir, 'inhalt'))).filter((d) => /^[0-9a-f]{2}$/.test(d));
    await Promise.all(dirs.map(async (d) => { for (const n of await readdir(join(this.dir, 'inhalt', d))) if (OBJECT.test(n)) out.add(n); }));
    return out;
  }

  // ---- looking into backups

  async vaults(): Promise<string[]> {
    return (await readdir(join(this.dir, 'staende'))).filter((v) => VAULT_ID.test(v));
  }

  /** Newest first. */
  async list(vault: string): Promise<BackupInfo[]> {
    if (!VAULT_ID.test(vault)) return [];
    const names = await readdir(join(this.dir, 'staende', vault)).catch((e: unknown) => {
      if (errnoOf(e) === 'ENOENT') return [];
      throw e;
    });
    return names.flatMap((id) => (STAND.test(id) ? [{ id, vault, time: Number(id.slice(0, 13)) }] : [])).sort((a, b) => b.time - a.time);
  }

  private async stand(b: BackupInfo): Promise<Stand> {
    if (!STAND.test(b.id) || !VAULT_ID.test(b.vault)) throw new HomeError('not_found', 'Diese Sicherung gibt es nicht.');
    const label = `${b.vault}/${b.id}`;
    const bytes = await readFile(join(this.dir, 'staende', b.vault, b.id)).catch((e: unknown) => {
      if (errnoOf(e) === 'ENOENT') throw new HomeError('not_found', 'Diese Sicherung gibt es nicht mehr.');
      throw e;
    });
    const text = (await this.unpack(label, bytes)).toString('utf8');
    let j: Partial<Stand>;
    try {
      j = JSON.parse(text) as Partial<Stand>;
    } catch {
      throw damaged(label);
    }
    if (j.format !== 1 || !Array.isArray(j.files) || !j.files.every((f) => typeof f?.path === 'string' && OBJECT.test(f.object) && typeof f.mtime === 'number' && safeRelative(f.path))) throw damaged(label);
    return j as Stand;
  }

  async contents(b: BackupInfo): Promise<{ name: string; files: { path: string; size: number; mtime: number }[] }> {
    const s = await this.stand(b);
    return { name: s.name, files: s.files.map(({ path, size, mtime }) => ({ path, size, mtime })) };
  }

  async file(b: BackupInfo, path: string): Promise<Buffer> {
    const f = (await this.stand(b)).files.find((x) => x.path === path);
    if (!f) throw new HomeError('not_found', `„${path}“ ist in dieser Sicherung nicht enthalten.`);
    return this.getObject(f.object);
  }

  /** What putting back everything into `root` would do. Changes nothing. */
  async plan(b: BackupInfo, root: string): Promise<RestorePlan> {
    const s = await this.stand(b);
    const here = new Set((await listFiles(root)).map((f) => f.path));
    const plan: RestorePlan = { time: s.time, added: [], changed: [], same: 0, untouched: 0 };
    for (const f of s.files) {
      if (!here.delete(f.path)) plan.added.push(f.path);
      else if (this.objectName(await readFile(join(root, ...f.path.split('/')))) === f.object) plan.same++;
      else plan.changed.push(f.path);
    }
    plan.untouched = here.size;
    return plan;
  }

  /**
   * Puts a whole backup into a folder. Files that are not in the backup stay. `before` is called for every file about to
   * be replaced, so the caller can keep its present state. Every content is checked before anything is written.
   */
  async restoreAll(b: BackupInfo, root: string, before: (path: string, bytes: Buffer) => Promise<void> = async () => undefined): Promise<number> {
    await BackupTarget.assertApart(root, this.dir);
    const s = await this.stand(b);
    for (const name of new Set(s.files.map((f) => f.object))) await this.getObject(name);
    let n = 0;
    const real = await realTarget(root);
    for (const f of s.files) {
      const file = join(root, ...f.path.split('/'));
      if (!isInside(real, await realTarget(file))) throw damaged(f.path);
      const old = await readFile(file).catch((e: unknown) => {
        if (errnoOf(e) === 'ENOENT') return null;
        throw e;
      });
      if (old && this.objectName(old) === f.object) continue;
      if (old) await before(f.path, old);
      await mkdir(join(file, '..'), { recursive: true });
      await writeAtomic(file, await this.getObject(f.object));
      await utimes(file, new Date(f.mtime), new Date(f.mtime));
      n++;
    }
    return n;
  }

  /** Reads every content of a backup and reports what is damaged. */
  async verify(b: BackupInfo): Promise<string[]> {
    const bad: string[] = [];
    const seen = new Map<string, boolean>();
    for (const f of (await this.stand(b)).files) {
      let ok = seen.get(f.object);
      if (ok === undefined) {
        ok = await this.getObject(f.object).then(
          () => true,
          () => false,
        );
        seen.set(f.object, ok);
      }
      if (!ok) bad.push(f.path);
    }
    return bad;
  }

  // ---- thinning out

  private async thin(vault: string, now: number): Promise<number> {
    const list = await this.list(vault);
    const keep = keepers(
      list.map((b) => b.time),
      now,
    );
    const drop = list.filter((b) => !keep.has(b.time));
    if (drop.length === 0) return 0;
    for (const b of drop) await rm(join(this.dir, 'staende', b.vault, b.id), { force: true });
    // Contents are erased only when every remaining backup could be read; otherwise one could lose what it needs.
    const used = new Set<string>();
    for (const v of await this.vaults())
      for (const b of await this.list(v)) {
        const s = await this.stand(b).catch(() => null);
        if (!s) return drop.length;
        for (const f of s.files) used.add(f.object);
      }
    for (const o of await this.objects()) if (!used.has(o)) await rm(this.objectFile(o), { force: true });
    return drop.length;
  }
}

/**
 * Which backups stay: all of the last 24 hours, then the newest of each of the last 14 days, 8 weeks and 12 months
 * that have one. Counted by days with a backup, so a computer that was off for a month does not lose its history.
 */
export function keepers(times: number[], now: number): Set<number> {
  const sorted = [...times].sort((a, b) => b - a);
  const keep = new Set(sorted.filter((t) => now - t < 86_400_000));
  if (sorted[0] !== undefined) keep.add(sorted[0]);
  const day = (t: number): string => {
    const d = new Date(t);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };
  const week = (t: number): string => {
    const d = new Date(t);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return day(d.getTime());
  };
  const month = (t: number): string => day(t).replace(/-\d+$/, '');
  for (const [span, count] of [
    [day, KEEP.days],
    [week, KEEP.weeks],
    [month, KEEP.months],
  ] as const) {
    const seen = new Set<string>();
    for (const t of sorted) {
      const k = span(t);
      if (seen.has(k)) continue;
      if (seen.size >= count) break;
      seen.add(k);
      keep.add(t);
    }
  }
  return keep;
}

/** A path from a backup list is foreign data: it must stay below the folder it is put into. */
function safeRelative(p: string): boolean {
  return p !== '' && !/[\\:\u0000]/.test(p) && p.split('/').every((x) => x !== '' && x !== '.' && x !== '..');
}

/** Folders that are not backed up: the bin and version control. Settings of other programs (`.obsidian`) are kept. */
const LEAVE_OUT = new Set(['.trash', '.git', 'node_modules', BACKUP_FOLDER]);

async function listFiles(root: string): Promise<{ path: string; size: number; mtime: number }[]> {
  const out: { path: string; size: number; mtime: number }[] = [];
  const visit = async (dir: string): Promise<void> => {
    const entries = await readdir(join(root, dir), { withFileTypes: true });
    await Promise.all(entries.map(async (e) => {
      if (LEAVE_OUT.has(e.name) || e.name.startsWith(TEMP_PREFIX)) return;
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) return visit(path);
      if (!e.isFile()) return;
      const s = await lstat(join(root, path)).catch(() => null);
      if (s) out.push({ path, size: s.size, mtime: Math.trunc(s.mtimeMs) });
    }));
  };
  await visit('');
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}
