// ===========================================================================
//  Migración: bitácora de auditoría v2
// ===========================================================================
//  Deja la tabla lista para el contrato nuevo:
//
//    - Campos con la etiqueta humana de la entidad y el login del autor.
//    - `ip_origen` y `sede_nombre` opcionales: los eventos nuevos no los
//      escriben, así que la tabla no puede exigirlos.
//    - Severidad normalizada a rutinario | relevante | critico | sin_clasificar.
//    - `accion_codigo` deducido del texto legacy cuando el catálogo lo conoce.
//    - Índice por módulo y fecha para el filtro de la vista.
//
//  Uso:
//    node scripts/migrar-auditoria-v2.mjs                  # dry-run (conecta y lee)
//    node scripts/migrar-auditoria-v2.mjs --apply          # aplica
//    node scripts/migrar-auditoria-v2.mjs --apply --purgar-ip
//
//  El dry-run abre la base en modo lectura para contar filas y mostrar las
//  sentencias reales; no escribe. Los UPDATE se envían en lotes de 200.
//
//  `--purgar-ip` borra las direcciones guardadas en claro. Sin ese flag no se
//  toca ninguna fila histórica. Es irreversible.
// ===========================================================================
import { leerEnv } from './conexion-migracion.mjs';
import { lit } from '../../api/_sqlLit.mjs';
import { resolverEvento, normalizarSeveridadHistorica } from '../../api/_auditoriaEvento.mjs';

const APPLY = process.argv.includes('--apply');
const PURGAR_IP = process.argv.includes('--purgar-ip');

const CAMPOS_NUEVOS = [
  ['accion_codigo', 'option<string>'],
  ['entidad_etiqueta', 'option<string>'],
  ['entidad_tipo', 'option<string>'],
  ['autor_usuario', 'option<string>'],
];

const CAMPOS_OPCIONALES = [
  ['ip_origen', 'option<string>'],
  ['sede_nombre', 'option<string>'],
];

function configurar(env) {
  const url = String(
    env.SURREAL_AUTH_URL || env.SURREAL_URL || env.PUBLIC_SURREAL_URL || '',
  ).trim().replace(/^ws:/, 'http:').replace(/^wss:/, 'https:').replace(/\/+$/, '');
  const cfg = {
    url,
    ns: env.SURREAL_AUTH_NS || env.SURREAL_NS || env.PUBLIC_SURREAL_NS,
    db: env.SURREAL_AUTH_DB || env.SURREAL_DB || env.PUBLIC_SURREAL_DB,
    user: env.SURREAL_AUTH_USER || env.SURREAL_USER,
    pass: env.SURREAL_AUTH_PASS || env.SURREAL_PASS,
  };
  if (!cfg.url || !cfg.ns || !cfg.db || !cfg.user || !cfg.pass) {
    throw new Error('Faltan credenciales de la base de cuentas (SURREAL_AUTH_*).');
  }
  return cfg;
}

async function tokenDe(cfg) {
  const res = await fetch(`${cfg.url}/signin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ user: cfg.user, pass: cfg.pass, ns: cfg.ns, db: cfg.db }),
  });
  if (!res.ok) throw new Error(`No se pudo autenticar contra la base de cuentas (${res.status}).`);
  const datos = await res.json();
  if (!datos?.token) throw new Error('La base no devolvió un token.');
  return datos.token;
}

async function crearConsulta(cfg) {
  const token = await tokenDe(cfg);
  return async function sql(texto) {
    const res = await fetch(`${cfg.url}/sql`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'surreal-ns': cfg.ns,
        'surreal-db': cfg.db,
        'Content-Type': 'text/plain',
        Accept: 'application/json',
      },
      body: texto,
    });
    const crudo = await res.text();
    let datos;
    try { datos = JSON.parse(crudo); } catch { throw new Error('Respuesta ilegible de la base.'); }
    if (!Array.isArray(datos)) throw new Error(String(datos?.details || datos?.error || 'Error de base.'));
    const error = datos.find((d) => d && d.status === 'ERR');
    if (error) throw new Error(String(error.result || 'Error de base.'));
    return datos.map((d) => (d && d.status === 'OK' ? d.result : null));
  };
}

function idRegistro(valor) {
  const texto = String(valor || '');
  if (!/^bitacora_auditoria:[A-Za-z0-9_]+$/.test(texto)) {
    throw new Error(`Identificador de bitácora no válido: ${texto}`);
  }
  return texto;
}

async function ejecutar(sql, sentencias) {
  if (!APPLY) {
    for (const s of sentencias.slice(0, 8)) console.log(`[dry-run] ${s}`);
    if (sentencias.length > 8) console.log(`[dry-run] … ${sentencias.length - 8} sentencia(s) más`);
    return [];
  }
  return sql(sentencias.join('\n'));
}

/** Los cambios de datos van en lotes: un cuerpo enorme desborda la petición. */
async function ejecutarLote(sql, sentencias, tam = 200) {
  if (!APPLY) return ejecutar(sql, sentencias);
  for (let i = 0; i < sentencias.length; i += tam) {
    await sql(sentencias.slice(i, i + tam).join('\n'));
  }
  return [];
}

async function main() {
  const env = leerEnv();
  const cfg = configurar(env);
  console.log(`Base: ${cfg.url} · ${cfg.ns}/${cfg.db} · ${APPLY ? 'APLICAR' : 'dry-run'}`);
  console.log(`Purga de IP: ${PURGAR_IP ? 'SÍ (irreversible)' : 'no'}`);

  const sql = await crearConsulta(cfg);

  const esquema = [
    ...CAMPOS_NUEVOS.map(([campo, tipo]) =>
      `DEFINE FIELD IF NOT EXISTS ${campo} ON bitacora_auditoria TYPE ${tipo};`),
    ...CAMPOS_OPCIONALES.map(([campo, tipo]) =>
      `DEFINE FIELD OVERWRITE ${campo} ON bitacora_auditoria TYPE ${tipo};`),
    'DEFINE INDEX IF NOT EXISTS idx_bitacora_modulo_fecha ON bitacora_auditoria FIELDS modulo, timestamp;',
  ];
  await ejecutar(sql, esquema);
  if (APPLY) console.log(`Esquema: ${esquema.length} sentencias aplicadas.`);

  const [cuentas] = await sql('SELECT id, usuario, nombre FROM cuenta;');
  const porCuenta = new Map(
    (Array.isArray(cuentas) ? cuentas : []).map((c) => [String(c.id), String(c.usuario || '')]),
  );

  const [eventos] = await sql('SELECT id, autor_usuario_id, autor_usuario, entidad_codigo, entidad_etiqueta, accion, accion_codigo, severidad, ip_origen, titulo, subtitulo FROM bitacora_auditoria;');
  const filas = Array.isArray(eventos) ? eventos : [];
  console.log(`Eventos a revisar: ${filas.length}`);

  const autore = [];
  const etiquetas = [];
  const codigos = [];
  const severidades = [];
  const titulos = [];
  const subtitulos = [];
  let conIp = 0;

  for (const fila of filas) {
    const id = idEntidad(fila.id);

    if (!fila.autor_usuario && fila.autor_usuario_id) {
      const usuario = porCuenta.get(String(fila.autor_usuario_id));
      if (usuario) autore.push(`UPDATE ${id} SET autor_usuario = ${lit(usuario)};`);
    }

    if (!fila.entidad_etiqueta) {
      const codigo = String(fila.entidad_codigo || '');
      // Un id de registro (`caso_social:…`) no es una etiqueta humana.
      const etiqueta = porCuenta.get(codigo) || (/^[a-z_]+:/.test(codigo) ? '' : codigo);
      if (etiqueta) etiquetas.push(`UPDATE ${id} SET entidad_etiqueta = ${lit(etiqueta)};`);
    }

    const evento = fila.accion ? resolverEvento(fila.accion) : null;
    if (evento && evento.conocido) {
      if (!fila.accion_codigo) {
        codigos.push(`UPDATE ${id} SET accion_codigo = ${lit(evento.codigo)};`);
      }
      if (fila.titulo !== evento.etiqueta) {
        titulos.push(`UPDATE ${id} SET titulo = ${lit(evento.etiqueta)};`);
      }
    }

    // El subtítulo viejo repetía el diff en prosa («Cambios: rol de …»). La
    // tabla ya muestra ese detalle en el panel; se recorta para no truncar la
    // única línea que resume el evento.
    const subtitulo = String(fila.subtitulo || '');
    const corteCambios = subtitulo.indexOf(' Cambios:');
    if (corteCambios > 0) {
      subtitulos.push(`UPDATE ${id} SET subtitulo = ${lit(subtitulo.slice(0, corteCambios).trim())};`);
    }

    // La severidad del catálogo manda cuando el evento es conocido; si no,
    // se normaliza el valor viejo. Así una evaluación social histórica pasa a
    // «Sensible» y una baja de cuenta a «Relevante».
    let objetivo = normalizarSeveridadHistorica(fila.severidad);
    const porCodigo = fila.accion_codigo ? resolverEvento(fila.accion_codigo) : evento;
    if (porCodigo && porCodigo.conocido) objetivo = porCodigo.severidad;
    if (objetivo !== fila.severidad) {
      severidades.push(`UPDATE ${id} SET severidad = ${lit(objetivo)};`);
    }

    if (fila.ip_origen) conIp += 1;
  }

  await ejecutarLote(sql, autore);
  if (APPLY) console.log(`Autor: ${autore.length} filas.`);

  await ejecutarLote(sql, etiquetas);
  if (APPLY) console.log(`Etiqueta de entidad: ${etiquetas.length} filas.`);

  await ejecutarLote(sql, codigos);
  if (APPLY) console.log(`Código de acción: ${codigos.length} filas.`);

  await ejecutarLote(sql, severidades);
  if (APPLY) console.log(`Severidad normalizada: ${severidades.length} filas.`);

  await ejecutarLote(sql, titulos);
  if (APPLY) console.log(`Título normalizado: ${titulos.length} filas.`);

  await ejecutarLote(sql, subtitulos);
  if (APPLY) console.log(`Subtítulo recortado: ${subtitulos.length} filas.`);

  if (PURGAR_IP) {
    console.log(`Filas con IP en claro: ${conIp}`);
    await ejecutar(sql, ['UPDATE bitacora_auditoria SET ip_origen = NONE;']);
    if (APPLY) console.log('IP histórica eliminada.');
  }

  // «Central» fue un valor por defecto, no un dato del registro. Se retira para
  // que la vista no afirme una sede que nunca se conoció.
  await ejecutar(sql, [`UPDATE bitacora_auditoria SET sede_nombre = NONE WHERE sede_nombre = 'Central';`]);
  if (APPLY) console.log('Sede «Central» retirada de los registros históricos.');

  console.log(APPLY
    ? 'Migración aplicada.'
    : 'Dry-run completado. Ejecuta con --apply para cambiar la base.');
}

/** El id llega como objeto `bitacora_auditoria:...` o como texto. */
function idEntidad(valor) {
  if (typeof valor === 'string') return idRegistro(valor);
  if (valor && typeof valor === 'object' && valor.tb && valor.id !== undefined) {
    return idRegistro(`${valor.tb}:${valor.id}`);
  }
  return idRegistro(String(valor));
}

main().catch((err) => {
  console.error('Error en la migración de auditoría:', err?.message || err);
  process.exit(1);
});
