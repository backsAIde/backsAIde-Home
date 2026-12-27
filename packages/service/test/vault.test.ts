import assert from 'node:assert/strict';
import { readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkPath, History, HomeError, Vault } from '../src/index.js';
import { put, sums, temp } from './util.js';

const code = (c: string) => (e: unknown): boolean => e instanceof HomeError && e.code === c;

test('opening a vault changes no byte in it', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': '# A\r\n[[B]]\r\n', 'Ordner/B.md': '\ufeffText #tag', 'bild.png': new Uint8Array([1, 2, 3]), 'alt.md': new Uint8Array([0xff, 0xfe, 0xe4]), '.obsidian/app.json': '{}' });
  const before = await sums(root);
  const v = await Vault.open(root);
  await v.read('A');
  await v.rescan();
  v.index.backlinks('Ordner/B.md');
  await v.close();
  assert.deepEqual(await sums(root), before);
  assert.ok(v.unreadable.has('alt.md'));
  assert.equal(v.has('.obsidian/app.json'), false);
});

test('saving keeps line endings and byte order mark', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': '\ufeffeins\r\nzwei\r\n' });
  const v = await Vault.open(root, null, { watch: false });
  const n = await v.read('A.md');
  assert.equal(n.text, 'eins\nzwei\n');
  await v.write('A.md', 'eins\nzwei\ndrei\n', n.hash);
  assert.equal(await readFile(join(root, 'A.md'), 'utf8'), '\ufeffeins\r\nzwei\r\ndrei\r\n');
});

test('a file that is not UTF-8 is never written', async (t) => {
  const root = await temp(t);
  await put(root, { 'alt.md': new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c]) });
  const v = await Vault.open(root, null, { watch: false });
  await assert.rejects(v.read('alt.md'), code('not_text'));
  await assert.rejects(v.write('alt.md', 'x', 'nix'), code('not_text'));
  assert.deepEqual([...(await readFile(join(root, 'alt.md')))], [0x4d, 0xfc, 0x6c, 0x6c]);
});

test('changes from two sides are put together, contradictions refused', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': 'eins\nzwei\ndrei\nvier\n' });
  const v = await Vault.open(root, new History(await temp(t)), { watch: false });
  const n = await v.read('A.md');
  await writeFile(join(root, 'A.md'), 'EINS\nzwei\ndrei\nvier\n');
  const r = await v.write('A.md', 'eins\nzwei\ndrei\nVIER\n', n.hash);
  assert.equal(r.merged, true);
  assert.equal(r.text, 'EINS\nzwei\ndrei\nVIER\n');
  await writeFile(join(root, 'A.md'), 'anders\nzwei\ndrei\nVIER\n');
  await assert.rejects(v.write('A.md', 'neu\nzwei\ndrei\nVIER\n', r.hash), code('conflict'));
  assert.match(await readFile(join(root, 'A.md'), 'utf8'), /^anders/);
});

test('a new note never replaces an existing one, whatever the spelling', async (t) => {
  const root = await temp(t);
  await put(root, { 'Notiz.md': 'alt' });
  const v = await Vault.open(root, null, { watch: false });
  await assert.rejects(v.write('notiz', 'neu', null), code('exists'));
  assert.equal(await readFile(join(root, 'Notiz.md'), 'utf8'), 'alt');
});

test('paths never leave the vault', async (t) => {
  const root = await temp(t);
  const outside = await temp(t);
  await put(outside, { 'geheim.md': 'x' });
  for (const p of ['../a.md', 'a/../../b.md', 'C:/x.md', 'a\\b.md', '.obsidian/x.md', 'con.md', 'a/nul', 'x./b.md', 'a\u0000b', '', '//']) assert.throws(() => checkPath(p), code('invalid_path'), p);
  await symlink(outside, join(root, 'raus'), 'junction');
  const v = await Vault.open(root, null, { watch: false });
  assert.equal(v.has('raus/geheim.md'), false);
  await assert.rejects(v.read('raus/geheim.md'), code('invalid_path'));
  await assert.rejects(v.write('raus/neu.md', 'x', null), code('invalid_path'));
  await assert.rejects(v.addAttachment('raus', 'a.png', new Uint8Array(1)), code('invalid_path'));
  assert.deepEqual(Object.keys(await sums(outside)), ['geheim.md']);
});

test('renaming corrects links and leaves everything else alone', async (t) => {
  const root = await temp(t);
  await put(root, {
    'Alt.md': 'Bild: ![x](./Bilder/a%20b.png) und [[#Kopf]]',
    'Bilder/a b.png': 'p',
    'Quelle.md': '---\nsiehe: "[[Alt]]"\n---\n[[Alt|Text]] ![[Alt#Kopf]] [m](Alt.md#Kopf)\n```\n[[Alt]]\n```\n',
    'Fremd.md': '[[Anderes]]\r\n',
  });
  const v = await Vault.open(root, null, { watch: false });
  const r = await v.move('Alt.md', 'Tief/Neu');
  assert.equal(r.path, 'Tief/Neu.md');
  assert.deepEqual(r.failed, []);
  assert.equal((await v.read('Quelle.md')).text, '---\nsiehe: "[[Neu]]"\n---\n[[Neu|Text]] ![[Neu#Kopf]] [m](Tief/Neu.md#Kopf)\n```\n[[Alt]]\n```\n');
  assert.equal((await v.read('Tief/Neu.md')).text, 'Bild: ![x](../Bilder/a%20b.png) und [[#Kopf]]');
  assert.equal(await readFile(join(root, 'Fremd.md'), 'utf8'), '[[Anderes]]\r\n');
  assert.deepEqual(v.index.backlinks('Tief/Neu.md').map((b) => b.path), ['Quelle.md', 'Quelle.md']);
});

test('folders move with everything in them, case-only renames work', async (t) => {
  const root = await temp(t);
  await put(root, { 'a/x.md': '[[y]]', 'a/tief/y.md': 'y', 'z.md': '[[a/tief/y]]' });
  const v = await Vault.open(root, null, { watch: false });
  await v.move('a', 'b/c');
  assert.deepEqual([...v.files.keys()].sort(), ['b/c/tief/y.md', 'b/c/x.md', 'z.md']);
  assert.equal(v.index.resolve((await v.read('z.md')).text.slice(2, -2), 'z.md'), 'b/c/tief/y.md');
  await assert.rejects(v.move('b', 'b/c/d'), code('invalid_path'));
  await v.move('z.md', 'Z.md');
  assert.ok(v.files.has('Z.md'));
  assert.deepEqual(await v.rescan(), []);
});

test('deleting goes to the bin and can be undone', async (t) => {
  const root = await temp(t);
  await put(root, { 'o/A.md': 'eins', 'A.md': 'zwei' });
  const v = await Vault.open(root, null, { watch: false });
  const a = await v.trash('A.md');
  const b = await v.trash('o/A.md');
  assert.notEqual(a, b);
  assert.equal(v.has('A.md'), false);
  assert.equal(await v.untrash(b, 'o/A.md'), 'o/A.md');
  assert.equal((await v.read('o/A.md')).text, 'eins');
  await assert.rejects(v.untrash('.trash/../o/A.md', 'x.md'), code('invalid_path'));
});

test('a change by another program is noticed', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': 'alt' });
  const v = await Vault.open(root);
  t.after(() => v.close());
  const seen = new Promise<string[]>((r) => v.on('change', (c) => c.origin === 'outside' && r(c.paths)));
  await new Promise((r) => setTimeout(r, 100));
  await writeFile(join(root, 'A.md'), 'von aussen');
  assert.deepEqual(await seen, ['A.md']);
  assert.equal(v.index.search('aussen').total, 1);
});

test('where the system reports nothing the program looks by itself', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': 'alt' });
  const v = await Vault.open(root, null, { pollMs: 50 });
  t.after(() => v.close());
  // This is what a network drive does.
  (v as unknown as { watcher: { emit(e: string, x: Error): void } }).watcher.emit('error', new Error('UNKNOWN: unknown error, watch'));
  for (const text of ['von aussen', 'noch einmal von aussen']) {
    const seen = new Promise<string[]>((r) => v.once('change', (c) => r(c.paths)));
    await writeFile(join(root, 'A.md'), text);
    assert.deepEqual(await seen, ['A.md']);
  }
});

test('only the reported files are looked at, folders and other spellings lead to a full look', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': 'alt', 'B.md': 'b', 'o/C.md': '[[A]]' });
  const v = await Vault.open(root, null, { watch: false });
  const look = (...names: string[]): Promise<string[]> => (v as unknown as { look: (n: Set<string>) => Promise<string[]> }).look(new Set(names));
  await writeFile(join(root, 'A.md'), 'von aussen');
  await writeFile(join(root, 'B.md'), 'auch von aussen');
  assert.deepEqual(await look('A.md', 'o'), ['A.md']);
  assert.equal(v.index.search('auch').total, 0);
  await rm(join(root, 'A.md'));
  assert.deepEqual(await look('A.md', 'nie-da.md'), ['A.md']);
  assert.deepEqual(v.index.backlinks('A.md'), []);
  await put(root, { 'neu/D.md': 'd' });
  assert.deepEqual((await look('neu/D.md')).sort(), ['B.md', 'neu', 'neu/D.md']);
  await rm(join(root, 'neu'), { recursive: true });
  assert.deepEqual((await look('neu')).sort(), ['neu', 'neu/D.md']);
  await rm(join(root, 'B.md'));
  await writeFile(join(root, 'b.md'), 'klein');
  assert.deepEqual((await look('b.md')).sort(), ['B.md', 'b.md']);
  await writeFile(join(root, 'o/C.md'), 'ohne');
  assert.deepEqual(await look('o/C.md'), ['o/C.md']);
  await v.welcome();
  await writeFile(join(root, 'o/C.md'), 'ohne alles');
  await v.welcome();
  assert.equal(v.index.search('alles').total, 0);
  await v.welcome(Date.now() + 61_000);
  assert.equal(v.index.search('alles').total, 1);
});

test('links stay right while a note is typed in', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': 'a', 'B.md': '[[A]]', 'C.md': 'c' });
  const v = await Vault.open(root, null, { watch: false });
  const from = (p: string): string[] => v.index.backlinks(p).map((b) => `${b.path}:${b.line}`);
  assert.deepEqual(from('A.md'), ['B.md:0']);
  const n = await v.write('B.md', 'davor\n[[A]]', (await v.read('B.md')).hash);
  assert.deepEqual(from('A.md'), ['B.md:1']);
  await v.write('B.md', 'davor\n[[C]]', n.hash);
  assert.deepEqual(from('A.md'), []);
  assert.deepEqual(from('C.md'), ['B.md:1']);
});

test('the history keeps earlier states', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': 'eins' });
  const h = new History(await temp(t));
  const v = await Vault.open(root, h, { watch: false });
  let n = await v.read('A.md');
  n = await v.write('A.md', 'zwei', n.hash);
  await v.write('A.md', 'drei', n.hash);
  const list = await h.list('A.md');
  assert.equal(list.length, 1);
  assert.equal(await h.read('A.md', list[0]?.id ?? ''), 'eins');
  await v.move('A.md', 'B.md');
  assert.equal((await h.list('B.md')).length, 1);
  await assert.rejects(h.read('B.md', '../../x'), code('invalid_input'));
});

test('an attachment never replaces another file', async (t) => {
  const root = await temp(t);
  const v = await Vault.open(root, null, { watch: false });
  assert.equal(await v.addAttachment('Anhänge', 'b.png', new Uint8Array([1])), 'Anhänge/b.png');
  assert.equal(await v.addAttachment('Anhänge', 'b.png', new Uint8Array([1])), 'Anhänge/b.png');
  assert.equal(await v.addAttachment('Anhänge', 'b.png', new Uint8Array([2])), 'Anhänge/b 2.png');
});

test('a file nobody has told the program about is never replaced', async (t) => {
  const root = await temp(t);
  await put(root, { 'A.md': 'eins', 'C.md': 'drei' });
  const v = await Vault.open(root, null, { watch: false });
  const bin = await v.trash('C.md');
  // Another program writes, and no notice of it has arrived yet.
  await put(root, { 'B.md': 'fremd', 'C.md': 'fremd', 'x.png': 'fremd' });
  await assert.rejects(v.move('A.md', 'B.md'), code('exists'));
  assert.equal(await v.untrash(bin, 'C.md'), 'C 2.md');
  assert.equal(await v.addAttachment('', 'x.png', new Uint8Array([1])), 'x 2.png');
  for (const f of ['B.md', 'C.md', 'x.png']) assert.equal(await readFile(join(root, f), 'utf8'), 'fremd', f);
});

test('an earlier state goes back byte for byte, also right after the note was deleted elsewhere', async (t) => {
  const root = await temp(t);
  const crlf = Buffer.from('\uFEFFeins\r\nzwei');
  const latin = Buffer.from('Umlaut \xe4', 'latin1');
  await put(root, { 'A.md': 'neu', 'B.md': 'neu' });
  const h = new History(await temp(t));
  const v = await Vault.open(root, h, { watch: false });
  await v.putBack('A.md', crlf);
  assert.deepEqual(await readFile(join(root, 'A.md')), crlf);
  assert.equal((await h.list('A.md')).length, 1);
  await rm(join(root, 'B.md'));
  await v.putBack('B.md', latin);
  assert.deepEqual(await readFile(join(root, 'B.md')), latin);
});

test('while a whole backup is put back, no save comes in between', async (t) => {
  const root = await temp(t);
  await put(root, { 'a.md': 'alt' });
  const v = await Vault.open(root, null, { watch: false });
  const n = await v.read('a.md');
  const order: string[] = [];
  let save: Promise<unknown> = Promise.resolve();
  await v.exclusive(async () => {
    save = v.write('a.md', 'getippt', n.hash).then(() => order.push('save'), () => order.push('refused'));
    await new Promise((r) => setTimeout(r, 50));
    await put(root, { 'neu/b.md': 'b' });
    order.push('restore');
  });
  assert.equal(v.has('neu/b.md'), true);
  await save;
  assert.deepEqual(order, ['restore', 'save']);
  await v.close();
});
