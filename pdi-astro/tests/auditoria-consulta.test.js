import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construirConsultaBitacora, construirConteo, construirFacets } from '../../api/_auditoriaConsulta.mjs';

test('el orden desconocido cae al de por defecto', () => {
  const c = construirConsultaBitacora(new URLSearchParams('orden=timestamp;DROP TABLE cuenta'));
  assert.equal(c.order, 'ORDER BY timestamp DESC');
});

test('una clave heredada de Object tampoco se cuela como orden', () => {
  for (const clave of ['constructor', 'toString', '__proto__', 'valueOf']) {
    const c = construirConsultaBitacora(new URLSearchParams(`orden=${clave}`));
    assert.equal(c.order, 'ORDER BY timestamp DESC', clave);
  }
});

test('tam y pagina se acotan', () => {
  const c = construirConsultaBitacora(new URLSearchParams('tam=999&pagina=-4'));
  assert.equal(c.tam, 50);
  assert.equal(c.pagina, 1);
  assert.equal(c.offset, 0);
  assert.equal(construirConsultaBitacora(new URLSearchParams('')).tam, 20);
});

test('los filtros se combinan y las comillas no rompen el SQL', () => {
  const c = construirConsultaBitacora(new URLSearchParams('severidad=sensible&autor=O%27Brien%22%20OR%201%3D1'));
  assert.match(c.where, /severidad = "sensible"/);
  assert.match(c.where, /"o'brien\\" or 1=1"/);
  assert.doesNotMatch(c.where, /OR 1=1 --/);
});

test('un mÃ³dulo inventado no se interpola', () => {
  const c = construirConsultaBitacora(new URLSearchParams('modulo=Cuentas%20y%20Acceso%22%20OR%201%3D1'));
  assert.doesNotMatch(c.where, /OR 1=1/);
});

test('q corto no genera bÃºsqueda', () => {
  const c = construirConsultaBitacora(new URLSearchParams('q=a'));
  assert.equal(c.where, '');
});

test('la búsqueda usa el campo normalizado y el índice full-text', () => {
  const c = construirConsultaBitacora(new URLSearchParams('q=Transici%C3%B3n'));
  assert.match(c.where, /busqueda @@/);
  assert.match(c.where, /transici/);
  assert.doesNotMatch(c.where, /CONTAINS/);
});

test('las facets excluyen su propio filtro', () => {
  const sql = construirFacets(new URLSearchParams('severidad=sensible'));
  assert.equal(sql.length, 3);
  assert.match(sql[0], /GROUP BY severidad/);
  assert.doesNotMatch(sql[0], /severidad = "sensible"/);
  assert.match(sql[1], /severidad = "sensible"/);
});

test('el cliente puede pedir solo el listado al paginar', () => {
  const c = construirConsultaBitacora(new URLSearchParams('facets=0&total=0'));
  assert.equal(c.incluirFacets, false);
  assert.equal(c.incluirTotal, false);
  const completo = construirConsultaBitacora(new URLSearchParams(''));
  assert.equal(completo.incluirFacets, true);
  assert.equal(completo.incluirTotal, true);
});

test('el conteo total se consulta por separado', () => {
  const sql = construirConteo(new URLSearchParams('modulo=Cuentas%20y%20Acceso'));
  assert.match(sql, /SELECT count\(\) FROM bitacora_auditoria/);
  assert.match(sql, /modulo = "Cuentas y Acceso"/);
});

