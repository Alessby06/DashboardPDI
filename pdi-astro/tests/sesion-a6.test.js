import test from 'node:test';
import assert from 'node:assert/strict';

import {
  consultaCrearSesion,
  normalizarLugares,
  mapearSesiones,
} from '../src/scripts/core/consultasSesion.js';

test('la creación de sesión es una transacción con asistencia nominal', () => {
  const ql = consultaCrearSesion();
  assert.match(ql, /BEGIN TRANSACTION/);
  assert.match(ql, /CREATE ONLY sesion/);
  assert.match(ql, /FOR \$a IN \$asistentes/);
  assert.match(ql, /CREATE sesion_asistencia/);
  assert.match(ql, /sesion_id: \$s\.id/);
  assert.match(ql, /COMMIT TRANSACTION/);
});

test('los lugares se separan por coma y se descartan vacíos', () => {
  assert.deepEqual(normalizarLugares('A, B,, C '), ['A', 'B', 'C']);
  assert.deepEqual(normalizarLugares(''), []);
});

test('las asistencias se agrupan por sesión', () => {
  const sesiones = mapearSesiones(
    [{
      id: 'sesion:1',
      tipo: 'capacitacion',
      fecha: '2026-12-03T12:00:00Z',
      sede: 'Año Nuevo',
      distrito: 'Comas',
      tematica: 'Higiene',
      participantes_adultos: 3,
      canastas_donadas: 2,
      legado: false,
    }],
    [
      { sesion_id: 'sesion:1', voluntario_id: 'voluntario:a', voluntario_codigo: 'VOL-1' },
      { sesion_id: 'sesion:1', voluntario_id: 'voluntario:b', voluntario_codigo: 'VOL-2' },
    ],
  );

  assert.equal(sesiones.length, 1);
  assert.equal(sesiones[0].fecha, '2026-12-03');
  assert.equal(sesiones[0].canastasDonadas, 2);
  assert.deepEqual(sesiones[0].asistentes.map((a) => a.codigo), ['VOL-1', 'VOL-2']);
});

test('una sesión sin asistencias no inventa voluntarias', () => {
  const sesiones = mapearSesiones([{ id: 'sesion:2', tematica: 'Otra' }], []);
  assert.deepEqual(sesiones[0].asistentes, []);
  assert.equal(sesiones[0].fecha, '');
});
