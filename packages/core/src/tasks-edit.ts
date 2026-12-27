import { formatDate } from './datefmt.js';
import { parseTask, toggleTask } from './query/index.js';

/**
 * Changes to one task line in the format of the Tasks plugin, built from its public user documentation: dates, the
 * recurrence with the next task one line above, and the reminder `⏰ YYYY-MM-DD HH:mm` of the Reminder plugin, which
 * has to stand right behind the words because the Tasks plugin reads its fields from the end of the line.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DATED = /([📅⏳🛫]️?\s*|\[(?:due|scheduled|start)::\s*)(\d{4}-\d{2}-\d{2})/gu;
const REMIND = /⏰️?\s*(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}:\d{2}))?/u;
const WEEKDAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
/** A rule this program understands. It ends where its words end: what the person wrote behind it is theirs. */
const RULE = new RegExp(`every (?:\\d{1,3} )?(?:weekday|(?:day|week|month|year)s?)(?: on (?:the (?:\\d{1,2}(?:st|nd|rd|th)|last)(?! (?:\\w+day|and))|${WEEKDAY}(?:(?:\\s*,\\s*|\\s+and\\s+)${WEEKDAY})*))?(?: when done)?(?![\\w-])(?!\\s+on\\s)`, 'iu');
/** Any other rule goes on to the next sign, as the Tasks plugin reads it. */
const OTHER = /[^📅⏳🛫🔁➕✅❌⏫🔼🔽🔺⏬🆔⛔🏁⏰^[]*/u;
const REPEAT = new RegExp(`🔁\\ufe0f?\\s*(?:(${RULE.source})|(${OTHER.source}))`, 'iu');
const REPEAT_FIELD = /\[repeat::\s*([^\]]+)\]/;
const SIGNS = /[📅⏳🛫🔁➕✅❌⏫🔼🔽🔺⏬🆔⛔🏁]/u;
const BLOCK_ID = /\s+\^[\w-]+\s*$/;
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Days are counted in UTC, so that a change of the clock never adds or takes one. */
const num = (day: string): number => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const text = (n: number): string => new Date(n * 86_400_000).toISOString().slice(0, 10);
export const isDay = (s: string): boolean => DAY.test(s) && !Number.isNaN(num(s)) && text(num(s)) === s;

/** The day after `from` that a rule names. Null for a rule that is not understood: it is not guessed. */
export function nextDate(rule: string, from: string): string | null {
  if (!isDay(from)) return null;
  const r = rule.toLowerCase().replace(/\s+when done\s*$/, '').replace(/\s+/g, ' ').trim();
  const start = num(from);
  const weekday = (n: number): number => (((n + 4) % 7) + 7) % 7;
  if (r === 'every weekday') {
    let n = start + 1;
    while (weekday(n) === 0 || weekday(n) === 6) n++;
    return text(n);
  }
  const m = /^every (?:(\d{1,3}) )?(day|week|month|year)s?(?: on (.+))?$/.exec(r);
  if (!m) return null;
  const step = Number(m[1] ?? 1);
  if (step === 0) return null;
  const on = m[3];
  if (m[2] === 'day') return on ? null : text(start + step);
  if (m[2] === 'week') {
    if (!on) return text(start + 7 * step);
    const days = on.split(/\s*,\s*|\s+and\s+/).map((d) => WEEKDAYS.indexOf(d));
    if (days.includes(-1)) return null;
    const week = (n: number): number => Math.floor((n + 3) / 7);
    for (let n = start + 1; n <= start + 7 * step + 7; n++) if (days.includes(weekday(n)) && (week(n) - week(start)) % step === 0) return text(n);
    return null;
  }
  const [y = 0, mo = 1, d = 1] = from.split('-').map(Number);
  const length = (year: number, month: number): number => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = (month: number, want: number): string => {
    const at = new Date(Date.UTC(y, month, 1));
    return text(at.getTime() / 86_400_000 + want - 1);
  };
  const months = m[2] === 'year' ? 12 * step : step;
  if (!on) {
    const at = new Date(Date.UTC(y, mo - 1 + months, 1));
    // A month without this day: the last one it has.
    return day(mo - 1 + months, Math.min(d, length(at.getUTCFullYear(), at.getUTCMonth())));
  }
  if (m[2] === 'year') return null;
  const nth = /^the (?:(\d{1,2})(?:st|nd|rd|th)|(last))$/.exec(on);
  if (!nth) return null;
  const want = nth[2] ? 0 : Number(nth[1]);
  if (!nth[2] && (want < 1 || want > 31)) return null;
  for (let i = 0; i <= 60; i++) {
    const at = new Date(Date.UTC(y, mo - 1 + i * step, 1));
    const len = length(at.getUTCFullYear(), at.getUTCMonth());
    if (want > len) continue;
    const next = day(mo - 1 + i * step, want || len);
    if (next > from) return next;
  }
  return null;
}

/** Puts other lines in the place of one that still reads `expected`. Every other byte of the note stays, whatever ends its lines. */
export function replaceLine(note: string, line: number, expected: string, next: readonly string[]): string | null {
  let from = 0;
  for (let i = 0; i < line; i++) {
    from = note.indexOf('\n', from) + 1;
    if (from === 0) return null;
  }
  let to = note.indexOf('\n', from);
  if (to < 0) to = note.length;
  if (to > from && note[to - 1] === '\r') to--;
  if (note.slice(from, to) !== expected) return null;
  return note.slice(0, from) + next.join(note.includes('\r\n') ? '\r\n' : '\n') + note.slice(to);
}

export interface Ticked {
  text: string;
  /** Day of the next task that was made, or null. */
  next: string | null;
  /** It should come again, but the rule is not understood: no next task was made. */
  unknown: boolean;
}

/** Ticks or unticks the task on a line that still reads `expected`; a recurring one leaves the next one above it. */
export function tickTask(note: string, line: number, expected: string, done: boolean, now = new Date()): Ticked | null {
  const ticked = toggleTask(expected, 0, expected, done, now);
  const put = (...lines: string[]): string | null => replaceLine(note, line, expected, lines);
  const out = ticked === null ? null : put(ticked);
  if (ticked === null || out === null) return null;
  const rule = repeatOf(expected);
  if (!done || !rule) return { text: out, next: null, unknown: false };
  const today = formatDate(now, 'YYYY-MM-DD');
  const p = parseTask('', { line: 0, status: ' ', done: false, text: expected });
  const base = p.due ?? p.scheduled ?? p.start;
  const from = !base || /when done$/i.test(rule) ? today : base;
  const next = nextDate(rule, from);
  if (next === null) return { text: out, next: null, unknown: true };
  const move = (day: string): string => (base && isDay(day) ? text(num(day) + num(next) - num(base)) : day);
  const again = expected
    .replace(/\[.\]/, '[ ]')
    .replace(DATED, (_m, sign: string, day: string) => sign + move(day))
    .replace(REMIND, (_m, day: string, time?: string) => `⏰ ${base ? move(day) : next}${time ? ` ${time}` : ''}`)
    .replace(/(➕️?\s*)\d{4}-\d{2}-\d{2}/u, `$1${today}`)
    // They name one single task; twice, the ones that wait for it would wait for ever.
    .replace(/\s*(?:🆔|⛔)️?\s*[\w,-]+/gu, '')
    .replace(BLOCK_ID, '');
  return { text: put(again, ticked) ?? out, next, unknown: false };
}

export interface TaskChange {
  /** YYYY-MM-DD, or null to take it away. */
  due?: string | null;
  /** YYYY-MM-DD HH:mm */
  remind?: string | null;
  /** A rule like „every week“. */
  repeat?: string | null;
}

/** The line of a task with other dates. Everything else in it stays as it is. */
export function changeTask(line: string, to: TaskChange): string {
  const id = BLOCK_ID.exec(line)?.[0].trimEnd() ?? '';
  let l = id ? line.slice(0, line.length - (BLOCK_ID.exec(line)?.[0].length ?? 0)) : line.trimEnd();
  const drop = (rx: RegExp): void => void (l = l.replace(rx, ''));
  const beforeSigns = (add: string): void => {
    const at = l.search(SIGNS);
    l = at < 0 ? `${l} ${add}` : `${l.slice(0, at).trimEnd()} ${add} ${l.slice(at)}`;
  };
  if (to.repeat !== undefined) {
    l = withoutRepeat(l);
    if (to.repeat) beforeSigns(`🔁 ${to.repeat}`);
  }
  if (to.due !== undefined) {
    if (to.due && /\[due::[^\]]*\]/.test(l)) l = l.replace(/\[due::[^\]]*\]/, `[due:: ${to.due}]`);
    else if (to.due && /📅️?\s*\d{4}-\d{2}-\d{2}/u.test(l)) l = l.replace(/📅️?\s*\d{4}-\d{2}-\d{2}/u, `📅 ${to.due}`);
    else if (to.due) l = /✅|❌/u.test(l) ? l.replace(/\s*([✅❌])/u, ` 📅 ${to.due} $1`) : `${l} 📅 ${to.due}`;
    else drop(/\s*(?:📅️?\s*\d{4}-\d{2}-\d{2}|\[due::[^\]]*\])/u);
  }
  if (to.remind !== undefined) {
    l = withoutReminder(l);
    if (to.remind) {
      beforeSigns(`⏰ ${to.remind}`);
      if (!/📅|\[due::/u.test(l)) l = `${l} 📅 ${to.remind.slice(0, 10)}`;
    }
  }
  return l + (id ? ` ${id.trim()}` : '');
}

/** The rule after which a task comes again. */
export function repeatOf(line: string): string | null {
  const m = REPEAT.exec(line);
  return (m?.[1] ?? m?.[2] ?? REPEAT_FIELD.exec(line)?.[1])?.trim() || null;
}

const tidy = (line: string, m: RegExpExecArray | null): string => (m ? `${line.slice(0, m.index).trimEnd()} ${line.slice(m.index + m[0].length).trimStart()}`.trimEnd() : line);
export const withoutRepeat = (line: string): string => tidy(line, REPEAT.exec(line) ?? REPEAT_FIELD.exec(line));
export const withoutReminder = (line: string): string => tidy(line, REMIND.exec(line));

/** When a task wants to be remembered: `YYYY-MM-DD HH:mm`, or only the day. */
export function reminderOf(line: string): string | null {
  const m = REMIND.exec(line);
  return m?.[1] && isDay(m[1]) ? `${m[1]}${m[2] ? ` ${m[2].padStart(5, '0')}` : ''}` : null;
}
