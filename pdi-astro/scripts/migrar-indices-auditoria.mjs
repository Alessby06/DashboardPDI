// ===========================================================================
//  ÍNDICES DE LA BITÁCORA
// ===========================================================================
//  Uso:
//    node scripts/migrar-indices-auditoria.mjs
//    node scripts/migrar-indices-auditoria.mjs --apply
//
//  Sin --apply solo muestra los índices actuales y el SQL que ejecutaría.
//  Con --apply los define de forma idempotente (IF NOT EXISTS). No borra ni
//  reescribe datos.
//
//  Los índices aceleran los recuentos por severidad, módulo y autor. La
//  búsqueda libre por texto sigue siendo un recorrido completo: para eso
//  hace falta un índice full-text y un campo normalizado (fase posterior).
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

const INDICES = [
  { nombre: 'idx_bitacora_marca', campos: 'timestamp' },
  { nombre: 'idx_bitacora_severidad', campos: 'severidad' },
  { nombre: 'idx_bitacora_modulo', campos: 'modulo' },
  { nombre: 'idx_bitacora_autor', campos: 'usuario_nombre, autor_usuario' },
];

const sqlDe = ({ nombre, campos }) => (
  `DEFINE INDEX IF NOT EXISTS ${nombre} ON bitacora_auditoria FIELDS ${campos};`
);

const BUSQUEDA = [
  {
    nombre: 'campo busqueda',
    sql: `DEFINE FIELD IF NOT EXISTS busqueda ON bitacora_auditoria TYPE string DEFAULT '';`,
  },
  {
    nombre: 'backfill de busqueda',
    sql: `UPDATE bitacora_auditoria SET busqueda = string::lowercase(
      string::concat(titulo, ' ', subtitulo, ' ', entidad_etiqueta, ' ', entidad_codigo, ' ', usuario_nombre, ' ', autor_usuario, ' ', detalle)
    );`,
  },
  {
    nombre: 'analizador ascii',
    sql: `DEFINE ANALYZER IF NOT EXISTS bitacora_ascii TOKENIZERS class, blank FILTERS lowercase, ascii;`,
  },
  {
    nombre: 'indice full-text',
    sql: `DEFINE INDEX IF NOT EXISTS idx_bitacora_busqueda ON bitacora_auditoria FIELDS busqueda FULLTEXT ANALYZER bitacora_ascii BM25;`,
  },
];

const aplicar = process.argv.includes('--apply');
const env = leerEnv();
// La bitácora vive en la base de cuentas, no en la base clínica. Es la misma
// prioridad que usa api/_cuentaBase.mjs para elegir credenciales.
const cfg = {
  url: env.SURREAL_AUTH_URL || env.SURREAL_URL || env.PUBLIC_SURREAL_URL,
  ns: env.SURREAL_AUTH_NS || env.SURREAL_NS || env.PUBLIC_SURREAL_NS,
  db: env.SURREAL_AUTH_DB || env.SURREAL_DB || env.PUBLIC_SURREAL_DB,
  user: env.SURREAL_AUTH_USER || env.SURREAL_USER,
  pass: env.SURREAL_AUTH_PASS || env.SURREAL_PASS,
};
if (!cfg.url || !cfg.ns || !cfg.db || !cfg.user || !cfg.pass) {
  console.error('[indices] Faltan credenciales de la base de cuentas en .env');
  process.exit(2);
}

const db = new Surreal();
try {
  await db.connect(cfg.url);
  await db.signin({
    username: cfg.user,
    password: cfg.pass,
    namespace: cfg.ns,
    database: cfg.db,
  });
  await db.use({ namespace: cfg.ns, database: cfg.db });

  const conteo = await db.query('SELECT count() FROM bitacora_auditoria GROUP ALL;');
  const filas = (Array.isArray(conteo) ? conteo[0] : conteo)?.[0]?.count;
  console.log(`[indices] ${cfg.ns}/${cfg.db}: ${Number(filas) || 0} eventos`);

  const antes = await db.query('INFO FOR TABLE bitacora_auditoria;');
  const indicesAntes = (Array.isArray(antes) ? antes[0] : antes)?.indexes || {};
  console.log('[indices] actuales:', Object.keys(indicesAntes).sort().join(', ') || '(ninguno)');

  if (aplicar) {
    for (const paso of BUSQUEDA) {
      console.log(`[busqueda] aplicando: ${paso.nombre}`);
      await db.query(paso.sql);
    }
  } else {
    console.log('[busqueda] pasos: campo, backfill, analizador y índice full-text (usa --apply).');
  }

  const faltantes = INDICES.filter((indice) => !indicesAntes[indice.nombre]);
  if (!faltantes.length) {
    console.log('[indices] Todos los índices de la bitácora ya existen.');
  } else {
    for (const indice of faltantes) {
      console.log(`[indices] ${aplicar ? 'aplicando' : 'falta'}: ${sqlDe(indice)}`);
      if (aplicar) await db.query(sqlDe(indice));
    }
  }

  if (aplicar) {
    const despues = await db.query('INFO FOR TABLE bitacora_auditoria;');
    const indicesDespues = (Array.isArray(despues) ? despues[0] : despues)?.indexes || {};
    console.log('[indices] después:', Object.keys(indicesDespues).sort().join(', ') || '(ninguno)');
  } else if (faltantes.length) {
    console.log('[indices] Ejecuta con --apply para crear los índices que faltan.');
  }
} catch (err) {
  console.error('[indices] Falló:', err?.message || err);
  process.exitCode = 1;
} finally {
  await db.close().catch(() => {});
}
