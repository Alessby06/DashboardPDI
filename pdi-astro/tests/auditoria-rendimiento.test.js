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

test('la vista reutiliza recuentos al paginar y ordenar', () => {
  const vista = leer('src/scripts/views/AuditView.js');
  assert.match(vista, /TTL_RECUENTOS/);
  assert.match(vista, /_claveFiltros\(\)/);
  assert.match(vista, /facets: !facetsVigentes/);
  assert.match(vista, /total: !totalVigente/);
  assert.match(vista, /facets: false,\s*total: pagina === 1/);
});

test('fetchBitacora transporta los dos flags', () => {
  const db = leer('src/scripts/core/db.js');
  assert.match(db, /facets = true, total = true/);
  assert.match(db, /params\.set\('facets', '0'\)/);
  assert.match(db, /params\.set\('total', '0'\)/);
});

test('el script de Ã­ndices cubre severidad, mÃ³dulo y autor', () => {
  const script = leer('scripts/migrar-indices-auditoria.mjs');
  for (const indice of ['idx_bitacora_marca', 'idx_bitacora_severidad', 'idx_bitacora_modulo', 'idx_bitacora_autor']) {
    assert.match(script, new RegExp(indice));
  }
  assert.match(script, /IF NOT EXISTS/);
});

