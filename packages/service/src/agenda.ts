import { formatDate, isDay, noteName, parseTask, reminderOf, repeatOf, withoutReminder, withoutRepeat } from '@backsaide/core';
import { isNote, type IndexedNote } from './note-index.js';

/** An open task with everything that says when it is due. */
export interface AgendaTask {
  path: string;
  title: string;
  line: number;
  /** The whole line as it stands in the note: a change only happens when it still reads like this. */
  raw: string;
  text: string;
  due: string | null;
  /** YYYY-MM-DD HH:mm, or only the day. */
  remind: string | null;
  repeat: string | null;
  priority: number;
  /** The day it belongs to: due, else planned, else remembered. */
  day: string | null;
}

/** A note with the property `termin`. */
export interface AgendaEvent {
  path: string;
  title: string;
  day: string;
  time: string | null;
  until: string | null;
}

export interface Agenda {
  tasks: AgendaTask[];
  events: AgendaEvent[];
}

/** Property that makes a note an appointment. */
export const EVENT = 'termin';
/** A link as a person reads it. */
const LINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g;
const MOMENT = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/;
const moment = (v: unknown): { day: string; time: string | null } | null => {
  const m = typeof v === 'string' ? MOMENT.exec(v.trim()) : null;
  return m?.[1] && isDay(m[1]) ? { day: m[1], time: m[2] ?? null } : null;
};

/** Read once for each state of a note: this is asked every few seconds, over all notes. */
const known = new WeakMap<object, Agenda>();

function ofNote(n: IndexedNote): Agenda {
  let a = known.get(n.key);
  if (!a) known.set(n.key, (a = read(n)));
  return a;
}

/** What is to be done and when, from all notes except the templates. */
export function agenda(notes: Iterable<IndexedNote>, templates: string): Agenda {
  const out: Agenda = { tasks: [], events: [] };
  for (const n of notes) {
    if (!isNote(n.path) || (templates && n.path.startsWith(`${templates}/`))) continue;
    const a = ofNote(n);
    out.events.push(...a.events);
    out.tasks.push(...a.tasks);
  }
  out.tasks.sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1));
  out.events.sort((a, b) => `${a.day} ${a.time ?? ''}`.localeCompare(`${b.day} ${b.time ?? ''}`));
  return out;
}

function read(n: IndexedNote): Agenda {
  const out: Agenda = { tasks: [], events: [] };
  const at = moment(n.meta.properties[EVENT]);
  if (at) {
    const end = moment(n.meta.properties.bis);
    out.events.push({ path: n.path, title: noteName(n.path), day: at.day, time: at.time, until: end && end.day === at.day ? end.time : null });
  }
  const open = n.meta.tasks.filter((t) => !t.done);
  const lines = open.length > 0 ? n.content.split(/\r?\n/) : [];
  for (const t of open) {
    const raw = lines[t.line];
    if (raw === undefined) continue;
    const p = parseTask(n.path, { ...t, text: withoutRepeat(withoutReminder(t.text)) });
    const remind = reminderOf(raw);
    const text = p.description.replace(LINK, (_m, to: string, shown?: string) => shown ?? to).trim();
      out.tasks.push({ path: n.path, title: noteName(n.path), line: t.line, raw, text, day: p.due ?? p.scheduled ?? remind?.slice(0, 10) ?? null, due: p.due, remind, repeat: repeatOf(raw), priority: p.priority });
  }
  return out;
}

export interface RemindSettings {
  on: boolean;
  /** Minutes before an appointment. */
  before: number;
  /** Every day at `at`, what is due. */
  daily: boolean;
  at: string;
}

export interface Reminder {
  title: string;
  body: string;
  path: string | null;
}

/** The moment on the clock of this computer. */
const clock = (day: string, time: string): number => {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number);
  const [h = 0, min = 0] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
};
const dayOf = (t: number): string => formatDate(new Date(t), 'YYYY-MM-DD');

/** What has to be said for the time after `from` up to and including `to`. */
export function reminders(a: Agenda, s: RemindSettings, from: number, to: number): Reminder[] {
  if (!s.on) return [];
  const now = (t: number): boolean => t > from && t <= to;
  const out: Reminder[] = [];
  // A reminder without a time comes with the overview of the day, or at nine when there is none.
  for (const t of a.tasks) if (t.remind && now(clock(t.remind.slice(0, 10), t.remind.slice(11) || (s.daily ? s.at : '09:00')))) out.push({ title: 'Aufgabe', body: t.text || t.title, path: t.path });
  for (const e of a.events) if (e.time && now(clock(e.day, e.time) - s.before * 60_000)) out.push({ title: `Termin um ${e.time} Uhr`, body: e.title, path: e.path });
  if (s.daily) {
    const today = dayOf(to);
    const due = a.tasks.filter((t) => t.due !== null && t.due <= today);
    const events = a.events.filter((e) => e.day === today);
    if (due.length + events.length > 0 && now(clock(today, s.at)))
      out.push({ title: 'Heute', body: [...events.map((e) => (e.time ? `${e.time} ${e.title}` : e.title)), ...due.map((t) => t.text)].slice(0, 4).join('\n') + (due.length + events.length > 4 ? `\nund ${due.length + events.length - 4} mehr` : ''), path: null });
  }
  return out;
}

const DAY_MS = 86_400_000;
const LONG_MS = 90 * DAY_MS;

export interface Again {
  path: string;
  title: string;
  preview: string;
  /** Why it comes back: asked for, the same day of an earlier year, or not seen for long. */
  why: 'termin' | 'jahr' | 'lange';
  /** The year, or when it was changed last. */
  since: number;
}

/** Up to three notes worth seeing again. The same ones all day, others tomorrow. */
export function again(notes: { path: string; title: string; preview: string; mtime: number; ctime: number; date: unknown }[], now: number): Again[] {
  const today = dayOf(now);
  const out: Again[] = [];
  const add = (n: (typeof notes)[number], why: Again['why'], since: number): void => {
    if (!out.some((x) => x.path === n.path)) out.push({ path: n.path, title: n.title, preview: n.preview, why, since });
  };
  for (const n of notes) {
    const d = moment(n.date);
    if (d && d.day <= today) add(n, 'termin', clock(d.day, '00:00'));
  }
  out.sort((a, b) => a.since - b.since);
  // Somebody put off to a later day is not brought up before it.
  const rest = notes.filter((n) => !moment(n.date) && n.preview !== '');
  for (const n of rest) if (dayOf(n.ctime).slice(5) === today.slice(5) && dayOf(n.ctime) < today) add(n, 'jahr', n.ctime);
  const old = rest.filter((n) => now - n.mtime > LONG_MS).sort((a, b) => a.path.localeCompare(b.path));
  if (old.length > 0) {
    // Goes through all of them, one a day, before any comes twice.
    const n = old[Math.floor(clock(today, '12:00') / DAY_MS) % old.length];
    if (n) add(n, 'lange', n.mtime);
  }
  return out.slice(0, 3);
}
