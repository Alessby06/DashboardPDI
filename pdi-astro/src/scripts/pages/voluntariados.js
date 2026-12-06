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
import { SesionModel } from '../models/SesionModel.js';

let enlazado = false;

/** Engancha lo que debe ocurrir una sola vez por carga. */
function enlazar() {
  if (enlazado) return;
  enlazado = true;
  // Su init() engancha un listener al documento, asi que va en el enganche
  // unico y no en montar(): si se llamara en cada repintado, cada guardado
  // acumularia un listener mas.
  VoluntariadosView.init();
}

/** Dibuja lo propio de esta pagina. Es idempotente. */
function montar() {
  VoluntariadosView.render();
}

/** Las sesiones A6 no viven en el snapshot clínico: se piden aparte. */
async function cargarSesiones() {
  try {
    await SesionModel.cargar();
  } catch (err) {
    console.warn('[PDI] No se pudieron cargar las sesiones A6:', err?.message || err);
  }
}

async function iniciar() {
  // Acceso y chrome comun. Si devuelve null, PageGuard ya redirigio y no hay
  // nada mas que hacer en este documento.
  if (!(await arrancarComun())) return;

  // En el arranque optimista la sesión se confirma en segundo plano y puede no
  // llegar nunca si la red cae. Con la copia de sesión ya aplicada, la tabla
  // se pinta de inmediato; las sesiones A6 sí esperan a esa confirmación.
  const confirmacion = window.PDI?.esperarSesion?.() || Promise.resolve();

  VoluntariadosView.reiniciarEntrada();
  enlazar();

  if (window.PDI?.__pdiSnapshotListo) {
    montar();
    confirmacion
      .then(async () => {
        await cargarSesiones();
        montar();
      })
      .catch(() => {});
    return;
  }

  await confirmacion;
  await cargarSesiones();
  montar();

  // Que redibujar cuando algo guarde en esta pagina, por ejemplo al dar de
  // alta a un usuario: antes era refreshAllViews(), que refrescaba las ocho
  // tablas; ahora solo la que esta a la vista.
  publicarRefresco(montar);

  // Las sesiones no viven en el snapshot clínico. Con LIVE, un cambio externo
  // dispara re-hidratación; aquí re-cargamos SesionModel y repintamos.
  document.addEventListener("pdi:datos-actualizados", (e) => {
    const tablas = e?.detail?.tablas;
    if (Array.isArray(tablas) && !tablas.includes("sesion") && !tablas.includes("sesion_asistencia")) return;
    void SesionModel.cargar().then(() => montar());
  });

  console.log("[PDI] Voluntariados lista (voluntariados.html).");
}

document.addEventListener("astro:page-load", () => {
  if (document.body && document.body.getAttribute("data-page") === "voluntariados") {
    void iniciar();
  }
});
