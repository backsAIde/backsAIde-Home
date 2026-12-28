// Clicks through the built program: every file of e2e/ as a process of its own, several beside each other, each with a limit.
// Usage: node scripts/e2e.mjs [--neben=3] [name ...]   „languages“ runs once for each language.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const beside = Number(args.find((a) => a.startsWith('--neben='))?.slice(8) ?? 3);
const LIMIT = Number(process.env.E2E_GRENZE ?? 240) * 1000 * Number(process.env.E2E_GEDULD ?? 1);
const root = join(import.meta.dirname, '..');
const chosen = args.filter((a) => !a.startsWith('--'));
const files = readdirSync(join(root, 'e2e')).filter((f) => f.endsWith('.test.mjs')).map((f) => f.slice(0, -9)).filter((f) => chosen.length === 0 || chosen.includes(f));
// The long ones first, so that the last to end does not begin last.
const FIRST = ['agents', 'mail', 'plan', 'remind', 'canvas', 'areas', 'voice', 'notes'];
const jobs = files.flatMap((f) => (f === 'languages' ? ['en', 'fr', 'es'].map((l) => ({ f, l })) : [{ f, l: 'de' }])).sort((a, b) => (FIRST.indexOf(a.f) + 1 || 99) - (FIRST.indexOf(b.f) + 1 || 99));
// Electron loads its program at the first start: once, and not by several at the same time.
spawnSync(process.execPath, [join(root, 'node_modules/electron/install.js')], { stdio: 'inherit' });
const began = Date.now();
let bad = 0;
let all = 0;
let screens = 0;
/** On Linux passwords are only kept with a keyring: each test gets one of its own, empty and open. */
const KEYRING = `
for i in 1 2 3; do
  printf "\\n" | gnome-keyring-daemon --foreground --unlock --components=secrets >/dev/null 2>&1 &
  ring=$!
  # Whether it is there is asked of the bus: a question to the keyring itself would start a second one, and that is locked.
  for k in $(seq 100); do
    timeout 3 dbus-send --session --print-reply --dest=org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus.NameHasOwner string:org.freedesktop.secrets 2>/dev/null | grep -q "boolean true" && break 2
    sleep 0.1
  done
  echo "keyring: attempt $i did not come up" >&2
  kill -9 $ring 2>/dev/null
done
"$@"
code=$?
kill $ring 2>/dev/null
exit $code`;

const run = ({ f, l }) =>
  new Promise((done) => {
    const cmd = [process.execPath, '--test-reporter=spec', `e2e/${f}.test.mjs`];
    const linux = process.platform === 'linux';
    // A screen of its own: on a shared one the mouse „leaves“ a window whenever another test opens one over it.
    const [file, ...rest] = linux ? ['xvfb-run', '-n', String(100 + screens++), '-s', '-screen 0 1600x1000x24', 'dbus-run-session', '--', 'sh', '-c', KEYRING, 'sh', ...cmd] : cmd;
    const env = { ...process.env, E2E_SPRACHE: l, ...(linux ? { XDG_CURRENT_DESKTOP: 'GNOME', XDG_DATA_HOME: mkdtempSync(join(tmpdir(), 'bsah-ring-')) } : {}) };
    const p = spawn(file, rest, { cwd: root, env, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
    const late = setTimeout(() => {
      out += '\n✖ over the limit\n';
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' });
      else process.kill(-p.pid, 'SIGKILL');
    }, LIMIT);
    p.on('close', (code) => {
      clearTimeout(late);
      out = out.replace(/\x1b\[[0-9;]*m/g, '');
      const n = (w) => Number(new RegExp(`ℹ ${w} (\\d+)`).exec(out)?.[1] ?? 0);
      all += n('tests');
      const failed = code !== 0 || out.includes('over the limit');
      if (failed) bad += Math.max(1, n('fail'));
      console.log(`${failed ? 'FEHLER' : 'ok    '} ${f}${f === 'languages' ? ` ${l}` : ''}: ${n('pass')} von ${n('tests')} (${Math.round((Date.now() - began) / 1000)} s)`);
      if (failed) console.log((out.includes('failing tests') ? out.slice(out.indexOf('failing tests')) : out.slice(-2500)).split('\n').filter((x) => !/^\s+at |generatedMessage|operator:|diff:|^\s*$/.test(x)).join('\n').slice(0, 6000));
      done();
    });
  });
await Promise.all(Array.from({ length: beside }, async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) await run(j);
}));
console.log(`${all} Klicktests, ${bad} gescheitert, ${process.platform}`);
process.exit(bad ? 1 : 0);
