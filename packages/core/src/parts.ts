import { parseFrontMatter, type PropertyValue } from './frontmatter.js';
import { resolveSubpath } from './links.js';
import { bareLines, extractMeta, footnoteSpans, footMarks, proseLines, splitLink, type NoteMeta } from './meta.js';
import { setNoteProperty } from './query/bases/edit.js';

/** Taking a part out of a note, putting two notes together, and finding names that stand without a link. */

/** Links to a place of the same note, `[[#Heading]]`, that now stands in another one, lead there. */
function selfLinks(text: string, here: NoteMeta, there: NoteMeta, name: string): string {
  const bare = bareLines(text);
  return text
    .split('\n')
    .map((line, n) => {
      if (!line.includes('[[#')) return line;
      return line.replace(/\[\[(#[^\]\n[]+)\]\]/g, (all, raw: string, at: number) => {
        const { subpath, display } = splitLink(raw);
        if (bare[n]?.charAt(at) !== '[' || resolveSubpath(here, subpath) || !resolveSubpath(there, subpath)) return all;
        return `[[${name}${raw}${display === null ? `|${subpath.replace(/^#\^?/, '')}` : ''}]]`;
      });
    })
    .join('\n');
}

export interface Part {
  /** Where the part really begins and ends: without the blank lines around it, and never inside the properties. */
  from: number;
  to: number;
  /** The text of the new note. */
  text: string;
}

/** What becomes a note of its own. `self`: how the new note links to the one it comes from. Null when nothing is chosen. */
export function takePart(text: string, from: number, to: number, self: string): Part | null {
  const fm = parseFrontMatter(text);
  let a = Math.max(from, fm.present ? fm.bodyStart : 0);
  let b = Math.min(to, text.length);
  while (a < b && /\s/.test(text.charAt(b - 1))) b--;
  // Blank lines go; the indent of the first line belongs to it.
  for (let i = a; i < b && /\s/.test(text.charAt(i)); i++) if (text.charAt(i) === '\n') a = i + 1;
  if (a >= b || text.slice(a, b).trim() === '') return null;
  let part = text.slice(a, b);
  // Footnotes that are used in it but explained elsewhere go along; the explanation stays in the old note as well.
  const has = new Set(footnoteSpans(bareLines(part)).map((s) => s.id));
  const used = new Set(bareLines(part).flatMap((l) => footMarks(l).map((m) => m.id)));
  const lines = text.split('\n');
  const notes = footnoteSpans(bareLines(text)).filter((s) => used.has(s.id) && !has.has(s.id)).map((s) => lines.slice(s.from, s.to).join('\n').trimEnd());
  if (notes.length > 0) part += `\n\n${notes.join('\n')}`;
  return { from: a, to: b, text: `${selfLinks(part, extractMeta(part), extractMeta(text), self)}\n` };
}

/** The old note with a link in place of the part. */
export function withoutPart(text: string, p: Part, link: string): string {
  const rest = `${text.slice(0, p.from)}[[${link}]]${text.slice(p.to)}`;
  return selfLinks(rest, extractMeta(rest), extractMeta(p.text), link);
}

/** The section a line belongs to: from its heading to the next one of the same or a higher level. */
export function sectionAt(text: string, line: number): { from: number; to: number; title: string } | null {
  const { headings } = extractMeta(text);
  let at = -1;
  headings.forEach((h, i) => {
    if (h.line <= line) at = i;
  });
  const h = headings[at];
  if (!h) return null;
  const end = headings.slice(at + 1).find((x) => x.level <= h.level)?.line;
  const start = (n: number): number => text.split('\n').slice(0, n).reduce((sum, l) => sum + l.length + 1, 0);
  return { from: start(h.line), to: end === undefined ? text.length : start(end), title: h.text };
}

/** Footnotes whose names are taken in the other note get a free number. */
function freshFootnotes(text: string, taken: ReadonlySet<string>): string {
  const lines = text.split('\n');
  const marks = bareLines(text).map(footMarks);
  const all = new Set([...taken, ...marks.flatMap((m) => m.map((x) => x.id))]);
  const name = new Map<string, string>();
  let next = 1;
  for (const m of marks)
    for (const { id } of m) {
      if (!taken.has(id) || name.has(id)) continue;
      while (all.has(String(next))) next++;
      all.add(String(next));
      name.set(id, String(next));
    }
  if (name.size === 0) return text;
  return lines
    .map((l, n) => {
      let out = l;
      for (const { id, at } of [...(marks[n] ?? [])].reverse()) {
        const to = name.get(id);
        if (to !== undefined) out = `${out.slice(0, at + 2)}${to}${out.slice(at + 2 + id.length)}`;
      }
      return out;
    })
    .join('\n');
}

const listed = (v: PropertyValue): PropertyValue[] => (Array.isArray(v) ? v : v === null || v === '' ? [] : typeof v === 'string' ? v.split(/\s*,\s*/) : [v]);

/**
 * Puts one note at the end of another. Properties the other one lacks come along, keywords and aliases are put together;
 * where both say something else, the other one keeps its own. Null when the properties of one cannot be read.
 */
export function joinNotes(into: string, from: string): string | null {
  const a = parseFrontMatter(from);
  const b = parseFrontMatter(into);
  if ((a.present && !a.ok) || (b.present && !b.ok)) return null;
  const taken = new Set(bareLines(into).flatMap((l) => footMarks(l).map((m) => m.id)));
  const body = freshFootnotes(from.slice(a.present ? a.bodyStart : 0), taken).replace(/^(?:[ \t]*\n)+/, '');
  let out = into;
  if (a.present && !b.present) out = `${from.slice(0, a.bodyStart).trimEnd()}\n${into}`;
  else
    for (const [k, v] of Object.entries(a.properties)) {
      const same = Object.entries(b.properties).find(([x]) => x.toLowerCase() === k.toLowerCase());
      let next: PropertyValue = v;
      if (same) {
        if (!/^(?:tags?|alias(?:es)?)$/i.test(k)) continue;
        const have = listed(same[1]);
        const seen = new Set(have.map((x) => String(x).replace(/^#/, '').toLowerCase()));
        const more = listed(v).filter((x) => !seen.has(String(x).replace(/^#/, '').toLowerCase()));
        if (more.length === 0) continue;
        next = [...have, ...more] as PropertyValue;
      }
      out = setNoteProperty(out, same?.[0] ?? k, next) ?? out;
    }
  if (body.trim() === '') return out;
  return `${out}${out === '' || out.endsWith('\n\n') ? '' : out.endsWith('\n') ? '\n' : '\n\n'}${body}`;
}

export interface Mention {
  line: number;
  /** Where in the line it begins. */
  at: number;
  /** As it stands there. */
  word: string;
}

/** Shorter names stand in every text by chance, and a number alone is hardly meant as one. */
export const worthName = (name: string): boolean => name.length > 2 && /\p{L}/u.test(name);
const LETTER = /[\p{L}\p{N}_]/u;
const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** A pattern for some names, or null when none is worth looking for. */
export function namePattern(names: readonly string[]): RegExp | null {
  const all = [...new Set(names.filter(worthName))].sort((a, b) => b.length - a.length);
  return all.length === 0 ? null : new RegExp(`(?<![\\p{L}\\p{N}_])(?:${all.map(escaped).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
}

/** Where the names stand in a text without being a link. */
export function mentionsOf(text: string, names: RegExp, limit = 20): Mention[] {
  names.lastIndex = 0;
  // Most notes do not have the name at all: then nothing more is looked at.
  if (!names.test(text)) return [];
  names.lastIndex = 0;
  const out: Mention[] = [];
  proseLines(text).forEach((l, line) => {
    if (out.length < limit) for (const m of l.matchAll(names)) out.push({ line, at: m.index, word: m[0] });
  });
  return out.slice(0, limit);
}

/** The names of many notes, ready to be looked for in one text. */
export class NameBook {
  private readonly byToken = new Map<string, { name: string; before: number; path: string }[]>();
  constructor(names: Iterable<{ name: string; path: string }>) {
    for (const { name, path } of names) {
      const t = worthName(name) ? /[\p{L}\p{N}]+/u.exec(name) : null;
      if (!t) continue;
      const key = t[0].toLowerCase();
      const list = this.byToken.get(key) ?? [];
      list.push({ name: name.toLowerCase(), before: t.index, path });
      this.byToken.set(key, list);
    }
    for (const l of this.byToken.values()) l.sort((a, b) => b.name.length - a.name.length);
  }

  /** Every note once, at the first place its name stands. */
  find(text: string, skip: ReadonlySet<string>): (Mention & { path: string })[] {
    const out = new Map<string, Mention & { path: string }>();
    proseLines(text).forEach((l, line) => {
      let done = 0;
      for (const m of l.matchAll(/[\p{L}\p{N}]+/gu)) {
        if (m.index < done) continue;
        for (const c of this.byToken.get(m[0].toLowerCase()) ?? []) {
          const at = m.index - c.before;
          const word = at < 0 ? '' : l.slice(at, at + c.name.length);
          if (word.toLowerCase() !== c.name || LETTER.test(l.charAt(at - 1)) || LETTER.test(l.charAt(at + c.name.length))) continue;
          done = at + c.name.length;
          if (!skip.has(c.path) && !out.has(c.path)) out.set(c.path, { path: c.path, line, at, word });
          break;
        }
      }
    });
    return [...out.values()];
  }
}

/** Puts a link around a name. Null when something else stands there by now. */
export function linkMention(text: string, m: Mention, link: string): string | null {
  const lines = text.split('\n');
  const l = lines[m.line];
  if (l === undefined || l.slice(m.at, m.at + m.word.length) !== m.word || proseLines(text)[m.line]?.slice(m.at, m.at + m.word.length) !== m.word) return null;
  // In a table a bar would end the cell.
  const bar = /^\s*\|/.test(l) ? '\\|' : '|';
  lines[m.line] = `${l.slice(0, m.at)}[[${link === m.word ? link : `${link}${bar}${m.word}`}]]${l.slice(m.at + m.word.length)}`;
  return lines.join('\n');
}
