// ===========================================================================
//  LITERALES SEGUROS PARA SURREALQL
// ===========================================================================
//  Todo valor que llega de fuera se interpola con `lit`. Un `JSON.stringify`
//  suelto deja pasar comillas sin escapar y convierte un campo en una
//  sentencia. `litLista` hace lo mismo con una lista de cadenas.
//
//  No depende de nada: lo usan la API de cuentas, la de auditoría y sus tests.
// ===========================================================================

/** Literal seguro para interpolar valores controlados en SurrealQL. */
export function lit(valor) {
  if (valor === null || valor === undefined || valor === '') return 'NONE';
  if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor) : 'NONE';
  if (typeof valor === 'boolean') return valor ? 'true' : 'false';
  return JSON.stringify(String(valor));
}

/** Literal seguro para una lista de cadenas. */
export function litLista(valores) {
  if (!Array.isArray(valores) || !valores.length) return '[]';
  return '[' + valores.map((v) => lit(v)).join(', ') + ']';
}
