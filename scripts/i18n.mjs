// The source is German. For the other languages the texts are exchanged while the program is bundled, so that the
// German program stays exactly what stands in the source. Texts and translations: packages/i18n/<language>.json.
// A text without a translation stops the build. `null` means: no text for people, it stays as it is.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { onKeys, onSystem } from './system-texts.mjs';

export const LANGUAGES = ['de', 'en', 'fr', 'es'];
/** Texts that look like names inside the program, by the files in which they are shown. */
const SHOWN = JSON.parse(readFileSync(new URL('../packages/i18n/shown.json', import.meta.url), 'utf8'));
const nameOf = (file) => /packages[\\/]([^\\/]+)[\\/](?:dist[\\/])?src[\\/](.+)\.(?:tsx?|js)$/.exec(file)?.slice(1).join('/').replaceAll('\\', '/') ?? '';
const K = ts.SyntaxKind;
/** Texts for people, as far as that can be told from the letters. Single words in small letters are names inside the program. */
export const isText = (t) => /\p{L}{2}/u.test(t) && (/[äöüßÄÖÜ„“…]/.test(t) || /^\s*\p{Lu}[\p{Ll}]/u.test(t) || /\p{Ll}{2,},? \p{L}{2,}/u.test(t) || /^Strg|de-DE$/.test(t)) && !(/^\p{Ll}+$/u.test(t));
const tidy = (t) => t.replace(/\s*\n\s*/g, ' ');
const edges = (t) => [/^\s*/.exec(t)[0], /\s*$/.exec(t.trimStart() === '' ? '' : t)[0]];

/** Goes through a source file. `say(key)` gives the text to put in, or undefined to leave it. */
export function exchange(file, source, say) {
  const name = nameOf(file);
  const own = new Set(SHOWN[name] ?? []);
  const shown = (key) => own.has(key) || isText(key);
  const s = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : /\.ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const slice = (a, b) => source.slice(a, b);
  const children = (n) => {
    const out = [];
    ts.forEachChild(n, (c) => void out.push(c));
    return out;
  };
  /** The source of a node with everything inside it exchanged. */
  const emit = (n) => {
    if (n.kind === K.ImportDeclaration || n.kind === K.ExportDeclaration || ts.isTypeNode(n) || n.kind === K.RegularExpressionLiteral) return slice(n.getStart(s), n.end);
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      if (!shown(n.text) || ts.isTaggedTemplateExpression(n.parent)) return slice(n.getStart(s), n.end);
      const t = say(n.text, name);
      if (t === undefined || t === null) return slice(n.getStart(s), n.end);
      if (ts.isJsxAttribute(n.parent)) return `{${JSON.stringify(t)}}`;
      return JSON.stringify(t);
    }
    if (ts.isTemplateExpression(n) && !ts.isTaggedTemplateExpression(n.parent)) {
      const key = n.head.text + n.templateSpans.map((p, i) => `{${i}}${p.literal.text}`).join('');
      const parts = n.templateSpans.map((p) => emit(p.expression));
      const t = own.has(key) || isText(key.replace(/\{\d+\}/g, '')) ? say(key, name) : null;
      const cook = (x) => x.replace(/[\\`]/g, '\\$&').replace(/\$\{/g, '\\${').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
      if (t !== undefined && t !== null) return `\`${t.split(/(\{\d+\})/).map((x) => (/^\{\d+\}$/.test(x) && parts[x.slice(1, -1)] !== undefined ? `\${${parts[x.slice(1, -1)]}}` : cook(x))).join('')}\``;
      let out = slice(n.getStart(s), n.head.end);
      n.templateSpans.forEach((p, i) => (out += parts[i] + slice(p.expression.end, p.end)));
      return out;
    }
    if (n.kind === K.JsxText) return slice(n.pos, n.end);
    return stitch(n, children(n));
  };
  const stitch = (n, kids) => {
    let at = n.getStart(s);
    let out = '';
    // A run of text and expressions inside an element is one sentence: its order may change with the language.
    const done = new Set();
    if (n.kind === K.JsxElement || n.kind === K.JsxFragment) {
      const c = n.children;
      const words = c.filter((x) => x.kind === K.JsxText).map((x) => x.text).join(' ');
      if (c.some((x) => x.kind === K.JsxText && !x.containsOnlyTriviaWhiteSpaces) && (isText(words.trim()) || own.has(words.trim()))) {
        const parts = [];
        let key = '';
        for (const x of c) {
          if (x.kind === K.JsxText) key += tidy(x.text);
          else {
            key += `{${parts.length}}`;
            parts.push(emit(x));
          }
        }
        const [l, r] = edges(key);
        const t = say(key.trim(), name);
        if (t !== undefined && t !== null) {
          const wrap = (x) => (x === '' ? '' : `{${JSON.stringify(x)}}`);
          const inner = wrap(l && c[0].kind === K.JsxText && !/\n/.test(c[0].text.slice(0, l.length + 1)) ? l : '') + t.split(/(\{\d+\})/).map((x) => (/^\{\d+\}$/.test(x) ? parts[x.slice(1, -1)] : wrap(x))).join('') + wrap(r && !/\n\s*$/.test(c.at(-1).text ?? '') ? r : '');
          const [open, close] = [n.openingElement ?? n.openingFragment, n.closingElement ?? n.closingFragment];
          return emit(open) + inner + slice(close.getStart(s), close.end);
        }
        for (const x of c) done.add(x);
      }
    }
    for (const k of kids) {
      const from = k.kind === K.JsxText ? k.pos : k.getStart(s);
      if (from < at) continue;
      out += slice(at, from) + emit(k);
      at = k.end;
    }
    return out + slice(at, n.end);
  };
  return slice(0, s.getStart(s)) + stitch(s, children(s)) ;
}

export const dictionary = (dir, lang) => (lang === 'de' ? null : JSON.parse(readFileSync(`${dir}/${lang}.json`, 'utf8')));

/** Gives the text for a key, in this language and as it is meant on this system. */
export function translator(lang, dict, missing, system) {
  return (key, file = '') => {
    // The same word can mean two things: then the file in which it stands decides.
    const own = dict && `${file}|${key}` in dict ? `${file}|${key}` : onSystem(key, system);
    if (dict && !(own in dict)) missing.add(own);
    const t = dict ? dict[own] : own === key && system !== 'darwin' ? undefined : own;
    return t === undefined || t === null ? t : onKeys(t, system);
  };
}

/** The words in a page of its own, between its tags and in what they say about themselves. */
export function pageTexts(html, lang, dict, missing, system) {
  const say = translator(lang, dict, missing, system);
  const put = (t) => (isText(t) && t !== 'backsAIde Home' ? (say(t) ?? t) : t);
  return html.replace('<html lang="de">', `<html lang="${lang}">`).replace(/>([^<>\n]+)</g, (_, t) => `>${put(t)}<`).replace(/(aria-label|placeholder|title)="([^"]+)"/g, (_, a, t) => `${a}="${put(t).replaceAll('"', '&quot;')}"`);
}

/** For esbuild: exchanges the texts of the own packages, in the source and in what the compiler made of it. */
export function texts(lang, dict, missing, system) {
  const say = translator(lang, dict, missing, system);
  return {
    name: 'texts',
    setup(b) {
      if (lang === 'de' && system === 'win32') return;
      b.onLoad({ filter: /[\\/]packages[\\/][^\\/]+[\\/](?:dist[\\/])?src[\\/].*\.(?:tsx?|js)$/ }, (a) => {
        // The names of months and days for each language stand there side by side.
        if (/datefmt\.(?:ts|js)$/.test(a.path)) return undefined;
        return {
        contents: exchange(a.path, readFileSync(a.path, 'utf8'), say),
        loader: /x$/.test(a.path) ? 'tsx' : /\.ts$/.test(a.path) ? 'ts' : 'js',
        };
      });
    },
  };
}
