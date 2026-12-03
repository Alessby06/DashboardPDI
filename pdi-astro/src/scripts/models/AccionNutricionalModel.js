// ===========================================================================
//  Modelo: Acciones Nutricionales, Monitoreo y Campañas (Desayuno Infantil - Ficha A6)
// ===========================================================================
//  Gestiona los cuatro instrumentos operativos de Desayuno Infantil:
//  1. Monitoreo de lugares de reparto / control de higiene e inocuidad alimentaria.
//  2. Capacitaciones técnicas a madres voluntarias de cocina.
//  3. Sesiones educativas formativas a familias usuarias.
//  4. Campañas integrales de salud CRED en articulación con postas/MINSA.
//
//  Monitoreo, sesiones a familias y campañas viven en `accion_programa`. Las
//  capacitaciones a voluntarias viven en `sesion`, la misma tabla que usa el
//  padrón de voluntariados: una sola fuente para la ficha A6.
// ===========================================================================
import { StorageService } from './StorageService.js';
import { AuditModel } from './AuditModel.js';
import { SesionModel } from './SesionModel.js';
import { VoluntarioModel } from './VoluntarioModel.js';
import { normalizarLugares } from '../core/consultasSesion.js';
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
  // La fuente es `sesion`; el formulario de salud no pide asistencia nominal,
  // así que la sesión se guarda con el conteo de participantes y sin filas de
  // asistencia. El listado conserva la forma que espera la vista.
  getAllCapacitaciones() {
    const nube = SesionModel.getAll()
      .filter((sesion) => sesion.tipo === 'capacitacion' && !sesion.legado)
      .map((sesion) => ({
        id: sesion._qid,
        fecha: sesion.fecha,
        sede: sesion.sede,
        distrito: sesion.distrito,
        tematicas: String(sesion.tematica || "")
          .split(" · ")
          .map((tema) => tema.trim())
          .filter(Boolean),
        participantes: sesion.participantesAdultos || (sesion.asistentes || []).length,
        asistentesNombres: (sesion.asistentes || [])
          .map((asistente) => {
            const vol = VoluntarioModel.getByCodigo(asistente.codigo);
            return vol ? `${vol.nombres} ${vol.apellidos}`.trim() : asistente.codigo;
          })
          .filter(Boolean)
          .join(", "),
        lugaresParticipantes: (sesion.lugares || []).join(", "),
        canastas: sesion.canastasDonadas,
        observaciones: sesion.observaciones,
        creadoPor: sesion.facilitadorNombre || "Equipo PDI",
      }));

    // Compatibilidad: lo que quedó en localStorage se muestra mientras no se
    // haya subido. Al guardar, la nueva fuente es la sesión.
    const locales = StorageService.getItem(STORAGE_KEY_CAPACITACIONES, []);
    if (!nube.length) return Array.isArray(locales) ? locales : [];
    const ids = new Set(nube.map((registro) => String(registro.id)));
    return [
      ...nube,
      ...(Array.isArray(locales) ? locales.filter((registro) => !ids.has(String(registro.id))) : []),
    ];
  },

  async guardarCapacitacion(data) {
    const { nombre, rol } = usuarioActivo();
    const tematicas = Array.isArray(data.tematicas) ? data.tematicas.filter(Boolean) : [];
    if (!tematicas.length) return null;

    const fecha = data.fecha || new Date().toISOString().slice(0, 10);
    const sede = data.sede || "Sin sede";
    const asistentes = (Array.isArray(data.asistentes) ? data.asistentes : [])
      .filter((asistente) => asistente && asistente.id)
      .map((asistente) => ({ id: String(asistente.id), codigo: String(asistente.codigo || "") }));
    const participantes = asistentes.length || (Number(data.participantes) || 0);
    const canastas = Number(data.canastas) || 0;

    const res = await SesionModel.crear({
      fecha,
      sede,
      distrito: data.distrito || "Comas",
      lugares: normalizarLugares(data.lugaresParticipantes || sede),
      tematica: tematicas.join(" · "),
      facilitadorNombre: data.facilitadora || nombre,
      adultos: participantes,
      ninos: 0,
      canastas,
      observaciones: String(data.observaciones || "").trim(),
      asistentes,
      permitirSinAsistentes: asistentes.length === 0,
    });
    if (!res?.ok) return null;

    try {
      AuditModel?.log?.(
        nombre,
        rol,
        'REGISTRAR_CAPACITACION_VOLUNTARIAS',
        'Desayuno Infantil',
        `Capacitación a voluntarias en ${sede} (${tematicas.join(', ')}) - ${participantes} participantes.`,
        null,
        '192.168.1.x',
        sede
      );
    } catch (e) {
      console.warn('[AccionNutricionalModel] Error en auditoría:', e);
    }

    return {
      id: "sesion",
      fecha,
      sede,
      distrito: data.distrito || "Comas",
      tematicas,
      participantes,
      lugaresParticipantes: data.lugaresParticipantes || "",
      canastas,
      observaciones: data.observaciones || "",
      creadoPor: nombre,
    };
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

  /** Carga las sesiones A6 que comparte el padrón de voluntariados. */
  async cargarSesiones() {
    await SesionModel.cargar();
    return SesionModel.getAll().length;
  },

  /** Sube las hojas que quedaron en localStorage. Devuelve el resumen. */
  async migrarLocales() {
    await SesionModel.cargar();

    const grupos = [
      [STORAGE_KEY_MONITOREO_REPARTO, 'monitoreo_reparto'],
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

    // Las capacitaciones viejas van a `sesion`, no a `accion_programa`.
    const capsLocales = StorageService.getItem(STORAGE_KEY_CAPACITACIONES, []);
    if (Array.isArray(capsLocales) && capsLocales.length) {
      let errores = 0;
      for (const registro of capsLocales) {
        const tematicas = Array.isArray(registro.tematicas) ? registro.tematicas : [];
        const tematica = tematicas.join(" · ");
        const yaExiste = SesionModel.getAll().some((sesion) =>
          sesion.tipo === "capacitacion"
          && sesion.fecha === registro.fecha
          && sesion.sede === registro.sede
          && sesion.tematica === tematica
        );
        if (yaExiste) {
          total.omitidos += 1;
          continue;
        }
        const guardado = await this.guardarCapacitacion({
          fecha: registro.fecha,
          sede: registro.sede,
          distrito: registro.distrito,
          tematicas,
          participantes: registro.participantes,
          lugaresParticipantes: registro.lugaresParticipantes,
          canastas: registro.canastas,
          observaciones: registro.observaciones,
        });
        if (guardado) total.migrados += 1;
        else errores += 1;
      }
      total.errores += errores;
      if (!errores) StorageService.removeItem(STORAGE_KEY_CAPACITACIONES);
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
