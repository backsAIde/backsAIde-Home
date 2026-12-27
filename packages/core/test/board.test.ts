import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addNode, boardText, connect, EMPTY_BOARD, facing, freePlace, moveNodes, moveOnBoard, readBoard, removeItems, resizeNode, setNode, titleOf, toBack, withContents, writeBoard, type BoardNode } from '../src/index.js';

const FILE = `{
\t"nodes":[
\t\t{"id":"g","type":"group","x":0,"y":0,"width":500,"height":400,"label":"Haus","background":"Bild.png"},
\t\t{"id":"a","type":"text","text":"Siehe [[Garten]]","x":10,"y":10,"width":200,"height":100,"styleAttributes":{"shape":"pill"}},
\t\t{"id":"b","type":"file","file":"Alt/Plan.md","subpath":"#Oben","x":300,"y":10,"width":100,"height":100,"color":"4"},
\t\t{"id":"c","type":"zukunft","x":900,"y":900,"width":10,"height":10,"neu":[1,2]}
\t],
\t"edges":[
\t\t{"id":"e","fromNode":"a","fromSide":"right","toNode":"b","toSide":"left","label":"führt zu","eigen":true}
\t],
\t"metadata":{"version":"1.0-1.0"}
}`;
const ids = (...x: string[]): Set<string> => new Set(x);

test('a board comes back as it was, with everything other programs put there', () => {
  assert.equal(writeBoard(readBoard(FILE)), FILE);
  assert.equal(writeBoard(readBoard('')), EMPTY_BOARD);
  assert.equal(writeBoard(readBoard('{}')), EMPTY_BOARD);
  for (const bad of ['x', '[]', '{"nodes":{}}', '{"nodes":[{"type":"text"}]}', '{"nodes":[{"id":"a"}]}', '{"nodes":[{"id":"a","type":"text"},{"id":"a","type":"text"}]}']) assert.throws(() => readBoard(bad), /board/, bad);
});

test('steps change what they name and nothing else', () => {
  const b = readBoard(FILE);
  const moved = moveNodes(b, ids('g'), 5.4, -5);
  assert.deepEqual(moved.nodes.map((n) => [n.id, n.x, n.y]), [['g', 5, -5], ['a', 15, 5], ['b', 305, 5], ['c', 900, 900]], 'a group takes along what lies in it');
  assert.equal(moved.nodes[3], b.nodes[3]);
  assert.equal(moveNodes(b, ids('a'), 0, 0), b);
  assert.deepEqual([...withContents(b, ids('g'))].sort(), ['a', 'b', 'g']);
  assert.deepEqual([resizeNode(b, 'a', 5, 5).nodes[1]?.width, resizeNode(b, 'a', 5, 5).nodes[1]?.height], [80, 40]);
  const blank = setNode(b, 'b', { color: undefined });
  assert.ok(!('color' in (blank.nodes[2] as BoardNode)));
  assert.equal(removeItems(b, ids('a')).edges.length, 0, 'a line without its card goes too');
  assert.equal(removeItems(b, ids('e')).nodes.length, 4);
  assert.equal(connect(b, 'a', 'b'), b, 'not twice');
  const line = connect(b, 'b', 'c').edges[1];
  assert.deepEqual(line, { id: line?.id, fromNode: 'b', fromSide: 'bottom', toNode: 'c', toSide: 'top' });
  assert.match(line?.id ?? '', /^[\da-f]{16}$/);
  assert.equal(connect(b, 'a', 'a'), b);
  const g: BoardNode = { id: 'n', type: 'group', x: 0, y: 0, width: 1, height: 1 };
  assert.equal(addNode(b, g).nodes[0], g, 'a group lies below');
  assert.equal(toBack(b, 'c').nodes[0]?.id, 'c');
  assert.deepEqual(facing({ x: 0, y: 0, width: 10, height: 10 }, { x: -50, y: 0, width: 10, height: 10 }), ['left', 'right']);
  assert.match(writeBoard(moved), /"styleAttributes":\{"shape":"pill"\}/);
});

test('a new card finds the nearest free place', () => {
  const b = readBoard(FILE);
  const want = { x: 10, y: 10, width: 100, height: 50 };
  const p = freePlace(b, want);
  assert.ok(!b.nodes.some((n) => n.type !== 'group' && p.x < n.x + n.width && p.x + 100 > n.x && p.y < n.y + n.height && p.y + 50 > n.y), JSON.stringify(p));
  assert.ok(Math.hypot(p.x - 10, p.y - 10) < 200);
  assert.deepEqual(freePlace(b, { ...want, x: 2000 }), { x: 2000, y: 10 });
  const full = { ...b, nodes: [{ id: 'z', type: 'text', x: -5000, y: -5000, width: 10_000, height: 10_000 }] };
  assert.deepEqual(freePlace(full, want), { x: 10, y: 5020 });
});

test('cards follow files that move, links in their texts too', () => {
  const next = moveOnBoard(FILE, new Map([['Alt/Plan.md', 'Neu/Plan.md']]), (t) => t.replace('Garten', 'Beet'));
  assert.equal(next, FILE.replace('Alt/Plan.md', 'Neu/Plan.md').replace('[[Garten]]', '[[Beet]]'));
  assert.equal(moveOnBoard(FILE, new Map([['x', 'y']]), (t) => t), null);
  assert.equal(moveOnBoard('kaputt', new Map([['x', 'y']]), (t) => t), null);
});

test('what stands on a board, and its name', () => {
  assert.equal(boardText(FILE), 'Haus\n\nSiehe [[Garten]]\n\nAlt/Plan.md\n\nführt zu');
  assert.equal(boardText('kaputt'), '');
  assert.deepEqual([titleOf('a/Plan.canvas'), titleOf('a/Plan.md')], ['Plan', 'Plan']);
});
