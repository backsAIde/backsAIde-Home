import assert from 'node:assert/strict';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Home, type SecretBox } from '../src/home.js';
import { put, sums, temp } from './util.js';

const box: SecretBox = { seal: (s) => Buffer.from(s).toString('base64'), open: (s) => Buffer.from(s, 'base64').toString() };

async function two(t: TestContext): Promise<{ h: Home; dir: string; a: string; b: string }> {
  const dir = await temp(t);
  const [a, b] = [join(dir, 'Notizen'), join(dir, 'rezepte-ordner')];
  await put(a, { 'Liste.md': '- Tomaten\n', 'Garten/Beet.md': 'x' });
  await put(b, { 'Suppe.md': 'Aus Tomaten gekocht\n', '.trash/Alt.md': 'Tomaten' });
  const h = await Home.start(join(dir, 'daten'), box, { schedule: false });
  await h.openVault(b);
  await h.openVault(a);
  return { h, dir, a, b };
}

test('an area has a name and a colour of its own, and its folder keeps its name', async (t) => {
  const { h, a, b } = await two(t);
  const before = await sums(b);
  await h.setArea(b, { name: ' Rezepte ', colour: '#aa3300' });
  assert.deepEqual(h.state().recent.find((r) => r.path === b), { name: 'Rezepte', path: b, colour: '#aa3300' });
  assert.deepEqual(await sums(b), before);
  await h.setArea(b, { name: '', colour: null });
  assert.deepEqual(h.state().recent.find((r) => r.path === b), { name: 'rezepte-ordner', path: b, colour: null });
  await assert.rejects(h.setArea(join(b, 'x'), { name: 'y' }));
  await assert.rejects(h.forgetArea(a), /gerade offen/);
  await h.forgetArea(b);
  assert.equal(h.state().recent.length, 1);
  assert.deepEqual(await sums(b), before, 'its files stay');
  await h.stop();
});

test('all areas can be searched, and the closed ones are only read', async (t) => {
  const { h, b } = await two(t);
  const before = await sums(b);
  await h.setArea(b, { name: 'Rezepte' });
  const r = await h.searchOthers('Tomaten');
  assert.deepEqual(r.hits.map((x) => [x.area, x.path]), [['Rezepte', 'Suppe.md']], 'neither the open area nor the bin');
  assert.match(r.hits[0]?.snippet ?? '', /Tomaten/);
  assert.deepEqual(await sums(b), before);
  assert.equal(h.vault.root, h.state().vault?.path, 'the open area stays open');
  await h.stop();
});

test('colours of folders go along when a folder is renamed', async (t) => {
  const { h } = await two(t);
  await h.setFolderColour('Garten', '#118844');
  await h.move('Garten', 'Beete');
  assert.deepEqual(h.state().vault?.folders, { Beete: '#118844' });
  await h.setFolderColour('Beete', null);
  assert.deepEqual(h.state().vault?.folders, {});
  await assert.rejects(h.setFolderColour('Fehlt', '#118844'));
  await h.stop();
});

test('a note for an entry is made once and never written over', async (t) => {
  const { h } = await two(t);
  assert.deepEqual(await h.noteFor('Kaffee', ''), { path: 'Kaffee.md', made: true });
  await put(h.vault.root, { 'Garten/Tee.md': 'steht hier' });
  await h.vault.rescan();
  assert.deepEqual(await h.noteFor('tee', ''), { path: 'Garten/Tee.md', made: false });
  assert.equal((await h.vault.read('Garten/Tee.md')).text, 'steht hier');
  await h.stop();
});

test('a backup holds every area, and one that is away is named', async (t) => {
  const { h, dir, a, b } = await two(t);
  const place = join(dir, 'stick');
  await mkdir(place);
  await h.setArea(b, { name: 'Rezepte' });
  await assert.rejects(h.backupSetup(join(b, 'innen'), false), /nicht im Notizordner/);
  await h.backupSetup(place, false);
  await h.backupRun();
  const all = (await h.backups()).list;
  assert.equal(all.length, 2);
  const other = all.find((x) => !x.own);
  assert.ok(other);
  assert.equal(other.area, 'Rezepte');
  assert.ok((await h.backupContents(other)).files.some((f) => f.path === 'Suppe.md'));
  assert.equal(h.state().settings.backup.lastError, null);
  await rename(b, `${b}-weg`);
  await h.backupRun();
  assert.match(h.state().settings.backup.lastError ?? '', /Nicht gesichert: Rezepte/);
  assert.ok((await h.backups()).list.filter((x) => x.own).length >= 1);
  assert.equal(h.vault.root, a);
  await h.stop();
});

test('every entry is a keyword, in all its forms, and no note is changed for it', async (t) => {
  const { h, a } = await two(t);
  await put(a, { 'Beete.md': '# Beete\n\nHier wächst eine Tomate.\n', 'Liste 2.md': '- Tomate\n- gurken\n' });
  await h.vault.rescan();
  const before = await sums(a);
  const k = h.keywords();
  assert.deepEqual(h.keywordPlaces(k.find((x) => /^tomate/i.test(x.word))?.word ?? '').map((p) => p.path).sort(), ['Liste 2.md', 'Liste.md']);
  assert.ok(k.some((x) => x.word === 'gurken'));
  assert.deepEqual(h.keywords('tomate').map((x) => x.count), [2]);
  assert.deepEqual(h.keywords('Gurke').map((x) => x.word), ['gurken']);
  const found = h.search('Tomaten', 'relevance', 50).hits.map((x) => x.path).sort();
  assert.deepEqual(found, ['Beete.md', 'Liste 2.md', 'Liste.md']);
  assert.equal(h.search('Tomaten', 'relevance', 1).hits.length, 1);
  await h.hideKeyword('gurken', true);
  assert.ok(!h.keywords().some((x) => x.word === 'gurken'));
  await h.hideKeyword('gurken', false);
  assert.ok(h.keywords().some((x) => x.word === 'gurken'));
  assert.deepEqual(await sums(a), before);
  await h.stop();
});

test('the bin tells what is in it, is searched, and gives things back to their place', async (t) => {
  const { h, a } = await two(t);
  const before = await sums(a);
  await h.trash('Garten/Beet.md');
  await h.trash('Liste.md');
  await put(a, { '.trash/Fremd.md': 'von Obsidian' });
  assert.deepEqual((await h.binList()).map((b) => [b.name, b.from]).sort(), [['Beet.md', 'Garten/Beet.md'], ['Fremd.md', null], ['Liste.md', 'Liste.md']]);
  assert.deepEqual((await h.binSearch('Tomate')).map((b) => b.name), ['Liste.md']);
  assert.equal(h.search('Tomate', 'relevance', 50).hits.length, 0);
  await put(a, Object.fromEntries(Array.from({ length: 700 }, (_, i) => [`.trash/Rest ${i}.md`, 'nichts'])));
  assert.deepEqual((await h.binSearch('Tomate')).map((b) => b.name), ['Liste.md'], 'also behind many others');
  await rm(join(a, '.trash', 'Rest 0.md'));
  assert.equal(await h.binRestore('Beet.md'), 'Garten/Beet.md');
  assert.equal(await h.binRestore('Liste.md'), 'Liste.md');
  assert.equal(await h.binRestore('Fremd.md'), 'Fremd.md');
  await assert.rejects(h.binRestore('../Liste.md'));
  const rest = await sums(a);
  for (const f of Object.keys(rest)) if (f === 'Fremd.md' || f.startsWith('.trash/')) delete rest[f];
  assert.deepEqual(rest, before);
  await h.stop();
});

test('a spoken entry changes one line, and only when it is clear which', async (t) => {
  const { h, a } = await two(t);
  await put(a, { 'Einkauf.md': '- [ ] Brot\r\n- [ ] Butter\r\n' });
  await h.vault.rescan();
  const r = await h.spokenEntry('eintrag', 'Einkauf.md', ' Milch ');
  assert.equal(r?.before, '- [ ] Brot\n- [ ] Butter\n');
  assert.deepEqual(h.whereEntry('Brot', null), ['Einkauf.md']);
  assert.equal((await h.spokenEntry('haken', 'Einkauf.md', 'brot'))?.name, 'Brot');
  assert.equal((await readFile(join(a, 'Einkauf.md'))).toString(), '- [x] Brot\r\n- [ ] Butter\r\n- [ ] Milch\r\n');
  assert.equal(await h.spokenEntry('haken', 'Einkauf.md', 'Schrauben'), null);
  await assert.rejects(h.spokenEntry('eintrag', '../x.md', 'y'));
  await h.stop();
});
