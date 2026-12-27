import type { AccessState, ProgramState, Write } from '@backsaide/service';
import { useEffect, useState } from 'preact/hooks';
import { agents } from './agent-store.js';
import { Folders, WRITE_ITEMS } from './agent-jobs.js';
import { call, desk } from './bridge.js';
import { when } from './format.js';
import { mail } from './mail-store.js';
import { Field, Row, Seg, Switch } from './parts.js';
import { store } from './store.js';
import { DARK, LIGHT } from './terminal-look.js';

const COPIED = 'Der Schlüssel liegt in der Zwischenablage. backsAIde Home zeigt ihn nicht noch einmal.';

export function AgentSettings() {
  const [open, show] = useState('');
  const again = async (): Promise<void> => (await agents.refresh(), agents.look4programs());
  useEffect(() => store.run(again), []);
  const s = agents.s;
  if (!s) return null;
  const connect = async (p: ProgramState): Promise<void> => {
    const pasted = await desk('agentConnect', p.id);
    await again();
    await store.ask({
      title: `${p.name} ist ${pasted ? 'fast ' : ''}verbunden`,
      text: pasted
        ? `Claude Desktop öffnet jetzt die Erweiterung „backsAIde Home“. Wähle dort „Installieren“ und füge bei „Schlüssel“ mit Strg V ein. ${COPIED}`
        : 'Starte das Programm einmal neu. Danach kennt es deine Notizen. backsAIde Home muss dafür laufen.',
      ok: 'Gut',
      cancel: 'Schließen',
    });
  };
  const other = async (): Promise<void> => {
    const name = await store.ask({ title: 'Anderes Programm', text: 'Jedes Programm, das MCP kann, bekommt so einen eigenen Zugang.', label: 'Name', value: 'Mein Agent', ok: 'Zugang anlegen' });
    if (name === null) return;
    await desk('agentOther', name);
    await agents.refresh();
    await store.ask({ title: 'Zugang angelegt', text: `Die Angaben für die MCP-Einstellungen des Programms liegen in der Zwischenablage: Adresse und Schlüssel. backsAIde Home zeigt den Schlüssel nicht noch einmal.`, ok: 'Gut', cancel: 'Schließen' });
  };
  const others = s.access.filter((a) => a.id.startsWith('x-'));
  return (
    <>
      <p>Ein Agent liest in deinen Notizen und schreibt hinein, so weit du es ihm erlaubst. Was er liest, geht an seinen Anbieter. Ausgenommen sind Modelle, die auf diesem Rechner laufen.</p>
      <div class="rows">
        <Row icon="agent" name="Agenten dürfen zu den Notizen" on={s.on} text={s.problem ? <span class="wa">{s.problem}</span> : s.on ? 'Nur Programme auf diesem Rechner, nur mit eigenem Schlüssel. Aus dem Netz ist nichts erreichbar.' : 'Aus. Kein Programm kommt an deine Notizen.'}>
          <Switch label="Agenten dürfen zu den Notizen" on={s.on} set={(v) => store.run(async () => { try { await call('agentsOn', v); } finally { await agents.refresh(); } })} />
        </Row>
      </div>
      <h4>Programme</h4>
      <div class="rows">
        {!agents.programs && <p class="muted" role="status">Sieht nach, welche Programme da sind …</p>}
        {agents.programs?.map((p) => {
          const a = s.access.find((x) => x.id === p.id);
          return (
            <>
              <Row icon="agent" name={p.name} on={p.connected} text={[p.found ? `Installiert${p.version ? `, Version ${p.version}` : ''}` : 'Nicht auf diesem Rechner', p.connected ? `verbunden${a?.used ? `, zuletzt benutzt ${when(a.used)}` : ''}` : '', p.hint].filter(Boolean).join('. ').replace('.. ', '. ')}>
                {!p.found && <GetProgram p={p} />}
                {p.found && p.startable && <button type="button" class="btn line" onClick={() => store.run(async () => (store.showAgent(), await agents.open(p.id)))}>Starten</button>}
                {p.found && p.connectable && !p.connected && <button type="button" class="btn line" onClick={() => store.run(() => connect(p))}>Verbinden</button>}
                {a && p.found && <button type="button" class="btn line" aria-expanded={open === p.id} onClick={() => show(open === p.id ? '' : p.id)}>Was er darf</button>}
              </Row>
              {a && open === p.id && <Rights a={a} p={p} again={again} />}
            </>
          );
        })}
        {others.map((a) => (
          <>
            <Row icon="key" name={a.name} on text={`Eigener Zugang, angelegt ${a.made ? when(a.made) : ''}${a.used ? `, zuletzt benutzt ${when(a.used)}` : ', noch nicht benutzt'}`}>
              <button type="button" class="btn line" aria-expanded={open === a.id} onClick={() => show(open === a.id ? '' : a.id)}>Was er darf</button>
            </Row>
            {open === a.id && <Rights a={a} p={null} again={again} />}
          </>
        ))}
        <Row icon="plus" name="Anderes Programm" text="Für jedes Programm, das MCP versteht."><button type="button" class="btn line" onClick={() => store.run(other)}>Zugang anlegen</button></Row>
      </div>
      <h4>Aussehen und Technik</h4>
      <div class="rows">
        <Look />
        <Row icon="link" name="Anschluss" text={`Adresse für Programme: http://127.0.0.1:${s.port}/mcp. Nach einer Änderung bitte neu verbinden.`}><Field label="Anschluss" width={90} value={String(s.port)} save={async (v) => (await call('agentsPort', Number(v)), await agents.refresh())} /></Row>
        <Row icon="star" name="Neues von GitHub unter „Heute“" text="Fragt GitHub nach neuen Werkzeugen für Agenten. GitHub sieht dabei deine IP-Adresse, aber nichts aus deinen Notizen."><Switch label="Neues von GitHub" on={s.news} set={(v) => store.run(async () => (await call('agentNewsOn', v), await agents.refresh()))} /></Row>
      </div>
    </>
  );
}

/** The way to a program that is not here: installed by this one, or the page of its maker. */
export function GetProgram({ p }: { p: ProgramState }) {
  if (p.installable) return <button type="button" class="btn line" onClick={() => store.run(() => installAsk(p))}>Installieren</button>;
  return p.page ? <button type="button" class="btn line" title={p.page} onClick={() => store.run(() => desk('openLink', p.page))}>Anleitung des Herstellers</button> : null;
}

export async function installAsk(p: ProgramState): Promise<void> {
  const yes = await store.ask({ title: `${p.name} installieren?`, text: `Windows lädt das Programm mit seinem Paketdienst (winget) von ${p.maker} und installiert es. Damit stimmst du den Bedingungen von ${p.maker} zu. Du siehst dabei zu.`, ok: 'Installieren' });
  if (yes === null) return;
  const id = await call('agentInstall', p.id);
  await agents.refresh();
  store.showAgent();
  agents.go(id);
}

/** How far one program may go. */
function Rights({ a, p, again }: { a: AccessState; p: ProgramState | null; again: () => Promise<void> }) {
  const [key, setKey] = useState('');
  const set = (to: { write?: Write; folders?: string[]; mail?: string[] }): void => store.run(async () => (await call('agentAccess', a.id, to), await agents.refresh()));
  const free = async (): Promise<void> => {
    const yes = await store.ask({ title: 'Ohne Rückfrage schreiben?', text: `${a.name} ändert dann Notizen, ohne zu fragen. Der alte Stand bleibt im Verlauf. E-Mails gehen weiter nur nach deinem Klick hinaus.`, ok: 'Erlauben' });
    if (yes !== null) set({ write: 'frei' });
  };
  const cut = async (): Promise<void> => {
    const yes = await store.ask({ title: `${a.name} trennen?`, text: 'Der Schlüssel gilt sofort nicht mehr. Auch offene Sitzungen kommen dann nicht mehr an die Notizen, bis du sie neu startest.', ok: 'Trennen' });
    if (yes === null) return;
    await call('agentDisconnect', a.id);
    await again();
  };
  const saveKey = (v: string | null): void => store.run(async () => (await call('agentApiKey', a.id, v), setKey(''), await again(), store.say(v === null ? 'Der Schlüssel ist weg.' : 'Der Schlüssel ist gespeichert und gilt für neue Sitzungen.')));
  return (
    <div class="rights">
      <div class="opt"><span>Notizen</span><Seg label="Notizen" value={a.write} items={WRITE_ITEMS} set={(w) => (w === 'frei' ? store.run(free) : set({ write: w }))} /></div>
      <div class="opt"><span>Ordner</span>
        <Folders list={a.folders} set={(folders) => set({ folders })} ask={`Welchen Ordner darf ${a.name} sehen?`} none="Alle, auf einen begrenzen" />
      </div>
      <div class="opt"><span>E-Mail</span>
        {mail.accounts.length === 0 && <span class="muted">Kein Postfach eingerichtet.</span>}
        {mail.accounts.map((m) => <label class="tick"><input type="checkbox" checked={a.mail.includes(m.id)} onChange={(e) => set({ mail: e.currentTarget.checked ? [...a.mail, m.id] : a.mail.filter((x) => x !== m.id) })} />{m.label}</label>)}
      </div>
      {p?.apiKey !== null && p && (
        <form class="opt" onSubmit={(e) => (e.preventDefault(), saveKey(key))}>
          <span>API-Schlüssel</span>
          {p.apiKey ? <><span class="muted">Hinterlegt. Abgerechnet wird über ihn statt über ein Abo.</span><button type="button" class="btn line" onClick={() => saveKey(null)}>Entfernen</button></> : <><input class="in" type="password" autocomplete="off" aria-label="API-Schlüssel" placeholder="Nur wenn du kein Abo nutzt" value={key} onInput={(e) => setKey(e.currentTarget.value)} /><button type="submit" class="btn line" disabled={!key.trim()}>Speichern</button></>}
        </form>
      )}
      {p?.jobs && <p class="note-s">Das gilt für den Weg über backsAIde Home. In einer Sitzung kann der Agent außerdem selbst Dateien öffnen und fragt dabei nach seinen eigenen Regeln. Bei Aufgaben kann er das nicht.</p>}
      {a.connected && <div class="df"><button type="button" class="btn line" onClick={() => store.run(cut)}>Trennen</button></div>}
    </div>
  );
}

function Look() {
  const t = agents.s?.terminal;
  if (!t) return null;
  const c = t.colours ?? DARK;
  const set = (size: number, colours: typeof t.colours): void => store.run(async () => (await call('agentTerminal', size, colours), await agents.refresh()));
  const colour = (name: string, k: keyof typeof DARK) => <label class="colr"><input type="color" value={c[k]} aria-label={name} onChange={(e) => set(t.size, { ...c, [k]: e.currentTarget.value })} />{name}</label>;
  return (
    <>
      <Row icon="text" name="Schriftgröße der Sitzungen">
        <button type="button" class="btn line ic" aria-label="Schrift der Sitzungen kleiner" disabled={t.size <= 9} onClick={() => set(t.size - 1, t.colours)}>−</button>
        <span class="numv" role="status">{t.size}</span>
        <button type="button" class="btn line ic" aria-label="Schrift der Sitzungen größer" disabled={t.size >= 24} onClick={() => set(t.size + 1, t.colours)}>+</button>
      </Row>
      <Row icon="sun" name="Farben der Sitzungen" text="Agenten wählen ihre Farben meist für dunklen Grund.">
        {colour('Grund', 'back')}{colour('Schrift', 'text')}{colour('Cursor', 'cursor')}{colour('Markierung', 'mark')}
        <button type="button" class="btn line" onClick={() => set(t.size, LIGHT)}>Hell</button>
        <button type="button" class="btn line" onClick={() => set(13, null)}>Zurücksetzen</button>
      </Row>
    </>
  );
}
