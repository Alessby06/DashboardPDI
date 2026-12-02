// Regla de baja de usuarios: al desactivar a una persona se desactivan todos
// sus casos (incluidos los cerrados) y se cancelan las autorizaciones
// pendientes. La baja es logica: nada se borra.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DB = path.join(AQUI, '..', 'src', 'scripts', 'core', 'db.js');
const fuente = fs.readFileSync(DB, 'utf8');

function cuerpo(fn) {
  const inicio = fuente.indexOf(`export async function ${fn}(`);
  assert.notEqual(inicio, -1, `No se encontro ${fn} en db.js`);
  const siguiente = fuente.indexOf('export async function ', inicio + 1);
  return fuente.slice(inicio, siguiente === -1 ? fuente.length : siguiente);
}

const baja = cuerpo('darBajaBeneficiario');
const reactivacion = cuerpo('reactivarBeneficiario');

test('la baja desactiva los casos, tambien los cerrados', () => {
  assert.match(baja, /UPDATE caso_social SET activo = false/);
  // Sin filtro de etapa: un caso resuelto tambien sale del tablero.
  const bloque = baja.slice(baja.indexOf('UPDATE caso_social'), baja.indexOf('UPDATE caso_social') + 120);
  assert.doesNotMatch(bloque, /etapa/);
});

test('la baja cancela solicitudes y evaluaciones pendientes con motivo', () => {
  assert.match(baja, /UPDATE solicitud_caso[\s\S]*?estado = 'rechazada'/);
  assert.match(baja, /estado = 'pendiente'/);
  assert.match(baja, /UPDATE evaluacion_socioeconomica[\s\S]*?estado = 'rechazada'/);
  assert.match(baja, /estado = 'enviada'/);
  assert.match(baja, /Cancelada por baja del usuario\./);
});

test('la baja no borra nada fisicamente', () => {
  assert.doesNotMatch(baja, /\bDELETE\b/);
});

test('reactivar no reabre los casos dados de baja', () => {
  assert.doesNotMatch(reactivacion, /UPDATE caso_social/);
});
