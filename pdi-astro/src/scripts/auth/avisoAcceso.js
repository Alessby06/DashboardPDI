// Aviso de acceso denegado que sobrevive a la redirección de PageGuard.
// La denegación navega a otra página, así que el motivo no puede vivir en el
// toast del documento que se abandona: se guarda en sessionStorage y el
// destino lo consume una sola vez.

const CLAVE = 'pdi_acceso_denegado';

/** Guarda el motivo para que la página destino lo muestre. No lanza. */
export function guardarAvisoAcceso(mensaje) {
  if (!mensaje) return;
  try {
    globalThis.sessionStorage?.setItem(CLAVE, String(mensaje));
  } catch (e) {
    // Sin almacenamiento el motivo se pierde, pero la navegación no se bloquea.
  }
}

/** Devuelve el aviso pendiente y lo borra; null si no hay. */
export function consumirAvisoAcceso() {
  try {
    const valor = globalThis.sessionStorage?.getItem(CLAVE);
    if (!valor) return null;
    globalThis.sessionStorage.removeItem(CLAVE);
    return valor;
  } catch (e) {
    return null;
  }
}
