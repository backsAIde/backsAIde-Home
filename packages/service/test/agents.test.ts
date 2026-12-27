import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { request } from 'node:http';
import { mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Home, type AgentOptions, type Pty, type PtyWish } from '../src/index.js';
import { readAgents } from '../src/agents/access.js';
import { Approvals } from '../src/agents/approvals.js';
import { UseReader } from '../src/agents/claude-files.js';
import { readHistory } from '../src/agents/jobs.js';
import { NewsReader } from '../src/agents/news.js';
import { findCommand, startOf, withoutBlock } from '../src/agents/programs.js';
import { put, sums, temp } from './util.js';

const box = { seal: (s: string) => Buffer.from(s).toString('base64'), open: (s: string) => Buffer.from(s, 'base64').toString() };
let port = 28100 + (process.pid % 900);

const store = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps');
test('winget counts as there, although Windows lets nobody look into its link', { skip: process.platform !== 'win32' || !existsSync(store) || !readdirSync(store).includes('winget.exe') }, async () => {
  const m = { platform: process.platform, home: '', env: process.env };
  assert.equal(await findCommand('winget', [store], m), join(store, 'winget.exe'));
  assert.equal(await findCommand('gibt-es-nicht', [store], m), null);
});

class FakePty implements Pty {
  static last: FakePty;
  data: (d: string) => void = () => undefined;
  exit: (c: number) => void = () => undefined;
  written = '';
  killed = false;
  constructor(readonly wish: PtyWish) {
    FakePty.last = this;
  }
  onData(fn: (d: string) => void): void { this.data = fn; }
  onExit(fn: (c: number) => void): void { this.exit = fn; }
  /** What is written comes up on the screen, as in a field for typing. */
  echo = false;
  write(d: string): void {
    this.written += d;
    if (this.echo) this.data(d);
  }
  resize(): void {}
  kill(): void { this.killed = true; }
}

async function start(t: TestContext, files: Record<string, string> = {}, more: AgentOptions = {}): Promise<{ h: Home; dir: string; root: string; user: string }> {
  // Ended before its folder goes away.
  let h: Home | null = null;
  t.after(() => h?.stop());
  const dir = await temp(t);
  const root = join(dir, 'Notizen');
  const user = join(dir, 'user');
  const bin = join(user, '.local', 'bin');
  await mkdir(root);
  await put(bin, { 'claude.exe': '', claude: '' });
  await put(root, { 'Garten/Beet.md': 'Tomaten #garten\n- [ ] gießen\n[[Geheim]]\n', 'Geheim.md': 'Kontostand #geld [[Beet]]\n', ...files });
  h = await Home.start(join(dir, 'daten'), box, { schedule: false, agents: { spawn: (w) => new FakePty(w), machine: { platform: process.platform, home: user, env: { PATH: bin, SystemRoot: 'C:\\Windows', ELECTRON_X: '1', KEEP: 'me' } }, ...more } });
  await h.openVault(root);
  await h.agents.setPort(++port);
  return { h, dir, root, user };
}

/** The key of a new program, as it would lie in the clipboard. */
async function key(h: Home): Promise<string> {
  const text = (await h.agents.addOther('Probe')).copy ?? '';
  return /Bearer (\S+?)"/.exec(text)?.[1] ?? assert.fail('no key');
}
const last = async (h: Home): Promise<string> => (await h.agents.state()).access.at(-1)?.id ?? '';

async function rpc(k: string, method: string, params: object, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const r = await fetch(`http://127.0.0.1:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${k}`, ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const text = await r.text();
  const line = text.split('\n').find((l) => l.startsWith('data:'));
  return { status: r.status, body: line ? JSON.parse(line.slice(5)) : text.startsWith('{') ? JSON.parse(text) : text };
}
async function call(k: string, name: string, args: object = {}): Promise<{ text: string; bad: boolean }> {
  const r = await rpc(k, 'tools/call', { name, arguments: args });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.result, JSON.stringify(r.body));
  return { text: r.body.result.content[0].text ?? '', bad: r.body.result.isError === true };
}
const raw = (headers: Record<string, string>, path = '/mcp'): Promise<number> =>
  new Promise((ok, bad) => {
    const q = request({ host: '127.0.0.1', port, path, method: 'POST', headers }, (r) => (r.resume(), ok(r.statusCode ?? 0)));
    q.on('error', bad);
    q.end('{}');
  });
const until = async (fn: () => boolean | Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail('did not happen');
};

test('closed from the start, and only for this computer, without browsers and with a key', async (t) => {
  const { h } = await start(t);
  await assert.rejects(raw({}), 'nobody listens before the person lets somebody in');
  const k = await key(h);
  assert.equal(await raw({ host: 'evil.example', authorization: `Bearer ${k}` }), 403, 'another name for this computer');
  assert.equal(await raw({ origin: 'http://localhost', authorization: `Bearer ${k}` }), 403, 'a page in a browser');
  assert.equal(await raw({ 'sec-fetch-site': 'none', authorization: `Bearer ${k}` }), 403);
  assert.equal(await raw({}), 401);
  assert.equal(await raw({ authorization: 'Bearer bsh_wrong_wrong_wrong' }), 401);
  assert.equal(await raw({}, '/stand/aaaaaaaaaaaaaaaaaaaaaaaa'), 404);
  assert.equal(await raw({}, '/x'), 404);
  const r = await rpc(k, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'x', version: '1' } });
  assert.equal(r.body.result.serverInfo.name, 'backsaide-home');
  await h.agents.disconnect(await last(h));
  assert.equal((await rpc(k, 'tools/list', {})).status, 401, 'taken back at once');
  await h.agents.setOn(false);
  await assert.rejects(raw({}));
});

test('the key is kept only as a check sum and the page never gets it', async (t) => {
  const { h, dir } = await start(t);
  const k = await key(h);
  await h.agents.setApiKey('claude', 'sk-ant-0123456789abcdef');
  const file = await readFile(join(dir, 'daten', 'einstellungen.json'), 'utf8');
  assert.ok(!file.includes(k) && !file.includes('sk-ant'));
  const seen = JSON.stringify([await h.agents.state(), h.state(), await h.agents.programs()]);
  assert.ok(!seen.includes(k) && !seen.includes('sk-ant') && !/"hash"/.test(seen));
});

test('an agent reads, searches and stays in its folders', async (t) => {
  const { h } = await start(t);
  const k = await key(h);
  assert.match((await call(k, 'search_notes', { query: 'Kontostand' })).text, /Geheim\.md/);
  await h.agents.setAccess(await last(h), { folders: ['Garten'] });
  assert.equal((await call(k, 'list_notes')).text.includes('Geheim'), false);
  assert.equal((await call(k, 'search_notes', { query: 'Kontostand' })).text, 'Nichts gefunden.');
  assert.equal((await call(k, 'query', { query: 'tag:#geld' })).text, 'Nichts gefunden.');
  assert.equal((await call(k, 'tags')).text, '#garten (1)');
  assert.match((await call(k, 'tasks')).text, /Garten\/Beet\.md:2 - \[ \] gießen/);
  assert.equal((await call(k, 'backlinks', { path: 'Garten/Beet.md' })).text, 'Keine Verweise hierher.');
  assert.match((await call(k, 'outgoing_links', { path: 'Garten/Beet.md' })).text, /Geheim -> nicht gefunden/);
  for (const path of ['Geheim', 'geheim.md', 'Garten/../Geheim.md', 'Nichts.md']) assert.ok((await call(k, 'read_note', { path })).bad, path);
  assert.ok((await call(k, 'append_note', { path: 'Geheim.md', text: 'x' })).bad);
  assert.ok((await call(k, 'write_note', { path: 'Gartenhaus.md', content: 'x' })).bad, 'a name that only begins the same');
});

test('writing waits for the click, and reading only stays reading', async (t) => {
  const { h, root } = await start(t);
  const k = await key(h);
  const before = await sums(root);
  const wait = call(k, 'append_note', { path: 'Garten/Beet.md', text: 'Möhren' });
  await until(() => h.agents.approvals.list().length === 1);
  const [a] = h.agents.approvals.list();
  assert.equal(a?.note?.after, 'Tomaten #garten\n- [ ] gießen\n[[Geheim]]\nMöhren');
  assert.deepEqual(await sums(root), before, 'nothing written yet');
  // Somebody goes on writing while it waits: both stay.
  const n = await h.vault.read('Garten/Beet.md');
  await h.vault.write(n.path, `${n.text}Gurken\n`, n.hash);
  await h.agents.approvals.decide(a?.id ?? '', true);
  assert.equal((await wait).text, 'Gespeichert: Garten/Beet.md');
  assert.equal(await readFile(join(root, 'Garten/Beet.md'), 'utf8'), 'Tomaten #garten\n- [ ] gießen\n[[Geheim]]\nGurken\nMöhren');
  assert.ok((await h.history('Garten/Beet.md')).length > 0, 'the state before is in the history');
  await assert.rejects(h.agents.approvals.decide(a?.id ?? '', true), 'only once');

  const no = call(k, 'write_note', { path: 'Neu.md', content: 'x' });
  await until(() => h.agents.approvals.list().length === 1);
  await h.agents.approvals.decide(h.agents.approvals.list()[0]?.id ?? '', false);
  assert.ok((await no).bad);
  assert.equal(h.vault.has('Neu.md'), false);

  // Rights taken back while it waits: the click comes too late.
  const late = call(k, 'write_note', { path: 'Neu.md', content: 'x' });
  await until(() => h.agents.approvals.list().length === 1);
  await h.agents.setAccess(await last(h), { write: 'nie' });
  assert.ok((await late).bad);
  assert.equal(h.agents.approvals.list().length, 0);
  assert.equal(h.vault.has('Neu.md'), false);
  assert.ok((await call(k, 'write_note', { path: 'Neu.md', content: 'x' })).bad);
  await h.agents.setAccess(await last(h), { write: 'frei' });
  assert.equal((await call(k, 'write_note', { path: 'Neu', content: 'x' })).text, 'Gespeichert: Neu.md');
  assert.ok((await call(k, 'write_note', { path: 'Neu.md', content: 'y' })).bad, 'never replaced by accident');
  assert.equal((await call(k, 'write_note', { path: 'Neu.md', content: 'y', overwrite: true })).bad, false);
});

test('an answer that takes too long is fetched later, only by the one who asked', async () => {
  const a = new Approvals(() => undefined, 30);
  const text = await a.ask('eins', { agent: 'A', title: 'T' }, async () => 'fertig');
  const id = /Freigabe ([0-9a-f]+)/.exec(text)?.[1] ?? '';
  await assert.rejects(a.wait(id, 'zwei'));
  await a.decide(id, true);
  assert.equal(await a.wait(id, 'eins'), 'fertig');
});

test('what is being carried out ends before other notes open', async () => {
  const a = new Approvals(() => undefined, 1000);
  let finish: () => void = () => undefined;
  const wait = a.ask('eins', { agent: 'A', title: 'T' }, () => new Promise((r) => (finish = () => r('fertig'))));
  const waits = a.ask('eins', { agent: 'A', title: 'Zweite' }, async () => assert.fail('must not run'));
  const [first, second] = a.list();
  const go = a.decide(first?.id ?? '', true);
  let quiet = false;
  const q = a.drain('weg').then(() => (quiet = true));
  await assert.rejects(waits, /weg/);
  await assert.rejects(a.decide(second?.id ?? '', true), 'a click during the change comes too late');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(quiet, false);
  finish();
  await Promise.all([go, q]);
  assert.equal(await wait, 'fertig');
});

test('locked, or with other notes open, nothing gets through', async (t) => {
  const { h, dir } = await start(t);
  const k = await key(h);
  await h.setPassword('', 'geheim');
  h.lock();
  const r = await call(k, 'read_note', { path: 'Geheim.md' });
  assert.ok(r.bad && !r.text.includes('Kontostand'));
  await h.unlock('geheim');
  const wait = call(k, 'write_note', { path: 'Neu.md', content: 'x' });
  await until(() => h.agents.approvals.list().length === 1);
  await mkdir(join(dir, 'Andere'));
  await h.openVault(join(dir, 'Andere'));
  assert.ok((await wait).bad);
  assert.equal(h.vault.has('Neu.md'), false);
});

test('mail tools only appear for a mailbox the person switched on', async (t) => {
  const { h } = await start(t);
  const k = await key(h);
  const names = async (): Promise<string[]> => (await rpc(k, 'tools/list', {})).body.result.tools.map((x: { name: string }) => x.name);
  assert.ok(!(await names()).some((n) => n.startsWith('mail_')));
  await h.agents.setAccess(await last(h), { mail: ['0123456789abcdef'] });
  assert.ok(!(await names()).some((n) => n.startsWith('mail_')), 'a mailbox that does not exist');
  const list = (await rpc(k, 'tools/list', {})).body.result.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[];
  assert.ok(list.every((x) => typeof x.annotations?.readOnlyHint === 'boolean'));
});

test('a conversation gets a key of its own that ends with it', async (t) => {
  const { h, dir, user } = await start(t);
  const id = await h.agents.startAgent({ agent: 'claude', place: { at: 'notizen' }, sub: 'helfer', call: '' });
  const w = FakePty.last.wish;
  const args = w.args as string[];
  const k = w.env.BACKSAIDE_HOME_KEY ?? '';
  assert.equal(w.cwd, h.vault.root);
  assert.ok(args.includes('helfer') && !args.join(' ').includes(k), 'the key is not on the command line');
  assert.equal(w.env.ELECTRON_X, undefined);
  assert.equal(w.env.KEEP, 'me');
  const mcp = await readFile(args[args.indexOf('--mcp-config') + 1] ?? '', 'utf8');
  const settings = await readFile(args[args.indexOf('--settings') + 1] ?? '', 'utf8');
  assert.ok(!mcp.includes(k) && !settings.includes(k) && mcp.includes('${BACKSAIDE_HOME_KEY}'));
  assert.match((await call(k, 'read_note', { path: 'Geheim' })).text, /Kontostand/);

  const url = (JSON.parse(settings) as { hooks: { Stop: { hooks: { url: string }[] }[] } }).hooks.Stop[0]?.hooks[0]?.url ?? '';
  const tell = (kind: string, body: object): Promise<Response> => fetch(url.replace('/hook/', `/${kind}/`), { method: 'POST', body: JSON.stringify(body) });
  await tell('stand', { model: { display_name: 'Opus' }, effort: { level: 'high' }, context_window: { used_percentage: 42, total_input_tokens: 84000 }, rate_limits: { five_hour: { used_percentage: 7, resets_at: 1800000000 } } });
  await tell('hook', { hook_event_name: 'UserPromptSubmit', permission_mode: 'plan' });
  let tab = (await h.agents.state()).tabs[0];
  assert.deepEqual([tab?.state, tab?.status?.model, tab?.status?.context, tab?.status?.mode], ['arbeitet', 'Opus', 42, 'plan']);
  assert.equal((await h.agents.state()).limits?.five?.used, 7);
  await tell('hook', { hook_event_name: 'Notification', notification_type: 'permission_prompt' });
  tab = (await h.agents.state()).tabs[0];
  assert.equal(tab?.state, 'wartet');

  FakePty.last.data('Hallo ');
  FakePty.last.data('Welt');
  assert.equal(h.agents.sessions.replay(id), 'Hallo Welt');
  FakePty.last.exit(0);
  assert.equal((await rpc(k, 'tools/list', {})).status, 401, 'the key ended with the conversation');
  await h.agents.resume(id);
  assert.ok((FakePty.last.wish.args as string[]).includes('--resume'));
  await h.stop();
  assert.ok(FakePty.last.killed);
  const again = await Home.start(join(dir, 'daten'), box, { schedule: false, agents: { machine: { platform: process.platform, home: user, env: {} } } });
  const tabs = (await again.agents.state()).tabs.map((x) => [x.id, x.state]);
  await again.stop();
  assert.deepEqual(tabs, [[id, 'ruht']]);
});

test('a job gives an agent only the notes, and not more than the person said', async (t) => {
  const { h } = await start(t);
  await h.agents.setAccess('claude', { write: 'frei' });
  const id = await h.agents.createJob({ text: 'Ordne "alles" & mehr', agent: 'claude', write: 'klick', folders: ['Garten'] });
  const { args, env } = FakePty.last.wish;
  const line = (args as string[]).join(' ');
  assert.ok(!line.includes('Ordne'), 'words of the person never stand on a command line');
  assert.ok(line.includes('--tools WebSearch,WebFetch,Skill') && line.includes('--strict-mcp-config'));
  const k = env.BACKSAIDE_HOME_KEY ?? '';
  assert.match((await call(k, 'vorgang_lesen', { id })).text, /Ordne "alles" & mehr/);
  assert.ok((await call(k, 'read_note', { path: 'Geheim' })).bad, 'outside the folder of the job');
  const wait = call(k, 'append_note', { path: 'Garten/Beet.md', text: 'x' });
  await until(() => h.agents.approvals.list().length === 1);
  await h.agents.approvals.decide(h.agents.approvals.list()[0]?.id ?? '', true);
  await wait;
  await call(k, 'vorgang_melden', { id, titel: 'egal', verlauf: 'Claude: Beet ergänzt', fertig: true, ergebnis_notiz: 'Garten/Beet.md' });
  const [job] = (await h.agents.state()).jobs;
  assert.deepEqual([job?.state, job?.note, job?.last, job?.mine], ['fertig', 'Garten/Beet.md', 'Beet ergänzt', true]);
  assert.ok(job && !('text' in job) && !('steps' in job), 'long texts are asked for on their own');
  const other = await key(h);
  assert.match((await call(other, 'vorgaenge_liste')).text, /Ordne/);
  await h.agents.setAccess(await last(h), { folders: ['Andere'] });
  assert.equal((await call(other, 'vorgaenge_liste')).text, 'Keine Vorgänge.', 'an access for one folder does not see the work of others');
  assert.ok((await call(other, 'vorgang_lesen', { id })).bad);
  await h.agents.removeJob(id);
  assert.equal((await rpc(k, 'tools/list', {})).status, 401);
});

test('a job never writes without the click, whatever it was given', async (t) => {
  const { h } = await start(t);
  await h.agents.setAccess('claude', { write: 'frei' });
  const id = await h.agents.createJob({ text: 'x', agent: 'claude', write: 'klick', folders: [] });
  // As version 0.2.0 may have kept it.
  h.agents.jobs.get(id, h.vault.root).write = 'frei';
  const k = FakePty.last.wish.env.BACKSAIDE_HOME_KEY ?? '';
  assert.match((await call(k, 'list_vaults')).text, /nach dem Klick/);
  const wait = call(k, 'write_note', { path: 'Neu.md', content: 'x' });
  await until(() => h.agents.approvals.list().length === 1);
  assert.equal(h.vault.has('Neu.md'), false);
  await h.agents.approvals.decide(h.agents.approvals.list()[0]?.id ?? '', false);
  assert.ok((await wait).bad);
});

test('who may only read cannot ask to connect or install either', async (t) => {
  const { h } = await start(t);
  const k = await key(h);
  await h.agents.setAccess(await last(h), { write: 'nie' });
  for (const name of ['agent_verbinden', 'agent_installieren']) {
    const r = await call(k, name, { id: 'codex' });
    assert.ok(r.bad, name);
  }
  assert.equal(h.agents.approvals.list().length, 0);
  await h.agents.setAccess(await last(h), { write: 'frei' });
  const wait = call(k, 'agent_verbinden', { id: 'cursor' });
  await until(() => h.agents.approvals.list().length === 1);
  await h.agents.approvals.decide(h.agents.approvals.list()[0]?.id ?? '', false);
  assert.ok((await wait).bad, 'the click is needed even for who may write freely');
});

test('taking an access back ends it in open conversations too', async (t) => {
  const { h } = await start(t);
  await h.agents.startAgent({ agent: 'claude', place: { at: 'eigener' }, sub: '', call: '' });
  const k = FakePty.last.wish.env.BACKSAIDE_HOME_KEY ?? '';
  assert.equal((await rpc(k, 'tools/list', {})).status, 200);
  // The empty file that stands for Claude Code here cannot take its entry out on Windows; the key ends all the same.
  await h.agents.disconnect('claude').catch(() => undefined);
  assert.equal((await rpc(k, 'tools/list', {})).status, 401);
});

test('agents start in a folder of their own among the notes and are held there', async (t) => {
  const { h, user } = await start(t);
  const begin = async (agent: string, at: 'agenten' | 'eigener' | 'notizen'): Promise<{ cwd: string; args: string[] }> => {
    await h.agents.startAgent({ agent, place: { at }, sub: '', call: '' });
    return { cwd: FakePty.last.wish.cwd, args: FakePty.last.wish.args as string[] };
  };
  const held = async (args: string[]): Promise<unknown> => (JSON.parse(await readFile(args[args.indexOf('--settings') + 1] ?? '', 'utf8')) as { permissions?: unknown }).permissions;
  await put(h.vault.root, { 'Agenten/Meins.md': 'bleibt' });
  const own = join(h.vault.root, 'Agenten 2');
  const a = await begin('claude', 'agenten');
  assert.equal(a.cwd, own);
  assert.deepEqual(await held(a.args), { blockWritesOutsideWorkingDirectories: true });
  assert.deepEqual(await readdir(join(h.vault.root, 'Agenten')), ['Meins.md'], 'a folder of the person is left alone');
  await put(own, { 'Ergebnis.md': 'x' });
  assert.equal((await begin('claude', 'agenten')).cwd, own, 'its own one is used again');
  await h.move('Agenten 2', 'Helfer');
  assert.equal((await begin('claude', 'agenten')).cwd, join(h.vault.root, 'Helfer'), 'and followed when it is renamed');
  const b = await begin('claude', 'notizen');
  assert.equal(b.cwd, h.vault.root);
  assert.equal(await held(b.args), undefined, 'the person chose the whole folder');
  assert.ok(!(await begin('claude', 'eigener')).cwd.startsWith(h.vault.root));
  await put(join(user, '.local', 'bin'), { 'codex.exe': '', codex: '' });
  const c = await begin('codex', 'agenten');
  assert.equal(c.args[c.args.indexOf('--sandbox') + 1], 'workspace-write');
});

test('an agent sees only the area it was begun in', async (t) => {
  const { h } = await start(t);
  const first = h.vault.root;
  const id = await h.agents.startAgent({ agent: 'claude', place: { at: 'agenten' }, sub: '', call: '' });
  const k = FakePty.last.wish.env.BACKSAIDE_HOME_KEY ?? '';
  assert.equal((await rpc(k, 'tools/list', {})).status, 200);
  const other = `${first}-privat`;
  await put(other, { 'Geheim.md': 'x' });
  t.after(() => rm(other, { recursive: true, force: true }));
  await h.openVault(other);
  assert.equal((await rpc(k, 'tools/list', {})).status, 401);
  FakePty.last.exit(0);
  await assert.rejects(h.agents.resume(id), /gehört zum Bereich/);
  await h.openVault(first);
  await h.agents.resume(id);
  assert.equal((await rpc(FakePty.last.wish.env.BACKSAIDE_HOME_KEY ?? '', 'tools/list', {})).status, 200);
  // The area is kept beyond a new start.
  assert.equal(readAgents({ tabs: [{ id: 'a', title: 'x', agent: 'claude', place: { at: 'agenten' }, talk: '00000000-0000-0000-0000-000000000000', vault: first }] }).tabs[0]?.vault, first);
});

test('one question goes to several, and never answers something else', async (t) => {
  const { h, user } = await start(t);
  await put(join(user, '.local', 'bin'), { 'codex.exe': '', codex: '' });
  const a = await h.agents.startAgent({ agent: 'claude', place: { at: 'eigener' }, sub: '', call: '' });
  const pa = FakePty.last;
  const b = await h.agents.startAgent({ agent: 'codex', place: { at: 'eigener' }, sub: '', call: '' });
  const pb = FakePty.last;
  pa.data('\x1b[?2004h');
  pa.echo = true;
  // The second shows a question of its own and does not take the words up.
  const r = await h.agents.askAll([a, b, 'fehlt'], 'Was ist\r\nein\x03\tBeet?\x1b[201~\x9b');
  assert.deepEqual(r.map((x) => [x.id, x.problem === null]), [[a, true], [b, false], ['fehlt', false]]);
  assert.equal(pa.written, '\x1b[200~Was ist\rein  Beet?[201~\x1b[201~\r');
  assert.ok(!pb.written.includes('\r'), 'no Enter where the words did not come up');
  await assert.rejects(h.agents.askAll([a], '  '));
});

test('the last answer comes from the record of the conversation', async (t) => {
  const { h, user } = await start(t);
  const id = await h.agents.startAgent({ agent: 'claude', place: { at: 'eigener' }, sub: '', call: '' });
  assert.equal(await h.agents.lastAnswer(id), null);
  const talk = (FakePty.last.wish.args as string[])[(FakePty.last.wish.args as string[]).indexOf('--session-id') + 1] ?? '';
  const line = (type: string, content: unknown, more = {}): string => JSON.stringify({ type, message: { content }, ...more });
  await put(join(user, '.claude', 'projects', 'x'), { [`${talk}.jsonl`]: [line('user', 'alt'), line('assistant', [{ type: 'text', text: 'alte Antwort' }]), line('user', 'neu'), line('assistant', [{ type: 'text', text: 'Ich sehe nach.' }, { type: 'tool_use' }]), line('user', [{ type: 'tool_result' }]), line('assistant', [{ type: 'text', text: 'Fertig: 42' }]), line('assistant', [{ type: 'text', text: 'Helfer' }], { isSidechain: true }), 'kaputt', ''].join('\n') });
  assert.equal(await h.agents.lastAnswer(id), 'Fertig: 42');
});

test('a button never answers an open question of the agent', async (t) => {
  const { h } = await start(t);
  const id = await h.agents.startAgent({ agent: 'claude', place: { at: 'eigener' }, sub: '', call: '' });
  const pty = FakePty.last;
  const args = pty.wish.args as string[];
  const settings = await readFile(args[args.indexOf('--settings') + 1] ?? '', 'utf8');
  const url = (JSON.parse(settings) as { hooks: { Stop: { hooks: { url: string }[] }[] } }).hooks.Stop[0]?.hooks[0]?.url ?? '';
  const tell = (body: object): Promise<Response> => fetch(url, { method: 'POST', body: JSON.stringify(body) });
  await h.agents.sessions.say(id, '/model opus');
  assert.equal(pty.written, '/model opus\r');
  let told = 0;
  h.agents.on('changed', () => told++);
  const asks = { hook_event_name: 'Notification', notification_type: 'permission_prompt' };
  // The question comes while the sentence is being typed: the Enter is left out.
  const late = h.agents.sessions.say(id, '/x');
  await tell(asks);
  await assert.rejects(late, /Frage/);
  assert.equal(pty.written, '/model opus\r/x');
  await assert.rejects(h.agents.sessions.say(id, '/y'), /Frage/);
  assert.equal(pty.written, '/model opus\r/x');
  assert.deepEqual([h.agents.waiting, h.agents.working(id)], [1, true]);
  told = 0;
  await tell(asks);
  assert.equal(told, 0, 'a report without anything new wakes nobody');
});

test('ending asks for every program that is at work, also one that tells nothing', async (t) => {
  const { h, user } = await start(t);
  await put(join(user, '.local', 'bin'), { 'codex.exe': '', codex: '' });
  const id = await h.agents.createJob({ text: 'x', agent: 'codex', write: 'nie', folders: [] });
  assert.equal(h.agents.working(null), true, 'a job of Codex');
  FakePty.last.exit(1);
  assert.equal(h.agents.working(null), false);
  assert.equal(h.agents.jobs.get(id, h.vault.root).state, 'angehalten');
  const tab = (await h.agents.state()).tabs[0]?.id ?? '';
  const now = await h.agents.resume(tab);
  assert.notEqual(now, tab, 'work on a job starts anew with its order');
  assert.ok((FakePty.last.wish.args as string[]).at(-1)?.includes(id));
  assert.equal(h.agents.jobs.get(id, h.vault.root).state, 'läuft');
  await h.agents.closeTab(now);
  const talk = await h.agents.startAgent({ agent: 'codex', place: { at: 'eigener' }, sub: '', call: '' });
  assert.equal(h.agents.working(talk), false);
  FakePty.last.data('denkt');
  assert.equal(h.agents.working(talk), true);
});

test('other programs get their entry, everything else in their files stays', async (t) => {
  const { h, user } = await start(t);
  const toml = 'model = "x"\n\n[mcp_servers.andere]\nurl = "http://a"\n';
  await put(user, { '.codex/config.toml': toml, '.cursor/mcp.json': '{"mcpServers":{"andere":{"url":"http://a"}},"x":1}', '.lmstudio/mcp.json': '{ // Kommentar\n}' });
  await h.agents.connect('codex');
  await h.agents.connect('codex');
  const c = await readFile(join(user, '.codex/config.toml'), 'utf8');
  assert.equal(c.split('[mcp_servers.backsaide-home]').length, 2, 'once, not twice');
  assert.ok(c.startsWith(toml.trimEnd()));
  assert.equal(await readFile(join(user, '.codex/config.toml.vor-backsaide-home'), 'utf8'), toml);
  await h.agents.disconnect('codex');
  assert.equal(await readFile(join(user, '.codex/config.toml'), 'utf8'), toml);
  await h.agents.connect('cursor');
  const j = JSON.parse(await readFile(join(user, '.cursor/mcp.json'), 'utf8')) as any;
  assert.ok(j.mcpServers.andere && j.x === 1);
  const k = j.mcpServers['backsaide-home'].headers.Authorization.slice(7);
  assert.match((await call(k, 'list_vaults')).text, /nach dem Klick/);
  await assert.rejects(h.agents.connect('lmstudio'), /nicht sicher ändern/);
  assert.equal(await readFile(join(user, '.lmstudio/mcp.json'), 'utf8'), '{ // Kommentar\n}');
  assert.equal((await h.agents.state()).access.find((a) => a.id === 'lmstudio')?.connected, false);
  const d = await h.agents.connect('claude-desktop');
  assert.ok(d.open?.endsWith('.mcpb') && !(await readFile(d.open)).includes(d.copy ?? 'x'));
});

test('an agent cannot install or start anything outside the list', async (t) => {
  const { h } = await start(t);
  const k = await key(h);
  assert.ok((await call(k, 'agent_installieren', { id: 'calc' })).bad);
  assert.ok((await call(k, 'agent_verbinden', { id: 'claude-desktop' })).bad);
  await assert.rejects(h.agents.startAgent({ agent: 'claude', place: { at: 'projekt', dir: 'C:\\Windows' }, sub: '', call: '' }), 'a folder nobody chose');
  await assert.rejects(h.agents.startAgent({ agent: 'claude', place: { at: 'eigener' }, sub: '', call: 'x; calc' }));
  await assert.rejects(h.agents.startAgent({ agent: 'claude', place: { at: 'eigener' }, sub: '--dangerously-skip-permissions', call: '' }));
});

test('scripts get no sign that means something to cmd.exe', () => {
  const m = { platform: 'win32' as const, home: '', env: { SystemRoot: 'C:\\Windows' } };
  assert.equal(startOf('C:\\a b\\codex.cmd', ['-c', 'a.b=http://127.0.0.1:1/mcp', 'zwei Worte'], m).line, '/d /s /c ""C:\\a b\\codex.cmd" -c a.b=http://127.0.0.1:1/mcp "zwei Worte""');
  for (const bad of ['a&b', 'a"b', '%PATH%', 'a|b', 'a^b', 'a\nb', '<x', '(x)']) assert.throws(() => startOf('x.cmd', [bad], m), bad);
  assert.equal(startOf('claude.exe', ['a&b'], m).line, null);
});

test('damaged settings make an access stricter, never wider', () => {
  const s = readAgents({ on: 'ja', port: 5, access: [{ id: 'a', name: 'A', write: 'alles', folders: ['../x'] }, { id: '../', name: 'B' }, 7], terminal: { size: 99, colours: { back: 'red' } } });
  assert.deepEqual([s.on, s.port, s.access.length, s.access[0]?.write, s.access[0]?.folders.length, s.terminal.size, s.terminal.colours], [false, 27717, 1, 'nie', 1, 24, null]);
  assert.equal(withoutBlock('[a]\nx=1\n[mcp_servers.backsaide-home]\ny=2\n[mcp_servers.backsaide-home.tools]\nz=3\n[b]'), '[a]\nx=1\n[b]');
  assert.deepEqual(readHistory('Du: eins\nClaude: zwei\nmehr').map((x) => [x.who, x.text]), [['du', 'eins'], ['agent', 'zwei\nmehr']]);
});

test('use is counted once for each answer and goes on where it stopped', async (t) => {
  const dir = await temp(t);
  const line = (id: string, time: number): string => `${JSON.stringify({ type: 'assistant', timestamp: new Date(time).toISOString(), message: { id, model: 'm', usage: { input_tokens: 1, cache_read_input_tokens: 10, output_tokens: 5 } } })}\n`;
  const now = Date.now();
  const file = join(dir, '.claude/projects/p/a.jsonl');
  await put(dir, { '.claude/projects/p/a.jsonl': line('1', now) + line('1', now) + line('alt', now - 9e7) + '{"usage" kaputt "assistant"\n' });
  const m = { platform: process.platform, home: dir, env: {} };
  const r = new UseReader();
  assert.deepEqual(await r.read(m, now - 1000).then((u) => [u.answers, u.output, u.cached]), [1, 5, 10]);
  await writeFile(file, line('2', now), { flag: 'a' });
  assert.equal((await r.read(m, now - 1000)).answers, 2);
  // A line without an end is not kept in memory, and what follows still counts.
  await writeFile(file, `"usage" "assistant"${'x'.repeat(34 * 1024 * 1024)}`, { flag: 'a' });
  assert.equal((await r.read(m, now - 1000)).answers, 2);
  await writeFile(file, `rest\n${line('3', now)}`, { flag: 'a' });
  assert.equal((await r.read(m, now - 1000)).answers, 3);
});

test('skills are added without touching one that is there', async (t) => {
  const { h, user } = await start(t);
  await put(user, { '.claude/skills/council/SKILL.md': 'meiner' });
  const r = await h.agents.installSkills();
  assert.deepEqual([r.added.length, r.kept], [7, ['council']]);
  assert.equal(await readFile(join(user, '.claude/skills/council/SKILL.md'), 'utf8'), 'meiner');
  assert.equal((await h.agents.files()).skills.length, 8);
  assert.ok((await h.agents.counted()).counts.skills === 8);
});

test('news come only from GitHub and an old answer survives a failure', async () => {
  let up = true;
  const asked: string[] = [];
  const r = new NewsReader((async (u: string) => {
    asked.push(u);
    if (!up) throw new Error('offline');
    return new Response(JSON.stringify({ items: [{ html_url: 'https://github.com/a/b', full_name: 'a/b', stargazers_count: 3, pushed_at: '2026-12-01T00:00:00Z' }, { html_url: 'javascript:alert(1)' }] }));
  }) as typeof fetch);
  assert.equal((await r.read(false)).groups[0]?.repos.length, 1);
  up = false;
  assert.equal((await r.read(true)).groups.length, 3);
  assert.ok(asked.every((u) => u.startsWith('https://api.github.com/')));
});
