// ===========================================================================
//  Modelo: Encuentros JAC — Juntos Aprendemos en Cristo
// ===========================================================================
//  Registra círculos formativos, discipulado infantil y encuentros barriales
//  articulados con pastores y líderes de iglesias aliadas (quienes no tienen
//  cuenta en el sistema; registra la Facilitadora PDI o el equipo ASP).
//
//  La nube es la fuente de verdad. La primera vez se suben los registros que
//  quedaron en localStorage y, si todo se migra, la clave local se elimina.
// ===========================================================================
import { StorageService } from './StorageService.js';
import {
  fetchEncuentrosJac, crearEncuentroJac, migrarEncuentrosJac,
  fetchAsistentesJac, guardarAsistenciaJac, actualizarEstadoEncuentroJac,
  fetchAsistenciasJac,
} from '../core/db.js';
import { resumenEncuentrosJac, prepararEncuentroJac, TIPOS_JAC } from '../utils/actividades.js';

const STORAGE_KEY = 'pdi_encuentros_jac';

export { TIPOS_JAC };

function usuarioActivo() {
  try {
    return {
      nombre: localStorage.getItem('pdi_usuario_nombre') || 'Equipo Social Pastoral',
      rol: localStorage.getItem('pdi_active_role') || 'social',
    };
  } catch {
    return { nombre: 'Equipo Social Pastoral', rol: 'social' };
  }
}

export const EncuentroJacModel = {
  _cache: null,
  _asistencias: null,

  async cargar() {
    if (this._cache) return this._cache;
    this._cache = await fetchEncuentrosJac();
    return this._cache;
  },

  async recargar() {
    this._cache = await fetchEncuentrosJac();
    return this._cache;
  },

  getAll() {
    return Array.isArray(this._cache) ? this._cache : [];
  },

  async cargarAsistencias({ forzar = false } = {}) {
    if (this._asistencias && !forzar) return this._asistencias;
    this._asistencias = await fetchAsistenciasJac();
    return this._asistencias;
  },

  getAsistencias() {
    return Array.isArray(this._asistencias) ? this._asistencias : [];
  },

  async cargarAsistentes(encuentroId) {
    return fetchAsistentesJac(encuentroId);
  },

  async guardarAsistentes(encuentroId, lista) {
    const res = await guardarAsistenciaJac(encuentroId, lista);
    if (res.ok) {
      const encuentro = this.getAll().find((e) => String(e._id) === String(encuentroId));
      try {
        void window.PDI?.AuditModel?.addLog?.({
          action: 'educativo.jac_asistencia',
          entity: encuentro?.codigo || encuentro?.titulo || encuentroId,
          detail: `Asistencia JAC guardada: ${res.ninos || 0} niños, ${res.preadolescentes || 0} preadolescentes y ${res.lideres || 0} líderes.`,
          modulo: 'Servicio de Acompañamiento Educativo',
          severidad: 'rutinario',
          entidad_tipo: 'encuentro',
          entidad_etiqueta: encuentro?.titulo || encuentro?.codigo || 'Encuentro JAC',
          sede: encuentro?.sede || null,
        })?.catch?.(() => {});
      } catch {}

      this._asistencias = null;
      this._cache = this.getAll().map((e) => (
        String(e._id) === String(encuentroId)
          ? {
            ...e,
            participantesNinos: res.ninos,
            participantesPreadolescentes: res.preadolescentes,
            lideresIglesia: res.lideres,
            estado: (res.ninos + res.preadolescentes + res.lideres) > 0 && e.estado !== 'cancelada' ? 'realizada' : e.estado,
          }
          : e
      ));
    }
    return res;
  },

  async cambiarEstado(encuentroId, estado, motivo = '', observaciones = null) {
    const res = await actualizarEstadoEncuentroJac(encuentroId, { estado, motivo, observaciones });
    if (!res.ok) return res;
    this._asistencias = null;
    this._cache = this.getAll().map((e) => (String(e._id) === String(res.registro._id) ? res.registro : e));
    return res;
  },

  async migrarLocales() {
    const locales = StorageService.getItem(STORAGE_KEY, []);
    if (!Array.isArray(locales) || locales.length === 0) {
      return { migrados: 0, omitidos: 0, errores: 0 };
    }
    const resumen = await migrarEncuentrosJac(locales);
    if (resumen.errores === 0) {
      StorageService.removeItem(STORAGE_KEY);
      await this.recargar();
    } else {
      console.warn('[EncuentroJacModel] Migración parcial; se conservan los registros locales:', resumen);
    }
    return resumen;
  },

  async guardarEncuentro(data = {}) {
    const { nombre, rol } = usuarioActivo();
    const res = await crearEncuentroJac(prepararEncuentroJac(data, { nombre }));
    if (!res.ok) return res;

    const registro = res.registro;
    this._cache = [registro, ...this.getAll()];

    try {
      const audit = typeof window !== 'undefined' ? window.PDI?.AuditModel : null;
      const total = registro.participantesNinos + registro.participantesPreadolescentes;
      audit?.log?.(
        nombre,
        rol,
        'REGISTRAR_ENCUENTRO_JAC',
        'Juntos Aprendemos en Cristo (JAC)',
        `${registro.tipoTitulo} en ${registro.sede} (${registro.iglesiaAliada}): ${total} NNA (${registro.participantesNinos} niños, ${registro.participantesPreadolescentes} preadolescentes).`,
        null,
      );
    } catch (e) {
      console.warn('[EncuentroJacModel] Error en auditoría:', e);
    }

    return { ok: true, registro };
  },

  resumenPorDistrito() {
    return resumenEncuentrosJac(this.getAll());
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.EncuentroJacModel = EncuentroJacModel;
}
