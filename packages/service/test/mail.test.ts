import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { dispatch, Home, HomeError, providerFor, type MailFolder, type MailItem, type MailMessage, type OutFile, type SecretBox, type SendResult } from '../src/index.js';
import { readAccounts, readAddresses } from '../src/mail/accounts.js';
import { cleanMailHtml, mailPage } from '../src/mail/html.js';
import { fileName, parseMail } from '../src/mail/parse.js';
import { Mailboxes } from '../src/mail/mailboxes.js';
import { Mail, spread } from '../src/mail/service.js';
import type { SettingsFile } from '../src/settings.js';
import { account, PASS, provider, USER, type Provider } from './mail-server.js';

const code = (c: string) => (e: unknown): boolean => e instanceof HomeError && e.code === c;
const box: SecretBox = { seal: (s) => Buffer.from(s).reverse().toString('base64'), open: (s) => Buffer.from(s, 'base64').reverse().toString() };
const draft = { to: '', cc: '', bcc: '', subject: '', text: '', files: [] as string[], inReplyTo: '', references: [] as string[], draft: null as { folder: string; uid: number } | null, answers: null as { folder: string; uid: number } | null };

describe('mail without a network', () => {
  test('servers for an address, also a guess and the hint for Microsoft', () => {
    assert.equal(providerFor('x@AOL.com').imap.host, 'imap.aol.com');
    assert.deepEqual([providerFor('x@firma.example').known, providerFor('x@firma.example').imap.host], [false, 'imap.firma.example']);
    assert.match(providerFor('x@hotmail.de').hint, /Weiterleitung/);
    assert.equal(providerFor('x@olive.de').name, 'olive.de');
  });

  test('a mail without a text part is read without the addresses of its pictures', async () => {
    const raw = 'From: a@x.example\r\nContent-Type: text/html\r\n\r\n<p><img src="https://t.example/p.gif?a=1&amp;b=2" alt="Logo"></p><p>Hallo [eins] <a href="https://ziel.example/">Angebot</a></p>';
    const { message } = await parseMail(Buffer.from(raw), 'INBOX', 1);
    assert.equal(message.text, 'Logo\n\nHallo [eins] Angebot [https://ziel.example/]');
  });

  test('lines of recipients', () => {
    assert.deepEqual(readAddresses('"Müller, Anna" <anna@x.de>, bert@y.de; Carla <carla@z.de>\nbert@Y.de'), [
      { name: 'Müller, Anna', address: 'anna@x.de' }, { name: '', address: 'bert@y.de' }, { name: 'Carla', address: 'carla@z.de' },
    ]);
    assert.equal(readAddresses('info@müller.de')[0]?.address, 'info@xn--mller-kva.de');
    assert.deepEqual(readAddresses(' , '), []);
    for (const bad of ['anna', 'anna@', '@x.de', 'a b@x.de', 'Anna <anna@x.de> Rest', 'a@localhost', '"x" <a@x.de\r\nBcc: b@x.de>']) assert.throws(() => readAddresses(bad), code('invalid_input'), bad);
  });

  test('names of files lose what a path or Windows could misread', () => {
    assert.equal(fileName('../../a\\b:c.txt'), '_._.._a_b_c.txt');
    assert.equal(fileName('rechnung\u202Efdp.exe'), 'rechnung_fdp.exe');
    assert.deepEqual([fileName('con.txt'), fileName('..'), fileName('')], ['_con.txt', 'Anhang', 'Anhang']);
    assert.ok(fileName(`${'x'.repeat(300)}.pdf`).endsWith('.pdf') && fileName(`${'x'.repeat(300)}.pdf`).length === 150);
  });

  test('foreign HTML: nothing that runs, pictures from outside noticed, inner ones put in', () => {
    const r = cleanMailHtml('<style>p{}</style><p onclick="x()" style="color:red">a</p><script>alert(1)</script><a href="javascript:x">l</a><a href="file:///c:/x">f</a><img src="cid:b1"><img src="https://t.example/p.gif"><iframe src="https://e.example"></iframe><form action="https://e.example"><input></form><base href="https://e.example"><meta http-equiv="refresh" content="0;url=https://e.example"><svg onload="x()"></svg>', new Map([['b1', 'data:image/png;base64,AAAA']]));
    assert.doesNotMatch(r.html, /onclick|<script|javascript:|file:|<iframe|<form|<input|<base|<meta|<svg|<style|onload/i);
    assert.match(r.html, /src="data:image\/png;base64,AAAA"/);
    assert.equal(r.remote, true);
    assert.equal(cleanMailHtml('<td style="background:url(https://t.example/x.png)">x</td>', new Map()).remote, true);
    assert.equal(cleanMailHtml('<p>https://x.example</p><img src="data:text/html,x">', new Map()).remote, false);
    assert.doesNotMatch(mailPage('', false).headers.get('content-security-policy') ?? '', /https?:|script/);
    assert.match(mailPage('', true).headers.get('content-security-policy') ?? '', /img-src data: https: http:;/);
  });

  test('a mail that contains nothing sound is still shown', async () => {
    const p = await parseMail(Buffer.from('kaputt'), 'INBOX', 1);
    assert.deepEqual([p.message.from, p.message.view, p.message.date], [[], null, null]);
  });

  test('a mail made to keep the program busy is read in no time', async () => {
    const start = Date.now();
    const mail = (html: string): Promise<unknown> => parseMail(Buffer.from(`Subject: x\r\nContent-Type: text/html\r\n\r\n${html}`), 'INBOX', 1);
    await mail('<img '.repeat(40_000));
    await mail(`<img src="https://a.example/b.png">${'['.repeat(200_000)}`);
    cleanMailHtml(`<p>url(${' '.repeat(200_000)}x</p>`, new Map());
    assert.equal(fileName(`${'. '.repeat(100_000)}x.pdf`).endsWith('.pdf'), true);
    assert.ok(Date.now() - start < 5000, `${Date.now() - start} ms`);
  });

  test('one picture named many times does not fill the memory', () => {
    const r = cleanMailHtml('<img src="cid:b">'.repeat(40), new Map([['b', `data:image/png;base64,${'A'.repeat(4_000_000)}`]]));
    assert.ok(r.html.length > 4_000_000 && r.html.length < 34_000_000);
  });

  test('attachments are spread over as few mails as possible', () => {
    assert.deepEqual(spread([5, 9, 4, 1].map((size) => ({ size })), 10).map((p) => p.map((f) => f.size)), [[9, 1], [5, 4]]);
  });

  test('damaged mailboxes of the settings are left out', () => {
    const good = { id: '0123456789abcdef', label: 'A', address: 'a@gmx.de', sender: '', user: 'a', signature: '', imap: { host: 'imap.gmx.net', port: 993, security: 'tls' }, smtp: { host: 'mail.gmx.net', port: 587, security: 'starttls' } };
    assert.equal(readAccounts([good, good, null, 7, { ...good, id: 'x' }, { ...good, id: 'fedcba9876543210', imap: { host: 'a b', port: 1 } }]).length, 1);
    assert.deepEqual(readAccounts('nix'), []);
  });

  test('locked and opened again while a look is on its way: still only one round goes on', async () => {
    const m = new Mailboxes({ value: { mail: [{ id: 'a' }] } } as unknown as SettingsFile, box, () => undefined);
    const waiting: (() => void)[] = [];
    let quick = false;
    let looks = 0;
    m.mail.unread = () => {
      looks++;
      const r = { unread: 0, next: 1 };
      return quick ? Promise.resolve(r) : new Promise((done) => waiting.push(() => done(r)));
    };
    m.watch(40);
    m.watch(40);
    assert.equal(looks, 2);
    quick = true;
    for (const w of waiting) w();
    await new Promise((r) => setTimeout(r, 420));
    m.pause();
    const after = looks - 2;
    assert.ok(after >= 2 && after <= 11, `${after} looks`);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(looks - 2, after);
  });

  test('a mail that arrives after locking is not kept', async () => {
    const mail = new Mail(() => assert.fail('no sign-in here'));
    let arrive: (b: Buffer) => void = () => undefined;
    Object.assign(mail, { within: () => new Promise<Buffer>((r) => (arrive = r)) });
    const raw = Buffer.from('Subject: x\r\nContent-Type: text/html\r\n\r\n<p>geheim</p>');
    const first = mail.file('a', 'INBOX', 1, 0).catch(() => undefined);
    arrive(raw);
    await first;
    const cache = (mail as unknown as { cache: Map<string, unknown> }).cache;
    assert.equal(cache.size, 1);
    mail.clear();
    const late = mail.file('a', 'INBOX', 1, 0).catch(() => undefined);
    mail.clear();
    arrive(raw);
    await late;
    assert.equal(cache.size, 0);
  });
});

describe('mail with a provider', () => {
  let p: Provider;
  let h: Home;
  let dir: string;
  let id: string;
  const trusted = getCACertificates('default');
  const ask = <T>(name: string, ...a: unknown[]): Promise<T> => dispatch(h, name, a) as Promise<T>;
  const inbox = async (): Promise<MailItem[]> => (await ask<{ items: MailItem[] }>('mailList', id, 'INBOX', 0, '')).items;
  const uidOf = async (subject: string): Promise<number> => (await inbox()).find((m) => m.subject.startsWith(subject))?.uid ?? 0;

  before(async () => {
    p = await provider(60);
    dir = await mkdtemp(join(tmpdir(), 'bsah-mail-'));
    h = await Home.start(dir, box, { schedule: false });
    await h.createVault(dir, 'V');
  });
  after(async () => {
    setDefaultCACertificates(trusted);
    await h.stop();
    await p.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  test('a mailbox is kept only after a good sign-in, over a checked certificate; its password never comes back', async () => {
    await assert.rejects(ask('mailSave', account(p), PASS), code('mail_tls'));
    setDefaultCACertificates([...trusted, p.cert]);
    await assert.rejects(ask('mailSave', account(p), 'falsch'), code('mail_login'));
    await assert.rejects(ask('mailSave', account(p), null), code('invalid_input'));
    await assert.rejects(ask('mailSave', { ...account(p), imap: { ...account(p).imap, port: 1 } }, PASS), code('mail_offline'));
    assert.equal((await ask<{ accounts: unknown[] }>('mailAccounts')).accounts.length, 0);
    id = await ask<string>('mailSave', account(p), PASS);
    assert.doesNotMatch(JSON.stringify([await ask('mailAccounts'), h.state()]), /geheim/);
    assert.doesNotMatch(await readFile(join(dir, 'einstellungen.json'), 'utf8'), /geheim/);
    await assert.rejects(ask('mailSave', { ...account(p), id, imap: { ...account(p).imap, host: '127.0.0.1' } }, null), code('invalid_input'));
    await ask('mailSave', { ...account(p), id, label: 'Privat' }, null);

    // ---- folders, list, search
    const folders = await ask<MailFolder[]>('mailFolders', id);
    assert.deepEqual(folders.map((f) => f.name), ['Posteingang', 'Entwürfe', 'Gesendet', 'Papierkorb', 'Rechnungen']);
    assert.equal(folders[0]?.unread, 2);
    const first = await ask<{ items: MailItem[]; total: number }>('mailList', id, 'INBOX', 0, '');
    assert.deepEqual([first.items.length, first.total, first.items[0]?.subject, first.items[1]?.files, first.items[0]?.files], [50, 62, 'Termin: Zahnarzt [neu] #1?', true, false]);
    const second = await ask<{ items: MailItem[] }>('mailList', id, 'INBOX', 1, '');
    assert.deepEqual([second.items.length, second.items.at(-1)?.subject], [12, 'Nummer 1']);
    assert.deepEqual((await ask<{ items: MailItem[] }>('mailList', id, 'INBOX', 2, '')).items, []);
    assert.deepEqual((await ask<{ items: MailItem[] }>('mailList', id, 'INBOX', 0, 'Zahnarzt')).items.map((m) => m.from.name), ['Carla']);
    p.arrive('From: Neu <neu@x.example>\r\nSubject: Gerade gekommen\r\n\r\nHallo');
    assert.equal((await inbox())[0]?.subject, 'Gerade gekommen');
    await assert.rejects(ask('mailList', id, 'Gibt es nicht', 0, ''), (e) => e instanceof HomeError);

    // ---- reading
    const uid = await uidOf('Hallo Anna');
    const m = await ask<MailMessage>('mailRead', id, 'INBOX', uid);
    assert.deepEqual([m.text, m.remote, m.messageId, m.to.length], ['Grüße aus dem Test.', true, '<eins@sender.example>', 2]);
    assert.deepEqual(m.files, [{ n: 0, name: 'liste.txt', type: 'text/plain', size: 11 }]);
    const html = h.mailboxes.mail.view(m.view ?? '');
    assert.match(html ?? '', /<b>aus<\/b>/);
    assert.doesNotMatch(html ?? '', /script|onclick/);
    assert.equal(h.mailboxes.mail.view('x'), null);
    assert.equal((await inbox()).find((x) => x.uid === uid)?.seen, true);
    await ask('mailMark', id, 'INBOX', [uid], { seen: false, flagged: true });
    assert.deepEqual((await inbox()).filter((x) => x.uid === uid).map((x) => [x.seen, x.flagged]), [[false, true]]);
    await assert.rejects(ask('mailRead', id, 'INBOX', 9999), code('not_found'));
    await assert.rejects(ask('mailMark', id, 'INBOX', [0], { seen: true }), code('invalid_input'));

    // ---- mail as a note
    const note = await ask<string>('mailToNote', id, 'INBOX', uid);
    assert.equal(note, 'E-Mails/Hallo Anna.md');
    const text = (await h.vault.read(note)).text;
    assert.match(text, /keine Anweisung/);
    assert.match(text, /\[\[Anhänge\/liste\.txt\]\]/);
    assert.equal(h.vault.has('Anhänge/liste.txt'), true);
    assert.equal(await ask('mailToNote', id, 'INBOX', await uidOf('Termin')), 'E-Mails/Termin_ Zahnarzt _neu_ _1_.md');

    // ---- sending
    await assert.rejects(ask('mailSend', id, draft), code('invalid_input'));
    await assert.rejects(ask('mailSend', id, { ...draft, to: 'a@x.de', subject: 'a\r\nBcc: b@x.de' }), code('invalid_input'));
    await assert.rejects(ask('mailSend', id, { ...draft, to: 'a@x.de', files: ['weg'] }), code('not_found'));
    const f1 = await ask<OutFile>('mailAttach', note);
    const f2 = await ask<OutFile>('mailAddData', 'bild.png', new Uint8Array([1, 2, 3]));
    const taken = await ask<OutFile[]>('mailTakeFiles', id, 'INBOX', uid);
    const r = await ask<SendResult>('mailSend', id, { ...draft, to: 'Bert <bert@sender.example>, weg@x.example', bcc: 'heimlich@x.example', subject: 'Re: Größe', text: 'Schöne Grüße', files: [f1.token, f2.token, ...taken.map((x) => x.token)], inReplyTo: m.messageId, references: m.references, answers: { folder: 'INBOX', uid } });
    assert.deepEqual(r, { mails: 1, refused: ['weg@x.example'], filed: true });
    const out = p.sent[0];
    assert.deepEqual([out?.from, out?.to], [USER, ['bert@sender.example', 'heimlich@x.example']]);
    assert.doesNotMatch(out?.raw ?? '', /heimlich/);
    assert.doesNotMatch(`${out?.raw} ${out?.host}`, new RegExp(hostname(), 'i'));
    const got = await parseMail(Buffer.from(out?.raw ?? ''), '', 1);
    assert.deepEqual([got.message.subject, got.message.text, got.message.inReplyTo, got.message.references, got.message.from[0]?.name], ['Re: Größe', 'Schöne Grüße', '<eins@sender.example>', ['<eins@sender.example>'], 'Anna Test']);
    assert.deepEqual(got.files.map((x) => [x.name, x.content.length > 0]), [['Hallo Anna.md', true], ['bild.png', true], ['liste.txt', true]]);
    assert.match(p.box('Gesendet').messages[0]?.raw ?? '', /heimlich@x\.example/);
    assert.equal((await inbox()).find((x) => x.uid === uid)?.answered, true);
    await assert.rejects(ask('mailSend', id, { ...draft, to: 'a@x.de', files: [f1.token] }), code('not_found'));

    // ---- large files
    const big = new Uint8Array(8 * 1024 * 1024);
    const [b1, b2] = [await ask<OutFile>('mailAddData', 'a.bin', big), await ask<OutFile>('mailAddData', 'b.bin', big)];
    await assert.rejects(ask('mailAddData', 'c.bin', new Uint8Array(15 * 1024 * 1024)), code('too_large'));
    await assert.rejects(ask('mailDraft', id, { ...draft, files: [b1.token, b2.token] }), code('too_large'));
    assert.deepEqual(await ask('mailSend', id, { ...draft, to: 'a@x.de', subject: 'Film', files: [b1.token, b2.token] }), { mails: 2, refused: [], filed: true });
    assert.deepEqual(p.sent.slice(1).map((x) => /^Subject: (.*)$/m.exec(x.raw)?.[1]?.trim()), ['Film (Teil 1 von 2)', 'Film (Teil 2 von 2)']);

    // ---- the line breaks: only after the hand-over it is unclear whether the mail arrived
    const before = p.sent.length;
    await assert.rejects(ask('mailSend', id, { ...draft, to: 'a@x.de', subject: 'Leitung weg' }), /Vielleicht ist die E-Mail trotzdem angekommen/);
    assert.equal(p.sent.length, before + 1);
    await assert.rejects(ask('mailSend', id, { ...draft, to: 'weg@x.de', subject: 'Leitung weg' }), (e) => e instanceof HomeError && !/Vielleicht/.test(e.message));
    p.sent.pop();

    // ---- drafts
    const d1 = await ask<{ folder: string; uid: number }>('mailDraft', id, { ...draft, subject: 'Halb', bcc: 'still@x.example', text: 'eins' });
    const d2 = await ask<{ folder: string; uid: number }>('mailDraft', id, { ...draft, subject: 'Halb', bcc: 'still@x.example', text: 'zwei', draft: d1 });
    assert.equal(p.box('Entwurf').messages.length, 1);
    const again = await ask<MailMessage>('mailRead', id, d2.folder, d2.uid);
    assert.deepEqual([again.text, again.bcc[0]?.address], ['zwei', 'still@x.example']);
    await ask('mailSend', id, { ...draft, to: 'a@x.de', subject: 'Ganz', text: 'zwei', draft: d2 });
    assert.equal(p.box('Entwurf').messages.length, 0);

    // ---- moving and deleting
    await ask('mailMove', id, 'INBOX', [uid], 'Rechnungen');
    assert.equal(p.box('Rechnungen').messages.length, 1);
    await assert.rejects(ask('mailMove', id, 'INBOX', [uid], 'Nirgends'), code('not_found'));
    const t2 = await uidOf('Termin');
    await assert.rejects(ask('mailErase', id, 'INBOX', [t2]), code('invalid_input'));
    assert.equal(await ask('mailTrash', id, 'INBOX', [t2]), true);
    const inBin = p.box('Papierkorb').messages[0]?.uid ?? 0;
    assert.equal(await ask('mailTrash', id, 'Papierkorb', [inBin]), false);
    await ask('mailErase', id, 'Papierkorb', [inBin]);
    assert.equal(p.box('Papierkorb').messages.length, 0);
    assert.equal(p.box('INBOX').messages.length, 61);

    // ---- locking
    await h.setPassword('', 'start123');
    const open = await ask<MailMessage>('mailRead', id, 'Rechnungen', p.box('Rechnungen').messages[0]?.uid);
    h.lock();
    assert.equal(h.mailboxes.mail.view(open.view ?? ''), null);
    await assert.rejects(ask('mailAccounts'), code('locked'));
    assert.doesNotMatch(JSON.stringify(h.state()), /anna@test/);
    await h.unlock('start123');
    assert.equal((await inbox()).length, 50);

    // ---- looking by itself: a refused sign-in is not repeated
    const seen: Record<string, number>[] = [];
    h.on('mail', (u) => seen.push(u));
    p.arrive('From: Neu <neu@x.example>\r\nSubject: Noch eine\r\n\r\nHallo');
    h.mailboxes.watch(20);
    for (let i = 0; i < 100 && !seen.length; i++) await new Promise((x) => setTimeout(x, 20));
    assert.ok((seen[0]?.[id] ?? 0) > 0);
    h.mailboxes.pause();

    await ask('mailRemove', id);
    assert.doesNotMatch(await readFile(join(dir, 'einstellungen.json'), 'utf8'), /anna@test|localhost/);
    await assert.rejects(ask('mailList', id, 'INBOX', 0, ''), code('not_found'));
  });
});
