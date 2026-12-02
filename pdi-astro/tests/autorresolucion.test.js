// Autorresolución de solicitudes y cadena de casos.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esAutorresolucion } from '../src/scripts/core/integridad.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, '..');

test('detecta la autorresolución ignorando tildes, mayúsculas y espacios', () => {
  const solicitud = { solicitadoPor: '  Ana María  Pérez ' };
  assert.equal(esAutorresolucion(solicitud, 'ANA MARIA PEREZ'), true);
  assert.equal(esAutorresolucion(solicitud, 'Ana María Pérez'), true);
});

test('no marca autorresolución cuando resuelve otra persona', () => {
  assert.equal(esAutorresolucion({ solicitadoPor: 'Ana Pérez' }, 'Luis Torres'), false);
});

test('sin solicitante o sin actor no inventa una coincidencia', () => {
  assert.equal(esAutorresolucion({}, 'Ana Pérez'), false);
  assert.equal(esAutorresolucion({ solicitadoPor: 'Ana Pérez' }, ''), false);
});

test('acepta el actor como objeto de sesión', () => {
  assert.equal(
    esAutorresolucion({ solicitadoPor: 'Ana Pérez' }, { nombre: 'Ana Pérez' }),
    true,
  );
});

test('la derivación guarda el caso anterior y el esquema lo define', () => {
  const db = fs.readFileSync(path.join(RAIZ, 'src', 'scripts', 'core', 'db.js'), 'utf8');
  const sql = fs.readFileSync(path.join(RAIZ, 'scripts', 'migracion-actividades.surql'), 'utf8');
  assert.match(db, /caso_anterior: IF string::len\(\$casoAnteriorId\)/);
  assert.match(db, /casoAnteriorId: anterior \? claveRegistro/);
  assert.match(sql, /DEFINE FIELD IF NOT EXISTS caso_anterior ON caso_social TYPE option<record<caso_social>>/);
});
