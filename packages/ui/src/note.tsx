import { dirOf, embedKindOf, isBoard, titleOf, parseFrontMatter, stripHeading, type PropertyValue, isJsonCanvasPath } from '@backsaide/core';
import { memo } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { actions } from './actions.js';
import { Board } from './board.js';
import { call, CallError } from './bridge.js';
import { Editor } from './editor.js';
import { folderText, many, plain, when } from './format.js';
import { Icon, type IconName } from './icons.js';
import { actionsOnNote, attachFiles, drawInto, linkAsk, toggleReading } from './note-actions.js';
import type { Mark } from './outline.js';
import { Menu, Seg } from './parts.js';
import { Reading } from './read.js';
import { Pinnwand } from './pinnwand.js';
import type { Session } from './session.js';
import { store, useAsk } from './store.js';
import { TABLE } from './slash.js';
import { speak } from './voice.js';
import { tick } from './tasks.js';

function Title({ s }: { s: Session }) {
  const name = titleOf(s.path);
  const [v, set] = useState(name);
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => set(name), [name]);
  useEffect(() => {
    if (!store.naming) return;
    store.naming = false;
    box.current?.focus();
    box.current?.select();
  }, [s]);
  const save = (): void => {
    if (v.trim() === '' || v === name) return set(name);
    store.run(() =>
      store.rename(v).catch((e: unknown) => {
        set(name);
        throw e;
      }),
    );
  };
  return (
    <input
      ref={box}
      class="h1"
      value={v}
      aria-label="Titel der Notiz"
      spellcheck={false}
      onInput={(e) => set(e.currentTarget.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || (e.key === 'ArrowDown' && !e.shiftKey)) {
          e.preventDefault();
          save();
          store.editor?.focus();
        }
        if (e.key === 'Escape') set(name);
      }}
    />
  );
}

const valueText = (v: PropertyValue): string => (Array.isArray(v) ? v.map(valueText).join(', ') : v === null ? '' : v === true ? 'Ja' : v === false ? 'Nein' : String(v)).replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');

/** The properties of a note, readable. Changed in the text itself. */
function Properties({ text }: { text: string }) {
  const fm = useMemo(() => parseFrontMatter(text), [text]);
  if (!fm.present) return null;
  if (!fm.ok) return <p class="note-s"><Icon n="warn" small />Die Eigenschaften am Anfang der Notiz sind nicht richtig geschrieben.</p>;
  const all = Object.entries(fm.properties).filter(([, v]) => v !== null && valueText(v) !== '');
  if (all.length === 0) return null;
  return <dl class="pr">{all.map(([k, v]) => <div><dt>{k}</dt><dd>{valueText(v)}</dd></div>)}</dl>;
}

/** Notes that point here. */
function Backlinks({ path }: { path: string }) {
  const list = useAsk(() => call('backlinks', path), [path, store.rev], 400);
  const [open, set] = useState(false);
  useEffect(() => set(false), [path]);
  if (!list || list.length === 0) return null;
  const by = new Map<string, string[]>();
  for (const b of list) by.set(b.path, [...(by.get(b.path) ?? []), b.text]);
  return (
    <section class="bl">
      <button type="button" class="sth" aria-expanded={open} onClick={() => set(!open)}><Icon n="down" small />{by.size === 1 ? 'Eine Notiz verweist hierher' : `${many(by.size, 'Notiz', 'Notizen')} verweisen hierher`}</button>
      {open && [...by].map(([p, lines]) => (
        <button type="button" class="blk" onClick={() => store.run(() => store.open(p))}>
          <b>{titleOf(p)}</b> <small>{folderText(dirOf(p))}</small>
          {lines.slice(0, 3).map((t) => <span>{t}</span>)}
        </button>
      ))}
    </section>
  );
}

/** Makes a link of a name that stands in a text. */
const linkUp = (note: string, m: { line: number; at: number; word: string }, to: string): void =>
  store.run(async () => {
    if ((await store.save()).length > 0) throw new CallError('busy', 'Eine offene Notiz ist noch nicht gespeichert.');
    await call('linkName', note, { line: m.line, at: m.at, word: m.word }, to);
  });

/** Where this note leads, and names that stand somewhere without being a link. */
function Around({ path }: { path: string }) {
  const a = useAsk(() => call('around', path), [path, store.rev], 600);
  const [open, set] = useState('');
  useEffect(() => set(''), [path]);
  if (!a) return null;
  // Pictures and other files are in the note already.
  const to = a.to.filter((l) => (l.path ? /\.(?:md|canvas)$/i.test(l.path) && l.path !== path : embedKindOf(l.target) === 'note'));
  const names = a.here.length + a.there.length;
  const turn = (id: string): void => set(open === id ? '' : id);
  const row = (note: string, m: (typeof a.here)[number], target: string, title: string) => (
    <div class="mnt">
      <button type="button" class="blk" onClick={() => store.run(() => store.open(m.path))}><b>{title}</b> <small>{folderText(dirOf(m.path))}</small><span>{plain(m.text, []).text}</span></button>
      <button type="button" class="btn line" aria-label={`„${m.word}“ verknüpfen`} onClick={() => linkUp(note, m, target)}>Verknüpfen</button>
    </div>
  );
  return (
    <>
      {to.length > 0 && (
        <section class="bl">
          <button type="button" class="sth" aria-expanded={open === 'to'} onClick={() => turn('to')}><Icon n="down" small />{to.length === 1 ? 'Verweist auf eine Notiz' : `Verweist auf ${to.length} Notizen`}</button>
          {open === 'to' && to.map((l) => (
            <button type="button" class="blk" onClick={() => store.run(() => store.follow(l.target, '', path))}>
              <b>{l.path ? titleOf(l.path) : l.target}</b> <small>{l.path ? folderText(dirOf(l.path)) : 'Gibt es noch nicht. Ein Klick legt sie an.'}</small>
            </button>
          ))}
        </section>
      )}
      {names > 0 && (
        <section class="bl">
          <button type="button" class="sth" aria-expanded={open === 'names'} onClick={() => turn('names')}><Icon n="down" small />{names === 1 ? 'Eine Erwähnung ohne Link' : `${names} Erwähnungen ohne Link`}</button>
          {open === 'names' && (
            <>
              {a.here.length > 0 && <h4>In dieser Notiz steht</h4>}
              {a.here.map((m) => row(path, m, m.path, titleOf(m.path)))}
              {a.there.length > 0 && <h4>Diese Notiz wird genannt in</h4>}
              {a.there.map((m) => row(m.path, m, path, titleOf(m.path)))}
            </>
          )}
        </section>
      )}
    </>
  );
}

/** Notes about the same, when the module for it is there. */
function Similar({ path }: { path: string }) {
  const list = useAsk(() => call('similar', path), [path, store.rev], 600);
  const [open, set] = useState(false);
  useEffect(() => set(false), [path]);
  if (!list || list.length === 0) return null;
  return (
    <section class="bl">
      <button type="button" class="sth" aria-expanded={open} onClick={() => set(!open)}><Icon n="down" small />{list.length === 1 ? 'Eine ähnliche Notiz' : `${list.length} ähnliche Notizen`}</button>
      {open && list.map((h) => (
        <button type="button" class="blk" onClick={() => store.run(() => store.open(h.path))}>
          <b>{titleOf(h.path)}</b> <small>{folderText(dirOf(h.path))}</small>
          <span>{plain(h.text, []).text}</span>
        </button>
      ))}
    </section>
  );
}

function Trouble({ s }: { s: Session }) {
  if (s.state === 'conflict')
    return (
      <div class="bar" role="alert">
        <Icon n="warn" />
        <span><b>Diese Notiz wurde gleichzeitig woanders geändert.</b> Beide Fassungen bleiben erhalten, die andere als eigene Notiz.</span>
        <button type="button" class="btn line" onClick={() => store.run(async () => store.say(`Die Fassung von der Platte heißt jetzt „${titleOf(await s.resolve('mine'))}“.`))}>Meine behalten</button>
        <button type="button" class="btn line" onClick={() => store.run(async () => store.say(`Deine Fassung heißt jetzt „${titleOf(await s.resolve('theirs'))}“.`))}>Die andere nehmen</button>
      </div>
    );
  if (s.state === 'gone')
    return (
      <div class="bar" role="alert">
        <Icon n="warn" />
        <span><b>Diese Notiz wurde außerhalb von backsAIde Home gelöscht oder verschoben.</b> Ihr Text steht noch hier.</span>
        <button type="button" class="btn line" onClick={() => store.run(() => s.revive())}>Wieder anlegen</button>
        <button type="button" class="btn line" onClick={() => store.drop(s)}>Schließen</button>
      </div>
    );
  if (s.state === 'error')
    return (
      <div class="bar" role="alert">
        <Icon n="warn" />
        <span><b>Noch nicht gespeichert.</b> {s.problem} backsAIde Home versucht es alle paar Sekunden wieder.</span>
        <button type="button" class="btn line" onClick={() => store.run(() => s.flush())}>Jetzt versuchen</button>
      </div>
    );
  return null;
}

const Tool = ({ icon, name, run, children }: { icon?: IconName; name: string; run: () => void; children?: string }) => (
  <button type="button" class="btn ic" title={name} aria-label={name} onMouseDown={(e) => e.preventDefault()} onClick={run}>{icon ? <Icon n={icon} /> : <span class={`ch ${children ?? ''}`}>{children}</span>}</button>
);

function Tools({ s, board }: { s: Session; board: boolean }) {
  const view = board && !store.asText ? 'tafel' : store.reading ? 'lesen' : 'schreiben';
  const to = (v: 'tafel' | 'lesen' | 'schreiben'): void => {
    store.asText = v !== 'tafel';
    if (v !== 'tafel' && (v === 'lesen') !== store.reading) return toggleReading();
    store.bump();
  };
  const ed = (fn: (e: NonNullable<typeof store.editor>) => void) => () => store.editor && fn(store.editor);
  const list = actionsOnNote(s.path).slice(1);
  return (
    <div class="tools">
      <Seg label="Ansicht" value={view} items={[...(board ? [{ id: 'tafel' as const, name: 'Tafel', icon: 'split' as const }] : []), { id: 'schreiben', name: 'Schreiben', icon: 'pen' }, { id: 'lesen', name: 'Lesen', icon: 'eye' }]} set={to} />
      {view === 'schreiben' && (
        <span class="tg2">
          <Tool icon="text" name="Überschrift" run={ed((e) => e.prefix('## '))} />
          <Tool name="Fett (Strg B)" run={ed((e) => e.wrap('**'))}>F</Tool>
          <Tool name="Kursiv (Strg I)" run={ed((e) => e.wrap('*'))}>K</Tool>
          <Tool icon="list" name="Liste" run={ed((e) => e.prefix('- '))} />
          <Tool icon="task" name="Aufgabe (Strg L)" run={ed((e) => e.prefix('- [ ] '))} />
          <Tool icon="quote" name="Zitat" run={ed((e) => e.prefix('> '))} />
          <Tool icon="link" name="Notiz verknüpfen" run={() => store.run(() => linkAsk(s.path))} />
          <Tool icon="table" name="Tabelle" run={ed((e) => e.insert(TABLE))} />
          <Tool icon="mic" name="Sprachnotiz (Strg Umschalt S)" run={() => store.run(speak)} />
          <Tool icon="image" name="Zeichnung einfügen" run={() => drawInto(s.path)} />
          <Tool icon="clip" name="Datei oder Bild anhängen" run={() => attachFiles(s.path)} />
        </span>
      )}
      <span class="rr">
        <Tool icon="outline" name="Gliederung (Strg Umschalt O)" run={() => store.show({ t: 'outline' })} />
        <Menu right label="Weitere Funktionen" cls="btn ic" items={list.map((a) => ({ name: a.name, icon: a.icon, run: a.run, ...(a.keys ? { keys: a.keys } : {}) }))}><Icon n="more" /></Menu>
        <button type="button" class="btn ic" title="Kopf einklappen" aria-label="Kopf einklappen" onClick={() => store.setAppearance({ smallHead: true })}><Icon n="up" /></button>
      </span>
    </div>
  );
}

const Read = memo(({ s, text, folding }: { s: Session; text: string; folding: boolean; /** Drawn anew when it is switched. */ foot: boolean }) => {
  const on = useMemo(
    () => ({
      ...actions(s.path),
      tick: (i: number) => {
        const next = tick(s.text, i);
        if (next === null) store.say('Diese Aufgabe lässt sich nur beim Schreiben abhaken.');
        else store.run(() => s.put(next));
      },
    }),
    [s, s.path],
  );
  return <><Properties text={text} /><Reading key={s.path} text={text} on={on} folding={folding} /></>;
});

/** A board fills the whole area below its name. */
function BoardView({ s }: { s: Session }) {
  return (
    <div class="page pw">
      <Trouble s={s} />
      <header class="nh">
        <div class="meta">
          <button type="button" class="lk" title="In anderen Ordner verschieben" onClick={() => store.run(() => store.moveAsk(s.path))}><Icon n="folder" small />{folderText(dirOf(s.path)) || 'Hauptordner'}</button>
          <span>geändert {when(s.mtime)}</span>
          <Menu right label="Weitere Funktionen" cls="btn ic" items={actionsOnNote(s.path).map((a) => ({ name: a.name, icon: a.icon, run: a.run, ...(a.keys ? { keys: a.keys } : {}) }))}><Icon n="more" /></Menu>
        </div>
        <Title s={s} />
      </header>
      <Pinnwand key={s.path} s={s} />
    </div>
  );
}

export const NoteView = ({ s }: { s: Session }) => (isJsonCanvasPath(s.path) ? <BoardView s={s} /> : <TextView s={s} />);

function TextView({ s }: { s: Session }) {
  const page = useRef<HTMLDivElement>(null);
  const a = store.home?.settings.appearance;
  const small = a?.smallHead === true;
  const board = useMemo(() => isBoard(s.text), [s.text]);
  const lanes = board && !store.asText;
  useLayoutEffect(() => {
    if (!store.reading) return;
    const el = page.current;
    if (!el) return;
    el.scrollTop = 0;
    const arrows = (closed: boolean): HTMLElement[] => [...el.querySelectorAll<HTMLElement>(`.fb[aria-expanded=${!closed}]`)];
    const to = (h: HTMLElement | undefined): void => {
      if (!h?.closest('[hidden]')) return h?.scrollIntoView({ block: 'start' });
      for (const b of arrows(true)) b.click();
      setTimeout(() => h.scrollIntoView({ block: 'start' }), 30);
    };
    const headsOf = (text: string): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('[data-h]')].filter((h) => stripHeading(h.dataset.h ?? '') === text);
    const goto = (sub: string): void => to(headsOf(stripHeading(sub.slice(sub.lastIndexOf('#') + 1)))[0]);
    const jump = (m: Mark): void => to(headsOf(stripHeading(m.text))[m.nth]);
    /** There is no cursor here, so „hier“ means the first arrow on the screen. */
    const fold = (what: 'hier' | 'zu' | 'auf'): boolean => {
      const all = what === 'hier' ? [...el.querySelectorAll<HTMLElement>('.fb')].filter((b) => b.getBoundingClientRect().top >= el.getBoundingClientRect().top).slice(0, 1) : arrows(what === 'auf');
      for (const b of all) if (what === 'hier' || !b.closest('.fo .fb') || what === 'auf') b.click();
      return all.length > 0;
    };
    const nothing = (): void => undefined;
    const handle = { insert: nothing, wrap: nothing, prefix: nothing, find: nothing, itemAt: () => null, goto, jump, fold, focus: () => el.focus({ preventScroll: true }) };
    store.editor = handle;
    if (store.sub) goto(store.sub);
    store.sub = '';
    return () => {
      if (store.editor === handle) store.editor = null;
    };
  }, [s, store.reading]);
  return (
    <div class={`page${store.has('narrow') && !lanes ? ' narrow' : ''}${store.has('guides') ? ' guides' : ''}`} ref={page} tabIndex={-1} style={{ '--ns': `${a?.noteSize ?? 16}px` }}>
      <Trouble s={s} />
      {small ? (
        <button type="button" class="btn ic unfold" title="Kopf ausklappen" aria-label="Kopf ausklappen" onClick={() => store.setAppearance({ smallHead: false })}><Icon n="down" /></button>
      ) : (
        <header class="nh">
          <div class="meta">
            <button type="button" class="lk" title="In anderen Ordner verschieben" onClick={() => store.run(() => store.moveAsk(s.path))}><Icon n="folder" small />{folderText(dirOf(s.path)) || 'Hauptordner'}</button>
            <span>geändert {when(s.mtime)}</span>
          </div>
          <Title s={s} />
          <Tools s={s} board={board} />
        </header>
      )}
      <h1 class="ph1">{titleOf(s.path)}</h1>
      {lanes ? <Board s={s} /> : store.reading ? <Read s={s} text={s.text} folding={store.has('fold')} foot={store.has('footnotes')} /> : <Editor key={s.path} s={s} page={page} />}
      <Backlinks path={s.path} />
      {store.has('outgoing') && <Around path={s.path} />}
      <Similar path={s.path} />
    </div>
  );
}
