import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { dispatch, Home, wordsOf } from '../src/index.js';
import { put, sums, temp } from './util.js';

const box = { seal: (s: string) => s, open: (s: string) => s };
const until = async (fn: () => boolean | Promise<boolean>): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail('waited too long');
};

/** The bytes of a file stand for its text; "bad" is a damaged one. */
async function setup(t: TestContext, files: Record<string, string>) {
  const homes: Home[] = [];
  // Before the folder goes.
  t.after(() => Promise.all(homes.map((h) => h.stop())));
  const dir = await temp(t);
  const root = join(dir, 'notizen');
  await put(root, files);
  const read: string[] = [];
  const start = async () => {
    const h = await Home.start(join(dir, 'daten'), box, {
      schedule: false,
      readText: async (b, pdf) => {
        const s = new TextDecoder().decode(b);
        read.push(`${pdf ? 'pdf' : 'bild'} ${s.slice(0, 12)}`);
        if (s.startsWith('bad')) throw new Error('damaged');
        return s;
      },
    });
    homes.push(h);
    return h;
  };
  const home = await start();
  await home.openVault(root);
  const done = (h = home) => until(() => h.textState().all > 0 && h.textState().done === h.textState().all);
  return { dir, root, home, read, start, done };
}

test('the words of pictures and PDFs are found, with page and note, and nothing is written into the vault', async (t) => {
  const { root, home, dir, done } = await setup(t, {
    'Haus.md': 'Die Rechnung: ![[Scan.pdf]]\n',
    'Scan.pdf': 'Deckblatt\fSehr geehrte Damen,\ndie Wärmepumpe ist\nfallıg am Montag\fEnde',
    'Bild.png': 'WÄRMEPUMPE im Keller',
    'kaputt.jpg': 'bad',
    'Ton.mp3': 'Wärmepumpe',
  });
  const before = await sums(root);
  await done();
  const s = home.search('wärmepumpe', 'relevance', 50).texts;
  assert.deepEqual(s.map((x) => [x.path, x.page, x.note]).sort(), [['Bild.png', 0, null], ['Scan.pdf', 2, 'Haus.md']]);
  const pdf = s.find((x) => x.page === 2);
  assert.deepEqual(pdf?.ranges.map(([a, b]) => pdf.text.slice(a, b)), ['Wärmepumpe']);
  assert.ok(!pdf?.text.includes('Deckblatt') && !pdf?.text.includes('Ende'), 'stays on the page');
  assert.deepEqual(home.search('"ist fällig"', 'relevance', 50).texts.map((x) => x.path), ['Scan.pdf'], 'a phrase goes over the end of a line');
  assert.deepEqual(home.search('fällig wärme', 'relevance', 50).texts.map((x) => x.path), ['Scan.pdf'], 'lost dots do not matter');
  assert.deepEqual(home.search('wärmepumpe tag:#x', 'relevance', 50).texts, []);
  assert.equal(home.textOf('Bild.png'), 'WÄRMEPUMPE im Keller');
  assert.deepEqual(await sums(root), before);
  assert.ok(existsSync(join(dir, 'daten', 'texte')));
});

test('each file is read once: after a start, a move and a change only what is new', async (t) => {
  const { root, home, read, start, done } = await setup(t, { 'a.png': 'eins', 'b.png': 'bad zwei', 'Alt/c.pdf': 'drei' });
  await done();
  assert.equal(read.length, 3, 'the damaged one once too');
  await home.stop();
  await rename(join(root, 'Alt', 'c.pdf'), join(root, 'c.pdf'));
  await writeFile(join(root, 'a.png'), 'eins neu');
  await utimes(join(root, 'a.png'), new Date(), new Date(Date.now() + 5000));
  await rm(join(root, 'b.png'));
  const again = await start();
  await until(() => again.textState().all === 2 && again.textState().done === 2);
  assert.deepEqual(read.slice(3), ['bild eins neu']);
  assert.deepEqual(again.search('drei', 'relevance', 9).texts.map((x) => x.path), ['c.pdf']);
  await put(root, { 'd.png': 'vier' });
  await again.vault.rescan();
  await until(() => again.search('vier', 'relevance', 9).texts.length === 1);
});

test('switched off nothing is kept, locked nothing is read or told', async (t) => {
  const { root, home, dir, read, done } = await setup(t, { 'a.png': 'geheim' });
  await done();
  await home.setNotes({ readFiles: false });
  assert.equal(existsSync(join(dir, 'daten', 'texte')), false);
  assert.deepEqual(home.search('geheim', 'relevance', 9).texts, []);
  await home.setNotes({ readFiles: true });
  await until(() => home.search('geheim', 'relevance', 9).texts.length === 1);
  await home.setPassword('', '1234');
  home.lock();
  const n = read.length;
  await put(root, { 'b.png': 'neu' });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(read.length, n);
  await assert.rejects(dispatch(home, 'textOf', ['a.png']), /gesperrt/);
  await home.unlock('1234');
  await until(() => read.length > n);
  assert.match(await readFile(join(root, 'a.png'), 'utf8'), /geheim/);
});

test('two vaults in quick turns, and off while it still opens: nothing gets mixed, nothing starts again', async (t) => {
  const { root, home, dir, done } = await setup(t, { 'a.png': 'aus dem ersten' });
  await done();
  const other = join(dir, 'zweiter');
  await put(other, { 'a.png': 'aus dem zweiten' });
  for (const r of [other, root, other]) await home.openVault(r);
  await done();
  assert.equal(home.textOf('a.png'), 'aus dem zweiten');
  await home.openVault(root);
  await done();
  assert.equal(home.textOf('a.png'), 'aus dem ersten');
  await home.openVault(other);
  await home.setNotes({ readFiles: false });
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(home.textState().all, 0);
  assert.equal(existsSync(join(dir, 'daten', 'texte')), false);
});

test('what cannot be fetched counts as unread and is tried again later', async (t) => {
  const { root, home, done } = await setup(t, { 'a.png': 'eins' });
  await done();
  const real = home.vault.bytes.bind(home.vault);
  home.vault.bytes = () => Promise.reject(new Error('EIO'));
  await put(root, { 'b.png': 'zwei' });
  await home.vault.rescan();
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual([home.textState().done, home.textState().all], [1, 2]);
  home.vault.bytes = real;
  await home.setNotes({ readFiles: false });
  await home.setNotes({ readFiles: true });
  await done();
  assert.equal(home.textOf('b.png'), 'zwei');
});

test('twins that both moved are read again rather than mistaken for each other', async (t) => {
  const { root, home, read, start, done } = await setup(t, { 'a.png': 'eins', 'b.png': 'zwei' });
  const same = new Date(1_700_000_000_000);
  for (const n of ['a.png', 'b.png']) await utimes(join(root, n), same, same);
  await home.vault.rescan();
  await done();
  await home.stop();
  await rename(join(root, 'a.png'), join(root, 'y.png'));
  await rename(join(root, 'b.png'), join(root, 'x.png'));
  const n = read.length;
  const again = await start();
  await done(again);
  assert.equal(read.length, n + 2);
  assert.deepEqual([again.textOf('y.png'), again.textOf('x.png')], ['eins', 'zwei']);
});

test('what only notes can answer is not asked of pictures', () => {
  assert.deepEqual(wordsOf('Kauf Vertrag'), ['kauf', 'vertrag']);
  assert.deepEqual(wordsOf('"Haus am See" 10:30'), ['haus am see', '10:30']);
  for (const q of ['tag:#x', 'a -b', '(a OR b)', 'x OR y', '/re/', '[status:offen]', 'a', '']) assert.equal(wordsOf(q), null, q);
});
