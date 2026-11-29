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

test('Recargar se deshabilita sin sede y no produce estado muerto', () => {
  assert.match(casitas, /btnRecargar\.disabled\s*=\s*estado\.cargando\s*\|\|\s*estado\.guardando\s*\|\|\s*!estado\.sede/);
  const inicio = casitas.indexOf('async recargarJornada()');
  assert.ok(inicio >= 0);
  assert.match(casitas.slice(inicio, inicio + 260), /if\s*\(!this\._jornadaSede\)\s*return/);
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
