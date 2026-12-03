// Permisos por sede, responsables/apoyos y edición/cancelación.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluarSede } from '../src/scripts/auth/alcance.js';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('la regla de sede permite solo las sedes asignadas', () => {
  assert.equal(evaluarSede('sede:santa_rosa', ['sede:santa_rosa'], true), true);
  assert.equal(evaluarSede('sede:ano_nuevo', ['sede:santa_rosa'], true), false);
  assert.equal(evaluarSede('', ['sede:santa_rosa'], true), false);
  assert.equal(evaluarSede('sede:santa_rosa', [], false), true);
});

test('las vistas limitan datos, formularios y casos por sede', () => {
  for (const archivo of ['TalleresBtfView.js', 'EncuentrosJacView.js']) {
    const src = leer(`src/scripts/views/${archivo}`);
    assert.match(src, /alcanceCompleto/);
    assert.match(src, /sedesDeCuenta/);
    assert.match(src, /SedeModel/);
    assert.match(src, /puedeUsarSede/);
    assert.match(src, /puedeEditar/);
  }
  const btf = leer('src/scripts/views/TalleresBtfView.js');
  assert.match(btf, /poblarCasos[\s\S]*?permitidas/);
});

test('los formularios usan responsables y apoyos del equipo', () => {
  const btf = leer('src/components/TalleresBtfPanel.astro');
  const jac = leer('src/components/EncuentrosJacPanel.astro');
  const vistaJac = leer('src/scripts/views/EncuentrosJacView.js');
  assert.match(btf, /<select id="btfResponsable"/);
  assert.match(btf, /id="btnElegirApoyosBtf"/);
  assert.match(btf, /id="drawerPickerBtf"/);
  assert.doesNotMatch(btf, /<select id="btfApoyos"/);
  assert.match(jac, /id="btnCambiarFacilitadoraJac"/);
  assert.match(jac, /id="btnElegirApoyosJac"/);
  assert.match(jac, /id="drawerPickerJac"/);
  assert.match(vistaJac, /resetFacilitadora/);
  assert.match(vistaJac, /colaboradorPorNombre\(cuenta\.nombre\)/);
  assert.match(vistaJac, /rol === 'coord' \|\| cuenta\.rol === 'admin'/);
  assert.doesNotMatch(jac, /<select id="jacFacilitadora"/);
  assert.doesNotMatch(jac, /<select id="jacApoyos"/);
});

test('la edición y cancelación están conectadas al estado', () => {
  const btf = leer('src/components/TalleresBtfPanel.astro');
  const jac = leer('src/components/EncuentrosJacPanel.astro');
  const db = leer('src/scripts/core/db.js');
  assert.match(btf, /id="drawerEstadoBtf"/);
  assert.match(jac, /id="drawerEstadoJac"/);
  assert.match(db, /motivo_cancelacion = IF \$estado = 'cancelada'/);
  assert.match(db, /actualizarEstadoTallerBtf/);
  assert.match(db, /actualizarEstadoEncuentroJac/);
});
