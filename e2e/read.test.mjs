// The text in pictures and PDFs: read by the hidden page, found by the search. With files made on the spot.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { app, esc, finish, launch, openVault, page, picture, put, settings, step, styles, until, vault, work } from './program.mjs';

const TEXT = 'BT /F 12 Tf 20 200 Td (Ausbruchsversuch mit reichlich Text) Tj ET /X Do';
put({ 'Heizung.md': 'Rechnung ![[Brief.pdf]] und ![[Zettel.png]]\n' });
await launch();
const state = async () => (await page.evaluate(() => window.home.call('textState'))).value;
const search = async (q) => { await page.keyboard.press('ControlOrMeta+k'); await page.locator('.si input').fill(q); };
const hit = (name) => page.locator('.nl', { has: page.locator('b', { hasText: name }) });

// Drawn by the program that is tested, so no foreign file lies in the repo.
const made = await app.evaluate(async ({ BrowserWindow }) => {
  const w = new BrowserWindow({ show: false, width: 900, height: 500, webPreferences: { offscreen: true } });
  const load = (h) => w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(h)}`);
  const css = 'margin:0;padding:30px;background:#fff;color:#111;font:20px/1.5 Arial;width:700px';
  await load(`<body style="${css}">Wartung der Wärmepumpe am Freitag. Größere Reparaturen kosten 480 Euro.</body>`);
  await new Promise((r) => setTimeout(r, 300));
  const png = await (async () => {
    // A busy machine sometimes has no picture of the window yet.
    for (let i = 0; ; i++) {
      try {
        return (await w.webContents.capturePage()).toDataURL();
      } catch (e) {
        if (i > 8) throw e;
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  })();
  await load(`<body style="${css}">Deckblatt mit einem ganz gewöhnlichen Satz.<div style="break-before:page">Der Zählerstand beträgt 4711 Einheiten im Oktober.</div><div style="break-before:page"><img style="width:100%" src="${png}"></div></body>`);
  await new Promise((r) => setTimeout(r, 300));
  const pdf = (await w.webContents.printToPDF({})).toString('base64');
  w.destroy();
  return { png: png.slice(png.indexOf(',') + 1), pdf };
});
writeFileSync(join(vault, 'Zettel.png'), Buffer.from(made.png, 'base64'));
writeFileSync(join(vault, 'Brief.pdf'), Buffer.from(made.pdf, 'base64'));
writeFileSync(join(vault, 'kaputt.pdf'), '%PDF-1.7 nur Unsinn');
writeFileSync(join(vault, 'kaputt.png'), 'kein Bild');

await openVault();
await step('pictures and PDFs are read beside the work', async () => {
  await until(async () => { const s = await state(); return s.all === 4 && s.done === 4; }, 'all read');
  assert.equal((await page.evaluate(() => window.home.call('textOf', 'kaputt.pdf'))).value, '');
});
await step('the search finds them with page and note', async () => {
  await search('zählerstand');
  await hit('Brief.pdf').waitFor();
  assert.match(await hit('Brief.pdf').textContent(), /4711.*Heizung.*Seite 2/);
  await search('wärmepumpe freitag');
  await hit('Zettel.png').waitFor();
  assert.match(await hit('Brief.pdf').textContent(), /Seite 3/, 'a page that is only a picture');
  assert.equal(await page.locator('.nl mark').count() > 1, true);
  assert.deepEqual(await styles(), []);
  await picture('treffer');
  await page.keyboard.press('Enter');
  await page.locator('.nh').waitFor();
});
await step('the text can be copied', async () => {
  await search('zählerstand');
  await hit('Brief.pdf').getByRole('button', { name: 'Datei bearbeiten' }).click();
  await page.getByRole('menuitem', { name: 'Text daraus kopieren' }).click();
  await page.getByText('Der Text ist kopiert.').waitFor();
  assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /Deckblatt[\s\S]*4711/);
  await esc();
  await page.locator('.dim').waitFor({ state: 'detached' });
});
await step('a PDF that wants out gets nowhere, and the hidden page can do nothing else', async () => {
  let asked = 0;
  const server = createServer((_q, r) => (asked++, r.end('x'))).listen(0, '127.0.0.1');
  server.unref();
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R/OpenAction<</S/JavaScript/JS(app.launchURL\\("' + url + 'js"\\);this.getURL\\("' + url + 'get"\\))>>>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R/Resources<</XObject<</X 5 0 R>>/Font<</F<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>/AA<</O<</S/URI/URI(${url}open)>>>>>>`,
    `<</Length ${TEXT.length}>>stream\n${TEXT}\nendstream`,
    `<</Type/XObject/Subtype/Image/Width 1/Height 1/ColorSpace/DeviceRGB/BitsPerComponent 8/F<</FS/URL/F(${url}bild)>>/Length 0>>stream\n\nendstream`,
  ];
  let pdf = '%PDF-1.7\n';
  const at = objects.map((o, i) => { const n = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
  pdf += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Root 1 0 R/Size 6>>\nstartxref\n${pdf.length}\n%%EOF`;
  writeFileSync(join(vault, 'boese.pdf'), pdf);
  await until(async () => /Ausbruch/.test((await page.evaluate(() => window.home.call('textOf', 'boese.pdf'))).value), 'read');
  const w = app.windows().find((x) => x.url().startsWith('home://leser'));
  assert.ok(w, 'the hidden page is there');
  const can = await w.evaluate(async (u) => ({
    names: Object.keys(window.reader).join(), home: typeof window.home, node: typeof window.process,
    net: await fetch(u).then(() => 'on', () => 'off'), app: await fetch('home://app/index.html').then(() => 'on', () => 'off'),
    vault: await fetch('home-datei://tresor/Zettel.png').then(() => 'on', () => 'off'),
    mic: await navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'on', () => 'off'),
  }), url);
  assert.deepEqual(can, { names: 'work', home: 'undefined', node: 'undefined', net: 'off', app: 'off', vault: 'off', mic: 'off' });
  assert.equal(asked, 0);
  assert.equal(await fetch(url).then((r) => r.status), 200, 'the counter works');
  server.close();
});
await step('switched off nothing of it is kept', async () => {
  const kept = join(work, 'daten', 'home', 'texte');
  await until(() => existsSync(kept) && readdirSync(kept).some((n) => /4711/.test(readFileSync(join(kept, n), 'utf8'))), 'kept beside the settings');
  assert.deepEqual(readdirSync(vault).filter((n) => statSync(join(vault, n)).isFile()).sort(), ['Brief.pdf', 'Heizung.md', 'Zettel.png', 'boese.pdf', 'kaputt.pdf', 'kaputt.png']);
  await settings('Notizen');
  await page.getByText('Alle 5 Dateien sind gelesen.').waitFor();
  await picture('schalter');
  await page.getByRole('switch', { name: 'Text in Bildern und PDFs finden' }).click();
  await until(() => !existsSync(kept), 'gone');
  await esc();
  await search('zählerstand');
  await page.getByText('Keine Notiz gefunden.').waitFor();
  await esc();
});
await finish();
