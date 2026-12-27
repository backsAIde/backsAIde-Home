import { parseFrontMatter } from '../../frontmatter.js';

/**
 * Markdown Kanban boards of the Kanban plugin (github.com/mgmeyers/obsidian-kanban): a note with the property
 * `kanban-plugin` whose `## headings` are lanes and whose list items below them are cards; the plugin's settings block
 * (`%% kanban:settings … %%`) stays untouched. Moving a card moves its lines (with indented continuation lines).
 */

export interface BoardCard {
  /** First and last line (0-based, inclusive) of the card in the note. */
  line: number;
  end: number;
  text: string;
  done: boolean;
  /** Its first line as it stands in the note, and whether it has a box to tick. */
  raw: string;
  boxed: boolean;
}

export interface BoardLane {
  title: string;
  line: number;
  cards: BoardCard[];
}

export function isBoard(text: string): boolean {
  // Asked at every key: most notes need no closer look.
  if (!text.includes('kanban-plugin')) return false;
  const fm = parseFrontMatter(text);
  return fm.ok && Object.prototype.hasOwnProperty.call(fm.properties, 'kanban-plugin');
}

export function parseBoard(text: string): BoardLane[] | null {
  if (!isBoard(text)) return null;
  const fm = parseFrontMatter(text);
  const lines = text.split(/\r?\n/);
  const lanes: BoardLane[] = [];
  let lane: BoardLane | null = null;
  let fence = false;
  for (let i = fm.lines; i < lines.length; i++) {
    const l = lines[i] ?? '';
    if (/^%%\s*kanban:settings/.test(l)) break;
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (fence) continue;
    const h = /^##\s+([\s\S]*)$/.exec(l);
    if (h) {
      lane = { title: (h[1] ?? '').trim(), line: i, cards: [] };
      lanes.push(lane);
      continue;
    }
    const c = /^[-*+]\s+(?:\[(.)\]\s+)?([\s\S]*)$/.exec(l);
    if (c && lane) {
      let end = i;
      while (end + 1 < lines.length && /^\s+\S/.test(lines[end + 1] ?? '')) end++;
      lane.cards.push({ line: i, end, text: [c[2] ?? '', ...lines.slice(i + 1, end + 1).map((x) => x.trim())].join('\n'), done: c[1] !== undefined && c[1] !== ' ', raw: l, boxed: c[1] !== undefined });
      i = end;
    }
  }
  return lanes;
}

/** Moves card `from.index` of lane `from.lane` to position `to.index` of lane `to.lane`; null when the board changed. */
export function moveCard(text: string, from: { lane: number; index: number }, to: { lane: number; index: number }): string | null {
  const lanes = parseBoard(text);
  const src = lanes?.[from.lane]?.cards[from.index];
  const dstLane = lanes?.[to.lane];
  if (!lanes || !src || !dstLane) return null;
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const block = lines.slice(src.line, src.end + 1);
  // Where the block goes, in the line numbers before removing it.
  const others = dstLane.cards.filter((c) => c !== src);
  const idx = Math.max(0, Math.min(to.index, others.length));
  let at: number;
  if (idx < others.length) at = (others[idx] as BoardCard).line;
  else if (others.length) at = (others[others.length - 1] as BoardCard).end + 1;
  else {
    at = dstLane.line + 1;
    // Keep one empty line after the heading, as the plugin writes it.
    if ((lines[at] ?? '') === '') at++;
  }
  lines.splice(src.line, block.length);
  if (at > src.line) at -= block.length;
  lines.splice(at, 0, ...block);
  return lines.join(nl);
}

/** Why a card may stand on one line only: a line break in it would end the card. */
const oneLine = (s: string): string => s.replace(/\s*\r?\n\s*/g, ' ').trim();

const cut = (text: string): { nl: string; lines: string[] } => ({ nl: text.includes('\r\n') ? '\r\n' : '\n', lines: text.split(/\r?\n/) });

/** Adds a card at the end of a lane; null when the board changed. */
export function addCard(text: string, lane: number, card: string): string | null {
  const l = parseBoard(text)?.[lane];
  if (!l || !oneLine(card)) return null;
  const { nl, lines } = cut(text);
  const last = l.cards.at(-1);
  if (last) lines.splice(last.end + 1, 0, `- [ ] ${oneLine(card)}`);
  else {
    // One empty line below the heading and one after the card, as the plugin writes it.
    const at = (lines[l.line + 1] ?? '') === '' ? l.line + 2 : l.line + 1;
    lines.splice(at, 0, ...(at === l.line + 1 || at > lines.length ? [''] : []), `- [ ] ${oneLine(card)}`);
    const after = lines.findIndex((x, i) => i > l.line && x === `- [ ] ${oneLine(card)}`) + 1;
    if ((lines[after] ?? '') !== '') lines.splice(after, 0, '');
  }
  return lines.join(nl);
}

/** Adds a lane behind the last one, before the settings of the plugin. */
export function addLane(text: string, title: string): string | null {
  const lanes = parseBoard(text);
  if (!lanes || !oneLine(title)) return null;
  const { nl, lines } = cut(text);
  let at = lines.findIndex((l) => /^%%\s*kanban:settings/.test(l) || /^\*\*\*\s*$/.test(l));
  if (at < 0) at = lines.length;
  while (at > 0 && (lines[at - 1] ?? '').trim() === '') at--;
  let end = at;
  while (end < lines.length && (lines[end] ?? '').trim() === '') end++;
  lines.splice(at, end - at, '', `## ${oneLine(title)}`, '', '');
  return lines.join(nl);
}

/** Gives the first line of a card other words; null takes the card away. Its further lines stay with it. */
export function editCard(text: string, lane: number, index: number, card: string | null): string | null {
  const c = parseBoard(text)?.[lane]?.cards[index];
  if (!c) return null;
  const { nl, lines } = cut(text);
  if (card === null) lines.splice(c.line, c.end - c.line + 1);
  else {
    if (!oneLine(card)) return null;
    lines[c.line] = (/^[-*+]\s+(?:\[.\]\s+)?/.exec(lines[c.line] ?? '')?.[0] ?? '- [ ] ') + oneLine(card);
  }
  return lines.join(nl);
}

/** A new board as the plugin itself would make it. */
export const newBoard = (lanes: readonly string[]): string => `---\n\nkanban-plugin: board\n\n---\n\n${lanes.map((l) => `## ${oneLine(l)}\n\n\n`).join('\n')}`;
