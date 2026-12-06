// ===========================================================================
//  BOOTSTRAP - Arranque comun a todas las paginas
// ===========================================================================
//  La SPA tenia un unico arranque (AppController.init) que hacia nueve cosas en
//  un orden fijo, porque las nueve vistas vivian en el mismo documento. En la
//  MPA cada pagina arranca lo suyo; lo unico que comparten es el chrome.
//
//  Este modulo hace esa parte comun y nada mas. El orden importa:
//
//    1. PageGuard    - decide si esta pagina puede siquiera mostrarse. Si deniega,
//                      redirige y el resto no debe ejecutarse.
//    2. VistaConexion- la app depende por completo de SurrealDB Cloud: el velo
//                      tapa la pantall mientras conecta y BLOQUEA si falla.
//    3. Modelos      - datos en memoria (vacias hasta que la nube hidrata).
//    4. Chrome       - tema, menu lateral, selector de rol, pestanas de modales.
//    5. Vista        - lo registra cada js/pages/<slug>.js, fuera de aqui.
//
//  Que NO se hace aqui, a diferencia de la SPA: no se redibuja ninguna tabla y
//  no se inicializa ninguna calculadora. Eso es responsabilidad de la pagina, y
//  es justo lo que evita que padron.html cargue el kanban social o que
//  salud.html cargue la tabla de auditoria.
import { PageGuard } from "../auth/PageGuard.js";
import { consumirAvisoAcceso } from "../auth/avisoAcceso.js";
import {
  sincronizarSesion, CLAVE_ROL, leerPruebaSesion, limpiarSesionLocal,
} from "../auth/usuarios.js";
import { iniciarRevalidacion, terminarRevalidacion, mensajeRevalidacion } from "../ui/revalidacion.js";
import { registrarFallo, limpiarFallo } from "./registroFallos.js";
import { Navigation } from "./Navigation.js";
import { RoleController } from "../controllers/RoleController.js";
import { BeneficiarioModel } from "../models/BeneficiarioModel.js";
import { CasoSocialModel } from "../models/CasoSocialModel.js";
import { SedeModel } from "../models/SedeModel.js";
import { VoluntarioModel } from "../models/VoluntarioModel.js";
import { ColaboradorModel } from "../models/ColaboradorModel.js";
import { AuditModel } from "../models/AuditModel.js";
import { Theme } from "./Theme.js";
import { ToastView } from "../views/ToastView.js";
import {
  iniciarCapaDatos, refrescarDesdeNube, hidratarDesdeSurreal, aplicarSnapshotInicial,
  fetchBitacora, LIMITE_BITACORA, reintentarBitacorasPendientes, prepararSelloAuditoria,
} from "./db.js";
import { guardarCache, leerCache, TTL } from "./snapshot.js";
import { iniciarEstadoCarga } from "./LoadingState.js";
import "../ui/exportar.js";

/**
 * Deja la bitácora lista antes de que se abra Historial de Cambios.
 *
 * Esa vista no puede pintar nada hasta que responde su API (~0,8-1,1 s en
 * frío). Pedirla en tiempo muerto, solo para coordinación y administración,
 * hace que la primera visita pinte de inmediato y que la revalidación sea
 * invisible. No se adelanta en la propia página: allí la pide su script.
 */
let bitacoraPrecargada = false;

function precargarBitacora(slug) {
  if (bitacoraPrecargada || slug === "auditoria") return;
  let rol = "";
  try { rol = localStorage.getItem(CLAVE_ROL) || ""; } catch (e) { /* sin almacenamiento */ }
  if (!["coord", "admin"].includes(rol)) return;
  const conexion = navigator.connection;
  if (conexion?.saveData || /^(slow-2g|2g)$/.test(String(conexion?.effectiveType || ""))) return;
  bitacoraPrecargada = true;

  const lanzar = async () => {
    const cache = leerCache("bitacora", { ttlMs: TTL.bitacora });
    const enCache = Array.isArray(cache) ? cache : cache?.logs;
    if (Array.isArray(enCache) && enCache.length) {
      if (!AuditModel.getAll().length) AuditModel.aplicarDatos(enCache);
      return;
    }
    const respuesta = await fetchBitacora({ tam: LIMITE_BITACORA });
    if (!respuesta.logs.length) return;
    if (!AuditModel.getAll().length) AuditModel.aplicarDatos(respuesta.logs);
    guardarCache("bitacora", {
      logs: respuesta.logs,
      total: respuesta.total,
      pagina: respuesta.pagina,
      tam: respuesta.tam,
      facets: respuesta.facets,
    }, { ttlMs: TTL.bitacora, maxBytes: 2_000_000 });
  };

  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(() => { void lanzar(); }, { timeout: 3000 });
  } else {
    setTimeout(() => { void lanzar(); }, 1500);
  }
}

/**
 * Arranca el chrome. Devuelve el slug de la pagina si el acceso fue concedido,
 * o null si PageGuard denego y ya redirigio.
 *
 * Los modelos se inicializan siempre y todos: son cuatro llamadas sobre arrays
 * en memoria, sin lectura del DOM, y su coste es despreciable. Cargarlos de
 * forma selectiva por pagina solo produciria fallos del tipo "el filtro de sedes
 * se encuentra con la lista vacia" en cuanto alguien reordenara las llamadas.
 */
/**
 * Permite que la sección entrante llegue pintada al intercambio de página.
 *
 * Astro cambia de documento dentro de una View Transition, y lo que se anima
 * durante el cambio es una instantánea del documento nuevo. Sin esto la
 * instantánea solo puede llevar el marcado del servidor —el renglón de
 * "Cargando usuarios…"— aunque los datos ya estén en memoria. Cada vista se
 * registra por ruta y recibe `newDocument` durante `astro:before-swap`.
 *
 * La vista se importa en tiempo muerto: el padrón no tiene que pesar en la
 * primera pintura del dashboard, pero su chunk ya se descarga en segundo plano.
 */
function prepararPreSwap() {
  window.PDI = window.PDI || {};
  if (window.PDI.preSwap) return;

  const ganchos = new Map();
  window.PDI.preSwap = (doc, destino) => {
    try {
      const url = new URL(destino, location.href);
      const ruta = url.pathname.replace(/\/+$/, "") || "/";
      ganchos.get(ruta)?.(doc, url);
    } catch {
      // Un gancho roto no puede impedir el cambio de página.
    }
  };

  import("../views/BeneficiariosView.js")
    .then(({ BeneficiariosView }) => {
      ganchos.set("/padron", (doc, url) => BeneficiariosView.preSwap(doc, url));
    })
    .catch(() => {});

  import("../views/CuentasView.js")
    .then(({ CuentasView }) => {
      ganchos.set("/cuentas", (doc, url) => CuentasView.preSwap?.(doc, url));
    })
    .catch(() => {});

  import("../views/PerfilView.js")
    .then(({ PerfilView }) => {
      ganchos.set("/perfil", (doc, url) => PerfilView.preSwap?.(doc, url));
    })
    .catch(() => {});

  import("../views/VoluntariadosView.js")
    .then(({ VoluntariadosView }) => {
      ganchos.set("/voluntariados", (doc, url) => VoluntariadosView.preSwap?.(doc, url));
    })
    .catch(() => {});
}

/** Modelos en memoria; no leen el DOM ni la red. */
function iniciarModelos() {
  BeneficiarioModel.init();
  CasoSocialModel.init();
  SedeModel.init();
  VoluntarioModel.init();
  ColaboradorModel.init();
  if (typeof AuditModel.getAll !== "function") {
    console.error("[Bootstrap] AuditModel no responde; la vista de auditoria quedara vacia.");
  }
}

/**
 * Muestra el motivo de una denegación de acceso anterior. PageGuard redirige
 * con location.replace, así que el toast del documento denegado se perdía;
 * el aviso viaja por sessionStorage y se consume una sola vez aquí.
 */
function avisarAccesoPendiente() {
  const aviso = consumirAvisoAcceso();
  if (aviso) ToastView.show(aviso, undefined, "warning");
}

/** Tema, menú y permisos de presentación del rol. */
function aplicarChromeComun() {
  Theme.cargar();
  Navigation.bindSidebar();
  Navigation.bindResize();
  Navigation.bindModalTabs();
  Navigation.cerrarAlNavegar();
  RoleController.applyRolePermissions(PageGuard.rolActual, null, false);
}

/** Servicios que solo pueden arrancar con la sesión confirmada. */
function iniciarServiciosDeSesion(slug, cuenta, opciones = {}) {
  reintentarBitacorasPendientes().catch(() => {});
  prepararSelloAuditoria().catch(() => {});
  // Auditoría no necesita hidratar padrón, salud ni casos: su vista consulta
  // su propia API. El resto de páginas conserva el arranque completo.
  if (opciones.datos !== false) {
    iniciarCapaDatos();
    precargarBitacora(slug);
  }
  prepararPreSwap();
  window.PDI = window.PDI || {};
  window.PDI.sesionConfirmada = Promise.resolve(cuenta);
  window.PDI.esperarSesion = () => Promise.resolve(cuenta);
}

function mismasSedes(a, b) {
  const normalizar = (lista) => (Array.isArray(lista) ? [...lista] : []).map(String).sort().join("|");
  return normalizar(a) === normalizar(b);
}

/**
 * Camino rápido: snapshot local + prueba reciente. Devuelve `{ slug }` si ya
 * montó la página, o null si debe seguirse el arranque normal.
 */
function arranqueOptimista(opciones = {}) {
  if (location.pathname === "/login") return null;
  const prueba = leerPruebaSesion();
  if (!prueba) return null;

  if (opciones.datos !== false) {
    iniciarModelos();
    if (!aplicarSnapshotInicial()) return null;
  }

  PageGuard.guardarRol(prueba.rol);
  const slug = PageGuard.init();
  if (!slug) return { slug: null, redirigido: true };
  avisarAccesoPendiente();

  aplicarChromeComun();
  iniciarRevalidacion();
  if (opciones.datos !== false) iniciarEstadoCarga();

  const promesa = confirmarSesionOptimista(prueba, slug, opciones);
  window.PDI = window.PDI || {};
  window.PDI.sesionConfirmada = promesa;
  window.PDI.esperarSesion = () => promesa;
  return { slug };
}

/**
 * Revalida en segundo plano sin retirar el snapshot. Si el servidor confirma
 * la misma cuenta, arranca la capa de datos y habilita acciones; si la sesión
 * ya no vale, limpia y redirige; si el rol o las sedes cambiaron, recarga para
 * no enseñar filas fuera del alcance nuevo.
 */
async function confirmarSesionOptimista(prueba, slug, opciones = {}) {
  let espera = 5000;
  let avisado = false;

  for (;;) {
    try {
      const cuenta = await sincronizarSesion();
      if (!cuenta) {
        limpiarSesionLocal();
        window.location.replace("/login");
        return null;
      }
      const mismoUsuario = String(cuenta.usuario || "").toLowerCase().trim() === prueba.usuario;
      if (!mismoUsuario) {
        limpiarSesionLocal();
        window.location.replace("/login");
        return null;
      }
      if (cuenta.rol !== prueba.rol || !mismasSedes(cuenta.sedes, prueba.sedes)) {
        limpiarSesionLocal();
        window.location.reload();
        return null;
      }
      // Si la persona navegó con ClientRouter mientras se revalidaba, esta
      // promesa pertenece a la página anterior: no debe arrancar su capa de
      // datos ni retirar el aviso de la página nueva.
      if (PageGuard.slugActual !== slug) return null;

      limpiarFallo("sesion");
      PageGuard.guardarRol(cuenta.rol);
      RoleController.applyRolePermissions(cuenta.rol, null, false);
      terminarRevalidacion();
      iniciarServiciosDeSesion(slug, cuenta, opciones);
      return cuenta;
    } catch (err) {
      if (!avisado) {
        avisado = true;
        registrarFallo("sesion", "No se pudo revalidar la sesión; se reintenta con la copia local.", err?.message || err);
        try {
          ToastView.show("Sesión sin confirmar", "Seguimos intentando con la copia local del dispositivo.", "warning");
        } catch (e) {}
        mensajeRevalidacion("Sin conexión; reintentando…");
      }
      await new Promise((resolver) => setTimeout(resolver, espera));
      espera = Math.min(espera * 2, 30000);
    }
  }
}

export async function arrancarComun(opciones = {}) {
  const rapido = arranqueOptimista(opciones);
  if (rapido) return rapido.slug;

  // 0. Sesión — la cookie HttpOnly la verifica el servidor. El rol que decide
  //    el acceso es el que devuelve esa verificación, no lo que haya escrito
  //    en localStorage: escribir `pdi_sesion_activa` a mano ya no abre nada.
  let cuenta = null;
  try {
    cuenta = await sincronizarSesion();
  } catch (err) {
    // No se pudo confirmar la sesión. No se cierra la cookie, pero tampoco se
    // pinta la aplicación con un rol que solo vive en localStorage: se vuelve
    // al login. Con la red caída el formulario tampoco podrá entrar, y eso es
    // preferible a mostrar el área de administración sin verificación.
    console.error("[Bootstrap] no se pudo verificar la sesión:", err?.message || err);
    window.location.replace("/login");
    return null;
  }
  if (!cuenta) {
    window.location.replace("/login");
    return null;
  }

  // Deja el rol confirmado como único valor válido para el guardián. En cada
  // navegación se vuelve a escribir desde la cuenta confirmada, así que editar
  // `pdi_active_role` a mano no sobrevive al siguiente cambio de página.
  PageGuard.guardarRol(cuenta.rol);

  const slug = PageGuard.init();
  if (!slug) return null;
  avisarAccesoPendiente();

  // Modelos. AuditModel no tiene init(): su lista vive en la nube.
  if (opciones.datos !== false) {
    iniciarModelos();

    // Copia de la última hidratación en esta pestaña: permite retirar el
    // esqueleto sin esperar a la nube. Si no hay copia válida, no hace nada.
    aplicarSnapshotInicial();
  }

  aplicarChromeComun();

  // Encender la capa de datos (conexion, hidratacion, LIVE y reintentos).
  // No es await: el controlador de carga retira el esqueleto cuando la capa
  // avisa que la primera hidratacion termino.
  if (opciones.datos !== false) iniciarEstadoCarga();
  iniciarServiciosDeSesion(slug, cuenta, opciones);

  return slug;
}

/**
 * Ya no se "restauran datos locales": la unica fuente es la nube. El boton de
 * Ajustes re-descarga todos los datasets desde SurrealDB (cache fresca).
 */
export function restaurarDatosLocales() {
  return refrescarDesdeNube();
}

/** Publica el redibujado de la pagina, para los puentes heredados. */
export function publicarRefresco(fn) {
  window.PDI = window.PDI || {};
  window.PDI.refrescarVistaActual = fn;
}

if (typeof window !== "undefined") {
  // Chromium aborta una View Transition si la pestaña pasa a segundo plano
  // mientras se prepara. Es un aborto benigno del navegador, no un fallo de la
  // aplicación: se evita que ensucie la consola cuando Astro intenta navegar
  // desde una pestaña oculta.
  if (!window.__pdiTransitionAbortGuard) {
    window.__pdiTransitionAbortGuard = true;
    window.addEventListener("unhandledrejection", (evento) => {
      const mensaje = String(evento.reason?.message || evento.reason || "");
      if (/Transition was aborted because of invalid state/i.test(mensaje)
        && /Document hidden/i.test(mensaje)) {
        evento.preventDefault();
      }
    });
  }

  window.PDI = window.PDI || {};
  window.PDI.Bootstrap = { arrancarComun, publicarRefresco, restaurarDatosLocales, hidratarDesdeSurreal };
  window.PDI.restaurarDatosLocales = restaurarDatosLocales;
  window.PDI.ToastView = ToastView;
  window.PDI.Navigation = Navigation;
  window.PDI.RoleController = RoleController;
  window.PDI.AuditModel = AuditModel;
}
