import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const login = readFileSync(new URL('../src/pages/login.astro', import.meta.url), 'utf8');

test('la recuperación de acceso promete un tiempo estimado y conserva el código', () => {
  assert.match(login, /1 día hábil/i);
  assert.match(login, /id="recCodigo"/);
  assert.match(login, /rec-soporte|mailto:/);
});
