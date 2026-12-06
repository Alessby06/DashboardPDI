import { attrsDe } from '../core/inlineCall.js';
// Vista: Padrón de Usuarios
import { crear as crearFiltros } from "../utils/Filters.js";
import { crearStore } from "../utils/FilterStore.js";
import { Responsive } from "../utils/Responsive.js";
import { AnimationEngine } from "../utils/AnimationEngine.js";
import { escapar, escaparEnManejador } from "../utils/HtmlHelper.js";
import { Dropdown } from "../utils/Dropdown.js";
import { initSortMenu } from "../ui/SortMenu.js";
import { SEDES_NOMBRES } from "../core/catalogos.js";
import { iconHtml } from '../../data/iconos.js';
import { avatarHtml } from "../utils/Avatar.js";
import { claseLineaServicio, nombreServicioVisible, MODALIDADES, SEGUROS } from "../../data/opcionesBeneficiario.js";
import { BeneficiarioModel } from "../models/BeneficiarioModel.js";
import { AuditModel } from "../models/AuditModel.js";
import { ToastView } from "./ToastView.js";
import { confirmar } from "../ui/confirmacion.js";
import { fetchExpediente } from "../core/db.js";
import { guardarCacheSesion, leerCacheSesion, TTL } from "../core/snapshot.js";
import {
  animarFilas,
  animarTarjetas,
  movimientoReducido,
  prepararFilas,
  prepararTarjetas,
} from "../utils/FlipTabla.js";
// Qué filtros del padrón viajan en la URL, con qué valores y cuáles son los
// defectos. La lista de valores no se inventa: es la misma que admiten los
// desplegables de padron.html. Si algún día se añade un filtro
// aquí, hay que añadirlo también a padron.html, o el enlace que comparta
// alguien no reproducirá lo que veía.
const FILTROS_PADRON = {
  q:         { valor: "" },
  estrategia: { valor: [], valores: ["desayuno", "lonchera", "casita"], multiple: true },
  sede:      { valor: [], valores: [...SEDES_NOMBRES], multiple: true },
  anemia:    { valor: [], valores: ["Normal", "Leve", "Moderada"], multiple: true },
  edadModo:  { valor: "all", valores: ["all", "exacta", "rango"] },
  edadValor: { valor: null, numeros: { min: 0, max: 18 } },
  edadMin:   { valor: 0, numeros: { min: 0, max: 18 } },
  edadMax:   { valor: 18, numeros: { min: 0, max: 18 } },
  vista:     { valor: "activos", valores: ["activos", "archivo"] },
  sexo:      { valor: "all", valores: ["all", "M", "F"] },
  modalidad: { valor: "all", valores: ["all", ...MODALIDADES.map((m) => m.valor)] },
  seguro:    { valor: "all", valores: ["all", ...SEGUROS.map((s) => s.valor)] },
  pagina:    { valor: 1, numeros: { min: 1, max: 1000 } },
  tam:       { valor: 20, numeros: { min: 5, max: 50 } },
};

const FACETAS_PADRON = {
  estrategia: { tipo: "multi", opciones: FILTROS_PADRON.estrategia.valores, defecto: [] },
  sede: { tipo: "multi", opciones: FILTROS_PADRON.sede.valores, defecto: [] },
  anemia: { tipo: "multi", opciones: FILTROS_PADRON.anemia.valores, defecto: [] },
  sexo: { tipo: "single", opciones: FILTROS_PADRON.sexo.valores, defecto: "all" },
  modalidad: { tipo: "single", opciones: FILTROS_PADRON.modalidad.valores, defecto: "all" },
  seguro: { tipo: "single", opciones: FILTROS_PADRON.seguro.valores, defecto: "all" },
};

export const BeneficiariosView = {
  _allBeneficiarios: [],
  _filteredBeneficiarios: [],
  _currentPage: 1,
  _sortKey: 'actualizado',
  _sortDir: 'desc',
  _sortMenu: null,
  _pageSize: 20,
  _searchQuery: "",
  _filterEstrategia: [], // array de estrategias seleccionadas (vacío = todas)
  _filterSede: [],     // array de sedes seleccionadas (vacío = todas)
  _filterAnemia: [],   // array de anemias seleccionadas (vacío = todos)
  _filterEdadModo: "all", // "all" | "exacta" | "rango"
  _filterEdadExacta: null, // number 0-18 o null
  _filterEdadRango: { min: 0, max: 18 },
  _vista: "activos", // "activos" | "archivo"
  _eliminando: false,
  _filterSexo: "all",   // "all" | "M" | "F"
  _filterModalidad: "all",
  _filterSeguro: "all",
  _haEntrado: false,
  _lastRenderSerial: "",
  // Tarjetas del padrón que el usuario dejó abiertas. Vive aquí y no en el DOM
  // porque cada rehidratación (un evento LIVE de otra persona, por ejemplo)
  // reconstruye las tarjetas: sin este registro, la ficha abierta se cerraba
  // sola mientras se estaba leyendo.
  _expandidos: new Set(),

  reiniciarEntrada() {
    this._haEntrado = false;
    this._lastRenderSerial = "";
    this._filtrosLeidos = false;
    this._expandidos.clear();
  },

  // Controlador de filtros en la URL. Se crea la primera vez porque el objeto
  // es un singleton de modulo: crearlo arriba del todo exigiria que window
  // existiera al cargarlo, y en la prueba de grafos se importa sin DOM.
  _filtros: null,

  // Estado de las facetas. Es la fuente de verdad: los campos _filter* son su
  // espejo para el resto de la vista (render, persistencia y contadores).
  _store: null,

  _obtenerStore() {
    if (!this._store) {
      this._store = crearStore(FACETAS_PADRON);
    }
    return this._store;
  },

  /** Copia el estado del store a los campos que usa el resto de la vista. */
  _espejarStore() {
    const s = this._obtenerStore().instantanea();
    this._filterEstrategia = s.estrategia;
    this._filterSede = s.sede;
    this._filterAnemia = s.anemia;
    this._filterSexo = s.sexo;
    this._filterModalidad = s.modalidad;
    this._filterSeguro = s.seguro;
  },

  // El estado de la URL se lee una sola vez por carga. Sin este guardia,
  // publicarRefresco() vuelve a pintar la vista despues de cada guardado y
  // releeria la URL, pisando lo que la persona acaba de filtrar a mano.
  _filtrosLeidos: false,

  _obtenerFiltros() {
    if (!this._filtros) {
      this._filtros = crearFiltros(FILTROS_PADRON);
    }
    return this._filtros;
  },

  /**
   * Vuelca el estado de filtrado actual a la barra de direcciones.
   *
   * Se llama desde todos los metodos publicos que cambian un filtro. Escriben
   * el estado completo, no un trozo, porque un filtro de este patron casi
   * siempre viene con un resets de pagina: si solo se escribiera la clave que
   * cambia, la pagina 7 se quedaria colgada en la URL al filtrar.
   *
   * @param {Object} [extra]  Valores que ganan a los del estado. Lo usa el
   *   buscador para escribir el texto tal como se escribio, con su capitalizacion,
   *   en vez de la version normalizada que se usa para comparar.
   */
  _persistirFiltros(extra) {
    this._obtenerFiltros().escribir({
      q: this._searchQuery,
      estrategia: this._filterEstrategia,
      sede: this._filterSede,
      anemia: this._filterAnemia,
      edadModo: this._filterEdadModo,
      edadValor: this._filterEdadExacta,
      edadMin: this._filterEdadRango.min,
      edadMax: this._filterEdadRango.max,
      vista: this._vista,
      sexo: this._filterSexo,
      modalidad: this._filterModalidad,
      seguro: this._filterSeguro,
      pagina: this._currentPage,
      tam: this._pageSize,
      ...(extra || {}),
    });
  },

  /**
   * Toma el estado de filtrado de la URL y lo refleja en los controles.
   *
   * Se ejecuta antes de applyFilters, y por eso actualiza la interfaz a mano en
   * vez de llamar a los selectX()/setEdadExacta() de la vista: esos metodos
   * terminan en applyFilters(), y llamarlos aqui filtraria contra una lista
   * todavia vacia.
   *
   * Solo la primera vez: ver el guardia _filtrosLeidos.
   */
  _leerFiltrosDeURL() {
    if (this._filtrosLeidos) return;
    this._filtrosLeidos = true;

    const f = this._obtenerFiltros().leer();

    this._searchQuery = (f.q || "").toLowerCase();
    this._obtenerStore().cargar({
      estrategia: f.estrategia || f.servicio || [],
      sede: f.sede,
      anemia: f.anemia,
      sexo: f.sexo,
      modalidad: f.modalidad,
      seguro: f.seguro,
    });
    this._espejarStore();
    // El archivo solo se abre para dirección. Una URL compartida no puede
    // saltarse el permiso: cae en la vista operativa.
    this._vista = f.vista === "archivo" && this._puedeVerArchivo() ? "archivo" : "activos";
    this._filterEdadModo = f.edadModo;
    this._filterEdadExacta = f.edadValor;
    this._currentPage = f.pagina;
    this._pageSize = f.tam;

    // Una URL puede pedir min=14 y max=3, porque los dos parametros se
    // acotan por separado. Aqui se ordenan, porque un rango invertido no
    // significa nada.
    const min = f.edadMin;
    const max = f.edadMax;
    this._filterEdadRango = { min: Math.min(min, max), max: Math.max(min, max) };

    const input = document.getElementById("inputPadronSearch");
    if (input) input.value = f.q;
    const clearBtn = document.getElementById("btnPadronSearchClear");
    if (clearBtn) clearBtn.style.display = f.q ? "flex" : "none";

    this._updateEstrategiaDropdownUI();
    this._updateSedeDropdownUI();
    this._updateAnemiaDropdownUI();
    this._updateEdadUI();
    this._updateSexoDropdownUI();
    this._updateModalidadDropdownUI();
    this._updateSeguroDropdownUI();
  },

  init(beneficiarios) {
    this._allBeneficiarios = beneficiarios || [];
    this._leerFiltrosDeURL();
    this._pageSize = this._getEffectivePageSize();
    this._syncPageSizeSelectUI();
    this._enlazarMenuOrden();
    this._enlazarPrecargaExpediente();
    this._enlazarExpedienteDrawer();
    this.applyFilters(false);
    this._abrirExpedienteDesdeUrl();
  },

  /** Precarga la ficha al apuntar a una fila: el clic la encuentra en sessionStorage. */
  _enlazarPrecargaExpediente() {
    if (this._precargaExpedienteLista) return;
    this._precargaExpedienteLista = true;
    let temporizador = null;
    const lanzar = (fila) => {
      clearTimeout(temporizador);
      temporizador = setTimeout(() => {
        const b = BeneficiarioModel.getById(fila.dataset.id);
        const pid = b?._personaId;
        if (!pid) return;
        const clave = `expediente:${String(pid).split(':').pop()}`;
        if (leerCacheSesion(clave, { ttlMs: TTL.expediente })) return;
        fetchExpediente(pid, { inactivo: false })
          .then((datos) => {
            if (datos) guardarCacheSesion(clave, datos, { ttlMs: TTL.expediente, maxBytes: 512000 });
          })
          .catch(() => {});
      }, 140);
    };
    document.addEventListener("pointerover", (e) => {
      const fila = e.target?.closest?.("tr[data-id], .mobile-card-item[data-id]");
      if (fila) lanzar(fila);
    });
    document.addEventListener("focusin", (e) => {
      const fila = e.target?.closest?.("tr[data-id], .mobile-card-item[data-id]");
      if (fila) lanzar(fila);
    });
    document.addEventListener("pointerout", () => clearTimeout(temporizador));
  },

  /**
   * El ojo de escritorio y el CTA de la tarjeta móvil apuntan al expediente.
   * En captura porque el CTA móvil lleva un stopPropagation inline.
   */
  _enlazarExpedienteDrawer() {
    if (this._expedienteDrawerListo) return;
    this._expedienteDrawerListo = true;
    document.addEventListener("click", (evento) => {
      const enlace = evento.target?.closest?.('a[href^="/expediente?"]');
      if (!enlace || !enlace.closest("#view-beneficiarios")) return;
      if (evento.defaultPrevented || evento.button !== 0
        || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
      evento.preventDefault();
      void this._abrirExpedienteDrawer(enlace.getAttribute("href"), enlace);
    }, true);
  },

  async _abrirExpedienteDrawer(href, disparador = null, navegarSiFalla = true) {
    if (!href) return;
    try {
      const { ExpedienteView } = await import("../views/ExpedienteView.js");
      if (ExpedienteView.abrirEnDrawer(href, disparador)) return;
    } catch (error) {
      // Si el módulo no carga, el enlace sigue siendo la salida.
    }
    if (navegarSiFalla) {
      window.location.href = href;
      return;
    }
    // Un enlace compartido roto no debe entrar en bucle de redirects.
    const url = new URL(window.location.href);
    ["expediente", "id", "codigo", "persona", "archivo"].forEach((clave) => url.searchParams.delete(clave));
    window.history.replaceState(window.history.state, "", url.toString());
  },

  /** Abre la ficha si la URL viene de un enlace compartido o del redirect. */
  _abrirExpedienteDesdeUrl() {
    if (this._autoExpedienteHecho) return;
    const params = new URLSearchParams(window.location.search);
    const exp = params.get("expediente");
    const persona = params.get("persona");
    const codigo = params.get("codigo");
    const id = params.get("id");
    if (!exp && !persona && !codigo && !id) return;

    // La URL puede llegar antes que la hidratación; se reintenta en el
    // siguiente render en vez de borrar el enlace compartido.
    const activos = BeneficiarioModel.getAll() || [];
    const retirados = BeneficiarioModel.getRetirados?.() || [];
    if (!activos.length && !retirados.length) return;

    this._autoExpedienteHecho = true;
    let href = "";
    if (exp && exp.startsWith("persona:")) {
      href = `/expediente?persona=${encodeURIComponent(exp.slice(8))}&archivo=1`;
    } else if (exp && exp.startsWith("codigo:")) {
      href = `/expediente?codigo=${encodeURIComponent(exp.slice(7))}&archivo=1`;
    } else if (exp) {
      href = `/expediente?id=${encodeURIComponent(exp)}`;
    } else if (persona) {
      href = `/expediente?persona=${encodeURIComponent(persona)}&archivo=1`;
    } else if (codigo) {
      href = `/expediente?codigo=${encodeURIComponent(codigo)}&archivo=1`;
    } else {
      href = `/expediente?id=${encodeURIComponent(id)}`;
    }
    void this._abrirExpedienteDrawer(href, null, false);
  },

  /** Refresca la fila después de guardar en el drawer sin perder filtros. */
  refrescarDesdeExpediente() {
    const lista = BeneficiarioModel.getAll();
    if (Array.isArray(lista) && lista.length) this._allBeneficiarios = lista;
    // El serial de página solo mira id_estado: un nombre editado no lo cambia
    // y el repintado se saltaba la fila. Se invalida a propósito.
    this._lastRenderSerial = "";
    this._pintadoPorPreSwap = null;
    this.applyFilters(false);
  },

  /**
   * Punto de entrada real de esta vista. El punto de entrada de la pagina
   * llama a renderTable() y no a init(), asi que el estado de la URL tiene que
   * leerse tambien aqui.
   */
  renderTable(beneficiarios, forzarAnimacion = false) {
    const esPrimeraEntrada = !this._haEntrado || forzarAnimacion;
    this._haEntrado = true;

    const menuFilterPanel = document.getElementById("menuPadronFilterPanel");
    if (menuFilterPanel && window.innerWidth > 768) {
      menuFilterPanel.removeAttribute("inert");
    }

    this._leerFiltrosDeURL();
    this._pageSize = this._getEffectivePageSize();
    this._enlazarMenuOrden();
    this._enlazarExpedienteDrawer();
    if (beneficiarios) {
      this._allBeneficiarios = beneficiarios;
    }
    this._vigilarVariante();
    this.applyFilters(false, esPrimeraEntrada);
    this._abrirExpedienteDesdeUrl();
  },

  /**
   * Se suscribe una sola vez por carga al cruce del corte de 768 px. Cuando se
   * cruza hay que repintar, porque la variante que estaba vacia es la que pasa
   * a verse: solo se dibuja la que se ve, y no las dos.
   */
  _vigilarVariante() {
    if (this._vigilaVariante) return;
    this._vigilaVariante = true;
    Responsive.alCambiarDeVariante(() => {
      this._pageSize = this._getEffectivePageSize();
      this.applyFilters(false, false);
    });
  },

  _getEffectivePageSize() {
    if (Responsive.esMovil()) {
      return Math.min(20, this._pageSize || 20);
    }
    return Math.min(50, this._pageSize || 20);
  },

  _syncPageSizeSelectUI() {
    const select = document.getElementById("selectPadronPageSize");
    if (select) {
      const isMobile = typeof window !== "undefined" && window.innerWidth <= 768;
      // En móvil, deshabilitar opción 50 y ajustar a 20 si estaba en 50
      const opt50 = select.querySelector('option[value="50"]');
      if (opt50) {
        opt50.disabled = isMobile;
        if (isMobile && select.value === "50") {
          select.value = "20";
          this._pageSize = 20;
        }
      }
      select.value = String(this._pageSize);
    }
  },

  setPageSize(size) {
    const num = parseInt(size, 10);
    const isMobile = typeof window !== "undefined" && window.innerWidth <= 768;
    const maxAllowed = isMobile ? 20 : 50;
    this._pageSize = isNaN(num) ? 20 : Math.min(maxAllowed, Math.max(5, num));
    this._currentPage = 1;
    this._syncPageSizeSelectUI();
    this.applyFilters(false, false);
    this._persistirFiltros();
  },

  goToPage(page) {
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(this._filteredBeneficiarios.length / pageSize));
    this._currentPage = Math.min(totalPages, Math.max(1, page));
    this._renderPagination(this._filteredBeneficiarios.length);
    this._renderCurrentPage(false);
    this._persistirFiltros();
  },

  prevPage() {
    if (this._currentPage > 1) {
      this.goToPage(this._currentPage - 1);
    }
  },

  nextPage() {
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(this._filteredBeneficiarios.length / pageSize));
    if (this._currentPage < totalPages) {
      this.goToPage(this._currentPage + 1);
    }
  },

  filterBySearch(query) {
    this._searchQuery = (query || "").trim().toLowerCase();
    const clearBtn = document.getElementById("btnPadronSearchClear");
    if (clearBtn) {
      clearBtn.style.display = this._searchQuery.length > 0 ? "flex" : "none";
    }
    this.applyFilters();
    // Se escribe el texto tal como se escribio, no _searchQuery: este ultimo va
    // en minusculas y sin espacios, y al recargar el buscador mostraria algo que
    // la persona nunca habia tecleado.
    this._persistirFiltros({ q: query || "" });
  },

  clearSearch() {
    const input = document.getElementById("inputPadronSearch");
    if (input) input.value = "";
    this.filterBySearch("");
  },

  toggleInnerDropdown(dropdownId) {
    Dropdown.alternarInterno(dropdownId);
  },

  toggleEstrategia(val) {
    // La lista de opciones vive en FACETAS_PADRON: marcar la ultima vuelve a
    // "Todas" sin repetir la regla en cada vista.
    this._obtenerStore().alternar("estrategia", val);
    this._espejarStore();
    this._updateEstrategiaDropdownUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  _updateEstrategiaDropdownUI() {
    const isAll = this._filterEstrategia.length === 0;
    const items = document.querySelectorAll("#menuPadronEstrategia .padron-dropdown-item");
    items.forEach(item => {
      const v = item.getAttribute("data-value");
      if (v === "all") {
        item.classList.toggle("selected", isAll);
      } else {
        item.classList.toggle("selected", !isAll && this._filterEstrategia.includes(v));
      }
    });

    const labelEl = document.getElementById("labelPadronEstrategiaSelect");
    if (labelEl) {
      if (isAll) {
        labelEl.textContent = "Todas";
      } else if (this._filterEstrategia.length === 1) {
        // La etiqueta se lee del propio menu, para que no haya dos listas.
        const item = document.querySelector(
          `#menuPadronEstrategia .padron-dropdown-item[data-value="${this._filterEstrategia[0]}"] .padron-item-label`
        );
        labelEl.textContent = item ? item.textContent.trim() : this._filterEstrategia[0];
      } else {
        labelEl.textContent = `${this._filterEstrategia.length} seleccionadas`;
      }
    }
    document.getElementById("dropdownPadronEstrategia")?.classList.toggle("has-active-filter", !isAll);
  },

  toggleSede(val) {
    this._obtenerStore().alternar("sede", val);
    this._espejarStore();
    this._updateSedeDropdownUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  _updateSedeDropdownUI() {
    const isAll = this._filterSede.length === 0;
    const items = document.querySelectorAll("#menuPadronSede .padron-dropdown-item");
    items.forEach(item => {
      const v = item.getAttribute("data-value");
      if (v === "all") {
        item.classList.toggle("selected", isAll);
      } else {
        item.classList.toggle("selected", !isAll && this._filterSede.includes(v));
      }
    });

    const labelEl = document.getElementById("labelPadronSedeSelect");
    if (labelEl) {
      if (isAll) {
        labelEl.textContent = "Todas las Sedes";
      } else if (this._filterSede.length === 1) {
        // La etiqueta con el distrito se lee del propio menu.
        const item = document.querySelector(
          `#menuPadronSede .padron-dropdown-item[data-value="${this._filterSede[0]}"] .padron-item-label`
        );
        labelEl.textContent = item ? item.textContent.trim() : this._filterSede[0];
      } else {
        labelEl.textContent = `${this._filterSede.length} seleccionadas`;
      }
    }
    document.getElementById("dropdownPadronSede")?.classList.toggle("has-active-filter", !isAll);
  },

  toggleAnemia(val) {
    this._obtenerStore().alternar("anemia", val);
    this._espejarStore();
    this._updateAnemiaDropdownUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  _updateAnemiaDropdownUI() {
    const isAll = this._filterAnemia.length === 0;
    const items = document.querySelectorAll("#menuPadronAnemia .padron-dropdown-item");
    items.forEach(item => {
      const v = item.getAttribute("data-value");
      if (v === "all") {
        item.classList.toggle("selected", isAll);
      } else {
        item.classList.toggle("selected", !isAll && this._filterAnemia.includes(v));
      }
    });

    const labelEl = document.getElementById("labelPadronAnemiaSelect");
    if (labelEl) {
      if (isAll) {
        labelEl.textContent = "Todas";
      } else if (this._filterAnemia.length === 1) {
        const a = this._filterAnemia[0];
        labelEl.textContent = a === "Moderada" ? "Mod / Severa" : a;
      } else {
        labelEl.textContent = `${this._filterAnemia.length} seleccionadas`;
      }
    }
    document.getElementById("dropdownPadronAnemia")?.classList.toggle("has-active-filter", !isAll);
  },

  setEdadExacta(val) {
    if (val === "" || val === null || val === undefined) {
      this._filterEdadModo = "all";
      this._filterEdadExacta = null;
      this._filterEdadRango = { min: 0, max: 18 };
      this._updateEdadUI();
      this.applyFilters();
      this._persistirFiltros();
      return;
    }

    const num = parseInt(val, 10);
    if (isNaN(num) || num < 0) {
      this._filterEdadModo = "all";
      this._filterEdadExacta = null;
    } else {
      this._filterEdadModo = "exacta";
      this._filterEdadExacta = Math.min(18, Math.max(0, num));
      // Al usar edad específica, reseteamos el rango a 0-18
      this._filterEdadRango = { min: 0, max: 18 };
    }
    this._updateEdadUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  syncEdadRango(handle, val) {
    let num = parseInt(val, 10);
    if (isNaN(num)) num = handle === "min" ? 0 : 18;
    num = Math.min(18, Math.max(0, num));

    let min = this._filterEdadRango.min;
    let max = this._filterEdadRango.max;

    if (handle === "min") {
      min = num;
      if (min > max) {
        max = min;
        const maxInput = document.getElementById("sliderPadronEdadMax");
        if (maxInput) maxInput.value = max;
      }
    } else if (handle === "max") {
      max = num;
      if (max < min) {
        min = max;
        const minInput = document.getElementById("sliderPadronEdadMin");
        if (minInput) minInput.value = min;
      }
    }

    this._filterEdadRango = { min, max };
    // Al usar rango, borramos el dígito de edad específica
    this._filterEdadExacta = null;
    const numInput = document.getElementById("numPadronEdad");
    if (numInput) numInput.value = "";

    if (min === 0 && max === 18) {
      this._filterEdadModo = "all";
    } else {
      this._filterEdadModo = "rango";
    }

    this._updateEdadUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  clearEdad() {
    this._filterEdadModo = "all";
    this._filterEdadExacta = null;
    this._filterEdadRango = { min: 0, max: 18 };
    const numInput = document.getElementById("numPadronEdad");
    if (numInput) numInput.value = "";
    this._updateEdadUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  _updateEdadUI() {
    const btnTodas = document.getElementById("btnPadronEdadTodas");
    const numInput = document.getElementById("numPadronEdad");
    const sliderMin = document.getElementById("sliderPadronEdadMin");
    const sliderMax = document.getElementById("sliderPadronEdadMax");
    const highlight = document.getElementById("sliderPadronEdadHighlight");
    const labelSlider = document.getElementById("labelPadronEdadSliderVal");

    const isAll = this._filterEdadModo === "all";
    if (btnTodas) btnTodas.classList.toggle("active", isAll);

    if (this._filterEdadModo === "exacta") {
      if (numInput && this._filterEdadExacta !== null) numInput.value = this._filterEdadExacta;
      if (sliderMin) sliderMin.value = 0;
      if (sliderMax) sliderMax.value = 18;
      if (highlight) {
        highlight.style.left = "0%";
        highlight.style.right = "0%";
      }
      if (labelSlider) labelSlider.textContent = "0 a 18 años";
    } else if (this._filterEdadModo === "rango") {
      if (numInput) numInput.value = "";
      const { min, max } = this._filterEdadRango;
      if (sliderMin) sliderMin.value = min;
      if (sliderMax) sliderMax.value = max;
      if (highlight) {
        const leftPct = (min / 18) * 100;
        const rightPct = 100 - (max / 18) * 100;
        highlight.style.left = `${leftPct}%`;
        highlight.style.right = `${rightPct}%`;
      }
      if (labelSlider) {
        labelSlider.textContent = min === max ? `Exactamente ${min} años` : `${min} a ${max} años`;
      }
    } else { // "all"
      if (numInput) numInput.value = "";
      if (sliderMin) sliderMin.value = 0;
      if (sliderMax) sliderMax.value = 18;
      if (highlight) {
        highlight.style.left = "0%";
        highlight.style.right = "0%";
      }
      if (labelSlider) labelSlider.textContent = "0 a 18 años";
    }

    const labelSelect = document.getElementById("labelPadronEdadSelect");
    const dropdownEdad = document.getElementById("dropdownPadronEdad");
    if (labelSelect) {
      if (isAll) {
        labelSelect.textContent = "Todas";
        dropdownEdad?.classList.remove("has-active-filter");
      } else if (this._filterEdadModo === "exacta") {
        labelSelect.textContent = `${this._filterEdadExacta} años`;
        dropdownEdad?.classList.add("has-active-filter");
      } else if (this._filterEdadModo === "rango") {
        const { min, max } = this._filterEdadRango;
        labelSelect.textContent = min === max ? `${min} años` : `${min} a ${max} a.`;
        dropdownEdad?.classList.add("has-active-filter");
      }
    }
  },

  /** Roles que pueden consultar el archivo de usuarios desactivados. */
  _puedeVerArchivo() {
    try {
      const rol = localStorage.getItem("pdi_active_role");
      return rol === "coord" || rol === "admin";
    } catch {
      return false;
    }
  },

  /** Cambia entre el padrón operativo y el archivo de desactivados. */
  cambiarVista(vista) {
    const destino = vista === "archivo" && this._puedeVerArchivo() ? "archivo" : "activos";
    if (destino === this._vista || this._cambiandoVista) return;

    const contenedores = [
      document.querySelector("#cardPadronBeneficiarios .table-container"),
      document.getElementById("mobileCardsBeneficiarios"),
    ].filter(Boolean);

    const aplicar = () => {
      this._vista = destino;
      this._currentPage = 1;
      this._persistirFiltros();
      // El contenedor ya lleva la transición de vista; las filas no repiten.
      this._animacionVista = true;
      this.applyFilters();
      this._animacionVista = false;
    };

    if (!contenedores.length || movimientoReducido()) {
      aplicar();
      return;
    }

    const dir = destino === "archivo" ? 1 : -1;
    const easing = "cubic-bezier(0.23, 1, 0.32, 1)";
    this._cambiandoVista = true;

    const salidas = contenedores.map((c) => c.animate(
      [
        { opacity: 1, transform: "translateX(0)" },
        { opacity: 0, transform: `translateX(${-16 * dir}px)` },
      ],
      { duration: 120, easing, fill: "forwards" },
    ));

    Promise.all(salidas.map((a) => a.finished))
      .then(() => {
        salidas.forEach((a) => a.cancel());
        aplicar();
        contenedores.forEach((c) => {
          c.animate(
            [
              { opacity: 0, transform: `translateX(${16 * dir}px)` },
              { opacity: 1, transform: "translateX(0)" },
            ],
            { duration: 180, easing },
          );
        });
      })
      .catch(() => {
        salidas.forEach((a) => a.cancel());
        aplicar();
      })
      .finally(() => {
        this._cambiandoVista = false;
      });
  },

  /**
   * Enlace al expediente. Los desactivados se buscan por código: su id numérico
   * puede coincidir con el de un usuario activo y abriría a otra persona.
   */
  _urlExpediente(b) {
    const inactivo = b.estado === "Inactivo" || b.estado === "Retirado";
    if (!inactivo) {
      return `/expediente?id=${encodeURIComponent(b.id)}`;
    }
    // El código y el id numérico pueden repetirse entre el archivo y el padrón.
    // `archivo=1` le dice a la página/drawer que ese código es del retirado y
    // no debe ganar un activo homónimo.
    const params = new URLSearchParams({ archivo: "1" });
    if (b._personaId) params.set("persona", b._personaId);
    else params.set("codigo", b.codigo);
    return `/expediente?${params.toString()}`;
  },

  /** Refleja la vista actual en el botón, el título y el alta de usuarios. */
  _actualizarBotonArchivo() {
    const btn = document.getElementById("btnPadronArchivo");
    const count = document.getElementById("padronArchivoCount");
    const label = document.getElementById("padronArchivoLabel");
    const nuevo = document.getElementById("btnNuevoBeneficiario");
    const titulo = document.getElementById("padronViewTitle");
    const enArchivo = this._vista === "archivo";

    if (btn) {
      btn.style.display = this._puedeVerArchivo() ? "inline-flex" : "none";
      btn.classList.toggle("is-active", enArchivo);
      btn.setAttribute("aria-pressed", enArchivo ? "true" : "false");
    }
    if (label) label.textContent = enArchivo ? "Volver al padrón" : "Archivo";
    if (count) {
      const n = BeneficiarioModel.getRetirados().length;
      AnimationEngine.escribir(count, n, { formato: (v) => String(Math.round(v)) });
      count.style.display = enArchivo || n === 0 ? "none" : "inline-flex";
    }
    if (nuevo) nuevo.style.display = enArchivo ? "none" : "inline-flex";
    if (titulo) {
      titulo.textContent = enArchivo ? "Archivo de Usuarios" : "Padrón Único de Usuarios";
    }
  },

  /** Base de la vista: solo activos o solo el archivo. No se mezclan. */
  _obtenerBaseLista() {
    if (this._vista === "archivo" && this._puedeVerArchivo()) {
      return BeneficiarioModel.getRetirados();
    }
    // Antes del primer render (`_allBeneficiarios` vacío) la base es el modelo:
    // así la precarga del documento entrante puede calcular la misma lista.
    const propios = this._allBeneficiarios;
    return propios && propios.length ? propios : BeneficiarioModel.getAll();
  },

  selectSexo(sexoVal) {
    this._obtenerStore().fijar("sexo", sexoVal || "all");
    this._espejarStore();
    this._updateSexoDropdownUI();

    const drop = document.getElementById("dropdownPadronSexo");
    if (drop) drop.classList.remove("open");

    this.applyFilters();
    this._persistirFiltros();
  },

  _updateSexoDropdownUI() {
    const items = document.querySelectorAll("#menuPadronSexo .padron-dropdown-item");
    items.forEach(item => {
      item.classList.toggle("selected", item.getAttribute("data-value") === this._filterSexo);
    });
    const labelEl = document.getElementById("labelPadronSexoSelect");
    if (labelEl) {
      if (this._filterSexo === "all") labelEl.textContent = "Todos";
      else if (this._filterSexo === "M") labelEl.textContent = "Masculino (M)";
      else if (this._filterSexo === "F") labelEl.textContent = "Femenino (F)";
    }
    document.getElementById("dropdownPadronSexo")?.classList.toggle("has-active-filter", this._filterSexo !== "all");
  },

  selectModalidad(valor) {
    this._obtenerStore().fijar("modalidad", valor || "all");
    this._espejarStore();
    this._updateModalidadDropdownUI();
    document.getElementById("dropdownPadronModalidad")?.classList.remove("open");
    this.applyFilters();
    this._persistirFiltros();
  },

  _updateModalidadDropdownUI() {
    const items = document.querySelectorAll("#menuPadronModalidad .padron-dropdown-item");
    items.forEach(item => {
      item.classList.toggle("selected", item.getAttribute("data-value") === this._filterModalidad);
    });
    const labelEl = document.getElementById("labelPadronModalidadSelect");
    if (labelEl) {
      if (this._filterModalidad === "all") labelEl.textContent = "Todas";
      else {
        const item = document.querySelector(`#menuPadronModalidad .padron-dropdown-item[data-value="${this._filterModalidad}"] .padron-item-label`);
        labelEl.textContent = item ? item.textContent.trim() : this._filterModalidad;
      }
    }
    document.getElementById("dropdownPadronModalidad")?.classList.toggle("has-active-filter", this._filterModalidad !== "all");
  },

  selectSeguro(valor) {
    this._obtenerStore().fijar("seguro", valor || "all");
    this._espejarStore();
    this._updateSeguroDropdownUI();
    document.getElementById("dropdownPadronSeguro")?.classList.remove("open");
    this.applyFilters();
    this._persistirFiltros();
  },

  _updateSeguroDropdownUI() {
    const items = document.querySelectorAll("#menuPadronSeguro .padron-dropdown-item");
    items.forEach(item => {
      item.classList.toggle("selected", item.getAttribute("data-value") === this._filterSeguro);
    });
    const labelEl = document.getElementById("labelPadronSeguroSelect");
    if (labelEl) {
      if (this._filterSeguro === "all") labelEl.textContent = "Todos";
      else {
        const item = document.querySelector(`#menuPadronSeguro .padron-dropdown-item[data-value="${this._filterSeguro}"] .padron-item-label`);
        labelEl.textContent = item ? item.textContent.trim() : this._filterSeguro;
      }
    }
    document.getElementById("dropdownPadronSeguro")?.classList.toggle("has-active-filter", this._filterSeguro !== "all");
  },

  removeFilter(filterKey, specificVal) {
    if (filterKey === "search") this.clearSearch();
    if (filterKey === "estrategia") {
      if (specificVal) {
        this.toggleEstrategia(specificVal);
      } else {
        this.toggleEstrategia("all");
      }
    }
    if (filterKey === "sede") {
      if (specificVal) {
        this.toggleSede(specificVal);
      } else {
        this.toggleSede("all");
      }
    }
    if (filterKey === "anemia") {
      if (specificVal) {
        this.toggleAnemia(specificVal);
      } else {
        this.toggleAnemia("all");
      }
    }
    if (filterKey === "edad") this.clearEdad();
    if (filterKey === "sexo") this.selectSexo("all");
    if (filterKey === "modalidad") this.selectModalidad("all");
    if (filterKey === "seguro") this.selectSeguro("all");
  },

  resetFilters() {
    this._searchQuery = "";
    this._obtenerStore().limpiar();
    this._espejarStore();
    this._filterEdadModo = "all";
    this._filterEdadExacta = null;
    this._filterEdadRango = { min: 0, max: 18 };

    const input = document.getElementById("inputPadronSearch");
    if (input) input.value = "";
    const clearBtn = document.getElementById("btnPadronSearchClear");
    if (clearBtn) clearBtn.style.display = "none";

    this._updateEstrategiaDropdownUI();
    this._updateSedeDropdownUI();
    this._updateAnemiaDropdownUI();
    this._updateEdadUI();
    this._updateSexoDropdownUI();
    this._updateModalidadDropdownUI();
    this._updateSeguroDropdownUI();

    // Cerrar cualquier dropdown interno que haya quedado abierto
    document.querySelectorAll(".padron-inner-dropdown.open").forEach(d => d.classList.remove("open"));

    this.applyFilters();
    this._persistirFiltros();
  },

  _matchesEstrategia(beneficiario, estrategiaKeys) {
    if (!estrategiaKeys || estrategiaKeys.length === 0) return true;
    // La estrategia es una lista: el usuario entra si tiene alguna de las
    // marcadas, que es como se leen las multiples.
    const lista = Array.isArray(beneficiario.estrategias) && beneficiario.estrategias.length
      ? beneficiario.estrategias
      : [beneficiario.estrategia || ""];
    return estrategiaKeys.some(key => {
      return lista.some(e => {
        const low = (e || "").toLowerCase();
        if (key === "desayuno") return low.includes("desayuno");
        if (key === "lonchera") return low.includes("lonchera");
        if (key === "casita") return low.includes("casita");
        return false;
      });
    });
  },

  _getEstrategiasHtml(estrategias) {
    const lista = Array.isArray(estrategias) ? estrategias : [];
    if (lista.length === 0) {
      return `<span class="servicio-registro is-empty">Sin estrategia</span>`;
    }
    return lista.map(e => {
      const servicioCls = claseLineaServicio(e);
      return `<span class="servicio-registro ${servicioCls}">${escapar(nombreServicioVisible(e))}</span>`;
    }).join("");
  },

  _matchesAnemia(beneficiario, anemiaKeys) {
    if (!anemiaKeys || anemiaKeys.length === 0) return true;
    return anemiaKeys.some(key => {
      if (key === "Moderada") {
        return beneficiario.anemia === "Moderada" || beneficiario.anemia === "Severa";
      }
      return beneficiario.anemia === key;
    });
  },

  /**
   * Ordena la lista filtrada. Mantiene un orden estable: ante empate vuelve
   * al apellido y al nombre, que es el orden natural de un padrón.
   */
  _ordenarLista(lista) {
    const key = this._sortKey || 'apellido';
    const dir = this._sortDir === 'desc' ? -1 : 1;
    const porNombre = (a, b) => `${a.apellidos || ''} ${a.nombres || ''}`.localeCompare(`${b.apellidos || ''} ${b.nombres || ''}`, 'es');
    return [...lista].sort((a, b) => {
      let cmp = 0;
      if (key === 'sede') {
        cmp = `${a.sede || ''} ${a.apellidos || ''}`.localeCompare(`${b.sede || ''} ${b.apellidos || ''}`, 'es');
      } else if (key === 'edad') {
        const va = parseInt(a.edad, 10);
        const vb = parseInt(b.edad, 10);
        cmp = (isNaN(va) ? 999 : va) - (isNaN(vb) ? 999 : vb);
      } else if (key === 'creado') {
        cmp = String(a.creadoEl || '').localeCompare(String(b.creadoEl || ''));
      } else if (key === 'actualizado') {
        // Timestamp completo: la fecha visible solo llega al día y empataría
        // a todos los que se tocaron la misma jornada.
        cmp = String(a.actualizadoTs || a.actualizadoEl || '')
          .localeCompare(String(b.actualizadoTs || b.actualizadoEl || ''));
      } else {
        cmp = porNombre(a, b);
      }
      if (cmp === 0) cmp = porNombre(a, b);
      return cmp * dir;
    });
  },

  /** Cambia el orden desde el desplegable del padrón. */
  sortPadron(valor) {
    const [key, dir] = String(valor || '').split('-');
    if (!key) return;
    this._sortKey = key;
    this._sortDir = dir === 'desc' ? 'desc' : 'asc';
    this._sincronizarOrden();
    this.applyFilters();
  },

  /** Refleja el orden activo en el menú compartido. */
  _sincronizarOrden() {
    this._sortMenu?.sync(`${this._sortKey}-${this._sortDir}`);
  },

  /** Enlaza el menú de orden compartido una sola vez por carga. */
  _enlazarMenuOrden() {
    this._sortMenu = initSortMenu({
      id: "PadronSort",
      onSelect: (valor) => this.sortPadron(valor),
    }) || this._sortMenu;
    this._sincronizarOrden();
  },

  /**
   * Lista filtrada y ordenada para el estado actual de la vista. No toca el DOM:
   * la usan tanto el render normal como la precarga del documento entrante, y
   * los dos tienen que obtener exactamente la misma lista para que la segunda
   * sirva de algo.
   */
  _calcularLista() {
    let list = [...this._obtenerBaseLista()];

    // 1. Buscador texto libre
    if (this._searchQuery) {
      const q = this._searchQuery;
      list = list.filter(b => {
        const full = `${b.nombres} ${b.apellidos} ${b.codigo} ${b.dni} ${b.sede} ${b.distrito} ${b.apoderado}`.toLowerCase();
        return full.includes(q);
      });
    }

    // 2. Estrategia Asignada (Multi-selección)
    if (this._filterEstrategia.length > 0) {
      list = list.filter(b => this._matchesEstrategia(b, this._filterEstrategia));
    }

    // 3. Sede Operativa (Multi-selección)
    if (this._filterSede.length > 0) {
      list = list.filter(b => b.sede && this._filterSede.some(s => b.sede.toLowerCase().includes(s.toLowerCase())));
    }

    // 4. Condición Nutricional (Anemia - Multi-selección)
    if (this._filterAnemia.length > 0) {
      list = list.filter(b => this._matchesAnemia(b, this._filterAnemia));
    }

    // 5. Edad (Exacta o Rango)
    if (this._filterEdadModo === "exacta" && this._filterEdadExacta !== null) {
      const targetEdad = this._filterEdadExacta;
      list = list.filter(b => {
        const numEdad = parseInt(b.edad, 10);
        return !isNaN(numEdad) && numEdad === targetEdad;
      });
    } else if (this._filterEdadModo === "rango") {
      const { min, max } = this._filterEdadRango;
      list = list.filter(b => {
        const numEdad = parseInt(b.edad, 10);
        return !isNaN(numEdad) && numEdad >= min && numEdad <= max;
      });
    }

    // 6. Sexo (Masculino M / Femenino F)
    if (this._filterSexo !== "all") {
      list = list.filter(b => (b.sexo || "").toUpperCase() === this._filterSexo.toUpperCase());
    }

    // 7. Modalidad de atención
    if (this._filterModalidad !== "all") {
      list = list.filter(b => b.modalidad === this._filterModalidad);
    }

    // 8. Seguro de salud
    if (this._filterSeguro !== "all") {
      list = list.filter(b => b.seguro === this._filterSeguro);
    }

    return this._ordenarLista(list);
  },

  applyFilters(resetPage = true, animar = false) {
    if (resetPage) {
      this._currentPage = 1;
    }
    this._filteredBeneficiarios = this._calcularLista();

    // El contador sale del store: facetas multiples suman una por opcion y las
    // simples una. La edad sigue fuera porque es un rango, no una opcion.
    let activeFiltersCount = this._obtenerStore().contarActivos();
    if (this._filterEdadModo !== "all") activeFiltersCount++;

    const badgeEl = document.getElementById("padronActiveFiltersCount");
    const btnFilterEl = document.getElementById("btnDropdownPadronFilterPanel");

    if (badgeEl) {
      badgeEl.textContent = activeFiltersCount;
      badgeEl.style.display = activeFiltersCount > 0 ? "inline-flex" : "none";
    }
    if (btnFilterEl) {
      btnFilterEl.classList.toggle("has-filters", activeFiltersCount > 0);
    }

    this._updateFacetCounts();
    this._renderActiveChips();
    this._actualizarBotonArchivo();

    // Validar rango de página actual
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(this._filteredBeneficiarios.length / pageSize));
    if (this._currentPage > totalPages) {
      this._currentPage = totalPages;
    }
    if (this._currentPage < 1) {
      this._currentPage = 1;
    }

    this._renderPagination(this._filteredBeneficiarios.length);
    this._renderCurrentPage(animar);
    this._sincronizarOrden();
  },

  /** Clave de lo que hay pintado: vista, filtros, orden, página e ids. */
  _serialDePagina(pageItems, enMovil, { pagina = this._currentPage, tam = this._pageSize } = {}) {
    return `${enMovil ? 'M' : 'D'}|${this._vista}_${this._searchQuery}_${this._filterEstrategia.join(',')}_${this._filterSede.join(',')}_${this._filterAnemia.join(',')}_${this._filterEdadModo}_${this._filterEdadExacta}_${this._filterEdadRango.min}-${this._filterEdadRango.max}_${this._filterSexo}_${this._filterModalidad}_${this._filterSeguro}_${pagina}_${tam}_` +
      pageItems.map(b => `${b.id}_${b.estado}`).join('|');
  },

  _renderCurrentPage(animar = false) {
    const list = this._filteredBeneficiarios || [];
    const pageSize = this._getEffectivePageSize();
    const startIndex = (this._currentPage - 1) * pageSize;
    const pageItems = list.slice(startIndex, startIndex + pageSize);

    // La variante activa forma parte de la clave. Se pinta solo la que se ve, y
    // la otra se vacia a proposito: sin el prefijo, cruzar los 768 px dejaba el
    // serial igual, el guard de abajo veia que "algo" tenia contenido y se
    // saltaba el repinto, de modo que la variante que acaba de quedar visible
    // seguia vacia. La tabla salia en blanco hasta el siguiente filtro.
    const enMovil = Responsive.esMovil();

    const serial = this._serialDePagina(pageItems, enMovil);

    const tbody = document.getElementById("tbodyBeneficiarios");
    const mobileContainer = document.getElementById("mobileCardsBeneficiarios");
    // Solo cuenta la variante que va a pintarse. El contenido de la otra no es
    // prueba de nada: es el residuo del corte anterior.
    const hasContent = enMovil
      ? (mobileContainer && mobileContainer.children.length > 0)
      : (tbody && tbody.children.length > 0);

    // Lo que dejó pintado preSwap vale una sola vez, y solo si la fuente del
    // modelo es la misma: si los datos se refrescaron entre el intercambio y
    // este render, hay que repintar. La comparación va contra la lista cruda
    // (no la filtrada, que en preSwap todavía no existe) y se permite aunque
    // `animar` sea true: la primera entrada de la sesión repintaba justo el
    // caso que se quiere ahorrar.
    const previo = this._pintadoPorPreSwap;
    this._pintadoPorPreSwap = null;
    const yaPintado = !!previo
      && previo.serial === serial
      && previo.fuente === BeneficiarioModel.getAll();
    if (hasContent && (yaPintado || (!animar && this._lastRenderSerial === serial))) {
      this._lastRenderSerial = serial;
      return;
    }
    this._lastRenderSerial = serial;

    this._renderFilteredList(pageItems, list.length);

    // Sin entrada animada al llegar a la sección. La tabla ya se pinta dentro
    // del cambio de página (que tiene su propia transición) y agregarle un
    // fundido de 220 ms a las filas —o al renglón de "cargando"— hacía que el
    // contenido parpadeara justo después del swap.
  },

  _renderPagination(totalCount) {
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const startRecord = totalCount === 0 ? 0 : (this._currentPage - 1) * pageSize + 1;
    const endRecord = Math.min(totalCount, this._currentPage * pageSize);

    const infoEl = document.getElementById("padronPaginationInfo");
    if (infoEl) {
      infoEl.textContent = totalCount === 0
        ? "Mostrando 0 de 0 usuarios"
        : `Mostrando ${startRecord}–${endRecord} de ${totalCount} usuarios`;
    }

    const pageNumEl = document.getElementById("padronCurrentPageNum");
    if (pageNumEl) {
      pageNumEl.textContent = `Página ${this._currentPage} de ${totalPages}`;
    }

    const btnPrev = document.getElementById("btnPadronPagePrev");
    if (btnPrev) {
      btnPrev.disabled = this._currentPage <= 1 || totalCount === 0;
    }

    const btnNext = document.getElementById("btnPadronPageNext");
    if (btnNext) {
      btnNext.disabled = this._currentPage >= totalPages || totalCount === 0;
    }

    this._syncPageSizeSelectUI();
  },

  _updateFacetCounts() {
    if (!document.getElementById("menuPadronEstrategia")) return;
    // Calculo facetado con respecto a los otros filtros activos excepto la propia categoría
    const getFilteredExcluding = (excludeKey, base = this._obtenerBaseLista()) => {
      let l = [...base];
      if (this._searchQuery) {
        const q = this._searchQuery;
        l = l.filter(b => `${b.nombres} ${b.apellidos} ${b.codigo} ${b.dni} ${b.sede} ${b.distrito} ${b.apoderado}`.toLowerCase().includes(q));
      }
      if (excludeKey !== "estrategia" && this._filterEstrategia.length > 0) {
        l = l.filter(b => this._matchesEstrategia(b, this._filterEstrategia));
      }
      if (excludeKey !== "sede" && this._filterSede.length > 0) {
        l = l.filter(b => b.sede && this._filterSede.some(s => b.sede.toLowerCase().includes(s.toLowerCase())));
      }
      if (excludeKey !== "anemia" && this._filterAnemia.length > 0) {
        l = l.filter(b => this._matchesAnemia(b, this._filterAnemia));
      }
      if (excludeKey !== "edad") {
        if (this._filterEdadModo === "exacta" && this._filterEdadExacta !== null) {
          const tEdad = this._filterEdadExacta;
          l = l.filter(b => (parseInt(b.edad, 10) || 0) === tEdad);
        } else if (this._filterEdadModo === "rango") {
          const { min, max } = this._filterEdadRango;
          l = l.filter(b => {
            const numEdad = parseInt(b.edad, 10);
            return !isNaN(numEdad) && numEdad >= min && numEdad <= max;
          });
        }
      }
      if (excludeKey !== "sexo" && this._filterSexo !== "all") {
        l = l.filter(b => (b.sexo || "").toUpperCase() === this._filterSexo.toUpperCase());
      }
      if (excludeKey !== "modalidad" && this._filterModalidad !== "all") {
        l = l.filter(b => b.modalidad === this._filterModalidad);
      }
      if (excludeKey !== "seguro" && this._filterSeguro !== "all") {
        l = l.filter(b => b.seguro === this._filterSeguro);
      }
      return l;
    };

    // 1. Facetas de Estrategia
    const forEstrategia = getFilteredExcluding("estrategia");
    this._setFacetBadge("countFacetEstrategia-all", `(${forEstrategia.length})`, forEstrategia.length === 0);
    const clavesEstrategia = Array.from(
      document.querySelectorAll("#menuPadronEstrategia .padron-dropdown-item")
    ).map((item) => item.getAttribute("data-value")).filter((v) => v && v !== "all");
    clavesEstrategia.forEach((clave) => {
      const n = forEstrategia.filter(b => this._matchesEstrategia(b, [clave])).length;
      this._setFacetBadge(`countFacetEstrategia-${clave}`, `(${n})`, n === 0);
    });

    // 2. Facetas de Sede
    const forSede = getFilteredExcluding("sede");
    this._setFacetBadge("countFacetSede-all", `(${forSede.length})`, forSede.length === 0);
    const sedes = Array.from(
      document.querySelectorAll("#menuPadronSede .padron-dropdown-item")
    ).map((item) => item.getAttribute("data-value")).filter((v) => v && v !== "all");
    sedes.forEach((sede) => {
      const n = forSede.filter(b => (b.sede || "").toLowerCase().includes(sede.toLowerCase())).length;
      this._setFacetBadge(`countFacetSede-${sede}`, `(${n})`, n === 0);
    });

    // 3. Facetas de Anemia
    const forAnemia = getFilteredExcluding("anemia");
    this._setFacetBadge("countFacetAnemia-all", `(${forAnemia.length})`, forAnemia.length === 0);
    this._setFacetBadge("countFacetAnemia-Normal", `(${forAnemia.filter(b => b.anemia === "Normal").length})`, forAnemia.filter(b => b.anemia === "Normal").length === 0);
    this._setFacetBadge("countFacetAnemia-Leve", `(${forAnemia.filter(b => b.anemia === "Leve").length})`, forAnemia.filter(b => b.anemia === "Leve").length === 0);
    this._setFacetBadge("countFacetAnemia-Moderada", `(${forAnemia.filter(b => b.anemia === "Moderada" || b.anemia === "Severa").length})`, forAnemia.filter(b => b.anemia === "Moderada" || b.anemia === "Severa").length === 0);

    // 4. Facetas de Sexo
    const forSexo = getFilteredExcluding("sexo");
    this._setFacetBadge("countFacetSexo-all", `(${forSexo.length})`, forSexo.length === 0);
    this._setFacetBadge("countFacetSexo-M", `(${forSexo.filter(b => (b.sexo || '').toUpperCase() === 'M').length})`, forSexo.filter(b => (b.sexo || '').toUpperCase() === 'M').length === 0);
    this._setFacetBadge("countFacetSexo-F", `(${forSexo.filter(b => (b.sexo || '').toUpperCase() === 'F').length})`, forSexo.filter(b => (b.sexo || '').toUpperCase() === 'F').length === 0);

    // 5. Facetas de Modalidad
    const forModalidad = getFilteredExcluding("modalidad");
    this._setFacetBadge("countFacetModalidad-all", `(${forModalidad.length})`, forModalidad.length === 0);
    MODALIDADES.forEach(({ valor }) => {
      const n = forModalidad.filter(b => b.modalidad === valor).length;
      this._setFacetBadge(`countFacetModalidad-${valor}`, `(${n})`, n === 0);
    });

    // 6. Facetas de Seguro
    const forSeguro = getFilteredExcluding("seguro");
    this._setFacetBadge("countFacetSeguro-all", `(${forSeguro.length})`, forSeguro.length === 0);
    SEGUROS.forEach(({ valor }) => {
      const n = forSeguro.filter(b => b.seguro === valor).length;
      this._setFacetBadge(`countFacetSeguro-${valor}`, `(${n})`, n === 0);
    });
  },

  _setFacetBadge(id, text, isZero) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    const parentItem = el.closest(".padron-dropdown-item");
    if (parentItem && parentItem.getAttribute("data-value") !== "all") {
      parentItem.classList.toggle("zero-facet", isZero);
    }
  },

  _renderActiveChips() {
    const bar = document.getElementById("padronActiveChipsBar");
    const list = document.getElementById("padronActiveChipsList");
    if (!bar || !list) return;

    const chips = [];

    // La búsqueda también es un filtro aplicado: se puede quitar desde su
    // chip y el texto del buscador se limpia con ella (removeFilter('search')).
    const textoBusqueda = (document.getElementById("inputPadronSearch")?.value || "").trim();
    if (textoBusqueda) {
      chips.push({
        id: "search",
        label: `Búsqueda: "${textoBusqueda}"`,
      });
    }

    if (this._filterEstrategia.length > 0) {
      this._filterEstrategia.forEach(s => {
        // La etiqueta se lee del menu, para que no haya dos listas.
        const item = document.querySelector(
          `#menuPadronEstrategia .padron-dropdown-item[data-value="${s}"] .padron-item-label`
        );
        const etiqueta = item ? item.textContent.trim() : s;
        chips.push({
          id: "estrategia",
          val: s,
          label: `Estrategia: ${etiqueta}`,
        });
      });
    }

    if (this._filterSede.length > 0) {
      this._filterSede.forEach(s => {
        const item = document.querySelector(
          `#menuPadronSede .padron-dropdown-item[data-value="${s}"] .padron-item-label`
        );
        const etiqueta = item ? item.textContent.trim() : s;
        chips.push({
          id: "sede",
          val: s,
          label: `Sede: ${etiqueta}`,
        });
      });
    }

    if (this._filterAnemia.length > 0) {
      this._filterAnemia.forEach(a => {
        chips.push({
          id: "anemia",
          val: a,
          label: `Anemia: ${a === "Moderada" ? "Mod / Severa" : a}`,
        });
      });
    }

    if (this._filterEdadModo === "exacta" && this._filterEdadExacta !== null) {
      chips.push({
        id: "edad",
        label: `Edad: ${this._filterEdadExacta} años`,
      });
    } else if (this._filterEdadModo === "rango") {
      const { min, max } = this._filterEdadRango;
      chips.push({
        id: "edad",
        label: min === max ? `Edad: ${min} años` : `Edad: ${min} a ${max} años`,
      });
    }

    if (this._filterSexo !== "all") {
      chips.push({
        id: "sexo",
        label: `Sexo: ${this._filterSexo === "F" ? "Femenino (F)" : "Masculino (M)"}`,
      });
    }

    if (this._filterModalidad !== "all") {
      chips.push({
        id: "modalidad",
        label: `Modalidad: ${this._filterModalidad}`,
      });
    }

    if (this._filterSeguro !== "all") {
      chips.push({
        id: "seguro",
        label: `Seguro: ${this._filterSeguro}`,
      });
    }

    if (chips.length === 0) {
      bar.classList.remove("is-visible");
      list.innerHTML = "";
    } else {
      bar.classList.add("is-visible");
      list.innerHTML = chips.map(chip => `
        <span class="padron-chip">
          <span>${escapar(chip.label)}</span>
          <button type="button" class="padron-chip-remove" ${attrsDe(`window.removePadronChip ? window.removePadronChip('${escaparEnManejador(chip.id)}', '${escaparEnManejador(chip.val || '')}') : null`)} title="Eliminar filtro">
            ${iconHtml("accion.cerrar", { size: 10 })}
          </button>
        </span>
      `).join("");
    }
  },

  _renderFilteredList(beneficiarios, totalCount, root = document) {
    const tbody = root.getElementById("tbodyBeneficiarios");
    const mobileContainer = root.getElementById("mobileCardsBeneficiarios");

    // Solo se dibuja la variante que se va a ver. La otra se deja vacia a
    // proposito: en escritorio la lista de tarjetas ocupaba 546 de los 1794
    // nodos del documento y 50 KB de marcado, y se regeneraba en cada pulsacion
    // del buscador. Al cruzar el corte, _vigilarVariante() repinta.
    const enMovil = Responsive.esMovil();

    // B1: antes de sustituir el contenido se guarda dónde estaba cada fila o
    // tarjeta. Después del pintado, las que siguen se deslizan desde su
    // posición anterior, las nuevas entran desde abajo y las salientes se van.
    const contenedorActivo = enMovil ? mobileContainer : tbody;
    let movimiento = null;
    if (root === document && !this._animacionVista && contenedorActivo) {
      movimiento = enMovil ? prepararTarjetas(contenedorActivo) : prepararFilas(tbody);
    }

    // La que no se dibuja se vacia, y no se deja con lo que hubiera de antes.
    // Sin esto, girar el movil con la ventana sola dejaria las dos variantes
    // pintadas y se perderia justo el ahorro que motiva esto.
    if (enMovil) { if (tbody) tbody.innerHTML = ""; }
    else { if (mobileContainer) mobileContainer.innerHTML = ""; }

    // 1. Tabla tradicional para pantallas grandes (Desktop)
    if (tbody && !enMovil) {
      if (beneficiarios.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="7" style="text-align: center; padding: 32px 16px; color: var(--text-dim);">
              ${iconHtml("persona.grupo", { size: 36, style: "margin:0 auto 8px; display:block; opacity:0.6;" })}
              No se encontraron usuarios con los filtros seleccionados.
            </td>
          </tr>
        `;
      } else {
        tbody.innerHTML = beneficiarios.map(b => {
          const telefono = b.telefono ? String(b.telefono).replace(/-/g, ' ') : 'Sin teléfono';
          const edadTxt = b.edad || 'Edad no reg.';
          const apoderadoTxt = b.apoderado || 'Sin apoderado';
          const parentescoTxt = b.parentesco || '';
          const estadoClase = b.estado === 'Activo' ? 'is-active' : 'is-paused';
          const estadoDot = b.estado === 'Activo' ? 'dot-green' : 'dot-gray';

          return `
          <tr data-id="${escapar(b.id)}">
            <td>
              <div class="padron-user-cell">
                ${avatarHtml(b)}
                <div class="padron-user-info">
                  <div class="padron-user-name" title="${escapar(`${b.nombres} ${b.apellidos}`)}">${escapar(b.nombres)} ${escapar(b.apellidos)}</div>
                  <div class="padron-user-meta">
                    <span class="padron-code">${escapar(b.codigo)}</span>
                    <span class="padron-meta-sep">&bull;</span>
                    <span>DNI ${escapar(b.dni || 'No disponible')}</span>
                  </div>
                </div>
              </div>
            </td>
            <td>
              <div class="padron-location-title">${escapar(b.sede || 'Sin sede')}</div>
              <div class="padron-location-sub">${escapar(b.distrito || 'No disponible')} &bull; ${escapar(b.modalidad || 'No disponible')}</div>
            </td>
            <td>
              <div class="servicios-registro-group">
                ${this._getEstrategiasHtml(b.estrategias)}
              </div>
            </td>
            <td>
              <div class="padron-contact-phone">${escapar(edadTxt)}</div>
              <div class="padron-contact-sub">${escapar(telefono)}</div>
            </td>
            <td>
              <div class="padron-apoderado-nombre" title="${escapar(apoderadoTxt)}">${escapar(apoderadoTxt)}</div>
              ${parentescoTxt ? `<div class="padron-apoderado-sub">${escapar(parentescoTxt)}</div>` : ''}
            </td>
            <td>
              <div class="padron-status-tag ${estadoClase}">
                <span class="padron-dot ${estadoDot}"></span>
                <span>${escapar(b.estado || 'No disponible')}</span>
              </div>
            </td>
            <td>
              <div class="row-actions">
                <a href="${this._urlExpediente(b)}" class="row-action" title="Ver expediente" aria-label="Ver expediente">
                  ${iconHtml("accion.ver", { size: 15 })}
                </a>
                <a href="${this._urlExpediente(b)}&editar=1" class="row-action" title="Editar expediente" aria-label="Editar expediente">
                  ${iconHtml("accion.editar", { size: 15 })}
                </a>
                ${this._vista !== "archivo" ? `
                  <button type="button" class="row-action row-action--danger" ${attrsDe(`window.eliminarBeneficiario ? window.eliminarBeneficiario(${escaparEnManejador(b.id)}) : null`)} title="Dar de baja del padrón" aria-label="Dar de baja del padrón">
                    ${iconHtml("accion.eliminar", { size: 15 })}
                  </button>` : ""}
              </div>
            </td>
          </tr>
        `;
        }).join("");
      }
    }

    // 2. Lista de tarjetas Data Card para teléfonos móviles (Patrón Beezlebub)
    if (mobileContainer && enMovil) {
      if (beneficiarios.length === 0) {
        mobileContainer.innerHTML = `
          <div style="text-align: center; padding: 28px 14px; color: var(--text-dim); background: var(--surface-1); border-radius: var(--radius-md); border: 1px dashed var(--border-subtle);">
            No se encontraron usuarios con los criterios seleccionados.
          </div>
        `;
      } else {
        mobileContainer.innerHTML = beneficiarios.map(b => `
          <div class="mobile-card-item${this._expandidos.has(String(b.id)) ? ' expanded' : ''}" id="mobile-card-${escapar(b.id)}" data-id="${escapar(b.id)}">
            <!-- Cabecera: avatar + ID + marca de estado -->
            <div class="datacard-header">
              <div class="datacard-header-left">
                ${avatarHtml(b)}
                <div class="datacard-id">
                  <span>ID:</span> ${escapar(b.codigo)}
                </div>
              </div>
              <div class="datacard-header-right">
                <span class="status-mark status-mark--${b.estado === 'Activo' ? 'ok' : (b.estado === 'Inactivo' || b.estado === 'Retirado' ? 'idle' : 'warn')}">
                  <span class="status-mark-dot" aria-hidden="true"></span>
                  <span>${escapar(b.estado)}</span>
                </span>
              </div>
            </div>

            <!-- Cuerpo: Datos principales siempre visibles -->
            <div class="datacard-body">
              <div class="datacard-row">
                <span class="datacard-label">Nombre del Usuario</span>
                <span class="datacard-value">${escapar(b.nombres)} ${escapar(b.apellidos)}</span>
              </div>
              <div class="datacard-row">
                <span class="datacard-label">DNI / Documento</span>
                <span class="datacard-value">${escapar(b.dni)}</span>
              </div>
              <div class="datacard-row">
                <span class="datacard-label">Distrito / Sede</span>
                <span class="datacard-value">${escapar(b.distrito)}: ${escapar(b.sede)}</span>
              </div>

              <!-- Bloque Desplegable "Ver más" -->
              <div class="datacard-extra" id="extra-card-${escapar(b.id)}">
                <div class="datacard-row">
                  <span class="datacard-label">Edad / Sexo</span>
                  <span class="datacard-value">${escapar(b.edad)} / ${escapar(b.sexo)}</span>
                </div>
                <div class="datacard-row">
                  <span class="datacard-label">Apoderado</span>
                  <span class="datacard-value">${escapar(b.apoderado || 'Sin apoderado')}${b.parentesco ? ` · ${escapar(b.parentesco)}` : ''}</span>
                </div>
                <div class="datacard-row">
                  <span class="datacard-label">Estrategias</span>
                  <div class="servicios-registro-group">
                    ${this._getEstrategiasHtml(b.estrategias)}
                  </div>
                </div>
                <div class="datacard-row">
                  <span class="datacard-label">Seguro de Salud</span>
                  <span class="datacard-value">${escapar(b.seguro || 'SIS Gratuito')}</span>
                </div>
                <div class="datacard-actions-footer" style="display:flex; gap:8px;">
                  <a href="${this._urlExpediente(b)}" class="btn-action primary" style="flex:1; justify-content:center; text-decoration:none;" ${attrsDe(`event.stopPropagation();`)}>
                    ${iconHtml("accion.ver", { size: 15, style: "margin-right:6px;" })}
                    Ver Expediente
                  </a>
                  <a href="${this._urlExpediente(b)}&editar=1" class="btn-action btn-secondary" style="justify-content:center; text-decoration:none;" ${attrsDe(`event.stopPropagation();`)} title="Editar expediente" aria-label="Editar expediente">
                    ${iconHtml("accion.editar", { size: 15 })}
                    <span>Editar</span>
                  </a>
                </div>
              </div>

              <!-- Botón Ver más / Ver menos -->
              <button type="button" class="datacard-toggle-btn" id="btnToggleCard-${escapar(b.id)}" ${attrsDe(`window.PDI ? window.PDI.BeneficiariosView.toggleCard(${escaparEnManejador(b.id)}) : BeneficiariosView.toggleCard(${escaparEnManejador(b.id)})`)}>
                <span class="btn-text">${this._expandidos.has(String(b.id)) ? 'Ver menos' : 'Ver más'}</span>
                ${iconHtml("nav.desplegar", { size: null })}
              </button>
            </div>
          </div>
        `).join("");
      }
    }

    if (movimiento) {
      if (enMovil) animarTarjetas(contenedorActivo, movimiento);
      else animarFilas(tbody, movimiento);
    }

    // En el documento entrante (preSwap) no se anima nada: esa copia no se
    // pinta, solo viaja en la instantánea del cambio de página.
    if (root === document) {
      AnimationEngine.destacarCambio(enMovil ? mobileContainer : tbody);
    }
  },

  /**
   * Pinta la tabla dentro del documento entrante, antes del intercambio.
   *
   * Astro cambia la pagina con una View Transition: durante los ~220 ms de la
   * animacion lo que se ve es una instantanea del documento nuevo. Si en esa
   * instantanea solo esta el renglon "Cargando usuarios...", ese texto es lo
   * que entra a la pantalla, y las filas aparecen cuando la animacion termina.
   * Escribir las filas en `newDocument` hace que la instantanea ya las lleve.
   *
   * Solo se adelanta la pagina que esta a la vista, tomada de la lista que ya
   * esta en memoria. El render real reemplaza este marcado en cuanto corre, asi
   * que si algo no coincide se corrige en el siguiente frame.
   */
  preSwap(doc, url) {
    if (!doc || !doc.getElementById("tbodyBeneficiarios")) return false;
    if (url) {
      const ruta = new URL(url, location.href).pathname.replace(/\/+$/, "") || "/";
      if (ruta !== "/padron") return false;
    }

    // El estado de la vista (filtros, orden, página y archivo) persiste en el
    // módulo entre navegaciones: es el mismo que aplicará el render real, así
    // que adelantar esta página no puede dejar filas de otra consulta.
    // La misma lista que va a querer el render: si se pinta otra (la cruda, sin
    // filtros ni orden), la vista no la reconoce y la regenera, que es justo el
    // trabajo que se quiere ahorrar.
    const lista = this._calcularLista();
    if (!lista || !lista.length) return false;

    const tam = this._getEffectivePageSize();
    const paginaActual = Math.max(1, this._currentPage || 1);
    const desde = (paginaActual - 1) * tam;
    const pagina = lista.slice(desde, desde + tam);
    if (!pagina.length) return false;

    this._renderFilteredList(pagina, lista.length, doc);
    doc.getElementById("padronCargando")?.remove();

    // Deja constancia de lo pintado: el render real, al arrancar después del
    // intercambio, reconoce que esta página ya está y no la genera otra vez.
    // La página y el tamaño van explícitos porque en este punto la vista aún no
    // se montó y sus campos conservan los valores por defecto.
    this._pintadoPorPreSwap = {
      serial: this._serialDePagina(pagina, Responsive.esMovil(), { pagina: paginaActual, tam }),
      fuente: BeneficiarioModel.getAll(),
    };
    return true;
  },

  async eliminarBeneficiario(id) {
    if (this._eliminando) return;
    const b = BeneficiarioModel.getById(id);
    if (!b) return;

    this._eliminando = true;
    try {
      const aceptar = await confirmar({
        titulo: 'Dar de baja usuario',
        mensaje: `¿Estás seguro de dar de baja la ficha de ${b.nombres} ${b.apellidos}? El registro pasa al archivo y deja de aparecer en el padrón.`,
        confirmar: 'Dar de baja',
        cancelar: 'Cancelar',
        peligro: true,
      });
      if (!aceptar) return;

      const ok = await BeneficiarioModel.delete(b.id);
      // Si la nube falla, la ficha sigue visible; no se anuncia una baja falsa.
      if (!ok) return;

      ToastView.show('Usuario dado de baja', `Se dio de baja el registro de ${b.codigo}.`, 'info');
      if (AuditModel && typeof AuditModel.log === 'function') {
        AuditModel.log(
          'Sistema', 'Coordinación', 'Baja de Usuario', b.codigo,
          `Baja del padrón de ${b.nombres} ${b.apellidos}`,
          null, null, [b.sede, b.distrito].filter(Boolean).join(' · '),
        );
      }
      // El padrón no tiene render(): la lista se recalcula desde el modelo y
      // se repinta sin perder filtros, orden ni página.
      this.refrescarDesdeExpediente();
    } finally {
      this._eliminando = false;
    }
  },

  toggleCard(id) {
    const clave = String(id);
    const card = document.getElementById(`mobile-card-${id}`);
    const btn = document.getElementById(`btnToggleCard-${id}`);
    if (card) {
      const isExp = card.classList.toggle("expanded");
      // El estado se guarda para sobrevivir al próximo render: las tarjetas se
      // reconstruyen enteras en cada rehidratación.
      if (isExp) this._expandidos.add(clave);
      else this._expandidos.delete(clave);
      if (btn) {
        const textSpan = btn.querySelector(".btn-text");
        if (textSpan) textSpan.textContent = isExp ? "Ver menos" : "Ver más";
      }
    }
  }
};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.BeneficiariosView = BeneficiariosView;

  window.padronSetPageSize = (size) => BeneficiariosView.setPageSize(size);
  window.padronPrevPage = () => BeneficiariosView.prevPage();
  window.padronNextPage = () => BeneficiariosView.nextPage();
  window.selectPadronSexo = (sexo) => BeneficiariosView.selectSexo(sexo);
  window.selectPadronModalidad = (modalidad) => BeneficiariosView.selectModalidad(modalidad);
  window.selectPadronSeguro = (seguro) => BeneficiariosView.selectSeguro(seguro);
  window.sortPadron = (valor) => BeneficiariosView.sortPadron(valor);
  window.eliminarBeneficiario = (id) => BeneficiariosView.eliminarBeneficiario(id);

  window.addEventListener("resize", () => {
    BeneficiariosView._syncPageSizeSelectUI();
  });
}
