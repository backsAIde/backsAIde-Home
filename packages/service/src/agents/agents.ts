import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import { noteName } from '@backsaide/core';
import { HomeError } from '../errors.js';
import { checkPath, exists } from '../fsutil.js';
import type { Home, SecretBox } from '../home.js';
import type { SettingsFile } from '../settings.js';
import { colourOk, hashKey, JOB_WRITES, newAccess, newKey, portOk, TERMINAL, WRITES, type Access, type AgentSettings, type Place, type TerminalLook } from './access.js';
import { Approvals, type Approval } from './approvals.js';
import { KEY_ENV, PROGRAMS, SERVER, type Machine, type Program } from './catalog.js';
import { lastAnswer, readClaude, UseReader, type ClaudeFiles, type Use } from './claude-files.js';
import { Jobs, type Job } from './jobs.js';
import { NewsReader, type News } from './news.js';
import { enter, findCommand, run, searchPath, startOf, takeOut, writeExtension } from './programs.js';
import { AgentServer } from './server.js';
import { Sessions, type Limits, type SpawnPty, type Tab } from './sessions.js';
import { BRIEFINGS, installSkills } from './skills.js';
import { makeServer, type Caller } from './tools.js';

/** Where the agents work among the notes. It is made when the first of them starts. */
export const AGENTS_FOLDER = 'Agenten';

export interface ProgramState {
  id: string;
  name: string;
  maker: string;
  hint: string;
  found: boolean;
  version: string;
  /** It has a key of its own. */
  connected: boolean;
  installable: boolean;
  /** Page of the maker that says how to install it, '' where that goes with one click. */
  page: string;
  connectable: boolean;
  startable: boolean;
  jobs: boolean;
  resumes: boolean;
  /** An API key can be stored for it, and whether one is. */
  apiKey: boolean | null;
}

export interface AccessState extends Omit<Access, 'hash'> {
  connected: boolean;
}

export type TabView = Tab & {
  /** Ending it now would break something off. */
  busy: boolean;
  resumes: boolean;
};
/** Without the long texts: the page asks for those when they are looked at. */
export type ApprovalLine = Omit<Approval, 'note' | 'text'> & { note: string | null };
export type JobLine = Omit<Job, 'text' | 'steps'> & {
  /** The person gave it, not an agent from outside. */
  mine: boolean;
  last: string;
};

export interface AgentsState {
  on: boolean;
  port: number;
  running: boolean;
  problem: string | null;
  news: boolean;
  access: AccessState[];
  tabs: TabView[];
  approvals: ApprovalLine[];
  jobs: JobLine[];
  /** How many wait for the person, with a change or with a question. */
  waiting: number;
  projects: string[];
  sent: { text: string; time: number }[];
  terminal: TerminalLook;
  limits: Limits | null;
}

export interface Overview {
  /** Notes with a briefing, newest first. */
  briefings: string[];
  /** The daily note of today with its path, or null when there is none yet. */
  today: string | null;
}

export interface Counted {
  use: Use;
  counts: { skills: number; agents: number; commands: number; plugins: number };
}

export interface StartWish {
  agent: string;
  place: Place;
  sub: string;
  /** A skill or command that is sent as the first sentence, without slash; '' for none. */
  call: string;
}

/** What has to be handed to the person outside the window. The page never sees it. */
export interface Handover {
  /** Goes into the clipboard. */
  copy: string | null;
  /** Is opened with the program that belongs to it. */
  open: string | null;
}

export interface AgentOptions {
  spawn?: SpawnPty;
  machine?: Machine;
  version?: string;
}

type Events = { changed: []; data: [string, string] };

const FIVE_HOURS = 5 * 60 * 60_000;
const USED_MS = 60_000;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,120}$/u;
const program = (id: string): Program => {
  const p = PROGRAMS.find((x) => x.id === id);
  if (!p) throw new HomeError('not_found', 'Dieses Programm steht nicht in der Liste.');
  return p;
};

/** Everything around AI agents: who may come in, what waits for a click, and the conversations in their terminals. */
export class Agents extends EventEmitter<Events> {
  readonly approvals: Approvals;
  readonly sessions: Sessions;
  private readonly server: AgentServer;
  private readonly use = new UseReader();
  private readonly news = new NewsReader();
  private readonly machine: Machine;
  private readonly version: string;
  private jobsNow: Jobs | null = null;
  private problem: string | null = null;
  private ended = false;
  private readonly versions = new Map<string, string>();

  constructor(
    private readonly home: Home,
    private readonly dir: string,
    private readonly file: SettingsFile,
    private readonly box: SecretBox,
    o: AgentOptions,
  ) {
    super();
    this.machine = o.machine ?? { platform: process.platform, home: homedir(), env: process.env };
    this.version = o.version ?? '0.0.0';
    const changed = (): void => void this.emit('changed');
    this.approvals = new Approvals(changed);
    this.sessions = new Sessions(o.spawn ?? (() => { throw new Error('no terminal here'); }), {
      changed,
      data: (id, d) => this.emit('data', id, d),
      ended: (t) => this.sessionEnded(t),
    });
    this.server = new AgentServer({ caller: (k) => this.caller(k), make: (who) => makeServer(home, this, who, this.version), report: (t, k, b) => this.sessions.report(t, k, b) });
  }

  private get set(): AgentSettings {
    return this.file.value.agents;
  }

  get jobs(): Jobs {
    if (!this.jobsNow) throw new HomeError('busy', 'backsAIde Home startet noch.');
    return this.jobsNow;
  }

  async start(): Promise<void> {
    this.jobsNow = await Jobs.open(join(this.dir, 'aufgaben.json'), () => this.emit('changed'));
    // Settings of conversations from before a crash.
    await rm(join(this.dir, 'lauf'), { recursive: true, force: true }).catch(() => undefined);
    this.sessions.restore(this.set.tabs);
    if (this.set.on) await this.listen();
  }

  async stop(): Promise<void> {
    this.ended = true;
    this.set.tabs = this.sessions.saved();
    this.sessions.stopAll();
    this.approvals.clear('backsAIde Home wurde beendet.');
    await this.server.stop();
    await this.jobsNow?.settled();
  }

  private async changed(): Promise<void> {
    await this.file.save();
    this.emit('changed');
  }

  private async listen(): Promise<void> {
    try {
      await this.server.start(this.set.port);
      this.problem = null;
    } catch (e) {
      this.problem = e instanceof HomeError ? e.message : 'Der Zugang für Agenten ließ sich nicht öffnen.';
    }
  }

  async state(): Promise<AgentsState> {
    const s = this.set;
    const vault = this.home.state().vault?.path;
    return {
      on: s.on,
      port: s.port,
      running: this.server.port !== null,
      problem: this.problem,
      news: s.news,
      // Those nobody let in yet stand there with the rights they would get.
      access: [...PROGRAMS.filter((p) => p.connect && !s.access.some((a) => a.id === p.id)).map((p) => newAccess(p.id, p.name)), ...s.access].map(({ hash, ...a }) => ({ ...a, connected: hash !== null })),
      tabs: this.tabs(),
      approvals: this.approvals.list().map(({ id, agent, title, time, facts, yes, note }) => ({ id, agent, title, time, ...(facts ? { facts } : {}), ...(yes ? { yes } : {}), note: note?.path ?? null })),
      jobs: vault && this.jobsNow ? this.jobsNow.list(vault).slice(0, 100).map(({ text, steps, ...j }) => ({ ...j, mine: text !== '', last: steps.at(-1)?.text.split('\n')[0] ?? '' })) : [],
      waiting: this.waiting,
      projects: [...s.projects],
      sent: [...s.sent],
      terminal: s.terminal,
      limits: this.sessions.limits,
    };
  }

  get waiting(): number {
    return this.approvals.list().length + this.sessions.list().filter((t) => t.state === 'wartet').length;
  }

  private tabs(): TabView[] {
    const jobs = this.jobsNow?.list(this.home.state().vault?.path ?? '') ?? [];
    return this.sessions.list().map((t) => ({
      ...t,
      busy: t.state === 'arbeitet' || t.state === 'wartet' || (t.state === 'läuft' && (t.agent === 'install' || jobs.some((j) => j.id === t.job && j.state === 'läuft'))),
      resumes: PROGRAMS.some((p) => p.id === t.agent && p.resumes),
    }));
  }

  /** Whether ending this conversation, or any of them, would break something off. */
  working(id: string | null): boolean {
    return this.tabs().some((t) => (id === null || t.id === id) && (t.busy || (!t.resumes && this.sessions.loud(t.id))));
  }

  // ---- who may come in

  async setOn(on: boolean): Promise<void> {
    this.set.on = on;
    if (on) await this.listen();
    else {
      await this.server.stop();
      this.problem = null;
    }
    await this.changed();
    if (this.problem) throw new HomeError('busy', this.problem);
  }

  /** Programs outside keep the old address in their settings, so they have to be connected again. */
  async setPort(port: number): Promise<void> {
    if (!portOk(port)) throw new HomeError('invalid_input', 'Bitte eine Zahl zwischen 1024 und 65535 eingeben.');
    this.set.port = port;
    if (this.set.on) await this.listen();
    await this.changed();
    if (this.problem) throw new HomeError('busy', this.problem);
  }

  private get url(): string {
    return `http://127.0.0.1:${this.set.port}/mcp`;
  }

  /** The access of a program. It is made the first time with the careful settings. */
  private accessOf(p: Pick<Program, 'id' | 'name'>): Access {
    let a = this.set.access.find((x) => x.id === p.id);
    if (!a) this.set.access.push((a = newAccess(p.id, p.name)));
    return a;
  }

  private caller(key: string): Caller | null {
    const hash = hashKey(key);
    const tab = this.sessions.byKey(hash);
    const a = this.set.access.find((x) => (tab ? x.id === tab.agent : x.hash === hash));
    if (!a) return null;
    // Another area is open now: what lies there is none of its business.
    if (tab?.vault && tab.vault !== this.home.state().vault?.path) return null;
    const now = Date.now();
    if (now - (a.used ?? 0) > USED_MS) {
      a.used = now;
      void this.changed();
    }
    let job: Job | null = null;
    if (tab?.job) {
      const vault = this.home.state().vault?.path ?? '';
      try {
        job = this.jobs.get(tab.job, vault);
      } catch {
        // The job was removed, or it belongs to another folder: nothing is left that this agent may do.
        return null;
      }
    }
    return { access: a, job };
  }

  async setAccess(id: string, to: { write?: string; folders?: string[]; mail?: string[] }): Promise<void> {
    const a = this.set.access.find((x) => x.id === id) ?? this.accessOf(program(id));
    if (to.write !== undefined) a.write = WRITES.find((w) => w === to.write) ?? 'nie';
    if (to.folders) a.folders = [...new Set(to.folders.map((f) => checkPath(f)))].slice(0, 50);
    if (to.mail) {
      const known = this.home.mailboxes.accounts().map((x) => x.id);
      a.mail = known.filter((x) => to.mail?.includes(x));
    }
    // Asked under the old rights: the agent may ask again under the new ones.
    this.approvals.clear('Der Mensch hat die Rechte dieses Zugangs gerade geändert. Es wurde nichts geändert. Frage bei Bedarf noch einmal.', a.id);
    await this.changed();
  }

  /** Any other program that speaks MCP. */
  async addOther(name: string): Promise<Handover> {
    if (this.set.access.length >= 40) throw new HomeError('busy', 'Mehr als 40 Zugänge gehen nicht.');
    const a = newAccess(`x-${randomBytes(6).toString('hex')}`, name.trim().slice(0, 60) || 'Anderes Programm');
    const key = this.issue(a);
    this.set.access.push(a);
    await this.letIn();
    return { copy: JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: this.url, headers: { Authorization: `Bearer ${key}` } } } }, null, 2), open: null };
  }

  private issue(a: Access): string {
    const key = newKey();
    a.hash = hashKey(key);
    a.made = Date.now();
    a.used = null;
    return key;
  }

  /** The way in has to be open for whoever was let in just now. */
  private async letIn(): Promise<void> {
    if (!this.set.on || this.server.port === null) await this.setOn(true);
    else await this.changed();
  }

  private folders(p: Program): string[] {
    return searchPath(this.machine, p.places(this.machine));
  }

  private async find(p: Program): Promise<string | null> {
    if (p.command) return findCommand(p.command, this.folders(p), this.machine);
    for (const place of p.places(this.machine)) if (await exists(place)) return place;
    return null;
  }

  private async need(p: Program): Promise<string> {
    const file = await this.find(p);
    if (!file) throw new HomeError('not_found', `${p.name} ist auf diesem Rechner nicht installiert. Unter Einstellungen, Agenten geht das mit einem Klick.`);
    return file;
  }

  async programs(): Promise<ProgramState[]> {
    return Promise.all(
      PROGRAMS.map(async (p) => {
        const file = await this.find(p);
        if (file && p.command && !this.versions.has(file)) {
          const r = await run(file, ['--version'], this.machine, 10_000).catch(() => ({ ok: false, out: '' }));
          this.versions.set(file, r.ok ? (/\d+\.\d+[\w.-]*/.exec(r.out)?.[0] ?? '') : '');
        }
        return {
          id: p.id, name: p.name, maker: p.maker, hint: p.hint, found: file !== null, version: (file && this.versions.get(file)) ?? '',
          connected: this.set.access.some((a) => a.id === p.id && a.hash !== null),
          installable: p.winget !== null && this.machine.platform === 'win32', page: this.machine.platform === 'win32' ? '' : (p.page ?? ''), connectable: p.connect !== null, startable: p.launch !== null, jobs: p.jobs, resumes: p.resumes === true,
          apiKey: p.apiKey === null ? null : this.file.value.secrets.agents[p.id] !== undefined,
        };
      }),
    );
  }

  /** Gives a program its own key and writes both into its settings. */
  async connect(id: string): Promise<Handover> {
    const p = program(id);
    const c = p.connect;
    if (!c) throw new HomeError('invalid_input', `${p.name} braucht keinen eigenen Zugang.`);
    const a = this.accessOf(p);
    const before = { hash: a.hash, made: a.made, used: a.used };
    const key = this.issue(a);
    try {
      if (c.kind === 'extension') {
        const file = join(this.dir, 'backsAIde-Home.mcpb');
        await writeExtension(file, this.url, this.version);
        await this.letIn();
        return { copy: key, open: file };
      }
      await enter(p, c, await this.find(p), this.url, key, this.machine);
    } catch (e) {
      Object.assign(a, before);
      throw e;
    }
    await this.letIn();
    return { copy: null, open: null };
  }

  /** The key is worth nothing from now on, even when the entry in the other program cannot be removed. */
  async disconnect(id: string): Promise<void> {
    const a = this.set.access.find((x) => x.id === id);
    if (!a) return;
    a.hash = null;
    a.made = null;
    this.sessions.revoke(id);
    this.approvals.clear('Dieser Zugang wurde getrennt.', id);
    if (id.startsWith('x-')) this.set.access = this.set.access.filter((x) => x !== a);
    await this.changed();
    const p = PROGRAMS.find((x) => x.id === id);
    if (p?.connect) await takeOut(p.connect, await this.find(p), this.machine);
  }

  /** A key of the person's own for the maker of the program. Kept like the passwords of the mailboxes. */
  async setApiKey(id: string, key: string | null): Promise<void> {
    if (program(id).apiKey === null) throw new HomeError('invalid_input', 'Dieses Programm nimmt keinen Schlüssel an.');
    if (key === null) delete this.file.value.secrets.agents[id];
    else {
      if (!/^[\x21-\x7e]{16,400}$/.test(key.trim())) throw new HomeError('invalid_input', 'Das sieht nicht wie ein Schlüssel aus.');
      const sealed = this.box.seal(key.trim());
      if (sealed === null) throw new HomeError('invalid_input', 'Dieser Rechner kann den Schlüssel nicht sicher aufbewahren. Deshalb wird er nicht gespeichert.');
      this.file.value.secrets.agents[id] = sealed;
    }
    await this.changed();
  }

  // ---- for the tools of the agents

  installable(id: string): { name: string; maker: string; command: string } {
    const p = program(id);
    if (!p.winget || this.machine.platform !== 'win32') throw new HomeError('invalid_input', `${p.name} lässt sich von hier nicht installieren.`);
    return { name: p.name, maker: p.maker, command: ['winget', ...this.wingetArgs(p.winget)].join(' ') };
  }

  connectable(id: string): { name: string; where: string } {
    const p = program(id);
    if (!p.connect || p.connect.kind === 'extension') throw new HomeError('invalid_input', `${p.name} verbindet der Mensch selbst: in backsAIde Home unter Einstellungen, Agenten.`);
    return { name: p.name, where: p.connect.where };
  }

  private wingetArgs(id: string): string[] {
    return ['install', '--id', id, '--exact', '--source', 'winget', '--accept-source-agreements', '--accept-package-agreements'];
  }

  // ---- conversations

  private env(more: Record<string, string>, folders: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    // An agent started here is not a part of the one this program may have been started from.
    for (const [k, v] of Object.entries(this.machine.env)) if (v !== undefined && !/^(electron_|backsaide_|claudecode$|claude_code_(entrypoint|sse_port|session)|node_options$|path$)/i.test(k)) out[k] = v;
    return { ...out, PATH: folders.join(delimiter), TERM: 'xterm-256color', COLORTERM: 'truecolor', ...more };
  }

  private async where(p: Place): Promise<string> {
    if (p.at === 'notizen') return this.home.vault.root;
    if (p.at === 'agenten') return this.home.agentsFolder(AGENTS_FOLDER);
    if (p.at === 'eigener') {
      // Not the folder of the user: there Claude Code asks every single time whether it is trusted.
      const dir = join(this.dir, 'arbeit');
      await mkdir(dir, { recursive: true });
      return dir;
    }
    if (!this.set.projects.includes(p.dir)) throw new HomeError('invalid_input', 'Diesen Ordner hast du noch nicht ausgewählt.');
    if (!(await readdir(p.dir).then(() => true, () => false))) throw new HomeError('not_found', `Der Ordner „${p.dir}“ ist nicht da.`);
    return p.dir;
  }

  /** A folder from the dialog of the system. The last ones stay in the list. */
  async addProject(dir: string): Promise<void> {
    this.set.projects = [dir, ...this.set.projects.filter((x) => x !== dir)].slice(0, 20);
    await this.changed();
  }

  async startAgent(w: StartWish): Promise<string> {
    const p = program(w.agent);
    if (!p.launch) throw new HomeError('invalid_input', `${p.name} startet in seinem eigenen Fenster.`);
    if (w.sub && (p.id !== 'claude' || !NAME.test(w.sub))) throw new HomeError('invalid_input', 'Diesen Agenten gibt es nicht.');
    if (w.call && !NAME.test(w.call)) throw new HomeError('invalid_input', 'Diesen Befehl gibt es nicht.');
    const place = w.place.at === 'projekt' ? w.place.dir.split(/[\\/]/).filter(Boolean).pop() : w.place.at === 'notizen' ? 'Notizen' : '';
    const title = w.sub || (w.call ? `/${w.call}` : '') || (place ? `${p.name}, ${place}` : p.name);
    return this.begin(p, { title, sub: w.sub, place: w.place, job: null, call: w.call ? `/${w.call}` : '' });
  }

  /** Takes a resting or ended conversation up again. Work on a job starts anew with its order. Returns where it goes on. */
  async resume(id: string): Promise<string> {
    const t = this.sessions.get(id);
    if (t.state !== 'ruht' && t.state !== 'beendet') return id;
    if (t.agent === 'install') throw new HomeError('invalid_input', 'Eine Installation startest du unter Einstellungen, Agenten neu.');
    if (t.job) return this.startJob(t.job);
    const p = program(t.agent);
    await this.launch(p, await this.need(p), id, '');
    return id;
  }

  private async begin(p: Program, o: { title: string; sub: string; place: Place; job: string | null; call: string }): Promise<string> {
    const file = await this.need(p);
    if (!o.job) await this.where(o.place);
    const id = this.sessions.open({ vault: this.home.state().vault?.path ?? '', title: o.title, agent: p.id, sub: o.sub, place: o.place, job: o.job });
    try {
      await this.launch(p, file, id, o.call);
    } catch (e) {
      if (this.sessions.list().some((t) => t.id === id)) this.sessions.close(id);
      throw e;
    }
    return id;
  }

  private async launch(p: Program, file: string, id: string, prompt: string): Promise<void> {
    if (!p.launch) return;
    const t = this.sessions.get(id);
    if (t.vault && t.vault !== this.home.state().vault?.path) throw new HomeError('busy', `Dieses Gespräch gehört zum Bereich „${this.home.state().recent.find((a) => a.path === t.vault)?.name ?? basename(t.vault)}“. Wechsle zuerst dorthin.`);
    this.accessOf(p);
    await this.letIn();
    const cwd = await this.where(t.place);
    const dir = join(this.dir, 'lauf', id);
    await mkdir(dir, { recursive: true });
    const base = `http://127.0.0.1:${this.set.port}`;
    const token = this.sessions.token(id);
    const hook = [{ hooks: [{ type: 'http', url: `${base}/hook/${token}`, timeout: 5 }] }];
    // In its own folder it changes files there itself, and every other note only by way of this program.
    const fenced = t.place.at === 'agenten' || t.place.at === 'eigener';
    const mcpFile = join(dir, 'mcp.json');
    const settingsFile = join(dir, 'settings.json');
    // The key itself is not in there, only the name of the variable that holds it.
    await writeFile(mcpFile, JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: this.url, headers: { Authorization: `Bearer \${${KEY_ENV}}` } } } }));
    await writeFile(settingsFile, JSON.stringify({
      statusLine: { type: 'command', command: `${this.machine.platform === 'win32' ? 'curl.exe' : 'curl'} -s -m 2 --noproxy 127.0.0.1 --data-binary "@-" ${base}/stand/${token}` },
      hooks: { UserPromptSubmit: hook, Stop: hook, Notification: hook, PostToolUse: hook },
      ...(fenced ? { permissions: { blockWritesOutsideWorkingDirectories: true } } : {}),
    }));
    const key = newKey();
    const own = p.apiKey === null ? undefined : this.file.value.secrets.agents[p.id];
    const secret = own === undefined ? null : this.box.open(own);
    const args = p.launch({ url: this.url, mcpFile, settingsFile, sub: t.sub, talk: t.talk, resume: this.sessions.spoken(id), job: t.job !== null, fenced, prompt });
    const s = startOf(file, args, this.machine);
    const env = this.env({ [KEY_ENV]: key, ...(p.apiKey && secret ? { [p.apiKey]: secret } : {}) }, this.folders(p));
    this.sessions.run(id, { file: s.file, args: s.line ?? s.args, cwd, env, cols: 100, rows: 30 }, hashKey(key), () => void rm(dir, { recursive: true, force: true }).catch(() => undefined));
  }

  async closeTab(id: string): Promise<void> {
    this.sessions.close(id);
    this.set.tabs = this.sessions.saved();
    await this.changed();
  }

  /** One question for several conversations. Each answers for itself; one that cannot take it does not hold up the others. */
  async askAll(ids: readonly string[], text: string): Promise<{ id: string; problem: string | null }[]> {
    if (!text.trim()) throw new HomeError('invalid_input', 'Was willst du fragen?');
    const here = this.home.state().vault?.path;
    const r = await Promise.all(
      [...new Set(ids)].map(async (id) => {
        try {
          const t = this.sessions.get(id);
          if (t.vault && t.vault !== here) throw new HomeError('busy', 'gehört zu einem anderen Bereich');
          await this.sessions.ask(id, text);
          return { id, problem: null };
        } catch (e) {
          return { id, problem: e instanceof HomeError ? e.message : 'ist nicht erreichbar' };
        }
      }),
    );
    if (r.some((x) => x.problem === null)) await this.noteSent(text);
    return r;
  }

  /** The last answer of a conversation with Claude, from the record it keeps itself. Null for programs without one. */
  async lastAnswer(id: string): Promise<string | null> {
    const t = this.sessions.get(id);
    if (t.vault && t.vault !== this.home.state().vault?.path) throw new HomeError('busy', 'Diese Sitzung gehört zu einem anderen Bereich.');
    return t.agent === 'claude' ? lastAnswer(this.machine, t.talk) : null;
  }

  private sessionEnded(t: Tab): void {
    const vault = this.home.state().vault?.path;
    const j = vault && t.job ? this.jobsNow?.list(vault).find((x) => x.id === t.job) : undefined;
    if (j?.state === 'läuft') this.jobsNow?.update(j, { state: 'angehalten' });
  }

  /** Something that was sent with a button, for „Zuletzt gesendet“. */
  async noteSent(text: string): Promise<void> {
    this.set.sent = [{ text: text.slice(0, 200), time: Date.now() }, ...this.set.sent.filter((x) => x.text !== text)].slice(0, 30);
    await this.changed();
  }

  /** Runs the installation where the person can watch it. */
  async install(id: string): Promise<string> {
    const p = program(id);
    this.installable(id);
    const winget = await findCommand('winget', searchPath(this.machine, [join(this.machine.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps')]), this.machine);
    if (!winget || !p.winget) throw new HomeError('not_found', 'Der Paketdienst von Windows (winget) fehlt. Er heißt im Microsoft Store „App-Installer“. Danach geht die Installation hier mit einem Klick.');
    const tab = this.sessions.open({ vault: this.home.state().vault?.path ?? '', title: `${p.name} installieren`, agent: 'install', sub: '', place: { at: 'eigener' }, job: null });
    this.sessions.run(tab, { file: winget, args: this.wingetArgs(p.winget), cwd: this.machine.home, env: this.env({}, searchPath(this.machine, [])), cols: 100, rows: 30 }, null, () => this.versions.clear());
    return tab;
  }

  // ---- jobs

  async createJob(given: { text: string; agent: string; write: string; folders: string[] }): Promise<string> {
    const p = program(given.agent);
    if (!p.jobs) throw new HomeError('invalid_input', `${p.name} kann keine Aufgaben übernehmen.`);
    if (!given.text.trim()) throw new HomeError('invalid_input', 'Was soll der Agent tun?');
    const first = given.text.trim().split('\n')[0] ?? '';
    const job = this.jobs.create({ title: first.length > 80 ? `${first.slice(0, 77)}…` : first, text: given.text.trim(), agent: p.id, write: JOB_WRITES.find((w) => w === given.write) ?? 'nie', folders: given.folders.map((f) => checkPath(f)), vault: this.home.vault.root });
    await this.startJob(job.id);
    return job.id;
  }

  async startJob(id: string): Promise<string> {
    const j = this.jobs.get(id, this.home.vault.root);
    const p = program(j.agent);
    if (!p.jobs) throw new HomeError('invalid_input', 'Diesen Vorgang hat ein Agent von außen gemeldet. Er lässt sich hier nicht starten.');
    const old = this.sessions.list().find((t) => t.job === id);
    if (old && old.state !== 'beendet') return old.id;
    if (old) this.sessions.close(old.id);
    // The words of the person never stand on a command line: the agent reads them through its access.
    const tab = await this.begin(p, { title: j.title, sub: '', place: { at: 'eigener' }, job: id, call: `Erledige den Vorgang ${id} aus backsAIde Home. Lies ihn zuerst mit vorgang_lesen und melde jeden Schritt mit vorgang_melden.` });
    this.jobs.update(j, { state: 'läuft' });
    return tab;
  }

  async stopJob(id: string): Promise<void> {
    const tab = this.sessions.list().find((t) => t.job === id);
    if (tab) this.sessions.close(tab.id);
  }

  async removeJob(id: string): Promise<void> {
    await this.stopJob(id);
    this.jobs.remove(id, this.home.vault.root);
  }

  // ---- overview

  files(): Promise<ClaudeFiles> {
    return readClaude(this.machine, this.home.state().vault?.path ?? null);
  }

  installSkills(): Promise<{ added: string[]; kept: string[] }> {
    return installSkills(this.machine);
  }

  async overview(): Promise<Overview> {
    const v = this.home.vault;
    const day = this.home.dailyPath(new Date());
    return {
      briefings: [...v.index.notes.keys()].filter((p) => p.startsWith(`${BRIEFINGS}/`) && /^\d{4}-\d{2}-\d{2}$/.test(noteName(p))).sort().reverse().slice(0, 60),
      today: day && v.has(day) ? v.spelled(day) : null,
    };
  }

  /** What Claude Code used and what it can do. Reads many files, so it is asked apart from the notes. */
  async counted(): Promise<Counted> {
    const five = this.sessions.limits?.five;
    // The window of the subscription when it is known, otherwise simply the last five hours.
    const since = five && five.resets > Date.now() ? five.resets - FIVE_HOURS : Date.now() - FIVE_HOURS;
    const [f, use] = await Promise.all([this.files(), this.use.read(this.machine, since)]);
    return {
      use,
      counts: { skills: f.skills.length, agents: f.agents.length, commands: f.commands.length, plugins: f.plugins.length },
    };
  }

  async setNews(on: boolean): Promise<void> {
    this.set.news = on;
    await this.changed();
  }

  async readNews(again: boolean): Promise<News> {
    if (!this.set.news) throw new HomeError('invalid_input', 'Neues von GitHub ist ausgeschaltet.');
    return this.news.read(again);
  }

  async setTerminal(size: number, colours: TerminalLook['colours']): Promise<void> {
    if (colours && !Object.values(colours).every(colourOk)) throw new HomeError('invalid_input', 'Diese Farbe gibt es nicht.');
    this.set.terminal = { size: Math.min(TERMINAL.max, Math.max(TERMINAL.min, Math.round(size * 2) / 2)), colours };
    await this.changed();
  }

  /** The person opens other notes: nothing that was asked for the ones before may happen in these. */
  async vaultChanging(): Promise<void> {
    if (!this.ended) await this.approvals.drain('Inzwischen ist ein anderer Notizordner geöffnet. Es wurde nichts geändert.');
  }
}
