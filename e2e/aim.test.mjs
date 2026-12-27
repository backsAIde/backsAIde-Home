// The overview keeps still while somebody aims at a note, although notes change at that moment.
import assert from 'node:assert/strict';
import { card, finish, launch, openVault, page, put, step } from './program.mjs';

const NAMES = ['Garten', 'Haus', 'Quellen', 'Liste', 'Bild', 'Wand'];
put(Object.fromEntries(NAMES.map((n) => [`${n}.md`, `Text ${n}\n`])));
await launch();
await openVault();
const write = async (name, text) => {
  const ok = await page.evaluate(async ([p, x]) => {
    const [t, s] = [await window.home.call('read', p), await window.home.call('state')];
    return (await window.home.call('write', p, x, t.value.hash, s.value.vault.path)).ok;
  }, [`${name}.md`, text]);
  assert.ok(ok, 'the note was changed');
};
/** Like a person: looks where it is, goes there, presses a moment later. */
const aim = async (name, between = async () => undefined) => {
  const at = await card(name).locator('.go').boundingBox();
  await page.mouse.move(at.x + 40, at.y + 40);
  await between();
  await page.waitForTimeout(120);
  await page.mouse.click(at.x + 40, at.y + 40);
  await page.waitForTimeout(250);
  assert.equal(await page.locator('.crumb b').textContent(), name);
};
await step('right after a change the click leads to the note that was aimed at', async () => {
  for (let i = 0; i < 12; i++) {
    await write(NAMES[i % 6], `Text ${i}\n`);
    await page.waitForTimeout((i * 37) % 140);
    await page.keyboard.press('ControlOrMeta+o');
    await aim(NAMES[(i + 3) % 6]);
  }
});
await step('a change while the mouse is on its way does not move the notes', async () => {
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('ControlOrMeta+o');
    await card(NAMES[i]).waitFor();
    await aim(NAMES[(i + 2) % 6], async () => (await write(NAMES[i], `Noch einmal ${i}\n`), page.waitForTimeout(200)));
  }
  // Afterwards the list shows the new order by itself.
  await page.keyboard.press('ControlOrMeta+o');
  await write('Garten', 'zuletzt\n');
  await page.locator('.nc').first().locator('b', { hasText: 'Garten' }).waitFor();
});
await finish();
