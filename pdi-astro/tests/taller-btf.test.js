import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SESIONES_BTF,
  prepararTallerBtf,
  resumenTalleresBtf,
} from '../src/scripts/utils/actividades.js';

test('SESIONES_BTF define las 4 sesiones del ciclo de Buen Trato en Familia', () => {
  assert.equal(SESIONES_BTF.length, 4);
  assert.equal(SESIONES_BTF[0].numero, 1);
  assert.equal(SESIONES_BTF[3].numero, 4);
});

test('prepararTallerBtf deriva distrito, sanea negativos y resume por distrito', () => {
  const r1 = prepararTallerBtf({
    fecha: '2026-11-24',
    sede: 'Año Nuevo',
    aliado: 'Iglesia Alianza Cristiana',
    sesionNumero: 2,
    participantesPadres: 18,
    familiasPadron: 12,
    responsable: 'Lic. Ana Social',
  });

  assert.equal(r1.distrito, 'Comas');
  assert.equal(r1.sesionNumero, 2);
  assert.equal(r1.sesionTitulo, 'Disciplina sin Violencia');

  const r2 = prepararTallerBtf({
    fecha: '2026-11-24',
    sede: 'El Progreso',
    sesionNumero: 99,
    participantesPadres: -5,
    familiasPadron: 4,
  });

  assert.equal(r2.distrito, 'Carabayllo');
  assert.equal(r2.sesionNumero, 4);
  assert.equal(r2.participantesPadres, 0);

  const resumen = resumenTalleresBtf([r1, r2]);
  assert.equal(resumen.comas, 18);
  assert.equal(resumen.carabayllo, 0);
  assert.equal(resumen.totalSesiones, 2);
  assert.equal(resumen.totalPadres, 18);
  assert.equal(resumen.totalFamilias, 16);
});
