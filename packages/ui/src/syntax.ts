import { tags as t } from '@lezer/highlight';
import type { DelimiterType, MarkdownConfig } from '@lezer/markdown';

const MARK: DelimiterType = { resolve: 'Highlight', mark: 'HighlightMark' };
const TAG = /^#[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*/u;
const space = (c: number): boolean => c < 0 || c === 32 || c === 9 || c === 10 || c === 160;

/** What Obsidian adds to Markdown: `[[links]]`, `![[embeds]]`, `==marks==` and `#tags`. */
export const extras: MarkdownConfig = {
  defineNodes: ['WikiLink', 'Embed', { name: 'Tag', style: t.labelName }, 'Highlight', { name: 'HighlightMark', style: t.processingInstruction }],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        const embed = next === 33 && cx.char(pos + 1) === 91 && cx.char(pos + 2) === 91;
        if (!embed && !(next === 91 && cx.char(pos + 1) === 91)) return -1;
        const start = pos + (embed ? 3 : 2);
        const rest = cx.slice(start, cx.end);
        const end = rest.search(/\]\]|\n|\[\[/);
        if (end <= 0 || rest[end] !== ']') return -1;
        return cx.addElement(cx.elt(embed ? 'Embed' : 'WikiLink', pos, start + end + 2));
      },
    },
    {
      name: 'Tag',
      parse(cx, next, pos) {
        const before = pos === cx.offset ? -1 : cx.char(pos - 1);
        if (next !== 35 || !(space(before) || before === 40)) return -1;
        const m = TAG.exec(cx.slice(pos, Math.min(cx.end, pos + 200)));
        return m ? cx.addElement(cx.elt('Tag', pos, pos + m[0].length)) : -1;
      },
    },
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        if (next !== 61 || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1;
        const before = pos === cx.offset ? -1 : cx.char(pos - 1);
        return cx.addDelimiter(MARK, pos, pos + 2, !space(cx.char(pos + 2)), !space(before));
      },
      after: 'Emphasis',
    },
  ],
};
