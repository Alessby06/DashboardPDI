import assert from 'node:assert/strict';
import test from 'node:test';
import { asistentesDeSesion, estadisticasSesiones, estadoSesiones, filtrarSesiones, sedesDeSesiones } from '../src/scripts/utils/sesionesVista.js';

const sesionesStats = [
  { asistentes: [{ codigo: 'V1' }, { codigo: 'V2' }], participantesAdultos: 0, canastasDonadas: 5, legado: false },
  { asistentes: [], participantesAdultos: 3, canastasDonadas: 2, legado: false },
  { asistentes: [{ codigo: 'V9' }], participantesAdultos: 0, canastasDonadas: 99, legado: true },
];

test('asistentesDeSesion usa el detalle nominal o el total de adultos', () => {
  assert.equal(asistentesDeSesion(sesionesStats[0]), 2);
  assert.equal(asistentesDeSesion(sesionesStats[1]), 3);
  assert.equal(asistentesDeSesion({}), 0);
});

test('estadisticasSesiones suma sesiones, asistencias y canastas sin legado', () => {
  assert.deepEqual(estadisticasSesiones(sesionesStats), { total: 2, asistencias: 5, canastas: 7 });
});

const sesiones = [
  { id: 's1', fecha: '2026-10-01', sede: 'Comas', distrito: 'Comas', tematica: 'Higiene', facilitadorNombre: 'Ana', asistentes: [{ codigo: 'V1' }], participantesAdultos: 1, canastasDonadas: 2, legado: false },
  { id: 's2', fecha: '2026-10-03', sede: 'Carabayllo', distrito: 'Carabayllo', tematica: 'Malnutrición', facilitadorNombre: 'Luis', asistentes: [], participantesAdultos: 4, canastasDonadas: 3, legado: false },
  { id: 's3', fecha: '2026-10-02', sede: 'Comas', distrito: 'Comas', tematica: 'Lactancia', facilitadorNombre: 'Ana', asistentes: [{ codigo: 'V2' }, { codigo: 'V3' }], participantesAdultos: 2, canastasDonadas: 1, legado: false },
  { id: 'legado', fecha: '2025-01-01', sede: 'Comas', tematica: 'Viejo', asistentes: [{ codigo: 'V9' }], canastasDonadas: 99, legado: true },
];

test('filtrarSesiones busca sin tildes y ordena por fecha reciente', () => {
  const filtros = { q: 'malnutricion', sede: 'all', orden: 'reciente' };
  assert.deepEqual(filtrarSesiones(sesiones, filtros).map((s) => s.id), ['s2']);
});

test('filtrarSesiones filtra por sede y ordena por asistentes', () => {
  const filtros = { q: '', sede: 'Comas', orden: 'asistentes' };
  assert.deepEqual(filtrarSesiones(sesiones, filtros).map((s) => s.id), ['s3', 's1']);
});

test('sedesDeSesiones excluye legado y ordena A-Z', () => {
  assert.deepEqual(sedesDeSesiones(sesiones), ['Carabayllo', 'Comas']);
});

test('estadoSesiones distingue vacio, sin coincidencias y lista', () => {
  assert.equal(estadoSesiones([], { q: '', sede: 'all', orden: 'reciente' }), 'vacio');
  assert.equal(estadoSesiones(sesiones, { q: 'no-existe', sede: 'all', orden: 'reciente' }), 'sin-coincidencias');
  assert.equal(estadoSesiones(sesiones, { q: '', sede: 'all', orden: 'reciente' }), 'lista');
});
