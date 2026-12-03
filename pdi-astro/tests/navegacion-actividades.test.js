// Navegación y permisos de las actividades ASP.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('RouteMap expone BTF y JAC con sus roles', () => {
  const rutas = leer('src/scripts/auth/RouteMap.js');
  assert.match(rutas, /btf:\s*\{[\s\S]*?ruta: "\/btf"[\s\S]*?allowedRoles: \["coord", "social", "admin", "facilitadora"\]/);
  assert.match(rutas, /jac:\s*\{[\s\S]*?ruta: "\/jac"[\s\S]*?allowedRoles: \["coord", "facilitadora", "social", "admin"\]/);
});

test('el sidebar no duplica BTF ni JAC: viven en su sección', () => {
  const sidebar = leer('src/components/Sidebar.astro');
  assert.doesNotMatch(sidebar, /href: '\/btf'/);
  assert.doesNotMatch(sidebar, /href: '\/jac'/);
});

test('las páginas propias se presentan como pestañas de su sección', () => {
  const btf = leer('src/pages/btf.astro');
  const jac = leer('src/pages/jac.astro');
  assert.match(btf, /import TalleresBtfPanel/);
  assert.match(btf, /<TalleresBtfPanel active \/>/);
  assert.match(btf, /href="\/social"/);
  assert.match(btf, /data-parent-section/);
  assert.match(jac, /import EncuentrosJacPanel/);
  assert.match(jac, /<EncuentrosJacPanel active \/>/);
  assert.match(jac, /href="\/salud"/);
  assert.match(jac, /data-parent-section/);
  for (const pagina of [btf, jac]) {
    assert.doesNotMatch(pagina, /Volver al Tablero/);
  }
});

test('BTF se abre desde ASP y JAC desde Servicio Alimentario', () => {
  const social = leer('src/pages/social.astro');
  const salud = leer('src/pages/salud.astro');
  assert.match(social, /href="\/btf"/);
  assert.doesNotMatch(social, /href="\/jac"/);
  assert.match(social, /tab === 'jac'[\s\S]*?location\.replace\('\/jac'\)/);
  assert.match(salud, /href="\/jac"/);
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

test('los scripts de página arrancan el chrome común', () => {
  for (const archivo of ['btf.js', 'jac.js']) {
    const src = leer(`src/scripts/pages/${archivo}`);
    assert.match(src, /arrancarComun/);
    assert.match(src, /astro:page-load/);
  }
});
