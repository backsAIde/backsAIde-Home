import type { Callable, Place, TabView } from '@backsaide/service';
import { titleOf } from '@backsaide/core';
import { useEffect, useState } from 'preact/hooks';
import { agents, type AgentPage } from './agent-store.js';
import { Jobs } from './agent-jobs.js';
import { Today } from './agent-today.js';
import { call, desk } from './bridge.js';
import { num } from './format.js';
import { Icon } from './icons.js';
import { GetProgram } from './agent-settings.js';
import { Who } from './ask-all.js';
import { Menu, Pop, Row, Seg, type Item } from './parts.js';
import { Splitter } from './splitter.js';
import { store } from './store.js';
import { dictate } from './talk.js';
import { marked, Term, typeInto } from './terminal.js';

const PAGES: { id: AgentPage; name: string }[] = [
  { id: 'sitzungen', name: 'Sitzungen' },
  { id: 'aufgaben', name: 'Aufgaben' },
  { id: 'heute', name: 'Heute' },
  { id: 'skills', name: 'Skills' },
];
const STATES: Record<TabView['state'], string> = { läuft: 'bereit', arbeitet: 'arbeitet', wartet: 'wartet auf dich', beendet: 'beendet', ruht: 'ruht' };
/** As Claude Code calls them, and as people understand them. */
const MODES: Record<string, string> = { default: 'fragt vorher', manual: 'fragt vorher', acceptEdits: 'ändert Dateien frei', plan: 'plant nur', auto: 'entscheidet selbst', dontAsk: 'nur Erlaubtes', bypassPermissions: 'ohne Rückfragen' };
const EFFORTS = [['low', 'niedrig'], ['medium', 'mittel'], ['high', 'hoch'], ['xhigh', 'sehr hoch'], ['max', 'höchste']] as const;

/** The agents: conversations, work given to them, the day at a glance, and their skills. */
export function AgentView() {
  useEffect(() => store.run(() => agents.know()), []);
  const s = agents.s;
  if (!s) return <div class="ag" />;
  return (
    <div class="ag">
      <div class="agh">
        <Seg label="Bereich" value={agents.page} items={PAGES} set={(p) => agents.show(p)} />
        {agents.page === 'sitzungen' && <Tabs />}
        <span class="sp" />
        {store.note && <button type="button" class="btn ic" aria-label={store.agentFull ? 'Notiz darüber zeigen' : 'Notiz ausblenden'} title={store.agentFull ? 'Notiz darüber zeigen' : 'Notiz ausblenden'} onClick={() => ((store.agentFull = !store.agentFull), store.bump())}><Icon n={store.agentFull ? 'down' : 'up'} /></button>}
        <button type="button" class="btn ic" aria-label="Agenten einstellen" title="Agenten einstellen" onClick={() => store.show({ t: 'settings', at: 'agenten' })}><Icon n="sliders" /></button>
        <button type="button" class="btn ic" aria-label="Agenten schließen" title="Agenten schließen. Sie arbeiten weiter." onClick={() => store.hideAgent()}><Icon n="x" /></button>
      </div>
      {agents.page === 'sitzungen' ? <Sessions /> : agents.page === 'aufgaben' ? <Jobs /> : agents.page === 'heute' ? <Today /> : <Skills />}
    </div>
  );
}

function newItems(): (Item | null)[] {
  const can = agents.programs?.filter((p) => p.found && p.startable) ?? [];
  const start = (id: string, place: Place): (() => void) => () => store.run(() => agents.open(id, place));
  const claude = can.some((p) => p.id === 'claude');
  const project = async (): Promise<void> => {
    const known = agents.s?.projects ?? [];
    const dir = known.length === 0 ? '' : await store.pick({ title: 'In welchem Ordner?', hint: 'Ordner suchen', items: [{ id: '', name: 'Anderen Ordner wählen …' }, ...known.map((d) => ({ id: d, name: d }))] });
    if (dir === null) return;
    const chosen = dir || (await desk('agentProject'));
    if (chosen) await agents.open('claude', { at: 'projekt', dir: chosen });
  };
  const own = async (): Promise<void> => {
    if (!agents.files) await agents.readFiles();
    const all = agents.files?.agents ?? [];
    if (all.length === 0) return store.say('Du hast in Claude Code noch keine eigenen Agenten.');
    const sub = await store.pick({ title: 'Mit welchem Agenten?', hint: 'Agenten suchen', items: all.map((a) => ({ id: a.name, name: a.text ? `${a.name}: ${a.text}` : a.name })) });
    if (sub) await agents.open('claude', { at: 'agenten' }, sub);
  };
  return [
    ...can.map((p) => ({ name: p.name, icon: 'agent' as const, run: start(p.id, { at: 'agenten' }) })),
    ...(claude
      ? [
          null,
          { name: 'Claude im Notizordner', icon: 'files' as const, run: start('claude', { at: 'notizen' }) },
          { name: 'Claude im leeren Ordner', icon: 'folder' as const, run: start('claude', { at: 'eigener' }) },
          { name: 'Claude in einem Projekt …', icon: 'folder' as const, run: () => store.run(project) },
          { name: 'Claude als eigener Agent …', icon: 'star' as const, run: () => store.run(own) },
        ]
      : []),
    ...(can.length > 0 ? [null] : []),
    { name: 'Programm hinzufügen …', icon: 'plus', run: () => store.show({ t: 'settings', at: 'agenten' }) },
  ];
}

function Tabs() {
  const tabs = agents.s?.tabs ?? [];
  const rename = async (t: TabView): Promise<void> => {
    const name = await store.ask({ title: 'Sitzung umbenennen', label: 'Name', value: t.title, ok: 'Umbenennen' });
    if (name !== null) await call('tabRename', t.id, name);
  };
  return (
    <div class="tabl">
      {tabs.map((t, i) => (
        <span class={t.id === agents.tab || t.id === agents.beside ? 'tab on' : 'tab'}>
          <button type="button" title={`${t.title}, ${STATES[t.state]}. ${i < 9 ? `Strg ${i + 1} wechselt hierher. ` : ''}Doppelklick benennt um.`} onClick={() => agents.go(t.id)} onDblClick={() => store.run(() => rename(t))}>
            <i class={`dot d-${t.state === 'läuft' ? 'da' : t.state}`} />
            <Who agent={t.agent} />
            <span>{t.title}</span>
          </button>
          <button type="button" class="btn ic" aria-label={`„${t.title}“ schließen`} onClick={() => store.run(() => agents.close(t))}><Icon n="x" small /></button>
        </span>
      ))}
      <Menu items={newItems()} cls="btn" label="Neue Sitzung"><Icon n="plus" small />Neu</Menu>
      <button type="button" class="btn" title="Eine Frage an mehrere Modelle zugleich" onClick={() => store.show({ t: 'ask' })}><Icon n="forward" small />Alle fragen</button>
    </div>
  );
}

function Sessions() {
  const s = agents.s;
  const t = agents.current;
  if (!s) return null;
  if (!t) return <Welcome />;
  const second = s.tabs.find((x) => x.id === agents.beside);
  return (
    <>
      <Tools t={t} />
      <div class={second ? 'terms two' : 'terms'} style={{ '--split': store.home?.settings.appearance.pair ?? 50 }}>
        <One t={t} front />
        {second && <One t={second} front={false} />}
        {second && <Splitter label="Breite der beiden Sitzungen" upright value={store.home?.settings.appearance.pair ?? 50} usual={50} set={(pair) => store.setAppearance({ pair })} />}
      </div>
    </>
  );
}

function One({ t, front }: { t: TabView; front: boolean }) {
  const look = agents.s?.terminal;
  const rests = t.state === 'ruht' || t.state === 'beendet';
  if (!look) return null;
  return (
    <div class="one">
      {t.state === 'ruht' ? <div class="term" /> : <Term key={t.id} id={t.id} look={look} front={front} />}
      {t.state === 'wartet' && <Answer id={t.id} />}
      {rests && (
        <div class="bar endb">
          <Icon n={t.state === 'ruht' ? 'clock' : 'check'} small />
          <span>{t.state === 'ruht' ? 'Dieses Gespräch ist von letztem Mal.' : t.agent === 'install' ? (t.code === 0 ? 'Die Installation ist fertig. Als Nächstes kannst du das Programm starten.' : `Die Installation ist nicht durchgelaufen (Meldung ${t.code}). Oben steht, warum.`) : `Beendet${t.code ? ` (Meldung ${t.code})` : ''}.`}</span>
          {t.agent === 'install' ? <button type="button" class="btn line" onClick={() => store.show({ t: 'settings', at: 'agenten' })}>Zu den Programmen</button> : <button type="button" class="btn pri" onClick={() => store.run(() => agents.resume(t.id))}>{t.state === 'ruht' ? 'Fortsetzen' : t.resumes || t.job ? 'Weitermachen' : 'Neu starten'}</button>}
        </div>
      )}
    </div>
  );
}

/** Claude waits in a list of choices: the keys for it, for whoever would rather click. */
function Answer({ id }: { id: string }) {
  const key = (name: string, data: string, label = name) => <button type="button" class="btn line" aria-label={label} title={label} onClick={() => store.run(() => call('tabWrite', id, data))}>{name}</button>;
  return (
    <div class="bar endb">
      <Icon n="warn" small />
      <span>Der Agent wartet auf deine Antwort.</span>
      {key('↑', '\x1b[A', 'Eins nach oben')}
      {key('↓', '\x1b[B', 'Eins nach unten')}
      {key('Bestätigen', '\r')}
      {key('Abbrechen', '\x1b')}
    </div>
  );
}

/** Puts an answer into another conversation. It is not sent: the person says what is to be done with it. */
async function handOver(from: TabView, to: TabView): Promise<void> {
  const text = (marked(from.id) || (await call('lastAnswer', from.id)) || '').trim();
  if (!text) return store.say(from.agent === 'claude' ? 'Hier gibt es noch keine Antwort zum Weitergeben.' : 'Markiere zuerst mit der Maus, was du weitergeben willst.');
  // Looked up anew each time: it may have begun to ask while the answer was fetched.
  const asks = (): boolean => agents.s?.tabs.find((x) => x.id === to.id)?.state === 'wartet' && (store.say(`${to.title} hat gerade eine Frage an dich. Beantworte sie bitte zuerst.`), true);
  if (asks()) return;
  agents.go(to.id);
  agents.beside = from.id;
  store.bump();
  // The other terminal may only just be drawn.
  setTimeout(() => !asks() && typeInto(to.id, `Das hat ${from.title} geantwortet:\n\n${text.slice(0, 60_000)}\n\n`), 200);
}

/** Everything that is set in a conversation, with one click. */
function Tools({ t }: { t: TabView }) {
  const s = t.status;
  const live = t.state !== 'ruht' && t.state !== 'beendet';
  const send = (text: string) => (): void => store.run(() => call('tabSay', t.id, text));
  const others = agents.s?.tabs.filter((x) => x.id !== t.id) ?? [];
  const n = store.note;
  const context = s?.context ?? null;
  return (
    <div class="agt">
      {t.agent === 'claude' && live && (
        <>
          <Menu label="Modell" title="Modell wechseln" items={[...['opus', 'sonnet', 'haiku'].map((m) => ({ name: m[0]?.toUpperCase() + m.slice(1), run: send(`/model ${m}`) })), null, { name: 'Alle Modelle ansehen', run: send('/model') }]}><Icon n="agent" small />{s?.model || 'Modell'}<Icon n="down" small /></Menu>
          <Menu label="Denkstufe" title="Wie gründlich Claude nachdenkt" items={EFFORTS.map(([id, name]) => ({ name, on: s?.effort === id, run: send(`/effort ${id}`) }))}>Denkt {EFFORTS.find(([id]) => id === s?.effort)?.[1] ?? 'normal'}<Icon n="down" small /></Menu>
          <button type="button" class="btn" title="Weiterschalten, was Claude ohne Rückfrage darf (Umschalt Tab)" onClick={() => store.run(() => call('tabWrite', t.id, '\x1b[Z'))}><Icon n="lock" small />{MODES[s?.mode ?? ''] ?? 'Rückfragen'}</button>
          <Menu label="Kontext" title={s?.tokens ? `${num(s.tokens)} Tokens im Gespräch` : 'Wie voll das Gespräch ist'} items={[{ name: 'Gespräch zusammenfassen (macht Platz)', run: send('/compact') }, { name: 'Genau ansehen', run: send('/context') }, { name: 'Neu anfangen', run: send('/clear') }]}>
            <span class={context !== null && context >= 80 ? 'meter full' : 'meter'}><i style={{ width: `${Math.min(100, context ?? 0)}%` }} /></span>Kontext {context === null ? '' : `${Math.round(context)} %`}
          </Menu>
          <button type="button" class="btn wo" aria-label="Befehle" title="Befehle" onClick={() => store.show({ t: 'commands' })}><Icon n="list" small /><span>Befehle</span></button>
          <button type="button" class="btn" title="Hält Claude an (Esc)" onClick={() => store.run(() => call('tabWrite', t.id, '\x1b'))}><Icon n="x" small />Anhalten</button>
        </>
      )}
      {t.agent !== 'claude' && t.agent !== 'install' && live && <button type="button" class="btn" title="Zeigt die Auswahl der Modelle in der Sitzung" onClick={send('/model')}><Icon n="agent" small />Modell</button>}
      <span class="sp" />
      {live && t.agent !== 'install' && <button type="button" class="btn wo" aria-label="Hierher diktieren" title="Hierher diktieren (F9)" onClick={() => dictate(t.id)}><Icon n="mic" small /><span>Diktieren</span></button>}
      {others.length > 0 && t.agent !== 'install' && <Menu right cls="btn wo" label="Antwort weitergeben" title={t.agent === 'claude' ? 'Gibt die letzte Antwort oder das Markierte an ein anderes Modell' : 'Gibt das Markierte an ein anderes Modell'} items={others.filter((x) => x.state !== 'ruht' && x.state !== 'beendet').map((x) => ({ name: x.title, run: () => store.run(() => handOver(t, x)) }))}><Icon n="forward" small /><span>Weitergeben</span></Menu>}
      {n && live && <button type="button" class="btn wo" aria-label={`Notiz „${titleOf(n.path)}“ nennen`} title={`Schreibt „${n.path}“ an den Cursor`} onClick={() => typeInto(t.id, `„${n.path}“ `)}><Icon n="files" small /><span>Notiz „{titleOf(n.path)}“ nennen</span></button>}
      {agents.beside ? (
        <button type="button" class="btn" onClick={() => ((agents.beside = ''), store.bump())}><Icon n="split" small />Nur eine zeigen</button>
      ) : (
        others.length > 0 && <Menu right cls="btn wo" title="Daneben" label="Zweite Sitzung daneben" items={others.map((x) => ({ name: x.title, run: () => ((agents.beside = x.id), store.bump()) }))}><Icon n="split" small /><span>Daneben</span></Menu>
      )}
    </div>
  );
}

function Welcome() {
  const p = agents.programs;
  const ready = p?.filter((x) => x.found && x.startable) ?? [];
  const more = p?.filter((x) => !x.found && x.startable && (x.installable || x.page)) ?? [];
  return (
    <div class="page none">
      <h2>Agenten arbeiten mit deinen Notizen</h2>
      <p class="lead">Ein Agent wie Claude oder Codex liest in deinen Notizen nach, schreibt auf, was du ihm sagst, und erledigt Aufgaben. Ändern darf er erst nach deinem Klick, bis du es anders einstellst. Bei seinem Anbieter meldest du dich selbst an. backsAIde Home sieht diese Anmeldung nicht.</p>
      {!p && <p class="muted" role="status">Sieht nach, welche Programme da sind …</p>}
      {p && ready.length === 0 && <button type="button" class="btn pri" onClick={() => store.show({ t: 'settings', at: 'agenten' })}>Agenten einrichten</button>}
      {ready.length > 0 && (
        <div class="big">
          {ready.map((x) => <button type="button" onClick={() => store.run(() => agents.open(x.id))}><Icon n="agent" /><b>{x.name}</b><small>{x.connected || x.jobs ? 'Neue Sitzung' : x.hint}</small></button>)}
        </div>
      )}
      {more.length > 0 && (
        <>
          <h3>Noch nicht auf diesem Rechner</h3>
          <div class="rows">{more.map((x) => <Row icon="agent" name={x.name} text={x.hint}><GetProgram p={x} /></Row>)}</div>
        </>
      )}
      <p class="note-s">Sie arbeiten in einem eigenen Ordner bei deinen Notizen, er heißt „Agenten“. Andere Notizen ändern sie über backsAIde Home. Befehle, die du ihnen im Terminal erlaubst, reichen weiter.</p>
      <p class="note-s">Beim ersten Start fragt Claude, ob du dem Ordner vertraust. Voreingestellt ist dort „No“. Mit Pfeil nach unten kommst du auf „Yes“. Was der Agent liest, geht an seinen Anbieter. Ob der es auch zum Verbessern seiner Modelle nutzt, stellst du in deinem Konto dort ein.</p>
    </div>
  );
}

// ---- skills

const GROUPS: [string, RegExp][] = [
  ['Planen und Notizen', /plan|briefing|notiz|note|obsidian|tag\b|woche|übergabe|handoff|vault|kalender/i],
  ['Nachdenken und Recherche', /recherch|research|council|erklär|search|quelle|scrape|crawl|frage/i],
  ['Gestalten', /design|logo|web|slide|figma|canvas|chart|dataviz|theme/i],
  ['Bild, Ton und Video', /video|audio|image|bild|remotion|ffmpeg|media|foto/i],
  ['Texte und Inhalte', /content|script|titel|hook|text|schreib|social|humaniz|doc|pdf|xlsx|pptx/i],
  ['Programmieren', /code|typescript|flutter|test|debug|api|sql|security|git|deploy|worker|cloudflare|review/i],
];
const groupOf = (c: Callable): string => GROUPS.find(([, r]) => r.test(c.name))?.[0] ?? GROUPS.find(([, r]) => r.test(c.text))?.[0] ?? 'Weitere';

function Skills() {
  const [q, set] = useState('');
  const [kind, pick] = useState<'skills' | 'agents' | 'commands' | 'plugins'>('skills');
  useEffect(() => store.run(() => agents.readFiles()), []);
  const f = agents.files;
  if (!f) return <p class="empty" role="status">Sieht nach …</p>;
  const w = q.trim().toLowerCase();
  const list = kind === 'plugins' ? [] : f[kind].filter((c) => `${c.name} ${c.text}`.toLowerCase().includes(w));
  const groups = new Map<string, Callable[]>(kind === 'skills' ? [...GROUPS.map(([g]): [string, Callable[]] => [g, []]), ['Weitere', []]] : [['', list]]);
  if (kind === 'skills') for (const c of list) groups.get(groupOf(c))?.push(c);
  const install = async (): Promise<void> => {
    const r = await call('agentSkills');
    await agents.readFiles();
    store.say(r.added.length === 0 ? 'Alle acht sind schon da. Es wurde nichts geändert.' : `${r.added.length} Skills eingerichtet${r.kept.length > 0 ? `, ${r.kept.length} waren schon da und bleiben, wie sie sind` : ''}.`);
  };
  const go = (c: Callable): void => store.run(() => (kind === 'agents' ? agents.open('claude', { at: 'agenten' }, c.name) : agents.run(c.name)));
  return (
    <>
      <div class="dh2">
        <label class="si"><Icon n="search" small /><input value={q} placeholder="Skill suchen" aria-label="Skill suchen" onInput={(e) => set(e.currentTarget.value)} /></label>
        <button type="button" class="btn line" title="Rat der Fünf, Erklär mir, Morgen-Briefing, Tag und Woche planen, Übergabe, Recherche, Notiz anlegen" onClick={() => store.run(install)}>Mitgelieferte einrichten</button>
      </div>
      <div class="fl">
        <div class="fs">
          {([['skills', 'Skills', f.skills.length], ['agents', 'Agenten', f.agents.length], ['commands', 'Eigene Befehle', f.commands.length], ['plugins', 'Plugins', f.plugins.length]] as const).map(([id, name, count]) => <button type="button" class={kind === id ? 'fc on' : 'fc'} aria-pressed={kind === id} onClick={() => pick(id)}>{name} {count}</button>)}
        </div>
      </div>
      <div class="res pad">
        {kind === 'plugins' && (f.plugins.length === 0 ? <p class="empty">Keine Plugins. In Claude Code verwaltest du sie mit /plugin.</p> : f.plugins.map((p) => <div class="skl"><b>{p.name}</b><span>{[p.skills && `${p.skills} Skills`, p.agents && `${p.agents} Agenten`, p.commands && `${p.commands} Befehle`].filter(Boolean).join(', ') || 'Erweitert Claude Code selbst'}</span><small>{p.version} {p.market}</small></div>))}
        {[...groups].map(([g, mine]) => mine.length > 0 && (
          <>
            {g && <h4>{g}</h4>}
            {mine.map((c) => <button type="button" class="skl" onClick={() => go(c)}><b>{c.name}</b><span>{c.text}</span><small>{c.from === 'eigene' ? '' : c.from}</small></button>)}
          </>
        ))}
        {kind !== 'plugins' && list.length === 0 && <p class="empty">{w ? 'Nichts gefunden.' : 'Hier ist noch nichts. „Mitgelieferte einrichten“ legt acht nützliche Skills an.'}</p>}
      </div>
    </>
  );
}

// ---- the commands of Claude Code

const COMMANDS: [string, string][] = [
  ['/model', 'Modell wählen'], ['/effort', 'Wie gründlich Claude nachdenkt'], ['/plan', 'Erst planen, dann nach deinem Ja arbeiten'], ['/compact', 'Gespräch zusammenfassen und Platz schaffen'], ['/context', 'Zeigt, was wie viel Platz belegt'],
  ['/clear', 'Neues Gespräch mit leerem Gedächtnis'], ['/resume', 'Früheres Gespräch wieder aufnehmen'], ['/rewind', 'Zu einem früheren Punkt zurückgehen'], ['/branch', 'Gespräch hier verzweigen'], ['/btw', 'Zwischenfrage, die das Gespräch nicht stört'],
  ['/recap', 'Kurze Zusammenfassung der Sitzung'], ['/copy', 'Letzte Antwort in die Zwischenablage'], ['/export', 'Gespräch als Text speichern'], ['/rename', 'Gespräch benennen'], ['/usage', 'Verbrauch und Grenzen deines Abos'],
  ['/status', 'Version, Modell und Konto'], ['/config', 'Einstellungen von Claude Code'], ['/permissions', 'Was Claude ohne Nachfrage darf'], ['/memory', 'Was Claude sich dauerhaft merkt'], ['/skills', 'Alle Skills zeigen'],
  ['/agents', 'Eigene Agenten'], ['/mcp', 'Verbundene Dienste, auch deine Notizen'], ['/plugin', 'Plugins verwalten'], ['/hooks', 'Automatische Abläufe ansehen'], ['/diff', 'Änderungen an Dateien ansehen'],
  ['/doctor', 'Claude Code prüfen und reparieren'], ['/login', 'Bei Anthropic anmelden'], ['/logout', 'Bei Anthropic abmelden'], ['/help', 'Hilfe'],
];

export function Commands({ close }: { close: () => void }) {
  const [q, set] = useState('');
  useEffect(() => { if (!agents.files) store.run(() => agents.readFiles()); }, []);
  const t = agents.current;
  const own = [...(agents.files?.commands ?? []), ...(agents.files?.skills ?? [])].map((c): [string, string] => [`/${c.name}`, c.text]);
  const w = q.trim().toLowerCase();
  const fits = ([a, b]: [string, string]): boolean => `${a} ${b}`.toLowerCase().includes(w);
  const row = ([name, text]: [string, string]) => <button type="button" onClick={() => (close(), t && store.run(() => call('tabSay', t.id, name)))}><b class="mono">{name}</b><span>{text}</span></button>;
  const [a, b] = [COMMANDS.filter(fits), own.filter(fits)];
  return (
    <Pop cls="dlg cmdl" label="Befehle von Claude Code" close={close}>
      <div class="dh3"><h3>Befehle</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        <input class="in wide" data-first placeholder="Befehl suchen" aria-label="Befehl suchen" value={q} onInput={(e) => set(e.currentTarget.value)} />
        {a.length > 0 && <><h4>Von Claude Code</h4><div class="chl tall">{a.map(row)}</div></>}
        {b.length > 0 && <><h4>Deine Befehle und Skills</h4><div class="chl tall">{b.map(row)}</div></>}
        {a.length + b.length === 0 && <p class="muted">Nichts gefunden.</p>}
      </div>
    </Pop>
  );
}
