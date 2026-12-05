import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('las tablas con tres acciones usan el contrato compartido', () => {
  const padron = leer('src/pages/padron.astro');
  const voluntariados = leer('src/pages/voluntariados.astro');
  const salud = leer('src/pages/salud.astro');
  const css = leer('src/styles/views-comun.css');

  assert.match(padron, /<table class="data-table data-table--acciones" id="tablaBeneficiarios">/);
  assert.equal((voluntariados.match(/data-table--acciones/g) || []).length, 1);
  assert.equal((salud.match(/data-table--acciones/g) || []).length, 1);

  // Tres botones de 30 px + dos huecos de 6 + padding de 14 por lado = 130.
  assert.match(css, /\.data-table\.data-table--acciones th:last-child/);
  assert.match(css, /\.data-table\.data-table--acciones td:last-child/);
  assert.match(css, /\.data-table\.data-table--acciones td:last-child \{[\s\S]*?width: 132px;/);
  assert.match(css, /\.data-table\.data-table--acciones td:last-child \{[\s\S]*?min-width: 132px;/);
});
