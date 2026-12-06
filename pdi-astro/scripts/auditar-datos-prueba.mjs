// ===========================================================================
//  AUDITORÍA DE DATOS DE PRUEBA EN LA BITÁCORA (SOLO LECTURA)
// ===========================================================================
//  Uso:
//    node scripts/auditar-datos-prueba.mjs
//    node scripts/auditar-datos-prueba.mjs --json
//    node scripts/auditar-datos-prueba.mjs --salida mi-informe.csv
//
//  No borra ni modifica nada: cuenta y agrupa los eventos de la bitácora que
//  parecen de prueba, para decidir después con el runbook. La conexión usa
//  las mismas credenciales de .env que scripts/auditar-integridad.mjs.
// ===========================================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PATRONES_PRUEBA = [/\bPRUEBA\b/i, /\bTEST\b/i, /\bDEMO\b/i];

/** Prefijo estable para agrupar: primeras dos palabras, en mayúsculas. */
export function prefijoDeGrupo(texto) {
  const limpio = String(texto || '').replace(/\s+/g, ' ').trim();
  if (!limpio) return '(sin texto)';
  return limpio.split(' ').slice(0, 2).join(' ').toUpperCase();
}

/**
 * Clasifica un evento de bitácora. `sospechoso` es una señal para revisar,
 * no una sentencia: el runbook decide qué se hace con cada grupo.
 */
export function clasificarEvento(evento = {}) {
  const texto = [evento.titulo, evento.subtitulo, evento.detalle]
    .filter(Boolean).join(' ');
  const motivos = [];

  if (PATRONES_PRUEBA.some((patron) => patron.test(texto))) {
    motivos.push('texto-de-prueba');
  }

  // El informe vio eventos de prueba con autor @admin y sin sede. El admin
  // puede operar sin sede legítimamente, así que solo se marca cuando el
  // texto además suena a registro temporal.
  const autor = String(evento.usuario || '');
  const sinSede = !String(evento.sede || '').trim();
  if (/admin/i.test(autor) && sinSede && /\b(prueba|anular|demo|test|temporal)\b/i.test(texto)) {
    motivos.push('admin-sin-sede');
  }

  return { sospechoso: motivos.length > 0, motivos, texto };
}

function leerEnv(ruta = '.env') {
  const env = {};
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '');
  }
  return env;
}

/** Celda CSV con el formato del proyecto: entre comillas, comilla duplicada. */
function celda(valor) {
  return `"${String(valor ?? '').replace(/"/g, '""')}"`;
}

function aCsv(filas, encabezados) {
  const lineas = [encabezados.map(celda).join(';')];
  for (const fila of filas) lineas.push(encabezados.map((k) => celda(fila[k])).join(';'));
  return '\uFEFF' + lineas.join('\r\n') + '\r\n';
}

async function main() {
  const argumentos = process.argv.slice(2);
  const comoJson = argumentos.includes('--json');
  const iSalida = argumentos.indexOf('--salida');
  const salida = iSalida !== -1 && argumentos[iSalida + 1] ? argumentos[iSalida + 1] : 'auditoria-datos-prueba.csv';

  const env = leerEnv();
  if (!env.PUBLIC_SURREAL_URL || !env.SURREAL_USER || !env.SURREAL_PASS) {
    console.error('[datos-prueba] Faltan PUBLIC_SURREAL_URL, SURREAL_USER o SURREAL_PASS en .env');
    process.exit(2);
  }

  const { Surreal } = await import('surrealdb');
  const db = new Surreal();
  let filas = [];
  try {
    await db.connect(env.PUBLIC_SURREAL_URL);
    await db.signin({
      username: env.SURREAL_USER,
      password: env.SURREAL_PASS,
      namespace: env.PUBLIC_SURREAL_NS,
      database: env.PUBLIC_SURREAL_DB,
    });
    await db.use({ namespace: env.PUBLIC_SURREAL_NS, database: env.PUBLIC_SURREAL_DB });

    const res = await db.query(
      `SELECT id, timestamp, usuario_nombre, autor_usuario, modulo, titulo, subtitulo, detalle, sede_nombre
       FROM bitacora_auditoria ORDER BY timestamp DESC;`,
    );
    const primera = Array.isArray(res) ? res[0] : res;
    filas = Array.isArray(primera) ? primera : [];
  } catch (err) {
    // No todas las bases tienen la bitácora (por ejemplo, una copia de staging
    // con otro esquema): se dice cuál es el problema en vez de reventar.
    if (err?.kind === 'NotFound' || /does not exist/i.test(String(err?.message || ''))) {
      console.error('[datos-prueba] La base configurada no tiene la tabla bitacora_auditoria.');
      console.error('[datos-prueba] Revisa PUBLIC_SURREAL_DB en .env o corre contra la base del despliegue.');
      process.exitCode = 3;
      return;
    }
    throw err;
  } finally {
    try { await db.close(); } catch (e) { /* ya estaba cerrada */ }
  }

  const clasificados = filas.map((fila) => {
    const r = clasificarEvento({
      titulo: fila.titulo,
      subtitulo: fila.subtitulo,
      detalle: fila.detalle,
      usuario: `${fila.usuario_nombre || ''} ${fila.autor_usuario || ''}`.trim(),
      sede: fila.sede_nombre,
    });
    return {
      id: String(fila.id || ''),
      fecha: fila.timestamp ? String(fila.timestamp).slice(0, 19).replace('T', ' ') : '',
      usuario: String(fila.usuario_nombre || fila.autor_usuario || ''),
      modulo: String(fila.modulo || ''),
      sede: String(fila.sede_nombre || ''),
      titulo: String(fila.titulo || ''),
      detalle: String(fila.subtitulo || fila.detalle || '').slice(0, 160),
      motivos: r.motivos.join(', '),
      grupo: prefijoDeGrupo(fila.titulo || fila.subtitulo || fila.detalle),
      sospechoso: r.sospechoso,
    };
  });

  const sospechosos = clasificados.filter((f) => f.sospechoso);
  const grupos = {};
  for (const fila of sospechosos) {
    grupos[fila.grupo] = (grupos[fila.grupo] || 0) + 1;
  }
  const resumen = {
    total_eventos: clasificados.length,
    sospechosos: sospechosos.length,
    grupos: Object.entries(grupos).sort((a, b) => b[1] - a[1]),
  };

  if (comoJson) {
    console.log(JSON.stringify({ ...resumen, salida }, null, 2));
  } else {
    console.log(`[datos-prueba] Eventos en la bitácora: ${resumen.total_eventos}`);
    console.log(`[datos-prueba] Sospechosos de prueba: ${resumen.sospechosos}`);
    for (const [grupo, n] of resumen.grupos) console.log(`  ${String(n).padStart(5)}  ${grupo}`);
  }

  writeFileSync(salida, aCsv(sospechosos, ['id', 'fecha', 'usuario', 'modulo', 'sede', 'titulo', 'detalle', 'motivos', 'grupo']));
  console.log(`[datos-prueba] CSV (solo lectura) escrito en ${salida}`);
}

const esPrincipal = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (esPrincipal) await main();
