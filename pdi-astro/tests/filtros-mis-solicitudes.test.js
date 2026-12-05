import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('Mis solicitudes reutiliza el sistema de orden y filtros', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  for (const id of [
    'dropdownMisSort',
    'btnMisSort',
    'menuMisSort',
    'btnMisFiltros',
    'menuMisFiltros',
    'misTipo',
    'misSede',
    'misUrgencia',
    'misActiveChipsBar',
    'misBody',
  ]) {
    assert.match(vista, new RegExp(id), `falta ${id}`);
  }
  assert.match(vista, /FILTROS_MIS_SOLICITUDES/);
  assert.match(vista, /filtrarAutorizaciones\(porEstado, this\._misFiltros/);
  assert.match(vista, /_renderMisBody\(\)/);
  assert.doesNotMatch(vista, /_misQuery/);
});

test('las facetas de Mis solicitudes son las de su historial', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  const inicio = vista.indexOf('const TIPOS_MIS_SOLICITUDES');
  const bloque = vista.slice(inicio, vista.indexOf('];', inicio));
  assert.match(bloque, /v: 'inicio'/);
  assert.match(bloque, /v: 'canalizacion'/);
  assert.match(bloque, /v: 'cierre'/);
  assert.match(bloque, /v: 'retroceso'/);
  assert.doesNotMatch(bloque, /v: 'evaluacion'/);
  assert.match(vista, /urgente|Urgencia/);
});

test('filtrar no reconstruye la barra ni pierde el foco', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  // La búsqueda y las facetas actualizan solo el cuerpo.
  assert.match(vista, /this\._misFiltros\.q = e\.target\.value;\s*this\._renderMisBody\(\)/);
  assert.match(vista, /this\._misFiltros\[clave\] = e\.target\.value;\s*this\._renderMisBody\(\)/);
  // Las pestañas cambian su estado sin repintar el toolbar.
  assert.match(vista, /container\.querySelectorAll\("\[data-mis-tab\]"\)/);
  assert.doesNotMatch(vista, /data-mis-tab[\s\S]{0,400}this\.renderVistaMisSolicitudes\(\)/);
});

test('la píldora de estados se desliza en móvil', () => {
  const css = leer('src/styles/views-social.css');
  const inicio = css.indexOf('#viewSocialMisSolicitudes .auth-segment');
  const bloque = css.slice(inicio, css.indexOf('}', inicio) + 1);
  assert.match(bloque, /flex-wrap: nowrap/);
  assert.match(bloque, /justify-content: flex-start/);
  assert.match(bloque, /overflow-x: auto/);
});
