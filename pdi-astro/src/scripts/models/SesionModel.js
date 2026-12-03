// ===========================================================================
//  Modelo: sesiones A6 del voluntariado
// ===========================================================================
//  La fuente única es la nube (`sesion` + `sesion_asistencia`). No hay
//  fixtures: si la lectura falla, el modelo guarda el error y la vista lo
//  muestra en vez de fingir que no hay sesiones.
// ===========================================================================
import { fetchSesiones, crearSesion } from '../core/db.js';

export const SesionModel = {
  _data: [],
  _error: "",

  init() {
    if (!Array.isArray(this._data)) this._data = [];
  },

  aplicarDatos(lista) {
    this._data = Array.isArray(lista) ? lista : [];
  },

  /** Carga las sesiones de la nube. Devuelve la lista aunque haya error. */
  async cargar() {
    const res = await fetchSesiones();
    this._error = res?.ok ? "" : (res?.error || "No se pudieron cargar las sesiones.");
    this.aplicarDatos(res?.datos);
    return this._data;
  },

  getError() {
    return this._error;
  },

  getAll() {
    if (!Array.isArray(this._data)) this.init();
    return [...this._data];
  },

  /** Sesiones en las que participó una voluntaria, por su código. */
  getDeVoluntario(codigo) {
    const buscado = String(codigo || "").trim();
    if (!buscado) return [];
    return this._data.filter((sesion) =>
      (sesion.asistentes || []).some((a) => String(a.codigo || "") === buscado),
    );
  },

  contarDeVoluntario(codigo) {
    return this.getDeVoluntario(codigo).length;
  },

  /** Temas únicos cursados; conserva el orden de la sesión más reciente. */
  tematicasDeVoluntario(codigo) {
    const vistas = new Set();
    const temas = [];
    for (const sesion of this.getDeVoluntario(codigo)) {
      const tema = String(sesion.tematica || "").trim();
      if (!tema || vistas.has(tema)) continue;
      vistas.add(tema);
      temas.push(tema);
    }
    return temas;
  },

  /** Canastas donadas en las sesiones de una voluntaria (métrica A6). */
  canastasDeVoluntario(codigo) {
    return this.getDeVoluntario(codigo)
      .reduce((total, sesion) => total + (Number(sesion.canastasDonadas) || 0), 0);
  },

  stats() {
    return {
      total: this._data.length,
      canastas: this._data.reduce(
        (total, sesion) => total + (Number(sesion.canastasDonadas) || 0),
        0,
      ),
    };
  },

  async crear(datos) {
    const res = await crearSesion(datos);
    if (!res?.ok) return res || { ok: false, error: "No se pudo guardar la sesión." };
    await this.cargar();
    return { ok: true };
  },
};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.SesionModel = SesionModel;
}
