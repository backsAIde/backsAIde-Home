// Starts the installed program the way it lies on the computer, with a folder of its own, and looks whether its window comes up.
// Usage: node scripts/probe-install.mjs <program> [de|en|fr|es ...]
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [program, ...langs] = process.argv.slice(2);
const EXPECT = { de: 'Wo sollen deine Notizen liegen?', en: 'notes', fr: 'notes', es: 'notas' };
let port = 9400;
for (const l of langs.length ? langs : ['de', 'en', 'fr', 'es']) {
  const data = mkdtempSync(join(tmpdir(), 'bsah-start-'));
  port++;
  const child = spawn(program, [`--remote-debugging-port=${port}`, '--remote-allow-origins=*'], { env: { ...process.env, BACKSAIDE_HOME_DATEN: data, BACKSAIDE_HOME_SPRACHE: l }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (out += d));
  const text = await (async () => {
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const page = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), () => []).then((all) => all.find((p) => p.url.startsWith('home://app/')));
      if (!page) continue;
      const ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((ok, bad) => ((ws.onopen = ok), (ws.onerror = bad)));
      const said = await new Promise((ok) => {
        ws.onmessage = (m) => ok(JSON.parse(m.data).result?.result?.value ?? '');
        ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.documentElement.lang + "|" + (document.querySelector("h1")?.textContent ?? "")' } }));
      });
      ws.close();
      if (said.split('|')[1]) return said;
    }
    return '';
  })();
  child.kill();
  await new Promise((r) => (child.exitCode !== null ? r() : (child.once('exit', r), setTimeout(r, 8000))));
  const ok = text.startsWith(`${l}|`) && text.toLowerCase().includes(EXPECT[l].toLowerCase());
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${l}: ${text} (${readdirSync(data).length} entries in its folder)`);
  if (!ok) {
    console.log(out.slice(-3000));
    process.exit(1);
  }
}
