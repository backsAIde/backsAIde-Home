// What can be switched on and off: the folders beside the note, the look behind a link, the menu of „/“, taking a note
// apart and putting two together, footnotes, names without a link, folding, lines, lining up cards, and new versions.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { app, btn, card, contrast, esc, filesIn, finish, launch, openNote, openVault, page, picture, put, quit, settings, step, styles, until, vault, work } from './program.mjs';

const read = (path) => readFileSync(join(vault, path), 'utf8');
// A file that is just being put in place may be gone before it is read: then the sums do not fit yet. One that stays shows.
const sum = (f) => { try { return createHash('sha256').update(readFileSync(f)).digest('hex'); } catch { return 'gone'; } };
const sums = () => Object.fromEntries(filesIn(vault).filter((f) => !f.includes('.trash')).sort().map((f) => [f.slice(vault.length + 1).replaceAll('\\', '/'), sum(f)]));
put({
  'Garten.md': '# Garten\n\nErde und Wasser.\n\n## Zaun\n\nHolz vom Baumarkt.\n\n## Tor\n\nEisen.\n',
  'Haus.md': 'Das Haus hat einen [[Garten]] und [[Garten#Zaun|einen Zaun]]. Der Keller ist trocken.\n\n## Dach\n\nZiegel.\n\n## Fenster\n\nGlas.\n',
  'Räume/Keller.md': 'Hier steht das Haus drauf.\n',
  'Räume/Oben/Boden.md': 'Unter dem Dach.\n',
  'Quellen.md': 'Ein Satz[^1] und noch einer[^b].\n\n- [ ] offen\n\n[^1]: Das Buch.\n[^b]: Die Zeitung.\n',
  'Liste.md': '# Eins\n\ntext eins\n\n- Obst\n\t- Apfel\n\t- Birne\n- Brot\n\n# Zwei\n\ntext zwei\n',
  'Bild.md': '![[nur.png]]\n',
  'nur.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
  'Wand.canvas': JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: 'Eins', x: 0, y: 0, width: 200, height: 100 }, { id: 'b', type: 'text', text: 'Zwei', x: 400, y: 0, width: 200, height: 100 }], edges: [] }),
});
const start = sums();

// Stands in for GitHub: a list of releases and signed packages, on this computer.
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const setup = Buffer.alloc(3_000_000, 7);
const NAME = 'backsAIde-Home-Setup-99.0.0.exe';
const list = Buffer.from(`${createHash('sha256').update(setup).digest('hex')}  ${NAME}\n`);
let asked = 0;
const shop = createServer((q, a) => {
  asked++;
  const base = `http://127.0.0.1:${shop.address().port}/`;
  const name = q.url.slice(1);
  if (name === 'liste') return a.end(JSON.stringify([{ tag_name: 'v99.0.0', draft: false, body: '## Neu\n\n- Alles wird besser', assets: [NAME, 'SHA256SUMS.txt', 'SHA256SUMS.txt.sig'].map((n) => ({ name: n, size: n === NAME ? setup.length : 90, browser_download_url: base + n })) }]));
  a.end(name === NAME ? setup : name.endsWith('.sig') ? sign(null, list, privateKey).toString('base64') : list);
});
await new Promise((r) => shop.listen(0, '127.0.0.1', r));
const port = shop.address().port;
const FEED = JSON.stringify({ list: `http://127.0.0.1:${port}/liste`, files: `http://127.0.0.1:${port}/`, key: publicKey.export({ type: 'spki', format: 'pem' }) });

await launch(undefined, { BACKSAIDE_HOME_FEED: FEED });
await openVault();
const row = (name) => page.locator('.trr', { has: page.locator('.trn', { hasText: new RegExp(`^${name}$`) }) });
const set = async (f) => {
  await page.evaluate((x) => window.home.call('setFunctions', x), f);
  await page.waitForTimeout(250);
};
/** The hidden page that reads pictures has a window too. */
const size = async (w, h) => (await app.browserWindow(page)).evaluate((win, [x, y]) => win.setSize(x, y), [w, h]);
const type = async (text) => {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(text);
};

await step('the folders are not there until they are wanted', async () => {
  assert.equal(await page.locator('.tree').count(), 0);
  await btn('Ordnerbaum einblenden').click();
  await row('Räume').waitFor();
  assert.equal(await row('Keller').count(), 0);
  await row('Räume').click();
  await row('Keller').click();
  await page.locator('.nh').waitFor();
  await until(async () => (await row('Keller').getAttribute('aria-selected')) === 'true', 'the open note is marked');
  const [t, m] = [await page.locator('.tree').boundingBox(), await page.locator('.main').boundingBox()];
  assert.ok(Math.abs(t.x + t.width - m.x) < 1 && m.width > 600, 'the note keeps the rest of the window');
});
await step('a note opened elsewhere is shown in its folder', async () => {
  await openNote('Boden');
  await until(async () => (await row('Boden').getAttribute('aria-selected')) === 'true', 'unfolded down to it');
});
await step('the folders are led with the keys', async () => {
  await page.locator('.trb').focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await until(async () => (await row('Keller').count()) === 0, 'folded');
  await page.keyboard.press('ArrowRight');
  await row('Keller').waitFor();
  await page.keyboard.type('g');
  await page.keyboard.press('Enter');
  await until(async () => (await page.locator('.crumb b').textContent()) === 'Garten', 'opened');
  await page.locator('.trb').focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Umbenennen' }).waitFor();
  await esc();
});
await step('dragging moves, and one click takes it back', async () => {
  await row('Garten').dragTo(row('Räume'));
  await until(() => existsSync(join(vault, 'Räume/Garten.md')), 'moved');
  await page.locator('.toast button', { hasText: 'Rückgängig' }).click();
  await until(() => existsSync(join(vault, 'Garten.md')), 'back');
  await until(() => JSON.stringify(sums()) === JSON.stringify(start), 'every note as it was');
});
await step('right click, width, and what is remembered', async () => {
  await row('Räume').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Neue Notiz hier' }).waitFor();
  await picture('baum-menue');
  await esc();
  const w = (await page.locator('.tree').boundingBox()).width;
  await page.locator('.trw').focus();
  await page.keyboard.press('ArrowRight');
  await until(async () => (await page.locator('.tree').boundingBox()).width > w, 'wider');
  const s = await page.evaluate(() => window.home.call('state'));
  assert.equal(s.value.vault.tree.open, true);
});
await step('in a narrow window it lies over the note and goes after a choice', async () => {
  await size(800, 700);
  await until(async () => (await page.locator('.tree').count()) === 0, 'not in the way');
  await page.keyboard.press('ControlOrMeta+Shift+e');
  await page.locator('.tree.over').waitFor();
  await picture('baum-schmal');
  await row('Haus').click();
  await until(async () => (await page.locator('.tree').count()) === 0, 'gone');
  assert.equal(await page.locator('.crumb b').textContent(), 'Haus');
  await size(1360, 860);
  await page.locator('.tree').waitFor();
});
await step('the look behind a link: reading at once, writing only with Ctrl', async () => {
  await openNote('Haus');
  await page.locator('.cm-wl[data-to="Garten"]').first().hover();
  await page.waitForTimeout(700);
  assert.equal(await page.locator('.peek').count(), 0);
  await page.keyboard.down('Control');
  await page.locator('.peek', { hasText: 'Erde und Wasser' }).waitFor();
  await page.keyboard.up('Control');
  await page.mouse.move(1000, 600);
  await page.locator('.peek').waitFor({ state: 'detached' });
  await page.locator('.cm-wl[data-to="Garten"]').first().hover();
  await page.keyboard.down('Control');
  await page.locator('.peek').waitFor();
  await page.keyboard.up('Control');
  await page.evaluate(() => document.documentElement.dispatchEvent(new MouseEvent('mouseleave')));
  await page.locator('.peek').waitFor({ state: 'detached' });
  await page.mouse.move(1000, 600);
  await page.getByRole('radio', { name: 'Lesen' }).click();
  await page.locator('.wl', { hasText: 'einen Zaun' }).hover();
  await page.locator('.peek', { hasText: 'Holz vom Baumarkt' }).waitFor();
  assert.equal(await page.locator('.peek', { hasText: 'Eisen' }).count(), 0, 'only the place the link means');
  await picture('vorschau');
  await esc();
  await page.locator('.peek').waitFor({ state: 'detached' });
  await page.getByRole('radio', { name: 'Schreiben' }).click();
});
await step('„/“ offers what can be put in', async () => {
  await openNote('Liste');
  await type('\n/tab');
  await page.locator('.cm-tooltip-autocomplete li', { hasText: 'Tabelle' }).waitFor();
  await picture('slash');
  // For a moment the list does not take a key, so that nobody chooses by accident.
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await until(() => read('Liste.md').includes('| Spalte 1 | Spalte 2 |'), 'a table');
  assert.ok(!read('Liste.md').includes('/tab'));
  await type('\n\n/');
  await page.locator('.cm-tooltip-autocomplete').waitFor();
  await esc();
  await page.keyboard.type(' bleibt, 1/2 und https://a.de/b');
  await until(() => read('Liste.md').includes('/ bleibt, 1/2 und https://a.de/b'), 'the sign stays');
  assert.equal(await page.locator('.cm-tooltip-autocomplete').count(), 0);
  writeFileSync(join(vault, 'Liste.md'), '# Eins\n\ntext eins\n\n- Obst\n\t- Apfel\n\t- Birne\n- Brot\n\n# Zwei\n\ntext zwei\n');
  await page.waitForTimeout(600);
});
await step('a section goes into a note of its own and comes back', async () => {
  await openNote('Haus');
  await page.locator('.cm-line', { hasText: 'Ziegel' }).click();
  await btn('Weitere Funktionen').click();
  await page.getByRole('menuitem', { name: 'Als eigene Notiz auslagern' }).click();
  assert.equal(await page.locator('.dlg input').inputValue(), 'Dach');
  await btn('Auslagern').click();
  await until(() => existsSync(join(vault, 'Dach.md')) && read('Haus.md').includes('[[Dach]]'), 'made, and a link left');
  assert.equal(read('Dach.md'), '## Dach\n\nZiegel.\n');
  assert.match(read('Haus.md'), /trocken\.\n\n\[\[Dach\]\]\n\n## Fenster/);
  await page.locator('.cm-wl', { hasText: 'Dach' }).waitFor();
  await page.locator('.toast button', { hasText: 'Rückgängig' }).click();
  await until(() => JSON.stringify(sums()) === JSON.stringify(start), 'every note as it was');
});
await step('two notes become one and come apart again', async () => {
  await openNote('Garten');
  await btn('Weitere Funktionen').click();
  await page.getByRole('menuitem', { name: 'Mit anderer Notiz zusammenführen' }).click();
  await page.locator('.chl button', { hasText: 'Keller' }).click();
  await btn('Zusammenführen').click();
  await until(async () => (await page.locator('.crumb b').textContent()) === 'Keller', 'the other note is open');
  assert.match(read('Räume/Keller.md'), /drauf\.\n\n# Garten/);
  assert.match(read('Haus.md'), /\[\[Keller\]\] und \[\[Keller#Zaun\|einen Zaun\]\]/);
  assert.ok(!existsSync(join(vault, 'Garten.md')));
  await page.locator('.toast button', { hasText: 'Rückgängig' }).click();
  await until(() => JSON.stringify(sums()) === JSON.stringify(start), 'every note as it was');
  await until(async () => (await page.locator('.crumb b').textContent()) === 'Garten', 'and open again');
});
await step('footnotes lead down and back, and tasks still tick', async () => {
  await openNote('Quellen');
  await page.getByRole('radio', { name: 'Lesen' }).click();
  await page.locator('.fn a').nth(1).click();
  await until(async () => page.evaluate(() => document.activeElement?.getAttribute('data-note') === '2'), 'at its explanation');
  assert.match(await page.locator('.fns').textContent(), /Das Buch.*Die Zeitung/s);
  await picture('fussnoten');
  await page.locator('.fns button').nth(1).click();
  await until(async () => page.evaluate(() => document.activeElement?.getAttribute('data-ref') === '2'), 'back in the text');
  await page.locator('.read .cb').click();
  await until(() => read('Quellen.md').includes('- [x] offen'), 'ticked');
  await page.locator('.read .cb').click();
  await until(() => read('Quellen.md').includes('- [ ] offen'), 'unticked');
  await set({ footnotes: false });
  await until(async () => (await page.locator('.read').textContent()).includes('[^1]: Das Buch.'), 'as it is written');
  await set({ footnotes: true });
  await page.getByRole('radio', { name: 'Schreiben' }).click();
  await page.locator('.cm-line').first().click();
  await btn('Weitere Funktionen').click();
  await page.getByRole('menuitem', { name: 'Fußnote einfügen' }).click();
  await page.keyboard.type('Neu dazu');
  await until(() => /\[\^2\].*\[\^2\]: Neu dazu/s.test(read('Quellen.md')), 'the next free number');
});
await step('where a note leads, and a name that becomes a link', async () => {
  await openNote('Haus');
  await page.locator('.sth', { hasText: 'Verweist auf' }).click();
  await page.locator('.blk', { hasText: 'Garten' }).first().waitFor();
  await page.locator('.sth', { hasText: 'Erwähnung' }).click();
  await picture('erwaehnungen');
  await page.getByRole('button', { name: '„Keller“ verknüpfen' }).click();
  await until(() => read('Haus.md').includes('Der [[Keller]] ist'), 'linked');
});
await step('headings and lists fold, writing and reading, and the text stays', async () => {
  await set({ fold: true, lineNumbers: true, guides: true });
  await openNote('Liste');
  const before = read('Liste.md');
  // While the editor draws itself anew, there is nothing to measure for a moment.
  let three, line;
  await until(async () => {
    three = await page.locator('.cm-gutterElement', { hasText: /^3$/ }).boundingBox();
    line = await page.locator('.cm-line', { hasText: 'text eins' }).boundingBox();
    return three && line && Math.abs(three.y - line.y) < 3;
  }, 'the numbers stand beside their lines');
  assert.ok(three.x + three.width <= line.x + 1 && Math.abs(three.y - line.y) < 3, `beside its line: ${JSON.stringify([three, line])}`);
  await picture('falten');
  await page.locator('.ed').hover();
  await page.locator('.cm-gutterElement .fa').first().click();
  await until(async () => (await page.locator('.cm-line', { hasText: 'text eins' }).count()) === 0, 'folded');
  assert.equal(await page.locator('.cm-line', { hasText: 'text zwei' }).count(), 1);
  await page.locator('.cm-line', { hasText: 'Eins' }).click();
  await page.keyboard.press('ControlOrMeta+Shift+x');
  await page.locator('.cm-line', { hasText: 'text eins' }).waitFor();
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.si input').fill('Alles einklappen');
  await page.keyboard.press('Enter');
  await until(async () => (await page.locator('.cm-foldPlaceholder').count()) === 2, 'both');
  await page.getByRole('radio', { name: 'Lesen' }).click();
  await page.locator('.read h1').first().hover();
  await page.locator('.read h1 .fb').first().click();
  await until(async () => !(await page.locator('.read p', { hasText: 'text eins' }).isVisible()), 'folded while reading');
  await picture('falten-lesen');
  await btn('Gliederung (Strg Umschalt O)').click();
  await page.locator('.chl button', { hasText: 'Zwei' }).click();
  await page.getByRole('radio', { name: 'Schreiben' }).click();
  assert.equal(read('Liste.md'), before);
  await set({ fold: false, lineNumbers: false, guides: false });
  await until(async () => (await page.locator('.cm-gutters').count()) === 0 && (await page.locator('.cm-foldPlaceholder').count()) === 0, 'all gone');
});
await step('the text can be kept narrow, and notes can open to be read', async () => {
  await set({ narrow: true });
  const [ed, main] = [await page.locator('.ed').boundingBox(), await page.locator('.main').boundingBox()];
  assert.ok(ed.width <= 740 && Math.abs(ed.x - main.x - (main.x + main.width - ed.x - ed.width)) < 20, `in the middle: ${JSON.stringify([ed, main])}`);
  await picture('schmaler-text');
  await set({ narrow: false });
  await settings('Notizen');
  await page.getByRole('radio', { name: 'Zum Lesen' }).click();
  // At once, before the answer to the switch can be there.
  await page.evaluate(() => {
    const b = (text) => [...document.querySelectorAll('.pop [role=radio]')].find((x) => x.textContent.trim() === text).click();
    b('Zum Schreiben');
    b('Zum Lesen');
  });
  await esc();
  await openNote('Garten');
  await page.locator('.read').waitFor();
  await page.keyboard.press('ControlOrMeta+n');
  await page.locator('.cm-content').waitFor();
  await esc();
  await page.evaluate(() => window.home.call('setNotes', { opens: 'zuletzt' }));
});
await step('a setting that is refused does not stay on the screen', async () => {
  await settings('Notizen');
  const field = page.getByLabel('Ordner für neue Notizen');
  const was = await field.inputValue();
  await field.fill('../weg');
  await field.press('Enter');
  await page.locator('.toast').waitFor();
  await until(async () => (await field.inputValue()) === was, 'the real one is back');
  // What the other parts of the window go by is the real one as well.
  await esc();
  await settings('Notizen');
  assert.equal(await page.getByLabel('Ordner für neue Notizen').inputValue(), was);
  await esc();
});
await step('cards of a board line up', async () => {
  await set({ snap: true });
  await page.keyboard.press('ControlOrMeta+o');
  await card('Wand').locator('.go').click();
  const a = page.locator('[data-node=a]');
  const b = await a.boundingBox();
  await page.mouse.move(b.x + 20, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 100, b.y + 103, { steps: 4 });
  await page.mouse.up();
  await until(() => JSON.parse(read('Wand.canvas')).nodes.find((n) => n.id === 'a').x !== 0, 'moved');
  const n = JSON.parse(read('Wand.canvas')).nodes.find((x) => x.id === 'a');
  assert.deepEqual([n.x % 20 === 0 || [n.x, n.x + 100, n.x + 200].some((x) => [400, 500, 600].includes(x)), n.y % 20 === 0 || [n.y, n.y + 50, n.y + 100].some((y) => [0, 50, 100].includes(y))], [true, true], JSON.stringify(n));
});
await step('a picture only the deleted note uses can go along, and comes back with it', async () => {
  await set({ orphans: true });
  await openNote('Bild');
  await btn('Weitere Funktionen').click();
  await page.getByRole('menuitem', { name: 'In den Papierkorb' }).click();
  await btn('Mit in den Papierkorb').click();
  await until(() => !existsSync(join(vault, 'Bild.md')) && !existsSync(join(vault, 'nur.png')), 'both gone');
  await page.locator('.toast button', { hasText: 'Rückgängig' }).click();
  await until(() => existsSync(join(vault, 'Bild.md')) && existsSync(join(vault, 'nur.png')), 'both back');
  assert.equal(sums()['nur.png'], start['nur.png']);
});
await step('what is switched off is gone everywhere', async () => {
  const notes = sums();
  await settings('Module');
  await picture('schalter');
  for (const n of ['Ordnerbaum', 'Seitenvorschau', 'Menü mit „/“', 'Auslagern und zusammenführen', 'Fußnoten', 'Verweise und Erwähnungen']) await page.getByRole('switch', { name: n, exact: true }).click();
  await esc();
  await until(async () => (await page.locator('.tree').count()) === 0, 'no tree');
  assert.equal(await btn('Ordnerbaum einblenden').count(), 0);
  await page.keyboard.press('ControlOrMeta+Shift+e');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.tree').count(), 0, 'the keys do nothing');
  await openNote('Haus');
  await page.waitForTimeout(900);
  assert.equal(await page.locator('.sth', { hasText: 'Verweist auf' }).count(), 0);
  await set({ fold: false });
  await btn('Weitere Funktionen').click();
  for (const n of ['Als eigene Notiz auslagern', 'Mit anderer Notiz zusammenführen', 'Fußnote einfügen', 'Alles einklappen']) assert.equal(await page.getByRole('menuitem', { name: n }).count(), 0, n);
  await esc();
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' /');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.cm-tooltip-autocomplete').count(), 0);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.si input').fill('Ordnerbaum');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.cmd', { hasText: 'Ordnerbaum einblenden' }).count(), 0);
  await esc();
  await page.waitForTimeout(700);
  assert.deepEqual(sums(), notes, 'no note was touched by a switch');
  await set({ tree: true, preview: true, slash: true, parts: true, footnotes: true, outgoing: true });
});
await step('a new version is only looked for when the person asks', async () => {
  assert.equal(asked, 0, 'nobody was asked so far');
  await settings('Über');
  await page.getByText('greift backsAIde Home nicht auf das Internet zu').waitFor();
  assert.equal(await page.getByRole('switch', { name: 'Einmal am Tag nachsehen' }).getAttribute('aria-checked'), 'false');
  await btn('Nach neuer Version suchen').click();
  await page.getByText('Version 99.0.0 ist da').waitFor();
  await page.locator('.upd', { hasText: 'Alles wird besser' }).waitFor();
  assert.equal(asked, 1, 'asked once, nothing loaded');
  await picture('neue-version');
  if (process.platform === 'win32') {
    await page.getByRole('button', { name: /^Laden, / }).click();
    await page.getByText('ist geladen und geprüft').waitFor();
    assert.deepEqual(readdirSync(join(work, 'daten', 'update')), [NAME]);
    await btn('Installieren').click();
    await page.locator('.dlg', { hasText: 'installieren?' }).waitFor();
    await btn('Abbrechen').click();
  } else await btn('Zur Downloadseite').waitFor();
  await esc();
  await page.locator('.st .new', { hasText: '99.0.0' }).waitFor();
});
await step('everything new can be read in every colour', async () => {
  await openNote('Haus');
  await page.locator('.tree').waitFor();
  assert.deepEqual(await styles(), []);
  await settings('Module');
  await page.waitForTimeout(300);
  assert.deepEqual(await page.evaluate(contrast), []);
  await esc();
});
await step('after a new start everything is as it was left', async () => {
  await quit();
  await launch(undefined, { BACKSAIDE_HOME_FEED: FEED });
  await page.locator('.tree').waitFor();
  await until(async () => (await row('Keller').count()) === 1, 'the folder is still open');
  assert.equal(existsSync(join(work, 'daten', 'update', NAME)), false, 'a package that was not used is cleared away');
});
shop.close();
await finish();
