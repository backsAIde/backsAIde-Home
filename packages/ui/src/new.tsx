import { newBoard } from '@backsaide/core';
import { useEffect, useId, useState } from 'preact/hooks';
import { call } from './bridge.js';
import { folderText } from './format.js';
import type { IconName } from './icons.js';
import { Pop, type Item } from './parts.js';
import { store, useStore, type NewKind } from './store.js';
import { speak } from './voice.js';

const KINDS: { id: NewKind; name: string; icon: IconName; usual: string; text?: string }[] = [
  { id: 'notiz', name: 'Notiz', icon: 'files', usual: '' },
  { id: 'ordner', name: 'Ordner', icon: 'folder', usual: '' },
  { id: 'pinnwand', name: 'Pinnwand', icon: 'grid', usual: 'Pinnwand', text: 'Eine freie Fläche für Karten, Notizen, Bilder und Zeichnungen.' },
  { id: 'tafel', name: 'Tafel', icon: 'split', usual: 'Tafel', text: 'Eine Notiz mit Spalten und Karten.' },
  { id: 'sprache', name: 'Sprachnotiz', icon: 'mic', usual: 'Sprachnotiz' },
  { id: 'webseite', name: 'Webseite', icon: 'link', usual: '', text: 'Die Seite und ihre Bilder werden einmal geladen und als Notiz abgelegt.' },
];

export const newThings = (): Item[] => KINDS.map((k) => ({ name: k.name, icon: k.icon, run: () => store.show({ t: 'new', kind: k.id }) }));

const OTHER = '\0neu';

/** Makes something new: what it is called and where it goes. */
export function NewThing({ kind, close }: { kind: NewKind; close: () => void }) {
  useStore();
  const k = KINDS.find((x) => x.id === kind);
  const [name, setName] = useState(k?.usual ?? '');
  const [address, setAddress] = useState('');
  const [folder, setFolder] = useState(store.folder || (kind === 'webseite' ? 'Webseiten' : ''));
  const [fresh, setFresh] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();
  useEffect(() => store.needList(), []);
  if (!k) return null;
  const web = kind === 'webseite';
  const folders = store.listing?.folders ?? [];
  const ready = web ? address.trim() !== '' : name.trim() !== '';
  const make = async (): Promise<void> => {
    let to = folder === OTHER ? fresh.trim() : folder;
    if (folder === OTHER) {
      if (!to) return store.say('Wie soll der neue Ordner heißen?');
      to = await call('newFolder', to);
    }
    const n = name.trim();
    if (kind === 'ordner') {
      store.folder = await call('newFolder', to ? `${to}/${n}` : n);
      return store.show({ t: 'notes', q: '' });
    }
    if (web) {
      store.say('Die Seite wird geladen …');
      const path = await call('clip', address.trim());
      await store.open(path);
      const own = `${to ? `${to}/` : ''}${n || path.slice(path.lastIndexOf('/') + 1, -3)}.md`;
      if (own !== path) await store.moveTo(path, own);
      return store.say('Gesammelt.');
    }
    if (kind === 'pinnwand') return store.open((await call('newBoard', to, n)).path);
    if (kind === 'tafel') store.asText = false;
    await store.create(n, to, kind === 'tafel' ? newBoard(['Offen', 'In Arbeit', 'Fertig']) : '');
    if (kind === 'sprache') await speak();
  };
  const go = (e: Event): void => {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    store.run(() => make().finally(() => setBusy(false)));
  };
  return (
    <Pop cls="dlg small" label={`Neu: ${k.name}`} close={close}>
      <form onSubmit={go}>
        <div class="dh3"><h3>Neu: {k.name}</h3></div>
        <div class="db">
          {k.text && <p class="lead">{k.text}</p>}
          {web && <><label for={`${id}a`}>Adresse</label><input id={`${id}a`} class="in wide" data-first value={address} spellcheck={false} onInput={(e) => setAddress(e.currentTarget.value)} /></>}
          <label for={`${id}n`}>{web ? 'Name, leer für den Titel der Seite' : 'Name'}</label>
          <input id={`${id}n`} class="in wide" {...(web ? {} : { 'data-first': true })} value={name} spellcheck={false} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setName(e.currentTarget.value)} />
          <label for={`${id}o`}>Speicherort</label>
          <select id={`${id}o`} class="in wide" value={folder} onChange={(e) => setFolder(e.currentTarget.value)}>
            <option value="">Hauptordner</option>
            {[...new Set([...folders, ...(folder && folder !== OTHER ? [folder] : [])])].sort((a, b) => a.localeCompare(b, 'de')).map((f) => <option value={f}>{folderText(f)}</option>)}
            <option value={OTHER}>Neuer Ordner …</option>
          </select>
          {folder === OTHER && <><label for={`${id}f`}>Name des neuen Ordners</label><input id={`${id}f`} class="in wide" value={fresh} spellcheck={false} onInput={(e) => setFresh(e.currentTarget.value)} /></>}
        </div>
        <div class="df">
          <button type="button" class="btn line" onClick={close}>Abbrechen</button>
          <button type="submit" class="btn pri" disabled={!ready || busy}>{web ? 'Sammeln' : 'Anlegen'}</button>
        </div>
      </form>
    </Pop>
  );
}
