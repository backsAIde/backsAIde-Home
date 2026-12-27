import assert from 'node:assert/strict';
import { mkdir, readFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { formatDate } from '@backsaide/core';
import { again, dispatch, Home, HomeError, reminders, type Agenda, type Reminder, type SecretBox } from '../src/index.js';
import { put, sums, temp } from './util.js';

const box: SecretBox = { seal: (s) => s, open: (s) => s };
const code = (c: string) => (e: unknown): boolean => e instanceof HomeError && e.code === c;
const TODAY = formatDate(new Date(), 'YYYY-MM-DD');

async function start(t: TestContext, files: Record<string, string>): Promise<{ h: Home; root: string }> {
  // Ended before its folder goes away.
  let h: Home | null = null;
  t.after(() => h?.stop());
  const dir = await temp(t);
  const root = join(dir, 'Notizen');
  await mkdir(root);
  await put(root, files);
  h = await Home.start(join(dir, 'daten'), box, { schedule: false });
  await h.openVault(root);
  return { h, root };
}

test('tasks and appointments of all notes, without the templates', async (t) => {
  const { h, root } = await start(t, {
    'Garten.md': '# G\r\n- [ ] gießen ⏰ 2026-12-30 8:00 🔁 every week 📅 2026-12-30\r\n- [x] fertig 📅 2026-12-01\r\n```\n- [ ] Code\n```\n',
    'Vorlagen/Tag.md': '- [ ] aus der Vorlage\n',
    'Zahnarzt.md': '---\ntermin: 2026-12-31T14:30\nbis: 2026-12-31T15:00\n---\n',
    'Urlaub.md': '---\ntermin: 2027-01-02\n---\n- [ ] [[Koffer|packen]]\n',
    'Brief.md': '---\ndatum: 2026-12-31\ntermin: 2026-02-30\n---\nkein Termin\n',
  });
  const before = await sums(root);
  const a = h.agenda();
  assert.deepEqual(a.tasks.map((x) => [x.path, x.text, x.due, x.remind, x.repeat]), [['Garten.md', 'gießen', '2026-12-30', '2026-12-30 08:00', 'every week'], ['Urlaub.md', 'packen', null, null, null]]);
  assert.deepEqual(a.events, [{ path: 'Zahnarzt.md', title: 'Zahnarzt', day: '2026-12-31', time: '14:30', until: '15:00' }, { path: 'Urlaub.md', title: 'Urlaub', day: '2027-01-02', time: null, until: null }]);
  assert.deepEqual(await sums(root), before, 'looking changes nothing');
});

test('a task is only changed when it still stands there', async (t) => {
  const { h, root } = await start(t, { 'A.md': 'x\n- [ ] eins 🔁 every day 📅 2026-12-30\n- [ ] gleich\n- [ ] gleich\n' });
  const read = (): Promise<string> => readFile(join(root, 'A.md'), 'utf8');
  const [one, two] = h.agenda().tasks;
  assert.ok(one && two);
  assert.deepEqual(await h.taskTick(one.path, one.line, one.raw), { next: '2026-12-31', unknown: false });
  assert.match(await read(), /^x\n- \[ \] eins 🔁 every day 📅 2026-12-31\n- \[x\] eins 🔁 every day 📅 2026-12-30 ✅ \d{4}-\d\d-\d\d\n/);
  assert.ok((await h.history('A.md')).length > 0, 'the state before is kept');
  // Ticked again from an old view: the line is gone, and of two equal ones none is guessed.
  await assert.rejects(h.taskTick(one.path, one.line, one.raw), code('conflict'));
  await assert.rejects(h.taskTick(two.path, two.line, two.raw), code('conflict'));
  const now = h.agenda().tasks.filter((x) => x.text === 'gleich')[1];
  await h.taskChange('A.md', now?.line ?? 0, now?.raw ?? '', { due: '2027-01-05', repeat: 'every 2 weeks' });
  assert.ok((await read()).endsWith('- [ ] gleich\n- [ ] gleich 🔁 every 2 weeks 📅 2027-01-05\n'));
  await assert.rejects(h.taskChange('A.md', 0, 'x', { due: '2027-02-30' }), code('invalid_input'));
  await assert.rejects(h.taskChange('A.md', 0, 'x', { repeat: 'irgendwann' }), code('invalid_input'));
  await assert.rejects(dispatch(h, 'taskChange', ['../x.md', 0, 'x', { due: null }]));
});

test('new tasks, quick notes and appointments go where they belong', async (t) => {
  const { h, root } = await start(t, { [`Tagesnotizen/${TODAY}.md`]: 'schon da' });
  const day = (): Promise<string> => readFile(join(root, 'Tagesnotizen', `${TODAY}.md`), 'utf8');
  await h.taskAdd(' Brot \n kaufen ', '2027-01-01');
  assert.equal(await day(), 'schon da\n- [ ] Brot kaufen 📅 2027-01-01\n');
  await h.quickNote('Idee\r\nzweite Zeile', false);
  assert.match(await day(), /\n- \d\d:\d\d Idee\n {2}zweite Zeile\n$/);
  await h.quickNote('Anruf', true);
  assert.ok((await day()).endsWith('\n- [ ] Anruf\n'));
  await h.setQuick({ to: 'neu' });
  assert.equal(await h.quickNote('Plan: a/b?\nText', false), 'Plan_ a_b_.md');
  await assert.rejects(h.quickNote('  \n ', false), code('invalid_input'));
  const e = await h.eventAdd('Zahnarzt', '2026-12-31', '14:30');
  assert.deepEqual([e.path, e.text], ['Termine/Zahnarzt.md', '---\ntermin: 2026-12-31T14:30\n---\n\n']);
  assert.equal(h.agenda().events[0]?.time, '14:30');
  await assert.rejects(h.eventAdd('x', '2026-12-32', null), code('invalid_input'));
  await assert.rejects(h.setQuick({ keys: 'A' }), code('invalid_input'));
  for (const keys of ['Shift+A', 'Control+C', 'Control+Alt+Ä', 'Shift+F5']) await assert.rejects(h.setQuick({ keys }), code('invalid_input'), keys);
  await h.setQuick({ keys: 'Control+Alt+N' });
  await h.setPassword('', 'geheim');
  h.lock();
  await assert.rejects(h.quickNote('x', false), code('locked'));
});

const at = (h: number, m = 0, d = 30): number => new Date(2026, 11, d, h, m).getTime();
const none = { path: 'A.md', title: 'A', line: 0, raw: '', due: null, remind: null, repeat: null, priority: 2, day: null };
test('reminders come once, at their minute', () => {
  const a: Agenda = {
    tasks: [{ ...none, text: 'gießen', remind: '2026-12-30 08:00', due: '2026-12-30' }, { ...none, text: 'ohne Uhrzeit', remind: '2026-12-30' }, { ...none, text: 'alt', due: '2026-12-01' }],
    events: [{ path: 'Z.md', title: 'Zahnarzt', day: '2026-12-30', time: '14:30', until: null }],
  };
  const s = { on: true, before: 10, daily: false, at: '07:00' };
  const said = (from: number, to: number, more = {}): string[] => reminders(a, { ...s, ...more }, from, to).map((r) => `${r.title}: ${r.body}`);
  assert.deepEqual(said(at(7, 59), at(8)), ['Aufgabe: gießen']);
  assert.deepEqual(said(at(8), at(8, 1)), []);
  assert.deepEqual(said(at(8, 59), at(9)), ['Aufgabe: ohne Uhrzeit']);
  assert.deepEqual(said(at(14, 19), at(14, 20)), ['Termin um 14:30 Uhr: Zahnarzt']);
  assert.deepEqual(said(at(0), at(23), { on: false }), []);
  assert.deepEqual(said(at(6, 59), at(7), { daily: true }), ['Aufgabe: ohne Uhrzeit', 'Heute: 14:30 Zahnarzt\ngießen\nalt']);
});

test('missed reminders are made up for a day back, and a locked program does not tell what they are', async (t) => {
  const two = (n: number): string => String(n).padStart(2, '0');
  const ago = (h: number): string => { const d = new Date(Date.now() - h * 3_600_000); return `${formatDate(d, 'YYYY-MM-DD')} ${two(d.getHours())}:${two(d.getMinutes())}`; };
  const { h } = await start(t, { 'A.md': `- [ ] geheim ⏰ ${ago(5)}\n- [ ] uralt ⏰ ${ago(40)}\n` });
  const said: Reminder[] = [];
  h.on('remind', (r) => said.push(r));
  await h.remind();
  assert.equal(said.length, 0, 'the first start does not bring up the past');
  await h.setRemind({ on: false });
  // As if the program had been closed for two days.
  const file = (h as unknown as { file: { value: { remind: { seen: number; on: boolean } } } }).file.value.remind;
  Object.assign(file, { on: true, seen: Date.now() - 48 * 3_600_000 });
  await h.remind();
  assert.deepEqual(said.map((r) => [r.body, r.path]), [['geheim', 'A.md']]);
  await h.remind();
  assert.equal(said.length, 1, 'only once');
  await h.setPassword('', 'geheim');
  h.lock();
  file.seen = Date.now() - 48 * 3_600_000;
  await h.remind();
  assert.ok(!JSON.stringify(said[1]).includes('geheim') && said[1]?.path === null);
});

test('notes come back on their day, a year later, or when they were long out of sight', async (t) => {
  const now = new Date(2026, 11, 26, 12).getTime();
  const DAY = 86_400_000;
  const n = (path: string, mtime: number, ctime = mtime, date?: string) => ({ path, title: path, preview: 'x', mtime, ctime, date });
  const all = [n('neu', now), n('bestellt', now, now, '2026-12-20'), n('später', now - 200 * DAY, now - 200 * DAY, '2027-03-01'), n('Vorjahr', now - DAY, new Date(2025, 11, 26, 8).getTime()), n('alt1', now - 100 * DAY), n('alt2', now - 101 * DAY)];
  const [a, b, c] = again(all, now);
  assert.deepEqual([a?.path, a?.why, b?.path, b?.why, c?.why], ['bestellt', 'termin', 'Vorjahr', 'jahr', 'lange']);
  assert.notEqual(again(all, now + DAY).find((x) => x.why === 'lange')?.path, c?.path, 'another one tomorrow');
  const { h, root } = await start(t, { 'A.md': 'Text\n', 'B.md': 'Text\n' });
  await utimes(join(root, 'B.md'), new Date(), new Date());
  await h.againOn('A.md', TODAY);
  assert.equal(await readFile(join(root, 'A.md'), 'utf8'), `---\nwiedervorlage: ${TODAY}\n---\nText\n`);
  assert.deepEqual(h.again().map((x) => x.path), ['A.md']);
  await h.againOn('A.md', null);
  assert.equal(h.again().length, 0);
  await h.againOn('A.md', TODAY);
  await h.setAppearance({ again: false });
  assert.deepEqual(h.again(), []);
});

test('what falls due between the first start and the first look is said', async (t) => {
  let home: Home | null = null;
  // Before the folder goes.
  t.after(() => home?.stop());
  const dir = await temp(t);
  const root = join(dir, 'n');
  home = await Home.start(join(dir, 'daten'), { seal: (s) => s, open: (s) => s }, { schedule: false });
  const due = new Date(Math.ceil((Date.now() + 1) / 60_000) * 60_000);
  const two = (n: number): string => String(n).padStart(2, '0');
  await put(root, { 'a.md': `- [ ] Herd ⏰ ${due.getFullYear()}-${two(due.getMonth() + 1)}-${two(due.getDate())} ${two(due.getHours())}:${two(due.getMinutes())}\n` });
  await home.openVault(root);
  const said: string[] = [];
  home.on('remind', (r) => said.push(r.body));
  await home.remind(due.getTime() + 5000);
  await home.remind(due.getTime() + 25_000);
  assert.deepEqual(said, ['Herd']);
});
