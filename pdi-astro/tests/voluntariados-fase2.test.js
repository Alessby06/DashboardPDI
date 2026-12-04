import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEMATICAS_A6 } from '../src/scripts/core/consultasSesion.js';

// Guardas de la fase 2: la sesión A6 es la fuente de la capacitación y la
// canasta es una donación de la sesión, no un contador por voluntaria.
const RAIZ = new URL('../src/', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, RAIZ), 'utf8');

test('el modal A6 tiene fecha, temática, facilitador, asistentes y canastas', () => {
  const modal = leer('components/ModalSesionA6.astro');
  for (const id of [
    'modalSesionA6',
    'sesionFecha',
    'sesionSede',
    'sesionTematica',
    'sesionTematicaOtra',
    'sesionFacilitador',
    'sesionFacilitadorOtro',
    'sesionAdultos',
    'sesionNinos',
    'sesionCanastas',
    'sesionAsistentes',
    'sesionObservaciones',
  ]) {
    assert.match(modal, new RegExp(`id="${id}"`));
  }
});

test('la página monta la tarjeta de sesiones y el modal', () => {
  const pagina = leer('pages/voluntariados.astro');
  assert.match(pagina, /import ModalSesionA6/);
  assert.match(pagina, /id="cardSesionesA6"/);
  assert.match(pagina, /id="tbodySesionesA6"/);
  assert.match(pagina, /<ModalSesionA6 \/>/);
});

test('la vista usa SesionModel y retiró el modal viejo de capacitación', () => {
  const vista = leer('scripts/views/VoluntariadosView.js');
  assert.match(vista, /SesionModel/);
  assert.match(vista, /openModalSesionA6/);
  assert.match(vista, /_renderSesiones/);
  assert.match(vista, /_fechaCorta/);
  assert.doesNotMatch(vista, /modalCapacitacionVoluntarias/);
  assert.doesNotMatch(vista, /openModalCapacitacion/);
});

test('la ficha muestra sesiones y canastas donadas', () => {
  const modales = leer('components/GlobalModals.astro');
  assert.match(modales, /id="fichaVolSesiones"/);
  assert.match(modales, /id="fichaVolCanastasDonadas"/);
  assert.doesNotMatch(modales, /modalCapacitacionVoluntarias/);
  assert.doesNotMatch(modales, /chkEntregarCanastaCap/);
});

test('el esquema define sesión y asistencia como tablas propias', () => {
  const sql = readFileSync(new URL('../scripts/migracion-sesiones-a6.surql', import.meta.url), 'utf8');
  assert.match(sql, /DEFINE TABLE IF NOT EXISTS sesion TYPE NORMAL SCHEMAFULL/);
  assert.match(sql, /DEFINE TABLE IF NOT EXISTS sesion_asistencia TYPE NORMAL SCHEMAFULL/);
  assert.match(sql, /DEFINE FIELD IF NOT EXISTS canastas_donadas ON sesion/);
  assert.match(sql, /DEFINE FIELD IF NOT EXISTS legado ON sesion/);
  assert.match(sql, /idx_sesion_asistencia_unica/);
});

test('el módulo nutricional lee y escribe las capacitaciones en sesion', () => {
  const modelo = leer('scripts/models/AccionNutricionalModel.js');
  const vista = leer('scripts/views/AccionesNutricionalesView.js');
  const db = leer('scripts/core/db.js');
  assert.match(modelo, /SesionModel\.crear/);
  assert.match(modelo, /permitirSinAsistentes: asistentes\.length === 0/);
  assert.match(modelo, /sesion\.tipo === "capacitacion"/);
  assert.match(modelo, /cargarSesiones/);
  assert.match(modelo, /asistentesNombres/);
  assert.doesNotMatch(modelo, /\[STORAGE_KEY_CAPACITACIONES, 'capacitacion_voluntarias'\]/);
  assert.match(vista, /cargarSesiones/);
  assert.match(vista, /poblarAsistentesCapacitacion/);
  assert.match(vista, /chkCapAsistente/);
  assert.match(db, /permitirSinAsistentes/);
});

test('el formulario de Salud pide asistentes nominales', () => {
  const salud = leer('pages/salud.astro');
  assert.match(salud, /id="capVolAsistentes"/);
  assert.match(salud, /Asistentes \(Voluntarias\)/);
  assert.match(salud, /id="capVolParticipantes"[^>]*readonly/);
});

test('el distrito de la capacitación sigue a la sede elegida', () => {
  const salud = leer('pages/salud.astro');
  const vista = leer('scripts/views/AccionesNutricionalesView.js');
  assert.match(salud, /data-distrito=\{s\.distrito\}/);
  assert.match(vista, /selectedOptions\?\.\[0\]\?\.dataset\?\.distrito/);
});

test('la tarjeta de sesiones tiene versión móvil en tarjetas', () => {
  const pagina = leer('pages/voluntariados.astro');
  const vista = leer('scripts/views/VoluntariadosView.js');
  const css = leer('styles/views-voluntariados.css');
  assert.match(pagina, /id="mobileCardsSesionesA6"/);
  assert.match(vista, /sesion-a6-card/);
  assert.match(css, /\.sesiones-a6-mobile/);
});

test('el orden entra en la clave de repintado antes del guard', () => {
  const vista = leer('scripts/views/VoluntariadosView.js');
  const iOrdenar = vista.indexOf('list = this._ordenarLista(list)');
  const iSerial = vista.indexOf('const serial =', iOrdenar);
  assert.ok(iOrdenar > 0 && iSerial > iOrdenar);
  assert.match(vista.slice(iSerial, iSerial + 140), /\$\{this\._sortKey\}-\$\{this\._sortDir\}/);
});

test('el catálogo A6 es el mismo en Salud y en Voluntariados', () => {
  const salud = leer('pages/salud.astro');
  const valores = [...salud.matchAll(/name="chkCapTematica" value="([^"]+)"/g)]
    .map((coincidencia) => coincidencia[1]);
  assert.deepEqual(valores, TEMATICAS_A6);
});

test('el alta del padrón usa el catálogo compartido y calcula participantes', () => {
  const modal = leer('components/ModalSesionA6.astro');
  const vista = leer('scripts/views/VoluntariadosView.js');
  assert.match(modal, /id="sesionTematica" class="vol-check-grid"/);
  assert.match(modal, /id="sesionSede" class="form-control" required/);
  assert.match(modal, /id="sesionAdultos"[^>]*readonly/);
  assert.match(vista, /TEMATICAS_A6/);
  assert.match(vista, /_actualizarConteoParticipantes/);
});

test('la tarjeta ofrece detalle y exportación de sesiones', () => {
  const pagina = leer('pages/voluntariados.astro');
  const vista = leer('scripts/views/VoluntariadosView.js');
  const css = leer('styles/views-voluntariados.css');
  assert.match(pagina, /id="btnExportSesionesCSV"/);
  assert.match(pagina, /<SesionDetalleModal \/>/);
  assert.match(vista, /exportarSesionesCSV/);
  assert.match(vista, /openDetalleSesion/);
  assert.match(css, /\.btn-ver-detalle/);
});

test('el toast sube cuando hay un drawer abierto', () => {
  const css = leer('styles/components.css');
  assert.match(css, /body:has\(\.modal-backdrop\.drawer\.open\) \.toast-container/);
});

test('la migración de legado y el borrado del contador están guardados', () => {
  const migrar = readFileSync(new URL('../scripts/migrar-capacitaciones-a-sesiones.mjs', import.meta.url), 'utf8');
  const borrar = readFileSync(new URL('../scripts/borrar-canastas-voluntario.mjs', import.meta.url), 'utf8');
  assert.match(migrar, /legado: true/);
  assert.match(migrar, /--apply/);
  assert.match(borrar, /exigirPermiso/);
  assert.match(borrar, /canastas_recibidas = 0/);
});
