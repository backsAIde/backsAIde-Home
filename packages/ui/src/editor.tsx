import { autocompletion, completionKeymap, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { indentUnit } from '@codemirror/language';
import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { EditorSelection, EditorState, Text, type Extension } from '@codemirror/state';
import { drawSelection, dropCursor, EditorView, keymap, placeholder } from '@codemirror/view';
import { extractMeta, titleOf, parseFrontMatter, resolveSubpath, itemEnd, listItem, moveItem, remarkLine } from '@backsaide/core';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { actions } from './actions.js';
import { call } from './bridge.js';
import { change } from './diff.js';
import { ownLine } from './format.js';
import { live } from './live.js';
import type { Session } from './session.js';
import { fold, side, sideAgain, sideKey } from './side.js';
import { footnote, slash } from './slash.js';
import { store } from './store.js';
import { extras } from './syntax.js';

const KEPT = 30;

/** Where the cursor stands. Kept apart from the store, because it changes with every key. */
export const cursor = {
  line: 1,
  col: 1,
  chosen: 0,
  tell: null as (() => void) | null,
};

let current: Session | null = null;

const PHRASES = EditorState.phrases.of({
  Find: 'Suchen',
  Replace: 'Ersetzen',
  next: 'Weiter',
  previous: 'Zurück',
  all: 'Alle markieren',
  'match case': 'Groß und klein',
  'by word': 'Ganze Wörter',
  regexp: 'Muster',
  replace: 'Ersetzen',
  'replace all': 'Alle ersetzen',
  close: 'Schließen',
  'current match': 'aktueller Treffer',
  'replaced $ matches': '$ Treffer ersetzt',
  'replaced match on line $': 'Treffer in Zeile $ ersetzt',
  'on line': 'in Zeile',
  'Selection deleted': 'Auswahl gelöscht',
  'Folded lines': 'Eingeklappt: Zeilen',
  'Unfolded lines': 'Ausgeklappt: Zeilen',
  to: 'bis',
  'folded code': 'eingeklappter Text',
  unfold: 'ausklappen',
});

// ---- files dropped or pasted into the note

const two = (n: number): string => String(n).padStart(2, '0');
function pastedName(f: File): string {
  const d = new Date();
  if (!/^image\.\w+$/i.test(f.name) && f.name) return f.name;
  return `Bild ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}.${f.name.split('.').pop() || 'png'}`;
}

/** Embeds of attached files as text. */
export async function embeds(paths: string[], note: string): Promise<string> {
  const links = await Promise.all(paths.map((p) => call('linkText', p, note)));
  return links.map((l) => `![[${l}]]`).join('\n');
}

/** A picture or file gets a line of its own; beside text it would sit in the middle of the sentence. */
function place(view: EditorView, from: number, to: number, text: string, userEvent: string): void {
  const { doc } = view.state;
  const insert = view.state.toText(text.startsWith('![[') ? ownLine(doc.sliceString(doc.lineAt(from).from, from), doc.sliceString(to, doc.lineAt(to).to), text) : text);
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent, scrollIntoView: true });
}

function take(view: EditorView, files: readonly File[], at: number): void {
  const s = current;
  if (!s) return;
  store.run(async () => {
    const paths: string[] = [];
    for (const f of files) paths.push(await call('attach', s.path, pastedName(f), new Uint8Array(await f.arrayBuffer())));
    const text = await embeds(paths, s.path);
    if (current !== s) return;
    const pos = Math.min(at, view.state.doc.length);
    place(view, pos, pos, text, 'input.paste');
  });
}

const files = EditorView.domEventHandlers({
  paste: (e, view) => {
    const list = [...(e.clipboardData?.files ?? [])];
    // Office programs put a picture of the text beside the text: then the text is meant.
    if (list.length === 0 || e.clipboardData?.getData('text/plain')) return false;
    take(view, list, view.state.selection.main.from);
    return true;
  },
  drop: (e, view) => {
    const list = [...(e.dataTransfer?.files ?? [])];
    if (list.length === 0) return false;
    e.preventDefault();
    take(view, list, view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.from);
    return true;
  },
});

// ---- suggestions while typing `[[` and `#`

async function suggest(cx: CompletionContext): Promise<CompletionResult | null> {
  const s = current;
  if (!s) return null;
  const link = cx.matchBefore(/\[\[[^\]\n|#]*$/);
  if (link) {
    const q = link.text.slice(2);
    const paths = q.trim() ? await call('names', q) : (store.listing?.notes.slice(0, 20).map((n) => n.path) ?? []);
    const options = paths.map((p, i): Completion => {
      const folder = p.slice(0, Math.max(0, p.lastIndexOf('/')));
      return {
        label: titleOf(p),
        ...(folder ? { detail: folder } : {}),
        boost: 50 - i,
        apply: (view, _c, from, to) =>
          store.run(async () => {
            const text = await call('linkText', p, s.path);
            const end = view.state.sliceDoc(to, to + 2) === ']]' ? to + 2 : to;
            view.dispatch({ changes: { from, to: end, insert: `${text}]]` }, selection: { anchor: from + text.length + 2 }, userEvent: 'input.complete' });
          }),
      };
    });
    return { from: link.from + 2, options, filter: false };
  }
  const menu = slash(cx, s.path, { prefix, put: (v, text) => put(v, text) });
  if (menu) return menu;
  const tag = cx.matchBefore(/(?:^|[\s(])#[\p{L}\p{N}_/-]*$/u);
  if (tag && (tag.text.trim().length > 1 || cx.explicit)) {
    const all = await call('tags');
    return { from: tag.from + tag.text.indexOf('#') + 1, options: all.slice(0, 500).map((x) => ({ label: x.tag, detail: String(x.count) })), validFor: /^[\p{L}\p{N}_/-]*$/u };
  }
  return null;
}

// ---- formatting

function wrap(view: EditorView, m: string): boolean {
  view.dispatch(
    view.state.changeByRange((r) => {
      const { state } = view;
      const n = m.length;
      if (state.sliceDoc(r.from - n, r.from) === m && state.sliceDoc(r.to, r.to + n) === m)
        return { changes: [{ from: r.from - n, to: r.from }, { from: r.to, to: r.to + n }], range: EditorSelection.range(r.from - n, r.to - n) };
      const word = r.empty ? state.wordAt(r.head) : r;
      const { from, to } = word ?? r;
      return { changes: [{ from, insert: m }, { from: to, insert: m }], range: r.empty ? EditorSelection.cursor(r.head + n) : EditorSelection.range(from + n, to + n) };
    }),
    { userEvent: 'input', scrollIntoView: true },
  );
  view.focus();
  return true;
}

const LEAD = /^(\s*)((?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?|#{1,6}\s+|>\s?)?/;

/** Puts a mark in front of the chosen lines, or takes it away when all of them have it. */
function prefix(view: EditorView, m: string): boolean {
  const { doc, selection } = view.state;
  const lines = new Set<number>();
  for (const r of selection.ranges) for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) lines.add(n);
  const all = [...lines].map((n) => {
    const l = doc.line(n);
    const x = LEAD.exec(l.text);
    const from = l.from + (x?.[1]?.length ?? 0);
    return { from, to: from + (x?.[2]?.length ?? 0), has: x?.[2] ?? '' };
  });
  const off = all.every((l) => l.has === m);
  view.dispatch({ changes: all.map((l) => ({ from: l.from, to: l.to, insert: off ? '' : m })), userEvent: 'input', scrollIntoView: true });
  view.focus();
  return true;
}

function put(view: EditorView, text: string): void {
  const { from, to } = view.state.selection.main;
  view.dispatch({ changes: { from, to, insert: view.state.toText(text) }, selection: { anchor: from + text.length }, userEvent: 'input', scrollIntoView: true });
  view.focus();
}

function tellCursor(state: EditorState): void {
  const { main } = state.selection;
  const l = state.doc.lineAt(main.head);
  Object.assign(cursor, { line: l.number, col: main.head - l.from + 1, chosen: main.to - main.from });
  cursor.tell?.();
}

const follow = EditorView.updateListener.of((u) => {
  if (u.docChanged) current?.type(u.state.doc.toString());
  if (u.docChanged || u.selectionSet) {
    tellCursor(u.state);
  }
});

const setup = (path: string): Extension => [
  history(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  EditorState.tabSize.of(4),
  indentUnit.of('\t'),
  EditorView.lineWrapping,
  EditorView.contentAttributes.of(() => ({ 'aria-label': 'Text der Notiz', spellcheck: store.home?.settings.notes.spellcheck ? 'true' : 'false', autocorrect: 'off', autocapitalize: 'off' })),
  PHRASES,
  placeholder('Schreib los …'),
  markdown({ base: markdownLanguage, extensions: extras, addKeymap: false, completeHTMLTags: false }),
  live(actions(path)),
  side(),
  search({ top: true }),
  autocompletion({ override: [suggest], icons: false }),
  files,
  keymap.of([
    { key: 'Mod-b', run: (v) => wrap(v, '**') },
    { key: 'Mod-i', run: (v) => wrap(v, '*') },
    { key: 'Mod-l', run: (v) => prefix(v, '- [ ] ') },
    ...completionKeymap,
    ...markdownKeymap,
    ...searchKeymap,
    ...historyKeymap,
    ...defaultKeymap,
    indentWithTab,
  ]),
  follow,
];

function stateFor(s: Session): { state: EditorState; top: number } {
  const old = store.kept.get(s.path);
  if (!old) {
    // The cursor starts below the properties, so they show as one quiet line.
    const fm = parseFrontMatter(s.text);
    const doc = Text.of(s.text.split('\n'));
    const anchor = fm.present && fm.lines < doc.lines ? doc.line(fm.lines + 1).from : 0;
    return { state: EditorState.create({ doc, selection: { anchor }, extensions: setup(s.path) }), top: 0 };
  }
  const c = change(old.state.doc.toString(), s.text);
  return { state: c ? old.state.update({ changes: c }).state : old.state, top: old.top };
}

export function Editor({ s, page }: { s: Session; page: { current: HTMLElement | null } }) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<EditorView | null>(null);
  const switches = sideKey();
  useLayoutEffect(() => void (shown.current && sideAgain(shown.current)), [switches]);
  useLayoutEffect(() => {
    if (!box.current) return;
    current = s;
    const vault = store.home?.vault?.path;
    const { state, top } = stateFor(s);
    const view = new EditorView({ state, parent: box.current });
    shown.current = view;
    sideAgain(view);
    s.show = (text) => {
      const c = change(view.state.doc.toString(), text);
      if (c) view.dispatch({ changes: c });
    };
    const goto = (sub: string): void => {
      const at = resolveSubpath(extractMeta(view.state.doc.toString()), sub);
      if (!at) return;
      const line = at.type === 'heading' ? at.heading.line : at.line;
      toLine(line);
    };
    const toLine = (line: number): void => {
      const pos = view.state.doc.line(Math.min(view.state.doc.lines, line + 1)).from;
      view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 24 }) });
    };
    store.editor = {
      insert: (text) => {
        const { from, to } = view.state.selection.main;
        place(view, from, to, text, 'input');
        view.focus();
      },
      wrap: (m) => void wrap(view, m),
      prefix: (m) => void prefix(view, m),
      goto,
      itemAt: (x, y) => {
        if (!view.contentDOM.contains(document.elementFromPoint(x, y))) return null;
        const pos = view.posAtCoords({ x, y });
        if (pos === null) return null;
        const at = view.state.doc.lineAt(pos).number - 1;
        const was = view.state.doc.line(at + 1).text;
        const item = listItem(was);
        if (!item) return null;
        const lines = (): string[] | null => {
          const all = view.state.doc.toString().split('\n');
          return current === s && all[at] === was ? all : null;
        };
        /** Lines `from` up to `to` give way to others. */
        const put = (all: string[], from: number, to: number, next: string[]): true => {
          const { doc } = view.state;
          const last = to >= all.length;
          const a = doc.line(from + 1).from;
          const b = last ? doc.length : doc.line(to + 1).from;
          // Taken away at the very end, the break before it goes as well.
          const start = next.length === 0 && last && a > 0 ? a - 1 : a;
          view.dispatch({ changes: { from: start, to: b, insert: view.state.toText(next.length === 0 ? '' : next.join('\n') + (last ? '' : '\n')) }, userEvent: 'input' });
          view.focus();
          return true;
        };
        return {
          item,
          line: (next) => {
            const all = lines();
            const n = all && next(was);
            return all !== null && typeof n === 'string' && put(all, at, at + 1, [n]);
          },
          below: (text) => {
            const all = lines();
            if (!all) return false;
            const end = itemEnd(all, at);
            return put(all, at, end, [...all.slice(at, end), remarkLine(was, text)]);
          },
          move: (up) => {
            const all = lines();
            const m = all && moveItem(all, at, up);
            return all !== null && m !== null && put(all, m.from, m.to, m.lines);
          },
          remove: () => {
            const all = lines();
            return all !== null && put(all, at, itemEnd(all, at), []);
          },
        };
      },
      jump: (h) => (toLine(h.line), view.focus()),
      find: () => void openSearchPanel(view),
      chosen: () => {
        const { from, to, head } = view.state.selection.main;
        return { from, to, line: view.state.doc.lineAt(head).number - 1 };
      },
      footnote: () => footnote(view),
      fold: (what) => fold(view, what),
      focus: () => view.focus(),
    };
    const handle = store.editor;
    tellCursor(view.state);
    if (page.current) page.current.scrollTop = top;
    if (store.sub) {
      goto(store.sub);
      store.sub = '';
    } else if (!store.naming) view.focus();
    const scroller = page.current;
    let last = top;
    const onScroll = (): void => {
      last = scroller?.scrollTop ?? 0;
    };
    scroller?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller?.removeEventListener('scroll', onScroll);
      if (!store.home?.locked && store.home?.vault?.path === vault) {
        store.kept.delete(s.path);
        store.kept.set(s.path, { state: view.state, top: last });
        const oldest = store.kept.keys().next();
        if (store.kept.size > KEPT && !oldest.done) store.kept.delete(oldest.value);
      }
      s.show = null;
      if (current === s) current = null;
      if (store.editor === handle) store.editor = null;
      shown.current = null;
      view.destroy();
    };
  }, [s]);
  return <div ref={box} class="ed" />;
}
