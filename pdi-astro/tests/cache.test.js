import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  CLAVES_DATOS,
  TTL,
  VERSION_DATOS,
  guardarCache,
  leerCache,
  guardarCacheSesion,
  leerCacheSesion,
  borrarCachesSesionPrefijo,
} from '../src/scripts/core/cache.js';

function almacen() {
  const mapa = new Map();
  return {
    getItem: (clave) => (mapa.has(clave) ? mapa.get(clave) : null),
    setItem: (clave, valor) => mapa.set(clave, String(valor)),
    removeItem: (clave) => mapa.delete(clave),
    key: (indice) => [...mapa.keys()][indice] ?? null,
    get length() { return mapa.size; },
    _mapa: mapa,
  };
}

beforeEach(() => {
  const local = almacen();
  const sesion = almacen();
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: sesion, configurable: true });
  local.setItem('pdi_usuario_login', 'admin');
  local.setItem('pdi_active_role', 'admin');
  local.setItem('pdi_usuario_sedes', '[]');
});

test('limpiarSnapshot borra los espejos que vivían fuera del prefijo', async () => {
  const { limpiarSnapshot } = await import('../src/scripts/core/snapshot.js');
  for (const clave of CLAVES_DATOS) localStorage.setItem(clave, '{"v":5}');
  sessionStorage.setItem('pdi_cache_v1:expediente:persona:1', '{}');

  limpiarSnapshot();

  for (const clave of CLAVES_DATOS) {
    assert.equal(localStorage.getItem(clave), null, `${clave} quedó viva tras limpiar`);
  }
  assert.equal(sessionStorage.getItem('pdi_cache_v1:expediente:persona:1'), null);
  assert.equal(localStorage.getItem('pdi_usuario_login'), 'admin', 'la sesión no es caché');
});

test('guarda y lee una copia con el alcance actual', () => {
  guardarCache('cuentas', [{ usuario: 'ana' }], { ttlMs: TTL.cuentas });
  assert.deepEqual(leerCache('cuentas', { ttlMs: TTL.cuentas }), [{ usuario: 'ana' }]);
});

test('una copia con la versión anterior del contrato se descarta', () => {
  guardarCache('cuentas', [{ usuario: 'ana' }], { ttlMs: TTL.cuentas });
  const clave = 'pdi_cache_v1:cuentas';
  const crudo = JSON.parse(localStorage.getItem(clave));
  crudo.v = VERSION_DATOS - 1;
  localStorage.setItem(clave, JSON.stringify(crudo));

  assert.equal(leerCache('cuentas', { ttlMs: TTL.cuentas }), null);
});

test('una sola copia: la escritura principal retira la duplicada de sesión', () => {
  sessionStorage.setItem('pdi_cache_v1:cuentas', '{"viejo":true}');
  guardarCache('cuentas', [{ usuario: 'ana' }], { ttlMs: TTL.cuentas });

  assert.ok(localStorage.getItem('pdi_cache_v1:cuentas'));
  assert.equal(sessionStorage.getItem('pdi_cache_v1:cuentas'), null);
});

test('si el almacenamiento principal falla, se usa el de sesión', () => {
  localStorage.setItem = () => { throw new Error('cuota'); };
  guardarCache('cuentas', [{ usuario: 'ana' }], { ttlMs: TTL.cuentas });

  assert.equal(localStorage.getItem('pdi_cache_v1:cuentas'), null);
  assert.ok(sessionStorage.getItem('pdi_cache_v1:cuentas'));
  assert.deepEqual(leerCache('cuentas', { ttlMs: TTL.cuentas }), [{ usuario: 'ana' }]);
});

test('una copia vencida no se sirve salvo que se pida explícitamente', () => {
  guardarCache('bitacora', [{ id: 1 }], { ttlMs: 10 });
  const clave = 'pdi_cache_v1:bitacora';
  const crudo = JSON.parse(localStorage.getItem(clave));
  crudo.ts = Date.now() - 60_000;
  localStorage.setItem(clave, JSON.stringify(crudo));

  assert.equal(leerCache('bitacora', { ttlMs: 10 }), null);
  assert.deepEqual(
    leerCache('bitacora', { ttlMs: 10, permitirVencido: true }),
    [{ id: 1 }],
  );
});

test('cambiar de rol descarta la copia', () => {
  guardarCache('cuentas', [{ usuario: 'ana' }], { ttlMs: TTL.cuentas });
  localStorage.setItem('pdi_active_role', 'social');
  assert.equal(leerCache('cuentas', { ttlMs: TTL.cuentas }), null);
});

test('la caché de sesión vive solo en sessionStorage', () => {
  guardarCacheSesion('expediente:ana', { id: 'ana' }, { ttlMs: TTL.expediente });
  assert.equal(localStorage.getItem('pdi_cache_v1:expediente:ana'), null);
  assert.deepEqual(leerCacheSesion('expediente:ana', { ttlMs: TTL.expediente }), { id: 'ana' });
});

test('el TTL por familia se usa cuando no se pasa uno', () => {
  guardarCache('bitacora', [{ id: 1 }]);
  const crudo = JSON.parse(localStorage.getItem('pdi_cache_v1:bitacora'));
  assert.equal(crudo.ttlMs, TTL.bitacora);
});

test('borrar por prefijo limpia solo las copias de sesión que coinciden', () => {
  guardarCacheSesion('expediente:ana', { id: 'ana' }, { ttlMs: TTL.expediente });
  guardarCacheSesion('expediente:luis', { id: 'luis' }, { ttlMs: TTL.expediente });
  guardarCacheSesion('otra:ana', { id: 'otra' }, { ttlMs: TTL.expediente });

  borrarCachesSesionPrefijo('expediente:');
  assert.equal(leerCacheSesion('expediente:ana'), null);
  assert.equal(leerCacheSesion('expediente:luis'), null);
  assert.deepEqual(leerCacheSesion('otra:ana'), { id: 'otra' });
});
