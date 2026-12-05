import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('padrón y voluntariados ofrecen baja en Acciones como colaboradores', () => {
  const padron = leer('src/scripts/views/BeneficiariosView.js');
  const voluntariados = leer('src/scripts/views/VoluntariadosView.js');
  const css = leer('src/styles/views-comun.css');

  assert.match(padron, /window\.eliminarBeneficiario/);
  assert.match(padron, /row-action--danger/);
  assert.match(padron, /BeneficiarioModel\.delete\(/);
  assert.match(padron, /_vista !== "archivo"/);

  assert.match(voluntariados, /window\.eliminarVoluntario/);
  assert.match(voluntariados, /row-action--danger/);
  assert.match(voluntariados, /VoluntarioModel\.delete\(/);

  assert.match(css, /\.row-action--danger:hover/);
  assert.match(css, /var\(--text-danger\)/);
});

test('la columna Acciones reserva ancho para los tres botones', () => {
  const padronCss = leer('src/styles/views-padron.css');
  const volCss = leer('src/styles/views-voluntariados.css');

  // Tres botones de 30 px, dos huecos de 6 y el padding de la celda: 130 px.
  // Con un 9 % / 10 % el tercero se recortaba por debajo de 1600 px.
  const comun = leer('src/styles/views-comun.css');
  assert.match(comun, /\.data-table\.data-table--acciones td:last-child \{[\s\S]*?width: 132px;/);
  assert.match(leer('src/pages/padron.astro'), /<table class="data-table data-table--acciones"/);
  assert.match(leer('src/pages/voluntariados.astro'), /data-table--acciones/);
  assert.match(padronCss, /#tablaBeneficiarios\s*\{[^}]*min-width:\s*940px/s);

  // La identidad necesita ~185 px para «código • DNI»: con menos, el DNI se
  // cortaba en la primera columna.
  assert.match(padronCss, /#tablaBeneficiarios thead th:nth-child\(1\)\s*\{\s*width:\s*27\.5%/);
  assert.match(volCss, /#cardVoluntariosPadron \.data-table tbody td:nth-child\(1\)\s*\{\s*width:\s*27\.5%/);
});
