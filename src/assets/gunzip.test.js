import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipText } from './gunzip.js';

const MODEL = new URL('../../public/models/bmw-e30/m3-e30.obj.gzip', import.meta.url);

test('the packed car model unpacks with every wheel and brake', async () => {
  const model = await gunzipText(readFileSync(MODEL));
  for (const corner of ['FL', 'FR', 'RL', 'RR']) {
    assert.match(model, new RegExp(`^o ${corner}wheel`, 'm'));
    assert.match(model, new RegExp(`^o ${corner}brake`, 'm'));
  }
});
