import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { HomeError, type Planner } from '@backsaide/service';

/** Windows starts the program with this word at the time of the backup. */
export const SAVE = '--sichern';
export const TASK = 'backsAIde Home Sicherung';

const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const xml = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The task as Windows reads it. It runs as this user, only while they are signed in, so no password is kept anywhere,
 * and the share of a NAS is reached with what Windows already knows. A time that was missed is made up for.
 */
export function taskFile(command: string, args: string, at: string, days: readonly number[], from: Date): string {
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = `${from.getFullYear()}-${two(from.getMonth() + 1)}-${two(from.getDate())}`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Sichert die Notizen von backsAIde Home zur eingestellten Zeit. Abschalten: backsAIde Home, Einstellungen, Sicherung.</Description></RegistrationInfo>
  <Triggers><CalendarTrigger><StartBoundary>${day}T${at}:00</StartBoundary><ScheduleByWeek><WeeksInterval>1</WeeksInterval><DaysOfWeek>${days.map((d) => `<${NAMES[d - 1]} />`).join('')}</DaysOfWeek></ScheduleByWeek></CalendarTrigger></Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><StartWhenAvailable>true</StartWhenAvailable><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><ExecutionTimeLimit>PT4H</ExecutionTimeLimit></Settings>
  <Actions Context="Author"><Exec><Command>${xml(command)}</Command><Arguments>${xml(args)}</Arguments></Exec></Actions>
</Task>`;
}

/** The planner of Windows. `dir`: where the file for it lies for a moment; `own`: a folder of a test gets a task of its own. */
export function windowsTask(dir: string, own: boolean, command: string, args: string): Planner {
  const name = own ? `${TASK} ${createHash('sha256').update(dir).digest('hex').slice(0, 8)}` : TASK;
  const tool = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'schtasks.exe');
  const run = (...a: string[]): Promise<boolean> => new Promise((done) => execFile(tool, a, { windowsHide: true, timeout: 20_000 }, (e) => done(e === null)));
  return {
    async set(plan) {
      if (!plan) {
        if ((await run('/query', '/tn', name)) && !(await run('/delete', '/tn', name, '/f'))) throw new HomeError('busy', 'Windows hat die geplante Sicherung nicht gelöscht. Sie heißt in der Aufgabenplanung „backsAIde Home Sicherung“.');
        return;
      }
      const file = join(dir, 'sicherung-aufgabe.xml');
      try {
        await writeFile(file, `\ufeff${taskFile(command, args, plan.at, plan.days, new Date())}`, 'utf16le');
        if (!(await run('/create', '/tn', name, '/xml', file, '/f'))) throw new HomeError('busy', 'Windows hat die geplante Sicherung nicht angenommen. Vielleicht ist die Aufgabenplanung auf diesem Rechner gesperrt.');
      } finally {
        await rm(file, { force: true }).catch(() => undefined);
      }
    },
  };
}
