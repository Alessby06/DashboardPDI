import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Guardas de la costura entre la página, el drawer y el padrón. No sustituyen
// la prueba de navegador; evitan que un refactor borre las piezas clave.
const RAIZ = new URL('../src/', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, RAIZ), 'utf8');

test('ExpedienteView separa resolución de URL y pintado', () => {
  const view = leer('scripts/views/ExpedienteView.js');
  assert.match(view, /_leerSolicitud\s*\(/);
  assert.match(view, /_resolverSolicitud\s*\(/);
  assert.match(view, /_pintarSinExpediente\s*\(/);
  assert.match(view, /_pintarUsuario\s*\(/);
  assert.match(view, /_repintar\s*\(/);
});
