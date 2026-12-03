// ===========================================================================
//  Talleres BTF — página propia dentro del Área Social Pastoral
// ===========================================================================
import "../core/legacy-globals.js";
import { arrancarComun, publicarRefresco } from "../core/Bootstrap.js";
import { fetchCasosSociales } from "../core/db.js";
import { CasoSocialModel } from "../models/CasoSocialModel.js";
import { TalleresBtfView } from "../views/TalleresBtfView.js";

let enlazado = false;

function enlazar() {
  if (enlazado) return;
  enlazado = true;
}

function montar() {
  void TalleresBtfView.init();
}

async function iniciar() {
  if (!(await arrancarComun())) return;
  const parent = document.querySelector('[data-parent-section]');
  const rol = localStorage.getItem('pdi_active_role') || '';
  if (parent) parent.hidden = !['coord', 'social', 'admin'].includes(rol);
  document.querySelector('#sidebarNav .nav-btn[data-page="social"]')?.classList.add('active');
  enlazar();
  if (!CasoSocialModel.getAll().length) {
    try {
      CasoSocialModel.aplicarDatos(await fetchCasosSociales());
    } catch (err) {
      console.warn("[PDI] No se pudieron cargar los casos para BTF:", err?.message || err);
    }
  }
  montar();
  publicarRefresco(montar);
  console.log("[PDI] Talleres BTF listos (btf.astro).");
}

document.addEventListener("astro:page-load", () => {
  if (document.body && document.body.getAttribute("data-page") === "btf") {
    void iniciar();
  }
});
