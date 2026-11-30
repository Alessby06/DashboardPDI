import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elegirEvaluacionFlujo, elegirEvaluacionVigente } from '../src/scripts/utils/evaluacionVigente.js';

const ev = (id, opciones = {}) => ({
  id,
  persona_id: opciones.persona ?? 'persona:p1',
  caso_id: opciones.caso ?? '',
  fecha_evaluacion: opciones.fecha ?? '2026-01-01T00:00:00Z',
  estado: opciones.estado ?? 'aprobada',
  activo: opciones.activo ?? true,
});

test('prefiere la evaluación del caso aunque haya una de persona más nueva', () => {
  const personaNueva = ev('persona-nueva', { fecha: '2026-03-01T00:00:00Z' });
  const casoVieja = ev('caso-vieja', { caso: 'caso_social:c1', fecha: '2026-01-01T00:00:00Z' });
  assert.equal(elegirEvaluacionVigente([personaNueva, casoVieja], 'persona:p1', 'caso_social:c1').id, 'caso-vieja');
});

test('entre dos evaluaciones del mismo caso elige la más reciente', () => {
  const vieja = ev('caso-vieja', { caso: 'caso_social:c1', fecha: '2026-01-01T00:00:00Z' });
  const nueva = ev('caso-nueva', { caso: 'caso_social:c1', fecha: '2026-02-01T00:00:00Z' });
  assert.equal(elegirEvaluacionVigente([vieja, nueva], 'persona:p1', 'caso_social:c1').id, 'caso-nueva');
});

test('no usa la evaluación de otro caso; cae a la de persona sin caso', () => {
  const otroCaso = ev('otro-caso', { caso: 'caso_social:c2', fecha: '2026-03-01T00:00:00Z' });
  const soloPersona = ev('solo-persona', { fecha: '2026-01-01T00:00:00Z' });
  assert.equal(elegirEvaluacionVigente([otroCaso, soloPersona], 'persona:p1', 'caso_social:c1').id, 'solo-persona');
});

test('normaliza los identificadores con corchetes angulares', () => {
  const conCorchetes = ev('con-corchetes', { caso: 'caso_social:⟨c1⟩', fecha: '2026-01-01T00:00:00Z' });
  assert.equal(elegirEvaluacionVigente([conCorchetes], 'persona:p1', 'caso_social:c1').id, 'con-corchetes');
});

test('ignora evaluaciones inactivas o no aprobadas', () => {
  const inactiva = ev('inactiva', { caso: 'caso_social:c1', activo: false });
  const rechazada = ev('rechazada', { caso: 'caso_social:c1', estado: 'rechazada' });
  const persona = ev('persona', { fecha: '2026-01-01T00:00:00Z' });
  assert.equal(elegirEvaluacionVigente([inactiva, rechazada, persona], 'persona:p1', 'caso_social:c1').id, 'persona');
});

test('sin evaluación del caso ni de la persona devuelve null', () => {
  const otroCaso = ev('otro-caso', { caso: 'caso_social:c2' });
  assert.equal(elegirEvaluacionVigente([otroCaso], 'persona:p1', 'caso_social:c1'), null);
});

test('entre evaluaciones de persona elige la más reciente', () => {
  const vieja = ev('persona-vieja', { fecha: '2026-01-01T00:00:00Z' });
  const nueva = ev('persona-nueva', { fecha: '2026-04-01T00:00:00Z' });
  assert.equal(elegirEvaluacionVigente([vieja, nueva], 'persona:p1', 'caso_social:c1').id, 'persona-nueva');
});

test('no mezcla evaluaciones de otra persona', () => {
  const otraPersona = ev('otra-persona', { persona: 'persona:p2', caso: 'caso_social:c1' });
  assert.equal(elegirEvaluacionVigente([otraPersona], 'persona:p1', 'caso_social:c1'), null);
});

test('el riel usa la evaluación más reciente del caso, sea cual sea su estado', () => {
  const borrador = ev('borrador', { caso: 'caso_social:c1', estado: 'borrador', fecha: '2026-01-01T00:00:00Z' });
  const enviada = ev('enviada', { caso: 'caso_social:c1', estado: 'enviada', fecha: '2026-02-01T00:00:00Z' });
  const rechazada = ev('rechazada', { caso: 'caso_social:c1', estado: 'rechazada', fecha: '2026-03-01T00:00:00Z' });

  assert.equal(elegirEvaluacionFlujo([borrador, enviada, rechazada], 'persona:p1', 'caso_social:c1').id, 'rechazada');
});

test('el riel no toma evaluaciones de persona, de otro caso ni inactivas', () => {
  const soloPersona = ev('solo-persona', { fecha: '2026-05-01T00:00:00Z' });
  const otroCaso = ev('otro-caso', { caso: 'caso_social:c2', fecha: '2026-05-01T00:00:00Z' });
  const inactiva = ev('inactiva', { caso: 'caso_social:c1', activo: false, fecha: '2026-05-01T00:00:00Z' });
  const delCaso = ev('del-caso', { caso: 'caso_social:c1', estado: 'borrador', fecha: '2026-01-01T00:00:00Z' });

  assert.equal(
    elegirEvaluacionFlujo([soloPersona, otroCaso, inactiva, delCaso], 'persona:p1', 'caso_social:c1').id,
    'del-caso',
  );
});

test('el riel devuelve null sin caso', () => {
  const delCaso = ev('del-caso', { caso: 'caso_social:c1' });
  assert.equal(elegirEvaluacionFlujo([delCaso], 'persona:p1', ''), null);
});
