import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('social usa el sistema canónico de botones', () => {
  const social = leer('src/pages/social.astro');
  const layout = leer('src/layouts/AppLayout.astro');
  assert.match(layout, /import '\.\.\/styles\/buttons\.css'/);
  assert.match(social, /class="btn btn--primary"/);
  assert.match(social, /class="btn btn--secondary"/);
  assert.doesNotMatch(social, /class="btn-action/);

  const css = leer('src/styles/buttons.css');
  for (const variante of ['btn--primary', 'btn--secondary', 'btn--ghost', 'btn--danger']) {
    assert.match(css, new RegExp(`\\.${variante}\\b`));
  }
});

test('iniciar y registrar evaluación no comparten icono', () => {
  const vista = leer('src/scripts/views/SocialKanbanView.js');
  assert.match(vista, /Registrar evaluación", icon: "archivo\.lista"/);
  assert.match(vista, /accion\.abrir", \{ size: 13 \}\)[\s\S]{0,80}Iniciar evaluación/);
  assert.match(vista, /accion\.abrir", \{ size: 15 \}\)[\s\S]{0,80}Iniciar evaluación/);
  assert.doesNotMatch(vista, /Registrar evaluación", icon: "accion\.editar"/);
});
