import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { errnoOf, HomeError } from './errors.js';
import { writeAtomic } from './fsutil.js';

const zip = promisify(gzip);
const unzip = promisify(gunzip);

export interface HistoryEntry {
  id: string;
  time: number;
}

const FILE = /^(\d{13})-[0-9a-f]{8}\.gz$/;
/** Typing saves often; one kept state per this span is enough. A change by somebody else is always kept. */
const SPAN_MS = 5 * 60_000;
const KEEP = 100;

/** Earlier states of notes, kept beside the program's settings and never inside the vault. */
export class History {
  constructor(private readonly dir: string) {}

  private folder(path: string): string {
    return join(this.dir, createHash('sha256').update(path.toLowerCase()).digest('hex').slice(0, 32));
  }

  async list(path: string): Promise<HistoryEntry[]> {
    const names = await readdir(this.folder(path)).catch((e: unknown) => {
      if (errnoOf(e) === 'ENOENT') return [];
      throw e;
    });
    return names.flatMap((id) => (FILE.test(id) ? [{ id, time: Number(id.slice(0, 13)) }] : [])).sort((a, b) => b.time - a.time);
  }

  async keep(path: string, bytes: Uint8Array, always: boolean, now = Date.now()): Promise<void> {
    const list = await this.list(path);
    const last = list[0];
    if (!always && last && now - last.time < SPAN_MS) return;
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
    if (last?.id.slice(14, 22) === hash) return;
    const dir = this.folder(path);
    await mkdir(dir, { recursive: true });
    await writeAtomic(join(dir, `${Math.max(now, (last?.time ?? 0) + 1)}-${hash}.gz`), await zip(bytes));
    for (const old of list.slice(KEEP - 1)) await rm(join(dir, old.id), { force: true });
  }

  async read(path: string, id: string): Promise<string> {
    if (!FILE.test(id)) throw new HomeError('invalid_input', 'Diesen Stand gibt es nicht.');
    try {
      return (await unzip(await readFile(join(this.folder(path), id)))).toString('utf8');
    } catch (e) {
      if (errnoOf(e) === 'ENOENT') throw new HomeError('not_found', 'Diesen Stand gibt es nicht mehr.');
      throw e;
    }
  }

  async move(from: string, to: string): Promise<void> {
    const a = this.folder(from);
    const b = this.folder(to);
    if (a === b) return;
    await rename(a, b).catch(() => undefined);
  }
}
