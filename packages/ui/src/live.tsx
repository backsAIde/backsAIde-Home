import { parseNote, splitLink, wikiLabel } from '@backsaide/core';
import { syntaxTree } from '@codemirror/language';
import { StateEffect, StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { render, type ComponentChild } from 'preact';
import { calloutName, decode, Embed, embedTarget, isWeb, Table, type ReadActions } from './read.js';
import { Icon } from './icons.js';

/**
 * The note looks finished while it is written: marks are hidden until the cursor comes near them. The text itself is
 * never changed by this, only the way it is shown.
 */

const HIDE = Decoration.replace({});
const line = (cls: string, style?: string): Decoration => Decoration.line({ attributes: { class: cls, ...(style ? { style } : {}) } });
const mark = (cls: string, attributes?: Record<string, string>): Decoration => Decoration.mark({ class: cls, ...(attributes ? { attributes } : {}) });

class Dom extends WidgetType {
  constructor(
    private readonly key: string,
    private readonly make: () => ComponentChild,
    private readonly tag: 'span' | 'div' = 'span',
    private readonly cls = '',
  ) {
    super();
  }
  override eq(o: Dom): boolean {
    return o.key === this.key;
  }
  override toDOM(): HTMLElement {
    const el = document.createElement(this.tag);
    if (this.cls) el.className = this.cls;
    render(this.make(), el);
    return el;
  }
  override destroy(el: HTMLElement): void {
    render(null, el);
  }
  override ignoreEvent(e: Event): boolean {
    return e.type !== 'mousedown';
  }
}

const setFocus = StateEffect.define<boolean>();
const focused = StateField.define<boolean>({
  create: () => false,
  update: (v, tr) => tr.effects.reduce((a, e) => (e.is(setFocus) ? e.value : a), v),
  provide: () => EditorView.focusChangeEffect.of((_s, on) => setFocus.of(on)),
});

const touched = (s: EditorState, from: number, to: number): boolean => s.field(focused) && s.selection.ranges.some((r) => r.from <= to && r.to >= from);

// ---- whole blocks: the properties at the top, and tables

const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const MAX_SCAN = 1_000_000;

interface Found {
  kind: 'props' | 'table';
  from: number;
  to: number;
  text: string;
}

function findBlocks(s: EditorState): Found[] {
  const out: Found[] = [];
  const { doc } = s;
  if (doc.length > MAX_SCAN) return out;
  let n = 1;
  if (doc.line(1).text === '---')
    for (let i = 2; i <= Math.min(doc.lines, 400); i++)
      if (/^(---|\.\.\.)\s*$/.test(doc.line(i).text)) {
        out.push({ kind: 'props', from: 0, to: doc.line(i).to, text: String(i - 2) });
        n = i + 1;
        break;
      }
  let fence = '';
  let prev = '';
  let start = 0;
  const lines = n <= doc.lines ? doc.iterLines(n) : [];
  let pos = n <= doc.lines ? doc.line(n).from : 0;
  let table: Found | null = null;
  for (const text of lines) {
    const from = pos;
    pos += text.length + 1;
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(text)?.[1];
    if (fence) {
      if (f?.startsWith(fence) && text.trim() === f) fence = '';
      continue;
    }
    if (table) {
      if (text.includes('|') && text.trim()) {
        table.to = from + text.length;
        continue;
      }
      out.push(table);
      table = null;
    }
    if (f) fence = f;
    else if (text.includes('-') && prev.includes('|') && text.includes('|') && SEPARATOR.test(text)) table = { kind: 'table', from: start, to: from + text.length, text: '' };
    prev = fence ? '' : text;
    start = from;
  }
  if (table) out.push(table);
  for (const b of out) if (b.kind === 'table') b.text = doc.sliceString(b.from, b.to);
  return out;
}

const blocksOf = (on: ReadActions): StateField<{ found: Found[]; deco: DecorationSet }> => {
  const show = (s: EditorState, found: Found[]): DecorationSet =>
    Decoration.set(
      found.flatMap((b) => {
        if (touched(s, b.from, b.to)) return [];
        if (b.kind === 'props')
          return Decoration.replace({ block: true, widget: new Dom(`p${b.text}`, () => <span class="props"><Icon n="sliders" small />Eigenschaften bearbeiten</span>, 'div') }).range(b.from, b.to);
        const t = parseNote(`\n${b.text}`).blocks[0];
        if (t?.t !== 'table') return [];
        return Decoration.replace({ block: true, widget: new Dom(`t${b.text}`, () => <Table head={t.head} rows={t.rows} on={on} />, 'div', 'cm-table') }).range(b.from, b.to);
      }),
    );
  return StateField.define({
    create: (s) => {
      const found = findBlocks(s);
      return { found, deco: show(s, found) };
    },
    update: (v, tr) => {
      if (!tr.docChanged && !tr.selection && !tr.effects.some((e) => e.is(setFocus))) return v;
      const found = tr.docChanged ? findBlocks(tr.state) : v.found;
      return { found, deco: show(tr.state, found) };
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
  });
};

// ---- everything inside lines

function build(view: EditorView, on: ReadActions, blocks: ReturnType<typeof blocksOf>): DecorationSet {
  const s = view.state;
  const { doc } = s;
  const out: Range<Decoration>[] = [];
  const near = (from: number, to: number): boolean => touched(s, from, to);
  const hide = (from: number, to: number): void => {
    if (to > from) out.push(HIDE.range(from, to));
  };
  const eachLine = (from: number, to: number, fn: (from: number, text: string, first: boolean) => void): void => {
    for (let l = doc.lineAt(from), first = true; ; l = doc.line(l.number + 1), first = false) {
      fn(l.from, l.text, first);
      if (l.to >= to || l.number === doc.lines) break;
    }
  };
  const found = s.field(blocks).found;
  const inBlock = (from: number, to: number): boolean => found.some((b) => from >= b.from && to <= b.to);
  /** Hides both ends of a pair such as `**` and styles what is between them. */
  const pair = (n: SyntaxNode, cls: string, markName: string): void => {
    out.push(mark(cls).range(n.from, n.to));
    if (near(n.from, n.to)) return;
    for (const m of n.getChildren(markName)) hide(m.from, m.to);
  };
  const embed = (from: number, to: number, target: string, alt: string): void => {
    const w = new Dom(`e${target}|${alt}|${on.source}`, () => <Embed target={target} alt={alt} on={on} />, 'span', 'cm-emb');
    out.push(near(from, to) ? Decoration.widget({ widget: w, side: 1 }).range(to) : Decoration.replace({ widget: w }).range(from, to));
  };

  for (const { from, to } of view.visibleRanges)
    syntaxTree(s).iterate({
      from,
      to,
      enter: (ref) => {
        if (ref.name === 'Document') return;
        if (inBlock(ref.from, ref.to)) return false;
        const n = ref.node;
        const h = /^(?:ATX|Setext)Heading(\d)$/.exec(n.name);
        if (h) {
          const l = doc.lineAt(n.from);
          out.push(line(`cm-h cm-h${h[1]}`).range(l.from));
          const m = n.getChild('HeaderMark');
          if (m && n.name.startsWith('ATX') && !near(l.from, l.to)) hide(m.from, Math.min(l.to, m.to + 1));
          return;
        }
        switch (n.name) {
          case 'StrongEmphasis':
            return pair(n, 'cm-b', 'EmphasisMark');
          case 'Emphasis':
            return pair(n, 'cm-i', 'EmphasisMark');
          case 'Strikethrough':
            return pair(n, 'cm-s', 'StrikethroughMark');
          case 'Highlight':
            return pair(n, 'cm-m', 'HighlightMark');
          case 'InlineCode':
            return pair(n, 'cm-c', 'CodeMark');
          case 'Link': {
            const url = n.getChild('URL');
            const marks = n.getChildren('LinkMark');
            const [a, b] = marks;
            if (!url || !a || !b) return;
            const href = doc.sliceString(url.from, url.to).replace(/^<|>$/g, '');
            const open = near(n.from, n.to);
            out.push(mark('cm-wl', open ? undefined : isWeb(href) ? { 'data-web': href, title: href } : { 'data-to': decode(href) }).range(a.to, b.from));
            if (!open) {
              hide(a.from, a.to);
              hide(b.from, n.to);
            }
            return;
          }
          case 'Autolink':
          case 'URL': {
            if (n.name === 'URL' && ['Link', 'Image', 'Autolink', 'LinkReference'].includes(n.parent?.name ?? '')) return;
            const href = doc.sliceString(n.from, n.to).replace(/^<|>$/g, '');
            const full = isWeb(href) ? href : href.includes('@') ? `mailto:${href}` : `https://${href}`;
            out.push(mark('cm-wl', near(n.from, n.to) ? undefined : { 'data-web': full }).range(n.from, n.to));
            return false;
          }
          case 'WikiLink': {
            const raw = doc.sliceString(n.from + 2, n.to - 2);
            const l = splitLink(raw);
            if (near(n.from, n.to)) return void out.push(mark('cm-wl').range(n.from, n.to));
            out.push(mark('cm-wl', { 'data-to': l.target, 'data-sub': l.subpath }).range(n.from, n.to));
            const bar = raw.indexOf('|');
            if (l.display) hide(n.from, n.from + 2 + bar + 1);
            else if (l.subpath && !raw.includes('|')) out.push(Decoration.replace({ widget: new Dom(`w${raw}`, () => wikiLabel(l)) }).range(n.from, n.to - 2));
            else hide(n.from, n.from + 2);
            hide(n.to - 2, n.to);
            return;
          }
          case 'Embed': {
            const l = splitLink(doc.sliceString(n.from + 3, n.to - 2));
            return embed(n.from, n.to, embedTarget(l.target, l.subpath), l.display ?? '');
          }
          case 'Image': {
            const url = n.getChild('URL');
            if (!url) return;
            const [a, b] = n.getChildren('LinkMark');
            const src = doc.sliceString(url.from, url.to).replace(/^<|>$/g, '');
            embed(n.from, n.to, isWeb(src) ? src : decode(src), a && b ? doc.sliceString(a.to, b.from) : '');
            return false;
          }
          case 'Tag':
            return void out.push(mark('cm-tag', near(n.from, n.to) ? undefined : { 'data-tag': doc.sliceString(n.from + 1, n.to) }).range(n.from, n.to));
          case 'ListItem': {
            let depth = 0;
            for (let p = n.parent; p; p = p.parent) if (p.name === 'BulletList' || p.name === 'OrderedList') depth++;
            const l = doc.lineAt(n.from);
            out.push(line('cm-li', `--d:${depth}`).range(l.from));
            const lead = doc.sliceString(l.from, n.from);
            if (lead && !lead.trim() && !near(l.from, n.from - 1)) hide(l.from, n.from);
            const m = n.getChild('ListMark');
            if (!m) return;
            const end = Math.min(l.to, m.to + 1);
            const task = n.getChild('Task');
            if (near(m.from, m.to)) out.push(mark('cm-lm raw').range(m.from, end));
            else if (task) hide(m.from, end);
            else if (n.parent?.name === 'BulletList') out.push(Decoration.replace({ widget: new Dom('b', () => '•', 'span', 'cm-lm') }).range(m.from, end));
            else out.push(mark('cm-lm num').range(m.from, end));
            return;
          }
          case 'Task': {
            const m = n.getChild('TaskMarker');
            if (!m) return;
            const done = doc.sliceString(m.from + 1, m.to - 1) !== ' ';
            if (done && n.to > m.to) out.push(mark('cm-done').range(m.to, n.to));
            if (s.field(focused) && s.selection.main.empty && s.selection.main.head > m.from && s.selection.main.head < m.to) return;
            const at = m.from;
            out.push(Decoration.replace({ widget: new Dom(`c${done}`, () => <button type="button" role="checkbox" aria-checked={done} aria-label="Erledigt" tabIndex={-1} class={done ? 'cb on' : 'cb'}>{done && <Icon n="check" />}</button>, 'span', 'cm-lm cm-task') }).range(at, Math.min(doc.lineAt(at).to, m.to + 1)));
            return;
          }
          case 'Blockquote': {
            const first = /^\s*>\s*\[!([\w-]+)\][+-]?\s*/.exec(doc.lineAt(n.from).text);
            const kind = first?.[1] ?? '';
            eachLine(n.from, n.to, (at, text, top) => {
              const touches = near(at, at + text.length);
              out.push(line(kind ? `cm-co k-${kind.toLowerCase()}${top ? ' cm-coh' : ''}` : 'cm-q').range(at));
              if (touches) return;
              if (kind && top && first) {
                const rest = text.length > first[0].length;
                if (rest) hide(at, at + first[0].length);
                else out.push(Decoration.replace({ widget: new Dom(`k${kind}`, () => calloutName(kind)) }).range(at, at + text.length));
              } else hide(at, at + (/^\s*> ?/.exec(text)?.[0].length ?? 0));
            });
            return;
          }
          case 'FencedCode':
          case 'CodeBlock':
            eachLine(n.from, n.to, (at, _t, top) => out.push(line(top ? 'cm-code first' : 'cm-code').range(at)));
            for (const c of [...n.getChildren('CodeMark'), ...n.getChildren('CodeInfo')]) out.push(mark('cm-faint').range(c.from, c.to));
            return false;
          case 'HorizontalRule':
            if (!near(n.from, n.to)) out.push(Decoration.replace({ widget: new Dom('hr', () => null, 'span', 'cm-hr') }).range(n.from, n.to));
            return;
        }
      },
    });
  return Decoration.set(out, true);
}

/** Clicks on what is shown finished: links, tags, ticks. */
const clicks = (on: ReadActions): Extension =>
  EditorView.domEventHandlers({
    mousedown: (e, view) => {
      if (e.button !== 0 || e.shiftKey || !(e.target instanceof Element)) return false;
      const box = e.target.closest('.cm-task');
      if (box) {
        const at = view.posAtDOM(box);
        const m = /^\[(.)\]/.exec(view.state.doc.sliceString(at, at + 3));
        if (m) view.dispatch({ changes: { from: at + 1, to: at + 2, insert: m[1] === ' ' ? 'x' : ' ' }, userEvent: 'input.tick' });
        e.preventDefault();
        return true;
      }
      if (e.target.closest('.cm-emb')) {
        e.preventDefault();
        return true;
      }
      const el = e.target.closest<HTMLElement>('[data-web],[data-to],[data-tag]');
      if (el) {
        e.preventDefault();
        const { web, to, sub, tag } = el.dataset;
        if (web) on.web(web);
        else if (tag) on.tag?.(tag);
        else on.link(to ?? '', sub ?? '');
        return true;
      }
      const table = e.target.closest('.cm-table, .props');
      if (table) {
        if (e.target.closest('a,button')) return true;
        e.preventDefault();
        const at = view.posAtDOM(table);
        view.focus();
        view.dispatch({ selection: { anchor: Math.min(view.state.doc.length, table.matches('.props') ? at + 4 : at) } });
        return true;
      }
      return false;
    },
  });

export function live(on: ReadActions): Extension {
  const blocks = blocksOf(on);
  const inline = ViewPlugin.fromClass(
    class {
      deco: DecorationSet;
      constructor(view: EditorView) {
        this.deco = build(view, on, blocks);
      }
      update(u: ViewUpdate): void {
        if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state) || u.startState.field(focused) !== u.state.field(focused)) this.deco = build(u.view, on, blocks);
      }
    },
    { decorations: (v) => v.deco },
  );
  return [focused, blocks, inline, clicks(on)];
}
