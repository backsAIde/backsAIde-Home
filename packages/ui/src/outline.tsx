import { extractMeta, inlineText, parseNote, stripHeading } from '@backsaide/core';
import { useMemo } from 'preact/hooks';
import { Icon } from './icons.js';
import { Pop } from './parts.js';
import { store } from './store.js';

export interface Mark {
  level: number;
  text: string;
  line: number;
  /** How many headings with the same words stand before it. */
  nth: number;
}

/** A heading as it reads, without the signs of Markdown. */
const words = (text: string): string => {
  const b = parseNote(`# ${text}`).blocks[0];
  return b?.t === 'heading' ? inlineText(b.c) : text;
};

export function headings(text: string): Mark[] {
  const seen = new Map<string, number>();
  return extractMeta(text)
    .headings.filter((h) => h.text !== '')
    .map((h) => {
      const shown = words(h.text);
      const key = stripHeading(shown);
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      return { level: h.level, text: shown, line: h.line, nth };
    });
}

/** The headings of the open note; a click leads there. */
export function Outline({ close }: { close: () => void }) {
  const s = store.note;
  const list = useMemo(() => headings(s?.text ?? ''), [s, s?.text]);
  if (!s) return null;
  const top = Math.min(...list.map((h) => h.level));
  const go = (h: Mark): void => {
    close();
    // The list gives the keyboard back first.
    setTimeout(() => store.editor?.jump(h), 0);
  };
  return (
    <Pop cls="dlg small" label="Gliederung" close={close}>
      <div class="dh3"><h3>Gliederung</h3><button type="button" class="btn ic" aria-label="Schließen" onClick={close}><Icon n="x" /></button></div>
      <div class="db">
        {list.length === 0 && <p class="muted">Diese Notiz hat noch keine Überschriften. Eine Zeile mit „## “ davor ist eine.</p>}
        <div class="chl tall">
          {list.map((h, i) => <button type="button" {...(i === 0 ? { 'data-first': true } : {})} style={{ paddingLeft: `${9 + (h.level - top) * 18}px` }} onClick={() => go(h)}><span>{h.text}</span></button>)}
        </div>
      </div>
    </Pop>
  );
}
