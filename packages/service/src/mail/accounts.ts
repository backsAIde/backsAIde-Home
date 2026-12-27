import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { domainToASCII } from 'node:url';
import { HomeError } from '../errors.js';

export interface MailServer {
  host: string;
  port: number;
  /** Encrypted from the start, or switched to encryption before anything is said. Without encryption nothing goes out. */
  security: 'tls' | 'starttls';
}

/** A mailbox without its password; that one is sealed and stands with the secrets. */
export interface MailAccount {
  id: string;
  label: string;
  address: string;
  /** Name that recipients see, '' for none. */
  sender: string;
  user: string;
  signature: string;
  imap: MailServer;
  smtp: MailServer;
}

export const MAIL_ACCOUNT_LIMIT = 20;

export interface MailProvider {
  name: string;
  domains: readonly string[];
  imap: MailServer;
  smtp: MailServer;
  /** What has to be done at the provider first. */
  hint: string;
}

const tls = (host: string, port: number): MailServer => ({ host, port, security: 'tls' });
const starttls = (host: string, port = 587): MailServer => ({ host, port, security: 'starttls' });

/** From the help pages of the providers, taken over from backsAIde (checked there on 25.11.2026). */
const PROVIDERS: readonly MailProvider[] = [
  { name: 'AOL', domains: ['aol.com', 'aol.de', 'aim.com'], imap: tls('imap.aol.com', 993), smtp: tls('smtp.aol.com', 465), hint: 'AOL verlangt ein App-Passwort: AOL-Kontoeinstellungen, Kontosicherheit, „App-Passwort erzeugen“. Am besten in einem Browser, in dem du schon einige Tage bei AOL angemeldet bist.' },
  { name: 'GMX', domains: ['gmx.de', 'gmx.net', 'gmx.at', 'gmx.ch'], imap: tls('imap.gmx.net', 993), smtp: starttls('mail.gmx.net'), hint: 'Bei GMX zuerst im Webmail: E-Mail-Einstellungen, POP3/IMAP, „POP3- und IMAP-Zugriff erlauben“. GMX schaltet das nach längerer Pause wieder ab. Mit Zwei-Faktor-Anmeldung brauchst du ein anwendungsspezifisches Passwort.' },
  { name: 'GMX (international)', domains: ['gmx.com'], imap: tls('imap.gmx.com', 993), smtp: starttls('mail.gmx.com'), hint: 'Im GMX-Webmail zuerst POP3/IMAP erlauben.' },
  { name: 'WEB.DE', domains: ['web.de'], imap: tls('imap.web.de', 993), smtp: starttls('smtp.web.de'), hint: 'Bei WEB.DE zuerst im Webmail: Einstellungen, POP3/IMAP, Zugriff erlauben.' },
  { name: 'mail.de', domains: ['mail.de'], imap: tls('imap.mail.de', 993), smtp: tls('smtp.mail.de', 465), hint: 'mail.de: Anmeldung mit der vollen Adresse und deinem Passwort (bei Zwei-Faktor-Anmeldung ein App-Passwort).' },
  { name: 'T-Online', domains: ['t-online.de', 'magenta.de'], imap: tls('secureimap.t-online.de', 993), smtp: tls('securesmtp.t-online.de', 465), hint: 'T-Online braucht ein eigenes E-Mail-Passwort (Kundencenter, E-Mail-Einstellungen), nicht das Login-Passwort.' },
  { name: 'Gmail', domains: ['gmail.com', 'googlemail.com'], imap: tls('imap.gmail.com', 993), smtp: tls('smtp.gmail.com', 465), hint: 'Gmail: nur mit Zwei-Faktor-Anmeldung und einem App-Passwort (Google-Konto, Sicherheit, App-Passwörter).' },
  { name: 'iCloud', domains: ['icloud.com', 'me.com', 'mac.com'], imap: tls('imap.mail.me.com', 993), smtp: starttls('smtp.mail.me.com'), hint: 'iCloud: App-spezifisches Passwort unter account.apple.com, Anmeldung und Sicherheit.' },
  { name: 'Yahoo', domains: ['yahoo.com', 'yahoo.de'], imap: tls('imap.mail.yahoo.com', 993), smtp: tls('smtp.mail.yahoo.com', 465), hint: 'Yahoo verlangt ein App-Passwort (Kontosicherheit, App-Passwort erzeugen).' },
  { name: 'Posteo', domains: ['posteo.de', 'posteo.net'], imap: tls('posteo.de', 993), smtp: starttls('posteo.de'), hint: 'Posteo: Anmeldung mit Adresse und Passwort.' },
  { name: 'mailbox.org', domains: ['mailbox.org'], imap: tls('imap.mailbox.org', 993), smtp: tls('smtp.mailbox.org', 465), hint: 'mailbox.org: Anmeldung mit Adresse und Passwort.' },
];

/** Microsoft takes no password from mail programs any more, only its own sign-in window. */
const MICROSOFT = /(^|\.)(outlook|hotmail|live|msn)\.[a-z.]+$/;

const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1).toLowerCase();

/** The servers for an address: known ones, or a guess that the person can change. */
export function providerFor(address: string): MailProvider & { known: boolean } {
  const domain = domainOf(address);
  const p = PROVIDERS.find((x) => x.domains.includes(domain));
  if (p) return { ...p, known: true };
  const guess = { name: domain, domains: [domain], imap: tls(`imap.${domain}`, 993), smtp: tls(`smtp.${domain}`, 465), known: false };
  if (MICROSOFT.test(domain)) return { ...guess, name: 'Microsoft', imap: tls('outlook.office365.com', 993), smtp: starttls('smtp-mail.outlook.com'), hint: 'Microsoft lässt hier nur noch die Anmeldung über ein eigenes Fenster zu, ein Passwort wird abgelehnt. So geht es trotzdem: Richte bei Outlook.com eine Weiterleitung an ein anderes Postfach ein und nimm hier das andere.' };
  return { ...guess, hint: 'Diesen Anbieter kennt backsAIde Home nicht. Die Server sind geraten. Auf seiner Hilfeseite stehen sie unter „IMAP“ und „SMTP“.' };
}

const ADDRESS = /^[^\s@<>()",;:\\[\]]{1,64}@[a-z0-9.-]{1,253}$/i;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const CONTROL = /[\u0000-\u001f\u007f]/;

export const hostOk = (h: string): boolean => isIP(h) !== 0 || (h.length <= 253 && h.split('.').every((l) => LABEL.test(l)));
export const lineOk = (s: string, max: number): boolean => s.length <= max && !CONTROL.test(s);
export const passwordOk = (s: string): boolean => s.length > 0 && lineOk(s, 256);

export interface MailAddress {
  name: string;
  address: string;
}

/** One plain address, with a domain name of letters turned into its technical form. Null: not an address. */
export function plainAddress(raw: string): string | null {
  const at = raw.lastIndexOf('@');
  const a = `${raw.slice(0, at)}@${domainToASCII(raw.slice(at + 1))}`;
  return at > 0 && ADDRESS.test(a) && a.length <= 320 && hostOk(domainOf(a)) && domainOf(a).includes('.') ? a : null;
}

/** Reads what stands in a line for recipients: „Anna <anna@x.de>, bert@y.de“. */
export function readAddresses(line: string): MailAddress[] {
  const parts = line.match(/(?:"(?:[^"\\]|\\.)*"|<[^>]*>|[^,;\n"<])+/g) ?? [];
  const out: MailAddress[] = [];
  for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
    const m = /^(.*?)<([^<>]*)>$/s.exec(part);
    const address = plainAddress((m?.[2] ?? part).trim());
    const name = (m?.[1] ?? '').trim().replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1');
    if (address === null || !lineOk(name, 200)) throw new HomeError('invalid_input', `„${part.slice(0, 80)}“ ist keine vollständige E-Mail-Adresse.`);
    if (!out.some((x) => x.address.toLowerCase() === address.toLowerCase())) out.push({ name, address });
  }
  return out;
}

const server = (s: MailServer, what: string): MailServer => {
  const host = s.host.trim().toLowerCase();
  if (!hostOk(host)) throw new HomeError('invalid_input', `${what}: Der Name des Servers stimmt nicht.`);
  if (!Number.isInteger(s.port) || s.port < 1 || s.port > 65535) throw new HomeError('invalid_input', `${what}: Der Port ist eine Zahl von 1 bis 65535.`);
  return { host, port: s.port, security: s.security };
};

/** Checks what the person typed; the error says which field it is. */
export function checkAccount(a: MailAccount): MailAccount {
  const address = plainAddress(a.address.trim());
  if (address === null) throw new HomeError('invalid_input', 'Bitte eine vollständige E-Mail-Adresse eingeben.');
  const label = a.label.trim() || address;
  const user = a.user.trim() || address;
  if (!lineOk(label, 80) || !lineOk(a.sender, 80) || !lineOk(user, 200) || a.signature.length > 4000) throw new HomeError('invalid_input', 'Name, Absender, Benutzername oder Signatur ist zu lang oder enthält unerlaubte Zeichen.');
  return { id: /^[0-9a-f]{16}$/.test(a.id) ? a.id : randomBytes(8).toString('hex'), label, address, sender: a.sender.trim(), user, signature: a.signature.trimEnd(), imap: server(a.imap, 'Posteingang'), smtp: server(a.smtp, 'Postausgang') };
}

/** The mailboxes of the settings file; what is damaged is left out. */
export function readAccounts(raw: unknown): MailAccount[] {
  if (!Array.isArray(raw)) return [];
  const out: MailAccount[] = [];
  for (const e of raw as Partial<MailAccount>[]) {
    try {
      if (typeof e.id !== 'string' || typeof e.address !== 'string' || out.some((x) => x.id === e.id)) continue;
      const of = (s: MailServer | undefined): MailServer => ({ host: String(s?.host), port: Number(s?.port), security: s?.security === 'starttls' ? 'starttls' : 'tls' });
      const c = checkAccount({ id: e.id, label: String(e.label ?? ''), address: e.address, sender: String(e.sender ?? ''), user: String(e.user ?? ''), signature: String(e.signature ?? ''), imap: of(e.imap), smtp: of(e.smtp) });
      if (c.id === e.id) out.push(c);
    } catch {
      continue;
    }
  }
  return out.slice(0, MAIL_ACCOUNT_LIMIT);
}
