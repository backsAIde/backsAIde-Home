import { randomBytes, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import { getCACertificates, type ConnectionOptions } from 'node:tls';
import type { ImapFlow, MessageStructureObject } from 'imapflow';
import { HomeError } from '../errors.js';
import { lineOk, readAddresses, type MailAccount, type MailAddress } from './accounts.js';
import { fileName, messageIds, parseMail, type MailMessage, type Parsed } from './parse.js';

export interface MailFolder {
  path: string;
  name: string;
  special: '' | 'inbox' | 'drafts' | 'sent' | 'archive' | 'junk' | 'trash';
  /** Known for the inbox only. */
  unread: number;
}

export interface MailItem {
  uid: number;
  from: MailAddress;
  to: MailAddress[];
  subject: string;
  date: number | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  files: boolean;
}

/** A file that waits to go out. The page knows its token, never where it lies. */
export interface OutFile {
  token: string;
  name: string;
  size: number;
}
export interface FileSource {
  name: string;
  type: string;
  size: number;
  load: () => Promise<Uint8Array>;
}

export interface Outgoing {
  /** Lines as typed: „Anna <anna@x.de>, bert@y.de“. */
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  files: string[];
  inReplyTo: string;
  references: string[];
  /** The draft this goes on from; it is replaced or, after sending, removed. */
  draft: { folder: string; uid: number } | null;
  /** The mail this answers; it gets the mark for that. */
  answers: { folder: string; uid: number } | null;
}

export interface SendResult {
  /** Into how many mails the attachments were spread. */
  mails: number;
  /** Addresses the server did not take. */
  refused: string[];
  /** Whether the copy lies under „Gesendet“. */
  filed: boolean;
}

/** Files in one mail. Encoded they grow by a third, and most providers take 20 to 25 MB. */
export const MAIL_PART_BYTES = 14 * 1024 * 1024;
const MAX_PARTS = 10;
const MAX_MESSAGE = 80 * 1024 * 1024;
const CACHE_BYTES = 120 * 1024 * 1024;
export const MAIL_PAGE = 50;
const TIMEOUT = 20_000;
/** A kept connection is closed after this pause; providers cut it off themselves some time later. */
const IDLE_MS = 4 * 60_000;
/** After this pause a kept connection is asked whether it still lives. */
const STALE_MS = 10_000;

const SPECIAL: Record<string, readonly [MailFolder['special'], string]> = {
  '\\Inbox': ['inbox', 'Posteingang'], '\\Drafts': ['drafts', 'Entwürfe'], '\\Sent': ['sent', 'Gesendet'], '\\Archive': ['archive', 'Archiv'], '\\Junk': ['junk', 'Spam'], '\\Trash': ['trash', 'Papierkorb'],
};
const RANK: readonly MailFolder['special'][] = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash', ''];

interface Line {
  client: ImapFlow;
  used: number;
  busy: number;
  /** Closes as soon as nothing runs on it. */
  leaving: boolean;
  timer: NodeJS.Timeout | null;
}

let system: string[] | null = null;
/** Also trusts what Windows trusts: virus scanners that look into mail put their own certificate there. */
function security(host: string): ConnectionOptions {
  try {
    system ??= getCACertificates('system');
  } catch {
    system = [];
  }
  return { minVersion: 'TLSv1.2', rejectUnauthorized: true, ca: [...getCACertificates('default'), ...system], ...(isIP(host) ? {} : { servername: host }) };
}

/** What a mail library reports, in words the person can use. */
export function mailError(e: unknown, side: 'imap' | 'smtp'): HomeError {
  if (e instanceof HomeError) return e;
  const x = (typeof e === 'object' && e !== null ? e : {}) as { authenticationFailed?: boolean; code?: string; message?: string; serverResponseCode?: string; responseText?: string; response?: string };
  const msg = x.message ?? '';
  const code = x.code ?? '';
  const where = side === 'smtp' ? 'Postausgang' : 'Posteingang';
  if (x.authenticationFailed || code === 'EAUTH' || x.serverResponseCode === 'AUTHENTICATIONFAILED') return new HomeError('mail_login', `${where}: Die Anmeldung wurde abgelehnt. Bitte Benutzername und Passwort prüfen. Viele Anbieter verlangen ein App-Passwort oder erst eine Freigabe für Mailprogramme.`);
  if (/CERT|SELF_SIGNED|ERR_TLS|UNABLE_TO_|ALTNAME/.test(code) || /certificate|self.signed/i.test(msg)) return new HomeError('mail_tls', `${where}: Das Zertifikat des Servers stimmt nicht. Es wurde nichts übertragen. Bitte den Servernamen prüfen.`);
  if (/\btls\b|\bssl\b|handshake|wrong version/i.test(msg) || code === 'ETLS' || code === 'EPROTO') return new HomeError('mail_tls', `${where}: Die verschlüsselte Verbindung kam nicht zustande. Bitte Port und Verschlüsselung prüfen.`);
  if (/^(ENOTFOUND|EDNS|EAI_AGAIN)$/.test(code)) return new HomeError('mail_offline', `${where}: Der Server wurde nicht gefunden. Besteht eine Internetverbindung, und stimmt der Servername?`);
  if (/^(ETIMEDOUT|ECONN\w*|EHOSTUNREACH|ENETUNREACH|ESOCKET|NoConnection|EConnectionClosed|CONNECT_TIMEOUT|GREETING_TIMEOUT|UPGRADE_TIMEOUT)$/.test(code) || /timeout|timed out|connection (not available|closed)/i.test(msg)) return new HomeError('mail_offline', `${where}: Der Server antwortet nicht. Bitte Internetverbindung, Servername und Port prüfen.`);
  if (x.serverResponseCode === 'NONEXISTENT' || /(doesn't|does not|not) exist|unknown mailbox/i.test(`${msg} ${x.responseText ?? ''}`)) return new HomeError('not_found', 'Diesen Ordner gibt es nicht mehr.');
  const said = (x.responseText ?? x.response ?? msg).slice(0, 200);
  return new HomeError('mail_server', `${where}: Der Anbieter meldet einen Fehler${said ? `: ${said}` : '.'}`);
}

/** Spreads files over as few mails as possible, the largest first. What fits into one mail keeps its order. */
export function spread<T extends { size: number }>(files: readonly T[], limit = MAIL_PART_BYTES): T[][] {
  if (files.length > 0 && files.reduce((n, f) => n + f.size, 0) <= limit) return [[...files]];
  const parts: { files: T[]; bytes: number }[] = [];
  for (const f of [...files].sort((a, b) => b.size - a.size)) {
    const fit = parts.find((p) => p.bytes + f.size <= limit);
    if (fit) {
      fit.files.push(f);
      fit.bytes += f.size;
    } else parts.push({ files: [f], bytes: f.size });
  }
  return parts.map((p) => p.files);
}

const uidSet = (uids: readonly number[]): string => {
  if (uids.length === 0 || uids.length > 500 || !uids.every((u) => Number.isInteger(u) && u > 0 && u <= 0xffffffff)) throw new HomeError('invalid_input', 'Bitte 1 bis 500 Mails auswählen.');
  return [...new Set(uids)].join(',');
};

const hasFiles = (s: MessageStructureObject | undefined): boolean => s !== undefined && (s.disposition === 'attachment' || (s.childNodes ?? []).some(hasFiles));
const gone = (): HomeError => new HomeError('not_found', 'Diese Mail gibt es nicht mehr. Vielleicht wurde sie an einem anderen Gerät verschoben oder gelöscht.');
const refusedAll = (done: boolean | object | undefined): void => {
  if (!done) throw new HomeError('mail_server', 'Der Anbieter hat das abgelehnt.');
};
/** Without these a move ends with a clean-up of the whole folder, which would also take mails other programs only marked. */
const mayRemove = (c: ImapFlow): boolean => c.capabilities.has('MOVE') || c.capabilities.has('UIDPLUS');

/**
 * The mailboxes. Nothing of them is written to the disk: mails stay at the provider, the last few opened ones are kept in
 * memory. One connection per mailbox is held while the person works with it.
 */
export class Mail {
  private readonly lines = new Map<string, Promise<Line>>();
  private readonly cache = new Map<string, Parsed>();
  /** Counts how often all opened mails were forgotten: one that arrives after that is not kept. */
  private era = 0;
  private readonly out = new Map<string, FileSource>();
  /** Numbers of mails count only as long as this value of their folder stays the same. */
  private readonly validity = new Map<string, bigint>();

  constructor(private readonly login: (id: string) => { account: MailAccount; password: string }) {}

  // ---- connections

  private async dial(a: MailAccount, pass: string): Promise<ImapFlow> {
    const { ImapFlow } = await import('imapflow');
    const c = new ImapFlow({
      host: a.imap.host,
      port: a.imap.port,
      secure: a.imap.security === 'tls',
      ...(a.imap.security === 'starttls' ? { doSTARTTLS: true } : {}),
      auth: { user: a.user, pass },
      tls: security(a.imap.host),
      maxLiteralSize: MAX_MESSAGE,
      logger: false,
      disableAutoIdle: true,
      connectionTimeout: TIMEOUT,
      greetingTimeout: TIMEOUT,
      socketTimeout: 60_000,
    });
    // Without a listener a broken connection would end the program; the next call notices it anyway.
    c.on('error', () => undefined);
    try {
      await c.connect();
      return c;
    } catch (e) {
      c.close();
      throw mailError(e, 'imap');
    }
  }

  private async line(id: string): Promise<Line> {
    const held = this.lines.get(id);
    if (held) {
      const l = await held.catch(() => null);
      const alive = l !== null && !l.leaving && l.client.usable && (l.busy > 0 || Date.now() - l.used < STALE_MS || (await Promise.race([l.client.noop().then(() => l.client.usable, () => false), new Promise<false>((r) => setTimeout(() => r(false), 5000).unref())])));
      if (alive) return l;
      if (l !== null && !l.leaving && l.busy === 0) l.client.close();
      // Another caller may have dialled in the meantime.
      if (this.lines.get(id) !== held) return this.line(id);
    }
    const { account, password } = this.login(id);
    const next = this.dial(account, password).then((client): Line => ({ client, used: Date.now(), busy: 0, leaving: false, timer: null }));
    this.lines.set(id, next);
    next.catch(() => {
      if (this.lines.get(id) === next) this.lines.delete(id);
    });
    return next;
  }

  private async on<T>(id: string, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
    const l = await this.line(id);
    l.busy++;
    if (l.timer) clearTimeout(l.timer);
    try {
      return await fn(l.client);
    } catch (e) {
      throw mailError(e, 'imap');
    } finally {
      l.busy--;
      l.used = Date.now();
      if (l.busy === 0) {
        if (l.leaving) this.quit(l);
        else {
          l.timer = setTimeout(() => this.hangUp(id), IDLE_MS);
          l.timer.unref();
        }
      }
    }
  }

  private quit(l: Line): void {
    if (l.timer) clearTimeout(l.timer);
    void l.client.logout().catch(() => l.client.close());
  }

  private hangUp(id: string): void {
    const held = this.lines.get(id);
    this.lines.delete(id);
    held?.then(
      (l) => {
        l.leaving = true;
        if (l.busy === 0) this.quit(l);
      },
      () => undefined,
    );
  }

  /** Runs in an open folder. `known`: the call names mails by number, so the numbers must still be the listed ones. */
  private within<T>(id: string, folder: string, known: boolean, fn: (c: ImapFlow, exists: number) => Promise<T>): Promise<T> {
    return this.on(id, async (c) => {
      const lock = await c.getMailboxLock(folder);
      try {
        // An open folder learns of new mails only when it is asked.
        if (!known) await c.noop();
        const box = c.mailbox;
        if (!box) throw new HomeError('not_found', 'Diesen Ordner gibt es nicht mehr.');
        const key = JSON.stringify([id, folder]);
        const before = this.validity.get(key);
        this.validity.set(key, box.uidValidity);
        if (known && before !== undefined && before !== box.uidValidity) {
          this.cache.clear();
          throw new HomeError('conflict', 'Der Anbieter hat die Mails dieses Ordners neu nummeriert. Bitte den Ordner neu laden.');
        }
        return await fn(c, box.exists);
      } finally {
        lock.release();
      }
    });
  }

  /** Forgets opened mails and hangs up; a running call is finished first. Files for an unsent mail stay. */
  clear(id?: string): void {
    for (const k of [...this.lines.keys()]) if (id === undefined || k === id) this.hangUp(k);
    if (id === undefined) {
      this.era++;
      this.cache.clear();
    } else for (const k of this.cache.keys()) if ((JSON.parse(k) as string[])[0] === id) this.cache.delete(k);
  }

  /** Signs in to both servers once, before a mailbox is saved. */
  async test(a: MailAccount, password: string): Promise<void> {
    const c = await this.dial(a, password);
    await c.logout().catch(() => c.close());
    const t = await this.smtp(a, password);
    try {
      await t.verify();
    } catch (e) {
      throw mailError(e, 'smtp');
    } finally {
      t.close();
    }
  }

  // ---- reading

  private async all(c: ImapFlow): Promise<Omit<MailFolder, 'unread'>[]> {
    return (await c.list())
      .filter((f) => !f.flags.has('\\Noselect') && !f.flags.has('\\NonExistent'))
      .map((f) => {
        const [special, name] = SPECIAL[f.path.toUpperCase() === 'INBOX' ? '\\Inbox' : (f.specialUse ?? '')] ?? (['', f.path.split(f.delimiter || '/').join(' / ')] as const);
        return { path: f.path, name, special };
      });
  }

  private async special(c: ImapFlow, which: MailFolder['special']): Promise<string | null> {
    return (await this.all(c)).find((f) => f.special === which)?.path ?? null;
  }

  folders(id: string): Promise<MailFolder[]> {
    return this.on(id, async (c) => {
      const list = await this.all(c);
      const s = await c.status('INBOX', { unseen: true });
      return list
        .map((f) => ({ ...f, unread: f.special === 'inbox' && s ? (s.unseen ?? 0) : 0 }))
        .sort((x, y) => RANK.indexOf(x.special) - RANK.indexOf(y.special) || x.name.localeCompare(y.name, 'de'));
    });
  }

  /** Unread mails of the inbox, and the number the next mail will get: it grows with every arrival. */
  unread(id: string): Promise<{ unread: number; next: number }> {
    return this.on(id, async (c) => {
      const s = await c.status('INBOX', { unseen: true, uidNext: true });
      return { unread: (s && s.unseen) || 0, next: Number((s && s.uidNext) || 0) };
    });
  }

  /** Newest first; with a query only the mails where it stands in the subject, an address or the text. */
  list(id: string, folder: string, page: number, query: string): Promise<{ items: MailItem[]; total: number }> {
    if (!Number.isInteger(page) || page < 0) throw new HomeError('invalid_input', 'Diese Seite gibt es nicht.');
    const q = query.trim();
    if (!lineOk(q, 200)) throw new HomeError('invalid_input', 'Der Suchtext ist zu lang.');
    return this.within(id, folder, false, async (c, exists) => {
      let range: string;
      let total = exists;
      if (q) {
        const found = await c.search({ or: [{ subject: q }, { from: q }, { to: q }, { body: q }] }, { uid: true });
        if (!found) throw new HomeError('mail_server', 'Der Anbieter hat die Suche abgelehnt.');
        const uids = found.sort((x, y) => y - x);
        total = uids.length;
        range = uids.slice(page * MAIL_PAGE, (page + 1) * MAIL_PAGE).join(',');
      } else {
        const to = exists - page * MAIL_PAGE;
        range = to < 1 ? '' : `${Math.max(1, to - MAIL_PAGE + 1)}:${to}`;
      }
      const items: MailItem[] = [];
      if (range)
        for await (const m of c.fetch(range, { uid: true, envelope: true, flags: true, bodyStructure: true, internalDate: true }, { uid: q !== '' })) {
          const e = m.envelope;
          const time = new Date(e?.date ?? m.internalDate ?? NaN).getTime();
          const flag = (f: string): boolean => m.flags?.has(f) ?? false;
          const who = (l: readonly { name?: string | undefined; address?: string | undefined }[] | undefined): MailAddress[] => (l ?? []).map((x) => ({ name: x.name ?? '', address: x.address ?? '' }));
          items.push({ uid: m.uid, from: who(e?.from)[0] ?? { name: '', address: '' }, to: who(e?.to).slice(0, 20), subject: e?.subject ?? '', date: Number.isNaN(time) ? null : time, seen: flag('\\Seen'), flagged: flag('\\Flagged'), answered: flag('\\Answered'), files: hasFiles(m.bodyStructure) });
        }
      return { items: items.sort((x, y) => y.uid - x.uid), total };
    });
  }

  private async open(id: string, folder: string, uid: number): Promise<Parsed> {
    const key = JSON.stringify([id, folder, uid]);
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const era = this.era;
    const source = await this.within(id, folder, true, async (c) => {
      const n = uidSet([uid]);
      const head = await c.fetchOne(n, { uid: true, size: true }, { uid: true });
      if (!head) throw gone();
      if ((head.size ?? 0) > MAX_MESSAGE) throw new HomeError('too_large', 'Diese Mail ist größer als 80 MB. Bitte öffne sie auf der Webseite deines Anbieters.');
      const m = await c.fetchOne(n, { uid: true, source: true }, { uid: true });
      if (!m || !m.source) throw gone();
      return m.source;
    });
    const p = await parseMail(source, folder, uid);
    if (era !== this.era) return p;
    this.cache.set(key, p);
    const size = (x: Parsed): number => x.html.length + x.files.reduce((n, f) => n + f.content.length, 0);
    let bytes = [...this.cache.values()].reduce((n, x) => n + size(x), 0);
    for (const [k, v] of this.cache) {
      if (this.cache.size === 1 || (this.cache.size <= 5 && bytes <= CACHE_BYTES)) break;
      bytes -= size(v);
      this.cache.delete(k);
    }
    return p;
  }

  async read(id: string, folder: string, uid: number): Promise<MailMessage> {
    const p = await this.open(id, folder, uid);
    // The mark is only a help; a read-only folder does not keep the mail from being shown.
    await this.within(id, folder, true, (c) => c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true })).catch(() => undefined);
    return p.message;
  }

  /** The formatted text of an opened mail, for its frame. */
  view(token: string): string | null {
    for (const p of this.cache.values()) if (p.message.view === token) return p.html;
    return null;
  }

  async file(id: string, folder: string, uid: number, n: number): Promise<Parsed['files'][number]> {
    const f = (await this.open(id, folder, uid)).files[n];
    if (!f) throw new HomeError('not_found', 'Diesen Anhang gibt es nicht.');
    return f;
  }

  // ---- changing

  async mark(id: string, folder: string, uids: readonly number[], f: { seen?: boolean; flagged?: boolean }): Promise<void> {
    const set = uidSet(uids);
    await this.within(id, folder, true, async (c) => {
      for (const [flag, on] of [['\\Seen', f.seen], ['\\Flagged', f.flagged]] as const)
        if (on !== undefined) refusedAll(await (on ? c.messageFlagsAdd(set, [flag], { uid: true }) : c.messageFlagsRemove(set, [flag], { uid: true })));
    });
  }

  private forget(id: string, folder: string, uids: readonly number[]): void {
    for (const u of uids) this.cache.delete(JSON.stringify([id, folder, u]));
  }

  async move(id: string, folder: string, uids: readonly number[], to: string): Promise<void> {
    const set = uidSet(uids);
    if (to === folder) return;
    await this.on(id, async (c) => {
      if (!(await this.all(c)).some((f) => f.path === to)) throw new HomeError('not_found', 'Den Zielordner gibt es nicht mehr.');
      if (!mayRemove(c)) throw new HomeError('mail_server', 'Der Server dieses Anbieters kann Mails nicht sicher verschieben. Bitte mach das auf seiner Webseite.');
    });
    await this.within(id, folder, true, async (c) => refusedAll(await c.messageMove(set, to, { uid: true })));
    this.forget(id, folder, uids);
  }

  /** Into the bin. False: it lies there already or there is no bin, so only `erase` is left, after a question. */
  async trash(id: string, folder: string, uids: readonly number[]): Promise<boolean> {
    const bin = await this.on(id, (c) => this.special(c, 'trash'));
    if (bin === null || bin === folder) return false;
    await this.move(id, folder, uids, bin);
    return true;
  }

  /** Deletes for good: only from the bin, or where a mailbox has none. */
  async erase(id: string, folder: string, uids: readonly number[]): Promise<void> {
    const set = uidSet(uids);
    const bin = await this.on(id, (c) => this.special(c, 'trash'));
    if (bin !== null && bin !== folder) throw new HomeError('invalid_input', 'Endgültig gelöscht wird nur aus dem Papierkorb.');
    await this.within(id, folder, true, async (c) => {
      if (bin === null && !c.capabilities.has('UIDPLUS')) throw new HomeError('mail_server', 'Der Server dieses Anbieters kann einzelne Mails nicht sicher löschen. Bitte mach das auf seiner Webseite.');
      refusedAll(await c.messageDelete(set, { uid: true }));
    });
    this.forget(id, folder, uids);
  }

  // ---- writing

  addFile(f: FileSource): OutFile {
    const name = fileName(f.name);
    if (f.size > MAIL_PART_BYTES) throw new HomeError('too_large', `„${name}“ hat ${Math.ceil(f.size / 1024 / 1024)} MB. In eine Mail passen 14 MB. Lege die Datei zum Beispiel in einen Cloud-Speicher und schreib den Link in die Mail.`);
    if (this.out.size >= 200) throw new HomeError('too_large', 'Es warten schon 200 Dateien auf das Senden.');
    const token = randomBytes(16).toString('hex');
    this.out.set(token, { ...f, name });
    return { token, name, size: f.size };
  }

  dropFiles(tokens: readonly string[]): void {
    for (const t of tokens) this.out.delete(t);
  }

  /** Takes over the attachments of a mail, for forwarding it or going on with a draft. */
  async takeFiles(id: string, folder: string, uid: number): Promise<OutFile[]> {
    const { files } = await this.open(id, folder, uid);
    return files.map((f) => this.addFile({ name: f.name, type: f.type, size: f.content.length, load: async () => f.content }));
  }

  private picked(tokens: readonly string[]): FileSource[] {
    return tokens.map((t) => {
      const f = this.out.get(t);
      if (!f) throw new HomeError('not_found', 'Ein Anhang ist nicht mehr da. Bitte füge ihn neu hinzu.');
      return f;
    });
  }

  /** Builds the mail twice from the same parts: as it goes out, and with the hidden recipients for the own folder. */
  private async compose(a: MailAccount, m: Outgoing, people: Record<'to' | 'cc' | 'bcc', MailAddress[]>, files: readonly FileSource[]): Promise<{ raw: Buffer; own: Buffer }> {
    const { default: MailComposer } = await import('nodemailer/lib/mail-composer');
    const attachments: { filename: string; content: Buffer; contentType: string }[] = [];
    for (const f of files) {
      const data = await f.load().catch(() => {
        throw new HomeError('not_found', `„${f.name}“ lässt sich nicht mehr lesen. Bitte füge die Datei neu hinzu.`);
      });
      // A file may have grown since it was chosen.
      if (data.length > MAIL_PART_BYTES) throw new HomeError('too_large', `„${f.name}“ ist inzwischen zu groß für eine Mail.`);
      attachments.push({ filename: f.name, content: Buffer.from(data), contentType: /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(f.type) && !/^(multipart|message)\//i.test(f.type) ? f.type : 'application/octet-stream' });
    }
    const inReplyTo = messageIds([m.inReplyTo])[0];
    const node = new MailComposer({
      from: { name: a.sender, address: a.address },
      ...people,
      subject: m.subject,
      text: m.text,
      date: new Date(),
      messageId: `<${randomUUID()}@${a.address.slice(a.address.lastIndexOf('@') + 1)}>`,
      ...(inReplyTo ? { inReplyTo, references: messageIds([...m.references, inReplyTo]) } : {}),
      attachments,
      disableFileAccess: true,
      disableUrlAccess: true,
    }).compile();
    const raw = await node.build();
    if (people.bcc.length === 0) return { raw, own: raw };
    node.keepBcc = true;
    return { raw, own: await node.build() };
  }

  private people(m: Outgoing): Record<'to' | 'cc' | 'bcc', MailAddress[]> {
    if (!lineOk(m.subject, 900)) throw new HomeError('invalid_input', 'Der Betreff ist zu lang.');
    return { to: readAddresses(m.to), cc: readAddresses(m.cc), bcc: readAddresses(m.bcc) };
  }

  /** Keeps the unsent mail in the drafts folder and removes its earlier state. */
  async saveDraft(id: string, m: Outgoing): Promise<{ folder: string; uid: number } | null> {
    const { account } = this.login(id);
    const files = this.picked(m.files);
    if (files.reduce((n, f) => n + f.size, 0) > MAIL_PART_BYTES) throw new HomeError('too_large', 'Ein Entwurf fasst höchstens 14 MB Anhänge. Beim Senden werden größere Anhänge auf mehrere Mails verteilt.');
    const { own } = await this.compose(account, m, this.people(m), files);
    const at = await this.on(id, async (c) => {
      const folder = await this.special(c, 'drafts');
      if (folder === null) throw new HomeError('not_found', 'Dieses Postfach hat keinen Ordner für Entwürfe. Leg ihn auf der Webseite deines Anbieters an.');
      const r = await c.append(folder, own, ['\\Draft', '\\Seen']);
      refusedAll(r);
      return r && r.uid !== undefined ? { folder, uid: r.uid } : null;
    });
    await this.dropDraft(id, m.draft);
    return at;
  }

  /** A draft that cannot be removed is only a leftover, not a failure of what was done. */
  private async dropDraft(id: string, d: Outgoing['draft']): Promise<void> {
    if (d === null) return;
    await this.within(id, d.folder, true, async (c) => {
      if (c.capabilities.has('UIDPLUS')) await c.messageDelete(uidSet([d.uid]), { uid: true });
    }).catch(() => undefined);
    this.forget(id, d.folder, [d.uid]);
  }

  private async smtp(a: MailAccount, pass: string): Promise<import('nodemailer').Transporter> {
    const { createTransport } = await import('nodemailer');
    const options = {
      host: a.smtp.host,
      port: a.smtp.port,
      secure: a.smtp.security === 'tls',
      requireTLS: a.smtp.security === 'starttls',
      auth: { user: a.user, pass },
      tls: security(a.smtp.host),
      // The usual greeting is the name of the computer, and it would stand in every mail.
      name: '[127.0.0.1]',
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: TIMEOUT,
      greetingTimeout: TIMEOUT,
      socketTimeout: 120_000,
    };
    return createTransport(options);
  }

  async send(id: string, m: Outgoing): Promise<SendResult> {
    const { account, password } = this.login(id);
    const people = this.people(m);
    const to = [...new Set([...people.to, ...people.cc, ...people.bcc].map((x) => x.address))];
    if (to.length === 0) throw new HomeError('invalid_input', 'Es fehlt noch ein Empfänger.');
    const parts = spread(this.picked(m.files));
    const mails = Math.max(1, parts.length);
    if (mails > MAX_PARTS) throw new HomeError('too_large', `Diese Anhänge ergäben ${mails} Mails. Mehr als ${MAX_PARTS} auf einmal gehen nicht.`);
    const names = (i: number): string => (parts[i] ?? []).map((f) => f.name).join(', ');
    const refused = new Set<string>();
    const copies: Buffer[] = [];
    const t = await this.smtp(account, password);
    try {
      for (let i = 0; i < mails; i++) {
        const part: Outgoing =
          mails === 1
            ? m
            : {
                ...m,
                subject: `${m.subject} (Teil ${i + 1} von ${mails})`.trim(),
                text: i === 0 ? `${m.text}\n\nDie Anhänge kommen wegen ihrer Größe in ${mails} Mails. In dieser: ${names(0)}.` : `Teil ${i + 1} von ${mails} zur Mail „${m.subject}“.\nAnhänge in dieser Mail: ${names(i)}.`,
              };
        let handedOver = false;
        try {
          const { raw, own } = await this.compose(account, part, people, parts[i] ?? []);
          const r = (await t.sendMail({ envelope: { from: account.address, to }, raw: Readable.from([raw]).once('end', () => (handedOver = true)) })) as { rejected?: (string | { address: string })[] };
          for (const x of r.rejected ?? []) refused.add(typeof x === 'string' ? x : x.address);
          copies.push(own);
        } catch (e) {
          // The whole mail went over and no answer came back: it may have arrived. An answer of the provider is a clear no.
          const unsure = handedOver && (e as { responseCode?: number }).responseCode === undefined;
          const why = unsure ? new HomeError('mail_server', 'Die Verbindung brach ab, bevor der Anbieter den Versand bestätigt hat. Vielleicht ist die E-Mail trotzdem angekommen. Bitte erst beim Empfänger nachfragen, sonst kommt sie womöglich doppelt.') : mailError(e, 'smtp');
          if (i === 0) throw why;
          await this.fileSent(id, account, copies);
          throw new HomeError('mail_server', `Nur ${i} von ${mails} Mails sind sicher hinausgegangen, dann kam ein Fehler. Offen sind: ${parts.slice(i).flat().map((f) => f.name).join(', ')}. ${why.message}`);
        }
      }
    } finally {
      t.close();
    }
    const filed = await this.fileSent(id, account, copies);
    const re = m.answers;
    if (re) await this.within(id, re.folder, true, (c) => c.messageFlagsAdd(uidSet([re.uid]), ['\\Answered'], { uid: true })).catch(() => undefined);
    await this.dropDraft(id, m.draft);
    this.dropFiles(m.files);
    return { mails, refused: [...refused], filed };
  }

  /** The mail is out; a copy that cannot be stored is reported, never sent again. */
  private async fileSent(id: string, a: MailAccount, copies: readonly Buffer[]): Promise<boolean> {
    // Gmail does this itself.
    if (/(^|\.)(gmail|googlemail)\.com$/.test(a.smtp.host)) return true;
    return this.on(id, async (c) => {
      const folder = await this.special(c, 'sent');
      if (folder === null) return false;
      for (const raw of copies) if (!(await c.append(folder, raw, ['\\Seen']))) return false;
      return true;
    }).catch(() => false);
  }
}
