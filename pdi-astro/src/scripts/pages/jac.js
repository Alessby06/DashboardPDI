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
  const parent = document.querySelector('[data-parent-section]');
  const rol = localStorage.getItem('pdi_active_role') || '';
  if (parent) parent.hidden = !['coord', 'facilitadora', 'admin'].includes(rol);
  document.querySelector('#sidebarNav .nav-btn[data-page="salud"]')?.classList.add('active');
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
