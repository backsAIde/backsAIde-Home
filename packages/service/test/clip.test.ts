import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { atHome, CLIP_EXTENSION, CLIP_PORT, clipNote, decodePage, dispatch, Home, smooth, webAddress, webGet, withPictures, type WebGet } from '../src/index.js';
import { put, temp } from './util.js';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2, 3]);
const web =
  (pages: Record<string, { body: string | Uint8Array; type?: string }>, asked: string[] = []): WebGet =>
  async (u, { home }) => {
    if (!home && atHome(u.hostname)) throw new Error('refused');
    asked.push(u.href);
    const p = pages[u.href];
    if (!p) throw new TypeError('unreachable');
    return { bytes: typeof p.body === 'string' ? new TextEncoder().encode(p.body) : p.body, type: p.type ?? 'text/html', url: u.href };
  };

async function setup(t: TestContext, get: WebGet) {
  let home: Home | null = null;
  t.after(() => home?.stop());
  const dir = await temp(t);
  const root = join(dir, 'n');
  await put(root, { 'a.md': 'x' });
  home = await Home.start(join(dir, 'daten'), { seal: (s) => s, open: (s) => s }, {
    schedule: false,
    clip: { get, read: async ({ html }) => ({ title: /<title>(.*?)<\/title>/.exec(html)?.[1] ?? '', author: 'Kim', site: 'Blatt', published: '2026-05-04T10:00', markdown: html.replace(/<title>.*?<\/title>/, '').replace(/<[^>]+>/g, '') }) },
  });
  await home.openVault(root);
  return { home, root };
}

test('what is an address of the web, and what belongs to the own network', () => {
  for (const [a, b] of [['example.org/x', 'https://example.org/x'], [' http://example.org ', 'http://example.org/'], ['localhost:8080/a', 'https://localhost:8080/a'], ['münchen.de', 'https://xn--mnchen-3ya.de/']]) assert.equal(webAddress(a ?? '')?.href, b);
  for (const bad of ['', 'zwei worte', 'file:///c:/x', 'javascript:alert(1)', 'nurwort', 'https://a:b@example.org', 'home://app/']) assert.equal(webAddress(bad), null, bad);
  for (const h of ['localhost', '127.0.0.1', '192.168.1.1', '10.0.0.3', '172.20.0.1', '169.254.1.1', '100.100.1.1', '[::1]', '[fd00::1]', '[fe80::1]', '[::ffff:192.168.1.1]', '[::ffff:c0a8:101]', '224.0.0.1', 'fritz.box', 'drucker', 'nas.local']) assert.ok(atHome(h), h);
  for (const h of ['example.org', '172.32.0.1', '8.8.8.8', '[2a00::1]', '[::ffff:8.8.8.8]', '100.128.0.1']) assert.ok(!atHome(h), h);
});

test('a page becomes a note with its pictures and where it came from', async (t) => {
  const asked: string[] = [];
  const { home, root } = await setup(t, web({
    'https://blatt.example/a': { body: '<title>Der: "Bericht"</title>Text ![Turm](/bilder/turm%20eins.jpg) ![x](http://192.168.1.1/geheim.png) ![weg](https://fehlt.example/y.png) ![so](data:image/png;base64,AA) ![lüge](https://blatt.example/kein.png)' },
    'https://blatt.example/bilder/turm%20eins.jpg': { body: PNG }, 'https://blatt.example/kein.png': { body: '<html>', type: 'image/png' },
  }, asked));
  const path = await home.clipAddress('blatt.example/a');
  assert.match(path, /^Webseiten\/Der/);
  const text = await readFile(join(root, path), 'utf8');
  assert.match(text, /^---\nquelle: "https:\/\/blatt\.example\/a"\nseite: "Blatt"\nautor: "Kim"\nerschienen: 2026-05-04\ngesammelt: \d{4}-\d\d-\d\d\n---\n\nText !\[\[Anhänge\/turm eins\.png\]\]/);
  assert.match(text, /\[weg\]\(https:\/\/fehlt\.example\/y\.png\)/);
  assert.ok(!text.includes('data:') && !asked.some((u) => u.includes('192.168')), 'nothing asked of the own network');
  assert.deepEqual(await readdir(join(root, 'Anhänge')), ['turm eins.png']);
  assert.match(await home.clipAddress('https://blatt.example/a'), / 2\.md$/, 'the first one stays');
  await assert.rejects(home.clipAddress('https://weg.example'), /nicht erreichbar/);
  await assert.rejects(home.clipAddress('file:///c:/x'), /keine Adresse/);
});

test('pictures lose the link around them, links become one line', async () => {
  assert.equal(smooth('a [![x](https://e.org/a_(b).jpg?u=1 "t")](https://e.org/Datei:a_(b).jpg "d") b'), 'a ![x](https://e.org/a_(b).jpg?u=1 "t") b');
  assert.equal(smooth('[\n\nEin Satz.\nNoch einer.\n\n](https://e.org)'), '[Ein Satz. Noch einer.](https://e.org)');
  assert.equal(smooth('- [ ] offen\n- [x] fertig [y](z)\n\n[^1]: Fuß'), '- [ ] offen\n- [x] fertig [y](z)\n\n[^1]: Fuß');
  const t = Date.now();
  smooth('['.repeat(50_000) + '![](('.repeat(20_000));
  for (const blank of [' ', '\n']) smooth(`[\n${blank.repeat(200_000)}`);
  assert.ok(Date.now() - t < 2000, 'a page made to be slow is not');
  assert.equal(await withPictures(web({ 'https://e.org/a_(b).jpg': { body: PNG } }), { url: 'https://e.org/', markdown: '[![x](/a_(b).jpg)](/gross)' }, async (n) => n), '![[a_(b).png]]');
});

test('a device at home may show its own pictures, and only those', async () => {
  const seen: [string, boolean][] = [];
  const get: WebGet = async (u, { home }) => (seen.push([u.href, home]), { bytes: PNG, type: '', url: u.href });
  const md = '![a](/eigen.png) ![b](http://192.168.1.1/fremd.png)';
  await withPictures(get, { url: 'http://nas.local/x', markdown: md }, async (n) => n);
  await withPictures(get, { url: 'https://e.org/x', markdown: md }, async (n) => n);
  assert.deepEqual(seen.sort(), [['http://192.168.1.1/fremd.png', false], ['http://192.168.1.1/fremd.png', false], ['http://nas.local/eigen.png', true], ['https://e.org/eigen.png', false]].sort());
});

test('a page that hides nothing in its properties, and letters of old pages', async () => {
  const n = clipNote({ title: 't', author: 'a"\n---\nböse: 1', site: '', published: 'gestern', markdown: ' x ', url: 'https://e.org' }, new Date(2026, 0, 2));
  assert.equal(n, '---\nquelle: "https://e.org"\nautor: "a\\" --- böse: 1"\ngesammelt: 2026-01-02\n---\n\nx\n');
  assert.equal(decodePage(Uint8Array.from([0x3c, 0xe4, 0x3e]), 'text/html; charset=iso-8859-1'), '<ä>');
  assert.equal(decodePage(Buffer.from('<meta charset="windows-1252">\xe4', 'latin1'), ''), '<meta charset="windows-1252">ä');
  assert.equal(await withPictures(web({}), { url: 'https://e.org', markdown: 'ohne' }, async () => ''), 'ohne');
});

test('nothing of the own network is asked for a page of the web, not by a name and not by a redirect', async (t) => {
  const asked: string[] = [];
  const s = createServer((q, r) => {
    asked.push(q.url ?? '');
    if (q.url === '/weiter') return r.writeHead(302, { location: '/ziel' }).end();
    if (q.url === '/kreis') return r.writeHead(302, { location: '/kreis' }).end();
    if (q.url === '/datei') return r.writeHead(302, { location: 'file:///c:/x' }).end();
    if (q.url === '/gross') return r.writeHead(200).end('x'.repeat(5000));
    if (q.url === '/zip') return r.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('gepackt'));
    if (q.url === '/bombe') return r.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('0'.repeat(3_000_000)));
    if (q.url === '/still') return;
    r.writeHead(q.url === '/ziel' ? 200 : 404).end(String(q.headers['user-agent']));
  }).listen(0, '127.0.0.1');
  t.after(() => (s.closeAllConnections(), s.close()));
  await new Promise((r) => s.once('listening', r));
  const at = (p: string, host = '127.0.0.1'): URL => new URL(`http://${host}:${(s.address() as AddressInfo).port}${p}`);
  const get = webGet('Pruefer');
  const wish = { most: 1000, ms: 2000, headers: {} };
  for (const u of [at('/ziel'), at('/ziel', 'localhost'), at('/ziel', '[::ffff:127.0.0.1]')]) await assert.rejects(get(u, { ...wish, home: false }), /eigenen Netz/);
  // A name of the web that leads home: only known once it is looked up.
  await assert.rejects(get(at('/ziel', 'localtest.me'), { ...wish, home: false }));
  assert.deepEqual(asked, []);
  const ok = await get(at('/weiter'), { ...wish, home: true });
  assert.deepEqual([Buffer.from(ok.bytes).toString('latin1'), ok.url], ['Pruefer', at('/ziel').href]);
  assert.equal(Buffer.from((await get(at('/zip'), { ...wish, home: true })).bytes).toString(), 'gepackt');
  for (const [p, say] of [['/kreis', /immer weiter/], ['/datei', /eigenen Netz/], ['/gross', /zu groß/], ['/bombe', /zu groß/], ['/fehlt', /404/]] as const) await assert.rejects(get(at(p), { ...wish, home: true }), say, p);
  await assert.rejects(get(at('/still'), { ...wish, ms: 300, home: true }));
});

const post = (headers: Record<string, string>, body = '{"url":"https://e.org/x","html":"<title>Seite</title>Hallo"}', method = 'POST', path = '/sammeln') =>
  new Promise<{ code: number; body: string }>((ok, bad) => {
    const q = request({ host: '127.0.0.1', port: CLIP_PORT, path, method, headers: { 'content-type': 'application/json', ...headers } }, (r) => {
      let s = '';
      r.on('data', (d) => (s += d)).on('end', () => ok({ code: r.statusCode ?? 0, body: s }));
    });
    q.on('error', bad);
    q.end(body);
  });

test('only our extension may bring a page, only while it is switched on and nothing is locked', async (t) => {
  const { home, root } = await setup(t, web({}));
  const own = { origin: CLIP_EXTENSION };
  await assert.rejects(post(own), 'off from the start');
  await home.setNotes({ clipper: true });
  assert.deepEqual(await post(own), { code: 200, body: '{"title":"Seite"}' });
  for (const h of [{}, { origin: 'https://e.org' }, { origin: 'null' }, { origin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, { ...own, host: 'boese.example' }]) assert.equal((await post(h)).code, 403, JSON.stringify(h));
  assert.equal((await post(own, '', 'GET')).code, 400);
  assert.equal((await post(own, 'x')).code, 400);
  assert.equal((await post(own, '{"url":"file:///c:/x","html":""}')).code, 400);
  assert.equal((await post(own, '{}', 'POST', '/anderes')).code, 403);
  await home.setPassword('', '1234');
  home.lock();
  assert.match((await post(own)).body, /gesperrt/);
  await home.unlock('1234');
  await dispatch(home, 'setNotes', [{ clipper: false }]);
  await assert.rejects(post(own));
  assert.deepEqual(await readdir(join(root, 'Webseiten')), ['Seite.md']);
});
