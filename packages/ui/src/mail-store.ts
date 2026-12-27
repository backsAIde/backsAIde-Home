import type { MailAccount, MailAddress, MailFolder, MailItem, MailMessage, OutFile } from '@backsaide/service';
import { call, CallError, desk, errorText } from './bridge.js';
import { many } from './format.js';
import { answer, forward, fromDraft, fromMailto, newLetter, speaksOfFile, type Letter } from './letter.js';
import { store } from './store.js';

const PAGE = 50;
const SEEN_LIMIT = 500;
const DISCARD = 'Verwerfen';

/** Everything the window shows of the mailboxes. It is asked for, never stored here. */
class MailStore {
  accounts: MailAccount[] = [];
  unread: Record<string, number> = {};
  account = '';
  folders: MailFolder[] = [];
  folder = 'INBOX';
  query = '';
  items: MailItem[] | null = null;
  total = 0;
  loading = false;
  problem = '';
  readonly picked = new Set<number>();
  /** The mail that is open; its content is null while it is on its way. */
  open: { uid: number; m: MailMessage | null; problem: string } | null = null;
  pictures = false;
  plain = false;
  letter: Letter | null = null;
  /** The letter is on the screen. It stays when the person looks at other mails meanwhile. */
  writing = false;
  sending = false;
  private readonly seen = new Map<string, MailAddress>();
  private runs = 0;
  private asked = false;

  get current(): MailAccount | undefined {
    return this.accounts.find((a) => a.id === this.account);
  }
  get place(): MailFolder | undefined {
    return this.folders.find((f) => f.path === this.folder);
  }
  get waiting(): number {
    return Object.values(this.unread).reduce((n, x) => n + x, 0);
  }
  get people(): MailAddress[] {
    return [...this.seen.values()].reverse();
  }

  // ---- mailboxes

  /** Reads which mailboxes there are. Nothing goes out for that. */
  async know(): Promise<void> {
    const r = await call('mailAccounts');
    this.accounts = r.accounts;
    this.unread = r.unread;
    if (!this.current) {
      this.account = this.accounts[0]?.id ?? '';
      this.reset();
    }
    store.bump();
  }

  /** The service counted again. In the inbox something new may have come. */
  counted(unread: Record<string, number>): void {
    this.unread = unread;
    store.bump();
    if (store.mail && !this.open && !this.writing && !this.query && this.place?.special === 'inbox' && !this.loading) store.run(() => this.load(true));
  }

  private reset(): void {
    this.folders = [];
    this.folder = 'INBOX';
    this.query = '';
    this.items = null;
    this.total = 0;
    this.problem = '';
    this.open = null;
    this.picked.clear();
    this.asked = false;
    this.runs++;
    this.loading = false;
  }

  /** Locked: no mail stays in the page. An unsent one is kept, as is unsaved text of a note. */
  forget(): void {
    this.accounts = [];
    this.unread = {};
    this.seen.clear();
    this.reset();
    this.account = '';
  }

  async use(account: string): Promise<void> {
    this.account = account;
    this.reset();
    await this.enter();
  }

  /** The mail area is on the screen: folders and the first page, once. */
  async enter(): Promise<void> {
    if (this.accounts.length === 0) await this.know();
    if (!this.current || this.asked) return;
    this.asked = true;
    await this.load();
  }

  async go(folder: string): Promise<void> {
    this.folder = folder;
    this.query = '';
    this.items = null;
    this.open = null;
    this.writing = false;
    this.picked.clear();
    await this.load();
  }

  async find(q: string): Promise<void> {
    if (q.trim() === this.query) return;
    this.query = q.trim();
    this.items = null;
    this.picked.clear();
    await this.load();
  }

  // ---- the list

  /** The newest page again; `quiet` keeps the list on the screen meanwhile. */
  async load(quiet = false): Promise<void> {
    const run = ++this.runs;
    const { account, folder, query } = this;
    this.loading = true;
    if (!quiet) this.problem = '';
    store.bump();
    try {
      const r = await call('mailList', account, folder, 0, query);
      if (run !== this.runs) return;
      // Pages that were read before stay, as long as they still join.
      const last = r.items.at(-1)?.uid ?? 0;
      const rest = quiet && this.items ? this.items.filter((x) => x.uid < last) : [];
      this.items = [...r.items, ...rest].slice(0, r.total);
      this.total = r.total;
      this.problem = '';
      this.remember(r.items);
      store.bump();
      const folders = await call('mailFolders', account);
      if (run === this.runs) this.folders = folders;
    } catch (e) {
      if (run !== this.runs) return;
      if (!(e instanceof CallError)) throw e;
      this.problem = e.message;
    } finally {
      if (run === this.runs) this.loading = false;
      store.bump();
    }
  }

  async more(): Promise<void> {
    if (this.loading || !this.items || this.items.length >= this.total) return;
    const run = ++this.runs;
    this.loading = true;
    store.bump();
    try {
      const r = await call('mailList', this.account, this.folder, Math.floor(this.items.length / PAGE), this.query);
      if (run !== this.runs || !this.items) return;
      const have = new Set(this.items.map((x) => x.uid));
      const fresh = r.items.filter((x) => !have.has(x.uid));
      this.items = [...this.items, ...fresh].sort((a, b) => b.uid - a.uid);
      // Nothing new on the page: it ends here, whatever the count says.
      this.total = fresh.length === 0 ? this.items.length : r.total;
      this.remember(fresh);
    } finally {
      if (run === this.runs) this.loading = false;
      store.bump();
    }
  }

  private remember(items: readonly MailItem[]): void {
    for (const p of items.flatMap((i) => [...i.to, i.from]))
      if (p.address && !/no-?reply|do-?not-?reply/i.test(p.address)) {
        const key = p.address.toLowerCase();
        const known = this.seen.get(key);
        this.seen.delete(key);
        this.seen.set(key, p.name || !known ? p : known);
      }
    for (const k of this.seen.keys()) {
      if (this.seen.size <= SEEN_LIMIT) break;
      this.seen.delete(k);
    }
  }

  // ---- one mail

  async read(uid: number): Promise<void> {
    if (this.place?.special === 'drafts') return this.goOn(uid);
    const o = { uid, m: null as MailMessage | null, problem: '' };
    this.open = o;
    store.target = '';
    this.writing = false;
    this.pictures = false;
    this.plain = false;
    this.picked.clear();
    store.bump();
    const { account, folder } = this;
    try {
      o.m = await call('mailRead', account, folder, uid);
      const item = this.items?.find((x) => x.uid === uid);
      if (item && !item.seen) {
        item.seen = true;
        this.lookAgain(account);
      }
    } catch (e) {
      o.problem = errorText(e);
    }
    store.bump();
  }

  /** Counts again after something was read or marked; a failure shows up with the next real action. */
  private lookAgain(account: string): void {
    call('mailLook', account).catch(() => undefined);
  }

  back(): void {
    store.target = '';
    this.open = null;
    this.writing = false;
    store.bump();
    if (this.items === null && !this.loading) store.run(() => this.load());
  }

  /** The next older (1) or newer (-1) mail of the list. */
  neighbour(step: 1 | -1): number | null {
    const at = this.items?.findIndex((x) => x.uid === this.open?.uid) ?? -1;
    return at < 0 ? null : (this.items?.[at + step]?.uid ?? null);
  }

  // ---- marking, moving, deleting

  /** The mail that is open, or the marked ones of the list. */
  get chosen(): number[] {
    return this.open ? [this.open.uid] : [...this.picked];
  }

  async mark(uids: readonly number[], f: { seen?: boolean; flagged?: boolean }): Promise<void> {
    const { account } = this;
    await call('mailMark', account, this.folder, uids, f);
    for (const i of this.items ?? []) if (uids.includes(i.uid)) Object.assign(i, f);
    if (f.seen !== undefined) this.lookAgain(account);
    store.bump();
  }

  /** Takes mails out of the list; from an open one it goes on to the next. */
  private gone(uids: readonly number[]): void {
    const next = this.open && uids.includes(this.open.uid) ? (this.neighbour(1) ?? this.neighbour(-1)) : null;
    const was = this.open !== null;
    this.items = this.items?.filter((x) => !uids.includes(x.uid)) ?? null;
    this.total -= uids.length;
    this.picked.clear();
    this.open = null;
    this.lookAgain(this.account);
    if (was && next !== null) store.run(() => this.read(next));
    else store.bump();
    if (!this.open && this.items && this.items.length < 20 && this.items.length < this.total) store.run(() => this.load(true));
  }

  async moveAsk(uids: readonly number[]): Promise<void> {
    const to = await store.pick({ title: uids.length === 1 ? 'E-Mail verschieben nach' : `${uids.length} E-Mails verschieben nach`, hint: 'Ordner suchen', items: this.folders.filter((f) => f.path !== this.folder && f.special !== 'drafts').map((f) => ({ id: f.path, name: f.name })) });
    if (to === null) return;
    await call('mailMove', this.account, this.folder, uids, to);
    this.gone(uids);
    store.say(`Verschoben nach „${this.folders.find((f) => f.path === to)?.name ?? to}“.`);
  }

  async trash(uids: readonly number[]): Promise<void> {
    const what = many(uids.length, 'E-Mail', 'E-Mails');
    if (await call('mailTrash', this.account, this.folder, uids)) {
      this.gone(uids);
      return store.say(`${what} im Papierkorb.`);
    }
    const yes = await store.ask({ title: 'Endgültig löschen?', text: `${what} ${uids.length === 1 ? 'wird' : 'werden'} beim Anbieter gelöscht und ${uids.length === 1 ? 'lässt' : 'lassen'} sich nicht zurückholen.`, ok: 'Endgültig löschen' });
    if (yes === null) return;
    await call('mailErase', this.account, this.folder, uids);
    this.gone(uids);
    store.say(`${what} gelöscht.`);
  }

  // ---- attachments and notes

  async keep(): Promise<void> {
    if (!this.open) return;
    const path = await call('mailToNote', this.account, this.folder, this.open.uid);
    store.say('Die E-Mail liegt jetzt als Notiz im Ordner „E-Mails“.', { name: 'Öffnen', run: () => store.run(() => store.open(path)) });
  }

  async keepFile(n: number): Promise<void> {
    if (!this.open) return;
    const path = await call('mailFileToNotes', this.account, this.folder, this.open.uid, n);
    store.say(`„${path.slice(path.lastIndexOf('/') + 1)}“ liegt jetzt bei deinen Notizen.`, { name: 'Im Ordner zeigen', run: () => store.run(() => desk('reveal', path)) });
  }

  async saveFile(n: number): Promise<void> {
    if (this.open && (await desk('mailSaveFile', this.account, this.folder, this.open.uid, n))) store.say('Gespeichert.');
  }

  async openFile(n: number): Promise<void> {
    if (!this.open || (await desk('mailOpenFile', this.account, this.folder, this.open.uid, n))) return;
    const yes = await store.ask({ title: 'Diese Datei wird nicht direkt geöffnet', text: 'Dateien dieser Art können ein Programm starten oder Befehle enthalten. Speichere sie nur, wenn du sie vom Absender erwartet hast.', ok: 'Speichern unter …' });
    if (yes !== null) await this.saveFile(n);
  }

  // ---- writing

  /** Makes room for a new letter. False: the person wants to stay with the old one. */
  private async free(): Promise<boolean> {
    if (this.sending) {
      store.say('Die andere E-Mail wird gerade gesendet. Einen Moment noch.');
      return false;
    }
    return this.settled('Es gibt schon eine angefangene E-Mail', 'Zurück zu ihr');
  }

  /** Asks what becomes of an unsent letter. True: it is kept as a draft, given up, or there was none. */
  async settled(title: string, cancel: string): Promise<boolean> {
    const l = this.letter;
    if (!l) return true;
    if (l.changed) {
      const a = await store.ask({ title, text: `${l.subject ? `„${l.subject}“` : 'Sie'} ist noch nicht gesendet.`, ok: 'Als Entwurf ablegen', other: DISCARD, cancel });
      if (a === null) {
        this.show();
        return false;
      }
      if (a !== DISCARD) await call('mailDraft', l.account, outgoing(l));
    }
    this.drop();
    return true;
  }

  private drop(): void {
    const l = this.letter;
    this.letter = null;
    this.writing = false;
    if (l && l.files.length > 0) store.run(() => call('mailDropFiles', l.files.map((f) => f.token)));
    store.bump();
  }

  show(): void {
    store.target = '';
    this.writing = true;
    store.showMail();
  }

  private start(l: Letter): void {
    this.letter = l;
    this.show();
  }

  async write(given: Partial<Letter> = {}): Promise<void> {
    if (this.accounts.length === 0) await this.know();
    if (this.accounts.length === 0) {
      store.say('Dafür braucht es zuerst ein Postfach.');
      return store.show({ t: 'settings', at: 'email' });
    }
    if (await this.free()) this.start({ ...newLetter(this.current, given), changed: Object.keys(given).length > 0 });
  }

  mailto(url: string): Promise<void> {
    return this.write(fromMailto(url));
  }

  async answer(all: boolean): Promise<void> {
    const m = this.open?.m;
    if (m && (await this.free())) this.start(answer(m, this.current, all));
  }

  async forward(): Promise<void> {
    const m = this.open?.m;
    if (!m || !(await this.free())) return;
    const files = m.files.length > 0 ? await call('mailTakeFiles', this.account, m.folder, m.uid) : [];
    this.start({ ...forward(m, this.current, files), changed: files.length > 0 });
  }

  private async goOn(uid: number): Promise<void> {
    if (this.letter?.draft?.uid === uid && this.letter.draft.folder === this.folder && this.letter.account === this.account) return this.show();
    if (!(await this.free())) return;
    const m = await call('mailRead', this.account, this.folder, uid);
    const files = m.files.length > 0 ? await call('mailTakeFiles', this.account, m.folder, uid) : [];
    this.start(fromDraft(m, this.account, files));
  }

  edit(l: Partial<Letter>): void {
    if (this.letter) Object.assign(this.letter, l, { changed: true });
    store.bump();
  }

  add(files: readonly OutFile[]): void {
    if (this.letter) this.edit({ files: [...this.letter.files, ...files] });
    else store.run(() => call('mailDropFiles', files.map((f) => f.token)));
  }

  /** Files that were pasted or dropped onto the letter. */
  async addDropped(files: readonly File[]): Promise<void> {
    for (const f of files) this.add([await call('mailAddData', f.name || 'Bild.png', new Uint8Array(await f.arrayBuffer()))]);
  }

  async addFromNotes(): Promise<void> {
    const l = await call('list');
    const path = await store.pick({ title: 'Aus den Notizen anhängen', hint: 'Notiz oder Datei suchen', items: [...l.notes.map((n) => n.path), ...l.files.map((f) => f.path)].map((p) => ({ id: p, name: p.split('/').join(' / ') })) });
    if (path !== null) this.add([await call('mailAttach', path)]);
  }

  async addFromDisk(): Promise<void> {
    const files = await desk('mailPickFiles');
    if (files) this.add(files);
  }

  remove(token: string): void {
    if (this.letter) this.edit({ files: this.letter.files.filter((f) => f.token !== token) });
    store.run(() => call('mailDropFiles', [token]));
  }

  async discard(): Promise<void> {
    const l = this.letter;
    if (l?.changed) {
      const yes = await store.ask({ title: 'E-Mail verwerfen?', text: l.draft ? 'Die letzten Änderungen gehen verloren. Der Entwurf im Postfach bleibt.' : 'Was du geschrieben hast, geht verloren.', ok: DISCARD });
      if (yes === null) return;
    }
    this.drop();
  }

  async saveDraft(): Promise<void> {
    const l = this.letter;
    if (!l) return;
    await call('mailDraft', l.account, outgoing(l));
    this.drop();
    if (l.account === this.account && this.place?.special === 'drafts') await this.load(true);
    store.say('Liegt jetzt unter „Entwürfe“.');
  }

  async send(): Promise<void> {
    const l = this.letter;
    if (!l || this.sending) return;
    if (!`${l.to}${l.cc}${l.bcc}`.trim()) return store.say('Es fehlt noch ein Empfänger.');
    if (!l.subject.trim() && (await store.ask({ title: 'Ohne Betreff senden?', ok: 'Senden', cancel: 'Zurück' })) === null) return;
    if (l.files.length === 0 && speaksOfFile(l.text) && (await store.ask({ title: 'Kein Anhang dabei', text: 'Im Text ist von einem Anhang die Rede, es hängt aber keine Datei an.', ok: 'Trotzdem senden', cancel: 'Zurück' })) === null) return;
    this.sending = true;
    store.bump();
    try {
      const r = await call('mailSend', l.account, outgoing(l));
      // The files are used up; nothing is left to drop.
      this.letter = null;
      this.writing = false;
      const answered = this.items?.find((x) => x.uid === l.answers?.uid);
      if (answered && l.account === this.account && l.answers?.folder === this.folder) answered.answered = true;
      const parts = r.mails > 1 ? ` Wegen der Größe in ${r.mails} E-Mails.` : '';
      if (r.refused.length > 0) await store.ask({ title: 'Nicht an alle gesendet', text: `Der Anbieter hat diese Adressen abgelehnt: ${r.refused.join(', ')}. An die übrigen ist die E-Mail hinausgegangen.`, ok: 'Verstanden', cancel: 'Schließen' });
      else store.say(r.filed ? `Gesendet.${parts}` : `Gesendet.${parts} Die Kopie unter „Gesendet“ ließ sich nicht ablegen.`);
      if (l.account === this.account && (this.place?.special === 'sent' || this.place?.special === 'drafts')) await this.load(true);
    } finally {
      this.sending = false;
      store.bump();
    }
  }
}

const outgoing = (l: Letter): Record<string, unknown> => ({ to: l.to, cc: l.cc, bcc: l.bcc, subject: l.subject, text: l.text, files: l.files.map((f) => f.token), inReplyTo: l.inReplyTo, references: l.references, draft: l.draft, answers: l.answers });

export const mail = new MailStore();
