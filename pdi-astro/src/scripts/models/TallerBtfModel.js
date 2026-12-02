// ===========================================================================
//  Modelo: Talleres BTF — Buen Trato en Familia (Área Social Pastoral)
// ===========================================================================
//  Gestiona el ciclo formativo de 4 sesiones de Escuelas para Padres (BTF)
//  dictadas en sedes PDI, iglesias y colegios aliados.
//
//  La nube es la fuente de verdad. La primera vez se suben los registros que
//  quedaron en localStorage y, si todo se migra, la clave local se elimina.
// ===========================================================================
import { StorageService } from './StorageService.js';
import { fetchTalleresBtf, crearTallerBtf, migrarTalleresBtf } from '../core/db.js';
import { resumenTalleresBtf, prepararTallerBtf, SESIONES_BTF } from '../utils/actividades.js';

const STORAGE_KEY = 'pdi_talleres_btf';

export { SESIONES_BTF };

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

export const TallerBtfModel = {
  _cache: null,

  /** Carga los talleres desde la nube una vez por sesión. */
  async cargar() {
    if (this._cache) return this._cache;
    this._cache = await fetchTalleresBtf();
    return this._cache;
  },

  async recargar() {
    this._cache = await fetchTalleresBtf();
    return this._cache;
  },

  getAll() {
    return Array.isArray(this._cache) ? this._cache : [];
  },

  /**
   * Sube una vez los talleres que quedaron en localStorage. Si algún registro
   * falla, la clave local se conserva para no perder el dato.
   */
  async migrarLocales() {
    const locales = StorageService.getItem(STORAGE_KEY, []);
    if (!Array.isArray(locales) || locales.length === 0) {
      return { migrados: 0, omitidos: 0, errores: 0 };
    }
    const resumen = await migrarTalleresBtf(locales);
    if (resumen.errores === 0) {
      StorageService.removeItem(STORAGE_KEY);
      await this.recargar();
    } else {
      console.warn('[TallerBtfModel] Migración parcial; se conservan los registros locales:', resumen);
    }
    return resumen;
  },

  /** Registra un taller en la nube y actualiza la caché. */
  async guardarTaller(data = {}) {
    const { nombre, rol } = usuarioActivo();
    const res = await crearTallerBtf(prepararTallerBtf(data, { nombre }));
    if (!res.ok) return res;

    const registro = res.registro;
    this._cache = [registro, ...this.getAll()];

    try {
      const audit = typeof window !== 'undefined' ? window.PDI?.AuditModel : null;
      audit?.log?.(
        nombre,
        rol,
        'REGISTRAR_TALLER_BTF',
        'Buen Trato en Familia (BTF)',
        `Sesión ${registro.sesionNumero} (${registro.sesionTitulo}) en ${registro.sede} (${registro.aliado}): ${registro.participantesPadres} padres/cuidadores y ${registro.familiasPadron} familias PDI.`,
        null,
      );
    } catch (e) {
      console.warn('[TallerBtfModel] Error en auditoría:', e);
    }

    return { ok: true, registro };
  },

  resumenPorDistrito() {
    return resumenTalleresBtf(this.getAll());
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.TallerBtfModel = TallerBtfModel;
}
