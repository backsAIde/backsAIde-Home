import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lstat, open, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { errnoOf, HomeError } from './errors.js';

/** Temporary files of our own atomic writes; never listed, never backed up. */
export const TEMP_PREFIX = '.bsah-';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** On Windows a virus scanner or an indexer may hold a file for a moment: try a few times before giving up. */
export async function retryBusy<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(errnoOf(e))) throw e;
      await sleep(20 * 2 ** i);
    }
  }
}

/** Writes beside the target, flushes, then swaps: a power cut leaves either the old or the new file, never half of one. Who may read
 * the old file stays as it was; with `secret` only this user may. */
export async function writeAtomic(file: string, data: Uint8Array | string, secret = false): Promise<void> {
  const tmp = join(dirname(file), `${TEMP_PREFIX}${randomBytes(6).toString('hex')}.tmp`);
  try {
    const old = process.platform === 'win32' || secret ? null : await lstat(file).catch(() => null);
    const h = await open(tmp, 'wx', secret ? 0o600 : 0o666);
    try {
      if (old?.isFile()) await h.chmod(old.mode & 0o777);
      await h.writeFile(data);
      await h.sync();
    } finally {
      await h.close();
    }
    await retryBusy(() => rename(tmp, file));
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw e;
  }
}

/** Tells the system that a file came from outside: Office opens it protected, SmartScreen or Gatekeeper look at it. */
export async function markForeign(file: string): Promise<void> {
  // File systems without such marks (sticks, some network drives) refuse; the file itself is fine.
  if (process.platform === 'win32') await writeFile(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => undefined);
  if (process.platform === 'darwin') {
    const mark = ['0081', Math.floor(Date.now() / 1000).toString(16), 'backsAIde Home', ''].join(';');
    await promisify(execFile)('/usr/bin/xattr', ['-w', 'com.apple.quarantine', mark, file]).catch(() => undefined);
  }
}

export const exists = (p: string): Promise<boolean> =>
  lstat(p).then(
    () => true,
    () => false,
  );

/** Whether `child` is `parent` or lies below it. */
export function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Real path of the nearest existing ancestor joined with the rest (the path itself may not exist yet). */
export async function realTarget(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (e) {
    const up = dirname(path);
    if (errnoOf(e) !== 'ENOENT' || up === path) throw e;
    return join(await realTarget(up), basename(path));
  }
}

export const RESERVED = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i;
// Characters no Windows file name may hold; refused everywhere, so a vault can move between systems.
const FORBIDDEN = /[<>:"|?*\\\u0000-\u001f\u007f]/;

/** Checks a vault path given from outside. Returns it in NFC with `/`; throws for everything that could leave the vault. */
export function checkPath(raw: string): string {
  const p = raw.normalize('NFC').replace(/^\/+/, '');
  const bad = (why: string): never => {
    throw new HomeError('invalid_path', `Der Name „${raw.slice(0, 120)}“ geht nicht: ${why}`);
  };
  if (p === '') bad('Er ist leer.');
  if (p.length > 400) bad('Er ist zu lang.');
  for (const part of p.split('/')) {
    if (part === '') bad('Ein Ordnername ist leer.');
    if (part.startsWith('.')) bad('Er darf nicht mit einem Punkt beginnen.');
    if (/[. ]$/.test(part)) bad('Er darf nicht mit Punkt oder Leerzeichen enden.');
    if (FORBIDDEN.test(part)) bad('Diese Zeichen sind nicht erlaubt: < > : " | ? * \\');
    if (RESERVED.test(part)) bad('Windows hat diesen Namen für sich reserviert.');
    if (Buffer.byteLength(part) > 240) bad('Ein Teil davon ist zu lang.');
  }
  return p;
}

/** Runs tasks strictly one after another. */
export class Queue {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => undefined);
    return next;
  }
}
