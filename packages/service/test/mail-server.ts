import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';

/** A mail provider of our own on this computer: IMAP and SMTP, both encrypted. */

interface Hoodiecrow {
  listen(port: number, host: string, cb: () => void): void;
  close(cb?: () => void): void;
  server: { address(): AddressInfo };
  getCredentials(): { key: Buffer; cert: Buffer };
  connections: Set<unknown>;
  folderCache: Record<string, { uidvalidity: number; messages: { raw: string; flags: string[]; uid: number }[] }>;
}
const hoodiecrow = createRequire(import.meta.url)('hoodiecrow-imap') as (o: Record<string, unknown>) => Hoodiecrow;

export const USER = 'anna@test.example';
export const PASS = 'richtig-geheim';
const lines = (...l: string[]): string => l.join('\r\n');
const bin = (s: string): string => Buffer.from(s, 'utf8').toString('binary');

export const MAIL1 = lines(
  'From: Bert <bert@sender.example>', 'To: Anna <anna@test.example>, Dora <dora@test.example>', 'Subject: Hallo Anna', 'Date: Mon, 23 Nov 2026 10:00:00 +0100', 'Message-ID: <eins@sender.example>', 'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="X"', '', '--X', 'Content-Type: multipart/alternative; boundary="Y"', '', '--Y', 'Content-Type: text/plain; charset=utf-8', '', 'Grüße aus dem Test.', '--Y', 'Content-Type: text/html; charset=utf-8', '',
  '<p onclick="steal()">Grüße <b>aus</b> dem Test.</p><script>alert(1)</script><img src="https://tracker.example/pixel.gif"><a href="javascript:alert(2)">x</a><a href="https://ziel.example/">weiter</a>', '--Y--',
  '--X', 'Content-Type: text/plain; name="liste.txt"', 'Content-Disposition: attachment; filename="liste.txt"', '', 'Milch, Brot', '--X--', '',
);
export const MAIL2 = lines('From: Carla <carla@sender.example>', 'To: anna@test.example', 'Subject: Termin: Zahnarzt [neu] #1?', 'Date: Tue, 24 Nov 2026 09:00:00 +0100', 'Message-ID: <zwei@sender.example>', '', 'Morgen um neun?', '');

export interface Provider {
  cert: string;
  imapPort: number;
  smtpPort: number;
  sent: { from: string; to: string[]; raw: string; host: string }[];
  box: (path: string) => Hoodiecrow['folderCache'][string];
  arrive: (raw: string) => void;
  close: () => Promise<void>;
}

export async function provider(extra = 0): Promise<Provider> {
  const many = Array.from({ length: extra }, (_, i) => ({ raw: lines(`From: Liste <liste@sender.example>`, `Subject: Nummer ${i + 1}`, 'Date: Sun, 22 Nov 2026 09:00:00 +0100', '', `Text ${i + 1}`), flags: ['\\Seen'] }));
  const imap = hoodiecrow({
    secureConnection: true,
    plugins: ['SPECIAL-USE', 'MOVE', 'UIDPLUS', 'ID', 'ENABLE'],
    users: { [USER]: { password: PASS } },
    storage: {
      INBOX: { messages: [...many, { raw: bin(MAIL1) }, { raw: bin(MAIL2) }] },
      '': { separator: '/', folders: { Gesendet: { 'special-use': '\\Sent' }, Entwurf: { 'special-use': '\\Drafts' }, Papierkorb: { 'special-use': '\\Trash' }, Rechnungen: {} } },
    },
  });
  await new Promise<void>((r) => imap.listen(0, '127.0.0.1', r));
  const cred = imap.getCredentials();
  const sent: Provider['sent'] = [];
  const smtp = new SMTPServer({
    secure: true,
    key: cred.key,
    cert: cred.cert,
    logger: false,
    onAuth(auth, _s, done) {
      if (auth.username === USER && auth.password === PASS) done(null, { user: USER });
      else done(Object.assign(new Error('Invalid username or password'), { responseCode: 535 }));
    },
    onRcptTo(a, _s, done) {
      done(a.address.startsWith('weg@') ? Object.assign(new Error('unbekannt'), { responseCode: 550 }) : null);
    },
    onData(stream, session, done) {
      const chunks: Buffer[] = [];
      stream.on('data', (c: Buffer) => chunks.push(c));
      stream.on('end', () => {
        sent.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '', to: session.envelope.rcptTo.map((x) => x.address), raw: Buffer.concat(chunks).toString('utf8'), host: session.hostNameAppearsAs });
        // Taken, but the line breaks before the answer.
        if (/^Subject: Leitung weg/m.test(sent.at(-1)?.raw ?? '')) {
          for (const c of (smtp as unknown as { connections: Set<{ _socket: { destroy(): void } }> }).connections) c._socket.destroy();
          return;
        }
        done();
      });
    },
  });
  smtp.on('error', () => undefined);
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
  return {
    cert: cred.cert.toString(),
    imapPort: imap.server.address().port,
    smtpPort: (smtp.server.address() as AddressInfo).port,
    sent,
    box: (path) => {
      const b = imap.folderCache[path];
      if (!b) throw new Error(`no folder ${path}`);
      return b;
    },
    arrive: (raw) => (imap as unknown as { appendMessage(box: unknown, flags: string[], date: string, raw: string): void }).appendMessage(imap.folderCache.INBOX, [], '25-Nov-2026 09:00:00 +0100', raw),
    close: async () => {
      await new Promise<void>((r) => smtp.close(() => r()));
      await new Promise<void>((r) => {
        imap.close(() => r());
        setTimeout(r, 1000).unref();
      });
    },
  };
}

export const account = (p: Provider): { id: string; label: string; address: string; sender: string; user: string; signature: string; imap: { host: string; port: number; security: 'tls' }; smtp: { host: string; port: number; security: 'tls' } } => ({
  id: '', label: 'Test', address: USER, sender: 'Anna Test', user: '', signature: '', imap: { host: 'localhost', port: p.imapPort, security: 'tls' }, smtp: { host: 'localhost', port: p.smtpPort, security: 'tls' },
});
