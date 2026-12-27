import { SORT_ORDERS, type SortOrder } from '@backsaide/core';
import { MODULE_IDS } from './modules.js';
import { colourOk, JOB_WRITES, WRITES, type Place } from './agents/access.js';
import type { StartWish } from './agents/agents.js';
import type { BackupInfo } from './backup.js';
import { HomeError } from './errors.js';
import type { Home } from './home.js';
import { providerFor, type MailAccount, type MailServer } from './mail/accounts.js';
import type { Outgoing } from './mail/service.js';
import { COLOURS, defaults, EVERY, OPENS, SORTS, THEMES, type Appearance, type Functions, type NoteSettings, type TreeState } from './settings.js';

/**
 * Everything the window may ask for. Paths of the computer (vault folder, backup place, import source) are not in here:
 * those come from the system's own dialogs in the main process and never from the page.
 */

const bad = (): never => {
  throw new HomeError('invalid_input', 'Die Anfrage ist unvollständig.');
};
const str = (v: unknown, max = 2000): string => (typeof v === 'string' && v.length <= max ? v : bad());
const text = (v: unknown): string => str(v, 20_000_000);
const strOrNull = (v: unknown): string | null => (v === null ? null : str(v));
const hexOrNull = (v: unknown): string | null => (v === null || colourOk(v) ? v : bad());
const bool = (v: unknown): boolean => (typeof v === 'boolean' ? v : bad());
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : bad());
const one = <T extends string>(list: readonly T[], v: unknown): T => list.find((x) => x === v) ?? bad();
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : bad());
const bytes = (v: unknown): Uint8Array => (v instanceof Uint8Array ? v : bad());
const backup = (v: unknown): BackupInfo => {
  const o = obj(v);
  return { id: str(o.id, 40), vault: str(o.vault, 40), time: num(o.time) };
};

const appearance = (v: unknown): Partial<Appearance> => {
  const o = obj(v);
  return {
    ...(o.theme === undefined ? {} : { theme: one(THEMES, o.theme) }),
    ...(o.colour === undefined ? {} : { colour: one(COLOURS, o.colour) }),
    ...(o.own === undefined ? {} : { own: str(o.own, 7) }),
    ...(o.split === undefined ? {} : { split: num(o.split) }),
    ...(o.pair === undefined ? {} : { pair: num(o.pair) }),
    ...(o.noteSize === undefined ? {} : { noteSize: num(o.noteSize) }),
    ...(o.smallHead === undefined ? {} : { smallHead: bool(o.smallHead) }),
    ...(o.cards === undefined ? {} : { cards: bool(o.cards) }),
    ...(o.again === undefined ? {} : { again: bool(o.again) }),
    ...(o.foreignEar === undefined ? {} : { foreignEar: bool(o.foreignEar) }),
  };
};

const notes = (v: unknown): Partial<NoteSettings> => {
  const o = obj(v);
  const out: Partial<NoteSettings> = {};
  for (const k of ['attachments', 'newNotes', 'dailyFolder', 'dailyFormat', 'dailyTemplate', 'templates', 'templateDate', 'templateTime'] as const) if (o[k] !== undefined) out[k] = str(o[k], 400);
  for (const k of ['relink', 'spellcheck', 'readFiles', 'clipper'] as const) if (o[k] !== undefined) out[k] = bool(o[k]);
  if (o.opens !== undefined) out.opens = one(OPENS, o.opens);
  return out;
};
const FUNCTIONS = Object.keys(defaults().functions) as (keyof Functions)[];
const functions = (v: unknown): Partial<Functions> => {
  const o = obj(v);
  return Object.fromEntries(FUNCTIONS.filter((k) => o[k] !== undefined).map((k) => [k, bool(o[k])]));
};
const tree = (v: unknown): Partial<TreeState> => {
  const o = obj(v);
  return { ...(o.open === undefined ? {} : { open: bool(o.open) }), ...(o.width === undefined ? {} : { width: num(o.width) }), ...(o.sort === undefined ? {} : { sort: one(SORTS, o.sort) }), ...(o.folders === undefined ? {} : { folders: list(o.folders, (x) => str(x), 5000) }) };
};
const mention = (v: unknown): { line: number; at: number; word: string } => {
  const o = obj(v);
  return { line: num(o.line), at: num(o.at), word: str(o.word, 400) };
};

const day = (v: unknown): Date => {
  const d = new Date(num(v));
  return Number.isNaN(d.getTime()) ? bad() : d;
};

const list = <T>(v: unknown, one: (x: unknown) => T, max: number): T[] => (Array.isArray(v) && v.length <= max ? v.map(one) : bad());
const uids = (v: unknown): number[] => list(v, num, 500);
const server = (v: unknown): MailServer => {
  const o = obj(v);
  return { host: str(o.host, 300), port: num(o.port), security: one(['tls', 'starttls'], o.security) };
};
const account = (v: unknown): MailAccount => {
  const o = obj(v);
  return { id: str(o.id, 40), label: str(o.label), address: str(o.address), sender: str(o.sender), user: str(o.user), signature: str(o.signature, 5000), imap: server(o.imap), smtp: server(o.smtp) };
};
const spot = (v: unknown): { folder: string; uid: number } | null => {
  if (v === null) return null;
  const o = obj(v);
  return { folder: str(o.folder), uid: num(o.uid) };
};
const outgoing = (v: unknown): Outgoing => {
  const o = obj(v);
  return { to: str(o.to, 20_000), cc: str(o.cc, 20_000), bcc: str(o.bcc, 20_000), subject: str(o.subject), text: str(o.text, 5_000_000), files: list(o.files, (x) => str(x, 40), 200), inReplyTo: str(o.inReplyTo), references: list(o.references, (x) => str(x), 1000), draft: spot(o.draft), answers: spot(o.answers) };
};
const place = (v: unknown): Place => {
  const o = obj(v);
  const at = one(['agenten', 'eigener', 'notizen', 'projekt'], o.at);
  return at === 'projekt' ? { at, dir: str(o.dir) } : { at };
};
const wish = (v: unknown): StartWish => {
  const o = obj(v);
  return { agent: str(o.agent, 40), place: place(o.place), sub: str(o.sub, 200), call: str(o.call, 200) };
};

const METHODS = {
  state: (h: Home) => Promise.resolve(h.state()),
  unlock: (h: Home, pw: unknown) => h.unlock(str(pw)),
  lock: async (h: Home) => h.lock(),
  setPassword: (h: Home, old: unknown, next: unknown) => h.setPassword(str(old), strOrNull(next)),
  setAppearance: (h: Home, a: unknown) => h.setAppearance(appearance(a)),
  setNotes: (h: Home, n: unknown) => h.setNotes(notes(n)),
  setFunctions: (h: Home, f: unknown) => h.setFunctions(functions(f)),
  setTree: (h: Home, t: unknown) => h.setTree(tree(t)),
  setIgnored: (h: Home, folders: unknown) => h.setIgnored(list(folders, (x) => str(x), 200)),
  updatesDaily: (h: Home, on: unknown) => h.setUpdates({ daily: bool(on) }),
  setBackground: (h: Home, on: unknown) => h.setBackground(bool(on)),

  list: async (h: Home) => h.list(),
  read: (h: Home, path: unknown) => h.vault.read(str(path)),
  write: (h: Home, path: unknown, body: unknown, base: unknown, root: unknown) => h.vaultAt(str(root)).write(str(path), text(body), strOrNull(base)),
  newNote: (h: Home, folder: unknown, title: unknown, body: unknown) => h.newNote(strOrNull(folder), str(title, 400), text(body)),
  newBoard: (h: Home, folder: unknown, title: unknown, body?: unknown) => h.newBoard(strOrNull(folder), str(title, 400), body === undefined ? undefined : text(body)),
  drawing: (h: Home, note: unknown, path: unknown, svg: unknown) => h.drawing(str(note), strOrNull(path), str(svg, 20_000_000)),
  pictureData: (h: Home, path: unknown) => h.pictureData(str(path)),
  drawingOf: (h: Home, path: unknown) => h.drawingOf(str(path)),
  newFolder: (h: Home, path: unknown) => h.vault.createFolder(str(path)),
  move: (h: Home, from: unknown, to: unknown) => h.move(str(from), str(to)),
  trash: (h: Home, path: unknown) => h.trash(str(path)),
  splitNote: (h: Home, path: unknown, base: unknown, from: unknown, to: unknown, title: unknown) => h.splitNote(str(path), str(base, 64), num(from), num(to), str(title, 400)),
  joinNote: (h: Home, from: unknown, into: unknown) => h.joinNote(str(from), str(into)),
  stepBack: (h: Home, step: unknown) => h.stepBack(str(step, 40)),
  peek: async (h: Home, target: unknown, sub: unknown, source: unknown) => h.peek(str(target), str(sub), str(source)),
  around: async (h: Home, path: unknown) => h.around(str(path)),
  linkName: (h: Home, path: unknown, m: unknown, to: unknown) => h.linkName(str(path), mention(m), str(to)),
  onlyIn: async (h: Home, path: unknown) => h.onlyIn(str(path)),
  binList: (h: Home) => h.binList(),
  binSearch: (h: Home, q: unknown) => h.binSearch(str(q)),
  binRestore: (h: Home, name: unknown) => h.binRestore(str(name, 400)),
  keywords: async (h: Home, q?: unknown) => h.keywords(q === undefined ? '' : str(q)),
  keywordPlaces: async (h: Home, word: unknown) => h.keywordPlaces(str(word, 200)),
  hideKeyword: (h: Home, word: unknown, on: unknown) => h.hideKeyword(str(word, 200), bool(on)),
  untrash: (h: Home, inBin: unknown, path: unknown) => h.vault.untrash(str(inBin), str(path)),
  attach: (h: Home, note: unknown, name: unknown, data: unknown) => h.attach(str(note), str(name, 400), bytes(data)),
  daily: (h: Home, when: unknown) => h.daily(day(when)),
  templates: async (h: Home) => h.templates(),
  template: (h: Home, template: unknown, note: unknown) => h.template(str(template), str(note)),

  search: async (h: Home, q: unknown, sort: unknown) => h.search(str(q), one<SortOrder>(SORT_ORDERS, sort), 100),
  names: async (h: Home, q: unknown) => h.vault.index.byName(str(q), 30),
  resolve: async (h: Home, target: unknown, source: unknown) => h.vault.index.resolve(str(target), str(source)),
  linkText: async (h: Home, path: unknown, source: unknown) => h.vault.index.linkText(str(path), str(source)),
  backlinks: async (h: Home, path: unknown) => h.vault.index.backlinks(str(path)),
  outgoing: async (h: Home, path: unknown) => h.vault.index.outgoing(str(path)),
  tags: async (h: Home) => h.vault.index.tags(),
  tagged: async (h: Home, tag: unknown) => h.tagged(str(tag, 200)),
  renameTag: (h: Home, from: unknown, to: unknown) => h.renameTag(str(from, 200), str(to, 200)),
  pin: (h: Home, path: unknown, on: unknown) => h.pin(str(path), bool(on)),
  noteFor: (h: Home, name: unknown, folder: unknown) => h.noteFor(str(name, 200), str(folder)),
  setArea: (h: Home, path: unknown, a: unknown) => {
    const o = obj(a);
    return h.setArea(str(path), { ...(o.name === undefined ? {} : { name: str(o.name, 200) }), ...(o.colour === undefined ? {} : { colour: hexOrNull(o.colour) }) });
  },
  forgetArea: (h: Home, path: unknown) => h.forgetArea(str(path)),
  setFolderColour: (h: Home, path: unknown, c: unknown) => h.setFolderColour(str(path), hexOrNull(c)),
  searchOthers: (h: Home, q: unknown) => h.searchOthers(str(q)),
  graph: async (h: Home) => h.graph(),
  history: (h: Home, path: unknown) => h.history(str(path)),
  historyRead: (h: Home, path: unknown, id: unknown) => h.historyRead(str(path), str(id, 40)),

  mailAccounts: async (h: Home) => ({ accounts: h.mailboxes.accounts(), unread: h.mailboxes.unread() }),
  mailProvider: async (_h: Home, address: unknown) => providerFor(str(address, 400)),
  mailSave: (h: Home, a: unknown, password: unknown) => h.mailboxes.save(account(a), strOrNull(password)),
  mailRemove: (h: Home, id: unknown) => h.mailboxes.remove(str(id, 40)),
  mailFolders: (h: Home, id: unknown) => h.mailboxes.folders(str(id, 40)),
  mailLook: (h: Home, id: unknown) => h.mailboxes.look(str(id, 40)),
  mailList: (h: Home, id: unknown, folder: unknown, page: unknown, query: unknown) => h.mailboxes.mail.list(str(id, 40), str(folder), num(page), str(query)),
  mailRead: (h: Home, id: unknown, folder: unknown, uid: unknown) => h.mailboxes.mail.read(str(id, 40), str(folder), num(uid)),
  mailMark: (h: Home, id: unknown, folder: unknown, u: unknown, f: unknown) => {
    const o = obj(f);
    return h.mailboxes.mail.mark(str(id, 40), str(folder), uids(u), { ...(o.seen === undefined ? {} : { seen: bool(o.seen) }), ...(o.flagged === undefined ? {} : { flagged: bool(o.flagged) }) });
  },
  mailMove: (h: Home, id: unknown, folder: unknown, u: unknown, to: unknown) => h.mailboxes.mail.move(str(id, 40), str(folder), uids(u), str(to)),
  mailTrash: (h: Home, id: unknown, folder: unknown, u: unknown) => h.mailboxes.mail.trash(str(id, 40), str(folder), uids(u)),
  mailErase: (h: Home, id: unknown, folder: unknown, u: unknown) => h.mailboxes.mail.erase(str(id, 40), str(folder), uids(u)),
  mailSend: (h: Home, id: unknown, m: unknown) => h.mailboxes.mail.send(str(id, 40), outgoing(m)),
  mailDraft: (h: Home, id: unknown, m: unknown) => h.mailboxes.mail.saveDraft(str(id, 40), outgoing(m)),
  mailTakeFiles: (h: Home, id: unknown, folder: unknown, uid: unknown) => h.mailboxes.mail.takeFiles(str(id, 40), str(folder), num(uid)),
  mailAddData: async (h: Home, name: unknown, data: unknown) => {
    const d = bytes(data);
    return h.mailboxes.mail.addFile({ name: str(name, 400), type: '', size: d.length, load: async () => d });
  },
  mailAttach: (h: Home, path: unknown) => h.mailAttach(str(path)),
  mailDropFiles: async (h: Home, tokens: unknown) => h.mailboxes.mail.dropFiles(list(tokens, (x) => str(x, 40), 200)),
  mailToNote: (h: Home, id: unknown, folder: unknown, uid: unknown) => h.mailToNote(str(id, 40), str(folder), num(uid)),
  mailFileToNotes: (h: Home, id: unknown, folder: unknown, uid: unknown, n: unknown) => h.mailFileToNotes(str(id, 40), str(folder), num(uid), num(n)),

  agents: (h: Home) => h.agents.state(),
  agentPrograms: (h: Home) => h.agents.programs(),
  agentsOn: (h: Home, on: unknown) => h.agents.setOn(bool(on)),
  agentsPort: (h: Home, port: unknown) => h.agents.setPort(num(port)),
  agentAccess: (h: Home, id: unknown, to: unknown) => {
    const o = obj(to);
    return h.agents.setAccess(str(id, 40), { ...(o.write === undefined ? {} : { write: one(WRITES, o.write) }), ...(o.folders === undefined ? {} : { folders: list(o.folders, (x) => str(x, 400), 50) }), ...(o.mail === undefined ? {} : { mail: list(o.mail, (x) => str(x, 40), 50) }) });
  },
  agentDisconnect: (h: Home, id: unknown) => h.agents.disconnect(str(id, 40)),
  agentApiKey: (h: Home, id: unknown, key: unknown) => h.agents.setApiKey(str(id, 40), strOrNull(key)),
  agentInstall: (h: Home, id: unknown) => h.agents.install(str(id, 40)),
  agentStart: (h: Home, w: unknown) => h.agents.startAgent(wish(w)),
  agentDecide: (h: Home, id: unknown, yes: unknown) => h.agents.approvals.decide(str(id, 40), bool(yes)),
  agentApproval: async (h: Home, id: unknown) => h.agents.approvals.get(str(id, 40)),
  agentWorking: async (h: Home, id: unknown) => h.agents.working(strOrNull(id)),
  agentSent: (h: Home, text: unknown) => h.agents.noteSent(str(text, 400)),
  tabResume: (h: Home, id: unknown) => h.agents.resume(str(id, 40)),
  tabReplay: async (h: Home, id: unknown) => h.agents.sessions.replay(str(id, 40)),
  tabWrite: async (h: Home, id: unknown, data: unknown) => h.agents.sessions.write(str(id, 40), str(data, 2_000_000)),
  tabSay: async (h: Home, id: unknown, text: unknown) => {
    await h.agents.sessions.say(str(id, 40), str(text, 4000));
    await h.agents.noteSent(str(text, 4000));
  },
  tabResize: async (h: Home, id: unknown, cols: unknown, rows: unknown) => h.agents.sessions.resize(str(id, 40), num(cols), num(rows)),
  tabRename: async (h: Home, id: unknown, title: unknown) => h.agents.sessions.rename(str(id, 40), str(title, 200)),
  tabClose: (h: Home, id: unknown) => h.agents.closeTab(str(id, 40)),
  jobCreate: (h: Home, j: unknown) => {
    const o = obj(j);
    return h.agents.createJob({ text: str(o.text, 100_000), agent: str(o.agent, 40), write: one(JOB_WRITES, o.write), folders: list(o.folders, (x) => str(x, 400), 50) });
  },
  job: async (h: Home, id: unknown) => h.agents.jobs.get(str(id, 40), h.vault.root),
  jobStart: (h: Home, id: unknown) => h.agents.startJob(str(id, 40)),
  jobStop: (h: Home, id: unknown) => h.agents.stopJob(str(id, 40)),
  jobRemove: (h: Home, id: unknown) => h.agents.removeJob(str(id, 40)),
  agentFiles: (h: Home) => h.agents.files(),
  agentSkills: (h: Home) => h.agents.installSkills(),
  agentOverview: (h: Home) => h.agents.overview(),
  agentCounted: (h: Home) => h.agents.counted(),
  agentNewsOn: (h: Home, on: unknown) => h.agents.setNews(bool(on)),
  agentNews: (h: Home, again: unknown) => h.agents.readNews(bool(again)),
  agentTerminal: (h: Home, size: unknown, c: unknown) => {
    const o = c === null ? null : obj(c);
    return h.agents.setTerminal(num(size), o && { back: str(o.back, 7), text: str(o.text, 7), cursor: str(o.cursor, 7), mark: str(o.mark, 7) });
  },

  modules: (h: Home) => h.modules.list(),
  // Not waited for: it takes minutes, and the news of it come as events.
  moduleFetch: async (h: Home, id: unknown) => void h.fetchModule(one(MODULE_IDS, id)).catch((e: unknown) => console.error(e)),
  moduleStop: async (h: Home, id: unknown) => h.modules.stopLoading(one(MODULE_IDS, id)),
  moduleRemove: (h: Home, id: unknown) => h.removeModule(one(MODULE_IDS, id)),
  speech: (h: Home, sound: unknown, short?: unknown) => h.speech(bytes(sound), short === true),
  speechReady: (h: Home) => h.speechReady(),
  spokenEntry: (h: Home, what: unknown, path: unknown, item: unknown) => h.spokenEntry(one(['eintrag', 'haken'], what), str(path), str(item, 400)),
  whereEntry: async (h: Home, item: unknown, first: unknown) => h.whereEntry(str(item, 400), strOrNull(first)),
  askAll: (h: Home, ids: unknown, q: unknown) => h.agents.askAll(list(ids, (x) => str(x, 40), 20), str(q, 20_000)),
  lastAnswer: (h: Home, id: unknown) => h.agents.lastAnswer(str(id, 40)),
  speechStop: async (h: Home) => h.speechStop(),
  quickAdd: (h: Home, text: unknown) => h.quickNote(str(text, 1_000_000), false, 'tag'),
  appendLine: (h: Home, path: unknown, line: unknown) => h.appendLine(str(path), str(line, 1_000_000)),

  meaning: (h: Home, q: unknown) => h.near(str(q)),
  similar: async (h: Home, path: unknown) => h.meaning.similar(str(path), 6),
  meaningState: async (h: Home) => ({ ...h.meaning.state(), battery: h.textState().battery }),

  clip: (h: Home, address: unknown) => h.clipAddress(str(address, 4000)),

  textState: async (h: Home) => h.textState(),
  textOf: async (h: Home, path: unknown) => h.textOf(str(path)),

  agenda: async (h: Home) => h.agenda(),
  taskTick: (h: Home, path: unknown, line: unknown, raw: unknown) => h.taskTick(str(path), num(line), str(raw, 20_000)),
  taskChange: (h: Home, path: unknown, line: unknown, raw: unknown, to: unknown) => {
    const o = obj(to);
    return h.taskChange(str(path), num(line), str(raw, 20_000), { ...(o.due === undefined ? {} : { due: strOrNull(o.due) }), ...(o.remind === undefined ? {} : { remind: strOrNull(o.remind) }), ...(o.repeat === undefined ? {} : { repeat: strOrNull(o.repeat) }) });
  },
  taskAdd: (h: Home, text: unknown, due: unknown) => h.taskAdd(str(text, 2000), strOrNull(due)),
  eventAdd: (h: Home, title: unknown, day: unknown, time: unknown) => h.eventAdd(str(title, 200), str(day, 10), strOrNull(time)),
  again: async (h: Home) => h.again(),
  againOn: (h: Home, path: unknown, day: unknown) => h.againOn(str(path), strOrNull(day)),
  setRemind: (h: Home, to: unknown) => {
    const o = obj(to);
    return h.setRemind({ ...(o.on === undefined ? {} : { on: bool(o.on) }), ...(o.before === undefined ? {} : { before: num(o.before) }), ...(o.daily === undefined ? {} : { daily: bool(o.daily) }), ...(o.at === undefined ? {} : { at: str(o.at, 5) }) });
  },
  quickTo: (h: Home, to: unknown) => h.setQuick({ to: one(['tag', 'neu'], to) }),

  backupLater: (h: Home) => h.backupLater(),
  backupRun: (h: Home) => h.backupRun(),
  backupEvery: (h: Home, every: unknown) => h.backupEvery(one(EVERY, every)),
  backupTime: (h: Home, at: unknown, days: unknown) => h.backupTime(str(at, 5), list(days, num, 7)),
  backupClosed: async (h: Home, on: unknown) => h.backupClosed(bool(on)),
  backupForget: (h: Home) => h.backupForget(),
  backups: (h: Home) => h.backups(),
  backupContents: (h: Home, b: unknown) => h.backupContents(backup(b)),
  backupText: async (h: Home, b: unknown, path: unknown) => new TextDecoder().decode(await h.backupFile(backup(b), str(path))),
  backupRestoreFile: (h: Home, b: unknown, path: unknown) => h.backupRestoreFile(backup(b), str(path)),
  backupPlan: (h: Home, b: unknown) => h.backupPlan(backup(b)),
  backupRestoreAll: (h: Home, b: unknown) => h.backupRestoreAll(backup(b)),
};

export type ApiName = keyof typeof METHODS;
type Args<F> = F extends (h: Home, ...a: infer A) => unknown ? A : never;
export type Api = { [K in ApiName]: (...a: Args<(typeof METHODS)[K]>) => ReturnType<(typeof METHODS)[K]> };

/** What works before the start password was given. */
const OPEN = new Set<string>(['state', 'unlock']);

export async function dispatch(home: Home, name: unknown, args: unknown): Promise<unknown> {
  if (typeof name !== 'string' || !Object.hasOwn(METHODS, name) || !Array.isArray(args)) return bad();
  if (home.locked && !OPEN.has(name)) throw new HomeError('locked', 'backsAIde Home ist gesperrt.');
  const fn = METHODS[name as ApiName] as (h: Home, ...a: unknown[]) => Promise<unknown>;
  return fn(home, ...(args as unknown[]));
}
