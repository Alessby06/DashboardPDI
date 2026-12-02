// ===========================================================================
//  Modelo: Acciones Nutricionales, Monitoreo y Campañas (Desayuno Infantil - Ficha A6)
// ===========================================================================
//  Gestiona los cuatro instrumentos operativos de Desayuno Infantil:
//  1. Monitoreo de lugares de reparto / control de higiene e inocuidad alimentaria.
//  2. Capacitaciones técnicas a madres voluntarias de cocina.
//  3. Sesiones educativas formativas a familias usuarias.
//  4. Campañas integrales de salud CRED en articulación con postas/MINSA.
//
//  Igual que la Ficha A5, la fuente de verdad es `accion_programa`; lo que
//  quede en localStorage se sube una vez y se deja de leer.
// ===========================================================================
import { StorageService } from './StorageService.js';
import { AuditModel } from './AuditModel.js';
import {
  crearAccionPrograma,
  migrarAccionesPrograma,
  fetchAccionesPrograma,
} from '../core/db.js';
import { agregar, aplicarDatos, porTipo } from '../core/accionesProgramaStore.js';

const STORAGE_KEY_MONITOREO_REPARTO = 'pdi_monitoreo_reparto_di';
const STORAGE_KEY_CAPACITACIONES = 'pdi_capacitaciones_voluntarias_di';
const STORAGE_KEY_SESIONES_FAMILIAS = 'pdi_sesiones_familias_di';
const STORAGE_KEY_CAMPANAS_SALUD = 'pdi_campanas_salud_cred_di';
const PROGRAMA = 'nutricional';

function usuarioActivo() {
  try {
    return {
      nombre: localStorage.getItem('pdi_usuario_nombre') || 'Facilitadora Nutricional',
      rol: localStorage.getItem('pdi_active_role') || 'facilitadora',
    };
  } catch {
    return { nombre: 'Facilitadora Nutricional', rol: 'facilitadora' };
  }
}

function fusionar(clave, tipo) {
  const nube = porTipo(tipo);
  const locales = StorageService.getItem(clave, []);
  if (!nube.length) return Array.isArray(locales) ? locales : [];
  const ids = new Set(nube.map((registro) => String(registro.id)));
  return [
    ...nube,
    ...(Array.isArray(locales) ? locales.filter((registro) => !ids.has(String(registro.id))) : []),
  ];
}

function nuevoId(prefijo) {
  return `${prefijo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const AccionNutricionalModel = {
  // --- 1. MONITOREO DE LUGARES DE REPARTO (Hoja 1) ---
  getAllMonitoreos() {
    return fusionar(STORAGE_KEY_MONITOREO_REPARTO, 'monitoreo_reparto');
  },

  async guardarMonitoreo(data) {
    const { nombre, rol } = usuarioActivo();
    const registro = {
      id: nuevoId('MON-DI'),
      programa: PROGRAMA,
      tipo: 'monitoreo_reparto',
      fecha: data.fecha || new Date().toISOString().slice(0, 10),
      distrito: data.distrito || 'Comas',
      modalidad: data.modalidad || 'Comunitaria',
      estrategia: data.estrategia || 'Desayuno Infantil',
      sede: data.sede || 'Sin sede',
      facilitadora: data.facilitadora || nombre,
      observacionesItems: {
        incidenteAlimentos: Boolean(data.items?.incidenteAlimentos),
        sobraronRaciones: Boolean(data.items?.sobraronRaciones),
        inadecuadaManipulacion: Boolean(data.items?.inadecuadaManipulacion),
        baldesBolsasPiso: Boolean(data.items?.baldesBolsasPiso),
        ambienteSucio: Boolean(data.items?.ambienteSucio),
      },
      familiasOrientadas: Number(data.familiasOrientadas) || 0,
      observacionesDetalle: String(data.observacionesDetalle || '').trim(),
      creadoPor: nombre,
      creadoEn: new Date().toISOString(),
    };

    const res = await crearAccionPrograma(registro);
    if (!res.ok) return null;
    agregar(res.registro);

    try {
      AuditModel?.log?.(
        nombre,
        rol,
        'REGISTRAR_MONITOREO_REPARTO',
        'Desayuno Infantil',
        `Monitoreo de reparto e inocuidad en ${registro.sede} (${registro.distrito}) - Familias orientadas: ${registro.familiasOrientadas}.`,
        null,
        '192.168.1.x',
        registro.sede
      );
    } catch (e) {
      console.warn('[AccionNutricionalModel] Error en auditoría:', e);
    }

    return res.registro;
  },

  // --- 2. CAPACITACIONES A VOLUNTARIAS (Hoja 2) ---
  getAllCapacitaciones() {
    return fusionar(STORAGE_KEY_CAPACITACIONES, 'capacitacion_voluntarias');
  },

  async guardarCapacitacion(data) {
    const { nombre, rol } = usuarioActivo();
    const registro = {
      id: nuevoId('CAP-VOL'),
      programa: PROGRAMA,
      tipo: 'capacitacion_voluntarias',
      fecha: data.fecha || new Date().toISOString().slice(0, 10),
      distrito: data.distrito || 'Comas',
      sede: data.sede || 'Sin sede',
      facilitadora: data.facilitadora || nombre,
      tematicas: Array.isArray(data.tematicas) ? data.tematicas : [],
      participantes: Number(data.participantes) || 0,
      lugaresParticipantes: String(data.lugaresParticipantes || '').trim(),
      canastas: Number(data.canastas) || 0,
      observaciones: String(data.observaciones || '').trim(),
      creadoPor: nombre,
      creadoEn: new Date().toISOString(),
    };

    const res = await crearAccionPrograma(registro);
    if (!res.ok) return null;
    agregar(res.registro);

    try {
      AuditModel?.log?.(
        nombre,
        rol,
        'REGISTRAR_CAPACITACION_VOLUNTARIAS',
        'Desayuno Infantil',
        `Capacitación a voluntarias en ${registro.sede} (${registro.tematicas.join(', ')}) - ${registro.participantes} participantes.`,
        null,
        '192.168.1.x',
        registro.sede
      );
    } catch (e) {
      console.warn('[AccionNutricionalModel] Error en auditoría:', e);
    }

    return res.registro;
  },

  // --- 3. SESIONES EDUCATIVAS A FAMILIAS (Hoja 3) ---
  getAllSesionesFamilias() {
    return fusionar(STORAGE_KEY_SESIONES_FAMILIAS, 'sesion_familias');
  },

  async guardarSesionFamilia(data) {
    const { nombre, rol } = usuarioActivo();
    const registro = {
      id: nuevoId('SES-FAM'),
      programa: PROGRAMA,
      tipo: 'sesion_familias',
      fecha: data.fecha || new Date().toISOString().slice(0, 10),
      distrito: data.distrito || 'Comas',
      modalidad: data.modalidad || 'Comunitaria',
      estrategia: data.estrategia || 'Desayuno Infantil',
      sede: data.sede || 'Sin sede',
      facilitadora: data.facilitadora || nombre,
      tematicas: Array.isArray(data.tematicas) ? data.tematicas : [],
      participantesAdultos: Number(data.participantesAdultos) || 0,
      participantesNinos: Number(data.participantesNinos) || 0,
      canastas: Number(data.canastas) || 0,
      observaciones: String(data.observaciones || '').trim(),
      creadoPor: nombre,
      creadoEn: new Date().toISOString(),
    };

    const res = await crearAccionPrograma(registro);
    if (!res.ok) return null;
    agregar(res.registro);

    try {
      AuditModel?.log?.(
        nombre,
        rol,
        'REGISTRAR_SESION_FAMILIAS',
        'Desayuno Infantil',
        `Sesión educativa a familias en ${registro.sede} (${registro.tematicas.join(', ')}) - Adultos: ${registro.participantesAdultos}, Niños: ${registro.participantesNinos}, Canastas: ${registro.canastas}.`,
        null,
        '192.168.1.x',
        registro.sede
      );
    } catch (e) {
      console.warn('[AccionNutricionalModel] Error en auditoría:', e);
    }

    return res.registro;
  },

  // --- 4. CAMPAÑAS INTEGRALES DE SALUD CRED (Hoja 4) ---
  getAllCampanasSalud() {
    return fusionar(STORAGE_KEY_CAMPANAS_SALUD, 'campana_salud');
  },

  async guardarCampanaSalud(data) {
    const { nombre, rol } = usuarioActivo();
    const registro = {
      id: nuevoId('CAM-CRED'),
      programa: PROGRAMA,
      tipo: 'campana_salud',
      fecha: data.fecha || new Date().toISOString().slice(0, 10),
      distrito: data.distrito || 'Comas',
      modalidad: data.modalidad || 'Comunitaria',
      estrategia: data.estrategia || 'Desayuno Infantil',
      sede: data.sede || 'Sin sede',
      facilitadora: data.facilitadora || nombre,
      establecimientoSalud: String(data.establecimientoSalud || '').trim(),
      beneficiarioId: data.beneficiarioId || null,
      beneficiarioNombre: String(data.beneficiarioNombre || 'Usuario').trim(),
      resultadoHb: data.resultadoHb || 'Regular',
      intervenciones: Array.isArray(data.intervenciones) ? data.intervenciones : [],
      observaciones: String(data.observaciones || '').trim(),
      creadoPor: nombre,
      creadoEn: new Date().toISOString(),
    };

    const res = await crearAccionPrograma(registro);
    if (!res.ok) return null;
    agregar(res.registro);

    try {
      AuditModel?.log?.(
        nombre,
        rol,
        'REGISTRAR_ATENCION_CAMPANA_CRED',
        'Desayuno Infantil',
        `Atención CRED en campaña: ${registro.beneficiarioNombre} en C.S. ${registro.establecimientoSalud} - Resultado Hb: ${registro.resultadoHb} (${registro.intervenciones.join(', ')}).`,
        null,
        '192.168.1.x',
        registro.sede
      );
    } catch (e) {
      console.warn('[AccionNutricionalModel] Error en auditoría:', e);
    }

    return res.registro;
  },

  /** Sube las hojas que quedaron en localStorage. Devuelve el resumen. */
  async migrarLocales() {
    const grupos = [
      [STORAGE_KEY_MONITOREO_REPARTO, 'monitoreo_reparto'],
      [STORAGE_KEY_CAPACITACIONES, 'capacitacion_voluntarias'],
      [STORAGE_KEY_SESIONES_FAMILIAS, 'sesion_familias'],
      [STORAGE_KEY_CAMPANAS_SALUD, 'campana_salud'],
    ];
    const total = { migrados: 0, omitidos: 0, errores: 0 };

    for (const [clave, tipo] of grupos) {
      const locales = StorageService.getItem(clave, []);
      if (!Array.isArray(locales) || !locales.length) continue;
      const res = await migrarAccionesPrograma(
        locales.map((registro) => ({ ...registro, programa: PROGRAMA, tipo })),
      );
      total.migrados += res.migrados;
      total.omitidos += res.omitidos;
      total.errores += res.errores;
      if (res.errores === 0) StorageService.removeItem(clave);
    }

    return total;
  },

  async recargar() {
    const filas = await fetchAccionesPrograma();
    aplicarDatos(filas);
    return filas.length;
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.AccionNutricionalModel = AccionNutricionalModel;
}
