// The mail part of the real program against the test provider of the service tests.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import 'tsx';
import { app, btn, filesIn, finish, launch, openVault, page, put, step, until, vault, work } from './program.mjs';

const { provider, USER, PASS } = await import('../packages/service/test/mail-server.ts');
const p = await provider(120);
// A picture server stands for the internet: it must be asked only after the click.
let asked = 0;
const web = createServer((q, r) => { asked++; r.setHeader('content-type', 'image/svg+xml'); r.end('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><rect width="300" height="80" fill="teal"/></svg>'); });
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${web.address().port}`;
p.arrive(['From: "Gartenmarkt, Nord" <info@markt.example>', `To: Anna <${USER}>`, 'Subject: Angebote der Woche', 'Date: Wed, 25 Nov 2026 09:00:00 +0100', 'Message-ID: <drei@markt.example>', 'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', '', `<div style="background:#eef;padding:20px"><h1>Angebote</h1><img src="${url}/bild.svg" width="300" height="80"><p>Erde, 20 l</p><a href="${url}/weiter">Zum Angebot</a> <a href="mailto:info@markt.example?subject=Frage">Schreib uns</a></div><script>document.title='x';fetch('${url}/script')</script>`].join('\r\n'));

put({ 'Einkauf.md': '# Einkauf\n\nMilch und Brot\n' });
await launch();
await app.evaluate(({ shell }, cert) => {
  const tls = process.getBuiltinModule('node:tls');
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), cert]);
  globalThis.opened = [];
  shell.openExternal = async (u) => void globalThis.opened.push(u);
  shell.openPath = async (u) => (globalThis.opened.push(u), '');
}, p.cert);
const row = (t) => page.locator('.ml', { hasText: t });
const frame = page.frameLocator('iframe.mw');
const opened = () => app.evaluate(() => globalThis.opened);
// A key while the mail frame has the keyboard, the way Windows sends it.
const key = (keyCode, ...modifiers) => app.evaluate(({ BrowserWindow }, k) => { const w = BrowserWindow.getAllWindows()[0].webContents; globalThis.where = [w.focusedFrame?.url, w.mainFrame.url]; for (const type of ['keyDown', 'keyUp']) w.sendInputEvent({ type, ...k }); }, { keyCode, modifiers });

await step('leer', async () => {
  await openVault();
  await page.keyboard.press('ControlOrMeta+m');
  await btn('Postfach einrichten').waitFor();
});
await step('formular', async () => { await btn('Postfach einrichten').click(); await page.getByLabel('E-Mail-Adresse').fill('anna@gmx.de'); await page.getByLabel('E-Mail-Adresse').blur(); await page.locator('.note-s').first().waitFor(); });
await step('falsches-passwort', async () => {
  await page.getByLabel('E-Mail-Adresse').fill(USER); await page.getByLabel('E-Mail-Adresse').blur();
  await page.getByLabel('Posteingang (IMAP)', { exact: true }).waitFor();
  await page.getByLabel('Posteingang (IMAP)', { exact: true }).fill('localhost'); await page.getByLabel('Port').nth(0).fill(String(p.imapPort));
  await page.getByLabel('Postausgang (SMTP)', { exact: true }).fill('localhost'); await page.getByLabel('Port').nth(1).fill(String(p.smtpPort));
  await page.getByLabel('Name des Postfachs').fill('Privat'); await page.getByLabel('Dein Name').fill('Anna Test'); await page.getByLabel('Signatur').fill('Viele Grüße\nAnna');
  await page.locator('input[type=password]').fill('falsch'); await btn('Anmelden und speichern').click(); await page.locator('.bad').waitFor();
});
await step('eingerichtet', async () => { await page.locator('input[type=password]').fill(PASS); await btn('Anmelden und speichern').click(); await btn('E-Mails ansehen').waitFor(); });
await step('liste', async () => { await btn('E-Mails ansehen').click(); await row('Hallo Anna').waitFor(); assert.equal(asked, 0, 'Bilder vor dem Öffnen'); });
await step('mehr-laden', async () => { await page.locator('.mails .res').evaluate((e) => { e.scrollTop = e.scrollHeight; }); await until(async () => (await page.locator('.ml').count()) > 60, 'zweite Seite'); });
await step('suche', async () => { await page.locator('.mails .si input').fill('Zahnarzt'); await until(async () => (await page.locator('.ml').count()) === 1, 'ein Treffer'); });
await page.keyboard.press('Escape');
await step('werbung', async () => { await row('Angebote').locator('.go').click(); await frame.getByText('Erde, 20 l').waitFor(); await page.waitForTimeout(500); assert.equal(asked, 0, 'Bild ohne Erlaubnis geholt'); });
await step('bilder-laden', async () => { await btn('Bilder laden').click(); await until(() => asked > 0, 'Bild geholt'); assert.equal(asked, 1, 'Abrufe'); });
await step('link', async () => { await frame.getByText('Zum Angebot').click(); await until(async () => (await opened()).length === 1, 'Browser'); assert.equal((await opened())[0], `${url}/weiter`, 'Ziel'); assert.equal(asked, 1, 'Abrufe'); });
// This click takes away the frame it happens in, and then its confirmation is lost now and then (59 of 221 measured, never when the
// frame stays). The new letter is what counts: it has to come, with the address and the subject.
await step('mailto', async () => { await frame.getByText('Schreib uns').click().catch((e) => { if (!/performing click action/.test(e.message)) throw e; }); await page.locator('#mail-to').waitFor(); assert.equal(await page.locator('#mail-to').inputValue(), 'info@markt.example', 'An'); assert.equal(await page.locator('#mail-subject').inputValue(), 'Frage', 'Betreff'); });
await step('verwerfen', async () => { await btn('Verwerfen').first().click(); await page.locator('.dlg').getByRole('button', { name: 'Verwerfen' }).click(); await frame.getByText('Erde, 20 l').waitFor(); });
await step('taste-aus-dem-rahmen', async () => { await frame.getByText('Erde, 20 l').click(); await key('Escape'); await page.locator('.mails').waitFor().catch(async (e) => { assert.fail(JSON.stringify(await app.evaluate(() => globalThis.where)) + e.message); }); });
await step('lesen', async () => { await row('Hallo Anna').locator('.go').click(); await frame.getByText('Grüße aus dem Test.').waitFor(); await btn('Alle Adressen').click(); });
await step('anhang-menue', async () => { await page.locator('.filechip').first().click(); await page.getByRole('menuitem', { name: 'In die Notizen legen' }).click(); await page.getByText('liegt jetzt bei deinen Notizen').waitFor(); });
await step('als-notiz', async () => { await btn('Als Notiz').click(); await page.getByText('liegt jetzt als Notiz').waitFor(); await until(() => existsSync(join(vault, 'E-Mails')) && readdirSync(join(vault, 'E-Mails')).some((f) => f.endsWith('.md')), 'Notiz'); });
await step('antworten', async () => { await frame.getByText('Grüße aus dem Test.').click(); await key('R', 'control', 'shift'); await page.locator('#mail-cc').waitFor(); assert.equal(await page.locator('#mail-to').inputValue(), 'Bert <bert@sender.example>', 'An'); await page.keyboard.type('Danke, siehe Anhang.'); });
await step('anhang-fehlt', async () => { await page.keyboard.press('ControlOrMeta+Enter'); await page.getByText('Kein Anhang dabei').waitFor(); });
await page.keyboard.press('Escape');
await step('aus-notizen', async () => { await btn('Anhängen').click(); await page.getByRole('menuitem', { name: 'Aus den Notizen' }).click(); await page.keyboard.type('Einkauf'); await page.keyboard.press('Enter'); await page.locator('.filechip', { hasText: 'Einkauf' }).waitFor(); });
await step('gesendet', async () => {
  await btn('Senden').click(); await until(() => p.sent.length === 1, 'Versand'); await page.locator('#mail-to').waitFor({ state: 'detached' });
  assert.equal(p.sent[0].to.join(), 'bert@sender.example,dora@test.example', 'Empfänger');
  for (const t of ['Einkauf', 'In-Reply-To: <eins@sender.example>']) if (!p.sent[0].raw.includes(t)) assert.fail(`fehlt: ${t}`);
});
await step('sperre-vorbereitet', async () => { await page.keyboard.press('ControlOrMeta+Shift+m'); await page.locator('#mail-to').fill('car'); await page.waitForTimeout(200); assert.equal(await page.locator('#mail-to-list option').count(), 1, 'Vorschlag'); await page.locator('#mail-to').fill('carla@sender.example'); await page.locator('#mail-subject').fill('Entwurf eins'); });
await step('entwurf', async () => { await btn('Als Entwurf ablegen').click(); await until(() => p.box('Entwurf').messages.length === 1, 'Entwurf beim Anbieter'); await btn('Zurück', false).first().waitFor().catch(() => {}); await page.keyboard.press('ControlOrMeta+m'); });
await step('entwuerfe', async () => { if (await page.locator('.mr').count()) await page.keyboard.press('Escape'); await page.locator('.fs .fc', { hasText: 'Entwürfe' }).click(); await row('Entwurf eins').locator('.go').click(); await page.locator('#mail-to').waitFor(); assert.equal(await page.locator('#mail-to').inputValue(), 'carla@sender.example', 'An'); });
await step('loeschen', async () => { await btn('Zu den E-Mails').click(); await page.locator('.fs .fc', { hasText: 'Posteingang' }).click(); await row('Zahnarzt').getByRole('checkbox').click(); await btn('Löschen').click(); await page.getByText('1 E-Mail im Papierkorb').waitFor(); assert.equal(p.box('Papierkorb').messages.length, 1, 'Papierkorb'); });
await step('neue-kommt', async () => { p.arrive('From: Neu <neu@sender.example>\r\nSubject: Gerade gekommen\r\n\r\nHallo'); await btn('Nach neuen E-Mails sehen').click(); await row('Gerade gekommen').waitFor(); });
await step('drucken', async () => {
  await row('Angebote').locator('.go').click(); await frame.getByText('Erde, 20 l').waitFor();
  const b64 = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.printToPDF({})).toString('base64'));
  assert.ok(b64.length > 2000);
});
await step('dunkel', async () => { await page.keyboard.press('Escape'); await btn('Einstellungen').click(); await page.locator('.tabs button', { hasText: 'Aussehen' }).click(); await page.getByRole('radio', { name: 'Dunkel' }).click(); await page.keyboard.press('Escape'); await row('Angebote').waitFor(); });
await step('schmal', async () => { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(640, 480)); });
await step('kein-geheimnis', async () => {
  const seen = await page.evaluate(async () => JSON.stringify([await window.home.call('mailAccounts'), await window.home.call('state')]) + JSON.stringify({ ...localStorage }) + document.documentElement.outerHTML);
  if (seen.includes(PASS)) assert.fail('Passwort in der Oberfläche');
  for (const f of filesIn(join(work, 'daten'))) { let b; try { b = readFileSync(f); } catch { continue; } if (b.includes(PASS) || b.includes(Buffer.from(PASS, 'utf16le'))) assert.fail(`Passwort lesbar in ${f}`); }
});
await finish();
web.close();
web.closeAllConnections();
await p.close();
