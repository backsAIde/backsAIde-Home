// The way home, buttons that show keys, pinned notes, outline, tags, the backup at a fixed time and life beside the clock.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { app, btn, card, choose, esc, finish, launch, openNote, openVault, page, put, quit, root, settings, step, until, vault, work } from './program.mjs';

const data = join(work, 'daten');
/** The task of this test in the planner of Windows, or null. */
const task = () => {
  try {
    return execFileSync('schtasks', ['/query', '/tn', `backsAIde Home Sicherung ${createHash('sha256').update(data).digest('hex').slice(0, 8)}`, '/xml'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};
const read = (path) => readFileSync(join(vault, path), 'utf8');
const long = Array.from({ length: 60 }, (_, i) => `Zeile ${i}\n`).join('\n');
put({
  'Alt.md': `# Anfang\n\n${long}\n## Mai\n\n${long}\n## Mai\n\nzweiter Mai\n\n${long}`,
  'Garten/Beet.md': 'Ein #garten und #garten/beet\n',
  'Garten/Zaun.md': '---\ntags: [garten]\n---\nHolz\n',
  'Neu.md': 'zuletzt\n',
});
const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());

await launch();
await openVault();
await step('the logo leads home and what was typed is kept', async () => {
  await openNote('Neu');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('getippt');
  await page.getByRole('button', { name: 'Zum Home-Bildschirm' }).click();
  await page.locator('.main .ov.notes').waitFor();
  await until(() => read('Neu.md').includes('getippt'), 'saved on the way');
});
await step('the logo clears folder and search', async () => {
  await page.locator('.fc', { hasText: 'Garten' }).first().click();
  await page.locator('.si input').fill('Beet');
  await until(async () => (await page.locator('.nc').count()) === 1, 'one hit');
  await page.getByRole('button', { name: 'Zum Home-Bildschirm' }).click();
  await until(async () => (await page.locator('.nc').count()) === 4, 'all notes');
  assert.equal(await page.locator('.si input').inputValue(), '');
});
await step('the logo leads home from the mails and from the graph', async () => {
  await page.keyboard.press('ControlOrMeta+m');
  await btn('Postfach einrichten').waitFor();
  await page.getByRole('button', { name: 'Zum Home-Bildschirm' }).click();
  await page.locator('.main .ov.notes').waitFor();
});
await step('the keys at the bottom are buttons', async () => {
  await openNote('Neu');
  await page.keyboard.press('ControlOrMeta+o');
  await page.locator('.drop .nc').first().waitFor();
  const on = () => page.locator('.drop .nc.on b').textContent();
  await btn('Nächste auswählen').click();
  const first = await on();
  await btn('Nächste auswählen').click();
  assert.notEqual(await on(), first);
  await btn('Vorige auswählen').click();
  assert.equal(await on(), first);
  assert.ok(await page.evaluate(() => document.activeElement?.matches('.si input')), 'the cursor stays in the search');
  await btn('Ausgewählte öffnen').click();
  await page.locator('.drop').waitFor({ state: 'detached' });
  await page.keyboard.press('ControlOrMeta+o');
  await page.locator('.drop').waitFor();
  await page.locator('.ft .hint', { hasText: 'Schließen' }).click();
  await page.locator('.drop').waitFor({ state: 'detached' });
});
await step('a pinned note stays at the top', async () => {
  await page.getByRole('button', { name: 'Zum Home-Bildschirm' }).click();
  await until(async () => (await page.locator('.nc b').first().textContent()) === 'Neu', 'newest first');
  await card('Beet').hover();
  await btn('„Beet“ bearbeiten').click();
  await page.getByRole('menuitem', { name: 'Oben anheften' }).click();
  await until(async () => (await page.locator('.nc b').first().textContent()) === 'Beet', 'pinned first');
});
await step('the outline leads to the second of two equal headings, writing and reading', async () => {
  await openNote('Alt');
  await page.keyboard.press('ControlOrMeta+Shift+o');
  await page.locator('.chl button', { hasText: 'Mai' }).nth(1).click();
  await page.locator('.cm-line', { hasText: 'zweiter Mai' }).waitFor();
  await until(async () => (await page.locator('.cm-line', { hasText: 'zweiter Mai' }).boundingBox())?.y < 500, 'near the top');
  await page.getByRole('radio', { name: 'Lesen' }).click();
  await btn('Gliederung (Strg Umschalt O)').click();
  await page.locator('.chl button', { hasText: 'Mai' }).nth(1).click();
  await until(async () => (await page.locator('.read h2').nth(1).boundingBox())?.y < 200, 'heading at the top');
  await page.getByRole('radio', { name: 'Schreiben' }).click();
});
await step('a tag is renamed everywhere', async () => {
  await page.getByRole('button', { name: 'Zum Home-Bildschirm' }).click();
  await page.locator('.si input').fill('tag:#garten');
  await btn('Umbenennen').click();
  await page.getByText('„Beet“').first().waitFor();
  await page.locator('.dlg input').fill('beete');
  await btn('In allen umbenennen').click();
  await until(() => read('Garten/Beet.md') === 'Ein #beete und #beete/beet\n' && read('Garten/Zaun.md').includes('tags: [beete]'), 'both notes');
  assert.equal(await page.locator('.si input').inputValue(), 'tag:#beete');
});
await step('a backup at a fixed time', async () => {
  const stick = join(work, 'Stick');
  mkdirSync(stick);
  await settings('Sicherung');
  await choose(stick);
  await btn('Ort wählen').click();
  await page.getByRole('radio', { name: 'Ohne Verschlüsselung' }).click();
  await btn('Einrichten').click();
  await page.getByText('Zuletzt gesichert: ').waitFor();
  await page.getByRole('radio', { name: 'Feste Uhrzeit' }).click();
  await page.getByLabel('Uhrzeit der Sicherung').fill('06:30');
  await page.getByLabel('Uhrzeit der Sicherung').press('Enter');
  await btn('Sonntag').click();
  await page.getByText(/Nächste Sicherung .+ um 06:30 Uhr/).waitFor();
  const b = (await page.evaluate(() => window.home.call('state'))).value.settings.backup;
  assert.deepEqual([b.every, b.at, b.days], ['zeit', '06:30', [1, 2, 3, 4, 5, 6]]);
});
await step('Windows takes over the fixed time, and lets it go again', async () => {
  if (process.platform !== 'win32') return assert.equal(await page.getByRole('switch', { name: 'Auch bei geschlossenem Programm' }).count(), 0);
  const b = page.getByRole('switch', { name: 'Auch bei geschlossenem Programm' });
  try {
    await b.click();
    await until(() => task()?.includes('T06:30:00'), 'the task is there');
    assert.ok(task().includes('--sichern') && task().includes(`--daten=${data}`) && !task().includes('<Sunday') && task().includes('<StartWhenAvailable>true'));
  } finally {
    if (task()) await b.click();
  }
  await until(() => task() === null, 'the task is gone');
});
await step('closed, the program goes on beside the clock, and quitting really ends it', async () => {
  await page.getByRole('switch', { name: 'Im Hintergrund weiterlaufen' }).click();
  await until(async () => (await page.evaluate(() => window.home.call('state'))).value.settings.background, 'switched on');
  await esc();
  await page.getByRole('button', { name: 'Zum Home-Bildschirm' }).click();
  await openNote('Neu');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' kurz vor Schluss');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await until(async () => !(await visible()), 'hidden');
  assert.ok(read('Neu.md').includes('kurz vor Schluss'));
  await app.evaluate(({ app }) => void app.emit('second-instance', {}, []));
  await until(visible, 'back again');
  await page.locator('.cm-content').waitFor();
});
await step('with a start password it asks again', async () => {
  await page.evaluate(() => window.home.call('setPassword', '', 'geheim'));
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await until(async () => !(await visible()), 'hidden');
  await app.evaluate(({ app }) => void app.emit('second-instance', {}, []));
  await page.locator('input[type=password]').waitFor();
  await page.locator('input[type=password]').fill('geheim');
  await page.keyboard.press('Enter');
  await page.locator('.app').waitFor();
});
await step('started by Windows it only makes the backup, and gives way to the person', async () => {
  await quit();
  const file = join(data, 'home', 'einstellungen.json');
  const missed = () => {
    const s = JSON.parse(readFileSync(file, 'utf8'));
    s.backup.lastOk = null;
    writeFileSync(file, JSON.stringify(s));
  };
  const kept = () => readdirSync(join(work, 'Stick'), { recursive: true }).filter((f) => /staende.+\.\w+$/.test(f)).length;
  // Without the variable, as Windows starts it.
  const save = (word) => spawn(createRequire(import.meta.url)('electron'), [join(root, 'dist/app'), word, ...(word === '--sichern' ? [`--daten=${data}`] : [])], { env: { ...process.env, BACKSAIDE_HOME_DATEN: word === '--sichern' ? undefined : data }, stdio: 'ignore' });
  const end = (p) => new Promise((r) => p.once('exit', r));
  missed();
  const before = kept();
  assert.equal(await end(save('--sichern')), 0);
  assert.equal(kept(), before + 1, 'one backup, although a start password is set');
  assert.ok(JSON.parse(readFileSync(file, 'utf8')).backup.lastOk > 0);
  assert.equal(await end(save('--sichern')), 0);
  assert.equal(kept(), before + 1, 'nothing is due any more');
  // The place sleeps: it waits, until an update wants the program to end.
  renameSync(join(work, 'Stick'), join(work, 'weg'));
  missed();
  const waits = save('--sichern');
  await new Promise((r) => setTimeout(r, 4000));
  assert.equal(waits.exitCode, null);
  const t = Date.now();
  save('--beenden');
  await end(waits);
  assert.ok(Date.now() - t < 5000, 'ends at once');
  renameSync(join(work, 'weg'), join(work, 'Stick'));
  await launch();
  await page.locator('input[type=password]').waitFor();
});
await finish();
