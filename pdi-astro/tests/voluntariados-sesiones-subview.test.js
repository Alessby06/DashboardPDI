import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { asistentesDeSesion, copyEstadoSesiones, estadisticasSesiones, estadoSesiones, filtrarSesiones, sedesDeSesiones } from '../src/scripts/utils/sesionesVista.js';

const sesionesStats = [
  { asistentes: [{ codigo: 'V1' }, { codigo: 'V2' }], participantesAdultos: 0, canastasDonadas: 5, legado: false },
  { asistentes: [], participantesAdultos: 3, canastasDonadas: 2, legado: false },
  { asistentes: [{ codigo: 'V9' }], participantesAdultos: 0, canastasDonadas: 99, legado: true },
];

test('asistentesDeSesion usa el detalle nominal o el total de adultos', () => {
  assert.equal(asistentesDeSesion(sesionesStats[0]), 2);
  assert.equal(asistentesDeSesion(sesionesStats[1]), 3);
  assert.equal(asistentesDeSesion({}), 0);
});

test('estadisticasSesiones suma sesiones, asistencias y canastas sin legado', () => {
  assert.deepEqual(estadisticasSesiones(sesionesStats), { total: 2, asistencias: 5, canastas: 7 });
});

const sesiones = [
  { id: 's1', fecha: '2026-10-01', sede: 'Comas', distrito: 'Comas', tematica: 'Higiene', facilitadorNombre: 'Ana', asistentes: [{ codigo: 'V1' }], participantesAdultos: 1, canastasDonadas: 2, legado: false },
  { id: 's2', fecha: '2026-10-03', sede: 'Carabayllo', distrito: 'Carabayllo', tematica: 'Malnutrición', facilitadorNombre: 'Luis', asistentes: [], participantesAdultos: 4, canastasDonadas: 3, legado: false },
  { id: 's3', fecha: '2026-10-02', sede: 'Comas', distrito: 'Comas', tematica: 'Lactancia', facilitadorNombre: 'Ana', asistentes: [{ codigo: 'V2' }, { codigo: 'V3' }], participantesAdultos: 2, canastasDonadas: 1, legado: false },
  { id: 'legado', fecha: '2025-01-01', sede: 'Comas', tematica: 'Viejo', asistentes: [{ codigo: 'V9' }], canastasDonadas: 99, legado: true },
];

test('filtrarSesiones busca sin tildes y ordena por fecha reciente', () => {
  const filtros = { q: 'malnutricion', sede: 'all', orden: 'reciente' };
  assert.deepEqual(filtrarSesiones(sesiones, filtros).map((s) => s.id), ['s2']);
});

test('filtrarSesiones filtra por sede y ordena por asistentes', () => {
  const filtros = { q: '', sede: 'Comas', orden: 'asistentes' };
  assert.deepEqual(filtrarSesiones(sesiones, filtros).map((s) => s.id), ['s3', 's1']);
});

test('sedesDeSesiones excluye legado y ordena A-Z', () => {
  assert.deepEqual(sedesDeSesiones(sesiones), ['Carabayllo', 'Comas']);
});

test('estadoSesiones distingue vacio, sin coincidencias y lista', () => {
  assert.equal(estadoSesiones([], { q: '', sede: 'all', orden: 'reciente' }), 'vacio');
  assert.equal(estadoSesiones(sesiones, { q: 'no-existe', sede: 'all', orden: 'reciente' }), 'sin-coincidencias');
  assert.equal(estadoSesiones(sesiones, { q: '', sede: 'all', orden: 'reciente' }), 'lista');
});

test('copyEstadoSesiones distingue vacio, sin coincidencias y error', () => {
  assert.deepEqual(copyEstadoSesiones('vacio'), {
    titulo: 'Aún no hay sesiones de capacitación',
    texto: 'Registra la primera para medir asistencia, temáticas y canastas.',
    accion: 'Registrar la primera sesión',
  });
  assert.deepEqual(copyEstadoSesiones('sin-coincidencias'), {
    titulo: 'Sin coincidencias',
    texto: 'Prueba con otra sede o limpia la búsqueda.',
    accion: 'Limpiar filtros',
  });
  assert.deepEqual(copyEstadoSesiones('error', 'Fallo de red'), {
    titulo: 'No se pudieron cargar las sesiones',
    texto: 'Fallo de red',
    accion: 'Reintentar',
  });
  assert.equal(copyEstadoSesiones('lista'), null);
});

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('la pagina declara las dos subvistas y el resumen de sesiones', () => {
  const pagina = leer('src/pages/voluntariados.astro');
  for (const id of [
    'tabBtnVoluntarios', 'tabBtnSesiones',
    'viewVoluntariosPadron', 'viewVoluntariosSesiones',
    'voluntariosHeaderActions',
    'sesionesStatTotal', 'sesionesStatAsistencias', 'sesionesStatCanastas',
    'buscarSesion', 'filtroSesionSede',
    'sesionesEmpty', 'btnSesionVacia', 'sesionesTablaWrap',
  ]) {
    assert.match(pagina, new RegExp(`id="${id}"`));
  }
  assert.match(pagina, /<SortMenu[\s\S]{0,80}id="SesionesSort"/);
  assert.match(pagina, /OPCIONES_ORDEN_SESIONES/);
  assert.match(pagina, /id="cardSesionesA6"/);
  assert.match(pagina, /id="tbodySesionesA6"/);
  assert.match(pagina, /id="mobileCardsSesionesA6"/);
  assert.match(pagina, /id="btnExportSesionesCSV"/);
});

test('la vista cambia de panel y limpia filtros', () => {
  const vista = leer('src/scripts/views/VoluntariadosView.js');
  assert.match(vista, /cambiarVista\(vista/);
  assert.match(vista, /viewVoluntariosSesiones/);
  assert.match(vista, /_limpiarFiltrosSesiones/);
  assert.match(vista, /sesionesStatTotal/);
  assert.match(vista, /sesionesEmpty/);
  assert.match(vista, /_estadoSesiones\(\)/);
  assert.match(vista, /_sesionesVisibles\(\)/);
  assert.match(vista, /_bindControlesSesiones/);
  assert.match(vista, /_aplicarVista/);
  assert.match(vista, /getError\(\)/);
});

test('los estilos de la subvista usan clases y tokens del sistema', () => {
  const css = leer('src/styles/views-voluntariados.css');
  const compartido = leer('src/styles/views-comun.css');
  for (const clase of [
    '.voluntarios-subview-panel', '.sesiones-resumen', '.sesiones-toolbar', '.sesiones-empty',
  ]) {
    assert.ok(css.includes(clase), `Falta ${clase}`);
  }
  for (const clase of [
    '.voluntarios-view-tabs', '.voluntarios-tab-btn',
  ]) {
    assert.ok(compartido.includes(clase), `Falta ${clase} en views-comun.css`);
  }
  assert.doesNotMatch(css, /transition:\s*all/);
  assert.doesNotMatch(compartido, /transition:\s*all/);
});

test('las subvistas comparten el mismo boton de pestaña', () => {
  const comun = leer('src/styles/views-comun.css');
  for (const clase of [
    '.social-tab-btn', '.salud-tab-btn', '.educativo-tab-btn', '.colab-tab-btn', '.voluntarios-tab-btn',
  ]) {
    assert.ok(comun.includes(clase), `Falta ${clase} en views-comun.css`);
  }
  assert.match(comun, /\.social-view-tabs,[\s\S]{0,120}\.voluntarios-view-tabs/);
});

test('la subvista conserva los contratos existentes', () => {
  const pagina = leer('src/pages/voluntariados.astro');
  const vista = leer('src/scripts/views/VoluntariadosView.js');
  assert.match(pagina, /<ModalSesionA6 \/>/);
  assert.match(pagina, /<SesionDetalleModal \/>/);
  assert.match(vista, /exportarSesionesCSV/);
  assert.match(vista, /openDetalleSesion/);
});

test('las pestañas no animan el cambio de subvista', () => {
  const css = leer('src/styles/views-voluntariados.css');
  assert.doesNotMatch(css, /voluntarios-subview-panel[^}]*transition/s);
});

test('la exportacion de sesiones usa la lista filtrada', () => {
  const vista = leer('src/scripts/views/VoluntariadosView.js');
  const inicio = vista.indexOf('\n  exportarSesionesCSV() {');
  const fin = vista.indexOf('\n  },', inicio);
  const cuerpo = vista.slice(inicio, fin);
  assert.match(cuerpo, /this\._sesionesVisibles\(\)/);
  assert.doesNotMatch(cuerpo, /getAll\(\)\.filter/);
});

test('la toolbar de sesiones neutraliza la rejilla compartida y cumple touch', () => {
  const css = leer('src/styles/views-voluntariados.css');
  const compartido = leer('src/styles/views-comun.css');
  assert.match(css, /#mainContent #view-voluntarios \.sesiones-toolbar/);
  assert.match(css, /#view-voluntarios \.audit-toolbar:not\(\.sesiones-toolbar\)/);
  assert.match(compartido, /@media \(pointer: coarse\)[\s\S]{0,220}\.voluntarios-tab-btn/);
});
