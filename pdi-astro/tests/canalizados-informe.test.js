import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

// El cierre de un caso canalizado depende del informe social. El controlador
// ya rechaza el cierre sin informe; la tarjeta debe decir lo mismo antes de
// que el usuario pulse un botón que va a fallar.
test('Canalizados pide el informe antes de cerrar', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  const inicio = vista.indexOf('} else if (c.etapa === "canalizado") {');
  const fin = vista.indexOf('} else if (c.etapa === "cerrado") {', inicio);
  assert.ok(inicio > 0 && fin > inicio);

  const bloque = vista.slice(inicio, fin);
  assert.match(bloque, /const tieneInforme = Boolean\(c\.informeSocial\)/);
  assert.match(bloque, /abrirInformeDeCaso/);
  assert.match(bloque, /disabled title="Primero redacta el informe de cierre"/);
  assert.match(bloque, /kanban-card-locked-hint/);
  assert.match(bloque, /Redactar informe de cierre/);
  assert.match(bloque, /Ver informe de cierre/);
});

test('el informe se puede abrir desde la tarjeta sin pasar por el drawer', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  assert.match(vista, /abrirInformeDeCaso\(casoId\) \{/);
  assert.match(vista, /this\._activeCaso = caso;\s*return this\.abrirInformeSocial\(\);/);
});

// La evaluación aprobada sigue existiendo cuando el caso pasa a Canalizado o
// Cerrado. Antes solo se podía abrir en la etapa Evaluación; ahora se consulta
// en modo lectura sin volver a habilitar el instrumento.
test('la evaluación aprobada se consulta también fuera de Evaluación', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  const inicio = vista.indexOf('abrirEvaluacionCaso() {');
  const fin = vista.indexOf('/** Llena el selector', inicio);
  assert.ok(inicio > 0 && fin > inicio);

  const bloque = vista.slice(inicio, fin);
  assert.match(bloque, /const tieneEvaluacion = Boolean\(caso\.evaluacion\?\.id \|\| caso\.evaluacion\?\.puntajeTotal != null\)/);
  assert.match(bloque, /caso\.etapa !== 'evaluacion' && !tieneEvaluacion/);
  assert.doesNotMatch(bloque, /Reabre el caso antes de crear/);
});

test('el drawer de Canalizados ofrece Ver evaluación', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  const inicio = vista.indexOf('} else if (caso.etapa === "canalizado") {');
  const fin = vista.indexOf('} else if (caso.etapa === "cerrado") {', inicio);
  assert.ok(inicio > 0 && fin > inicio);

  const bloque = vista.slice(inicio, fin);
  assert.match(bloque, /tieneEvaluacion/);
  assert.match(bloque, /Ver evaluación/);
  assert.match(bloque, /abrirEvaluacionDeCaso/);
});
