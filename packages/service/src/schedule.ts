import type { BackupSettings } from './settings.js';

const HOUR = 3_600_000;

/** What starts the program for a backup when it is not running. Null: nothing does. */
export interface Planner {
  set: (plan: { at: string; days: number[] } | null) => Promise<void>;
}

export type Plan = Pick<BackupSettings, 'every' | 'at' | 'days'>;

/** The last fixed time that has passed, or the next one that comes. Days count from 1 (Monday) to 7 (Sunday). */
export function fixedTime(p: Plan, now: number, which: 'last' | 'next'): number | null {
  const [h = 0, m = 0] = p.at.split(':').map(Number);
  const d = new Date(now);
  for (let i = 0; i <= 7; i++) {
    // Made from the calendar, not by adding hours: a day with a clock change is shorter or longer.
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (which === 'last' ? -i : i), h, m);
    if (p.days.includes(t.getDay() || 7) && (which === 'last' ? t.getTime() <= now : t.getTime() > now)) return t.getTime();
  }
  return null;
}

/** Whether a backup should run now. A time that was missed counts until a backup has succeeded after it. */
export function due(p: Plan, lastOk: number | null, now: number): boolean {
  const last = lastOk ?? 0;
  if (p.every === 'aus') return false;
  if (p.every === 'zeit') return last < (fixedTime(p, now, 'last') ?? 0);
  return now - last > (p.every === 'stunde' ? HOUR : 24 * HOUR);
}
