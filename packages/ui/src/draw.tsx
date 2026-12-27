import { embedKindOf } from '@backsaide/core';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { call, fileUrl } from './bridge.js';
import { around, boxOf, cssOf, fromSvg, INKS, inside, isPen, outline, paperPath, rub, scale, shift, straighten, toSvg, touches, type Box, type Drawing, type Kind, type Paper, type Thing } from './drawing.js';
import { Icon, type IconName } from './icons.js';
import { Menu, Pop } from './parts.js';
import { store } from './store.js';

export interface DrawWish {
  /** The note or board the drawing belongs to. */
  note: string;
  /** A drawing to go on with, or null for a new one. */
  path: string | null;
  done: (path: string) => void;
}

type Tool = Exclude<Kind, 'alt' | 'bild'> | 'radierer' | 'teil' | 'wahl' | 'hand';
const PENS: { id: Tool; name: string }[] = [
  { id: 'stift', name: 'Stift' },
  { id: 'fueller', name: 'Füller' },
  { id: 'marker', name: 'Textmarker' },
];
const SHAPES: { id: Tool; name: string }[] = [
  { id: 'linie', name: 'Linie' },
  { id: 'pfeil', name: 'Pfeil' },
  { id: 'rechteck', name: 'Rechteck' },
  { id: 'ellipse', name: 'Ellipse' },
];
const WIDTHS = [
  { w: 2, name: 'Fein' },
  { w: 4, name: 'Mittel' },
  { w: 9, name: 'Dick' },
  { w: 18, name: 'Sehr dick' },
];
const RUBBER = 9;
const PNG_MAX = 8000;

/** How much of the sheet is seen: the point in the corner, and how large it is drawn. */
interface View {
  x: number;
  y: number;
  k: number;
}
type Act =
  | { t: 'draw' }
  | { t: 'rub' }
  | { t: 'pan'; x: number; y: number; from: View }
  | { t: 'frame'; x: number; y: number }
  | { t: 'move'; x: number; y: number; was: Thing[] }
  | { t: 'size'; was: Thing[]; box: Box };

const Look = ({ t }: { t: Thing }) => {
  const css = cssOf(t.c);
  if (t.k === 'bild') {
    const b = boxOf(t);
    return <image x={b.x} y={b.y} width={b.w} height={b.h} preserveAspectRatio="none" href={fileUrl(t.t ?? '')} />;
  }
  if (t.k === 'text') return <text style={{ fill: css }} font-size={t.w}>{(t.t ?? '').split('\n').map((l, i) => <tspan x={t.p[0]} y={(t.p[1] ?? 0) + t.w * (1 + i * 1.3)}>{l}</tspan>)}</text>;
  const { d, fill } = outline(t);
  return <path d={d} {...(fill ? {} : { 'stroke-width': t.w })} style={fill ? { fill: css, opacity: t.k === 'marker' ? 0.4 : 1 } : { stroke: css, fill: 'none' }} />;
};

/** A sheet to draw on, with pen, finger or mouse. */
export function Draw({ wish, close }: { wish: DrawWish; close: () => void }) {
  const [now, set] = useState<Drawing>({ paper: '', things: [] });
  const [past, setPast] = useState<Drawing[]>([]);
  const [next, setNext] = useState<Drawing[]>([]);
  const [tool, take] = useState<Tool>('stift');
  const [ink, setInk] = useState('a');
  const [width, setWidth] = useState(4);
  const [straight, setStraight] = useState(false);
  const [view, look] = useState<View>({ x: 0, y: 0, k: 1 });
  const [fresh, setFresh] = useState<Thing | null>(null);
  const [frame, setFrame] = useState<Box | null>(null);
  const [sel, select] = useState<ReadonlySet<Thing>>(new Set());
  const [ready, setReady] = useState(wish.path === null);
  const sheet = useRef<SVGSVGElement>(null);
  const pen = useRef(false);
  const act = useRef<Act | null>(null);
  const busy = useRef<number | null>(null);
  const fingers = useRef(new Map<number, [number, number]>());
  const pinch = useRef<{ gap: number; x: number; y: number; from: View } | null>(null);
  /** What is drawn right now, for events that come faster than the picture. */
  const last = useRef({ now, view, fresh });
  last.current = { now, view, fresh };
  const touched = past.length > 0 || next.length > 0;

  useEffect(() => {
    const { path } = wish;
    if (path !== null)
      store.run(async () => {
        const svg = await call('drawingOf', path);
        if (svg === null) {
          close();
          return store.say('Dieses Bild hat ein anderes Programm gemacht. Hier lässt sich nur weiterzeichnen, was hier gezeichnet wurde.');
        }
        const g = fromSvg(svg);
        set(g);
        setReady(true);
        fit(g.things, 1);
      });
  }, []);

  /** Shows everything, never larger than `most`. */
  function fit(things: readonly Thing[], most = 4): void {
    const [b, s] = [around(things), sheet.current?.getBoundingClientRect()];
    if (!b || !s) return look({ x: 0, y: 0, k: 1 });
    const k = Math.max(0.1, Math.min(most, (s.width - 60) / Math.max(1, b.w), (s.height - 60) / Math.max(1, b.h)));
    look({ k, x: b.x + b.w / 2 - s.width / 2 / k, y: b.y + b.h / 2 - s.height / 2 / k });
  }

  const change = (things: Thing[], paper: Paper = now.paper): void => {
    setPast((p) => [...p.slice(-199), last.current.now]);
    setNext([]);
    set({ paper, things });
  };
  const undo = (): void => {
    const g = past[past.length - 1];
    if (!g) return;
    setPast(past.slice(0, -1));
    setNext([...next, now]);
    set(g);
    select(new Set());
  };
  const redo = (): void => {
    const g = next[next.length - 1];
    if (!g) return;
    setNext(next.slice(0, -1));
    setPast([...past, now]);
    set(g);
    select(new Set());
  };

  const zoom = (f: number, cx: number, cy: number): void =>
    look((v) => {
      const k = Math.min(12, Math.max(0.1, v.k * f));
      return { k, x: v.x + cx / v.k - cx / k, y: v.y + cy / v.k - cy / k };
    });
  const local = (e: { clientX: number; clientY: number }): [number, number] => {
    const b = sheet.current?.getBoundingClientRect();
    return [e.clientX - (b?.left ?? 0), e.clientY - (b?.top ?? 0)];
  };
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const [x, y] = local(e);
    const v = last.current.view;
    return [Math.round((v.x + x / v.k) * 10) / 10, Math.round((v.y + y / v.k) * 10) / 10];
  };
  useEffect(() => {
    const el = sheet.current;
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      if (e.ctrlKey) return zoom(Math.exp(-e.deltaY * 0.004), ...local(e));
      look((v) => ({ ...v, x: v.x + (e.shiftKey ? e.deltaY : e.deltaX) / v.k, y: v.y + (e.shiftKey ? 0 : e.deltaY) / v.k }));
    };
    el?.addEventListener('wheel', wheel, { passive: false });
    return () => el?.removeEventListener('wheel', wheel);
  }, []);

  const erase = (e: PointerEvent, part: boolean): void => {
    const [x, y] = at(e);
    const r = RUBBER / last.current.view.k;
    const { things } = last.current.now;
    const left = part ? things.flatMap((t) => rub(t, x, y, r)) : things.filter((t) => t.k === 'bild' || !touches(t, x, y, r));
    if (left.length === things.length && left.every((t, i) => t === things[i])) return;
    // One pass of the rubber is one step back.
    if (act.current?.t === 'rub') {
      act.current = null;
      setPast((p) => [...p.slice(-199), last.current.now]);
      setNext([]);
    }
    last.current.now = { ...last.current.now, things: left };
    set(last.current.now);
  };

  const chosen = useMemo(() => now.things.filter((t) => sel.has(t)), [now, sel]);
  const box = around(chosen);
  /** The chosen things give way to others, which stay chosen. */
  const swap = (fn: (t: Thing) => Thing, keep = false): void => {
    const made = new Set<Thing>();
    const things = now.things.map((t) => {
      if (!sel.has(t)) return t;
      const n = fn(t);
      made.add(n);
      return n;
    });
    if (keep) set({ ...now, things });
    else change(things);
    select(made);
  };

  const write = (x: number, y: number, old?: Thing): void =>
    store.run(async () => {
      const text = await store.ask({ title: old ? 'Text ändern' : 'Text schreiben', label: 'Text', value: old?.t ?? '', ok: old ? 'Ändern' : 'Schreiben' });
      if (!text?.trim()) return;
      const { things } = last.current.now;
      if (old) return change(things.map((t) => (t === old ? { ...t, t: text } : t)));
      change([...things, { k: 'text', c: ink, w: 14 + width * 2.5, p: [x, y], t: text }]);
    });

  const down = (e: PointerEvent): void => {
    if (!ready) return;
    if (e.pointerType === 'touch') {
      fingers.current.set(e.pointerId, local(e));
      if (fingers.current.size === 2) {
        // Two fingers move the sheet; what the first one began was not meant.
        const [a, b] = [...fingers.current.values()] as [[number, number], [number, number]];
        pinch.current = { gap: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, from: last.current.view };
        setFresh(null);
        act.current = null;
        busy.current = null;
        return;
      }
      // The hand that rests on the glass is no pen.
      if (pen.current && tool !== 'hand') return;
    }
    if (e.pointerType === 'pen') pen.current = true;
    if (busy.current !== null || pinch.current || ![0, 1, 5].includes(e.button)) return;
    busy.current = e.pointerId;
    sheet.current?.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    if (tool === 'hand' || e.button === 1) {
      const [sx, sy] = local(e);
      act.current = { t: 'pan', x: sx, y: sy, from: view };
      return;
    }
    // The eraser end of a pen rubs out whatever is chosen.
    if (tool === 'radierer' || tool === 'teil' || (e.buttons & 32) !== 0) {
      act.current = { t: 'rub' };
      return erase(e, tool === 'teil');
    }
    if (tool === 'text') {
      busy.current = null;
      const old = [...now.things].reverse().find((t) => t.k === 'text' && touches(t, x, y, 0));
      return write(x, y, old);
    }
    if (tool === 'wahl') {
      const corner = box && Math.hypot(x - box.x - box.w, y - box.y - box.h) <= 14 / view.k;
      if (corner) {
        setPast((p) => [...p.slice(-199), now]);
        setNext([]);
        act.current = { t: 'size', was: chosen, box };
        return;
      }
      const hit = [...now.things].reverse().find((t) => touches(t, x, y, 8 / view.k));
      const within = box && x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
      if (hit && !sel.has(hit) && !(within && sel.size > 1)) {
        const s = new Set(e.shiftKey ? [...sel, hit] : [hit]);
        select(s);
        act.current = { t: 'move', x, y, was: now.things.filter((t) => s.has(t)) };
      } else if (hit || within) act.current = { t: 'move', x, y, was: chosen };
      else {
        select(new Set());
        act.current = { t: 'frame', x, y };
      }
      return;
    }
    act.current = { t: 'draw' };
    const press = e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5;
    setFresh(isPen(tool) ? { k: tool, c: ink, w: tool === 'marker' ? width * 3.5 : width, p: [x, y, press] } : { k: tool, c: ink, w: width, p: [x, y, x, y] });
  };

  const moved = useRef(false);
  const move = (e: PointerEvent): void => {
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, local(e));
    const two = pinch.current;
    if (two && fingers.current.size >= 2) {
      const [a, b] = [...fingers.current.values()] as [[number, number], [number, number]];
      const k = Math.min(12, Math.max(0.1, (two.from.k * Math.hypot(a[0] - b[0], a[1] - b[1])) / two.gap));
      look({ k, x: two.from.x + two.x / two.from.k - (a[0] + b[0]) / 2 / k, y: two.from.y + two.y / two.from.k - (a[1] + b[1]) / 2 / k });
      return;
    }
    if (busy.current !== e.pointerId) return;
    const a = act.current;
    const [x, y] = at(e);
    if (a?.t === 'pan') {
      const [sx, sy] = local(e);
      return look({ ...a.from, x: a.from.x - (sx - a.x) / a.from.k, y: a.from.y - (sy - a.y) / a.from.k });
    }
    if (a?.t === 'frame') return setFrame({ x: Math.min(a.x, x), y: Math.min(a.y, y), w: Math.abs(x - a.x), h: Math.abs(y - a.y) });
    if (a?.t === 'move' || a?.t === 'size') {
      if (a.t === 'move' && !moved.current) {
        if (Math.hypot(x - a.x, y - a.y) * view.k < 3) return;
        moved.current = true;
        setPast((p) => [...p.slice(-199), last.current.now]);
        setNext([]);
      }
      const f = a.t === 'size' ? Math.max(0.05, Math.max((x - a.box.x) / Math.max(1, a.box.w), (y - a.box.y) / Math.max(1, a.box.h))) : 1;
      let i = 0;
      return swap(() => {
        const t = a.was[i++] as Thing;
        return a.t === 'move' ? shift(t, x - a.x, y - a.y) : scale(t, a.box.x, a.box.y, f);
      }, true);
    }
    const f = last.current.fresh;
    if (!f) return a === null || a.t === 'rub' ? erase(e, tool === 'teil') : undefined;
    if (!isPen(f.k)) {
      const [x0 = 0, y0 = 0] = f.p;
      // With Shift: a square, a circle, or a line in steps of 45 degrees.
      const s = Math.max(Math.abs(x - x0), Math.abs(y - y0));
      const turn = Math.round(Math.atan2(y - y0, x - x0) / (Math.PI / 4)) * (Math.PI / 4);
      const far = Math.hypot(x - x0, y - y0);
      const [ex, ey] = !e.shiftKey ? [x, y] : f.k === 'linie' || f.k === 'pfeil' ? [x0 + far * Math.cos(turn), y0 + far * Math.sin(turn)] : [x0 + s * Math.sign(x - x0 || 1), y0 + s * Math.sign(y - y0 || 1)];
      return setFresh((last.current.fresh = { ...f, p: [x0, y0, ex, ey] }));
    }
    const p = [...f.p];
    for (const c of e.getCoalescedEvents?.() ?? [e]) {
      const [px, py] = at(c);
      if (Math.hypot(px - (p[p.length - 3] ?? 0), py - (p[p.length - 2] ?? 0)) * view.k >= 1.2) p.push(px, py, c.pointerType === 'pen' ? c.pressure || 0.5 : 0.5);
    }
    if (p.length > f.p.length) setFresh((last.current.fresh = { ...f, p }));
  };

  const up = (e: PointerEvent): void => {
    fingers.current.delete(e.pointerId);
    if (pinch.current) {
      if (fingers.current.size === 0) pinch.current = null;
      return;
    }
    if (busy.current !== e.pointerId) return;
    busy.current = null;
    const a = act.current;
    act.current = null;
    moved.current = false;
    if (a?.t === 'frame') {
      if (frame) select(new Set(now.things.filter((t) => inside(t, frame))));
      setFrame(null);
      return;
    }
    const f = last.current.fresh;
    setFresh(null);
    if (!f || (!isPen(f.k) && Math.hypot((f.p[2] ?? 0) - (f.p[0] ?? 0), (f.p[3] ?? 0) - (f.p[1] ?? 0)) < 3)) return;
    change([...last.current.now.things, (straight && isPen(f.k) && f.k !== 'marker' ? straighten(f) : null) ?? f]);
  };

  const copy = (): void => {
    const made = chosen.map((t) => shift(t, 18, 18));
    change([...now.things, ...made]);
    select(new Set(made));
  };
  const remove = (): void => {
    change(now.things.filter((t) => !sel.has(t)));
    select(new Set());
  };
  const layer = (front: boolean): void => {
    const rest = now.things.filter((t) => !sel.has(t));
    change(front ? [...rest, ...chosen] : [...chosen, ...rest]);
  };
  const colour = (c: string): void => {
    setInk(c);
    if (sel.size > 0) swap((t) => ({ ...t, c }));
    else if (['radierer', 'teil', 'hand', 'wahl'].includes(tool)) take('stift');
  };

  const thick = (w: number): void => {
    setWidth(w);
    if (sel.size > 0) swap((t) => (t.k === 'bild' ? t : { ...t, w: t.k === 'text' ? 14 + w * 2.5 : t.k === 'marker' ? w * 3.5 : w }));
  };

  const picture = (): void =>
    store.run(async () => {
      const l = await call('list');
      const all = l.files.filter((f) => embedKindOf(f.path) === 'image' && !/\.svg$/i.test(f.path)).sort((a, b) => b.mtime - a.mtime);
      if (all.length === 0) return store.say('Bei deinen Notizen liegt noch kein Bild. Zieh eines in eine Notiz, dann steht es hier zur Wahl.');
      const path = await store.pick({ title: 'Auf welches Bild zeichnen?', hint: 'Bild suchen', items: all.map((f) => ({ id: f.path, name: f.path })) });
      if (!path) return;
      const href = await call('pictureData', path);
      const img = new Image();
      img.src = fileUrl(path);
      await img.decode();
      const s = sheet.current?.getBoundingClientRect();
      const k = Math.min(1, 1400 / img.naturalWidth);
      const [w, h] = [img.naturalWidth * k, img.naturalHeight * k];
      const things: Thing[] = [{ k: 'bild', c: 'a', w: 1, p: [0, 0, w, h], t: path, href }, ...last.current.now.things];
      change(things);
      if (s) fit(things, 1);
    });

  /** The drawing as a picture of dots, on white, beside the other attachments. */
  const png = (): void =>
    store.run(async () => {
      const b = around(now.things);
      if (!b) return;
      const [w, h] = [b.w + 40, b.h + 40];
      const k = Math.min(2, PNG_MAX / Math.max(w, h));
      const c = document.createElement('canvas');
      [c.width, c.height] = [Math.ceil(w * k), Math.ceil(h * k)];
      const g = c.getContext('2d');
      if (!g) return;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.setTransform(k, 0, 0, k, (20 - b.x) * k, (20 - b.y) * k);
      g.lineCap = g.lineJoin = 'round';
      if (now.paper) {
        g.strokeStyle = '#d5d5da';
        g.stroke(new Path2D(paperPath(now.paper, { x: b.x - 20, y: b.y - 20, w, h })));
      }
      for (const t of now.things) {
        const css = t.c === 'a' ? '#1c1c21' : cssOf(t.c);
        g.globalAlpha = t.k === 'marker' ? 0.4 : 1;
        if (t.k === 'bild') {
          // From the drawing itself: a file from elsewhere would lock the canvas.
          const [type = '', data = ''] = (t.href ?? '').slice(5).split(';base64,');
          const i = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type }));
          const o = boxOf(t);
          g.drawImage(i, o.x, o.y, o.w, o.h);
          i.close();
        } else if (t.k === 'text') {
          g.fillStyle = css;
          g.font = `${t.w}px "Segoe UI", sans-serif`;
          (t.t ?? '').split('\n').forEach((l, n) => g.fillText(l, t.p[0] ?? 0, (t.p[1] ?? 0) + t.w * (1 + n * 1.3)));
        } else {
          const { d, fill } = outline(t);
          g.lineWidth = t.w;
          g[fill ? 'fillStyle' : 'strokeStyle'] = css;
          g[fill ? 'fill' : 'stroke'](new Path2D(d));
        }
      }
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      if (!blob) throw new Error('Das Bild ließ sich nicht schreiben.');
      const path = await call('attach', wish.note, 'Zeichnung.png', new Uint8Array(await blob.arrayBuffer()));
      store.say(`Gespeichert als „${path}“.`);
    });

  const leave = (): void =>
    store.run(async () => {
      if (touched && (await store.ask({ title: 'Zeichnung verwerfen?', text: 'Was du gerade gezeichnet hast, geht dabei verloren.', ok: 'Verwerfen', cancel: 'Zurück' })) === null) return;
      close();
    });
  const save = (): void =>
    store.run(async () => {
      if (!touched) return close();
      const path = await call('drawing', wish.note, wish.path, toSvg(now));
      close();
      wish.done(path);
    });

  const key = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && k === 'z') {
      if (e.shiftKey) redo();
      else undo();
    } else if (ctrl && k === 'y') redo();
    else if (ctrl && k === 'a') {
      take('wahl');
      select(new Set(now.things));
    } else if (ctrl && k === 'd' && sel.size > 0) copy();
    else if ((k === 'delete' || k === 'backspace') && sel.size > 0) remove();
    else if (k === 'escape' && sel.size > 0) select(new Set());
    else if (sel.size > 0 && k.startsWith('arrow')) {
      const by = e.shiftKey ? 10 : 1;
      swap((t) => shift(t, k === 'arrowleft' ? -by : k === 'arrowright' ? by : 0, k === 'arrowup' ? -by : k === 'arrowdown' ? by : 0));
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const Pick = ({ id, name, icon }: { id: Tool; name: string; icon?: IconName }) => (
    <button type="button" role="radio" aria-checked={tool === id} aria-label={icon ? name : undefined} title={name} class={tool === id ? 'on' : ''} onClick={() => (take(id), select(id === 'wahl' ? sel : new Set()))}>{icon ? <Icon n={icon} /> : name}</button>
  );
  const shape = SHAPES.find((x) => x.id === tool);
  const seen: Box = { x: view.x, y: view.y, w: (sheet.current?.clientWidth ?? 1600) / view.k, h: (sheet.current?.clientHeight ?? 1000) / view.k };
  return (
    <Pop cls="dlg drw" label="Zeichnen" close={leave}>
      <div class="drt" role="toolbar" aria-label="Zeichnen" onKeyDown={key}>
        <span class="seg" role="radiogroup" aria-label="Werkzeug">
          {PENS.map((x) => <Pick id={x.id} name={x.name} />)}
          <Pick id="text" name="Text" />
          <Pick id="wahl" name="Auswählen" />
          <Pick id="hand" name="Verschieben" />
        </span>
        <Menu cls={shape ? 'btn line on' : 'btn line'} label="Formen" items={[...SHAPES.map((x) => ({ name: x.name, on: tool === x.id, run: () => (take(x.id), select(new Set())) })), null, { name: 'Gezeichnetes gerade ziehen', on: straight, run: () => (setStraight(!straight), take(isPen(tool as Kind) ? tool : 'stift')) }]}>{shape?.name ?? 'Formen'}<Icon n="down" small /></Menu>
        <Menu cls={tool === 'radierer' || tool === 'teil' ? 'btn line on' : 'btn line'} label="Radierer" items={[{ name: 'Ganze Striche', on: tool === 'radierer', run: () => take('radierer') }, { name: 'Nur wo ich reibe', on: tool === 'teil', run: () => take('teil') }]}>Radierer<Icon n="down" small /></Menu>
        <span class="seg" role="radiogroup" aria-label="Farbe">
          {INKS.map((i) => <button type="button" role="radio" aria-checked={ink === i.id} aria-label={i.name} title={i.name} class={ink === i.id ? 'on' : ''} onClick={() => colour(i.id)}><i class="ink" style={{ background: i.css }} /></button>)}
        </span>
        <input class="swatch" type="color" aria-label="Eigene Farbe" title="Eigene Farbe" value={ink.startsWith('#') ? ink : '#7d4fc4'} onChange={(e) => colour(e.currentTarget.value)} />
        <span class="seg" role="radiogroup" aria-label="Dicke">
          {WIDTHS.map((x) => <button type="button" role="radio" aria-checked={width === x.w} aria-label={x.name} title={x.name} class={width === x.w ? 'on' : ''} onClick={() => thick(x.w)}><i class="nib" style={{ height: `${Math.min(12, x.w)}px` }} /></button>)}
        </span>
        <span class="sp" />
        {sel.size > 0 && (
          <>
            <button type="button" class="btn line" onClick={copy}>Kopieren</button>
            <button type="button" class="btn line" onClick={() => layer(true)}>Nach vorn</button>
            <button type="button" class="btn line" onClick={() => layer(false)}>Nach hinten</button>
            <button type="button" class="btn line" onClick={remove}>Löschen</button>
          </>
        )}
        <button type="button" class="btn line" disabled={past.length === 0} onClick={undo}>Rückgängig</button>
        <button type="button" class="btn line" disabled={next.length === 0} onClick={redo}>Wiederholen</button>
        <Menu right cls="btn ic" label="Mehr" items={[
          { name: 'Papier leer', on: now.paper === '', run: () => change(now.things, '') },
          { name: 'Papier liniert', on: now.paper === 'linien', run: () => change(now.things, 'linien') },
          { name: 'Papier kariert', on: now.paper === 'karo', run: () => change(now.things, 'karo') },
          null,
          { name: 'Auf ein Bild zeichnen …', icon: 'image', run: picture },
          { name: 'Als PNG speichern', icon: 'down', run: png },
        ]}><Icon n="more" /></Menu>
      </div>
      <svg ref={sheet} tabIndex={0} class={`sheet t-${tool}`} role="img" aria-label="Zeichenfläche" onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <g transform={`scale(${view.k}) translate(${-view.x} ${-view.y})`}>
          {now.paper && <path class="ruled" d={paperPath(now.paper, seen)} />}
          {now.things.map((t) => <Look t={t} />)}
          {fresh && <Look t={fresh} />}
          {frame && <rect class="lasso" x={frame.x} y={frame.y} width={frame.w} height={frame.h} />}
          {box && <><rect class="lasso" x={box.x - 4} y={box.y - 4} width={box.w + 8} height={box.h + 8} /><circle class="grip" cx={box.x + box.w} cy={box.y + box.h} r={7 / view.k} /></>}
        </g>
      </svg>
      <div class="df">
        <span class="zoom">
          <button type="button" class="btn ic" aria-label="Kleiner" onClick={() => zoom(0.8, (sheet.current?.clientWidth ?? 0) / 2, (sheet.current?.clientHeight ?? 0) / 2)}>−</button>
          <button type="button" class="btn" title="Alles zeigen" onClick={() => fit(now.things)}>{Math.round(view.k * 100)} %</button>
          <button type="button" class="btn ic" aria-label="Größer" onClick={() => zoom(1.25, (sheet.current?.clientWidth ?? 0) / 2, (sheet.current?.clientHeight ?? 0) / 2)}>+</button>
        </span>
        <span class="sp" />
        <button type="button" class="btn line" onClick={leave}>Abbrechen</button>
        <button type="button" class="btn pri" disabled={now.things.length === 0} onClick={save}>Fertig</button>
      </div>
    </Pop>
  );
}
