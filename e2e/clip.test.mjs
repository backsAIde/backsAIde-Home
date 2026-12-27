// A page of the web becomes a note: by its address, and handed over the way the extension does it.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { app, btn, finish, launch, openVault, page, picture, put, settings, step, styles, until, vault } from './program.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC', 'base64');
const asked = [];
const server = createServer((q, r) => {
  asked.push(`${q.url} ${q.headers['user-agent']} ${q.headers.cookie ?? ''}`);
  if (q.url === '/turm.png') return r.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
  if (q.url === '/datei.zip') return r.writeHead(200, { 'content-type': 'application/zip' }).end('PK');
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'spur=1' }).end(`<!doctype html><html lang="de"><head><title>Der alte Turm</title><meta name="author" content="Kim Beispiel">
<script>fetch('/skript')</script><link rel="stylesheet" href="/stil.css"></head><body><nav><a href="/">Start</a> <a href="/mehr">Mehr</a></nav>
<article><h1>Der alte Turm</h1><p>Der Turm steht seit <b>1420</b> am Fluss und wurde zuletzt vor zehn Jahren erneuert. Viele Leute kommen am Wochenende hierher, um den Blick über das Tal zu genießen.</p>
<img src="/turm.png" alt="Turm" onerror="fetch('/fehler')"><h2>Anfahrt</h2><ul><li>Bus 12</li><li>Rad</li></ul><p>Weitere Auskunft gibt es <a href="/auskunft">im Rathaus</a>, montags bis freitags von acht bis zwölf Uhr und nach Absprache.</p>
<table><tr><th>Tag</th><th>Zeit</th></tr><tr><td>Mo</td><td>8 Uhr</td></tr></table><iframe src="/rahmen"></iframe></article><footer>Impressum</footer></body></html>`);
}).listen(0, '127.0.0.1');
server.unref();
await new Promise((r) => server.once('listening', r));
const at = `http://127.0.0.1:${server.address().port}`;
const note = (n) => readFileSync(join(vault, 'Webseiten', n), 'utf8');

put({ 'Start.md': 'x\n' });
await launch();
await openVault();
await step('an address becomes a note that is opened', async () => {
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.si input').fill('Webseite sammeln');
  await page.keyboard.press('Enter');
  await page.getByLabel('Adresse').fill(`${at}/artikel`);
  await picture('frage');
  await btn('Sammeln').click();
  await page.locator('.nh').waitFor({ timeout: 20000 });
  assert.equal(await page.getByLabel('Titel der Notiz').inputValue(), 'Der alte Turm');
  const t = note('Der alte Turm.md');
  assert.match(t, /^---\nquelle: "http:\/\/127\.0\.0\.1:\d+\/artikel"\n/);
  assert.match(t, /autor: "Kim Beispiel"/);
  assert.match(t, /\*\*1420\*\*[\s\S]*!\[\[Anhänge\/turm\.png\]\][\s\S]*## Anfahrt[\s\S]*- Bus 12/);
  assert.match(t, /\[im Rathaus\]\(http:\/\/127\.0\.0\.1:\d+\/auskunft\)/);
  assert.match(t, /\| Mo\s*\| 8 Uhr/);
  assert.ok(!/Impressum|<script|Mehr\]/.test(t), t);
  assert.deepEqual(await styles(), []);
});
await step('nothing of the page ran, and nothing says who asks', async () => {
  await page.waitForTimeout(500);
  assert.deepEqual(asked.map((a) => a.split(' ')[0]).sort(), ['/artikel', '/turm.png']);
  assert.ok(asked.every((a) => /Chrome\//.test(a) && !/electron|backsaide/i.test(a) && !a.includes('spur')), asked.join('\n'));
});
await step('what is no page is refused in words', async () => {
  for (const [a, say] of [['kein ort', 'keine Adresse'], [`${at}/datei.zip`, 'sondern eine Datei'], ['http://127.0.0.1:9/', 'nicht erreichbar']]) {
    await page.keyboard.press('ControlOrMeta+k');
    await page.locator('.si input').fill('Webseite sammeln');
    await page.keyboard.press('Enter');
    await page.getByLabel('Adresse').fill(a);
    await btn('Sammeln').click();
    await page.getByText(say).first().waitFor();
  }
});
await step('the extension is heard only when it is switched on, a web page never', async () => {
  const send = (origin) => fetch('http://127.0.0.1:27615/sammeln', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ url: `${at}/angemeldet`, html: '<title>Nur für mich</title><article><p>Dieser Text steht hinter einer Anmeldung und kommt aus dem Browser, in dem die Seite gerade offen ist.</p></article>' }) }).then(async (r) => [r.status, await r.text()], () => ['aus']);
  const { key } = JSON.parse(readFileSync(new URL('../packages/extension/manifest.json', import.meta.url), 'utf8'));
  const { createHash } = await import('node:crypto');
  const id = [...createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32)].map((x) => String.fromCharCode(97 + parseInt(x, 16))).join('');
  assert.deepEqual(await send(`chrome-extension://${id}`), ['aus']);
  await settings('Notizen');
  await page.getByRole('switch', { name: 'Browser-Erweiterung' }).click();
  await btn('Ordner zeigen').waitFor();
  await picture('schalter');
  assert.deepEqual(await styles(), []);
  assert.equal((await send(at))[0], 403);
  assert.deepEqual(await send(`chrome-extension://${id}`), [200, '{"title":"Nur für mich"}']);
  await until(() => existsSync(join(vault, 'Webseiten', 'Nur für mich.md')), 'kept');
  assert.match(note('Nur für mich.md'), /hinter einer Anmeldung/);
  await app.evaluate(({ shell }) => { shell.showItemInFolder = (p) => { globalThis.shown = p; }; });
  await btn('Ordner zeigen').click();
  await until(() => app.evaluate(() => globalThis.shown !== undefined), 'shown');
  assert.ok(existsSync(await app.evaluate(() => globalThis.shown)), 'the folder is where it says');
  await page.getByRole('switch', { name: 'Browser-Erweiterung' }).click();
  await btn('Ordner zeigen').waitFor({ state: 'detached' });
  assert.deepEqual(await send(`chrome-extension://${id}`), ['aus']);
  assert.equal(readdirSync(join(vault, 'Webseiten')).length, 2);
});
await finish();
