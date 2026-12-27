// Makes the project page into site/dist: plain HTML, no scripts, nothing from other servers. Usage: node site/build.mjs
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FILES, TEXTS } from './texts.mjs';

const here = import.meta.dirname;
const out = join(here, 'dist');
const { version } = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8'));
const REPO = 'https://github.com/backsAIde/backsAIde-Home';
const SITE = 'https://backsaide.github.io/backsAIde-Home/';
const FILE = `${REPO}/releases/download/v${version}/`;
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const v = (s) => esc(s.replaceAll('{v}', version));
const brand = (s) => esc(s).replaceAll('backsAIde', 'backs<span class="ai">AI</span>de');
const path = (l) => (l === 'de' ? '' : `${l}/`);
void FILES;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const [l, t] of Object.entries(TEXTS)) {
  const up = l === 'de' ? '' : '../';
  const shot = existsSync(join(here, 'bilder', `${l}.webp`)) ? `${up}bilder/${l}.webp` : '';
  const html = `<!doctype html>
<html lang="${l}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<title>${esc(t.title)}</title>
<meta name="description" content="${esc(t.lead)}">
<link rel="canonical" href="${SITE}${path(l)}">
${Object.keys(TEXTS).map((x) => `<link rel="alternate" hreflang="${x}" href="${SITE}${path(x)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${SITE}en/">
<meta property="og:title" content="${esc(t.title)}">
<meta property="og:description" content="${esc(t.lead)}">
<meta property="og:url" content="${SITE}${path(l)}">
<meta property="og:image" content="${SITE}bilder/teilen-${l}.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="${up}symbol.png" type="image/png">
<link rel="stylesheet" href="${up}seite.css">
</head>
<body>
<a class="skip" href="#main">${esc(t.skip)}</a>
<header class="top">
<a class="logo" href="./"><img class="l" src="${up}logo-hell.svg" alt="backsAIde Home" width="190" height="30"><img class="d" src="${up}logo-dunkel.svg" alt="backsAIde Home" width="190" height="30"></a>
<nav aria-label="${esc(t.lang)}">${Object.entries(TEXTS).map(([x, y]) => `<a href="${up}${path(x) || './'}" lang="${x}" hreflang="${x}"${x === l ? ' aria-current="page"' : ''}>${esc(y.name)}</a>`).join('')}</nav>
</header>
<main id="main">
<section class="hero">
<h1>${brand(t.title.replace(/ ?:.*/, ''))} <span class="tag">Beta</span></h1>
<p class="lead">${esc(t.lead)}</p>
<p class="acts"><a class="btn pri" href="#download">${esc(t.get)}</a><a class="btn" href="${REPO}">${esc(t.source)}</a></p>
<p class="beta">${esc(t.beta)} <a href="#tested">${esc(t.betaLink)}</a></p>
${shot ? `<img class="shot" src="${shot}" alt="${esc(t.shot)}" width="1200" height="780">` : ''}
</section>
<section id="what"><h2>${esc(t.what)}</h2><dl class="points">${t.points.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl></section>
<section id="download"><h2>${esc(t.download)}</h2>
<p>${v(t.version)}</p>
<ul class="systems">${t.systems.map(([name, arch, files, how]) => `<li><h3>${esc(name)}${arch ? ` <small>${esc(arch)}</small>` : ''}</h3><p class="files">${files.map(([label, f]) => `<a class="btn" href="${FILE}${v(f)}">${esc(label)}</a>`).join('')}</p><p>${esc(how)}</p></li>`).join('')}</ul>
<p class="more"><a href="${FILE}SHA256SUMS.txt">${esc(t.sums)}</a><a href="${FILE}${v(t.bookFile)}">${esc(t.book)}</a><a href="${REPO}/releases">${esc(t.all)}</a></p>
<div class="note"><h3>${esc(t.voice[0])}</h3><p>${esc(t.voice[1])}</p></div>
</section>
<section id="tested"><h2>${esc(t.tested)}</h2>
<div class="wide"><table><thead><tr>${t.testedHead.map((h, i) => (i ? `<th scope="col">${esc(h)}</th>` : '<td></td>')).join('')}</tr></thead><tbody>${t.testedRows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>
<p>${esc(t.testedMore)} <a href="${REPO}/issues">${esc(t.report)}</a></p></section>
<section id="privacy"><h2>${esc(t.privacy)}</h2>${t.privacyText.map((p) => `<p>${esc(p)}</p>`).join('')}<p><a href="${REPO}/blob/main/${l === 'de' ? 'DATENSCHUTZ' : 'PRIVACY'}.md">${esc(t.privacyLink)}</a></p></section>
<section id="code-signing-policy"><h2 lang="en">${esc(t.signing)}</h2>${t.signingText.map((p) => `<p>${esc(p)}</p>`).join('')}<p>${esc(t.roles)}</p></section>
</main>
<footer>
<h2>${esc(t.site)}</h2><p>${esc(t.siteText)} <a href="https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement">${esc(t.github)}</a></p>
<p class="more"><a href="${t.imprintUrl}">${esc(t.imprint)}</a><a href="${t.dataUrl}">${esc(t.data)}</a><a href="mailto:info@backsaide.de">info@backsaide.de</a><a href="${l === 'de' ? 'https://backsaide.de/' : `https://backsaide.de/${l}/`}">backsaide.de</a></p>
<p>${esc(t.marks)}</p>
</footer>
</body>
</html>
`;
  mkdirSync(join(out, path(l)), { recursive: true });
  writeFileSync(join(out, path(l), 'index.html'), html);
}
for (const [from, to] of [['site/seite.css', 'seite.css'], ['packages/ui/public/logo-hell.svg', 'logo-hell.svg'], ['packages/ui/public/logo-dunkel.svg', 'logo-dunkel.svg'], ['packages/desktop/build/symbol-klein@2x.png', 'symbol.png']]) cpSync(join(here, '..', from), join(out, to));
if (existsSync(join(here, 'bilder'))) cpSync(join(here, 'bilder'), join(out, 'bilder'), { recursive: true });
writeFileSync(join(out, '.nojekyll'), '');
console.log(`page for ${version} in ${Object.keys(TEXTS).length} languages`);
