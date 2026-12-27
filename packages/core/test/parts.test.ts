import assert from 'node:assert/strict';
import { test } from 'node:test';
import { footMarks, footnoteSpans, inlineText, joinNotes, linkMention, mentionsOf, moveNodes, NameBook, namePattern, parseNote, proseLines, readBoard, sectionAt, snapMove, snapSize, takePart, withoutPart, writeBoard } from '../src/index.js';

const lines = (...x: string[]): string => x.join('\n');

test('a part becomes a note of its own and leaves a link', () => {
  const text = lines('---', 'tags: [a]', '---', '# Haus', 'Vorher', '', '## Dach', 'Ziegel[^1] und [[#Haus]] und [[#Dach]]', '', '## Keller', 'siehe [[#Dach|oben]]', '', '[^1]: rot');
  const s = sectionAt(text, 7);
  assert.equal(s?.title, 'Dach');
  const p = takePart(text, s?.from ?? 0, s?.to ?? 0, 'Haus');
  assert.ok(p);
  assert.equal(p.text, lines('## Dach', 'Ziegel[^1] und [[Haus#Haus|Haus]] und [[#Dach]]', '', '[^1]: rot', ''));
  assert.equal(withoutPart(text, p, 'Dach neu'), lines('---', 'tags: [a]', '---', '# Haus', 'Vorher', '', '[[Dach neu]]', '', '## Keller', 'siehe [[Dach neu#Dach|oben]]', '', '[^1]: rot'));
  // The properties are never part of it, and nothing chosen is nothing.
  assert.equal(takePart(text, 0, 30, 'x')?.from, 18);
  assert.equal(takePart(text, 0, 10, 'x'), null);
  assert.equal(takePart('a\n\n  \n', 1, 6, 'x'), null);
  assert.equal(takePart('a\n    code\n', 1, 11, 'x')?.text, '    code\n', 'the indent of the first line stays');
  assert.equal(sectionAt('kein Titel', 0), null);
});

test('two notes become one: properties, keywords and footnotes', () => {
  const a = lines('---', 'tags: [garten, haus]', 'ort: Berlin', 'farbe: rot', '---', '', 'Text[^1] `[^1]`', '', '[^1]: von A');
  const b = lines('---', 'tags:', '  - Haus', 'farbe: blau', '---', 'Anfang[^1] und [^2]', '', '[^1]: von B', '');
  const r = joinNotes(b, a) ?? '';
  assert.match(r, /farbe: blau/);
  assert.match(r, /ort: Berlin/);
  assert.match(r, /garten/);
  assert.equal(r.match(/haus/gi)?.length, 1);
  assert.ok(r.endsWith(lines('[^1]: von B', '', 'Text[^3] `[^1]`', '', '[^3]: von A')), r);
  assert.equal(joinNotes('Ziel', 'Quelle\n'), 'Ziel\n\nQuelle\n');
  assert.equal(joinNotes('Ziel\n', '---\nx: 1\n---\nQuelle'), '---\nx: 1\n---\nZiel\n\nQuelle');
  assert.equal(joinNotes('', 'Quelle'), 'Quelle');
  assert.equal(joinNotes('Ziel\n', ''), 'Ziel\n');
  assert.equal(joinNotes('---\na\nb\n---\nx', 'y'), null, 'nothing is guessed about properties that cannot be read');
});

test('footnotes are taken out of the text, with everything below them', () => {
  const text = lines('Eins[^a], zwei[^b] und \\[^a] und [^weg].', '', '[^a]: Erste', 'Zeile zwei', '', '    Absatz', '', 'Danach', '[^b]: Zweite', '', '```', '[^c]: Code', '```');
  assert.deepEqual(footnoteSpans(text.split('\n')), [{ id: 'a', from: 2, to: 6 }, { id: 'b', from: 8, to: 9 }]);
  const n = parseNote(text, { footnotes: true });
  assert.deepEqual(n.notes.map((x) => [x.id, x.blocks.length]), [['a', 2], ['b', 1]]);
  assert.deepEqual(n.blocks.map((b) => b.t), ['para', 'para', 'code']);
  const first = n.blocks[0];
  assert.ok(first?.t === 'para');
  assert.deepEqual(first.c.filter((c) => c.t === 'foot').map((c) => 'id' in c && c.id), ['a', 'b', 'weg']);
  assert.equal(inlineText(first.c), 'Eins[^a], zwei[^b] und [^a] und [^weg].');
  assert.deepEqual(parseNote(text).notes, [], 'only when asked for');
  assert.deepEqual(footMarks('[^1]: x[^2][^ 3][^]'), [{ id: '1', at: 0 }, { id: '2', at: 7 }]);
});

test('names are found as words of the person, not in links, code or addresses', () => {
  const text = lines('---', 'title: Garten', '---', 'Der Garten und garten, Gartenhaus, [[Garten]], `Garten`, https://garten.de/Garten #Garten', '```', 'Garten', '```');
  const names = namePattern(['Garten', 'ab', '2026']);
  assert.ok(names);
  assert.deepEqual(mentionsOf(text, names).map((m) => [m.line, m.at, m.word]), [[3, 4, 'Garten'], [3, 15, 'garten']]);
  assert.equal(namePattern(['ab', '2026']), null);
  const odd = namePattern(['Vor-Ort (neu)/a+b']);
  assert.ok(odd);
  assert.equal(mentionsOf('zum vor-ort (neu)/a+b hin', odd).length, 1);
  for (const [i, l] of proseLines(text).entries()) if (l) assert.equal(l.length, text.split('\n')[i]?.length, 'places stay');
  const book = new NameBook([{ name: 'Garten', path: 'g.md' }, { name: 'Garten am See', path: 's.md' }, { name: 'C++ (Kurs)', path: 'c.md' }, { name: 'Haus', path: 'h.md' }]);
  const found = book.find('Im Garten am See lernt man c++ (kurs) im Haus, nicht im Hausboot. Garten!', new Set(['h.md']));
  assert.deepEqual(found.map((m) => [m.path, m.word]), [['s.md', 'Garten am See'], ['c.md', 'c++ (kurs)'], ['g.md', 'Garten']]);
});

test('a name becomes a link only where it still stands', () => {
  assert.equal(linkMention('Der Garten', { line: 0, at: 4, word: 'Garten' }, 'Garten'), 'Der [[Garten]]');
  assert.equal(linkMention('Der garten', { line: 0, at: 4, word: 'garten' }, 'Garten'), 'Der [[Garten|garten]]');
  assert.equal(linkMention('| garten |', { line: 0, at: 2, word: 'garten' }, 'Garten'), '| [[Garten\\|garten]] |');
  assert.equal(linkMention('Mein Garten', { line: 0, at: 4, word: 'Garten' }, 'Garten'), null);
  assert.equal(linkMention('[[Garten]]', { line: 0, at: 2, word: 'Garten' }, 'Garten'), null);
  assert.equal(linkMention('x', { line: 7, at: 0, word: 'x' }, 'x'), null);
});

test('hostile lines take no time', () => {
  const t = Date.now();
  for (const x of ['[^'.repeat(50_000), '[['.repeat(50_000), '[^a'.repeat(30_000), 'https://'.repeat(20_000), '#a/'.repeat(30_000), '[[#'.repeat(40_000)]) {
    proseLines(x);
    footMarks(x);
    parseNote(x, { footnotes: true });
    takePart(x, 0, x.length, 'x');
    joinNotes(x, x);
  }
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});

test('cards line up with others, else with the grid', () => {
  const b = readBoard(JSON.stringify({ nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 100, height: 50 }, { id: 'b', type: 'text', text: '', x: 300, y: 203, width: 100, height: 60 }], edges: [] }));
  const s = snapMove(b, new Set(['a']), 297, 9, 6);
  assert.deepEqual([s.dx, s.dy, s.x, s.y], [300, 0, 300, null], 'the left edge of the other card, and the grid downwards');
  assert.deepEqual(moveNodes(b, new Set(['a']), s.dx, s.dy).nodes[0]?.x, 300);
  assert.deepEqual(snapSize(b, 'a', 296, 205, 6), { width: 300, height: 203, x: 300, y: 203 });
  assert.deepEqual(snapMove(b, new Set(['?']), 3, 4, 6), { dx: 3, dy: 4, x: null, y: null });
  assert.equal(writeBoard(b), writeBoard(readBoard(writeBoard(b))));
});
