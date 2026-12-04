// ===========================================================================
//  CACHÉ DE RESPUESTAS DERIVADAS
// ===========================================================================
//  Una sola capa para las copias que se guardan en el navegador: usuario y
//  alcance, TTL, tamaño máximo y almacenamiento. El snapshot clínico completo
//  vive en snapshot.js y reutiliza estos helpers, pero conserva su propio
//  contrato de versión.
//
//  Regla de escritura: una sola copia. Se intenta el almacenamiento elegido y,
//  solo si falla (cuota o bloqueo), se usa el otro como respaldo.
// ===========================================================================

const PREFIJO_CACHE = "pdi_cache_v1:";

/**
 * Versión del contrato de datos derivados (snapshot clínico y cachés).
 *
 * Súbela cuando cambie el ORIGEN o el SIGNIFICADO de lo que se guarda: campos
 * que pasan a venir de otra tabla, unidades distintas, datos que antes no se
 * hidrataban. No hace falta por cambios de UI. Al subirla, las copias viejas se
 * descartan una vez y la hidratación guarda las nuevas.
 *
 * v2: los casos incluyen la evaluación aprobada (`evaluacion`, `puntajeOrigen`).
 * v3: los casos incluyen `evaluacionFlujo` (borrador, enviada, aprobada o rechazada).
 * v4: los casos incluyen `informeSocial` y `fechaCierre`.
 * v5: las solicitudes incluyen `solicitanteId` (identidad estable por cuenta).
 */
export const VERSION_DATOS = 5;

const CLAVES = {
  login: "pdi_usuario_login",
  rol: "pdi_active_role",
  sedes: "pdi_usuario_sedes",
};

/**
 * Espejos de datos que no usan el prefijo de cachés: hojas A5/A6, JAC, BTF,
 * repostería y colaboradores. Se registran aquí para que limpiar caché borre
 * también lo que vivía fuera de `pdi_cache_v1:`. No incluye sesión, tema,
 * preferencias ni la cola de auditoría pendiente: esos no son caché.
 */
export const CLAVES_DATOS = [
  "pdi_colaboradores_data",
  "pdi_acciones_educativas",
  "pdi_monitoreos_educativos",
  "pdi_seguimientos_educativos",
  "pdi_monitoreo_reparto_di",
  "pdi_capacitaciones_voluntarias_di",
  "pdi_sesiones_familias_di",
  "pdi_campanas_salud_cred_di",
  "pdi_encuentros_jac",
  "pdi_talleres_btf",
  "pdi_talleres_reposteria",
];

/** TTL por familia, en milisegundos. La vista y la precarga usan el mismo. */
export const TTL = {
  bitacora: 10 * 60 * 1000,
  cuentas: 30 * 60 * 1000,
  expediente: 15 * 60 * 1000,
};

function leerClave(nombre) {
  try {
    return localStorage.getItem(nombre) || "";
  } catch {
    return "";
  }
}

/** Login normalizado del usuario actual; vacío si no hay almacenamiento. */
function loginActual() {
  return (leerClave(CLAVES.login) || "").toLowerCase().trim();
}

/** Acceso transparente y seguro a almacenamiento: intenta localStorage y luego sessionStorage. */
function leerItemStorage(clave, opciones = {}) {
  if (opciones.storage === 'session') {
    try { return sessionStorage.getItem(clave); } catch { return null; }
  }
  try {
    const valLocal = localStorage.getItem(clave);
    if (valLocal) return valLocal;
  } catch {}
  try {
    const valSession = sessionStorage.getItem(clave);
    if (valSession) return valSession;
  } catch {}
  return null;
}

function guardarItemStorage(clave, valor, opciones = {}) {
  if (opciones.storage === 'session') {
    try { sessionStorage.setItem(clave, valor); return true; } catch { return false; }
  }
  try {
    localStorage.setItem(clave, valor);
    // Una sola copia por caché: retira la duplicada que dejaban versiones
    // anteriores, que además podía leerse con un alcance distinto.
    try { sessionStorage.removeItem(clave); } catch {}
    return true;
  } catch {}
  // Si el almacenamiento principal falla (cuota o bloqueo), se usa el respaldo.
  try { sessionStorage.setItem(clave, valor); return true; } catch { return false; }
}

function removerItemStorage(clave, opciones = {}) {
  if (opciones.storage === 'session') {
    try { sessionStorage.removeItem(clave); } catch {}
    return;
  }
  try { localStorage.removeItem(clave); } catch {}
  try { sessionStorage.removeItem(clave); } catch {}
}

/** Usuario, rol y sedes: normalizado canónicamente para evitar falsos positivos de cambio. */
function alcanceActual() {
  const rol = (leerClave(CLAVES.rol) || "").toLowerCase().trim();
  const sedesRaw = leerClave(CLAVES.sedes);
  let sedesNorm = "";
  try {
    const parsed = JSON.parse(sedesRaw);
    if (Array.isArray(parsed)) {
      sedesNorm = parsed.map(s => String(s || "").trim().toLowerCase()).filter(Boolean).sort().join(",");
    } else {
      sedesNorm = String(sedesRaw || "").toLowerCase().trim();
    }
  } catch {
    sedesNorm = String(sedesRaw || "").toLowerCase().trim();
  }
  return `${rol}|${sedesNorm}`;
}

/**
 * Copia persistente de una respuesta de servidor (bitácora, listado de cuentas).
 * Misma validación de usuario y alcance que el snapshot clínico.
 */
export function guardarCache(clave, datos, opciones = {}) {
  try {
    const login = loginActual();
    if (!clave || datos === undefined || datos === null) return;
    const ttlMs = opciones.ttlMs || TTL[clave] || 30 * 60 * 1000;
    const maxBytes = opciones.maxBytes || 1_800_000;
    const texto = JSON.stringify({
      v: VERSION_DATOS,
      usuario: login,
      alcance: alcanceActual(),
      ts: Date.now(),
      ttlMs,
      datos,
    });
    if (texto.length > maxBytes) return;
    guardarItemStorage(PREFIJO_CACHE + clave, texto, opciones);
  } catch (e) {
    // Cuota llena o almacenamiento deshabilitado: se ignora.
  }
}

/** Devuelve la copia válida de una respuesta, o null. */
export function leerCache(clave, opciones = {}) {
  try {
    const bruto = leerItemStorage(PREFIJO_CACHE + clave, opciones);
    if (!bruto) return null;

    const cache = JSON.parse(bruto);
    if (!cache || cache.v !== VERSION_DATOS) {
      // Una copia de otra versión del contrato no se sirve; se barre para no acumular huérfanas.
      removerItemStorage(PREFIJO_CACHE + clave);
      return null;
    }

    const login = loginActual();
    const snapUsuario = String(cache.usuario || "").toLowerCase().trim();
    if (login && snapUsuario && login !== snapUsuario) return null;

    const alcance = alcanceActual();
    if (alcance && cache.alcance && alcance !== cache.alcance) return null;

    const ttlMs = opciones.ttlMs || cache.ttlMs || TTL[clave] || 30 * 60 * 1000;
    const vencido = Number.isFinite(cache.ts) && Date.now() - cache.ts > ttlMs;
    if (!Number.isFinite(cache.ts) || (vencido && !opciones.permitirVencido)) return null;

    return opciones.conMeta ? { datos: cache.datos, ts: cache.ts, vencido } : cache.datos;
  } catch (e) {
    return null;
  }
}

/** Caché de expediente: solo sessionStorage, con el mismo alcance que el snapshot. */
export function guardarCacheSesion(clave, datos, opciones = {}) {
  return guardarCache(clave, datos, { ...opciones, storage: 'session' });
}

export function leerCacheSesion(clave, opciones = {}) {
  return leerCache(clave, { ...opciones, storage: 'session' });
}

export function borrarCacheSesion(clave) {
  removerItemStorage(PREFIJO_CACHE + clave, { storage: 'session' });
}

/** Borra una copia derivada concreta. */
export function borrarCache(clave) {
  if (!clave) return;
  removerItemStorage(PREFIJO_CACHE + clave);
}

/** Borra todas las copias de sesión cuyo prefijo coincida. */
export function borrarCachesSesionPrefijo(prefijo) {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const clave = sessionStorage.key(i);
      if (clave && clave.startsWith(PREFIJO_CACHE + prefijo)) sessionStorage.removeItem(clave);
    }
  } catch {}
}

/** Igual que leerCacheSesion, pero dice si la copia superó el TTL. */
export function leerCacheSesionDetalle(clave, opciones = {}) {
  return leerCache(clave, { ...opciones, storage: 'session', permitirVencido: true, conMeta: true });
}

// Helpers compartidos con el snapshot clínico.
export { PREFIJO_CACHE, loginActual, leerClave, leerItemStorage, guardarItemStorage, removerItemStorage, alcanceActual };
