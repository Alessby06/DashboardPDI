import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('Colectiva se monta y sincroniza solo al abrirse', () => {
  const vista = leer('src/scripts/views/AccionesNutricionalesView.js');

  assert.match(vista, /_refrescarColectiva\(\) \{/);
  assert.match(vista, /_sincronizarColectiva\(\) \{/);
  assert.match(vista, /if \(this\._colectivaSincronizada\) return;/);

  // Una entrada nueva no pinta la pestaña oculta; un refresco solo repinta la
  // Colectiva si está visible.
  assert.match(vista, /if \(!entradaNueva && this\._tabActiva === 'colectiva'\) \{\s*this\._refrescarColectiva\(\);/s);
  assert.match(vista, /if \(this\._tabActiva === 'colectiva'\) this\._refrescarColectiva\(\)/);

  const bloqueColectiva = vista.slice(vista.indexOf("if (tab === 'colectiva')"), vista.indexOf("} else if (tab === 'reposteria')"));
  assert.match(bloqueColectiva, /this\._sincronizarColectiva\(\)/);
  assert.match(bloqueColectiva, /this\._refrescarColectiva\(\)/);

  // Repostería enlaza su formulario al entrar, no en el arranque general.
  const bloqueReposteria = vista.slice(vista.indexOf("} else if (tab === 'reposteria')"), vista.indexOf("} else if (tab === 'jac')"));
  assert.match(bloqueReposteria, /TalleresReposteriaView\.init\(\)/);
});

test('salud.js no monta Repostería escondida en el arranque', () => {
  const pagina = leer('src/scripts/pages/salud.js');

  // El refresco de datos solo toca Repostería si su pestaña está activa.
  assert.match(
    pagina,
    /document\.addEventListener\("pdi:datos-actualizados", \(\) => \{\s*if \(document\.getElementById\("tabBtnSaludReposteria"\)\?\.getAttribute\("aria-selected"\) === "true"\) \{\s*TalleresReposteriaView\.init\(\);/s,
  );

  // montar() también es condicional.
  const montar = pagina.slice(pagina.indexOf('function montar()'), pagina.indexOf('async function iniciar()'));
  assert.match(montar, /AccionesNutricionalesView\.init\(\)/);
  assert.match(montar, /if \(document\.getElementById\("tabBtnSaludReposteria"\)\?\.getAttribute\("aria-selected"\) === "true"\)/);
  assert.match(montar, /TalleresReposteriaView\.init\(\)/);

  // Ya no queda el refresco incondicional de la pestaña oculta.
  assert.doesNotMatch(pagina, /AccionesNutricionalesView\.actualizarSelectorUsuarios\(\);\s*TalleresReposteriaView/);
});
