import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Guardas de accesibilidad de las fichas y drawers revisados. No sustituyen
// axe ni la prueba de teclado; evitan que un refactor borre la corrección.
const RAIZ = new URL('../src/', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, RAIZ), 'utf8');

test('los drawers atrapan el Tab dentro del modal abierto', () => {
  const sheet = leer('scripts/utils/SheetController.js');
  assert.match(sheet, /conectarTrampaFoco/);
  assert.match(sheet, /evento\.key !== "Tab"/);
  assert.match(sheet, /\.modal-backdrop\.open/);
});

test('el expediente cierra con Escape y la fachada responde a Enter/Space', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  const body = leer('components/expediente/ExpedienteBody.astro');
  assert.match(vista, /evento\.key !== "Escape"/);
  assert.match(vista, /vista\.onkeydown/);
  assert.match(body, /id="expFachadaPreview"[\s\S]{0,90}role="button"[\s\S]{0,50}tabindex="0"/);
});

test('los estados activos y el enlace de ruta usan tinta con contraste', () => {
  const ficha = leer('styles/ficha-read.css');
  const expediente = leer('styles/views-expediente.css');
  assert.match(ficha, /\.read-status\.is-active[\s\S]{0,180}--chart-blue-ink/);
  assert.match(expediente, /\.btn-maps-nav[\s\S]{0,260}--chart-blue-ink/);
  assert.match(expediente, /\.btn-maps-nav:hover[\s\S]{0,220}rgb\(var\(--brand-rgb\)\)/);
});

test('las fotos no ocultan su texto visible con aria-label', () => {
  const modales = leer('components/GlobalModals.astro');
  const vista = leer('scripts/views/ExpedienteView.js');
  assert.doesNotMatch(modales, /aria-label="Subir foto del usuario"/);
  assert.doesNotMatch(modales, /aria-label="Ver o subir la foto de la fachada"/);
  assert.match(vista, /Foto del usuario \$\{iniciales/);
});

test('el formulario A6 de Salud se compacta en movil', () => {
  const css = leer('styles/views-salud.css');
  assert.match(css, /#secSaludCapacitacion \.educativo-checkbox-grid[\s\S]{0,220}repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(css, /#secSaludCapacitacion \.educativo-check-card[\s\S]{0,220}padding: 7px 8px/);
});
