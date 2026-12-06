import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('los chips heredados comparten el estilo de Padrón', () => {
  const css = leer('src/styles/views-comun.css');
  assert.match(css, /\.active-filter-chip \{[\s\S]*?border-radius: var\(--radius-full\)/);
  assert.match(css, /\.active-filter-chip \.chip-remove \{[\s\S]*?width: 24px;/);
  assert.match(css, /\.active-filter-chip \.chip-remove:hover/);
});

test('la x nativa de los buscadores se viste como la de Padrón', () => {
  const css = leer('src/styles/views-comun.css');
  assert.match(css, /\.audit-search-input::-webkit-search-cancel-button/);
  assert.match(css, /width: 22px;/);
  assert.match(css, /background-image: url\("data:image\/svg\+xml/);
});

test('quitar el chip de búsqueda limpia también el input', () => {
  const puente = leer('src/scripts/ui/filtrosBusqueda.js');
  assert.match(puente, /data-auth-clear-chip="q"/);
  assert.match(puente, /data-mis-clear-chip="q"/);
  assert.match(puente, /input\.value = ""/);
  assert.match(puente, /new Event\("input", \{ bubbles: true \}\)/);

  const globals = leer('src/scripts/core/legacy-globals.js');
  assert.match(globals, /import "\.\.\/ui\/filtrosBusqueda\.js"/);
});

test('Padrón incluye la búsqueda en los filtros aplicados', () => {
  const padron = leer('src/scripts/views/BeneficiariosView.js');
  const inicio = padron.indexOf('_renderActiveChips() {');
  const bloque = padron.slice(inicio, padron.indexOf('_renderFilteredList(', inicio));
  assert.match(bloque, /id: "search"/);
  assert.match(bloque, /Búsqueda:/);
  assert.match(padron, /if \(filterKey === "search"\) this\.clearSearch\(\)/);
});
