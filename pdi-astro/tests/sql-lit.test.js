import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lit, litLista } from '../../api/_sqlLit.mjs';

test('lit escapa comillas y no interpola', () => {
  assert.equal(lit(`O'Brien "x"`), '"O\'Brien \\"x\\""');
  assert.equal(lit(''), 'NONE');
  assert.equal(lit(null), 'NONE');
  assert.equal(lit(0), '0');
  assert.equal(lit(false), 'false');
});

test('litLista nunca devuelve una lista abierta', () => {
  assert.equal(litLista(['a', 'b']), '["a", "b"]');
  assert.equal(litLista([]), '[]');
  assert.equal(litLista(null), '[]');
});
