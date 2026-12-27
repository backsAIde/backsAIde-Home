import { randomBytes } from 'node:crypto';
import { HomeError } from '../errors.js';

/** Something an agent wants to do that waits for the person. */
export interface Approval {
  id: string;
  /** Name of the agent as the person knows it. */
  agent: string;
  title: string;
  time: number;
  /** A note before and after. `before` is null when the note is new. */
  note?: { path: string; before: string | null; after: string };
  /** Everything else, line by line: what it is and its value. */
  facts?: [string, string][];
  text?: string;
  /** The word on the button that allows it. */
  yes?: string;
}

type Outcome = { state: 'offen' } | { state: 'erledigt' | 'abgelehnt' | 'fehler'; text: string };
interface Entry {
  approval: Approval;
  owner: string;
  run: () => Promise<string>;
  outcome: Outcome;
  busy: boolean;
  done: (() => void)[];
}

/** Clients give up on a silent call after about a minute: before that the agent is told to ask again later. */
export const WAIT_MS = 45_000;
const KEPT = 100;
const OPEN_MAX = 50;

/** Holds what waits for a click. Nothing here is done before the person said yes. */
export class Approvals {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly changed: () => void,
    private readonly waitMs = WAIT_MS,
  ) {}

  list(): Approval[] {
    return [...this.entries.values()].filter((e) => e.outcome.state === 'offen').map((e) => e.approval);
  }

  get(id: string): Approval {
    const e = this.entries.get(id);
    if (e?.outcome.state !== 'offen') throw new HomeError('not_found', 'Diese Freigabe ist schon entschieden.');
    return e.approval;
  }

  /** `owner` is the access that asked; only it may look at the outcome. */
  async ask(owner: string, what: Omit<Approval, 'id' | 'time'>, run: () => Promise<string>): Promise<string> {
    if (this.list().length >= OPEN_MAX) throw new HomeError('busy', 'Es warten schon zu viele Freigaben. Bitte zuerst den Menschen entscheiden lassen.');
    const id = randomBytes(6).toString('hex');
    this.entries.set(id, { approval: { ...what, id, time: Date.now() }, owner, run, outcome: { state: 'offen' }, busy: false, done: [] });
    for (const [k, e] of this.entries) {
      if (this.entries.size <= KEPT) break;
      if (e.outcome.state !== 'offen') this.entries.delete(k);
    }
    this.changed();
    return this.wait(id, owner);
  }

  /** The outcome, or after a while the hint that the person has not decided yet. */
  async wait(id: string, owner: string): Promise<string> {
    const e = this.entries.get(id);
    if (!e || e.owner !== owner) throw new HomeError('not_found', 'Diese Freigabe gibt es nicht mehr.');
    if (e.outcome.state === 'offen')
      await new Promise<void>((r) => {
        const t = setTimeout(r, this.waitMs);
        e.done.push(() => (clearTimeout(t), r()));
      });
    const o = e.outcome;
    if (o.state === 'offen') return `Noch nicht entschieden. Die Freigabe ${id} wartet in backsAIde Home auf den Klick des Menschen. Frage mit freigabe_stand nach, statt es noch einmal zu versuchen.`;
    if (o.state === 'erledigt') return o.text;
    throw new HomeError('refused', o.text);
  }

  async decide(id: string, yes: boolean): Promise<void> {
    const e = this.entries.get(id);
    if (!e || e.outcome.state !== 'offen' || e.busy) throw new HomeError('not_found', 'Diese Freigabe ist schon entschieden.');
    e.busy = true;
    if (!yes) return this.end(e, { state: 'abgelehnt', text: 'Der Mensch hat das abgelehnt. Bitte nicht noch einmal versuchen, sondern nachfragen, was stattdessen gewünscht ist.' });
    try {
      this.end(e, { state: 'erledigt', text: await e.run() });
    } catch (x) {
      this.end(e, { state: 'fehler', text: x instanceof HomeError ? x.message : 'Das hat nicht geklappt.' });
      throw x;
    }
  }

  /**
   * What was asked must not happen any more: other notes are open, or `owner` may no longer do what it asked for.
   * One that is being carried out right now was allowed before and is let finish.
   */
  clear(why: string, owner?: string): void {
    for (const e of this.entries.values()) if (e.outcome.state === 'offen' && !e.busy && (owner === undefined || e.owner === owner)) this.end(e, { state: 'abgelehnt', text: why });
  }

  /** Refuses everything that waits and ends when nothing is being carried out any more, whatever is asked meanwhile. */
  async drain(why: string): Promise<void> {
    for (;;) {
      this.clear(why);
      const busy = [...this.entries.values()].filter((e) => e.outcome.state === 'offen');
      if (busy.length === 0) return;
      await Promise.all(busy.map((e) => new Promise<void>((r) => e.done.push(r))));
    }
  }

  private end(e: Entry, o: Outcome): void {
    e.outcome = o;
    // The texts are not needed any more, neither here nor in what would have been done.
    delete e.approval.note;
    delete e.approval.text;
    e.run = async () => '';
    for (const d of e.done.splice(0)) d();
    this.changed();
  }
}
