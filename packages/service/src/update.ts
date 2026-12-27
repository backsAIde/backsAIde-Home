import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HomeError } from './errors.js';
import type { WebGet } from './web.js';

/**
 * New versions. Nothing here runs by itself: the person asks, or has switched on that it is looked for once a day.
 * A package is only started when its checksum stands in a list that was signed with the key of the maker. That key
 * does not lie at GitHub, so whoever got hold of the page there could still not hand out a program of their own.
 */

export interface Source {
  /** Where the list of releases is. */
  list: string;
  /** What every address of a package begins with. */
  files: string;
  key: string;
}
export const SOURCE: Source = {
  list: 'https://api.github.com/repos/backsAIde/backsAIde-Home/releases?per_page=20',
  files: 'https://github.com/backsAIde/backsAIde-Home/releases/download/',
  key: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAZ0WUybuxZgnp3PWjLX6l6CDApYf3sZ+cSOYwhQVM9mo=
-----END PUBLIC KEY-----
`,
};
export const RELEASES = 'https://github.com/backsAIde/backsAIde-Home/releases';

export interface UpdateState {
  state: 'ruht' | 'sucht' | 'aktuell' | 'neu' | 'lädt' | 'bereit';
  /** The new version, its words about itself, and its size. */
  version: string;
  notes: string;
  size: number;
  done: number;
  /** It can be installed from here. Otherwise its page is opened. */
  here: boolean;
  problem: string | null;
  /** When it was looked for the last time, 0 for never. */
  last: number;
}

const SUMS = 'SHA256SUMS.txt';
const SIGNED = `${SUMS}.sig`;
const DAY_MS = 86_400_000;
const MOST = 600_000_000;
const setupOf = (version: string): string => `backsAIde-Home-Setup-${version}.exe`;

const parts = (v: string): number[] | null => /^(\d{1,5})\.(\d{1,5})\.(\d{1,5})$/.exec(v)?.slice(1).map(Number) ?? null;
/** Whether version `a` is later than `b`. Anything that is no version is not. */
export function later(a: string, b: string): boolean {
  const [x, y] = [parts(a), parts(b)];
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && (x[i] ?? 0) > (y[i] ?? 0);
}

interface Release {
  version: string;
  notes: string;
  files: Map<string, { url: string; size: number }>;
}

/** The latest published release in GitHub's answer. A version for trying counts: every one of a beta is one. */
export function latest(answer: unknown, from: string): Release | null {
  let best: Release | null = null;
  for (const r of Array.isArray(answer) ? (answer as Record<string, unknown>[]) : []) {
    const version = typeof r?.tag_name === 'string' && r.draft === false ? r.tag_name.replace(/^v/, '') : '';
    if (!parts(version) || (best && !later(version, best.version))) continue;
    const files = new Map<string, { url: string; size: number }>();
    for (const a of Array.isArray(r.assets) ? (r.assets as Record<string, unknown>[]) : [])
      if (typeof a?.name === 'string' && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(from)) files.set(a.name, { url: a.browser_download_url, size: Number(a.size) || 0 });
    best = { version, notes: typeof r.body === 'string' ? r.body.replace(/\r\n/g, '\n').slice(0, 20_000) : '', files };
  }
  return best;
}

/** The checksum the maker signed for a file, or null when the list or its signature is not right. */
export function signedSum(sums: Uint8Array, signature: string, key: string, file: string): string | null {
  const s = Buffer.from(signature.trim(), 'base64');
  if (s.length !== 64 || !verify(null, sums, createPublicKey(key), s)) return null;
  for (const l of Buffer.from(sums).toString('utf8').split('\n')) {
    const m = /^([0-9a-f]{64}) [ *](.+?)\r?$/.exec(l);
    if (m?.[2] === file) return m[1] ?? null;
  }
  return null;
}

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

export class Updates {
  private now: UpdateState = { state: 'ruht', version: '', notes: '', size: 0, done: 0, here: false, problem: null, last: 0 };
  private found: Release | null = null;
  private ready: { file: string; sum: string } | null = null;
  private cut: AbortController | null = null;

  constructor(
    private readonly version: string,
    private readonly dir: string,
    private readonly get: WebGet,
    /** Whether a package can be installed from here on this system. */
    private readonly here: boolean,
    private readonly changed: () => void,
    private readonly source: Source = SOURCE,
    /** Only for tests: the source lies on this computer. */
    private readonly home = false,
  ) {}

  state(): UpdateState {
    return { ...this.now };
  }

  private to(s: Partial<UpdateState>): void {
    this.now = { ...this.now, ...s };
    this.changed();
  }

  private fetch(url: string, most: number, ms: number, part?: (n: number) => void, stop?: AbortSignal): Promise<Uint8Array> {
    return this.get(new URL(url), { most, ms, headers: { accept: 'application/vnd.github+json, */*' }, home: this.home, ...(part ? { part } : {}), ...(stop ? { stop } : {}) }).then((r) => r.bytes);
  }

  /** Asks GitHub once. True when there is something newer. */
  async look(at = Date.now()): Promise<boolean> {
    if (['sucht', 'lädt', 'bereit'].includes(this.now.state)) return this.now.state !== 'sucht';
    this.to({ state: 'sucht', problem: null });
    try {
      const r = latest(JSON.parse(Buffer.from(await this.fetch(this.source.list, 5_000_000, 20_000)).toString('utf8')), this.source.files);
      const is = r !== null && later(r.version, this.version);
      this.found = is ? r : null;
      const setup = is ? r.files.get(setupOf(r.version)) : undefined;
      this.to({ state: is ? 'neu' : 'aktuell', version: is ? r.version : '', notes: is ? r.notes : '', size: setup?.size ?? 0, here: this.here && setup !== undefined && is && r.files.has(SUMS) && r.files.has(SIGNED), last: at });
      return is;
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
      this.to({ state: 'ruht', problem: 'GitHub ist gerade nicht zu erreichen. Bitte später noch einmal versuchen.' });
      return false;
    }
  }

  /** Whether the daily look is due. A clock that was set back does not stop it for good. */
  static due(last: number, now = Date.now()): boolean {
    return last > now || now - last >= DAY_MS;
  }

  /** Fetches the package. It is kept only when it is the one the maker signed. */
  async load(): Promise<void> {
    const r = this.found;
    const file = r && setupOf(r.version);
    const [setup, sums, signed] = [r?.files.get(file ?? ''), r?.files.get(SUMS), r?.files.get(SIGNED)];
    if (this.now.state !== 'neu' || !this.now.here || !file || !setup || !sums || !signed) throw new HomeError('invalid_input', 'Hier gibt es gerade nichts zu laden.');
    const cut = new AbortController();
    this.cut = cut;
    this.to({ state: 'lädt', done: 0, problem: null });
    try {
      const [list, signature] = await Promise.all([this.fetch(sums.url, 100_000, 30_000, undefined, cut.signal), this.fetch(signed.url, 1000, 30_000, undefined, cut.signal)]);
      const want = signedSum(list, Buffer.from(signature).toString('utf8'), this.source.key, file);
      if (!want) throw new HomeError('refused', 'Die Signatur dieser Version stimmt nicht. Sie wird nicht installiert.');
      let told = 0;
      const data = await this.fetch(setup.url, MOST, 1_800_000, (done) => {
        // Every small piece would make the window draw anew.
        if (done - told < 1_000_000) return;
        told = done;
        this.to({ done });
      }, cut.signal);
      if (sha(data) !== want) throw new HomeError('refused', 'Das geladene Paket ist nicht das, was der Hersteller signiert hat. Es wird nicht installiert.');
      await this.clear();
      await mkdir(this.dir, { recursive: true });
      const path = join(this.dir, file);
      await writeFile(path, data, { flag: 'wx' });
      this.ready = { file: path, sum: want };
      this.to({ state: 'bereit', done: data.length });
    } catch (e) {
      const said = e instanceof HomeError && e.code === 'refused';
      if (!said) console.error(e instanceof Error ? e.message : e);
      this.to({ state: 'neu', done: 0, problem: cut.signal.aborted ? null : said ? e.message : 'Das Laden hat nicht geklappt. Bitte noch einmal versuchen.' });
    } finally {
      this.cut = null;
    }
  }

  stop(): void {
    this.cut?.abort();
  }

  /** The package that may be started. Looked at once more: it has lain on the disk meanwhile. */
  async package(): Promise<string> {
    const r = this.ready;
    const data = r && (await readFile(r.file).catch(() => null));
    if (r && data && sha(data) === r.sum) return r.file;
    this.ready = null;
    this.to({ state: 'neu', done: 0, problem: 'Das geladene Paket ist nicht mehr in Ordnung. Bitte noch einmal laden.' });
    throw new HomeError('refused', 'Das geladene Paket ist nicht mehr in Ordnung. Bitte noch einmal laden.');
  }

  /** The last look, right before it starts: saving and closing took a moment in which the file could have been exchanged. */
  stillGood(): boolean {
    try {
      return this.ready !== null && sha(readFileSync(this.ready.file)) === this.ready.sum;
    } catch {
      return false;
    }
  }

  /** Once more a while after the start: the installer that brought this version may still have held its own file. */
  async tidy(): Promise<void> {
    if (this.ready === null && this.now.state !== 'lädt') await this.clear();
  }

  /** Takes away packages of earlier updates. Only our own names. */
  async clear(): Promise<void> {
    for (const f of await readdir(this.dir).catch(() => [])) if (/^backsAIde-Home-Setup-[\d.]+\.exe$/.test(f)) await rm(join(this.dir, f), { force: true }).catch(() => undefined);
  }
}
