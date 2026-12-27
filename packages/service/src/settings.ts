import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { agentDefaults, colourOk, readAgents, type AgentSettings } from './agents/access.js';
import type { RemindSettings } from './agenda.js';
import { errnoOf } from './errors.js';
import { writeAtomic } from './fsutil.js';
import { readAccounts, type MailAccount } from './mail/accounts.js';

export const THEMES = ['system', 'hell', 'dunkel'] as const;
export const COLOURS = ['petrol', 'blau', 'gruen', 'bernstein', 'graphit', 'lila', 'rot', 'rosa', 'tuerkis', 'gelb', 'himmel', 'eigen'] as const;
export const SPLIT = { split: 42, pair: 50 };
export const EVERY = ['stunde', 'tag', 'zeit', 'aus'] as const;
export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

export interface Appearance {
  theme: (typeof THEMES)[number];
  colour: (typeof COLOURS)[number];
  /** The person's own colour, worn when the style is „eigen“. */
  own: string;
  /** Share of the note above the agents, and of the left one of two conversations, in percent. */
  split: number;
  pair: number;
  noteSize: number;
  /** The head of a note is folded into one line. */
  smallHead: boolean;
  /** Overview as cards or as a list. */
  cards: boolean;
  /** Notes worth seeing again on the first page. */
  again: boolean;
  /** Spoken commands come from a dictation program of the person's own, which types them. */
  foreignEar: boolean;
}

export interface QuickSettings {
  /** Keys that open the small window from anywhere, as Electron names them; '' for none. */
  keys: string;
  /** Into the daily note, or as a note of its own. */
  to: 'tag' | 'neu';
}

export const OPENS = ['zuletzt', 'schreiben', 'lesen'] as const;
export const SORTS = ['name-asc', 'name-desc', 'mtime-desc', 'ctime-desc'] as const;

/** What can be switched on and off on its own. Off means gone everywhere; no note is ever changed by a switch. */
export interface Functions {
  /** The folders beside the note. */
  tree: boolean;
  /** The beginning of a note when the mouse rests on a link to it. */
  preview: boolean;
  /** The menu that „/“ opens while writing. */
  slash: boolean;
  /** Taking a part out of a note, and putting two notes together. */
  parts: boolean;
  footnotes: boolean;
  /** Where a note leads to, and names that stand without a link. */
  outgoing: boolean;
  /** Headings and lists can be folded. */
  fold: boolean;
  lineNumbers: boolean;
  /** Lines in front of what is indented. */
  guides: boolean;
  /** The text does not use the whole width. */
  narrow: boolean;
  /** Cards of a board line up. */
  snap: boolean;
  /** Asks about files that only the deleted note uses. */
  orphans: boolean;
}

/** The folders beside the note, for each vault. */
export interface TreeState {
  open: boolean;
  width: number;
  sort: (typeof SORTS)[number];
  /** Folders that are unfolded. */
  folders: string[];
}
export const treeDefaults = (): TreeState => ({ open: false, width: 260, sort: 'name-asc', folders: [] });

export interface NoteSettings {
  /** How a note opens: as the last one was, to write or to read. */
  opens: (typeof OPENS)[number];
  /** How `{{date}}` and `{{time}}` of a template are written. */
  templateDate: string;
  templateTime: string;
  attachments: string;
  newNotes: string;
  dailyFolder: string;
  dailyFormat: string;
  dailyTemplate: string;
  templates: string;
  relink: boolean;
  spellcheck: boolean;
  /** Reads the text in pictures and PDFs, for the search. */
  readFiles: boolean;
  /** Listens for the extension in the browser. */
  clipper: boolean;
}

export interface UpdateSettings {
  /** Looks for a new version once a day. Off until the person switches it on. */
  daily: boolean;
  last: number;
}

export interface BackupSettings {
  /** The chosen place (stick, disk, share); null when none is set up. */
  place: string | null;
  id: string | null;
  encrypted: boolean;
  every: (typeof EVERY)[number];
  /** Time of day for „zeit“, like 20:00, and its days from 1 (Monday) to 7 (Sunday). */
  at: string;
  days: number[];
  /** The system starts the backup at the fixed time even when the program is closed. */
  closed: boolean;
  lastOk: number | null;
  lastTry: number | null;
  lastError: string | null;
  /** Until then nobody is reminded that there is no backup. */
  later: number;
}

export interface PublicSettings {
  appearance: Appearance;
  notes: NoteSettings;
  functions: Functions;
  backup: BackupSettings;
  /** Whether a start password is set. */
  password: boolean;
  /** Closing the window leaves the program running beside the clock. */
  background: boolean;
  remind: RemindSettings;
  quick: QuickSettings;
  updates: UpdateSettings;
}

export interface KnownVault {
  id: string;
  path: string;
  /** Notes that stay at the top of the overview. */
  pinned?: string[];
  /** What the person calls it; without one it has the name of its folder. */
  name?: string;
  colour?: string;
  /** Where things in the bin came from, by their name there. */
  bin?: Record<string, string>;
  /** The folder made here for the agents. */
  agents?: string;
  /** Words that are not offered as keywords. */
  hidden?: string[];
  /** Colours of folders by their path. */
  folders?: Record<string, string>;
  tree?: TreeState;
  /** Folders the search, the keywords and the graph leave out. */
  ignored?: string[];
}

/** What the file holds. `secrets` never leaves the service. */
export interface StoredSettings {
  version: 1;
  appearance: Appearance;
  notes: NoteSettings;
  functions: Functions;
  backup: BackupSettings;
  background: boolean;
  remind: RemindSettings & {
    /** Up to when reminders were looked at. */
    seen: number;
  };
  quick: QuickSettings;
  updates: UpdateSettings;
  vaults: KnownVault[];
  current: string | null;
  mail: MailAccount[];
  agents: AgentSettings;
  secrets: {
    /** The backup key, sealed by the operating system for this user. */
    backupKey: string | null;
    /** Salt and scrypt value of the start password. */
    password: { salt: string; hash: string } | null;
    /** Passwords of the mailboxes by their id, sealed like the backup key. */
    mail: Record<string, string>;
    /** API keys of the person's own for AI programs, sealed the same way. */
    agents: Record<string, string>;
  };
}

export const defaults = (): StoredSettings => ({
  version: 1,
  appearance: { theme: 'system', colour: 'petrol', own: '#7d4fc4', split: SPLIT.split, pair: SPLIT.pair, noteSize: 16, smallHead: false, cards: true, again: true, foreignEar: false },
  notes: { opens: 'zuletzt', templateDate: 'YYYY-MM-DD', templateTime: 'HH:mm', attachments: 'Anhänge', newNotes: '', dailyFolder: 'Tagesnotizen', dailyFormat: 'YYYY-MM-DD', dailyTemplate: '', templates: 'Vorlagen', relink: true, spellcheck: false, readFiles: true, clipper: false },
  functions: { tree: true, preview: true, slash: true, parts: true, footnotes: true, outgoing: true, fold: false, lineNumbers: false, guides: false, narrow: false, snap: false, orphans: false },
  backup: { place: null, id: null, encrypted: true, every: 'tag', at: '20:00', days: ALL_DAYS, closed: false, lastOk: null, lastTry: null, lastError: null, later: 0 },
  background: false,
  remind: { on: true, before: 10, daily: false, at: '09:00', seen: 0 },
  quick: { keys: '', to: 'tag' },
  updates: { daily: false, last: 0 },
  vaults: [],
  current: null,
  mail: [],
  agents: agentDefaults(),
  secrets: { backupKey: null, password: null, mail: {}, agents: {} },
});

/** Takes over what fits the type of the default; anything else of a damaged or newer file falls back. */
function adopt<T extends object>(base: T, given: unknown): T {
  if (typeof given !== 'object' || given === null) return base;
  const out = { ...base };
  for (const k of Object.keys(base) as (keyof T)[]) {
    const v = (given as T)[k];
    const b = base[k];
    if (v === undefined) continue;
    if (b === null ? v === null || typeof v === 'string' || typeof v === 'number' : typeof v === typeof b) out[k] = v;
  }
  return out;
}

export const timeOk = (s: string): boolean => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s);
/** Each day once and in order. */
export const cleanDays = (v: unknown): number[] => (Array.isArray(v) ? ALL_DAYS.filter((d) => v.includes(d)) : []);

const pick = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => list.find((x) => x === v) ?? fallback;
export const clampBefore = (n: number): number => (Number.isFinite(n) ? Math.min(1440, Math.max(0, Math.round(n))) : 10);
/** Keys for the whole computer. Two are held: Strg C alone would be taken from every other program. */
export const keysOk = (s: string): boolean => /^(?:(?:Control|Alt|Shift|Super)\+){2,3}(?:[A-Z0-9]|Space)$|^(?:(?:Control|Alt|Shift|Super)\+){1,3}F\d{1,2}$/.test(s) && /Control|Alt|Super/.test(s);
export const clampShare = (n: number): number => (Number.isFinite(n) ? Math.min(90, Math.max(10, Math.round(n * 10) / 10)) : 50);
export const clampWidth = (n: number): number => (Number.isFinite(n) ? Math.min(560, Math.max(180, Math.round(n))) : 260);
const names = (v: unknown, most: number): string[] => (Array.isArray(v) ? [...new Set(v.filter((p): p is string => typeof p === 'string' && p !== ''))].slice(0, most) : []);
export const cleanTree = (t: TreeState): TreeState => ({ open: t.open, width: clampWidth(t.width), sort: pick(SORTS, t.sort, 'name-asc'), folders: names(t.folders, 5000) });
export const cleanIgnored = (v: unknown): string[] => names(v, 200);
export const clampSize = (n: number): number => (Number.isFinite(n) ? Math.min(28, Math.max(12, Math.round(n))) : 16);

function parse(text: string): StoredSettings {
  const j = JSON.parse(text) as Partial<StoredSettings>;
  const d = defaults();
  const appearance = adopt(d.appearance, j.appearance);
  const backup = adopt(d.backup, j.backup);
  const pw = j.secrets?.password;
  const days = cleanDays(backup.days);
  const remind = adopt(d.remind, j.remind);
  const quick = adopt(d.quick, j.quick);
  const notes = adopt(d.notes, j.notes);
  return {
    version: 1,
    appearance: { theme: pick(THEMES, appearance.theme, 'system'), colour: pick(COLOURS, appearance.colour, 'petrol'), own: colourOk(appearance.own) ? appearance.own : d.appearance.own, split: clampShare(appearance.split), pair: clampShare(appearance.pair), noteSize: clampSize(appearance.noteSize), smallHead: appearance.smallHead, cards: appearance.cards, again: appearance.again, foreignEar: appearance.foreignEar },
    notes: { ...notes, opens: pick(OPENS, notes.opens, 'zuletzt') },
    functions: adopt(d.functions, j.functions),
    backup: { ...backup, every: pick(EVERY, backup.every, 'tag'), at: timeOk(backup.at) ? backup.at : d.backup.at, days: days.length > 0 ? days : ALL_DAYS },
    background: j.background === true,
    remind: { ...remind, before: clampBefore(remind.before), at: timeOk(remind.at) ? remind.at : d.remind.at },
    quick: { keys: keysOk(quick.keys) ? quick.keys : '', to: pick(['tag', 'neu'], quick.to, 'tag') },
    updates: adopt(d.updates, j.updates),
    vaults: Array.isArray(j.vaults)
      ? j.vaults.filter((v) => typeof v?.path === 'string' && /^[0-9a-f]{32}$/.test(v.id)).map(({ id, path, pinned, name, colour, folders, bin, hidden, agents, tree, ignored }) => ({
          id,
          path,
          pinned: Array.isArray(pinned) ? pinned.filter((p) => typeof p === 'string') : [],
          ...(typeof name === 'string' && name.trim() ? { name: name.trim().slice(0, 60) } : {}),
          ...(colourOk(colour) ? { colour } : {}),
          ...(typeof bin === 'object' && bin !== null ? { bin: Object.fromEntries(Object.entries(bin).filter(([, p]) => typeof p === 'string')) } : {}),
          ...(typeof agents === 'string' && agents ? { agents } : {}),
          ...(Array.isArray(hidden) ? { hidden: hidden.filter((w) => typeof w === 'string').slice(0, 2000) } : {}),
          ...(typeof tree === 'object' && tree !== null ? { tree: cleanTree(adopt(treeDefaults(), tree)) } : {}),
          ...(Array.isArray(ignored) ? { ignored: cleanIgnored(ignored) } : {}),
          ...(typeof folders === 'object' && folders !== null ? { folders: Object.fromEntries(Object.entries(folders).filter(([, c]) => colourOk(c))) } : {}),
        }))
      : [],
    current: typeof j.current === 'string' ? j.current : null,
    mail: readAccounts(j.mail),
    agents: readAgents(j.agents),
    secrets: {
      backupKey: typeof j.secrets?.backupKey === 'string' ? j.secrets.backupKey : null,
      // A password entry that cannot be read keeps the program locked instead of opening it.
      password: pw === null || pw === undefined ? null : { salt: String(pw.salt), hash: String(pw.hash) },
      mail: Object.fromEntries(Object.entries(j.secrets?.mail ?? {}).filter(([id, v]) => /^[0-9a-f]{16}$/.test(id) && typeof v === 'string')),
      agents: Object.fromEntries(Object.entries(j.secrets?.agents ?? {}).filter(([id, v]) => /^[a-z-]{1,40}$/.test(id) && typeof v === 'string')),
    },
  };
}

export class SettingsFile {
  private constructor(
    readonly file: string,
    readonly value: StoredSettings,
  ) {}

  static async open(dir: string): Promise<SettingsFile> {
    await mkdir(dir, { recursive: true });
    const file = join(dir, 'einstellungen.json');
    let text: string | null = null;
    try {
      text = await readFile(file, 'utf8');
    } catch (e) {
      if (errnoOf(e) !== 'ENOENT') throw e;
    }
    if (text === null) return new SettingsFile(file, defaults());
    try {
      return new SettingsFile(file, parse(text));
    } catch {
      // Kept for a look by hand, never silently overwritten.
      await rename(file, join(dirname(file), `einstellungen-defekt-${Date.now()}.json`)).catch(() => undefined);
      return new SettingsFile(file, defaults());
    }
  }

  private tail: Promise<void> = Promise.resolve();

  save(): Promise<void> {
    const next = this.tail.then(() => writeAtomic(this.file, JSON.stringify(this.value, null, 2)));
    this.tail = next.catch(() => undefined);
    return next;
  }

  known(path: string): KnownVault {
    return this.value.vaults.find((x) => x.path === path) ?? { id: randomBytes(16).toString('hex'), path };
  }

  remember(v: KnownVault): void {
    this.value.vaults = [v, ...this.value.vaults.filter((x) => x.id !== v.id)].slice(0, 20);
    this.value.current = v.id;
  }

  public(): PublicSettings {
    const { appearance, notes, functions, backup, background, remind, quick, updates, secrets } = this.value;
    return { appearance: { ...appearance }, notes: { ...notes }, functions: { ...functions }, backup: { ...backup }, password: secrets.password !== null, background, remind: { on: remind.on, before: remind.before, daily: remind.daily, at: remind.at }, quick: { ...quick }, updates: { ...updates } };
  }
}
