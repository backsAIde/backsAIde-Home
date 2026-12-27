import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from './icons.js';
import { store } from './store.js';

const FOCUS = 'button:not([disabled]):not([tabindex="-1"]),input:not([disabled]),select:not([disabled]),textarea,a[href],[tabindex="0"]';

/** Everything that lies over the note: keeps the keyboard inside, closes with Esc or a click beside it. */
export function Pop({ cls, label, close, children }: { cls: string; label: string; close: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const before = document.activeElement;
    const el = box.current;
    (el?.querySelector<HTMLElement>('[data-first]') ?? el?.querySelector<HTMLElement>(FOCUS) ?? el)?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected && before !== document.body) before.focus({ preventScroll: true });
      else store.editor?.focus();
    };
  }, []);
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
    if (e.key !== 'Tab' || !box.current) return;
    const all = [...box.current.querySelectorAll<HTMLElement>(FOCUS)].filter((x) => x.offsetParent !== null);
    const edge = e.shiftKey ? all[0] : all[all.length - 1];
    if (document.activeElement === edge || document.activeElement === box.current) {
      e.preventDefault();
      (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
    }
  };
  // When what had the keyboard is gone or switched off, the keys fall to the page: the topmost window takes them back.
  const latest = useRef(key);
  latest.current = key;
  useEffect(() => {
    const lost = (e: KeyboardEvent): void => {
      const all = document.querySelectorAll('.pop');
      if (document.activeElement !== document.body || all[all.length - 1] !== box.current) return;
      box.current?.focus();
      latest.current(e);
    };
    window.addEventListener('keydown', lost, true);
    return () => window.removeEventListener('keydown', lost, true);
  }, []);
  return (
    <>
      <div class="dim" onMouseDown={close} />
      <div ref={box} class={`pop ${cls}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={key}>
        {children}
      </div>
    </>
  );
}

export interface Item {
  name: string;
  icon?: IconName;
  keys?: string;
  on?: boolean;
  run: () => void;
}

interface ListProps {
  items: (Item | null)[];
  right?: boolean;
  /** Where on the screen it opens, when it does not hang at a button. */
  at?: { x: number; y: number };
  /** A click in here does not count as one beside the menu. */
  within?: { current: HTMLElement | null };
  /** `back`: the keyboard returns to where it was. */
  close: (back: boolean) => void;
}

/** The entries of a menu, with the keyboard inside. */
export function MenuList({ items, right, at, within, close }: ListProps) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !at) return;
    el.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(46, Math.min(at.y, window.innerHeight - el.offsetHeight - 8))}px`;
  }, [at?.x, at?.y]);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('button')?.focus();
    const away = (e: Event): void => {
      if (e.target instanceof Node && !(within ?? box).current?.contains(e.target)) close(false);
    };
    window.addEventListener('mousedown', away, true);
    return () => window.removeEventListener('mousedown', away, true);
  }, []);
  const key = (e: KeyboardEvent): void => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
    const now = all.findIndex((x) => x === document.activeElement);
    const step = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: all.length - 1 }[e.key];
    if (step !== undefined) all[(step + all.length) % all.length]?.focus();
    else if (e.key === 'Escape' || e.key === 'Tab') close(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div ref={box} class={`pop menu${right ? ' re' : ''}${at ? ' free' : ''}`} role="menu" onKeyDown={key}>
      {items.map((i) =>
        i ? (
          <button type="button" role={i.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={i.on} onClick={(e) => {
            e.stopPropagation();
            // Or the keys would go nowhere once the menu is gone.
            close(true);
            i.run();
          }}>
            {i.icon && <Icon n={i.icon} small />}
            <span>{i.name}</span>
            {i.keys && <kbd>{i.keys}</kbd>}
            {i.on && <Icon n="check" small />}
          </button>
        ) : (
          <hr />
        ),
      )}
    </div>
  );
}

/** A button that opens a short menu. */
export function Menu({ items, cls = 'btn', label, title, right, children }: { items: (Item | null)[]; cls?: string; label?: string; title?: string; right?: boolean; children: ComponentChildren }) {
  const [open, set] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  return (
    <span ref={box} class="mb">
      <button type="button" class={open ? `${cls} on` : cls} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={title ?? label} onClick={(e) => (e.stopPropagation(), set(!open))}>
        {children}
      </button>
      {open && <MenuList items={items} within={box} close={(back) => (back && box.current?.querySelector('button')?.focus(), set(false))} {...(right ? { right } : {})} />}
    </span>
  );
}

export function Switch({ on, label, set }: { on: boolean; label: string; set: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} class={on ? 'sw on' : 'sw'} onClick={() => set(!on)} />;
}

export function Seg<T extends string>({ value, items, label, set }: { value: T; items: { id: T; name: string; icon?: IconName }[]; label: string; set: (v: T) => void }) {
  return (
    <span class="seg" role="radiogroup" aria-label={label}>
      {items.map((i) => (
        <button type="button" role="radio" aria-checked={i.id === value} class={i.id === value ? 'on' : ''} title={i.name} onClick={() => set(i.id)}>
          {i.icon && <Icon n={i.icon} small />}
          {i.name}
        </button>
      ))}
    </span>
  );
}

/** One line of the settings: what it is, what it does, how to change it. */
export function Row({ icon, name, children, text, on, id }: { icon: IconName | JSX.Element; name: string; text?: ComponentChildren; children?: ComponentChildren; on?: boolean; id?: string }) {
  return (
    <div class={on ? 'rw on' : 'rw'} data-row={id}>
      <span class="mi">{typeof icon === 'string' ? <Icon n={icon} /> : icon}</span>
      <div class="tx">
        <b>{name}</b>
        {text && <small>{text}</small>}
      </div>
      {children}
    </div>
  );
}

/** A line of text that is taken over with Enter or when the field is left. */
export function Field({ value, label, save, width = 200, hint }: { value: string; label: string; save: (v: string) => Promise<unknown>; width?: number; hint?: string }) {
  const [v, set] = useState(value);
  useLayoutEffect(() => set(value), [value]);
  const done = (): void => {
    if (v !== value)
      store.run(() =>
        save(v).catch((e: unknown) => {
          set(value);
          throw e;
        }),
      );
  };
  return (
    <input
      class="in"
      style={{ width }}
      value={v}
      aria-label={label}
      placeholder={hint}
      spellcheck={false}
      onInput={(e) => set(e.currentTarget.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') done();
        if (e.key === 'Escape' && v !== value) {
          e.stopPropagation();
          set(value);
        }
      }}
    />
  );
}

/** A question or a list to choose from; the store waits for the answer. */
export function Dialogs() {
  const { question: q, choice: c } = store;
  return (
    <>
      {q && <Ask key={q.title} />}
      {c && <Choose key={c.title} />}
    </>
  );
}

function Ask() {
  const q = store.question;
  const [v, set] = useState(q?.value ?? '');
  const id = useId();
  if (!q) return null;
  return (
    <Pop cls="dlg small" label={q.title} close={() => q.done(null)}>
      <form onSubmit={(e) => (e.preventDefault(), q.done(v))}>
        <div class="dh3"><h3>{q.title}</h3></div>
        <div class="db">
          {q.text && <p class="lead">{q.text}</p>}
          {q.label && (
            <>
              <label for={id}>{q.label}</label>
              <input id={id} class="in wide" data-first value={v} spellcheck={false} onFocus={(e) => e.currentTarget.select()} onInput={(e) => set(e.currentTarget.value)} />
            </>
          )}
        </div>
        <div class="df">
          <button type="button" class="btn line" onClick={() => q.done(null)}>{q.cancel ?? 'Abbrechen'}</button>
          {q.other && <button type="button" class="btn line" onClick={() => q.done(q.other ?? '')}>{q.other}</button>}
          <button type="submit" class="btn pri" {...(q.label ? {} : { 'data-first': true })} disabled={!!q.label && !v.trim()}>{q.ok}</button>
        </div>
      </form>
    </Pop>
  );
}

function Choose() {
  const c = store.choice;
  const [q, set] = useState('');
  const [at, move] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => void list.current?.children[at]?.scrollIntoView({ block: 'nearest' }), [at]);
  if (!c) return null;
  const items = c.items.filter((i) => i.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 300);
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown') move(Math.min(items.length - 1, at + 1));
    else if (e.key === 'ArrowUp') move(Math.max(0, at - 1));
    else if (e.key === 'Enter' && items[at]) c.done(items[at].id);
    else return;
    e.preventDefault();
  };
  return (
    <Pop cls="dlg small" label={c.title} close={() => c.done(null)}>
      <div class="dh3"><h3>{c.title}</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={() => c.done(null)}><Icon n="x" /></button></div>
      <div class="db">
        <input class="in wide" data-first placeholder={c.hint} aria-label={c.hint} value={q} spellcheck={false} onInput={(e) => (set(e.currentTarget.value), move(0))} onKeyDown={key} />
        <div class="chl" ref={list} role="listbox" aria-label={c.title}>
          {items.map((i, n) => <button type="button" role="option" aria-selected={n === at} class={n === at ? 'on' : ''} tabIndex={-1} onClick={() => c.done(i.id)}>{i.name}</button>)}
          {items.length === 0 && <p class="muted">Nichts gefunden.</p>}
        </div>
      </div>
    </Pop>
  );
}
