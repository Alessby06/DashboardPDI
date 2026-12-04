// ===========================================================================
//  Métricas de sesiones A6
// ===========================================================================
//  Funciones puras para que el resumen, la tabla y los filtros de la subvista
//  de Voluntariados compartan la misma definición de asistencia. Las sesiones
//  legadas (acreditaciones históricas) no cuentan: viven en la ficha de cada
//  voluntaria, no en el historial de capacitaciones.
// ===========================================================================

/** Personas asistentes: detalle nominal si existe; si no, adultos declarados. */
export function asistentesDeSesion(sesion) {
  return Array.isArray(sesion?.asistentes) && sesion.asistentes.length
    ? sesion.asistentes.length
    : Number(sesion?.participantesAdultos) || 0;
}

/** Totales de la subvista, siempre sin sesiones legadas. */
export function estadisticasSesiones(sesiones = []) {
  const vigentes = (Array.isArray(sesiones) ? sesiones : []).filter((sesion) => !sesion.legado);
  return {
    total: vigentes.length,
    asistencias: vigentes.reduce((total, sesion) => total + asistentesDeSesion(sesion), 0),
    canastas: vigentes.reduce((total, sesion) => total + (Number(sesion.canastasDonadas) || 0), 0),
  };
}

/** Texto comparable: sin tildes, en minúsculas y sin extremos. */
export function normalizarTexto(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Sesiones vigentes filtradas por texto, sede y orden. */
export function filtrarSesiones(sesiones = [], filtros = {}) {
  const q = normalizarTexto(filtros.q);
  const sede = String(filtros.sede || 'all');
  let lista = (Array.isArray(sesiones) ? sesiones : []).filter((sesion) => !sesion.legado);
  if (sede !== 'all') lista = lista.filter((sesion) => sesion.sede === sede);
  if (q) {
    lista = lista.filter((sesion) => normalizarTexto([
      sesion.sede, sesion.distrito, sesion.tematica, sesion.facilitadorNombre, sesion.observaciones,
    ].join(' ')).includes(q));
  }
  const porFecha = (a, b) => String(b.fecha || '').localeCompare(String(a.fecha || ''));
  return lista.sort((a, b) => {
    if (filtros.orden === 'antigua') return -porFecha(a, b);
    if (filtros.orden === 'sede') return String(a.sede || '').localeCompare(String(b.sede || ''), 'es') || porFecha(a, b);
    if (filtros.orden === 'asistentes') return asistentesDeSesion(b) - asistentesDeSesion(a) || porFecha(a, b);
    return porFecha(a, b);
  });
}

/** Sedes con al menos una sesión vigente, en orden alfabético. */
export function sedesDeSesiones(sesiones = []) {
  return [...new Set(
    (Array.isArray(sesiones) ? sesiones : [])
      .filter((sesion) => !sesion.legado)
      .map((sesion) => sesion.sede)
      .filter(Boolean),
  )].sort((a, b) => String(a).localeCompare(String(b), 'es'));
}

/** Estado de la subvista: sin datos, filtros sin coincidencias o lista. */
export function estadoSesiones(sesiones = [], filtros = {}) {
  const vigentes = (Array.isArray(sesiones) ? sesiones : []).filter((sesion) => !sesion.legado);
  if (!vigentes.length) return 'vacio';
  return filtrarSesiones(vigentes, filtros).length ? 'lista' : 'sin-coincidencias';
}

/** Copy y accion del empty state; `null` cuando hay filas que mostrar. */
export function copyEstadoSesiones(estado, detalle = '') {
  if (estado === 'error') {
    return {
      titulo: 'No se pudieron cargar las sesiones',
      texto: detalle,
      accion: 'Reintentar',
    };
  }
  if (estado === 'vacio') {
    return {
      titulo: 'Aún no hay sesiones de capacitación',
      texto: 'Registra la primera para medir asistencia, temáticas y canastas.',
      accion: 'Registrar la primera sesión',
    };
  }
  if (estado === 'sin-coincidencias') {
    return {
      titulo: 'Sin coincidencias',
      texto: 'Prueba con otra sede o limpia la búsqueda.',
      accion: 'Limpiar filtros',
    };
  }
  return null;
}
