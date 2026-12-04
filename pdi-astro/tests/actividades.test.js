// Resúmenes puros de BTF/JAC y guardas del esquema de persistencia.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resumenTalleresBtf,
  resumenEncuentrosJac,
  prepararTallerBtf,
  prepararEncuentroJac,
  coberturaUnica,
} from '../src/scripts/utils/actividades.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, '..');

test('el resumen BTF suma sesiones, padres y familias por distrito', () => {
  const resumen = resumenTalleresBtf([
    { distrito: 'Comas', participantesPadres: 12, familiasPadron: 5 },
    { distrito: 'Carabayllo', participantesPadres: 8, familiasPadron: 3 },
    { distrito: 'Comas', participantesPadres: 4, familiasPadron: 2 },
    { distrito: '', participantesPadres: 1, familiasPadron: 1 },
  ]);

  assert.equal(resumen.totalSesiones, 4);
  assert.equal(resumen.totalPadres, 25);
  assert.equal(resumen.totalFamilias, 11);
  assert.equal(resumen.comas, 16);
  assert.equal(resumen.carabayllo, 8);
  assert.equal(resumen.otras, 1);
});

test('el resumen BTF tolera listas vacías y valores inválidos', () => {
  assert.deepEqual(resumenTalleresBtf([]), {
    comas: 0, carabayllo: 0, otras: 0,
    totalSesiones: 0, totalRealizadas: 0, totalProgramadas: 0, totalCanceladas: 0,
    totalPadres: 0, totalFamilias: 0,
  });
  const resumen = resumenTalleresBtf([{ distrito: 'Comas', participantesPadres: 'x', familiasPadron: -2 }]);
  assert.equal(resumen.totalPadres, 0);
  assert.equal(resumen.totalFamilias, 0);
});

test('el resumen JAC separa niños, preadolescentes y total', () => {
  const resumen = resumenEncuentrosJac([
    { distrito: 'Comas', participantesNinos: 8, participantesPreadolescentes: 3 },
    { distrito: 'Carabayllo', participantesNinos: 2, participantesPreadolescentes: 1 },
    { distrito: 'Comas', participantesNinos: 4, participantesPreadolescentes: 0 },
  ]);

  assert.equal(resumen.totalEncuentros, 3);
  assert.equal(resumen.totalNinos, 14);
  assert.equal(resumen.totalPreadolescentes, 4);
  assert.equal(resumen.totalParticipantes, 18);
  assert.equal(resumen.comas, 15);
  assert.equal(resumen.carabayllo, 3);
});

test('programadas y canceladas no cuentan como realizadas ni como asistencia', () => {
  const btf = resumenTalleresBtf([
    { estado: 'programada', distrito: 'Comas', participantesPadres: 6, familiasPadron: 4 },
    { estado: 'cancelada', distrito: 'Comas', participantesPadres: 5, familiasPadron: 3 },
  ]);
  assert.equal(btf.totalRealizadas, 0);
  assert.equal(btf.totalProgramadas, 1);
  assert.equal(btf.totalCanceladas, 1);
  assert.equal(btf.totalPadres, 0);
  assert.equal(btf.comas, 0);

  const jac = resumenEncuentrosJac([
    { estado: 'programada', distrito: 'Comas', participantesNinos: 5, participantesPreadolescentes: 2 },
  ]);
  assert.equal(jac.totalRealizados, 0);
  assert.equal(jac.totalParticipantes, 0);
});

test('el esquema crea las tablas y prohíbe el borrado físico', () => {
  const sql = fs.readFileSync(path.join(RAIZ, 'scripts', 'migracion-actividades.surql'), 'utf8');
  const prefijos = { taller_btf: 'btf', encuentro_jac: 'jac' };
  for (const tabla of ['taller_btf', 'encuentro_jac']) {
    assert.match(sql, new RegExp(`DEFINE TABLE IF NOT EXISTS ${tabla}`));
    assert.match(sql, new RegExp(`previene_delete_${tabla}`));
    assert.match(sql, new RegExp(`idx_${prefijos[tabla]}_origen`));
  }
  assert.match(sql, /origen_id/);
  assert.match(sql, /caso_anterior/);
  assert.match(sql, /'Sin datos'/);
});

test('los modelos guardan en la nube y no en localStorage', () => {
  for (const archivo of ['TallerBtfModel.js', 'EncuentroJacModel.js']) {
    const src = fs.readFileSync(path.join(RAIZ, 'src', 'scripts', 'models', archivo), 'utf8');
    assert.doesNotMatch(src, /StorageService\.setItem/);
    assert.match(src, /migrarLocales/);
    assert.match(src, /await .*\.cargar|async cargar/);
  }
});

test('el esquema v2 agrega ciclos, asistencia y estados', () => {
  const sql = fs.readFileSync(path.join(RAIZ, 'scripts', 'migracion-actividades-v2.surql'), 'utf8');
  for (const tabla of ['ciclo_btf', 'asistente_btf', 'asistente_jac']) {
    assert.match(sql, new RegExp(`DEFINE TABLE IF NOT EXISTS ${tabla}`));
    assert.match(sql, new RegExp(`previene_delete_${tabla}`));
  }
  for (const campo of ['estado', 'ciclo_id', 'responsable_id', 'apoyos']) {
    assert.match(sql, new RegExp(`DEFINE FIELD IF NOT EXISTS ${campo} ON taller_btf`));
  }
  for (const campo of ['iglesia_id', 'consentimiento', 'estado', 'responsable_id']) {
    assert.match(sql, new RegExp(`DEFINE FIELD IF NOT EXISTS ${campo} ON encuentro_jac`));
  }
});

test('los constructores conservan estado y consentimiento', () => {
  const btf = prepararTallerBtf({
    sede: 'Santa Rosa', fecha: '2026-12-02', estado: 'programada', cicloId: 'ciclo_btf:1', casoId: 'caso_social:1',
  });
  assert.equal(btf.estado, 'programada');
  assert.equal(btf.cicloId, 'ciclo_btf:1');
  assert.equal(btf.casoId, 'caso_social:1');
  assert.equal(prepararTallerBtf({ sede: 'Santa Rosa' }).estado, 'realizada');

  const jac = prepararEncuentroJac({
    sede: 'Año Nuevo', consentimiento: true, estado: 'cancelada', iglesiaId: 'colaborador:1',
  });
  assert.equal(jac.consentimiento, true);
  assert.equal(jac.estado, 'cancelada');
  assert.equal(jac.iglesiaId, 'colaborador:1');
});

test('la asistencia BTF actualiza conteos y marca la sesión como realizada', () => {
  const db = fs.readFileSync(path.join(RAIZ, 'src', 'scripts', 'core', 'db.js'), 'utf8');
  assert.match(db, /participantes_padres = \$padres/);
  assert.match(db, /familias_padron = \$familias/);
  assert.match(db, /estado = IF \$padres > 0 AND estado != 'cancelada' \{ 'realizada' \}/);
  assert.match(db, /CREATE asistente_btf CONTENT/);
});

test('JAC usa iglesia del catálogo y actualiza la asistencia nominal', () => {
  const vista = fs.readFileSync(path.join(RAIZ, 'src', 'scripts', 'views', 'EncuentrosJacView.js'), 'utf8');
  const panel = fs.readFileSync(path.join(RAIZ, 'src', 'components', 'EncuentrosJacPanel.astro'), 'utf8');
  const db = fs.readFileSync(path.join(RAIZ, 'src', 'scripts', 'core', 'db.js'), 'utf8');
  assert.match(panel, /id="btnElegirIglesiaJac"/);
  assert.match(panel, /id="drawerPickerJac"/);
  assert.match(vista, /_iglesiasDisponibles/);
  assert.match(vista, /a\._qid/);
  assert.match(db, /participantes_ninos = \$ninos/);
  assert.match(db, /participantes_preadolescentes = \$preadolescentes/);
  assert.match(db, /CREATE asistente_jac CONTENT/);
});

test('la cobertura única no duplica personas ni cuenta invitados', () => {
  const lista = [
    { personaId: 'persona:1', tipo: 'cuidador' },
    { personaId: 'persona:1', tipo: 'cuidador' },
    { personaId: 'persona:2', tipo: 'cuidador' },
    { personaId: '', tipo: 'invitado' },
    { personaId: 'persona:3', tipo: 'nino' },
  ];
  assert.equal(coberturaUnica(lista), 3);
  assert.equal(coberturaUnica(lista, ['nino', 'preadolescente']), 1);
  assert.equal(coberturaUnica([], []), 0);
});

test('los reportes tienen filtro, tabla y exportación CSV', () => {
  for (const archivo of ['TalleresBtfView.js', 'EncuentrosJacView.js']) {
    const src = fs.readFileSync(path.join(RAIZ, 'src', 'scripts', 'views', archivo), 'utf8');
    assert.match(src, /renderReporte/);
    assert.match(src, /exportarReporte/);
    assert.match(src, /CsvExporter\.descargar/);
    assert.match(src, /Exportar\?\.solicitar/);
  }
  for (const panel of ['TalleresBtfPanel.astro', 'EncuentrosJacPanel.astro']) {
    const src = fs.readFileSync(path.join(RAIZ, 'src', 'components', panel), 'utf8');
    assert.match(src, /drawerReporte/);
    assert.match(src, /Exportar CSV/);
  }
  const db = fs.readFileSync(path.join(RAIZ, 'src', 'scripts', 'core', 'db.js'), 'utf8');
  assert.match(db, /fetchAsistenciasBtf/);
  assert.match(db, /fetchAsistenciasJac/);
});

