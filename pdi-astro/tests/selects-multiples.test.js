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

const bloqueComponente = (texto, id) => {
  const inicio = texto.indexOf(`id="${id}"`);
  if (inicio < 0) return '';
  return texto.slice(inicio, texto.indexOf('>', inicio) + 1);
};

test('Salud usa el drawer único para sus selectores', () => {
  const salud = leer('src/pages/salud.astro');
  assert.match(salud, /import PickerField from/);
  assert.match(salud, /selection-drawer\.css/);
  for (const id of ['capVolAsistentes', 'capVolTematicas', 'capVolLugaresParticipantes', 'sesFamTematicas']) {
    const bloque = bloqueComponente(salud, id);
    assert.ok(bloque, `falta ${id}`);
    assert.match(bloque, /multiple/, `${id} debe ser multiple`);
  }
  for (const id of ['monRepFacilitadora', 'sesFamFacilitadora', 'repMaestra', 'camSalBeneficiarioSelect']) {
    const bloque = bloqueComponente(salud, id);
    assert.ok(bloque, `falta ${id}`);
    assert.doesNotMatch(bloque, /multiple/, `${id} debe ser simple`);
    assert.match(bloque, /searchPlaceholder/);
  }
  assert.doesNotMatch(salud, /name="chkCapAsistente"/);
  assert.doesNotMatch(salud, /name="chkCapTematica"/);
  assert.doesNotMatch(salud, /name="chkSesTematica"/);
  assert.match(salud, /name="chkCamIntervencion"/);
  assert.doesNotMatch(salud, /datalistMaestrasRep/);
  assert.doesNotMatch(salud, /datalistComitesRep/);

  const vista = leer('src/scripts/views/AccionesNutricionalesView.js');
  assert.match(vista, /SelectionDrawer\.js/);
  assert.match(vista, /porId\('capVolAsistentes'\)\?\.selectedOptions/);
  assert.match(vista, /porId\('capVolTematicas'\)\?\.selectedOptions/);
  assert.match(vista, /porId\('sesFamTematicas'\)\?\.selectedOptions/);
  assert.match(vista, /input\[name="chkCamIntervencion"\]:checked/);
  assert.match(vista, /poblarFacilitadores\('monRepFacilitadora'/);
  assert.match(vista, /poblarFacilitadores\('sesFamFacilitadora'/);
  assert.match(vista, /SelectionDrawer\?\.refresh\?\.\(select\)/);
});

test('Educativo usa el drawer único para personas y acciones', () => {
  const edu = leer('src/pages/educativo.astro');
  assert.match(edu, /import PickerField from/);
  assert.match(edu, /selection-drawer\.css/);
  for (const id of ['aseFacilitadora', 'segFacilitadora', 'bibMediadora', 'segBeneficiarioSelect']) {
    const bloque = bloqueComponente(edu, id);
    assert.ok(bloque, `falta ${id}`);
    assert.doesNotMatch(bloque, /multiple/, `${id} debe ser simple`);
  }
  for (const id of ['aseAcciones', 'segAcciones']) {
    const bloque = bloqueComponente(edu, id);
    assert.ok(bloque, `falta ${id}`);
    assert.match(bloque, /multiple/, `${id} debe ser multiple`);
  }
  assert.doesNotMatch(edu, /datalistVoluntariasEdu/);
  assert.doesNotMatch(edu, /name="chkAccionEducativa"/);
  assert.doesNotMatch(edu, /name="chkAccionSeguimiento"/);

  const vista = leer('src/scripts/views/AccionesEducativasView.js');
  assert.match(vista, /SelectionDrawer\.js/);
  assert.match(vista, /porId\('aseAcciones'\)\?\.selectedOptions/);
  assert.match(vista, /porId\('segAcciones'\)\?\.selectedOptions/);
  assert.match(vista, /poblarFacilitadores\('aseFacilitadora'/);
  assert.match(vista, /poblarFacilitadores\('segFacilitadora'/);
  assert.match(vista, /poblarFacilitadores\('bibMediadora'/);
});

test('el drawer conserva el guardado y actualiza el disparador', () => {
  const js = leer('src/scripts/ui/SelectionDrawer.js');
  assert.match(js, /\[data-picker-trigger\]/);
  assert.match(js, /pdiPickerBuscar/);
  assert.match(js, /pdiPickerLista/);
  assert.match(js, /type="\$\{single \? 'radio' : 'checkbox'\}"/);
  assert.match(js, /opcion\.selected = single/);
  assert.match(js, /new Event\('change', \{ bubbles: true \}\)/);

  const css = leer('src/styles/selection-drawer.css');
  assert.match(css, /\.vol-picker-trigger \{[\s\S]{0,400}font-size: 13px/);
  assert.match(css, /\.selector-item\.is-selected/);
  assert.match(css, /#pdiSelectionDrawer \.modal-box/);
});

test('Repostería elige la maestra del padrón desde el drawer', () => {
  const salud = leer('src/pages/salud.astro');
  const bloque = bloqueComponente(salud, 'repMaestra');
  assert.ok(bloque);
  assert.match(bloque, /searchPlaceholder/);

  const vista = leer('src/scripts/views/TalleresReposteriaView.js');
  assert.match(vista, /porId\('repMaestra'\)/);
  assert.match(vista, /selectMaestras\.innerHTML/);
  assert.match(vista, /SelectionDrawer\?\.refresh/);
});

test('BTF y JAC comparten el disparador del drawer', () => {
  const btf = leer('src/components/TalleresBtfPanel.astro');
  const jac = leer('src/components/EncuentrosJacPanel.astro');
  assert.match(btf, /class="campo-selector"/);
  assert.match(jac, /class="campo-selector"/);
  assert.match(jac, /id="btnElegirIglesiaJac"/);
  assert.match(btf, /id="listaPickerBtf"/);
  assert.match(jac, /id="listaPickerJac"/);

  const css = leer('src/styles/views-social.css');
  const bloque = css.slice(css.indexOf('.campo-selector {'), css.indexOf('}', css.indexOf('.campo-selector {')) + 1);
  assert.match(bloque, /min-height: 40px/);
  assert.match(bloque, /font-size: 13px/);
  assert.match(bloque, /border-radius: var\(--radius-md\)/);
  assert.match(bloque, /background: var\(--surface-2\)/);
});

test('los campos de entidades externas se escriben a mano', () => {
  const salud = leer('src/pages/salud.astro');
  const btf = leer('src/components/TalleresBtfPanel.astro');
  assert.doesNotMatch(salud, /datalistComitesRep/);
  assert.doesNotMatch(btf, /datalistAliadosBtf/);

  const reposteria = leer('src/scripts/views/TalleresReposteriaView.js');
  const btfVista = leer('src/scripts/views/TalleresBtfView.js');
  assert.doesNotMatch(reposteria, /poblarAliados|datalistComitesRep/);
  assert.doesNotMatch(btfVista, /poblarAliados|datalistAliadosBtf/);
});

test('las etiquetas span de formulario usan el tamaño de la mayoría', () => {
  const css = leer('src/styles/components.css');
  const bloque = css.slice(css.indexOf('.form-label {'), css.indexOf('}', css.indexOf('.form-label {')) + 1);
  assert.match(bloque, /font-size: 12.5px/);
  assert.match(bloque, /font-weight: 700/);
  assert.match(bloque, /color: var\(--text-muted\)/);
});

test('los pickers del drawer siguen el tamaño del select', () => {
  const vol = leer('src/styles/views-voluntariados.css');
  const bloque = vol.slice(vol.indexOf('.vol-picker-trigger {'));
  assert.match(bloque.slice(0, 400), /font-size: 13px/);

  const nuevo = leer('src/styles/selection-drawer.css');
  const bloqueNuevo = nuevo.slice(nuevo.indexOf('.vol-picker-trigger {'));
  assert.match(bloqueNuevo.slice(0, 400), /font-size: 13px/);
  assert.match(bloqueNuevo.slice(0, 400), /min-height: 40px/);
});

test('solo la opción seleccionada se ilumina', () => {
  const js = leer('src/scripts/ui/SelectionDrawer.js');
  // Al cambiar un radio, el navegador apaga el anterior: hay que apagar su fila.
  assert.match(js, /refs\.lista\.querySelectorAll\('\.selector-item'\)\.forEach/);
  assert.match(js, /classList\.toggle\('is-selected', Boolean\(radio\?\.checked\)\)/);

  for (const ruta of [
    'src/styles/selection-drawer.css',
    'src/styles/views-voluntariados.css',
    'src/styles/views-social.css',
  ]) {
    const css = leer(ruta);
    const inicio = css.indexOf('.selector-item {');
    const bloque = css.slice(inicio, css.indexOf('}', inicio) + 1);
    assert.match(bloque, /border: 1px solid transparent/, `${ruta}: borde base`);
    assert.match(bloque, /background: transparent/, `${ruta}: fondo base`);
    const seleccion = css.slice(css.indexOf('.selector-item.is-selected {'));
    assert.match(seleccion.slice(0, 200), /border-color: var\(--interactive\)/, `${ruta}: borde seleccionado`);
    assert.match(seleccion.slice(0, 200), /background: var\(--surface-2\)/, `${ruta}: fondo seleccionado`);
  }
});
