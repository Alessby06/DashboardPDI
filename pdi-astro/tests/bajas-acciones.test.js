import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('padrón y voluntariados ofrecen baja en Acciones como colaboradores', () => {
  const padron = leer('src/scripts/views/BeneficiariosView.js');
  const voluntariados = leer('src/scripts/views/VoluntariadosView.js');
  const css = leer('src/styles/views-comun.css');

  assert.match(padron, /window\.eliminarBeneficiario/);
  assert.match(padron, /row-action--danger/);
  assert.match(padron, /BeneficiarioModel\.delete\(/);
  assert.match(padron, /_vista !== "archivo"/);

  assert.match(voluntariados, /window\.eliminarVoluntario/);
  assert.match(voluntariados, /row-action--danger/);
  assert.match(voluntariados, /VoluntarioModel\.delete\(/);

  assert.match(css, /\.row-action--danger:hover/);
  assert.match(css, /var\(--text-danger\)/);
});
