import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, '..');
const leer = (r) => fs.readFileSync(path.join(RAIZ, r), 'utf8');

const casitas = leer('src/scripts/views/CasitasView.js');
const acciones = leer('src/scripts/views/AccionesEducativasView.js');
const controlador = leer('src/scripts/controllers/CasitasController.js');
const pagina = leer('src/pages/educativo.astro');
const css = leer('src/styles/views-educativo.css');

const ESTILO_PRESENTACIONAL = /style=\\?(["'])[^"']*\b(?:color|background|padding|margin|text-align|font-size|border|display)\b/i;

test('la jornada sin sede no permite recargar ni produce estado muerto', () => {
  assert.doesNotMatch(pagina, /btnRecargarJornada/);
  const inicio = casitas.indexOf('async recargarJornada()');
  assert.ok(inicio >= 0);
  assert.match(casitas.slice(inicio, inicio + 300), /if\s*\(!this\._jornadaSede\)\s*return/);
  assert.doesNotMatch(casitas.slice(inicio, inicio + 400), /mostrarToast/);
});

test('el estado de jornada se proyecta en un solo método', () => {
  assert.match(casitas, /_estadoJornada\(\)\s*\{/);
  assert.ok((casitas.match(/this\._estadoJornada\(\)/g) || []).length >= 3);
});

test('el controlador sigue intentando recargar con sede y avisa del fallo', () => {
  assert.match(controlador, /async recargarJornada\(\)/);
  assert.match(controlador, /if\s*\(!seguir\)\s*return false/);
  assert.match(controlador, /mostrarToast\('No se pudo cargar la jornada'/);
});

test('el vacío es un único nodo estable compartido por las dos variantes', () => {
  assert.doesNotMatch(pagina, /casitasCargando/);
  assert.equal((pagina.match(/id="jornadaVacio"/g) || []).length, 1);
  assert.match(pagina, /id="jornadaVacioTexto"/);
  assert.match(casitas, /_pintarVacio\(mensaje\)/);
  const vacio = casitas.indexOf('casitaList.length === 0');
  const animar = casitas.indexOf('animarFilas(tbody, flip)');
  const retorno = casitas.indexOf('return;', vacio);
  assert.ok(vacio >= 0 && retorno > vacio && animar > retorno);
});

test('los paneles cambian por estado, no por display directo', () => {
  assert.doesNotMatch(acciones, /\.style\.display\s*=/);
  assert.match(acciones, /setAttribute\('aria-selected'/);
  assert.match(acciones, /data-panel/);
  assert.match(acciones, /setAttribute\('inert'/);
  assert.match(pagina, /role="tabpanel"/);
  assert.doesNotMatch(pagina, /style="display:\s*none"/);
});

test('subview acepta los tres instrumentos y los clics escriben la URL', () => {
  for (const valor of ['colectivas', 'monitoreo', 'seguimiento', 'acciones']) {
    assert.ok(acciones.includes(`'${valor}'`), `falta ${valor}`);
  }
  assert.match(acciones, /replaceState/);
});

test('la hoja A5 usa el drawer compartido y nunca clona los formularios', () => {
  assert.match(pagina, /id="hojaA5"/);
  assert.match(pagina, /class="modal-backdrop drawer/);
  assert.match(pagina, /sheet-grab/);
  assert.match(pagina, /id="cuerpoHojaA5"/);
  assert.doesNotMatch(acciones, /cloneNode/);
  assert.match(acciones, /cuerpoHojaA5/);
  assert.match(acciones, /MutationObserver/);
});

test('abrir y cerrar la hoja no escribe overflow en el body', () => {
  assert.doesNotMatch(acciones, /document\.body\.style\.overflow/);
});

test('la hoja A5 se reengancha si ClientRouter reemplaza el backdrop', () => {
  assert.doesNotMatch(acciones, /_hojaA5Enlazada/);
  assert.match(acciones, /_hojaA5Nodo: null/);
  const inicio = acciones.indexOf('enlazarHojaA5() {');
  assert.ok(inicio >= 0);
  const cuerpo = acciones.slice(inicio, inicio + 500);
  assert.match(cuerpo, /const hoja = porId\('hojaA5'\)/);
  assert.match(cuerpo, /hoja === this\._hojaA5Nodo/);
  assert.match(cuerpo, /this\._hojaA5Nodo = hoja/);
});

test('el markup no lleva estilos en línea presentacionales', () => {
  assert.doesNotMatch(pagina, ESTILO_PRESENTACIONAL);
  for (const clase of ['jornada-vacio', 'jornada-modulos', 'jornada-modulo']) {
    assert.match(css, new RegExp(`\\.${clase}\\b`));
  }
  assert.match(css, /font-variant-numeric:\s*tabular-nums/);
  assert.match(css, /\.jornada-vacio[\s\S]{0,240}min-height/);
  assert.match(css, /visibility/);
});

test('el HTML generado no lleva estilos en línea presentacionales', () => {
  assert.doesNotMatch(casitas, ESTILO_PRESENTACIONAL);
  assert.doesNotMatch(acciones, ESTILO_PRESENTACIONAL);
});

test('el movimiento respeta el contrato del sistema', () => {
  assert.doesNotMatch(css, /transition:\s*all\b/i);
  assert.doesNotMatch(css, /transition:[^;]*outline-color/i);
  assert.doesNotMatch(css, /transition:[^;]*\b(?:padding|margin|width|height)\b/i);
  assert.match(css, /allow-discrete/);
  assert.match(css, /@starting-style/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /\.jornada-acciones \.btn-action:active:not\(:disabled\)[\s\S]{0,120}scale\(0\.97\)/);
  assert.equal((css.match(/@keyframes/g) || []).length, 0);
});

test('el panel saliente sale del flujo y el vacío no alarga su salida', () => {
  const saliente = css.indexOf('[data-panel="saliente"]');
  assert.ok(saliente >= 0);
  assert.match(css.slice(saliente, saliente + 320), /position:\s*absolute/);
  assert.match(css.slice(saliente, saliente + 320), /inset-inline:\s*0/);
  assert.match(css, /\.educativo-panel-contenedor\s*\{[^}]*position:\s*relative/);
  assert.equal((pagina.match(/class="educativo-panel-contenedor"/g) || []).length, 2);
  const vacio = css.indexOf('.jornada-vacio {');
  const regla = css.slice(vacio, css.indexOf('}', vacio));
  assert.match(regla, /transition:\s*opacity/);
  assert.doesNotMatch(regla, /display\s+var\(--dur-norm\)\s+allow-discrete/);
});

test('la hoja A5 identifica el instrumento en su encabezado', () => {
  assert.match(pagina, /aria-labelledby="hojaA5Titulo"/);
  assert.match(pagina, /<h3 id="hojaA5Titulo">Ficha A5<\/h3>/);
  assert.match(acciones, /titulo:\s*'Acciones Colectivas y Talleres \(Hoja 3\)'/);
  assert.match(acciones, /titulo\.textContent\s*=\s*subseccion\.titulo/);
});

test('los módulos A5 móviles están fuera del panel de pestañas', () => {
  const panel = pagina.indexOf('id="viewEducativoAcciones"');
  const finContenido = pagina.indexOf('id="tbodySeguimientoUsuarios"');
  const modulos = pagina.indexOf('id="modulosA5Movil"');
  assert.ok(panel >= 0 && finContenido > panel && modulos > finContenido);
  assert.match(acciones, /cambiarPestana\('acciones'\);[\s\S]{0,600}cuerpo\.appendChild\(seccion\)/);
});

test('el observador de la hoja se desconecta al reenganchar', () => {
  assert.match(acciones, /_hojaA5Observer: null/);
  const inicio = acciones.indexOf('enlazarHojaA5() {');
  const fin = acciones.indexOf('  abrirHojaA5(sub, origen = null) {', inicio);
  const cuerpo = acciones.slice(inicio, fin);
  assert.match(cuerpo, /_hojaA5Observer\?\.disconnect\(\)/);
  assert.match(cuerpo, /this\._hojaA5Observer\s*=\s*new MutationObserver/);
});

test('un deep link de instrumento abre la hoja en móvil', () => {
  assert.match(acciones, /import \{ Responsive \} from '\.\.\/utils\/Responsive\.js'/);
  const init = acciones.slice(acciones.indexOf('init() {'), acciones.indexOf('enlazarPestanas() {'));
  assert.match(init, /Responsive\.esMovil\(\)/);
  assert.match(init, /if \(Responsive\.esMovil\(\)\)[\s\S]{0,120}abrirHojaA5\(sub\)/);
});

test('el modal del motivo FJ entra con fundido y sin teletransportar', () => {
  const caja = css.slice(css.indexOf('.jornada-dialog .modal-box'), css.indexOf('.motivo-box'));
  assert.match(caja, /transition:[\s\S]{0,120}opacity var\(--dur-panel\) var\(--ease-out\)/);
  assert.match(caja, /transition:[\s\S]{0,200}scale var\(--dur-panel\) var\(--ease-out\)/);
  assert.match(css, /\.jornada-dialog::backdrop[\s\S]{0,240}transition:[\s\S]{0,120}background-color/);
  assert.match(css, /@starting-style[\s\S]{0,600}\.jornada-dialog\[open\] \.modal-box[\s\S]{0,120}scale:\s*0\.97/);
});

test('el aviso de conflicto remoto entra con puente', () => {
  const avisos = css.slice(css.indexOf('.jornada-avisos'), css.indexOf('.jornada-aviso {'));
  assert.match(avisos, /transition:[\s\S]{0,160}opacity var\(--dur-fast\)/);
  assert.match(css, /@starting-style[\s\S]{0,800}\.jornada-avisos[\s\S]{0,120}translate: 0 -6px/);
});

test('las tarjetas de acción confirman la pulsación', () => {
  assert.match(css, /\.educativo-check-card:active:not\(:has\(input:disabled\)\)[\s\S]{0,80}transform: scale\(0\.98\)/);
  const tarjeta = css.slice(css.indexOf('.educativo-check-card {'), css.indexOf('.educativo-check-card:has(input:checked)'));
  assert.match(tarjeta, /transition:[\s\S]{0,200}transform var\(--dur-fast\) var\(--ease-out\)/);
});

test('las nuevas entradas respetan movimiento reducido', () => {
  const bloque = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(bloque, /\.jornada-dialog \.modal-box[\s\S]{0,120}scale: none/);
  assert.match(bloque, /\.jornada-avisos[\s\S]{0,120}translate: none/);
  assert.match(bloque, /\.educativo-check-card[\s\S]{0,180}transform: none/);
});

test('las animaciones usan los tokens del sistema', () => {
  assert.doesNotMatch(css, /cubic-bezier\(0\.16, 1, 0\.3, 1\)/);
  assert.doesNotMatch(css, /transition: color 260ms/);
  const checkbox = css.slice(css.indexOf('.padron-item-checkbox'), css.indexOf('.padron-dropdown-item.selected .padron-item-checkbox'));
  assert.doesNotMatch(checkbox, /outline-color|\btranslate\b|\bscale\b|\bfilter\b|box-shadow|\btransform\b/);
});

test('la jornada usa el riel y ya no tiene el botón Recargar', () => {
  assert.match(pagina, /class="jornada-riel"/);
  assert.match(pagina, /id="jornadaRail"/);
  assert.match(pagina, /id="jornadaRailFill"/);
  assert.match(pagina, /id="jornadaMarcadas"/);
  assert.match(pagina, /id="jornadaSinMarcar"/);
  assert.match(pagina, /id="jornadaTotal"/);
  assert.match(pagina, /id="btnGuardarJornada"/);
  assert.match(pagina, /id="btnReintentarJornada"/);
  assert.doesNotMatch(pagina, /btnRecargarJornada/);
  assert.doesNotMatch(pagina, /h081/);
  assert.doesNotMatch(pagina, /jornadaResumen/);
});

test('la vista pinta estados, conteos y acciones del riel', () => {
  assert.match(casitas, /_resumenJornada\(\)/);
  assert.match(casitas, /rail\.style\.setProperty\("--rail"/);
  assert.match(casitas, /bloque\.dataset\.estado/);
  assert.match(casitas, /_guardadoReciente/);
  assert.match(casitas, /_errorGuardado/);
  assert.match(casitas, /_jornadaPendiente/);
  assert.match(casitas, /jornadaAccionCargando/);
  assert.match(casitas, /btnReintentarJornada/);
});

test('el riel anima en el compositor y respeta movimiento reducido', () => {
  const fill = css.slice(css.indexOf('.jornada-rail-fill'), css.indexOf('.jornada-estacion {'));
  assert.match(fill, /transform:\s*scaleX/);
  assert.match(fill, /var\(--dur-panel\)/);
  const bloque = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(bloque, /\.jornada-rail-fill[\s\S]{0,120}transition:\s*none/);
});

test('la barra anterior no deja CSS muerto', () => {
  assert.doesNotMatch(css, /\.jornada-bar\b/);
  assert.doesNotMatch(css, /\.jornada-resumen\b/);
  assert.doesNotMatch(css, /\.jornada-chip\b/);
});
