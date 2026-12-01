import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firmarSesion, handleAuditoria } from '../../api/_cuentaBase.mjs';

// ===========================================================================
//  Contrato del endpoint de auditoría
// ===========================================================================
//  SurrealDB se simula en `fetch`: aquí interesa que el handler resuelva la
//  sesión, arme las sentencias y no confunda la consulta de lectura con la
//  función `consulta`. El fallo de sombreado que tuvo el POST se habría
//  detectado con esta prueba: respondía 500 en vez de 200.
// ===========================================================================

const SECRETO = 'pdi-cuentas-v1:secreto-de-prueba';
const ENV = {
  CUENTAS_SECRETO: 'secreto-de-prueba',
  SURREAL_URL: 'http://base.local',
  SURREAL_NS: 'ns',
  SURREAL_DB: 'db',
  SURREAL_USER: 'pdi',
  SURREAL_PASS: 'pdi',
};

const CUENTA = {
  id: 'cuenta:abc',
  usuario: 'coord',
  nombre: 'Coordinación',
  rol: 'coord',
  activo: true,
  session_version: 0,
  sedes: [],
};

function cookie(cuenta, rol = 'coord') {
  const ahora = Date.now();
  const token = firmarSesion({
    sub: String(cuenta.id),
    usuario: cuenta.usuario,
    rol,
    nombre: cuenta.nombre,
    sv: 0,
    iat: ahora,
    exp: ahora + 60_000,
  }, SECRETO);
  return `pdi_cuenta=${encodeURIComponent(token)}`;
}

function respuesta(resultados) {
  const cuerpo = JSON.stringify(resultados.map((result) => ({ status: 'OK', result })));
  return {
    ok: true,
    status: 200,
    text: async () => cuerpo,
    json: async () => JSON.parse(cuerpo),
  };
}

function montarFetch(rol = 'coord') {
  const previo = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/signin')) {
      const datos = { token: 'token-de-prueba' };
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(datos),
        json: async () => datos,
      };
    }

    const cuerpo = String(init.body || '');
    if (cuerpo.includes('auditoria_outbox')) return respuesta([[]]);
    if (cuerpo.includes('CREATE bitacora_auditoria') || cuerpo.includes('INSERT INTO bitacora_auditoria')) {
      return respuesta([{}]);
    }
    if (cuerpo.includes('SELECT * FROM cuenta:')) {
      const cuenta = { ...CUENTA, rol };
      const sentencias = Math.max(1, cuerpo.split('\n').filter((linea) => linea.trim().endsWith(';')).length);
      // Cada `result` de SurrealDB es la lista de filas de esa sentencia.
      return respuesta([[cuenta], [], [{ count: 0 }], [], [], []].slice(0, sentencias));
    }
    return respuesta([[{}]]);
  };
  return () => { globalThis.fetch = previo; };
}

function peticion(metodo, cuerpo = null, rol = 'coord', consulta = '') {
  const headers = { cookie: cookie(CUENTA, rol) };
  if (cuerpo) headers['content-type'] = 'application/json';
  const url = `http://localhost/api/auditoria${consulta}`;
  if (cuerpo) headers.origin = url;
  return new Request(url, {
    method: metodo,
    headers,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
}

test('el POST escribe la bitácora y responde 200', async () => {
  const restaurar = montarFetch();
  try {
    const res = await handleAuditoria(peticion('POST', {
      accion_codigo: 'perfil.edicion',
      resumen: 'Cambio de prueba',
      entity: 'cuenta:abc',
    }), ENV);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  } finally {
    restaurar();
  }
});

test('el GET devuelve eventos, total y facets', async () => {
  const restaurar = montarFetch();
  try {
    const res = await handleAuditoria(peticion('GET', null, 'coord', '?tam=25&pagina=1'), ENV);
    assert.equal(res.status, 200);
    const datos = await res.json();
    assert.equal(datos.ok, true);
    assert.equal(datos.total, 0);
    assert.equal(datos.tam, 25);
    assert.ok(datos.facets && typeof datos.facets === 'object');
  } finally {
    restaurar();
  }
});

test('un rol sin permiso no recibe filas', async () => {
  const restaurar = montarFetch('promotora');
  try {
    const res = await handleAuditoria(peticion('GET', null, 'promotora'), ENV);
    assert.equal(res.status, 403);
  } finally {
    restaurar();
  }
});
