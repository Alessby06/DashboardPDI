// ===========================================================================
//  Modelo: Acciones Socio-Educativas, Monitoreo y Seguimiento (Ficha A5)
// ===========================================================================
//  Gestiona los tres instrumentos operativos de Casita del Saber:
//  1. Acciones socio-educativas comunitarias (talleres, consejería, cuentacuentos, canastas).
//  2. Monitoreo de lugares de atención / infraestructura de sede.
//  3. Seguimiento individual socio-educativo y enlace con ASP.
//
//  La fuente de verdad es la tabla `accion_programa` de SurrealDB. El modelo
//  conserva en memoria lo que confirma la nube y, mientras haya registros
//  viejos en localStorage, los muestra y los sube una sola vez.
// ===========================================================================
import { StorageService } from './StorageService.js';
import { AuditModel } from './AuditModel.js';
import {
  crearAccionPrograma,
  migrarAccionesPrograma,
  fetchAccionesPrograma,
} from '../core/db.js';
import { agregar, aplicarDatos, porTipo } from '../core/accionesProgramaStore.js';

const STORAGE_KEY_ACCIONES = 'pdi_acciones_educativas';
const STORAGE_KEY_MONITOREO = 'pdi_monitoreos_educativos';
const STORAGE_KEY_SEGUIMIENTO = 'pdi_seguimientos_educativos';
const PROGRAMA = 'educativa';

function usuarioActivo() {
  try {
    return {
      nombre: localStorage.getItem('pdi_usuario_nombre') || 'Equipo Educativo',
      rol: localStorage.getItem('pdi_active_role') || 'facilitadora',
    };
  } catch {
    return { nombre: 'Equipo Educativo', rol: 'facilitadora' };
  }
}

/** Une la nube con lo que todavía no se migró de este navegador. */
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

export const AccionEducativaModel = {
  // --- 1. ACCIONES SOCIO-EDUCATIVAS COLECTIVAS ---
  getAllAcciones() {
    return fusionar(STORAGE_KEY_ACCIONES, 'accion_colectiva');
  },

  getAccionesPorSede(sede) {
    const list = this.getAllAcciones();
    if (!sede) return list;
    return list.filter((item) => item.sede === sede);
  },

  async guardarAccion(data) {
    const { nombre, rol } = usuarioActivo();
    const registro = {
      id: nuevoId('ASE'),
      programa: PROGRAMA,
      tipo: 'accion_colectiva',
      fecha: data.fecha || new Date().toISOString().slice(0, 10),
      sede: data.sede || 'Sin sede',
      distrito: data.distrito || 'Comas',
      modalidad: data.modalidad || 'Comunitaria',
      estrategia: data.estrategia || 'Atención fija',
      grupoEtario: data.grupoEtario || 'Comunidad / Todos',
      facilitadora: data.facilitadora || nombre,
      acciones: Array.isArray(data.acciones) ? data.acciones : [],
      participantesAdultos: Number(data.participantesAdultos) || 0,
      participantesNinos: Number(data.participantesNinos) || 0,
      libros: Number(data.libros) || 0,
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
        'REGISTRAR_ACCION_SOCIOEDUCATIVA',
        'Casita del Saber',
        `Registro de acción colectiva en ${registro.sede} (${registro.acciones.join(', ')}) con ${registro.participantesNinos} NNA y ${registro.canastas} canastas.`,
        null,
        '192.168.1.x',
        registro.sede
      );
    } catch (e) {
      console.warn('[AccionEducativaModel] Error en auditoría:', e);
    }

    return res.registro;
  },

  // --- 2. MONITOREO DE LUGARES DE ATENCIÓN ---
  getAllMonitoreos() {
    return fusionar(STORAGE_KEY_MONITOREO, 'monitoreo_sede');
  },

  getMonitoreosPorSede(sede) {
    const list = this.getAllMonitoreos();
    if (!sede) return list;
    return list.filter((item) => item.sede === sede);
  },

  async guardarMonitoreo(data) {
    const { nombre, rol } = usuarioActivo();
    const registro = {
      id: nuevoId('MON'),
      programa: PROGRAMA,
      tipo: 'monitoreo_sede',
      fecha: data.fecha || new Date().toISOString().slice(0, 10),
      sede: data.sede || 'Sin sede',
      distrito: data.distrito || 'Comas',
      facilitadora: data.facilitadora || nombre,
      observacionesItems: {
        espacio: Boolean(data.items?.espacio),
        promotora: Boolean(data.items?.promotora),
        usuarios: Boolean(data.items?.usuarios),
        cuidadores: Boolean(data.items?.cuidadores),
      },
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
        'REGISTRAR_MONITOREO_SEDE',
        'Casita del Saber',
        `Monitoreo de sede realizado en ${registro.sede} (${registro.distrito}) por ${registro.facilitadora}.`,
        null,
        '192.168.1.x',
        registro.sede
      );
    } catch (e) {
      console.warn('[AccionEducativaModel] Error en auditoría:', e);
    }

    return res.registro;
  },

  // --- 3. SEGUIMIENTO INDIVIDUAL SOCIO-EDUCATIVO ---
  getAllSeguimientos() {
    return fusionar(STORAGE_KEY_SEGUIMIENTO, 'seguimiento');
  },

  getSeguimientosPorBeneficiario(beneficiarioId) {
    const list = this.getAllSeguimientos();
    if (!beneficiarioId) return list;
    return list.filter((item) => String(item.beneficiarioId) === String(beneficiarioId));
  },

  async guardarSeguimiento(data) {
    const { nombre, rol } = usuarioActivo();
    const registro = {
      id: nuevoId('SEG'),
      programa: PROGRAMA,
      tipo: 'seguimiento',
      fecha: data.fecha || new Date().toISOString().slice(0, 10),
      sede: data.sede || 'Sin sede',
      distrito: data.distrito || 'Comas',
      modalidad: data.modalidad || 'Comunitaria',
      estrategia: data.estrategia || 'Atención fija',
      facilitadora: data.facilitadora || nombre,
      beneficiarioId: data.beneficiarioId,
      beneficiarioNombre: data.beneficiarioNombre || 'Usuario',
      acciones: Array.isArray(data.acciones) ? data.acciones : [],
      notas: String(data.notas || '').trim(),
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
        'REGISTRAR_SEGUIMIENTO_USUARIO',
        'Casita del Saber',
        `Seguimiento registrado para ${registro.beneficiarioNombre}: ${registro.acciones.join(', ')}.`,
        null,
        '192.168.1.x',
        registro.sede
      );
    } catch (e) {
      console.warn('[AccionEducativaModel] Error en auditoría:', e);
    }

    return res.registro;
  },

  /** Sube las hojas que quedaron en localStorage. Devuelve el resumen. */
  async migrarLocales() {
    const grupos = [
      [STORAGE_KEY_ACCIONES, 'accion_colectiva'],
      [STORAGE_KEY_MONITOREO, 'monitoreo_sede'],
      [STORAGE_KEY_SEGUIMIENTO, 'seguimiento'],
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

  /** Vuelve a leer la nube y reemplaza la copia en memoria. */
  async recargar() {
    const filas = await fetchAccionesPrograma();
    aplicarDatos(filas);
    return filas.length;
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.AccionEducativaModel = AccionEducativaModel;
}
