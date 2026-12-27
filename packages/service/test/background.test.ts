import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Background } from '../src/background.js';
import type { Vault } from '../src/vault.js';

test('a change that comes while a run is already writing down gets a run of its own', async () => {
  let runs = 0;
  let done = (): void => undefined;
  class Slow extends Background {
    protected recall = async (): Promise<boolean> => true;
    protected forget = (): void => undefined;
    protected work(): Promise<void> {
      runs++;
      return new Promise((ok) => (done = ok));
    }
  }
  const b = new Slow('nowhere');
  await b.open('x', {} as Vault);
  assert.equal(runs, 1);
  b.look();
  b.look();
  done();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(runs, 2);
  done();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(runs, 2, 'and only one');
});
