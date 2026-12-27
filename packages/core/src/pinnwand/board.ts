import { extractMeta, type NoteMeta } from '../meta.js';
import { CanvasError } from './format.js';
import { importJsonCanvas } from './jsoncanvas.js';

/**
 * Working on a JSON Canvas (`.canvas`) as it lies in the file: every field stays, also those of other programs, in the
 * order they had. All steps give back a new board; what they do not touch stays the same object.
 */
export interface BoardNode {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  file?: string;
  subpath?: string;
  url?: string;
  label?: string;
}
export type Side = 'top' | 'right' | 'bottom' | 'left';
export interface BoardEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: Side;
  toSide?: Side;
  fromEnd?: string;
  toEnd?: string;
  color?: string;
  label?: string;
}
export interface CanvasBoard {
  nodes: BoardNode[];
  edges: BoardEdge[];
  /** The file as it was read, for everything else in it. */
  rest: Record<string, unknown>;
}
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const num = (v: unknown, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : or);
const SIZE = { width: 260, height: 120 };

/** Reads a `.canvas` file; an empty one is an empty board. Throws `CanvasError` when it is none. */
export function readBoard(text: string): CanvasBoard {
  // The strict reader decides what is a board and keeps to its limits.
  importJsonCanvas(text);
  const raw = (text.trim() === '' ? {} : JSON.parse(text)) as Record<string, unknown>;
  const nodes = ((raw.nodes as BoardNode[] | undefined) ?? []).map((n) => {
    if (typeof n.type !== 'string') throw new CanvasError('card without a type');
    const [x, y, width, height] = [num(n.x, 0), num(n.y, 0), Math.max(1, num(n.width, SIZE.width)), Math.max(1, num(n.height, SIZE.height))];
    return x === n.x && y === n.y && width === n.width && height === n.height ? n : { ...n, x, y, width, height };
  });
  return { nodes, edges: (raw.edges as BoardEdge[] | undefined) ?? [], rest: raw };
}

/** The file in the layout Obsidian writes: one card or line each. */
export function writeBoard(b: CanvasBoard): string {
  const list = (name: string, items: object[]): string => (items.length === 0 ? `\t"${name}":[]` : `\t"${name}":[\n${items.map((x) => `\t\t${JSON.stringify(x)}`).join(',\n')}\n\t]`);
  const keys = Object.keys(b.rest);
  if (!keys.includes('nodes')) keys.push('nodes');
  if (!keys.includes('edges')) keys.push('edges');
  return `{\n${keys.map((k) => (k === 'nodes' || k === 'edges' ? list(k, b[k]) : `\t${JSON.stringify(k)}:${JSON.stringify(b.rest[k])}`)).join(',\n')}\n}`;
}

const inside = (n: Box, g: Box): boolean => n.x >= g.x && n.y >= g.y && n.x + n.width <= g.x + g.width && n.y + n.height <= g.y + g.height;

/** These cards, and what lies in the groups among them. */
export function withContents(b: CanvasBoard, ids: ReadonlySet<string>): Set<string> {
  const out = new Set(ids);
  for (const g of b.nodes) if (g.type === 'group' && ids.has(g.id)) for (const n of b.nodes) if (n !== g && inside(n, g)) out.add(n.id);
  return out;
}

const nodes = (b: CanvasBoard, change: (n: BoardNode) => BoardNode): CanvasBoard => ({ ...b, nodes: b.nodes.map(change) });

export function moveNodes(b: CanvasBoard, ids: ReadonlySet<string>, dx: number, dy: number): CanvasBoard {
  if (dx === 0 && dy === 0) return b;
  const all = withContents(b, ids);
  return nodes(b, (n) => (all.has(n.id) ? { ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) } : n));
}

export const LEAST = { width: 80, height: 40 };
export const resizeNode = (b: CanvasBoard, id: string, width: number, height: number): CanvasBoard =>
  nodes(b, (n) => (n.id === id ? { ...n, width: Math.round(Math.max(LEAST.width, width)), height: Math.round(Math.max(LEAST.height, height)) } : n));

/** Width of the invisible grid cards are lined up with. */
const RASTER = 20;

export interface Snapped {
  dx: number;
  dy: number;
  /** Where cards stand in line, for a line to be shown there. */
  x: number | null;
  y: number | null;
}

/** The nearest edge or middle of another card within reach, else the grid. */
function snap(mine: readonly number[], others: readonly number[], first: number, reach: number): { by: number; line: number | null } {
  let best: { by: number; line: number } | null = null;
  for (const m of mine) for (const o of others) if (Math.abs(o - m) <= reach && (!best || Math.abs(o - m) < Math.abs(best.by))) best = { by: o - m, line: o };
  return best ?? { by: Math.round(first / RASTER) * RASTER - first, line: null };
}

/** The step of moved cards, changed so that they line up with the others or with the grid. */
export function snapMove(b: CanvasBoard, ids: ReadonlySet<string>, dx: number, dy: number, reach: number): Snapped {
  const all = withContents(b, ids);
  const box = bounds(b.nodes.filter((n) => all.has(n.id)));
  if (!box) return { dx, dy, x: null, y: null };
  const others = b.nodes.filter((n) => !all.has(n.id));
  const three = (at: number, size: number): number[] => [at, at + size / 2, at + size];
  const x = snap(three(box.x + dx, box.width), others.flatMap((n) => three(n.x, n.width)), box.x + dx, reach);
  const y = snap(three(box.y + dy, box.height), others.flatMap((n) => three(n.y, n.height)), box.y + dy, reach);
  return { dx: dx + x.by, dy: dy + y.by, x: x.line, y: y.line };
}

/** The new size of a card, so that its right and lower edge line up. */
export function snapSize(b: CanvasBoard, id: string, width: number, height: number, reach: number): { width: number; height: number; x: number | null; y: number | null } {
  const n = b.nodes.find((c) => c.id === id);
  if (!n) return { width, height, x: null, y: null };
  const others = b.nodes.filter((c) => c.id !== id);
  const x = snap([n.x + width], others.flatMap((c) => [c.x, c.x + c.width]), n.x + width, reach);
  const y = snap([n.y + height], others.flatMap((c) => [c.y, c.y + c.height]), n.y + height, reach);
  return { width: width + x.by, height: height + y.by, x: x.line, y: y.line };
}

/** Sets fields of a card; `undefined` takes the field away. */
export const setNode = (b: CanvasBoard, id: string, to: Partial<Record<'text' | 'file' | 'url' | 'label' | 'color', string | undefined>>): CanvasBoard => nodes(b, (n) => (n.id === id ? patch(n, to) : n));
export const setEdge = (b: CanvasBoard, id: string, to: Partial<Record<'label' | 'color', string | undefined>>): CanvasBoard => ({ ...b, edges: b.edges.map((e) => (e.id === id ? patch(e, to) : e)) });

function patch<T extends object>(o: T, to: Record<string, string | undefined>): T {
  const out = { ...o } as Record<string, unknown>;
  for (const [k, v] of Object.entries(to)) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out as T;
}

/** Sixteen signs, as Obsidian makes them. */
export function boardId(): string {
  return [...crypto.getRandomValues(new Uint8Array(8))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** A new card; groups go to the back, everything else to the front. */
export const addNode = (b: CanvasBoard, n: BoardNode): CanvasBoard => ({ ...b, nodes: n.type === 'group' ? [n, ...b.nodes] : [...b.nodes, n] });

export function removeItems(b: CanvasBoard, ids: ReadonlySet<string>): CanvasBoard {
  const left = b.nodes.filter((n) => !ids.has(n.id));
  const here = new Set(left.map((n) => n.id));
  return { ...b, nodes: left, edges: b.edges.filter((e) => !ids.has(e.id) && here.has(e.fromNode) && here.has(e.toNode)) };
}

export const toFront = (b: CanvasBoard, id: string): CanvasBoard => ({ ...b, nodes: [...b.nodes.filter((n) => n.id !== id), ...b.nodes.filter((n) => n.id === id)] });
export const toBack = (b: CanvasBoard, id: string): CanvasBoard => ({ ...b, nodes: [...b.nodes.filter((n) => n.id === id), ...b.nodes.filter((n) => n.id !== id)] });

/** Where on its edge a side has its middle. */
export function sidePoint(n: Box, s: Side): { x: number; y: number } {
  return { x: n.x + (s === 'left' ? 0 : s === 'right' ? n.width : n.width / 2), y: n.y + (s === 'top' ? 0 : s === 'bottom' ? n.height : n.height / 2) };
}

/** The two sides that face each other best. */
export function facing(a: Box, b: Box): [Side, Side] {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  // Seen against the size of the cards: wide ones are left at their long side sooner.
  if (Math.abs(dx) * (a.height + b.height) > Math.abs(dy) * (a.width + b.width)) return dx > 0 ? ['right', 'left'] : ['left', 'right'];
  return dy > 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

/** Connects two cards. The same line a second time changes nothing. */
export function connect(b: CanvasBoard, from: string, to: string, sides?: [Side, Side]): CanvasBoard {
  const [f, t] = [b.nodes.find((n) => n.id === from), b.nodes.find((n) => n.id === to)];
  if (!f || !t || from === to || b.edges.some((e) => e.fromNode === from && e.toNode === to)) return b;
  const [fromSide, toSide] = sides ?? facing(f, t);
  return { ...b, edges: [...b.edges, { id: boardId(), fromNode: from, fromSide, toNode: to, toSide }] };
}

/** Everything these cards cover; null for none. */
export function bounds(list: readonly Box[]): Box | null {
  if (list.length === 0) return null;
  const x = Math.min(...list.map((n) => n.x));
  const y = Math.min(...list.map((n) => n.y));
  return { x, y, width: Math.max(...list.map((n) => n.x + n.width)) - x, height: Math.max(...list.map((n) => n.y + n.height)) - y };
}

/** What stands on a board, for the search and the overview. */
export function boardText(text: string): string {
  try {
    const b = readBoard(text);
    return [...b.nodes.map((n) => [n.label, n.text, n.type === 'file' ? n.file : undefined, n.type === 'link' ? n.url : undefined].filter((x) => typeof x === 'string').join(' ')), ...b.edges.map((e) => (typeof e.label === 'string' ? e.label : ''))].filter((x) => x.trim()).join('\n\n');
  } catch {
    return '';
  }
}

/**
 * Lets the cards of a board follow files that moved. `moved`: old path to new path. Links inside the texts of cards are
 * left to `links`, which does it for a note. Null: nothing changed.
 */
export function moveOnBoard(text: string, moved: ReadonlyMap<string, string>, links: (text: string, meta: NoteMeta) => string): string | null {
  let b: CanvasBoard;
  try {
    b = readBoard(text);
  } catch {
    return null;
  }
  let changed = false;
  const next = nodes(b, (n) => {
    const file = n.type === 'file' && typeof n.file === 'string' ? moved.get(n.file) : undefined;
    const words = n.type === 'text' && typeof n.text === 'string' ? links(n.text, extractMeta(n.text)) : undefined;
    if (file === undefined && (words === undefined || words === n.text)) return n;
    changed = true;
    return { ...n, ...(file === undefined ? {} : { file }), ...(words === undefined ? {} : { text: words }) };
  });
  return changed ? writeBoard(next) : null;
}

/** The free place nearest to where a new card is wanted; groups do not stand in the way. */
export function freePlace(b: CanvasBoard, want: Box, gap = 20): { x: number; y: number } {
  const cards = b.nodes.filter((n) => n.type !== 'group');
  const free = (x: number, y: number): boolean => !cards.some((n) => x < n.x + n.width + gap && x + want.width + gap > n.x && y < n.y + n.height + gap && y + want.height + gap > n.y);
  const step = 40;
  for (let r = 0; r <= 60; r++)
    for (const [i, j] of r === 0 ? [[0, 0]] : ring(r)) {
      const [x, y] = [want.x + (i ?? 0) * step, want.y + (j ?? 0) * step];
      if (free(x, y)) return { x, y };
    }
  // A very full board: below everything.
  const all = bounds(cards);
  return { x: want.x, y: all ? all.y + all.height + gap : want.y };
}
/** The places at this distance, right and below first. */
function ring(r: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r) out.push([i, j]);
  return out.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || b[0] - a[0] || b[1] - a[1]);
}

export const EMPTY_BOARD = '{\n\t"nodes":[],\n\t"edges":[]\n}';
