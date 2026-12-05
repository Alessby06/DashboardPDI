import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  filtrarAutorizaciones,
  sedesAutorizaciones,
  tipoTransicion,
} from '../src/scripts/utils/filtrosAutorizaciones.js';

const leer = (ruta) => readFileSync(new URL(`../src/${ruta}`, import.meta.url), 'utf8');

const FILAS = [
  { key: '1', tipo: 'inicio', usuario: 'Ana Pérez', codigo: 'A-01', sede: 'Año Nuevo', urgencia: 'Alta', solicitante: 'Ruth', dias: 9, fechaOrden: '2026-11-20' },
  { key: '2', tipo: 'canalizacion', usuario: 'Luis Gómez', codigo: 'A-02', sede: 'San Pedro', urgencia: 'Baja', solicitante: 'Miriam', dias: 2, fechaOrden: '2026-11-28' },
  { key: '3', tipo: 'evaluacion', usuario: 'Sofía Rojas', codigo: 'A-03', sede: 'Año Nuevo', urgencia: 'Media', evaluador: 'Ruth', dias: 5, fechaOrden: '2026-11-25' },
  { key: '4', tipo: 'cierre', usuario: 'Diego Torres', codigo: 'A-04', sede: 'Comas', urgencia: 'Media', solicitante: 'Ruth', dias: 1, fechaOrden: '2026-11-30' },
];

test('clasifica las transiciones por tipo', () => {
  assert.equal(tipoTransicion('pendiente', 'evaluacion'), 'inicio');
  assert.equal(tipoTransicion('evaluacion', 'canalizado'), 'canalizacion');
  assert.equal(tipoTransicion('canalizado', 'cerrado'), 'cierre');
  assert.equal(tipoTransicion('evaluacion', 'pendiente'), 'retroceso');
  assert.equal(tipoTransicion('cerrado', 'canalizado'), 'retroceso');
});

test('filtra por tipo, sede y urgencia', () => {
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { tipo: 'inicio' }).map((f) => f.key),
    ['1'],
  );
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { sede: 'Año Nuevo' }).map((f) => f.key),
    ['1', '3'],
  );
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { urgencia: 'Media' }).map((f) => f.key),
    ['3', '4'],
  );
});

test('busca sin tildes por usuario, código o solicitante', () => {
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { q: 'perez' }).map((f) => f.key),
    ['1'],
  );
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { q: 'a-03' }).map((f) => f.key),
    ['3'],
  );
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { q: 'ruth' }).map((f) => f.key),
    ['1', '3', '4'],
  );
});

test('la antigüedad solo aplica a pendientes', () => {
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { antiguedad: '7' }).map((f) => f.key),
    ['1'],
  );
  assert.deepEqual(
    new Set(filtrarAutorizaciones(FILAS, { antiguedad: '7' }, { resueltas: true }).map((f) => f.key)),
    new Set(['1', '2', '3', '4']),
  );
});

test('ordena por antigüedad, urgencia y nombre', () => {
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { orden: 'antiguo' }).map((f) => f.key),
    ['1', '3', '2', '4'],
  );
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { orden: 'urgencia' }).map((f) => f.key),
    ['1', '3', '4', '2'],
  );
  assert.deepEqual(
    filtrarAutorizaciones(FILAS, { orden: 'nombre' }).map((f) => f.key),
    ['1', '4', '2', '3'],
  );
});

test('las sedes salen sin repetir y ordenadas', () => {
  assert.deepEqual(sedesAutorizaciones(FILAS), ['Año Nuevo', 'Comas', 'San Pedro']);
});

test('el panel de filtros sigue el estilo global', () => {
  const vista = leer('scripts/views/SocialKanbanView.js');
  const css = leer('styles/views-social.css');
  // La grilla propia evita depender de una clase global que solo existía aquí.
  assert.match(vista, /auth-filter-grid/);
  assert.doesNotMatch(vista, /class="audit-filter-grid"/);
  const panel = css.slice(css.indexOf('.auth-filter-dropdown .auth-filter-popover'));
  assert.match(panel, /width: min\(540px, 92vw\)/);
  // La superficie del tema, no un blanco fijo que rompía el modo oscuro.
  assert.match(panel, /background: var\(--surface-1\)/);
  assert.doesNotMatch(panel, /--bg-surface/);
});

test('el panel de filtros se despliega y se pliega', () => {
  const vista = leer('scripts/views/SocialKanbanView.js');
  const css = leer('styles/views-social.css');
  const popover = css.slice(css.indexOf('.auth-filter-dropdown .auth-filter-popover'));
  // La entrada usa @starting-style y display discreto, como el panel global.
  assert.match(popover, /@starting-style/);
  assert.match(popover, /display var\(--dur-fast\) allow-discrete/);
  assert.match(popover, /display var\(--dur-norm\) allow-discrete/);
  // El cierre espera al pliegue antes de poner hidden.
  assert.match(vista, /hideTimer = window\.setTimeout/);
  assert.match(vista, /menu\.hidden = true/);
});

test('la bandeja no duplica consultas antes de tener casos', () => {
  const vista = leer('scripts/views/SocialKanbanView.js');
  assert.match(vista, /_mostrarCargandoAutorizaciones/);
  assert.match(vista, /!this\._casosCargados && !\(model\.getAll\?\.\(\) \|\| \[\]\)\.length/);
  assert.match(vista, /Promise\.allSettled\(\[\s*fetchEvaluacionesPendientes\(\),\s*fetchEvaluacionesResueltas\(50\),/);
});
