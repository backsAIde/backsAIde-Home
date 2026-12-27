import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Meaning, parts, Vault } from '../src/index.js';
import { put, sums, temp } from './util.js';

/** Stands for the language model: a text is about the things whose words it uses. */
const THINGS = [/reise|flug|urlaub|lissabon/i, /heizung|monteur|handwerker|kessel/i, /kuchen|backen|butter/i];
const until = async (fn: () => boolean): Promise<void> => {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail('waited too long');
};
async function setup(t: TestContext, files: Record<string, string>) {
  const opened: { close: () => Promise<void> }[] = [];
  t.after(async () => {
    for (const x of opened.reverse()) await x.close();
  });
  const dir = await temp(t);
  const root = join(dir, 'n');
  await put(root, files);
  const by = {
    asked: [] as string[],
    stopped: 0,
    broken: false,
    embed: async (texts: string[]): Promise<number[][]> => {
      if (by.broken) throw new Error('no');
      if (texts.length < 9) by.asked.push(...texts);
      return texts.map((x) => [...THINGS.map((r) => (r.test(x) ? 1 : 0)), 0.1]);
    },
    stop: async (): Promise<void> => void by.stopped++,
  };
  const start = async (at = root) => {
    const v = await Vault.open(at);
    const m = new Meaning(join(dir, 'daten'), by, 0);
    opened.push(v, m);
    v.on('change', () => m.look());
    await m.open('eins', v);
    return { v, m };
  };
  return { dir, root, by, start };
}
const FILES = { 'Portugal.md': '---\ntyp: x\n---\nFlug nach Lissabon\n', 'Heizung.md': 'Der Monteur war da\n', 'Meer.md': 'Reise ans Wasser\n', 'Omas Rezept.md': '200 g Butter\n' };

test('notes are found by what they are about, similar ones too, and the vault stays as it is', async (t) => {
  const { root, by, start } = await setup(t, FILES);
  const before = await sums(root);
  const { m } = await start();
  await until(() => m.state().done === 4);
  assert.deepEqual((await m.search('Urlaub', 9)).map((h) => h.path).sort(), ['Meer.md', 'Portugal.md']);
  assert.deepEqual((await m.search('Handwerker', 9)).map((h) => h.path), ['Heizung.md']);
  assert.deepEqual(m.similar('Portugal.md', 9).map((h) => h.path), ['Meer.md']);
  assert.deepEqual(m.similar('fehlt.md', 9), []);
  const n = by.asked.length;
  await m.search('Urlaub', 9);
  assert.equal(by.asked.length, n, 'asked once');
  assert.deepEqual([await m.search('tag:#x', 9), await m.search('ab', 9)], [[], []]);
  assert.ok(by.asked.some((x) => x === 'title: Portugal | text: Flug nach Lissabon'), 'without the properties');
  assert.deepEqual(await sums(root), before);
});

test('only new text is read: not after a start or a move, and only the part that changed', async (t) => {
  const long = Array.from({ length: 6 }, (_, i) => `Absatz ${i} ${'wort '.repeat(120)}`).join('\n\n');
  const { root, by, start } = await setup(t, { ...FILES, 'lang.md': long });
  const one = await start();
  await until(() => one.m.state().done === 5);
  await one.m.close();
  await one.v.close();
  await rename(join(root, 'Meer.md'), join(root, 'Garten.md'));
  await put(root, { 'Sub/Portugal.md': FILES['Portugal.md'] });
  const n = by.asked.length;
  const two = await start();
  await until(() => two.m.state().done === 6);
  assert.deepEqual(by.asked.slice(n), ['title: Garten | text: Reise ans Wasser'], 'the title belongs to it');
  const note = await two.v.read('lang.md');
  await two.v.write('lang.md', `${note.text}\n\nFlug`, note.hash);
  await until(() => two.m.state().done === 6);
  assert.equal(by.asked.length, n + 2);
});

test('with many notes what all have in common does not count', async (t) => {
  const { start } = await setup(t, { ...FILES, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`x${i}.md`, `Heizung ${i}`])) });
  const { m } = await start();
  await until(() => m.state().done === 24);
  assert.deepEqual((await m.search('Urlaub', 9)).map((h) => h.path).sort(), ['Meer.md', 'Portugal.md']);
  assert.deepEqual(m.similar('Portugal.md', 9).map((h) => h.path), ['Meer.md']);
});

test('when the model does not answer it is not asked in a circle, and later it goes on', async (t) => {
  const { root, by, start } = await setup(t, FILES);
  by.broken = true;
  const said = console.error;
  console.error = () => undefined;
  t.after(() => (console.error = said));
  const { v, m } = await start();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(m.state().done, 0);
  by.broken = false;
  await put(root, { 'neu.md': 'x' });
  await v.rescan();
  await until(() => m.state().done === 5);
});

test('dropped nothing is left, neither the file nor the program', async (t) => {
  const { dir, by, start } = await setup(t, FILES);
  const { m } = await start();
  await until(() => m.state().done === 4 && existsSync(join(dir, 'daten', 'eins.json')));
  const n = by.stopped;
  await m.drop();
  assert.equal(existsSync(join(dir, 'daten')), false);
  assert.ok(by.stopped > n);
  assert.deepEqual(await m.search('Urlaub', 9), []);
});

test('a note is parted at paragraphs and sentences, and nothing of it is lost', () => {
  assert.deepEqual(parts(''), []);
  assert.deepEqual(parts('---\na: b\n---\n'), []);
  assert.deepEqual(parts('eins\n\nzwei'), ['eins\n\nzwei']);
  const text = `${'Ein Satz mit Wörtern. '.repeat(200)}\n\n${'x'.repeat(2500)}\n\nEnde`;
  const p = parts(text);
  assert.ok(p.every((x) => x.length <= 904), String(Math.max(...p.map((x) => x.length))));
  assert.equal(p.join('').replace(/\s/g, ''), text.replace(/\s/g, ''));
  assert.ok(p[0]?.endsWith('.'));
});
