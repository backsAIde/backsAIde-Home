/** The one stretch in which two texts differ, so that cursor and undo steps survive a change from outside. */
export function change(old: string, next: string): { from: number; to: number; insert: string } | null {
  if (old === next) return null;
  const max = Math.min(old.length, next.length);
  let a = 0;
  while (a < max && old.charCodeAt(a) === next.charCodeAt(a)) a++;
  let b = 0;
  while (b < max - a && old.charCodeAt(old.length - 1 - b) === next.charCodeAt(next.length - 1 - b)) b++;
  return { from: a, to: old.length - b, insert: next.slice(a, next.length - b) };
}

export type DiffLine = { t: 'same' | 'add' | 'del'; text: string } | { t: 'gap'; n: number };

/** Longest table for comparing line by line. Above it, everything between the equal ends counts as replaced. */
const MAX_CELLS = 4_000_000;
const AROUND = 2;

/** What changes between two texts, line by line, with a little of what stands around it. */
export function lineDiff(old: string, next: string): DiffLine[] {
  const a = old === '' ? [] : old.split('\n');
  const b = next === '' ? [] : next.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  const out: { t: 'same' | 'add' | 'del'; text: string }[] = a.slice(0, start).map((text) => ({ t: 'same', text }));
  if (x.length * y.length > MAX_CELLS) out.push(...x.map((text) => ({ t: 'del' as const, text })), ...y.map((text) => ({ t: 'add' as const, text })));
  else {
    const w = y.length + 1;
    const best = new Uint32Array((x.length + 1) * w);
    const at = (i: number, j: number): number => best[i * w + j] ?? 0;
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) best[i * w + j] = x[i] === y[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    let [i, j] = [0, 0];
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        out.push({ t: 'same', text: x[i++] ?? '' });
        j++;
      }
      else if (i < x.length && (j >= y.length || at(i + 1, j) >= at(i, j + 1))) out.push({ t: 'del', text: x[i++] ?? '' });
      else out.push({ t: 'add', text: y[j++] ?? '' });
    }
  }
  out.push(...a.slice(a.length - end).map((text) => ({ t: 'same' as const, text })));
  const near = out.map((_, k) => out.slice(Math.max(0, k - AROUND), k + AROUND + 1).some((l) => l.t !== 'same'));
  const shown: DiffLine[] = [];
  out.forEach((l, k) => {
    const last = shown[shown.length - 1];
    if (near[k]) shown.push(l);
    else if (last?.t === 'gap') last.n++;
    else shown.push({ t: 'gap', n: 1 });
  });
  return shown.some((l) => l.t !== 'gap') ? shown : [];
}
