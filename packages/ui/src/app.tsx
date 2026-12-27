import { isJsonCanvasPath, dirOf, titleOf } from '@backsaide/core';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { Tasks } from './agenda.js';
import { AgentView, Commands } from './agent.js';
import { AskAll } from './ask-all.js';
import { NewJob } from './agent-jobs.js';
import { agents } from './agent-store.js';
import { AreaEdit } from './areas.js';
import { ApprovalBar, ApprovalLook } from './approvals.js';
import { Backups, RecoveryKey } from './backup.js';
import { desk } from './bridge.js';
import { Days } from './days.js';
import { cursor } from './editor.js';
import { folderText, many, num, when, words } from './format.js';
import { Graph } from './graph.js';
import { HistoryView } from './history.js';
import { Icon, type IconName } from './icons.js';
import { Keys } from './keys.js';
import { MailView } from './mail.js';
import { mail } from './mail-store.js';
import { Draw } from './draw.js';
import { NewThing } from './new.js';
import { NoteView } from './note.js';
import { backupNow } from './note-actions.js';
import { Outline } from './outline.js';
import { Overview } from './overview.js';
import { Dialogs, Menu, Pop } from './parts.js';
import { Peek } from './peek.js';
import { SpeechHelp } from './speech-help.js';
import { Splitter } from './splitter.js';
import { wear } from './tones.js';
import { Settings } from './settings.js';
import { search } from './shortcuts.js';
import { Locked, Logo, Start } from './start.js';
import { talk, Talk } from './talk.js';
import { speak, Voice } from './voice.js';
import { Bin, Keywords } from './words.js';
import { store, useStore } from './store.js';
import { Tree } from './tree.js';

const FRAME = { light: ['#FFFFFF', '#4E4E58'], dark: ['#1A1A1E', '#B4B4BE'] } as const;

/** Hands the chosen look to the page and to the frame of the window. */
function useLook(): void {
  const a = store.home?.settings.appearance;
  const [dark, set] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    const on = (): void => set(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  const t = a?.theme === 'dunkel' || (a?.theme !== 'hell' && dark) ? 'dark' : 'light';
  useLayoutEffect(() => {
    document.documentElement.dataset.t = t;
    wear(document.documentElement, a?.colour ?? 'petrol', a?.own ?? '', t === 'dark');
  }, [t, a?.colour, a?.own]);
  useEffect(() => store.run(() => desk('frame', FRAME[t][0], FRAME[t][1])), [t]);
}

const Side = ({ icon, name, keys, on, count = 0, what = 'ungelesen', run }: { what?: string; icon: IconName; name: string; keys?: string; on?: boolean; count?: number; run: () => void }) => (
  <button type="button" class={on ? 'rb on' : 'rb'} title={keys ? `${name} (${keys})` : name} aria-label={count > 0 ? `${name}, ${count} ${what}` : name} onClick={run}><Icon n={icon} />{count > 0 && <i class="badge">{count > 99 ? '99+' : count}</i>}</button>
);

/** Opens the agents, also from under something that lies over them, and puts them away again. */
const toggleAgent = (): void => (store.agent && !store.overlay ? store.hideAgent() : store.showAgent());

/** What stands in the bar, and in a narrow window in its menu. */
function places(): { icon: IconName; name: string; keys?: string; on: boolean; run: () => void }[] {
  const o = store.overlay?.t;
  const h = store.home;
  return [
    { icon: 'task', name: 'Aufgaben', keys: 'Strg T', on: o === 'tasks', run: () => store.show({ t: 'tasks' }) },
    { icon: 'cal', name: 'Kalender', on: o === 'days', run: () => store.show({ t: 'days' }) },
    { icon: 'graph', name: 'Graph', keys: 'Strg G', on: o === 'graph', run: () => store.show({ t: 'graph' }) },
    { icon: 'hdd', name: h?.settings.backup.place ? 'Jetzt sichern' : 'Sicherung einrichten', on: false, run: () => store.run(backupNow) },
    ...(h?.settings.password ? [{ icon: 'lock' as const, name: 'Sperren', on: false, run: () => store.run(() => store.lock()) }] : []),
  ];
}

function Bar() {
  const n = store.note;
  const o = store.overlay?.t;
  const all = places();
  const some = (from: number, to: number) => all.slice(from, to).map((p) => <span class="roomy"><Side icon={p.icon} name={p.name} {...(p.keys ? { keys: p.keys } : {})} on={p.on} run={p.run} /></span>);
  return (
    <header class="tb">
      <button type="button" class="tohome" aria-label="Zum Home-Bildschirm" title="Zum Home-Bildschirm" onClick={() => store.goHome()}><Logo /></button>
      <small class="beta">Beta</small>
      <nav class="places" aria-label="Bereiche">
        {store.has('tree') && <Side icon="tree" name={store.treeShown ? 'Ordnerbaum ausblenden' : 'Ordnerbaum einblenden'} keys="Strg Umschalt E" on={store.treeShown} run={() => store.toggleTree()} />}
        <Side icon="files" name="Alle Notizen" keys="Strg O" on={o === 'notes' || (!store.covered && !o)} run={() => (store.covered ? store.show({ t: 'notes', q: '' }) : search())} />
        <Side icon="plus" name="Neue Notiz" keys="Strg N" run={() => store.run(() => store.create('', store.folder || null))} />
        <Side icon="mic" name={o === 'voice' ? 'Aufnahme beenden' : 'Sprachnotiz'} keys="Strg Umschalt S" on={o === 'voice'} run={() => store.run(speak)} />
        <Side icon="mail" name="E-Mails" keys="Strg M" on={store.mail && !o} count={mail.waiting} run={() => (store.mail && !o ? mail.back() : store.showMail())} />
        {some(0, 3)}
      </nav>
      <button type="button" class="btn ic" aria-label="Zurück" title="Zurück (Alt ←)" disabled={!store.can('back')} onClick={() => store.run(() => store.go('back'))}><Icon n="left" /></button>
      <button type="button" class="btn ic" aria-label="Vor" title="Vor (Alt →)" disabled={!store.can('forth')} onClick={() => store.run(() => store.go('forth'))}><Icon n="right" /></button>
      <div class="crumb">
        {n && dirOf(n.path) && <><span>{folderText(dirOf(n.path))}</span><Icon n="right" small /></>}
        <b>{n ? titleOf(n.path) : store.mail ? 'E-Mails' : store.agent ? 'Agenten' : store.home?.vault?.name}</b>
        {store.mail && <button type="button" class="btn ic" aria-label="E-Mails schließen" title="E-Mails schließen" onClick={() => store.leave()}><Icon n="x" small /></button>}
        {n && <button type="button" class="btn ic" aria-label="Notiz schließen" title="Notiz schließen" onClick={() => store.leave()}><Icon n="x" small /></button>}
      </div>
      {store.covered && <button type="button" class="search" aria-label="Suchen oder Funktion eingeben" title="Suchen oder Funktion eingeben (Strg K)" onClick={search}><Icon n="search" small /><span>Suchen oder Funktion eingeben</span><kbd>Strg K</kbd></button>}
      {n && <span class="roomy"><button type="button" class="btn ic" aria-label="Verlauf der Notiz" title="Verlauf der Notiz" onClick={() => store.show({ t: 'history' })}><Icon n="hist" /></button></span>}
      <Side icon="talk" name="Mit der Stimme steuern" keys="F8" on={o === 'talk'} run={() => store.run(talk)} />
      <AgentButton />
      {some(3, all.length)}
      <Side icon="sliders" name="Einstellungen" keys="Strg Komma" on={o === 'settings'} run={() => store.show({ t: 'settings', at: 'ordner' })} />
      <span class="tight"><Menu right cls="rb" label="Weitere Bereiche" items={all.map((p) => ({ name: p.name, icon: p.icon, ...(p.keys ? { keys: p.keys } : {}), run: p.run }))}><Icon n="more" /></Menu></span>
    </header>
  );
}

const AgentButton = () => (
  <button type="button" class={store.agent ? 'btn agb on' : 'btn agb'} aria-pressed={store.agent} aria-label={agents.waiting > 0 ? 'Agent, wartet auf dich' : 'Agent'} title={`${store.agent ? 'Agenten ausblenden. Sie arbeiten weiter.' : 'Agenten öffnen'} (Strg J)`} onClick={toggleAgent}><Icon n="agent" small /><span>Agent</span>{agents.waiting > 0 && <i class="dot d-wartet" />}</button>
);

const SAVE = { saved: 'Gespeichert', dirty: 'Schreibt …', saving: 'Speichert …', error: 'Nicht gespeichert', conflict: 'Zwei Fassungen', gone: 'Datei fehlt' } as const;

function Place() {
  const [, set] = useState(0);
  useEffect(() => {
    cursor.tell = () => set((n) => n + 1);
    return () => {
      cursor.tell = null;
    };
  }, []);
  return <span>{cursor.chosen > 0 ? `${num(cursor.chosen)} Zeichen markiert` : `Zeile ${num(cursor.line)}, Spalte ${num(cursor.col)}`}</span>;
}

function Words({ text }: { text: string }) {
  const [n, set] = useState(() => words(text));
  useEffect(() => {
    const t = setTimeout(() => set(words(text)), 300);
    return () => clearTimeout(t);
  }, [text]);
  return <span>{many(n, 'Wort', 'Wörter')}</span>;
}

function Status() {
  const [, tell] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tell((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const h = store.home;
  const n = store.note;
  const b = h?.settings.backup;
  const trouble = !!b && (!b.place || !!b.lastError || h?.backup.keyMissing === true || (!h?.backup.present && Date.now() - (b.lastOk ?? 0) > 7 * 86_400_000));
  const text = !b?.place
    ? 'Keine Sicherung eingerichtet'
    : h?.backup.running
      ? 'Sichert …'
      : h?.backup.keyMissing
        ? 'Schlüssel der Sicherung fehlt'
        : b.lastError
          ? 'Sicherung hat nicht geklappt'
          : b.lastOk
            ? `Gesichert ${when(b.lastOk)}${h?.backup.present ? '' : ', Ort nicht angeschlossen'}`
            : 'Noch nicht gesichert';
  const bad = n && (n.state === 'error' || n.state === 'conflict' || n.state === 'gone');
  // „Gespeichert“ would be wrong while a change still waits for the click.
  const open = agents.s?.approvals ?? [];
  const agent = (): void => {
    if (open[0]) agents.look = open[0].id;
    store.showAgent();
  };
  return (
    <footer class="st">
      {n && (bad || n.state !== 'saved' || open.length === 0) && <span class={bad ? 'g w' : 'g'}><Icon n={bad ? 'warn' : n.state === 'saved' ? 'check' : 'pen'} small />{SAVE[n.state]}</span>}
      <button type="button" class={trouble ? 'g w' : 'g'} title={b?.lastError ?? b?.place ?? ''} onClick={() => store.show({ t: 'settings', at: 'sicherung' })}><Icon n={trouble ? 'warn' : 'hdd'} small />{text}</button>
      {agents.running + agents.waiting > 0 && <button type="button" class={agents.waiting > 0 ? 'g w' : 'g'} onClick={agent}><Icon n="agent" small />{open.length > 0 ? `${many(open.length, 'Freigabe', 'Freigaben')} offen${open[0]?.note ? `: ${titleOf(open[0].note)}` : ''}` : agents.waiting > 0 ? 'Ein Agent wartet auf dich' : many(agents.running, 'Agent arbeitet', 'Agenten arbeiten')}</button>}
      {(store.update?.state === 'neu' || store.update?.state === 'bereit') && <button type="button" class="g new" onClick={() => store.show({ t: 'settings', at: 'ueber' })}><Icon n="down" small />{`Neue Version ${store.update.version}`}</button>}
      {store.target && <span class="to">{store.target}</span>}
      <span class="r">
        {n && !isJsonCanvasPath(n.path) && !store.reading && <Place />}
        {n && !isJsonCanvasPath(n.path) && <Words key={n.path} text={n.text} />}
        {store.listing && <span class="cnt">{many(store.listing.notes.length, 'Notiz', 'Notizen')}</span>}
      </span>
    </footer>
  );
}

function Over() {
  const o = store.overlay;
  const close = (): void => store.show(null);
  switch (o?.t) {
    case 'notes':
      return store.covered && <Pop cls="drop" label="Alle Notizen" close={close}><Overview start={o.q} close={close} /></Pop>;
    case 'settings':
      return <Settings at={o.at} close={close} />;
    case 'history':
      return <HistoryView close={close} />;
    case 'outline':
      return <Outline close={close} />;
    case 'graph':
      return <Graph close={close} />;
    case 'days':
      return <Days close={close} />;
    case 'tasks':
      return <Tasks close={close} />;
    case 'voice':
      return <Voice close={close} />;
    case 'new':
      return <NewThing key={o.kind} kind={o.kind} close={close} />;
    case 'area':
      return <AreaEdit path={o.path} close={close} />;
    case 'words':
      return <Keywords start={o.at} close={close} />;
    case 'speech':
      return <SpeechHelp close={close} />;
    case 'talk':
      return <Talk close={close} />;
    case 'ask':
      return <AskAll close={close} />;
    case 'bin':
      return <Bin close={close} />;
    case 'draw':
      return <Draw wish={o.wish} close={close} />;
    case 'backups':
      return <Backups close={close} />;
    case 'keys':
      return <Keys close={close} />;
    case 'job':
      return <NewJob close={close} />;
    case 'commands':
      return <Commands close={close} />;
    default:
      return null;
  }
}

function Said() {
  const t = store.toast;
  return (
    <div role="status" class="said">
      {t && (
        <div class="toast">
          <span>{t.text}</span>
          {t.action && <button type="button" onClick={() => store.act(t)}>{t.action.name}</button>}
        </div>
      )}
    </div>
  );
}

function Desktop() {
  const o = store.overlay;
  return (
    <div class="app">
      <Bar />
      <div class="mid">
      {store.treeShown && <Tree key={store.home?.vault?.path} />}
      <main class={store.agent && store.note && !store.agentFull ? 'main both' : 'main'} style={{ '--split': store.home?.settings.appearance.split ?? 42 }}>
        {store.mail ? <MailView /> : store.note ? !(store.agent && store.agentFull) && <div class="upper"><NoteView s={store.note} /></div> : !store.agent && <Overview key={store.fresh} start={o?.t === 'notes' ? o.q : ''} close={null} />}
        {store.agent && <AgentView />}
        {store.agent && store.note && !store.agentFull && !store.mail && <Splitter label="Höhe der Notiz und der Agenten" value={store.home?.settings.appearance.split ?? 42} usual={42} set={(split) => store.setAppearance({ split })} />}
      </main>
      </div>
      <ApprovalBar />
      <Status />
      <Over />
      <Peek />
      <ApprovalLook />
    </div>
  );
}

export function App() {
  useStore();
  useLook();
  const h = store.home;
  if (!h) return null;
  return (
    <>
      {h.locked ? <Locked /> : h.vault && !h.opening ? <Desktop /> : <Start />}
      {!h.locked && <RecoveryKey />}
      <Dialogs />
      <Said />
    </>
  );
}
