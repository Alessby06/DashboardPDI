// ===========================================================================
//  SESIONES A6 - consulta y mapeo (puro, sin red)
// ===========================================================================
//  Una sesión es el registro de la ficha A6. La asistencia se guarda aparte
//  para no duplicar la lista de voluntarias en cada sesión. La creación va en
//  una transacción: o quedan la sesión y todas sus asistencias, o no queda
//  nada. `legado` marca las acreditaciones antiguas sin fecha ni sede.
// ===========================================================================

/** SurrealQL de creación. Los valores viajan como parámetros. */
export function consultaCrearSesion() {
  return `BEGIN TRANSACTION;

LET $s = CREATE ONLY sesion CONTENT {
  tipo: $tipo,
  fecha: type::datetime($fecha),
  sede: $sede,
  distrito: $distrito,
  lugares: $lugares,
  tematica: $tematica,
  facilitador_id: IF string::len($facilitador) > 0 { type::record($facilitador) } ELSE { NONE },
  facilitador_codigo: $facilitadorCodigo,
  facilitador_nombre: $facilitadorNombre,
  participantes_adultos: $adultos,
  participantes_ninos: $ninos,
  canastas_donadas: $canastas,
  observaciones: $obs,
  legado: false,
  activo: true,
  creado_por: $creadoPor
};

FOR $a IN $asistentes {
  CREATE sesion_asistencia CONTENT {
    sesion_id: $s.id,
    voluntario_id: type::record($a.id),
    voluntario_codigo: $a.codigo,
    asistio: true,
    activo: true
  };
};

COMMIT TRANSACTION;`;
}

/** "A, B,, C" -> ['A', 'B', 'C'] */
export function normalizarLugares(texto) {
  return String(texto || "")
    .split(",")
    .map((parte) => parte.trim())
    .filter(Boolean);
}

/**
 * Une las sesiones con sus asistencias. La llave es el id completo del
 * registro (`sesion:⟨...⟩`), que es el mismo que devuelve la nube.
 */
export function mapearSesiones(sesRaw, asisRaw) {
  const asistentesPorSesion = new Map();

  for (const a of Array.isArray(asisRaw) ? asisRaw : []) {
    const clave = String(a.sesion_id || "");
    if (!clave) continue;
    if (!asistentesPorSesion.has(clave)) asistentesPorSesion.set(clave, []);
    asistentesPorSesion.get(clave).push({
      qid: String(a.voluntario_id || ""),
      codigo: a.voluntario_codigo || "",
    });
  }

  return (Array.isArray(sesRaw) ? sesRaw : []).map((s) => ({
    _qid: String(s.id || ""),
    id: String(s.id || ""),
    tipo: s.tipo || "capacitacion",
    fecha: s.fecha ? String(s.fecha).slice(0, 10) : "",
    sede: s.sede || "",
    distrito: s.distrito || "",
    lugares: Array.isArray(s.lugares) ? s.lugares : [],
    tematica: s.tematica || "",
    facilitadorQid: s.facilitador_id ? String(s.facilitador_id) : "",
    facilitadorCodigo: s.facilitador_codigo || "",
    facilitadorNombre: s.facilitador_nombre || "",
    participantesAdultos: Number(s.participantes_adultos) || 0,
    participantesNinos: Number(s.participantes_ninos) || 0,
    canastasDonadas: Number(s.canastas_donadas) || 0,
    observaciones: s.observaciones || "",
    legado: Boolean(s.legado),
    asistentes: asistentesPorSesion.get(String(s.id || "")) || [],
  }));
}
