// ===========================================================================
//  FILTROS DE LA LISTA DE NUEVA DERIVACIÓN
// ===========================================================================
//  La lista solo ofrece personas sin caso activo: si ya tienen uno, se abre
//  desde el tablero. Un caso cerrado no bloquea una derivación nueva.
//  Las funciones son puras para poder probarlas sin DOM.
// ===========================================================================
import { normalizarDocumento, normalizarTexto } from './texto.js';

export const FILTROS_DERIVACION_INICIALES = Object.freeze({
  q: '',
  sede: '',
  edadMin: '',
  edadMax: '',
  programa: '',
  sexo: '',
  orden: 'nombre',
});

export function nombreBeneficiario(b) {
  return `${b?.nombres || ''} ${b?.apellidos || ''}`.trim() || b?.usuario || 'Sin nombre';
}

/** La edad llega como texto ("6 años"); devuelve el número o null. */
export function edadNumero(valor) {
  const n = Number.parseInt(String(valor ?? ''), 10);
  return Number.isNaN(n) ? null : n;
}

function textoBuscable(b) {
  return normalizarTexto(`${nombreBeneficiario(b)} ${b?.codigo || ''}`);
}

function comparteCaso(b, casos) {
  return (casos || []).some((c) => {
    if (!c || c.etapa === 'cerrado') return false;
    if (c._personaId && b?._personaId) return String(c._personaId) === String(b._personaId);
    return Boolean(
      c.codigo && b?.codigo
      && String(c.codigo).toLowerCase() === String(b.codigo).toLowerCase(),
    );
  });
}

function compararNombre(a, b) {
  return nombreBeneficiario(a).localeCompare(nombreBeneficiario(b), 'es', { sensitivity: 'base' });
}

/**
 * Devuelve las personas que pueden recibir una derivación nueva.
 * @param {Array} lista Beneficiarios del modelo.
 * @param {Object} filtros Búsqueda, sede, edad, programa, sexo y orden.
 * @param {Array} casos Casos sociales; los cerrados no cuentan como activos.
 */
export function filtrarBeneficiariosDerivacion(lista, filtros = {}, casos = []) {
  const q = normalizarTexto(filtros.q);
  const qDoc = normalizarDocumento(filtros.q);
  const sede = String(filtros.sede || '');
  const programa = String(filtros.programa || '');
  const sexo = String(filtros.sexo || '').toUpperCase();
  const min = filtros.edadMin === '' || filtros.edadMin == null ? null : Number(filtros.edadMin);
  const max = filtros.edadMax === '' || filtros.edadMax == null ? null : Number(filtros.edadMax);

  const filtrados = (Array.isArray(lista) ? lista : []).filter((b) => {
    if (!b || comparteCaso(b, casos)) return false;
    if (q) {
      const coincideTexto = textoBuscable(b).includes(q);
      const coincideDocumento = Boolean(qDoc) && normalizarDocumento(b.dni).includes(qDoc);
      if (!coincideTexto && !coincideDocumento) return false;
    }
    if (sede && b.sede !== sede) return false;
    if (programa && b.programa !== programa) return false;
    if (sexo && String(b.sexo || '').toUpperCase() !== sexo) return false;
    if (min != null || max != null) {
      const edad = edadNumero(b.edad);
      if (edad == null) return false;
      if (min != null && edad < min) return false;
      if (max != null && edad > max) return false;
    }
    return true;
  });

  const orden = filtros.orden || 'nombre';
  return filtrados.sort((a, b) => {
    if (orden === 'codigo') {
      return String(a.codigo || '').localeCompare(String(b.codigo || ''), 'es', { numeric: true })
        || compararNombre(a, b);
    }
    if (orden === 'edad') {
      const ea = edadNumero(a.edad);
      const eb = edadNumero(b.edad);
      if (ea == null && eb == null) return compararNombre(a, b);
      if (ea == null) return 1;
      if (eb == null) return -1;
      return ea - eb || compararNombre(a, b);
    }
    return compararNombre(a, b);
  });
}

/** Sedes y programas presentes, sin repetir y en orden alfabético. */
export function opcionesDerivacion(lista) {
  const sedes = new Set();
  const programas = new Set();
  (Array.isArray(lista) ? lista : []).forEach((b) => {
    if (b?.sede) sedes.add(b.sede);
    if (b?.programa) programas.add(b.programa);
  });
  const ordenar = (set) => [...set].sort((a, b) => String(a).localeCompare(String(b), 'es', { sensitivity: 'base' }));
  return { sedes: ordenar(sedes), programas: ordenar(programas) };
}
