// Notes, search, calendar, graph, history and settings in the real program.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, btn, esc, finish, launch, openVault, page, put, root, step, until, vault } from './program.mjs';

put({
  'Willkommen.md': `---\nstatus: aktiv\ntags: [garten, plan]\n---\n# Überblick\n\nEin **fetter** und *kursiver* Satz mit [[Projekte/Hochbeet]] und [Verweis](https://example.org), dazu #garten und \`Code\`.\n\n- [ ] Erde bestellen\n- [x] Holz zuschneiden\n- Punkt\n  - Unterpunkt\n\n> [!warning] Achtung\n> Der Frost kommt früh.\n\n> Ein Zitat.\n\n## Preise\n\n| Teil | Preis |\n| --- | ---: |\n| Holz | 42,50 |\n| Erde | 18,00 |\n\n\`\`\`js\nconst a = 1;\n\`\`\`\n\n![[bild.png]]\n\n---\n\nEnde.\n`,
  'Projekte/Hochbeet.md': '# Hochbeet\n\nZurück zu [[Willkommen]]. Höhe 80 cm.\n',
  'bild.png': readFileSync(join(root, 'packages/desktop/build/icon.png')),
  ...Object.fromEntries(Array.from({ length: 23 }, (_, k) => k + 1).map((i) => [`Sammlung/Notiz ${i}.md`, `Text der Notiz ${i} mit [[Notiz ${(i % 7) + 1}]] und #tag${i % 4}\n`])),
});
await launch();
await step('first start asks for the folder', () => page.getByText('Wo sollen deine Notizen liegen?').waitFor());
await step('overview of an existing folder', () => openVault());
await step('notiz', async () => { await page.locator('.nc', { has: page.locator('b', { hasText: /^Willkommen$/ }) }).locator('.go').click(); await page.locator('.cm-content').waitFor(); });
await step('lesen', async () => { await page.getByRole('radio', { name: 'Lesen' }).click(); await page.locator('.read').waitFor(); });
await step('a link in the note is reached and opened with the keys alone', async () => {
  const link = page.locator('.read').getByRole('link', { name: 'Projekte/Hochbeet' });
  await link.focus();
  await page.keyboard.press('Enter');
  await until(async () => (await page.locator('.nh .h1').inputValue()) === 'Hochbeet', 'the linked note');
  await btn('Zurück').click();
  await until(async () => (await page.locator('.nh .h1').inputValue()) === 'Willkommen', 'back');
});
await step('schreiben', async () => {
  await page.getByRole('radio', { name: 'Schreiben' }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('Neuer Satz.');
  await page.waitForTimeout(1500);
  if (!readFileSync(join(vault, 'Willkommen.md'), 'utf8').includes('Neuer Satz.')) assert.fail('not on disk');
});
await step('another program changes the open note', async () => {
  put({ 'Willkommen.md': readFileSync(join(vault, 'Willkommen.md'), 'utf8').replace('Ende.', 'Ende von aussen.') });
  await page.locator('.cm-content', { hasText: 'Ende von aussen.' }).waitFor();
});
await step('printing waits for the pictures and comes back to writing', async () => {
  await page.evaluate(() => {
    window.print = () => (window.printed = { pictures: [...document.querySelectorAll('.read img')].map((i) => i.complete && i.naturalWidth > 0), text: document.querySelector('.read')?.textContent ?? '' });
  });
  await page.keyboard.press('ControlOrMeta+p');
  await until(() => page.evaluate(() => Boolean(window.printed)), 'print');
  const { pictures, text } = await page.evaluate(() => window.printed);
  assert.deepEqual(pictures, [true]);
  assert.match(text, /Ende von aussen/);
  await page.locator('.cm-content').waitFor();
});
await step('suche', async () => { await page.keyboard.press('ControlOrMeta+k'); await page.locator('.si input').fill('hochbeet'); await page.locator('.drop .nc').first().waitFor(); assert.ok((await page.locator('.kws').boundingBox()).x >= 15, 'the keywords do not stick to the edge'); });
await step('befehle', async () => { await page.locator('.si input').fill('sich'); await page.locator('.cmd').first().waitFor(); });
await esc(); await esc();
await step('kalender', async () => { await btn('Kalender').click(); await page.locator('.cal').waitFor(); }); await esc();
await step('graph', async () => { await btn('Graph').click(); await page.waitForTimeout(2500); }); await esc();
await step('verlauf', async () => { await btn('Verlauf der Notiz').click(); await page.locator('.dlg.wide').waitFor(); await page.waitForTimeout(500); }); await esc();
await step('einstellungen', async () => { await btn('Einstellungen').click(); await page.locator('.set2').waitFor(); });
for (const t of [1, 2, 3, 4, 5, 6, 7, 8, 9]) await step(`einstellungen-${t}`, async () => { await page.locator('.tabs button').nth(t).click(); });
await step('the licences of the parts are there', async () => {
  await page.getByText('Lizenzen der Bausteine').waitFor();
  assert.match(readFileSync(join(root, 'dist/app/LIZENZEN.txt'), 'utf8'), /preact .*MIT/);
});
await step('dunkel', async () => { await page.locator('.tabs button', { hasText: 'Aussehen' }).click(); await page.getByRole('radio', { name: 'Dunkel' }).click(); });
await esc();
await step('dunkel-notiz', async () => {});
await step('dunkel-uebersicht', async () => { await btn('Alle Notizen').click(); await page.locator('.nc').first().waitFor(); }); await esc();
await step('tasten', async () => { await page.keyboard.press('ControlOrMeta+k'); await page.locator('.si input').fill('tasten'); await page.locator('.cmd').first().click(); await page.locator('.ks').first().waitFor(); }); await esc();
// Voice input drops a whole sentence into the field the moment it is there.
await step('diktiert', async () => {
  await page.evaluate(() => {
    new MutationObserver((_, o) => {
      const el = document.querySelector('.si input');
      if (!el) return;
      o.disconnect();
      el.value = 'Hochbeet';
      el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }).observe(document.body, { childList: true, subtree: true });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true }));
  });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.si input').inputValue(), 'Hochbeet');
});
await esc();
await esc();
await step('neue-notiz', async () => { await page.keyboard.press('ControlOrMeta+n'); await page.waitForTimeout(600); });
await step('schmal', async () => { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 480)); });
await finish();
