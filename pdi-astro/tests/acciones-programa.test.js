import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapearAccion,
  aplicarDatos,
  agregar,
  porTipo,
  porPrograma,
  estaCargado,
} from '../src/scripts/core/accionesProgramaStore.js';

test('mapearAccion conserva los campos de las siete hojas', () => {
  const registro = mapearAccion({
    id: 'accion_programa:abc',
    origen_id: 'ASE-123',
    programa: 'educativa',
    tipo: 'accion_colectiva',
    fecha: '2026-12-02T00:00:00Z',
    sede: 'Año Nuevo',
    distrito: 'Comas',
    participantes_adultos: 4,
    participantes_ninos: 12,
    libros: '3',
    canastas: 2,
    acciones: ['Cuentacuentos', 'Biblioteca comunitaria'],
    items: { espacio: true },
    observaciones: '  Acuerdo  ',
    creado_por: 'Ana',
  });

  assert.equal(registro.id, 'ASE-123');
  assert.equal(registro._qid, 'accion_programa:abc');
  assert.equal(registro.fecha, '2026-12-02');
  assert.equal(registro.programa, 'educativa');
  assert.equal(registro.tipo, 'accion_colectiva');
  assert.equal(registro.participantesAdultos, 4);
  assert.equal(registro.participantesNinos, 12);
  assert.equal(registro.libros, 3);
  assert.deepEqual(registro.acciones, ['Cuentacuentos', 'Biblioteca comunitaria']);
  assert.deepEqual(registro.observacionesItems, { espacio: true });
  assert.equal(registro.observaciones, '  Acuerdo  ');
});

test('aplicarDatos separa por programa y tipo, y agregar no duplica', () => {
  aplicarDatos([
    { id: 'a', origen_id: 'ASE-1', programa: 'educativa', tipo: 'accion_colectiva', fecha: '2026-12-01' },
    { id: 'b', origen_id: 'MON-1', programa: 'nutricional', tipo: 'monitoreo_reparto', fecha: '2026-12-02' },
  ]);

  assert.equal(estaCargado(), true);
  assert.equal(porPrograma('educativa').length, 1);
  assert.equal(porTipo('monitoreo_reparto').length, 1);

  agregar({ id: 'ASE-1', programa: 'educativa', tipo: 'accion_colectiva' });
  assert.equal(porTipo('accion_colectiva').length, 1, 'el mismo origen no se duplica');
  assert.equal(porTipo('accion_colectiva')[0].id, 'ASE-1');

  aplicarDatos([]);
});
