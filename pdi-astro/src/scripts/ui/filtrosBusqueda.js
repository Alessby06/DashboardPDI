// ===========================================================================
//  CHIP DE BÚSQUEDA: INPUT Y FILTRO EN EL MISMO SITIO
// ===========================================================================
//  Autorizaciones y Mis solicitudes tenían un chip "Búsqueda: ..." que quitaba
//  el filtro pero dejaba el texto en el input. Este puente, en captura, limpia
//  el buscador y dispara `input` para que la vista vuelva a filtrar sin el
//  término. Es independiente del render: los chips se recrean constantemente.
// ===========================================================================

if (typeof document !== "undefined") {
  document.addEventListener("click", (evento) => {
    const chip = evento.target instanceof Element
      ? evento.target.closest('[data-auth-clear-chip="q"], [data-mis-clear-chip="q"]')
      : null;
    if (!chip) return;

    const input = document.getElementById(
      chip.hasAttribute("data-auth-clear-chip") ? "authBuscar" : "misBuscar",
    );
    if (!input) return;

    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, true);
}
