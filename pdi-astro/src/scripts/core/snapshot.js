// ===========================================================================
//  COPIA LOCAL PERSISTENTE (SNAPSHOT CLÍNICO & CACHÉ)
// ===========================================================================
//  Última hidratación guardada prioritariamente en localStorage (con fallback
//  a sessionStorage). Permite pintar la app al instante (0 ms) en cualquier
//  pestaña, recarga o nueva visita mientras SurrealDB confirma en segundo plano
//  (estrategia Stale-While-Revalidate).
//
//  No guarda contraseñas, hashes ni tokens: solo los datasets clínicos
//  que ese usuario ya tiene autorizados.
//
//  La copia se invalida si cambia el usuario o el alcance, y caduca a las
//  24 horas. La hidratación real de SurrealDB siempre tiene la última palabra.
//
//  Las cachés de respuestas (bitácora, cuentas, expediente) viven en cache.js
//  y se reexportan aquí para no romper los imports existentes.
// ===========================================================================

import {
  CLAVES_DATOS,
  PREFIJO_CACHE,
  VERSION_DATOS,
  alcanceActual,
  guardarItemStorage,
  leerItemStorage,
  loginActual,
  removerItemStorage,
} from "./cache.js";

export const CLAVE_SNAPSHOT = "pdi_snapshot_v1";
const TTL_MS = 24 * 60 * 60 * 1000; // 24 horas de vigencia de caché base
const LIMITE_BYTES = 3_500_000; // margen seguro bajo las cuotas de almacenamiento

/**
 * Guarda los datasets hidratados. Si no cabe o el almacenamiento está
 * bloqueado, se ignora: la app sigue funcionando y la próxima recarga pedirá
 * los datos a la nube.
 */
export function guardarSnapshot(datos) {
  try {
    const login = loginActual();
    if (!datos) return;
    const texto = JSON.stringify({
      v: VERSION_DATOS,
      usuario: login,
      alcance: alcanceActual(),
      ts: Date.now(),
      datos,
    });
    if (texto.length > LIMITE_BYTES) return;
    guardarItemStorage(CLAVE_SNAPSHOT, texto);
  } catch (e) {
    // Cuota llena o almacenamiento deshabilitado: no es un error de la app.
  }
}

/** Devuelve la copia válida persistente o de sesión, usuario y alcance, o null. */
export function leerSnapshot() {
  try {
    const bruto = leerItemStorage(CLAVE_SNAPSHOT);
    if (!bruto) return null;

    const snap = JSON.parse(bruto);
    if (!snap || snap.v !== VERSION_DATOS) return null;

    const login = loginActual();
    const snapUsuario = String(snap.usuario || "").toLowerCase().trim();
    // Si hay usuario explícito configurado y difiere del snapshot, se descarta.
    if (login && snapUsuario && login !== snapUsuario) return null;

    const alcance = alcanceActual();
    // Si ambos alcances están definidos y no concuerdan, se descarta.
    if (alcance && snap.alcance && alcance !== snap.alcance) return null;

    if (!Number.isFinite(snap.ts) || Date.now() - snap.ts > TTL_MS) return null;

    const d = snap.datos;
    if (!d
      || !Array.isArray(d.beneficiarios)
      || !Array.isArray(d.sedes)
      || !Array.isArray(d.casos)
      || !Array.isArray(d.voluntarios)) {
      return null;
    }

    // Normalización de colecciones para robustez máxima
    if (!Array.isArray(d.retirados)) d.retirados = [];
    if (!d.asistencia || typeof d.asistencia !== "object" || Array.isArray(d.asistencia)) d.asistencia = {};

    return snap;
  } catch (e) {
    return null;
  }
}

/** Borra la copia al cambiar de usuario o cerrar sesión. */
export function limpiarSnapshot() {
  removerItemStorage(CLAVE_SNAPSHOT);
  for (const clave of CLAVES_DATOS) removerItemStorage(clave);
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const clave = localStorage.key(i);
      if (clave && clave.startsWith(PREFIJO_CACHE)) localStorage.removeItem(clave);
    }
  } catch {}
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const clave = sessionStorage.key(i);
      if (clave && clave.startsWith(PREFIJO_CACHE)) sessionStorage.removeItem(clave);
    }
  } catch {}
}

// Cachés de respuestas: misma API pública que antes.
export {
  TTL,
  guardarCache,
  leerCache,
  guardarCacheSesion,
  leerCacheSesion,
  borrarCacheSesion,
  borrarCachesSesionPrefijo,
  leerCacheSesionDetalle,
} from "./cache.js";
