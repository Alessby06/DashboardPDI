// ===========================================================================
//  Encuentros JAC — página propia del Servicio Alimentario
// ===========================================================================
import "../core/legacy-globals.js";
import { arrancarComun, publicarRefresco } from "../core/Bootstrap.js";
import { EncuentrosJacView } from "../views/EncuentrosJacView.js";

let enlazado = false;

function enlazar() {
  if (enlazado) return;
  enlazado = true;
}

function montar() {
  void EncuentrosJacView.init("");
}

async function iniciar() {
  if (!(await arrancarComun())) return;
  enlazar();
  montar();
  publicarRefresco(montar);
  console.log("[PDI] Encuentros JAC listos (jac.astro).");
}

document.addEventListener("astro:page-load", () => {
  if (document.body && document.body.getAttribute("data-page") === "jac") {
    void iniciar();
  }
});
