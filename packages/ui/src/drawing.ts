import { getStroke } from 'perfect-freehand';

/** What a drawing is made of. Points lie one after the other: x and y, for a pen with the pressure as third. */
export type Kind = 'alt' | 'stift' | 'fueller' | 'marker' | 'linie' | 'pfeil' | 'rechteck' | 'ellipse' | 'text' | 'bild';
export interface Thing {
  k: Kind;
  /** One of the inks, or a colour of its own as `#rrggbb`. */
  c: string;
  w: number;
  p: number[];
  /** Words of a text, or the path of a picture. */
  t?: string;
  /** The picture itself, so that the drawing can be seen anywhere. */
  href?: string;
}
export type Paper = '' | 'linien' | 'karo';
export interface Drawing {
  paper: Paper;
  things: Thing[];
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The first is ink: dark on a light ground, light on a dark one. */
export const INKS = [
  { id: 'a', name: 'Tinte', css: 'var(--tx)' },
  { id: 'b', name: 'Blau', css: '#4a7fdb' },
  { id: 'c', name: 'Rot', css: '#cf5850' },
  { id: 'd', name: 'Grün', css: '#3b9468' },
  { id: 'e', name: 'Orange', css: '#d08a2e' },
] as const;
const HEX = /^#[0-9a-f]{6}$/;
export const inkOk = (c: string): boolean => HEX.test(c) || INKS.some((i) => i.id === c);
export const cssOf = (c: string): string => INKS.find((i) => i.id === c)?.css ?? c;

const EDGE = 10;
const KINDS: readonly Kind[] = ['stift', 'fueller', 'marker', 'linie', 'pfeil', 'rechteck', 'ellipse', 'text', 'bild'];
export const isPen = (k: Kind): boolean => k === 'stift' || k === 'fueller' || k === 'marker';
/** Numbers in a point: a pen also knows how hard it was pressed. */
const width = (k: Kind): number => (isPen(k) ? 3 : 2);
const round = (n: number): number => Math.round(n * 10) / 10;

export function points(t: Thing): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < t.p.length; i += width(t.k)) out.push([t.p[i] ?? 0, t.p[i + 1] ?? 0]);
  return out;
}

const corners = (t: Thing): [number, number, number, number] => [t.p[0] ?? 0, t.p[1] ?? 0, t.p[2] ?? t.p[0] ?? 0, t.p[3] ?? t.p[1] ?? 0];
const LINE = 1.3;

/** Everything a thing covers, with the width of its line. */
export function boxOf(t: Thing): Box {
  if (t.k === 'text') {
    const lines = (t.t ?? '').split('\n');
    return { x: t.p[0] ?? 0, y: t.p[1] ?? 0, w: Math.max(...lines.map((l) => l.length), 1) * t.w * 0.56, h: lines.length * t.w * LINE };
  }
  const all = points(t);
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const [x, y] = [xs.reduce((a, b) => Math.min(a, b), Infinity), ys.reduce((a, b) => Math.min(a, b), Infinity)];
  const [r, b] = [xs.reduce((a, c) => Math.max(a, c), -Infinity), ys.reduce((a, c) => Math.max(a, c), -Infinity)];
  const more = t.k === 'bild' ? 0 : t.k === 'pfeil' ? Math.max(t.w / 2, head(t.w) * 0.6) : t.w / 2;
  return { x: x - more, y: y - more, w: r - x + 2 * more, h: b - y + 2 * more };
}

export function around(all: readonly Thing[]): Box | null {
  if (all.length === 0) return null;
  const b = all.map(boxOf);
  const x = b.reduce((a, c) => Math.min(a, c.x), Infinity);
  const y = b.reduce((a, c) => Math.min(a, c.y), Infinity);
  return { x, y, w: b.reduce((a, c) => Math.max(a, c.x + c.w), -Infinity) - x, h: b.reduce((a, c) => Math.max(a, c.y + c.h), -Infinity) - y };
}

const head = (w: number): number => 8 + w * 2.6;

/** The outline of a thing. `fill` says whether it is a filled shape or a line. */
export function outline(t: Thing): { d: string; fill: boolean } {
  const [ax, ay, bx, by] = corners(t);
  const n = round;
  switch (t.k) {
    case 'alt': {
      const all = points(t);
      if (all.length === 1) return { d: `M${n(ax)} ${n(ay)}h.01`, fill: false };
      return { d: all.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join(''), fill: false };
    }
    case 'linie':
      return { d: `M${n(ax)} ${n(ay)}L${n(bx)} ${n(by)}`, fill: false };
    case 'pfeil': {
      const a = Math.atan2(by - ay, bx - ax);
      const s = Math.min(head(t.w), Math.hypot(bx - ax, by - ay) || 1);
      const wing = (o: number): string => `${n(bx - s * Math.cos(a + o))} ${n(by - s * Math.sin(a + o))}`;
      return { d: `M${n(ax)} ${n(ay)}L${n(bx)} ${n(by)}M${wing(0.5)}L${n(bx)} ${n(by)}L${wing(-0.5)}`, fill: false };
    }
    case 'rechteck':
      return { d: `M${n(ax)} ${n(ay)}H${n(bx)}V${n(by)}H${n(ax)}Z`, fill: false };
    case 'ellipse': {
      const [rx, ry] = [Math.abs(bx - ax) / 2, Math.abs(by - ay) / 2];
      const [l, m] = [Math.min(ax, bx), (ay + by) / 2];
      return { d: `M${n(l)} ${n(m)}a${n(rx)} ${n(ry)} 0 1 0 ${n(rx * 2)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-rx * 2)} 0Z`, fill: false };
    }
    case 'text':
    case 'bild':
      return { d: '', fill: false };
    default:
      return { d: penOutline(t), fill: true };
  }
}

/** A pen that gets thicker when it is pressed, a fountain pen that does so more, and a marker that stays as it is. */
function penOutline(t: Thing): string {
  const pts: [number, number, number][] = [];
  for (let i = 0; i + 1 < t.p.length; i += 3) pts.push([t.p[i] ?? 0, t.p[i + 1] ?? 0, t.p[i + 2] ?? 0.5]);
  const thinning = { fueller: 0.7, stift: 0.3, marker: 0 }[t.k as 'stift'] ?? 0.3;
  const o = getStroke(pts, { size: t.w * (1 + thinning * 0.3), thinning, smoothing: 0.5, streamline: 0.4, simulatePressure: false, last: true });
  if (o.length < 3) return '';
  const n = round;
  let d = `M${n(o[0]?.[0] ?? 0)} ${n(o[0]?.[1] ?? 0)}Q`;
  o.forEach(([x = 0, y = 0], i) => {
    const [a = 0, b = 0] = o[(i + 1) % o.length] ?? [];
    d += `${n(x)} ${n(y)} ${n((x + a) / 2)} ${n((y + b) / 2)} `;
  });
  return `${d.trimEnd()}Z`;
}

// ---- file

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
const STYLE = `.o{stroke-linecap:round;stroke-linejoin:round}.a{color:#1c1c21}.b{color:#4a7fdb}.c{color:#cf5850}.d{color:#3b9468}.e{color:#d08a2e}.s{fill:none;stroke:currentColor}.f{fill:currentColor}.m{opacity:.4}.p{fill:none;stroke:#8a8a96;stroke-opacity:.35}text{font-family:"Segoe UI",system-ui,sans-serif;fill:currentColor;white-space:pre}@media (prefers-color-scheme:dark){.a{color:#e9e9ee}}`;
export const GRID = 28;

/** Lines or squares behind the drawing, as far as it reaches. */
export function paperPath(paper: Paper, b: Box): string {
  if (!paper) return '';
  let d = '';
  for (let y = Math.ceil(b.y / GRID) * GRID; y <= b.y + b.h; y += GRID) d += `M${round(b.x)} ${y}h${round(b.w)}`;
  if (paper === 'karo') for (let x = Math.ceil(b.x / GRID) * GRID; x <= b.x + b.w; x += GRID) d += `M${x} ${round(b.y)}v${round(b.h)}`;
  return d;
}

/** The drawing as a picture any program shows. The points stand beside each outline, so that it can be changed later. */
export function toSvg(g: Drawing): string {
  const b = around(g.things) ?? { x: 0, y: 0, w: 1, h: 1 };
  const box = { x: b.x - EDGE, y: b.y - EDGE, w: Math.ceil(b.w + 2 * EDGE), h: Math.ceil(b.h + 2 * EDGE) };
  const parts = g.things.map((t) => {
    const own = HEX.test(t.c);
    const cls = (more: string): string => `class="o ${own ? '' : `${t.c} `}${more}"${own ? ` style="color:${t.c}"` : ''}`;
    const data = `data-k="${t.k}" data-w="${round(t.w)}" data-p="${t.p.map((n, i) => (isPen(t.k) && i % 3 === 2 ? Math.round(n * 100) / 100 : round(n))).join(' ')}"`;
    if (t.k === 'text')
      return `<text ${cls('t')} ${data} data-t="${esc(t.t ?? '')}" font-size="${round(t.w)}">${(t.t ?? '').split('\n').map((l, i) => `<tspan x="${round(t.p[0] ?? 0)}" y="${round((t.p[1] ?? 0) + t.w * (1 + i * LINE))}">${esc(l)}</tspan>`).join('')}</text>`;
    if (t.k === 'bild') {
      const [x, y, r, u] = corners(t);
      return `<image ${data} data-t="${esc(t.t ?? '')}" x="${round(Math.min(x, r))}" y="${round(Math.min(y, u))}" width="${round(Math.abs(r - x))}" height="${round(Math.abs(u - y))}" preserveAspectRatio="none" href="${esc(t.href ?? '')}"/>`;
    }
    const { d, fill } = outline(t);
    return `<path ${cls(fill ? (t.k === 'marker' ? 'f m' : 'f') : 's')} ${data}${fill ? '' : ` stroke-width="${round(t.w)}"`} d="${d}"/>`;
  });
  const back = g.paper ? `<path class="p" d="${paperPath(g.paper, box)}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" data-backsaide="1"${g.paper ? ` data-papier="${g.paper}"` : ''} width="${box.w}" height="${box.h}" viewBox="${round(box.x)} ${round(box.y)} ${box.w} ${box.h}"><style>${STYLE}</style>${back}${parts.join('')}</svg>`;
}

const numbers = (s: string | null): number[] => (s?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).filter((n) => Math.abs(n) < 1e6);
const PICTURE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/** Back from the picture. Only numbers, our own kinds and colours, plain words and pictures are taken over. */
export function fromSvg(svg: string): Drawing {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const paper = doc.documentElement.getAttribute('data-papier');
  const things = [...doc.querySelectorAll('path, text, image')].flatMap((e): Thing[] => {
    if (e.getAttribute('class') === 'p') return [];
    const k = KINDS.find((x) => x === e.getAttribute('data-k'));
    const names = (e.getAttribute('class') ?? '').split(' ');
    const own = /color:(#[0-9a-f]{6})/.exec(e.getAttribute('style') ?? '')?.[1];
    const c = own ?? INKS.find((i) => names.includes(i.id))?.id ?? 'a';
    if (!k) {
      // From before there were kinds: a line through its points.
      const p = numbers((e.getAttribute('d') ?? '').replace(/h\.01$/, ''));
      return e.tagName === 'path' && p.length >= 2 && p.length % 2 === 0 ? [{ k: 'alt', c, w: Math.min(40, Math.max(0.5, Number(e.getAttribute('stroke-width')) || 2)), p }] : [];
    }
    const p = numbers(e.getAttribute('data-p'));
    if (p.length < 2 || p.length % width(k) !== 0) return [];
    const t = { k, c, w: Math.min(400, Math.max(0.5, Number(e.getAttribute('data-w')) || 2)), p };
    if (k === 'text') return [{ ...t, t: (e.getAttribute('data-t') ?? '').slice(0, 5000) }];
    if (k !== 'bild') return [t];
    const href = e.getAttribute('href') ?? '';
    return PICTURE.test(href) ? [{ ...t, t: e.getAttribute('data-t') ?? '', href }] : [];
  });
  return { paper: paper === 'linien' || paper === 'karo' ? paper : '', things };
}

// ---- rubbing out and choosing

/** How far a point is from a piece of a line. */
function gap(x: number, y: number, a: readonly [number, number], b: readonly [number, number]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
}

/** The thing as a run of points, for measuring. */
function run(t: Thing): [number, number][] {
  const [ax, ay, bx, by] = corners(t);
  if (t.k === 'rechteck') return [[ax, ay], [bx, ay], [bx, by], [ax, by], [ax, ay]];
  if (t.k === 'ellipse') return Array.from({ length: 33 }, (_, i): [number, number] => [(ax + bx) / 2 + (Math.abs(bx - ax) / 2) * Math.cos((i * Math.PI) / 16), (ay + by) / 2 + (Math.abs(by - ay) / 2) * Math.sin((i * Math.PI) / 16)]);
  return points(t);
}

export function touches(t: Thing, x: number, y: number, near: number): boolean {
  if (t.k === 'text' || t.k === 'bild') {
    const b = boxOf(t);
    return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  }
  const all = run(t);
  const far = near + t.w / 2;
  return all.some((a, i) => gap(x, y, a, all[i + 1] ?? a) <= far);
}

/** What stays of a thing when the rubber passes. Lines of a pen are cut, anything else goes as a whole. */
export function rub(t: Thing, x: number, y: number, r: number): Thing[] {
  if (t.k === 'bild' || !touches(t, x, y, r)) return [t];
  if (!isPen(t.k) && t.k !== 'alt') return [];
  const n = width(t.k);
  const far = r + t.w / 2;
  const out: Thing[] = [];
  let piece: number[] = [];
  const end = (): void => {
    if (piece.length >= 2 * n) out.push({ ...t, p: piece });
    piece = [];
  };
  for (let i = 0; i < t.p.length; i += n) {
    const q = t.p.slice(i, i + n);
    const [ax, ay] = [q[0] ?? 0, q[1] ?? 0];
    if (Math.hypot(ax - x, ay - y) <= far) {
      end();
      continue;
    }
    const before = piece.length >= n ? ([piece[piece.length - n] ?? 0, piece[piece.length - n + 1] ?? 0] as const) : null;
    // The rubber passed between two points that both lie outside of it.
    if (before && gap(x, y, before, [ax, ay]) <= far) end();
    piece.push(...q);
  }
  end();
  return out;
}

export const inside = (t: Thing, b: Box): boolean => {
  const o = boxOf(t);
  return o.x >= b.x && o.y >= b.y && o.x + o.w <= b.x + b.w && o.y + o.h <= b.y + b.h;
};

export const shift = (t: Thing, dx: number, dy: number): Thing => ({ ...t, p: t.p.map((v, i) => (i % width(t.k) === 0 ? v + dx : i % width(t.k) === 1 ? v + dy : v)) });
/** Larger or smaller from a fixed corner. */
export const scale = (t: Thing, x: number, y: number, k: number): Thing => ({ ...t, w: t.k === 'bild' ? t.w : Math.min(400, Math.max(0.5, t.w * k)), p: t.p.map((v, i) => (i % width(t.k) === 0 ? x + (v - x) * k : i % width(t.k) === 1 ? y + (v - y) * k : v)) });

// ---- straight shapes

/** The shape somebody meant with a stroke by hand, or null. */
export function straighten(t: Thing): Thing | null {
  const all = points(t);
  const [a, z] = [all[0], all[all.length - 1]];
  if (!a || !z || all.length < 6) return null;
  let long = 0;
  for (let i = 1; i < all.length; i++) long += Math.hypot((all[i]?.[0] ?? 0) - (all[i - 1]?.[0] ?? 0), (all[i]?.[1] ?? 0) - (all[i - 1]?.[1] ?? 0));
  if (long < 24) return null;
  const apart = Math.hypot(z[0] - a[0], z[1] - a[1]);
  const as = (k: Kind, p: number[]): Thing => ({ k, c: t.c, w: t.w, p });
  if (apart / long > 0.95) return as('linie', [...a, ...z]);
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const [x, y, r, b] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const [w, h] = [r - x, b - y];
  if (apart > 0.25 * Math.hypot(w, h) || Math.min(w, h) < 12) return null;
  const mean = (f: (p: [number, number]) => number): number => all.reduce((s, p) => s + f(p), 0) / all.length;
  const round_ = mean(([px, py]) => Math.abs(Math.hypot((px - (x + r) / 2) / (w / 2), (py - (y + b) / 2) / (h / 2)) - 1));
  const square = mean(([px, py]) => Math.min(px - x, r - px, py - y, b - py) / Math.min(w, h));
  if (Math.min(round_, square * 2) > 0.13) return null;
  return as(round_ < square * 2 ? 'ellipse' : 'rechteck', [x, y, r, b]);
}
