import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  edadNumero,
  filtrarBeneficiariosDerivacion,
  opcionesDerivacion,
} from '../src/scripts/utils/filtrosDerivacion.js';

const BENEFICIARIOS = [
  { id: 1, _personaId: 'p1', nombres: 'Ana', apellidos: 'Pérez', codigo: 'A-01', dni: '11111111', edad: '6 años', sexo: 'F', sede: 'Año Nuevo', programa: 'Desayuno Infantil' },
  { id: 2, _personaId: 'p2', nombres: 'Luis', apellidos: 'Gómez', codigo: 'A-02', dni: '22222222', edad: '9 años', sexo: 'M', sede: 'San Pedro', programa: 'Lonchera Infantil' },
  { id: 3, _personaId: 'p3', nombres: 'Sofía', apellidos: 'Rojas', codigo: 'A-03', dni: '33333333', edad: '3 años', sexo: 'F', sede: 'Año Nuevo', programa: 'Desayuno Infantil' },
  { id: 4, _personaId: 'p4', nombres: 'Diego', apellidos: 'Torres', codigo: 'A-04', dni: '', edad: '', sexo: 'M', sede: 'Comas', programa: '' },
  { id: 5, _personaId: 'p5', nombres: 'Elena', apellidos: 'Vega', codigo: 'A-05', dni: '55555555', edad: '12 años', sexo: 'F', sede: 'Comas', programa: 'Casita del Saber' },
];

const CASOS = [
  { _personaId: 'p1', etapa: 'pendiente', codigo: 'A-01' },
  { _personaId: 'p2', etapa: 'evaluacion', codigo: 'A-02' },
  { _personaId: 'p3', etapa: 'cerrado', codigo: 'A-03' },
];

const nombres = (lista) => lista.map((b) => b.nombres);

test('excluye a quienes tienen un caso activo y conserva a los cerrados', () => {
  const r = filtrarBeneficiariosDerivacion(BENEFICIARIOS, {}, CASOS);
  assert.deepEqual(nombres(r), ['Diego', 'Elena', 'Sofía']);
});

test('el caso activo se reconoce también por código si falta la persona', () => {
  const lista = [{ id: 9, codigo: 'A-01', nombres: 'Otra', apellidos: 'Persona', edad: '5 años' }];
  const r = filtrarBeneficiariosDerivacion(lista, {}, CASOS);
  assert.equal(r.length, 0);
});

test('busca por nombre sin tildes, por código y por DNI', () => {
  assert.deepEqual(nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { q: 'rojas' }, CASOS)), ['Sofía']);
  assert.deepEqual(nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { q: 'ROJAS' }, CASOS)), ['Sofía']);
  const porCodigo = filtrarBeneficiariosDerivacion(BENEFICIARIOS, { q: 'a-04' }, CASOS);
  assert.deepEqual(nombres(porCodigo), ['Diego']);
  const porDni = filtrarBeneficiariosDerivacion(BENEFICIARIOS, { q: '55555555' }, CASOS);
  assert.deepEqual(nombres(porDni), ['Elena']);
});

test('filtra por sede, sexo y programa', () => {
  assert.deepEqual(
    nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { sede: 'Año Nuevo' }, CASOS)),
    ['Sofía'],
  );
  assert.deepEqual(
    nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { sexo: 'F' }, CASOS)),
    ['Elena', 'Sofía'],
  );
  assert.deepEqual(
    nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { programa: 'Casita del Saber' }, CASOS)),
    ['Elena'],
  );
});

test('el rango de edad es inclusivo y descarta a quien no tiene edad', () => {
  assert.deepEqual(
    nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { edadMin: '3', edadMax: '9' }, CASOS)),
    ['Sofía'],
  );
  assert.deepEqual(
    nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { edadMin: '10' }, CASOS)),
    ['Elena'],
  );
  assert.equal(edadNumero('1 año'), 1);
  assert.equal(edadNumero(''), null);
});

test('ordena por nombre, código y edad', () => {
  assert.deepEqual(
    nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { orden: 'nombre' }, CASOS)),
    ['Diego', 'Elena', 'Sofía'],
  );
  assert.deepEqual(
    nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { orden: 'codigo' }, CASOS)),
    ['Sofía', 'Diego', 'Elena'],
  );
  assert.deepEqual(
    nombres(filtrarBeneficiariosDerivacion(BENEFICIARIOS, { orden: 'edad' }, CASOS)),
    ['Sofía', 'Elena', 'Diego'],
  );
});

test('las opciones salen sin repetir y en orden', () => {
  const opciones = opcionesDerivacion(BENEFICIARIOS);
  assert.deepEqual(opciones.sedes, ['Año Nuevo', 'Comas', 'San Pedro']);
  assert.deepEqual(opciones.programas, ['Casita del Saber', 'Desayuno Infantil', 'Lonchera Infantil']);
});
