import type { EditorState } from '@codemirror/state';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { dirOf, isJsonCanvasPath, titleOf, type Entry } from '@backsaide/core';
import { itemDo, underMouse } from './item-menu.js';
import type { Appearance, Functions, HomeState, Listing, NoteSettings, TreeState, UpdateState, VaultChange } from '@backsaide/service';
import { agents } from './agent-store.js';
import { call, CallError, desk, errorText, on } from './bridge.js';
import { folderText } from './format.js';
import { mail } from './mail-store.js';
import type { Mark } from './outline.js';
import type { DrawWish } from './draw.js';
import { Session } from './session.js';

export type Section = 'ordner' | 'notizen' | 'planen' | 'module' | 'email' | 'agenten' | 'sicherung' | 'aussehen' | 'sperre' | 'ueber';
export type Overlay =
  | { t: 'notes'; q: string }
  | { t: 'settings'; at: Section }
  | { t: 'history' }
  | { t: 'outline' }
  | { t: 'graph' }
  | { t: 'days' }
  | { t: 'tasks' }
  | { t: 'voice' }
  | { t: 'words'; at: string }
  | { t: 'bin' }
  | { t: 'talk' }
  | { t: 'ask' }
  | { t: 'speech' }
  | { t: 'new'; kind: NewKind }
  | { t: 'area'; path: string }
  | { t: 'draw'; wish: DrawWish }
  | { t: 'backups' }
  | { t: 'keys' }
  | { t: 'job' }
  | { t: 'commands' };

export type NewKind = 'notiz' | 'ordner' | 'pinnwand' | 'tafel' | 'sprache' | 'webseite';

export interface Question {
  title: string;
  text?: string;
  /** With a label the dialog asks for a line of text. */
  label?: string;
  value?: string;
  ok: string;
  /** A second way to go on; the answer is then this text. */
  other?: string;
  cancel?: string;
}
export interface Choice {
  title: string;
  hint: string;
  items: { id: string; name: string }[];
}
export interface Toast {
  text: string;
  action?: { name: string; run: () => void };
}
/** What the open editor offers to the rest of the window. */
export interface EditorHandle {
  insert: (text: string) => void;
  wrap: (mark: string) => void;
  prefix: (mark: string) => void;
  goto: (sub: string) => void;
  /** Leads to a heading of the note. */
  jump: (h: Mark) => void;
  find: () => void;
  focus: () => void;
  /** What is chosen in the text, and the line of the cursor. Only while writing. */
  chosen?: () => { from: number; to: number; line: number };
  /** Puts a mark for a footnote at the cursor. Only while writing. */
  footnote?: () => void;
  /** Folds what the cursor is in, everything, or nothing any more. False: there is nothing to fold. */
  fold?: (what: 'hier' | 'zu' | 'auf') => boolean;
  /** The entry of a list at a place on the screen, and what can be done with it. */
  itemAt: (x: number, y: number) => ItemHandle | null;
}

export interface ItemHandle {
  item: Entry;
  /** Puts something in place of the line. False when the note has changed there meanwhile. */
  line: (next: (line: string) => string | null) => boolean;
  /** Below everything that belongs to it already. */
  below: (text: string) => boolean;
  move: (up: boolean) => boolean;
  remove: () => boolean;
}

const REMEMBERED = 50;
const AIM_MS = 600;
/** In a window this narrow the folders lie over the note. */
const narrow = (): MediaQueryList => matchMedia('(max-width: 900px)');

class Store {
  home: HomeState | null = null;
  listing: Listing | null = null;
  note: Session | null = null;
  overlay: Overlay | null = null;
  /** The main area shows the mailboxes. */
  mail = false;
  /** The agents lie over the main area, below an open note when there is one. */
  agent = false;
  /** The agents take the whole main area even though a note is open. */
  agentFull = false;
  /** Where the link under the mouse leads. */
  target = '';
  question: (Question & { done: (v: string | null) => void }) | null = null;
  choice: (Choice & { done: (id: string | null) => void }) | null = null;
  toast: Toast | null = null;
  /** The key of a new backup, until the person has kept it. Only in memory. */
  recovery: string | null = null;
  reading = false;
  /** Folder the overview shows, '' for all. */
  folder = '';
  /** Counts the ways home: the overview then starts afresh. */
  fresh = 0;
  /** Counts changes in the vault, so that lists made from it know when to ask again. */
  rev = 0;
  editor: EditorHandle | null = null;
  /** A place in the note that is about to open. */
  sub = '';
  /** What is known of a new version. Nobody was asked yet when it is null. */
  update: UpdateState | null = null;
  /** In a narrow window: the folders lie over the note. */
  treeOver = false;
  /** Whether the title of the open note waits for its name. */
  naming = false;
  /** A board is shown as its text. */
  asText = false;
  /** Cursor, undo steps and place on the page of notes that were open before. */
  readonly kept = new Map<string, { state: EditorState; top: number }>();

  private readonly watchers = new Set<() => void>();
  private readonly sessions = new Map<string, Session>();
  private back: string[] = [];
  private forth: string[] = [];
  private toastTimer = 0;
  private listAsked = false;
  private listTimer = 0;
  private listRuns = 0;
  /** Something changed that the list does not show yet. */
  listOld = false;
  /** When the mouse was last on its way: what it aims at must not move now. */
  private aimed = 0;

  // ---- telling the window

  watch(fn: () => void): () => void {
    this.watchers.add(fn);
    return () => void this.watchers.delete(fn);
  }

  readonly bump = (): void => {
    for (const w of this.watchers) w();
  };

  show(o: Overlay | null): void {
    this.overlay = o;
    // An old message would lie on what opens now.
    if (o && !this.toast?.action) this.toast = null;
    this.bump();
  }

  say(text: string, action?: Toast['action']): void {
    clearTimeout(this.toastTimer);
    this.toast = action ? { text, action } : { text };
    this.toastTimer = window.setTimeout(() => {
      this.toast = null;
      this.bump();
    }, action ? 9000 : 4500);
    this.bump();
  }

  /** The offer of a message was taken: it has done its work. */
  act(t: Toast): void {
    if (this.toast === t) this.toast = null;
    this.bump();
    t.action?.run();
  }

  /** Runs something the person asked for; what goes wrong is said, never swallowed. */
  readonly run = (fn: () => Promise<unknown>): void => {
    fn().catch((e: unknown) => {
      if (!(e instanceof CallError)) console.error(e);
      this.say(errorText(e));
    });
  };

  ask(q: Question): Promise<string | null> {
    this.question?.done(null);
    return new Promise((r) => {
      this.question = {
        ...q,
        done: (v) => {
          this.question = null;
          this.bump();
          r(v);
        },
      };
      this.bump();
    });
  }

  pick(c: Choice): Promise<string | null> {
    this.choice?.done(null);
    return new Promise((r) => {
      this.choice = {
        ...c,
        done: (id) => {
          this.choice = null;
          this.bump();
          r(id);
        },
      };
      this.bump();
    });
  }

  // ---- start, state, lock

  async start(): Promise<void> {
    on('state', () => this.run(() => this.refresh()));
    window.addEventListener('pointermove', () => (this.aimed = Date.now()), { passive: true });
    narrow().addEventListener('change', () => ((this.treeOver = false), this.bump()));
    on('vault', (c) => this.changed(c));
    agents.start();
    on('update', (u) => ((this.update = u), this.bump()));
    on('closing', (c) => this.run(() => this.close(c.ends && !c.atOnce)));
    on('mail', (unread) => mail.counted(unread));
    on('open', (path) => {
      if (this.home?.locked !== false) return;
      if (path) this.run(() => this.open(path));
      else this.show({ t: 'tasks' });
    });
    on('mailto', (url) => this.run(() => mail.mailto(url)));
    on('under', ({ x, y, id }) => void desk('menu', id, underMouse(x, y)).catch(() => undefined));
    on('chosen', (id) => this.run(() => itemDo(id)));
    on('target', (url) => {
      this.target = url;
      this.bump();
    });
    on('key', (k) => void window.dispatchEvent(new KeyboardEvent('keydown', { ...k, cancelable: true })));
    await this.refresh();
  }

  async refresh(): Promise<void> {
    const next = await call('state');
    // Read after the answer: several of these may be on their way at once.
    const before = this.home;
    this.home = next;
    if (next.locked) {
      this.forget(true);
      mail.forget();
      agents.forget();
    } else {
      const vault = next.vault?.path ?? '';
      if (vault !== this.vault) this.forget(false);
      this.vault = vault;
      if (!before || before.locked) this.run(() => (this.mail ? mail.enter() : mail.know()));
      if (!before || before.locked || vault !== before.vault?.path) this.run(() => (this.agent ? agents.know() : agents.refresh()));
      const path = this.reopen;
      this.reopen = null;
      if (path !== null) this.run(() => this.open(path));
    }
    this.bump();
  }

  /** The folder the open notes belong to. It stays while the program is locked and does not tell. */
  private vault = '';
  /** Counts how often everything was forgotten: an answer from before is not shown any more. */
  private era = 0;
  private reopen: string | null = null;

  /** Another vault, or locked: nothing of the notes stays on the screen. Text that is not on disk yet is kept. */
  private forget(locked: boolean): void {
    this.era++;
    if (!locked) this.reopen = null;
    else if (this.note) this.reopen = this.note.path;
    this.note = null;
    this.listing = null;
    const asked = this.listAsked;
    this.listAsked = false;
    this.overlay = null;
    // A message may name a note, and its offer belongs to the vault that was open.
    if (locked || this.toast?.action) this.toast = null;
    this.folder = '';
    this.question?.done(null);
    this.choice?.done(null);
    this.kept.clear();
    if (!locked) {
      this.back = [];
      this.forth = [];
      for (const s of [...this.sessions.values()]) this.release(s);
    } else for (const [p, s] of this.sessions) if (s.state === 'saved') this.sessions.delete(p);
    this.rev++;
    // Who shows the list asked for it once, when it appeared. While a folder opens the start page takes its place and it asks
    // anew; a small folder is open before that, and then the list has to be fetched for it.
    if (asked && !locked && !this.home?.opening) this.needList();
  }

  private release(s: Session): void {
    s.close();
    this.sessions.delete(s.path);
  }

  async lock(): Promise<void> {
    if (await this.settled()) await call('lock');
  }

  /** Shows a colour while the person is still choosing; it is saved with the last one. */
  tryColour(own: string): void {
    if (this.home) this.home.settings.appearance.own = own;
    this.bump();
  }

  /** Shows a changed setting at once. When it is refused, the real ones come back. */
  private async keep(save: () => Promise<unknown>): Promise<void> {
    this.bump();
    try {
      await save();
    } catch (e) {
      await this.refresh().catch(() => undefined);
      throw e;
    }
  }

  setAppearance(a: Partial<Appearance>): void {
    if (this.home) Object.assign(this.home.settings.appearance, a);
    this.run(() => this.keep(() => call('setAppearance', a)));
  }

  // ---- what can be switched on and off

  has(f: keyof Functions): boolean {
    return this.home?.settings.functions?.[f] === true;
  }
  setFunctions(f: Partial<Functions>): void {
    if (this.home) Object.assign(this.home.settings.functions, f);
    this.run(() => this.keep(() => call('setFunctions', f)));
  }

  get tree(): TreeState {
    return this.home?.vault?.tree ?? { open: false, width: 260, sort: 'name-asc', folders: [] };
  }
  get treeShown(): boolean {
    return this.has('tree') && (narrow().matches ? this.treeOver : this.tree.open);
  }
  setTree(t: Partial<TreeState>): void {
    if (this.home?.vault) this.home.vault.tree = { ...this.tree, ...t };
    this.run(() => this.keep(() => call('setTree', t)));
  }
  toggleTree(): void {
    if (!narrow().matches) return this.setTree({ open: !this.tree.open });
    this.treeOver = !this.treeOver;
    this.bump();
  }
  closeTreeOver(): void {
    if (!this.treeOver) return;
    this.treeOver = false;
    this.bump();
  }
  /** Opens these folders in the tree as well. */
  unfold(folders: string[]): void {
    this.setTree({ folders: [...new Set([...this.tree.folders, ...folders])] });
  }

  setNotes(n: Partial<NoteSettings>): Promise<void> {
    // Counts at once, like the other settings: the next note may be opened before the answer is there.
    if (this.home) Object.assign(this.home.settings.notes, n);
    return this.keep(() => call('setNotes', n));
  }

  // ---- saving

  /** Open notes whose text is not on disk. */
  unsaved(): Session[] {
    return [...this.sessions.values()].filter((s) => s.state !== 'saved');
  }

  /** Brings every open text to disk. Where two versions stand against each other, both are kept. */
  async save(): Promise<Session[]> {
    for (const s of this.unsaved()) {
      try {
        await s.flush();
        if (s.state === 'conflict') await s.resolve('mine');
        if (s.state === 'gone' && s.edited) await s.revive();
        if (s.state === 'gone') this.sessions.delete(s.path);
      } catch (e) {
        s.problem = errorText(e);
      }
    }
    return this.unsaved();
  }

  /** True when nothing is left to save, or the person gives it up. */
  private async settled(): Promise<boolean> {
    const left = await this.save();
    if (left.length === 0) return true;
    const names = left.map((s) => `„${titleOf(s.path)}“`).join(', ');
    const yes = await this.ask({
      title: 'Noch nicht gespeichert',
      text: `${names} konnte nicht gespeichert werden. ${left[0]?.problem ?? ''} Wenn du jetzt weitermachst, geht der letzte Stand verloren.`,
      ok: 'Trotzdem weiter',
      cancel: 'Zurück zur Notiz',
    });
    return yes !== null;
  }

  private async close(askAgents: boolean): Promise<void> {
    const left = (await this.save()).length > 0;
    if (left || mail.letter?.changed) {
      await desk('stay');
      if (left && !(await this.settled())) return;
      if (!(await mail.settled('Noch nicht gesendet', 'Zurück zur E-Mail'))) return;
    }
    // Asked last: an agent may have begun while the other questions were open.
    if (askAgents && !this.home?.locked && (await call('agentWorking', null))) {
      await desk('stay');
      if ((await this.ask({ title: 'Ein Agent arbeitet noch', text: 'Wenn du backsAIde Home jetzt beendest, hört er sofort auf. Mit „Im Hintergrund weiterlaufen“ unter Einstellungen, Sicherung arbeitet er nach dem Schließen weiter.', ok: 'Trotzdem beenden', cancel: 'Weiterarbeiten lassen' })) === null) return;
    }
    await desk('closed');
  }

  /** Something that swaps the vault: first everything is saved. */
  async swap(fn: () => Promise<unknown>): Promise<void> {
    if (await this.settled()) await fn();
  }

  // ---- the vault changed

  private changed(c: VaultChange): void {
    this.rev++;
    for (const p of c.paths) {
      const s = this.sessions.get(p);
      if (s && (c.origin === 'outside' || s.state === 'saved')) void s.outside();
    }
    // Kept fresh even while a note covers it: a list that sorts itself anew under the mouse leads to the wrong note.
    if (this.listAsked) {
      this.listOld = true;
      this.loadIn(this.overlay?.t === 'notes' || !this.covered || this.treeShown ? 150 : 2000);
    }
    this.bump();
  }

  /** The overview needs the list of notes. */
  needList(): void {
    if (this.listAsked && !this.listOld) return;
    this.listAsked = true;
    this.run(() => this.load());
  }

  /** While somebody aims at a card the list keeps its order, or the click would lead to another note. */
  private loadIn(ms: number): void {
    clearTimeout(this.listTimer);
    this.listTimer = window.setTimeout(() => {
      const rest = this.aimed + AIM_MS - Date.now();
      if (rest > 0) this.loadIn(rest);
      else this.run(() => this.load());
    }, ms);
  }

  private async load(): Promise<void> {
    clearTimeout(this.listTimer);
    const run = ++this.listRuns;
    this.listOld = false;
    const l = await call('list');
    if (run !== this.listRuns || !this.listAsked) return;
    this.listing = l;
    this.bump();
  }

  // ---- notes

  /** Counts the notes that were asked for: of two on their way the later one stays. */
  private asks = 0;

  async open(path: string, sub = '', step: 'new' | 'back' | 'forth' = 'new'): Promise<void> {
    const ask = ++this.asks;
    const lay = this.overlay;
    const same = this.note?.path === path;
    if (!same) {
      const before = this.note;
      let s = this.sessions.get(path);
      if (s) void s.outside();
      else {
        const era = this.era;
        const n = await call('read', path);
        if (era !== this.era || ask !== this.asks) return;
        s = this.sessions.get(n.path) ?? new Session(n, this.vault, this.bump);
        this.sessions.set(n.path, s);
      }
      if (before) {
        if (step !== 'forth' && step !== 'back') this.forth = [];
        (step === 'back' ? this.forth : this.back).push(before.path);
        this.back = this.back.slice(-REMEMBERED);
        void before.flush().then(() => {
          if (this.note !== before && before.state === 'saved') this.sessions.delete(before.path);
        });
      }
      this.note = s;
      this.naming = false;
      const opens = this.home?.settings.notes?.opens ?? 'zuletzt';
      if (opens !== 'zuletzt') this.reading = opens === 'lesen';
    }
    this.mail = false;
    // A note that is opened wants to be seen; the agents stay below it.
    this.agentFull = false;
    this.sub = sub;
    // What was opened while the note was on its way, like the window for speaking, stays.
    if (this.overlay === lay) this.overlay = null;
    this.bump();
    if (same && sub) this.editor?.goto(sub);
  }

  can(step: 'back' | 'forth'): boolean {
    return (step === 'back' ? this.back : this.forth).length > 0;
  }

  async go(step: 'back' | 'forth'): Promise<void> {
    // Read anew each time: opening a note puts other lists in their place.
    const way = (): string[] => (step === 'back' ? this.back : this.forth);
    for (let p = way().at(-1); p !== undefined; p = way().at(-1)) {
      if (p !== this.note?.path)
        try {
          await this.open(p, '', step);
          // Overtaken by another note, it was not gone to: it stays on the way.
          if (this.note?.path !== p) return;
          const i = way().lastIndexOf(p);
          if (i >= 0) way().splice(i, 1);
          return this.bump();
        } catch (e) {
          // Deleted meanwhile: go on to the one before.
          if (!(e instanceof CallError) || e.code !== 'not_found') throw e;
        }
      way().pop();
    }
    this.bump();
  }

  /** Something other than the overview takes the main area. */
  get covered(): boolean {
    return this.note !== null || this.mail || this.agent;
  }

  showMail(): void {
    this.leave();
    this.mail = true;
    this.bump();
    this.run(() => mail.enter());
  }

  /** Opens the agents, below the note that is open. */
  showAgent(): void {
    if (this.mail) this.leave();
    this.agentFull = false;
    this.agent = true;
    this.overlay = null;
    this.bump();
  }
  hideAgent(): void {
    this.agent = false;
    this.bump();
    this.editor?.focus();
  }

  /** The overview takes the main area. */
  leave(): void {
    const n = this.note;
    if (n) {
      this.back.push(n.path);
      void n.flush().then(() => {
        if (this.note !== n && n.state === 'saved') this.sessions.delete(n.path);
      });
    }
    this.note = null;
    this.mail = false;
    this.agent = false;
    this.overlay = null;
    this.bump();
  }

  /** The overview as it is at the start: every folder, no search. */
  goHome(): void {
    this.fresh++;
    this.folder = '';
    this.leave();
  }

  isPinned(path: string): boolean {
    return this.home?.vault?.pinned.includes(path) ?? false;
  }

  /** Closes a note that is gone from the disk, without writing it. */
  drop(s: Session): void {
    this.release(s);
    if (this.note === s) this.note = null;
    this.bump();
  }

  async create(title = '', folder: string | null = null, text = ''): Promise<void> {
    const n = await call('newNote', folder, title, text);
    await this.open(n.path);
    this.reading = false;
    this.naming = title === '';
    this.bump();
  }

  async rename(name: string): Promise<void> {
    const s = this.note;
    const clean = name.trim();
    if (!s || clean === '' || clean === titleOf(s.path)) return;
    if (clean.includes('/')) throw new CallError('invalid_path', 'Der Name darf keinen Schrägstrich enthalten.');
    await this.moveTo(s.path, `${dirOf(s.path) ? `${dirOf(s.path)}/` : ''}${clean}${isJsonCanvasPath(s.path) ? '.canvas' : '.md'}`);
  }

  /** Moves or renames a note, file or folder. Open notes follow. False when a link could not be corrected. */
  async moveTo(from: string, to: string): Promise<boolean> {
    const inside = (p: string): boolean => p === from || p.startsWith(`${from}/`);
    for (const s of this.sessions.values()) if (inside(s.path) && !(await s.flush())) throw new CallError('busy', `„${titleOf(s.path)}“ ist noch nicht gespeichert.`);
    const r = await call('move', from, to);
    const follow = (p: string): string => (inside(p) ? r.path + p.slice(from.length) : p);
    for (const s of [...this.sessions.values()])
      if (inside(s.path)) {
        this.sessions.delete(s.path);
        s.path = follow(s.path);
        this.sessions.set(s.path, s);
        // A change from outside under the new name may have been reported before the name was known here.
        void s.outside();
      }
    this.back = this.back.map(follow);
    this.forth = this.forth.map(follow);
    if (inside(this.folder)) this.folder = follow(this.folder);
    this.bump();
    if (r.failed.length > 0) this.say(`Verschoben. In ${r.failed.length} Notizen ließ sich der Verweis nicht anpassen.`);
    else if (r.relinked.length > 0) this.say(`Verweise in ${r.relinked.length === 1 ? 'einer Notiz' : `${r.relinked.length} Notizen`} angepasst.`);
    return r.failed.length === 0;
  }

  async pickFolder(title: string): Promise<string | null> {
    const l = await call('list');
    return this.pick({ title, hint: 'Ordner suchen', items: [{ id: '', name: 'Hauptordner' }, ...l.folders.map((f) => ({ id: f, name: folderText(f) }))] });
  }

  async moveAsk(path: string): Promise<void> {
    const to = await this.pickFolder(`„${titleOf(path)}“ verschieben nach`);
    if (to === null || to === dirOf(path)) return;
    await this.moveTo(path, `${to ? `${to}/` : ''}${path.slice(path.lastIndexOf('/') + 1)}`);
  }

  async trash(path: string): Promise<void> {
    const s = this.sessions.get(path);
    if (s && !(await s.flush())) throw new CallError('busy', 'Die Notiz ist noch nicht gespeichert.');
    const only = 'Nur die Notiz';
    let files = this.has('orphans') && /\.md$/i.test(path) ? await call('onlyIn', path) : [];
    if (files.length > 0) {
      const some = files.slice(0, 5).map((f) => `„${f.slice(f.lastIndexOf('/') + 1)}“`).join(', ');
      const answer = await this.ask({
        title: 'Auch die Anhänge in den Papierkorb?',
        text: files.length === 1 ? `${some} wird in keiner anderen Notiz benutzt.` : `${some}${files.length > 5 ? ` und ${files.length - 5} weitere` : ''} werden in keiner anderen Notiz benutzt.`,
        ok: 'Mit in den Papierkorb',
        other: only,
      });
      if (answer === null) return;
      if (answer === only) files = [];
    }
    const binned: [string, string][] = [];
    for (const p of [path, ...files]) binned.push([await call('trash', p), p]);
    const open = this.gone(path);
    this.say(files.length === 0 ? `„${titleOf(path)}“ liegt im Papierkorb.` : `„${titleOf(path)}“ und ${files.length === 1 ? 'ein Anhang' : `${files.length} Anhänge`} liegen im Papierkorb.`, {
      name: 'Rückgängig',
      run: () =>
        this.run(async () => {
          let first = '';
          for (const [b, p] of binned) {
            const back = await call('untrash', b, p);
            first ||= back;
          }
          this.toast = null;
          if (open) await this.open(open === path ? first : open);
        }),
    });
  }

  /** Closes what was open of a note or folder that is not there any more. Gives back the note that was on the screen. */
  gone(path: string): string | null {
    const under = (p: string): boolean => p === path || p.startsWith(`${path}/`);
    for (const x of [...this.sessions.values()]) if (under(x.path)) this.release(x);
    const open = this.note && under(this.note.path) ? this.note.path : null;
    if (open) this.note = null;
    if (under(this.folder)) this.folder = '';
    return open;
  }

  /** Follows a link of a note. A note that does not exist yet is made, as in Obsidian. */
  async follow(target: string, sub: string, source: string): Promise<void> {
    if (target === '') return void this.editor?.goto(sub);
    const path = await call('resolve', target, source);
    if (path === null) return this.create(titleOf(target), dirOf(target) || null);
    if (/\.md$/i.test(path)) await this.open(path, sub);
    else await desk('openFile', path);
  }

  async daily(day: number): Promise<void> {
    const n = await call('daily', day);
    await this.open(n.path);
  }
}

export const store = new Store();

/** Draws the component again whenever the store says so. */
export function useStore(): Store {
  const [, set] = useState(0);
  // Before the first paint: an answer that comes sooner than an effect would otherwise never be shown.
  useLayoutEffect(() => store.watch(() => set((n) => n + 1)), []);
  return store;
}

/** Asks the service again whenever the vault changed; `null` while the first answer is on its way. */
export function useAsk<T>(ask: () => Promise<T>, deps: readonly unknown[], wait = 0): T | null {
  const [v, set] = useState<T | null>(null);
  useEffect(() => {
    let here = true;
    const t = window.setTimeout(() => {
      ask().then(
        (r) => here && set(() => r),
        (e: unknown) => here && store.say(errorText(e)),
      );
    }, wait);
    return () => {
      here = false;
      clearTimeout(t);
    };
  }, deps);
  return v;
}
