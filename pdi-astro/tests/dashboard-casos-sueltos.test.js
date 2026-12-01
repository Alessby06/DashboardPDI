import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, '..');
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');

const pagina = leer('src/pages/dashboard.astro');
const vista = leer('src/scripts/views/DashboardView.js');
const cssVista = leer('src/styles/views-dashboard.css');
const cssSelect = leer('src/styles/custom-select.css');

test('la sección de servicios usa nombres reales', () => {
  assert.match(pagina, /Servicios del programa/);
  assert.match(pagina, /Servicio Alimentario y Nutricional/);
  assert.match(pagina, /Servicio de Acompañamiento Educativo/);
  assert.match(pagina, /Servicio Social Pastoral \(ASP\)/);
  assert.doesNotMatch(pagina, /Tríada de servicios/);
});

test('la franja de prioridades no lleva texto del sistema', () => {
  assert.match(pagina, /Prioridades del día/);
  assert.match(vista, /Todo al día/);
  assert.match(pagina, /href="\/salud"/);
  assert.match(pagina, /href="\/voluntariados"/);
  assert.doesNotMatch(pagina, /Se actualiza con la hidratación clínica/);
  assert.doesNotMatch(pagina, /Derivación y seguimiento clínico/);
});

test('la franja de prioridades se pinta completa desde la vista', () => {
  for (const id of [
    'atencionAnemiaTexto',
    'atencionSinTamizajeTexto',
    'atencionVoluntariosTexto',
    'atencionResumen',
    'atencionVacio',
  ]) {
    assert.ok(vista.includes(`"${id}"`), `DashboardView no pinta ${id}`);
  }
  assert.match(vista, /classList\.add\("is-urgente"\)/);
  assert.match(cssVista, /\.dash-prioridad\.is-urgente/);
});

test('la precarga no duplica la lógica de prioridades', () => {
  const inline = pagina.match(/<script is:inline>([\s\S]*?)<\/script>/);
  assert.ok(inline, 'falta el script is:inline de precarga');
  assert.doesNotMatch(inline[1], /atencion/);
});

test('las notas útiles se conservan', () => {
  assert.match(pagina, /Porcentajes calculados sobre usuarios tamizados/);
  assert.match(vista, /dashEduNota/);
});

test('el detalle no se pliega: las secciones quedan siempre visibles', () => {
  assert.doesNotMatch(pagina, /<details class="dash-fold"/);
  assert.doesNotMatch(pagina, /foldAnemiaValor|foldServiciosValor|foldTerritorioValor/);
  assert.doesNotMatch(vista, /_sincronizarPliegues/);
  assert.doesNotMatch(vista, /detalle\.open = modo/);
  assert.match(pagina, /dash-clinica-bloque/);
  assert.match(pagina, /dash-clinica-cab/);
  assert.match(cssVista, /dash-clinica-bloque/);
});

test('exportar usa el modal de descarga compartido antes de descargar', () => {
  assert.doesNotMatch(vista, /import \{ confirmar \}/);
  const iConfirmar = vista.indexOf('window.openModalExportGeneric({');
  const iDescarga = vista.indexOf('CsvExporter._descargar');
  assert.ok(iConfirmar > 0 && iDescarga > iConfirmar);
  assert.match(vista, /Descarga del Parte Diario/);
  assert.match(vista, /corte del .+ para /);
  assert.match(vista, /onConfirm: \(\) => this\.exportarParteDiario\(\)/);
  assert.doesNotMatch(vista, /ToastView\.mostrar/);
  assert.match(vista, /ToastView\.show\([^,]+,\s*"",\s*"warning"\)/);
});

test('el caret respeta movimiento reducido', () => {
  assert.match(cssSelect, /transition: transform var\(--dur-fast\) var\(--ease-out\)/);
  assert.match(cssSelect, /prefers-reduced-motion/);
});
