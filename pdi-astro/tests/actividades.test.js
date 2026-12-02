// Resúmenes puros de BTF/JAC y guardas del esquema de persistencia.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resumenTalleresBtf, resumenEncuentrosJac } from '../src/scripts/utils/actividades.js';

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
    totalSesiones: 0, totalPadres: 0, totalFamilias: 0,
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
