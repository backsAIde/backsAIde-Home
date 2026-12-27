import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { LANG, LANGS, type Lang, boardText, changeTask, cleanTagName, dirOf, EMPTY_BOARD, formatDate, isDay, isJsonCanvasPath, nextDate, noteName, periodicPath, renameTag, renderTemplate, replaceLine, resolveSubpath, setNoteProperty, tickTask, titleOf, withoutRepeat, type SortOrder, type TaskChange, addEntry, bareLines, linesWith, sameWord, tickEntry, wordsIn, linkMention, type Mention } from '@backsaide/core';
import { again, agenda, EVENT, reminders, type Again, type Agenda, type Reminder, type RemindSettings } from './agenda.js';
import { Agents, type AgentOptions } from './agents/agents.js';
import { BackupTarget, type BackupInfo, type BackupResult, type RestorePlan } from './backup.js';
import { HomeError } from './errors.js';
import { checkPath, markForeign, Queue } from './fsutil.js';
import { History } from './history.js';
import { importInto, type ImportReport } from './import.js';
import { Mailboxes } from './mail/mailboxes.js';
import { fileName, mailNote } from './mail/parse.js';
import type { OutFile } from './mail/service.js';
import { isNote, type Keyword, type Named, type OutLink } from './note-index.js';
import { CLIP_FOLDER, clipNote, ClipServer, fetchPage, withPictures, type ClipOptions } from './clip.js';
import { Embedder } from './embedder.js';
import { Meaning, type Embeds, type MeaningHit } from './meaning.js';
import { Modules, type ModuleId, type ModuleOptions } from './modules.js';
import { due, fixedTime, type Planner } from './schedule.js';
import { colourOk } from './agents/access.js';
import { clampBefore, clampShare, clampSize, cleanDays, COLOURS, EVERY, keysOk, SettingsFile, THEMES, timeOk, type Appearance, type KnownVault, type NoteSettings, type PublicSettings, type QuickSettings, cleanIgnored, cleanTree, defaults, treeDefaults, type Functions, type TreeState } from './settings.js';
import { bare, Texts, wordsOf, type ReadText, type TextHit } from './texts.js';
import { Vault, type NoteText, type VaultChange } from './vault.js';

const kdf = promisify<string, Buffer, number, { N: number; r: number; p: number; maxmem: number }, Buffer>(scrypt);
const hashPassword = (pw: string, salt: Buffer): Promise<Buffer> => kdf(pw.normalize('NFKC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });

/** Seals a secret so that only this user on this computer can open it (Windows: DPAPI). Null: not possible here. */
export interface SecretBox {
  seal(secret: string): string | null;
  open(sealed: string): string | null;
}

/** A folder with notes the person has opened here, under the name and colour they gave it. */
export interface Area {
  name: string;
  path: string;
  colour: string | null;
}
export interface BinEntry {
  name: string;
  folder: boolean;
  size: number;
  time: number;
  /** Where it was, when it was put away with this program. */
  from: string | null;
}
export interface OtherHit {
  area: string;
  root: string;
  path: string;
  snippet: string;
}
const BIN_HITS = 20;
const THREADS = Math.max(2, Math.min(8, availableParallelism()));
const areaOf = (v: KnownVault): Area => ({ name: v.name ?? basename(v.path), path: v.path, colour: v.colour ?? null });

/** What a note leads to and is named by, apart from the notes that link to it. */
export interface Around {
  to: OutLink[];
  here: Named[];
  there: Named[];
}
/** So much of a note is shown when the mouse rests on a link. */
const PEEK = 6000;

export interface HomeState {
  locked: boolean;
  settings: PublicSettings;
  vault: (Area & { pinned: string[]; folders: Record<string, string>; tree: TreeState; ignored: string[] }) | null;
  /** Name of the folder that is being read right now. */
  opening: string | null;
  /** Why the vault of last time is not open, for example a stick that is not plugged in. */
  problem: string | null;
  recent: Area[];
  /** `next`: when the next backup at a fixed time is due. */
  backup: { running: boolean; present: boolean; keyMissing: boolean; next: number | null };
}

export interface NoteCard {
  path: string;
  title: string;
  folder: string;
  mtime: number;
  ctime: number;
  preview: string;
  tags: string[];
  openTasks: number;
  /** A board (`.canvas`), not a text. */
  board: boolean;
}

export interface Listing {
  notes: NoteCard[];
  files: { path: string; size: number; mtime: number }[];
  folders: string[];
  unreadable: { path: string; reason: string }[];
}

type Events = { modules: []; remind: [Reminder]; vault: [VaultChange]; state: []; mail: [Record<string, number>]; agents: []; term: [{ id: string; data: string }] };

/** Where mails kept as notes go. */
const MAIL_FOLDER = 'E-Mails';
/** How every drawing made here begins; only such files are changed by drawing. */
const DRAWING = '<svg xmlns="http://www.w3.org/2000/svg" data-backsaide="1"';
/** What would break a link to the file or note. */
const linkable = (name: string): string => fileName(name).replace(/[[\]#^]/g, '_');

/** Pause between two looks at the backup place, and so between a failed backup and the next try. */
export const RETRY_MS = 30_000;
/** Pause between two looks at what is due. */
const REMIND_MS = 20_000;
const DAY_MS = 86_400_000;
/** More at once become one message. */
const SHOWN_REMINDERS = 3;
/** Where new appointments go. */
const EVENTS = 'Termine';
/** Property with the day a note comes back. */
const AGAIN = 'wiedervorlage';

/** First words of a note as plain text for the overview. */
function preview(text: string): string {
  let body = text.slice(0, 4000);
  if (body.startsWith('---\n')) {
    const end = body.indexOf('\n---', 3);
    body = end > 0 ? body.slice(end + 4) : '';
  }
  return body
    // Notes to a program and the signs of the tasks say nothing to a person.
    .replace(/%%[^%]*(?:%%|$)/g, '')
    .replace(/🔁.*$/gmu, withoutRepeat)
    .replace(/(?:[📅⏳🛫✅➕❌⏰]️?\s*\d{4}-\d{2}-\d{2}(?:[ T]\d{1,2}:\d{2})?|[⏫🔼🔽🔺⏬]️?)/gu, '')
    .replace(/^#{1,6}\s.*$/gm, '')
    .replace(/!\[\[[^\]\n]*\]\]|!\[[^\]\n]*\]\([^)\n]*\)/g, '')
    .replace(/\[\[(?:[^\]|\n]*\|)?([^\]\n]*)\]\]/g, '$1')
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s*)?|^>\s?(?:\[![^\]\n]*\]\s*)?|[*_`~=|]{1,3}/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

/** The whole program without its window: one open vault, settings, backup, start password. */
export class Home extends EventEmitter<Events> {
  private vaultNow: Vault | null = null;
  private problem: string | null = null;
  private opening: string | null = null;
  /** Counts the folders that were asked for: only the last one is taken. */
  private openings = 0;
  private isLocked: boolean;
  private failures = 0;
  private readonly attempts = new Queue();
  private timer: NodeJS.Timeout | null = null;
  private remindTimer: NodeJS.Timeout | null = null;
  private running: Promise<BackupResult> | null = null;
  private present = false;
  private retryMs = RETRY_MS;
  private stopped = false;
  private readonly cards = new WeakMap<object, NoteCard>();
  private readonly watching: boolean;
  /** Breaks off a backup that is running, between two files. */
  private readonly cut = new AbortController();
  private readonly clips = new ClipServer(async (p) => noteName(await this.clip(p)));
  private clipper: ClipOptions | null = null;
  readonly mailboxes: Mailboxes;
  readonly agents: Agents;
  readonly modules: Modules;
  readonly texts: Texts;
  readonly meaning: Meaning;
  private listening: AbortController | null = null;

  private constructor(
    private readonly dir: string,
    private readonly file: SettingsFile,
    private readonly box: SecretBox,
    schedule: boolean,
    agents: AgentOptions,
    private readonly planner: Planner | null,
    /** Only here for a backup: no agents, no mail. */
    private readonly quiet: boolean,
    modules: ModuleOptions,
    readText: ReadText | null,
    embeds: Embeds | null,
  ) {
    super();
    this.isLocked = file.value.secrets.password !== null;
    this.watching = schedule;
    this.mailboxes = new Mailboxes(file, box, (unread) => this.emit('mail', unread));
    this.modules = new Modules(join(dir, 'module'), () => this.emit('modules'), modules);
    this.texts = new Texts(join(dir, 'texte'), this.quiet ? null : readText);
    this.meaning = new Meaning(join(dir, 'bedeutung'), embeds ?? new Embedder(this.modules.folder('bedeutung')));
    if (this.isLocked) this.readFiles();
    this.agents = new Agents(this, join(dir, 'agenten'), file, box, agents);
    this.agents.on('changed', () => this.emit('agents'));
    this.agents.on('data', (id, data) => this.emit('term', { id, data }));
  }

  static async start(dir: string, box: SecretBox, opts: { schedule?: boolean; retryMs?: number; background?: boolean; agents?: AgentOptions; planner?: Planner | null; quiet?: boolean; modules?: ModuleOptions; readText?: ReadText; embeds?: Embeds; clip?: ClipOptions } = {}): Promise<Home> {
    const h = new Home(dir, await SettingsFile.open(dir), box, opts.schedule !== false && !opts.quiet, opts.agents ?? {}, opts.planner ?? null, opts.quiet === true, opts.modules ?? {}, opts.readText ?? null, opts.embeds ?? null);
    h.clipper = opts.clip ?? null;
    // Taken by another program: the settings say so when it is switched on again; the start goes on.
    if (!h.quiet && h.file.value.notes.clipper) await h.clips.start().catch((e: unknown) => ((h.file.value.notes.clipper = false), console.warn(e instanceof Error ? e.message : e)));
    // Counted from the first start on, not from the first look: what falls due in between is said as well.
    h.file.value.remind.seen ||= Date.now();
    if (!h.quiet) await h.agents.start();
    const last = h.file.value.vaults.find((v) => v.id === h.file.value.current);
    const opened = last ? h.openLast(last.path) : Promise.resolve();
    // Many notes on a slow disk take a while: the window must not wait for them.
    if (!opts.background) await opened;
    if (h.watching) {
      // An update or a move may have changed where the program lies.
      if (h.file.value.backup.closed) void h.plan().catch((e: unknown) => console.error(e));
      h.retryMs = opts.retryMs ?? RETRY_MS;
      void opened.then(() => h.loop());
      void opened.then(() => h.remindLoop());
      if (!h.isLocked) h.mailboxes.watch();
    }
    return h;
  }

  private async openLast(path: string): Promise<void> {
    try {
      await this.openVault(path);
    } catch (e) {
      if (this.vaultNow || this.opening) return;
      this.problem = e instanceof Error ? e.message : String(e);
      this.emit('state');
    }
  }

  /** With `now` a running backup is broken off; the next start makes up for it. */
  async stop(now = false): Promise<void> {
    this.stopped = true;
    if (now) this.cut.abort();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.remindTimer) clearTimeout(this.remindTimer);
    this.remindTimer = null;
    this.mailboxes.pause();
    this.modules.stop();
    this.listening?.abort();
    await Promise.all([this.texts.close(), this.meaning.close(), this.clips.stop()]);
    if (!this.quiet) await this.agents.stop();
    await this.running?.catch(() => undefined);
    await this.vaultNow?.close();
    await this.file.save();
  }

  // ---- state and settings

  state(): HomeState {
    const s = this.file.value;
    const place = s.backup.place;
    if (this.isLocked) {
      // Before the password, only what the lock screen needs.
      const d = this.file.public();
      return { locked: true, settings: { ...d, backup: { ...d.backup, place: null, id: null, lastError: null } }, vault: null, opening: null, problem: null, recent: [], backup: { running: false, present: false, keyMissing: false, next: null } };
    }
    return {
      locked: false,
      settings: this.file.public(),
      vault: this.vaultNow && { ...areaOf(this.entry() ?? { id: '', path: this.vaultNow.root }), path: this.vaultNow.root, pinned: [...(this.entry()?.pinned ?? [])], folders: { ...this.entry()?.folders }, tree: this.entry()?.tree ?? treeDefaults(), ignored: this.entry()?.ignored ?? [] },
      opening: this.opening && basename(this.opening),
      problem: this.problem,
      recent: s.vaults.map(areaOf),
      backup: { running: this.running !== null, present: this.present, keyMissing: place !== null && s.backup.encrypted && this.recoveryKey() === null, next: s.backup.every === 'zeit' ? fixedTime(s.backup, Date.now(), 'next') : null },
    };
  }

  get locked(): boolean {
    return this.isLocked;
  }

  private async changed(): Promise<void> {
    await this.file.save();
    this.emit('state');
  }

  async setAppearance(a: Partial<Appearance>): Promise<void> {
    const v = this.file.value.appearance;
    if (a.theme !== undefined && THEMES.includes(a.theme)) v.theme = a.theme;
    if (a.colour !== undefined && COLOURS.includes(a.colour)) v.colour = a.colour;
    if (a.own !== undefined && colourOk(a.own)) v.own = a.own;
    if (a.split !== undefined) v.split = clampShare(a.split);
    if (a.pair !== undefined) v.pair = clampShare(a.pair);
    if (a.noteSize !== undefined) v.noteSize = clampSize(a.noteSize);
    if (a.smallHead !== undefined) v.smallHead = a.smallHead;
    if (a.cards !== undefined) v.cards = a.cards;
    if (a.again !== undefined) v.again = a.again;
    if (a.foreignEar !== undefined) v.foreignEar = a.foreignEar;
    await this.changed();
  }

  async setFunctions(f: Partial<Functions>): Promise<void> {
    Object.assign(this.file.value.functions, f);
    await this.changed();
  }

  /** The folders beside the note: whether they are shown, how wide, and what is unfolded. */
  async setTree(t: Partial<TreeState>): Promise<void> {
    const v = this.entry();
    if (!v) return;
    const next = cleanTree({ ...(v.tree ?? treeDefaults()), ...t });
    v.tree = { ...next, folders: next.folders.filter((f) => this.vault.folders.has(f)) };
    await this.changed();
  }

  async setIgnored(folders: string[]): Promise<void> {
    const v = this.entry();
    if (!v) return;
    v.ignored = cleanIgnored(folders).filter((f) => this.vault.folders.has(f));
    await this.changed();
  }
  /** Whether a note is looked at by the search, the keywords and the graph. */
  private readonly looks = (path: string): boolean => !this.entry()?.ignored?.some((f) => path.startsWith(`${f}/`));

  async setNotes(n: Partial<NoteSettings>): Promise<void> {
    const v = this.file.value.notes;
    for (const k of ['attachments', 'newNotes', 'dailyFolder', 'dailyTemplate', 'templates'] as const) {
      const x = n[k];
      if (x !== undefined) v[k] = x.trim() === '' ? '' : checkPath(x.trim());
    }
    if (n.dailyFormat !== undefined) {
      if (!periodicPath(new Date(), { format: n.dailyFormat, folder: '', template: '' }, LANG)) throw new HomeError('invalid_input', 'Aus diesem Datumsformat wird kein gültiger Name.');
      v.dailyFormat = n.dailyFormat;
    }
    for (const k of ['templateDate', 'templateTime'] as const) {
      const f = n[k]?.trim();
      if (f === undefined) continue;
      if (f.length > 100) throw new HomeError('invalid_input', 'Diese Schreibweise ist zu lang.');
      v[k] = f || defaults().notes[k];
    }
    if (n.opens !== undefined) v.opens = n.opens;
    if (n.relink !== undefined) v.relink = n.relink;
    if (n.spellcheck !== undefined) v.spellcheck = n.spellcheck;
    if (n.clipper !== undefined) {
      await (n.clipper ? this.clips.start() : this.clips.stop());
      v.clipper = n.clipper;
    }
    if (n.readFiles !== undefined && n.readFiles !== v.readFiles) {
      v.readFiles = n.readFiles;
      if (v.readFiles) await this.openTexts();
      else await this.texts.drop();
    }
    await this.changed();
  }

  // ---- tasks, appointments, reminders

  agenda(): Agenda {
    return agenda(this.vault.index.notes.values(), this.file.value.notes.templates);
  }

  /** Changes one task when its line still reads like `raw`. */
  private async taskLine(path: string, line: number, raw: string, fn: (text: string, at: number) => string | null): Promise<void> {
    const v = this.vault;
    const n = await v.read(path);
    const lines = n.text.split(/\r?\n/);
    // Lines above it may have come or gone; the same line twice is told apart by its place only.
    const at = lines[line] === raw ? line : lines.filter((l) => l === raw).length === 1 ? lines.indexOf(raw) : -1;
    const next = at < 0 ? null : fn(n.text, at);
    if (next === null) throw new HomeError('conflict', 'Diese Aufgabe hat sich inzwischen geändert. Bitte noch einmal ansehen.');
    if (next !== n.text) await v.write(n.path, next, n.hash, true);
  }

  /** Ticks a task off. The day of the next one when it comes again. */
  async taskTick(path: string, line: number, raw: string): Promise<{ next: string | null; unknown: boolean }> {
    let r: { next: string | null; unknown: boolean } = { next: null, unknown: false };
    await this.taskLine(path, line, raw, (text, at) => {
      const t = tickTask(text, at, raw, true);
      if (t) r = { next: t.next, unknown: t.unknown };
      return t?.text ?? null;
    });
    return r;
  }

  /** Returns the line as it reads now, so that the next change to it can follow at once. */
  async taskChange(path: string, line: number, raw: string, to: TaskChange): Promise<string> {
    if (to.due && !isDay(to.due)) throw new HomeError('invalid_input', 'Dieses Datum gibt es nicht.');
    if (to.remind && !(isDay(to.remind.slice(0, 10)) && timeOk(to.remind.slice(11)))) throw new HomeError('invalid_input', 'Bitte Datum und Uhrzeit angeben.');
    if (to.repeat && nextDate(to.repeat, '2026-01-01') === null) throw new HomeError('invalid_input', 'Diese Wiederholung kennt backsAIde Home nicht.');
    const next = changeTask(raw, to);
    await this.taskLine(path, line, raw, (text, at) => replaceLine(text, at, raw, [next]));
    return next;
  }

  /** A new task at the end of the note of today. */
  async taskAdd(text: string, due: string | null): Promise<string> {
    const one = text.replace(/\s+/g, ' ').trim();
    if (!one) throw new HomeError('invalid_input', 'Was ist zu tun?');
    if (due && !isDay(due)) throw new HomeError('invalid_input', 'Dieses Datum gibt es nicht.');
    return this.toToday(changeTask(`- [ ] ${one}`, due ? { due } : {}));
  }

  private async toToday(lines: string): Promise<string> {
    const n = await this.daily(new Date());
    const nl = n.text.includes('\r\n') ? '\r\n' : '\n';
    const text = n.text === '' || n.text.endsWith('\n') ? n.text : n.text + nl;
    return (await this.vault.write(n.path, text + lines.replaceAll('\n', nl) + nl, n.hash, true)).path;
  }

  /** An appointment is a note of its own, so there is room for everything around it. */
  async eventAdd(title: string, day: string, time: string | null): Promise<NoteText> {
    if (!isDay(day) || (time !== null && !timeOk(time))) throw new HomeError('invalid_input', 'Bitte ein Datum und eine Uhrzeit wie 14:00 angeben.');
    return this.newNote(EVENTS, linkable(title.trim().replace(/\s*:\s+/g, ' - ') || 'Termin'), `---\n${EVENT}: ${day}${time ? `T${time}` : ''}\n---\n\n`);
  }

  /** Brings a note back on a day, or (with null) not any more. */
  async againOn(path: string, day: string | null): Promise<void> {
    if (day !== null && !isDay(day)) throw new HomeError('invalid_input', 'Dieses Datum gibt es nicht.');
    const v = this.vault;
    const n = await v.read(path);
    const next = setNoteProperty(n.text, AGAIN, day ?? undefined);
    if (next === null) throw new HomeError('invalid_input', 'Die Eigenschaften am Anfang der Notiz sind nicht richtig geschrieben. Bitte zuerst dort berichtigen.');
    if (next !== n.text) await v.write(n.path, next, n.hash, true);
  }

  /** Notes worth seeing again today. */
  again(): Again[] {
    const s = this.file.value;
    if (!s.appearance.again) return [];
    const cards = new Map(this.list().notes.map((n) => [n.path, n]));
    const skip = [s.notes.templates, s.notes.dailyFolder].filter(Boolean).map((f) => `${f}/`);
    const notes = [...this.vault.index.notes.values()].flatMap((n) => {
      const c = cards.get(n.path);
      const date = n.meta.properties[AGAIN];
      return c && (date !== undefined || (n.meta.properties[EVENT] === undefined && !skip.some((f) => n.path.startsWith(f)))) ? [{ path: c.path, title: c.title, preview: c.preview, mtime: c.mtime, ctime: c.ctime, date }] : [];
    });
    return again(notes, Date.now());
  }

  async setRemind(to: Partial<RemindSettings>): Promise<void> {
    const r = this.file.value.remind;
    if (to.at !== undefined && !timeOk(to.at)) throw new HomeError('invalid_input', 'Bitte eine Uhrzeit wie 09:00 eingeben.');
    // What was missed while they were off is not made up for.
    if (to.on && !r.on) r.seen = Date.now();
    Object.assign(r, to);
    r.before = clampBefore(r.before);
    await this.changed();
  }

  /** Says what is due since the last look, at most a day back. Locked, it does not tell what it is. */
  async remind(now = Date.now()): Promise<void> {
    const r = this.file.value.remind;
    if (!this.vaultNow) return;
    const from = Math.min(now, Math.max(r.seen || now, now - DAY_MS));
    r.seen = now;
    if (!r.on) return;
    const list = reminders(this.agenda(), r, from, now);
    if (list.length === 0) return;
    // Written first: said once is better than said again after a crash.
    await this.file.save();
    if (this.isLocked) this.emit('remind', { title: 'backsAIde Home', body: list.length === 1 ? 'Eine Erinnerung wartet auf dich.' : `${list.length} Erinnerungen warten auf dich.`, path: null });
    else if (list.length > SHOWN_REMINDERS) this.emit('remind', { title: `${list.length} Erinnerungen`, body: list.slice(0, 4).map((x) => x.body.split('\n')[0]).join('\n'), path: null });
    else for (const x of list) this.emit('remind', x);
  }

  private async remindLoop(): Promise<void> {
    await this.remind().catch((e: unknown) => console.error(e));
    if (!this.stopped) this.remindTimer = setTimeout(() => void this.remindLoop(), REMIND_MS);
  }

  // ---- speech

  /** What was said, as text. One recording at a time: each takes all the computer can give. */
  async speech(sound: Uint8Array, short = false): Promise<string> {
    if (this.listening) throw new HomeError('busy', 'Es wird gerade schon eine Aufnahme umgewandelt.');
    const cut = new AbortController();
    this.listening = cut;
    try {
      // Copied: the samples have to begin at an even place in memory.
      const pcm = new Int16Array(sound.slice(0, sound.length - (sound.length % 2)).buffer);
      return await (short ? this.modules.quick(pcm, THREADS, cut.signal) : this.modules.listen(pcm, THREADS, cut.signal));
    } finally {
      this.listening = null;
    }
  }
  speechReady(): Promise<void> {
    return this.isLocked || this.listening ? Promise.resolve() : this.modules.prepare(THREADS);
  }
  speechStop(): void {
    this.modules.unprepare();
    this.listening?.abort();
  }

  /** Puts a spoken entry on a list, or ticks one. Gives back what is needed to undo exactly that. */
  async spokenEntry(what: 'eintrag' | 'haken', path: string, item: string): Promise<{ path: string; name: string; before: string; hash: string } | null> {
    if (!isNote(path)) throw new HomeError('invalid_input', 'Das geht nur bei Notizen.');
    const clean = item.replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!clean) return null;
    const n = await this.vault.read(path);
    const next = what === 'eintrag' ? { text: addEntry(n.text, clean), name: clean } : tickEntry(n.text, clean);
    if (!next) return null;
    const w = await this.vault.write(n.path, next.text, n.hash);
    return { path: w.path, name: next.name, before: n.text, hash: w.hash };
  }

  /** Notes with an open entry that is meant, the open note before all others. */
  whereEntry(item: string, first: string | null): string[] {
    const has = (p: string): boolean => tickEntry(this.vault.index.notes.get(p)?.content ?? '', item) !== null;
    if (first && has(first)) return [first];
    return [...this.vault.index.notes.keys()].filter((p) => isNote(p) && has(p)).slice(0, 6);
  }

  /** A line at the end of a note. */
  async appendLine(path: string, line: string): Promise<void> {
    if (!isNote(path)) throw new HomeError('invalid_input', 'Das geht nur bei Notizen.');
    const n = await this.vault.read(path);
    const nl = n.text.includes('\r\n') ? '\r\n' : '\n';
    await this.vault.write(n.path, `${n.text}${n.text === '' || n.text.endsWith('\n') ? '' : nl}${line}${nl}`, n.hash, true);
  }

  // ---- the small window

  /** Known while locked too: the keys then bring up the password. */
  get quickKeys(): string {
    return this.file.value.quick.keys;
  }

  async setQuick(to: Partial<QuickSettings>): Promise<void> {
    if (to.keys !== undefined && to.keys !== '' && !keysOk(to.keys)) throw new HomeError('invalid_input', 'Bitte zwei Haltetasten wie Strg und Alt zusammen mit einem Buchstaben drücken.');
    Object.assign(this.file.value.quick, to);
    await this.changed();
  }

  /** Text from the small window. It goes into the note of today with the time, as a task, or becomes a note. */
  async quickNote(text: string, task: boolean, to = this.file.value.quick.to): Promise<string> {
    if (this.isLocked) throw new HomeError('locked', 'backsAIde Home ist gesperrt.');
    const clean = text.replace(/\r\n?/g, '\n').trim();
    if (!clean) throw new HomeError('invalid_input', 'Hier steht noch nichts.');
    const [first = '', ...more] = clean.split('\n');
    if (task) return this.toToday([`- [ ] ${first}`, ...more.map((l) => (l ? `  ${l}` : ''))].join('\n'));
    if (to === 'neu') return (await this.newNote(null, linkable(first.replace(/^#+\s*/, '').slice(0, 80)), `${clean}\n`)).path;
    return this.toToday([`- ${formatDate(new Date(), 'HH:mm')} ${first}`, ...more.map((l) => (l ? `  ${l}` : ''))].join('\n'));
  }

  /** Whether closing the window leaves the program running. */
  async setBackground(on: boolean): Promise<void> {
    this.file.value.background = on;
    await this.changed();
  }

  /** Whether a new version is looked for once a day, and when that was. */
  async setUpdates(u: { daily?: boolean; last?: number }): Promise<void> {
    Object.assign(this.file.value.updates, u);
    await this.changed();
  }

  // ---- start password

  private async check(pw: string): Promise<boolean> {
    const p = this.file.value.secrets.password;
    if (!p) return true;
    const want = Buffer.from(p.hash, 'hex');
    const have = await hashPassword(pw, Buffer.from(p.salt, 'hex'));
    return want.length === have.length && timingSafeEqual(want, have);
  }

  /** One attempt after the other: many at once would get around the growing pause. */
  private demand(pw: string): Promise<void> {
    return this.attempts.run(() => this.attempt(pw));
  }

  private async attempt(pw: string): Promise<void> {
    if (this.failures > 2) await new Promise((r) => setTimeout(r, Math.min(10_000, 500 * 2 ** (this.failures - 3))));
    if (await this.check(pw)) {
      this.failures = 0;
      return;
    }
    this.failures++;
    throw new HomeError('wrong_password', 'Das Passwort stimmt nicht.');
  }

  async unlock(pw: string): Promise<void> {
    await this.demand(pw);
    this.isLocked = false;
    if (this.watching) this.mailboxes.watch();
    this.readFiles();
    this.emit('state');
  }

  lock(): void {
    if (!this.file.value.secrets.password) throw new HomeError('invalid_input', 'Es ist kein Startpasswort gesetzt.');
    this.isLocked = true;
    this.listening?.abort();
    this.readFiles();
    this.mailboxes.pause();
    this.emit('state');
  }

  /** Sets, changes or (with null) switches off the start password. */
  async setPassword(old: string, next: string | null): Promise<void> {
    if (this.file.value.secrets.password) await this.demand(old);
    if (next === null) this.file.value.secrets.password = null;
    else {
      if (next.length < 4) throw new HomeError('invalid_input', 'Das Passwort braucht mindestens 4 Zeichen.');
      const salt = randomBytes(16);
      this.file.value.secrets.password = { salt: salt.toString('hex'), hash: (await hashPassword(next, salt)).toString('hex') };
    }
    await this.changed();
  }

  // ---- the vault

  get vault(): Vault {
    if (!this.vaultNow) throw new HomeError('no_vault', this.problem ?? 'Es ist kein Notizordner geöffnet.');
    return this.vaultNow;
  }

  /** The open vault, when it is still the one the window means. */
  vaultAt(root: string): Vault {
    const v = this.vault;
    if (v.root !== root) throw new HomeError('no_vault', 'Inzwischen ist ein anderer Notizordner geöffnet.');
    return v;
  }

  /** False when another folder was asked for meanwhile. */
  async openVault(path: string): Promise<boolean> {
    if (!isAbsolute(path)) throw new HomeError('invalid_path', 'Bitte einen vollständigen Pfad angeben.');
    const run = ++this.openings;
    this.opening = path;
    this.emit('state');
    try {
      return await this.takeVault(path, run);
    } finally {
      if (run === this.openings && this.opening) {
        this.opening = null;
        this.emit('state');
      }
    }
  }

  private async takeVault(path: string, run: number): Promise<boolean> {
    const root = await realpath(path).catch(() => {
      throw new HomeError('not_found', `Der Ordner „${path}“ ist nicht da. Ist das Laufwerk angeschlossen?`);
    });
    const entry = this.file.known(root);
    const vault = await Vault.open(root, new History(join(this.dir, 'verlauf', entry.id)));
    if (run !== this.openings || this.stopped) {
      await vault.close();
      return false;
    }
    if (this.vaultNow && this.vaultNow.root !== root) {
      await this.agents.vaultChanging();
      if (run !== this.openings || this.stopped) {
        await vault.close();
        return false;
      }
    }
    this.opening = null;
    // Swapped in one go: the folder and its number in the settings always belong together.
    const before = this.vaultNow;
    this.file.remember(entry);
    this.vaultNow = vault;
    this.problem = null;
    before?.removeAllListeners('change');
    vault.on('change', (c) => {
      this.emit('vault', c);
      this.texts.look();
      this.meaning.look();
    });
    await before?.close();
    void this.openTexts().catch((e: unknown) => console.error(e));
    void this.openMeaning().catch((e: unknown) => console.error(e));
    void vault.cleanTemp().catch(() => undefined);
    await this.changed();
    return true;
  }

  async createVault(parent: string, name: string): Promise<void> {
    const clean = checkPath(name);
    if (clean.includes('/')) throw new HomeError('invalid_path', 'Der Name darf keinen Schrägstrich enthalten.');
    const dir = join(parent, clean);
    await mkdir(dir, { recursive: true });
    const empty = (await readdir(dir)).length === 0;
    if ((await this.openVault(dir)) && empty) await this.vault.write('Willkommen.md', WELCOME, null);
  }

  list(): Listing {
    const v = this.vault;
    const notes: NoteCard[] = [];
    for (const n of v.index.notes.values()) {
      const board = isJsonCanvasPath(n.path);
      if (!isNote(n.path) && !board) continue;
      let c = this.cards.get(n.key);
      if (!c) {
        c = {
          path: n.path,
          title: titleOf(n.path),
          folder: dirOf(n.path),
          mtime: n.mtime,
          ctime: n.ctime,
          preview: board ? preview(boardText(n.content)) || 'Leere Pinnwand' : preview(n.content),
          board,
          tags: [...new Set(n.meta.tags.map((t) => t.tag))].slice(0, 12),
          openTasks: n.meta.tasks.filter((t) => !t.done).length,
        };
        this.cards.set(n.key, c);
      }
      notes.push(c);
    }
    return {
      notes: notes.sort((a, b) => b.mtime - a.mtime),
      files: [...v.files.values()].filter((f) => !isNote(f.path) && !isJsonCanvasPath(f.path)).map(({ path, size, mtime }) => ({ path, size, mtime })),
      folders: [...v.folders].sort((a, b) => a.localeCompare(b, 'de')),
      unreadable: [...v.unreadable].map(([path, reason]) => ({ path, reason })),
    };
  }

  // Whatever waits for something holds on to the vault it began with: another one may be opened meanwhile.

  private freeNote(v: Vault, folder: string, title: string, end = '.md'): string {
    const base = folder ? `${folder}/${title}` : title;
    for (let i = 1; ; i++) {
      const p = `${base}${i === 1 ? '' : ` ${i}`}${end}`;
      if (!v.has(p)) return p;
    }
  }

  newBoard(folder: string | null, title: string, text = EMPTY_BOARD): Promise<NoteText> {
    const v = this.vault;
    return v.write(this.freeNote(v, folder ?? this.file.value.notes.newNotes, title.trim() || 'Pinnwand', '.canvas'), text, null);
  }

  /** Keeps a drawing. One that is changed stays the file it was, with what it was in the history. */
  async drawing(note: string, path: string | null, svg: string): Promise<string> {
    if (!svg.startsWith(DRAWING)) throw new HomeError('invalid_input', 'Das ist keine Zeichnung.');
    const data = Buffer.from(svg, 'utf8');
    if (path === null) return this.attach(note, `Zeichnung ${formatDate(new Date(), 'YYYY-MM-DD HH-mm-ss')}.svg`, data);
    return this.vault.replaceFile(path, data, (old) => /\.svg$/i.test(path) && old.subarray(0, DRAWING.length).toString('utf8') === DRAWING);
  }
  /** A picture of the notes to draw on, whole and as text. The file itself is only read. */
  async pictureData(path: string): Promise<string> {
    const type = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', gif: 'gif' }[/\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? ''];
    if (!type) throw new HomeError('invalid_input', 'Auf diese Art von Bild lässt sich nicht zeichnen.');
    if ((this.vault.files.get(path)?.size ?? 0) > 12_000_000) throw new HomeError('too_large', 'Das Bild ist größer als 12 MB.');
    const b = await this.vault.bytes(path);
    if (!b) throw new HomeError('not_found', `„${path}“ gibt es nicht.`);
    return `data:image/${type};base64,${b.toString('base64')}`;
  }

  /** The text of a drawing made here; null for any other picture. */
  async drawingOf(path: string): Promise<string | null> {
    if (!/\.svg$/i.test(path) || (this.vault.files.get(path)?.size ?? Infinity) > 20_000_000) return null;
    const text = (await this.vault.bytes(path))?.toString('utf8') ?? '';
    return text.startsWith(DRAWING) ? text : null;
  }

  newNote(folder: string | null, title: string, text = ''): Promise<NoteText> {
    const v = this.vault;
    return v.write(this.freeNote(v, folder ?? this.file.value.notes.newNotes, title.trim() || 'Unbenannt'), text, null);
  }

  /** The note of that name if there is one anywhere, else a new empty one in the folder. An existing note is never changed. */
  async noteFor(name: string, folder: string): Promise<{ path: string; made: boolean }> {
    const v = this.vault;
    const want = name.toLowerCase();
    const same = [...v.index.notes.keys()].filter((p) => isNote(p) && titleOf(p).toLowerCase() === want);
    const there = same.find((p) => dirOf(p) === folder) ?? same.sort((a, b) => a.length - b.length)[0];
    if (there) return { path: there, made: false };
    return { path: (await this.newNote(folder, linkable(name))).path, made: true };
  }

  /** Where the daily note of a day stands, whether it is there or not. */
  dailyPath(when: Date): string | null {
    const s = this.file.value.notes;
    const path = (l: Lang): string | null => periodicPath(when, { format: s.dailyFormat, folder: s.dailyFolder, template: '' }, l);
    const own = path(LANG);
    // With names of months or days in it, the note may have been made while the program spoke another language. Not for
    // forms where another language would mean another day by the same figures.
    if (!own || !/MMM|dd/.test(s.dailyFormat) || /[wegGL]/.test(s.dailyFormat.replace(/\[[^\]]*\]/g, '')) || !this.vaultNow || this.vaultNow.has(own)) return own;
    return LANGS.map(path).find((p) => p !== null && this.vaultNow?.has(p)) ?? own;
  }

  /** The note of a day; it is made from the template the first time. */
  async daily(when: Date): Promise<NoteText> {
    const v = this.vault;
    const s = this.file.value.notes;
    const path = this.dailyPath(when);
    if (!path) throw new HomeError('invalid_input', 'Das Datumsformat der Tagesnotiz ergibt keinen gültigen Namen.');
    if (v.has(path)) return v.read(path);
    const text = s.dailyTemplate ? await this.template(s.dailyTemplate, path, when) : '';
    return v.write(path, text, null);
  }

  /** A template filled in for a note. Questions of a template are left as they are written. */
  async template(template: string, forNote: string, date = new Date()): Promise<string> {
    const t = await this.vault.read(template);
    const r = await renderTemplate(t.text, { title: noteName(forNote), path: forNote, now: new Date(), date, locale: LANG, dateFormat: this.file.value.notes.templateDate, timeFormat: this.file.value.notes.templateTime }, async () => null);
    return r.text;
  }

  templates(): string[] {
    const f = this.file.value.notes.templates;
    return f === '' ? [] : [...this.vault.index.notes.keys()].filter((p) => isNote(p) && p.startsWith(`${f}/`)).sort((a, b) => a.localeCompare(b, 'de'));
  }

  attach(note: string, name: string, data: Uint8Array, v = this.vault): Promise<string> {
    return v.addAttachment(this.file.value.notes.attachments || dirOf(note), name, data);
  }

  // ---- mail and notes

  /** Keeps a mail as a note, its files next to the other attachments. The mail itself stays where it is. */
  async mailToNote(id: string, folder: string, uid: number): Promise<string> {
    const v = this.vault;
    const m = await this.mailboxes.mail.read(id, folder, uid);
    const note = this.freeNote(v, MAIL_FOLDER, linkable(m.subject.slice(0, 120) || 'E-Mail ohne Betreff'));
    const links: string[] = [];
    for (const f of m.files) links.push(`- [[${await this.mailFileToNotes(id, folder, uid, f.n, note, v)}]]`);
    return (await v.write(note, mailNote(m, links), null)).path;
  }

  async mailFileToNotes(id: string, folder: string, uid: number, n: number, note = `${MAIL_FOLDER}/x.md`, v = this.vault): Promise<string> {
    const f = await this.mailboxes.mail.file(id, folder, uid, n);
    const path = await this.attach(note, linkable(f.name), f.content, v);
    await markForeign(await v.locate(path));
    return path;
  }

  /** A note or file of the vault goes along with a mail. It is read when the mail goes out. */
  async mailAttach(path: string): Promise<OutFile> {
    if (!this.vault.has(path)) throw new HomeError('not_found', `„${path}“ gibt es nicht.`);
    const file = await this.vault.locate(path);
    return this.mailboxes.mail.addFile({ name: basename(file), type: '', size: (await stat(file)).size, load: () => readFile(file) });
  }

  async move(from: string, to: string): Promise<{ path: string; relinked: string[]; failed: string[] }> {
    const entry = this.entry();
    const r = await this.vault.move(from, to, { relink: this.file.value.notes.relink });
    const follow = (p: string): string => (p === from || p.startsWith(`${from}/`) ? r.path + p.slice(from.length) : p);
    const coloured = Object.entries(entry?.folders ?? {});
    if (entry && (entry.pinned?.some((p) => follow(p) !== p) || coloured.some(([p]) => follow(p) !== p) || (entry.agents && follow(entry.agents) !== entry.agents) || [...(entry.tree?.folders ?? []), ...(entry.ignored ?? [])].some((p) => follow(p) !== p))) {
      entry.pinned = (entry.pinned ?? []).map(follow);
      entry.folders = Object.fromEntries(coloured.map(([p, c]) => [follow(p), c]));
      if (entry.agents) entry.agents = follow(entry.agents);
      if (entry.tree) entry.tree = { ...entry.tree, folders: entry.tree.folders.map(follow) };
      if (entry.ignored) entry.ignored = entry.ignored.map(follow);
      await this.changed();
    }
    return r;
  }

  /** Name and colour of an area. They stand in the settings; its folder keeps the name it has. */
  async setArea(path: string, a: { name?: string; colour?: string | null }): Promise<void> {
    const v = this.known(path);
    if (a.name !== undefined) {
      const name = a.name.trim().slice(0, 60);
      if (name && name !== basename(v.path)) v.name = name;
      else delete v.name;
    }
    if (a.colour === null) delete v.colour;
    else if (a.colour !== undefined) v.colour = a.colour;
    await this.changed();
  }

  /** Takes an area off the list. Its files are not touched, and its history and backups stay. */
  async forgetArea(path: string): Promise<void> {
    const v = this.known(path);
    if (v.id === this.file.value.current) throw new HomeError('busy', 'Dieser Bereich ist gerade offen. Wechsle zuerst in einen anderen.');
    this.file.value.vaults = this.file.value.vaults.filter((x) => x !== v);
    await this.changed();
  }

  /** The folder of the agents, made the first time. One with that name that holds notes of the person is left alone. */
  async agentsFolder(name: string): Promise<string> {
    const [v, e] = [this.vault, this.entry()];
    if (e?.agents) {
      const dir = await v.locate(e.agents);
      if ((await stat(dir).catch(() => null))?.isDirectory()) return dir;
    }
    for (let i = 1; i < 100; i++) {
      const path = i === 1 ? name : `${name} ${i}`;
      const dir = await v.locate(path);
      const s = await stat(dir).catch(() => null);
      if (s && (!s.isDirectory() || (await readdir(dir)).length > 0)) continue;
      if (!s) await v.createFolder(path);
      if (e) {
        e.agents = path;
        await this.changed();
      }
      return dir;
    }
    throw new HomeError('exists', `Für die Agenten ist kein Ordnername frei. Bitte einen der Ordner „${name}“ umbenennen.`);
  }

  async setFolderColour(folder: string, colour: string | null): Promise<void> {
    const v = this.entry();
    if (!v) return;
    if (!this.vault.folders.has(folder)) throw new HomeError('not_found', `Den Ordner „${folder}“ gibt es nicht.`);
    const rest = Object.entries(v.folders ?? {}).filter(([p]) => p !== folder && this.vault.folders.has(p));
    v.folders = Object.fromEntries(colour === null ? rest : [...rest, [folder, colour]]);
    await this.changed();
  }

  private known(path: string): KnownVault {
    const v = this.file.value.vaults.find((x) => x.path === path);
    if (!v) throw new HomeError('not_found', 'Diesen Bereich gibt es nicht mehr.');
    return v;
  }

  /** Looks in the areas that are not open. They are only read: nothing is watched, remembered or written there. */
  async searchOthers(text: string): Promise<{ hits: OtherHit[]; away: string[] }> {
    const hits: OtherHit[] = [];
    const away: string[] = [];
    for (const v of this.file.value.vaults.filter((x) => x.id !== this.file.value.current)) {
      const area = areaOf(v);
      try {
        const other = await Vault.open(v.path, null, { watch: false });
        const names = other.index.byName(text, 10);
        const found = other.index.search(text, { limit: 20 });
        const snippets = new Map([...other.index.forms(text, 20).map((f): [string, string] => [f.path, f.text]), ...found.hits.map((h): [string, string] => [h.path, h.snippets[0]?.text ?? ''])]);
        for (const p of [...new Set([...names, ...snippets.keys()])].filter((x) => isNote(x) || isJsonCanvasPath(x)).slice(0, 20)) hits.push({ area: area.name, root: v.path, path: p, snippet: snippets.get(p) ?? '' });
        await other.close();
      } catch (e) {
        if (e instanceof HomeError && e.code === 'invalid_input') throw e;
        away.push(area.name);
      }
    }
    return { hits, away };
  }

  /** Into the bin of the vault. Where it came from is kept, so that it can go back there. */
  async trash(path: string): Promise<string> {
    const inBin = await this.vault.trash(path);
    await this.binned(inBin, path);
    return inBin;
  }
  private async binned(inBin: string, path: string): Promise<void> {
    const v = this.entry();
    if (v) {
      v.bin = Object.fromEntries([...Object.entries(v.bin ?? {}), [inBin.replace(/^\.trash\//, ''), path]].slice(-1000));
      await this.changed();
    }
  }

  // ---- parts of notes, and what is around them

  async splitNote(path: string, base: string, from: number, to: number, title: string): Promise<{ path: string; step: string }> {
    const name = linkable(title.trim()) || 'Unbenannt';
    return this.vault.splitOff(path, base, from, to, `${dirOf(path) ? `${dirOf(path)}/` : ''}${name}.md`);
  }

  async joinNote(from: string, into: string): Promise<{ path: string; step: string; relinked: number; failed: number }> {
    const r = await this.vault.joinInto(from, into, { relink: this.file.value.notes.relink });
    await this.binned(r.inBin, from);
    return { path: r.path, step: r.step, relinked: r.relinked.length, failed: r.failed.length };
  }

  async stepBack(step: string): Promise<void> {
    const r = await this.vault.stepBack(step);
    if (r.inBin && r.made) await this.binned(r.inBin, r.made);
  }

  /** The beginning of the note a link leads to, or of the place in it. Nothing for a picture or a note that is not there. */
  peek(target: string, sub: string, source: string): { path: string; text: string } | null {
    const path = this.vault.index.resolve(target, source);
    const n = path && isNote(path) ? this.vault.index.notes.get(path) : undefined;
    if (!n) return null;
    const lines = n.content.split('\n');
    const at = resolveSubpath(n.meta, sub);
    let part: string[];
    if (at?.type === 'heading') {
      const end = n.meta.headings.find((h) => h.line > at.heading.line && h.level <= at.heading.level)?.line;
      part = lines.slice(at.heading.line, end);
    } else if (at) part = [lines[at.line] ?? ''];
    else part = lines.slice(bareLines(n.content).findIndex((l) => l !== ''));
    return { path: n.path, text: part.join('\n').slice(0, PEEK) };
  }

  around(path: string): Around {
    return { to: this.vault.index.outgoing(path), ...this.vault.index.mentions(path, this.looks) };
  }

  /** Makes a link of a name that stands in `path`. */
  async linkName(path: string, m: Mention, to: string): Promise<void> {
    const n = await this.vault.read(path);
    const next = linkMention(n.text, m, this.vault.index.linkText(to, n.path));
    if (next === null) throw new HomeError('conflict', 'An dieser Stelle hat sich die Notiz gerade geändert. Bitte noch einmal.');
    await this.vault.write(n.path, next, n.hash, true);
  }

  /** Files that only this note uses. When a note cannot be read, nobody knows what it uses: then none is named. */
  onlyIn(path: string): string[] {
    return this.vault.unreadable.size > 0 ? [] : this.vault.index.onlyIn(path);
  }

  graph(): { nodes: string[]; edges: [number, number][] } {
    const g = this.vault.index.graph();
    if (!this.entry()?.ignored?.length) return g;
    const at = new Map<number, number>();
    const nodes = g.nodes.filter((p, i) => this.looks(p) && (at.set(i, at.size), true));
    return { nodes, edges: g.edges.flatMap(([a, b]): [number, number][] => { const [x, y] = [at.get(a), at.get(b)]; return x === undefined || y === undefined ? [] : [[x, y]]; }) };
  }

  async near(q: string): Promise<MeaningHit[]> {
    return (await this.meaning.search(q, this.entry()?.ignored?.length ? 40 : 8)).filter((h) => this.looks(h.path)).slice(0, 8);
  }

  async binList(): Promise<BinEntry[]> {
    const from = this.entry()?.bin ?? {};
    return (await this.vault.bin()).map((b) => ({ ...b, from: from[b.name] ?? null }));
  }

  /** Things in the bin whose name or text has all the words. */
  async binSearch(text: string): Promise<BinEntry[]> {
    const want = wordsIn(text);
    if (want.length === 0) return [];
    const all = await this.binList();
    const plainName = (b: BinEntry): string => b.name.replace(/\.\w+$/, '');
    // Names are at hand; texts have to be read, so a very full bin is searched as far as the time reaches.
    const out = all.filter((b) => linesWith(plainName(b), want).length > 0);
    const until = Date.now() + 3000;
    for (const b of all) {
      if (out.length >= BIN_HITS || Date.now() > until) break;
      if (out.includes(b)) continue;
      const text = await this.vault.binText(b.name).catch(() => null);
      if (text !== null && linesWith(`${plainName(b)} ${text.replaceAll('\n', ' ')}`, want).length > 0) out.push(b);
    }
    return out.slice(0, BIN_HITS);
  }

  /** Back to where it was. A name that is taken meanwhile gets a number. */
  async binRestore(name: string): Promise<string> {
    const v = this.entry();
    const path = await this.vault.untrash(name, v?.bin?.[name] ?? name);
    if (v?.bin) delete v.bin[name];
    await this.changed();
    return path;
  }

  /** The keywords of the notes, without those the person has put away. With a text only the few that fit it. */
  keywords(text = ''): { word: string; count: number }[] {
    const away = new Set(this.entry()?.hidden);
    const w = text.trim().toLowerCase();
    const known = this.entry()?.ignored?.length ? this.vault.index.words().map((k) => ({ word: k.word, places: k.places.filter((p) => this.looks(p.path)) })).filter((k) => k.places.length > 0) : this.vault.index.words();
    const all = known.filter((k) => !away.has(k.word.toLowerCase()));
    const some = w === '' ? all : /\s/.test(w) || w.length < 2 ? [] : all.filter((k) => k.word.toLowerCase().startsWith(w) || (w.length > 2 && sameWord(k.word, w))).slice(0, 8);
    return some.map((k) => ({ word: k.word, count: k.places.length }));
  }
  keywordPlaces(word: string): Keyword['places'] {
    return this.vault.index.words().find((k) => k.word === word)?.places.filter((p) => this.looks(p.path)).slice(0, 200) ?? [];
  }
  async hideKeyword(word: string, on: boolean): Promise<void> {
    const v = this.entry();
    if (!v) return;
    const w = word.toLowerCase();
    v.hidden = [...(v.hidden ?? []).filter((x) => x !== w), ...(on ? [w] : [])].slice(-2000);
    await this.changed();
  }

  private entry(): KnownVault | undefined {
    return this.file.value.vaults.find((v) => v.id === this.file.value.current);
  }

  /** Keeps a note at the top of the overview. The mark stands in the settings, never in the note. */
  async pin(path: string, on: boolean): Promise<void> {
    const v = this.vault;
    const entry = this.entry();
    if (!entry) return;
    if (on && !v.has(path)) throw new HomeError('not_found', `Die Notiz „${path}“ gibt es nicht.`);
    // Marks of notes that are gone are cleared on the way.
    const rest = (entry.pinned ?? []).filter((p) => p !== path && v.has(p));
    entry.pinned = on ? [...rest, path] : rest;
    await this.changed();
  }

  /** Notes with a tag or one nested below it. */
  tagged(tag: string): string[] {
    const want = tag.toLowerCase();
    return [...this.vault.index.notes.values()]
      .filter((n) => isNote(n.path) && n.meta.tags.some((t) => t.tag.toLowerCase() === want || t.tag.toLowerCase().startsWith(`${want}/`)))
      .map((n) => n.path);
  }

  /** Renames a tag in every note. The state before goes into the history of each one. */
  async renameTag(from: string, to: string): Promise<{ changed: number; failed: string[] }> {
    const v = this.vault;
    const name = cleanTagName(to);
    if (name === null) throw new HomeError('invalid_input', 'Ein Schlagwort besteht aus Buchstaben, Ziffern, Bindestrich, Unterstrich und Schrägstrich und nicht nur aus Ziffern.');
    let changed = 0;
    const failed: string[] = [];
    for (const path of this.tagged(from)) {
      try {
        const n = await v.read(path);
        const r = renameTag(n.text, from, name);
        if (r.text === n.text) continue;
        await v.write(path, r.text, n.hash, true);
        changed++;
      } catch {
        failed.push(path);
      }
    }
    return { changed, failed };
  }

  history(path: string): Promise<{ id: string; time: number }[]> {
    return this.historyStore().list(path);
  }

  historyRead(path: string, id: string): Promise<string> {
    return this.historyStore().read(path, id);
  }

  private historyStore(): History {
    return new History(join(this.dir, 'verlauf', this.vaultId()));
  }

  private vaultId(): string {
    void this.vault;
    return this.file.value.current as string;
  }

  // ---- pages of the web

  /** Fetches a page and keeps it as a note. */
  async clipAddress(address: string): Promise<string> {
    if (!this.clipper) throw new HomeError('invalid_input', 'Das geht hier nicht.');
    return this.clip(await fetchPage(this.clipper.get, address));
  }
  private async clip(page: { url: string; html: string }): Promise<string> {
    const c = this.clipper;
    if (this.isLocked) throw new HomeError('locked', 'backsAIde Home ist gesperrt.');
    if (!c || !this.vaultNow) throw new HomeError('no_vault', 'In backsAIde Home ist gerade kein Notizordner offen.');
    const v = this.vaultNow;
    const p = await c.read(page);
    if (!p.markdown.trim()) throw new HomeError('invalid_input', 'Auf dieser Seite ist kein Text zu finden. Vielleicht zeigt sie ihn erst nach einer Anmeldung; dann hilft die Browser-Erweiterung.');
    const note = this.freeNote(v, CLIP_FOLDER, linkable(p.title.slice(0, 120) || new URL(page.url).hostname));
    const markdown = await withPictures(c.get, { url: page.url, markdown: p.markdown }, (name, data) => this.attach(note, linkable(name), data, v));
    if (this.isLocked) throw new HomeError('locked', 'backsAIde Home ist gesperrt.');
    return (await v.write(this.freeNote(v, CLIP_FOLDER, noteName(note)), clipNote({ ...p, url: page.url, markdown }, new Date()), null)).path;
  }

  // ---- text in pictures and PDFs

  private onBattery = false;
  private async openTexts(): Promise<void> {
    if (this.file.value.notes.readFiles && this.vaultNow && !this.stopped) await this.texts.open(this.vaultId(), this.vaultNow);
  }
  private readFiles(): void {
    for (const b of [this.texts, this.meaning]) void b.rest(this.isLocked || this.onBattery).catch((e: unknown) => console.error(e));
  }
  private async openMeaning(): Promise<void> {
    // Another vault, or none: what is known of the last one says nothing about this one.
    if (!this.quiet && (await this.modules.has('bedeutung')) && this.vaultNow && !this.stopped) await this.meaning.open(this.vaultId(), this.vaultNow);
  }
  async fetchModule(id: ModuleId): Promise<void> {
    await this.modules.fetch(id);
    if (id === 'bedeutung') await this.openMeaning();
  }
  async removeModule(id: ModuleId): Promise<void> {
    // Its program runs in the folder that goes, and what it learned is of no use without it.
    if (id === 'bedeutung' && (await this.modules.has(id))) await this.meaning.drop();
    await this.modules.remove(id);
  }
  battery(on: boolean): void {
    this.onBattery = on;
    this.readFiles();
  }
  textState(): { done: number; all: number; battery: boolean } {
    return { ...this.texts.state(), battery: this.onBattery };
  }
  textOf(path: string): string {
    return this.texts.textOf(path);
  }

  search(text: string, sort: SortOrder, limit: number): { texts: (TextHit & { note: string | null })[]; hits: { path: string; snippets: { line: number; text: string; ranges: [number, number][] }[]; matches: number }[]; total: number; names: string[] } {
    const r = text.trim() ? this.vault.index.search(text, { sort, limit, among: this.looks }) : { hits: [], total: 0 };
    // The file of a board is no text to read: found is what stands on its cards, and it is shown without the rest.
    const words = wordsOf(text);
    const says = (path: string): boolean => {
      if (!words) return false;
      const low = bare(`${titleOf(path)}\n${boardText(this.vault.index.notes.get(path)?.content ?? '')}`);
      return words.every((w) => low.includes(w));
    };
    const hits = r.hits.flatMap(({ path, snippets, matches }) => (isJsonCanvasPath(path) ? (says(path) ? [{ path, snippets: [], matches: 1 }] : []) : [{ path, snippets, matches }]));
    // „Tomaten“ also finds „Tomate“: what stands there in another form comes after the exact words.
    const seen = new Set(hits.map((h) => h.path));
    for (const f of this.vault.index.forms(text, limit)) if (this.looks(f.path) && hits.length < limit && !seen.has(f.path)) hits.push({ path: f.path, snippets: [{ line: f.line, text: f.text, ranges: [] }], matches: 1 });
    return { hits, total: Math.max(r.total - (r.hits.length - hits.length), hits.length), names: this.vault.index.byName(text, 40).filter(this.looks).slice(0, 8), texts: this.texts.search(text, 30).filter((t) => this.looks(t.path)).map((t) => ({ ...t, note: this.vault.index.backlinks(t.path)[0]?.path ?? null })) };
  }

  async import(source: string): Promise<ImportReport> {
    const v = this.vault;
    const r = await importInto(v.root, source);
    await v.rescan();
    return r;
  }

  // ---- backup

  private recoveryKey(): string | null {
    const k = this.file.value.secrets.backupKey;
    return k === null ? null : this.box.open(k);
  }

  private async target(): Promise<BackupTarget> {
    const b = this.file.value.backup;
    if (!b.place) throw new HomeError('backup_target', 'Es ist noch kein Sicherungsziel eingerichtet.');
    const t = await BackupTarget.open(b.place, b.encrypted ? this.recoveryKey() : null);
    // Another stick under the same drive letter is not our backup.
    if (t.info.id !== b.id || t.info.encrypted !== b.encrypted) throw new HomeError('backup_target', 'An diesem Ort liegt eine andere Sicherung als die eingerichtete. Ist der richtige Stick eingesteckt?');
    return t;
  }

  backupLook(place: string): Promise<{ id: string; encrypted: boolean } | null> {
    return BackupTarget.look(place);
  }

  /** Sets up a new place. The recovery key is given out this once so the person can print it. */
  async backupSetup(place: string, encrypted: boolean): Promise<{ recoveryKey: string | null }> {
    const apart = resolve(place);
    if (encrypted && this.box.seal('x') === null) throw new HomeError('backup_key', 'Dieser Rechner kann den Schlüssel nicht sicher aufbewahren. Die Sicherung geht hier nur ohne Verschlüsselung.');
    // Every area is backed up, so the place may lie in none of them.
    for (const root of new Set([this.vault.root, ...this.file.value.vaults.map((v) => v.path)])) await BackupTarget.assertApart(root, apart);
    const { target, recoveryKey } = await BackupTarget.create(apart, encrypted);
    this.adopt(apart, target, recoveryKey);
    await this.changed();
    return { recoveryKey };
  }

  /** Uses a place that already holds backups (after a new installation, or from a second computer). */
  async backupConnect(place: string, recoveryKey: string | null): Promise<void> {
    const t = await BackupTarget.open(resolve(place), recoveryKey);
    this.adopt(resolve(place), t, t.info.encrypted ? recoveryKey : null);
    await this.changed();
  }

  private adopt(place: string, t: BackupTarget, key: string | null): void {
    const v = this.file.value;
    v.secrets.backupKey = key === null ? null : this.box.seal(key);
    v.backup = { ...v.backup, place, id: t.info.id, encrypted: t.info.encrypted, lastOk: null, lastTry: null, lastError: null };
    this.present = true;
  }

  async backupForget(): Promise<void> {
    const v = this.file.value;
    if (v.backup.closed) await this.replan({ closed: false });
    v.secrets.backupKey = null;
    v.backup = { ...v.backup, place: null, id: null, lastOk: null, lastTry: null, lastError: null };
    await this.changed();
  }

  async backupEvery(every: (typeof EVERY)[number]): Promise<void> {
    await this.replan({ every });
  }

  async backupTime(at: string, days: number[]): Promise<void> {
    const clean = cleanDays(days);
    if (!timeOk(at)) throw new HomeError('invalid_input', 'Bitte eine Uhrzeit wie 20:00 eingeben.');
    if (clean.length === 0) throw new HomeError('invalid_input', 'Bitte mindestens einen Tag wählen.');
    await this.replan({ at, days: clean });
  }

  /** Whether the system starts the backup at the fixed time when the program is closed. */
  backupClosed(on: boolean): Promise<void> {
    if (on && !this.planner) throw new HomeError('invalid_input', 'Das geht auf diesem System noch nicht.');
    return this.replan({ closed: on });
  }

  private async plan(): Promise<void> {
    const b = this.file.value.backup;
    await this.planner?.set(b.closed && b.place && b.every === 'zeit' ? { at: b.at, days: b.days } : null);
  }

  /** Changes the times. When the system does not take them over, everything stays as it was. */
  private async replan(to: Partial<Pick<HomeState['settings']['backup'], 'every' | 'at' | 'days' | 'closed'>>): Promise<void> {
    const b = this.file.value.backup;
    const before = { every: b.every, at: b.at, days: b.days, closed: b.closed };
    Object.assign(b, to);
    if (before.closed || b.closed)
      try {
        await this.plan();
      } catch (e) {
        Object.assign(b, before);
        throw e;
      }
    await this.changed();
  }

  /** The backup that is due, for a start by the system. A NAS that has to wake up first gets some time. */
  async backupMissed(tries = 10, pauseMs = 30_000): Promise<void> {
    const b = this.file.value.backup;
    if (!b.place || !due(b, b.lastOk, Date.now())) return;
    for (let i = 1; ; i++)
      try {
        return void (await this.backupRun());
      } catch (e) {
        // Only a place that is not there may still come; anything else stays wrong.
        if (i >= tries || this.stopped || !(e instanceof HomeError && e.code === 'backup_target')) throw e;
        await new Promise((r) => setTimeout(r, pauseMs));
      }
  }

  backupRun(): Promise<BackupResult> {
    if (this.running) return this.running;
    const b = this.file.value.backup;
    const job = (async (): Promise<BackupResult> => {
      const v = this.vault;
      const id = this.vaultId();
      b.lastTry = Date.now();
      try {
        const target = await this.target();
        const r = await target.run(id, basename(v.root), v.root, undefined, this.cut.signal);
        const missed: string[] = [];
        // The areas that are not open belong to the notes as well. One that is not there does not spoil the rest.
        for (const x of this.file.value.vaults.filter((x) => x.id !== id)) {
          try {
            r.skipped.push(...(await target.run(x.id, basename(x.path), await realpath(x.path), undefined, this.cut.signal)).skipped);
          } catch (e) {
            if (this.cut.signal.aborted) throw e;
            missed.push(areaOf(x).name);
          }
        }
        b.lastOk = r.time;
        b.lastError = [r.skipped.length > 0 ? `${r.skipped.length} Dateien waren nicht lesbar.` : '', missed.length > 0 ? `Nicht gesichert: ${missed.join(', ')}.` : ''].filter(Boolean).join(' ') || null;
        return r;
      } catch (e) {
        if (this.cut.signal.aborted) throw e;
        b.lastError = e instanceof HomeError ? e.message : 'Die Sicherung ist fehlgeschlagen. Ist das Ziel noch da und genug Platz frei?';
        throw e instanceof HomeError ? e : new HomeError('backup_target', b.lastError);
      }
    })();
    this.running = job;
    this.emit('state');
    const done = (): void => {
      this.running = null;
      void this.changed();
    };
    job.then(done, done);
    return job;
  }

  /** The pause starts when a try has ended, so a slow place is not asked again at once. */
  private async loop(): Promise<void> {
    await this.tick().catch(() => undefined);
    if (!this.stopped) this.timer = setTimeout(() => void this.loop(), this.retryMs);
  }

  /** Looks at the chosen place only, never at other drives. */
  private async tick(): Promise<void> {
    const b = this.file.value.backup;
    if (!b.place) return;
    const was = this.present;
    this.present = await BackupTarget.look(b.place).then(
      (x) => x?.id === b.id,
      () => false,
    );
    if (was !== this.present) this.emit('state');
    if (!this.present || !this.vaultNow || this.running || b.every === 'aus') return;
    const now = Date.now();
    const plugged = !was && b.every !== 'zeit' && now - (b.lastOk ?? 0) > 300_000;
    if (plugged || due(b, b.lastOk, now)) await this.backupRun().catch(() => undefined);
  }

  /** The hint that nothing is backed up yet rests for two weeks. */
  async backupLater(): Promise<void> {
    this.file.value.backup.later = Date.now() + 14 * 86_400_000;
    await this.changed();
  }

  async backups(): Promise<{ list: (BackupInfo & { own: boolean; area: string })[] }> {
    const t = await this.target();
    const own = this.vaultId();
    const names = new Map(this.file.value.vaults.map((v) => [v.id, areaOf(v).name]));
    const all = await Promise.all((await t.vaults()).map((v) => t.list(v)));
    return { list: all.flat().map((b) => ({ ...b, own: b.vault === own, area: names.get(b.vault) ?? 'Anderer Bereich' })).sort((a, b) => b.time - a.time) };
  }

  async backupContents(b: BackupInfo): Promise<{ name: string; files: { path: string; size: number; mtime: number }[] }> {
    return (await this.target()).contents(b);
  }

  async backupFile(b: BackupInfo, path: string): Promise<Buffer> {
    return (await this.target()).file(b, path);
  }

  /** Brings one note or file back. The present state goes into the history; a file that differs gets a new name. */
  async backupRestoreFile(b: BackupInfo, path: string): Promise<string> {
    const v = this.vault;
    const data = await this.backupFile(b, path);
    if (isNote(path)) return v.putBack(path, data);
    return v.addAttachment(dirOf(path), noteName(path), data);
  }

  async backupPlan(b: BackupInfo): Promise<RestorePlan> {
    const { root } = this.vault;
    return (await this.target()).plan(b, root);
  }

  /** Puts a whole backup into the open vault. Every replaced note stays in the history. */
  async backupRestoreAll(b: BackupInfo): Promise<number> {
    const v = this.vault;
    const t = await this.target();
    return v.exclusive((keep) => t.restoreAll(b, v.root, keep));
  }
}

const WELCOME = `# Willkommen

Das ist deine erste Notiz. Schreib einfach los, gespeichert wird von selbst.

- **Notizen** links oben zeigt alle Notizen.
- **Strg K** sucht in allen Notizen und findet jede Funktion.
- Mit zwei eckigen Klammern verknüpfst du Notizen: [[Einkaufsliste]]
- Mit # setzt du ein Schlagwort: #start

- [ ] Eine Aufgabe zum Abhaken
- [ ] Unter Einstellungen, Sicherung einen Stick oder das NAS wählen
`;
