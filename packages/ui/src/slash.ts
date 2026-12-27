import { bareLines, footMarks, formatDate, LANG } from '@backsaide/core';
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { attachFiles, drawInto, linkAsk, splitAsk, useTemplate } from './note-actions.js';
import { store } from './store.js';
import { speak } from './voice.js';

export const TABLE = '\n| Spalte 1 | Spalte 2 |\n| --- | --- |\n|  |  |\n';

interface Offer {
  name: string;
  words: string;
  run: (v: EditorView) => void;
}

/** What the editor lends to the entries of the menu. */
export interface Hands {
  prefix: (v: EditorView, mark: string) => boolean;
  put: (v: EditorView, text: string) => void;
}

/** A mark at the cursor, and its explanation at the end of the note, where the cursor then waits. */
export function footnote(v: EditorView): void {
  const { doc, selection } = v.state;
  const text = doc.toString();
  const next = 1 + Math.max(0, ...bareLines(text).flatMap((l) => footMarks(l).map((m) => (/^\d{1,6}$/.test(m.id) ? Number(m.id) : 0))));
  const last = doc.line(doc.lines).text.trim() === '' && doc.lines > 1 ? doc.line(doc.lines - 1).text : doc.line(doc.lines).text;
  const gap = text.endsWith('\n') ? '' : '\n';
  const end = v.state.toText(`${gap}${/^\[\^[^\]\s]+\]:/.test(last) ? '' : '\n'}[^${next}]: `);
  const mark = `[^${next}]`;
  v.dispatch({ changes: [{ from: selection.main.to, insert: mark }, { from: doc.length, insert: end }], selection: { anchor: doc.length + mark.length + end.length }, userEvent: 'input', scrollIntoView: true });
  v.focus();
}

function offers(path: string, h: Hands): Offer[] {
  const mark = (m: string) => (v: EditorView) => void h.prefix(v, m);
  const put = (t: () => string) => (v: EditorView) => h.put(v, t());
  const notes = store.home?.settings.notes;
  return [
    { name: 'Überschrift 1', words: 'titel groß h1', run: mark('# ') },
    { name: 'Überschrift 2', words: 'titel mittel h2', run: mark('## ') },
    { name: 'Überschrift 3', words: 'titel klein h3', run: mark('### ') },
    { name: 'Liste', words: 'punkte aufzählung', run: mark('- ') },
    { name: 'Nummerierte Liste', words: 'zahlen aufzählung', run: mark('1. ') },
    { name: 'Aufgabe', words: 'todo haken erledigen', run: mark('- [ ] ') },
    { name: 'Zitat', words: 'zitieren', run: mark('> ') },
    { name: 'Hinweis', words: 'kasten callout info', run: put(() => '> [!note] ') },
    { name: 'Tabelle', words: 'spalten zeilen', run: put(() => TABLE) },
    { name: 'Code', words: 'programm block', run: (v) => {
      h.put(v, '```\n\n```');
      v.dispatch({ selection: { anchor: v.state.selection.main.head - 4 } });
    } },
    { name: 'Trennlinie', words: 'strich linie', run: put(() => '---\n') },
    { name: 'Datum von heute', words: 'tag kalender', run: put(() => formatDate(new Date(), notes?.templateDate ?? 'YYYY-MM-DD', LANG)) },
    { name: 'Uhrzeit', words: 'zeit jetzt', run: put(() => formatDate(new Date(), notes?.templateTime ?? 'HH:mm', LANG)) },
    { name: 'Notiz verknüpfen', words: 'link verweis', run: () => store.run(() => linkAsk(path)) },
    { name: 'Datei oder Bild', words: 'anhang foto pdf', run: () => attachFiles(path) },
    { name: 'Zeichnung', words: 'malen skizze stift', run: () => drawInto(path) },
    { name: 'Vorlage', words: 'muster', run: () => useTemplate(path) },
    ...(store.has('footnotes') ? [{ name: 'Fußnote', words: 'anmerkung quelle', run: footnote }] : []),
    { name: 'Sprachnotiz', words: 'diktieren aufnehmen mikrofon', run: () => store.run(speak) },
    ...(store.has('parts') ? [{ name: 'Abschnitt auslagern', words: 'eigene notiz teilen', run: () => splitAsk(path) }] : []),
  ];
}

const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Not where the sign means itself: in code, addresses and the properties at the top. */
function inText(cx: CompletionContext): boolean {
  for (let n: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(cx.state).resolveInner(cx.pos, -1); n; n = n.parent) if (/Code|URL|Comment|^Link$|^Image$/.test(n.name)) return false;
  if (cx.state.doc.line(1).text !== '---') return true;
  const line = cx.state.doc.lineAt(cx.pos).number;
  for (let i = 2; i < line; i++) if (cx.state.doc.line(i).text === '---') return true;
  return false;
}

/** The menu that „/“ opens at the beginning of a word. */
export function slash(cx: CompletionContext, path: string, hands: Hands): CompletionResult | null {
  const m = store.has('slash') ? cx.matchBefore(/(?:^|\s)\/[\p{L}\p{N}]*$/u) : null;
  if (!m || !inText(cx)) return null;
  const from = m.from + m.text.indexOf('/');
  const q = fold(m.text.slice(m.text.indexOf('/') + 1));
  const rank = (o: Offer): number => (fold(o.name).startsWith(q) ? 2 : `${fold(o.name)} ${fold(o.words)}`.split(' ').some((w) => w.startsWith(q)) ? 1 : 0);
  const options = offers(path, hands)
    .map((o) => ({ o, r: rank(o) }))
    .filter((x) => x.r > 0)
    .map(({ o, r }, i): Completion => ({
      label: o.name,
      boost: (r - 1) * 30 - i,
      apply: (v, _c, a, b) => {
        v.dispatch({ changes: { from: a, to: b }, userEvent: 'input' });
        o.run(v);
      },
    }));
  return options.length > 0 ? { from, options, filter: false } : null;
}
