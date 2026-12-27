import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LICENSE_ID, PRODUCT } from '../src/index.js';

test('core exposes product name and licence', () => {
  assert.equal(PRODUCT, 'backsAIde Home');
  assert.equal(LICENSE_ID, 'AGPL-3.0-or-later');
});
