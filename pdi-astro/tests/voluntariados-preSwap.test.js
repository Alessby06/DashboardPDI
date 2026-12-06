import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(`../src/scripts/${ruta}`, import.meta.url), 'utf8');

// El comportamiento de preSwap se prueba en navegador real en
// e2e/layout/tablas-layout.spec.js («Voluntariados adelanta la tabla»).
test('la página registra el gancho de Voluntariados antes de la transición', () => {
  assert.match(leer('views/VoluntariadosView.js'), /preSwap\(doc, url\)/);
  assert.match(leer('core/Bootstrap.js'), /ganchos\.set\("\/voluntariados"/);
});
