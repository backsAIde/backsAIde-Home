// The program in another language: everything a person sees is in that language, and the same functions work.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { choose, esc, finish, launch, page, picture, put, root, step, vault } from './program.mjs';

const lang = !process.env.E2E_SPRACHE || process.env.E2E_SPRACHE === 'de' ? 'en' : process.env.E2E_SPRACHE;
const dict = JSON.parse(readFileSync(join(root, 'packages/i18n', `${lang}.json`), 'utf8'));
const mac = process.platform === 'darwin';
const T = (k) => (dict[k] ?? k).replace(/(?<!\p{L})(?:Strg|Ctrl)(?!\p{L})/gu, mac ? '⌘' : 'Ctrl');
// Words only German has, and its letters. Names of the languages are written in their own.
const GERMAN = /\b(?:und|oder|nicht|ist|sind|wird|werden|der|das|dein|deine|deinen|eine|einen|keine|noch|auf|mit|für|von|zum|zur|Notiz|Notizen|Aufgabe|Einstellungen|Ordner|Sicherung)\b|[äöß]/;
const words = () =>
  page.evaluate(() => {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (walk.currentNode.parentElement?.closest('.cm-editor, .xterm, style, .nc, .nl') === null) out.push(walk.currentNode.data);
    for (const e of document.querySelectorAll('[title], [aria-label], [placeholder]')) if (!e.closest('.nc, .nl')) out.push(e.title, e.getAttribute('aria-label'), e.getAttribute('placeholder'));
    return out.filter((t) => t && t.trim()).map((t) => t.trim());
  });
const german = new Map();
const own = (t) => t.replaceAll('Meine Notizen', '');
const wide = [];
const look = async (where) => {
  await page.waitForTimeout(150);
  for (const t of await words()) if (GERMAN.test(own(t)) && !german.has(t)) german.set(t, where);
  // Longer words must not run over the edge of the window.
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) wide.push(where);
};
put({ 'One.md': '# One\n\n- [ ] milk\n- [x] bread\n\n[[Two]] #tag\n', 'Two.md': 'text\n' });
await launch(undefined, { BACKSAIDE_HOME_SPRACHE: lang });

await step('the first page', async () => {
  assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
  await look('start');
  await picture('start');
});
await step('a folder is opened', async () => {
  await choose(vault);
  await page.locator('.big button').nth(1).click();
  await page.locator('.nc, .nl').first().waitFor();
});
await step('the first page with notes, the calendar, the tasks, the graph', async () => {
  await look('home');
  await picture('home');
  for (const [keys, where] of [['ControlOrMeta+t', 'tasks'], ['ControlOrMeta+g', 'graph'], ['ControlOrMeta+m', 'mail'], ['ControlOrMeta+j', 'agents'], ['F8', 'talk']]) {
    await page.keyboard.press(keys);
    await look(where);
    await picture(where);
    await esc();
    if (where === 'agents') await page.keyboard.press(keys);
  }
  await page.getByRole('button', { name: T('Kalender'), exact: true }).first().click();
  await look('days');
  await esc();
});
await step('every page of the settings', async () => {
  await page.keyboard.press('ControlOrMeta+,');
  const tabs = page.getByRole('tab');
  await tabs.first().waitFor();
  assert.equal(await tabs.count(), 10);
  for (let i = 0; i < (await tabs.count()); i++) {
    await tabs.nth(i).click();
    await page.waitForTimeout(250);
    await look(`settings ${await tabs.nth(i).textContent()}`);
    await picture(`settings-${i}`);
  }
  await esc();
});
await step('a note, its tools and the search with its functions', async () => {
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('One');
  await page.locator('.nc, .nl').filter({ hasText: 'One' }).first().click();
  await page.locator('.cm-content').waitFor();
  await look('note');
  await picture('note');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.ov.notes input').first().fill(T('Kalender'));
  await page.locator('.cmds button').filter({ hasText: T('Kalender') }).first().click();
  await page.locator('.dlg.days').waitFor();
  await esc();
});
await step('a spoken command in this language', async () => {
  await page.keyboard.press('F8');
  await page.locator('.dlg.talk input:not([type=checkbox])').fill({ en: 'Open the calendar', fr: 'Ouvre le calendrier', es: 'Abre el calendario' }[lang]);
  await page.keyboard.press('Enter');
  await page.locator('.dlg.days').waitFor();
  await esc();
});
await step('a spoken wish that takes something away asks first', async () => {
  await page.keyboard.press('F8');
  await page.locator('.dlg.talk input:not([type=checkbox])').fill({ en: 'Delete this note', fr: 'Supprime la note', es: 'Borra la nota' }[lang]);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.dlg.talk').count(), 1, 'it waits');
  assert.ok(existsSync(join(vault, 'One.md')));
  await picture('asks');
  await esc();
  await page.waitForTimeout(300);
  assert.ok(existsSync(join(vault, 'One.md')), 'nothing was taken away');
});
await step('a mistake is told in this language too', async () => {
  const r = await page.evaluate(() => window.home.call('backupTime', 'x', [1]));
  assert.equal(r.message, T('Bitte eine Uhrzeit wie 20:00 eingeben.'));
});
await step('the small window', async () => {
  const html = readFileSync(join(root, 'dist/app/ui', `schnell.${lang}.html`), 'utf8');
  assert.ok(html.includes(T('Was willst du festhalten?')));
  assert.ok(!GERMAN.test(html.replace(/<[^>]+>/g, ' ')));
});
await step('no German is left, and nothing runs over the edge', () => {
  assert.deepEqual(Object.fromEntries(german), {});
  assert.deepEqual(wide, []);
  assert.ok(vault);
});
await finish();
