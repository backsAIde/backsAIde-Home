import { mkdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { foldCase } from '@backsaide/core';
import { Background, sleep } from './background.js';
import { writeAtomic } from './fsutil.js';
import type { Vault } from './vault.js';

/** Gives back the text of a picture or PDF; pages are parted by form feeds. */
export type ReadText = (bytes: Uint8Array, pdf: boolean, signal: AbortSignal) => Promise<string>;

export interface TextHit {
  path: string;
  /** Page of a PDF, from 1; 0 for a picture. */
  page: number;
  text: string;
  ranges: [number, number][];
}

interface Known {
  size: number;
  mtime: number;
  text: string;
}

const PICTURE = /\.(?:png|jpe?g|webp|bmp|gif|avif)$/i;
const PDF = /\.pdf$/i;
const MAX_BYTES = { picture: 40 * 1024 * 1024, pdf: 200 * 1024 * 1024 };
const MAX_TEXT = 2_000_000;
const SAVE_MS = 15_000;
/** So much of the text is shown before and after the first word. */
const [BEFORE, AFTER] = [50, 170];


/** Dots over letters get lost in photos, so they do not count. Every letter stays one letter: places remain right. */
const BARE: Record<string, string> = { ä: 'a', ö: 'o', ü: 'u', à: 'a', á: 'a', â: 'a', é: 'e', è: 'e', ê: 'e', í: 'i', ì: 'i', ı: 'i', ó: 'o', ò: 'o', ú: 'u', ù: 'u', ç: 'c', ñ: 'n' };
export const bare = (s: string): string => foldCase(s).replace(/[äöüàáâéèêíìıóòúùçñ]/g, (c) => BARE[c] ?? c);

/** The words that all have to occur, folded. Null: this is a question only notes can answer (tag:, -word, brackets). */
export function wordsOf(q: string): string[] | null {
  const out: string[] = [];
  for (const m of q.matchAll(/"([^"]*)"|(\S+)/g)) {
    const free = m[2];
    if (free !== undefined && (/^[a-z-]+:|^[-/([]|^(?:OR|AND)$/.test(free) || free.includes('"'))) return null;
    const w = bare((m[1] ?? free ?? '').normalize('NFC')).trim();
    if (w) out.push(w);
  }
  return out.some((w) => w.length > 1) ? out : null;
}

/**
 * The text in pictures and PDFs of the open vault. It is kept in the folder of the program, never in the vault, and
 * found again by size and time of the file, so a file that moves is not read twice.
 */
export class Texts extends Background {
  private known = new Map<string, Known>();
  private folded = new WeakMap<Known, string>();
  private file = '';
  private dirty = false;
  /** Could not be fetched, as when a network drive is away: left out until the vault is opened again. */
  private readonly away = new Set<string>();
  private saved = 0;

  constructor(
    dir: string,
    private readonly read: ReadText | null,
  ) {
    super(dir);
  }

  private wanted(): { path: string; size: number; mtime: number }[] {
    return [...(this.vault?.files.values() ?? [])].filter((f) => f.size > 0 && (PDF.test(f.path) ? f.size <= MAX_BYTES.pdf : PICTURE.test(f.path) && f.size <= MAX_BYTES.picture));
  }
  private of(f: { path: string; size: number; mtime: number }): Known | undefined {
    const k = this.known.get(f.path);
    return k?.size === f.size && k.mtime === f.mtime ? k : undefined;
  }

  protected async recall(id: string): Promise<boolean> {
    if (!this.read) return false;
    this.file = join(this.dir, `${id}.json`);
    try {
      const j = JSON.parse(await readFile(this.file, 'utf8')) as [string, number, number, string][];
      this.known = new Map(j.map(([path, size, mtime, text]) => [path, { size, mtime, text }]));
    } catch {
      this.known = new Map();
    }
    return true;
  }

  protected async work(vault: Vault, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      this.settle();
      const next = this.wanted().filter((f) => !this.of(f) && !this.away.has(f.path)).sort((a, b) => b.mtime - a.mtime)[0];
      if (!next) break;
      const begun = Date.now();
      const bytes = await vault.bytes(next.path).catch(() => null);
      if (!bytes) {
        this.away.add(next.path);
        continue;
      }
      let text = '';
      try {
        if (this.read) text = (await this.read(bytes, PDF.test(next.path), signal)).slice(0, MAX_TEXT);
      } catch {
        // Damaged, protected or too slow: counts as read, or it would be tried again and again.
        if (signal.aborted) break;
      }
      this.known.set(next.path, { size: next.size, mtime: next.mtime, text });
      this.dirty = true;
      if (Date.now() - this.saved > SAVE_MS) await this.save();
      // As long a rest as the work took: other programs keep the computer.
      await sleep(Math.min(3000, Date.now() - begun));
    }
    await this.save();
  }

  /** What moved keeps its text, what is gone loses it. */
  private settle(): void {
    const files = this.wanted();
    // Only what lost its old place can have moved: two files may well be of the same size and time.
    const mark = (path: string, k: { size: number; mtime: number }): string => `${extname(path).toLowerCase()} ${k.size} ${k.mtime}`;
    const by = new Map<string, Known | null>();
    for (const [p, k] of this.known) if (!this.vault?.files.has(p)) by.set(mark(p, k), by.has(mark(p, k)) ? null : k);
    const now = new Map<string, Known>();
    for (const f of files) {
      const k = this.of(f) ?? by.get(mark(f.path, f));
      if (k) now.set(f.path, k);
    }
    if (now.size !== this.known.size || [...now.keys()].some((p) => !this.known.has(p))) this.dirty = true;
    this.known = now;
  }

  private async save(): Promise<void> {
    this.saved = Date.now();
    if (!this.dirty) return;
    this.dirty = false;
    await mkdir(this.dir, { recursive: true });
    await writeAtomic(this.file, JSON.stringify([...this.known].map(([p, k]) => [p, k.size, k.mtime, k.text])));
  }

  protected forget(): void {
    this.away.clear();
    this.known = new Map();
  }

  state(): { done: number; all: number } {
    const w = this.wanted();
    return { done: w.filter((f) => this.of(f)).length, all: w.length };
  }

  textOf(path: string): string {
    const f = this.vault?.files.get(path);
    return (f && this.of(f)?.text) ?? '';
  }

  search(q: string, limit: number): TextHit[] {
    const words = wordsOf(q);
    if (!words) return [];
    const out: TextHit[] = [];
    for (const f of this.wanted().sort((a, b) => b.mtime - a.mtime)) {
      const k = this.of(f);
      if (!k?.text) continue;
      let low = this.folded.get(k);
      if (low === undefined) this.folded.set(k, (low = bare(k.text).replace(/[^\S\f]/g, ' ')));
      const first = words.map((w) => (low as string).indexOf(w));
      if (first.includes(-1)) continue;
      const at = Math.min(...first);
      // From a word on, and within the page.
      const page = k.text.lastIndexOf('\f', at) + 1;
      let from = Math.max(page, at - BEFORE);
      if (from > page) from = Math.min(at, k.text.slice(from).search(/\s/) + from + 1);
      const end = k.text.indexOf('\f', at);
      const text = k.text.slice(from, Math.min(end < 0 ? k.text.length : end, at + AFTER)).replace(/\s/g, ' ');
      const part = low.slice(from, from + text.length);
      const ranges: [number, number][] = [];
      for (const w of words) for (let i = part.indexOf(w); i >= 0; i = part.indexOf(w, i + w.length)) ranges.push([i, i + w.length]);
      out.push({ path: f.path, page: PDF.test(f.path) ? k.text.slice(0, at).split('\f').length : 0, text, ranges: ranges.sort((a, b) => a[0] - b[0]) });
      if (out.length >= limit) break;
    }
    return out;
  }
}
