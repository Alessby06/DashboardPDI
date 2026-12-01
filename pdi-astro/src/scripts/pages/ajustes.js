// ===========================================================================
//  Ajustes - Punto de entrada de ajustes.html
// ===========================================================================
//  Preferencias visuales, tema, modo foco y mantenimiento de la base local.
import "../core/legacy-globals.js";
import { arrancarComun, publicarRefresco } from "../core/Bootstrap.js";
import { AjustesView } from "../views/AjustesView.js";

/** Engancha eventos del DOM e inicializa controles de la vista. */
function enlazar() {
  AjustesView.init();
}

/** Dibuja lo propio de esta pagina. Es idempotente. */
function montar() {
  AjustesView.render();
}

async function iniciar() {
  if (!(await arrancarComun())) return;

  enlazar();
  montar();

  publicarRefresco(montar);

  console.log("[PDI] Ajustes lista (ajustes.html).");
}

document.addEventListener("astro:page-load", () => {
  if (document.body && document.body.getAttribute("data-page") === "ajustes") {
    void iniciar();
  }
});