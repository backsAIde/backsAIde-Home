import assert from 'node:assert/strict';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { BACKUP_FOLDER, BackupTarget, HomeError, keepers, newRecoveryKey, readRecoveryKey } from '../src/index.js';
import { put, sums, temp } from './util.js';

const code = (c: string) => (e: unknown): boolean => e instanceof HomeError && e.code === c;
const ID = 'a'.repeat(32);
const DAY = 86_400_000;

test('recovery key survives sloppy typing and notices errors', () => {
  for (let i = 0; i < 200; i++) {
    const k = newRecoveryKey();
    assert.match(k, /^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/);
    const raw = readRecoveryKey(k);
    assert.equal(raw.length, 20);
    assert.deepEqual(readRecoveryKey(k.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l')), raw);
    const wrong = (k[0] === '7' ? '8' : '7') + k.slice(1);
    assert.throws(() => readRecoveryKey(wrong), code('backup_key'));
  }
});

for (const encrypted of [true, false])
  test(`backup and restore, ${encrypted ? 'encrypted' : 'plain'}`, async (t) => {
    const root = await temp(t);
    const place = await temp(t);
    await put(root, { 'Geheime Notiz.md': 'streng vertraulich '.repeat(20), 'o/ä.md': 'x', 'b.bin': new Uint8Array(100_000).fill(7), '.obsidian/app.json': '{}', '.trash/weg.md': 'w' });
    const before = await sums(root);
    const { target, recoveryKey } = await BackupTarget.create(place, encrypted);
    const r = await target.run(ID, 'Test', root);
    assert.deepEqual([r.files, r.copied, r.skipped], [4, 4, []]);
    assert.deepEqual(await sums(root), before, 'the vault is only read');
    assert.equal((await target.run(ID, 'Test', root)).copied, 0);

    if (encrypted) {
      assert.ok(recoveryKey);
      const dir = join(place, BACKUP_FOLDER);
      for (const f of await readdir(dir, { recursive: true, withFileTypes: true }))
        if (f.isFile()) {
          assert.doesNotMatch(f.name, /Geheim/);
          assert.equal((await readFile(join(f.parentPath, f.name))).includes('vertraulich'), false);
        }
      await assert.rejects(BackupTarget.open(place, null), code('backup_key'));
      await assert.rejects(BackupTarget.open(place, newRecoveryKey()), code('backup_key'));
    } else assert.equal(recoveryKey, null);

    const again = await BackupTarget.open(place, recoveryKey);
    const b = (await again.list(ID))[0];
    assert.ok(b);
    assert.deepEqual(await again.verify(b), []);
    const fresh = await temp(t);
    assert.equal(await again.restoreAll(b, fresh), 4);
    const want = Object.fromEntries(Object.entries(before).filter(([p]) => !p.startsWith('.trash')));
    assert.deepEqual(await sums(fresh), want);

    await writeFile(join(root, 'o', 'ä.md'), 'geändert');
    await writeFile(join(root, 'neu.md'), 'neu');
    await rm(join(root, 'b.bin'));
    const plan = await again.plan(b, root);
    assert.deepEqual([plan.added, plan.changed, plan.same, plan.untouched], [['b.bin'], ['o/ä.md'], 2, 1]);
    const kept: string[] = [];
    assert.equal(await again.restoreAll(b, root, async (p) => void kept.push(p)), 2);
    assert.deepEqual(kept, ['o/ä.md']);
    assert.equal(await readFile(join(root, 'neu.md'), 'utf8'), 'neu');
  });

test('damage is noticed before anything is written', async (t) => {
  const root = await temp(t);
  const place = await temp(t);
  await put(root, { 'a.md': 'a', 'b.md': 'b' });
  const { target } = await BackupTarget.create(place, true);
  await target.run(ID, 'T', root);
  const dir = join(place, BACKUP_FOLDER, 'inhalt');
  const some = (await readdir(dir, { recursive: true, withFileTypes: true })).find((f) => f.isFile());
  assert.ok(some);
  const file = join(some.parentPath, some.name);
  const bytes = await readFile(file);
  bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
  await writeFile(file, bytes);
  const b = (await target.list(ID))[0];
  assert.ok(b);
  assert.equal((await target.verify(b)).length, 1);
  const fresh = await temp(t);
  await assert.rejects(target.restoreAll(b, fresh), code('backup_damaged'));
  assert.deepEqual(await sums(fresh), {});
});

test('no backup inside the vault, none while another runs, none without the place', async (t) => {
  const root = await temp(t);
  await put(root, { 'a.md': 'a' });
  const inside = await BackupTarget.create(root, false);
  await assert.rejects(inside.target.run(ID, 'T', root), code('backup_target'));
  const place = await temp(t);
  const { target } = await BackupTarget.create(place, false);
  const two = await Promise.allSettled([target.run(ID, 'T', root), target.run(ID, 'T', root)]);
  assert.deepEqual(two.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  await assert.rejects(BackupTarget.look(join(place, 'weg')), code('backup_target'));
});

test('thinning keeps what the rule promises and erases unused contents only', async (t) => {
  const now = new Date(2026, 11, 26, 12).getTime();
  const daily = Array.from({ length: 500 }, (_, i) => now - i * DAY);
  const keep = keepers(daily, now);
  for (let i = 0; i < 14; i++) assert.ok(keep.has(now - i * DAY));
  assert.ok(keep.size >= 14 && keep.size <= 34, String(keep.size));
  assert.equal(new Set([...keep].map((x) => new Date(x).toISOString().slice(0, 7))).size >= 12, true);
  assert.equal(keepers([now - 900 * DAY], now).size, 1);

  const root = await temp(t);
  const { target } = await BackupTarget.create(await temp(t), true);
  for (let i = 40; i >= 0; i--) {
    await writeFile(join(root, 'a.md'), `Stand ${i}`);
    await target.run(ID, 'T', root, now - i * DAY);
  }
  const list = await target.list(ID);
  assert.ok(list.length < 41 && list.length >= 14);
  for (const b of list) assert.deepEqual(await target.verify(b), []);
  const objects = (await readdir(join(target.dir, 'inhalt'), { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
  assert.equal(objects.length, list.length);
});
