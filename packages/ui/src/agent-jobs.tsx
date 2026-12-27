import type { JobLine, Write } from '@backsaide/service';
import { titleOf } from '@backsaide/core';
import { useState } from 'preact/hooks';
import { agents } from './agent-store.js';
import { call } from './bridge.js';
import { folderText, stamp, when } from './format.js';
import { Icon } from './icons.js';
import { Pop, Seg } from './parts.js';
import { store, useAsk } from './store.js';

const STATE: Record<JobLine['state'], string> = { neu: 'noch nicht begonnen', läuft: 'läuft', fertig: 'fertig', angehalten: 'angehalten' };
export const WRITE_NAMES: Record<Write, string> = { nie: 'Nur lesen', klick: 'Mit Freigabe', frei: 'Frei schreiben' };
export const WRITE_ITEMS = (Object.keys(WRITE_NAMES) as Write[]).map((id) => ({ id, name: WRITE_NAMES[id] }));
export const programName = (id: string): string => agents.programs?.find((p) => p.id === id)?.name ?? agents.s?.access.find((a) => a.id === id)?.name ?? id;

/** The folders an agent may see. None chosen: all of them. */
export function Folders({ list, set, ask, none }: { list: string[]; set: (l: string[]) => void; ask: string; none: string }) {
  const add = async (): Promise<void> => {
    const f = await store.pickFolder(ask);
    if (f) set([...new Set([...list, f])]);
  };
  return (
    <>
      {list.map((f) => <span class="filechip">{folderText(f)}<button type="button" class="btn ic" aria-label={`${f} entfernen`} onClick={() => set(list.filter((x) => x !== f))}><Icon n="x" small /></button></span>)}
      <button type="button" class="btn line" onClick={() => store.run(add)}>{list.length === 0 ? none : 'Noch ein Ordner'}</button>
    </>
  );
}

/** Work that was given to an agent. It goes on while the person does something else. */
export function Jobs() {
  const jobs = agents.s?.jobs ?? [];
  const j = jobs.find((x) => x.id === agents.job);
  if (j) return <One j={j} />;
  return (
    <>
      <div class="dh2">
        <p class="grow">Gib einem Agenten eine Aufgabe und mach etwas anderes. Er sieht dabei deine Notizen und die Postfächer, die du ihm freigegeben hast, aber keine anderen Dateien.</p>
        <button type="button" class="btn pri" onClick={() => store.show({ t: 'job' })}><Icon n="plus" small />Neue Aufgabe</button>
      </div>
      <div class="res pad">
        {jobs.map((x) => (
          <button type="button" class="skl jb" onClick={() => ((agents.job = x.id), store.bump())}>
            <b>{x.title}</b>
            <span class={`js-${x.state === 'läuft' ? 'on' : x.state}`}>{STATE[x.state]}{x.last && `, ${x.last}`}</span>
            <small>{programName(x.agent)}, {when(x.changed)}</small>
          </button>
        ))}
        {jobs.length === 0 && <p class="empty">Noch keine Aufgabe. Ein Beispiel: „Ordne alle Gartennotizen und mach daraus einen Plan für das nächste Jahr.“</p>}
      </div>
    </>
  );
}

function One({ j }: { j: JobLine }) {
  const asked = useAsk(() => call('job', j.id), [j.id, j.changed]);
  const all = asked?.id === j.id ? asked : null;
  const tab = agents.s?.tabs.find((t) => t.job === j.id);
  const back = (): void => ((agents.job = ''), store.bump());
  const remove = async (): Promise<void> => {
    const yes = await store.ask({ title: 'Aufgabe löschen?', text: 'Der Auftrag und die Schritte verschwinden aus der Liste. Notizen, die dabei entstanden sind, bleiben.', ok: 'Löschen' });
    if (yes === null) return;
    await call('jobRemove', j.id);
    back();
  };
  return (
    <div class="res job">
      <div class="jh">
        <button type="button" class="btn ic" aria-label="Zurück zur Liste" onClick={back}><Icon n="left" /></button>
        <h2>{j.title}</h2>
        {j.state === 'läuft' && tab && <button type="button" class="btn line" onClick={() => store.run(() => call('jobStop', j.id))}>Anhalten</button>}
        {j.mine && j.state !== 'läuft' && <button type="button" class="btn pri" onClick={() => store.run(() => call('jobStart', j.id))}>{j.state === 'fertig' ? 'Noch einmal' : 'Weitermachen'}</button>}
        {tab && <button type="button" class="btn line" onClick={() => agents.go(tab.id)}>Sitzung ansehen</button>}
        <button type="button" class="btn ic" aria-label="Aufgabe löschen" onClick={() => store.run(remove)}><Icon n="bin" /></button>
      </div>
      <p class="muted">{programName(j.agent)}, {STATE[j.state]}. Begonnen {when(j.created)}.{j.mine ? ` ${WRITE_NAMES[j.write]}${j.folders.length > 0 ? `, nur in ${j.folders.map(folderText).join(', ')}` : ''}.` : ' Von einem Agenten außerhalb gemeldet.'}</p>
      {j.mine && all && <blockquote class="order">{all.text}</blockquote>}
      {j.note && <button type="button" class="filechip" onClick={() => store.run(() => store.open(j.note ?? ''))}><Icon n="files" small />Ergebnis: {titleOf(j.note)}</button>}
      {tab?.state === 'wartet' && <div class="bar"><Icon n="warn" small /><span>Der Agent hat eine Frage. Sie steht in seiner Sitzung.</span><button type="button" class="btn line" onClick={() => agents.go(tab.id)}>Antworten</button></div>}
      <ol class="steps">
        {all?.steps.map((s) => <li><Icon n={s.who === 'du' ? 'pen' : 'check'} small /><span>{s.text}</span><time title={stamp(s.time)}>{when(s.time)}</time></li>)}
        {j.state === 'läuft' && <li class="now"><Icon n="again" small /><span>{j.last === '' ? 'Der Agent liest den Auftrag. Fragt Claude beim ersten Mal nach dem Ordner, antworte in seiner Sitzung.' : 'Arbeitet weiter …'}</span></li>}
      </ol>
    </div>
  );
}

/** The order for an agent. */
export function NewJob({ close }: { close: () => void }) {
  const can = agents.programs?.filter((p) => p.jobs && p.found) ?? [];
  const [text, setText] = useState('');
  const [agent, setAgent] = useState(can[0]?.id ?? '');
  const [write, setWrite] = useState<Write>('nie');
  const [folders, setFolders] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const limit = agents.s?.access.find((a) => a.id === agent)?.write;
  const go = (): void => {
    setBusy(true);
    store.run(async () => {
      try {
        const id = await call('jobCreate', { text, agent, write, folders });
        await agents.refresh();
        close();
        agents.page = 'aufgaben';
        agents.job = id;
        store.showAgent();
      } finally {
        setBusy(false);
      }
    });
  };
  if (can.length === 0)
    return (
      <Pop cls="dlg small" label="Neue Aufgabe" close={close}>
        <div class="dh3"><h3>Neue Aufgabe</h3></div>
        <div class="db"><p class="lead">Dafür brauchst du Claude Code oder OpenAI Codex auf diesem Rechner. Beides richtest du mit einem Klick ein.</p></div>
        <div class="df"><button type="button" class="btn line" onClick={close}>Abbrechen</button><button type="button" class="btn pri" onClick={() => store.show({ t: 'settings', at: 'agenten' })}>Agenten einrichten</button></div>
      </Pop>
    );
  return (
    <Pop cls="dlg" label="Neue Aufgabe" close={close}>
      <form onSubmit={(e) => (e.preventDefault(), go())}>
        <div class="dh3"><h3>Neue Aufgabe</h3></div>
        <div class="db">
          <label for="jobtext">Was soll der Agent tun?</label>
          <textarea id="jobtext" class="in wide area" data-first rows={6} value={text} placeholder="Zum Beispiel: Ordne alle Gartennotizen und mach daraus einen Plan für das nächste Jahr. Lösche nichts." onInput={(e) => setText(e.currentTarget.value)} />
          <div class="opt"><span>Wer</span><Seg label="Agent" value={agent} items={can.map((p) => ({ id: p.id, name: p.name }))} set={setAgent} /></div>
          <div class="opt"><span>Darf</span><Seg label="Rechte" value={write} items={WRITE_ITEMS.filter((w) => w.id !== 'frei')} set={setWrite} /></div>
          <div class="opt"><span>Wo</span>
            <Folders list={folders} set={setFolders} ask="Welchen Ordner darf der Agent sehen?" none="Alle Notizen" />
          </div>
          <p class="note-s">{write === 'nie' ? 'Der Agent ändert nichts. Was er herausfindet, steht danach in dieser Aufgabe.' : limit === 'nie' ? 'Dieses Programm darf trotzdem nur lesen, denn so ist es unter Einstellungen, Agenten festgelegt.' : 'Vor jeder Änderung fragt er dich. Der alte Stand der Notiz bleibt im Verlauf.'} Was der Agent liest, geht an seinen Anbieter.</p>
        </div>
        <div class="df"><button type="button" class="btn line" onClick={close}>Abbrechen</button><button type="submit" class="btn pri" disabled={busy || !text.trim()}>Los</button></div>
      </form>
    </Pop>
  );
}
