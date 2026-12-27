// The bar at the top, commands that are spoken or come from a dictation program, dictating, and several models at once.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { app, btn, card, esc, fakeClaude, finish, launch, openNote, openVault, page, picture, put, step, styles, until, vault, work } from './program.mjs';

const user = join(work, 'user');
const bin = join(user, '.local', 'bin');
fakeClaude(bin);
for (const d of ['Local', 'Roaming']) mkdirSync(join(user, d), { recursive: true });
put({ 'Einkaufsliste.md': '- [ ] Brot\n- [ ] Butter\n', 'Reise.md': 'Nach Bremen\n', 'Garten/Beet.md': 'Tomaten\n' });
const read = (p) => readFileSync(join(vault, p), 'utf8');
const env = { USERPROFILE: user, HOME: user, LOCALAPPDATA: join(user, 'Local'), APPDATA: join(user, 'Roaming'), PATH: [bin, dirname(process.execPath), ...(process.platform === 'win32' ? [join(process.env.SystemRoot ?? '', 'System32')] : ['/usr/bin', '/bin'])].join(delimiter), Path: undefined, CLAUDE_CONFIG_DIR: undefined };
const command = (p) => p.getByLabel('Befehl', { exact: true });
const say = async (text) => {
  await page.keyboard.press('F8');
  await command(page).fill(text);
  await page.keyboard.press('Enter');
};

await launch(undefined, env);
await openVault();
// The tests run side by side, and the access of the agents has a fixed port.
await page.evaluate(() => window.home.call('agentsPort', 27718));
await step('everything stands in the bar, nothing at the left, and the microphone always', async () => {
  const main = await page.locator('.main').boundingBox();
  assert.equal(main.x, 0);
  for (const w of [1600, 1024, 700]) {
    await app.evaluate(({ BrowserWindow }, x) => BrowserWindow.getAllWindows()[0].setContentSize(x, 760), w);
    await page.waitForFunction((x) => Math.abs(innerWidth - x) < 40, w);
    await page.waitForTimeout(150);
    for (const name of ['Alle Notizen', 'Neue Notiz', 'Sprachnotiz', 'E-Mails', 'Mit der Stimme steuern', 'Agent', 'Einstellungen']) assert.ok(await btn(name).isVisible(), `${name} at ${w}`);
    // Nothing lies over something else, and all of it is inside the bar.
    const bad = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.tb button')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      const bar = document.querySelector('.tb').getBoundingClientRect();
      return all.filter((r, i) => r.right > bar.right + 1 || all.some((q, j) => j > i && r.left < q.right - 1 && q.left < r.right - 1)).length;
    });
    assert.equal(bad, 0, `overlap at ${w}`);
    await picture(`leiste-${w}`);
    if (w === 700) {
      assert.equal(await btn('Kalender').count(), 0);
      await btn('Weitere Bereiche').click();
      await page.getByRole('menuitem', { name: 'Kalender' }).click();
      await page.locator('.cal').waitFor();
      await esc();
    } else assert.ok(await btn('Kalender').isVisible());
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1200, 800));
});
await step('a command opens, finds and writes, and tells what it did', async () => {
  await say('Öffne den Kalender.');
  await page.locator('.cal').waitFor();
  await esc();
  await say('Öffne Notizweise.');
  await page.locator('.crumb b', { hasText: 'Reise' }).waitFor();
  await say('Schreib Milch auf die Einkaufsliste.');
  await until(() => read('Einkaufsliste.md') === '- [ ] Brot\n- [ ] Butter\n- [ ] Milch\n', 'on the list');
  await page.locator('.toast', { hasText: 'Milch' }).getByRole('button', { name: 'Rückgängig' }).click();
  await until(() => read('Einkaufsliste.md') === '- [ ] Brot\n- [ ] Butter\n', 'undone');
  await say('Hake Brot ab');
  await until(() => read('Einkaufsliste.md') === '- [x] Brot\n- [ ] Butter\n', 'ticked');
  await say('Suche Tomaten');
  await card('Beet').waitFor();
  await esc();
});
await step('what is not understood does nothing, and what takes away asks first', async () => {
  await openNote('Reise');
  await say('Das Wetter ist schön');
  await page.getByText('habe ich nicht verstanden').waitFor();
  await command(page).fill('In den Papierkorb');
  await page.keyboard.press('Enter');
  await page.getByText('Wirklich?').waitFor();
  assert.equal(read('Reise.md'), 'Nach Bremen\n');
  await command(page).fill('Abbrechen');
  await page.keyboard.press('Enter');
  await page.getByText('Nichts getan.').waitFor();
  assert.equal(read('Reise.md'), 'Nach Bremen\n');
  assert.deepEqual(await styles(), []);
  await esc();
});
await step('Enter counts also when it comes before the words, and never says yes', async () => {
  const paste = async (t) => { await app.evaluate(({ clipboard }, x) => clipboard.writeText(x), t); await page.keyboard.press('ControlOrMeta+v'); };
  await page.keyboard.press('F8');
  await command(page).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  await paste('Kalender öffnen.');
  await page.locator('.cal').waitFor();
  await esc();
  // What was not understood makes room for the next sentence.
  await say('Blaue Zebras tanzen');
  await page.getByText('habe ich nicht verstanden').waitFor();
  await paste('Zeig mir die Notiz Einkaufsliste');
  await page.keyboard.press('Enter');
  await page.locator('.crumb b', { hasText: 'Einkaufsliste' }).waitFor();
  await openNote('Reise');
  await say('Notiz löschen');
  await page.getByText('offen ist „Reise“').waitFor();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  assert.equal(read('Reise.md'), 'Nach Bremen\n');
  await esc();
  await say('Was kann ich sagen?');
  await page.getByText('Schreib Milch auf die Einkaufsliste', { exact: true }).waitFor();
  assert.deepEqual(await styles(), []);
  await picture('was-kann-ich-sagen');
  await esc();
});
await step('a dictation program types into it, and no Enter is needed', async () => {
  await page.keyboard.press('F8');
  await page.getByText('Ich spreche in mein eigenes Diktierprogramm').click();
  await command(page).focus();
  await app.evaluate(({ clipboard }) => clipboard.writeText('Öffne Notiz Einkaufsliste. '));
  await page.keyboard.press('ControlOrMeta+v');
  await page.locator('.talk').waitFor({ state: 'detached' });
  await page.locator('.crumb b', { hasText: 'Einkaufsliste' }).waitFor();
  // The choice stays, and an Enter of its own does not count twice.
  await page.keyboard.press('F8');
  await app.evaluate(({ clipboard }) => clipboard.writeText('Öffne Notiz Reise.'));
  await page.keyboard.press('ControlOrMeta+v');
  await page.keyboard.press('Enter');
  await page.locator('.crumb b', { hasText: 'Reise' }).waitFor();
  await page.waitForTimeout(1200);
  assert.equal(await page.locator('.pop').count(), 0);
  assert.equal(read('Reise.md'), 'Nach Bremen\n');
});
await step('dictating writes where the cursor was', async () => {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.press('F9');
  await page.getByLabel('Text zum Schreiben').fill('Und nach Hamburg.');
  await page.keyboard.press('Enter');
  await until(() => read('Reise.md').includes('Und nach Hamburg.'), 'in the note');
});
await step('one question goes to all that are chosen, and the keys go from one to the next', async () => {
  await btn('Zum Home-Bildschirm').click();
  await page.keyboard.press('ControlOrMeta+j');
  await page.locator('.big button', { hasText: 'Claude Code' }).click();
  await page.getByText('Probe 1').waitFor();
  await btn('Neue Sitzung').click();
  await page.getByRole('menuitem', { name: 'Claude Code', exact: true }).click();
  await until(async () => (await page.locator('.tab').count()) === 2, 'two conversations');
  await until(async () => (await page.evaluate(() => window.home.call('agents'))).value.tabs.every((t) => t.status?.model), 'both are ready');
  await btn('Alle fragen').click();
  await page.getByLabel('Frage an alle').fill('Was blüht?');
  assert.deepEqual(await styles(), []);
  await btn('2 Modelle fragen').click();
  await page.getByText('Gefragt: 2 Modelle').waitFor();
  for (const n of [0, 1]) await until(async () => (await page.locator('.one').nth(n).locator('.xterm-rows').innerText()).includes('<Was blüht?>'), `answer ${n}`);
  const on = () => page.locator('.tab').evaluateAll((all) => all.findIndex((x) => x.classList.contains('on')));
  await page.locator('.xterm').first().click();
  await btn('Nur eine zeigen').click();
  await page.keyboard.press('ControlOrMeta+2');
  await until(async () => (await on()) === 1, 'the second');
  await page.locator('.xterm').first().click();
  await page.keyboard.press('ControlOrMeta+1');
  await until(async () => (await on()) === 0, 'the first');
});
await step('spoken words go into a conversation and are sent', async () => {
  await btn('Hierher diktieren').first().click();
  await page.getByLabel('Text zum Schreiben').fill('Guten Morgen absenden.');
  await page.keyboard.press('Enter');
  await until(async () => (await page.locator('.one').first().locator('.xterm-rows').innerText()).includes('<Guten Morgen>'), 'said and sent');
  // The Enter of a dictation program that is faster than its text.
  await page.locator('.xterm').first().click();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  await app.evaluate(({ clipboard }) => clipboard.writeText('Hallo zwei'));
  await page.keyboard.press('ControlOrMeta+v');
  await until(async () => (await page.locator('.one').first().locator('.xterm-rows').innerText()).includes('<Hallo zwei>'), 'sent after all');
  // A question of the agent is never answered by voice.
  await btn('Hierher diktieren').first().click();
  await page.getByLabel('Text zum Schreiben').fill('frage absenden');
  await page.keyboard.press('Enter');
  await page.getByText('Der Agent wartet auf deine Antwort.').waitFor();
  await page.waitForTimeout(300);
  const before = await page.locator('.one').first().locator('.xterm-rows').innerText();
  for (const t of ['Ja absenden', 'absenden']) {
    await btn('Hierher diktieren').first().click();
    await page.getByLabel('Text zum Schreiben').fill(t);
    await page.keyboard.press('Enter');
    await page.getByText('Die beantwortest du bitte selbst.').waitFor();
    await page.waitForTimeout(600);
  }
  assert.equal(await page.locator('.one').first().locator('.xterm-rows').innerText(), before);
});
await step('programs that are not here yet are shown with the way to them', async () => {
  for (const t of (await page.evaluate(() => window.home.call('agents'))).value.tabs) await page.evaluate((id) => window.home.call('tabClose', id), t.id);
  await page.getByText('Noch nicht auf diesem Rechner').waitFor();
  await page.getByText('Gemini (Google Antigravity)').waitFor();
  await page.locator('.ag').getByRole('button', { name: process.platform === 'win32' ? 'Installieren' : 'Anleitung des Herstellers' }).first().waitFor();
  await picture('agenten-start');
  assert.deepEqual(await styles(), []);
});
await finish();
