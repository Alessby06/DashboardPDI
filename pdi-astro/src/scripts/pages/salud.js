// ===========================================================================
//  Salud y Nutricion (CRED) - Punto de entrada de salud.html
// ===========================================================================
//  Tamizaje de anemia, curvas de crecimiento y estado nutricional.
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
import { BeneficiarioModel } from '../models/BeneficiarioModel.js';
import { SaludCredView } from '../views/SaludCredView.js';
import { AccionesNutricionalesView } from '../views/AccionesNutricionalesView.js';
import { TalleresReposteriaView } from '../views/TalleresReposteriaView.js';
// El boton de exportar CRED abre el modal de confirmacion, y su handler
// resuelve la descarga por window.PDI.AppController.
import { AppController } from '../controllers/AppController.js';

let enlazado = false;

/** Engancha lo que debe ocurrir una sola vez por carga. */
function enlazar() {
  if (enlazado) return;
  enlazado = true;

  // Las pestañas ocultas se montan al abrirlas. Si Repostería está visible
  // cuando llegan datos, se refresca; si no, su init se encarga al abrirla.
  document.addEventListener("pdi:datos-actualizados", () => {
    if (document.getElementById("tabBtnSaludReposteria")?.getAttribute("aria-selected") === "true") {
      TalleresReposteriaView.init();
    }
  });
}

/** Dibuja lo propio de esta pagina. Es idempotente. */
function montar() {
  SaludCredView.renderTable(BeneficiarioModel.getAll());
  AccionesNutricionalesView.init();
  if (document.getElementById("tabBtnSaludReposteria")?.getAttribute("aria-selected") === "true") {
    TalleresReposteriaView.init();
  }
}

async function iniciar() {
  // Acceso y chrome comun. Si devuelve null, PageGuard ya redirigio y no hay
  // nada mas que hacer en este documento.
  if (!(await arrancarComun())) return;

  SaludCredView.reiniciarEntrada?.();

  enlazar();
  montar();

  // Que redibujar cuando algo guarde en esta pagina, por ejemplo al dar de
  // alta a un usuario: antes era refreshAllViews(), que refrescaba las ocho
  // tablas; ahora solo la que esta a la vista.
  publicarRefresco(montar);

  console.log("[PDI] Salud y Nutricion (CRED) lista (salud.html).");
}

document.addEventListener("astro:page-load", () => {
  if (document.body && document.body.getAttribute("data-page") === "salud") {
    void iniciar();
  }
});
