import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapearBitacora } from '../src/scripts/utils/auditoriaFormato.js';

test('usa la etiqueta humana y conserva el id técnico', () => {
  const [e] = mapearBitacora([{
    id: 'bitacora_auditoria:1',
    titulo: 'Alta de cuenta',
    resumen: 'Alta de piero · rol admin',
    usuario_nombre: 'Administrador',
    autor_usuario: 'admin',
    rol: 'admin',
    entidad_etiqueta: 'pierosicos06',
    entidad_codigo: 'cuenta:abc',
    entidad_tipo: 'cuenta',
    severidad: 'relevante',
    timestamp: '2026-12-01T15:11:00Z',
    modulo: 'Cuentas y Acceso',
    diff: null,
  }]);
  assert.equal(e.entidad.etiqueta, 'pierosicos06');
  assert.equal(e.entidad.id, 'cuenta:abc');
  assert.equal(e.autor.usuario, 'admin');
  assert.equal(e.cambios, null);
  assert.equal(e.severidad, 'relevante');
});

test('sin etiqueta cae al código, y una severidad desconocida no se disfraza', () => {
  const [e] = mapearBitacora([{ entidad_codigo: 'PDI-0042', usuario_nombre: 'Ana', rol: 'coord' }]);
  assert.equal(e.entidad.etiqueta, 'PDI-0042');
  assert.equal(e.severidad, 'sin_clasificar');
  assert.equal(e.autor.nombre, 'Ana');
});

test('un id de registro se etiqueta por su tipo, no se muestra crudo', () => {
  const [e] = mapearBitacora([{ entidad_codigo: 'evaluacion_socioeconomica:abc123' }]);
  assert.equal(e.entidad.etiqueta, 'Evaluación socioeconómica');
  assert.equal(e.entidad.id, 'evaluacion_socioeconomica:abc123');
});

test('la sede «Central» heredada no se muestra como si fuera real', () => {
  const [e] = mapearBitacora([{ sede_nombre: 'Central' }]);
  assert.equal(e.sede, '');
});

test('el detalle narrativo no repite el resumen y los campos se etiquetan', () => {
  const [e] = mapearBitacora([{
    subtitulo: 'Teléfono: 922 → 929',
    detalle: 'Cambio de contraseña del perfil.',
    rol: 'admin',
    diff: [{ campo: 'telefono', antes: '922', despues: '929' }],
  }]);
  assert.equal(e.detalle, 'Cambio de contraseña del perfil.');
  assert.equal(e.cambios[0].etiqueta, 'Teléfono');
  assert.equal(e.autor.rol, 'Administración');
});

test('un diff de un objeto suelto se envuelve', () => {
  const [e] = mapearBitacora([{ diff: { campo: 'rol', antes: '', despues: 'admin' } }]);
  assert.deepEqual(e.cambios, [{ campo: 'rol', antes: '', despues: 'admin' }]);
});
