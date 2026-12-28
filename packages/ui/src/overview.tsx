import { dirOf, titleOf, type SortOrder } from '@backsaide/core';
import type { BinEntry, MeaningHit, NoteCard, OtherHit, TextHit } from '@backsaide/service';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { SeeAgain } from './agenda.js';
import { Areas, folderColour } from './areas.js';
import { NoBackup } from './backup.js';
import { call, desk, errorText } from './bridge.js';
import { findCommands, spoken, type Command } from './commands.js';
import { plain, byName, folderText, many, size, when } from './format.js';
import { Icon } from './icons.js';
import { newThings } from './new.js';
import { pickTag, pin, renameAsk, renameTagAsk } from './note-actions.js';
import { Menu } from './parts.js';
import { store, useStore } from './store.js';
import { binFolder, newFolder } from './tree.js';
import { BinRow, type Word } from './words.js';

const SORTS: { id: SortOrder; name: string }[] = [
  { id: 'mtime-desc', name: 'Zuletzt geändert' },
  { id: 'ctime-desc', name: 'Zuletzt angelegt' },
  { id: 'name-asc', name: 'Name, A bis Z' },
  { id: 'name-desc', name: 'Name, Z bis A' },
];
const BEST = { id: 'relevance' as SortOrder, name: 'Beste Treffer' };
const STEP = 120;

interface Hit {
  card: NoteCard;
  snippet?: { text: string; ranges: [number, number][] } | undefined;
}
type Kind = 'all' | 'tasks' | 'files';
type FileHit = TextHit & { note: string | null };

const order: Record<string, (a: NoteCard, b: NoteCard) => number> = {
  'mtime-desc': (a, b) => b.mtime - a.mtime,
  'ctime-desc': (a, b) => b.ctime - a.ctime,
  'name-asc': (a, b) => byName(a.title, b.title),
  'name-desc': (a, b) => byName(b.title, a.title),
};

const inFolder = (path: string, folder: string): boolean => folder === '' || path.startsWith(`${folder}/`);

function Marked({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const out: ComponentChildren[] = [];
  let at = 0;
  for (const [a, b] of ranges) {
    if (a < at) continue;
    out.push(text.slice(at, a), <mark>{text.slice(a, b)}</mark>);
    at = b;
  }
  return <>{out}{text.slice(at)}</>;
}

/** Where the words that were looked for stand in a name. */
function wordsIn(name: string, q: string): [number, number][] {
  const low = name.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1 && !w.includes(':'))
    .map((w): [number, number] => [low.indexOf(w), low.indexOf(w) + w.length])
    .filter(([a]) => a >= 0)
    .sort((a, b) => a[0] - b[0]);
}

/** Goes over to the other area and opens the note there. */
async function openThere(h: OtherHit): Promise<void> {
  await store.swap(() => desk('vaultRecent', h.root));
  await store.refresh();
  if (store.home?.vault?.path === h.root) await store.open(h.path);
}

async function folderMenu(what: 'new' | 'rename' | 'move' | 'trash'): Promise<void> {
  const f = store.folder;
  if (what === 'new') {
    const path = await newFolder(f);
    if (path === null) return;
    store.folder = path;
    store.bump();
  } else if (what === 'rename') await renameAsk(f);
  else if (what === 'move') await store.moveAsk(f);
  else await binFolder(f);
}

const Tinted = ({ path }: { path: string }) => {
  const c = store.home?.vault?.folders[path];
  return <span class="tint" style={c ? { color: c } : undefined}><Icon n="folder" small /></span>;
};

/** All notes: search, folders, cards. Lies over the note, or fills the main area when no note is open. */
export function Overview({ start, close }: { start: string; close: (() => void) | null }) {
  useStore();
  const [q, setQ] = useState(start);
  const [sort, setSort] = useState<SortOrder>('mtime-desc');
  const [kind, setKind] = useState<Kind>('all');
  const [found, setFound] = useState<{ q: string; hits: { path: string; snippets: { text: string; ranges: [number, number][] }[] }[]; total: number; names: string[]; texts: FileHit[] } | null>(null);
  const [problem, setProblem] = useState('');
  const [at, setAt] = useState(-1);
  const [limit, setLimit] = useState(STEP);
  const grid = useRef<HTMLDivElement>(null);
  const { folder, rev } = store;
  // Opened right after a change: the list from before would sort itself anew under the first click. Better a moment later.
  const [old, setOld] = useState(() => (store.listOld ? store.listing : null));
  if (old && store.listing !== old) setOld(null);
  const l = old && store.listing === old ? null : store.listing;
  // Programs for dictation end with a full stop; no name or word is looked for with it.
  const text = /[\p{L}\p{N}][.!?…]$/u.test(q.trim()) ? q.trim().slice(0, -1) : q.trim();
  const tag = /^tag:#?([^\s"]+)$/.exec(text)?.[1];
  const cards = store.home?.settings.appearance.cards !== false;
  const by: SortOrder = text ? sort : sort === 'relevance' ? 'mtime-desc' : sort;

  useEffect(() => store.needList(), []);
  // Before the next key arrives, or it would wipe what was typed right after opening.
  useLayoutEffect(() => setQ(start), [start]);
  useEffect(() => {
    if (!text) {
      setFound(null);
      setProblem('');
      return;
    }
    let here = true;
    const t = window.setTimeout(() => {
      call('search', text, by).then(
        (r) => here && (setFound({ q: text, ...r }), setProblem('')),
        (e: unknown) => here && (setProblem(errorText(e)), setFound({ q: text, hits: [], total: 0, names: [], texts: [] })),
      );
    }, 90);
    return () => {
      here = false;
      clearTimeout(t);
    };
  }, [text, by, rev]);
  // The other areas only when asked for: what is private there does not show up by itself.
  const more = (store.home?.recent.length ?? 0) > 1;
  const [wide, setWide] = useState(false);
  const [others, setOthers] = useState<{ q: string; hits: OtherHit[]; away: string[] } | null>(null);
  useEffect(() => {
    if (!wide || text.length < 2) return setOthers(null);
    let here = true;
    const t = window.setTimeout(() => void call('searchOthers', text).then((r) => here && setOthers({ q: text, ...r }), () => here && setOthers(null)), 300);
    return () => {
      here = false;
      clearTimeout(t);
    };
  }, [text, wide]);
  const [offers, setOffers] = useState<Word[]>([]);
  useEffect(() => {
    if (text.length < 2) return setOffers([]);
    let here = true;
    const t = window.setTimeout(() => void call('keywords', text).then((k) => here && setOffers(k), () => undefined), 150);
    return () => {
      here = false;
      clearTimeout(t);
    };
  }, [text, rev]);
  const [binned, setBinned] = useState<BinEntry[]>([]);
  const lookBin = (): void => void (text.length < 3 ? setBinned([]) : call('binSearch', text).then(setBinned, () => setBinned([])));
  useEffect(() => {
    const t = window.setTimeout(lookBin, 300);
    return () => clearTimeout(t);
  }, [text, rev]);
  // By meaning takes a moment longer and comes after the rest.
  const [near, setNear] = useState<{ q: string; hits: MeaningHit[] } | null>(null);
  useEffect(() => {
    if (text.length < 3 || kind !== 'all') return setNear(null);
    let here = true;
    const t = window.setTimeout(() => void call('meaning', text).then((hits) => here && setNear({ q: text, hits }), () => undefined), 350);
    return () => {
      here = false;
      clearTimeout(t);
    };
  }, [text, kind, rev]);
  useEffect(() => {
    setAt(-1);
    setLimit(STEP);
  }, [text, folder, kind, by]);

  const pinned = store.home?.vault?.pinned;
  const pins = useMemo(() => new Set(pinned), [pinned?.join('|')]);
  const sorted = useMemo((): Hit[] => {
    if (!l) return [];
    let out: Hit[];
    if (text) {
      if (!found) return [];
      const cardOf = new Map(l.notes.map((n) => [n.path, n]));
      const seen = new Set<string>();
      out = [];
      const add = (path: string, snippet?: Hit['snippet']): void => {
        const card = cardOf.get(path);
        if (card && !seen.has(path)) out.push({ card, snippet });
        seen.add(path);
      };
      const snippets = new Map(found.hits.map((h) => [h.path, h.snippets[0]]));
      // Names come first, unless another order was chosen.
      if (by === 'mtime-desc' || by === 'relevance') for (const p of found.names) add(p, snippets.get(p));
      for (const h of found.hits) add(h.path, h.snippets[0]);
      for (const p of found.names) add(p);
    } else {
      const top = (c: NoteCard): number => Number(pins.has(c.path));
      out = [...l.notes].sort((a, b) => top(b) - top(a) || (order[by]?.(a, b) ?? 0)).map((card) => ({ card }));
    }
    return out.filter((h) => inFolder(h.card.path, folder) && (kind !== 'tasks' || h.card.openTasks > 0));
  }, [l, found, text, by, folder, kind, pins]);
  // While the mouse is over the cards each keeps its place, whatever changes meanwhile; what is new comes last.
  // What the person does here, like pinning, shows at once.
  const wanted = [text, found?.q, by, folder, kind, pinned?.join('|')].join('\n');
  const held = useRef<{ wanted: string; paths: string[] } | null>(null);
  const [over, setOver] = useState(false);
  const hits = useMemo(() => {
    const was = held.current?.wanted === wanted && over ? new Map(held.current.paths.map((p, i) => [p, i])) : null;
    const place = (h: Hit): number => was?.get(h.card.path) ?? Number.MAX_SAFE_INTEGER;
    const now = was ? [...sorted].sort((a, b) => place(a) - place(b)) : sorted;
    // An answer that is still on its way says nothing about places.
    if (l) held.current = { wanted, paths: now.map((h) => h.card.path) };
    return now;
  }, [sorted, wanted, over, l]);

  /** Pictures and PDFs in which the words stand. */
  const texts = useMemo(() => (text && found && kind !== 'tasks' ? found.texts.filter((t) => inFolder(t.path, folder)) : []), [found, text, folder, kind]);
  const inside = useMemo(() => new Map(texts.map((t) => [t.path, t])), [texts]);

  /** Notes about it that do not use the words. */
  const alike = useMemo(() => {
    if (near?.q !== text || kind !== 'all' || found?.q !== text) return [];
    const seen = new Set(hits.map((h) => h.card.path));
    return near.hits.filter((h) => !seen.has(h.path) && inFolder(h.path, folder)).slice(0, 5);
  }, [near, hits, found, text, kind, folder]);

  const files = useMemo(() => {
    if (kind !== 'files' || !l) return [];
    const w = text.toLowerCase();
    return l.files.filter((f) => inFolder(f.path, folder) && (f.path.toLowerCase().includes(w) || inside.has(f.path))).sort((a, b) => b.mtime - a.mtime);
  }, [kind, l, text, folder, inside]);

  const cmds = useMemo(() => {
    if (!text || kind !== 'all') return [];
    const list = findCommands(text);
    const exact = found?.names.some((p) => titleOf(p).toLowerCase() === text.toLowerCase());
    const plain = !/^[a-z-]+:|["#/]/i.test(text);
    if (plain && found && !exact) list.push({ name: `Neue Notiz „${text}“ anlegen`, words: '', icon: 'plus', run: () => store.run(() => store.create(text, folder || null)) });
    return list;
  }, [text, kind, found, folder, store.note, store.home]);

  // Enter opens the best match: a function when its name begins with what was typed, else the first note.
  const total = cmds.length + (kind === 'files' ? files.length : hits.length + texts.length + alike.length);
  const plainly = cmds[0]?.name.toLowerCase().startsWith(spoken(text).toLowerCase()) && text.length > 2 && !found?.names.some((p) => titleOf(p).toLowerCase().startsWith(spoken(text).toLowerCase()));
  const first = plainly ? 0 : hits.length + texts.length + alike.length > 0 || kind === 'files' ? cmds.length : 0;
  const sel = at < 0 ? first : Math.min(at, total - 1);
  const marked = at >= 0 || text !== '';

  const enter = (n: number): void => {
    const c = cmds[n];
    if (c) {
      if (close) store.overlay = null;
      setQ('');
      return c.run();
    }
    const i = n - cmds.length;
    if (kind === 'files') {
      const f = files[i];
      if (f) store.run(() => desk('openFile', f.path));
      return;
    }
    const h = hits[i];
    if (h) return store.run(() => store.open(h.card.path));
    const t = texts[i - hits.length];
    if (t) return openHit(t);
    const a = alike[i - hits.length - texts.length];
    if (a) store.run(() => store.open(a.path));
  };
  const [eager, setEager] = useState('');
  useEffect(() => {
    if (!eager) return;
    if (eager !== text) setEager('');
    else if (found?.q === text) {
      setEager('');
      enter(sel);
    }
  }, [eager, text, found]);
  /** The note that shows the file, or the file itself when no note does. */
  const openHit = (t: FileHit): void => store.run(() => (t.note ? store.open(t.note) : desk('openFile', t.path)));

  /** What a key does, also for the buttons at the bottom that show it. False: nothing to do here. */
  const press = (key: string): boolean => {
    const cells = [...(grid.current?.querySelectorAll<HTMLElement>('[data-n]') ?? [])];
    const top = cells[0]?.offsetTop;
    const cols = kind === 'files' ? 1 : Math.max(1, cells.filter((c) => c.offsetTop === top).length);
    const i = sel - cmds.length;
    let next: number | null = null;
    if (key === 'ArrowDown') next = at < 0 && !text ? cmds.length : i < 0 ? sel + 1 : sel + cols;
    else if (key === 'ArrowUp') next = i < 0 ? sel - 1 : i < cols ? cmds.length - 1 : sel - cols;
    else if (key === 'ArrowRight' && at >= 0 && i >= 0) next = sel + 1;
    else if (key === 'ArrowLeft' && at >= 0 && i > 0) next = sel - 1;
    else if (key === 'Enter' && marked) {
      // Sooner than the answer: it counts as soon as that is there.
      if (text && kind !== 'files' && at < 0 && !plainly && found?.q !== text) setEager(text);
      else enter(sel);
      return true;
    } else if (key === 'Escape' && !close && q) {
      setQ('');
      return true;
    } else return false;
    const n = Math.max(0, Math.min(total - 1, next));
    if (n - cmds.length >= limit - cols) setLimit(limit + STEP);
    setAt(n);
    return true;
  };
  const key = (e: KeyboardEvent): void => {
    if (!e.isComposing && /^(Arrow|Enter$|Escape$)/.test(e.key) && press(e.key)) e.preventDefault();
  };
  // Pressing one leaves the cursor in the search.
  const hint = (k: string, sign: string, label: string, text = '', off = false) => (
    <button type="button" class="hint" aria-label={label} title={label} disabled={off} onMouseDown={(e) => e.preventDefault()} onClick={() => press(k)}><kbd>{sign}</kbd>{text}</button>
  );
  useEffect(() => {
    if (at >= 0) grid.current?.querySelector(`[data-n="${at}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const subs = useMemo(() => (l?.folders ?? []).filter((f) => dirOf(f) === folder).sort((a, b) => byName(a, b)), [l, folder]);
  const crumbs = folder ? folder.split('/').map((name, i, all) => ({ name, path: all.slice(0, i + 1).join('/') })) : [];
  const go = (f: string): void => {
    store.folder = f;
    store.bump();
  };
  const count = kind === 'files' ? many(files.length, 'Datei', 'Dateien') : text ? (found?.q === text ? many(Math.max(hits.length, folder || kind !== 'all' ? 0 : found.total) + texts.length + alike.length, 'Treffer', 'Treffer') : '') : many(hits.length, 'Notiz', 'Notizen');

  return (
    <div class="ov notes" onKeyDown={key}>
      <div class="dh2">
        <label class="si">
          <Icon n="search" />
          <input data-first value={q} placeholder="Notizen durchsuchen oder Funktion eingeben" aria-label="Notizen durchsuchen oder Funktion eingeben" spellcheck={false} onInput={(e) => setQ(e.currentTarget.value)} />
          <span class="c" role="status">{l && count}</span>
          {q && <button type="button" class="btn ic" aria-label="Suche leeren" onClick={(e) => (setQ(''), e.currentTarget.parentElement?.querySelector('input')?.focus())}><Icon n="x" small /></button>}
        </label>
        <Menu right cls="btn line" label="Neu anlegen" items={newThings()}><Icon n="plus" small />Neu</Menu>
        {close && <button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button>}
      </div>
      <div class="fl">
        <div class="fs">
          <Areas />
          <button type="button" class={!folder && kind === 'all' ? 'fc on' : 'fc'} onClick={() => (setKind('all'), go(''))}>Alle</button>
          {crumbs.map((c, i) => (
            <>
              <Icon n="right" small />
              <button type="button" class={i === crumbs.length - 1 ? 'fc on' : 'fc'} onClick={() => go(c.path)}><Tinted path={c.path} />{c.name}</button>
            </>
          ))}
          {folder && (
            <Menu
              label="Ordner bearbeiten"
              cls="btn ic"
              items={[
                { name: 'Neuer Unterordner', icon: 'plus', run: () => store.run(() => folderMenu('new')) },
                { name: 'Umbenennen', icon: 'pen', run: () => store.run(() => folderMenu('rename')) },
                { name: 'Verschieben', icon: 'folder', run: () => store.run(() => folderMenu('move')) },
                { name: 'Farbe', icon: 'star', run: () => store.run(() => folderColour(folder)) },
                { name: 'Im Ordner zeigen', icon: 'open', run: () => store.run(() => desk('reveal', folder)) },
                { name: 'In den Papierkorb', icon: 'bin', run: () => store.run(() => folderMenu('trash')) },
              ]}
            >
              <Icon n="more" />
            </Menu>
          )}
          {folder && subs.length > 0 && <i class="dv" />}
          {subs.map((f) => <button type="button" class="fc" onClick={() => go(f)}><Tinted path={f} />{f.slice(f.lastIndexOf('/') + 1)}</button>)}
          {!folder && <button type="button" class="btn ic" aria-label="Neuer Ordner" title="Neuer Ordner" onClick={() => store.run(() => folderMenu('new'))}><Icon n="plus" small /></button>}
        </div>
        <div class="r">
          {more && <button type="button" class={wide ? 'fc on' : 'fc'} aria-pressed={wide} title="Sucht auch in deinen anderen Bereichen" onClick={() => setWide(!wide)}><Icon n="search" small />In allen suchen</button>}
          <button type="button" class="fc" onClick={() => store.show({ t: 'words', at: '' })}><Icon n="tag" small />Stichwörter</button>
          <button type="button" class={kind === 'tasks' ? 'fc on' : 'fc'} aria-pressed={kind === 'tasks'} onClick={() => setKind(kind === 'tasks' ? 'all' : 'tasks')}><Icon n="task" small />Offene Aufgaben</button>
          <button type="button" class={kind === 'files' ? 'fc on' : 'fc'} aria-pressed={kind === 'files'} onClick={() => setKind(kind === 'files' ? 'all' : 'files')}><Icon n="clip" small />Dateien</button>
          <button
            type="button"
            class="fc"
            onClick={() =>
              store.run(async () => {
                const t = await pickTag('Schlagwörter');
                if (t) setQ(`tag:#${t}`);
              })
            }
          >
            <Icon n="tag" small />Schlagwörter
          </button>
          {tag && (
            <button
              type="button"
              class="fc"
              onClick={() =>
                store.run(async () => {
                  const to = await renameTagAsk(tag);
                  if (to) setQ(`tag:#${to}`);
                })
              }
            >
              <Icon n="pen" small />Umbenennen
            </button>
          )}
          {kind !== 'files' && (
            <Menu right label="Sortierung" cls="fc" items={(text ? [BEST, ...SORTS] : SORTS).map((s) => ({ name: s.name, on: s.id === by, run: () => setSort(s.id) }))}>
              <Icon n="sort" small />{[BEST, ...SORTS].find((s) => s.id === by)?.name}<Icon n="down" small />
            </Menu>
          )}
          <span class="seg" role="radiogroup" aria-label="Anzeige">
            <button type="button" role="radio" aria-checked={cards} aria-label="Karten" title="Karten" class={cards ? 'on' : ''} onClick={() => store.setAppearance({ cards: true })}><Icon n="grid" small /></button>
            <button type="button" role="radio" aria-checked={!cards} aria-label="Liste" title="Liste" class={cards ? '' : 'on'} onClick={() => store.setAppearance({ cards: false })}><Icon n="list" small /></button>
          </span>
        </div>
      </div>
      <div
        class="res"
        ref={grid}
        onPointerEnter={() => setOver(true)}
        onPointerLeave={() => setOver(false)}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollTop + el.clientHeight > el.scrollHeight - 600 && limit < total) setLimit(limit + STEP);
        }}
      >
        {cmds.length > 0 && <div class="cmds">{cmds.map((c, n) => <CommandLine c={c} n={n} on={marked && n === sel} run={() => enter(n)} />)}</div>}
        {offers.length > 0 && kind === 'all' && <div class="fs kws"><span class="muted">Stichwörter</span>{offers.map((k) => <button type="button" class="fc" onClick={() => store.show({ t: 'words', at: k.word })}><Icon n="tag" small />{k.word}<small>{k.count}</small></button>)}</div>}
        {!store.listing && <p class="empty">Notizen werden gelesen …</p>}
        {problem && <p class="empty">{problem}</p>}
        {l && kind === 'files' && (
          <div class="gridl">
            {files.slice(0, limit).map((f, i) => (
              <div class={marked && i + cmds.length === sel ? 'nl on' : 'nl'} data-n={i + cmds.length}>
                <button type="button" class="go" onClick={() => store.run(() => desk('openFile', f.path))}><b>{f.path.slice(f.path.lastIndexOf('/') + 1)}</b><span>{folderText(dirOf(f.path)) || 'Hauptordner'}</span><span class="m">{size(f.size)}</span><span class="m">{when(f.mtime)}</span></button>
                <Menu right label="Datei bearbeiten" cls="btn ic" items={[
                  { name: 'Text daraus kopieren', icon: 'copy', run: () => store.run(() => copyText(f.path)) },
                  { name: 'Im Ordner zeigen', icon: 'open', run: () => store.run(() => desk('reveal', f.path)) },
                  { name: 'Umbenennen', icon: 'pen', run: () => store.run(() => renameAsk(f.path)) },
                  { name: 'Verschieben', icon: 'folder', run: () => store.run(() => store.moveAsk(f.path)) },
                  { name: 'In den Papierkorb', icon: 'bin', run: () => store.run(() => store.trash(f.path)) },
                ]}><Icon n="more" /></Menu>
              </div>
            ))}
            {files.length === 0 && <p class="empty">Hier liegen keine Bilder oder anderen Dateien.</p>}
          </div>
        )}
        {!close && !text && !folder && kind === 'all' && <NoBackup />}
        {!close && !text && !folder && kind === 'all' && <SeeAgain />}
        {l && kind !== 'files' && hits.length > 0 && (
          <div class={cards ? 'gridn' : 'gridl'}>
            {hits.slice(0, limit).map((h, i) => <Card key={h.card.path} h={h} n={i + cmds.length} on={marked && i + cmds.length === sel} q={text} cards={cards} />)}
          </div>
        )}
        {l && kind !== 'files' && texts.length > 0 && (
          <div class="gridl">
            <h4>In Bildern und PDFs</h4>
              {texts.map((t, i) => {
                const n = cmds.length + hits.length + i;
                return (
                  <div class={marked && n === sel ? 'nl on' : 'nl'} data-n={n}>
                    <button type="button" class="go" onClick={() => openHit(t)}><b>{t.path.slice(t.path.lastIndexOf('/') + 1)}</b><span><Marked text={t.text} ranges={t.ranges} /></span><span class="m">{t.note ? titleOf(t.note) : 'In keiner Notiz'}</span><span class="m">{t.page > 0 && `Seite ${t.page}`}</span></button>
                    <Menu right label="Datei bearbeiten" cls="btn ic" items={[
                      { name: 'Datei öffnen', icon: 'open', run: () => store.run(() => desk('openFile', t.path)) },
                      { name: 'Text daraus kopieren', icon: 'copy', run: () => store.run(() => copyText(t.path)) },
                      { name: 'Im Ordner zeigen', icon: 'folder', run: () => store.run(() => desk('reveal', t.path)) },
                    ]}><Icon n="more" /></Menu>
                  </div>
                );
              })}
          </div>
        )}
        {binned.length > 0 && kind === 'all' && (
          <div class="gridl">
            <h4>Im Papierkorb</h4>
            {binned.map((b) => <BinRow key={b.name} b={b} then={lookBin} />)}
          </div>
        )}
        {others && (others.hits.length > 0 || others.away.length > 0) && (
          <div class="gridl">
            <h4>In anderen Bereichen</h4>
            {others.hits.map((h) => (
              <div class="nl">
                <button type="button" class="go" onClick={() => store.run(() => openThere(h))}><b>{titleOf(h.path)}</b><span>{plain(h.snippet, []).text}</span><span class="m">{h.area}</span><span class="m" /></button>
              </div>
            ))}
            {others.away.length > 0 && <p class="note-s">Gerade nicht erreichbar: {others.away.join(', ')}.</p>}
          </div>
        )}
        {l && alike.length > 0 && (
          <div class="gridl">
            <h4>Mit anderen Worten</h4>
            {alike.map((h, i) => {
              const n = cmds.length + hits.length + texts.length + i;
              return (
                <div class={marked && n === sel ? 'nl on' : 'nl'} data-n={n}>
                  <button type="button" class="go" onClick={() => store.run(() => store.open(h.path))}><b>{titleOf(h.path)}</b><span>{plain(h.text, []).text}</span><span class="m">{folderText(dirOf(h.path))}</span><span class="m" /></button>
                </div>
              );
            })}
          </div>
        )}
        {l && kind !== 'files' && hits.length + texts.length + alike.length === 0 && !problem && (!text || found?.q === text) && (
          <p class="empty">{text ? 'Keine Notiz gefunden.' : kind === 'tasks' ? 'Keine offenen Aufgaben.' : folder ? 'In diesem Ordner liegt noch keine Notiz.' : 'Noch keine Notizen. Mit „Neue Notiz“ geht es los.'}</p>
        )}
        {l && !text && kind === 'all' && !folder && l.unreadable.length > 0 && (
          <p class="empty warn"><Icon n="warn" small />{many(l.unreadable.length, 'Notiz ist nicht lesbar und bleibt', 'Notizen sind nicht lesbar und bleiben')} unverändert liegen: {l.unreadable.slice(0, 5).map((u) => `${u.path} (${u.reason})`).join(', ')}</p>
        )}
      </div>
      <div class="ft">
        {hint('ArrowUp', '↑', 'Vorige auswählen')}
        {hint('ArrowDown', '↓', 'Nächste auswählen', 'Auswählen')}
        {hint('Enter', '↵', 'Ausgewählte öffnen', 'Öffnen', !marked || total === 0)}
        {close && <button type="button" class="hint e" onClick={close}><kbd>Esc</kbd>Schließen</button>}
      </div>
    </div>
  );
}

async function copyText(path: string): Promise<void> {
  const t = (await call('textOf', path)).replaceAll('\f', '\n\n').trim();
  if (!t) return store.say('In dieser Datei ist noch kein Text gefunden.');
  await desk('copy', t);
  store.say('Der Text ist kopiert.');
}

function CommandLine({ c, n, on, run }: { c: Command; n: number; on: boolean; run: () => void }) {
  return (
    <button type="button" class={on ? 'cmd on' : 'cmd'} data-n={n} onClick={run}>
      <Icon n={c.icon} small />
      <span>{c.name}</span>
      {c.keys && <kbd>{c.keys}</kbd>}
    </button>
  );
}

function Card({ h, n, on, q, cards }: { h: Hit; n: number; on: boolean; q: string; cards: boolean }) {
  const { card: c, snippet } = h;
  const pinned = store.isPinned(c.path);
  const name = <b>{pinned && <Icon n="pin" small />}{c.board && <Icon n="grid" small />}<Marked text={c.title} ranges={wordsIn(c.title, q)} /></b>;
  const menu = (
    <Menu right label={`„${c.title}“ bearbeiten`} cls="btn ic" items={[
      { name: pinned ? 'Nicht mehr anheften' : 'Oben anheften', icon: 'pin', run: () => pin(c.path) },
      { name: 'Umbenennen', icon: 'pen', run: () => store.run(() => renameAsk(c.path)) },
      { name: 'Verschieben', icon: 'folder', run: () => store.run(() => store.moveAsk(c.path)) },
      { name: 'Im Ordner zeigen', icon: 'open', run: () => store.run(() => desk('reveal', c.path)) },
      { name: 'In den Papierkorb', icon: 'bin', run: () => store.run(() => store.trash(c.path)) },
    ]}><Icon n="more" /></Menu>
  );
  const open = (): void => store.run(() => store.open(c.path));
  const cls = (base: string): string => `${base}${on ? ' on' : ''}${store.note?.path === c.path ? ' cur' : ''}`;
  const tasks = c.openTasks > 0 ? ` · ${many(c.openTasks, 'Aufgabe', 'Aufgaben')} offen` : '';
  if (!cards)
    return (
      <div class={cls('nl')} data-n={n}>
        <button type="button" class="go" onClick={open}>{name}<span>{snippet ? <Marked {...plain(snippet.text, snippet.ranges)} /> : c.preview}</span><span class="m">{folderText(c.folder)}</span><span class="m">{when(c.mtime)}</span></button>
        {menu}
      </div>
    );
  return (
    <div class={cls('nc')} data-n={n}>
      <button type="button" class="go" onClick={open}>
        <span class="f">{folderText(c.folder) || 'Hauptordner'}</span>
        {name}
        <p>{snippet ? <Marked {...plain(snippet.text, snippet.ranges)} /> : c.preview}</p>
        <span class="m">{when(c.mtime)}{tasks}</span>
      </button>
      {menu}
    </div>
  );
}
