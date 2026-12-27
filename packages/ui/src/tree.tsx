import { dirOf, titleOf } from '@backsaide/core';
import type { Listing, TreeState } from '@backsaide/service';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { folderColour } from './areas.js';
import { call, desk } from './bridge.js';
import { byName, folderText, many } from './format.js';
import { Icon, type IconName } from './icons.js';
import { pin, renameAsk } from './note-actions.js';
import { Menu, MenuList, type Item } from './parts.js';
import { store } from './store.js';

/** Height of a line. All are the same, so that of many thousand only the visible ones are drawn. */
const LINE = 28;
const SPARE = 12;
/** What is dragged here is moved; anything else that comes over the tree is left alone. */
const DRAG = 'text/x-backsaide-home';
/** So long something is held over a folder before it opens. */
const OPENS_MS = 700;

const SORTS: { id: TreeState['sort']; name: string }[] = [
  { id: 'name-asc', name: 'Name, A bis Z' },
  { id: 'name-desc', name: 'Name, Z bis A' },
  { id: 'mtime-desc', name: 'Zuletzt geändert' },
  { id: 'ctime-desc', name: 'Zuletzt angelegt' },
];

interface Leaf {
  path: string;
  name: string;
  kind: 'folder' | 'note' | 'board' | 'file';
  mtime: number;
  ctime: number;
}
interface Row extends Leaf {
  depth: number;
  /** For a folder: whether it is unfolded, and how many notes are in it and below. */
  open: boolean;
  count: number;
}

const last = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

/** What lies in each folder, folders first. */
function shelves(l: Listing, sort: TreeState['sort']): { of: Map<string, Leaf[]>; count: Map<string, number> } {
  const of = new Map<string, Leaf[]>();
  const count = new Map<string, number>();
  const put = (x: Leaf): void => {
    const d = dirOf(x.path);
    const s = of.get(d);
    if (s) s.push(x);
    else of.set(d, [x]);
  };
  for (const f of l.folders) put({ path: f, name: last(f), kind: 'folder', mtime: 0, ctime: 0 });
  for (const n of l.notes) {
    put({ path: n.path, name: n.title, kind: n.board ? 'board' : 'note', mtime: n.mtime, ctime: n.ctime });
    for (let d = n.folder; d; d = dirOf(d)) count.set(d, (count.get(d) ?? 0) + 1);
  }
  for (const f of l.files) put({ path: f.path, name: last(f.path), kind: 'file', mtime: f.mtime, ctime: f.mtime });
  const down = sort === 'name-desc' ? -1 : 1;
  for (const s of of.values())
    s.sort((a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || (a.kind !== 'folder' && sort === 'mtime-desc' ? b.mtime - a.mtime : a.kind !== 'folder' && sort === 'ctime-desc' ? b.ctime - a.ctime : down * byName(a.name, b.name)));
  return { of, count };
}

const above = (path: string): string[] => {
  const out: string[] = [];
  for (let d = dirOf(path); d; d = dirOf(d)) out.push(d);
  return out;
};

const ICON: Record<Leaf['kind'], IconName> = { folder: 'folder', note: 'files', board: 'grid', file: 'clip' };

/** Gives back the new folder. */
export async function newFolder(where: string): Promise<string | null> {
  const name = await store.ask({ title: 'Neuer Ordner', ...(where ? { text: `In „${folderText(where)}“` } : {}), label: 'Name', ok: 'Anlegen' });
  if (name === null) return null;
  const path = await call('newFolder', where ? `${where}/${name.trim()}` : name.trim());
  store.unfold(above(path));
  return path;
}

export async function binFolder(f: string): Promise<void> {
  const n = store.listing?.notes.filter((x) => x.path.startsWith(`${f}/`)).length ?? 0;
  if ((await store.ask({ title: 'Ordner in den Papierkorb?', text: `„${folderText(f)}“ mit ${many(n, 'Notiz', 'Notizen')} kommt in den Papierkorb. Dort bleibt alles liegen.`, ok: 'In den Papierkorb' })) !== null) await store.trash(f);
}

/** Into another folder, with a way back: a hand slips easily. */
async function moveInto(path: string, folder: string): Promise<void> {
  if (dirOf(path) === folder || folder === path || folder.startsWith(`${path}/`)) return;
  const to = `${folder ? `${folder}/` : ''}${last(path)}`;
  if (!(await store.moveTo(path, to))) return;
  store.say(`„${titleOf(path)}“ liegt jetzt in „${folderText(folder) || 'Hauptordner'}“.`, { name: 'Rückgängig', run: () => store.run(() => store.moveTo(to, path)) });
}

function doing(r: Row): (Item | null)[] {
  const run = (fn: () => Promise<unknown>) => () => store.run(fn);
  if (r.kind === 'folder')
    return [
      { name: 'Neue Notiz hier', icon: 'plus', run: run(() => store.create('', r.path)) },
      { name: 'Neuer Unterordner', icon: 'folder', run: run(() => newFolder(r.path)) },
      null,
      { name: 'Umbenennen', icon: 'pen', keys: 'F2', run: run(() => renameAsk(r.path)) },
      { name: 'Verschieben', icon: 'folder', run: run(() => store.moveAsk(r.path)) },
      { name: 'Farbe', icon: 'star', run: run(() => folderColour(r.path)) },
      { name: 'Im Ordner zeigen', icon: 'open', run: run(() => desk('reveal', r.path)) },
      { name: 'In den Papierkorb', icon: 'bin', keys: 'Entf', run: run(() => binFolder(r.path)) },
    ];
  return [
    ...(r.kind === 'file' ? [] : [{ name: store.isPinned(r.path) ? 'Nicht mehr anheften' : 'Oben anheften', icon: 'pin' as const, run: () => pin(r.path) }]),
    { name: 'Umbenennen', icon: 'pen', keys: 'F2', run: run(() => renameAsk(r.path)) },
    { name: 'Verschieben', icon: 'folder', run: run(() => store.moveAsk(r.path)) },
    { name: 'Im Ordner zeigen', icon: 'open', run: run(() => desk('reveal', r.path)) },
    { name: 'In den Papierkorb', icon: 'bin', keys: 'Entf', run: run(() => store.trash(r.path)) },
  ];
}

/** The folders of the vault beside the note. Shown only when the person wants it. */
export function Tree() {
  const t = store.tree;
  const l = store.listing;
  const open = store.note?.path ?? null;
  const box = useRef<HTMLDivElement>(null);
  const aside = useRef<HTMLElement>(null);
  const [cur, setCur] = useState<string | null>(open);
  const [top, setTop] = useState(0);
  const [high, setHigh] = useState(600);
  const [over, setOver] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; row: Row } | null>(null);
  const holds = useRef<{ path: string; timer: number } | null>(null);
  useEffect(() => store.needList(), [l === null]);
  const shelf = useMemo(() => (l ? shelves(l, t.sort) : null), [l, t.sort]);
  const unfolded = t.folders.join('\n');
  const rows = useMemo(() => {
    const out: Row[] = [];
    if (!shelf) return out;
    const is = new Set(t.folders);
    const add = (dir: string, depth: number): void => {
      for (const x of shelf.of.get(dir) ?? []) {
        const o = x.kind === 'folder' && is.has(x.path);
        out.push({ ...x, depth, open: o, count: shelf.count.get(x.path) ?? 0 });
        if (o) add(x.path, depth + 1);
      }
    };
    add('', 0);
    return out;
  }, [shelf, unfolded]);
  const at = rows.findIndex((r) => r.path === cur);

  const see = (i: number): void => {
    const el = box.current;
    if (!el || i < 0) return;
    if (i * LINE < el.scrollTop) el.scrollTop = i * LINE;
    else if ((i + 1) * LINE > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * LINE - el.clientHeight;
  };
  // A note that opens is shown in its folder, once: what the person folds after that stays folded.
  const shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!open || !shelf || shown.current === open) return;
    const closed = above(open).filter((f) => !t.folders.includes(f));
    if (closed.length > 0) return store.unfold(closed);
    shown.current = open;
    setCur(open);
    see(rows.findIndex((r) => r.path === open));
  }, [open, rows]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => setHigh(el.clientHeight));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const turn = (r: Row): void => store.setTree({ folders: r.open ? t.folders.filter((f) => f !== r.path) : [...t.folders, r.path] });
  const go = (r: Row): void => {
    setCur(r.path);
    if (r.kind === 'folder') return turn(r);
    if (r.kind === 'file') return store.run(() => desk('openFile', r.path));
    store.run(async () => {
      await store.open(r.path);
      store.closeTreeOver();
    });
  };
  const to = (i: number): void => {
    const r = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (!r) return;
    setCur(r.path);
    see(rows.indexOf(r));
  };
  const key = (e: KeyboardEvent): void => {
    if (e.target !== box.current || e.ctrlKey || e.altKey || e.metaKey) return;
    const r = rows[at];
    const page = Math.max(1, Math.floor(high / LINE) - 1);
    const step = { ArrowDown: at + 1, ArrowUp: at < 0 ? rows.length - 1 : at - 1, Home: 0, End: rows.length - 1, PageDown: at + page, PageUp: at - page }[e.key];
    if (step !== undefined) to(step);
    else if (e.key === 'Escape' && store.treeOver) store.closeTreeOver();
    else if (!r) return;
    else if (e.key === 'ArrowRight') {
      if (r.kind === 'folder' && !r.open) turn(r);
      else if (r.kind === 'folder') to(at + 1);
    } else if (e.key === 'ArrowLeft') {
      if (r.open) turn(r);
      else to(Math.max(rows.findIndex((x) => x.path === dirOf(r.path)), r.depth > 0 ? 0 : at));
    }
    else if (e.key === 'Enter' || e.key === ' ') go(r);
    else if (e.key === 'F2') store.run(() => renameAsk(r.path));
    else if (e.key === 'Delete') store.run(() => (r.kind === 'folder' ? binFolder(r.path) : store.trash(r.path)));
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const b = box.current?.getBoundingClientRect();
      if (b) setMenu({ x: b.left + 24, y: b.top + (at + 1) * LINE - (box.current?.scrollTop ?? 0), row: r });
    } else if (e.key.length === 1) {
      const next = [...rows.slice(at + 1), ...rows.slice(0, at + 1)].find((x) => x.name.toLowerCase().startsWith(e.key.toLowerCase()));
      if (!next) return;
      to(rows.indexOf(next));
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const release = (): void => {
    clearTimeout(holds.current?.timer);
    holds.current = null;
  };
  /** The folder something would be dropped into. */
  const under = (e: DragEvent): { folder: string; row: Row | undefined } => {
    const p = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-path]')?.dataset.path : undefined;
    const row = rows.find((r) => r.path === p);
    return { row, folder: !row ? '' : row.kind === 'folder' ? row.path : dirOf(row.path) };
  };
  const drag = (e: DragEvent): void => {
    if (!e.dataTransfer?.types.includes(DRAG)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const { folder, row } = under(e);
    setOver(folder);
    if (row?.kind !== 'folder' || row.open) return release();
    if (holds.current?.path === row.path) return;
    release();
    holds.current = { path: row.path, timer: window.setTimeout(() => store.unfold([row.path]), OPENS_MS) };
  };
  const drop = (e: DragEvent): void => {
    release();
    setOver(null);
    const path = e.dataTransfer?.getData(DRAG);
    if (!path) return;
    e.preventDefault();
    store.run(() => moveInto(path, under(e).folder));
  };

  const here = (): string => {
    const r = rows[at];
    return !r ? (open ? dirOf(open) : '') : r.kind === 'folder' ? r.path : dirOf(r.path);
  };
  const width = useRef<number | null>(null);
  const draw = (e: PointerEvent): void => {
    if (width.current === null || !aside.current) return;
    width.current = Math.max(180, Math.min(560, window.innerWidth - 420, e.clientX - aside.current.getBoundingClientRect().left));
    aside.current.style.width = `${width.current}px`;
  };
  const drawn = (): void => {
    if (width.current !== null && width.current !== t.width) store.setTree({ width: width.current });
    width.current = null;
  };
  const first = Math.max(0, Math.floor(top / LINE) - SPARE);
  const some = rows.slice(first, first + Math.ceil(high / LINE) + 2 * SPARE);
  return (
    <>
      {store.treeOver && <div class="treedim" onMouseDown={() => store.closeTreeOver()} />}
      <aside class={store.treeOver ? 'tree over' : 'tree'} ref={aside} aria-label="Ordner" style={{ width: `${t.width}px` }}>
        <div class="trh">
          <b>Ordner</b>
          <button type="button" class="btn ic" aria-label="Neue Notiz im Ordner" title="Neue Notiz im Ordner" onClick={() => store.run(() => store.create('', here() || null))}><Icon n="plus" small /></button>
          <button type="button" class="btn ic" aria-label="Neuer Ordner" title="Neuer Ordner" onClick={() => store.run(() => newFolder(here()))}><Icon n="newfolder" small /></button>
          <Menu right cls="btn ic" label="Ordnerbaum sortieren" items={SORTS.map((s) => ({ name: s.name, on: s.id === t.sort, run: () => store.setTree({ sort: s.id }) }))}><Icon n="sort" small /></Menu>
          <button type="button" class="btn ic" aria-label="Alle Ordner zuklappen" title="Alle Ordner zuklappen" disabled={t.folders.length === 0} onClick={() => store.setTree({ folders: [] })}><Icon n="shut" small /></button>
          <button type="button" class="btn ic" aria-label="Ordnerbaum ausblenden" title="Ordnerbaum ausblenden" onClick={() => store.toggleTree()}><Icon n="x" small /></button>
        </div>
        <div
          class={over === '' ? 'trb in' : 'trb'} ref={box} role="tree" tabIndex={0} aria-label="Ordner und Notizen" aria-activedescendant={at >= 0 ? `tr${at}` : undefined}
          onScroll={(e) => setTop(e.currentTarget.scrollTop)} onKeyDown={key}
          onDragOver={drag} onDrop={drop} onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget))) { release(); setOver(null); } }}
          onContextMenu={(e) => {
            const p = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-path]')?.dataset.path : undefined;
            const row = rows.find((r) => r.path === p);
            e.preventDefault();
            if (!row) return;
            setCur(row.path);
            setMenu({ x: e.clientX, y: e.clientY, row });
          }}
        >
          {l && rows.length === 0 && <p class="muted">Noch leer.</p>}
          <div style={{ height: `${rows.length * LINE}px` }}>
            {some.map((r, i) => (
              <div
                key={r.path} id={`tr${first + i}`} data-path={r.path} role="treeitem" aria-level={r.depth + 1} aria-selected={r.path === open} {...(r.kind === 'folder' ? { 'aria-expanded': r.open } : {})}
                class={`trr${r.path === open ? ' cur' : ''}${r.path === cur ? ' at' : ''}${over !== null && over !== '' && r.path === over ? ' in' : ''}`}
                style={{ top: `${(first + i) * LINE}px`, paddingLeft: `${8 + r.depth * 16}px` }} title={r.name} draggable
                onDragStart={(e) => {
                  e.dataTransfer?.setData(DRAG, r.path);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
                }}
                onDragEnd={() => (release(), setOver(null))}
                onClick={() => (box.current?.focus({ preventScroll: true }), go(r))}
              >
                {r.kind === 'folder' ? <span class={r.open ? 'tra open' : 'tra'}><Icon n="right" small /></span> : <span class="tra" />}
                <span class="tint" style={store.home?.vault?.folders[r.path] ? { color: store.home.vault.folders[r.path] } : undefined}><Icon n={ICON[r.kind]} small /></span>
                <span class="trn">{r.name}</span>
                {r.count > 0 && <small>{r.count}</small>}
              </div>
            ))}
          </div>
        </div>
        <div
          class="trw" role="separator" tabIndex={0} aria-label="Breite des Ordnerbaums" aria-orientation="vertical" aria-valuemin={180} aria-valuemax={560} aria-valuenow={t.width} title="Ziehen ändert die Breite. Doppelklick stellt sie zurück."
          onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); width.current = t.width; } }}
          onPointerMove={draw} onPointerUp={drawn} onPointerCancel={drawn} onDblClick={() => store.setTree({ width: 260 })}
          onKeyDown={(e) => { const by = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (by) { e.preventDefault(); store.setTree({ width: Math.max(180, Math.min(560, t.width + by)) }); } }}
        />
      </aside>
      {menu && <MenuList items={doing(menu.row)} at={menu} close={(back) => (setMenu(null), back && box.current?.focus({ preventScroll: true }))} />}
    </>
  );
}
