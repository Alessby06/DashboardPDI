import test from 'node:test';
import assert from 'node:assert/strict';
import { guardarAvisoAcceso, consumirAvisoAcceso } from '../src/scripts/auth/avisoAcceso.js';

function conAlmacen() {
  const datos = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => (datos.has(k) ? datos.get(k) : null),
    setItem: (k, v) => datos.set(k, String(v)),
    removeItem: (k) => datos.delete(k),
  };
}

test('el aviso de acceso se consume una sola vez', () => {
  conAlmacen();
  guardarAvisoAcceso('El rol activo no tiene acceso a Cuentas y acceso.');
  assert.equal(consumirAvisoAcceso(), 'El rol activo no tiene acceso a Cuentas y acceso.');
  assert.equal(consumirAvisoAcceso(), null);
});

test('sin sessionStorage no rompe', () => {
  delete globalThis.sessionStorage;
  assert.doesNotThrow(() => guardarAvisoAcceso('x'));
  assert.equal(consumirAvisoAcceso(), null);
});
