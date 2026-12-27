// A reminder at its minute. A test of its own, because it has to wait for the clock.
import assert from 'node:assert/strict';
import { app, finish, launch, openVault, put, step } from './program.mjs';

const pad = (n) => String(n).padStart(2, '0');
const at = new Date(Math.ceil((Date.now() + 8000) / 60_000) * 60_000);
put({ 'Erinnerung.md': `- [ ] Herd aus ⏰ ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}\n` });
await launch();
// What is said to Windows: a session without a screen shows nothing.
await app.evaluate(({ Notification }) => {
  globalThis.said = [];
  globalThis.real = Notification.isSupported();
  Notification.isSupported = () => true;
  Notification.prototype.show = function () { globalThis.said.push([this.title, this.body]); };
});
await openVault();
const wait = async (t) => { while (Date.now() < t) await new Promise((r) => setTimeout(r, 250)); };
await step('nothing is said before the time', async () => {
  await wait(Math.min(at.getTime() - 1000, Date.now() + 50_000));
  assert.deepEqual(await app.evaluate(() => globalThis.said), []);
});
await step('the reminder comes at its minute, once', async () => {
  await wait(at.getTime() + 26_000);
  assert.deepEqual(await app.evaluate(() => globalThis.said), [['Aufgabe', 'Herd aus']]);
  console.log('ECHT Meldungen', await app.evaluate(() => globalThis.real));
});
await finish();
