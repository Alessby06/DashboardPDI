import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('Acciones Nutricionales enlaza una sola vez por documento', () => {
  const vista = leer('src/scripts/views/AccionesNutricionalesView.js');

  // El marcador es la raíz del DOM, no un booleano del módulo: al volver por
  // navegación SPA hay que enlazar los botones nuevos.
  assert.match(vista, /_raizEnlazada: null/);
  assert.match(vista, /const raiz = document\.getElementById\('view-salud'\)/);
  assert.match(vista, /const entradaNueva = Boolean\(raiz && this\._raizEnlazada !== raiz\)/);
  assert.match(vista, /this\._aplicarVistaDesdeUrl\(\)/);

  // La sincronización se hace una vez y solo al abrir Colectiva; un refresco
  // de datos no vuelve a descargar acciones ni sesiones.
  assert.match(vista, /_colectivaSincronizada = false/);
  assert.match(vista, /_sincronizarColectiva\(\)/);
  assert.equal((vista.match(/void this\.sincronizar\(\)/g) || []).length, 1);

  const bloque = vista.slice(vista.indexOf('if (entradaNueva)'), vista.indexOf('// Mientras la nube responde'));
  assert.match(bloque, /this\.enlazarPestanasPrincipales\(\)/);
  assert.match(bloque, /this\.enlazarSubsecciones\(\)/);

  // Los formularios ya se protegían con dataset.bound.
  assert.match(vista, /form\.dataset\.bound === 'true'/);
});

test('Talleres de Repostería no duplica el submit', () => {
  const vista = leer('src/scripts/views/TalleresReposteriaView.js');
  assert.match(vista, /form\.dataset\.bound === 'true'/);
  assert.match(vista, /form\.dataset\.bound = 'true'/);
});

test('CRED no declara un vacío antes de que la nube confirme', () => {
  const vista = leer('src/scripts/views/SaludCredView.js');
  assert.match(vista, /_datosConfirmados\(\)/);
  assert.match(vista, /estadoActual\(\) === "ok"/);
  assert.match(vista, /esperandoDatos/);
  assert.match(vista, /Cargando evaluaciones CRED…/);
  assert.match(vista, /tbody\.setAttribute\("aria-busy", "true"\)/);
});

test('la tabla CRED reserva ancho para el DNI y las acciones', () => {
  const css = leer('src/styles/views-salud.css');
  // Identidad automática: se queda con el sobrante.
  assert.match(css, /#cardSaludEvaluaciones \.data-table thead th:nth-child\(1\) \{ text-align: left; \}/);
  // Tres botones de 30 px + dos huecos de 6 + padding de 14: 130 px.
  // El ancho vive en el contrato compartido .data-table--acciones.
  const comun = leer('src/styles/views-comun.css');
  assert.match(comun, /\.data-table\.data-table--acciones td:last-child \{[\s\S]*?width: 132px;/);
  assert.match(leer('src/pages/salud.astro'), /data-table--acciones/);
  assert.doesNotMatch(css, /#cardSaludEvaluaciones \.data-table thead th:nth-child\(1\) \{ width:/);
});
