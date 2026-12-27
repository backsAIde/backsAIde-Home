import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { Home } from '../src/index.js';
import { account, PASS, provider } from './mail-server.js';
import { temp } from './util.js';

test('an agent reads only a mailbox that was switched on, and never sends without the click', async (t) => {
  let h: Home | null = null;
  const p = await provider();
  t.after(async () => (await h?.stop(), p.close()));
  setDefaultCACertificates([...getCACertificates('default'), p.cert]);
  const dir = await temp(t);
  await mkdir(join(dir, 'Notizen'));
  h = await Home.start(join(dir, 'daten'), { seal: (s) => s, open: (s) => s }, { schedule: false });
  await h.openVault(join(dir, 'Notizen'));
  const box = await h.mailboxes.save(account(p), PASS);
  const port = 29100 + (process.pid % 800);
  await h.agents.setPort(port);
  const key = /Bearer (\S+?)"/.exec((await h.agents.addOther('Probe')).copy ?? '')?.[1] ?? '';
  const id = (await h.agents.state()).access.at(-1)?.id ?? '';
  const rpc = async (method: string, params: object): Promise<any> => {
    const r = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    const text = await r.text();
    return JSON.parse(text.split('\n').find((l) => l.startsWith('data:'))?.slice(5) ?? text).result;
  };
  const call = async (name: string, args: object = {}): Promise<string> => (await rpc('tools/call', { name, arguments: args })).content[0].text;
  const letter = { to: ['bert@sender.example'], subject: 'Gruß', text: 'Hallo Bert' };

  assert.ok(!(await rpc('tools/list', {})).tools.some((x: { name: string }) => x.name.startsWith('mail_')));
  // The widest rights there are.
  await h.agents.setAccess(id, { mail: [box], write: 'frei' });
  assert.match(await call('mail_liste'), /Zahnarzt/);
  const wait = call('mail_senden', letter);
  for (let i = 0; i < 100 && h.agents.approvals.list().length === 0; i++) await new Promise((r) => setTimeout(r, 20));
  const [a] = h.agents.approvals.list();
  assert.equal(p.sent.length, 0, 'nothing left the computer');
  assert.deepEqual([a?.title, a?.facts?.find(([k]) => k === 'An')?.[1], a?.text], ['E-Mail senden', 'bert@sender.example', 'Hallo Bert']);
  await h.agents.approvals.decide(a?.id ?? '', true);
  assert.equal(await wait, 'Gesendet.');
  assert.deepEqual(p.sent.map((s) => s.to), [['bert@sender.example']]);

  // The mailbox taken back while a second one waits.
  const late = call('mail_senden', letter);
  for (let i = 0; i < 100 && h.agents.approvals.list().length === 0; i++) await new Promise((r) => setTimeout(r, 20));
  await h.agents.setAccess(id, { mail: [] });
  await late;
  assert.equal(p.sent.length, 1);
});
