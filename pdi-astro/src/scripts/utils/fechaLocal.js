// Fecha del programa en hora de Lima (America/Lima, UTC−5).
// `new Date().toISOString().slice(0, 10)` devuelve el día UTC: en Lima eso
// adelanta la fecha a partir de las 19:00 y guarda el registro en el día
// siguiente. diaEnZona() ya resuelve la zona del programa.
import { diaEnZona } from '../core/jornadaAsistencia.js';

/** Día local de Lima en formato YYYY-MM-DD. */
export function hoyLocal(fecha = new Date()) {
  return diaEnZona(fecha);
}

/**
 * Día calendario de un valor: un YYYY-MM-DD se respeta tal cual (no se
 * reinterpreta en UTC); cualquier otro valor se convierte a la zona de Lima.
 * Devuelve '' si no es una fecha válida.
 */
export function diaDeValor(valor) {
  const texto = String(valor ?? '').trim();
  if (!texto) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const fecha = new Date(texto);
  if (Number.isNaN(fecha.getTime())) return '';
  return diaEnZona(fecha);
}
