// The overview keeps still while somebody aims at a note, although notes change at that moment.
import assert from 'node:assert/strict';
import { app, card, esc, finish, launch, openVault, page, put, step } from './program.mjs';

const NAMES = ['Garten', 'Haus', 'Quellen', 'Liste', 'Bild', 'Wand'];
put(Object.fromEntries(NAMES.map((n) => [`${n}.md`, `Text ${n}\n`])));
await launch();
await openVault();
/** Which note is open. In a small window its name in the bar is not shown. */
const open = (name) => page.locator('.crumb b', { hasText: name }).waitFor({ state: 'attached' });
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
});
await step('however long the mouse rests, each note keeps its place, and gets its new one when the mouse leaves', async () => {
  for (const rest of [50, 900]) {
    await page.keyboard.press('ControlOrMeta+o');
    await page.locator('.nc').nth(5).waitFor();
    const names = await page.locator('.nc .go b').allTextContents();
    await aim(names[2], async () => {
      await page.waitForTimeout(rest);
      await write(names[5], `Ruht ${rest}\n`);
      await page.waitForTimeout(500);
      assert.deepEqual(await page.locator('.nc .go b').allTextContents(), names, 'nothing moved');
    });
  }
  await page.keyboard.press('ControlOrMeta+o');
  await page.mouse.move(400, 5);
  await write('Garten', 'zuletzt\n');
  await page.locator('.nc').first().locator('b', { hasText: 'Garten' }).waitFor();
});
/** Reading these notes takes a while from now on, as on a slow disk. */
const slow = (ms) => app.evaluate(({ ipcMain }, wait) => {
  const all = ipcMain._invokeHandlers;
  globalThis.quickly ??= all.get('home:call');
  all.set('home:call', async (e, name, ...args) => {
    if (name === 'read') await new Promise((r) => setTimeout(r, wait[args[0]] ?? 0));
    return globalThis.quickly(e, name, ...args);
  });
}, ms);
await step('a note that takes long to open does not close what was opened meanwhile', async () => {
  await page.keyboard.press('ControlOrMeta+o');
  await card('Haus').locator('.go').click();
  await open('Haus');
  await slow({ 'Wand.md': 900 });
  await page.keyboard.press('ControlOrMeta+o');
  await card('Wand').locator('.go').click();
  await page.waitForTimeout(100);
  await page.keyboard.press('F8');
  await page.locator('.talk').waitFor();
  await open('Wand');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.talk').count(), 1, 'the window for speaking is still there');
  await esc();
});
await step('of two notes the one chosen last stays open', async () => {
  await slow({ 'Bild.md': 900 });
  await page.keyboard.press('ControlOrMeta+o');
  await card('Bild').locator('.go').click();
  await page.waitForTimeout(100);
  await card('Liste').locator('.go').click();
  await page.waitForTimeout(1300);
  assert.equal(await page.locator('.crumb b').textContent(), 'Liste');
  await slow({});
});
await step('going back that is overtaken by another note loses nothing of the way', async () => {
  const at = async (name) => {
    await page.keyboard.press('ControlOrMeta+o');
    await card(name).locator('.go').click();
    await open(name);
  };
  await at('Garten');
  await at('Quellen');
  await page.waitForTimeout(300);
  await slow({ 'Garten.md': 900 });
  await page.getByRole('button', { name: /^Zurück/ }).first().click();
  await page.waitForTimeout(80);
  await at('Haus');
  await page.waitForTimeout(1200);
  await slow({});
  const back = async (name) => {
    await page.getByRole('button', { name: /^Zurück/ }).first().click();
    await open(name);
  };
  await back('Quellen');
  await back('Garten');
});
await step('a list that was opened anew meanwhile stays', async () => {
  await slow({ 'Bild.md': 900 });
  await page.keyboard.press('ControlOrMeta+o');
  await card('Bild').locator('.go').click();
  await esc();
  await page.keyboard.press('ControlOrMeta+o');
  await open('Bild');
  await page.waitForTimeout(200);
  assert.ok(await page.locator('.pop .nc').first().isVisible(), 'the list is still there');
  await slow({});
});
await finish();
