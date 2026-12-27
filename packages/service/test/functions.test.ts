import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { dispatch, Home, HomeError, later, latest, signedSum, Updates, type SecretBox, type WebGet } from '../src/index.js';
import { put, sums, temp } from './util.js';

const box: SecretBox = { seal: (s) => s, open: (s) => s };
const code = (c: string) => (e: unknown): boolean => e instanceof HomeError && e.code === c;
async function open(t: TestContext, files: Record<string, string | Uint8Array>): Promise<{ h: Home; v: string; data: string }> {
  // Ended before its folder is cleared away.
  let h: Home | null = null;
  t.after(() => h?.stop());
  const dir = await temp(t);
  const [v, data] = [join(dir, 'Notizen'), join(dir, 'daten')];
  await mkdir(v);
  await put(v, files);
  h = await Home.start(data, box, { schedule: false });
  await h.openVault(v);
  return { h, v, data };
}
const without = (s: Record<string, string>, ...names: string[]): Record<string, string> => Object.fromEntries(Object.entries(s).filter(([p]) => !names.includes(p) && !p.startsWith('.trash/')));

test('settings of an earlier version get the new switches, and nothing else changes', async (t) => {
  const dir = await temp(t);
  await mkdir(join(dir, 'daten'));
  await writeFile(join(dir, 'daten', 'einstellungen.json'), JSON.stringify({ version: 1, appearance: { colour: 'blau', noteSize: 18 }, notes: { newNotes: 'Neu', relink: false }, functions: { tree: 'ja', slash: false } }));
  const h = await Home.start(join(dir, 'daten'), box, { schedule: false });
  const s = h.state().settings;
  assert.deepEqual([s.appearance.colour, s.appearance.noteSize, s.notes.newNotes, s.notes.relink, s.notes.opens], ['blau', 18, 'Neu', false, 'zuletzt']);
  assert.deepEqual(s.functions, { tree: true, preview: true, slash: false, parts: true, footnotes: true, outgoing: true, fold: false, lineNumbers: false, guides: false, narrow: false, snap: false, orphans: false });
  assert.deepEqual(s.updates, { daily: false, last: 0 }, 'nobody is asked for a new version unless the person wants it');
  await dispatch(h, 'setFunctions', [{ tree: false, fremd: true }]);
  assert.equal(h.state().settings.functions.tree, false);
  assert.ok(!('fremd' in h.state().settings.functions));
  await assert.rejects(dispatch(h, 'setFunctions', [{ tree: 1 }]), code('invalid_input'));
  await h.stop();
});

test('no switch touches a note', async (t) => {
  const { h, v } = await open(t, { 'a.md': '# A\r\n[[b]]\r\n', 'O/b.md': 'b[^1]\n\n[^1]: x', 'O/Bild.png': 'x' });
  const before = await sums(v);
  for (const on of [false, true]) await h.setFunctions(Object.fromEntries(Object.keys(h.state().settings.functions).map((k) => [k, on])));
  await h.setTree({ open: true, width: 9999, folders: ['O', 'weg'] });
  await h.setIgnored(['O', 'weg']);
  assert.deepEqual(h.state().vault?.tree, { open: true, width: 560, sort: 'name-asc', folders: ['O'] });
  assert.deepEqual(h.state().vault?.ignored, ['O']);
  await h.move('O', 'P');
  assert.deepEqual([h.state().vault?.tree.folders, h.state().vault?.ignored], [['P'], ['P']], 'they follow the folder');
  await h.move('P', 'O');
  assert.deepEqual(await sums(v), before);
});

test('a part goes into a note of its own, and back again', async (t) => {
  const { h, v } = await open(t, { 'O/Haus.md': 'Oben\r\n\r\n## Dach\r\nrot\r\n', 'O/Dach.md': 'schon da', 'x.md': 'x' });
  const before = await sums(v);
  const n = await h.vault.read('O/Haus.md');
  const at = n.text.indexOf('## Dach');
  await assert.rejects(h.splitNote('O/Haus.md', '0'.repeat(64), at, n.text.length, 'Dach'), code('conflict'));
  await assert.rejects(h.splitNote('O/Haus.md', n.hash, 4, 6, 'Dach'), code('invalid_input'));
  assert.deepEqual(await sums(v), before, 'refused means nothing happened');
  const r = await h.splitNote('O/Haus.md', n.hash, at, n.text.length, 'Dach');
  assert.equal(r.path, 'O/Dach 2.md');
  assert.equal(await readFile(join(v, 'O/Dach 2.md'), 'utf8'), '## Dach\nrot\n');
  assert.equal(await readFile(join(v, 'O/Haus.md'), 'utf8'), 'Oben\r\n\r\n[[Dach 2]]\r\n', 'the note keeps its line endings');
  assert.deepEqual(without(await sums(v), 'O/Haus.md', 'O/Dach 2.md'), without(before, 'O/Haus.md'));
  assert.ok((await h.history('O/Haus.md')).length > 0);
  await h.stepBack(r.step);
  assert.deepEqual(without(await sums(v)), before);
  await assert.rejects(h.stepBack(r.step), code('not_found'), 'only once');
});

test('two notes become one, links follow, and all of it can be taken back', async (t) => {
  const { h, v } = await open(t, {
    'A/Alt.md': '---\ntags: [x]\n---\nText [[Bild.png]] und [[Alt]] und [[Nah]]\n',
    'A/Nah.md': 'nah', 'B/Nah.md': 'anderes nah', 'A/Bild.png': 'bild',
    'B/Ziel.md': 'Ziel mit [[Alt]]\n',
    'C/Leser.md': 'liest [[Alt#Teil|den alten]] und [so](../A/Alt.md)\n',
    'C/Fremd.md': 'nichts davon',
    'Wand.canvas': JSON.stringify({ nodes: [{ id: 'a', type: 'file', file: 'A/Alt.md', x: 0, y: 0, width: 10, height: 10 }], edges: [] }),
  });
  const before = await sums(v);
  await assert.rejects(h.joinNote('A/Alt.md', 'A/Alt.md'), code('invalid_input'));
  await assert.rejects(h.joinNote('A/Alt.md', 'Wand.canvas'), code('invalid_input'));
  assert.deepEqual(await sums(v), before);
  const r = await h.joinNote('A/Alt.md', 'B/Ziel.md');
  assert.deepEqual([r.path, r.relinked, r.failed], ['B/Ziel.md', 2, 0]);
  const text = await readFile(join(v, 'B/Ziel.md'), 'utf8');
  assert.equal(text, '---\ntags: [x]\n---\nZiel mit [[Ziel]]\n\nText [[Bild.png]] und [[Ziel]] und [[A/Nah]]\n', 'a link that would now mean another note is corrected');
  assert.equal(await readFile(join(v, 'C/Leser.md'), 'utf8'), 'liest [[Ziel#Teil|den alten]] und [so](../B/Ziel.md)\n');
  assert.match(await readFile(join(v, 'Wand.canvas'), 'utf8'), /B\/Ziel\.md/);
  assert.deepEqual(await readdir(join(v, '.trash')), ['Alt.md']);
  assert.equal((await h.binList())[0]?.from, 'A/Alt.md');
  const after = await sums(v);
  for (const p of ['A/Nah.md', 'B/Nah.md', 'A/Bild.png', 'C/Fremd.md']) assert.equal(after[p], before[p], p);
  await h.stepBack(r.step);
  assert.deepEqual(await sums(v), before);
});

test('a merge that breaks off half way leaves everything as it was', async (t) => {
  // The bin cannot be made: its place is taken by a file.
  const { h, v } = await open(t, { 'a.md': '\uFEFFa\r\nx', 'b.md': 'b\r\n', 'c.md': '[[a]]', '.trash': 'im Weg' });
  const before = await sums(v);
  await assert.rejects(h.joinNote('a.md', 'b.md'));
  assert.deepEqual(await sums(v), before);
  assert.equal(h.vault.index.resolve('a', 'c.md'), 'a.md');
});

test('what was changed after a merge is not undone over', async (t) => {
  const { h, v } = await open(t, { 'a.md': 'a', 'b.md': 'b' });
  const r = await h.joinNote('a.md', 'b.md');
  await writeFile(join(v, 'b.md'), 'b\n\na und mehr');
  await assert.rejects(h.stepBack(r.step), code('conflict'));
  assert.equal(await readFile(join(v, 'b.md'), 'utf8'), 'b\n\na und mehr');
});

test('links stay as they are when the person wants that', async (t) => {
  const { h, v } = await open(t, { 'a.md': 'a', 'b.md': 'b', 'c.md': '[[a]]' });
  await h.setNotes({ relink: false });
  await h.joinNote('a.md', 'b.md');
  assert.equal(await readFile(join(v, 'c.md'), 'utf8'), '[[a]]');
});

test('the look behind a link, and what is around a note', async (t) => {
  const { h, v } = await open(t, { 'Garten.md': '---\naliases: [Beet]\n---\n\n# Garten\nerde\n## Zaun\nholz\n## Tor\neisen\n', 'Haus.md': 'Am Haus liegt der garten. [[Fehlt]] [[Bild.png]]', 'Brief.md': 'Das Beet am Haus', 'Geheim/Tagebuch.md': 'Garten', 'Bild.png': 'x' });
  assert.deepEqual(h.peek('Garten', '', 'Haus.md'), { path: 'Garten.md', text: '# Garten\nerde\n## Zaun\nholz\n## Tor\neisen\n' });
  assert.equal(h.peek('Garten', '#Zaun', 'Haus.md')?.text, '## Zaun\nholz');
  assert.deepEqual([h.peek('Fehlt', '', 'Haus.md'), h.peek('Bild.png', '', 'Haus.md')], [null, null]);
  await h.setIgnored(['Geheim']);
  const g = h.around('Garten.md');
  assert.deepEqual(g.there.map((m) => [m.path, m.word]), [['Brief.md', 'Beet'], ['Haus.md', 'garten']]);
  const a = h.around('Haus.md');
  assert.deepEqual(a.to, [{ target: 'Fehlt', path: null }, { target: 'Bild.png', path: 'Bild.png' }]);
  assert.deepEqual(a.here.map((m) => [m.path, m.word]), [['Garten.md', 'garten']]);
  const m = a.here[0];
  assert.ok(m);
  await h.linkName('Haus.md', m, m.path);
  assert.equal(await readFile(join(v, 'Haus.md'), 'utf8'), 'Am Haus liegt der [[Garten|garten]]. [[Fehlt]] [[Bild.png]]');
  await assert.rejects(h.linkName('Haus.md', m, m.path), code('conflict'));
  assert.deepEqual(h.around('Haus.md').here, []);
});

test('folders that are left out', async (t) => {
  const { h } = await open(t, { 'a.md': 'Sonderwort eins', 'Archiv/b.md': 'Sonderwort zwei [[a]]', 'Archiv neu/c.md': 'Sonderwort drei [[a]]' });
  const found = (): string[] => h.search('Sonderwort', 'name-asc', 10).hits.map((x) => x.path);
  assert.equal(found().length, 3);
  await h.setIgnored(['Archiv']);
  assert.deepEqual(found(), ['a.md', 'Archiv neu/c.md']);
  assert.deepEqual(h.graph().nodes.sort(), ['Archiv neu/c.md', 'a.md']);
  assert.equal(h.graph().edges.length, 1);
  assert.equal(h.list().notes.length, 3, 'they are still there');
  assert.ok(!h.keywordPlaces('Sonderwort').some((p) => p.path === 'Archiv/b.md'));
});

test('files that only one note uses', async (t) => {
  const { h, v } = await open(t, { 'a.md': '![[nur.png]] ![[beide.png]] ![[genannt.png]] [[b]]', 'b.md': '![[beide.png]] <img src="genannt.png">', 'nur.png': '1', 'beide.png': '2', 'genannt.png': '3' });
  assert.deepEqual(h.onlyIn('a.md'), ['nur.png']);
  await writeFile(join(v, 'kaputt.md'), Buffer.from([0xff, 0xfe, 0x00]));
  await h.vault.rescan();
  assert.deepEqual(h.onlyIn('a.md'), [], 'a note that cannot be read may use it');
});

test('dates in templates are written as the person likes', async (t) => {
  const { h } = await open(t, { 'Vorlagen/x.md': '{{date}} {{time}} {{date:YYYY}}' });
  const when = new Date(2026, 11, 5, 7, 3);
  await h.setNotes({ templateDate: 'DD.MM.YYYY', templateTime: 'H[h]mm' });
  assert.match(await h.template('Vorlagen/x.md', 'a.md', when), /^05\.12\.2026 \d{1,2}h\d\d 2026$/);
  await h.setNotes({ templateDate: ' ' });
  assert.match(await h.template('Vorlagen/x.md', 'a.md', when), /^2026-12-05 /);
  await assert.rejects(h.setNotes({ templateDate: 'Y'.repeat(200) }), code('invalid_input'));
});

// ---- new versions

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const key = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const BASE = 'https://beispiel.test/';
const setup = Buffer.from('das Programm');
const NAME = 'backsAIde-Home-Setup-0.9.0.exe';
const list = Buffer.from(`${createHash('sha256').update(setup).digest('hex')}  ${NAME}\n${'0'.repeat(64)}  anderes.deb\n`);
const release = (tag: string, more: object = {}): object => ({ tag_name: tag, draft: false, prerelease: true, body: 'Neues', assets: [NAME, 'SHA256SUMS.txt', 'SHA256SUMS.txt.sig'].map((name) => ({ name, size: 12, browser_download_url: BASE + name })), ...more });

test('which version is the latest', () => {
  assert.deepEqual([later('0.10.0', '0.9.9'), later('0.9.0', '0.9.0'), later('0.8.9', '0.9.0'), later('1.0.0', '0.99.99'), later('x', '0.1.0'), later('1.0', '0.1.0')], [true, false, false, true, false, false]);
  assert.equal(latest([release('v0.8.1'), release('v0.10.0'), release('v0.11.0', { draft: true }), release('v0.9.0'), release('neu')], BASE)?.version, '0.10.0');
  assert.equal(latest([release('v0.9.0')], 'https://anderswo.test/')?.files.size, 0, 'packages from elsewhere do not count');
  for (const x of [null, {}, [null], 'x', [{ tag_name: 5 }]]) assert.equal(latest(x, BASE), null);
});

test('only what the maker signed counts', () => {
  const good = sign(null, list, privateKey).toString('base64');
  assert.equal(signedSum(list, `${good}\n`, key, NAME)?.length, 64);
  assert.equal(signedSum(list, good, key, 'fehlt.exe'), null);
  assert.equal(signedSum(Buffer.concat([list, Buffer.from(' ')]), good, key, NAME), null);
  assert.equal(signedSum(list, sign(null, list, generateKeyPairSync('ed25519').privateKey).toString('base64'), key, NAME), null);
  for (const s of ['', 'x', Buffer.alloc(64).toString('base64')]) assert.equal(signedSum(list, s, key, NAME), null);
});

test('a new version is fetched on request, checked, and refused when it is another one', async (t) => {
  const dir = await temp(t);
  const files: Record<string, Buffer> = { [NAME]: setup, 'SHA256SUMS.txt': list, 'SHA256SUMS.txt.sig': sign(null, list, privateKey) };
  files['SHA256SUMS.txt.sig'] = Buffer.from(sign(null, list, privateKey).toString('base64'));
  const asked: string[] = [];
  let answer: unknown = [release('v0.9.0')];
  const get: WebGet = async (url) => {
    asked.push(url.href);
    if (url.href === `${BASE}liste`) return { bytes: Buffer.from(JSON.stringify(answer)), type: '', url: url.href };
    return { bytes: files[url.href.slice(BASE.length)] ?? Buffer.alloc(0), type: '', url: url.href };
  };
  const make = (version: string): Updates => new Updates(version, join(dir, 'update'), get, true, () => undefined, { list: `${BASE}liste`, files: BASE, key });
  const u = make('0.8.0');
  assert.deepEqual([asked.length, u.state().state], [0, 'ruht'], 'nobody is asked before');
  assert.equal(await u.look(), true);
  assert.deepEqual([asked.length, u.state().state, u.state().version, u.state().here], [1, 'neu', '0.9.0', true], 'and nothing is loaded by itself');
  await u.load();
  assert.equal(u.state().state, 'bereit');
  const file = await u.package();
  assert.deepEqual(await readFile(file), setup);
  assert.equal(u.stillGood(), true);
  await writeFile(file, 'ausgetauscht');
  assert.equal(u.stillGood(), false);
  await assert.rejects(u.package(), code('refused'));
  assert.equal(u.state().state, 'neu');

  for (const [name, bad] of [[NAME, Buffer.from('etwas anderes')], ['SHA256SUMS.txt', Buffer.from(`${'1'.repeat(64)}  ${NAME}\n`)], ['SHA256SUMS.txt.sig', Buffer.from('')]] as const) {
    const was = files[name];
    files[name] = bad;
    const w = make('0.8.0');
    await w.look();
    await w.clear();
    await w.load();
    assert.equal(w.state().state, 'neu', name);
    assert.match(w.state().problem ?? '', /nicht installiert/);
    assert.deepEqual(await readdir(join(dir, 'update')), []);
    files[name] = was as Buffer;
  }
  await writeFile(join(dir, 'update', NAME), 'von gestern');
  await writeFile(join(dir, 'update', 'fremd.txt'), 'x');
  await make('0.9.0').tidy();
  assert.deepEqual(await readdir(join(dir, 'update')), ['fremd.txt'], 'only our own names');
  const same = make('0.9.0');
  assert.equal(await same.look(), false);
  assert.equal(same.state().state, 'aktuell');
  await assert.rejects(same.load(), code('invalid_input'));
  answer = 'kaputt';
  assert.equal(await same.look(), false);
  assert.deepEqual([Updates.due(0), Updates.due(Date.now()), Updates.due(Date.now() + 9e9)], [true, false, true]);
});
