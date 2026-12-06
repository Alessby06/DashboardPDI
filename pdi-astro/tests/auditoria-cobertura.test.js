import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('la asistencia deja un evento por jornada y por sesión', () => {
  const db = leer('src/scripts/core/db.js');
  assert.match(db, /educativo\.asistencia_jornada/);
  assert.match(db, /educativo\.asistencia_individual/);
  assert.match(db, /Jornada de asistencia guardada/);

  assert.match(leer('src/scripts/models/TallerBtfModel.js'), /social\.btf_asistencia/);
  assert.match(leer('src/scripts/models/EncuentroJacModel.js'), /educativo\.jac_asistencia/);
});

test('las exportaciones se registran con su sección', () => {
  const exportar = leer('src/scripts/ui/exportar.js');
  assert.match(exportar, /function registrarExportacion/);
  assert.match(exportar, /registrarExportacion\(config, archivo\)/);
  assert.match(exportar, /auditoria\.exportacion/);
  assert.match(exportar, /usuarios\.exportacion/);
  assert.match(exportar, /salud\.exportacion/);
  assert.match(exportar, /social\.exportacion/);
  assert.match(exportar, /addLog/);
});

test('las ediciones de colaborador y voluntario envían el diff', () => {
  const colaboradores = leer('src/scripts/views/ColaboradoresView.js');
  assert.match(colaboradores, /colaboradores\.edicion/);
  assert.match(colaboradores, /calcularDiff/);
  assert.match(colaboradores, /entidad_tipo: 'colaborador'/);

  const voluntariados = leer('src/scripts/views/VoluntariadosView.js');
  assert.match(voluntariados, /voluntariado\.edicion/);
  assert.match(voluntariados, /calcularDiff/);
  assert.match(voluntariados, /entidad_tipo: 'voluntario'/);
});
