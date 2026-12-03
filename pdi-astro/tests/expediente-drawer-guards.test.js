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

test('el drawer del expediente se monta fuera de mainContent', () => {
  const layout = leer('layouts/AppLayout.astro');
  const padron = leer('pages/padron.astro');
  const drawer = leer('components/expediente/ExpedienteDrawer.astro');
  const css = leer('styles/expediente-drawer.css');

  assert.match(layout, /<slot name="overlay" \/>/);
  assert.match(padron, /<ExpedienteDrawer slot="overlay" \/>/);
  assert.match(drawer, /id="modalExpedienteDrawer"/);
  assert.match(drawer, /class="modal-box drawer-box drawer-exp"/);
  assert.match(drawer, /aria-hidden="true"/);
  assert.match(drawer, /inert/);
  assert.match(css, /width: min\(960px, 94vw\)/);
});

test('el drawer tiene identidad en la rail y su propia cabecera', () => {
  const body = leer('components/expediente/ExpedienteBody.astro');
  const panel = leer('components/expediente/ExpedientePanel.astro');
  const view = leer('scripts/views/ExpedienteView.js');

  assert.match(body, /modo === "drawer"/);
  assert.match(body, /id="expDrawerNombre"/);
  assert.match(panel, /id="btnCerrarExpedienteDrawer"/);
  assert.match(panel, /id="expDrawerAbrirCompleto"/);
  assert.match(view, /_pintarIdentidadDrawer/);
});

test('el drawer se abre, se cierra y usa historial sin cambiar la URL', () => {
  const view = leer('scripts/views/ExpedienteView.js');
  assert.match(view, /initDrawer\s*\(/);
  assert.match(view, /abrirEnDrawer\s*\(/);
  assert.match(view, /cerrarDrawer\s*\(/);
  assert.match(view, /history\.pushState/);
  assert.match(view, /popstate/);
  assert.match(view, /removeAttribute\("inert"\)/);
});

test('el padrón intercepta los enlaces al expediente', () => {
  const padronView = leer('scripts/views/BeneficiariosView.js');
  assert.match(padronView, /a\[href\^="\/expediente\?"\]/);
  assert.match(padronView, /closest\("#view-beneficiarios"\)/);
  assert.match(padronView, /import\("\.\.\/views\/ExpedienteView\.js"\)/);
  assert.match(padronView, /abrirEnDrawer\(/);
});

test('el drawer protege cambios y abre la página completa', () => {
  const view = leer('scripts/views/ExpedienteView.js');
  const body = leer('components/expediente/ExpedienteBody.astro');
  const padronView = leer('scripts/views/BeneficiariosView.js');
  assert.match(view, /_puedeCerrarDrawer/);
  assert.match(view, /_hayCambiosSinGuardar/);
  assert.match(view, /_actualizarEnlaceCompleto/);
  assert.match(view, /expDrawerAbrirCompleto/);
  assert.match(body, /modo === "pagina"/);
  assert.match(padronView, /refrescarDesdeExpediente/);
});

test('la prueba e2e cubre escritorio, móvil y Atrás', () => {
  const e2e = readFileSync(new URL('../e2e/expediente-drawer.spec.js', RAIZ), 'utf8');
  assert.match(e2e, /history\.back\(\)/);
  assert.match(e2e, /setViewportSize\(\{ width: 390/);
  assert.match(e2e, /btnCerrarExpedienteDrawer/);
  assert.match(e2e, /expDrawerAbrirCompleto/);
});
