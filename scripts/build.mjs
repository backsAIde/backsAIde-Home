// Bundles the program into dist/app: main process, preload and page. Usage: node scripts/build.mjs [--dev]
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { dictionary, LANGUAGES, pageTexts, texts as exchangeTexts } from './i18n.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'app');
const dev = process.argv.includes('--dev');
const { version, license, author, description } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'ui'), { recursive: true });

const common = { bundle: true, minify: !dev, sourcemap: dev, legalComments: 'none', logLevel: 'warning', metafile: true, define: { 'process.env.NODE_ENV': '"production"', 'process.env.HOME_FEED': JSON.stringify(process.env.HOME_FEED ?? '') } };
const node = { ...common, platform: 'node', target: 'node24', external: ['electron'] };
// Other systems can be named for a look at their texts; the native parts are always those of this one.
const system = process.env.HOME_SYSTEM ?? process.platform;
const missing2 = new Set();
const dicts = Object.fromEntries(LANGUAGES.map((l) => [l, dictionary(join(root, 'packages/i18n'), l)]));
const page = { ...common, platform: 'browser', target: 'chrome140', format: 'esm' };
// Bundled CommonJS packages still ask for require().
const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" };
const results = await Promise.all([
  build({ ...node, format: 'esm', entryPoints: [join(root, 'packages/desktop/src/start.ts')], outfile: join(out, 'main.js'), external: ['electron', './main.*'] }),
  build({ ...node, format: 'cjs', entryPoints: [join(root, 'packages/desktop/src/preload.ts')], outfile: join(out, 'preload.cjs') }),
  build({ ...node, format: 'cjs', entryPoints: [join(root, 'packages/desktop/src/quick-preload.ts')], outfile: join(out, 'quick-preload.cjs') }),
  build({ ...node, format: 'cjs', entryPoints: [join(root, 'packages/desktop/src/reader-preload.ts')], outfile: join(out, 'reader-preload.cjs') }),
  build({ ...page, external: ['fs', 'path', 'module', 'url', 'crypto'], entryPoints: [join(root, 'packages/ui/src/reader.ts')], outfile: join(out, 'leser', 'reader.js') }),
  ...LANGUAGES.flatMap((l) => {
    const plugins = [exchangeTexts(l, dicts[l], missing2, system)];
    return [
      build({ ...node, plugins, format: 'esm', entryPoints: [join(root, 'packages/desktop/src/main.ts')], outfile: join(out, `main.${l}.js`), banner }),
      build({ ...page, plugins, entryPoints: [join(root, 'packages/ui/src/quick.ts')], outfile: join(out, 'ui', `schnell.${l}.js`) }),
      build({ ...page, plugins, jsx: 'automatic', jsxImportSource: 'preact', entryPoints: [join(root, 'packages/ui/src/main.tsx')], outfile: join(out, 'ui', `app.${l}.js`) }),
    ];
  }),
]);
for (const l of LANGUAGES) for (const f of ['index', 'schnell']) writeFileSync(join(out, 'ui', `${f}.${l}.html`), pageTexts(readFileSync(join(root, 'packages/ui/public', `${f}.html`), 'utf8'), l, dicts[l], missing2, system));
if (missing2.size > 0) {
  writeFileSync(join(root, 'dist', 'texte-fehlen.json'), JSON.stringify([...missing2], null, 1));
  console.error(`${missing2.size} texts without a translation, see dist/texte-fehlen.json:\n${[...missing2].slice(0, 20).join('\n')}`);
  process.exit(1);
}
cpSync(join(root, 'packages/ui/public'), join(out, 'ui'), { recursive: true, filter: (f) => !f.endsWith('.html') });
// The hidden page that reads pictures and PDFs: recognition, its two languages, and the part of pdf.js that takes files apart.
cpSync(join(root, 'packages/ui/reader'), join(out, 'leser'), { recursive: true });
cpSync(join(root, 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm'), join(out, 'leser', 'tesseract.wasm'));
cpSync(join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'), join(out, 'leser', 'pdf.worker.js'));
const wasm = join(root, 'node_modules/pdfjs-dist/wasm');
mkdirSync(join(out, 'leser', 'wasm'));
// Not its engine for scripts inside PDFs: they never run here.
for (const f of ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm']) cpSync(join(wasm, f), join(out, 'leser', 'wasm', f));
cpSync(join(root, 'node_modules/@xterm/xterm/css/xterm.css'), join(out, 'ui', 'xterm.css'));
// The terminals: node-pty as it is, with nothing but its scripts and the one native part that is used.
const pty = join(root, 'node_modules/node-pty');
for (const f of readdirSync(join(pty, 'lib'), { recursive: true })) if (/\.js$/.test(f) && !/test|_agent\.js$/i.test(f)) cpSync(join(pty, 'lib', f), join(out, 'pty', 'lib', f));
cpSync(join(pty, 'package.json'), join(out, 'pty', 'package.json'));
for (const arch of ['x64', 'arm64']) for (const n of process.platform === 'win32' ? ['conpty.node'] : ['pty.node', 'spawn-helper']) {
  const f = `prebuilds/${process.platform}-${arch}/${n}`;
  if (existsSync(join(pty, f))) cpSync(join(pty, f), join(out, 'pty', f));
  // Its helper has to be startable, whatever the package manager made of it.
  if (n === 'spawn-helper' && existsSync(join(out, 'pty', f))) chmodSync(join(out, 'pty', f), 0o755);
}
// For Linux there is no ready-made part; npm made it on this computer.
if (process.platform === 'linux') cpSync(join(pty, 'build/Release/pty.node'), join(out, 'pty/build/Release/pty.node'));
for (const [from, to] of [['icon.ico', 'symbol.ico'], ['symbol.png', 'symbol.png'], ['symbol-klein.png', 'symbol-klein.png'], ['symbol-klein@2x.png', 'symbol-klein@2x.png']]) cpSync(join(root, 'packages/desktop/build', from), join(out, to));

// The licence texts of everything that really went into the bundles, and of node-pty beside them.
const packs = new Map();
for (const file of results.flatMap((r) => Object.keys(r.metafile.inputs))) {
  const m = /^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(file.replaceAll('\\', '/'));
  if (m && !m[2].startsWith('@backsaide/')) packs.set(m[1], m[2]);
}
packs.set('node_modules/node-pty', 'node-pty');
const missing = [];
const texts = [...packs].map(([dir, name]) => {
  const p = JSON.parse(readFileSync(join(process.cwd(), dir, 'package.json'), 'utf8'));
  const file = readdirSync(join(process.cwd(), dir)).find((f) => /^(licen[cs]e|copying)/i.test(f));
  if (!file) missing.push(name);
  const text = file ? readFileSync(join(process.cwd(), dir, file), 'utf8').trim() : `${p.license}, ${typeof p.author === 'string' ? p.author : (p.author?.name ?? '')}`;
  return `${name} ${p.version} (${p.license})\n\n${text}`;
});
for (const f of readdirSync(wasm)) if (/^LICENSE_(?!.*QUICKJS)/.test(f)) texts.push(`pdfjs-dist, ${f.slice(8)}\n\n${readFileSync(join(wasm, f), 'utf8').trim()}`);
texts.push(`tessdata_fast 4.1.0, deu and eng (Apache-2.0), https://github.com/tesseract-ocr/tessdata_fast\n\nThe text of the licence is the one shown for tesseract.js-core.`);
texts.sort();
writeFileSync(join(out, 'LIZENZEN.txt'), `${texts.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`);
writeFileSync(join(out, 'package.json'), `${JSON.stringify({ name: 'backsaide-home', productName: 'backsAIde Home', version, description, license, author, type: 'module', main: 'main.js' }, null, 2)}\n`);

const kb = (r) => Object.values(r.metafile.outputs).reduce((n, o) => n + o.bytes, 0) >> 10;
console.log(`dist/app ${version}: main ${kb(results.at(-3))} KB, page ${kb(results.at(-1))} KB, in ${LANGUAGES.length} languages, ${packs.size} packages${missing.length ? `, no licence file: ${missing.join(', ')}` : ''}`);
