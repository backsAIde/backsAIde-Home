import { codeFolding, ensureSyntaxTree, foldable, foldedRanges, foldEffect, foldState, unfoldEffect } from '@codemirror/language';
import { Compartment, type EditorState, type Extension, type Line } from '@codemirror/state';
import { EditorView, gutter, GutterMarker, gutters, type BlockInfo } from '@codemirror/view';
import { store } from './store.js';

/** What stands beside the text while writing: the numbers of the lines, and arrows that fold headings and lists. */

const HEAD = /^ {0,3}(#{1,6})(?:\s|$)/;
const FOLDS = /^(?: {0,3}#{1,6}\s|\s*(?:[-*+]|\d+[.)])\s)/;
/** Longest wait for the structure of a long note before something is folded. */
const PARSE_MS = 200;

type Span = { from: number; to: number };

function foldAt(s: EditorState, line: Line): Span | null {
  if (!FOLDS.test(line.text)) return null;
  const r = foldable(s, line.from, line.to);
  return r && r.to > line.to ? r : null;
}
function foldedAt(s: EditorState, line: Line): Span | null {
  let hit: Span | null = null;
  foldedRanges(s).between(line.from, line.to, (from, to) => {
    if (from >= line.from && from <= line.to) hit = { from, to };
  });
  return hit;
}

class Beside extends GutterMarker {
  constructor(
    private readonly no: string,
    private readonly fold: '' | 'auf' | 'zu',
    private readonly level: number,
  ) {
    super();
    this.elementClass = level > 0 ? `gh gh${level}${no === '1' ? ' first' : ''}` : '';
  }
  override eq(o: Beside): boolean {
    return o.no === this.no && o.fold === this.fold && o.level === this.level;
  }
  override toDOM(): HTMLElement {
    const el = document.createElement('span');
    if (this.no) el.append(Object.assign(document.createElement('span'), { textContent: this.no }));
    if (this.fold) el.append(Object.assign(document.createElement('i'), { className: `fa ${this.fold}`, title: this.fold === 'auf' ? 'Einklappen' : 'Ausklappen' }));
    return el;
  }
}

/** Folds the line, or unfolds it. False when nothing belongs to it. */
function toggle(view: EditorView, line: Line): boolean {
  const open = foldedAt(view.state, line);
  if (open) {
    view.dispatch({ effects: unfoldEffect.of(open) });
    return true;
  }
  ensureSyntaxTree(view.state, view.state.doc.length, PARSE_MS);
  const r = foldAt(view.state, line);
  if (!r) return false;
  view.dispatch({ effects: foldEffect.of(r), ...(view.state.selection.main.head > r.from && view.state.selection.main.head <= r.to ? { selection: { anchor: r.from } } : {}) });
  return true;
}

/** `hier`: the section or entry the cursor is in. */
export function fold(view: EditorView, what: 'hier' | 'zu' | 'auf'): boolean {
  const s = view.state;
  if (s.field(foldState, false) === undefined) return false;
  if (what === 'hier') {
    for (let n = s.doc.lineAt(s.selection.main.head).number; n > 0; n--) {
      const l = s.doc.line(n);
      const r = foldedAt(s, l) ?? foldAt(s, l);
      if (r && r.to >= s.selection.main.head) return toggle(view, l);
    }
    return false;
  }
  if (what === 'auf') {
    const all: Span[] = [];
    foldedRanges(s).between(0, s.doc.length, (from, to) => void all.push({ from, to }));
    view.dispatch({ effects: all.map((r) => unfoldEffect.of(r)) });
    return true;
  }
  ensureSyntaxTree(s, s.doc.length, PARSE_MS);
  const all: Span[] = [];
  for (let n = 1; n <= s.doc.lines; n++) {
    const l = s.doc.line(n);
    const r = foldAt(s, l);
    if (!r) continue;
    all.push(r);
    // What lies inside is hidden with it.
    n = s.doc.lineAt(r.to).number;
  }
  view.dispatch({ effects: all.map((r) => foldEffect.of(r)), selection: { anchor: 0 } });
  return true;
}

const beside = (numbers: boolean, folds: boolean): Extension =>
  gutter({
    class: 'cm-side',
    lineMarker: (view, b: BlockInfo) => {
      const line = view.state.doc.lineAt(b.from);
      const can = !folds ? '' : foldedAt(view.state, line) ? 'zu' : foldAt(view.state, line) ? 'auf' : '';
      return numbers || can ? new Beside(numbers ? String(line.number) : '', can, HEAD.exec(line.text)?.[1]?.length ?? 0) : null;
    },
    // The structure of the note is found bit by bit, so an arrow may come later than its line.
    lineMarkerChange: () => folds,
    initialSpacer: (view) => new Beside(numbers ? '9'.repeat(String(view.state.doc.lines).length) : '', '', 0),
    updateSpacer: (_m, u) => new Beside(numbers ? '9'.repeat(String(u.state.doc.lines).length) : '', '', 0),
    domEventHandlers: {
      mousedown: (view, b, e) => {
        if (!(e.target instanceof Element && e.target.closest('.fa'))) return false;
        e.preventDefault();
        return toggle(view, view.state.doc.lineAt(b.from));
      },
    },
  });

const place = new Compartment();
const chosen = (): Extension => {
  const [numbers, folds] = [store.has('lineNumbers'), store.has('fold')];
  return [folds ? codeFolding({ placeholderText: '…' }) : [], numbers || folds ? [gutters({ fixed: false }), beside(numbers, folds)] : []];
};
export const side = (): Extension => place.of(chosen());
/** The switches may have been turned since the note was open. */
export const sideAgain = (view: EditorView): void => view.dispatch({ effects: place.reconfigure(chosen()) });
export const sideKey = (): string => `${store.has('lineNumbers')}${store.has('fold')}`;
