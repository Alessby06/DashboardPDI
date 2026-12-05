import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('el drawer de sesión usa pickers y estado reactivo', () => {
  const modal = leer('src/components/ModalSesionA6.astro');
  const vista = leer('src/scripts/views/VoluntariadosView.js');

  for (const id of [
    'drawerPickerLugaresSesion', 'drawerPickerFacilitadorSesion', 'drawerPickerAsistentesSesion',
    'btnElegirLugaresSesion', 'btnElegirFacilitadorSesion', 'btnElegirAsistentesSesion',
    'sesionLugares', 'sesionAsistentes', 'sesionFacilitador',
    'sesionEstadoDatos', 'sesionEstadoTexto', 'sesionEstadoAnuncio',
    'btnGuardarSesionA6',
  ]) {
    assert.match(modal, new RegExp(`id="${id}"`));
  }

  assert.doesNotMatch(modal, /<input type="text" id="sesionLugares"/);
  assert.doesNotMatch(modal, /No es un estímulo por voluntaria/);
  assert.match(modal, /id="btnGuardarSesionA6"[\s\S]{0,120}disabled/);
  assert.match(vista, /_bindControlesSesionModal/);
  assert.match(vista, /_refrescarEstadoSesion/);
  assert.match(vista, /_abrirPickerSesion/);
  assert.match(vista, /normalizarLugares/);
});
