import { dirOf, titleOf } from '@backsaide/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { actions } from './actions.js';
import { call } from './bridge.js';
import { folderText } from './format.js';
import { Reading } from './read.js';
import { store } from './store.js';

/** So long the mouse rests before something is shown, and so long it may be on its way there before it goes. */
const REST_MS = 450;
const LEAVE_MS = 250;
const WIDTH = 440;
const HEIGHT = 320;

interface Shown {
  path: string;
  text: string;
  at: DOMRect;
}

/** The beginning of a note, while the mouse rests on a link to it. In the text that is being written only with Ctrl. */
export function Peek() {
  const [p, set] = useState<Shown | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let over: HTMLElement | null = null;
    let timer = 0;
    const gone = (): void => {
      clearTimeout(timer);
      over = null;
      set(null);
    };
    const begin = (el: HTMLElement): void => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const { peek, to, sub, source } = el.dataset;
        const from = source ?? store.note?.path;
        if (from === undefined) return;
        call('peek', peek ?? to ?? '', sub ?? '', from).then(
          (r) => r && over === el && el.isConnected && set({ ...r, at: el.getBoundingClientRect() }),
          () => undefined,
        );
      }, REST_MS);
    };
    const move = (e: MouseEvent): void => {
      const t = e.target instanceof Element ? e.target : null;
      if (t && box.current?.contains(t)) return clearTimeout(timer);
      const el = store.has('preview') && !store.overlay && !store.question ? (t?.closest<HTMLElement>('[data-peek], .cm-wl[data-to]') ?? null) : null;
      if (el === over) {
        if (el && box.current) clearTimeout(timer);
        return;
      }
      over = el;
      clearTimeout(timer);
      if (el && (el.dataset.peek !== undefined || e.ctrlKey || e.metaKey)) begin(el);
      else timer = window.setTimeout(() => set(null), LEAVE_MS);
    };
    // Out of the window there is nothing more that could be under the mouse.
    const left = (): void => {
      over = null;
      clearTimeout(timer);
      timer = window.setTimeout(() => set(null), LEAVE_MS);
    };
    const key = (e: KeyboardEvent): void => {
      if ((e.key === 'Control' || e.key === 'Meta') && over && !box.current) begin(over);
      else if (e.key !== 'Control' && e.key !== 'Meta') gone();
    };
    const down = (e: Event): void => {
      if (!(e.target instanceof Node && box.current?.contains(e.target))) gone();
    };
    document.addEventListener('mouseover', move);
    document.documentElement.addEventListener('mouseleave', left);
    document.addEventListener('mousedown', down, true);
    document.addEventListener('wheel', down, { capture: true, passive: true });
    document.addEventListener('keydown', key, true);
    window.addEventListener('blur', gone);
    const stop = store.watch(() => box.current && (store.overlay || !store.has('preview')) && gone());
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mouseover', move);
      document.documentElement.removeEventListener('mouseleave', left);
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('wheel', down, true);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', gone);
      stop();
    };
  }, []);
  useEffect(() => set(null), [store.note?.path]);
  // Below the link, or above it where there is more room.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !p) return;
    const below = window.innerHeight - p.at.bottom - 16;
    const above = p.at.top - 54;
    const up = below < Math.min(el.scrollHeight, HEIGHT) && above > below;
    el.style.maxHeight = `${Math.max(80, Math.min(HEIGHT, up ? above : below))}px`;
    el.style.left = `${Math.max(12, Math.min(p.at.left, window.innerWidth - WIDTH - 12))}px`;
    if (up) el.style.bottom = `${window.innerHeight - p.at.top + 6}px`;
    else el.style.top = `${p.at.bottom + 6}px`;
  }, [p]);
  if (!p) return null;
  const open = (): void => store.run(() => store.open(p.path));
  return (
    <div class="peek" ref={box} key={p.path} role="note" aria-label={`Vorschau von „${titleOf(p.path)}“`} style={{ width: `${WIDTH}px` }}>
      <button type="button" class="pkh" tabIndex={-1} onClick={open}><b>{titleOf(p.path)}</b><small>{folderText(dirOf(p.path))}</small></button>
      <div class="pkb"><Reading text={p.text} on={actions(p.path)} /></div>
    </div>
  );
}
