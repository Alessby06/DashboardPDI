// ===========================================================================
//  USUARIOS Y GESTIÓN DE SESIÓN
// ===========================================================================
//  La autenticación real vive en el servidor (/api/cuenta/login). Aquí solo
//  se guardan las marcas de sesión para la interfaz: rol, nombre, foto y
//  caducidad. La cookie HttpOnly es la que valida el servidor; el
//  localStorage no puede leerla ni modificarla.
//
//  IMPORTANTE: el rol que decide el acceso (PageGuard) ya NO se toma de
//  localStorage. Se toma de la respuesta de /api/cuenta/sesion, que verifica
//  la cookie firmada. Las marcas locales son un espejo para pintar; escribirlas
//  a mano solo cambia lo que se ve, no lo que se permite.
// ===========================================================================
import { limpiarSnapshot } from '../core/snapshot.js';

export const CLAVE_SESION = "pdi_sesion_activa";
export const CLAVE_ROL = "pdi_active_role";
export const CLAVE_USUARIO_NOMBRE = "pdi_usuario_nombre";
export const CLAVE_USUARIO_LOGIN = "pdi_usuario_login";
export const CLAVE_USUARIO_FOTO = "pdi_usuario_foto";
export const CLAVE_USUARIO_ID = "pdi_usuario_id";
export const CLAVE_SESSION_EXP = "pdi_session_exp";
// Sedes asignadas a la cuenta: alcance de lectura de las vistas clínicas.
export const CLAVE_SEDES = "pdi_usuario_sedes";
// Roles que el servidor reconoce (api/_cuentaBase.mjs, ROLES_VALIDOS). Un rol
// fuera de esta lista se trata como sesión inválida: no se otorga acceso.
const ROLES_CONOCIDOS = ["coord", "facilitadora", "promotora", "social", "admin"];
// Las notificaciones de recuperación viven en esta pestaña.
const CLAVE_REC = "pdi_rec_pendientes";

/**
 * Cuenta confirmada por el servidor en ESTE contexto JavaScript. Es la única
 * fuente de verdad para el rol durante la navegación: sobrevive a los cambios
 * de página del ClientRouter (los módulos no se recargan) y se pierde en una
 * recarga completa, que vuelve a preguntar. No se cachea en sessionStorage
 * porque ese almacén lo escribe el propio cliente y no prueba nada.
 */
let cuentaConfirmada = null;

/**
 * Cambia cada vez que se limpian las marcas. Una respuesta que llegue tarde
 * (el usuario cerró sesión mientras se verificaba) se descarta.
 */
let generacion = 0;

function leerContadorRecuperacion() {
  try {
    return Number(sessionStorage.getItem(CLAVE_REC)) || 0;
  } catch {
    return 0;
  }
}

/** Enciende el punto de solicitudes pendientes junto a «Cuentas y acceso». */
function pintarPuntoRecuperacion(total) {
  // Este módulo también se importa desde las pruebas (sin DOM).
  if (typeof document === "undefined") return;
  const n = Number(total) || 0;
  document.querySelectorAll("[data-rec-dot]").forEach((el) => {
    el.hidden = n <= 0;
  });
}

/** Guarda la lista de sedes de la cuenta, normalizada a cadenas. */
function guardarSedes(sedes) {
  const lista = Array.isArray(sedes) ? sedes.filter((s) => typeof s === "string" && s) : [];
  localStorage.setItem(CLAVE_SEDES, JSON.stringify(lista));
}

// Expiración por inactividad: 8 horas (en ms), igual que la cookie.
const DURACION_SESION_MS = 8 * 60 * 60 * 1000;

/**
 * Copia en localStorage lo que el servidor acaba de confirmar. Es solo el
 * espejo que usan las vistas para pintar; no concede nada por sí mismo.
 */
function aplicarCuenta(cuenta, exp) {
  const loginPrevio = (() => {
    try { return (localStorage.getItem(CLAVE_USUARIO_LOGIN) || "").toLowerCase().trim(); } catch { return ""; }
  })();
  const loginNuevo = String(cuenta.usuario || "").toLowerCase().trim();
  // Solo borra la copia clínica si cambia de usuario. Si es el mismo usuario,
  // conserva la copia para que la entrada al dashboard sea inmediata (0 ms).
  if (loginPrevio && loginNuevo && loginPrevio !== loginNuevo) {
    limpiarSnapshot();
  }
  localStorage.setItem(CLAVE_SESION, "1");
  localStorage.setItem(CLAVE_ROL, cuenta.rol);
  localStorage.setItem(CLAVE_USUARIO_NOMBRE, cuenta.nombre || "");
  localStorage.setItem(CLAVE_USUARIO_LOGIN, cuenta.usuario || "");
  // El id de cuenta es la identidad estable para filtrar datos propios.
  // El nombre visible no sirve: dos cuentas pueden llamarse igual.
  const cuentaId = String(cuenta.id || "").trim();
  if (cuentaId) localStorage.setItem(CLAVE_USUARIO_ID, cuentaId);
  else localStorage.removeItem(CLAVE_USUARIO_ID);
  if (exp) localStorage.setItem(CLAVE_SESSION_EXP, String(exp));
  guardarSedes(cuenta.sedes);
  if (cuenta.foto) localStorage.setItem(CLAVE_USUARIO_FOTO, cuenta.foto);
  else localStorage.removeItem(CLAVE_USUARIO_FOTO);
  guardarPruebaSesion(cuenta);
}

// Prueba local de que el servidor confirmó esta cuenta hace poco. No concede
// permisos: solo permite enseñar el snapshot del dispositivo mientras la
// revalidación de fondo termina. Las navegaciones internas no la renuevan.
const CLAVE_PRUEBA = "pdi_sesion_reciente_v1";
const PRUEBA_TTL_MS = 10 * 60 * 1000;

function guardarPruebaSesion(cuenta) {
  try {
    localStorage.setItem(CLAVE_PRUEBA, JSON.stringify({
      usuario: String(cuenta.usuario || "").toLowerCase().trim(),
      rol: cuenta.rol,
      sedes: Array.isArray(cuenta.sedes) ? cuenta.sedes.filter((s) => typeof s === "string" && s) : [],
      verificadoEn: Date.now(),
    }));
  } catch (e) {
    // Sin almacenamiento no hay arranque optimista; el camino normal sigue.
  }
}

/** Prueba fresca para este login, o null. */
export function leerPruebaSesion() {
  try {
    const bruto = localStorage.getItem(CLAVE_PRUEBA);
    if (!bruto) return null;
    const prueba = JSON.parse(bruto);
    if (!prueba || !ROLES_CONOCIDOS.includes(prueba.rol)) return null;
    if (!Number.isFinite(prueba.verificadoEn)) return null;
    if (Date.now() - prueba.verificadoEn > PRUEBA_TTL_MS) return null;
    const login = (localStorage.getItem(CLAVE_USUARIO_LOGIN) || "").toLowerCase().trim();
    if (!login || prueba.usuario !== login) return null;
    return prueba;
  } catch (e) {
    return null;
  }
}

function limpiarPruebaSesion() {
  try {
    localStorage.removeItem(CLAVE_PRUEBA);
  } catch (e) {}
}

/** Limpieza compartida por logout, 401 de sesión y 401 del token. */
export function limpiarSesionLocal() {
  limpiarMarcas();
  try {
    limpiarSnapshot();
  } catch (e) {}
}

/** Limpia las marcas locales. No habla con el servidor. */
function limpiarMarcas() {
  // Invalida cualquier verificación en vuelo: si el usuario cierra sesión
  // mientras se confirma, la respuesta que llegue después no debe reabrirla.
  generacion += 1;
  peticionEnCurso = null;
  cuentaConfirmada = null;
  try {
    localStorage.removeItem(CLAVE_SESION);
    localStorage.removeItem(CLAVE_ROL);
    localStorage.removeItem(CLAVE_USUARIO_NOMBRE);
    localStorage.removeItem(CLAVE_USUARIO_LOGIN);
    localStorage.removeItem(CLAVE_USUARIO_FOTO);
    localStorage.removeItem(CLAVE_USUARIO_ID);
    localStorage.removeItem(CLAVE_SESSION_EXP);
    localStorage.removeItem(CLAVE_SEDES);
    // El sello de la outbox está ligado a la identidad: no debe sobrevivir al
    // cierre de sesión ni reutilizarse con otra cuenta.
    localStorage.removeItem("pdi_auditoria_sello");
    limpiarPruebaSesion();
    sessionStorage.clear();
  } catch (e) {
    console.warn("[Auth] Error al limpiar la sesión:", e);
  }
}

/**
 * Cuenta confirmada por el servidor en esta carga del documento, o null.
 * Es lo que debe consultar cualquier decisión de acceso.
 */
export function sesionConfirmada() {
  return cuentaConfirmada;
}

/**
 * Autentica contra el servidor. Devuelve la misma forma que antes para que
 * el formulario de acceso no cambie.
 * @param {string} usuario
 * @param {string} clave
 * @returns {Promise<{ ok: boolean, error?: string, rol?: string, nombre?: string }>}
 */
export async function autenticar(usuario, clave, codigo = "") {
  try {
    const res = await fetch("/api/cuenta/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ usuario, clave, codigo }),
    });
    const datos = await res.json().catch(() => ({}));
    if (!res.ok || !datos.ok) {
      return {
        ok: false,
        error: datos.error || "Usuario o contraseña incorrectos.",
        requiereTotp: Boolean(datos.requiereTotp),
      };
    }

    const expiracion = Number(datos.exp) || (Date.now() + DURACION_SESION_MS);
    // Un rol que el servidor no reconoce no concede sesión: se trata como
    // credenciales inválidas en vez de caer a un rol por defecto.
    if (!ROLES_CONOCIDOS.includes(datos.rol)) {
      return { ok: false, error: "La cuenta no tiene un rol válido. Avisa a administración." };
    }
    const cuenta = {
      id: datos.id,
      usuario: datos.usuario,
      nombre: datos.nombre,
      rol: datos.rol,
      foto: datos.foto,
      sedes: Array.isArray(datos.sedes) ? datos.sedes : [],
    };
    aplicarCuenta(cuenta, expiracion);
    cuentaConfirmada = cuenta;

    return { ok: true, rol: datos.rol, nombre: datos.nombre, debeCambiarClave: Boolean(datos.debeCambiarClave) };
  } catch (err) {
    return { ok: false, error: "No se pudo conectar. Verifica tu conexión e intenta de nuevo." };
  }
}

/**
 * Cierra la sesión: borra las marcas locales y espera a que el servidor
 * retire la cookie HttpOnly (con un límite de 2 s para no colgar la salida)
 * antes de navegar a /login, evitando que /login reingrese al dashboard.
 */
export async function cerrarSesion() {
  limpiarSesionLocal();
  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 2000) : null;
    await fetch("/api/cuenta/logout", {
      method: "POST",
      credentials: "same-origin",
      keepalive: true,
      signal: ctrl?.signal,
    }).catch(() => {});
    if (timer) clearTimeout(timer);
  } catch (e) {}
}

/** Petición en curso, para que dos arranques simultáneos no dupliquen la ida. */
let peticionEnCurso = null;

/**
 * Consulta /api/cuenta/sesion y aplica el resultado. Es el único lugar donde
 * se acepta un rol como válido.
 */
async function consultarSesion() {
  const marca = generacion;
  // El <head> pudo adelantar la petición mientras se descargaban los módulos.
  // Se consume una sola vez; si no existe, se pide aquí como siempre.
  const prefetch = (typeof window !== "undefined" && window.__pdiSesionPrefetch) || null;
  if (prefetch) window.__pdiSesionPrefetch = null;

  let res;
  if (prefetch) {
    res = await prefetch;
  } else {
    // Una conexión a medias no puede dejar la página esperando para siempre.
    const control = new AbortController();
    const limite = setTimeout(() => control.abort(), 8000);
    try {
      res = await fetch("/api/cuenta/sesion", {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: control.signal,
      });
    } finally {
      clearTimeout(limite);
    }
  }

  // 401 sí es "no hay sesión": se limpian marcas, snapshot y prueba. Un 5xx es
  // un fallo del servidor o de la base y NO debe cerrar la sesión del usuario.
  if (res.status === 401) {
    limpiarSesionLocal();
    return null;
  }
  if (!res.ok) {
    // Se propaga: el llamador decide si muestra un reintento. Nunca se debe
    // confundir una caída del servidor con una sesión inexistente.
    throw new Error("No se pudo verificar la sesión (" + res.status + ").");
  }

  const datos = await res.json().catch(() => null);
  // Se cerró la sesión mientras viajaba la petición: no reabrir nada.
  if (marca !== generacion) return null;
  if (!datos?.ok || !datos.cuenta) {
    limpiarMarcas();
    return null;
  }

  const cuenta = datos.cuenta;
  if (!ROLES_CONOCIDOS.includes(cuenta.rol)) {
    limpiarMarcas();
    return null;
  }

  aplicarCuenta(cuenta, datos.exp);
  cuentaConfirmada = cuenta;
  try {
    sessionStorage.setItem(CLAVE_REC, String(Number(datos.solicitudesPendientes) || 0));
  } catch {
    // Sin almacenamiento, el punto se calcula en la siguiente carga.
  }
  pintarPuntoRecuperacion(datos.solicitudesPendientes);
  return cuenta;
}

/**
 * Confirma la sesión contra el servidor y devuelve la cuenta pública, o null
 * si no hay sesión. Es la única vía por la que la interfaz obtiene el rol.
 *
 * El topbar la llama en cada cambio de página. Para no pagar una ida al
 * servidor (~0,4-1 s) en cada navegación se guarda en memoria del módulo, que
 * sobrevive a las navegaciones del ClientRouter y se pierde en cada recarga,
 * justo cuando hay que volver a preguntar. El perfil pide `{ forzar: true }`
 * porque muestra datos que deben estar frescos.
 * @param {{ forzar?: boolean }} [opciones]
 * @returns {Promise<object|null>} cuenta pública o null
 */
export async function sincronizarSesion({ forzar = false } = {}) {
  if (!forzar && cuentaConfirmada) return cuentaConfirmada;
  // Dos arranques en el mismo instante (DOMContentLoaded y astro:page-load)
  // comparten la misma petición en vez de pedirla dos veces.
  if (!forzar && peticionEnCurso) return peticionEnCurso;

  const tarea = consultarSesion();
  if (!forzar) peticionEnCurso = tarea;
  try {
    return await tarea;
  } finally {
    if (peticionEnCurso === tarea) peticionEnCurso = null;
  }
}

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.Auth = { sesionConfirmada, autenticar, cerrarSesion, sincronizarSesion, leerPruebaSesion, limpiarSesionLocal };

  const pintarRec = () => pintarPuntoRecuperacion(leerContadorRecuperacion());
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", pintarRec);
  } else {
    pintarRec();
  }
  document.addEventListener("astro:page-load", pintarRec);
}
