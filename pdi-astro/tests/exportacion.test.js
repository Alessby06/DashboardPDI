import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SEPARADOR_CSV,
  celdaCsv,
  construirCsv,
  nombreArchivoCsv,
} from '../src/scripts/utils/exportacion.js';

test('el CSV usa punto y coma, BOM y CRLF', () => {
  const csv = construirCsv(['Nombre', 'Edad'], [['Ana; María', 7]]);
  assert.equal(csv, '\uFEFF"Nombre";"Edad"\r\n"Ana; María";"7"');
  assert.equal(SEPARADOR_CSV, ';');
});

test('las comillas internas se duplican y todo queda entrecomillado', () => {
  assert.equal(celdaCsv('Dijo "hola"'), '"Dijo ""hola"""');
  assert.equal(celdaCsv(null), '""');
  assert.equal(celdaCsv(undefined), '""');
});

test('el nombre de archivo es estable y no duplica la extensión', () => {
  const fecha = new Date('2026-12-04T12:00:00Z');
  assert.equal(nombreArchivoCsv('Padrón de Usuarios.csv', fecha), 'padron_de_usuarios_2026-12-04.csv');
  assert.equal(nombreArchivoCsv('  Reporte   CRED  ', fecha), 'reporte_cred_2026-12-04.csv');
  assert.equal(nombreArchivoCsv('', fecha), 'reporte_2026-12-04.csv');
});
