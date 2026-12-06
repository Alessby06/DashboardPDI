// Completitud mínima de la evaluación socioeconómica antes de enviarla.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluarCompletitud,
  calcularEvaluacion,
  estadoSecciones,
} from '../src/scripts/utils/EvaluacionSocioeconomica.js';

function datosCompletos() {
  return {
    padres: {
      madre: {
        nombres: 'Ana',
        apellidos: 'Pérez',
        fechaNacimiento: '1990-01-01',
        instruccion: 'secundaria-completa',
        ocupacion: 'ama-de-casa',
        edad: 35,
        seguro: 'sis',
      },
    },
    composicion: [{ nombres: 'Ana Pérez', parentesco: 'Madre', fechaNacimiento: '1990-01-01' }],
    economia: {
      ingresos: { padre: { monto: '0', frecuencia: 'mensual' } },
      egresos: { alimentacion: { monto: '300', frecuencia: 'mensual' } },
      dependientes: '3',
    },
    vivienda: {
      tipo: 'independiente',
      tenencia: 'propia',
      piso: 'cemento',
      pared: 'ladrillo',
      techo: 'concreto',
      agua: 'red-publica',
      desague: 'red-publica',
      personas: '4',
      ambientes: '2',
    },
    salud: { sinAntecedentes: true, miembros: [], ayudas: [] },
    observaciones: { tipoFamilia: 'nuclear', identificacion: 'regular' },
  };
}

test('una evaluación vacía no está completa y enumera las secciones', () => {
  const r = evaluarCompletitud({});
  assert.equal(r.completa, false);
  assert.deepEqual(r.faltan, [
    'Padres',
    'Composición familiar',
    'Situación económica',
    'Vivienda',
    'Salud',
    'Observaciones',
  ]);
});

test('una evaluación con los pasos 1 a 6 está completa', () => {
  const r = evaluarCompletitud(datosCompletos());
  assert.equal(r.completa, true);
  assert.deepEqual(r.faltan, []);
});

test('un ingreso de 0 cuenta como dato cargado, no como vacío', () => {
  const datos = datosCompletos();
  datos.economia.ingresos = { otros: { monto: '0', frecuencia: 'mensual' } };
  assert.equal(evaluarCompletitud(datos).completa, true);
});

test('salud exige la confirmación de no antecedentes o un miembro', () => {
  const datos = datosCompletos();
  datos.salud = { sinAntecedentes: false, miembros: [], ayudas: [] };
  const r = evaluarCompletitud(datos);
  assert.equal(r.completa, false);
  assert.ok(r.faltan.includes('Salud'));

  datos.salud.miembros = [{ parentesco: 'Padre', tipo: 'crónica' }];
  assert.equal(evaluarCompletitud(datos).completa, true);
});

test('el cálculo de un borrador vacío se marca Sin datos', () => {
  const r = calcularEvaluacion({});
  assert.equal(r.sinDatos, true);
  assert.equal(r.clasificacion, 'Sin datos');
  assert.ok(r.faltan.length > 0);
});

test('el cálculo con datos completos clasifica con la rúbrica', () => {
  const r = calcularEvaluacion(datosCompletos());
  assert.equal(r.sinDatos, false);
  assert.notEqual(r.clasificacion, 'Sin datos');
  assert.ok(r.puntaje >= 0 && r.puntaje <= 100);
});

test('estadoSecciones marca cada paso y deja el cierre como opcional', () => {
  const vacio = estadoSecciones({});
  for (const clave of ['padres', 'composicion', 'economia', 'vivienda', 'salud', 'observaciones', 'cierre']) {
    assert.equal(vacio[clave], false, clave);
  }
  const lleno = estadoSecciones(datosCompletos());
  for (const clave of ['padres', 'composicion', 'economia', 'vivienda', 'salud', 'observaciones']) {
    assert.equal(lleno[clave], true, clave);
  }
  assert.equal(lleno.cierre, true);
});

test('apoyo institucional no puntúa si salud no tiene datos', () => {
  const vacio = calcularEvaluacion({});
  assert.equal(vacio.dimensiones.find((d) => d.clave === 'apoyo').puntaje, 0);
  const conSalud = calcularEvaluacion({ ...datosCompletos(), salud: { sinAntecedentes: true, miembros: [], ayudas: [] } });
  assert.equal(conSalud.dimensiones.find((d) => d.clave === 'apoyo').puntaje, 100);
});
