// ===========================================================================
//  FILTROS DE LA BANDEJA DE AUTORIZACIONES
// ===========================================================================
//  Las filas se construyen con un tipo (inicio, canalización, cierre,
//  retroceso o evaluación), una etapa y un estado. El filtro es puro para
//  probarlo sin DOM.
// ===========================================================================
import { normalizarTexto } from './texto.js';

export const FILTROS_AUTORIZACIONES = Object.freeze({
  q: '',
  tipo: 'all',
  sede: 'all',
  urgencia: 'all',
  antiguedad: 'all',
  orden: 'antiguo',
});

export const TIPOS_AUTORIZACION = [
  { v: 'all', l: 'Todos' },
  { v: 'inicio', l: 'Inicio de evaluación' },
  { v: 'canalizacion', l: 'Canalización' },
  { v: 'cierre', l: 'Cierre' },
  { v: 'retroceso', l: 'Retroceso' },
  { v: 'evaluacion', l: 'Evaluación' },
];

const PESO_URGENCIA = { Alta: 0, Media: 1, Baja: 2 };

/** Tipo de una transición según sus fases. */
export function tipoTransicion(origen, destino) {
  if (origen === 'pendiente' && destino === 'evaluacion') return 'inicio';
  if (origen === 'evaluacion' && destino === 'canalizado') return 'canalizacion';
  if (origen === 'canalizado' && destino === 'cerrado') return 'cierre';
  return 'retroceso';
}

function textoBuscable(fila) {
  return normalizarTexto([
    fila.usuario, fila.codigo, fila.sede, fila.solicitante,
    fila.evaluador, fila.motivo, fila.comentario,
  ].filter(Boolean).join(' '));
}

/**
 * @param {Array} filas Filas de la bandeja.
 * @param {Object} filtros Búsqueda, tipo, sede, urgencia, antigüedad y orden.
 * @param {{ resueltas?: boolean }} opciones En resueltas no se filtra por antigüedad.
 */
export function filtrarAutorizaciones(filas, filtros = {}, { resueltas = false } = {}) {
  const q = normalizarTexto(filtros.q);
  const tipo = String(filtros.tipo || 'all');
  const sede = String(filtros.sede || 'all');
  const urgencia = String(filtros.urgencia || 'all');
  const antiguedad = String(filtros.antiguedad || 'all');
  const minDias = antiguedad === '3' ? 3 : antiguedad === '7' ? 7 : 0;

  const salida = (Array.isArray(filas) ? filas : []).filter((fila) => {
    if (!fila) return false;
    if (tipo !== 'all' && fila.tipo !== tipo) return false;
    if (sede !== 'all' && fila.sede !== sede) return false;
    if (urgencia !== 'all' && fila.urgencia !== urgencia) return false;
    if (!resueltas && minDias && !(Number(fila.dias) >= minDias)) return false;
    if (q && !textoBuscable(fila).includes(q)) return false;
    return true;
  });

  const orden = filtros.orden || 'antiguo';
  return salida.sort((a, b) => {
    if (orden === 'reciente') return String(b.fechaOrden || '').localeCompare(String(a.fechaOrden || ''));
    if (orden === 'urgencia') {
      return (PESO_URGENCIA[a.urgencia] ?? 9) - (PESO_URGENCIA[b.urgencia] ?? 9)
        || String(a.fechaOrden || '').localeCompare(String(b.fechaOrden || ''));
    }
    if (orden === 'nombre') {
      return String(a.usuario || '').localeCompare(String(b.usuario || ''), 'es', { sensitivity: 'base' });
    }
    return String(a.fechaOrden || '').localeCompare(String(b.fechaOrden || ''));
  });
}

/** Sedes presentes en las filas, para el selector. */
export function sedesAutorizaciones(filas) {
  const set = new Set();
  (Array.isArray(filas) ? filas : []).forEach((fila) => {
    if (fila?.sede) set.add(fila.sede);
  });
  return [...set].sort((a, b) => String(a).localeCompare(String(b), 'es', { sensitivity: 'base' }));
}
