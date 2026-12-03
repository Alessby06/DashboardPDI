// ===========================================================================
//  MIGRACIÓN · IDENTIDAD ESTABLE DE LAS SOLICITUDES DE CASO
// ===========================================================================
//  "Mis solicitudes" filtraba por `solicitado_por` (nombre visible). Dos
//  cuentas pueden llamarse igual, así que una podía ver solicitudes de otra.
//
//  Esta migración:
//    1. define `solicitante_id` en solicitud_caso (idempotente);
//    2. rellena las solicitudes antiguas emparejando el nombre visible con
//       una cuenta activa, solo cuando el emparejamiento es único;
//    3. informa de las que quedan sin identificar o son ambiguas.
//
//  Uso:
//    node scripts/migrar-solicitante-id.mjs            # simulación
//    node scripts/migrar-solicitante-id.mjs --apply    # escribe
//
//  No borra ni cambia `solicitado_por`: ese nombre sigue siendo el que se
//  muestra. Solo añade la identidad que decide el acceso.
// ===========================================================================
import { readFileSync } from 'node:fs';
import { Surreal } from 'surrealdb';

function leerEnv(ruta = '.env') {
  const env = {};
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '');
  }
  return env;
}

function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

async function abrir({ url, ns, db, user, pass }) {
  const conexion = new Surreal();
  await conexion.connect(url);
  await conexion.signin({ username: user, password: pass, namespace: ns, database: db });
  await conexion.use({ namespace: ns, database: db });
  return conexion;
}

const filas = (resultado) => {
  const primera = Array.isArray(resultado) ? resultado[0] : resultado;
  return Array.isArray(primera) ? primera : [];
};

const env = leerEnv();
const aplicar = process.argv.includes('--apply');

const app = await abrir({
  url: env.PUBLIC_SURREAL_URL,
  ns: env.PUBLIC_SURREAL_NS,
  db: env.PUBLIC_SURREAL_DB,
  user: env.SURREAL_USER,
  pass: env.SURREAL_PASS,
});

const auth = await abrir({
  url: env.SURREAL_AUTH_URL,
  ns: env.SURREAL_AUTH_NS,
  db: env.SURREAL_AUTH_DB,
  user: env.SURREAL_AUTH_USER,
  pass: env.SURREAL_AUTH_PASS,
});

try {
  if (aplicar) {
    await app.query(`
      DEFINE FIELD IF NOT EXISTS solicitante_id ON solicitud_caso
        TYPE none | string PERMISSIONS FULL;
      DEFINE INDEX IF NOT EXISTS idx_solicitud_solicitante ON solicitud_caso
        FIELDS solicitante_id, estado, fecha_solicitud;
    `);
    console.log('Esquema listo: solicitante_id + índice.');
  }

  const cuentas = filas(await auth.query(
    'SELECT id, usuario, nombre, rol, activo FROM cuenta;',
  )).filter((cuenta) => cuenta.activo !== false);

  const porNombre = new Map();
  for (const cuenta of cuentas) {
    const id = String(cuenta.id);
    for (const clave of [cuenta.nombre, cuenta.usuario]) {
      const normalizada = normalizar(clave);
      if (!normalizada) continue;
      if (!porNombre.has(normalizada)) porNombre.set(normalizada, new Set());
      porNombre.get(normalizada).add(id);
    }
  }

  const solicitudes = filas(await app.query(
    'SELECT id, codigo_solicitud, solicitado_por, solicitante_id FROM solicitud_caso ORDER BY fecha_solicitud DESC;',
  ));

  const resumen = {
    total: solicitudes.length,
    yaIdentificadas: 0,
    actualizadas: 0,
    sinCoincidencia: [],
    ambiguas: [],
  };

  for (const solicitud of solicitudes) {
    if (String(solicitud.solicitante_id || '').trim()) {
      resumen.yaIdentificadas += 1;
      continue;
    }
    const ids = [...(porNombre.get(normalizar(solicitud.solicitado_por)) || [])];
    if (ids.length === 1) {
      if (aplicar) {
        await app.query(
          'UPDATE solicitud_caso SET solicitante_id = $sid WHERE codigo_solicitud = $codigo;',
          { sid: ids[0], codigo: solicitud.codigo_solicitud },
        );
      }
      resumen.actualizadas += 1;
    } else if (ids.length > 1) {
      resumen.ambiguas.push({ codigo: solicitud.codigo_solicitud, nombre: solicitud.solicitado_por, ids });
    } else {
      resumen.sinCoincidencia.push({ codigo: solicitud.codigo_solicitud, nombre: solicitud.solicitado_por });
    }
  }

  console.log(aplicar ? 'Resultado (escrito):' : 'Simulación (sin escribir):');
  console.log(JSON.stringify(resumen, null, 2));
  if (!aplicar) console.log('\nEjecuta con --apply para guardar los cambios.');
} finally {
  await app.close().catch(() => {});
  await auth.close().catch(() => {});
}
