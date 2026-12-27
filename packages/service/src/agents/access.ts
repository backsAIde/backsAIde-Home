import { createHash, randomBytes } from 'node:crypto';
import { checkPath } from '../fsutil.js';

/** What an agent may do with notes: never write, write after the person's click, write freely. */
export const WRITES = ['nie', 'klick', 'frei'] as const;
export type Write = (typeof WRITES)[number];
/** A job never writes without the click. */
export const JOB_WRITES = ['nie', 'klick'] as const;

/** Whether a path lies in one of the folders. No folders: everywhere. */
export const within = (path: string, folders: readonly string[]): boolean => folders.length === 0 || folders.some((f) => path.toLowerCase().startsWith(`${f.toLowerCase()}/`));

/** One program that may come to the notes, and how far. */
export interface Access {
  id: string;
  name: string;
  write: Write;
  /** Only these folders; empty: all notes. */
  folders: string[];
  /** Mailboxes it may use. None until the person chooses. */
  mail: string[];
  /** SHA-256 of its key. The key itself is given out once and never kept. */
  hash: string | null;
  made: number | null;
  used: number | null;
}

export interface TerminalLook {
  size: number;
  /** Own colours, or null for those of the program. */
  colours: { back: string; text: string; cursor: string; mark: string } | null;
}

/** A conversation that can be taken up again after the program was closed. */
export interface SavedTab {
  id: string;
  title: string;
  agent: string;
  place: Place;
  sub: string;
  /** Number of the conversation at Claude Code. */
  talk: string;
  /** The area it was begun in, '' for one from before there were several. */
  vault: string;
}

/** Where an agent starts: „agenten“ is a folder of its own among the notes, „eigener“ an empty one outside of them. */
export type Place = { at: 'agenten' } | { at: 'eigener' } | { at: 'notizen' } | { at: 'projekt'; dir: string };

export interface AgentSettings {
  on: boolean;
  port: number;
  /** News from GitHub, asked only when switched on. */
  news: boolean;
  access: Access[];
  tabs: SavedTab[];
  projects: string[];
  sent: { text: string; time: number }[];
  terminal: TerminalLook;
}

export const PORT = 27717;
export const TERMINAL = { size: 13, min: 9, max: 24 };

export const agentDefaults = (): AgentSettings => ({ on: false, port: PORT, news: false, access: [], tabs: [], projects: [], sent: [], terminal: { size: TERMINAL.size, colours: null } });

export const newAccess = (id: string, name: string): Access => ({ id, name, write: 'klick', folders: [], mail: [], hash: null, made: null, used: null });

export const newKey = (): string => `bsh_${randomBytes(32).toString('base64url')}`;
export const hashKey = (key: string): string => createHash('sha256').update(key).digest('hex');

export const portOk = (n: number): boolean => Number.isInteger(n) && n >= 1024 && n <= 65535;
export const colourOk = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

const texts = (v: unknown, max: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 1000).slice(0, max) : []);
export const number = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

/** Folders as they were chosen. One that is not a valid path makes the list stricter, never wider. */
function folders(v: unknown): string[] {
  return texts(v, 50).map((f) => {
    try {
      return checkPath(f);
    } catch {
      return '\0';
    }
  });
}

function access(v: unknown): Access[] {
  const o = record(v);
  if (typeof o.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(o.id) || typeof o.name !== 'string') return [];
  return [
    {
      id: o.id,
      name: o.name.slice(0, 60),
      // Anything unknown means the strictest.
      write: WRITES.find((w) => w === o.write) ?? 'nie',
      folders: folders(o.folders),
      mail: texts(o.mail, 50),
      hash: typeof o.hash === 'string' && /^[0-9a-f]{64}$/.test(o.hash) ? o.hash : null,
      made: number(o.made),
      used: number(o.used),
    },
  ];
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function tab(v: unknown): SavedTab[] {
  const o = record(v);
  const p = record(o.place);
  const place: Place | null = p.at === 'agenten' || p.at === 'eigener' || p.at === 'notizen' ? { at: p.at } : p.at === 'projekt' && typeof p.dir === 'string' ? { at: 'projekt', dir: p.dir } : null;
  if (typeof o.id !== 'string' || typeof o.title !== 'string' || typeof o.agent !== 'string' || typeof o.talk !== 'string' || !UUID.test(o.talk) || !place) return [];
  return [{ id: o.id, title: o.title.slice(0, 80), agent: o.agent, place, sub: typeof o.sub === 'string' ? o.sub : '', talk: o.talk, vault: typeof o.vault === 'string' ? o.vault : '' }];
}

const list = <T>(v: unknown, one: (x: unknown) => T[], max: number): T[] => (Array.isArray(v) ? v.flatMap(one).slice(0, max) : []);

export function readAgents(v: unknown): AgentSettings {
  const o = record(v);
  const d = agentDefaults();
  const t = record(o.terminal);
  const c = record(t.colours);
  const size = number(t.size);
  return {
    on: o.on === true,
    port: typeof o.port === 'number' && portOk(o.port) ? o.port : d.port,
    news: o.news === true,
    access: list(o.access, access, 40),
    tabs: list(o.tabs, tab, 20),
    projects: texts(o.projects, 30),
    sent: list(o.sent, (x) => { const s = record(x); const at = number(s.time); return typeof s.text === 'string' && at !== null ? [{ text: s.text.slice(0, 200), time: at }] : []; }, 30),
    terminal: {
      size: size === null ? d.terminal.size : Math.min(TERMINAL.max, Math.max(TERMINAL.min, size)),
      colours: colourOk(c.back) && colourOk(c.text) && colourOk(c.cursor) && colourOk(c.mark) ? { back: c.back, text: c.text, cursor: c.cursor, mark: c.mark } : null,
    },
  };
}
