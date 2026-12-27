import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { call, desk, errorText } from './bridge.js';
import { Icon } from './icons.js';
import { newVault, openVault } from './settings.js';
import { store } from './store.js';

/** The two logos lie in the page; the style shows the one that fits. */
export const Logo = () => <span class="logo"><img class="l" src="logo-hell.svg" alt="backsAIde Home" draggable={false} /><img class="d" src="logo-dunkel.svg" alt="backsAIde Home" draggable={false} /></span>;

const Frame = ({ children }: { children: ComponentChildren }) => (
  <div class="front">
    <div class="drag" />
    <main><Logo />{children}</main>
  </div>
);

/** No folder is open yet, or the last one is not there. */
export function Start() {
  const h = store.home;
  if (h?.opening)
    return (
      <Frame>
        <h1>Notizen werden eingelesen</h1>
        <p role="status">„{h.opening}“ wird geöffnet. Beim ersten Mal dauert das bei vielen Notizen einen Moment.</p>
        <i class="load" />
        <button type="button" class="btn line" onClick={openVault}>Anderen Ordner öffnen</button>
      </Frame>
    );
  return (
    <Frame>
      {h?.problem && <p class="box warnb" role="alert"><Icon n="warn" />{h.problem}</p>}
      <h1>Wo sollen deine Notizen liegen?</h1>
      <p>In einem ganz normalen Ordner auf diesem Rechner. Du kannst ihn jederzeit wechseln.</p>
      <p class="box"><b>Beta.</b> Dieses Programm ist neu und noch nicht auf jedem Rechner erprobt. Behalte eine Sicherung deiner Notizen.</p>
      <div class="big">
        <button type="button" onClick={newVault}><Icon n="plus" /><b>Neu anfangen</b><small>Einen leeren Notizordner anlegen</small></button>
        <button type="button" onClick={openVault}><Icon n="folder" /><b>Vorhandenen Ordner öffnen</b><small>Zum Beispiel deine Notizen aus Obsidian</small></button>
      </div>
      {h && h.recent.length > 0 && (
        <div class="chl">
          <h4>Zuletzt geöffnet</h4>
          {h.recent.map((r) => <button type="button" onClick={() => store.run(() => desk('vaultRecent', r.path))}><Icon n="clock" small /><span>{r.name}</span><small>{r.path}</small></button>)}
        </div>
      )}
    </Frame>
  );
}

export function Locked() {
  const [pw, set] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);
  const unlock = async (): Promise<void> => {
    setBusy(true);
    setWrong('');
    try {
      await call('unlock', pw);
      await store.refresh();
    } catch (e) {
      setWrong(errorText(e));
    } finally {
      set('');
      setBusy(false);
      box.current?.focus();
    }
  };
  return (
    <Frame>
      <h1>Gesperrt</h1>
      <form class="unlock" onSubmit={(e) => (e.preventDefault(), void unlock())}>
        <input ref={box} class="in" type="password" autocomplete="current-password" aria-label="Passwort" placeholder="Passwort" value={pw} onInput={(e) => set(e.currentTarget.value)} />
        <button type="submit" class="btn pri" disabled={busy || !pw}>{busy ? 'Prüft …' : 'Öffnen'}</button>
      </form>
      <p class="bad" role="alert">{wrong}</p>
    </Frame>
  );
}
