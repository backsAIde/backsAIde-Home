import { dirOf, sameWord, titleOf } from '@backsaide/core';
import type { BinEntry } from '@backsaide/service';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { call } from './bridge.js';
import { folderText, many, num, when } from './format.js';
import { Icon } from './icons.js';
import { Pop } from './parts.js';
import { store, useAsk, useStore } from './store.js';

const SHOWN = 200;

/** Opens a note at a line. */
export const openLine = (path: string, line: number): void =>
  store.run(async () => {
    await store.open(path);
    // The editor of the note comes with the next picture.
    setTimeout(() => store.editor?.jump({ level: 0, text: '', line, nth: 0 }), 60);
  });

export type Word = Awaited<ReturnType<typeof allWords>>[number];
const allWords = () => call('keywords');

/** Every word the notes are about. They are gathered from the notes and never written into them. */
export function Keywords({ start, close }: { start: string; close: () => void }) {
  useStore();
  const [all, setAll] = useState<Word[] | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(start);
  const places = useAsk(() => (open ? call('keywordPlaces', open) : Promise.resolve([])), [open, store.rev]);
  const load = (): void => store.run(async () => setAll(await allWords()));
  useEffect(load, [store.rev]);
  const list = useMemo(() => (all ?? []).filter((k) => k.word.toLowerCase().includes(q.trim().toLowerCase()) || (q.trim().length > 2 && sameWord(k.word, q.trim()))), [all, q]);
  const hide = (word: string): void =>
    store.run(async () => {
      await call('hideKeyword', word, true);
      load();
      store.say(`„${word}“ wird nicht mehr angeboten.`, { name: 'Rückgängig', run: () => store.run(async () => (await call('hideKeyword', word, false), load())) });
    });
  return (
    <Pop cls="dlg" label="Stichwörter" close={close}>
      <div class="dh3"><h3>Stichwörter</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        <p class="lead">Aus Listen, Überschriften und Namen deiner Notizen. In die Notizen wird dafür nichts geschrieben.</p>
        <input class="in wide" data-first placeholder="Stichwort suchen" aria-label="Stichwort suchen" value={q} spellcheck={false} onInput={(e) => setQ(e.currentTarget.value)} />
        <div class="chl tall kw">
          {all && list.length === 0 && <p class="muted">{q ? 'Kein Stichwort gefunden.' : 'Noch keine Stichwörter. Sie entstehen von selbst, sobald du eine Liste schreibst.'}</p>}
          {list.slice(0, SHOWN).map((k) => (
            <div>
              <span class="kwl">
                <button type="button" aria-expanded={open === k.word} onClick={() => setOpen(open === k.word ? '' : k.word)}><span>{k.word}</span><small>{num(k.count)}</small></button>
                <button type="button" class="btn ic" aria-label={`„${k.word}“ ausblenden`} title="Nicht mehr anbieten" onClick={() => hide(k.word)}><Icon n="x" small /></button>
              </span>
              {open === k.word && places?.map((p) => <button type="button" class="kwp" onClick={() => openLine(p.path, p.line)}><Icon n="files" small /><span>{titleOf(p.path)}</span><small>{folderText(dirOf(p.path))}</small></button>)}
            </div>
          ))}
          {list.length > SHOWN && <p class="note-s">{many(list.length - SHOWN, 'weiteres', 'weitere')}. Such oben, um sie zu sehen.</p>}
        </div>
      </div>
    </Pop>
  );
}

const restore = (b: BinEntry, then: () => void): void =>
  store.run(async () => {
    const path = await call('binRestore', b.name);
    then();
    store.say(`„${b.folder ? b.name : titleOf(b.name)}“ ist zurück.`, /\.(?:md|canvas)$/i.test(path) ? { name: 'Öffnen', run: () => store.run(() => store.open(path)) } : undefined);
  });

export const BinRow = ({ b, then }: { b: BinEntry; then: () => void }) => (
  <div class="nl">
    <span class="go"><b>{b.folder ? b.name : titleOf(b.name)}</b><span>{b.from ? `War in: ${folderText(dirOf(b.from)) || 'Hauptordner'}` : 'Kommt in den Hauptordner'}</span><span class="m">{b.folder ? 'Ordner' : ''}</span><span class="m">{when(b.time)}</span></span>
    <button type="button" class="btn line" onClick={() => restore(b, then)}>Zurückholen</button>
  </div>
);

/** What was put away, and the way back. */
export function Bin({ close }: { close: () => void }) {
  useStore();
  const [all, setAll] = useState<BinEntry[] | null>(null);
  const [q, setQ] = useState('');
  const load = (): void => store.run(async () => setAll(await call('binList')));
  useEffect(load, [store.rev]);
  const list = (all ?? []).filter((b) => b.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Pop cls="dlg" label="Papierkorb" close={close}>
      <div class="dh3"><h3>Papierkorb</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        <p class="lead">Gelöschtes bleibt hier liegen, bis du es selbst entfernst.</p>
        <input class="in wide" data-first placeholder="Im Papierkorb suchen" aria-label="Im Papierkorb suchen" value={q} spellcheck={false} onInput={(e) => setQ(e.currentTarget.value)} />
        <div class="chl tall">
          {all && list.length === 0 && <p class="muted">{q ? 'Nichts gefunden.' : 'Der Papierkorb ist leer.'}</p>}
          <div class="gridl">{list.slice(0, SHOWN).map((b) => <BinRow key={b.name} b={b} then={load} />)}</div>
        </div>
      </div>
    </Pop>
  );
}
