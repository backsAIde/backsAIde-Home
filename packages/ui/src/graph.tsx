import { titleOf } from '@backsaide/core';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { call } from './bridge.js';
import { many } from './format.js';
import { Icon } from './icons.js';
import { layout } from './layout.js';
import { Pop, Seg } from './parts.js';
import { store, useAsk } from './store.js';

interface Net {
  nodes: string[];
  edges: [number, number][];
}

/** Only the note and what is linked with it, over two steps. */
export function around(net: Net, path: string): Net {
  const from = net.nodes.indexOf(path);
  if (from < 0) return { nodes: [], edges: [] };
  const keep = new Set([from]);
  for (let round = 0; round < 2; round++) for (const [a, b] of net.edges.filter(([a, b]) => keep.has(a) !== keep.has(b))) keep.add(a).add(b);
  const at = new Map([...keep].map((old, i) => [old, i]));
  const edges: [number, number][] = [];
  for (const [a, b] of net.edges) {
    const s = at.get(a);
    const t = at.get(b);
    if (s !== undefined && t !== undefined) edges.push([s, t]);
  }
  return { nodes: [...keep].map((i) => net.nodes[i] ?? ''), edges };
}

export function Graph({ close }: { close: () => void }) {
  const here = store.note?.path ?? null;
  const [mode, setMode] = useState<'alle' | 'eine'>('alle');
  const [q, setQ] = useState('');
  const all = useAsk(() => call('graph'), [store.rev], 200);
  const net = useMemo(() => (all && mode === 'eine' && here ? around(all, here) : all), [all, mode, here]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const find = useRef('');
  const redraw = useRef<() => void>(() => undefined);
  find.current = q.trim().toLowerCase();
  useEffect(() => redraw.current(), [q]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || !net) return;
    const { nodes, edges } = net;
    const names = nodes.map(titleOf);
    const low = names.map((n) => n.toLowerCase());
    const l = layout(nodes.length, edges);
    const near = nodes.map(() => new Set<number>());
    for (const [a, b] of edges) {
      near[a]?.add(b);
      near[b]?.add(a);
    }
    const radius = near.map((n) => 3 + Math.min(7, Math.sqrt(n.size) * 1.4));
    const own = here ? nodes.indexOf(here) : -1;
    const css = getComputedStyle(el);
    const c = (name: string): string => css.getPropertyValue(name).trim();
    const colour = { line: c('--line2'), dot: c('--fa'), ac: c('--ac'), text: c('--tx') };
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const view = { x: 0, y: 0, k: 1, own: false };
    let over = -1;
    let frame = 0;
    let moving = 1;

    const fit = (): void => {
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < nodes.length; i++) {
        const [x, y] = [l.x[i] ?? 0, l.y[i] ?? 0];
        [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
      }
      if (x1 < x0) return;
      view.k = Math.min(3, (el.clientWidth - 120) / Math.max(40, x1 - x0), (el.clientHeight - 80) / Math.max(40, y1 - y0));
      view.x = (-(x0 + x1) / 2) * view.k;
      view.y = (-(y0 + y1) / 2) * view.k;
    };
    const draw = (): void => {
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      if (!view.own) fit();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const px = (i: number): number => w / 2 + view.x + (l.x[i] ?? 0) * view.k;
      const py = (i: number): number => h / 2 + view.y + (l.y[i] ?? 0) * view.k;
      const lit = over >= 0 ? near[over] : undefined;
      const hit = (i: number): boolean => find.current !== '' && (low[i] ?? '').includes(find.current);
      const dim = lit !== undefined || find.current !== '';
      ctx.lineWidth = 1;
      ctx.strokeStyle = colour.line;
      ctx.globalAlpha = dim ? 0.35 : 0.8;
      ctx.beginPath();
      for (const [a, b] of edges) {
        ctx.moveTo(px(a), py(a));
        ctx.lineTo(px(b), py(b));
      }
      ctx.stroke();
      if (lit) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = colour.ac;
        ctx.beginPath();
        for (const b of lit) {
          ctx.moveTo(px(over), py(over));
          ctx.lineTo(px(b), py(b));
        }
        ctx.stroke();
      }
      const scale = Math.max(0.55, Math.min(1.8, Math.sqrt(view.k)));
      const strong = (i: number): boolean => i === over || i === own || !!lit?.has(i) || hit(i);
      for (let i = 0; i < nodes.length; i++) {
        ctx.globalAlpha = dim && !strong(i) ? 0.3 : 1;
        ctx.fillStyle = strong(i) ? colour.ac : colour.dot;
        ctx.beginPath();
        ctx.arc(px(i), py(i), (radius[i] ?? 3) * scale, 0, Math.PI * 2);
        ctx.fill();
      }
      // Names where there is room for them: far out only the big ones.
      ctx.font = `12px ${css.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = colour.text;
      ctx.globalAlpha = 1;
      let drawn = 0;
      for (let i = 0; i < nodes.length && drawn < 400; i++) {
        const big = (radius[i] ?? 0) * view.k > (nodes.length < 60 ? 2 : 6);
        if (!strong(i) && (dim || !big)) continue;
        const x = px(i);
        const y = py(i);
        if (x < -80 || y < -20 || x > w + 80 || y > h + 20) continue;
        const n = names[i] ?? '';
        ctx.fillText(n.length > 32 ? `${n.slice(0, 31)}…` : n, x, y + (radius[i] ?? 3) * scale + 14);
        drawn++;
      }
      ctx.globalAlpha = 1;
    };
    const tick = (): void => {
      const until = performance.now() + 10;
      do moving = l.step();
      while (moving > 0 && performance.now() < until);
      draw();
      frame = moving > 0 ? requestAnimationFrame(tick) : 0;
    };
    const paint = (): void => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          draw();
        });
    };
    redraw.current = paint;
    if (still) while (l.step() > 0.05);
    tick();

    const nodeAt = (e: PointerEvent): number => {
      const b = el.getBoundingClientRect();
      const x = (e.clientX - b.left - b.width / 2 - view.x) / view.k;
      const y = (e.clientY - b.top - b.height / 2 - view.y) / view.k;
      let best = -1;
      let min = Math.max(12, 9 / view.k) ** 2;
      for (let i = 0; i < nodes.length; i++) {
        const d = ((l.x[i] ?? 0) - x) ** 2 + ((l.y[i] ?? 0) - y) ** 2;
        if (d >= min) continue;
        min = d;
        best = i;
      }
      return best;
    };
    let from: { x: number; y: number; moved: boolean } | null = null;
    const down = (e: PointerEvent): void => {
      from = { x: e.clientX, y: e.clientY, moved: false };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (from) {
        const dx = e.clientX - from.x;
        const dy = e.clientY - from.y;
        if (!from.moved && Math.hypot(dx, dy) < 4) return;
        view.own = true;
        view.x += dx;
        view.y += dy;
        from = { x: e.clientX, y: e.clientY, moved: true };
        return paint();
      }
      const n = nodeAt(e);
      if (n === over) return;
      over = n;
      el.style.cursor = n >= 0 ? 'pointer' : 'grab';
      paint();
    };
    const up = (e: PointerEvent): void => {
      const click = from && !from.moved;
      from = null;
      const p = click ? nodes[nodeAt(e)] : undefined;
      if (p !== undefined) store.run(() => store.open(p));
    };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      const x = e.clientX - b.left - b.width / 2;
      const y = e.clientY - b.top - b.height / 2;
      const k = Math.max(0.05, Math.min(6, view.k * Math.exp(-e.deltaY * 0.0015)));
      view.x = x - ((x - view.x) * k) / view.k;
      view.y = y - ((y - view.y) * k) / view.k;
      view.k = k;
      view.own = true;
      paint();
    };
    const size = new ResizeObserver(paint);
    size.observe(el);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('wheel', wheel);
      redraw.current = () => undefined;
    };
  }, [net]);

  return (
    <Pop cls="full" label="Graph der Notizen" close={close}>
      <div class="dh3">
        <h3>Graph</h3>
        <span class="muted">{net && `${many(net.nodes.length, 'Notiz', 'Notizen')}, ${many(net.edges.length, 'Verknüpfung', 'Verknüpfungen')}`}</span>
        <span class="sp" />
        {here && <Seg label="Umfang" value={mode} items={[{ id: 'alle', name: 'Alle Notizen' }, { id: 'eine', name: 'Um diese Notiz' }]} set={setMode} />}
        <input class="in" data-first placeholder="Im Graph hervorheben" aria-label="Im Graph hervorheben" value={q} spellcheck={false} onInput={(e) => setQ(e.currentTarget.value)} />
        <button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button>
      </div>
      <canvas ref={canvas} class="net" aria-label="Bild der verknüpften Notizen. Alle Notizen stehen auch in der Übersicht." role="img" />
      {net?.nodes.length === 0 && <p class="empty">Noch keine Notizen zum Zeigen.</p>}
    </Pop>
  );
}
