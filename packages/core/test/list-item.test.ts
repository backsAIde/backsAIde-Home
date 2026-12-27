import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemEnd, linkItem, listItem, moveItem, remarkLine } from '../src/list-item.js';

test('an entry gives the name for its note', () => {
  assert.equal(listItem('- *Tomaten*')?.name, 'Tomaten');
  assert.equal(listItem('- [ ] 2 kg **Tomaten** #obst 📅 2026-12-30')?.name, '2 kg Tomaten obst');
  assert.equal(listItem('  3. Brot / Brötchen?')?.name, 'Brot Brötchen');
  assert.equal(listItem('* [[Laden|Kaffee]]')?.name, 'Kaffee');
  assert.equal(listItem('- [x] Milch')?.box, 'x');
  for (const no of ['Tomaten', '# Liste', '', '-', '- ', '---', '**fett**']) assert.equal(listItem(no), null, no);
});

test('an entry becomes a link and the rest of its line stays', () => {
  assert.equal(linkItem('- *Tomaten*', 'Tomaten'), '- *[[Tomaten]]*');
  assert.equal(linkItem('- [x] Tomaten', 'Einkauf/Tomaten'), '- [x] [[Einkauf/Tomaten|Tomaten]]');
  assert.equal(linkItem('\t1) Brot / Käse', 'Brot Käse'), '\t1) [[Brot Käse|Brot / Käse]]');
  assert.equal(linkItem('- [[Kaffee]]', 'Kaffee'), null);
});

test('entries move with what belongs to them, and only on their level', () => {
  const l = ['- a', '  - a1', '- b', '  zu b', '- c', '', 'Text'];
  assert.equal(itemEnd(l, 0), 2);
  assert.deepEqual(moveItem(l, 2, true), { from: 0, to: 4, lines: ['- b', '  zu b', '- a', '  - a1'] });
  assert.deepEqual(moveItem(l, 2, false), { from: 2, to: 5, lines: ['- c', '- b', '  zu b'] });
  assert.equal(moveItem(l, 0, true), null);
  assert.equal(moveItem(l, 4, false), null);
  assert.equal(moveItem(l, 1, true), null);
  assert.equal(moveItem(l, 6, true), null);
});

test('a remark stands below its entry', () => {
  assert.equal(remarkLine('- [ ] Tomaten', ' beim Bauern\n im Ort '), '  beim Bauern im Ort');
  assert.equal(remarkLine('10. Brot', 'x'), '    x');
});
