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
//  Requiere la cuenta de administración (pdi_app).
//
//  Uso:
//    node scripts/migrar-colaborador-institucion.mjs           # dry-run
//    node scripts/migrar-colaborador-institucion.mjs --apply   # aplica
// ===========================================================================
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conectarMigracion } from './conexion-migracion.mjs';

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

async function main() {
  const db = await conectarMigracion({ esquema: true });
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
