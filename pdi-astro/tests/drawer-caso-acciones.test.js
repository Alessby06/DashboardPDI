import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

// El pie del drawer de casos debe cerrar la tarea, no ofrecer un menú de
// módulos. "Ver en Padrón" y la "Evaluación" fija sobraban: la evaluación ya
// vive en la acción contextual de la etapa y, sin solicitud, el botón fijo
// solo mostraba un aviso porque el caso no estaba en Evaluación.
test('el pie del drawer no repite navegación ni módulos', () => {
  const modales = leer('src/components/GlobalModals.astro');
  const pie = modales.slice(
    modales.indexOf('<div class="modal-caso-footer-left">'),
    modales.indexOf('<div id="modalCasoDynamicActions"'),
  );

  assert.doesNotMatch(pie, /btnModalCasoExpediente/);
  assert.doesNotMatch(pie, /btnModalCasoEvaluacion/);
  assert.match(pie, /btnModalCasoImprimir/);
  assert.match(pie, /accion\.imprimir/);
});

test('la evaluación aparece como acción contextual solo en Evaluación', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  const inicio = vista.indexOf('if (tieneSolicitud) {');
  const fin = vista.indexOf('} else if (caso.etapa === "pendiente") {', inicio);
  assert.ok(inicio > 0 && fin > inicio);

  const bloque = vista.slice(inicio, fin);
  assert.match(bloque, /caso\.etapa === "evaluacion" \? this\._accionEvaluacion\(caso\) : null/);
  assert.match(bloque, /abrirEvaluacionDeCaso/);
  assert.match(bloque, /\$\{botonEval\}/);
  assert.doesNotMatch(bloque, /btnModalCasoEvaluacion/);
});
