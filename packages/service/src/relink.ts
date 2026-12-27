import { dirOf, parseFrontMatter, type LinkRef, type NoteMeta } from '@backsaide/core';

/** Relative path from a folder to a file, both inside the vault. */
export function relativePath(fromDir: string, to: string): string {
  const a = fromDir ? fromDir.split('/') : [];
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

const encode = (p: string): string => encodeURI(p).replace(/[()#?]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const decode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * Corrects the links of one note after files moved. `wanted`: link target as written to the file it must keep leading
 * to. Only links that would now lead elsewhere are changed; everything else stays byte for byte.
 */
export function relink(content: string, meta: NoteMeta, source: string, wanted: Map<string, string>, resolve: (target: string, source: string) => string | null, linkText: (path: string, source: string) => string): string {
  const refs = [...meta.links, ...meta.embeds].filter((r) => {
    const want = wanted.get(r.target);
    return want !== undefined && resolve(r.target, source) !== want;
  });
  if (refs.length === 0) return content;
  const lines = content.split('\n');
  const fm = parseFrontMatter(content);
  const edit = (n: number, r: LinkRef, want: string): void => {
    const line = lines[n];
    if (line === undefined) return;
    if (r.kind === 'markdown') {
      const rel = relativePath(dirOf(source), want);
      const target = resolve(rel, source) === want ? rel : `./${rel}`;
      lines[n] = line.replace(/(\]\()(<[^>\n]*>|[^)\s]+)/g, (all, open: string, dest: string) => {
        const angled = dest.startsWith('<');
        const inner = angled ? dest.slice(1, -1) : dest;
        const hash = inner.indexOf('#');
        if (decode(hash >= 0 ? inner.slice(0, hash) : inner).trim() !== r.target) return all;
        const sub = hash >= 0 ? inner.slice(hash) : '';
        return `${open}${angled ? `<${target}${sub}>` : encode(target) + sub}`;
      });
      return;
    }
    const at = r.raw.indexOf(r.target);
    if (at < 0) return;
    const raw = r.raw.slice(0, at) + linkText(want, source) + r.raw.slice(at + r.target.length);
    lines[n] = line.split(`[[${r.raw}]]`).join(`[[${raw}]]`);
  };
  for (const r of refs) {
    const want = wanted.get(r.target) as string;
    if (r.kind === 'property') for (let i = 0; i < fm.lines; i++) edit(i, r, want);
    else edit(r.line, r, want);
  }
  return lines.join('\n');
}
