/** Where the notes of the graph lie. Notes push each other away, links pull together, everything leans to the middle. */
export interface Layout {
  x: Float32Array;
  y: Float32Array;
  /** One round; the answer is how much still moves (1 at the start, 0 at rest). */
  step: () => number;
}

const NEAR = 90;
const LINK = 46;

export function layout(count: number, edges: readonly (readonly [number, number])[]): Layout {
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const vx = new Float32Array(count);
  const vy = new Float32Array(count);
  const degree = new Float32Array(count);
  for (const [a, b] of edges) {
    degree[a] = (degree[a] ?? 0) + 1;
    degree[b] = (degree[b] ?? 0) + 1;
  }
  // A sunflower spreads them evenly, the same way every time.
  for (let i = 0; i < count; i++) {
    const r = 13 * Math.sqrt(i + 0.5);
    x[i] = r * Math.cos(i * 2.39996);
    y[i] = r * Math.sin(i * 2.39996);
  }
  const at = (a: Float32Array, i: number): number => a[i] ?? 0;
  const push = (a: Float32Array, i: number, d: number): void => {
    a[i] = at(a, i) + d;
  };
  let heat = 1;

  const apart = (i: number, j: number): void => {
    const dx = at(x, i) - at(x, j) || 0.01 * (i - j);
    const dy = at(y, i) - at(y, j) || 0.01;
    const d2 = dx * dx + dy * dy;
    if (d2 > NEAR * NEAR) return;
    const f = (heat * 420) / (d2 + 60) / Math.sqrt(d2);
    push(vx, i, dx * f);
    push(vy, i, dy * f);
    push(vx, j, -dx * f);
    push(vy, j, -dy * f);
  };

  const step = (): number => {
    if (heat < 0.01) return 0;
    // Only neighbours in a grid are compared, so thousands of notes stay quick.
    const grid = new Map<number, number[]>();
    const key = (cx: number, cy: number): number => (cx + 32768) * 65536 + cy + 32768;
    for (let i = 0; i < count; i++) {
      const k = key(Math.floor(at(x, i) / NEAR), Math.floor(at(y, i) / NEAR));
      const cell = grid.get(k);
      if (cell) cell.push(i);
      else grid.set(k, [i]);
    }
    for (const [k, cell] of grid) {
      const cx = Math.floor(k / 65536) - 32768;
      const cy = (k % 65536) - 32768;
      for (let a = 0; a < cell.length; a++) for (let b = a + 1; b < cell.length; b++) apart(cell[a] ?? 0, cell[b] ?? 0);
      for (const [ox, oy] of [[1, 0], [-1, 1], [0, 1], [1, 1]] as const) {
        const other = grid.get(key(cx + ox, cy + oy));
        if (other) for (const i of cell) for (const j of other) apart(i, j);
      }
    }
    for (const [a, b] of edges) {
      if (a === b) continue;
      const dx = at(x, b) - at(x, a);
      const dy = at(y, b) - at(y, a);
      const d = Math.hypot(dx, dy) || 1;
      const f = ((d - LINK) / d) * 0.35 * heat;
      const share = at(degree, a) / (at(degree, a) + at(degree, b));
      push(vx, a, dx * f * (1 - share));
      push(vy, a, dy * f * (1 - share));
      push(vx, b, -dx * f * share);
      push(vy, b, -dy * f * share);
    }
    for (let i = 0; i < count; i++) {
      vx[i] = (at(vx, i) - at(x, i) * 0.012 * heat) * 0.6;
      vy[i] = (at(vy, i) - at(y, i) * 0.012 * heat) * 0.6;
      push(x, i, Math.max(-20, Math.min(20, at(vx, i))));
      push(y, i, Math.max(-20, Math.min(20, at(vy, i))));
    }
    heat *= 0.98;
    return heat;
  };
  return { x, y, step };
}
