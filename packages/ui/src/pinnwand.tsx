import {
  addNode, boardId, bounds, connect, embedKindOf, facing, freePlace, isJsonCanvasPath, moveNodes, readBoard, removeItems, resizeNode, setEdge, setNode, sidePoint, snapMove, snapSize, titleOf, toBack, toFront, writeBoard,
  type BoardEdge, type BoardNode, type CanvasBoard, type Side,
} from '@backsaide/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { actions } from './actions.js';
import { call, desk, fileUrl } from './bridge.js';
import { folderText, many } from './format.js';
import { Icon } from './icons.js';
import { Menu, type Item } from './parts.js';
import { Embed, Reading, type ReadActions } from './read.js';
import type { Session } from './session.js';
import { store, useAsk } from './store.js';

interface View {
  x: number;
  y: number;
  k: number;
}
type Gesture =
  | { t: 'pan'; x: number; y: number; view: View; moved: boolean }
  | { t: 'move'; x: number; y: number; ids: Set<string>; moved: boolean; id: string; add: boolean }
  | { t: 'size'; x: number; y: number; id: string; w: number; h: number; moved: boolean }
  | { t: 'link'; x: number; y: number; id: string; side: Side; moved: boolean }
  | { t: 'mark'; x: number; y: number; moved: boolean };

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
const COLOURS = [['1', 'Rot'], ['2', 'Orange'], ['3', 'Gelb'], ['4', 'Grün'], ['5', 'Türkis'], ['6', 'Lila']] as const;
/** So far the mouse may move and it is still a click. */
const CLICK = 4;
const CARD = { width: 260, height: 120 };
const FILE = { width: 340, height: 260 };
/** So near an edge of another card draws, on the screen. */
const REACH = 7;
const ZOOM = { least: 0.1, most: 4 };
/** Where each board was left, for as long as the window is open. */
const views = new Map<string, View>();
/** `at`: the text the steps lead to. When another one stands there, it came from outside, and going back would undo that. */
const pasts = new WeakMap<Session, { undo: string[]; redo: string[]; at: string }>();

const colourOf = (c: string | undefined): { cls: string; style: Record<string, string> } =>
  c && /^[1-6]$/.test(c) ? { cls: ` pc${c}`, style: {} } : c && /^#[\da-f]{3,8}$/i.test(c) ? { cls: ' pcx', style: { '--pc': c } } : { cls: '', style: {} };
const nameOf = (n: BoardNode): string => {
  const s = n.type === 'group' ? (n.label ?? 'Gruppe') : n.type === 'file' ? titleOf(n.file ?? '') : n.type === 'link' ? (n.url ?? '') : (n.text ?? '').split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '') ?? '';
  return s.trim().slice(0, 50) || 'Leere Karte';
};

/** The way of a line between two points that leave their cards at these sides, and the tip at its end. */
function wayOf(a: { x: number; y: number }, sa: Side, b: { x: number; y: number }, sb: Side): { d: string; mid: { x: number; y: number } } {
  const far = Math.max(30, Math.min(160, Math.hypot(b.x - a.x, b.y - a.y) / 2));
  const out = (p: { x: number; y: number }, s: Side): { x: number; y: number } => ({ x: p.x + (s === 'left' ? -far : s === 'right' ? far : 0), y: p.y + (s === 'top' ? -far : s === 'bottom' ? far : 0) });
  const [p, q] = [out(a, sa), out(b, sb)];
  return { d: `M${a.x} ${a.y}C${p.x} ${p.y} ${q.x} ${q.y} ${b.x} ${b.y}`, mid: { x: (a.x + 3 * p.x + 3 * q.x + b.x) / 8, y: (a.y + 3 * p.y + 3 * q.y + b.y) / 8 } };
}
const TIP: Record<Side, string> = { top: '0,0 -5,-10 5,-10', bottom: '0,0 -5,10 5,10', left: '0,0 -10,-5 -10,5', right: '0,0 10,-5 10,5' };

function Line({ e, b, on, label }: { e: BoardEdge; b: CanvasBoard; on: boolean; label: () => void }) {
  const [f, t] = [b.nodes.find((n) => n.id === e.fromNode), b.nodes.find((n) => n.id === e.toNode)];
  if (!f || !t) return null;
  const free = facing(f, t);
  const sf = e.fromSide && SIDES.includes(e.fromSide) ? e.fromSide : free[0];
  const st = e.toSide && SIDES.includes(e.toSide) ? e.toSide : free[1];
  const [p, q] = [sidePoint(f, sf), sidePoint(t, st)];
  const { d, mid } = wayOf(p, sf, q, st);
  const c = colourOf(e.color);
  return (
    <g class={`pwe${on ? ' on' : ''}${c.cls}`} style={c.style} data-edge={e.id} onDblClick={(x) => (x.stopPropagation(), label())}>
      <path class="hit" d={d} />
      <path d={d} />
      {e.toEnd !== 'none' && <polygon points={TIP[st]} transform={`translate(${q.x} ${q.y})`} />}
      {e.fromEnd === 'arrow' && <polygon points={TIP[sf]} transform={`translate(${p.x} ${p.y})`} />}
      {e.label && <text x={mid.x} y={mid.y}>{e.label}</text>}
    </g>
  );
}

/** A note on a board: its text, read when it comes into sight. */
function NoteCard({ path }: { path: string }) {
  // Its links and pictures are meant from where the note lies, not from the board.
  const on = useMemo(() => actions(path), [path]);
  const n = useAsk(() => call('read', path).catch(() => null), [path, store.rev]);
  if (!n) return null;
  if (isJsonCanvasPath(path)) return <p class="muted">Pinnwand</p>;
  return <Reading text={n.text.replace(/^---\n[\s\S]*?\n---(?:\n|$)/, '').slice(0, 6000)} on={on} />;
}

function Content({ n, on, version }: { n: BoardNode; on: ReadActions; version: number }) {
  const [lost, setLost] = useState(false);
  useEffect(() => setLost(false), [n.file, version]);
  if (n.type === 'text') return n.text?.trim() ? <Reading text={n.text} on={on} /> : <p class="muted">Leere Karte</p>;
  if (n.type === 'link') return <button type="button" class="filechip" title="Im Browser öffnen" onClick={() => on.web(n.url ?? '')}><Icon n="link" small />{n.url}</button>;
  if (n.type !== 'file' || !n.file) return <p class="muted">Diese Karte kennt backsAIde Home nicht. Sie bleibt, wie sie ist.</p>;
  if (lost) return <p class="lost"><Icon n="clip" small />{n.file} fehlt</p>;
  if (embedKindOf(n.file) === 'image') return <img src={`${fileUrl(n.file)}?v=${version}`} alt={titleOf(n.file)} draggable={false} onError={() => setLost(true)} />;
  if (embedKindOf(n.file) === 'note' || isJsonCanvasPath(n.file)) return <NoteCard path={n.file} />;
  return <Embed target={n.file} alt="" on={on} />;
}

/** A `.canvas` file: cards on an endless ground, moved with the mouse, a finger or the keys. */
export function Pinnwand({ s }: { s: Session }) {
  const parsed = useMemo(() => {
    try {
      return readBoard(s.text);
    } catch {
      return null;
    }
  }, [s.text]);
  const box = useRef<HTMLDivElement>(null);
  const [live, draft] = useState<CanvasBoard | null>(null);
  // What is done, not what came of it: letting go does it to the board as it is then.
  const moving = useRef<((b: CanvasBoard) => CanvasBoard) | null>(null);
  const setLive = (step: ((b: CanvasBoard) => CanvasBoard) | null): void => {
    moving.current = step;
    draft(step && parsed ? step(parsed) : null);
  };
  const [sel, select] = useState<ReadonlySet<string>>(new Set());
  const [edit, setEdit] = useState<string | null>(null);
  const [view, setView] = useState<View>(views.get(s.path) ?? { x: 0, y: 0, k: 1 });
  const [wire, setWire] = useState<{ x: number; y: number } | null>(null);
  const [mark, setMark] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [version, setVersion] = useState(0);
  /** Where a card stands in line with another one while it is moved. */
  const [inLine, setInLine] = useState<{ x: number | null; y: number | null } | null>(null);
  const g = useRef<Gesture | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const on = useMemo(() => actions(s.path), [s.path]);
  const past = pasts.get(s) ?? { undo: [], redo: [], at: s.text };
  pasts.set(s, past);
  if (past.at !== s.text) Object.assign(past, { undo: [], redo: [], at: s.text });
  const b = live ?? parsed;
  // What the handlers of the window need is always the newest.
  const latest = useRef({ b: parsed, view, sel });
  latest.current = { b: parsed, view, sel };

  const show = (v: View): void => {
    views.set(s.path, v);
    setView(v);
  };
  const change = (next: CanvasBoard): void => {
    if (!parsed || next === parsed) return;
    past.undo = [...past.undo.slice(-99), s.text];
    past.redo = [];
    past.at = writeBoard(next);
    s.type(past.at);
  };
  const step = (from: 'undo' | 'redo'): void => {
    const text = past[from].pop();
    if (text === undefined) return;
    past[from === 'undo' ? 'redo' : 'undo'].push(s.text);
    setEdit(null);
    past.at = text;
    s.type(text);
  };
  const size = (): { w: number; h: number } => ({ w: box.current?.clientWidth ?? 800, h: box.current?.clientHeight ?? 600 });
  /** From the window to the board. */
  const spot = (x: number, y: number): { x: number; y: number } => {
    const r = box.current?.getBoundingClientRect();
    const v = latest.current.view;
    return { x: (x - (r?.left ?? 0) - v.x) / v.k, y: (y - (r?.top ?? 0) - v.y) / v.k };
  };
  const fit = (): void => {
    const all = bounds(latest.current.b?.nodes ?? []);
    const { w, h } = size();
    if (!all) return show({ x: w / 2, y: h / 2, k: 1 });
    const k = Math.max(ZOOM.least, Math.min(1, (w - 80) / all.width, (h - 120) / all.height));
    show({ k, x: w / 2 - (all.x + all.width / 2) * k, y: (h - 40) / 2 - (all.y + all.height / 2) * k });
  };
  const zoom = (to: number, cx?: number, cy?: number): void => {
    const v = latest.current.view;
    const { w, h } = size();
    const [x, y] = [cx ?? w / 2, cy ?? h / 2];
    const k = Math.max(ZOOM.least, Math.min(ZOOM.most, to));
    show({ k, x: x - ((x - v.x) * k) / v.k, y: y - ((y - v.y) * k) / v.k });
  };
  /** The free place nearest to the middle of what is seen. */
  const middle = (w: number, h: number): { x: number; y: number } => {
    const r = size();
    const v = latest.current.view;
    const want = { x: Math.round((r.w / 2 - v.x) / v.k - w / 2), y: Math.round((r.h / 2 - v.y) / v.k - h / 2), width: w, height: h };
    return latest.current.b ? freePlace(latest.current.b, want) : want;
  };
  const card = (at?: { x: number; y: number }, text = ''): void => {
    if (!parsed) return;
    const p = at ? { x: Math.round(at.x - CARD.width / 2), y: Math.round(at.y - CARD.height / 2) } : middle(CARD.width, CARD.height);
    const n: BoardNode = { id: boardId(), type: 'text', text, ...p, ...CARD };
    change(addNode(parsed, n));
    select(new Set([n.id]));
    if (!text) setEdit(n.id);
  };
  const addFiles = async (paths: string[], at?: { x: number; y: number }): Promise<void> => {
    const dims: { file: string; width: number; height: number }[] = [];
    for (const file of paths) {
      let dim = { ...FILE };
      if (embedKindOf(file) === 'image') {
        const i = new Image();
        i.src = fileUrl(file);
        await i.decode().then(() => (dim = shape(i.naturalWidth, i.naturalHeight)), () => undefined);
      }
      dims.push({ file, ...dim });
    }
    const now = latest.current.b;
    if (!now || dims.length === 0) return;
    // Each looks for its place beside those that came before it.
    const start = at ?? middle(dims[0]?.width ?? 0, dims[0]?.height ?? 0);
    const made: string[] = [];
    let next = now;
    for (const { file, width, height } of dims) {
      const id = boardId();
      next = addNode(next, { id, type: 'file', file, ...freePlace(next, { x: Math.round(start.x), y: Math.round(start.y), width, height }), width, height });
      made.push(id);
    }
    change(next);
    select(new Set(made));
  };
  const keepFiles = async (files: File[], at?: { x: number; y: number }): Promise<void> => {
    const paths: string[] = [];
    for (const f of files) paths.push(await call('attach', s.path, f.name || 'Bild.png', new Uint8Array(await f.arrayBuffer())));
    await addFiles(paths, at);
  };
  const addNote = async (): Promise<void> => {
    const l = store.listing ?? (await call('list'));
    const to = await store.pick({ title: 'Notiz auf die Pinnwand', hint: 'Notiz suchen', items: l.notes.filter((n) => n.path !== s.path).map((n) => ({ id: n.path, name: n.folder ? `${n.title}  (${folderText(n.folder)})` : n.title })) });
    if (to) await addFiles([to]);
  };
  const group = async (): Promise<void> => {
    if (!parsed) return;
    const label = await store.ask({ title: 'Neue Gruppe', text: sel.size > 0 ? 'Sie kommt um die ausgewählten Karten.' : 'Eine Fläche mit Namen. Was darauf liegt, wandert beim Schieben mit.', label: 'Name', ok: 'Anlegen' });
    if (label === null) return;
    const around = bounds(parsed.nodes.filter((n) => sel.has(n.id)));
    const place = around ? { x: around.x - 24, y: around.y - 24, width: around.width + 48, height: around.height + 48 } : { ...middle(520, 360), width: 520, height: 360 };
    const n: BoardNode = { id: boardId(), type: 'group', ...place, ...(label.trim() ? { label: label.trim() } : {}) };
    change(addNode(parsed, n));
    select(new Set([n.id]));
  };
  const draw = (n?: BoardNode): void =>
    store.show({
      t: 'draw',
      wish: {
        note: s.path,
        path: n?.file ?? null,
        done: (path) => {
          setVersion((v) => v + 1);
          if (!n) store.run(() => addFiles([path]));
        },
      },
    });
  const begin = (n: BoardNode): void => {
    if (n.type === 'text') return setEdit(n.id);
    if (n.type === 'file' && n.file) {
      const { file } = n;
      if (/\.svg$/i.test(file)) return store.run(async () => ((await call('drawingOf', file)) === null ? desk('openFile', file) : draw(n)));
      return store.run(() => (embedKindOf(file) === 'note' || isJsonCanvasPath(file) ? store.open(file) : desk('openFile', file)));
    }
    store.run(async () => {
      if (n.type === 'group') {
        const label = await store.ask({ title: 'Gruppe umbenennen', label: 'Name', value: n.label ?? '', ok: 'Ändern' });
        if (label !== null && parsed) change(setNode(parsed, n.id, { label: label.trim() || undefined }));
      } else if (n.type === 'link') on.web(n.url ?? '');
    });
  };
  const labelAsk = (e: BoardEdge): void =>
    store.run(async () => {
      const label = await store.ask({ title: 'Verbindung beschriften', label: 'Text', value: e.label ?? '', ok: 'Ändern' });
      if (label !== null && parsed) change(setEdge(parsed, e.id, { label: label.trim() || undefined }));
    });
  const linkAsk = async (from: BoardNode): Promise<void> => {
    if (!parsed) return;
    const to = await store.pick({ title: `„${nameOf(from)}“ verbinden mit`, hint: 'Karte suchen', items: parsed.nodes.filter((n) => n.id !== from.id).map((n) => ({ id: n.id, name: nameOf(n) })) });
    if (to) change(connect(parsed, from.id, to));
  };
  const remove = (): void => {
    if (!parsed || sel.size === 0) return;
    change(removeItems(parsed, sel));
    const n = sel.size;
    select(new Set());
    store.say(`${n === 1 ? 'Entfernt.' : `${n} entfernt.`} „Rückgängig“ in der Leiste holt es zurück.`);
  };

  // The first look shows all of it.
  useLayoutEffect(() => {
    if (!views.has(s.path)) fit();
    box.current?.focus({ preventScroll: true });
    const nothing = (): void => undefined;
    // What is spoken or attached while a board is open becomes a card.
    const handle = { insert: (t: string) => inserts.current(t), wrap: nothing, prefix: nothing, find: nothing, itemAt: () => null, goto: nothing, jump: nothing, focus: () => box.current?.focus({ preventScroll: true }) };
    store.editor = handle;
    const el = box.current;
    const wheel = (e: WheelEvent): void => {
      const r = el?.getBoundingClientRect();
      // A long card is scrolled by itself while it is chosen.
      const inner = e.target instanceof Element ? e.target.closest('.pwn.on .pwc') : null;
      if (inner && !e.ctrlKey && inner.scrollHeight > inner.clientHeight) return;
      e.preventDefault();
      zoom(latest.current.view.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.006 : 0.0015)), e.clientX - (r?.left ?? 0), e.clientY - (r?.top ?? 0));
    };
    el?.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el?.removeEventListener('wheel', wheel);
      if (store.editor === handle) store.editor = null;
    };
  }, [s]);
  const inserts = useRef<(t: string) => void>(() => undefined);
  inserts.current = (t) => card(undefined, t.trim());

  if (!parsed || !b)
    return <div class="bar" role="alert"><Icon n="warn" /><span><b>Diese Pinnwand lässt sich nicht lesen.</b> Die Datei bleibt, wie sie ist. Unter „Weitere Funktionen“, „Verlauf der Notiz“ liegen frühere Stände.</span></div>;

  const down = (e: PointerEvent): void => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || t.closest('.pwt, .pws, textarea, input, .menu, iframe, audio, video')) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size === 2) {
      g.current = null;
      setLive(null);
      return;
    }
    if (e.button !== 0 && e.button !== 1) return;
    const at = { x: e.clientX, y: e.clientY, moved: false };
    const node = b.nodes.find((n) => n.id === t.closest<HTMLElement>('[data-node]')?.dataset.node);
    const edge = t.closest<SVGElement>('[data-edge]')?.dataset.edge;
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (e.button === 1) g.current = { t: 'pan', view, ...at };
    else if (node && t.closest('[data-side]')) g.current = { t: 'link', id: node.id, side: t.closest<HTMLElement>('[data-side]')?.dataset.side as Side, ...at };
    else if (node && t.closest('[data-size]')) g.current = { t: 'size', id: node.id, w: node.width, h: node.height, ...at };
    else if (node) g.current = { t: 'move', id: node.id, add, ids: new Set(sel.has(node.id) ? sel : add ? [...sel, node.id] : [node.id]), ...at };
    else if (edge) select(new Set(add ? [...sel, edge] : [edge]));
    else g.current = add ? { t: 'mark', ...at } : { t: 'pan', view, ...at };
    if (edit !== null && node?.id !== edit) setEdit(null);
  };
  const move = (e: PointerEvent): void => {
    const f = fingers.current.get(e.pointerId);
    if (f && fingers.current.size === 2) {
      const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
      const r = box.current?.getBoundingClientRect();
      if (other && r) {
        const was = Math.hypot(f.x - other.x, f.y - other.y) || 1;
        const is = Math.hypot(e.clientX - other.x, e.clientY - other.y) || 1;
        const v = latest.current.view;
        const k = Math.max(ZOOM.least, Math.min(ZOOM.most, (v.k * is) / was));
        const [ax, ay] = [(f.x + other.x) / 2 - r.left, (f.y + other.y) / 2 - r.top];
        const [cx, cy] = [(e.clientX + other.x) / 2 - r.left, (e.clientY + other.y) / 2 - r.top];
        const next = { k, x: cx - ((ax - v.x) * k) / v.k, y: cy - ((ay - v.y) * k) / v.k };
        latest.current.view = next;
        show(next);
      }
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    const a = g.current;
    if (!a) return;
    const [dx, dy] = [e.clientX - a.x, e.clientY - a.y];
    if (!a.moved) {
      if (Math.hypot(dx, dy) < CLICK) return;
      a.moved = true;
      // Only now, or clicks on links inside a card would not arrive there.
      box.current?.setPointerCapture(e.pointerId);
      if (a.t === 'move') select(a.ids);
    }
    if (a.t === 'pan') show({ ...a.view, x: a.view.x + dx, y: a.view.y + dy });
    // With Alt a card goes exactly where the hand leads it.
    else if (a.t === 'move') {
      const to = store.has('snap') && !e.altKey ? snapMove(parsed, a.ids, dx / view.k, dy / view.k, REACH / view.k) : { dx: dx / view.k, dy: dy / view.k, x: null, y: null };
      setInLine(to);
      setLive((x) => moveNodes(x, a.ids, to.dx, to.dy));
    } else if (a.t === 'size') {
      const to = store.has('snap') && !e.altKey ? snapSize(parsed, a.id, a.w + dx / view.k, a.h + dy / view.k, REACH / view.k) : { width: a.w + dx / view.k, height: a.h + dy / view.k, x: null, y: null };
      setInLine(to);
      setLive((x) => resizeNode(x, a.id, to.width, to.height));
    }
    else if (a.t === 'link') setWire(spot(e.clientX, e.clientY));
    else {
      const [p, q] = [spot(a.x, a.y), spot(e.clientX, e.clientY)];
      const m = { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x), h: Math.abs(p.y - q.y) };
      setMark(m);
      select(new Set(parsed.nodes.filter((n) => n.x < m.x + m.w && n.x + n.width > m.x && n.y < m.y + m.h && n.y + n.height > m.y && !(n.type === 'group' && (n.x < m.x || n.y < m.y))).map((n) => n.id)));
    }
  };
  const up = (e: PointerEvent): void => {
    fingers.current.delete(e.pointerId);
    const a = g.current;
    const moved = moving.current;
    g.current = null;
    setLive(null);
    setWire(null);
    setMark(null);
    setInLine(null);
    if (!a || e.type === 'pointercancel') return;
    if (!a.moved) {
      if (a.t === 'move') select(a.add ? new Set(sel.has(a.id) ? [...sel].filter((x) => x !== a.id) : a.ids) : new Set([a.id]));
      else if (a.t === 'pan' && e.button === 0) select(new Set());
      return;
    }
    if (moved) change(moved(parsed));
    if (a.t !== 'link') return;
    const over = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest<HTMLElement>('[data-node]')?.dataset.node).find((id) => id && id !== a.id && parsed.nodes.find((n) => n.id === id)?.type !== 'group');
    if (over) return change(connect(parsed, a.id, over));
    // Into the open: a new card at the end of the line.
    const p = spot(e.clientX, e.clientY);
    const n: BoardNode = { id: boardId(), type: 'text', text: '', x: Math.round(p.x - (a.side === 'left' ? CARD.width : a.side === 'right' ? 0 : CARD.width / 2)), y: Math.round(p.y - (a.side === 'top' ? CARD.height : a.side === 'bottom' ? 0 : CARD.height / 2)), ...CARD };
    change(connect(addNode(parsed, n), a.id, n.id));
    select(new Set([n.id]));
    setEdit(n.id);
  };
  const key = (e: KeyboardEvent): void => {
    if (e.target instanceof Element && e.target.closest('textarea, input, .menu')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const far = e.shiftKey ? 50 : 10;
    const way = { ArrowLeft: [-far, 0], ArrowRight: [far, 0], ArrowUp: [0, -far], ArrowDown: [0, far] }[e.key];
    const one = sel.size === 1 ? parsed.nodes.find((n) => sel.has(n.id)) : undefined;
    if (way && !e.altKey) {
      const [dx = 0, dy = 0] = way;
      if (sel.size > 0) change(moveNodes(parsed, sel, dx, dy));
      else show({ ...view, x: view.x - dx * 4, y: view.y - dy * 4 });
    } else if (e.key === 'Delete' || e.key === 'Backspace') remove();
    else if (e.key === 'Enter' && one && e.target === box.current) begin(one);
    else if (e.key === 'Escape' && sel.size > 0) select(new Set());
    else if (ctrl && e.key.toLowerCase() === 'z') step(e.shiftKey ? 'redo' : 'undo');
    else if (ctrl && e.key.toLowerCase() === 'y') step('redo');
    else if (ctrl && e.key.toLowerCase() === 'a') select(new Set(parsed.nodes.map((n) => n.id)));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const paste = (e: ClipboardEvent): void => {
    if (e.target instanceof Element && e.target.closest('textarea, input')) return;
    const files = [...(e.clipboardData?.files ?? [])];
    const text = e.clipboardData?.getData('text/plain').trim() ?? '';
    e.preventDefault();
    if (text) card(undefined, text.slice(0, 100_000));
    else if (files.length > 0) store.run(() => keepFiles(files));
  };

  // Far more cards than fit on the screen: what lies outside is not drawn.
  const r = size();
  const near = (n: BoardNode): boolean => (n.x + n.width) * view.k + view.x > -300 && n.x * view.k + view.x < r.w + 300 && (n.y + n.height) * view.k + view.y > -300 && n.y * view.k + view.y < r.h + 300;
  const chosen = parsed.nodes.filter((n) => sel.has(n.id));
  const one = sel.size === 1 ? chosen[0] : undefined;
  const line = sel.size === 1 ? parsed.edges.find((x) => sel.has(x.id)) : undefined;
  const colour = (c: string | undefined): void => change([...sel].reduce((x, id) => setEdge(setNode(x, id, { color: c }), id, { color: c }), parsed));
  const colours: Item[] = [...COLOURS.map(([id, name]): Item => ({ name, on: (one ?? line)?.color === id, run: () => colour(id) })), { name: 'Keine Farbe', on: !(one ?? line)?.color, run: () => colour(undefined) }];
  const wired = g.current?.t === 'link' ? g.current : null;
  const source = wired && b.nodes.find((n) => n.id === wired.id);
  // Not a component of its own: it would be a new one with every step, and what is written in it would be gone.
  const node = (n: BoardNode): preact.JSX.Element => {
    const c = colourOf(n.color);
    const mine = sel.has(n.id);
    const only = mine && sel.size === 1;
    return (
      <div
        key={n.id}
        class={`pwn${n.type === 'group' ? ' grp' : ''}${n.type === 'file' && embedKindOf(n.file ?? '') === 'image' ? ' pic' : ''}${mine ? ' on' : ''}${c.cls}`}
        style={{ left: `${n.x}px`, top: `${n.y}px`, width: `${n.width}px`, height: `${n.height}px`, ...c.style }}
        data-node={n.id} role="group" aria-label={nameOf(n)} onDblClick={(e) => { if (e.target instanceof Element && e.target.closest('a, button, textarea')) return; e.stopPropagation(); begin(n); }}
      >
        {n.type === 'group' ? <b class="pwq">{n.label}</b> : n.type === 'file' && embedKindOf(n.file ?? '') !== 'image' && <b class="pwq">{titleOf(n.file ?? '')}</b>}
        {n.type !== 'group' && (
          <div class="pwc">
            {edit === n.id && n.type === 'text' ? <Write text={n.text ?? ''} done={(text) => { setEdit(null); if (text !== null && text !== (n.text ?? '')) change(setNode(latest.current.b ?? parsed as CanvasBoard, n.id, { text })); box.current?.focus({ preventScroll: true }); }} /> : <Content n={n} on={on} version={version} />}
          </div>
        )}
        {only && edit !== n.id && (
          <>
            {SIDES.map((x) => <i class={`pwd ${x}`} data-side={x} title="Ziehen verbindet" />)}
            <i class="pwz" data-size title="Größe ändern" />
          </>
        )}
      </div>
    );
  };

  return (
    <div
      ref={box} class="pwb" tabIndex={0} role="application" aria-label={`Pinnwand mit ${many(parsed.nodes.length, 'Karte', 'Karten')}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} onPaste={paste}
      onDblClick={(e) => { if (e.target === box.current || (e.target instanceof Element && e.target.matches('.pwg, .pwl'))) card(spot(e.clientX, e.clientY)); }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const files = [...(e.dataTransfer?.files ?? [])]; const at = spot(e.clientX, e.clientY); if (files.length > 0) store.run(() => keepFiles(files, at)); }}
    >
      <div class="pwg" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
        {b.nodes.filter((n) => n.type === 'group' && near(n)).map(node)}
        <svg class="pwl" width="1" height="1" aria-hidden="true">
          {b.edges.map((x) => <Line key={x.id} e={x} b={b} on={sel.has(x.id)} label={() => labelAsk(x)} />)}
          {wire && wired && source && <path class="wire" d={wayOf(sidePoint(source, wired.side), wired.side, wire, wired.side === 'left' ? 'right' : wired.side === 'right' ? 'left' : wired.side === 'top' ? 'bottom' : 'top').d} />}
        </svg>
        {b.nodes.filter((n) => n.type !== 'group' && near(n)).map(node)}
        {mark && <i class="pwm" style={{ left: `${mark.x}px`, top: `${mark.y}px`, width: `${mark.w}px`, height: `${mark.h}px` }} />}
      </div>
      {inLine && inLine.x !== null && <i class="pwi up" style={{ left: `${inLine.x * view.k + view.x}px` }} />}
      {inLine && inLine.y !== null && <i class="pwi" style={{ top: `${inLine.y * view.k + view.y}px` }} />}
      {parsed.nodes.length === 0 && <p class="pwh">Doppelklick auf die Fläche legt eine Karte an.</p>}
      {sel.size > 0 && (
        <div class="pws" role="toolbar" aria-label="Auswahl">
          <span>{line ? 'Verbindung' : sel.size === 1 && one ? nameOf(one) : `${sel.size} ausgewählt`}</span>
          {one && <button type="button" class="btn line" onClick={() => begin(one)}>{one.type === 'text' ? 'Schreiben' : one.type === 'group' ? 'Umbenennen' : 'Öffnen'}</button>}
          {one && parsed.nodes.length > 1 && <button type="button" class="btn line" onClick={() => store.run(() => linkAsk(one))}>Verbinden</button>}
          {line && <button type="button" class="btn line" onClick={() => labelAsk(line)}>Beschriften</button>}
          <Menu cls="btn line" label="Farbe" items={colours}>Farbe<Icon n="down" small /></Menu>
          {one && <Menu right cls="btn ic" label="Weiteres zur Karte" items={[{ name: 'Nach vorn', icon: 'up', run: () => change(toFront(parsed, one.id)) }, { name: 'Nach hinten', icon: 'down', run: () => change(toBack(parsed, one.id)) }]}><Icon n="more" /></Menu>}
          <button type="button" class="btn ic" aria-label="Entfernen" title="Entfernen (Entf)" onClick={remove}><Icon n="bin" /></button>
        </div>
      )}
      <div class="pwt" role="toolbar" aria-label="Pinnwand">
        <button type="button" class="btn" onClick={() => card()}><Icon n="plus" small />Karte</button>
        <button type="button" class="btn" onClick={() => store.run(addNote)}><Icon n="files" small />Notiz</button>
        <button type="button" class="btn" onClick={() => store.run(async () => { const p = await desk('pickFiles', s.path); if (p) await addFiles(p); })}><Icon n="image" small />Bild oder Datei</button>
        <button type="button" class="btn" onClick={() => draw()}><Icon n="pen" small />Zeichnen</button>
        <button type="button" class="btn" onClick={() => store.run(group)}><Icon n="folder" small />Gruppe</button>
        <i class="dv" />
        <button type="button" class="btn ic" aria-label="Rückgängig" title="Rückgängig (Strg Z)" disabled={past.undo.length === 0} onClick={() => step('undo')}><Icon n="reply" /></button>
        <button type="button" class="btn ic" aria-label="Wiederholen" title="Wiederholen (Strg Y)" disabled={past.redo.length === 0} onClick={() => step('redo')}><Icon n="forward" /></button>
        <i class="dv" />
        <button type="button" class="btn ic" aria-label="Kleiner" title="Kleiner" onClick={() => zoom(view.k / 1.25)}>−</button>
        <button type="button" class="btn pct" title="Alles zeigen" aria-label={`Alles zeigen, jetzt ${Math.round(view.k * 100)} Prozent`} onClick={fit}>{Math.round(view.k * 100)} %</button>
        <button type="button" class="btn ic" aria-label="Größer" title="Größer" onClick={() => zoom(view.k * 1.25)}>+</button>
      </div>
    </div>
  );
}

/** The size a picture gets on the board. */
function shape(w: number, h: number): { width: number; height: number } {
  const k = Math.min(1, 420 / w, 420 / h);
  return { width: Math.max(80, Math.round(w * k)), height: Math.max(40, Math.round(h * k)) };
}

function Write({ text, done }: { text: string; done: (text: string | null) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [v, set] = useState(text);
  const over = useRef(false);
  const end = (t: string | null): void => {
    if (over.current) return;
    over.current = true;
    done(t);
  };
  // Another card is chosen, the note is left: what was written stays.
  const last = useRef(end);
  const now = useRef(v);
  now.current = v;
  last.current = end;
  useLayoutEffect(() => {
    box.current?.focus({ preventScroll: true });
    box.current?.setSelectionRange(text.length, text.length);
    return () => last.current(now.current);
  }, []);
  return <textarea ref={box} class="pwx" aria-label="Text der Karte" value={v} onInput={(e) => set(e.currentTarget.value)} onBlur={() => end(v)} onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); end(v); } }} />;
}
