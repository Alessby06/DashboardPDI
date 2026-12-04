import assert from 'node:assert/strict';
import test from 'node:test';
import { asistentesDeSesion, estadisticasSesiones } from '../src/scripts/utils/sesionesVista.js';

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
