// What must never go wrong: backup and return on another computer, start password, two writers, import, foreign line endings.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { btn, card, choose, esc, filesIn, finish, launch, openNote, openVault, page, problems, put, quit, root, settings, step, until, vault, work } from './program.mjs';

const read = (path) => readFileSync(join(vault, path), 'utf8');
const sums = (dir) => Object.fromEntries(filesIn(dir).map((f) => [f.slice(dir.length + 1), createHash('sha256').update(readFileSync(f)).digest('hex')]));
const stick = join(work, 'Stick');
const other = join(work, 'Obsidian');
mkdirSync(stick);
put({
  'Einkauf.md': '# Einkauf\r\n\r\nMilch und Brot\r\n',
  'Garten/Hochbeet.md': '\uFEFF# Hochbeet\n\nZurück zu [[Einkauf]] ohne Zeilenende',
  'Zwei.md': 'erste Zeile\n\nmittlere Zeile\n\nletzte Zeile\n',
  'Alt.md': Buffer.from('Umlaut \xe4 in Latin-1', 'latin1'),
  '.obsidian/app.json': '{"x":1}',
});
put({ 'Reise.md': '# Reise\n\n![[karte.png]] und [[Packliste]]\n', 'Packliste.md': '- [ ] Zelt\n', 'karte.png': readFileSync(join(root, 'packages/desktop/build/icon.png')), '.obsidian/app.json': '{}' }, other);
const start = sums(vault);
const source = sums(other);
let key = '';

await launch();
await step('opening a folder changes nothing in it', async () => {
  await openVault();
  await openNote('Hochbeet');
  await openNote('Einkauf');
  await page.waitForTimeout(1200);
  assert.deepEqual(sums(vault), start);
});
await step('typing keeps the line endings of the file', async () => {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('Butter');
  await until(() => read('Einkauf.md') === '# Einkauf\r\n\r\nMilch und Brot\r\nButter', 'saved with CRLF');
});
await step('a note that is not UTF-8 is never written', async () => {
  const r = await page.evaluate(async () => window.home.call('write', 'Alt.md', 'neu', null, (await window.home.call('state')).value.vault.path));
  assert.equal(r.code, 'not_text');
  assert.equal(sums(vault)['Alt.md'], start['Alt.md']);
});
await step('changes at two places are put together', async () => {
  await openNote('Zwei');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('von hier');
  writeFileSync(join(vault, 'Zwei.md'), 'erste Zeile, von dort\n\nmittlere Zeile\n\nletzte Zeile\n');
  await until(() => read('Zwei.md') === 'erste Zeile, von dort\n\nmittlere Zeile\n\nletzte Zeile\nvon hier', 'both changes in the file');
});
await step('changes at the same place: both versions stay', async () => {
  await page.keyboard.type(' und jetzt');
  writeFileSync(join(vault, 'Zwei.md'), 'ganz anders\n');
  await page.getByText('gleichzeitig woanders geändert').waitFor();
  await btn('Meine behalten').click();
  await until(() => read('Zwei.md').endsWith('von hier und jetzt'), 'own version in the file');
  assert.ok(filesIn(vault).some((f) => /Zwei.+\.md$/.test(f) && readFileSync(f, 'utf8') === 'ganz anders\n'), 'the other version is a note of its own');
});
await step('a picture is attached', async () => {
  await openNote('Einkauf');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await choose(join(root, 'packages/desktop/build/icon.png'));
  await btn('Datei oder Bild anhängen').click();
  await until(() => read('Einkauf.md').endsWith('Butter\r\n![[icon.png]]'), 'embed on a line of its own');
  assert.deepEqual(readFileSync(join(vault, 'Anhänge/icon.png')), readFileSync(join(root, 'packages/desktop/build/icon.png')));
});
await step('a folder is taken over, the source stays as it is', async () => {
  await settings('Notizordner');
  await choose(other);
  await page.locator('.rows > *', { hasText: 'Notizen übernehmen' }).getByRole('button', { name: 'Ordner', exact: true }).click();
  await page.getByText('2 Notizen und', { exact: false }).waitFor();
  assert.deepEqual(sums(other), source);
  await btn('Ansehen').last().click();
  await card('Reise').waitFor();
  await esc();
});
await step('an encrypted backup is set up', async () => {
  await settings('Sicherung');
  await choose(stick);
  await btn('Ort wählen').click();
  await btn('Einrichten').click();
  key = (await page.locator('[data-key]').textContent()) ?? '';
  assert.match(key, /^([0-9A-Z]{4}-){8}[0-9A-Z]{4}$/);
  assert.equal(await btn('Weiter und sichern').isEnabled(), false);
  await page.getByLabel('Ich habe den Schlüssel aufgehoben.').check();
  await btn('Weiter und sichern').click();
  await page.getByText('Gesichert: ', { exact: false }).first().waitFor();
});
const saved = sums(vault);
await step('the backup tells a stranger nothing', async () => {
  const raw = filesIn(stick).map((f) => f + readFileSync(f, 'latin1')).join('\n');
  for (const word of ['Hochbeet', 'Einkauf', 'Milch', 'Meine Notizen', key]) assert.ok(!raw.includes(word), `readable on the stick: ${word}`);
  const seen = await page.evaluate(async () => JSON.stringify([await window.home.call('state'), { ...localStorage }]) + document.documentElement.outerHTML);
  assert.ok(!seen.includes(key), 'the key is still in the page');
  for (const f of filesIn(join(work, 'daten'))) {
    let b;
    try { b = readFileSync(f); } catch { continue; }
    assert.ok(!b.includes(key) && !b.includes(key.replaceAll('-', '')), `the key is readable in ${f}`);
  }
});
await step('a deleted note comes back from the backup', async () => {
  await btn('Sicherungen ansehen').click();
  rmSync(join(vault, 'Garten/Hochbeet.md'));
  await page.locator('.chl button').first().click();
  await page.getByLabel('Notiz oder Datei suchen').fill('hochbeet');
  await page.locator('.chl button', { hasText: 'Hochbeet' }).click();
  await btn('Diese Notiz zurückholen').click();
  await until(() => existsSync(join(vault, 'Garten/Hochbeet.md')), 'note is back');
  assert.deepEqual(sums(vault), saved);
  await esc();
});
const picture = (n) => page.evaluate((x) => new Promise((r) => Object.assign(new Image(), { onload: () => r(true), onerror: () => r(false), src: `home-datei://tresor/Anh%C3%A4nge/icon.png?${x}` })), n);
await step('the start password locks the program', async () => {
  await settings('Sperre').catch(() => undefined);
  await btn('Passwort setzen').click();
  await page.getByLabel('Neues Passwort (mindestens 4 Zeichen)').fill('Sommer 2026');
  await page.getByLabel('Neues Passwort wiederholen').fill('Sommer 2026');
  await btn('Übernehmen').click();
  await page.getByText('Passwort ist gesetzt').waitFor();
  assert.equal(await picture(1), true);
  await btn('Jetzt sperren').click();
  await page.getByRole('heading', { name: 'Gesperrt' }).waitFor();
  assert.doesNotMatch(await page.evaluate(() => document.documentElement.outerHTML), /Einkauf|Hochbeet|Meine Notizen/);
  for (const [name, ...args] of [['list'], ['read', 'Einkauf.md'], ['backups'], ['mailAccounts'], ['search', 'Milch', 'relevance']]) assert.equal((await page.evaluate(([n, a]) => window.home.call(n, ...a), [name, args])).code, 'locked', name);
  assert.equal(await picture(2), false, 'a picture of the vault is still handed out');
  // The refusal shows up as exactly one message of the page.
  await until(() => problems.length > 0, 'the refusal is reported');
  assert.match(problems.splice(0).join(), /^page: Failed to load resource: .*404 \(Not Found\) home-datei:\/\/tresor\//);
});
await quit();
await launch();
await step('it is still locked after a new start and opens only with the right word', async () => {
  await page.getByLabel('Passwort').fill('Winter 2026');
  await btn('Öffnen').click();
  await page.getByText('Das Passwort stimmt nicht.').waitFor();
  await page.getByLabel('Passwort').fill('Sommer 2026');
  await btn('Öffnen').click();
  await page.locator('.nc').first().waitFor();
});
await quit();
// Another computer: other settings, an empty folder, the same stick.
const fresh = join(work, 'Neuer Rechner');
mkdirSync(fresh);
writeFileSync(join(fresh, 'Schon da.md'), 'bleibt\n');
await launch(join(work, 'daten-neu'));
await step('all notes come back on another computer, byte for byte', async () => {
  await openVault(fresh);
  await settings('Sicherung');
  await choose(stick);
  await btn('Ort wählen').click();
  await page.getByLabel('Schlüssel der Sicherung').fill('0000-0000-0000-0000-0000-0000-0000-0000-0000');
  await btn('Verbinden').click();
  await page.getByText('Wiederherstellungsschlüssel', { exact: false }).first().waitFor();
  await page.getByLabel('Schlüssel der Sicherung').fill(key.toLowerCase());
  await btn('Verbinden').click();
  await btn('Sicherungen ansehen').click();
  await page.locator('.chl button', { hasText: 'Anderer Bereich' }).last().click();
  await btn('Alles zurückholen').click();
  await btn('Zurückholen').click();
  await page.getByText('zurückgeholt.').waitFor();
  const now = sums(fresh);
  for (const [f, h] of Object.entries(saved)) if (!f.startsWith('.trash')) assert.equal(now[f], h, f);
  assert.equal(readFileSync(join(fresh, 'Schon da.md'), 'utf8'), 'bleibt\n');
});
await finish();
