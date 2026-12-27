import { formatDate, titleOf } from '@backsaide/core';
import type { Agenda, AgendaEvent, AgendaTask } from '@backsaide/service';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { call } from './bridge.js';
import { many } from './format.js';
import { Icon } from './icons.js';
import { Pop } from './parts.js';
import { store, useAsk } from './store.js';

const REPEAT: [string, string][] = [['', 'Nie'], ['every day', 'Jeden Tag'], ['every weekday', 'Montag bis Freitag'], ['every week', 'Jede Woche'], ['every 2 weeks', 'Alle zwei Wochen'], ['every month', 'Jeden Monat'], ['every 3 months', 'Alle drei Monate'], ['every year', 'Jedes Jahr']];
const repeatName = (rule: string): string => REPEAT.find(([id]) => id === rule)?.[1] ?? `„${rule}“`;

export const dayKey = (d: Date): string => formatDate(d, 'YYYY-MM-DD');
const plus = (n: number): string => {
  const d = new Date();
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
const short = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
const shortYear = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
export function dayName(day: string): string {
  if (day === plus(0)) return 'Heute';
  if (day === plus(1)) return 'Morgen';
  if (day === plus(-1)) return 'Gestern';
  const d = new Date(`${day}T00:00`);
  return (d.getFullYear() === new Date().getFullYear() ? short : shortYear).format(d);
}

/** Many changes in a row are one for the eye. */
const WAIT_MS = 120;
/** The name of a daily note is a date and would look like the day the task is due. */
const from = (t: AgendaTask): string => (t.path.startsWith(`${store.home?.settings.notes.dailyFolder || '/'}/`) ? 'Tagesnotiz' : t.title);

/** All open tasks and appointments, asked again whenever a note changed. */
export const useAgenda = (): Agenda | null => useAsk(() => call('agenda'), [store.rev], WAIT_MS);

/** What is typed in an open note goes to disk first: the change is made to the note as it stands there. */
export async function changing(fn: () => Promise<unknown>): Promise<void> {
  await store.save();
  await fn();
}

/** Longest pause between two keys of one date. */
const TYPING_MS = 900;

/** A date that is taken over when it is complete: while it is typed, every key makes another valid day of it. */
function When({ type, label, value, save }: { type: 'date' | 'datetime-local'; label: string; value: string; save: (v: string) => void }) {
  const [v, set] = useState(value);
  const timer = useRef(0);
  const last = useRef(value);
  useEffect(() => {
    set(value);
    last.current = value;
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const done = (x: string): void => {
    clearTimeout(timer.current);
    // A year that is only half there.
    if (x === last.current || (x !== '' && x < '1900')) return;
    last.current = x;
    save(x);
  };
  const typed = (x: string): void => {
    set(x);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => done(x), TYPING_MS);
  };
  return <input class="in" type={type} aria-label={label} value={v} onInput={(e) => typed(e.currentTarget.value)} onBlur={(e) => done(e.currentTarget.value)} />;
}

/** The task whose dates are being changed: with another day it moves to another group and stays open there. */
let editing = '';
/** What a task is known by while the lines above it come and go: another one that moves to its line is not it. */
export const taskKey = (t: AgendaTask): string => `${t.path}\n${t.text}`;
/** Of two that read the same in one note, the line tells them apart. */
export const rowKey = (t: AgendaTask, all: AgendaTask[]): string => (all.some((x) => x !== t && x.path === t.path && x.text === t.text) ? `${taskKey(t)}\n${t.line}` : taskKey(t));

export function TaskRow({ t, dated = true }: { t: AgendaTask; dated?: boolean }) {
  const key = taskKey(t);
  const [open, set] = useState(editing === key);
  const show = (on: boolean): void => {
    editing = on ? key : '';
    set(on);
  };
  // The line as it reads after the last change, before the list has been asked again.
  const raw = useRef(t.raw);
  useEffect(() => void (raw.current = t.raw), [t.raw]);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const change = (to: { due?: string | null; remind?: string | null; repeat?: string | null }): void => {
    const next = tail.current.then(() => changing(async () => void (raw.current = await call('taskChange', t.path, t.line, raw.current, to))));
    tail.current = next.catch(() => undefined);
    store.run(() => next);
  };
  const tick = (): void =>
    store.run(() =>
      changing(async () => {
        const r = await call('taskTick', t.path, t.line, raw.current);
        store.say(r.next ? `Erledigt. Das nächste Mal: ${dayName(r.next)}.` : r.unknown ? `Erledigt. Die Wiederholung „${t.repeat ?? ''}“ kennt backsAIde Home nicht. Eine neue Aufgabe gibt es deshalb nicht.` : 'Erledigt.', { name: 'Notiz öffnen', run: () => store.run(() => store.open(t.path)) });
      }),
    );
  const late = t.day !== null && t.day < plus(0);
  return (
    <li class="tkr">
      <div class="tkl">
        <button type="button" role="checkbox" aria-checked={false} aria-label={`${t.text || 'Aufgabe'} erledigt`} class="cb" onClick={tick} />
        <button type="button" class="tkt" title={`Öffnet „${t.title}“`} onClick={() => store.run(() => store.open(t.path))}><span>{t.text || '(ohne Text)'}</span><small>{from(t)}</small></button>
        {t.priority > 2 && <small class="wa">wichtig</small>}
        {t.repeat && <small title="Wiederholt sich"><Icon n="again" small />{repeatName(t.repeat)}</small>}
        {t.remind && <small title="Erinnerung"><Icon n="clock" small />{dayName(t.remind.slice(0, 10))}{t.remind.length > 10 ? ` ${t.remind.slice(11)}` : ''}</small>}
        {dated && t.day && <small class={late ? 'wa' : ''}>{dayName(t.day)}</small>}
        <button type="button" class="btn ic" aria-expanded={open} aria-label={`Datum und Wiederholung von „${t.text}“`} title="Datum, Wiederholung, Erinnerung" onClick={() => show(!open)}><Icon n="cal" /></button>
      </div>
      {open && (
        <div class="tke">
          <label>Fällig<When type="date" label="Fällig" value={t.due ?? ''} save={(v) => change({ due: v || null })} /></label>
          <button type="button" class="btn line" onClick={() => change({ due: plus(0) })}>Heute</button>
          <button type="button" class="btn line" onClick={() => change({ due: plus(1) })}>Morgen</button>
          <button type="button" class="btn line" onClick={() => change({ due: plus(7) })}>In einer Woche</button>
          <label class="tkg">Wiederholen<select class="in" value={t.repeat ?? ''} onChange={(e) => change({ repeat: e.currentTarget.value || null })}>{t.repeat && !REPEAT.some(([id]) => id === t.repeat) && <option value={t.repeat}>{t.repeat}</option>}{REPEAT.map(([id, name]) => <option value={id}>{name}</option>)}</select></label>
          <label class="tkg">Erinnern<When type="datetime-local" label="Erinnern" value={t.remind ? `${t.remind.slice(0, 10)}T${t.remind.slice(11) || '09:00'}` : ''} save={(v) => change({ remind: v ? v.slice(0, 16).replace('T', ' ') : null })} /></label>
        </div>
      )}
    </li>
  );
}

export const EventRow = ({ e, dated = false }: { e: AgendaEvent; dated?: boolean }) => (
  <li class="tkr"><div class="tkl"><Icon n="cal" small /><button type="button" class="tkt" title={`Öffnet „${e.title}“`} onClick={() => store.run(() => store.open(e.path))}><span>{e.title}</span></button><small>{dated ? `${dayName(e.day)} ` : ''}{e.time ? `${e.time}${e.until ? ` bis ${e.until}` : ''} Uhr` : 'ganzer Tag'}</small></div></li>
);

export function NewTask({ day }: { day: string }) {
  const [text, set] = useState('');
  const [due, setDue] = useState(day);
  const add = (): void =>
    store.run(async () => {
      if (!text.trim()) return;
      await changing(() => call('taskAdd', text, due || null));
      set('');
      store.say('Die Aufgabe steht in der Notiz von heute.');
    });
  return (
    <form class="tka" onSubmit={(e) => (e.preventDefault(), add())}>
      <input class="in" data-first value={text} maxLength={2000} aria-label="Neue Aufgabe" placeholder="Neue Aufgabe" onInput={(e) => set(e.currentTarget.value)} />
      <input class="in" type="date" value={due} aria-label="Fällig am" onChange={(e) => setDue(e.currentTarget.value)} />
      <button type="submit" class="btn line" disabled={!text.trim()}>Hinzufügen</button>
    </form>
  );
}

const SHOWN = 100;
const GROUPS: [string, (t: AgendaTask, today: string, tomorrow: string, week: string) => boolean][] = [
  ['Überfällig', (t, today) => t.day !== null && t.day < today],
  ['Heute', (t, today) => t.day === today],
  ['Morgen', (t, _today, tomorrow) => t.day === tomorrow],
  ['Nächste sieben Tage', (t, _today, tomorrow, week) => t.day !== null && t.day > tomorrow && t.day <= week],
  ['Später', (t, _today, _tomorrow, week) => t.day !== null && t.day > week],
  ['Ohne Datum', (t) => t.day === null],
];

/** Every open task of every note, by the day it is due. */
export function Tasks({ close }: { close: () => void }) {
  const a = useAgenda();
  const today = plus(0);
  const groups = useMemo(() => {
    const tasks = a ? [...a.tasks].sort((x, y) => (x.day ?? '').localeCompare(y.day ?? '') || y.priority - x.priority) : [];
    const [tomorrow, week] = [plus(1), plus(7)];
    return GROUPS.map(([name, fits]): [string, AgendaTask[]] => [name, tasks.filter((t) => fits(t, today, tomorrow, week))]);
  }, [a, today]);
  const events = a?.events.filter((e) => e.day === today) ?? [];
  return (
    <Pop cls="dlg wide" label="Aufgaben" close={close}>
      <div class="dh3"><h3>Aufgaben</h3><button type="button" class="btn line" onClick={() => store.show({ t: 'days' })}><Icon n="cal" small />Kalender</button><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        <NewTask day={plus(0)} />
        {!a && <p class="empty" role="status">Sieht nach …</p>}
        {events.length > 0 && <><h4>Termine heute</h4><ul class="tk2">{events.map((e) => <EventRow key={e.path} e={e} />)}</ul></>}
        {groups.map(([name, mine]) => {
          return mine.length > 0 && (
            <>
              <h4>{name} <small class="muted">{mine.length}</small></h4>
              <ul class="tk2">{mine.slice(0, SHOWN).map((t) => <TaskRow key={rowKey(t, mine)} t={t} dated={name !== 'Heute' && name !== 'Morgen'} />)}</ul>
              {mine.length > SHOWN && <p class="muted">{many(mine.length - SHOWN, 'weitere Aufgabe', 'weitere Aufgaben')}. Gib den älteren ein Datum oder hake sie ab, dann rücken sie auf.</p>}
            </>
          );
        })}
        {a && a.tasks.length === 0 && <p class="empty">Keine offene Aufgabe. Aufgaben aus allen Notizen stehen hier, sobald eine Zeile mit „- [ ]“ beginnt.</p>}
      </div>
    </Pop>
  );
}

const WHY = { termin: () => 'Wiedervorlage', jahr: (t: number) => `Von diesem Tag im Jahr ${new Date(t).getFullYear()}`, lange: () => 'Lange nicht gesehen' };

/** On the first page: notes worth seeing again. */
export function SeeAgain() {
  const on = store.home?.settings.appearance.again === true;
  const list = useAsk(() => (on ? call('again') : Promise.resolve([])), [store.rev, on], WAIT_MS);
  if (!on || !list || list.length === 0) return null;
  return (
    <section class="agn" aria-label="Wiedersehen">
      <h4>Wiedersehen</h4>
      {list.map((n) => (
        <div class="agr">
          <button type="button" class="tkt" onClick={() => store.run(() => store.open(n.path))}><span>{n.title}</span><small>{WHY[n.why](n.since)}</small></button>
          {n.why === 'termin' && <button type="button" class="btn line" onClick={() => store.run(() => changing(() => call('againOn', n.path, null)))}>Erledigt</button>}
        </div>
      ))}
      <button type="button" class="btn ic" aria-label="Wiedersehen ausblenden" title="Ausblenden. Wieder einschalten unter Einstellungen, Planen." onClick={() => store.setAppearance({ again: false })}><Icon n="x" small /></button>
    </section>
  );
}

const WHEN: [string, string][] = [['1', 'Morgen'], ['3', 'In drei Tagen'], ['7', 'In einer Woche'], ['30', 'In einem Monat'], ['90', 'In drei Monaten'], ['365', 'In einem Jahr'], ['', 'Nicht mehr vorlegen']];
export async function againAsk(path: string): Promise<void> {
  const d = await store.pick({ title: `„${titleOf(path)}“ wieder vorlegen`, hint: 'Wann?', items: WHEN.map(([id, name]) => ({ id: id || 'nie', name: id ? `${name}, ${dayName(plus(Number(id)))}` : name })) });
  if (d === null) return;
  const day = d === 'nie' ? null : plus(Number(d));
  await changing(() => call('againOn', path, day));
  store.say(day ? `Kommt ${dayName(day)} auf den Home-Bildschirm.` : 'Wird nicht mehr vorgelegt.');
}
