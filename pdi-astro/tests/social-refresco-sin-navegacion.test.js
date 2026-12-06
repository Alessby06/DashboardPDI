import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

// Enviar o resolver una solicitud refresca las subvistas de Social. Ese
// refresco no debe navegar: cuando el rol no tiene acceso a una subvista, el
// render debe salir sin tocar la pestaÃ±a ni lanzar una View Transition.
// Antes llamaba a switchSocialTab('kanban'), que sacaba a la trabajadora social
// de "Mis solicitudes" y se percibÃ­a como una recarga de la pÃ¡gina.
test('refrescar Autorizaciones no cambia de pestaÃ±a', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  const inicio = vista.indexOf('async renderVistaAutorizaciones() {');
  const fin = vista.indexOf('async actualizarBadgeAutorizaciones(', inicio);
  assert.ok(inicio > 0 && fin > inicio);

  const bloque = vista.slice(inicio, fin);
  assert.doesNotMatch(bloque, /switchSocialTab/);
  assert.match(bloque, /rol !== 'coord' && rol !== 'admin'[\s\S]{0,400}return;/);
});

test('refrescar Mis solicitudes no cambia de pestaÃ±a', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  const inicio = vista.indexOf('renderVistaMisSolicitudes() {');
  const fin = vista.indexOf('_bindMisSolicitudes(container) {', inicio);
  assert.ok(inicio > 0 && fin > inicio);

  const bloque = vista.slice(inicio, fin);
  assert.doesNotMatch(bloque, /switchSocialTab/);
  assert.match(bloque, /rol !== "social"[\s\S]{0,400}return;/);
});

// Al quitar la navegaciÃ³n del render, la pestaÃ±a inicial sigue dependiendo del
// rol en el script de la pÃ¡gina (enlaces directos a ?tab=...).
test('la pestaÃ±a inicial se filtra por rol en la pÃ¡gina', () => {
  const social = leer('src/pages/social.astro');
  assert.match(social, /if \(tab === 'autorizaciones' && \(rol === 'coord' \|\| rol === 'admin'\)\) activeTab = 'autorizaciones';/);
  assert.match(social, /if \(tab === 'mis-solicitudes' && rol === 'social'\) activeTab = 'mis-solicitudes';/);
});

