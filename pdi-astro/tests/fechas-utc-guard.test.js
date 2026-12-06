import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const RAIZ = new URL('../src/scripts/', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, RAIZ), 'utf8');
const VISTAS = [
  'views/AccionesEducativasView.js', 'views/AccionesNutricionalesView.js',
  'views/TalleresBtfView.js', 'views/TalleresReposteriaView.js',
  'views/DerivacionView.js', 'views/EncuentrosJacView.js',
  'views/EvaluacionView.js', 'views/SocialKanbanView.js',
  'views/DashboardView.js', 'views/VoluntariadosView.js',
  'views/AuditView.js', 'utils/actividades.js', 'core/accionesProgramaStore.js',
];

test('las vistas no usan el día UTC como fecha por defecto', () => {
  for (const ruta of VISTAS) {
    assert.doesNotMatch(leer(ruta), /new Date\(\)\.toISOString\(\)\.slice\(0, ?10\)/, ruta);
  }
});
