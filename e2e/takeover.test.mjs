// The export of a backsAIde server is taken over: folders, attachments and boards work, the texts stay as they are.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { btn, choose, esc, finish, launch, openNote, openVault, page, put, settings, step, vault, work } from './program.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC', 'base64');
const card = (id, datei, y) => ({ id, art: 'datei', datei, x: 0, y, breite: 260, hoehe: 160 });
const start = 'Zu [[Zweiter]] und ![Turm](<../Anhänge/turm.png>)\r\n';
const zip = join(work, 'backsaide-export.zip');
put({ 'Vorher.md': 'war schon da\n' });
writeFileSync(zip, zipSync(Object.fromEntries(Object.entries({
  'LIES-MICH.txt': 'backsAIde: Übergabe deiner Notizen\r\n',
  'Projekte/Startseite.md': start,
  'Projekte/Tief/Zweiter.md': 'Am Ziel\n',
  'Plan.pinnwand.md': JSON.stringify({ format: 'backsaide-pinnwand', version: 1, karten: [card('a', 'Projekte/Startseite.md', 0), card('b', 'turm.png', 200)], verbindungen: [{ id: 'e', von: 'a', nach: 'b' }] }),
  'Anhänge/turm.png': PNG,
  'Anhänge/seite.html': '<p>Seite</p>',
}).map(([n, d]) => [n, new Uint8Array(Buffer.from(d))]))));

await launch();
await openVault();
await step('the file from the server is taken over with a click', async () => {
  await settings('Notizordner');
  await choose(zip);
  await btn('Datei').click();
  await page.getByText('2 Notizen und 3 andere Dateien').waitFor();
  await page.getByRole('dialog', { name: 'Übernommen' }).getByRole('button', { name: 'Ansehen' }).click();
  await page.locator('.nc').first().waitFor();
  assert.equal(readFileSync(join(vault, 'backsaide-export/Projekte/Startseite.md'), 'utf8'), start);
  assert.equal(readFileSync(join(vault, 'Vorher.md'), 'utf8'), 'war schon da\n');
});
await step('pictures and links work in a note', async () => {
  await esc();
  await openNote('Startseite');
  await page.keyboard.press('ControlOrMeta+e');
  const img = page.locator('.read img').first();
  await img.waitFor();
  assert.ok(await img.evaluate(async (i) => { await i.decode(); return i.naturalWidth > 0; }));
  await page.locator('.read').getByText('Zweiter', { exact: true }).click();
  await page.getByText('Am Ziel').first().waitFor();
});
await step('the board shows its note and its picture', async () => {
  await openNote('Plan');
  await page.locator('.pwn', { hasText: 'Startseite' }).waitFor();
  const img = page.locator('.pwn.pic img');
  await img.waitFor();
  assert.ok(await img.evaluate(async (i) => { await i.decode(); return i.naturalWidth > 0; }));
  // The picture inside the note is found from where the note lies.
  await page.locator('.pwn:not(.pic) img').waitFor();
  assert.equal(await page.locator('.pwn .lost').count(), 0);
});
await finish();
