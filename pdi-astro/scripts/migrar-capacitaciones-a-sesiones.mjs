// ===========================================================================
//  MIGRACIÓN: capacitaciones[] -> sesiones A6 históricas
// ===========================================================================
//  Las acreditaciones antiguas no tienen fecha, sede ni facilitador: se
//  migran como sesiones `legado = true`, sin inventar esos datos. Idempotente:
//  el id se deriva del código de la voluntaria y del tema.
//
//  Uso:
//    node scripts/migrar-capacitaciones-a-sesiones.mjs            (dry-run)
//    node scripts/migrar-capacitaciones-a-sesiones.mjs --apply
// ===========================================================================
import { createHash } from 'node:crypto';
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

const aplicar = process.argv.includes('--apply');
const env = leerEnv();
const db = new Surreal();
let creadas = 0;
let asistencias = 0;
let omitidas = 0;

function idLegado(codigo, tematica) {
  const base = String(codigo || 'sin-codigo').replace(/[^A-Za-z0-9]/g, '');
  const hash = createHash('sha1').update(String(tematica)).digest('hex').slice(0, 10);
  return `sesion:legado_${base}_${hash}`;
}

try {
  await db.connect(env.PUBLIC_SURREAL_URL);
  await db.signin({
    username: env.SURREAL_USER,
    password: env.SURREAL_PASS,
    namespace: env.PUBLIC_SURREAL_NS,
    database: env.PUBLIC_SURREAL_DB,
  });
  await db.use({ namespace: env.PUBLIC_SURREAL_NS, database: env.PUBLIC_SURREAL_DB });

  const res = await db.query('SELECT * FROM voluntario WHERE activo = true ORDER BY codigo;');
  const voluntarios = res?.[0]?.result ?? res?.[0] ?? [];

  for (const vol of voluntarios) {
    const temas = Array.isArray(vol.capacitaciones) ? vol.capacitaciones : [];
    for (const tematica of temas) {
      const tema = String(tematica || '').trim();
      if (!tema) continue;
      const rid = idLegado(vol.codigo, tema);
      const vid = String(vol.id);

      const ses = await db.query(
        'SELECT id FROM sesion WHERE id = type::record($rid) LIMIT 1;',
        { rid },
      );
      const sesExiste = (ses?.[0]?.result ?? ses?.[0] ?? []).length > 0;
      const asis = await db.query(
        'SELECT id FROM sesion_asistencia WHERE sesion_id = type::record($rid) AND voluntario_id = type::record($vid) LIMIT 1;',
        { rid, vid },
      );
      const asisExiste = (asis?.[0]?.result ?? asis?.[0] ?? []).length > 0;

      if (sesExiste && asisExiste) {
        omitidas += 1;
        continue;
      }

      if (!aplicar) {
        console.log(`[dry-run] ${rid} · ${vol.codigo} · ${tema}`);
        creadas += sesExiste ? 0 : 1;
        asistencias += asisExiste ? 0 : 1;
        continue;
      }

      if (!sesExiste) {
        await db.query(`CREATE type::record($rid) CONTENT {
          tipo: 'capacitacion',
          fecha: NONE,
          sede: '',
          distrito: '',
          lugares: [],
          tematica: $tematica,
          facilitador_id: NONE,
          facilitador_codigo: '',
          facilitador_nombre: '',
          participantes_adultos: 0,
          participantes_ninos: 0,
          canastas_donadas: 0,
          observaciones: 'Migrado desde voluntario.capacitaciones[]; sin fecha ni sede originales.',
          legado: true,
          activo: true,
          creado_por: 'migracion-fase2'
        };`, { rid, tematica: tema });
        creadas += 1;
      }

      if (!asisExiste) {
        await db.query(`CREATE sesion_asistencia CONTENT {
          sesion_id: type::record($rid),
          voluntario_id: type::record($vid),
          voluntario_codigo: $codigo,
          asistio: true,
          activo: true
        };`, { rid, vid, codigo: vol.codigo || '' });
        asistencias += 1;
      }
    }
  }

  console.log(`[migracion] ${aplicar ? 'aplicada' : 'dry-run'}: ${creadas} sesiones, ${asistencias} asistencias, ${omitidas} omitidas`);

  if (aplicar) {
    const total = await db.query('SELECT count() FROM sesion WHERE legado = true GROUP ALL;');
    console.log('[migracion] sesiones legado en la base:', JSON.stringify(total?.[0]?.result ?? total?.[0] ?? []));
  }
} catch (err) {
  console.error('[migracion] Fallo:', err?.message || err);
  process.exitCode = 1;
} finally {
  await db.close().catch(() => {});
}
