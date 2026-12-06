import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolverEvento,
  normalizarCambios,
  sqlInsertarEvento,
  normalizarSeveridadHistorica,
} from '../../api/_auditoriaEvento.mjs';

test('un código del catálogo fija etiqueta, módulo y severidad', () => {
  assert.deepEqual(resolverEvento('perfil.clave'), {
    codigo: 'perfil.clave',
    etiqueta: 'Contraseña actualizada',
    modulo: 'Cuentas y Acceso',
    severidad: 'relevante',
    conocido: true,
  });
});

test('un código desconocido no se disfraza de rutinario', () => {
  const r = resolverEvento('Acción inventada', { modulo: 'Padrón de Usuarios' });
  assert.equal(r.conocido, false);
  assert.equal(r.severidad, 'sin_clasificar');
  assert.equal(r.modulo, 'Padrón de Usuarios');
});

test('un módulo fuera del enum cae a General', () => {
  assert.equal(resolverEvento('evento.inventado', { modulo: 'inventado' }).modulo, 'General');
});

test('el texto legacy de los llamadores existentes se traduce', () => {
  assert.equal(resolverEvento('Cuenta creada').codigo, 'cuenta.alta');
  assert.equal(resolverEvento('Cuentas desactivadas').codigo, 'cuenta.estado');
  assert.equal(resolverEvento('Cuenta: contraseña reiniciada').codigo, 'cuenta.clave');
});

test('los eventos operativos de Salud y Voluntariados dejan de estar sin clasificar', () => {
  const acciones = [
    'REGISTRAR_CAPACITACION_VOLUNTARIAS',
    'REGISTRAR_MONITOREO_REPARTO',
    'REGISTRAR_SESION_FAMILIAS',
    'REGISTRAR_ATENCION_CAMPANA_CRED',
    'REGISTRAR_TALLER_REPOSTERIA',
    'Sesión de capacitación',
  ];
  for (const accion of acciones) {
    const r = resolverEvento(accion);
    assert.equal(r.conocido, true, `${accion} sigue sin clasificar`);
    assert.notEqual(r.severidad, 'sin_clasificar', `${accion} sigue sin severidad`);
  }
});

test('los eventos educativos, BTF y JAC dejan de estar sin clasificar', () => {
  const acciones = [
    'REGISTRAR_ACCION_SOCIOEDUCATIVA',
    'REGISTRAR_MONITOREO_SEDE',
    'REGISTRAR_SEGUIMIENTO_USUARIO',
    'REGISTRAR_TALLER_BTF',
    'REGISTRAR_ENCUENTRO_JAC',
  ];
  for (const accion of acciones) {
    const r = resolverEvento(accion);
    assert.equal(r.conocido, true, `${accion} sigue sin clasificar`);
    assert.notEqual(r.severidad, 'sin_clasificar', `${accion} sigue sin severidad`);
  }

  const btf = resolverEvento('REGISTRAR_TALLER_BTF');
  assert.equal(btf.modulo, 'Servicio Social Pastoral (ASP)');
  const educativa = resolverEvento('REGISTRAR_ACCION_SOCIOEDUCATIVA');
  assert.equal(educativa.modulo, 'Servicio de Acompañamiento Educativo');
});

test('la baja de usuario legacy entra por el catálogo', () => {
  const r = resolverEvento('Baja de Usuario');
  assert.equal(r.codigo, 'usuarios.baja');
  assert.equal(r.conocido, true);
  assert.equal(r.severidad, 'relevante');
});

test('las exportaciones tienen su propio evento y módulo', () => {
  const casos = [
    ['Exportación de padrón', 'usuarios.exportacion', 'Padrón de Usuarios'],
    ['Exportación de salud', 'salud.exportacion', 'Servicio Alimentario y Nutricional'],
    ['Exportación de casos sociales', 'social.exportacion', 'Servicio Social Pastoral (ASP)'],
    ['Exportación de bitácora', 'auditoria.exportacion', 'General'],
  ];
  for (const [texto, codigo, modulo] of casos) {
    const r = resolverEvento(texto);
    assert.equal(r.codigo, codigo, texto);
    assert.equal(r.modulo, modulo, texto);
    assert.equal(r.severidad, 'relevante', texto);
  }
});

test('un diff sin cambios reales se descarta entero', () => {
  assert.equal(normalizarCambios([
    { campo: 'sedes', antes: '', despues: '' },
    { campo: 'rol', antes: 'admin', despues: 'admin' },
  ]), null);
});

test('un diff real se conserva con etiqueta y texto', () => {
  assert.deepEqual(normalizarCambios([
    { campo: 'rol', etiqueta: 'Rol', antes: '', despues: 'admin' },
  ]), [{ campo: 'rol', etiqueta: 'Rol', antes: '', despues: 'admin' }]);
});

test('el SQL no escribe IP y guarda la etiqueta humana', () => {
  const sql = sqlInsertarEvento({
    eventoId: '11111111-1111-1111-1111-111111111111',
    autor: { id: 'cuenta:abc', nombre: 'Piero', usuario: 'piero', rol: 'admin' },
    accionCodigo: 'cuenta.alta',
    titulo: 'Alta de cuenta',
    entidad: { tipo: 'cuenta', id: 'cuenta:xyz', etiqueta: 'pierosicos06' },
    modulo: 'Cuentas y Acceso',
    submodulo: null,
    severidad: 'relevante',
    resumen: 'Alta con rol admin',
    detalle: '',
    cambios: null,
    sede: null,
  });
  assert.doesNotMatch(sql, /ip_origen/);
  assert.match(sql, /entidad_etiqueta: "pierosicos06"/);
  assert.match(sql, /autor_usuario: "piero"/);
  assert.match(sql, /timestamp: time::now\(\)/);
  assert.match(sql, /diff: NONE/);
  assert.match(sql, /busqueda: "alta de cuenta alta con rol admin/);
});

test('login y logout exitosos entran al catálogo', () => {
  assert.equal(resolverEvento('cuenta.login').codigo, 'cuenta.login');
  assert.equal(resolverEvento('Inicio de sesión').codigo, 'cuenta.login');
  assert.equal(resolverEvento('cuenta.logout').codigo, 'cuenta.logout');
  assert.equal(resolverEvento('Cierre de sesión').codigo, 'cuenta.logout');
});

test('la severidad histórica se normaliza a la escala de tres niveles', () => {
  assert.equal(normalizarSeveridadHistorica('Crítico/Legal'), 'relevante');
  assert.equal(normalizarSeveridadHistorica('critico'), 'relevante');
  assert.equal(normalizarSeveridadHistorica('Importante'), 'relevante');
  assert.equal(normalizarSeveridadHistorica('Sensible'), 'sensible');
  assert.equal(normalizarSeveridadHistorica('Rutinario'), 'rutinario');
  assert.equal(normalizarSeveridadHistorica(''), 'sin_clasificar');
});

test('el catálogo no usa «critico» como severidad', async () => {
  const { CATALOGO, SEVERIDADES } = await import('../../api/_auditoriaEvento.mjs');
  for (const [codigo, definicion] of Object.entries(CATALOGO)) {
    assert.ok(SEVERIDADES.includes(definicion.severidad), `${codigo}: ${definicion.severidad}`);
    assert.notEqual(definicion.severidad, 'critico', codigo);
  }
});
