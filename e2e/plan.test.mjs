// Tasks with dates, the calendar with appointments, boards, the small window, notes seen again.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { app, btn, contrast, esc, finish, launch, openNote, openVault, page, picture, put, settings, step, styles, until, vault } from './program.mjs';

const pad = (n) => String(n).padStart(2, '0');
const day = (n) => { const d = new Date(); const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const read = (p) => readFileSync(join(vault, p), 'utf8');
const daily = `Tagesnotizen/${day(0)}.md`;
put({
  'Haus.md': `# Haus\n- [ ] Müll 🔁 every week 📅 ${day(-1)}\n- [ ] Rechnung ⏫ 📅 ${day(0)}\n- [ ] Fenster\n`,
  'Garten.md': 'Beete\n',
  'Projekt.md': '---\n\nkanban-plugin: board\n\n---\n\n## Offen\n\n- [ ] Eins\n- [ ] Zwei [[Garten]]\n\n\n## Fertig\n\n- [x] Null\n\n\n%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%\n',
});
const settingsOf = async () => (await page.evaluate(() => window.home.call('state'))).value.settings;
const row = (text) => page.locator('.tkr', { hasText: text });

put({ 'Erinnerung.md': `- [ ] Herd aus ⏰ ${day(0)} 00:00\n` });
await launch(undefined, {}, ['--use-fake-device-for-media-stream']);
// A session without a screen gets no keys for the whole computer: what they would do is kept here.
await app.evaluate(({ globalShortcut }) => {
  globalThis.real = {};
  const take = globalShortcut.register.bind(globalShortcut);
  globalShortcut.register = (k, fn) => ((globalThis.pressed = fn), (globalThis.real.tasten = take(k, fn)), true);
});
await openVault();
await step('all open tasks by day', async () => {
  await page.keyboard.press('ControlOrMeta+t');
  await row('Müll').waitFor();
  const text = await page.locator('.dlg').innerText();
  assert.ok(text.indexOf('Überfällig') < text.indexOf('Müll') && text.indexOf('Müll') < text.indexOf('Rechnung') && text.indexOf('Rechnung') < text.indexOf('Fenster'));
  assert.match(text, /Jede Woche/);
});
await step('ticking one that comes again makes the next one', async () => {
  await page.getByRole('checkbox', { name: 'Müll erledigt' }).click();
  await page.getByText(/Erledigt. Das nächste Mal:/).waitFor();
  await until(() => read('Haus.md').startsWith(`# Haus\n- [ ] Müll 🔁 every week 📅 ${day(6)}\n- [x] Müll 🔁 every week 📅 ${day(-1)} ✅ ${day(0)}\n`), 'both lines');
});
await step('date, repetition and reminder by hand', async () => {
  await row('Fenster').getByRole('button', { name: /Datum und Wiederholung/ }).click();
  await row('Fenster').getByRole('button', { name: 'Morgen' }).click();
  await until(() => read('Haus.md').includes(`- [ ] Fenster 📅 ${day(1)}`), 'date');
  await row('Fenster').getByLabel('Wiederholen').selectOption('every month');
  await until(() => read('Haus.md').includes(`- [ ] Fenster 🔁 every month 📅 ${day(1)}`), 'repeat');
  await row('Fenster').getByLabel('Erinnern').fill(`${day(1)}T08:30`);
  await until(() => read('Haus.md').includes(`- [ ] Fenster ⏰ ${day(1)} 08:30 🔁 every month 📅 ${day(1)}`), 'reminder');
  await row('Fenster').getByRole('button', { name: /Datum und Wiederholung/ }).click();
  assert.equal(await page.locator('.tke').count(), 0, 'open until it is closed by hand');
});
await step('a date typed key by key is written once', async () => {
  const seen = new Set();
  const watch = setInterval(() => seen.add(/Rechnung.*/.exec(read('Haus.md'))[0]), 20);
  await row('Rechnung').getByRole('button', { name: /Datum und Wiederholung/ }).click();
  await row('Rechnung').getByLabel('Fällig').focus();
  await page.keyboard.type('05032027', { delay: 60 });
  await page.keyboard.press('Tab');
  await until(() => /Rechnung ⏫ 📅 2027-(03-05|05-03)/.test(read('Haus.md')), 'the whole date');
  clearInterval(watch);
  assert.ok(seen.size <= 2, `before and after, nothing between: ${[...seen].join(' | ')}`);
  await row('Rechnung').getByRole('button', { name: 'Heute' }).click();
  await until(() => read('Haus.md').includes(`- [ ] Rechnung ⏫ 📅 ${day(0)}`), 'today again');
  await row('Rechnung').getByRole('button', { name: /Datum und Wiederholung/ }).click();
});
await step('a line that comes in above does not hand the open dates to another task', async () => {
  await row('Fenster').getByRole('button', { name: /Datum und Wiederholung/ }).click();
  const before = read('Haus.md');
  writeFileSync(join(vault, 'Haus.md'), before.replace('# Haus\n', '# Haus\n- [ ] Von draußen\n'));
  await row('Von draußen').waitFor();
  assert.equal(await page.locator('.tke').count(), 1);
  assert.equal(await row('Fenster').locator('.tke').count(), 1, 'still at its task');
  await row('Fenster').getByRole('button', { name: /Datum und Wiederholung/ }).click();
  writeFileSync(join(vault, 'Haus.md'), before);
  await row('Von draußen').waitFor({ state: 'detached' });
});
await step('a new task goes into the note of today', async () => {
  await page.getByLabel('Neue Aufgabe').fill('Brot kaufen');
  await page.getByLabel('Neue Aufgabe').press('Enter');
  await until(() => existsSync(join(vault, daily)) && read(daily) === `- [ ] Brot kaufen 📅 ${day(0)}\n`, 'in the note');
  await row('Brot kaufen').waitFor();
});
await step('the calendar shows the day and takes an appointment', async () => {
  await page.locator('.dlg').getByRole('button', { name: 'Kalender' }).click();
  await page.locator('.day.now', { hasText: 'Rechnung' }).waitFor();
  await page.getByLabel('Neuer Termin').fill('Zahnarzt: Kontrolle');
  await page.getByLabel('Uhrzeit des Termins').fill('14:30');
  await btn('Eintragen').click();
  await page.locator('.tkr', { hasText: '14:30 Uhr' }).waitFor();
  assert.equal(read('Termine/Zahnarzt - Kontrolle.md'), `---\ntermin: ${day(0)}T14:30\n---\n\n`);
  await btn('Tagesnotiz öffnen').click();
  await page.locator('.nh').waitFor();
  assert.equal(await page.locator('.nh .h1').inputValue(), day(0));
});
await step('a board: cards are moved, ticked, added and stay a plain note', async () => {
  await openNote('Projekt');
  const lane = (name) => page.locator('.bdl', { has: page.getByRole('heading', { name }) });
  await lane('Offen').locator('.bdc', { hasText: 'Eins' }).waitFor();
  await btn('Karte „Eins“').click();
  await page.getByRole('menuitem', { name: 'Nach „Fertig“' }).click();
  await lane('Fertig').locator('.bdc', { hasText: 'Eins' }).waitFor();
  await page.getByRole('checkbox', { name: 'Eins erledigt' }).click();
  await until(() => read('Projekt.md').includes('- [x] Null\n- [x] Eins\n'), 'moved and ticked');
  await lane('Offen').locator('.bdc', { hasText: 'Zwei' }).dragTo(lane('Fertig').locator('.bdc').first());
  await until(() => read('Projekt.md').includes('## Fertig\n\n- [ ] Zwei [[Garten]]\n- [x] Null\n'), 'dragged');
  await lane('Offen').getByRole('button', { name: 'Neue Karte' }).click();
  await page.locator('.dlg.small input').fill('Drei');
  await btn('Anlegen').click();
  await lane('Offen').locator('.bdc', { hasText: 'Drei' }).waitFor();
  await until(() => read('Projekt.md').endsWith('%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%\n') && read('Projekt.md').includes('- [ ] Drei'), 'settings untouched');
  await page.getByRole('radio', { name: 'Schreiben' }).click();
  await page.locator('.cm-content', { hasText: 'kanban-plugin' }).waitFor();
  await page.getByRole('radio', { name: 'Tafel' }).click();
  await page.locator('.bd').waitFor();
});
await step('a note comes back on the first page', async () => {
  await openNote('Garten');
  await page.evaluate((d) => window.home.call('againOn', 'Garten.md', d), day(0));
  await page.getByRole('button', { name: 'Zum Home-Bildschirm' }).click();
  await page.locator('.agr', { hasText: 'Garten' }).getByRole('button', { name: 'Erledigt' }).click();
  await page.locator('.agn').waitFor({ state: 'detached' });
  assert.equal(read('Garten.md').includes('wiedervorlage'), false);
});
await step('the small window hands over its text and can do nothing else', async () => {
  await settings('Planen');
  await page.getByRole('button', { name: 'Tasten für die Schnellnotiz' }).click();
  await page.keyboard.press('ControlOrMeta+Alt+Shift+F9');
  await until(async () => (await settingsOf()).quick.keys === `${process.platform === 'darwin' ? 'Super' : 'Control'}+Alt+Shift+F9`, 'keys kept');
  console.log('ECHT', JSON.stringify(await app.evaluate(() => globalThis.real)));
  await esc();
  const opened = app.waitForEvent('window');
  await app.evaluate(() => globalThis.pressed());
  const w = await opened;
  await w.locator('#t').fill('Idee vom Sofa');
  assert.deepEqual(await w.evaluate(() => [typeof window.home, Object.keys(window.quick).sort().join()]), ['undefined', 'close,hidden,save,shown,speech']);
  if (process.env.E2E_BILDER) await w.screenshot({ path: join(process.env.E2E_BILDER, 'plan', 'x-schnellnotiz.png') });
  assert.equal((await w.evaluate(contrast)).length, 0);
  await w.keyboard.press('ControlOrMeta+Enter');
  await until(() => /\n- \d\d:\d\d Idee vom Sofa\n$/.test(read(daily)), 'in the note of today');
});
await step('a click on a reminder leads to its note, or to the tasks', async () => {
  const send = (path) => app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).webContents.send('home:open', p), path);
  await send('Erinnerung.md');
  await until(async () => (await page.locator('.nh .h1').inputValue().catch(() => '')) === 'Erinnerung', 'the note of the reminder');
  await send('');
  await row('Herd aus').waitFor();
  await esc();
});
await step('a PDF is shown inside the note, on the page that is named', async () => {
  // Three pages, each with its number, written by hand.
  const parts = ['%PDF-1.4\n'];
  const at = [];
  const obj = (n, body) => { at[n] = parts.join('').length; parts.push(`${n} 0 obj\n${body}\nendobj\n`); };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Count 3 /Kids [4 0 R 6 0 R 8 0 R] >>');
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (const [i, n] of [4, 6, 8].entries()) {
    const text = `BT /F1 60 Tf 60 400 Td (Seite ${i + 1}) Tj ET`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  const start = parts.join('').length;
  parts.push(`xref\n0 10\n0000000000 65535 f \n${at.slice(1).map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size 10 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  put({ 'Anhänge/Bericht.pdf': parts.join(''), 'Mit PDF.md': 'Oben\n\n![[Bericht.pdf#page=2]]\n\nUnten\n' });
  const before = readFileSync(join(vault, 'Anhänge/Bericht.pdf'));
  await openNote('Mit PDF');
  await page.locator('.pdf iframe').waitFor();
  await until(() => page.frames().some((f) => f.url().startsWith('chrome-extension://')), 'the viewer runs');
  assert.match(await page.locator('.pdf iframe').getAttribute('src'), /Bericht\.pdf#navpanes=0&page=2$/);
  await page.waitForTimeout(1500);
  await picture('pdf-schreiben');
  await page.keyboard.press('ControlOrMeta+e');
  await page.locator('.read .pdf iframe').waitFor();
  await page.waitForTimeout(1500);
  await picture('pdf-lesen');
  assert.equal(await page.locator('.read .pdf .filechip', { hasText: 'Bericht.pdf' }).count(), 1);
  await page.keyboard.press('ControlOrMeta+e');
  assert.ok(readFileSync(join(vault, 'Anhänge/Bericht.pdf')).equals(before));
});
await step('starting at the sign-in brings the place beside the clock with it', async () => {
  // A Mac asks for a program that is installed.
  if (process.platform === 'darwin') return;
  const windows = process.platform === 'win32';
  const file = join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'autostart', 'backsaide-home-test.desktop');
  await settings('Planen');
  const b = page.getByRole('switch', { name: windows ? 'Mit Windows starten' : 'Beim Anmelden starten' });
  const entry = () => { try { return !windows ? readFileSync(file, 'utf8') : execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'backsAIde Home Test'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
  try {
    await b.click();
    await until(() => entry().includes('--leise') && entry().includes('--daten='), 'the entry');
    await until(async () => (await b.getAttribute('aria-checked')) === 'true', 'the switch shows it');
    assert.equal((await settingsOf()).background, true);
  } finally {
    if (entry()) await b.click();
  }
  await until(() => entry() === '', 'the entry is gone');
  await page.evaluate(() => window.home.call('setBackground', false));
  await esc();
});
await step('without its module nothing listens, and the way to it is shown', async () => {
  assert.equal(await page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'on', (e) => e.name)), 'NotAllowedError');
  await page.keyboard.press('ControlOrMeta+Shift+S');
  // There is no such module for the Mac yet.
  if (process.platform === 'darwin') await page.locator('.rw', { hasText: 'Sprachnotiz' }).waitFor();
  else await page.locator('.rw', { hasText: 'Sprachnotiz' }).getByRole('button', { name: 'Laden' }).waitFor();
  await page.locator('.rw', { hasText: 'Suche nach Bedeutung' }).getByRole('button', { name: 'Laden' }).waitFor();
  assert.deepEqual((await page.evaluate(() => window.home.call('meaning', 'Garten'))).value, []);
  await esc();
});
await step('every new page can be read in every style, and nothing runs over the edge', async () => {
  const bad = [];
  const look = async (name) => {
    await picture(name);
    bad.push(...(await styles()));
    await picture(`${name}-dunkel`);
    await page.evaluate(() => window.home.call('setAppearance', { theme: 'hell', colour: 'petrol' }));
    bad.push(...(await page.evaluate((n) => [...document.querySelectorAll('.pop, .db, .page, .cal')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${n}: ${e.className} is too wide`), name)));
  };
  await page.keyboard.press('ControlOrMeta+t');
  await row('Fenster').getByRole('button', { name: /Datum und Wiederholung/ }).click();
  await look('aufgaben');
  await esc();
  await btn('Kalender').click();
  await page.locator('.cal').waitFor();
  await look('kalender');
  await esc();
  await settings('Planen');
  await look('planen');
  await page.locator('.tabs button', { hasText: 'Module' }).click();
  await look('module');
  await esc();
  await openNote('Projekt');
  await page.locator('.bd').waitFor();
  await look('tafel');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('index.html')).setSize(700, 520));
  await picture('tafel-schmal');
  await btn('Weitere Bereiche').click();
  await page.getByRole('menuitem', { name: 'Kalender' }).click();
  await page.locator('.cal').waitFor();
  await picture('kalender-schmal');
  await esc();
  assert.deepEqual([...new Set(bad)], []);
});
await finish();
