import test from 'node:test';
import assert from 'node:assert/strict';
import { hoyLocal, diaDeValor } from '../src/scripts/utils/fechaLocal.js';

test('hoyLocal usa el día de Lima a medianoche UTC', () => {
  // 2026-11-03T02:30Z = 2 nov 21:30 en Lima
  const d = new Date('2026-11-03T02:30:00Z');
  assert.equal(hoyLocal(d), '2026-11-02');
  assert.equal(hoyLocal(new Date('2026-11-03T05:00:00Z')), '2026-11-03');
});

test('diaDeValor respeta un YYYY-MM-DD tal cual', () => {
  assert.equal(diaDeValor('2026-12-05'), '2026-12-05');
  assert.equal(diaDeValor(''), '');
});
