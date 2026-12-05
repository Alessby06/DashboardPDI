// ===========================================================================
//  DISPONIBILIDAD Y TURNOS
// ===========================================================================
//  El campo históricamente era texto libre ("Lunes a Viernes (7:00 - 10:30
//  AM)"). La ficha ahora ofrece un rango de días y horas; estas funciones
//  traducen entre ese texto y el formulario, sin tocar el modelo ni la nube.
// ===========================================================================

export const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

/** Slots de media hora para los selectores de horario. */
export const HORAS = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const m = i % 2 ? "30" : "00";
  return `${String(h).padStart(2, "0")}:${m}`;
});

const DIAS_NORM = DIAS.map(normalizar);
const RANGO_DIAS = /(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\s*(?:a|al|-|–)\s*(lunes|martes|miercoles|jueves|viernes|sabado|domingo)/;
const RANGO_HORAS = /(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|al|a)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/;

function normalizar(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function aMinutos(hora, minuto, meridiem) {
  let h = Number(hora);
  const m = Number(minuto ?? 0);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h > 23 || m > 59) return null;
  const mer = String(meridiem || "").replace(/\./g, "").toLowerCase();
  if (mer === "pm") h = (h % 12) + 12;
  else if (mer === "am") h = h % 12;
  return h * 60 + m;
}

function aHHMM(minutos) {
  const h = Math.floor(minutos / 60) % 24;
  const m = minutos % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function resolverHoras(h1, m1, mer1, h2, m2, mer2) {
  const inicioCrudo = mer1?.replace(/\./g, "").toLowerCase();
  const finCrudo = mer2?.replace(/\./g, "").toLowerCase();
  let inicio;
  let fin;

  if (inicioCrudo && !finCrudo) {
    inicio = aMinutos(h1, m1, inicioCrudo);
    fin = aMinutos(h2, m2, inicioCrudo);
    if (inicio == null || fin == null) return null;
    if (inicio >= fin) {
      inicio = aMinutos(h1, m1, inicioCrudo === "am" ? "pm" : "am");
    }
  } else if (!inicioCrudo && finCrudo) {
    inicio = aMinutos(h1, m1, finCrudo);
    fin = aMinutos(h2, m2, finCrudo);
    if (inicio == null || fin == null) return null;
    if (inicio >= fin) {
      inicio = aMinutos(h1, m1, finCrudo === "am" ? "pm" : "am");
    }
  } else {
    inicio = aMinutos(h1, m1, inicioCrudo);
    fin = aMinutos(h2, m2, finCrudo);
  }

  if (inicio == null || fin == null || inicio >= fin) return null;
  return { horaInicio: aHHMM(inicio), horaFin: aHHMM(fin) };
}

/**
 * Lee un texto de disponibilidad y devuelve índices de día y horas HH:MM.
 * Devuelve null si el texto no tiene el formato de rango esperado.
 */
export function parseDisponibilidad(texto) {
  const plano = normalizar(texto);
  const dias = RANGO_DIAS.exec(plano);
  const horas = RANGO_HORAS.exec(plano);
  if (!dias || !horas) return null;

  const diaInicio = DIAS_NORM.indexOf(dias[1]);
  const diaFin = DIAS_NORM.indexOf(dias[2]);
  if (diaInicio < 0 || diaFin < 0 || diaInicio > diaFin) return null;

  const rango = resolverHoras(horas[1], horas[2], horas[3], horas[4], horas[5], horas[6]);
  if (!rango) return null;
  return { diaInicio, diaFin, ...rango };
}

function hora12(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  const sufijo = h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${sufijo}`;
}

/** Texto que guarda la ficha: "Lunes a Viernes (7:00 AM - 10:30 AM)". */
export function formatearDisponibilidad({ diaInicio, diaFin, horaInicio, horaFin } = {}) {
  if (!rangoDisponibilidadValido({ diaInicio, diaFin, horaInicio, horaFin })) return "";
  return `${DIAS[diaInicio]} a ${DIAS[diaFin]} (${hora12(horaInicio)} - ${hora12(horaFin)})`;
}

/** Un rango es válido si los días están ordenados y la hora final es posterior. */
export function rangoDisponibilidadValido({ diaInicio, diaFin, horaInicio, horaFin } = {}) {
  const i = Number(diaInicio);
  const f = Number(diaFin);
  if (!Number.isInteger(i) || !Number.isInteger(f) || i < 0 || f > 6 || i > f) return false;
  const patron = /^([01]\d|2[0-3]):([0-5]\d)$/;
  if (!patron.test(String(horaInicio || "")) || !patron.test(String(horaFin || ""))) return false;
  const [hi, mi] = horaInicio.split(":").map(Number);
  const [hf, mf] = horaFin.split(":").map(Number);
  return hi * 60 + mi < hf * 60 + mf;
}
