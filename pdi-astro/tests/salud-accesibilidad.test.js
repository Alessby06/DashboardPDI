import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('las pestañas de Salud siguen el patrón tab/tabpanel', () => {
  const pagina = leer('src/pages/salud.astro');
  const jac = leer('src/components/EncuentrosJacPanel.astro');

  // Cuatro pestañas y sus paneles, cada uno etiquetado por su pestaña.
  assert.equal((pagina.match(/role="tab"/g) || []).length, 4);
  assert.equal((pagina.match(/role="tabpanel"/g) || []).length, 3);
  assert.match(jac, /id="viewSocialJac" role="tabpanel" aria-labelledby="tabBtnSaludJac"/);

  assert.match(pagina, /id="viewSaludIndividual" role="tabpanel" aria-labelledby="tabBtnSaludIndividual"/);
  assert.match(pagina, /id="viewSaludColectiva" role="tabpanel" aria-labelledby="tabBtnSaludColectiva"/);
  assert.match(pagina, /id="viewSaludReposteria" role="tabpanel" aria-labelledby="tabBtnSaludReposteria"/);

  // Roving tabindex: solo la activa entra en el orden de tabulación.
  assert.match(pagina, /id="tabBtnSaludIndividual"[^>]*tabindex="0"/);
  assert.match(pagina, /id="tabBtnSaludColectiva"[^>]*tabindex="-1"/);
  assert.match(pagina, /id="tabBtnSaludReposteria"[^>]*tabindex="-1"/);
  assert.match(pagina, /id="tabBtnSaludJac"[^>]*tabindex="-1"/);
});

test('el teclado mueve y activa las pestañas', () => {
  const vista = leer('src/scripts/views/AccionesNutricionalesView.js');
  assert.match(vista, /querySelectorAll\('\[role="tab"\]'\)/);
  assert.match(vista, /evento\.key === 'ArrowRight'/);
  assert.match(vista, /evento\.key === 'ArrowLeft'/);
  assert.match(vista, /evento\.key === 'Home'/);
  assert.match(vista, /evento\.key === 'End'/);
  assert.match(vista, /btnInd\.tabIndex = tab === 'individual' \? 0 : -1/);
  assert.match(vista, /btnJac\.tabIndex = tab === 'jac' \? 0 : -1/);
  assert.match(vista, /tabs\[destino\]\.focus\(\)/);
});

test('todas las cabeceras de Salud declaran su alcance', () => {
  for (const ruta of ['src/pages/salud.astro', 'src/components/EncuentrosJacPanel.astro']) {
    const html = leer(ruta);
    const total = (html.match(/<th\b/g) || []).length;
    const conScope = (html.match(/<th\b[^>]*scope="col"/g) || []).length;
    assert.ok(total > 0, `${ruta}: sin cabeceras`);
    assert.equal(conScope, total, `${ruta}: ${total - conScope} cabeceras sin scope`);
  }
});

test('los campos de Salud tienen nombre accesible', () => {
  const pagina = leer('src/pages/salud.astro');
  const jac = leer('src/components/EncuentrosJacPanel.astro');
  assert.match(pagina, /id="inputSaludSearch"[^>]*aria-label="Buscar usuario/);
  assert.match(pagina, /id="selectSaludPageSize"[^>]*aria-label="Evaluaciones por página"/s);
  assert.match(jac, /id="invitadoNombreJac"[^>]*aria-label="Nombre del invitado"/);
  assert.match(jac, /id="invitadoEdadJac"[^>]*aria-label="Edad del invitado"/);
});

test('las pestañas táctiles mantienen 44 px', () => {
  const css = leer('src/styles/views-comun.css');
  const bloque = css.slice(css.indexOf('@media (pointer: coarse)'));
  assert.match(bloque, /\.social-tab-btn[\s\S]*?min-height: 44px/);
});
