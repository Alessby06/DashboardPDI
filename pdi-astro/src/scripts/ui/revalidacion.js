// ===========================================================================
//  REVALIDACIÓN DE SESIÓN EN EL ARRANQUE OPTIMISTA
// ===========================================================================
//  Mientras el servidor confirma la sesión, el snapshot se puede leer, pero no
//  se ejecutan acciones dentro del contenido. No se usa `inert`: sacaría la
//  página del árbol de accesibilidad. Un guardián en captura bloquea clicks y
//  submits; el desplazamiento, la selección de texto y el lector siguen
//  funcionando.
// ===========================================================================

let enlazado = false;

function contenido() {
  return document.getElementById("pdiViewContent");
}

function dentroDelContenido(nodo) {
  const caja = contenido();
  return Boolean(caja && nodo && caja.contains(nodo));
}

function bloquearClick(evento) {
  if (!window.PDI?.__pdiRevalidando) return;
  const objetivo = evento.target instanceof Element
    ? evento.target.closest('button, a[href], [role="button"], input[type="submit"]')
    : null;
  if (!objetivo || !dentroDelContenido(objetivo)) return;
  evento.preventDefault();
  evento.stopPropagation();
  if (typeof evento.stopImmediatePropagation === "function") {
    evento.stopImmediatePropagation();
  }
}

function bloquearSubmit(evento) {
  if (!window.PDI?.__pdiRevalidando) return;
  if (!dentroDelContenido(evento.target)) return;
  evento.preventDefault();
  evento.stopPropagation();
  if (typeof evento.stopImmediatePropagation === "function") {
    evento.stopImmediatePropagation();
  }
}

function banda() {
  return document.getElementById("pdiRevalidando");
}

function mostrarBanda(texto) {
  const el = banda();
  if (!el) return;
  el.textContent = texto;
  el.hidden = false;
}

export function iniciarRevalidacion() {
  if (!enlazado) {
    enlazado = true;
    document.addEventListener("click", bloquearClick, true);
    document.addEventListener("submit", bloquearSubmit, true);
  }
  window.PDI = window.PDI || {};
  window.PDI.__pdiRevalidando = true;
  mostrarBanda("Revalidando sesión…");
}

export function mensajeRevalidacion(texto) {
  mostrarBanda(texto);
}

export function terminarRevalidacion() {
  window.PDI = window.PDI || {};
  window.PDI.__pdiRevalidando = false;
  const el = banda();
  if (el) el.hidden = true;
}
