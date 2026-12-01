import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construirConsultaBitacora, construirFacets } from '../../api/_auditoriaConsulta.mjs';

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

test('un módulo inventado no se interpola', () => {
  const c = construirConsultaBitacora(new URLSearchParams('modulo=Cuentas%20y%20Acceso%22%20OR%201%3D1'));
  assert.doesNotMatch(c.where, /OR 1=1/);
});

test('q corto no genera búsqueda', () => {
  const c = construirConsultaBitacora(new URLSearchParams('q=a'));
  assert.equal(c.where, '');
});

test('las facets excluyen su propio filtro', () => {
  const sql = construirFacets(new URLSearchParams('severidad=sensible'));
  assert.equal(sql.length, 4);
  assert.match(sql[1], /GROUP BY severidad/);
  assert.doesNotMatch(sql[1], /severidad = "sensible"/);
  assert.match(sql[2], /severidad = "sensible"/);
});
