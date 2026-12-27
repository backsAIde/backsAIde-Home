import type { Area } from '@backsaide/service';
import { useId, useState } from 'preact/hooks';
import { call, desk } from './bridge.js';
import { Icon } from './icons.js';
import { Menu, Pop } from './parts.js';
import { newVault, openVault } from './settings.js';
import { store } from './store.js';
import { MADE } from './tones.js';

/** Colours to tell folders and areas apart at a glance. */
export const MARKS: { id: string; name: string }[] = [
  { id: '#3d8fd1', name: 'Blau' }, { id: '#3d9d63', name: 'Grün' }, { id: '#cc7a2f', name: 'Orange' }, { id: MADE.rot, name: 'Rot' },
  { id: MADE.rosa, name: 'Rosa' }, { id: '#8b63cf', name: 'Lila' }, { id: '#2a9d8f', name: 'Türkis' }, { id: '#b08d1a', name: 'Gelb' }, { id: '#7f8a96', name: 'Grau' },
];

export async function folderColour(folder: string): Promise<void> {
  const c = await store.pick({ title: 'Farbe des Ordners', hint: 'Farbe suchen', items: [...MARKS, { id: '-', name: 'Ohne Farbe' }] });
  if (c) await call('setFolderColour', folder, c === '-' ? null : c);
}

const change = (a: Area): void => store.run(() => store.swap(() => desk('vaultRecent', a.path)));

/** Which area is open, and the way to the others. */
export function Areas() {
  const h = store.home;
  const v = h?.vault;
  if (!v) return null;
  const others = h.recent.filter((a) => a.path !== v.path);
  return (
    <Menu
      cls="fc" label={`Bereich ${v.name}, wechseln`} title="Bereich wechseln"
      items={[
        ...others.map((a) => ({ name: a.name, icon: 'folder' as const, run: () => change(a) })),
        ...(others.length > 0 ? [null] : []),
        { name: 'Neuer Bereich …', icon: 'plus', run: newVault },
        { name: 'Vorhandenen Ordner öffnen …', icon: 'open', run: openVault },
        { name: 'Bereiche bearbeiten …', icon: 'pen', run: () => store.show({ t: 'area', path: v.path }) },
      ]}
    >
      <i class="mark" style={{ background: v.colour ?? 'var(--ac)' }} />{v.name}<Icon n="down" small />
    </Menu>
  );
}

/** Name and colour of every area. */
export function AreaEdit({ path, close }: { path: string; close: () => void }) {
  const list = store.home?.recent ?? [];
  const [at, go] = useState(path);
  const a = list.find((x) => x.path === at) ?? list[0];
  const open = a?.path === store.home?.vault?.path;
  if (!a) return null;
  return (
    <Pop cls="dlg small" label="Bereiche bearbeiten" close={close}>
      <div class="dh3"><h3>Bereiche bearbeiten</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        {list.length > 1 && <div class="fs">{list.map((x) => <button type="button" class={x === a ? 'fc on' : 'fc'} onClick={() => go(x.path)}><i class="mark" style={{ background: x.colour ?? 'var(--ac)' }} />{x.name}</button>)}</div>}
        <One key={a.path} a={a} />
        <p class="note-s">{a.path}</p>
      </div>
      <div class="df">
        <button
          type="button" class="btn line" disabled={open} title={open ? 'Der offene Bereich bleibt in der Liste.' : undefined}
          onClick={() => store.run(async () => {
            if ((await store.ask({ title: `„${a.name}“ aus der Liste nehmen?`, text: 'Die Dateien bleiben, wo sie sind. Du kannst den Ordner jederzeit wieder öffnen.', ok: 'Aus der Liste nehmen' })) === null) return;
            await call('forgetArea', a.path);
            close();
          })}
        >Aus der Liste nehmen</button>
        <button type="button" class="btn pri" onClick={close}>Fertig</button>
      </div>
    </Pop>
  );
}

function One({ a }: { a: Area }) {
  const id = useId();
  return (
    <>
      <label for={id}>Name</label>
      <input id={id} class="in wide" data-first value={a.name} maxLength={60} spellcheck={false} onChange={(e) => store.run(() => call('setArea', a.path, { name: e.currentTarget.value }))} />
      <span class="cols" role="radiogroup" aria-label="Farbe des Bereichs">
        {[{ id: '', name: 'Wie das Programm' }, ...MARKS].map((c) => <button type="button" role="radio" aria-checked={(a.colour ?? '') === c.id} class={(a.colour ?? '') === c.id ? 'on' : ''} onClick={() => store.run(() => call('setArea', a.path, { colour: c.id || null }))}><i style={{ background: c.id || 'var(--ac)' }} />{c.name}</button>)}
      </span>
    </>
  );
}
