// ===========================================================================
//  REGISTRO DE FALLOS
// ===========================================================================
//  Los reintentos de conexión pasan por varios módulos. Sin deduplicar, una
//  sola caída deja cinco warnings iguales y esconde el primero, que es el ǧtil.
//  Cada clave se registra una vez y se limpia cuando ese subsistema vuelve a
//  funcionar, no cuando otro cualquiera responde.
// ===========================================================================

const vistos = new Set();

/** Escribe el warning solo la primera vez para esa clave. */
export function registrarFallo(clave, mensaje, detalle = "") {
  if (vistos.has(clave)) return false;
  vistos.add(clave);
  console.warn(`[PDI] ${mensaje}`, detalle);
  return true;
}

/** Permite que la clave vuelva a avisar tras recuperarse. */
export function limpiarFallo(clave) {
  vistos.delete(clave);
}

/** Limpieza total, p. ej. al cerrar sesión. */
export function limpiarFallos() {
  vistos.clear();
}
