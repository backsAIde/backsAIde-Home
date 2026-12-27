import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { ALL_DAYS, dispatch, due, fixedTime, Home, HomeError, type SecretBox } from '../src/index.js';
import { put, temp } from './util.js';

const code = (c: string) => (e: unknown): boolean => e instanceof HomeError && e.code === c;
const box: SecretBox = { seal: (s) => Buffer.from(s).toString('base64'), open: (s) => Buffer.from(s, 'base64').toString() };
const quiet = { schedule: false };
const at = (d: number, h: number, m = 0, month = 11): number => new Date(2026, month, d, h, m).getTime();

test('the system is told the fixed time, and nothing is kept that it did not take', async (t) => {
  const dir = await temp(t);
  await mkdir(join(dir, 'Notizen'));
  await mkdir(join(dir, 'Stick'));
  await put(join(dir, 'Notizen'), { 'a.md': 'a' });
  const told: unknown[] = [];
  let up = true;
  const planner = { set: async (p: unknown): Promise<void> => { if (!up) throw new HomeError('busy', 'nein'); told.push(p); } };
  const data = join(dir, 'daten');
  const h = await Home.start(data, box, { schedule: false, planner });
  await h.openVault(join(dir, 'Notizen'));
  await h.backupSetup(join(dir, 'Stick'), false);
  await h.backupEvery('zeit');
  await h.backupTime('06:30', [1, 7]);
  assert.deepEqual(told, [], 'nothing of the system is touched before the person wants it');
  await h.backupClosed(true);
  await h.backupTime('07:00', [2]);
  await h.backupEvery('tag');
  await h.backupEvery('zeit');
  assert.deepEqual(told, [{ at: '06:30', days: [1, 7] }, { at: '07:00', days: [2] }, null, { at: '07:00', days: [2] }]);
  up = false;
  await assert.rejects(h.backupTime('08:00', [3]), /nein/);
  await assert.rejects(h.backupClosed(false), /nein/);
  assert.deepEqual([h.state().settings.backup.at, h.state().settings.backup.closed], ['07:00', true]);
  await h.stop();

  // Started by the system, with the program closed: one backup, and the second start finds nothing to do.
  for (const n of [1, 1]) {
    const q = await Home.start(data, box, { quiet: true });
    await q.backupMissed(1);
    assert.equal((await q.backups()).list.length, n);
    await q.stop();
  }
  up = true;
  const again = await Home.start(data, box, { schedule: false, planner });
  await again.backupForget();
  assert.equal(told.at(-1), null);
  assert.equal(again.state().settings.backup.closed, false);
  await again.stop();
});

test('a backup that is broken off leaves the place free, and the next one is whole', async (t) => {
  const dir = await temp(t);
  await mkdir(join(dir, 'Stick'));
  await put(join(dir, 'Notizen'), Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`n${i}.md`, `Notiz ${i}`])));
  const h = await Home.start(join(dir, 'daten'), box, { schedule: false });
  await h.openVault(join(dir, 'Notizen'));
  await h.backupSetup(join(dir, 'Stick'), false);
  const run = h.backupRun();
  const cut = assert.rejects(run, /unterbrochen/);
  await h.stop(true);
  await cut;
  assert.deepEqual((await readdir(join(dir, 'Stick', 'backsAIde-Home-Sicherung'))).filter((n) => n.endsWith('.lock')), []);
  const again = await Home.start(join(dir, 'daten'), box, { quiet: true });
  assert.equal(again.state().settings.backup.lastError, null);
  assert.equal((await again.backups()).list.length, 0, 'half a backup is no backup');
  assert.equal((await again.backupRun()).files, 400);
  await again.stop();
});

test('a place that wakes up slowly is asked again', async (t) => {
  const dir = await temp(t);
  await mkdir(join(dir, 'Notizen'));
  await mkdir(join(dir, 'NAS'));
  const h = await Home.start(join(dir, 'daten'), box, { schedule: false });
  await h.openVault(join(dir, 'Notizen'));
  await h.backupSetup(join(dir, 'NAS'), false);
  await h.backupEvery('zeit');
  await rename(join(dir, 'NAS'), join(dir, 'schläft'));
  await assert.rejects(h.backupMissed(2, 10), /nicht da/);
  setTimeout(() => void rename(join(dir, 'schläft'), join(dir, 'NAS')), 60);
  await h.backupMissed(50, 20);
  assert.equal((await h.backups()).list.length, 1);
  await h.stop();
});

test('a backup at a fixed time runs once, and a missed one is made up for', () => {
  const p = { every: 'zeit' as const, at: '20:00', days: ALL_DAYS };
  assert.equal(due(p, at(25, 20, 1), at(26, 19, 59)), false);
  assert.equal(due(p, at(25, 20, 1), at(26, 20)), true);
  assert.equal(due(p, at(26, 20), at(26, 20, 1)), false);
  // The computer was off for days.
  assert.equal(due(p, at(20, 20, 1), at(26, 8)), true);
  assert.equal(due(p, null, at(26, 8)), true);
  // One made by hand in the afternoon does not stand for the evening.
  assert.equal(due(p, at(26, 15), at(26, 20)), true);
});

test('only the chosen days count, over midnight and over the change of the clock', () => {
  // 26.12.2026 is a Saturday.
  const weekend = { every: 'zeit' as const, at: '00:00', days: [6, 7] };
  assert.equal(fixedTime(weekend, at(26, 0), 'last'), at(26, 0));
  assert.equal(fixedTime(weekend, at(26, 0), 'next'), at(27, 0));
  assert.equal(fixedTime(weekend, at(27, 12), 'next'), new Date(2027, 0, 2).getTime());
  assert.equal(due(weekend, at(27, 1), at(30, 12)), false);
  const one = { every: 'zeit' as const, at: '09:30', days: [6] };
  assert.equal(fixedTime(one, at(26, 9), 'last'), at(19, 9, 30));
  assert.equal(fixedTime(one, at(26, 9, 30), 'next'), new Date(2027, 0, 2, 9, 30).getTime());
  // Summer time begins on 29.03.2026 and ends on 25.10.2026: still the same time on the clock.
  for (const [day, month] of [[29, 2], [25, 9]] as const) {
    const t = new Date(fixedTime({ every: 'zeit', at: '20:00', days: ALL_DAYS }, at(day, 12, 0, month), 'next') ?? 0);
    assert.deepEqual([t.getDate(), t.getHours(), t.getMinutes()], [day, 20, 0]);
  }
  assert.equal(due({ ...one, every: 'aus' }, null, at(26, 12)), false);
  assert.equal(due({ ...one, every: 'stunde' }, at(26, 11), at(26, 12, 1)), true);
  assert.equal(due({ ...one, every: 'tag' }, at(26, 11), at(27, 10)), false);
});

test('settings of 0.1.0 go on, damaged times fall back, wrong ones are refused', async (t) => {
  const dir = await temp(t);
  const file = join(dir, 'einstellungen.json');
  await writeFile(file, JSON.stringify({ version: 1, appearance: { colour: 'blau' }, backup: { place: 'X:\\weg', id: 'a', encrypted: false, every: 'stunde', lastOk: 5 }, vaults: [], current: null }));
  let h = await Home.start(dir, box, quiet);
  let s = h.state().settings;
  assert.deepEqual([s.appearance.colour, s.backup.every, s.backup.place, s.backup.at, s.backup.days, s.background], ['blau', 'stunde', 'X:\\weg', '20:00', ALL_DAYS, false]);
  await dispatch(h, 'backupTime', ['06:45', [7, 1, 1]]);
  await dispatch(h, 'backupEvery', ['zeit']);
  await dispatch(h, 'setBackground', [true]);
  for (const bad of [['24:00', [1]], ['6:45', [1]], ['06:45', []], ['06:45', [8]]]) await assert.rejects(dispatch(h, 'backupTime', bad), code('invalid_input'));
  assert.ok((h.state().backup.next ?? 0) > Date.now());
  await h.stop();
  h = await Home.start(dir, box, quiet);
  s = h.state().settings;
  assert.deepEqual([s.backup.at, s.backup.days, s.backup.every, s.background], ['06:45', [1, 7], 'zeit', true]);
  await h.stop();
  const raw = JSON.parse(await readFile(file, 'utf8')) as { backup: Record<string, unknown> };
  Object.assign(raw.backup, { at: 'abends', days: { 0: 1 } });
  await writeFile(file, JSON.stringify(raw));
  h = await Home.start(dir, box, quiet);
  assert.deepEqual([h.state().settings.backup.at, h.state().settings.backup.days], ['20:00', ALL_DAYS]);
  await h.stop();
});

test('the backup really runs at its time', async (t) => {
  const place = await temp(t);
  const h = await Home.start(await temp(t), box, { retryMs: 30 });
  await h.createVault(await temp(t), 'V');
  await h.backupEvery('zeit');
  await h.backupSetup(place, false);
  for (let i = 0; i < 200 && h.state().settings.backup.lastOk === null; i++) await new Promise((r) => setTimeout(r, 25));
  const first = h.state().settings.backup.lastOk;
  assert.ok(first);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(h.state().settings.backup.lastOk, first, 'not again before the next time');
  await h.stop();
});

test('pinned notes follow when they move, belong to their folder and never change a file', async (t) => {
  const [dir, a, b] = [await temp(t), await temp(t), await temp(t)];
  await put(a, { 'Ordner/Eins.md': 'eins', 'Zwei.md': 'zwei' });
  let h = await Home.start(dir, box, quiet);
  await h.openVault(a);
  await dispatch(h, 'pin', ['Ordner/Eins.md', true]);
  await dispatch(h, 'pin', ['Zwei.md', true]);
  await dispatch(h, 'pin', ['Zwei.md', true]);
  await assert.rejects(dispatch(h, 'pin', ['Fehlt.md', true]), code('not_found'));
  await h.move('Ordner', 'Ablage');
  assert.deepEqual(h.state().vault?.pinned, ['Ablage/Eins.md', 'Zwei.md']);
  assert.equal(await readFile(join(a, 'Ablage', 'Eins.md'), 'utf8'), 'eins');
  await h.openVault(b);
  assert.deepEqual(h.state().vault?.pinned, []);
  await h.openVault(a);
  await h.stop();
  h = await Home.start(dir, box, quiet);
  assert.deepEqual(h.state().vault?.pinned, ['Ablage/Eins.md', 'Zwei.md']);
  await h.pin('Zwei.md', false);
  assert.deepEqual(h.state().vault?.pinned, ['Ablage/Eins.md']);
  await h.stop();
});

test('a tag gets its new name everywhere, the state before stays in the history', async (t) => {
  const dir = await temp(t);
  await put(dir, {
    'A.md': '---\r\ntags: [garten, plan]\r\n---\r\n#Garten und #garten/beet, nicht #gartenzaun\r\n```\r\n#garten\r\n```\r\n',
    'B.md': 'nur #anderes',
    'C.md': 'ohne Zeilenende #garten',
  });
  const h = await Home.start(await temp(t), box, quiet);
  await h.openVault(dir);
  const other = await readFile(join(dir, 'B.md'));
  assert.deepEqual((await dispatch(h, 'tagged', ['garten']) as string[]).sort(), ['A.md', 'C.md']);
  await assert.rejects(dispatch(h, 'renameTag', ['garten', 'zwei Wörter']), code('invalid_input'));
  assert.deepEqual(await dispatch(h, 'renameTag', ['garten', '#beete']), { changed: 2, failed: [] });
  assert.equal(await readFile(join(dir, 'A.md'), 'utf8'), '---\r\ntags: [beete, plan]\r\n---\r\n#beete und #beete/beet, nicht #gartenzaun\r\n```\r\n#garten\r\n```\r\n');
  assert.equal(await readFile(join(dir, 'C.md'), 'utf8'), 'ohne Zeilenende #beete');
  assert.deepEqual(await readFile(join(dir, 'B.md')), other);
  const past = await h.history('C.md');
  assert.equal(await h.historyRead('C.md', past[0]?.id ?? ''), 'ohne Zeilenende #garten');
  // Again at once: this state is kept as well, though one was kept just now.
  await h.renameTag('beete', 'garten');
  assert.equal((await h.history('C.md')).length, 2);
  await h.stop();
});
