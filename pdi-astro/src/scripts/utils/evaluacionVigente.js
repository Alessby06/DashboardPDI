// Elige la evaluación aprobada que corresponde a un caso.
//
// Una persona puede tener varios casos. La evaluación guarda `persona_id` y,
// cuando se creó desde un caso, `caso_id`. El puntaje del caso debe usar la
// evaluación de ESE caso; la evaluación sin caso queda como respaldo histórico
// y las evaluaciones de otros casos no se mezclan.

function claveRegistro(rid) {
  return String(rid == null ? '' : rid)
    .split(':')
    .pop()
    .replace(/^⟨/, '')
    .replace(/⟩$/, '');
}

function instante(valor) {
  const t = new Date(valor).getTime();
  return Number.isFinite(t) ? t : 0;
}

function esVigente(evaluacion) {
  if (!evaluacion) return false;
  if (evaluacion.activo === false) return false;
  if (evaluacion.estado && evaluacion.estado !== 'aprobada') return false;
  return true;
}

/**
 * @param {Array<object>} evaluaciones Evaluaciones crudas (idealmente ya
 *   filtradas a activas y aprobadas por la consulta).
 * @param {string} personaId Persona del caso.
 * @param {string} casoId Caso que se está pintando.
 * @returns {object|null} La evaluación más reciente del caso; si no hay, la
 *   más reciente de la persona sin `caso_id`; si tampoco, null.
 */
export function elegirEvaluacionVigente(evaluaciones = [], personaId = '', casoId = '') {
  const persona = claveRegistro(personaId);
  const caso = claveRegistro(casoId);
  let porCaso = null;
  let soloPersona = null;

  for (const evaluacion of evaluaciones || []) {
    if (!esVigente(evaluacion)) continue;
    if (claveRegistro(evaluacion.persona_id) !== persona) continue;

    const casoEvaluacion = claveRegistro(evaluacion.caso_id);
    if (caso && casoEvaluacion === caso) {
      if (!porCaso || instante(evaluacion.fecha_evaluacion) > instante(porCaso.fecha_evaluacion)) {
        porCaso = evaluacion;
      }
      continue;
    }
    if (!casoEvaluacion) {
      if (!soloPersona || instante(evaluacion.fecha_evaluacion) > instante(soloPersona.fecha_evaluacion)) {
        soloPersona = evaluacion;
      }
    }
  }

  return porCaso || soloPersona || null;
}

/**
 * Evaluación más reciente del caso, en cualquier estado (borrador, enviada,
 * aprobada o rechazada). Sirve para el riel de la tarjeta, no para el puntaje
 * oficial: ese lo decide `elegirEvaluacionVigente`.
 *
 * Solo considera evaluaciones del caso; una evaluación de persona sin `caso_id`
 * no representa el trabajo de este caso.
 *
 * @param {Array<object>} evaluaciones Evaluaciones crudas.
 * @param {string} personaId Persona del caso.
 * @param {string} casoId Caso que se está pintando.
 * @returns {object|null} La más reciente del caso o null.
 */
export function elegirEvaluacionFlujo(evaluaciones = [], personaId = '', casoId = '') {
  const persona = claveRegistro(personaId);
  const caso = claveRegistro(casoId);
  if (!persona || !caso) return null;

  let reciente = null;
  for (const evaluacion of evaluaciones || []) {
    if (!evaluacion || evaluacion.activo === false) continue;
    if (claveRegistro(evaluacion.persona_id) !== persona) continue;
    if (claveRegistro(evaluacion.caso_id) !== caso) continue;
    if (!reciente || instante(evaluacion.fecha_evaluacion) > instante(reciente.fecha_evaluacion)) {
      reciente = evaluacion;
    }
  }
  return reciente;
}
