import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERFILES_IMAGEN,
  validarArchivoImagen,
  bytesBase64,
  calcularRecorte,
} from '../src/scripts/utils/ImagenHelper.js';

test('validarArchivoImagen rechaza archivos vacíos, MIME no permitido y archivos > 6 MB', () => {
  assert.equal(validarArchivoImagen(null).ok, false);
  assert.equal(validarArchivoImagen({ type: 'image/svg+xml', size: 1024 }).ok, false);
  assert.equal(validarArchivoImagen({ type: 'application/pdf', size: 1024 }).ok, false);
  assert.equal(
    validarArchivoImagen({ type: 'image/jpeg', size: 7 * 1024 * 1024 }).ok,
    false,
  );
});

test('validarArchivoImagen acepta PNG, JPEG y WebP dentro del límite', () => {
  for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
    const res = validarArchivoImagen({ type, size: 500 * 1024 });
    assert.equal(res.ok, true);
  }
});

test('calcularRecorte recorta 1:1 con sesgo vertical para retratos (perfil)', () => {
  const recorte = calcularRecorte(800, 1200, PERFILES_IMAGEN.perfil);
  assert.equal(recorte.sw, 800);
  assert.equal(recorte.sh, 800);
  assert.equal(recorte.sx, 0);
  assert.equal(recorte.sy, (1200 - 800) * 0.42);
  assert.equal(recorte.dw, 480);
  assert.equal(recorte.dh, 480);
});

test('calcularRecorte escala proporcionalmente sin recortar ni agrandar en fachada', () => {
  const grande = calcularRecorte(1600, 1200, PERFILES_IMAGEN.fachada);
  assert.equal(grande.sx, 0);
  assert.equal(grande.sy, 0);
  assert.equal(grande.sw, 1600);
  assert.equal(grande.sh, 1200);
  assert.equal(grande.dw, 800);
  assert.equal(grande.dh, 600);

  const pequena = calcularRecorte(320, 240, PERFILES_IMAGEN.fachada);
  assert.equal(pequena.dw, 320);
  assert.equal(pequena.dh, 240);
});

test('bytesBase64 calcula el tamaño binario aproximado del payload', () => {
  assert.equal(bytesBase64('data:image/webp;base64,AAAA'), 3);
  assert.equal(bytesBase64('data:image/jpeg;base64,' + 'A'.repeat(400)), 300);
});
