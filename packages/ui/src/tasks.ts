import { parseNote, parseFrontMatter, tickTask, type Block } from '@backsaide/core';

const FENCE = /^(?:\s*>)*\s*(`{3,}|~{3,})/;
const TASK = /^((?:\s*>)*\s*(?:[-*+]|\d{1,9}[.)])\s+\[)(.)\](?:\s|$)/;

function shown(blocks: Block[], out: string[]): string[] {
  for (const b of blocks) {
    if (b.t === 'quote') shown(b.blocks, out);
    if (b.t === 'list')
      for (const it of b.items) {
        if (it.task !== null) out.push(it.task);
        shown(it.children, out);
      }
  }
  return out;
}

export interface TaskLine {
  line: number;
  /** Where in the line its mark stands. */
  at: number;
  mark: string;
  text: string;
}

/** The tasks of a note in the order of the reading view. Null when the text and the reading view do not agree about them. */
export function tasksOf(text: string): TaskLine[] | null {
  const fm = parseFrontMatter(text);
  const lines = text.split('\n');
  const found: TaskLine[] = [];
  let fence = '';
  for (let i = fm.present ? fm.lines : 0; i < lines.length; i++) {
    const l = lines[i] ?? '';
    const f = FENCE.exec(l)?.[1];
    if (fence) {
      if (f?.startsWith(fence)) fence = '';
      continue;
    }
    if (f) {
      fence = f;
      continue;
    }
    const m = TASK.exec(l);
    const at = m?.[1]?.length ?? 0;
    if (m) found.push({ line: i, at, mark: m[2] ?? ' ', text: l.slice(at + 2).trim() });
  }
  const seen = shown(parseNote(text).blocks, []);
  return seen.length !== found.length || seen.some((s, i) => s !== found[i]?.mark) ? null : found;
}

/** Ticks or unticks the task that stands at this place in the reading view. Null: nothing is changed, rather than the wrong line. */
export function tick(text: string, index: number): string | null {
  const t = tasksOf(text)?.[index];
  if (!t) return null;
  const lines = text.split('\n');
  const l = lines[t.line] ?? '';
  // One with dates gets its day, and one that comes again its next one.
  const dated = tickTask(text, t.line, l.replace(/\r$/, ''), t.mark === ' ');
  if (dated) return dated.text;
  lines[t.line] = l.slice(0, t.at) + (t.mark === ' ' ? 'x' : ' ') + l.slice(t.at + 1);
  return lines.join('\n');
}
