import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  DIAS,
  HORAS,
  formatearDisponibilidad,
  parseDisponibilidad,
  rangoDisponibilidadValido,
} from '../src/scripts/utils/disponibilidad.js';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('parseDisponibilidad lee un rango de días y horas con AM/PM', () => {
  assert.deepEqual(parseDisponibilidad('Lunes a Viernes (7:00 - 10:30 AM)'), {
    diaInicio: 0, diaFin: 4, horaInicio: '07:00', horaFin: '10:30',
  });
  assert.deepEqual(parseDisponibilidad('Lunes a Lunes (8:00 AM - 12:30 PM)'), {
    diaInicio: 0, diaFin: 0, horaInicio: '08:00', horaFin: '12:30',
  });
  assert.deepEqual(parseDisponibilidad('Sábado a Domingo (2:00 PM - 6:00 PM)'), {
    diaInicio: 5, diaFin: 6, horaInicio: '14:00', horaFin: '18:00',
  });
});

test('parseDisponibilidad infiere el meridiano que falta', () => {
  assert.deepEqual(parseDisponibilidad('Miércoles a Viernes (11:00 - 1:30 PM)'), {
    diaInicio: 2, diaFin: 4, horaInicio: '11:00', horaFin: '13:30',
  });
  assert.deepEqual(parseDisponibilidad('Lunes a Martes (7:00 - 10:30 AM)'), {
    diaInicio: 0, diaFin: 1, horaInicio: '07:00', horaFin: '10:30',
  });
});

test('parseDisponibilidad devuelve null para textos libres o incompletos', () => {
  assert.equal(parseDisponibilidad('Disponibilidad estándar'), null);
  assert.equal(parseDisponibilidad('Lunes a Viernes'), null);
  assert.equal(parseDisponibilidad(''), null);
});

test('formatearDisponibilidad produce el texto que guarda la ficha', () => {
  assert.equal(
    formatearDisponibilidad({ diaInicio: 0, diaFin: 4, horaInicio: '07:00', horaFin: '10:30' }),
    'Lunes a Viernes (7:00 AM - 10:30 AM)',
  );
  assert.equal(
    formatearDisponibilidad({ diaInicio: 5, diaFin: 6, horaInicio: '14:00', horaFin: '18:00' }),
    'Sábado a Domingo (2:00 PM - 6:00 PM)',
  );
  assert.equal(
    formatearDisponibilidad({ diaInicio: 0, diaFin: 0, horaInicio: '00:00', horaFin: '12:00' }),
    'Lunes a Lunes (12:00 AM - 12:00 PM)',
  );
});

test('rangoDisponibilidadValido exige días ordenados y hora final posterior', () => {
  assert.equal(rangoDisponibilidadValido({ diaInicio: 0, diaFin: 4, horaInicio: '08:00', horaFin: '12:00' }), true);
  assert.equal(rangoDisponibilidadValido({ diaInicio: 4, diaFin: 0, horaInicio: '08:00', horaFin: '12:00' }), false);
  assert.equal(rangoDisponibilidadValido({ diaInicio: 0, diaFin: 4, horaInicio: '12:00', horaFin: '08:00' }), false);
  assert.equal(rangoDisponibilidadValido({ diaInicio: 0, diaFin: 4, horaInicio: '08:00', horaFin: '08:00' }), false);
  assert.equal(DIAS.length, 7);
  assert.equal(HORAS.length, 48);
  assert.equal(HORAS[0], '00:00');
  assert.equal(HORAS[14], '07:00');
  assert.equal(HORAS[21], '10:30');
});

test('la ficha de lectura no ofrece registrar capacitación', () => {
  const modales = leer('src/components/GlobalModals.astro');
  assert.doesNotMatch(modales, /btnFichaVolRegistrarCap/);
  assert.doesNotMatch(modales, /<input type="time" id="volDispHora/);
  for (const id of [
    'volDispDiaInicio', 'volDispDiaFin', 'volDispHoraInicio', 'volDispHoraFin', 'volInputDisponibilidad',
  ]) {
    assert.match(modales, new RegExp(`id="${id}"`));
  }
});

test('la vista pinta y valida el rango de disponibilidad', () => {
  const vista = leer('src/scripts/views/VoluntariadosView.js');
  assert.match(vista, /_pintarDisponibilidad/);
  assert.match(vista, /_actualizarDisponibilidad/);
  assert.match(vista, /formatearDisponibilidad/);
});
