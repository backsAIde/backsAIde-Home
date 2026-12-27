import type { Limits, Counted, Overview } from '@backsaide/service';
import { formatDate, titleOf } from '@backsaide/core';
import { useEffect, useState } from 'preact/hooks';
import { actions } from './actions.js';
import { agents } from './agent-store.js';
import { call, desk } from './bridge.js';
import { comes, many, num, when } from './format.js';
import { Icon } from './icons.js';
import { Reading } from './read.js';
import { store, useAsk } from './store.js';
import { tasksOf, tick } from './tasks.js';

/** The day at a glance: briefing, tasks of today, what the subscription still gives. */
export function Today() {
  const [again, ask] = useState(0);
  const o = useAsk(() => call('agentOverview'), [store.rev, again]);
  const c = useAsk(() => call('agentCounted'), [again]);
  useEffect(() => {
    const t = setInterval(() => ask((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  if (!o) return <p class="empty" role="status">Sieht nach …</p>;
  return (
    <div class="res today">
      <Briefing o={o} />
      <Tasks path={o.today} />
      <Use c={c} limits={agents.s?.limits ?? null} />
      <Sent />
      <Github />
    </div>
  );
}

function Briefing({ o }: { o: Overview }) {
  const [chosen, pick] = useState('');
  const path = o.briefings.includes(chosen) ? chosen : (o.briefings[0] ?? '');
  const n = useAsk(() => (path ? call('read', path) : Promise.resolve(null)), [path, store.rev]);
  const today = formatDate(new Date(), 'YYYY-MM-DD');
  const older = async (): Promise<void> => {
    const p = await store.pick({ title: 'Ältere Briefings', hint: 'Datum suchen', items: o.briefings.map((b) => ({ id: b, name: titleOf(b) })) });
    if (p) pick(p);
  };
  const goOn = (): Promise<void> => agents.tell(`Lies die Notiz „${path}“ aus backsAIde Home und geh sie Punkt für Punkt mit mir durch. Fang mit dem Wichtigsten an.`);
  return (
    <section>
      <div class="sh"><h3>Briefing{path ? ` vom ${titleOf(path).split('-').reverse().join('.')}` : ''}</h3>
        {o.briefings.length > 1 && <button type="button" class="btn" onClick={() => store.run(older)}><Icon n="hist" small />Ältere</button>}
        {path && <button type="button" class="btn line" onClick={() => store.run(goOn)}>Hiermit weiterarbeiten</button>}
        {titleOf(path) !== today && <button type="button" class="btn pri" onClick={() => store.run(() => agents.run('morgen-briefing'))}>Für heute erstellen</button>}
      </div>
      {n && n.path === path ? <Reading text={n.text} on={actions(path)} /> : !path && <p class="muted">Noch kein Briefing. Claude stellt es aus deinen Aufgaben und Notizen zusammen und legt es im Ordner „Briefings“ ab. Dafür muss der Skill eingerichtet sein: unter „Skills“, „Mitgelieferte einrichten“.</p>}
    </section>
  );
}

/** Tasks of the daily note. A click ticks them off in the note itself. */
function Tasks({ path }: { path: string | null }) {
  const n = useAsk(() => (path ? call('read', path) : Promise.resolve(null)), [path, store.rev]);
  const tasks = n ? tasksOf(n.text) : [];
  const all = tasks?.length ?? 0;
  const done = tasks?.filter((t) => t.mark !== ' ').length ?? 0;
  const check = (i: number): void =>
    store.run(async () => {
      const root = store.home?.vault?.path;
      const next = n && tick(n.text, i);
      if (n && next && root) await call('write', n.path, next, n.hash, root);
      else store.say('Diese Aufgabe lässt sich hier nicht abhaken. Öffne bitte die Tagesnotiz.');
    });
  return (
    <section>
      <div class="sh"><h3>Aufgaben von heute</h3>
        {all > 0 && <><span class="meter wide"><i style={{ width: `${(100 * done) / all}%` }} /></span><span>{done} von {all}</span></>}
        <button type="button" class="btn line" onClick={() => store.run(() => store.daily(Date.now()))}>{path ? 'Tagesnotiz öffnen' : 'Tagesnotiz anlegen'}</button>
      </div>
      {all > 0 ? (
        <ul class="tks">{tasks?.map(({ mark, text }, i) => { const on = mark !== ' '; return <li class={on ? 'done' : ''}><button type="button" role="checkbox" aria-checked={on} aria-label={text} class={on ? 'cb on' : 'cb'} onClick={() => check(i)}>{on && <Icon n="check" />}</button><span>{text}</span></li>; })}</ul>
      ) : (
        <p class="muted">{tasks === null ? 'Diese Tagesnotiz ist zu verschachtelt, um ihre Aufgaben hier zu zeigen. Öffne sie bitte.' : path ? 'In der Tagesnotiz steht noch keine Aufgabe.' : 'Es gibt für heute noch keine Tagesnotiz.'}</p>
      )}
    </section>
  );
}

const Bar = ({ name, used, resets }: { name: string; used: number; resets: number }) => (
  <div class="lim"><span>{name}</span><span class={used >= 80 ? 'meter wide full' : 'meter wide'}><i style={{ width: `${Math.min(100, used)}%` }} /></span><b>{Math.round(used)} %</b><small>neu {comes(resets)}</small></div>
);

function Use({ c, limits }: { c: Counted | null; limits: Limits | null }) {
  const u = c?.use;
  return (
    <section>
      <div class="sh"><h3>Verbrauch bei Claude</h3></div>
      {limits?.five && <Bar name="5 Stunden" used={limits.five.used} resets={limits.five.resets} />}
      {limits?.week && <Bar name="Woche" used={limits.week.used} resets={limits.week.resets} />}
      {!limits && <p class="muted">Wie viel von deinem Abo verbraucht ist, meldet Claude Code nach der ersten Antwort in einer Sitzung.</p>}
      {!u && <p class="muted" role="status">Zählt …</p>}
      {u && <p>{u.answers === 0 ? `Seit ${when(u.since)} keine Antworten.` : `Seit ${when(u.since)}: ${many(u.answers, 'Antwort', 'Antworten')}, ${num(u.output)} Tokens geschrieben, ${num(u.input)} neu gelesen, ${num(u.cached)} aus dem Zwischenspeicher.`}</p>}
      {u && u.models.length > 1 && <p class="muted">{u.models.map((m) => `${m.name}: ${num(m.tokens)}`).join(', ')}</p>}
      {c && <p class="muted">Gezählt aus den Protokollen von Claude Code auf diesem Rechner. {many(c.counts.skills, 'Skill', 'Skills')}, {many(c.counts.agents, 'Agent', 'Agenten')}, {many(c.counts.commands, 'eigener Befehl', 'eigene Befehle')}, {many(c.counts.plugins, 'Plugin', 'Plugins')}.</p>}
    </section>
  );
}

function Sent() {
  const sent = agents.s?.sent.slice(0, 8) ?? [];
  if (sent.length === 0) return null;
  return (
    <section>
      <div class="sh"><h3>Zuletzt gesendet</h3></div>
      <div class="chl tall">{sent.map((x) => <button type="button" title="Noch einmal senden" onClick={() => store.run(() => (x.text.startsWith('/') && !x.text.includes(' ') ? agents.run(x.text.slice(1)) : agents.tell(x.text)))}><Icon n="again" small /><span>{x.text}</span><small>{when(x.time)}</small></button>)}</div>
    </section>
  );
}

function Github() {
  const on = agents.s?.news === true;
  const [again, ask] = useState(0);
  const n = useAsk(() => (on ? call('agentNews', again > 0) : Promise.resolve(null)), [on, again]);
  if (!on) return null;
  return (
    <section>
      <div class="sh"><h3>Neues von GitHub</h3>{n && <><small class="muted">{when(n.time)}</small><button type="button" class="btn line" onClick={() => ask(again + 1)}>Neu holen</button></>}</div>
      {n?.groups.map((g) => (
        <>
          <h4>{g.title}</h4>
          {g.repos.map((r) => <button type="button" class="skl" onClick={() => store.run(() => desk('openLink', r.url))}><b>{r.name}</b><span>{r.text}</span><small>{num(r.stars)} Sterne, {when(r.updated)}</small></button>)}
        </>
      ))}
    </section>
  );
}
