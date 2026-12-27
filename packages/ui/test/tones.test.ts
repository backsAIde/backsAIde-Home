import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, fromHue, hueDegrees, MADE, tones } from '../src/tones.js';

/** Grey, muted and plain text of the style sheet, and the ground of buttons' text. */
const TEXT = { light: { fa: '#6a6a76', tx: '#1c1c21', on: '#ffffff', grounds: ['#ffffff', '#f8f8f9', '#f1f1f3'] }, dark: { fa: '#9a9aa5', tx: '#e9e9ee', on: '#0e0e12', grounds: ['#1a1a1e', '#1f1f24', '#26262c', '#2b2b32', '#33333b'] } };

/** The whole spectrum in steps, with weak and strong, dark and light colours, and the ready ones. */
function* spectrum(): Generator<string> {
  yield* Object.values(MADE);
  const two = (n: number): string => n.toString(16).padStart(2, '0');
  for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) yield `#${two(r)}${two(g)}${two(b)}`;
}

for (const mode of ['light', 'dark'] as const)
  test(`every colour of the spectrum can be read, ${mode}`, () => {
    const { fa, tx, on, grounds } = TEXT[mode];
    const bad: string[] = [];
    for (const c of spectrum()) {
      const t = tones(c, mode === 'dark');
      const pairs: [string, string, string][] = [
        ...grounds.map((g): [string, string, string] => ['ac', t.ac, g]),
        ['ac on acs', t.ac, t.acs],
        ['on', on, t.ac],
        ['act on acs', t.act, t.acs],
        ['act on acs2', t.act, t.acs2],
        ['tx on acs2', tx, t.acs2],
        ['fa on acs', fa, t.acs],
      ];
      for (const [what, a, b] of pairs) if (contrast(a, b) < 4.5) bad.push(`${c} ${what} ${contrast(a, b).toFixed(2)}`);
    }
    assert.deepEqual(bad.slice(0, 10), []);
  });

test('a colour keeps its hue, and grey stays grey', () => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(tones('#ff0000', false).ac.slice(i, i + 2), 16)) as [number, number, number];
  assert.ok(r > g + 80 && r > b + 80);
  const grey = [1, 3, 5].map((i) => parseInt(tones('#808080', true).ac.slice(i, i + 2), 16));
  assert.ok(Math.max(...grey) - Math.min(...grey) <= 2);
});

test('the slider goes round the whole circle and back to the same place', () => {
  for (let h = 0; h < 360; h++) assert.ok(Math.abs(hueDegrees(fromHue(h)) - h) <= 1, String(h));
  assert.equal(hueDegrees('#777777'), 0);
});
