// ===========================================================================
//  Voluntariados - Punto de entrada de voluntariados.html
// ===========================================================================
//  Padron de voluntariado, fichas individuales y capacitaciones.
//
//  Esta pagina es un documento, no una seccion. Al cargarse este archivo es lo
//  unico que corre: primero comprueba el acceso, despues arma el chrome y solo
//  entonces dibuja lo suyo. El orden no es decorativo, arrancarComun() puede
//  redirigir si el rol no corresponde, y en ese caso lo de abajo no debe
//  ejecutarse.
//
//  Montar y enlazar van separados a proposito. montar() dibuja y puede
//  ejecutarse tantas veces como haga falta; enlazar() engancha escuchadores y
//  se ejecuta una sola vez, porque un listener al documento registrado dos
//  veces hace que cada clic se procese dos veces.
//
//  Cero consultas al DOM en nivel de modulo: todo ocurre dentro de iniciar(),
//  que se invoca con el documento ya listo. Por eso importar este archivo nunca
//  falla por un elemento que todavia no existe.
import "../core/legacy-globals.js";
import { arrancarComun, publicarRefresco } from "../core/Bootstrap.js";
import { VoluntariadosView } from '../views/VoluntariadosView.js';
import { TalleresReposteriaView } from '../views/TalleresReposteriaView.js';

function alternarPanelReposteria(abrir) {
  const panel = document.getElementById("panelTalleresReposteria");
  const btn = document.getElementById("btnToggleTalleresReposteria");
  if (!panel) return;
  const mostrar = typeof abrir === "boolean" ? abrir : panel.hidden;
  panel.hidden = !mostrar;
  if (btn) btn.setAttribute("aria-expanded", mostrar ? "true" : "false");
  if (mostrar) {
    TalleresReposteriaView.render();
    const reduce = typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panel.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    const sede = document.getElementById("repSede");
    if (sede && !sede.value) sede.focus({ preventScroll: true });
  }
}

let enlazado = false;

/** Engancha lo que debe ocurrir una sola vez por carga. */
function enlazar() {
  if (enlazado) return;
  enlazado = true;
  // Su init() engancha un listener al documento, asi que va en el enganche
  // unico y no en montar(): si se llamara en cada repintado, cada guardado
  // acumularia un listener mas.
  VoluntariadosView.init();

  const btnToggle = document.getElementById("btnToggleTalleresReposteria");
  if (btnToggle) {
    btnToggle.addEventListener("click", () => alternarPanelReposteria());
  }

  const btnCerrar = document.getElementById("btnCerrarTalleresReposteria");
  if (btnCerrar) {
    btnCerrar.addEventListener("click", () => alternarPanelReposteria(false));
  }
}

/** Dibuja lo propio de esta pagina. Es idempotente. */
function montar() {
  VoluntariadosView.render();
  TalleresReposteriaView.init();
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab === "reposteria") {
    alternarPanelReposteria(true);
  }
}

async function iniciar() {
  // Acceso y chrome comun. Si devuelve null, PageGuard ya redirigio y no hay
  // nada mas que hacer en este documento.
  if (!(await arrancarComun())) return;

  VoluntariadosView.reiniciarEntrada();
  enlazar();
  montar();

  // Que redibujar cuando algo guarde en esta pagina, por ejemplo al dar de
  // alta a un usuario: antes era refreshAllViews(), que refrescaba las ocho
  // tablas; ahora solo la que esta a la vista.
  publicarRefresco(montar);

  console.log("[PDI] Voluntariados lista (voluntariados.html).");
}



document.addEventListener("astro:page-load", () => {
  if (document.body && document.body.getAttribute("data-page") === "voluntariados") {
    void iniciar();
  }
});