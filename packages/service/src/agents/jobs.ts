import { randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { HomeError } from '../errors.js';
import { Queue, writeAtomic } from '../fsutil.js';
import type { Write } from './access.js';

export const JOB_STATES = ['neu', 'läuft', 'fertig', 'angehalten'] as const;
export type JobState = (typeof JOB_STATES)[number];

/** A piece of work for an agent, or one it reports by itself. */
export interface Job {
  id: string;
  title: string;
  /** What is to be done, in the person's words. */
  text: string;
  /** The program that works on it. */
  agent: string;
  /** How far it may go; never further than the access of the program. */
  write: Write;
  folders: string[];
  state: JobState;
  steps: { time: number; who: 'du' | 'agent'; text: string }[];
  /** The note with the result. */
  note: string | null;
  vault: string;
  created: number;
  changed: number;
}

const KEEP = 200;
const STEPS = 200;

const isJob = (v: unknown): v is Job => {
  const j = v as Partial<Job> | null;
  return typeof j === 'object' && j !== null && typeof j.id === 'string' && typeof j.title === 'string' && typeof j.text === 'string' && typeof j.vault === 'string' && Array.isArray(j.steps) && Array.isArray(j.folders) && JOB_STATES.some((s) => s === j.state);
};

/** Work of agents with its steps, kept beside the settings. */
export class Jobs {
  private jobs: Job[] = [];
  private readonly queue = new Queue();

  private constructor(
    private readonly file: string,
    private readonly changed: () => void,
  ) {}

  static async open(file: string, changed: () => void): Promise<Jobs> {
    const j = new Jobs(file, changed);
    const raw: unknown = await readFile(file, 'utf8').then(JSON.parse).catch(() => []);
    // What was running when the program ended is not running any more.
    if (Array.isArray(raw)) j.jobs = raw.filter(isJob).map((x) => ({ ...x, state: x.state === 'läuft' ? 'angehalten' : x.state }));
    return j;
  }

  private save(): void {
    this.changed();
    const text = JSON.stringify(this.jobs);
    void this.queue.run(async () => {
      await mkdir(dirname(this.file), { recursive: true });
      await writeAtomic(this.file, text);
    }).catch((e: unknown) => console.error(e));
  }

  settled(): Promise<void> {
    return this.queue.run(async () => undefined);
  }

  list(vault: string): Job[] {
    return this.jobs.filter((j) => j.vault === vault).sort((a, b) => b.changed - a.changed);
  }

  get(id: string, vault: string): Job {
    const j = this.jobs.find((x) => x.id === id && x.vault === vault);
    if (!j) throw new HomeError('not_found', 'Diesen Vorgang gibt es nicht.');
    return j;
  }

  create(given: Pick<Job, 'title' | 'text' | 'agent' | 'write' | 'folders' | 'vault'>): Job {
    const now = Date.now();
    const j: Job = { ...given, id: randomBytes(5).toString('hex'), title: given.title.slice(0, 200), state: 'neu', steps: [], note: null, created: now, changed: now };
    this.jobs = [j, ...this.jobs].sort((a, b) => b.changed - a.changed).slice(0, KEEP);
    this.save();
    return j;
  }

  update(j: Job, to: Partial<Pick<Job, 'state' | 'note' | 'title'>>, steps: Omit<Job['steps'][number], 'time'>[] = []): void {
    Object.assign(j, to);
    j.changed = Date.now();
    j.steps = [...j.steps, ...steps.map((s) => ({ ...s, text: s.text.slice(0, 4000), time: j.changed }))].slice(-STEPS);
    this.save();
  }

  remove(id: string, vault: string): void {
    const j = this.get(id, vault);
    this.jobs = this.jobs.filter((x) => x !== j);
    this.save();
  }
}

/** A history as backsAIde writes it: „Du:“, „Claude:“ or „Werkzeug:“ begin a new entry. */
export function readHistory(text: string): Omit<Job['steps'][number], 'time'>[] {
  const out: Omit<Job['steps'][number], 'time'>[] = [];
  for (const line of text.split('\n')) {
    const m = /^(Du|Claude|Agent|Werkzeug):\s*(.*)$/.exec(line);
    const last = out[out.length - 1];
    if (m) out.push({ who: m[1] === 'Du' ? 'du' : 'agent', text: m[2] ?? '' });
    else if (last) last.text += `\n${line}`;
    else if (line.trim()) out.push({ who: 'agent', text: line });
  }
  return out.map((s) => ({ ...s, text: s.text.trim() })).filter((s) => s.text !== '');
}
