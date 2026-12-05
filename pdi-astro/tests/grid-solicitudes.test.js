import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('las colas de Autorizaciones y Mis solicitudes usan la misma grilla', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  assert.ok((vista.match(/auth-queue-list/g) || []).length >= 2, 'Autorizaciones y Mis solicitudes deben compartir la lista');

  const css = leer('src/styles/views-social.css');
  const inicio = css.indexOf('.auth-queue-list {');
  const bloque = css.slice(inicio, css.indexOf('}', inicio) + 1);
  assert.match(bloque, /display: grid/);
  assert.match(bloque, /repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(bloque, /align-items: stretch/);
});

test('la tarjeta expandida ocupa la fila completa', () => {
  const css = leer('src/styles/views-social.css');
  assert.match(css, /\.auth-q-card\.is-expanded \{\s*grid-column: 1 \/ -1;/);
});

test('la grilla baja a dos y una columna', () => {
  const css = leer('src/styles/views-social.css');
  assert.match(css, /@media \(max-width: 1279px\) \{\s*\.auth-queue-list \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(css, /@media \(max-width: 720px\) \{\s*\.auth-queue-list \{\s*grid-template-columns: 1fr;/);
});
