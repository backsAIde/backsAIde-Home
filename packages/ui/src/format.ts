import { LANG } from '@backsaide/core';
const DAY = 86_400_000;
const time = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat('de-DE', { weekday: 'long' });
const date = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const count = new Intl.NumberFormat('de-DE');
const collate = new Intl.Collator('de', { numeric: true });

const midnight = (t: number): number => new Date(t).setHours(0, 0, 0, 0);

/** A time as people say it: „vor 5 Minuten“, „gestern, 14:03“, „12.12.2026“. */
export function when(t: number, now = Date.now()): string {
  const min = Math.floor((now - t) / 60_000);
  if (min < 1 && min > -2) return 'gerade eben';
  if (min > 0 && min < 60) return `vor ${min} ${min === 1 ? 'Minute' : 'Minuten'}`;
  const days = Math.round((midnight(now) - midnight(t)) / DAY);
  if (days === 0) return `heute, ${time.format(t)}`;
  if (days === 1) return `gestern, ${time.format(t)}`;
  return date.format(t);
}

/** A time that is still to come. */
export function comes(t: number, now = Date.now()): string {
  const days = Math.round((midnight(t) - midnight(now)) / DAY);
  return `${days === 0 ? 'heute' : days === 1 ? 'morgen' : `am ${weekday.format(t)}`} um ${time.format(t)} Uhr`;
}

export const stamp = (t: number): string => `${date.format(t)}, ${time.format(t)}`;
export const num = (n: number): string => count.format(n);
/** Only German writes the names of things with a capital. */
const small = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
export const many = (n: number, one: string, more: string): string => `${num(n)} ${LANG === 'de' ? (n === 1 ? one : more) : small(n === 1 ? one : more)}`;
/** Puts line breaks around a text where something else stands on the line. Behind a list mark or quote mark it stays. */
export const ownLine = (before: string, after: string, text: string): string =>
  `${/^[\s>]*([-*+]\s|\d+[.)]\s)?\s*(\[.\]\s*)?$/.test(before) ? '' : '\n'}${text}${after.trim() ? '\n' : ''}`;
export const byName = (a: string, b: string): number => collate.compare(a, b);
/** Addresses in the text of a mail. The lengths are limited: a text made for it would otherwise freeze the window. */
export const LINK = /https?:\/\/[^\s<>"„“”]+[^\s<>"„“”.,;:!?)\]}']|(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,10}/g;
export const folderText = (path: string): string => path.split('/').join(' / ');

export function size(b: number): string {
  if (b < 1024) return `${b} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = b;
  let i = -1;
  do {
    v /= 1024;
    i++;
  } while (v >= 1024 && i < units.length - 1);
  return `${v.toLocaleString('de-DE', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

/** Words of a note without the marks around them. */
export const words = (text: string): number => text.match(/[\p{L}\p{N}]+(?:[-'’.,][\p{L}\p{N}]+)*/gu)?.length ?? 0;

const MARKS = /^\s*(?:#{1,6}\s+|>\s*(?:\[![\w-]+\][+-]?\s*)?|(?:[-*+]|\d{1,9}[.)])\s+(?:\[.\]\s+)?)+|\*\*|__|~~|==|`|!?\[\[(?:[^\]|]*\|)?|\]\]|!?\[(?=[^\]]*\]\()|\]\([^)\s]*\)|(?<![\p{L}\p{N}*])\*(?=\S)|(?<=\S)\*(?![\p{L}\p{N}*])/gu;

/** A stretch of a note for a list: without the marks of Markdown, with the places found moved along. */
export function plain(text: string, ranges: readonly (readonly [number, number])[]): { text: string; ranges: [number, number][] } {
  // A mark that holds a hit stays, so nothing found disappears.
  const cuts = [...text.matchAll(MARKS)].map((m): [number, number] => [m.index, m.index + m[0].length]).filter(([a, b]) => !ranges.some(([from, to]) => from < b && to > a));
  const at = (p: number): number => p - cuts.reduce((n, [a, b]) => n + Math.max(0, Math.min(p, b) - a), 0);
  let out = '';
  let done = 0;
  for (const [a, b] of cuts) {
    out += text.slice(done, a);
    done = b;
  }
  return { text: out + text.slice(done), ranges: ranges.map(([a, b]) => [at(a), at(b)]) };
}
