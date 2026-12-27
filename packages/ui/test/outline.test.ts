import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comes } from '../src/format.js';
import { headings } from '../src/outline.js';

test('the outline shows headings as they read and tells equal ones apart', () => {
  const list = headings('---\ntitle: x\n---\n# Der **Plan**\n\n## Mai\n\n```\n# kein Titel\n```\n\n## Mai\n### [[Hochbeet|Beet]]\n#\n');
  assert.deepEqual(list.map((h) => [h.level, h.text, h.line, h.nth]), [[1, 'Der Plan', 3, 0], [2, 'Mai', 5, 0], [2, 'Mai', 11, 1], [3, 'Beet', 12, 0]]);
  assert.deepEqual(headings('nur Text'), []);
});

test('a coming time is said the way people say it', () => {
  const now = new Date(2026, 11, 26, 12).getTime();
  assert.equal(comes(new Date(2026, 11, 26, 20).getTime(), now), 'heute um 20:00 Uhr');
  assert.equal(comes(new Date(2026, 11, 27, 6, 5).getTime(), now), 'morgen um 06:05 Uhr');
  assert.equal(comes(new Date(2026, 11, 30, 6).getTime(), now), 'am Mittwoch um 06:00 Uhr');
});
