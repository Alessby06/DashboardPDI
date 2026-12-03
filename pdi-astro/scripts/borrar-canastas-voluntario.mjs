// ===========================================================================
//  BORRADO DEL CONTADOR LEGADO `canastas_recibidas`
// ===========================================================================
//  El documento A6 define las canastas como donación de la sesión, no como
//  estímulo por voluntaria. La fase 2 las mueve a `sesion.canastas_donadas`;
//  este script pone el contador viejo en 0 después de un backup verificado.
//
//  Uso:
//    node scripts/borrar-canastas-voluntario.mjs --backup ../backups/<fecha>/export
//    PDI_ALLOW_DESTRUCTIVE=1 node scripts/borrar-canastas-voluntario.mjs \
//      --apply --backup ../backups/<fecha>/export
// ===========================================================================
import { readFileSync } from 'node:fs';
import { Surreal } from 'surrealdb';
import { exigirPermiso } from './_guardas.mjs';

function leerEnv(ruta = '.env') {
  const env = {};
  for (const linea of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^([A-Za-z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '');
  }
  return env;
}

function argumento(nombre, defecto = '') {
  const i = process.argv.indexOf(nombre);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : defecto;
}

const aplicar = process.argv.includes('--apply');
const env = leerEnv();
const ns = env.PUBLIC_SURREAL_NS;
const dbNombre = env.PUBLIC_SURREAL_DB;
const backup = argumento('--backup', process.env.PDI_BACKUP || '');

if (aplicar) {
  const permiso = exigirPermiso({ apply: true, backup, env: process.env, ns, db: dbNombre });
  if (!permiso.ok) {
    console.error(`[canastas] Rechazado (${permiso.motivo}): ${permiso.detalle}`);
    process.exit(2);
  }
}

const db = new Surreal();
try {
  await db.connect(env.PUBLIC_SURREAL_URL);
  await db.signin({
    username: env.SURREAL_USER,
    password: env.SURREAL_PASS,
    namespace: ns,
    database: dbNombre,
  });
  await db.use({ namespace: ns, database: dbNombre });

  const consulta = 'SELECT count() AS filas, math::sum(canastas_recibidas) AS total FROM voluntario WHERE canastas_recibidas > 0 GROUP ALL;';
  const antesRes = await db.query(consulta);
  const antes = (antesRes?.[0]?.result ?? antesRes?.[0] ?? [])[0] || { filas: 0, total: 0 };
  console.log(`[canastas] antes: ${antes.filas} voluntarias, ${antes.total || 0} canastas`);

  if (!aplicar) {
    console.log('[canastas] dry-run: no se escribió nada. Usa --apply con backup verificado.');
  } else {
    await db.query('UPDATE voluntario SET canastas_recibidas = 0 WHERE canastas_recibidas > 0;');
    const despuesRes = await db.query(consulta);
    const despues = (despuesRes?.[0]?.result ?? despuesRes?.[0] ?? [])[0] || { filas: 0, total: 0 };
    console.log(`[canastas] después: ${despues.filas} voluntarias, ${despues.total || 0} canastas`);
    if (Number(despues.filas) !== 0) {
      console.error('[canastas] La verificación falló: quedan filas con contador.');
      process.exitCode = 1;
    }
  }
} catch (err) {
  console.error('[canastas] Fallo:', err?.message || err);
  process.exitCode = 1;
} finally {
  await db.close().catch(() => {});
}
