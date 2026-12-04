// Modelo de Beneficiarios (Padrón de Usuarios PDI)
// La fuente única de verdad es la instancia de SurrealDB Cloud. No hay fixtures
// ni espejo en localStorage: el modelo inicia vacío y se llena cuando la capa de
// datos (core/db.js) hidrata desde la nube. Toda mutación se escribe en la nube
// de forma optimista: la memoria se actualiza aquí y db.js confirma el cambio.
import {
  crearBeneficiario, actualizarBeneficiario, darBajaBeneficiario,
  reactivarBeneficiario, crearTamizaje, actualizarTamizaje, desactivarTamizaje,
  actorLocal,
} from '../core/db.js';
import { borrarCacheSesion } from '../core/snapshot.js';
import { AnemiaCalculator } from '../utils/AnemiaCalculator.js';
import { AnimationEngine } from '../utils/AnimationEngine.js';

export function normalizeBeneficiarioServicios(b) {
  if (!b) return b;
  const rawServicios = Array.isArray(b.servicios) ? b.servicios : null;
  const normalized = new Set();
  const lowerEstrategia = (b.estrategia || "").toLowerCase();

  // La estrategia es una lista y de ella salen los servicios. Es la fuente mas
  // fiel: el valor "Mixto (Desayuno + Casita)" ya no existe.
  if (Array.isArray(b.estrategias) && b.estrategias.length) {
    b.estrategias.forEach((e) => {
      if (!e) return;
      const low = String(e).toLowerCase();
      if (low.includes("desayuno") || low.includes("lonchera") || low.includes("alimento") || low.includes("nutric")) {
        normalized.add("Desayuno Infantil");
      } else if (low.includes("casita") || low.includes("educativ") || low.includes("refuerzo") || low.includes("escolar") || low.includes("acompañ")) {
        normalized.add("Casita del Saber");
      } else if (low.includes("pastoral") || low.includes("social") || low.includes("asp")) {
        normalized.add("Área Social Pastoral");
      } else {
        normalized.add(e);
      }
    });
  }

  if (rawServicios !== null) {
    rawServicios.forEach(s => {
      if (!s) return;
      const low = String(s).toLowerCase();
      if (low.includes("desayuno") || low.includes("alimento") || low.includes("nutric") || low.includes("lonchera")) {
        normalized.add("Desayuno Infantil");
      } else if (low.includes("casita") || low.includes("educativ") || low.includes("refuerzo") || low.includes("escolar") || low.includes("acompañ")) {
        normalized.add("Casita del Saber");
      } else if (low.includes("pastoral") || low.includes("social") || low.includes("asp")) {
        normalized.add("Área Social Pastoral");
      } else if (low.includes("mixto")) {
        normalized.add("Desayuno Infantil");
        normalized.add("Casita del Saber");
      } else {
        normalized.add(s);
      }
    });
  }

  // Inferir de estrategia y vulnerabilidad
  if (lowerEstrategia.includes("desayuno") || lowerEstrategia.includes("alimento") || lowerEstrategia.includes("nutric") || lowerEstrategia.includes("lonchera")) {
    normalized.add("Desayuno Infantil");
  }
  if (lowerEstrategia.includes("casita") || lowerEstrategia.includes("educat") || lowerEstrategia.includes("acompañ")) {
    normalized.add("Casita del Saber");
  }
  if (lowerEstrategia.includes("pastoral") || lowerEstrategia.includes("social") || lowerEstrategia.includes("asp")) {
    normalized.add("Área Social Pastoral");
  }
  if (lowerEstrategia.includes("mixto")) {
    normalized.add("Desayuno Infantil");
    normalized.add("Casita del Saber");
  }

  // Si no se asignó ninguno por defecto en datos iniciales
  if (normalized.size === 0) {
    normalized.add("Desayuno Infantil");
  }

  b.servicios = Array.from(normalized);
  return b;
}

function invalidarCacheExpediente(b) {
  const pid = b?._personaId || b?.personaId;
  if (pid) borrarCacheSesion(`expediente:${String(pid).split(':').pop()}`);
}

export const BeneficiarioModel = {
  _data: null,
  _retirados: [],

  init() {
    // Sin conexión aún no hay lista: db.js rehidrata sola al reconectar.
    if (!this._data) this._data = [];
    return this._data;
  },

  /** La capa de datos entrega la lista hidratada de la nube. */
  aplicarDatos(lista) {
    if (!Array.isArray(lista)) return;
    this._data = lista.map(b => normalizeBeneficiarioServicios(b));
  },

  /**
   * Archivo de retirados. Vive aparte de `_data` a propósito: los KPIs, el
   * dashboard y los servicios activos leen getAll() y no deben contarlos.
   */
  aplicarRetirados(lista) {
    this._retirados = Array.isArray(lista)
      ? lista.map(b => normalizeBeneficiarioServicios(b))
      : [];
  },

  getRetirados() {
    return this._retirados;
  },

  getRetiradoById(id) {
    return this._retirados.find(b => String(b.id) === String(id) || b.id === Number(id)) || null;
  },

  getRetiradoByCodigo(codigo) {
    const clean = String(codigo || "").trim().toLowerCase();
    if (!clean) return null;
    return this._retirados.find(b => String(b.codigo || "").toLowerCase() === clean) || null;
  },

  /**
   * Clave estable del archivo: el id canónico de persona. El código y el id
   * numérico pueden repetirse entre activos y retirados.
   */
  getRetiradoByPersonaId(personaId) {
    const clean = String(personaId || "").trim();
    if (!clean) return null;
    return this._retirados.find(b => String(b._personaId || "") === clean) || null;
  },

  getAll() {
    if (!this._data) this.init();
    return this._data;
  },

  getById(id) {
    const list = this.getAll();
    return list.find(b => String(b.id) === String(id) || b.id === Number(id)) || null;
  },

  getByCodigo(codigo) {
    if (!codigo) return null;
    const list = this.getAll();
    const clean = codigo.trim().toLowerCase();
    return list.find(b => (b.codigo || "").toLowerCase() === clean) || null;
  },

  /**
   * Alta de usuario: se crea en memoria para la vista y se escribe en la nube
   * (persona + inscripción + apoderado + tamizaje inicial). Si la nube
   * rechaza, db.js notifica el error y la próxima hidratación realinea los
   * estados; no se toca ningun almacen local.
   */
  async add(nuevoUsuario, actor = null) {
    const list = this.getAll();
    normalizeBeneficiarioServicios(nuevoUsuario);
    list.unshift(nuevoUsuario);

    let res = null;
    try {
      res = await crearBeneficiario(nuevoUsuario, actor || actorLocal());
    } catch (error) {
      console.error("[PDI] Alta de usuario rechazada:", error);
    }

    if (!res) {
      const indice = list.indexOf(nuevoUsuario);
      if (indice !== -1) list.splice(indice, 1);
      return null;
    }

    // El codigo con el formato del programa lo asigna la base; el de memoria
    // era provisional.
    if (res.codigo) nuevoUsuario.codigo = res.codigo;
    return nuevoUsuario;
  },

  /**
   * Actualización que espera la confirmación de la nube. La usa el expediente:
   * si la escritura falla, el modelo no reemplaza el registro y la vista no
   * muestra un éxito falso. Las actualizaciones secundarias (fotos, servicios)
   * siguen usando `update` para no bloquear la interfaz.
   */
  async updateConfirmado(id, updatedData, actor = null) {
    const list = this.getAll();
    const idx = list.findIndex(b => String(b.id) === String(id) || b.id === Number(id));
    if (idx === -1) return null;

    const previo = list[idx];
    const actualizado = normalizeBeneficiarioServicios({ ...previo, ...updatedData });
    actualizado._actor = actor || actorLocal();
    const ok = await actualizarBeneficiario(actualizado);
    if (!ok) return null;

    list[idx] = actualizado;
    invalidarCacheExpediente(actualizado);
    AnimationEngine.marcarCambio(actualizado.id);
    return actualizado;
  },

  /**
   * Devuelve el registro a una copia anterior. La usa "Cancelar Edición" para
   * descartar los cambios que no llegaron a confirmarse en la nube.
   */
  restaurar(id, respaldo) {
    if (!respaldo) return null;
    const list = this.getAll();
    const idx = list.findIndex(b => String(b.id) === String(id) || b.id === Number(id));
    if (idx === -1) return null;

    const restaurado = normalizeBeneficiarioServicios(structuredClone(respaldo));
    list[idx] = restaurado;
    return restaurado;
  },

  update(id, updatedData) {
    const list = this.getAll();
    const idx = list.findIndex(b => String(b.id) === String(id) || b.id === Number(id));
    if (idx !== -1) {
      const previo = list[idx];
      const actualizado = normalizeBeneficiarioServicios({ ...previo, ...updatedData });
      list[idx] = actualizado;
      actualizarBeneficiario(actualizado);
      return actualizado;
    }
    return null;
  },

  /**
   * Nueva prueba de hemoglobina para el historial del usuario (append-only).
   * Optimista: la fila entra en memoria al instante y los valores vigentes
   * (hb/peso/talla/anemia) pasan a ser los de esta prueba; db.js escribe en la
   * nube. Devuelve la fila cuando la nube confirma y null si la rechaza, en
   * cuyo caso deshace el cambio optimista. No se edita ni anula ningún
   * tamizaje previo.
   */
  async registrarTamizaje(id, prueba) {
    const b = this.getById(id);
    if (!b || prueba.hb == null) return null;
    const fila = {
      _tamizajeId: '', // el id canonico lo asigna la nube y lo trae la hidratacion
      fecha: prueba.fecha ? `${prueba.fecha}T12:00:00Z` : new Date().toISOString(),
      hb: prueba.hb,
      hbAjustada: null,
      peso: prueba.peso ?? null,
      talla: prueba.talla ?? null,
      resultado: prueba.resultado || '',
      anemia: prueba.anemia || '',
    };
    const previo = { hb: b.hb, peso: b.peso, talla: b.talla, anemia: b.anemia };
    if (!Array.isArray(b.tamizajes)) b.tamizajes = [];
    b.tamizajes.unshift(fila);
    b.hb = prueba.hb;
    if (prueba.peso != null) b.peso = prueba.peso;
    if (prueba.talla != null) b.talla = prueba.talla;
    b.anemia = prueba.anemia;
    // El id canonico de la hidratacion reemplazara a _tamizajeId '' despues.
    const ok = await crearTamizaje({
      _personaId: b._personaId,
      _inscripcionId: b._inscripcionId,
      _sedeRawId: b._sedeRawId,
      fecha: prueba.fecha,
      hb: prueba.hb,
      peso: prueba.peso,
      talla: prueba.talla,
      resultado: prueba.resultado,
      anemia: prueba.anemia,
    });
    // El id canonico viaja con la respuesta del CREATE; la hidratacion lo
    // volveria a confirmar, pero la fila ya puede ofrecer "Desactivar".
    if (!ok) {
      const pos = b.tamizajes.indexOf(fila);
      if (pos !== -1) b.tamizajes.splice(pos, 1);
      b.hb = previo.hb;
      b.peso = previo.peso;
      b.talla = previo.talla;
      b.anemia = previo.anemia;
      return null;
    }
    if (typeof ok === 'string') fila._tamizajeId = ok;
    return fila;
  },

  /**
   * Guarda la antropometría editada desde el expediente en el tamizaje
   * vigente. Si el usuario no tenía ninguno, crea la primera medición (solo
   * cuando hay hemoglobina, que es el dato que define el registro).
   */
  async actualizarAntropometria(id, datos) {
    const b = this.getById(id);
    if (!b || !datos) return null;

    if (b._tamizajeId) {
      const ok = await actualizarTamizaje(b._tamizajeId, datos);
      if (!ok) return null;
    } else {
      if (datos.hb == null) return null;
      const creado = await crearTamizaje({
        _personaId: b._personaId,
        _inscripcionId: b._inscripcionId,
        _sedeRawId: b._sedeRawId,
        hb: datos.hb,
        peso: datos.peso,
        talla: datos.talla,
        anemia: datos.anemia,
        resultado: datos.resultado,
      });
      if (!creado) return null;
      if (typeof creado === 'string') b._tamizajeId = creado;
    }

    if (datos.peso != null) b.peso = datos.peso;
    if (datos.talla != null) b.talla = datos.talla;
    if (datos.hb != null) b.hb = datos.hb;
    if (datos.anemia) b.anemia = datos.anemia;
    return true;
  },

  /**
   * Desactiva una prueba del historial (soft delete por id canonico). La fila
   * sale de memoria al instante y los valores vigentes (hb/peso/talla/anemia)
   * pasan a los de la prueba activa mas reciente restante; si no queda ninguna
   * quedan en null (se pintan vacios). Devuelve la fila cuando la nube
   * confirma y null si la rechaza, restaurando el estado anterior. El motivo lo
   * registra la vista en la bitacora: aqui solo se saca la fila del historial.
   */
  async desactivarTamizaje(id, tamId) {
    const b = this.getById(id);
    if (!b || !tamId || !Array.isArray(b.tamizajes)) return null;
    const idx = b.tamizajes.findIndex(t => String(t._tamizajeId || '') === String(tamId));
    if (idx === -1) return null;
    const previo = { hb: b.hb, peso: b.peso, talla: b.talla, anemia: b.anemia };
    const fuera = b.tamizajes[idx];
    b.tamizajes.splice(idx, 1);
    const vigente = b.tamizajes[0] || null;
    b.hb = vigente ? vigente.hb : null;
    b.peso = vigente && vigente.peso != null ? vigente.peso : null;
    b.talla = vigente && vigente.talla != null ? vigente.talla : null;
    b.anemia = vigente ? vigente.anemia : null;
    const ok = await desactivarTamizaje(tamId);
    if (!ok) {
      b.tamizajes.splice(idx, 0, fuera);
      b.hb = previo.hb;
      b.peso = previo.peso;
      b.talla = previo.talla;
      b.anemia = previo.anemia;
      return null;
    }
    return fuera;
  },

  /**
   * Baja del padrón. La Ley 29733 prohibe el borrado físico: en memoria se
   * retira de la vista y en la nube la inscripción pasa a Retirado.
   *
   * Devuelve una promesa: la vista debe esperar la confirmación de la nube
   * antes de auditar y redirigir. Si la escritura falla, el usuario vuelve a
   * la lista para que la pantalla no muestre una baja que no ocurrió.
   */
  async delete(idOCodigo, actor = null) {
    const list = this.getAll();
    const idx = list.findIndex(b =>
      String(b.id) === String(idOCodigo)
      || b.id === Number(idOCodigo)
      || String(b.codigo || "") === String(idOCodigo));
    if (idx === -1) return false;
    const removed = list.splice(idx, 1)[0];
    removed._actor = actor || actorLocal();
    const bajaOk = await darBajaBeneficiario(removed);
    if (!bajaOk) {
      list.splice(idx, 0, removed);
      return false;
    }
    // El archivo se actualiza al momento; la hidratación confirmará la fecha y
    // el estado reales. La sede estaba operativa cuando se dio la baja.
    this._retirados = [{ ...removed, estado: 'Inactivo', sedeActiva: true }, ...this._retirados];
    invalidarCacheExpediente(removed);
    AnimationEngine.marcarCambio(removed.id);
    return true;
  },

  /**
   * Devuelve al usuario al padrón desde el archivo de retirados. Vuelve como
   * Activo y conserva su inscripción, sede y servicio. La vista valida antes
   * que la sede y el servicio sigan operativos.
   */
  async reactivar(idOCodigo, motivo = 'Reactivación administrativa', actor = null, datos = null) {
    const item = this.getRetiradoById(idOCodigo) || this.getRetiradoByCodigo(idOCodigo);
    if (!item) return false;
    item._actor = actor || actorLocal();
    const ok = await reactivarBeneficiario(item, motivo, datos);
    if (!ok) return false;
    const reactivado = { ...item, estado: 'Activo', sedeActiva: true };
    const clave = String(reactivado.codigo || reactivado.id);
    const list = this.getAll();
    // El código es la clave estable: los ids numéricos pueden repetirse entre
    // el archivo y el padrón activo.
    if (!list.some(b => String(b.codigo || b.id) === clave)) list.push(reactivado);
    this._retirados = this._retirados.filter(b => String(b.codigo || b.id) !== clave);
    invalidarCacheExpediente(reactivado);
    AnimationEngine.marcarCambio(reactivado.id);
    return true;
  },

  /** Reemplaza un registro con la versión puntual traída de la nube. */
  reemplazarDesdeNube(datos) {
    if (!datos) return null;
    const pid = String(datos._personaId || datos.personaId || '').split(':').pop();
    const list = this.getAll();
    const coincide = (b) => String(b._personaId || '').split(':').pop() === pid
      || String(b.id) === String(datos.id)
      || (datos.codigo && String(b.codigo) === String(datos.codigo));
    const indices = list.map((b, i) => (coincide(b) ? i : -1)).filter(i => i >= 0);
    if (!indices.length) return null;
    // Campos calculados de tablas que pueden faltar en una respuesta antigua
    // de /api/expediente. Un dato vacío no debe borrar el que ya está en el
    // modelo mientras el despliegue se propaga.
    const derivados = [
      "asistencia", "canastaEntregada", "canastaDetalle", "canastas",
      "orientacionFamiliar", "orientacionDetalle", "orientaciones",
      "kits", "entregasMaterial", "vulnerabilidad", "consentimientos",
    ];
    let normalizado = null;
    indices.forEach((i) => {
      const fusion = { ...list[i], ...datos };
      for (const campo of derivados) {
        const nuevo = datos[campo];
        const viejo = list[i][campo];
        const nuevoVacio = nuevo === undefined || nuevo === null || nuevo === ""
          || (Array.isArray(nuevo) && nuevo.length === 0);
        const viejoVacio = viejo === undefined || viejo === null || viejo === ""
          || (Array.isArray(viejo) && viejo.length === 0);
        if (nuevoVacio && !viejoVacio) fusion[campo] = viejo;
      }
      normalizado = normalizeBeneficiarioServicios(fusion);
      list[i] = normalizado;
    });
    return normalizado;
  },

  search(query) {
    const list = this.getAll();
    if (!query || query.trim() === "") return list;
    const q = query.toLowerCase().trim();
    return list.filter(b =>
      b.nombres.toLowerCase().includes(q) ||
      b.apellidos.toLowerCase().includes(q) ||
      b.codigo.toLowerCase().includes(q) ||
      b.dni.includes(q) ||
      b.distrito.toLowerCase().includes(q) ||
      b.sede.toLowerCase().includes(q)
    );
  },

  getStats(filtroSede = null) {
    let list = this.getAll();
    if (filtroSede && filtroSede !== 'all') {
      const q = String(filtroSede).toLowerCase();
      list = list.filter(b => (b.sede && b.sede.toLowerCase().includes(q)) || (b.distrito && b.distrito.toLowerCase().includes(q)));
    }
    const total = list.length;
    const clase = (b) => AnemiaCalculator.normalizar(b && b.anemia);
    const normales = list.filter(b => clase(b) === "Normal").length;
    const riesgo = list.filter(b => clase(b) === "En riesgo").length;
    const leves = list.filter(b => clase(b) === "Leve").length;
    const moderadas = list.filter(b => clase(b) === "Moderada" || clase(b) === "Severa").length;

    // La clasificación clínica se reparte entre quienes tienen hemoglobina
    // medida, no entre todo el padrón: los no tamizados no pertenecen a
    // ninguna banda y no deben inflar el denominador.
    const tamizados = list.filter(b => b.hb !== null && b.hb !== undefined && b.hb !== "").length;
    const pctNormal = tamizados > 0 ? Math.round((normales / tamizados) * 100) : 0;
    const pctRiesgo = tamizados > 0 ? Math.round((riesgo / tamizados) * 100) : 0;
    const pctLeve = tamizados > 0 ? Math.round((leves / tamizados) * 100) : 0;
    const pctMod = tamizados > 0 ? Math.round((moderadas / tamizados) * 100) : 0;
    const totalAnemia = leves + moderadas;
    const pctTotalAnemia = tamizados > 0 ? Math.round((totalAnemia / tamizados) * 100) : 0;

    const comasCount = list.filter(b => b.distrito === "Comas").length;
    const carabaylloCount = list.filter(b => b.distrito === "Carabayllo").length;

    // Tamizado CREAL real: usuario con dosaje de Hb registrado (valor, no vacio).
    // `sinTamizaje` permite declarar la base clínica sin esconder a nadie.

    return {
      total,
      tamizados,
      sinTamizaje: total - tamizados,
      normales,
      riesgo,
      leves,
      moderadas,
      totalAnemia,
      pctTotalAnemia,
      pctNormal,
      pctRiesgo,
      pctLeve,
      pctMod,
      comasCount,
      carabaylloCount
    };
  }
};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.BeneficiarioModel = BeneficiarioModel;
}
