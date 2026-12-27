import type { MailAccount, MailAddress, MailMessage, OutFile } from '@backsaide/service';
import { stamp } from './format.js';

/** A mail being written. */
export interface Letter {
  account: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  text: string;
  files: OutFile[];
  inReplyTo: string;
  references: string[];
  draft: { folder: string; uid: number } | null;
  answers: { folder: string; uid: number } | null;
  /** Something is in it that would be lost. */
  changed: boolean;
}

export const blank = (account: string): Letter => ({ account, to: '', cc: '', bcc: '', subject: '', text: '', files: [], inReplyTo: '', references: [], draft: null, answers: null, changed: false });

/** An address as it stands in a line for recipients. */
export function personLine(p: MailAddress): string {
  if (!p.name || p.name.toLowerCase() === p.address.toLowerCase()) return p.address;
  const name = /^[\p{L}\p{N} .'’-]+$/u.test(p.name) ? p.name : `"${p.name.replace(/[<>]/g, '').replace(/(["\\])/g, '\\$1')}"`;
  return `${name} <${p.address}>`;
}
export const peopleLine = (list: readonly MailAddress[]): string => list.map(personLine).join(', ');
export const personName = (p: MailAddress | undefined): string => p?.name || p?.address || 'Unbekannt';

const signed = (a: MailAccount | undefined): string => (a?.signature ? `\n\n-- \n${a.signature}` : '');
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const ANSWER = /^\s*(re|aw|antw)(\[\d+\])?\s*:/i;
const FORWARD = /^\s*(fwd?|wg)\s*:/i;

export function newLetter(a: MailAccount | undefined, given: Partial<Letter> = {}): Letter {
  const l = { ...blank(a?.id ?? ''), ...given };
  return { ...l, text: l.text + signed(a) };
}

/** An answer with the old text below. An answer to an own mail goes to its recipients again. */
export function answer(m: MailMessage, a: MailAccount | undefined, all: boolean): Letter {
  const own = (p: MailAddress): boolean => same(p.address, a?.address ?? '');
  const sender = m.replyTo.length > 0 ? m.replyTo : m.from;
  const mine = m.from.some(own) && m.to.length > 0;
  const to = mine ? m.to : sender;
  const cc = all ? [...(mine ? [] : m.to), ...m.cc].filter((p, i, l) => !own(p) && !to.some((t) => same(t.address, p.address)) && l.findIndex((x) => same(x.address, p.address)) === i) : [];
  const head = `${m.date === null ? 'Es' : `Am ${stamp(m.date)} Uhr`} schrieb ${personName(m.from[0])}:`;
  const quote = m.text.trimEnd().split('\n').map((l) => (l.startsWith('>') ? `>${l}` : `> ${l}`.trimEnd())).join('\n');
  return {
    ...blank(a?.id ?? ''),
    to: peopleLine(to),
    cc: peopleLine(cc),
    subject: ANSWER.test(m.subject) ? m.subject : `Re: ${m.subject}`,
    text: `${signed(a)}\n\n${head}\n${quote}\n`,
    inReplyTo: m.messageId,
    references: m.references,
    answers: { folder: m.folder, uid: m.uid },
  };
}

export function forward(m: MailMessage, a: MailAccount | undefined, files: OutFile[]): Letter {
  const head = ['Von: ' + peopleLine(m.from), ...(m.date === null ? [] : [`Datum: ${stamp(m.date)} Uhr`]), `Betreff: ${m.subject}`, `An: ${peopleLine(m.to)}`, ...(m.cc.length ? [`Kopie: ${peopleLine(m.cc)}`] : [])];
  return { ...blank(a?.id ?? ''), subject: FORWARD.test(m.subject) ? m.subject : `Fwd: ${m.subject}`, text: `${signed(a)}\n\n---------- Weitergeleitete E-Mail ----------\n${head.join('\n')}\n\n${m.text.trimEnd()}\n`, files };
}

/** Goes on with a draft from the mailbox. */
export const fromDraft = (m: MailMessage, account: string, files: OutFile[]): Letter => ({
  ...blank(account), to: peopleLine(m.to), cc: peopleLine(m.cc), bcc: peopleLine(m.bcc), subject: m.subject, text: m.text.trimEnd(), files, inReplyTo: m.inReplyTo, references: m.references, draft: { folder: m.folder, uid: m.uid },
});

/** What an address link of a mail or note asks for. Never files, and never more than the visible fields. */
export function fromMailto(url: string): Partial<Letter> {
  const [, path = '', query = ''] = /^mailto:([^?]*)\??(.*)$/is.exec(url) ?? [];
  const decode = (s: string): string => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  const line = (s: string): string => decode(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 900);
  const out: Partial<Letter> = { to: line(path) };
  for (const part of query.split('&')) {
    const at = part.indexOf('=');
    const [key, value] = [part.slice(0, at).toLowerCase(), part.slice(at + 1)];
    if (key === 'subject') out.subject = line(value);
    else if (key === 'cc') out.cc = line(value);
    else if (key === 'body') out.text = decode(value).replace(/\r\n?/g, '\n').slice(0, 100_000);
  }
  return out;
}

/** Whether the text speaks of an attachment. The quoted part below does not count. */
export const speaksOfFile = (text: string): boolean => /(?<!\p{L})(?:anhang|anhänge|angehängt|anbei|beigefügt|attachments?|attached|pièces? jointes?|ci-joint|en annexe|adjunt[oa]s?)(?!\p{L})/iu.test(text.split(/\n(?:-- \n|(?=(?:Am|Es|On|Le|El)\s|[^\n]*[\d@])[^\n]{0,200}(?:schrieb|wrote|a écrit|escribió)[^\n]{0,120}: *(?=\n|$)|-{5,} )/)[0] ?? '');

/** The lines to offer for the recipient that is being typed; what stands before stays. */
export function suggestions(line: string, seen: readonly MailAddress[]): string[] {
  const at = Math.max(line.lastIndexOf(','), line.lastIndexOf(';')) + 1;
  const typed = line.slice(at).trim().toLowerCase();
  if (typed.length < 2) return [];
  const before = line.slice(0, at) + (at > 0 ? ' ' : '');
  return seen
    .filter((p) => (`${p.name} ${p.address}`.toLowerCase().split(/[\s.@_-]+/).some((w) => w.startsWith(typed)) || p.address.toLowerCase().startsWith(typed)) && p.address.toLowerCase() !== typed)
    .slice(0, 8)
    .map((p) => `${before}${personLine(p)}`);
}
