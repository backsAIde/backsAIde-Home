import { listItem } from './list-item.js';

/** German endings of number and case. */
const ENDS = ['e', 'n', 's', 'en', 'er', 'es', 'em', 'ern'];
const FLAT: Record<string, string> = { ä: 'a', ö: 'o', ü: 'u' };
const flat = (s: string): string => s.replace(/[äöü]/g, (c) => FLAT[c] ?? c);
const low = (s: string): string => s.normalize('NFC').toLowerCase().replaceAll('ß', 'ss');

/** The word itself and what stays of it without each ending. Of a short word too little would be left. */
const roots = (w: string): string[] => [w, ...ENDS.filter((e) => w.endsWith(e) && w.length - e.length >= 3).map((e) => w.slice(0, -e.length))];

/**
 * Whether two words are the same one in singular and plural: Tomate and Tomaten, Apfel and Äpfel, but not Küche and
 * Kuchen. It goes by the endings alone, so words that differ in nothing else (Reis, Reise) count as one.
 */
export function sameWord(a: string, b: string): boolean {
  const [x, y] = [low(a), low(b)];
  if (x === y) return true;
  const [rx, ry] = [roots(x), roots(y)];
  if (rx.some((r) => ry.includes(r))) return true;
  // With an umlaut the plural grows out of the bare word; without an ending only words like Äpfel, Gärten and Väter do.
  const grown = (one: string, many: string, r: string[]): boolean => /[äöü]/.test(many) && !/[äöü]/.test(one) && (r.slice(1).some((k) => flat(k) === one) || (/e[lnr]$/.test(many) && flat(many) === one));
  return grown(x, y, ry) || grown(y, x, rx);
}

/** Finds the group of a word by looking up instead of comparing it with every other one. The rules are those of `sameWord`. */
export class Forms<T> {
  private readonly byRoot = new Map<string, T>();
  private readonly byBare = new Map<string, T>();
  private readonly byGrown = new Map<string, T>();

  private static grown(w: string, r: readonly string[]): string[] {
    return /[äöü]/.test(w) ? [...r.slice(1).map(flat), ...(/e[lnr]$/.test(w) ? [flat(w)] : [])] : [];
  }

  get(word: string): T | undefined {
    const w = low(word);
    const r = roots(w);
    for (const k of r) if (this.byRoot.has(k)) return this.byRoot.get(k);
    const g = Forms.grown(w, r).find((k) => this.byBare.has(k));
    return g !== undefined ? this.byBare.get(g) : this.byGrown.get(w);
  }

  add(word: string, group: T): void {
    const w = low(word);
    const r = roots(w);
    for (const k of r) if (!this.byRoot.has(k)) this.byRoot.set(k, group);
    if (!/[äöü]/.test(w)) this.byBare.set(w, group);
    for (const k of Forms.grown(w, r)) if (!this.byGrown.has(k)) this.byGrown.set(k, group);
  }
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}-]*/gu;
export const wordsIn = (text: string): string[] => text.normalize('NFC').match(WORD) ?? [];

/** Finds the lines in which every word stands, in any of its forms. */
export function linesWith(text: string, wanted: readonly string[]): number[] {
  // The first letters decide quickly; most lines have none of them.
  const starts = wanted.map((w) => flat(low(w)).slice(0, 3));
  const out: number[] = [];
  text.split('\n').forEach((line, n) => {
    const plain = flat(low(line));
    if (starts.some((s) => !plain.includes(s))) return;
    const has = wordsIn(line);
    if (wanted.every((w) => has.some((h) => sameWord(h, w)))) out.push(n);
  });
  return out;
}

const SMALL = new Set('aber alle als am an auch auf aus bei beim bin bis das dass dem den der des die dies diese doch du ein eine einem einen einer eines er es etwas für hat haben ich ihr im in ins ist ja kein keine man mein meine mit nach nein nicht noch nur oder ohne sein sich sie sind so über um und uns unter vom von vor vorm war was wenn wer wie wir wird wo zu zum zur dann dort hier jetzt wieder immer alles diesem diesen dieser ihre ihren seine unsere jede jeder jedes mehr sehr the and for with kilo gramm liter stück stk packung pack dose glas flasche'.split(' '));
const fits = (w: string): boolean => w.length >= 3 && /\p{L}{3}/u.test(w) && !SMALL.has(low(w));

export interface Spot {
  word: string;
  line: number;
}

/** The words a note is about: its name, its headings and the entries of its lists. Nothing is written into the note. */
export function keywords(title: string, text: string, headings: readonly { text: string; line: number }[]): Spot[] {
  const out: Spot[] = [];
  const add = (from: string, line: number, short: boolean): void => {
    const all = wordsIn(from);
    // A short entry is written as it comes; in a sentence only the nouns count, and those are written large.
    for (const w of all) if (fits(w) && (short || /^\p{Lu}/u.test(w))) out.push({ word: w, line });
  };
  add(title, 0, false);
  const head = new Map(headings.map((h) => [h.line, h.text]));
  let code = false;
  text.split('\n').forEach((line, n) => {
    if (/^\s*(?:`{3}|~~~)/.test(line)) code = !code;
    if (code) return;
    const h = head.get(n);
    if (h !== undefined) return add(h, n, false);
    const i = listItem(line);
    if (i?.name) add(i.name, n, wordsIn(i.name).filter(fits).length <= 2);
  });
  return out;
}
