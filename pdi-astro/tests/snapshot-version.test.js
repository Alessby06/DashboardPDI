import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { guardarSnapshot, leerSnapshot } from '../src/scripts/core/snapshot.js';
import { VERSION_DATOS } from '../src/scripts/core/cache.js';

const CLAVE = 'pdi_snapshot_v1';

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

const DATOS = {
  beneficiarios: [],
  sedes: [],
  casos: [{ _casoId: 'caso_social:c1', evaluacion: { id: 'eval-1' } }],
  voluntarios: [],
  retirados: [],
  asistencia: {},
};

beforeEach(() => {
  const local = almacen();
  const sesion = almacen();
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: sesion, configurable: true });
  local.setItem('pdi_usuario_login', 'admin');
  local.setItem('pdi_active_role', 'admin');
  local.setItem('pdi_usuario_sedes', '[]');
});

test('el snapshot guarda la versión actual del contrato', () => {
  guardarSnapshot(DATOS);
  const crudo = JSON.parse(localStorage.getItem(CLAVE));
  assert.equal(crudo.v, VERSION_DATOS);
  assert.equal(crudo.datos.casos[0].evaluacion.id, 'eval-1');
});

test('un snapshot de la versión anterior no se aplica', () => {
  guardarSnapshot(DATOS);
  const crudo = JSON.parse(localStorage.getItem(CLAVE));
  crudo.v = VERSION_DATOS - 1;
  localStorage.setItem(CLAVE, JSON.stringify(crudo));

  assert.equal(leerSnapshot(), null);
});

test('un snapshot del contrato actual se aplica', () => {
  guardarSnapshot(DATOS);
  const snap = leerSnapshot();
  assert.equal(snap.v, VERSION_DATOS);
  assert.equal(snap.datos.casos[0].evaluacion.id, 'eval-1');
});

test('un snapshot incompleto se descarta', () => {
  guardarSnapshot({ ...DATOS, casos: null });
  assert.equal(leerSnapshot(), null);
});
