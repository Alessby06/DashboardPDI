import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// El expediente se monta en la página y, más adelante, en un drawer. El
// marcado debe vivir una sola vez para que los IDs no se dupliquen.
const RAIZ = new URL('../src/', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, RAIZ), 'utf8');

test('la página de impresión delega el expediente en un panel compartido', () => {
  const page = leer('pages/expediente/print.astro');
  const panel = leer('components/expediente/ExpedientePanel.astro');
  const body = leer('components/expediente/ExpedienteBody.astro');

  assert.match(page, /<ExpedientePanel modo="pagina" \/>/);
  assert.doesNotMatch(page, /id="tab-identidad"/);
  assert.match(panel, /<ExpedienteBody modo=\{modo\}/);
  assert.match(body, /id="tab-identidad"/);
  assert.match(body, /id="btnSaveExpChanges"/);
  assert.match(body, /modal-body-split expediente-page-body/);
});

test('/expediente redirige al padrón y conserva la impresión', () => {
  const redirect = leer('pages/expediente.astro');
  assert.match(redirect, /\/padron/);
  assert.match(redirect, /print.*1/);
  assert.match(redirect, /form|redirect|Abriendo/);
});
