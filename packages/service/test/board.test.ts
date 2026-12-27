import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { readBoard } from '@backsaide/core';
import { Home } from '../src/index.js';
import { put, sums, temp } from './util.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" data-backsaide="1" width="1" height="1"></svg>';
async function setup(t: TestContext, files: Record<string, string>) {
  let home: Home | null = null;
  t.after(() => home?.stop());
  const dir = await temp(t);
  const root = join(dir, 'n');
  await put(root, files);
  home = await Home.start(join(dir, 'daten'), { seal: (s) => s, open: (s) => s }, { schedule: false });
  await home.openVault(root);
  return { home, root };
}
const BOARD = '{"nodes":[{"id":"a","type":"file","file":"Garten.md","x":0,"y":0,"width":9,"height":9},{"id":"b","type":"text","text":"Pumpe bei [[Garten]] färben","x":0,"y":0,"width":9,"height":9}],"edges":[]}';

test('a board stands among the notes, is found by what is on it, and only looking changes nothing', async (t) => {
  const { home, root } = await setup(t, { 'Garten.md': 'x\n', 'Plan.canvas': BOARD, 'kaputt.canvas': '{', 'Bild.png': 'p' });
  const before = await sums(root);
  const l = home.list();
  assert.deepEqual(l.notes.map((n) => [n.title, n.board]).sort(), [['Garten', false], ['Plan', true], ['kaputt', true]]);
  assert.match(l.notes.find((n) => n.path === 'Plan.canvas')?.preview ?? '', /Garten.*Pumpe/);
  assert.deepEqual(l.files.map((f) => f.path), ['Bild.png']);
  const find = (q: string): string[] => home.search(q, 'relevance', 9).hits.map((h) => h.path);
  assert.deepEqual([find('Pumpe'), find('färben'), find('width'), find('nodes')], [['Plan.canvas'], ['Plan.canvas'], [], []]);
  assert.ok(home.search('Plan', 'relevance', 9).names.includes('Plan.canvas'));
  assert.deepEqual(home.vault.index.backlinks('Garten.md').map((b) => [b.path, b.text]), [['Plan.canvas', 'Liegt auf dieser Pinnwand']]);
  assert.deepEqual(await sums(root), before);
});

test('cards and links on a board follow a note that moves', async (t) => {
  const { home, root } = await setup(t, { 'Garten.md': 'x\n', 'Plan.canvas': BOARD });
  await home.move('Garten.md', 'Haus/Beet.md');
  const b = readBoard(await readFile(join(root, 'Plan.canvas'), 'utf8'));
  assert.deepEqual([b.nodes[0]?.file, b.nodes[1]?.text], ['Haus/Beet.md', 'Pumpe bei [[Beet]] färben']);
});

test('two versions of a board are never put together line by line', async (t) => {
  const { home, root } = await setup(t, { 'Plan.canvas': BOARD });
  const n = await home.vault.read('Plan.canvas');
  await put(root, { 'Plan.canvas': BOARD.replace('Pumpe', 'Ventil') });
  await home.vault.rescan();
  await assert.rejects(home.vault.write('Plan.canvas', `${BOARD}\n`, n.hash), /woanders geändert/);
  const made = await home.newBoard('', 'Plan');
  assert.equal(made.path, 'Plan 2.canvas');
  await assert.rejects(home.appendLine('Plan.canvas', 'x'), /nur bei Notizen/);
});

test('a drawing is kept, changed in place, and foreign pictures stay as they are', async (t) => {
  const { home, root } = await setup(t, { 'a.md': 'x', 'fremd.svg': '<svg><path d="M0 0"/></svg>' });
  const path = await home.drawing('a.md', null, SVG);
  assert.match(path, /^Anhänge\/Zeichnung .+\.svg$/);
  const next = SVG.replace('width="1"', 'width="2"');
  assert.equal(await home.drawing('a.md', path, next), path);
  assert.equal(await readFile(join(root, path), 'utf8'), next);
  assert.equal((await home.history(path)).length, 1, 'the one before is in the history');
  assert.equal(await home.drawingOf(path), next);
  assert.equal(await home.drawingOf('fremd.svg'), null);
  await assert.rejects(home.drawing('a.md', 'fremd.svg', SVG), /anderes Programm/);
  await assert.rejects(home.drawing('a.md', null, '<svg onload="x">'), /keine Zeichnung/);
});
