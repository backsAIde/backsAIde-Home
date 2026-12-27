import assert from 'node:assert/strict';
import { test } from 'node:test';
import { around, boxOf, outline, rub, scale, shift, straighten, toSvg, touches, type Thing } from '../src/drawing.js';

const pen = (p: [number, number][], k: Thing['k'] = 'stift'): Thing => ({ k, c: 'a', w: 4, p: p.flatMap(([x, y]) => [x, y, 0.5]) });
const line = pen(Array.from({ length: 21 }, (_, i) => [i * 10, 50]));

test('the file begins as every drawing made here and holds the points', () => {
  const svg = toSvg({ paper: 'karo', things: [line, { k: 'text', c: '#aa3300', w: 20, p: [0, 0], t: 'a < b\n"c"' }] });
  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" data-backsaide="1"'));
  assert.match(svg, /data-k="stift" data-w="4" data-p="0 50 0.5 10 50/);
  assert.match(svg, /style="color:#aa3300"/);
  assert.match(svg, /a &lt; b/);
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
});

test('every kind has an outline, also for a single point and turned the other way', () => {
  for (const k of ['stift', 'fueller', 'marker', 'alt', 'linie', 'pfeil', 'rechteck', 'ellipse'] as const)
    for (const p of [[5, 5], [50, 40, 10, 8]]) {
      const t: Thing = { k, c: 'a', w: 6, p: ['stift', 'fueller', 'marker'].includes(k) ? [...p.slice(0, 2), 0.5, ...(p.length > 2 ? [...p.slice(2), 0.9] : [])] : p };
      const { d } = outline(t);
      assert.ok(d.startsWith('M') && !/NaN|undefined/.test(d), `${k} ${d}`);
      assert.ok(Object.values(boxOf(t)).every(Number.isFinite), k);
    }
});

test('the rubber cuts a line in two and takes shapes as a whole', () => {
  const two = rub(line, 100, 50, 8);
  assert.equal(two.length, 2);
  assert.ok((two[0]?.p.at(-3) ?? 999) < 95 && (two[1]?.p[0] ?? 0) > 105);
  assert.deepEqual(rub(line, 100, 90, 8), [line]);
  // Between two points that are far apart.
  assert.equal(rub(pen([[0, 0], [10, 0], [90, 0], [100, 0]]), 50, 2, 5).length, 2);
  assert.deepEqual(rub({ k: 'rechteck', c: 'a', w: 2, p: [0, 0, 50, 50] }, 0, 20, 5), []);
  assert.equal(touches({ k: 'rechteck', c: 'a', w: 2, p: [0, 0, 50, 50] }, 25, 25, 5), false, 'inside a frame is not on it');
});

test('moving and resizing keep the pressure', () => {
  assert.deepEqual(shift(pen([[1, 2]]), 10, 20).p, [11, 22, 0.5]);
  const big = scale(pen([[10, 10], [20, 10]]), 10, 10, 2);
  assert.deepEqual([big.p, big.w], [[10, 10, 0.5, 30, 10, 0.5], 8]);
  assert.equal(around([]), null);
});

test('shaky shapes become straight ones, and writing stays writing', () => {
  const shake = (i: number): number => Math.sin(i * 7) * 1.5;
  const round = pen(Array.from({ length: 41 }, (_, i) => [100 + 60 * Math.cos((i * Math.PI) / 20) + shake(i), 80 + 40 * Math.sin((i * Math.PI) / 20) + shake(i + 3)]));
  assert.equal(straighten(round)?.k, 'ellipse');
  const side = (a: [number, number], b: [number, number]): [number, number][] => Array.from({ length: 12 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / 12 + shake(i), a[1] + ((b[1] - a[1]) * i) / 12 + shake(i + 5)]);
  const square = pen([...side([0, 0], [120, 0]), ...side([120, 0], [120, 80]), ...side([120, 80], [0, 80]), ...side([0, 80], [0, 2])]);
  assert.equal(straighten(square)?.k, 'rechteck');
  assert.equal(straighten(line)?.k, 'linie');
  assert.equal(straighten(pen(Array.from({ length: 60 }, (_, i) => [i * 3, 20 * Math.sin(i)]))), null);
  assert.equal(straighten(pen([[0, 0], [1, 1]])), null);
});
