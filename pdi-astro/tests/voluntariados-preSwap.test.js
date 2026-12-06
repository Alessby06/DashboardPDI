import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(`../src/scripts/${ruta}`, import.meta.url), 'utf8');

test('Voluntariados adelanta su tabla antes de la View Transition', () => {
  assert.match(leer('views/VoluntariadosView.js'), /preSwap\(doc, url\)/);
  assert.match(leer('core/Bootstrap.js'), /ganchos\.set\("\/voluntariados"/);
});
