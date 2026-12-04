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
