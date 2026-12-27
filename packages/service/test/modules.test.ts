import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { zipFiles } from '@backsaide/core';
import { pieces } from '../src/index.js';
import { Modules, RATE } from '../src/modules.js';
import { temp } from './util.js';

const sum = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const windows = process.platform === 'win32';

/** A small program of Windows stands for the real one; the model is a few bytes. */
async function setup(t: TestContext, wrong: { sum?: boolean; size?: number; slow?: boolean; probe?: [string, ...string[]] } = {}) {
  const dir = join(await temp(t), 'module');
  const exe = windows ? await readFile('C:\\Windows\\System32\\whoami.exe') : new TextEncoder().encode('#!/bin/sh\nexit 0\n');
  const zip = zipFiles([{ name: 'Release/parakeet-cli.exe', data: exe }, { name: 'Release/fremd.exe', data: exe }]);
  const model = new Uint8Array(300_000).fill(7);
  const files: Record<string, Uint8Array> = { 'https://a/zip': zip, 'https://b/modell': model };
  const asked: string[] = [];
  const get = (async (u: string, o: RequestInit) => {
    asked.push(u);
    const b = files[u] ?? new Uint8Array();
    return new Response(new ReadableStream({
      async start(c) {
        for (let i = 0; i < b.length; i += 50_000) {
          if (o.signal?.aborted) return c.error(new Error('aborted'));
          c.enqueue(b.slice(i, i + 50_000));
          if (wrong.slow) await new Promise((r) => setTimeout(r, 40));
        }
        c.close();
      },
    }));
  }) as typeof fetch;
  let told = 0;
  const m = new Modules(dir, () => told++, {
    fetch: get,
    specs: { sprache: { probe: wrong.probe ?? ['parakeet-cli.exe', '/?'], parts: [
      { url: 'https://a/zip', size: zip.length, sha256: sum(zip), as: /^Release\/(parakeet-cli\.exe)$/ },
      { url: 'https://b/modell', size: wrong.size ?? model.length, sha256: wrong.sum ? '0'.repeat(64) : sum(model), as: 'modell.bin' },
    ] } },
  });
  return { m, dir, asked, told: () => told };
}
const state = async (m: Modules) => (await m.list())[0];

test('a module is fetched only when asked, checked, and only what was named is kept', { skip: !windows }, async (t) => {
  const { m, dir, asked } = await setup(t);
  assert.equal((await state(m))?.state, 'fehlt');
  assert.deepEqual(asked, []);
  await m.fetch('sprache');
  assert.deepEqual([(await state(m))?.state, (await state(m))?.problem], ['da', null]);
  assert.deepEqual((await readdir(join(dir, 'sprache'))).sort(), ['fertig.json', 'modell.bin', 'parakeet-cli.exe']);
  await m.fetch('sprache');
  assert.equal(asked.length, 2, 'not twice');
  await m.remove('sprache');
  assert.equal(existsSync(join(dir, 'sprache')), false);
});

test('a file that is not the right one is thrown away, whatever is wrong with it', { skip: !windows }, async (t) => {
  for (const wrong of [{ sum: true }, { size: 100_000 }, { size: 900_000 }]) {
    const { m, dir } = await setup(t, wrong);
    await m.fetch('sprache');
    const s = await state(m);
    assert.equal(s?.state, 'fehlt', JSON.stringify(wrong));
    assert.match(s?.problem ?? '', /Prüfsumme/);
    assert.deepEqual(await readdir(dir), [], 'nothing is left');
  }
});

test('loading can be stopped, and a program that does not start does not count', { skip: !windows }, async (t) => {
  const { m, dir } = await setup(t, { slow: true });
  const run = m.fetch('sprache');
  await new Promise((r) => setTimeout(r, 90));
  assert.equal((await state(m))?.state, 'lädt');
  await assert.rejects(m.remove('sprache'), /geladen/);
  m.stopLoading('sprache');
  await run;
  assert.deepEqual([(await state(m))?.state, (await state(m))?.problem], ['fehlt', null]);
  assert.deepEqual(await readdir(dir), []);
  const bad = await setup(t, { probe: ['parakeet-cli.exe', '/gibtesnicht'] });
  await bad.m.fetch('sprache');
  assert.match((await state(bad.m))?.problem ?? '', /startet auf diesem Rechner nicht/);
  await assert.rejects(bad.m.listen(new Int16Array(RATE), 2, new AbortController().signal), /noch nicht geladen/);
});

test('words of a killed run do not stay behind, and a module in use is kept whole', { skip: !windows }, async (t) => {
  const { m, dir } = await setup(t);
  await m.fetch('sprache');
  const own = join(dir, 'sprache');
  await mkdir(join(own, 'aufnahme-alt'));
  await writeFile(join(own, 'aufnahme-alt', '0000.wav'), 'x');
  assert.equal(await new Modules(dir, () => undefined, (m as unknown as { o: object }).o).has('sprache'), true);
  assert.equal(existsSync(join(own, 'aufnahme-alt')), false);
  const busy = await open(join(own, 'modell.bin'));
  await assert.rejects(m.remove('sprache'), /benutzt/);
  assert.deepEqual((await readdir(own)).sort(), ['fertig.json', 'modell.bin', 'parakeet-cli.exe']);
  assert.equal(await m.has('sprache'), true);
  await busy.close();
  const heard = m.listen(new Int16Array(RATE * 20), 2, new AbortController().signal).catch(() => '');
  await new Promise((r) => setTimeout(r, 1));
  await assert.rejects(m.remove('sprache'), /benutzt/);
  await heard;
  await m.remove('sprache');
  assert.deepEqual(await readdir(dir), []);
});

test('a long recording is cut where it is quiet, and nothing of it is lost', () => {
  const loud = new Int16Array(RATE * 70).fill(9000);
  // Two pauses of half a second, at 25 and at 50 seconds.
  for (const s of [25, 50]) loud.fill(0, RATE * s, RATE * s + RATE / 2);
  const p = pieces(loud);
  assert.deepEqual(p.map(([a, b]) => [Math.round(a / RATE), Math.round(b / RATE)]), [[0, 25], [25, 50], [50, 70]]);
  assert.ok(p.every(([a, b], i) => b - a <= RATE * 30 && a === (p[i - 1]?.[1] ?? 0)) && p.at(-1)?.[1] === loud.length);
  assert.deepEqual(pieces(new Int16Array(100)), [], 'a click is no word');
  assert.ok(pieces(new Int16Array(RATE * 600).fill(5)).every(([a, b]) => b - a <= RATE * 30), 'without any pause too');
});
