import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('el select propio admite selección múltiple con casillas', () => {
  const js = leer('src/scripts/ui/customSelect.js');
  assert.doesNotMatch(js, /if \(select\.multiple\) return false/);
  assert.match(js, /select\.multiple\) menu\.setAttribute\('aria-multiselectable', 'true'\)/);
  assert.match(js, /opcion\.selected = !opcion\.selected/);
  assert.match(js, /pdi-select-check/);
  assert.match(js, /aria-selected', select\.multiple/);

  const css = leer('src/styles/custom-select.css');
  assert.match(css, /\.pdi-select-trigger\.form-control \{\s*font-size: 13px;/);
  assert.match(css, /\.pdi-select-check \{/);
  assert.match(css, /\.pdi-select-option\[aria-selected="true"\] \.pdi-select-check/);
  assert.match(css, /\.pdi-select-search \{/);
});

test('las listas largas permiten buscar sin tildes', () => {
  const js = leer('src/scripts/ui/customSelect.js');
  assert.match(js, /select\.options\.length > 8/);
  assert.match(js, /className = 'pdi-select-search'/);
  assert.match(js, /normalizarTexto\(item\.textContent\)\.includes\(q\)/);
});

test('Salud usa selectores múltiples para asistentes, temáticas y sedes', () => {
  const salud = leer('src/pages/salud.astro');
  for (const id of ['capVolAsistentes', 'capVolTematicas', 'capVolLugaresParticipantes', 'sesFamTematicas', 'camSalIntervenciones']) {
    assert.match(salud, new RegExp(`id="${id}"[^>]*multiple`), `${id} debe ser multiple`);
  }
  assert.doesNotMatch(salud, /name="chkCapAsistente"/);
  assert.doesNotMatch(salud, /name="chkCapTematica"/);
  assert.doesNotMatch(salud, /name="chkSesTematica"/);
  assert.doesNotMatch(salud, /name="chkCamIntervencion"/);
  assert.match(salud, /id="monRepFacilitadora" class="form-control"/);
  assert.match(salud, /id="sesFamFacilitadora" class="form-control"/);

  const vista = leer('src/scripts/views/AccionesNutricionalesView.js');
  assert.match(vista, /porId\('capVolAsistentes'\)\?\.selectedOptions/);
  assert.match(vista, /porId\('capVolTematicas'\)\?\.selectedOptions/);
  assert.match(vista, /porId\('sesFamTematicas'\)\?\.selectedOptions/);
  assert.match(vista, /porId\('camSalIntervenciones'\)\?\.selectedOptions/);
  assert.match(vista, /poblarFacilitadores\('monRepFacilitadora'/);
  assert.match(vista, /poblarFacilitadores\('sesFamFacilitadora'/);
});

test('Educativo usa selectores para responsable y acciones', () => {
  const edu = leer('src/pages/educativo.astro');
  assert.match(edu, /id="aseFacilitadora" class="form-control"/);
  assert.match(edu, /id="segFacilitadora" class="form-control"/);
  assert.match(edu, /id="bibMediadora" class="form-control"/);
  assert.doesNotMatch(edu, /datalistVoluntariasEdu/);
  for (const id of ['aseAcciones', 'segAcciones']) {
    assert.match(edu, new RegExp(`id="${id}"[^>]*multiple`), `${id} debe ser multiple`);
  }
  assert.doesNotMatch(edu, /name="chkAccionEducativa"/);
  assert.doesNotMatch(edu, /name="chkAccionSeguimiento"/);

  const vista = leer('src/scripts/views/AccionesEducativasView.js');
  assert.match(vista, /porId\('aseAcciones'\)\?\.selectedOptions/);
  assert.match(vista, /porId\('segAcciones'\)\?\.selectedOptions/);
  assert.match(vista, /poblarFacilitadores\('aseFacilitadora'/);
  assert.match(vista, /poblarFacilitadores\('segFacilitadora'/);
  assert.match(vista, /poblarFacilitadores\('bibMediadora'/);
});

test('Repostería elige la maestra del padrón', () => {
  const salud = leer('src/pages/salud.astro');
  assert.match(salud, /id="repMaestra" class="form-control"/);
  assert.doesNotMatch(salud, /datalistMaestrasRep/);

  const vista = leer('src/scripts/views/TalleresReposteriaView.js');
  assert.match(vista, /porId\('repMaestra'\)/);
  assert.match(vista, /selectMaestras\.innerHTML/);
});

test('los pickers del drawer de Voluntariados siguen el tamaño del select', () => {
  const css = leer('src/styles/views-voluntariados.css');
  const bloque = css.slice(css.indexOf('.vol-picker-trigger {'));
  assert.match(bloque.slice(0, 400), /font-size: 13px/);
});
