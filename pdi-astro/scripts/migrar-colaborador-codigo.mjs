// ===========================================================================
//  COLABORADOR · CÓDIGO CORRELATIVO ÚNICO
// ===========================================================================
//  El modelo solo carga colaboradores activos y numeraba sobre esa lista, así
//  que reutilizaba el código de un registro dado de baja. Esta migración:
//
//    1. Renombra los códigos duplicados (conserva el más antiguo de cada uno).
//    2. Define la secuencia `colaborador_codigo` a partir del mayor emitido.
//    3. Crea el índice único de `codigo`.
//
//  La aplicación pide el siguiente valor a la secuencia antes de insertar, de
//  modo que el número no depende de lo que haya en memoria.
//
//  Requiere la cuenta de administración (pdi_app) o SURREAL_ADMIN_TOKEN.
//
//  Uso:
//    node scripts/migrar-colaborador-codigo.mjs           # dry-run
//    node scripts/migrar-colaborador-codigo.mjs --apply   # aplica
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
const SECUENCIA = 'colaborador_codigo';
const INDICE = 'idx_colaborador_codigo';

/** Las respuestas del SDK cambian de forma según la versión. */
function valorDe(res) {
  const primero = Array.isArray(res) ? res[0] : res;
  return primero && typeof primero === 'object' && 'result' in primero
    ? primero.result
    : primero;
}

function filasDe(res) {
  const valor = valorDe(res);
  return Array.isArray(valor) ? valor : [];
}

function numeroDe(codigo) {
  const m = /^COL-\d{4}-(\d+)$/.exec(String(codigo || ''));
  return m ? Number(m[1]) : 0;
}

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
    console.log('=== Colaborador · código único · ' + (APPLY ? 'APPLY' : 'DRY-RUN') + ' ===');
    console.log('');

    const filas = filasDe(await db.query(
      `SELECT id, codigo, activo, creado_el, nombres, apellidos FROM ${TABLA};`,
    ));
    if (!filas.length) {
      console.log('No hay colaboradores. Nada que migrar.');
      return;
    }

    const porCodigo = new Map();
    for (const fila of filas) {
      const codigo = String(fila.codigo || '');
      if (!codigo) continue;
      if (!porCodigo.has(codigo)) porCodigo.set(codigo, []);
      porCodigo.get(codigo).push(fila);
    }

    const duplicados = [...porCodigo.entries()].filter(([, grupo]) => grupo.length > 1);
    const maximo = filas.reduce((max, fila) => Math.max(max, numeroDe(fila.codigo)), 0);
    const anio = new Date().getFullYear();
    let siguiente = maximo + 1;

    const cambios = [];
    for (const [, grupo] of duplicados) {
      grupo.sort((a, b) => String(a.creado_el || '').localeCompare(String(b.creado_el || '')));
      grupo.slice(1).forEach((fila) => {
        const nuevo = `COL-${anio}-${String(siguiente).padStart(3, '0')}`;
        cambios.push({
          id: String(fila.id),
          antes: String(fila.codigo),
          despues: nuevo,
          activo: fila.activo === true,
          nombres: `${fila.apellidos || ''}, ${fila.nombres || ''}`.trim(),
        });
        siguiente += 1;
      });
    }

    console.log(`Colaboradores: ${filas.length}`);
    console.log(`Código mayor: COL-${anio}-${String(maximo).padStart(3, '0')}`);
    console.log(`Duplicados: ${duplicados.length}`);
    console.log('');

    if (duplicados.length) {
      console.log('Renombres (se conserva el más antiguo de cada código):');
      cambios.forEach((c) => {
        console.log(`  ${c.id}  ${c.antes} → ${c.despues}  ${c.activo ? '[ACTIVO]' : '[inactivo]'}  ${c.nombres}`);
      });
    } else {
      console.log('Sin códigos duplicados.');
    }
    console.log('');

    const informacion = valorDe(await db.query('INFO FOR DB STRUCTURE;'));
    const secuencias = informacion?.sequences || {};
    const yaExiste = Boolean(secuencias[SECUENCIA]);
    console.log(`Secuencia ${SECUENCIA}: ${yaExiste ? 'ya existe' : 'se define'}`);
    console.log(`Índice ${INDICE}: se crea si falta`);
    console.log(`Siguiente código de la secuencia: COL-${anio}-${String(siguiente).padStart(3, '0')}`);
    console.log('');

    if (!APPLY) {
      console.log('Dry-run: no se escribe nada. Ejecuta con --apply para aplicar.');
      return;
    }

    mkdirSync(DIR_BACKUPS, { recursive: true });
    const sello = new Date().toISOString().replace(/[:.]/g, '-');
    const archivo = resolve(DIR_BACKUPS, `colaborador-codigos-${sello}.json`);
    writeFileSync(archivo, JSON.stringify({ filas, cambios, siguiente }, null, 2), 'utf8');
    console.log(`Respaldo: ${archivo}`);

    for (const cambio of cambios) {
      await db.query(
        'UPDATE type::record($id) SET codigo = $codigo;',
        { id: cambio.id, codigo: cambio.despues },
      );
      console.log(`  OK  ${cambio.antes} → ${cambio.despues}`);
    }

    if (!yaExiste) {
      await db.query(
        `DEFINE SEQUENCE IF NOT EXISTS ${SECUENCIA} BATCH 1 START ${siguiente};`,
      );
      console.log(`  OK  secuencia ${SECUENCIA} START ${siguiente}`);
    }

    await db.query(
      `DEFINE INDEX IF NOT EXISTS ${INDICE} ON ${TABLA} FIELDS codigo UNIQUE;`,
    );
    console.log(`  OK  índice único ${INDICE}`);

    const despues = filasDe(await db.query(
      `SELECT codigo, count() AS n FROM ${TABLA} GROUP BY codigo;`,
    ));
    const repetidos = despues.filter((fila) => Number(fila.n) > 1);
    if (repetidos.length) {
      throw new Error('Todavía hay códigos repetidos: ' + JSON.stringify(repetidos));
    }

    console.log('');
    console.log('Migración aplicada y verificada: códigos únicos y secuencia lista.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Error al migrar los códigos:', err?.message || err);
  process.exit(1);
});
