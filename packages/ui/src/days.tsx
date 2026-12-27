import { LANG, periodicPath } from '@backsaide/core';
import type { Agenda } from '@backsaide/service';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { dayKey, EventRow, NewTask, rowKey, TaskRow, useAgenda } from './agenda.js';
import { call } from './bridge.js';
import { Icon } from './icons.js';
import { Pop } from './parts.js';
import { store } from './store.js';

const month = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
const full = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const WEEK = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
/** Lines that fit into one day. */
const LINES = 2;

/** Six weeks from the Monday before the first of the month. */
export function monthDays(first: Date): Date[] {
  const lead = (first.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), 1 - lead + i));
}

function NewEvent({ day }: { day: string }) {
  const [title, set] = useState('');
  const [time, setTime] = useState('');
  const add = (): void =>
    store.run(async () => {
      if (!title.trim()) return;
      await call('eventAdd', title, day, time || null);
      set('');
      setTime('');
    });
  return (
    <form class="tka" onSubmit={(e) => (e.preventDefault(), add())}>
      <input class="in" value={title} maxLength={200} aria-label="Neuer Termin" placeholder="Neuer Termin" onInput={(e) => set(e.currentTarget.value)} />
      <input class="in" type="time" value={time} aria-label="Uhrzeit des Termins" onInput={(e) => setTime(e.currentTarget.value)} />
      <button type="submit" class="btn line" disabled={!title.trim()}>Eintragen</button>
    </form>
  );
}

/** Daily notes, appointments and tasks by month; the chosen day stands below. */
export function Days({ close }: { close: () => void }) {
  const [first, set] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [chosen, pick] = useState(() => new Date());
  useEffect(() => store.needList(), []);
  const a = useAgenda();
  const n = store.home?.settings.notes;
  const there = useMemo(() => new Set(store.listing?.notes.map((x) => x.path)), [store.listing]);
  const by = useMemo(() => {
    const m = new Map<string, Agenda>();
    const at = (d: string): Agenda => {
      const x = m.get(d) ?? { events: [], tasks: [] };
      m.set(d, x);
      return x;
    };
    for (const e of a?.events ?? []) at(e.day).events.push(e);
    for (const t of a?.tasks ?? []) if (t.day) at(t.day).tasks.push(t);
    return m;
  }, [a]);
  const today = new Date().toDateString();
  const go = (step: number): void => set(new Date(first.getFullYear(), first.getMonth() + step, 1));
  const has = (d: Date): boolean => {
    const p = n && periodicPath(d, { format: n.dailyFormat, folder: n.dailyFolder, template: '' }, LANG);
    return !!p && there.has(p);
  };
  const key = dayKey(chosen);
  const day = by.get(key);
  const note = (d: Date): void => store.run(() => store.daily(d.getTime()));
  return (
    <Pop cls="dlg days" label="Kalender" close={close}>
      <div class="dh3">
        <h3>{month.format(first)}</h3>
        <button type="button" class="btn ic" aria-label="Voriger Monat" onClick={() => go(-1)}><Icon n="left" /></button>
        <button type="button" class="btn line" onClick={() => (pick(new Date()), set(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))}>Heute</button>
        <button type="button" class="btn ic" aria-label="Nächster Monat" onClick={() => go(1)}><Icon n="right" /></button>
        <button type="button" class="btn line" onClick={() => store.show({ t: 'tasks' })}><Icon n="task" small />Aufgaben</button>
        <button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button>
      </div>
      <div class="db">
        <div class="cal">
          {WEEK.map((w) => <span class="wd">{w}</span>)}
          {/* A last week that belongs to the next month alone only takes the room of what stands below. */}
          {monthDays(first).filter((_d, i, all) => i < 35 || all[35]?.getMonth() === first.getMonth()).map((d) => {
            const own = has(d);
            const x = by.get(dayKey(d));
            const lines = [...(x?.events.map((e) => (e.time ? `${e.time} ${e.title}` : e.title)) ?? []), ...(x?.tasks.map((t) => t.text) ?? [])];
            const cls = `${d.getMonth() === first.getMonth() ? '' : ' out'}${d.toDateString() === today ? ' now' : ''}${dayKey(d) === key ? ' on' : ''}`;
            return (
              <button type="button" class={`day${cls}`} aria-pressed={dayKey(d) === key} aria-label={`${full.format(d)}${own ? ', Notiz vorhanden' : ''}${lines.length > 0 ? `, ${lines.length} Einträge` : ''}`} {...(d.toDateString() === today ? { 'data-first': true } : {})} onClick={() => pick(d)} onDblClick={() => note(d)}>
                <b>{d.getDate()}{own && <Icon n="files" small />}</b>
                {lines.slice(0, LINES).map((l) => <span>{l}</span>)}
                {lines.length > LINES && <small class="more">+{lines.length - LINES}</small>}
                {lines.length > 0 && <small class="count">{lines.length}</small>}
              </button>
            );
          })}
        </div>
        <div class="dayh">
          <h4>{full.format(chosen)}</h4>
          <button type="button" class="btn line" onClick={() => note(chosen)}>{has(chosen) ? 'Tagesnotiz öffnen' : 'Tagesnotiz anlegen'}</button>
        </div>
        <ul class="tk2">
          {day?.events.map((e) => <EventRow key={e.path} e={e} />)}
          {day?.tasks.map((t) => <TaskRow key={rowKey(t, day.tasks)} t={t} dated={false} />)}
        </ul>
        {!day && <p class="muted">Kein Termin und keine Aufgabe an diesem Tag.</p>}
        <NewEvent key={`e${key}`} day={key} />
        <NewTask key={`t${key}`} day={key} />
      </div>
    </Pop>
  );
}
