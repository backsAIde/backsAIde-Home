import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { readZipAsync } from '@backsaide/importer';
import { HomeError } from './errors.js';
import { exists } from './fsutil.js';
import { untar } from './tar.js';

const unzip = promisify<Uint8Array, { maxOutputLength: number }, Buffer>(gunzip);
const MAX_UNPACKED = 400_000_000;

/** One file of a module. Address, size and check sum are fixed here: nothing else is ever fetched. */
interface Part {
  url: string;
  size: number;
  sha256: string;
  /** Name it is kept under, or for an archive the files that are taken out of it. */
  as: string | RegExp;
}

interface Spec {
  name: string;
  what: string;
  /** Whose work it is and under which terms, as the terms ask for it. */
  by: string;
  /** The program for each kind of computer it exists for, by system and processor. */
  programs: Record<string, Part>;
  model: Part;
  /** Has to start before the module counts as there. */
  probe: [string, ...string[]];
}

export const MODULE_IDS = ['sprache', 'bedeutung'] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

const WHISPER = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/';
const LLAMA = 'https://github.com/ggml-org/llama.cpp/releases/download/b13721/llama-b13721-bin-';
const PARAKEET_SO = /^[^/]+\/(parakeet-cli|lib(?:parakeet|ggml(?:-base|-cpu-[a-z0-9_.]+)?)\.so(?:\.\d+)*|LICENSE)$/;
const LLAMA_SO = /^[^/]+\/(llama-server|lib(?:llama-server-impl|llama-common|llama|mtmd|ggml(?:-base|-cpu-[a-z0-9_.]+)?)\.so(?:\.\d+)*|LICENSE)$/;
const LLAMA_DYLIB = /^[^/]+\/(llama-server|lib(?:llama-server-impl|llama-common|llama|mtmd|ggml(?:-base|-cpu|-blas|-metal|-rpc)?)(?:\.\d+)*\.dylib|LICENSE)$/;

/** Checked on 26.12.2026 and, for Linux and Mac, on 27.12.2026: sums from the release pages of the programs and from the listings of the models. */
const SPECS: Record<ModuleId, Spec> = {
  sprache: {
    name: 'Sprachnotiz',
    what: 'Schreibt auf, was du sagst. Danach läuft alles auf diesem Rechner, ohne Internet.',
    by: 'Sprachmodell Parakeet TDT 0.6B v3 von NVIDIA (CC BY 4.0), umgewandelt von ggml-org; Programm whisper.cpp (MIT)',
    programs: {
      'win32-x64': { url: `${WHISPER}whisper-bin-x64.zip`, size: 9_168_428, sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b', as: /^Release\/((?:parakeet-cli\.exe|parakeet\.dll|ggml(?:-base|-cpu-[a-z0-9]+)?\.dll))$/ },
      'linux-x64': { url: `${WHISPER}whisper-bin-ubuntu-x64.tar.gz`, size: 10_413_708, sha256: 'a6199027fe5b4239c84171d2bca4c0ff44ec86a515494d5a39b237b212d429bd', as: PARAKEET_SO },
      'linux-arm64': { url: `${WHISPER}whisper-bin-ubuntu-arm64.tar.gz`, size: 4_623_550, sha256: 'da2e86ac058e1db0281167355428665b82c0d92e4506d186a3894bec55ceefef', as: PARAKEET_SO },
    },
    model: { url: 'https://huggingface.co/ggml-org/parakeet-GGUF/resolve/35156454d1a39de06863303dd209fd2bed6ee079/ggml-parakeet-tdt-0.6b-v3-q4_k.bin', size: 415_611_879, sha256: '8b205b8b39c6535e153de6fb11c51db46125d45c4f16ba496fe41a0fe71b885e', as: 'modell.bin' },
    probe: ['parakeet-cli', '-h'],
  },
  bedeutung: {
    name: 'Suche nach Bedeutung',
    what: 'Findet Notizen, die dasselbe mit anderen Worten sagen, und zeigt ähnliche. Läuft danach auf diesem Rechner, ohne Internet.',
    by: 'Sprachmodell EmbeddingGemma 2 von Google (Apache 2.0), umgewandelt von ggml-org; Programm llama.cpp (MIT)',
    programs: {
      'win32-x64': { url: `${LLAMA}win-cpu-x64.zip`, size: 27_791_359, sha256: '70a96c31253011ed1950834ecb530e59a69054539a57d09ac87f83ca1ceea9a4', as: /^((?:llama-server\.exe|llama-server-impl\.dll|llama-common\.dll|llama\.dll|mtmd\.dll|libomp\.dll|LICENSE-LLVM-OpenMP|ggml(?:-base|-cpu-[a-z0-9]+)?\.dll))$/ },
      'linux-x64': { url: `${LLAMA}ubuntu-x64.tar.gz`, size: 24_831_642, sha256: 'c88b424a2f51751706c078811b5927c11c2d7d22b720678470d06caf86cad8ac', as: LLAMA_SO },
      'linux-arm64': { url: `${LLAMA}ubuntu-arm64.tar.gz`, size: 20_265_667, sha256: '9d7982929cde4d9c021c6792e5a0cee1716bb1ca6a0d4653776595e248de7e91', as: LLAMA_SO },
      'darwin-arm64': { url: `${LLAMA}macos-arm64.tar.gz`, size: 17_924_526, sha256: '0eda63d9a9d1753cde83c7441f32f4dab3d63b7834a1c58cfa5655a7eebfeb3b', as: LLAMA_DYLIB },
    },
    model: { url: 'https://huggingface.co/ggml-org/embeddinggemma-2-GGUF/resolve/6ea3e3a309d12a4779cfda98b8c19800d2d5da71/embeddinggemma-2-Q8_0.gguf', size: 309_855_456, sha256: '2188ac1deca4b77dffefd603c2776a9d76d9d74ec01841392982ebb840b09135', as: 'modell.gguf' },
    probe: ['llama-server', '--version'],
  },
};
/** A program of the modules by the name it has on this system. */
export const programFile = (name: string): string => (process.platform === 'win32' ? `${name}.exe` : name);

/** Only what a program of the system needs to start: none of the keys and paths of the person. */
export const systemEnv = (): Record<string, string> => Object.fromEntries(['SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])));

export interface ModuleState {
  id: ModuleId;
  name: string;
  what: string;
  by: string;
  size: number;
  state: 'fehlt' | 'lädt' | 'da';
  /** Bytes that have arrived. */
  done: number;
  problem: string | null;
  /** The runtime of Microsoft is missing on this computer. */
  runtime: boolean;
  /** It can be used on this kind of computer. */
  fits: boolean;
}

export interface ModuleOptions {
  fetch?: typeof fetch;
  specs?: Partial<Record<ModuleId, { parts: Part[]; probe: [string, ...string[]] }>>;
  /** System and processor, like win32-x64. */
  computer?: string;
}

const READY = 'fertig.json';
const SOUND = 'aufnahme-';
/** What Windows says when a program misses one of its libraries. */
const DLL_MISSING = 0xc0000135;
const RUN_MS = 20 * 60_000;
/** Longest wait for the next bytes of a download. */
const STALL_MS = 60_000;

interface Live {
  state: ModuleState['state'];
  done: number;
  problem: string | null;
  runtime: boolean;
  cut: AbortController | null;
}

/** Parts of the program that are fetched when the person wants them, and can go again. */
export class Modules {
  private readonly live = new Map<ModuleId, Live>();
  private told = 0;
  private reading = 0;

  constructor(
    private readonly dir: string,
    private readonly changed: () => void,
    private readonly o: ModuleOptions = {},
  ) {}

  private spec(id: ModuleId): { name: string; what: string; by: string; parts: Part[]; probe: [string, ...string[]]; fits: boolean } {
    const { name, what, by, programs, model, probe } = SPECS[id];
    const own = programs[this.o.computer ?? `${process.platform}-${process.arch}`];
    return { name, what, by, fits: own !== undefined, parts: [...(own ? [own] : []), model], probe: [programFile(probe[0]), ...probe.slice(1)], ...this.o.specs?.[id] };
  }

  folder(id: ModuleId): string {
    return join(this.dir, id);
  }

  private async look(id: ModuleId): Promise<Live> {
    let l = this.live.get(id);
    if (!l) {
      // Only there if the program was killed: spoken words must not stay behind.
      const old = (await readdir(this.folder(id)).catch(() => [])).filter((n) => n.startsWith(SOUND));
      await Promise.all([...old.map((n) => join(this.folder(id), n)), `${this.folder(id)}.weg`].map((p) => rm(p, { recursive: true, force: true }).catch(() => undefined)));
      const sums = this.spec(id).parts.map((p) => p.sha256).join();
      const there = await readFile(join(this.folder(id), READY), 'utf8').then((t) => t === sums, () => false);
      l = this.live.get(id) ?? { state: there ? 'da' : 'fehlt', done: 0, problem: null, runtime: false, cut: null };
      this.live.set(id, l);
    }
    return l;
  }

  async list(): Promise<ModuleState[]> {
    return Promise.all(
      MODULE_IDS.map(async (id) => {
        const s = this.spec(id);
        const { state, done, problem, runtime } = await this.look(id);
        return { id, name: s.name, what: s.what, by: s.by, size: s.parts.reduce((n, p) => n + p.size, 0), fits: s.fits, state, done, problem, runtime };
      }),
    );
  }

  async has(id: ModuleId): Promise<boolean> {
    return (await this.look(id)).state === 'da';
  }

  /** Fetches everything, checks it, and only then lets it count. */
  async fetch(id: ModuleId): Promise<void> {
    const s = this.spec(id);
    const l = await this.look(id);
    if (l.state !== 'fehlt') return;
    if (!s.fits) throw new HomeError('invalid_input', `${s.name} gibt es für diese Art von Rechner noch nicht.`);
    const cut = new AbortController();
    Object.assign(l, { state: 'lädt', done: 0, problem: null, runtime: false, cut });
    this.changed();
    const dir = this.folder(id);
    const tmp = `${dir}.laden`;
    try {
      await rm(tmp, { recursive: true, force: true });
      await rm(dir, { recursive: true, force: true });
      await mkdir(tmp, { recursive: true });
      for (const p of s.parts) {
        const file = join(tmp, typeof p.as === 'string' ? p.as : 'archiv.zip');
        await this.part(p, file, l, cut);
        if (typeof p.as === 'string') continue;
        const packed = await readFile(file);
        for (const f of p.url.endsWith('.tar.gz') ? untar(await unzip(packed, { maxOutputLength: MAX_UNPACKED })) : await readZipAsync(packed)) {
          const name = p.as.exec(f.path)?.[1];
          if (name && name === basename(name)) await writeFile(join(tmp, name), f.data, { mode: 0o755 });
        }
        await rm(file);
      }
      const code = await this.run(join(tmp, s.probe[0]), s.probe.slice(1), tmp, cut.signal, 30_000).then(() => 0, (e: { code?: unknown }) => e.code);
      l.runtime = typeof code === 'number' && code >>> 0 === DLL_MISSING;
      if (l.runtime) throw new HomeError('invalid_input', 'Diesem Rechner fehlt ein Baustein von Microsoft (Visual C++ Redistributable). Bitte zuerst installieren und danach noch einmal laden.');
      if (code !== 0) throw new HomeError('invalid_input', 'Das geladene Programm startet auf diesem Rechner nicht.');
      await writeFile(join(tmp, READY), s.parts.map((p) => p.sha256).join());
      await rename(tmp, dir);
      l.state = 'da';
    } catch (e) {
      l.state = 'fehlt';
      if (!cut.signal.aborted || e instanceof HomeError) l.problem = e instanceof HomeError ? e.message : 'Das Laden hat nicht geklappt. Ist das Internet da und genug Platz frei?';
      if (!(e instanceof HomeError) && !cut.signal.aborted) console.error(e);
      await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    } finally {
      l.cut = null;
      this.changed();
    }
  }

  private async part(p: Part, file: string, l: Live, cut: AbortController): Promise<void> {
    const before = l.done;
    let stall: NodeJS.Timeout | undefined;
    let slow = false;
    const wait = (): void => {
      clearTimeout(stall);
      stall = setTimeout(() => {
        slow = true;
        cut.abort();
      }, STALL_MS);
    };
    try {
      wait();
      const r = await (this.o.fetch ?? fetch)(p.url, { signal: cut.signal, redirect: 'follow' });
      if (!r.ok || !r.body || !r.url.startsWith('https://') && !this.o.fetch) throw new HomeError('offline', 'Die Datei ließ sich nicht laden. Bitte später noch einmal versuchen.');
      const out = createWriteStream(file);
      const sum = createHash('sha256');
      try {
        for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
          wait();
          l.done += chunk.length;
          // More than announced can only be something else.
          if (l.done - before > p.size) break;
          sum.update(chunk);
          if (!out.write(chunk)) await once(out, 'drain');
          this.tell();
        }
      } finally {
        await new Promise<void>((done, bad) => out.end((e?: Error | null) => (e ? bad(e) : done())));
      }
      if (l.done - before !== p.size || sum.digest('hex') !== p.sha256) throw new HomeError('invalid_input', 'Die geladene Datei stimmt nicht mit der Prüfsumme überein. Sie wurde verworfen.');
    } catch (e) {
      if (slow) throw new HomeError('offline', 'Seit einer Minute kommt nichts mehr an. Bitte später noch einmal versuchen.');
      throw e;
    } finally {
      clearTimeout(stall);
    }
  }

  /** The page needs no news for every piece. */
  private tell(): void {
    if (Date.now() - this.told < 400) return;
    this.told = Date.now();
    this.changed();
  }

  stopLoading(id: ModuleId): void {
    this.live.get(id)?.cut?.abort();
  }

  async remove(id: ModuleId): Promise<void> {
    const l = await this.look(id);
    if (l.state === 'lädt') throw new HomeError('busy', 'Das Modul wird gerade geladen.');
    if (id === 'sprache' && this.reading > 0) throw new HomeError('busy', 'Das Modul wird gerade benutzt. Bitte gleich noch einmal.');
    const dir = this.folder(id);
    const gone = `${dir}.weg`;
    try {
      await rm(gone, { recursive: true, force: true });
      // Moved first: that works for all of it or for nothing, so never half a module is left.
      if (await exists(dir)) await rename(dir, gone);
    } catch {
      throw new HomeError('busy', 'Das Modul wird gerade benutzt. Bitte gleich noch einmal.');
    }
    Object.assign(l, { state: 'fehlt', problem: null, done: 0 });
    await rm(gone, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    this.changed();
  }

  stop(): void {
    this.unprepare();
    for (const l of this.live.values()) l.cut?.abort();
  }

  private run(file: string, args: string[], cwd: string, signal: AbortSignal, timeout = RUN_MS): Promise<string> {
    return new Promise((ok, bad) => execFile(file, args, { cwd, env: systemEnv(), signal, timeout, windowsHide: true, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' }, (e, out) => (e ? bad(e) : ok(out))));
  }

  private asked = 0;
  private waiting: { child: ChildProcess; out: string; ended: Promise<number | null>; timer: NodeJS.Timeout } | null = null;

  /** Starts the recogniser while the person still speaks: it takes a second to load, and then waits for the sound. */
  async prepare(threads: number): Promise<void> {
    const mine = ++this.asked;
    if (this.waiting || !(await this.has('sprache'))) return;
    const dir = this.folder('sprache');
    const exe = join(dir, this.spec('sprache').probe[0]);
    // Another call came first, or it was called off meanwhile.
    if (!(await exists(exe)) || this.waiting || mine !== this.asked) return;
    const child = spawn(exe, ['-np', '-t', String(threads), '-m', join(dir, 'modell.bin'), '-'], { cwd: dir, env: systemEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.reading++;
    const w = { child, out: '', ended: new Promise<number | null>((r) => child.once('close', r).once('error', () => r(null))), timer: setTimeout(() => child.kill(), WAIT_MS) };
    child.stdin?.on('error', () => undefined);
    child.stdout?.setEncoding('utf8').on('data', (d: string) => (w.out += d));
    void w.ended.then(() => {
      clearTimeout(w.timer);
      this.reading--;
      if (this.waiting === w) this.waiting = null;
    });
    this.waiting = w;
  }

  /** Nothing was said after all. */
  unprepare(): void {
    this.asked++;
    this.waiting?.child.kill();
    this.waiting = null;
  }

  /** A short sentence for the recogniser that waits. Its sound does not touch the disk, unless the waiting one fails and it is read the usual way. */
  async quick(pcm: Int16Array, threads: number, signal: AbortSignal): Promise<string> {
    const w = this.waiting;
    this.waiting = null;
    if (!w || pcm.length > LONGEST) {
      w?.child.kill();
      return this.listen(pcm, threads, signal);
    }
    const stop = (): void => void w.child.kill();
    signal.addEventListener('abort', stop, { once: true });
    w.child.stdin?.end(wav(pcm));
    const code = await w.ended;
    signal.removeEventListener('abort', stop);
    if (signal.aborted) throw new HomeError('busy', 'Abgebrochen.');
    return code === 0 ? said(w.out) : this.listen(pcm, threads, signal);
  }

  /** What was said, as text. The recording lies on the disk only while it is read. */
  async listen(pcm: Int16Array, threads: number, signal: AbortSignal): Promise<string> {
    if (!(await this.has('sprache'))) throw new HomeError('not_found', 'Die Sprachnotiz ist noch nicht geladen. Das geht unter Einstellungen, Module.');
    const dir = this.folder('sprache');
    const tmp = join(dir, `${SOUND}${randomBytes(6).toString('hex')}`);
    this.reading++;
    try {
      await mkdir(tmp);
      const files: string[] = [];
      for (const [i, [from, to]] of pieces(pcm).entries()) {
        const f = join(tmp, `${String(i).padStart(4, '0')}.wav`);
        await writeFile(f, wav(pcm.subarray(from, to)));
        files.push(f);
      }
      if (files.length === 0) return '';
      const exe = join(dir, this.spec('sprache').probe[0]);
      if (!(await exists(exe))) throw new HomeError('not_found', 'Das geladene Programm ist nicht mehr da. Bitte das Modul entfernen und neu laden.');
      const out = await this.run(exe, ['-np', '-t', String(threads), '-m', join(dir, 'modell.bin'), ...files], tmp, signal);
      return said(out);
    } catch (e) {
      if (signal.aborted) throw new HomeError('busy', 'Abgebrochen.');
      if (e instanceof HomeError) throw e;
      console.error(e);
      throw new HomeError('invalid_input', 'Die Aufnahme ließ sich nicht in Text umwandeln.');
    } finally {
      await rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
      this.reading--;
    }
  }
}

const said = (out: string): string => out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('load_backend')).join(' ').replace(/\s+/g, ' ').trim();
/** So long the recogniser waits for the end of a sentence. */
const WAIT_MS = 60_000;

export const RATE = 16_000;
const LONGEST = 30 * RATE;
const SHORTEST = 18 * RATE;
const STEP = RATE / 10;

/**
 * Cuts a recording where it is quiet. In one piece twelve minutes took more than five gigabytes of memory; in pieces of
 * half a minute it stays below one.
 */
export function pieces(pcm: Int16Array): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  while (from < pcm.length) {
    let to = pcm.length;
    if (to - from > LONGEST) {
      let least = Infinity;
      for (let at = from + SHORTEST; at + 2 * STEP <= from + LONGEST; at += STEP) {
        let loud = 0;
        for (let i = at; i < at + 2 * STEP; i += 8) loud += (pcm[i] ?? 0) ** 2;
        if (loud < least) {
          least = loud;
          to = at + STEP;
        }
      }
    }
    // Less than a third of a second holds no word.
    if (to - from > RATE / 3) out.push([from, to]);
    from = to;
  }
  return out;
}

function wav(pcm: Int16Array): Uint8Array {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + pcm.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) b.writeInt16LE(pcm[i] ?? 0, 44 + i * 2);
  return b;
}
