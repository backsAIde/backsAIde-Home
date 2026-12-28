// Making something new with a name and a place, several areas, colours of folders, and the right click on an entry of a list.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, btn, card, choose, esc, finish, launch, openNote, openVault, page, put, step, styles, until, vault, work } from './program.mjs';

put({ 'Einkauf.md': '# Einkauf\n\n- *Tomaten*\n- [ ] Brot\n  vom Bäcker\n- Milch\n', 'Garten/Beet.md': 'Tomaten\n' });
const other = join(work, 'rezepte');
put({ 'Suppe.md': 'Aus Tomaten gekocht\n' }, other);
const read = (p) => readFileSync(join(vault, p), 'utf8');
const menu = async (what, name) => {
  await page.locator('.ov').getByRole('button', { name: what, exact: true }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
};
/** The menu of the system cannot be clicked from outside: its entries are caught, and the wanted one is run. */
const right = async (line, want) => {
  await app.evaluate(({ Menu }) => {
    const real = Menu.buildFromTemplate.bind(Menu);
    globalThis.caught = null;
    Menu.buildFromTemplate = (t) => {
      if (!t.some((x) => x.label === 'Alles markieren')) return real(t);
      globalThis.caught = t;
      return { popup: () => undefined };
    };
  });
  await page.locator('.cm-line', { hasText: line }).first().click({ button: 'right', position: { x: 40, y: 8 } });
  await until(() => app.evaluate(() => globalThis.caught !== null), `menu for ${line}`);
  return app.evaluate((_e, w) => {
    const t = globalThis.caught;
    if (w) t.find((x) => x.label === w).click();
    return t.map((x) => x.label ?? '-');
  }, want);
};

await launch();
await openVault();
await step('something new gets its name and its place', async () => {
  await menu('Neu anlegen', 'Notiz');
  await page.getByLabel('Name', { exact: true }).fill('Dünger');
  await page.getByLabel('Speicherort').selectOption('Garten');
  await btn('Anlegen').click();
  await page.locator('.nh').waitFor();
  await until(() => existsSync(join(vault, 'Garten', 'Dünger.md')), 'the note lies in the folder');
  await btn('Zum Home-Bildschirm').click();
  await menu('Neu anlegen', 'Pinnwand');
  await page.getByLabel('Name', { exact: true }).fill('Ideen');
  await page.getByLabel('Speicherort').selectOption({ label: 'Neuer Ordner …' });
  await page.getByLabel('Name des neuen Ordners').fill('Pläne');
  await btn('Anlegen').click();
  await until(() => existsSync(join(vault, 'Pläne', 'Ideen.canvas')), 'the board lies in a new folder');
  await btn('Zum Home-Bildschirm').click();
  await menu('Neu anlegen', 'Ordner');
  await page.getByLabel('Name', { exact: true }).fill('Leer');
  await btn('Anlegen').click();
  await until(() => existsSync(join(vault, 'Leer')), 'the folder is there');
  await btn('Zum Home-Bildschirm').click();
});
await step('a folder gets a colour', async () => {
  await page.locator('.fs .fc', { hasText: 'Garten' }).click();
  await btn('Ordner bearbeiten').click();
  await page.getByRole('menuitem', { name: 'Farbe' }).click();
  await page.getByRole('option', { name: 'Grün' }).click();
  await until(() => page.locator('.fs .fc', { hasText: 'Garten' }).locator('.tint').evaluate((e) => getComputedStyle(e).color === 'rgb(61, 157, 99)'), 'green');
  await page.locator('.fs .fc', { hasText: 'Alle' }).click();
});
await step('a right click on an entry makes a note for it and links it', async () => {
  await openNote('Einkauf');
  const all = await right('Tomaten', 'Notiz dazu anlegen …');
  assert.ok(all.includes('Kopieren') && all.includes('Kurze Bemerkung …'), all.join());
  await page.getByLabel('Name', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Tomaten');
  await btn('Anlegen').click();
  await until(() => read('Einkauf.md').includes('- *[[Tomaten]]*\n'), 'the entry is a link');
  assert.equal(read('Tomaten.md'), '');
});
await step('remark, tick, order and removing change only that entry', async () => {
  await right('Milch', 'Kurze Bemerkung …');
  await page.getByLabel('Bemerkung', { exact: true }).fill('beim Bauern');
  await btn('Eintragen').click();
  await until(() => read('Einkauf.md').endsWith('- Milch\n  beim Bauern\n'), 'the remark');
  await right('Brot', 'Abhaken');
  await until(() => read('Einkauf.md').includes('- [x] Brot\n  vom Bäcker\n'), 'ticked');
  await right('Milch', 'Nach oben');
  await until(() => read('Einkauf.md') === '# Einkauf\n\n- *[[Tomaten]]*\n- Milch\n  beim Bauern\n- [x] Brot\n  vom Bäcker\n', 'moved with its remark');
  await right('Brot', 'Eintrag löschen');
  await until(() => read('Einkauf.md') === '# Einkauf\n\n- *[[Tomaten]]*\n- Milch\n  beim Bauern\n', 'gone');
  await right('Milch', 'Daran erinnern …');
  await page.getByRole('option', { name: 'Morgen, 9:00 Uhr' }).click();
  await until(() => /- \[ \] Milch ⏰ \d{4}-\d\d-\d\d 09:00\n/.test(read('Einkauf.md')), 'reminds');
  const plain = await right('Einkauf', null);
  assert.ok(!plain.includes('Abhaken') && plain.includes('Einfügen'), 'a heading is no entry');
});
await step('what was written is a keyword, and leads to its line', async () => {
  await btn('Zum Home-Bildschirm').click();
  const find = page.getByLabel('Notizen durchsuchen oder Funktion eingeben');
  await find.fill('Tomate');
  await card('Beet').waitFor();
  await page.locator('.kws .fc', { hasText: 'Tomaten' }).click();
  await page.locator('.kwp', { hasText: 'Einkauf' }).click();
  await page.locator('.nh').waitFor();
  assert.ok(!read('Einkauf.md').includes('#Tomaten'), 'nothing is written into the note');
});
await step('something in the bin is found and comes back to its place', async () => {
  await btn('Zum Home-Bildschirm').click();
  await page.evaluate(() => window.home.call('trash', 'Garten/Beet.md'));
  const find = page.getByLabel('Notizen durchsuchen oder Funktion eingeben');
  await find.fill('Tomaten');
  await page.getByText('Im Papierkorb').waitFor();
  await page.locator('.nl', { hasText: 'Beet' }).getByRole('button', { name: 'Zurückholen' }).click();
  await until(() => existsSync(join(vault, 'Garten', 'Beet.md')), 'back in its folder');
  await page.evaluate(() => window.home.call('trash', 'Garten/Beet.md'));
  await find.fill('Papierkorb');
  await page.locator('.cmds button', { hasText: 'Papierkorb öffnen' }).click();
  await page.locator('.pop .nl', { hasText: 'Beet' }).getByRole('button', { name: 'Zurückholen' }).click();
  await page.getByText('Der Papierkorb ist leer.').waitFor();
  const bad = await styles();
  await esc();
  await find.fill('');
  assert.deepEqual([...new Set(bad)], []);
});
await step('a second area, with a name and a colour of its own', async () => {
  await btn('Zum Home-Bildschirm').click();
  assert.equal(await btn('In allen suchen').count(), 0);
  await choose(other);
  await page.locator('.ov').getByRole('button', { name: /^Bereich / }).click();
  await page.getByRole('menuitem', { name: 'Vorhandenen Ordner öffnen …' }).click();
  await card('Suppe').waitFor();
  await page.locator('.ov').getByRole('button', { name: /^Bereich / }).click();
  await page.getByRole('menuitem', { name: 'Bereiche bearbeiten …' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Kochen');
  await page.getByRole('radio', { name: 'Orange' }).click();
  await btn('Fertig').click();
  await btn('Bereich Kochen, wechseln').waitFor();
  assert.ok(existsSync(join(other, 'Suppe.md')), 'the folder keeps its name');
});
await step('a search looks in the open area, and in all when asked', async () => {
  const find = page.getByLabel('Notizen durchsuchen oder Funktion eingeben');
  await find.fill('Tomaten');
  await card('Suppe').waitFor();
  assert.equal(await page.getByText('In anderen Bereichen').count(), 0);
  await btn('In allen suchen').click();
  await page.getByText('In anderen Bereichen').waitFor();
  await page.locator('.nl', { hasText: 'Beet' }).locator('.go').click();
  await page.locator('.nh').waitFor();
  await btn('Zum Home-Bildschirm').click();
  await btn('Bereich Meine Notizen, wechseln').waitFor();
});
await step('without a backup the way there is one click, and it is set up in one go for all areas', async () => {
  await btn('Zum Home-Bildschirm').click();
  await page.locator('.ov').getByRole('button', { name: 'Sicherung einrichten' }).click();
  const place = join(work, 'stick');
  mkdirSync(place);
  await choose(place);
  await page.getByText('Geeignete Orte werden gesucht').waitFor({ state: 'detached', timeout: 30_000 });
  // Typed addresses of a network belong to Windows; elsewhere the system connects the share and it is a folder.
  if (process.platform === 'win32') {
    await page.getByLabel('Adresse im Netz').fill('\\\\8.8.8.8\\x');
    await btn('Prüfen').click();
    await page.getByText('nur mit einem Gerät in deinem eigenen Netz').waitFor();
    await app.evaluate(({ shell }) => { globalThis.opened = []; shell.openPath = async (p) => { globalThis.opened.push(p); return ''; }; });
    await page.getByLabel('Adresse im Netz').fill('localhost');
    await btn('Prüfen').click();
    await page.getByText('Windows zeigt dir jetzt die Freigaben').waitFor();
    assert.deepEqual(await app.evaluate(() => globalThis.opened), ['\\\\localhost']);
    // Windows shares the folder of the users on many computers; where it does, a place behind it is taken.
    const shared = place.replace(/^[a-z]:/i, '\\\\localhost');
    if (existsSync(shared)) {
      await page.getByLabel('Adresse im Netz').fill(shared);
      await btn('Prüfen').click();
      await page.locator('.box b', { hasText: 'localhost' }).waitFor();
      await btn('Abbrechen').click();
      await page.getByText('Geeignete Orte werden gesucht').waitFor({ state: 'detached', timeout: 30_000 });
    }
    console.log('ECHT', JSON.stringify({ freigabe: existsSync(shared) }));
  } else assert.equal(await page.getByLabel('Adresse im Netz').count(), 0);
  await btn('Ort wählen').click();
  if (process.platform === 'win32') await page.getByText('liegt auf derselben Platte wie deine Notizen').waitFor({ timeout: 30_000 });
  await page.getByRole('radio', { name: 'Ohne Verschlüsselung' }).click();
  await page.getByRole('radio', { name: 'Zu fester Uhrzeit' }).click();
  await page.getByLabel('Uhrzeit', { exact: true }).fill('21:30');
  // Only Windows can back up while the program is closed.
  if (process.platform === 'win32') await page.getByText('Auch wenn backsAIde Home geschlossen ist').click();
  else assert.equal(await page.getByText('Auch wenn backsAIde Home geschlossen ist').count(), 0);
  await page.getByText('alle deine Bereiche: ').waitFor();
  assert.deepEqual(await styles(), []);
  await btn('Einrichten').click();
  await until(async () => (await page.evaluate(() => window.home.call('state'))).value.settings.backup.lastOk !== null, 'backed up');
  const b = (await page.evaluate(() => window.home.call('state'))).value.settings.backup;
  assert.deepEqual([b.every, b.at, b.closed, b.lastError], ['zeit', '21:30', false, null]);
  assert.equal(new Set((await page.evaluate(() => window.home.call('backups'))).value.list.map((x) => x.area)).size, 2);
  await esc();
  assert.equal(await page.locator('.ov').getByRole('button', { name: 'Sicherung einrichten' }).count(), 0);
});
await step('a spoken sentence opens a function, and an Enter that comes too soon still counts', async () => {
  const find = page.getByLabel('Notizen durchsuchen oder Funktion eingeben');
  await find.focus();
  await page.evaluate(() => {
    const i = document.activeElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Öffne Module.');
    i.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
  await page.keyboard.press('Enter');
  await page.getByText('Module bringen backsAIde Home etwas Neues bei').waitFor();
  await esc();
  await find.focus();
  await page.keyboard.insertText('Suppe.');
  await page.keyboard.press('Enter');
  await page.locator('.nh').waitFor();
  await btn('Zum Home-Bildschirm').click();
});
await step('the help for speaking opens from the search', async () => {
  const find = page.getByLabel('Notizen durchsuchen oder Funktion eingeben');
  await find.fill('Spracheingabe');
  await page.locator('.cmds button', { hasText: 'Spracheingabe anpassen' }).click();
  await page.getByText('Senden nach dem Sprechen').waitFor();
  assert.deepEqual(await styles(), []);
  await esc();
  await find.fill('');
});
await step('an area that is open before the window has looked shows its notes', async () => {
  await btn('Zum Home-Bildschirm').click();
  await page.locator('.nc').first().waitFor();
  for (let i = 0; i < 4; i++) {
    const { value } = await page.evaluate(() => window.home.call('state'));
    const to = [vault, other].find((p) => p !== value.vault.path);
    // The window is busy until everything is over: it never sees that something was being opened.
    await page.evaluate((path) => {
      void window.home.desk('vaultRecent', path);
      const end = performance.now() + 900;
      while (performance.now() < end);
    }, to);
    await card(to === other ? 'Suppe' : 'Einkauf').waitFor();
  }
});
await step('an area leaves the list and its files stay', async () => {
  await btn('Bereich Meine Notizen, wechseln').click();
  await page.getByRole('menuitem', { name: 'Bereiche bearbeiten …' }).click();
  await page.locator('.pop .fc', { hasText: 'Kochen' }).click();
  await btn('Aus der Liste nehmen').first().click();
  await page.locator('.pop', { hasText: 'Die Dateien bleiben' }).getByRole('button', { name: 'Aus der Liste nehmen' }).click();
  await until(async () => (await page.evaluate(() => window.home.call('state'))).value.recent.length === 1, 'one area left');
  await page.locator('.pop').waitFor({ state: 'detached' });
  assert.ok(existsSync(join(other, 'Suppe.md')));
});
await step('everything new can be read in every style', async () => {
  mkdirSync(work, { recursive: true });
  await menu('Neu anlegen', 'Webseite');
  const bad = await styles();
  await btn('Abbrechen').click();
  assert.deepEqual([...new Set(bad)], []);
});
await finish();
