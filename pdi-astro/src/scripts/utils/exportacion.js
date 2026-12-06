// ===========================================================================
//  FORMATO ÚNICO DE EXPORTACIÓN
// ===========================================================================
//  Todas las secciones descargan con el mismo contrato:
//    - UTF-8 con BOM para que Excel lo abra sin pedir codificación;
//    - punto y coma como separador (Excel en español);
//    - todas las celdas entrecomilladas y comillas internas duplicadas;
//    - CRLF entre filas (RFC 4180).
//  Las funciones son puras para poder probarlas sin DOM.
// ===========================================================================

import { diaDeValor } from './fechaLocal.js';

export const SEPARADOR_CSV = ';';

/** Envuelve un valor en comillas y duplica las comillas internas. */
export function celdaCsv(valor) {
  return `"${String(valor ?? '').replace(/"/g, '""')}"`;
}

/** Compone el contenido completo del archivo, incluido el BOM. */
export function construirCsv(encabezados = [], filas = []) {
  const lineas = [encabezados, ...filas]
    .filter(Array.isArray)
    .map((fila) => fila.map(celdaCsv).join(SEPARADOR_CSV));
  return `\uFEFF${lineas.join('\r\n')}`;
}

/**
 * Nombre de archivo estable: minúsculas, sin acentos, sin espacios y con la
 * fecha de descarga. Si la base ya termina en `.csv`, no se duplica.
 */
export function nombreArchivoCsv(base, fecha = new Date()) {
  const limpio = String(base || 'reporte')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\.csv$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || 'reporte';
  // Día de Lima: el UTC adelantaba el nombre del archivo por la noche.
  const iso = diaDeValor(fecha);
  return `${limpio}_${iso}.csv`;
}
