import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { noteName } from '@backsaide/core';
import { Background, sleep } from './background.js';
import { writeAtomic } from './fsutil.js';
import { isNote } from './note-index.js';
import { wordsOf } from './texts.js';
import type { Vault } from './vault.js';

export interface Embeds {
  embed: (texts: string[], signal?: AbortSignal) => Promise<number[][]>;
  stop: () => Promise<void>;
}

export interface MeaningHit {
  path: string;
  /** Part of the note that fits best. */
  text: string;
  score: number;
}

const PART = 900;
const MAX_PARTS = 60;
const AT_ONCE = 2;
/** A note that is being written is left alone for so long. */
const CALM_MS = 20_000;
const SAVE_MS = 30_000;
/**
 * All texts are a little alike to the model, and so are all questions. What they have in common is taken out first; that
 * parts right from wrong much better (measured with German notes on 26.12.2026). With few notes there is no middle yet.
 */
const ENOUGH = 12;
/** Below the first nothing has to do with each other; what is the second worse than the best is not shown beside it. */
const LEAST = { search: [0.15, 0.08], similar: [0.2, 0.15], few: [0.65, 0.03], fewSimilar: [0.74, 0.05] } as const;
/** Questions about nothing in particular. */
const GENERAL = ['Was ist das?', 'Notizen', 'Termine und Aufgaben', 'Ideen für später', 'Wie geht das?', 'Einkaufen', 'Arbeit und Projekte', 'Name einer Person', 'Musik', 'Geschichte', 'Technik', 'Rezept', 'Gesundheit', 'Geld', 'Reisen', 'Natur'];
const question = (q: string): string => `task: search result | query: ${q}`;

type Notes = Vault['index']['notes'];
type Note = NonNullable<ReturnType<Notes['get']>>;
interface Part {
  key: string;
  text: string;
}
interface Vec {
  v: Int8Array;
  /** 1 / length */
  n: number;
}

/** A note in pieces of some paragraphs each, without the properties at its beginning. */
export function parts(content: string): string[] {
  const out: string[] = [];
  let now = '';
  const push = (): void => {
    if (now.trim()) out.push(now.trim());
    now = '';
  };
  for (const p of content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').split(/\r?\n\s*\r?\n/)) {
    if (now.length + p.length > PART) push();
    let rest = p;
    while (rest.length > PART) {
      // At the end of a sentence, else of a word, unless that leaves too little.
      const at = Math.max(...['. ', '! ', '? ', '\n'].map((s) => rest.lastIndexOf(s, PART - 2) + 1));
      const space = rest.lastIndexOf(' ', PART);
      const cut = at > PART / 3 ? at : space > PART / 3 ? space : PART;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut);
    }
    now += `${now ? '\n\n' : ''}${rest}`;
  }
  push();
  return out.filter(Boolean).slice(0, MAX_PARTS);
}

const vec = (v: Int8Array): Vec => {
  let s = 0;
  for (const x of v) s += x * x;
  return { v, n: s ? 1 / Math.sqrt(s) : 0 };
};
const small = (a: ArrayLike<number>): Vec => {
  let most = 0;
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] ?? 0));
  return vec(Int8Array.from(a, (x) => Math.round((x * 127) / (most || 1))));
};
const near = (a: Vec, b: Vec): number => {
  let s = 0;
  for (let i = 0; i < a.v.length; i++) s += (a.v[i] ?? 0) * (b.v[i] ?? 0);
  return s * a.n * b.n;
};

/** The middle of some vectors, each counted alike. */
function middle(all: Iterable<Vec>): Float64Array | null {
  let sum: Float64Array | null = null;
  let n = 0;
  for (const { v, n: len } of all) {
    sum ??= new Float64Array(v.length);
    for (let i = 0; i < v.length; i++) sum[i] = (sum[i] ?? 0) + (v[i] ?? 0) * len;
    n++;
  }
  return sum && sum.map((x) => x / n);
}

/** What the notes are about. Kept by the text itself, so a note that moves or gets a new line is hardly read again. */
export class Meaning extends Background {
  private known = new Map<string, Vec>();
  private readonly pieces = new WeakMap<Note, Part[]>();
  private readonly middle = new WeakMap<Note, Vec>();
  private readonly asked = new Map<string, Vec>();
  /** What all questions have in common. */
  private asking: Float64Array | null = null;
  /** The middle of all parts, for so many of them. */
  private common: { of: number; m: Float64Array; far: WeakMap<Vec, Vec> } | null = null;
  private file = '';
  private dirty = false;
  private saved = 0;
  private later: NodeJS.Timeout | null = null;

  constructor(
    dir: string,
    private readonly by: Embeds,
    private readonly calm = CALM_MS,
  ) {
    super(dir);
  }

  private partsOf(path: string, n: Note): Part[] {
    let p = this.pieces.get(n);
    if (!p) {
      const title = noteName(path);
      const texts = parts(n.content);
      p = (texts.length ? texts : [title]).map((text) => ({ text, key: createHash('sha256').update(`${title}\n${text}`).digest('base64').slice(0, 20) }));
      this.pieces.set(n, p);
    }
    return p;
  }
  private notes(): [string, Note][] {
    return this.vault ? [...this.vault.index.notes].filter(([p]) => isNote(p)) : [];
  }
  private missing(path: string, n: Note): Part[] {
    return this.partsOf(path, n).filter((p) => !this.known.has(p.key));
  }

  protected async recall(id: string): Promise<boolean> {
    this.file = join(this.dir, `${id}.json`);
    try {
      const j = JSON.parse(await readFile(this.file, 'utf8')) as { asking: number[] | null; parts: [string, string][] };
      this.asking = j.asking && Float64Array.from(j.asking);
      this.known = new Map(j.parts.map(([k, v]) => [k, vec(new Int8Array(Buffer.from(v, 'base64')))]));
    } catch {
      this.asking = null;
      this.known = new Map();
    }
    return true;
  }

  protected async forget(): Promise<void> {
    if (this.later) clearTimeout(this.later);
    this.later = null;
    this.known = new Map();
    this.asked.clear();
    this.common = null;
    await this.by.stop();
  }

  protected async work(vault: Vault, signal: AbortSignal): Promise<void> {
    let failed = 0;
    if (!this.asking && this.notes().length > 0) this.asking = middle((await this.by.embed(GENERAL.map(question), signal)).map(small));
    for (;;) {
      const open = this.notes().filter(([p, n]) => this.missing(p, n).length > 0);
      const age = (p: string): number => Date.now() - (vault.files.get(p)?.mtime ?? 0);
      const [path, n] = open.filter(([p]) => Math.abs(age(p)) >= this.calm).sort(([a], [b]) => age(a) - age(b))[0] ?? [];
      if (signal.aborted) break;
      if (!path || !n) {
        if (open.length > 0) this.lookLater();
        break;
      }
      const todo = this.missing(path, n);
      for (let i = 0; i < todo.length && !signal.aborted; i += AT_ONCE) {
        const some = todo.slice(i, i + AT_ONCE);
        const begun = Date.now();
        try {
          const got = await this.by.embed(some.map((p) => `title: ${noteName(path)} | text: ${p.text}`), signal);
          some.forEach((p, k) => this.known.set(p.key, small(got[k] ?? [])));
          failed = 0;
          this.dirty = true;
        } catch (e) {
          if (signal.aborted) break;
          // Not running, or not for long: tried again at the next change, not in a circle.
          if (++failed >= 3) {
            await this.save(false);
            throw e;
          }
          break;
        }
        if (Date.now() - this.saved > SAVE_MS) await this.save(false);
        // As long a rest as the work took.
        await sleep(Math.min(3000, Date.now() - begun));
      }
    }
    await this.save(!signal.aborted);
  }

  private lookLater(): void {
    if (this.later) clearTimeout(this.later);
    this.later = setTimeout(() => this.look(), this.calm + 1000);
    this.later.unref();
  }

  /** `all`: everything has been looked at, so what no note says any more can go. */
  private async save(all: boolean): Promise<void> {
    this.saved = Date.now();
    if (all && this.vault) {
      const used = new Set(this.notes().flatMap(([p, n]) => this.partsOf(p, n).map((x) => x.key)));
      for (const k of this.known.keys())
        if (!used.has(k)) {
          this.known.delete(k);
          this.dirty = true;
        }
    }
    if (!this.dirty) return;
    this.dirty = false;
    await mkdir(this.dir, { recursive: true });
    await writeAtomic(this.file, JSON.stringify({ asking: this.asking && [...this.asking], parts: [...this.known].map(([k, { v }]) => [k, Buffer.from(v.buffer, v.byteOffset, v.length).toString('base64')]) }));
  }

  state(): { done: number; all: number } {
    const n = this.notes();
    return { done: n.filter(([p, x]) => this.missing(p, x).length === 0).length, all: n.length };
  }

  /** The middle of all parts; found anew when a tenth of them is new. Null: too few. */
  private shared(): NonNullable<Meaning['common']> | null {
    const of = this.known.size;
    if (of < ENOUGH) return null;
    if (!this.common || Math.abs(of - this.common.of) > this.common.of / 10) {
      const m = middle(this.known.values());
      if (m) this.common = { of, m, far: new WeakMap() };
    }
    return this.common;
  }
  /** A part or note without what all have in common. */
  private own(v: Vec, c: NonNullable<Meaning['common']>): Vec {
    let o = c.far.get(v);
    if (!o) c.far.set(v, (o = small(Array.from(v.v, (x, i) => x * v.n - (c.m[i] ?? 0)))));
    return o;
  }

  private best(hits: MeaningHit[], [floor, gap]: readonly [number, number], limit: number): MeaningHit[] {
    hits.sort((a, b) => b.score - a.score);
    const least = Math.max(floor, (hits[0]?.score ?? 0) - gap);
    return hits.filter((h) => h.score >= least).slice(0, limit);
  }

  /** Notes that are about what was asked for, whatever words they use. */
  async search(q: string, limit: number): Promise<MeaningHit[]> {
    const text = q.trim();
    if (!this.vault || this.known.size === 0 || text.length < 3 || !wordsOf(text)) return [];
    let v = this.asked.get(text);
    if (!v) {
      const vault = this.vault;
      v = small((await this.by.embed([question(text)]))[0] ?? []);
      if (this.vault !== vault) return [];
      this.asked.set(text, v);
      if (this.asked.size > 50) this.asked.delete(this.asked.keys().next().value as string);
    }
    const c = this.shared();
    const g = this.asking;
    const mine = v;
    const ask = c && g ? small(Array.from(mine.v, (x, i) => x * mine.n - (g[i] ?? 0))) : mine;
    const hits: MeaningHit[] = [];
    for (const [path, n] of this.notes()) {
      let top: MeaningHit | null = null;
      for (const p of this.partsOf(path, n)) {
        const k = this.known.get(p.key);
        const score = k ? near(ask, c && g ? this.own(k, c) : k) : 0;
        if (k && score > (top?.score ?? 0)) top = { path, text: p.text.slice(0, 240).replace(/\s+/g, ' '), score };
      }
      if (top) hits.push(top);
    }
    return this.best(hits, c && g ? LEAST.search : LEAST.few, limit);
  }

  private middleOf(path: string, n: Note): Vec | null {
    const had = this.middle.get(n);
    if (had) return had;
    const all = this.partsOf(path, n).map((p) => this.known.get(p.key));
    if (all.includes(undefined) || !all[0]) return null;
    const m = small(middle(all.filter((k) => k !== undefined)) ?? []);
    this.middle.set(n, m);
    return m;
  }

  /** Notes about the same as this one. */
  similar(path: string, limit: number): MeaningHit[] {
    const n = this.vault?.index.notes.get(path);
    const mine = n && this.middleOf(path, n);
    if (!mine) return [];
    const c = this.shared();
    const seen = (v: Vec): Vec => (c ? this.own(v, c) : v);
    return this.best(
      this.notes().flatMap(([p, x]) => {
        const m = p === path ? null : this.middleOf(p, x);
        return m ? [{ path: p, text: (this.partsOf(p, x)[0]?.text ?? '').slice(0, 240).replace(/\s+/g, ' '), score: near(seen(mine), seen(m)) }] : [];
      }),
      c ? LEAST.similar : LEAST.fewSimilar,
      limit,
    );
  }
}
