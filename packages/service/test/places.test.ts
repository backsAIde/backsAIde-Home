import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askDrives, fitPlaces, networkPath, sameDevice, type Drives } from '../src/places.js';

const GB = 1024 ** 3;
const drive = (letter: string, disk: number | null, more: Partial<Drives['drives'][number]> = {}): Drives['drives'][number] => ({ letter, type: 3, name: null, free: 50 * GB, unc: null, disk, bus: null, ...more });

test('two letters on one disk are one device', () => {
  const d: Drives = { drives: [drive('C:', 0), drive('E:', 0), drive('D:', 1)], net: [] };
  assert.equal(sameDevice(d, 'E:\\Notizen', 'C:\\x'), true);
  assert.equal(sameDevice(d, 'E:\\Notizen', 'E:\\Downloads'), true);
  assert.equal(sameDevice(d, 'E:\\Notizen', 'D:\\'), false);
  assert.deepEqual(fitPlaces({ ...d, drives: d.drives.slice(0, 2) }, ['E:\\Notizen']), [], 'nothing fit is better than something wrong');
  assert.deepEqual(fitPlaces(d, ['E:\\Notizen']).map((p) => p.path), ['D:\\']);
});

test('the network comes first, then what can be unplugged, then another disk', () => {
  const d: Drives = {
    drives: [drive('C:', 0), drive('D:', 1), drive('S:', 2, { type: 2, name: 'Rot' }), drive('X:', 3, { bus: 'USB', name: 'Backup' }), drive('V:', 4, { type: 2, free: 1000 }), drive('R:', null, { type: 5 }), drive('N:', null, { type: 4, unc: '\\\\nas\\fotos' })],
    net: [{ local: 'N:', remote: '\\\\nas\\fotos', ok: true }, { local: '', remote: '\\\\nas\\sicherung', ok: true }, { local: 'F:', remote: '\\\\server\\weg', ok: false }],
  };
  assert.deepEqual(fitPlaces(d, ['C:\\Notizen']).map((p) => [p.kind, p.path]), [['netz', '\\\\nas\\sicherung'], ['netz', '\\\\nas\\fotos'], ['extern', 'X:\\'], ['extern', 'S:\\'], ['platte', 'D:\\']]);
  assert.ok(!fitPlaces(d, ['N:\\Notizen']).some((p) => p.path === '\\\\nas\\fotos'), 'notes on the same share');
  assert.equal(sameDevice(d, 'N:\\Notizen', '\\\\NAS\\Fotos\\x'), true);
});

test('an address is read as people write it', () => {
  assert.deepEqual(networkPath(' \\\\192.168.1.20\\Public '), { host: '192.168.1.20', path: '\\\\192.168.1.20\\Public', share: true });
  assert.equal(networkPath('smb://nas/sicherung/alt')?.path, '\\\\nas\\sicherung\\alt');
  assert.deepEqual(networkPath('nas'), { host: 'nas', path: '\\\\nas', share: false });
  for (const bad of ['', '\\\\', 'C:\\x', '\\\\nas\\..\\x', '\\\\nas\\a|b', '\\\\?\\C:\\x', '-x\\y']) assert.equal(networkPath(bad), null, bad);
});

test('Windows answers without rights of an administrator', { skip: process.platform !== 'win32' }, async () => {
  const d = await askDrives();
  assert.ok(d?.drives.some((x) => x.letter === 'C:' && x.disk !== null && (x.free ?? 0) > 0), JSON.stringify(d));
});
