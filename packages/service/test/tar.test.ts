import assert from 'node:assert/strict';
import { test } from 'node:test';
import { untar } from '../src/tar.js';

const enc = new TextEncoder();
function entry(name: string, kind: string, data = '', to = ''): Uint8Array {
  const b = new Uint8Array(512 + Math.ceil(data.length / 512) * 512);
  b.set(enc.encode(name.slice(0, 100)));
  b.set(enc.encode(data.length.toString(8).padStart(11, '0')), 124);
  b[156] = kind.charCodeAt(0);
  b.set(enc.encode(to), 157);
  b.set(enc.encode('ustar'), 257);
  b.set(enc.encode(data), 512);
  return b;
}
const tar = (...parts: Uint8Array[]): Uint8Array => Buffer.concat([...parts, new Uint8Array(1024)]);
const read = (t: Uint8Array): Record<string, string> => Object.fromEntries(untar(t).map((f) => [f.path, new TextDecoder().decode(f.data)]));

test('files, and links with what they point to, however many steps it takes', () => {
  assert.deepEqual(read(tar(entry('d/', '5'), entry('d/lib.so', '2', '', 'lib.so.1'), entry('d/lib.so.1', '2', '', 'lib.so.1.2'), entry('d/lib.so.1.2', '0', 'inhalt'), entry('./d/b', '0', ''))), { 'd/lib.so.1.2': 'inhalt', 'd/b': '', 'd/lib.so': 'inhalt', 'd/lib.so.1': 'inhalt' });
});
test('long names of both kinds', () => {
  const long = 'd/' + 'x'.repeat(120);
  const line = ` path=${long}\n`;
  assert.deepEqual(Object.keys(read(tar(entry('././@LongLink', 'L', long + '\0'), entry(long, '0', 'a')))), [long]);
  assert.deepEqual(Object.keys(read(tar(entry('pax', 'x', `${line.length + 3}${line}`), entry('kurz', '0', 'a')))), [long]);
});
test('a link that leads out, or round in a circle, is left out, and a file cut off is an error', () => {
  assert.deepEqual(read(tar(entry('d/a', '2', '', '../../etc/passwd'), entry('d/b', '2', '', 'c'), entry('d/c', '2', '', 'b'))), {});
  assert.throws(() => untar(entry('a', '0', 'x'.repeat(600)).subarray(0, 700)));
});
