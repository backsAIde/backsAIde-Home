/** One entry of a list: a point, a number or a task. */
export interface Entry {
  /** Everything before the words: indent, mark and box. */
  lead: string;
  /** The words with their formatting. */
  words: string;
  /** The words as a person reads them, fit for the name of a note. */
  name: string;
  /** ' ' for an open task, another sign for a done one, null without a box. */
  box: string | null;
}

const ITEM = /^(\s*(?:[-*+]|\d+[.)])\s+(?:\[(.)\]\s+)?)(\S.*?)\s*$/u;

export function listItem(line: string): Entry | null {
  const m = ITEM.exec(line);
  if (!m) return null;
  const words = m[3] ?? '';
  const name = words
    .replace(/\s*(?:[⏰📅⏳🛫➕✅❌🔁🔺⏫🔼🔽⏬]️?\s*[\d:. -]*)+/gu, ' ')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~=]{1,3}|`|(?<=^|\s)#(?=\S)/g, '')
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { lead: m[1] ?? '', words, name: name.slice(0, 120).replace(/[. ]+$/, ''), box: m[2] ?? null };
}

/** The entry leads to a note; its formatting and what else stands in the line stay. Null when it already leads somewhere. */
export function linkItem(line: string, target: string): string | null {
  const i = listItem(line);
  if (!i || /\[\[|\]\(/.test(i.words)) return null;
  const at = i.words.indexOf(i.name);
  // Words with signs in between are taken as a whole, without the marks around them.
  const [from, to] = at >= 0 && i.name ? [at, at + i.name.length] : [0, i.words.length];
  const shown = i.words.slice(from, to);
  return i.lead + i.words.slice(0, from) + (shown === target ? `[[${target}]]` : `[[${target}|${shown.replaceAll('|', ' ')}]]`) + i.words.slice(to);
}

const indentOf = (line: string): number => (/^\s*/.exec(line)?.[0] ?? '').replaceAll('\t', '    ').length;

/** First line after an entry and everything that belongs below it. */
export function itemEnd(lines: readonly string[], at: number): number {
  const own = indentOf(lines[at] ?? '');
  let end = at + 1;
  while (end < lines.length && (lines[end] ?? '').trim() !== '' && indentOf(lines[end] ?? '') > own) end++;
  return end;
}

/** A remark on a line of its own below the entry, set in so that it belongs to it. */
export function remarkLine(line: string, text: string): string {
  const i = listItem(line);
  const lead = i?.lead.replace(/\[.\]\s+$/, '') ?? '';
  return ' '.repeat(lead.replaceAll('\t', '    ').length) + text.trim().replace(/\s*\n\s*/g, ' ');
}

export interface Lines {
  from: number;
  to: number;
  lines: string[];
}

/** Changes places with the entry before or after it on the same level. Null when there is none. */
export function moveItem(lines: readonly string[], at: number, up: boolean): Lines | null {
  if (!listItem(lines[at] ?? '')) return null;
  const own = indentOf(lines[at] ?? '');
  const end = itemEnd(lines, at);
  if (!up) {
    if (!listItem(lines[end] ?? '') || indentOf(lines[end] ?? '') !== own) return null;
    const next = itemEnd(lines, end);
    return { from: at, to: next, lines: [...lines.slice(end, next), ...lines.slice(at, end)] };
  }
  let before = at - 1;
  while (before >= 0 && (lines[before] ?? '').trim() !== '' && indentOf(lines[before] ?? '') > own) before--;
  if (!listItem(lines[before] ?? '') || indentOf(lines[before] ?? '') !== own) return null;
  return { from: before, to: end, lines: [...lines.slice(at, end), ...lines.slice(before, at)] };
}
