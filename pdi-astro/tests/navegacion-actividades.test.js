// Navegación y permisos de las actividades ASP: BTF y JAC son subvistas.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('RouteMap apunta BTF y JAC a sus subvistas', () => {
  const rutas = leer('src/scripts/auth/RouteMap.js');
  assert.match(rutas, /btf:\s*\{[\s\S]*?ruta: "\/social\?tab=btf"[\s\S]*?allowedRoles: \["coord", "social", "admin"\]/);
  assert.match(rutas, /jac:\s*\{[\s\S]*?ruta: "\/salud\?subview=jac"[\s\S]*?allowedRoles: \["coord", "facilitadora", "admin"\]/);
});

test('el sidebar no duplica BTF ni JAC: viven en su sección', () => {
  const sidebar = leer('src/components/Sidebar.astro');
  assert.doesNotMatch(sidebar, /href: '\/btf'/);
  assert.doesNotMatch(sidebar, /href: '\/jac'/);
});

test('BTF vive en ASP y JAC en Servicio Alimentario', () => {
  const social = leer('src/pages/social.astro');
  const salud = leer('src/pages/salud.astro');
  assert.match(social, /import TalleresBtfPanel/);
  assert.match(social, /<TalleresBtfPanel \/>/);
  assert.match(social, /data-pdi-args='\["btf"\]'/);
  assert.match(salud, /import EncuentrosJacPanel/);
  assert.match(salud, /<EncuentrosJacPanel \/>/);
  assert.match(salud, /id="tabBtnSaludJac"/);
  assert.doesNotMatch(social, /href="\/btf"/);
  assert.doesNotMatch(salud, /href="\/jac"/);
});

test('las rutas antiguas redirigen a la subvista', () => {
  const btf = leer('src/pages/btf.astro');
  const jac = leer('src/pages/jac.astro');
  assert.match(btf, /url=\/social\?tab=btf/);
  assert.match(jac, /url=\/salud\?subview=jac/);
});

test('las subvistas se inicializan desde la página madre', () => {
  const social = leer('src/scripts/pages/social.js');
  const nutricion = leer('src/scripts/views/AccionesNutricionalesView.js');
  assert.match(social, /abrirBtf/);
  assert.match(nutricion, /EncuentrosJacView/);
  assert.match(nutricion, /cambiarPestanaPrincipal\('jac'\)/);
});

test('las pestañas no llevan botón Volver a…', () => {
  for (const panel of ['TalleresBtfPanel.astro', 'EncuentrosJacPanel.astro']) {
    const src = leer(`src/components/${panel}`);
    assert.doesNotMatch(src, /btnVolverKanban/);
    assert.doesNotMatch(src, /Volver al Tablero/);
  }
  const diseno = leer('DESIGN.md');
  assert.match(diseno, /Don't.*Volver a/);
});
