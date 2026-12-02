// ===========================================================================
//  COLABORADOR · INSTITUCIÓN / I.E.
// ===========================================================================
//  La tabla colaborador es SCHEMAFULL: un campo nuevo debe definirse antes de
//  que la aplicación lo escriba, o el alta falla con "field not defined".
//
//  Añade `institucion` (nombre propio de la I.E. o iglesia) sin tocar
//  `sede_nombre`, que sigue siendo la sede territorial. Los registros
//  existentes quedan con el campo vacío: su sede actual no se reinterpreta.
//
//  Requiere la cuenta de administración (pdi_app) o un token con permiso de
//  Owner sobre el namespace/database. El token se lee de SURREAL_ADMIN_TOKEN.
//
//  Uso:
//    node scripts/migrar-colaborador-institucion.mjs           # dry-run
//    node scripts/migrar-colaborador-institucion.mjs --apply   # aplica
// ===========================================================================
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Surreal } from 'surrealdb';
import { conectarMigracion, leerEnv } from './conexion-migracion.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(__dirname, '..');
const DIR_BACKUPS = resolve(RAIZ, 'backups');
const APPLY = process.argv.includes('--apply');

const TABLA = 'colaborador';
const CAMPO = 'institucion';
const SQL = `DEFINE FIELD IF NOT EXISTS ${CAMPO} ON ${TABLA} TYPE none | string;`;

/** INFO FOR TABLE cambia de forma según la versión del SDK. */
function infoDe(res) {
  const primero = Array.isArray(res) ? res[0] : res;
  return primero?.result ?? primero ?? {};
}

function camposDe(info) {
  const fields = info?.fields ?? info?.result?.fields ?? {};
  return fields && typeof fields === 'object' ? fields : {};
}

/** Entra con pdi_app o, si existe, con un token de administración. */
async function conectarAdmin() {
  const env = leerEnv();
  const token = String(env.SURREAL_ADMIN_TOKEN || '').trim();
  if (!token) return conectarMigracion({ esquema: true });

  const url = env.PUBLIC_SURREAL_URL;
  const ns = env.PUBLIC_SURREAL_NS;
  const base = env.PUBLIC_SURREAL_DB;
  if (!url || !ns || !base) {
    throw new Error('Faltan PUBLIC_SURREAL_URL / PUBLIC_SURREAL_NS / PUBLIC_SURREAL_DB en el .env');
  }

  console.log('Autenticando con SURREAL_ADMIN_TOKEN…');
  const db = new Surreal();
  await db.connect(url);
  await db.authenticate(token, { namespace: ns, database: base });
  return db;
}

async function main() {
  const db = await conectarAdmin();
  try {
    console.log('');
    console.log('=== Colaborador · institución · ' + (APPLY ? 'APPLY' : 'DRY-RUN') + ' ===');
    console.log(`Campo: ${TABLA}.${CAMPO}`);
    console.log('');

    const info = infoDe(await db.query(`INFO FOR TABLE ${TABLA};`));
    const campos = camposDe(info);
    const existe = Object.keys(campos).some((clave) => clave === CAMPO || clave.endsWith(`.${CAMPO}`));

    console.log(`Schemafull: ${info?.schemafull === true ? 'sí' : 'no'}`);
    console.log(`Campo ${CAMPO}: ${existe ? 'ya existe' : 'no existe'}`);
    console.log(`Campos actuales: ${Object.keys(campos).length}`);
    console.log('');

    if (existe) {
      console.log('Nada que hacer: el campo ya está definido.');
      return;
    }

    if (!APPLY) {
      console.log('SQL a aplicar:');
      console.log(`  ${SQL}`);
      console.log('');
      console.log('Dry-run: no se escribe nada. Ejecuta con --apply para aplicar.');
      return;
    }

    mkdirSync(DIR_BACKUPS, { recursive: true });
    const sello = new Date().toISOString().replace(/[:.]/g, '-');
    const archivo = resolve(DIR_BACKUPS, `esquema-colaborador-${sello}.json`);
    writeFileSync(archivo, JSON.stringify({ tabla: TABLA, info }, null, 2), 'utf8');
    console.log(`Respaldo del esquema: ${archivo}`);

    await db.query(SQL);
    console.log(`  OK  ${TABLA}.${CAMPO}`);

    const despues = camposDe(infoDe(await db.query(`INFO FOR TABLE ${TABLA};`)));
    const aplicado = Object.keys(despues).some((clave) => clave === CAMPO || clave.endsWith(`.${CAMPO}`));
    if (!aplicado) throw new Error('El campo no aparece en el esquema después de aplicarlo.');
    console.log('');
    console.log(`Esquema aplicado y verificado: ${TABLA}.${CAMPO}`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Error al aplicar el esquema:', err?.message || err);
  process.exit(1);
});
