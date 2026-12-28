// Starts the built program with folders of its own, never with the person's settings, and offers what the click tests share.
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
export const root = resolve(import.meta.dirname, '..');
export const work = realpathSync(mkdtempSync(join(tmpdir(), 'bsah-e2e-')));
export const vault = join(work, 'Meine Notizen');
/** Pictures of every step, when a folder is named in E2E_BILDER. */
const pics = process.env.E2E_BILDER ? join(resolve(process.env.E2E_BILDER), process.argv[1].replace(/^.*[\\/]|\.test\.mjs$/g, '')) : null;
if (pics) mkdirSync(pics, { recursive: true });

export function put(files, dir = vault) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}
/** Stands in for Claude Code, as the system would find it. */
export function fakeClaude(bin) {
  const agent = join(root, 'e2e', 'fake-agent.mjs');
  if (process.platform === 'win32') return put({ 'claude.cmd': `@"${process.execPath}" "${agent}" %*\r\n` }, bin);
  put({ claude: `#!/bin/sh\nexec "${process.execPath}" "${agent}" "$@"\n` }, bin);
  chmodSync(join(bin, 'claude'), 0o755);
}
export const filesIn = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));

/** Messages of the page and the program that nobody expects. A test machine without a screen has no graphics card. */
export const problems = [];
const EXPECTED = /gpu|system_bus_socket|org\.freedesktop\.(?:UPower|login1|DBus)|libva|failed to execvp:|^xdg-open$|com\.apple\.backupd|kAtomsToCache|task_policy_set TASK_\w+_POLICY|^gio: file:|safeStorage|Debugger (ending|listening|attached)|nodejs\.org\/learn|violates the following Content Security Policy directive: "img-src data:"/i;
const note = (text) => text.split('\n').forEach((l) => l.trim() && !EXPECTED.test(l) && problems.push(l.trim()));

/** A machine that is shared and stalls now and then gets more time; what has to happen stays the same. */
const PATIENCE = Number(process.env.E2E_GEDULD ?? 1);
export let app;
export let page;
let child;
export async function launch(data = join(work, 'daten'), env = {}, flags = []) {
  app = await require('playwright-core')._electron.launch({ timeout: 30_000 * PATIENCE, executablePath: require('electron'), args: [...flags, join(root, 'dist/app')], env: { ...process.env, BACKSAIDE_HOME_DATEN: data, BACKSAIDE_HOME_SPRACHE: process.env.E2E_SPRACHE ?? 'de', ...env } });
  child = app.process();
  child.stderr.on('data', (d) => note(String(d)));
  page = await app.firstWindow({ timeout: 30_000 * PATIENCE });
  page.setDefaultTimeout(8000 * PATIENCE);
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && note(`page: ${m.text()}${/Failed to load/.test(m.text()) ? ` ${m.location().url}` : ''}`));
  page.on('pageerror', (e) => problems.push(`page error: ${e.stack}`));
}
export async function quit() {
  await Promise.race([app.close(), new Promise((r) => setTimeout(r, 12_000))]);
  if (child.exitCode === null) child.kill();
}
process.on('exit', () => child?.kill());

let n = 0;
export const step = (name, fn) =>
  test(name, { timeout: 60_000 * PATIENCE }, async () => {
    const shot = (what) => (pics ? page.waitForTimeout(300).then(() => page.screenshot({ path: join(pics, `${String(++n).padStart(2, '0')}-${what}.png`) })) : undefined);
    const file = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
    try {
      await fn();
      // Waiting for a picture hides what only goes wrong in a hurry: E2E_EILIG takes one of a failure only.
      if (!process.env.E2E_EILIG) await shot(file);
    } catch (e) {
      await shot(`${file}-fail`)?.catch(() => undefined);
      throw e;
    }
  });
/** The last step of every file: closes the program and clears the folders away. */
export async function finish() {
  await step('nothing unexpected was reported', () => assert.deepEqual([...new Set(problems)], []));
  await quit();
  // A virus scanner may still hold something of it. That says nothing about the program.
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch (e) {
    console.log(`not cleared away: ${e.message}`);
  }
}

/** The answer the person would give in the dialog of the system. */
export const choose = (...paths) => app.evaluate(({ dialog }, p) => void (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: p })), paths);
/** The keys stand on the buttons, and a Mac names them otherwise. */
export const btn = (name, exact = true) => page.getByRole('button', { name: process.platform === 'darwin' && typeof name === 'string' ? name.replaceAll('Strg', '⌘') : name, exact });
export const esc = () => page.keyboard.press('Escape');
export const card = (title) => page.locator('.nc', { has: page.locator('b', { hasText: new RegExp(`^${title}$`) }) });
export async function until(fn, what) {
  for (let i = 0; i < 60 * PATIENCE; i++) {
    if (await fn()) return;
    await page.waitForTimeout(100);
  }
  assert.fail(`did not happen: ${what}`);
}
export async function openVault(dir = vault) {
  await choose(dir);
  await page.getByText('Vorhandenen Ordner öffnen').click();
  await page.locator('.nc').first().waitFor();
}
export async function openNote(title) {
  await page.keyboard.press('ControlOrMeta+o');
  await card(title).locator('.go').click();
  await page.locator('.nh').waitFor();
}
export async function settings(tab) {
  await btn('Einstellungen').click();
  await page.locator('.tabs button', { hasText: tab }).click();
}

// ---- contrast: 4.5 to 1 for text, 3 to 1 for large text, in every colour style
export const contrast = () => {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (s) => { c.clearRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = (x) => x.slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const bad = new Set();
  for (const e of document.querySelectorAll('body *')) {
    const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    const r = e.getBoundingClientRect();
    if (!text || !r.width || !r.height || e.closest('svg, [disabled], .said, .xterm') || r.bottom < 0 || r.top > innerHeight) continue;
    const s = getComputedStyle(e);
    if (s.visibility === 'hidden') continue;
    let back = [0, 0, 0, 0], alpha = 1;
    const chain = [];
    for (let p = e; p; p = p.parentElement) { chain.push(rgba(getComputedStyle(p).backgroundColor)); alpha *= Number(getComputedStyle(p).opacity); }
    back = chain.reverse().reduce((b, a) => over(a, b), [255, 255, 255, 1]);
    const fore = rgba(s.color); fore[3] *= alpha;
    const [x, y] = [lum(over(fore, back)), lum(back)].sort((a, b) => b - a);
    const ratio = (x + 0.05) / (y + 0.05);
    const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) bad.add(`${document.documentElement.dataset.t} ${document.documentElement.dataset.c} ${e.tagName.toLowerCase()}.${e.className} „${e.textContent.trim().slice(0, 24)}“ ${ratio.toFixed(2)}`);
  }
  return [...bad];
};
/** What cannot be read well on the screen as it is now, in every colour style. */
export async function styles() {
  const bad = [];
  for (const theme of ['hell', 'dunkel'])
    for (const colour of ['petrol', 'blau', 'gruen', 'bernstein', 'graphit', 'lila', 'gelb', 'eigen']) {
      await page.evaluate((a) => window.home.call('setAppearance', a), { theme, colour });
      await page.waitForFunction(([t, c]) => document.documentElement.dataset.t === t && document.documentElement.dataset.c === c, [theme === 'hell' ? 'light' : 'dark', colour]);
      await page.waitForTimeout(220);
      bad.push(...(await page.evaluate(contrast)));
    }
  return bad;
}
/** A picture of a state inside a step. */
export const picture = (name) => (pics && !process.env.E2E_EILIG ? page.waitForTimeout(250).then(() => page.screenshot({ path: join(pics, `x-${name}.png`) })) : undefined);
