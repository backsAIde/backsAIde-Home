// Every text of the main views has enough contrast in every colour style, light and dark.
import assert from 'node:assert/strict';
import { btn, contrast, esc, finish, launch, openNote, openVault, page, put, settings, step, styles } from './program.mjs';

put({
  'Reise.md': '---\nort: Bremen\n---\n# Reise\n\nMit [[Packliste]], [[Fehlt]] und #urlaub, `Code`, ==markiert==, [Link](https://example.org)\n\n> [!warning] Achtung\n> Ausweis\n\n- [x] Zug\n- [ ] Zelt\n\n```js\nconst a = \'b\'; // c\n```\n',
  'Packliste.md': '- [ ] Zelt\n',
});
await launch();
await openVault();
await step('every text can be read in every colour style', async () => {
  const bad = [];
  const views = [
    async () => { await page.keyboard.press('ControlOrMeta+o'); await page.locator('.nc').first().waitFor(); },
    async () => { await esc(); await openNote('Reise'); },
    async () => { await page.keyboard.press('ControlOrMeta+e'); await page.locator('.read').waitFor(); await page.keyboard.press('ControlOrMeta+e'); },
    async () => { await settings('Sicherung'); },
    async () => { await page.locator('.tabs button', { hasText: 'Aussehen' }).click(); },
    async () => { await esc(); await btn('Kalender').click(); await page.locator('.cal').waitFor(); },
    async () => { await esc(); },
  ];
  // The measuring itself: a faint text has to be found.
  assert.equal((await page.evaluate(contrast)).length, 0);
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<p id="faint" style="position:fixed;top:0;background:#fff;color:#999">blass</p>'));
  assert.match((await page.evaluate(contrast)).join(), /blass“ 2\.8/);
  await page.evaluate(() => document.getElementById('faint').remove());
  for (const go of views) {
    await go();
    bad.push(...(await styles()));
  }
  assert.deepEqual([...new Set(bad)], []);
});
await finish();
