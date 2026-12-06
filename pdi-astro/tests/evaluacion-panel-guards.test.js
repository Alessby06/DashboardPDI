import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('el selector de caso vive en el encabezado, no en una barra aparte', () => {
  const panel = leer('src/components/EvaluacionPanel.astro');
  assert.doesNotMatch(panel, /eval-case-bar/);
  assert.match(panel, /eval-head-tools[\s\S]{0,400}evalCasoSelect/);
  assert.match(panel, /evalCaseStatus" class="pdi-sr-only"/);

  const css = leer('src/styles/views-evaluacion.css');
  assert.doesNotMatch(css, /\.eval-case-bar/);
  assert.match(css, /\.eval-case-picker select \{/);
});

test('el asistente marca el progreso y lleva al primer paso pendiente', () => {
  const vista = leer('src/scripts/views/EvaluacionView.js');
  assert.match(vista, /estadoSecciones\(this\.datos\)/);
  assert.match(vista, /class="eval-step.*is-done/);
  assert.match(vista, /Faltan datos para enviar:/);
  assert.match(vista, /this\.paso = indice/);
});
