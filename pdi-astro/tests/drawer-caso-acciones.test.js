import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

// El detalle del caso es una ficha de lectura: las acciones viven en la
// tarjeta del Kanban y en la bandeja de Autorizaciones. El pie duplicaba esos
// botones y se retiró; la evaluación se consulta desde su puntaje.
test('el drawer no tiene pie de acciones', () => {
  const modales = leer('src/components/GlobalModals.astro');
  const bloque = modales.slice(
    modales.indexOf('id="modalDetalleCasoSocial"'),
    modales.indexOf('id="modalHistorialTamizaje"'),
  );
  assert.doesNotMatch(bloque, /modal-caso-footer/);
  assert.doesNotMatch(bloque, /btnModalCasoImprimir/);
  assert.doesNotMatch(bloque, /modalCasoDynamicActions/);
});

test('el código de la cabecera abre el expediente', () => {
  const modales = leer('src/components/GlobalModals.astro');
  const codigo = modales.slice(
    modales.indexOf('id="modalCasoCodigo"') - 140,
    modales.indexOf('id="modalCasoCodigo"') + 180,
  );
  assert.match(codigo, /<button/);
  assert.match(codigo, /data-pdi-h="h027"/);
  assert.match(codigo, /title="Abrir expediente"/);

  const vista = leer('src/scripts/views/SocialKanbanView.js');
  assert.match(vista, /Abrir expediente de \$\{caso\.codigo/);

  const css = leer('src/styles/views-comun.css');
  assert.match(css, /\.modal-caso-code-link \{/);
  assert.match(css, /@media \(pointer: coarse\)[\s\S]{0,160}min-height: 44px/);

  const handlers = leer('public/js/pdi-inline-handlers.js');
  assert.match(handlers, /h027: function[\s\S]{0,100}openExpedienteFromModal/);
});

test('el puntaje abre la evaluación solo si existe', () => {
  const modales = leer('src/components/GlobalModals.astro');
  const score = modales.slice(
    modales.indexOf('id="modalCasoVulnerabilidadScore"') - 180,
    modales.indexOf('id="modalCasoVulnerabilidadScore"') + 120,
  );
  assert.match(score, /<button/);
  assert.match(score, /data-pdi-h="h028"/);
  assert.match(score, /disabled/);

  const vista = leer('src/scripts/views/SocialKanbanView.js');
  assert.match(vista, /scoreEl\.disabled = puntaje == null/);
  assert.match(vista, /Ver evaluación socioeconómica/);

  const css = leer('src/styles/views-comun.css');
  assert.match(css, /\.modal-caso-score-link \{/);
  assert.match(css, /\.modal-caso-score-link:disabled/);
});

test('el informe de cierre se consulta desde el historial', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  assert.match(vista, /Ver informe de cierre/);
  assert.match(vista, /abrirInformeSocial/);
});
