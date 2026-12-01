// ===========================================================================
//  FORMATO DE LA BITÁCORA
// ===========================================================================
//  Convierte las filas que devuelve /api/auditoria en el objeto que pinta la
//  vista. Sin DOM y sin estado: se puede probar con node --test.
//
//  Las fechas se guardan en UTC y se muestran en la hora de Lima. Un evento
//  de las 23:50 del 1 de diciembre no debe aparecer como del día 2.
// ===========================================================================

export const SEVERIDADES = ['rutinario', 'relevante', 'critico', 'sin_clasificar'];

export const ETIQUETA_SEVERIDAD = {
  rutinario: 'Rutinario',
  relevante: 'Relevante',
  critico: 'Crítico',
  sin_clasificar: 'Sin clasificar',
};

const ZONA = 'America/Lima';

export function formatearFechaAbsoluta(iso) {
  if (!iso) return '';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return '';
  return new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: ZONA,
  }).format(fecha);
}

export function formatearFechaRelativa(iso, ahora = Date.now()) {
  if (!iso) return '';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return '';
  const segundos = Math.round((fecha.getTime() - ahora) / 1000);
  const absoluto = Math.abs(segundos);
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

  if (absoluto < 60) return 'hace un momento';
  if (absoluto < 3600) return rtf.format(Math.round(segundos / 60), 'minute');
  if (absoluto < 86400) return rtf.format(Math.round(segundos / 3600), 'hour');
  if (absoluto < 7 * 86400) return rtf.format(Math.round(segundos / 86400), 'day');
  return formatearFechaAbsoluta(iso);
}

export function iniciales(nombre) {
  const partes = String(nombre || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[1][0]).toUpperCase();
}

function normalizarCambios(diff) {
  if (Array.isArray(diff)) return diff.length ? diff : null;
  if (diff && typeof diff === 'object') return [diff];
  return null;
}

/** Fila cruda de la API → evento de la vista. */
export function mapearBitacora(raw) {
  return (Array.isArray(raw) ? raw : []).map((b, i) => {
    const id = String(b?.id || `LOG-${i + 1}`);
    const etiqueta = String(
      b?.entidad_etiqueta || b?.entidad_codigo || b?.registro_id || '',
    ).trim();
    const severidad = SEVERIDADES.includes(b?.severidad) ? b.severidad : 'sin_clasificar';

    return {
      id,
      iso: String(b?.timestamp || ''),
      cuando: formatearFechaAbsoluta(b?.timestamp),
      titulo: String(b?.titulo || b?.accion || 'Evento del sistema'),
      resumen: String(b?.subtitulo || b?.detalle || ''),
      modulo: String(b?.modulo || 'General'),
      severidad,
      autor: {
        nombre: String(b?.usuario_nombre || 'Sistema'),
        usuario: String(b?.autor_usuario || ''),
        rol: String(b?.rol || ''),
      },
      entidad: {
        tipo: String(b?.entidad_tipo || ''),
        id: String(b?.entidad_codigo || b?.registro_id || ''),
        etiqueta,
      },
      sede: String(b?.sede_nombre || ''),
      cambios: normalizarCambios(b?.diff),
    };
  });
}
