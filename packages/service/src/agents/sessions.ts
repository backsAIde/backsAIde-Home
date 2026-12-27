import { randomBytes, randomUUID } from 'node:crypto';
import { HomeError } from '../errors.js';
import { number as num, record as obj, type Place, type SavedTab } from './access.js';

/** A program in a terminal, whatever makes the terminal. */
export interface Pty {
  onData(fn: (data: string) => void): void;
  onExit(fn: (code: number) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}
export interface PtyWish {
  file: string;
  args: string[] | string;
  cwd: string;
  env: Record<string, string>;
  cols: number;
  rows: number;
}
export type SpawnPty = (w: PtyWish) => Pty;

/** What Claude Code tells about a running conversation. */
export interface TabStatus {
  model: string;
  effort: string;
  mode: string;
  /** Used part of the context in percent. */
  context: number | null;
  tokens: number | null;
}

export type TabState = 'läuft' | 'arbeitet' | 'wartet' | 'beendet' | 'ruht';

export interface Tab {
  id: string;
  title: string;
  /** Program of the list; 'install' for an installation. */
  agent: string;
  sub: string;
  place: Place;
  talk: string;
  /** The area it was begun in. It sees no other one. */
  vault: string;
  job: string | null;
  state: TabState;
  code: number | null;
  status: TabStatus | null;
}

/** Limits of the subscription as Claude Code reports them. */
export interface Limits {
  five: { used: number; resets: number } | null;
  week: { used: number; resets: number } | null;
}

interface Live {
  tab: Tab;
  pty: Pty | null;
  /** The last output, to show again when the window comes back to this tab. */
  kept: string[];
  size: number;
  waiting: string;
  timer: NodeJS.Timeout | null;
  /** Secret part of the address for its reports. */
  token: string;
  keyHash: string | null;
  /** Something was said: only then there is a conversation to take up again. */
  spoken: boolean;
  /** The program takes pasted text as such. Seen from its own output. */
  pastes?: boolean;
  after: (() => void) | null;
  /** When it last put something out. */
  heard: number;
  /** Everything it ever wrote, counted. */
  heardChars: number;
}

export const MAX_TABS = 8;
const KEEP_CHARS = 400_000;
const FLUSH_MS = 12;
/** A program at work shows it all the time; one that is quiet for this long has stopped. */
const QUIET_MS = 3000;
const ENTER_MS = 80;

const str = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 80) : '');

/** The open conversations, each in its terminal. */
export class Sessions {
  private readonly tabs = new Map<string, Live>();
  limits: Limits | null = null;

  constructor(
    private readonly spawn: SpawnPty,
    private readonly tell: { changed: () => void; data: (id: string, data: string) => void; ended: (t: Tab) => void },
  ) {}

  list(): Tab[] {
    return [...this.tabs.values()].map((l) => ({ ...l.tab }));
  }

  private live(id: string): Live {
    const l = this.tabs.get(id);
    if (!l) throw new HomeError('not_found', 'Diese Sitzung gibt es nicht mehr.');
    return l;
  }

  get(id: string): Tab {
    return this.live(id).tab;
  }

  /** For programs that do not tell what they do: whether something was put out just now. */
  loud(id: string): boolean {
    const l = this.live(id);
    return l.pty !== null && Date.now() - l.heard < QUIET_MS;
  }

  /** Conversations of last time, resting until somebody goes on. */
  restore(saved: readonly SavedTab[]): void {
    for (const s of saved) this.put({ id: s.id, title: s.title, agent: s.agent, sub: s.sub, place: s.place, talk: s.talk, job: null, vault: s.vault, state: 'ruht', code: null, status: null }, true);
  }

  saved(): SavedTab[] {
    return [...this.tabs.values()].filter((l) => l.spoken && l.tab.agent === 'claude' && !l.tab.job).map(({ tab: t }) => ({ id: t.id, title: t.title, agent: t.agent, sub: t.sub, place: t.place, talk: t.talk, vault: t.vault }));
  }

  private put(tab: Tab, spoken: boolean): Live {
    const l: Live = { tab, pty: null, kept: [], size: 0, waiting: '', timer: null, token: randomBytes(24).toString('base64url'), keyHash: null, spoken, after: null, heard: 0, heardChars: 0 };
    this.tabs.set(tab.id, l);
    return l;
  }

  /** A place for a new tab. Ended ones make room. */
  open(t: Pick<Tab, 'title' | 'agent' | 'sub' | 'place' | 'job' | 'vault'>): string {
    if (this.tabs.size >= MAX_TABS) {
      const old = [...this.tabs.values()].find((l) => !l.pty && l.tab.state === 'beendet');
      if (!old) throw new HomeError('busy', `Mehr als ${MAX_TABS} Sitzungen gehen nicht. Bitte zuerst eine schließen.`);
      this.tabs.delete(old.tab.id);
    }
    const id = randomBytes(6).toString('hex');
    this.put({ ...t, id, talk: randomUUID(), state: 'läuft', code: null, status: null }, false);
    return id;
  }

  /** The address for the reports of a tab that starts again. */
  token(id: string): string {
    return this.live(id).token;
  }
  spoken(id: string): boolean {
    return this.live(id).spoken;
  }

  /** Starts the program of a tab. `after` runs when it has ended. */
  run(id: string, wish: PtyWish, keyHash: string | null, after: () => void): void {
    const l = this.live(id);
    let pty: Pty;
    try {
      pty = this.spawn(wish);
    } catch (e) {
      console.error(e);
      after();
      this.tabs.delete(id);
      this.tell.changed();
      throw new HomeError('invalid_input', 'Das Programm ließ sich nicht starten.');
    }
    Object.assign(l, { pty, keyHash, after, kept: [], size: 0 });
    l.tab.state = 'läuft';
    l.tab.code = null;
    pty.onData((d) => this.took(l, d));
    pty.onExit((code) => {
      if (l.pty !== pty) return;
      this.flush(l);
      l.pty = null;
      l.keyHash = null;
      l.tab.state = 'beendet';
      l.tab.code = code;
      l.after?.();
      l.after = null;
      this.tell.ended(l.tab);
      this.tell.changed();
    });
    this.tell.changed();
  }

  private took(l: Live, d: string): void {
    l.heard = Date.now();
    l.heardChars += d.length;
    l.kept.push(d);
    l.size += d.length;
    if (d.includes('\x1b[?2004h')) l.pastes = true;
    while (l.size > KEEP_CHARS && l.kept.length > 1) l.size -= l.kept.shift()?.length ?? 0;
    l.waiting += d;
    l.timer ??= setTimeout(() => this.flush(l), FLUSH_MS);
  }

  private flush(l: Live): void {
    if (l.timer) clearTimeout(l.timer);
    l.timer = null;
    const d = l.waiting;
    l.waiting = '';
    if (d) this.tell.data(l.tab.id, d);
  }

  /** What stood in the terminal so far; everything after it comes as an event. */
  replay(id: string): string {
    const l = this.live(id);
    this.flush(l);
    return l.kept.join('');
  }

  write(id: string, data: string): void {
    this.live(id).pty?.write(data);
  }

  /** Says a sentence as the person would. While a question is open the Enter would answer it, so then nothing is said. */
  async say(id: string, text: string): Promise<void> {
    const l = this.live(id);
    const free = (): void => {
      if (l.tab.state === 'wartet') throw new HomeError('busy', 'Der Agent hat eine Frage. Beantworte sie bitte zuerst.');
      if (!l.pty) throw new HomeError('busy', 'Diese Sitzung ist beendet.');
    };
    free();
    l.pty?.write(text);
    // A line break in the same breath would count as pasted text.
    await new Promise((r) => setTimeout(r, ENTER_MS));
    free();
    l.pty?.write('\r');
  }

  /**
   * A question for one of several. Programs that report nothing could just now ask for a permission, and the Enter would
   * give it: so it is sent only when the words really came up in the field for typing.
   */
  async ask(id: string, text: string): Promise<void> {
    const l = this.live(id);
    const clean = text.replace(/\r\n?/g, '\n').replaceAll('\t', '  ').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').replaceAll('\n', l.pastes ? '\r' : ' ').trim();
    if (l.tab.state === 'wartet') throw new HomeError('busy', 'hat gerade eine Frage an dich');
    if (l.tab.state === 'arbeitet') throw new HomeError('busy', 'arbeitet noch');
    if (!l.pty) throw new HomeError('busy', 'ist beendet');
    const from = l.heardChars;
    l.pty.write(l.pastes ? `\x1b[200~${clean}\x1b[201~` : clean);
    const squeeze = (s: string): string => s.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b./g, '').replace(/[^\p{L}\p{N}[]/gu, '');
    const want = squeeze(clean).slice(0, 12);
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const news = squeeze(l.kept.join('').slice(-Math.max(1, l.heardChars - from)));
      if (!news.includes(want) && !/\[Pasted/i.test(news)) continue;
      await new Promise((r) => setTimeout(r, ENTER_MS));
      const now = l.tab.state as TabState;
      if (now === 'wartet' || !l.pty) break;
      l.pty.write('\r');
      return;
    }
    throw new HomeError('busy', 'nimmt gerade keinen Text an. Sieh dort bitte nach');
  }

  resize(id: string, cols: number, rows: number): void {
    if (cols < 10 || cols > 1000 || rows < 3 || rows > 500) return;
    this.live(id).pty?.resize(Math.floor(cols), Math.floor(rows));
  }

  rename(id: string, title: string): void {
    this.live(id).tab.title = title.trim().slice(0, 80) || 'Sitzung';
    this.tell.changed();
  }

  /** Ends the program and takes the tab away. */
  close(id: string): void {
    const l = this.live(id);
    this.tabs.delete(id);
    this.stop(l);
    this.tell.changed();
  }

  private stop(l: Live): void {
    const p = l.pty;
    l.pty = null;
    l.keyHash = null;
    if (l.timer) clearTimeout(l.timer);
    l.timer = null;
    if (p) {
      p.kill();
      this.tell.ended(l.tab);
    }
    l.after?.();
    l.after = null;
  }

  stopAll(): void {
    for (const l of this.tabs.values()) this.stop(l);
  }

  /** The keys of these conversations are worth nothing from now on; what runs in them goes on without the notes. */
  revoke(agent: string): void {
    for (const l of this.tabs.values()) if (l.tab.agent === agent) l.keyHash = null;
  }

  byKey(hash: string): Tab | null {
    for (const l of this.tabs.values()) if (l.keyHash === hash) return l.tab;
    return null;
  }

  /** A report of Claude Code: its status line or one of its hooks. */
  report(token: string, kind: 'stand' | 'hook', b: Record<string, unknown>): boolean {
    const l = [...this.tabs.values()].find((x) => x.token === token && x.pty);
    if (!l) return false;
    const now = (): string => JSON.stringify([l.tab.state, l.tab.status, this.limits]);
    const before = now();
    const s = (l.tab.status ??= { model: '', effort: '', mode: '', context: null, tokens: null });
    if (kind === 'stand') {
      const c = obj(b.context_window);
      s.model = str(obj(b.model).display_name) || s.model;
      s.effort = str(obj(b.effort).level);
      s.context = num(c.used_percentage);
      s.tokens = num(c.total_input_tokens);
      const window = (v: unknown): { used: number; resets: number } | null => {
        const used = num(obj(v).used_percentage);
        const resets = num(obj(v).resets_at);
        return used === null || resets === null ? null : { used, resets: resets * 1000 };
      };
      const r = obj(b.rate_limits);
      const [five, week] = [window(r.five_hour), window(r.seven_day)];
      if (five || week) this.limits = { five, week };
    } else {
      s.mode = str(b.permission_mode) || s.mode;
      const e = b.hook_event_name;
      if (e === 'UserPromptSubmit') {
        l.spoken = true;
        l.tab.state = 'arbeitet';
      } else if (e === 'Stop') l.tab.state = 'läuft';
      else if (e === 'PostToolUse' && l.tab.state === 'wartet') l.tab.state = 'arbeitet';
      else if (e === 'Notification' && ['permission_prompt', 'elicitation_dialog', 'agent_needs_input'].includes(str(b.notification_type))) l.tab.state = 'wartet';
    }
    // Most reports say what is known already.
    if (now() !== before) this.tell.changed();
    return true;
  }
}
