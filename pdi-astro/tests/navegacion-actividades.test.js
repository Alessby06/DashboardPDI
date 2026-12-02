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

test('el sidebar muestra Talleres BTF y Encuentros JAC', () => {
  const sidebar = leer('src/components/Sidebar.astro');
  assert.match(sidebar, /href: '\/btf'[\s\S]*?page: 'btf'/);
  assert.match(sidebar, /href: '\/jac'[\s\S]*?page: 'jac'/);
  assert.match(sidebar, /page: 'btf'[\s\S]*?facilitadora/);
  assert.match(sidebar, /page: 'jac'[\s\S]*?facilitadora/);
});

test('las páginas propias montan el panel y su script', () => {
  const btf = leer('src/pages/btf.astro');
  const jac = leer('src/pages/jac.astro');
  assert.match(btf, /import TalleresBtfPanel/);
  assert.match(btf, /<TalleresBtfPanel active \/>/);
  assert.match(btf, /scripts\/pages\/btf\.js/);
  assert.match(jac, /import EncuentrosJacPanel/);
  assert.match(jac, /<EncuentrosJacPanel active \/>/);
  assert.match(jac, /scripts\/pages\/jac\.js/);
});

test('el tablero enlaza a las páginas nuevas', () => {
  const social = leer('src/pages/social.astro');
  assert.match(social, /href="\/btf"/);
  assert.match(social, /href="\/jac"/);
});

test('los scripts de página arrancan el chrome común', () => {
  for (const archivo of ['btf.js', 'jac.js']) {
    const src = leer(`src/scripts/pages/${archivo}`);
    assert.match(src, /arrancarComun/);
    assert.match(src, /astro:page-load/);
  }
});
