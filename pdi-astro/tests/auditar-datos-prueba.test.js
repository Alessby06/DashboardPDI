import test from 'node:test';
import assert from 'node:assert/strict';
import { clasificarEvento, prefijoDeGrupo } from '../scripts/auditar-datos-prueba.mjs';

test('marca los eventos con texto de prueba', () => {
  const r = clasificarEvento({
    titulo: 'PRUEBA PROD alta de usuario',
    subtitulo: '', detalle: '', usuario: 'admin', sede: '',
  });
  assert.equal(r.sospechoso, true);
  assert.ok(r.motivos.includes('texto-de-prueba'));
});

test('no marca un evento operativo real', () => {
  const r = clasificarEvento({
    titulo: 'Inscripción de usuario',
    detalle: 'Alta de Lucía en Año Nuevo',
    usuario: 'coord', sede: 'Año Nuevo',
  });
  assert.equal(r.sospechoso, false);
  assert.deepEqual(r.motivos, []);
});

test('marca admin sin sede cuando el texto habla de anulación o demo', () => {
  const r = clasificarEvento({
    titulo: 'Anulación demo', detalle: 'registro temporal',
    usuario: 'admin', sede: '',
  });
  assert.equal(r.sospechoso, true);
  assert.ok(r.motivos.includes('admin-sin-sede'));
});

test('el grupo usa el prefijo estable del texto', () => {
  assert.equal(prefijoDeGrupo('PRUEBA PROD alta de usuario'), 'PRUEBA PROD');
  assert.equal(prefijoDeGrupo('  prueba   anular  caso '), 'PRUEBA ANULAR');
  assert.equal(prefijoDeGrupo(''), '(sin texto)');
});
