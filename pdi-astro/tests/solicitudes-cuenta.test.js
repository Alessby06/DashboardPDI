import assert from 'node:assert/strict';
import test from 'node:test';
import { solicitudesDeCuenta } from '../src/scripts/utils/solicitudesCuenta.js';

const ANA = 'cuenta:ana';
const LUIS = 'cuenta:luis';

const solicitudes = [
  { id: '1', solicitanteId: ANA, solicitadoPor: 'Ana Pérez' },
  { id: '2', solicitanteId: LUIS, solicitadoPor: 'Ana Pérez' },
  { id: '3', solicitanteId: ANA, solicitadoPor: 'Ana María Pérez' },
  { id: '4', solicitadoPor: 'Ana Pérez' },
];

test('filtra por id de cuenta, no por el nombre visible', () => {
  const visibles = solicitudesDeCuenta(solicitudes, ANA);
  assert.deepEqual(visibles.map((s) => s.id), ['1', '3']);
});

test('dos cuentas con el mismo nombre visible no comparten solicitudes', () => {
  const deAna = solicitudesDeCuenta(solicitudes, ANA);
  const deLuis = solicitudesDeCuenta(solicitudes, LUIS);
  assert.deepEqual(deAna.map((s) => s.id), ['1', '3']);
  assert.deepEqual(deLuis.map((s) => s.id), ['2']);
});

test('una solicitud sin id no se atribuye a nadie', () => {
  assert.equal(solicitudesDeCuenta(solicitudes, ANA).some((s) => s.id === '4'), false);
  assert.equal(solicitudesDeCuenta(solicitudes, '').length, 0);
  assert.equal(solicitudesDeCuenta(solicitudes, '   ').length, 0);
});

test('tolera listas ausentes o mal formadas', () => {
  assert.deepEqual(solicitudesDeCuenta(null, ANA), []);
  assert.deepEqual(solicitudesDeCuenta(undefined, ANA), []);
  assert.deepEqual(solicitudesDeCuenta([null, {}, { solicitanteId: ANA }], ANA).length, 1);
});
