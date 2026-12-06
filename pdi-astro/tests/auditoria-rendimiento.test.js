import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('el listado puede pedir facets y total por separado', () => {
  const consulta = leer('../api/_auditoriaConsulta.mjs');
  assert.match(consulta, /incluirFacets/);
  assert.match(consulta, /incluirTotal/);
  assert.match(consulta, /export function construirConteo/);
  assert.match(consulta, /facets.*!== '0'/);
  assert.match(consulta, /total.*!== '0'/);
});

test('la API no calcula recuentos que el cliente no pidiÃ³', () => {
  const api = leer('../api/_cuentaBase.mjs');
  assert.match(api, /listado\.incluirTotal/);
  assert.match(api, /listado\.incluirFacets/);
  assert.match(api, /const consultas = \[\]/);
  assert.match(api, /if \(listado\.incluirFacets\) \{/);
});

test('la vista pinta la tabla antes que los recuentos', () => {
  const vista = leer('src/scripts/views/AuditView.js');
  assert.match(vista, /TTL_RECUENTOS/);
  assert.match(vista, /_claveFiltros\(\)/);
  assert.match(vista, /_cargarRecuentos\(clave\)/);
  assert.match(vista, /facets: false,\s*total: false/);
  assert.match(vista, /facets: true,\s*total: true/);
  assert.match(vista, /facets: false,\s*total: pagina === 1/);
});

test('auditoría no hidrata todos los modelos', () => {
  assert.match(leer('src/scripts/pages/auditoria.js'), /arrancarComun\(\{ datos: false \}\)/);
  const bootstrap = leer('src/scripts/core/Bootstrap.js');
  assert.match(bootstrap, /opciones\.datos !== false/);
  assert.match(bootstrap, /iniciarServiciosDeSesion\(slug, cuenta, opciones\)/);
});

test('fetchBitacora transporta los dos flags', () => {
  const db = leer('src/scripts/core/db.js');
  assert.match(db, /facets = true, total = true/);
  assert.match(db, /params\.set\('facets', '0'\)/);
  assert.match(db, /params\.set\('total', '0'\)/);
});

test('el script de Ã­ndices cubre severidad, mÃ³dulo y autor', () => {
  const script = leer('scripts/migrar-indices-auditoria.mjs');
  for (const indice of ['idx_bitacora_marca', 'idx_bitacora_severidad', 'idx_bitacora_modulo', 'idx_bitacora_autor', 'idx_bitacora_busqueda']) {
    assert.match(script, new RegExp(indice));
  }
  assert.match(script, /IF NOT EXISTS/);
  assert.match(script, /FULLTEXT ANALYZER/);
  assert.match(script, /DEFINE ANALYZER/);
});

test('login y logout exitosos dejan evento', () => {
  const api = leer('../api/_cuentaBase.mjs');
  assert.match(api, /codigo: 'cuenta\.login'/);
  assert.match(api, /codigo: 'cuenta\.logout'/);
  assert.match(api, /async function logout\(request, cfg\)/);
});

