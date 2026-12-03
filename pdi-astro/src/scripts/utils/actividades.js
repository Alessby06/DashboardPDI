// ===========================================================================
//  Resúmenes de actividades ASP (puros, sin DOM ni base de datos)
// ===========================================================================
//  Se separan de los modelos para poder probarlos con `node --test` sin
//  importar la capa de datos del navegador.
import { distritoDeSede } from '../core/catalogos.js';

function distritoDe(item) {
  return String(item?.distrito || '').trim().toLowerCase();
}

function entero(valor) {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export const SESIONES_BTF = [
  { numero: 1, clave: 'sesion_1', titulo: 'Crianza Positiva y Apego', corto: 'S1 · Crianza Positiva' },
  { numero: 2, clave: 'sesion_2', titulo: 'Disciplina sin Violencia', corto: 'S2 · Disciplina sin Violencia' },
  { numero: 3, clave: 'sesion_3', titulo: 'Comunicación en el Hogar', corto: 'S3 · Comunicación Familiar' },
  { numero: 4, clave: 'sesion_4', titulo: 'Prevención y Red de Protección', corto: 'S4 · Prevención y Cierre' },
];

export const TIPOS_JAC = [
  { clave: 'circulo_formativo', titulo: 'Círculo Formativo y Valores', corto: 'Círculo Formativo y Valores' },
  { clave: 'discipulado', titulo: 'Discipulado Infantil / Bíblico', corto: 'Discipulado Infantil' },
  { clave: 'escuela_biblica', titulo: 'Escuela Bíblica / Vacacional', corto: 'Escuela Bíblica' },
  { clave: 'integracion_familiar', titulo: 'Integración Comunitaria y Familia', corto: 'Integración Comunitaria' },
];

/**
 * Normaliza lo que llega del formulario BTF. Es puro para poder probarlo sin
 * navegador; la persistencia la hace `crearTallerBtf` en la capa de datos.
 */
export function prepararTallerBtf(data = {}, { nombre = 'Equipo Social Pastoral' } = {}) {
  const sede = String(data.sede || '').trim() || 'Sin sede';
  const distrito = String(data.distrito || '').trim() || distritoDeSede(sede) || 'Comas';
  const sesionNum = Math.min(4, Math.max(1, Number(data.sesionNumero) || 1));
  const sesionMeta = SESIONES_BTF.find(s => s.numero === sesionNum) || SESIONES_BTF[0];
  return {
    fecha: data.fecha || new Date().toISOString().slice(0, 10),
    sede,
    distrito,
    aliado: String(data.aliado || '').trim() || 'Local Comunal PDI',
    sesionNumero: sesionMeta.numero,
    sesionTitulo: sesionMeta.titulo,
    participantesPadres: Math.max(0, Number(data.participantesPadres) || 0),
    familiasPadron: Math.max(0, Number(data.familiasPadron) || 0),
    responsable: String(data.responsable || '').trim() || nombre,
    responsableId: String(data.responsableId || '').trim(),
    apoyos: Array.isArray(data.apoyos) ? data.apoyos.map(String) : [],
    observaciones: String(data.observaciones || '').trim(),
    casoId: String(data.casoId || '').trim(),
    cicloId: String(data.cicloId || '').trim(),
    estado: ['programada', 'realizada', 'cancelada'].includes(data.estado) ? data.estado : 'realizada',
    motivoCancelacion: String(data.motivoCancelacion || '').trim(),
    creadoPor: nombre,
  };
}

export function prepararEncuentroJac(data = {}, { nombre = 'Equipo Social Pastoral' } = {}) {
  const sede = String(data.sede || '').trim() || 'Sin sede';
  const distrito = String(data.distrito || '').trim() || distritoDeSede(sede) || 'Comas';
  const tipoMeta = TIPOS_JAC.find(t => t.clave === data.tipoClave || t.titulo === data.tipoTitulo) || TIPOS_JAC[0];
  return {
    fecha: data.fecha || new Date().toISOString().slice(0, 10),
    sede,
    distrito,
    iglesiaAliada: String(data.iglesiaAliada || '').trim() || 'Iglesia Aliada Territorial',
    tipoClave: tipoMeta.clave,
    tipoTitulo: tipoMeta.titulo,
    participantesNinos: Math.max(0, Number(data.participantesNinos) || 0),
    participantesPreadolescentes: Math.max(0, Number(data.participantesPreadolescentes) || 0),
    lideresIglesia: Math.max(0, Number(data.lideresIglesia) || 0),
    facilitadora: String(data.facilitadora || '').trim() || nombre,
    responsableId: String(data.responsableId || '').trim(),
    apoyos: Array.isArray(data.apoyos) ? data.apoyos.map(String) : [],
    iglesiaId: String(data.iglesiaId || '').trim(),
    consentimiento: data.consentimiento === true,
    estado: ['programada', 'realizada', 'cancelada'].includes(data.estado) ? data.estado : 'realizada',
    motivoCancelacion: String(data.motivoCancelacion || '').trim(),
    observaciones: String(data.observaciones || '').trim(),
    creadoPor: nombre,
  };
}

export function resumenTalleresBtf(lista = []) {
  const resumen = {
    comas: 0,
    carabayllo: 0,
    otras: 0,
    totalSesiones: 0,
    totalRealizadas: 0,
    totalProgramadas: 0,
    totalCanceladas: 0,
    totalPadres: 0,
    totalFamilias: 0,
  };

  (Array.isArray(lista) ? lista : []).forEach((item) => {
    const dist = distritoDe(item);
    const padres = entero(item?.participantesPadres);
    const familias = entero(item?.familiasPadron);
    const estado = item?.estado || 'realizada';
    resumen.totalSesiones += 1;
    if (estado === 'realizada') resumen.totalRealizadas += 1;
    if (estado === 'programada') resumen.totalProgramadas += 1;
    if (estado === 'cancelada') resumen.totalCanceladas += 1;
    if (estado === 'realizada') {
      resumen.totalPadres += padres;
      resumen.totalFamilias += familias;

      if (dist === 'comas') resumen.comas += padres;
      else if (dist === 'carabayllo') resumen.carabayllo += padres;
      else resumen.otras += padres;
    }
  });

  return resumen;
}

export function resumenEncuentrosJac(lista = []) {  const resumen = {
    comas: 0,
    carabayllo: 0,
    otras: 0,
    totalEncuentros: 0,
    totalRealizados: 0,
    totalProgramados: 0,
    totalCancelados: 0,
    totalNinos: 0,
    totalPreadolescentes: 0,
    totalParticipantes: 0,
  };

  (Array.isArray(lista) ? lista : []).forEach((item) => {
    const dist = distritoDe(item);
    const ninos = entero(item?.participantesNinos);
    const pre = entero(item?.participantesPreadolescentes);
    const total = ninos + pre;
    const estado = item?.estado || 'realizada';

    resumen.totalEncuentros += 1;
    if (estado === 'realizada') resumen.totalRealizados += 1;
    if (estado === 'programada') resumen.totalProgramados += 1;
    if (estado === 'cancelada') resumen.totalCancelados += 1;
    if (estado === 'realizada') {
      resumen.totalNinos += ninos;
      resumen.totalPreadolescentes += pre;
      resumen.totalParticipantes += total;

      if (dist === 'comas') resumen.comas += total;
      else if (dist === 'carabayllo') resumen.carabayllo += total;
      else resumen.otras += total;
    }
  });

  return resumen;
}

/**
 * Cobertura nominal única: personas distintas del padrón que asistieron.
 * Los invitados (sin personaId) no cuentan. `tipos` permite limitar a NNA.
 */
export function coberturaUnica(asistencias = [], tipos = null) {
  const lista = Array.isArray(asistencias) ? asistencias : [];
  const filtro = Array.isArray(tipos) && tipos.length ? new Set(tipos) : null;
  const unicos = new Set();
  lista.forEach((a) => {
    if (!a?.personaId) return;
    if (filtro && !filtro.has(a.tipo)) return;
    unicos.add(a.personaId);
  });
  return unicos.size;
}
