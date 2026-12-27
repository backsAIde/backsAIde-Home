import { HomeError } from '../errors.js';
import type { SecretBox } from '../home.js';
import type { SettingsFile } from '../settings.js';
import { checkAccount, MAIL_ACCOUNT_LIMIT, passwordOk, type MailAccount } from './accounts.js';
import { Mail, type MailFolder } from './service.js';

/** Pause between two looks for new mail while the program is open. */
export const LOOK_MS = 5 * 60_000;

/** The mailboxes of the settings: their passwords, and how many unread mails wait. */
export class Mailboxes {
  readonly mail: Mail;
  private readonly counts = new Map<string, number>();
  private readonly arrivals = new Map<string, number>();
  /** Not asked by itself any more after a refused sign-in: many providers lock a mailbox after several. */
  private readonly refused = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  /** Counts the starts and stops: a round from before does not go on. */
  private run = 0;

  constructor(
    private readonly file: SettingsFile,
    private readonly box: SecretBox,
    private readonly tell: (unread: Record<string, number>) => void,
  ) {
    this.mail = new Mail((id) => this.login(id));
  }

  accounts(): MailAccount[] {
    return structuredClone(this.file.value.mail);
  }

  unread(): Record<string, number> {
    return Object.fromEntries(this.counts);
  }

  private find(id: string): MailAccount {
    const a = this.file.value.mail.find((x) => x.id === id);
    if (!a) throw new HomeError('not_found', 'Dieses Postfach gibt es nicht mehr.');
    return a;
  }

  private login(id: string): { account: MailAccount; password: string } {
    const account = this.find(id);
    const sealed = this.file.value.secrets.mail[id];
    const password = sealed === undefined ? null : this.box.open(sealed);
    if (password === null) throw new HomeError('mail_login', `Das Passwort für „${account.label}“ fehlt auf diesem Rechner. Bitte gib es unter Einstellungen, E-Mail neu ein.`);
    return { account, password };
  }

  /** Signs in for a test and keeps the mailbox only when that worked. `password` null: the stored one stays. */
  async save(given: MailAccount, password: string | null): Promise<string> {
    const a = checkAccount(given);
    const before = this.file.value.mail.find((x) => x.id === a.id);
    if (!before && this.file.value.mail.length >= MAIL_ACCOUNT_LIMIT) throw new HomeError('invalid_input', `Mehr als ${MAIL_ACCOUNT_LIMIT} Postfächer gehen nicht.`);
    if (password === null) {
      if (!before) throw new HomeError('invalid_input', 'Es fehlt noch das Passwort.');
      // A stored password is never sent to a server it was not given for.
      if (before.imap.host !== a.imap.host || before.smtp.host !== a.smtp.host) throw new HomeError('invalid_input', 'Für einen anderen Server bitte das Passwort noch einmal eingeben.');
    } else if (!passwordOk(password)) throw new HomeError('invalid_input', 'Das Passwort ist leer, zu lang oder enthält unerlaubte Zeichen.');
    const pw = password ?? this.login(a.id).password;
    const sealed = this.box.seal(pw);
    if (sealed === null) throw new HomeError('mail_login', 'Dieser Rechner kann das Passwort nicht sicher aufbewahren. Deshalb wird das Postfach nicht gespeichert.');
    await this.mail.test(a, pw);
    this.mail.clear(a.id);
    const v = this.file.value;
    v.mail = v.mail.some((x) => x.id === a.id) ? v.mail.map((x) => (x.id === a.id ? a : x)) : [...v.mail, a];
    v.secrets.mail[a.id] = sealed;
    this.refused.delete(a.id);
    await this.file.save();
    this.tell(this.unread());
    return a.id;
  }

  async remove(id: string): Promise<void> {
    const v = this.file.value;
    v.mail = v.mail.filter((x) => x.id !== id);
    delete v.secrets.mail[id];
    this.counts.delete(id);
    this.arrivals.delete(id);
    this.mail.clear(id);
    await this.file.save();
    this.tell(this.unread());
  }

  private count(id: string, n: number, next = this.arrivals.get(id) ?? 0): void {
    this.refused.delete(id);
    // One mail read elsewhere and one arrived leave the same count, but there is something new.
    if (this.counts.get(id) === n && this.arrivals.get(id) === next) return;
    this.arrivals.set(id, next);
    this.counts.set(id, n);
    this.tell(this.unread());
  }

  async folders(id: string): Promise<MailFolder[]> {
    const f = await this.mail.folders(id);
    this.count(id, f.reduce((n, x) => n + x.unread, 0));
    return f;
  }

  async look(id: string): Promise<void> {
    const { unread, next } = await this.mail.unread(id);
    this.count(id, unread, next);
  }

  /** Looks for new mail now and then again and again, until `pause`. */
  watch(ms = LOOK_MS): void {
    this.pause();
    void this.round(this.run, ms);
  }

  private async round(run: number, ms: number): Promise<void> {
    await Promise.all(
      this.file.value.mail
        .filter((a) => !this.refused.has(a.id))
        .map((a) =>
          this.look(a.id).catch((e: unknown) => {
            if (e instanceof HomeError && e.code === 'mail_login') this.refused.add(a.id);
          }),
        ),
    );
    if (run === this.run) this.timer = setTimeout(() => void this.round(run, ms), ms);
  }

  /** Program locked or ending: no more looks, connections closed, opened mails forgotten. */
  pause(): void {
    this.run++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.mail.clear();
  }
}
