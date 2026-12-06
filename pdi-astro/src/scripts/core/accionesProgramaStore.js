// ===========================================================================
//  ACCIONES DE PROGRAMA · CACHÉ ÚNICA
// ===========================================================================
//  Las siete hojas operativas (tres de Casita del Saber y cuatro de Desayuno
//  Infantil) comparten una sola tabla en la nube: `accion_programa`. Aquí vive
//  la copia en memoria que llenan la hidratación y los guardados.
//
//  El mapeo es puro (no toca DOM ni la base) para poder probarlo con
//  `node --test`. Cada registro conserva el `id` histórico de la hoja
//  (`ASE-…`, `MON-…`) como `origenId`, que es lo que hace idempotente la
//  migración desde localStorage.
// ===========================================================================
import { diaDeValor } from '../utils/fechaLocal.js';

let lista = [];
let cargado = false;

function texto(valor) {
  return valor == null ? '' : String(valor);
}

function fechaCorta(valor) {
  if (!valor) return '';
  // Un Date es un instante: se muestra su día en Lima, no el día UTC.
  // Una cadena date-only ya viene en YYYY-MM-DD y se respeta tal cual.
  if (valor instanceof Date) return diaDeValor(valor);
  return String(valor).slice(0, 10);
}

function numero(valor) {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function listaTexto(valor) {
  return Array.isArray(valor) ? valor.map((v) => String(v)).filter(Boolean) : [];
}

function objeto(valor) {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : {};
}

/** Convierte una fila de la nube al registro que consumen las vistas. */
export function mapearAccion(fila = {}) {
  return {
    id: texto(fila.origen_id || fila.id),
    _qid: texto(fila.id),
    programa: texto(fila.programa),
    tipo: texto(fila.tipo),
    fecha: fechaCorta(fila.fecha),
    sede: texto(fila.sede) || 'Sin sede',
    distrito: texto(fila.distrito) || 'Comas',
    modalidad: texto(fila.modalidad) || 'Comunitaria',
    estrategia: texto(fila.estrategia),
    facilitadora: texto(fila.facilitadora),
    grupoEtario: texto(fila.grupo_etario),
    establecimientoSalud: texto(fila.establecimiento_salud),
    resultadoHb: texto(fila.resultado_hb),
    beneficiarioId: fila.beneficiario_id == null ? null : texto(fila.beneficiario_id),
    beneficiarioNombre: texto(fila.beneficiario_nombre) || 'Usuario',
    participantesAdultos: numero(fila.participantes_adultos),
    participantesNinos: numero(fila.participantes_ninos),
    participantes: numero(fila.participantes),
    lugaresParticipantes: texto(fila.lugares_participantes),
    familiasOrientadas: numero(fila.familias_orientadas),
    libros: numero(fila.libros),
    canastas: numero(fila.canastas),
    acciones: listaTexto(fila.acciones),
    tematicas: listaTexto(fila.tematicas),
    intervenciones: listaTexto(fila.intervenciones),
    observacionesItems: objeto(fila.items),
    observaciones: texto(fila.observaciones),
    observacionesDetalle: texto(fila.observaciones_detalle),
    notas: texto(fila.notas || fila.observaciones),
    creadoPor: texto(fila.creado_por),
    creadoEn: texto(fila.creado_en || fila.creado_el),
  };
}

/** Reemplaza la copia en memoria con lo último que confirmó la nube. */
export function aplicarDatos(filas = []) {
  lista = (Array.isArray(filas) ? filas : []).map(mapearAccion).filter((r) => r.id);
  cargado = true;
  return lista.length;
}

/** Añade un registro recién confirmado al principio. */
export function agregar(registro) {
  if (!registro || !registro.id) return;
  lista = [registro, ...lista.filter((r) => String(r.id) !== String(registro.id))];
  cargado = true;
}

export function getAll() {
  return [...lista];
}

export function estaCargado() {
  return cargado;
}

export function porPrograma(programa) {
  return lista.filter((r) => r.programa === programa);
}

export function porTipo(tipo) {
  return lista.filter((r) => r.tipo === tipo);
}
