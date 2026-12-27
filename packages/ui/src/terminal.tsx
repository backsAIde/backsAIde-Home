import type { TerminalLook } from '@backsaide/service';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal, type ITheme } from '@xterm/xterm';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { agents, screens } from './agent-store.js';
import { call, desk } from './bridge.js';
import { store } from './store.js';
import { MAC } from './system.js';
import { DARK } from './terminal-look.js';

const theme = (c: TerminalLook['colours']): ITheme => {
  const x = c ?? DARK;
  return { background: x.back, foreground: x.text, cursor: x.cursor, cursorAccent: x.back, selectionBackground: x.mark };
};

interface Held {
  term: Terminal;
  fit: FitAddon;
  box: HTMLDivElement;
  /** The output so far has been written; from now on every piece is new. */
  ready: boolean;
  /** Something was typed since the last Enter. */
  typed: boolean;
  /** When Enter came with nothing typed: a dictation program can be faster with it than with its text. */
  early: number;
  /** Whether its end was in sight when it last left the screen. */
  atEnd: boolean;
}
const EARLY_MS = 500;
/** Claude waits for a sentence, and asks nothing: not whether to trust the folder, either, which comes before its first report. Of the others that is not known. */
const waitsForWords = (id: string): boolean => agents.s?.tabs.some((t) => t.id === id && t.agent === 'claude' && t.state === 'läuft' && t.status !== null) ?? false;
/** Terminals live on while another tab is in front, so that nothing has to be drawn again. */
const held = new Map<string, Held>();

screens.data = (id, data) => {
  const h = held.get(id);
  if (h?.ready) h.term.write(data);
};
screens.forget = (id) => {
  held.get(id)?.term.dispose();
  held.delete(id);
};

/** Pasting takes a moment. What is typed meanwhile waits its turn, and an Enter right behind it a little longer: in one breath it would count as pasted text. */
const pasting = new Map<string, Promise<unknown>>();
const AFTER_PASTE_MS = 120;
const write = (id: string, data: string): void => {
  const before = pasting.get(id);
  store.run(() => (before ? before.then(() => call('tabWrite', id, data)) : call('tabWrite', id, data)));
};
function paste(id: string, bracketed: boolean): void {
  const job = desk('paste', id, bracketed).then(() => new Promise((r) => setTimeout(r, AFTER_PASTE_MS)));
  const quiet = job.catch(() => undefined);
  pasting.set(id, quiet);
  void quiet.then(() => pasting.get(id) === quiet && pasting.delete(id));
  store.run(() => job);
  const h = held.get(id);
  if (!h) return;
  const soon = Date.now() - h.early < EARLY_MS;
  h.early = 0;
  h.typed = true;
  if (!soon) return;
  // Asked anew right before: a question that has just come up must not get this Enter.
  void job
    .then(() => agents.refresh())
    .then(() => {
      if (held.get(id) !== h || !h.typed || !waitsForWords(id)) return;
      h.typed = false;
      write(id, '\r');
    })
    .catch(() => undefined);
}

function make(id: string, look: TerminalLook): Held {
  const web = (_e: MouseEvent, url: string): void => store.run(() => desk('openLink', url));
  const term = new Terminal({ fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, monospace'.replace('monospace', MAC ? 'menlo' : 'monospace'), fontSize: look.size, theme: theme(look.colours), cursorBlink: true, scrollback: 5000, linkHandler: { activate: web } });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon(web));
  const box = document.createElement('div');
  box.className = 'tbox';
  const h: Held = { term, fit, box, ready: false, typed: false, early: 0, atEnd: true };
  term.onData((d) => {
    if (d === '\r') {
      // Only for those who dictate with a program of their own: for others a pasted text is a draft until they press Enter.
      h.early = !h.typed && store.home?.settings.appearance.foreignEar === true && waitsForWords(id) ? Date.now() : 0;
      h.typed = false;
    } else if (!d.startsWith('\x1b') || d.startsWith('\x1b[200~')) h.typed = true;
    write(id, d);
  });
  term.onBinary((d) => write(id, d));
  term.attachCustomKeyEventHandler((e) => {
    if (e.key === 'F8' || e.key === 'F9') return false;
    // On a Mac these keys go with ⌘, and Ctrl belongs to the agent alone.
    if (e.type !== 'keydown' || !(MAC ? e.metaKey : e.ctrlKey) || e.altKey) return true;
    const k = e.key.toLowerCase();
    // These go from one conversation to the next, also while one has the keyboard.
    if (/^[1-9]$/.test(k)) return false;
    if (k === 'v') {
      // The browser must not paste a second time.
      e.preventDefault();
      paste(id, term.modes.bracketedPasteMode);
      return false;
    }
    if (k === 'c' && (e.shiftKey || term.hasSelection())) {
      e.preventDefault();
      if (term.hasSelection()) store.run(() => desk('copy', term.getSelection()));
      term.clearSelection();
      return false;
    }
    return true;
  });
  held.set(id, h);
  store.run(async () => {
    const text = await call('tabReplay', id);
    if (held.get(id) !== h) return;
    term.write(text);
    h.ready = true;
  });
  return h;
}

/** One conversation. */
export function Term({ id, look, front }: { id: string; look: TerminalLook; front: boolean }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const h = held.get(id) ?? make(id, look);
    const el = place.current;
    if (!el) return;
    el.appendChild(h.box);
    const back = h.term.element !== undefined;
    if (!back) h.term.open(h.box);
    let size = '';
    const fit = (): void => {
      if (!el.offsetWidth || !el.offsetHeight) return;
      h.fit.fit();
      const now = `${h.term.cols}x${h.term.rows}`;
      if (now !== size) void call('tabResize', id, h.term.cols, h.term.rows).catch(() => undefined); // It may have been closed just now.
      size = now;
    };
    let soon = 0;
    // While the line beside it is drawn the size changes with every move: the agent hears of the last one.
    const watch = new ResizeObserver(() => {
      clearTimeout(soon);
      soon = window.setTimeout(fit, 80);
    });
    const begin = (): void => {
      fit();
      watch.observe(el);
    };
    // Coming back it has to be drawn once before its size changes: xterm would otherwise stay at the top for good.
    // A busy computer draws late, so the pictures are counted and not the time.
    let frame = 0;
    const drawn = (n: number, then: () => void): void => {
      frame = requestAnimationFrame(() => (n > 1 ? drawn(n - 1, then) : then()));
    };
    if (back)
      drawn(2, () => {
        begin();
        if (h.atEnd) drawn(1, () => h.term.scrollToBottom());
      });
    else begin();
    return () => {
      cancelAnimationFrame(frame);
      // Closed for good it has nothing left to look at.
      if (held.get(id) === h) h.atEnd = h.term.buffer.active.viewportY >= h.term.buffer.active.baseY;
      clearTimeout(soon);
      watch.disconnect();
      h.box.remove();
    };
  }, [id]);
  useEffect(() => {
    const h = held.get(id);
    // Nothing new: then its size is left to the effect above, which waits until it has been drawn.
    if (!h || (h.term.options.fontSize === look.size && JSON.stringify(h.term.options.theme) === JSON.stringify(theme(look.colours)))) return;
    h.term.options.fontSize = look.size;
    h.term.options.theme = theme(look.colours);
    h.fit.fit();
    void call('tabResize', id, h.term.cols, h.term.rows).catch(() => undefined); // It may have been closed just now.
  }, [look.size, JSON.stringify(look.colours)]);
  useEffect(() => {
    if (front) held.get(id)?.term.focus();
  }, [id, front]);
  const drop = (e: DragEvent): void => {
    e.preventDefault();
    const files = [...(e.dataTransfer?.files ?? [])].map((f) => window.home.pathOf(f)).filter(Boolean);
    if (files.length > 0) held.get(id)?.term.paste(`${files.map((f) => `@"${f}"`).join(' ')} `);
    held.get(id)?.term.focus();
  };
  return <div ref={place} data-tab={id} class="term" style={{ background: (look.colours ?? DARK).back }} onDragOver={(e) => (e.preventDefault(), e.dataTransfer && (e.dataTransfer.dropEffect = 'copy'))} onDrop={drop} />;
}

/** What is marked in a conversation. */
export const marked = (id: string): string => held.get(id)?.term.getSelection() ?? '';

/** Spoken words for a conversation. They are not sent. */
screens.say = (id, text) => typeInto(id, text);

/** Puts text at the cursor of a conversation without sending it. */
export function typeInto(id: string, text: string): void {
  const h = held.get(id);
  if (!h) return;
  h.term.paste(text);
  h.term.focus();
}
