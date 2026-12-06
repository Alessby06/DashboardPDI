import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

// La lista de usuarios se filtra en una hoja, no en una rejilla de selects
// siempre visible. El selector de quien deriva también es una hoja con lista
// buscable, no un desplegable nativo.
test('los filtros de derivación viven en su propia hoja', () => {
  const modales = leer('src/components/GlobalModals.astro');
  const paso = modales.slice(
    modales.indexOf('id="derivPasoDatos"') - 600,
    modales.indexOf('id="formNuevaDerivacion"'),
  );
  assert.doesNotMatch(paso, /id="derivFiltroSede"/);
  assert.match(modales, /id="derivAbrirFiltros"/);
  assert.match(modales, /id="derivFiltrosSheet"/);
  assert.match(modales, /id="derivFiltrosChipsBar"/);

  const hoja = modales.slice(
    modales.indexOf('id="derivFiltrosSheet"'),
    modales.indexOf('id="derivReferenteSheet"'),
  );
  for (const id of ['derivFiltroSede', 'derivFiltroEdadMin', 'derivFiltroPrograma', 'derivFiltroSexo', 'derivOrden']) {
    assert.match(hoja, new RegExp(`id="${id}"`));
  }
});

test('quién deriva se elige en una hoja con búsqueda', () => {
  const modales = leer('src/components/GlobalModals.astro');
  assert.match(modales, /id="derivReferenteTrigger"/);
  assert.match(modales, /id="derivReferenteSheet"/);
  assert.match(modales, /id="derivReferenteBuscar"/);
  assert.match(modales, /id="derivReferentesLista"/);

  const vista = leer('src/scripts/views/DerivacionView.js');
  assert.match(vista, /_abrirReferentes\(\)/);
  assert.match(vista, /_renderReferentes\(texto\)/);
  assert.match(vista, /_elegirReferente\(indice\)/);
  assert.match(vista, /normalizarTexto/);
});

test('la hoja de filtros actualiza contador, chips y acción', () => {
  const vista = leer('src/scripts/views/DerivacionView.js');
  assert.match(vista, /_actualizarFiltrosUI\(\)/);
  assert.match(vista, /padron-chip/);
  assert.match(vista, /data-deriv-chip/);
  assert.match(vista, /Ver \$\{total\} \$\{total === 1 \? 'usuario' : 'usuarios'\}/);

  const css = leer('src/styles/views-social.css');
  assert.match(css, /\.deriv-toolbar \{/);
  assert.match(css, /\.deriv-picker-field \.pdi-select \{\s*display: none;/);
  assert.match(css, /\.deriv-result-avatar/);
  assert.match(css, /\.deriv-selected-kicker/);
});
