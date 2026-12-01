import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  esInicioEvaluacion,
  esTransicionValida,
} from '../src/scripts/utils/transicionesCaso.js';

test('las fases solo avanzan o retroceden de a una', () => {
  assert.equal(esTransicionValida('pendiente', 'evaluacion'), true);
  assert.equal(esTransicionValida('evaluacion', 'canalizado'), true);
  assert.equal(esTransicionValida('canalizado', 'cerrado'), true);
  assert.equal(esTransicionValida('cerrado', 'canalizado'), true);
  assert.equal(esTransicionValida('evaluacion', 'pendiente'), true);
});

test('rechaza saltos, la misma fase y valores desconocidos', () => {
  assert.equal(esTransicionValida('pendiente', 'canalizado'), false);
  assert.equal(esTransicionValida('pendiente', 'cerrado'), false);
  assert.equal(esTransicionValida('evaluacion', 'evaluacion'), false);
  assert.equal(esTransicionValida('', 'evaluacion'), false);
  assert.equal(esTransicionValida('pendiente', 'resuelto'), false);
});

test('el inicio de la evaluación es Pendiente → En Evaluación', () => {
  assert.equal(esInicioEvaluacion('pendiente', 'evaluacion'), true);
  assert.equal(esInicioEvaluacion('evaluacion', 'canalizado'), false);
});
