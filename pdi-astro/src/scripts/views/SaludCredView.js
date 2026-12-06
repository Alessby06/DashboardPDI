import { attrsDe } from '../core/inlineCall.js';
import { prepararFilas, animarFilas, pintarTarjetas } from '../utils/FlipTabla.js';
// Vista: Módulo de Salud y Nutrición CRED
import { crear as crearFiltros } from '../utils/Filters.js';
import { crearStore } from '../utils/FilterStore.js';
import { Responsive } from '../utils/Responsive.js';

import { escapar, escaparEnManejador } from "../utils/HtmlHelper.js";;
import { marcarError } from "../utils/FieldError.js";
import { AnemiaCalculator } from "../utils/AnemiaCalculator.js";
import { ToastView } from "./ToastView.js";
import { AuditModel } from "../models/AuditModel.js";
import { SEDES_NOMBRES, etiquetaSede } from "../core/catalogos.js";
import { contarOpciones } from "../utils/FacetCounts.js";
import { initSortMenu } from "../ui/SortMenu.js";
import { iconHtml } from '../../data/iconos.js';
import { avatarHtml } from "../utils/Avatar.js";
import { elegirReenganche, moverFocoFueraDeModal } from "../utils/focoModal.js";
import { coincideTamizaje } from "../utils/tamizaje.js";
import { CsvExporter } from "../utils/CsvExporter.js";
// Filtros del modulo CRED que viajan en la URL. Valores tomados de los
// desplegables de salud.html.
const FILTROS_SALUD = {
  q:       { valor: "" },
  anemia:  { valor: [], valores: ["Normal", "Leve", "Moderada"], multiple: true },
  sede:    { valor: [], valores: [...SEDES_NOMBRES], multiple: true },
  hb:      { valor: "all", valores: ["all", "anemia", "normal", "critico"] },
  tamizaje: { valor: "all", valores: ["all", "sin", "vencido"] },
};

const FACETAS_SALUD = {
  anemia: { tipo: "multi", opciones: FILTROS_SALUD.anemia.valores, defecto: [] },
  sede: { tipo: "multi", opciones: FILTROS_SALUD.sede.valores, defecto: [] },
  hb: { tipo: "single", opciones: FILTROS_SALUD.hb.valores, defecto: "all" },
  tamizaje: { tipo: "single", opciones: FILTROS_SALUD.tamizaje.valores, defecto: "all" },
};

export const SaludCredView = {
  _allBeneficiarios: [],
  _filteredBeneficiarios: [],
  _searchQuery: "",
  _filterAnemia: [],
  _filterSede: [],
  _filterHbNivel: "all",
  _filterTamizaje: "all",
  _currentPage: 1,
  _pageSize: 20,
  _sortKey: "apellido",
  _sortDir: "asc",

  _formularioIniciado: false,
  _formKeydownListo: false,
  _historialEscapeListo: false,
  _fondoHistorial: null,
  _historialNavListo: false,

  _filtros: null,
  _filtrosLeidos: false,

  reiniciarEntrada() {
    this._filtrosLeidos = false;
    this._lastRenderSerial = "";
  },

  // Fuente de verdad de las facetas; los campos _filter* son su espejo.
  _store: null,

  _obtenerStore() {
    if (!this._store) {
      this._store = crearStore(FACETAS_SALUD);
    }
    return this._store;
  },

  _espejarStore() {
    const s = this._obtenerStore().instantanea();
    this._filterAnemia = s.anemia;
    this._filterSede = s.sede;
    this._filterHbNivel = s.hb;
    this._filterTamizaje = s.tamizaje;
  },

  _obtenerFiltros() {
    if (!this._filtros) {
      this._filtros = crearFiltros(FILTROS_SALUD);
    }
    return this._filtros;
  },

  _getEffectivePageSize() {
    if (Responsive.esMovil()) {
      return Math.min(20, this._pageSize || 20);
    }
    return Math.min(50, this._pageSize || 20);
  },

  _syncPageSizeSelectUI() {
    const select = document.getElementById("selectSaludPageSize");
    if (select) {
      const isMobile = typeof window !== "undefined" && window.innerWidth <= 768;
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
    this.applyFilters(false);
  },

  goToPage(page) {
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(this._filteredBeneficiarios.length / pageSize));
    this._currentPage = Math.min(totalPages, Math.max(1, page));
    this._renderTableAndCards(this._filteredBeneficiarios);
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

  _renderPagination(totalCount) {
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const startRecord = totalCount === 0 ? 0 : (this._currentPage - 1) * pageSize + 1;
    const endRecord = Math.min(totalCount, this._currentPage * pageSize);

    const infoEl = document.getElementById("saludPaginationInfo");
    if (infoEl) {
      infoEl.textContent = totalCount === 0
        ? "Mostrando 0 de 0 evaluaciones"
        : `Mostrando ${startRecord}–${endRecord} de ${totalCount} evaluaciones`;
    }

    const pageNumEl = document.getElementById("saludCurrentPageNum");
    if (pageNumEl) {
      pageNumEl.textContent = `Página ${this._currentPage} de ${totalPages}`;
    }

    const btnPrev = document.getElementById("btnSaludPagePrev");
    if (btnPrev) {
      btnPrev.disabled = this._currentPage <= 1 || totalCount === 0;
    }

    const btnNext = document.getElementById("btnSaludPageNext");
    if (btnNext) {
      btnNext.disabled = this._currentPage >= totalPages || totalCount === 0;
    }

    this._syncPageSizeSelectUI();
  },

  _persistirFiltros(extra) {
    this._obtenerFiltros().escribir({
      q: this._searchQuery,
      anemia: this._filterAnemia,
      sede: this._filterSede,
      hb: this._filterHbNivel,
      tamizaje: this._filterTamizaje,
      ...(extra || {}),
    });
  },

  _leerFiltrosDeURL() {
    if (this._filtrosLeidos) return;
    this._filtrosLeidos = true;

    const f = this._obtenerFiltros().leer();
    this._searchQuery = (f.q || "").toLowerCase();
    this._obtenerStore().cargar({ anemia: f.anemia, sede: f.sede, hb: f.hb, tamizaje: f.tamizaje });
    this._espejarStore();

    const input = document.getElementById("inputSaludSearch");
    if (input) input.value = f.q;
    const clearBtn = document.getElementById("btnSaludSearchClear");
    if (clearBtn) clearBtn.style.display = f.q ? "flex" : "none";

    this._updateAnemiaDropdownUI();
    this._updateSedeDropdownUI();
    this._updateHbUI();
    this._updateTamizajeUI();
  },

  _initSort() {
    this._sortMenu = initSortMenu({
      id: "SaludSort",
      onSelect: (valor) => this.sortBy(valor),
    });
    this._sortMenu?.sync(`${this._sortKey}-${this._sortDir}`);
  },

  sortBy(valor) {
    const [key, dir] = String(valor || "").split("-");
    if (!key) return;
    this._sortKey = key;
    this._sortDir = dir === "desc" ? "desc" : "asc";
    this._sortMenu?.sync(`${this._sortKey}-${this._sortDir}`);
    this.applyFilters();
  },

  _ordenarLista(lista) {
    const dir = this._sortDir === "desc" ? -1 : 1;
    const nombre = (b) => `${b.apellidos || ""} ${b.nombres || ""}`;
    const pesoAnemia = { Severa: 0, Moderada: 1, Leve: 2, Normal: 3 };
    return [...lista].sort((a, b) => {
      let cmp = 0;
      switch (this._sortKey) {
        case "sede":
          cmp = String(a.sede || "").localeCompare(String(b.sede || ""), "es");
          break;
        case "edad": {
          const va = parseInt(a.edad, 10);
          const vb = parseInt(b.edad, 10);
          cmp = (isNaN(va) ? 999 : va) - (isNaN(vb) ? 999 : vb);
          break;
        }
        case "hb": {
          const va = a.hb == null ? 999 : Number(a.hb);
          const vb = b.hb == null ? 999 : Number(b.hb);
          cmp = va - vb;
          break;
        }
        case "anemia":
          cmp = (pesoAnemia[a.anemia] ?? 9) - (pesoAnemia[b.anemia] ?? 9);
          break;
        case "ultima": {
          const fa = a.tamizajes?.[0]?.fecha || "";
          const fb = b.tamizajes?.[0]?.fecha || "";
          cmp = String(fa).localeCompare(String(fb));
          break;
        }
        default:
          cmp = nombre(a).localeCompare(nombre(b), "es");
      }
      if (cmp === 0) cmp = nombre(a).localeCompare(nombre(b), "es");
      return cmp * dir;
    });
  },

  /**
   * La capa de datos confirmó la primera hidratación. Hasta entonces, una
   * lista vacía no significa "no hay evaluaciones": significa "todavía no
   * llegaron". Si la capa no está disponible (p. ej. una vista aislada), no
   * se bloquea el estado vacío.
   */
  _datosConfirmados() {
    const db = window.PDI?.DB;
    if (!db || typeof db.estadoActual !== "function") return true;
    return db.estadoActual() === "ok";
  },

  renderTable(beneficiarios) {
    this._enlazarExpedienteDrawer();
    this._leerFiltrosDeURL();
    this._initSort();
    if (beneficiarios && Array.isArray(beneficiarios)) {
      this._allBeneficiarios = beneficiarios;
    } else if (window.PDI?.BeneficiarioModel) {
      this._allBeneficiarios = window.PDI.BeneficiarioModel.getAll();
    }
    this._vigilarVariante();
    this.applyFilters();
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
    Responsive.alCambiarDeVariante(() => this.applyFilters());
  },

  filterBySearch(query) {
    this._searchQuery = (query || "").trim().toLowerCase();
    const clearBtn = document.getElementById("btnSaludSearchClear");
    if (clearBtn) {
      clearBtn.style.display = this._searchQuery.length > 0 ? "flex" : "none";
    }
    this.applyFilters();
    this._persistirFiltros({ q: query || "" });
  },

  clearSearch() {
    const input = document.getElementById("inputSaludSearch");
    if (input) input.value = "";
    this.filterBySearch("");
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
    const items = document.querySelectorAll("#menuSaludAnemia .padron-dropdown-item");
    items.forEach(item => {
      const v = item.getAttribute("data-value");
      if (v === "all") {
        item.classList.toggle("selected", isAll);
      } else {
        item.classList.toggle("selected", !isAll && this._filterAnemia.includes(v));
      }
    });

    const labelEl = document.getElementById("labelSaludAnemiaSelect");
    if (labelEl) {
      if (isAll) {
        labelEl.textContent = "Todas las Condiciones";
      } else if (this._filterAnemia.length === 1) {
        const a = this._filterAnemia[0];
        labelEl.textContent = a === "Moderada" ? "Mod / Severa" : a;
      } else {
        labelEl.textContent = `${this._filterAnemia.length} seleccionadas`;
      }
    }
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
    const items = document.querySelectorAll("#menuSaludSede .padron-dropdown-item");
    items.forEach(item => {
      const v = item.getAttribute("data-value");
      if (v === "all") {
        item.classList.toggle("selected", isAll);
      } else {
        item.classList.toggle("selected", !isAll && this._filterSede.includes(v));
      }
    });

    const labelEl = document.getElementById("labelSaludSedeSelect");
    if (labelEl) {
      if (isAll) {
        labelEl.textContent = "Todas las Sedes";
      } else if (this._filterSede.length === 1) {
        const s = this._filterSede[0];
        labelEl.textContent = etiquetaSede(s);
      } else {
        labelEl.textContent = `${this._filterSede.length} seleccionadas`;
      }
    }
  },

  selectHbNivel(val, label) {
    this._obtenerStore().fijar("hb", val || "all");
    this._espejarStore();
    this._updateHbUI(label);

    const drop = document.getElementById("dropdownSaludHb");
    if (drop) drop.classList.remove("open");

    this.applyFilters();
    this._persistirFiltros();
  },

  /**
   * Pinta el desplegable de hemoglobina.
   *
   * La etiqueta se lee del propio <span class="padron-item-label"> y no del
   * argumento que le pasa el onclick. El texto ya está escrito en el HTML, y
   * duplicarlo en JavaScript es garantizar que acaben discrepando; además, al
   * restaurar desde la URL no hay ningún onclick que consultar.
   */
  _updateHbUI(etiquetaAlternativa) {
    const items = document.querySelectorAll("#menuSaludHb .padron-dropdown-item");
    let texto = null;
    items.forEach(item => {
      const coincide = item.getAttribute("data-value") === this._filterHbNivel;
      item.classList.toggle("selected", coincide);
      if (coincide) {
        const span = item.querySelector(".padron-item-label");
        if (span) texto = span.textContent.trim();
      }
    });

    const labelEl = document.getElementById("labelSaludHbSelect");
    if (labelEl) {
      labelEl.textContent = texto || etiquetaAlternativa || "Todos los Niveles";
    }
  },

  selectTamizaje(valor) {
    this._obtenerStore().fijar("tamizaje", valor || "all");
    this._espejarStore();
    this._updateTamizajeUI();
    document.getElementById("dropdownSaludTamizaje")?.classList.remove("open");
    this.applyFilters();
    this._persistirFiltros();
  },

  _updateTamizajeUI() {
    const items = document.querySelectorAll("#menuSaludTamizaje .padron-dropdown-item");
    items.forEach(item => {
      item.classList.toggle("selected", item.getAttribute("data-value") === this._filterTamizaje);
    });
    const labelEl = document.getElementById("labelSaludTamizajeSelect");
    if (labelEl) {
      if (this._filterTamizaje === "all") labelEl.textContent = "Todos";
      else if (this._filterTamizaje === "sin") labelEl.textContent = "Sin tamizaje";
      else labelEl.textContent = "Vencido (> 6 meses)";
    }
    document.getElementById("dropdownSaludTamizaje")?.classList.toggle("has-active-filter", this._filterTamizaje !== "all");
  },

  removeFilter(filterKey, specificVal) {
    if (filterKey === "search") this.clearSearch();
    if (filterKey === "anemia") {
      if (specificVal) this.toggleAnemia(specificVal);
      else this.toggleAnemia("all");
    }
    if (filterKey === "sede") {
      if (specificVal) this.toggleSede(specificVal);
      else this.toggleSede("all");
    }
    if (filterKey === "hb") {
      this.selectHbNivel("all", "Todos los Niveles");
    }
    if (filterKey === "tamizaje") {
      this.selectTamizaje("all");
    }
  },

  resetFilters() {
    this._searchQuery = "";
    this._obtenerStore().limpiar();
    this._espejarStore();

    const input = document.getElementById("inputSaludSearch");
    if (input) input.value = "";
    const clearBtn = document.getElementById("btnSaludSearchClear");
    if (clearBtn) clearBtn.style.display = "none";

    this._updateAnemiaDropdownUI();
    this._updateSedeDropdownUI();
    this._updateHbUI();
    this._updateTamizajeUI();

    document.querySelectorAll(".padron-inner-dropdown.open").forEach(d => d.classList.remove("open"));

    this.applyFilters();
    this._persistirFiltros();
  },

  _matchesAnemia(b, anemiaKeys) {
    if (!anemiaKeys || anemiaKeys.length === 0) return true;
    const actual = AnemiaCalculator.normalizar(b && b.anemia);
    return anemiaKeys.some(key => {
      if (key === "Moderada") {
        return actual === "Moderada" || actual === "Severa";
      }
      return actual === key;
    });
  },

  _matchesHbNivel(b, nivelKey) {
    if (!nivelKey || nivelKey === "all") return true;
    const hbVal = parseFloat(b.hb);
    if (isNaN(hbVal)) return true;

    if (nivelKey === "anemia") return hbVal < 11.0;
    if (nivelKey === "normal") return hbVal >= 11.0;
    if (nivelKey === "critico") return hbVal < 10.0;
    return true;
  },

  /** Busqueda comun a la lista y a los contadores de faceta. */
  _aplicaBusqueda(lista) {
    if (!this._searchQuery) return lista;
    const q = this._searchQuery;
    return lista.filter(b => {
      const full = `${b.nombres} ${b.apellidos} ${b.codigo} ${b.dni} ${b.sede} ${b.distrito} ${b.apoderado}`.toLowerCase();
      return full.includes(q);
    });
  },

  /**
   * Contadores de anemia, sede y hemoglobina. Cada faceta se cuenta con las
   * otras dos y la busqueda aplicadas, sin su propia seleccion.
   */
  _updateFacetCounts() {
    const base = this._aplicaBusqueda([...(this._allBeneficiarios || [])]);

    const sedeOk = (b) => this._filterSede.length === 0 ||
      (b.sede && this._filterSede.some(s => b.sede.toLowerCase().includes(s.toLowerCase())));
    const anemiaOk = (b) => this._filterAnemia.length === 0 || this._matchesAnemia(b, this._filterAnemia);
    const hbOk = (b) => this._filterHbNivel === "all" || this._matchesHbNivel(b, this._filterHbNivel);
    const tamOk = (b) => coincideTamizaje(b, this._filterTamizaje);

    const sinAnemia = base.filter(b => sedeOk(b) && hbOk(b) && tamOk(b));
    const sinSede = base.filter(b => anemiaOk(b) && hbOk(b) && tamOk(b));
    const sinHb = base.filter(b => anemiaOk(b) && sedeOk(b) && tamOk(b));
    const sinTam = base.filter(b => anemiaOk(b) && sedeOk(b) && hbOk(b));

    contarOpciones("menuSaludAnemia", sinAnemia, (b, valor) => this._matchesAnemia(b, [valor]));
    contarOpciones("menuSaludSede", sinSede, (b, valor) =>
      !!b.sede && b.sede.toLowerCase().includes(valor.toLowerCase()));
    contarOpciones("menuSaludHb", sinHb, (b, valor) => this._matchesHbNivel(b, valor));
    contarOpciones("menuSaludTamizaje", sinTam, (b, valor) => coincideTamizaje(b, valor));
  },

  applyFilters() {
    let list = [...(this._allBeneficiarios || [])];

    // 1. Buscador de texto
    list = this._aplicaBusqueda(list);

    // 2. Condición Anemia
    if (this._filterAnemia.length > 0) {
      list = list.filter(b => this._matchesAnemia(b, this._filterAnemia));
    }

    // 3. Sede Operativa
    if (this._filterSede.length > 0) {
      list = list.filter(b => b.sede && this._filterSede.some(s => b.sede.toLowerCase().includes(s.toLowerCase())));
    }

    // 4. Rango Hemoglobina
    if (this._filterHbNivel !== "all") {
      list = list.filter(b => this._matchesHbNivel(b, this._filterHbNivel));
    }

    // 5. Estado del tamizaje
    if (this._filterTamizaje !== "all") {
      list = list.filter(b => coincideTamizaje(b, this._filterTamizaje));
    }

    list = this._ordenarLista(list);
    this._filteredBeneficiarios = list;

    this._updateFacetCounts();

    // Contador desde el store: una definicion, no una suma por vista.
    const count = this._obtenerStore().contarActivos();

    const badgeEl = document.getElementById("saludActiveFiltersCount");
    const btnFilterEl = document.getElementById("btnDropdownSaludFilterPanel");
    if (badgeEl) {
      badgeEl.textContent = count;
      badgeEl.style.display = count > 0 ? "inline-flex" : "none";
    }
    if (btnFilterEl) {
      btnFilterEl.classList.toggle("has-filters", count > 0);
    }

    this._renderActiveChips();
    this._renderTableAndCards(list);
  },

  _renderActiveChips() {
    const bar = document.getElementById("saludActiveChipsBar");
    const list = document.getElementById("saludActiveChipsList");
    if (!bar || !list) return;

    const chips = [];

    if (this._filterAnemia.length > 0) {
      this._filterAnemia.forEach(a => {
        chips.push({
          id: "anemia",
          val: a,
          label: `Anemia: ${a === "Moderada" ? "Mod / Severa" : a}`
        });
      });
    }

    if (this._filterSede.length > 0) {
      this._filterSede.forEach(s => {
        chips.push({
          id: "sede",
          val: s,
          label: `Sede: ${etiquetaSede(s)}`
        });
      });
    }

    if (this._filterHbNivel !== "all") {
      let hbLabel = "Todos los Niveles";
      if (this._filterHbNivel === "anemia") hbLabel = "Hb < 11.0 g/dL (Anemia)";
      if (this._filterHbNivel === "normal") hbLabel = "Hb ≥ 11.0 g/dL (Normal)";
      if (this._filterHbNivel === "critico") hbLabel = "Hb < 10.0 g/dL (Crítico)";
      chips.push({
        id: "hb",
        label: `Nivel: ${hbLabel}`
      });
    }

    if (this._filterTamizaje !== "all") {
      chips.push({
        id: "tamizaje",
        label: `Tamizaje: ${this._filterTamizaje === "sin" ? "Sin tamizaje" : "Vencido (> 6 meses)"}`
      });
    }

    if (chips.length > 0) {
      bar.classList.add("is-visible");
      list.innerHTML = chips.map(chip => `
        <span class="padron-chip">
          <span>${escapar(chip.label)}</span>
          <button type="button" class="padron-chip-remove" ${attrsDe(`window.removeSaludChip ? window.removeSaludChip('${escaparEnManejador(chip.id)}', '${escaparEnManejador(chip.val || '')}') : null`)} title="Eliminar filtro">
            ${iconHtml("accion.cerrar", { size: 10 })}
          </button>
        </span>
      `).join("");
    } else {
      bar.classList.remove("is-visible");
      list.innerHTML = "";
    }
  },

  _renderTableAndCards(beneficiarios) {
    const tbody = document.getElementById("tbodySaludCred");
    const mobileContainer = document.getElementById("mobileCardsSalud");
    const paginationBar = document.getElementById("saludPaginationBar");

    const totalCount = beneficiarios.length;
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    if (this._currentPage > totalPages) this._currentPage = totalPages;
    if (this._currentPage < 1) this._currentPage = 1;

    const startIndex = (this._currentPage - 1) * pageSize;
    const pageItems = beneficiarios.slice(startIndex, startIndex + pageSize);

    this._renderPagination(totalCount);
    if (paginationBar) {
      paginationBar.style.display = totalCount === 0 ? "none" : "flex";
    }

    const enMovil = Responsive.esMovil();

    if (enMovil) { if (tbody) tbody.innerHTML = ""; }
    else { if (mobileContainer) mobileContainer.innerHTML = ""; }

    const flip = tbody && !enMovil ? prepararFilas(tbody) : null;

    if (tbody) tbody.removeAttribute("aria-busy");
    if (mobileContainer) mobileContainer.removeAttribute("aria-busy");

    if (beneficiarios.length === 0) {
      // Sin copia local, el primer montaje ocurre antes de que la nube
      // responda. Mostrar el vacío ahí hacía creer que no había registros.
      const esperandoDatos = !this._datosConfirmados()
        && !(window.PDI?.BeneficiarioModel?.getAll?.() || []).length;

      if (esperandoDatos) {
        const cargandoHtml = `
          <tr>
            <td colspan="7" style="text-align: center; padding: 36px 16px; color: var(--text-muted); font-size: 13px;">
              Cargando evaluaciones CRED…
            </td>
          </tr>
        `;
        if (tbody && !enMovil) {
          tbody.setAttribute("aria-busy", "true");
          tbody.innerHTML = cargandoHtml;
        }
        if (mobileContainer && enMovil) {
          pintarTarjetas(mobileContainer, `
            <div style="text-align: center; padding: 36px 16px; background: var(--surface-1); border-radius: var(--radius-md); border: 1px solid var(--border-subtle); margin-top: 8px; color: var(--text-muted); font-size: 12.5px;">
              Cargando evaluaciones CRED…
            </div>
          `);
          mobileContainer.setAttribute("aria-busy", "true");
        }
        animarFilas(tbody, flip);
        return;
      }

      const emptyHtml = `
        <tr>
          <td colspan="7" style="text-align: center; padding: 36px 16px;">
            <div style="width: 44px; height: 44px; margin: 0 auto 10px; border-radius: 50%; background: var(--gt-green-bg); display: flex; align-items: center; justify-content: center; color: var(--text-brand);">
              ${iconHtml("salud.corazon", { size: 24 })}
            </div>
            <div style="font-weight: 700; color: var(--text-main); font-size: 14.5px;">No se encontraron evaluaciones CRED</div>
            <div style="color: var(--text-muted); font-size: 12.5px; margin-top: 4px;">Prueba ajustando el término de búsqueda o restableciendo los filtros.</div>
          </td>
        </tr>
      `;
      if (tbody && !enMovil) tbody.innerHTML = emptyHtml;

      if (mobileContainer && enMovil) {
        pintarTarjetas(mobileContainer, `
          <div style="text-align: center; padding: 36px 16px; background: var(--surface-1); border-radius: var(--radius-md); border: 1px solid var(--border-subtle); margin-top: 8px;">
            <div style="width: 44px; height: 44px; margin: 0 auto 10px; border-radius: 50%; background: var(--gt-green-bg); display: flex; align-items: center; justify-content: center; color: var(--text-brand);">
              ${iconHtml("salud.corazon", { size: 24 })}
            </div>
            <div style="font-weight: 700; color: var(--text-main); font-size: 14px;">No se encontraron evaluaciones</div>
            <div style="color: var(--text-muted); font-size: 12px; margin-top: 4px;">No hay registros que coincidan con la búsqueda o filtros.</div>
          </div>
        `);
      }
      animarFilas(tbody, flip);
      return;
    }

    if (tbody && !enMovil) {
      tbody.innerHTML = pageItems.map(b => {
        const tams = Array.isArray(b.tamizajes) ? b.tamizajes : [];
        const nTamizajes = tams.length;
        const fechaUltima = tams[0]?.fecha ? this._fechaDeRegistro(tams[0].fecha) : null;
        const ultimaTxt = fechaUltima && !isNaN(fechaUltima.getTime())
          ? fechaUltima.toLocaleDateString("es-PE", { day: "2-digit", month: "short", year: "numeric" })
          : "Sin tamizaje";
        const anemiaTxt = b.anemia || "Sin tamizaje";
        const dotClase = b.anemia === "Normal" ? "dot-green"
          : b.anemia === "Leve" ? "dot-peach"
          : (b.anemia === "Moderada" || b.anemia === "Severa") ? "dot-red"
          : "dot-gray";

        const hbTxt = b.hb != null ? `${escapar(b.hb)} g/dL` : "Sin dosaje";
        const pesoTallaTxt = this._formatearAntropometria(b.peso, b.talla);
        const pesoTallaTitle = `Peso: ${b.peso != null ? `${b.peso} kg` : "Sin registro"} · Talla: ${b.talla != null ? `${b.talla} cm` : "Sin registro"}`;

        return `
          <tr class="padron-tr" data-id="${escapar(b.id)}">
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
            <td><div class="padron-location-title">${escapar(b.edad || "No disponible")}</div></td>
            <td><div class="padron-location-title" title="${escapar(pesoTallaTitle)}">${pesoTallaTxt}</div></td>
            <td>
              <div class="padron-hb-linea">
                <span class="padron-dot ${dotClase}" title="${escapar(anemiaTxt)}"></span>
                <span class="padron-contact-phone">${hbTxt}</span>
                ${this._chipTendenciaHb(b)}
              </div>
            </td>
            <td>
              <div class="padron-metric-item">${nTamizajes} prueba${nTamizajes === 1 ? "" : "s"}</div>
              <div class="padron-metric-item padron-metric-sub">${ultimaTxt}</div>
            </td>
            <td><div class="padron-location-sub">${b.anemia !== "Normal" ? "Sulfato Ferroso 1 dosis/día" : "Dieta Preventiva"}</div></td>
            <td>
              <div class="row-actions">
                <button type="button" class="row-action" ${attrsDe(`window.registrarDosaje ? window.registrarDosaje(${escaparEnManejador(b.id)}) : null`)} title="Registrar dosaje" aria-label="Registrar un dosaje de hemoglobina">
                  ${iconHtml("accion.agregar", { size: 15 })}
                </button>
                <button type="button" class="row-action" ${attrsDe(`window.openHistorialTamizaje ? window.openHistorialTamizaje(${escaparEnManejador(b.id)}) : window.openExpediente(${escaparEnManejador(b.id)})`)} title="Historial de tamizajes de hemoglobina" aria-label="Ver historial de tamizajes de hemoglobina">
                  ${iconHtml("accion.ver", { size: 15 })}
                </button>
                <a href="${this._urlExpediente(b)}" class="row-action" title="Abrir expediente integral" aria-label="Abrir expediente integral">
                  ${iconHtml("archivo.documento", { size: 15 })}
                </a>
              </div>
            </td>
          </tr>
        `;
      }).join("");
      animarFilas(tbody, flip);
    }

    if (mobileContainer && enMovil) {
      pintarTarjetas(mobileContainer, pageItems.map(b => {
        const tams = Array.isArray(b.tamizajes) ? b.tamizajes : [];
        const nTamizajes = tams.length;
        const fechaUltima = tams[0]?.fecha ? this._fechaDeRegistro(tams[0].fecha) : null;
        const ultimaTxt = fechaUltima && !isNaN(fechaUltima.getTime())
          ? fechaUltima.toLocaleDateString("es-PE", { day: "2-digit", month: "short", year: "numeric" })
          : "Sin tamizaje";
        const anemiaTxt = b.anemia || "Sin tamizaje";
        const dotClase = b.anemia === "Normal" ? "dot-green"
          : b.anemia === "Leve" ? "dot-peach"
          : (b.anemia === "Moderada" || b.anemia === "Severa") ? "dot-red"
          : "dot-gray";

        return `
          <div class="mobile-card-item" id="mobile-salud-${escapar(b.id)}" data-id="${escapar(b.id)}">
            <!-- Cabecera: ID + punto de diagnóstico -->
            <div class="datacard-header">
              <div class="datacard-id">
                <span>ID:</span> ${escapar(b.codigo)}
              </div>
              <div class="datacard-header-right">
                <span class="padron-dot ${dotClase}"></span><span>${escapar(anemiaTxt)}</span>
              </div>
            </div>

            <!-- Cuerpo: Datos principales siempre visibles -->
            <div class="datacard-body">
              <div class="datacard-row">
                <span class="datacard-label">Usuario</span>
                <span class="datacard-value">${escapar(b.nombres)} ${escapar(b.apellidos)}</span>
              </div>
              <div class="datacard-row">
                <span class="datacard-label">Hemoglobina (Hb)</span>
                <span class="datacard-value" style="color:var(--text-warning); font-weight:800; font-family:var(--mono-font);">${escapar(b.hb)} g/dL</span>
              </div>
              <div class="datacard-row">
                <span class="datacard-label">Diagnóstico Anemia</span>
                <span class="datacard-value">${escapar(b.anemia)}</span>
              </div>

              <!-- Bloque Desplegable "Ver más" -->
              <div class="datacard-extra" id="extra-salud-${escapar(b.id)}">
                <div class="datacard-row">
                  <span class="datacard-label">Edad</span>
                  <span class="datacard-value">${escapar(b.edad)}</span>
                </div>
                <div class="datacard-row">
                  <span class="datacard-label">Peso / Talla</span>
                  <span class="datacard-value">${this._formatearAntropometria(b.peso, b.talla)}</span>
                </div>
                <div class="datacard-row">
                  <span class="datacard-label">Suplementación</span>
                  <span class="datacard-value">${b.anemia !== "Normal" ? "Sulfato Ferroso 1 dosis/día" : "Dieta Preventiva"}</span>
                </div>
                <div class="datacard-row">
                  <span class="datacard-label">Tamizajes</span>
                  <span class="datacard-value">${nTamizajes} prueba${nTamizajes === 1 ? "" : "s"} · ${ultimaTxt}</span>
                </div>
                <div class="datacard-actions-footer">
                  <button type="button" class="btn-action primary" style="width:100%; justify-content:center; margin-bottom:6px;" title="Registrar dosaje" aria-label="Registrar un dosaje de hemoglobina" ${attrsDe(`event.stopPropagation(); window.registrarDosaje ? window.registrarDosaje(${escaparEnManejador(b.id)}) : null`)}>
                    ${iconHtml("accion.agregar", { size: 15, style: "margin-right:6px;" })}
                    Registrar dosaje
                  </button>
                  <button type="button" class="btn-action primary" style="width:100%; justify-content:center; margin-bottom:6px;" title="Historial de tamizajes de hemoglobina" aria-label="Ver historial de tamizajes de hemoglobina" ${attrsDe(`event.stopPropagation(); window.openHistorialTamizaje ? window.openHistorialTamizaje(${escaparEnManejador(b.id)}) : window.openExpediente(${escaparEnManejador(b.id)})`)}>
                    ${iconHtml("accion.ver", { size: 15, style: "margin-right:6px;" })}
                    Historial de Tamizajes (Hb)
                  </button>
                  <a href="${this._urlExpediente(b)}" class="btn-action btn-secondary" style="width:100%; justify-content:center; text-decoration:none;" ${attrsDe(`event.stopPropagation();`)}>
                    ${iconHtml("archivo.documento", { size: 15, style: "margin-right:6px;" })}
                    Abrir expediente
                  </a>
                </div>
              </div>

              <!-- Botón Ver más / Ver menos -->
              <button type="button" class="datacard-toggle-btn" id="btnToggleSalud-${escapar(b.id)}" ${attrsDe(`window.PDI ? window.PDI.SaludCredView.toggleCard(${escaparEnManejador(b.id)}) : SaludCredView.toggleCard(${escaparEnManejador(b.id)})`)}>
                <span class="btn-text">Ver más</span>
                ${iconHtml("nav.desplegar", { size: null })}
              </button>
            </div>
          </div>
        `;
      }).join(""));
    }
  },

  toggleCard(id) {
    const card = document.getElementById(`mobile-salud-${id}`);
    const btn = document.getElementById(`btnToggleSalud-${id}`);
    if (card) {
      const isExp = card.classList.toggle("expanded");
      if (btn) {
        const textSpan = btn.querySelector(".btn-text");
        if (textSpan) textSpan.textContent = isExp ? "Ver menos" : "Ver más";
      }
    }
  },

  // ---------------------------------------------------------------------------
  //  Historial de tamizajes de hemoglobina (modal)
  // ---------------------------------------------------------------------------
  /**
   * Saca el foco fuera del modal antes de ocultarlo. Chrome advierte (y deja
   * el foco atrapado en un ancestro con aria-hidden) si se marca inert con el
   * foco todavía dentro. Se usa el mismo patrón que ModalView.
   */
  _sacarFocoDelModal(modal, destino, respaldoSelector) {
    if (!modal || !modal.contains(document.activeElement)) return;
    const usuarioId = this._pruebaUsuarioId;
    const selectorUsuario = Number.isFinite(usuarioId)
      ? `#view-salud button[onclick*="openHistorialTamizaje(${usuarioId})"], #view-salud button[onclick*="registrarDosaje(${usuarioId})"]`
      : null;
    const candidatos = selectorUsuario ? [...document.querySelectorAll(selectorUsuario)] : [];
    const reenganchado = elegirReenganche(candidatos);
    const selector = respaldoSelector || "#view-salud button, #view-salud a[href]";
    const respaldo = reenganchado || [...document.querySelectorAll(selector)]
      .find(el => !modal.contains(el) && !el.closest("[inert]"));
    const candidato = destino
      && document.contains(destino)
      && destino !== document.body
      && destino !== document.documentElement
      && !modal.contains(destino)
      && !destino.closest("[inert]")
      ? destino
      : respaldo;
    moverFocoFueraDeModal(document, modal, candidato);
  },

  /**
   * Abre el modal con la linea de tiempo de tamizajes del usuario. Los datos
   * ya viajan con el padron (b.tamizajes), no hay segunda consulta: el modal
   * pinta lo que la vista ya tenia.
   */
  openHistorialTamizaje(id) {
    const num = Number(id);
    const b = this._allBeneficiarios.find(x => x.id === num)
      || (window.PDI?.BeneficiarioModel?.getById ? window.PDI.BeneficiarioModel.getById(num) : null);
    if (!b) return;

    // Se guarda el disparador para devolverle el foco al cerrar. Si el clic
    // no dejó el foco en la fila, se busca la acción del usuario en la tabla
    // o en la tarjeta móvil.
    this._focoHistorial = this._disparadorHistorial(num);

    // Si se navega con el drawer abierto, no dejar el fondo inerte en la
    // página siguiente.
    if (!this._historialNavListo) {
      this._historialNavListo = true;
      document.addEventListener("astro:after-swap", () => {
        const abierto = document.getElementById("modalHistorialTamizaje");
        if (abierto) {
          abierto.classList.remove("open", "is-form-step");
          abierto.setAttribute("inert", "");
          abierto.setAttribute("aria-hidden", "true");
        }
        this._inertarFondoHistorial(false);
      });
    }

    // Escape en el paso de alta vuelve al historial sin cerrar el drawer ni
    // perder el borrador; en el historial, SheetController cierra la hoja.
    if (!this._historialEscapeListo) {
      this._historialEscapeListo = true;
      document.addEventListener("keydown", (evento) => {
        if (evento.key !== "Escape" || evento.defaultPrevented) return;
        const modal = document.getElementById("modalHistorialTamizaje");
        if (!modal?.classList.contains("open") || !modal.classList.contains("is-form-step")) return;
        evento.preventDefault();
        evento.stopPropagation();
        evento.stopImmediatePropagation();
        this._ocultarFormularioNuevaPrueba();
        document.getElementById("btnHistNuevoDosaje")?.focus({ preventScroll: true });
      }, true);
    }

    // Cada apertura arranca en el historial y con un formulario limpio.
    this._pruebaUsuarioId = num;
    this._formularioIniciado = false;
    this._ocultarFormularioNuevaPrueba();
    this._setPasoHistorial("historial");

    const setTxt = (elId, val) => {
      const el = document.getElementById(elId);
      if (el) el.textContent = val || "-";
    };
    setTxt("histTamUsuarioNombre", `${b.nombres} ${b.apellidos}`);
    setTxt("histTamUsuarioCodigo", b.codigo);
    setTxt("histTamUsuarioSede", b.sede);

    const listado = document.getElementById("histTamListado");
    if (listado) listado.innerHTML = this._renderTamizajes(b);

    const modal = document.getElementById("modalHistorialTamizaje");
    if (!modal) return;
    modal.removeAttribute("inert");
    modal.removeAttribute("aria-hidden");
    modal.classList.add("open");
    this._inertarFondoHistorial(true);
    requestAnimationFrame(() => {
      const caja = modal.querySelector(".modal-box");
      if (caja) caja.focus({ preventScroll: true });
    });
  },

  _disparadorHistorial(num) {
    const activo = document.activeElement;
    if (activo?.closest?.("tr[data-id], .mobile-card-item[data-id]")) return activo;
    const fila = document.querySelector(`#tbodySaludCred tr[data-id="${num}"]`);
    const tarjeta = document.getElementById(`mobile-salud-${num}`);
    return fila?.querySelector('button[title="Historial de tamizajes de hemoglobina"]')
      || tarjeta?.querySelector('button[title="Historial de tamizajes de hemoglobina"]')
      || fila?.querySelector('button[title="Registrar dosaje"]')
      || tarjeta?.querySelector('button[title="Registrar dosaje"]')
      || activo;
  },

  /** Mantiene el foco y el lector dentro del drawer mientras está abierto. */
  _inertarFondoHistorial(activo) {
    const fondo = [
      document.getElementById("mainContent"),
      document.querySelector(".sidebar"),
      document.querySelector(".topbar"),
    ].filter(Boolean);
    if (activo) {
      this._fondoHistorial = fondo;
      fondo.forEach((el) => el.setAttribute("inert", ""));
      return;
    }
    (this._fondoHistorial || []).forEach((el) => {
      if (el.isConnected) el.removeAttribute("inert");
    });
    this._fondoHistorial = null;
  },

  _setPasoHistorial(paso) {
    const modal = document.getElementById("modalHistorialTamizaje");
    if (!modal) return;
    const esFormulario = paso === "formulario";
    modal.classList.toggle("is-form-step", esFormulario);
    const kicker = document.getElementById("histTamKicker");
    if (kicker) kicker.textContent = esFormulario ? "Registrar dosaje" : "Historial de tamizajes";
  },

  /**
   * Chip de avance junto al valor de Hb de la tabla: compara las dos pruebas
   * activas mas recientes. La flecha sigue la direccion del valor de Hb (sube
   * = mejora en verde, baja = empeora en rojo). Sin dos pruebas no hay
   * tendencia y no se pinta nada.
   */
  _expedienteDrawerListo: false,
  _precargaDrawerLista: false,
  _autoExpedienteHecho: false,

  /** Precarga el módulo del drawer al apuntar/focalizar la acción. */
  _enlazarPrecargaDrawer() {
    if (this._precargaDrawerLista) return;
    this._precargaDrawerLista = true;
    const precargar = (evento) => {
      if (!evento.target?.closest?.('#view-salud a[href^="/expediente?"]')) return;
      void import("../views/ExpedienteView.js").catch(() => {});
    };
    document.addEventListener("pointerover", precargar, { passive: true });
    document.addEventListener("focusin", precargar);
  },

  /**
   * Abre el expediente en drawer al hacer clic en la acción de fila/tarjeta,
   * igual que en Padrón. El <a href> queda como fallback si el módulo falla.
   */
  _enlazarExpedienteDrawer() {
    if (this._expedienteDrawerListo) return;
    this._expedienteDrawerListo = true;
    this._enlazarPrecargaDrawer();
    document.addEventListener("click", (evento) => {
      const enlace = evento.target?.closest?.('a[href^="/expediente?"]');
      if (!enlace || !enlace.closest("#view-salud")) return;
      if (evento.defaultPrevented || evento.button !== 0
        || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
      evento.preventDefault();
      void this._abrirExpedienteDrawer(enlace.getAttribute("href"), enlace);
    }, true);
  },

  async _abrirExpedienteDrawer(href, disparador = null, navegarSiFalla = true) {
    if (!href) return false;
    try {
      const { ExpedienteView } = await import("../views/ExpedienteView.js");
      if (ExpedienteView.abrirEnDrawer(href, disparador)) return true;
    } catch (error) {
      // Si el módulo no carga, el enlace sigue siendo la salida.
    }
    if (navegarSiFalla) {
      window.location.href = href;
      return true;
    }
    return false;
  },

  /**
   * Reabre el drawer si la URL trae ?expediente=... (recarga o enlace
   * compartido desde Salud). Se reintenta en cada render hasta que la lista
   * de beneficiarios esté hidratada.
   */
  _abrirExpedienteDesdeUrl() {
    if (this._autoExpedienteHecho) return;
    const exp = new URLSearchParams(window.location.search).get("expediente");
    if (!exp) return;
    if (!(this._allBeneficiarios || []).length) return;
    this._autoExpedienteHecho = true;
    let href;
    if (exp.startsWith("persona:")) {
      href = `/expediente?persona=${encodeURIComponent(exp.slice(8))}&archivo=1`;
    } else if (exp.startsWith("codigo:")) {
      href = `/expediente?codigo=${encodeURIComponent(exp.slice(7))}&archivo=1`;
    } else {
      href = `/expediente?id=${encodeURIComponent(exp)}`;
    }
    void this._abrirExpedienteDrawer(href, null, false).then((abierto) => {
      if (abierto) return;
      ToastView.show(
        "Expediente no disponible",
        "No se encontró un registro para ese enlace. Puede haber sido dado de baja definitiva.",
        "danger",
      );
      const url = new URL(window.location.href);
      url.searchParams.delete("expediente");
      window.history.replaceState(window.history.state, "", url.toString());
    });
  },

  /**
   * Enlace al expediente del usuario. Usa id para activos; para retirados
   * cae a codigo/persona para no abrir un homónimo del padrón activo.
   */
  _urlExpediente(b) {
    if (!b) return "/expediente";
    const inactivo = b.estado === "Inactivo" || b.estado === "Retirado";
    if (!inactivo && b.id != null && b.id !== "") {
      return `/expediente?id=${encodeURIComponent(b.id)}`;
    }
    const params = new URLSearchParams();
    if (inactivo) params.set("archivo", "1");
    if (b._personaId) params.set("persona", b._personaId);
    else if (b.codigo) params.set("codigo", b.codigo);
    else if (b.id != null && b.id !== "") params.set("id", b.id);
    const qs = params.toString();
    return qs ? `/expediente?${qs}` : "/expediente";
  },

  /**
   * Interpreta una fecha date-only (YYYY-MM-DD) como fecha local. `new Date`
   * la lee como UTC y en Perú (UTC−5) el día se mostraba uno antes.
   */
  _fechaDeRegistro(fecha) {
    if (!fecha) return null;
    const texto = String(fecha).slice(0, 10);
    const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    if (partes) return new Date(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]));
    const d = new Date(fecha);
    return isNaN(d.getTime()) ? null : d;
  },

  _fechaISOlocal(fecha) {
    const d = this._fechaDeRegistro(fecha);
    if (!d) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const dia = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${dia}`;
  },

  /** Formatea peso y talla evitando concatenar "No disponible" con unidades. */
  _formatearAntropometria(peso, talla, vacio = "Sin registro") {
    if (peso == null && talla == null) return vacio;
    const p = peso != null ? `${escapar(peso)} kg` : "—";
    const t = talla != null ? `${escapar(talla)} cm` : "—";
    return `${p} / ${t}`;
  },

  _chipTendenciaHb(b) {
    const tams = Array.isArray(b.tamizajes) ? b.tamizajes.filter(t => t.hb != null) : [];
    if (tams.length < 2) return "";
    const ult = Number(tams[0].hb);
    const prev = Number(tams[1].hb);
    if (isNaN(ult) || isNaN(prev)) return "";
    const delta = Number((ult - prev).toFixed(1));
    const prevTxt = escapar(prev);
    if (delta === 0) {
      return ` <span title="Sin cambio frente a la prueba anterior (${prevTxt} g/dL)" style="font-size:11px; font-weight:700; color:var(--text-muted);">(igual)</span>`;
    }
    const mejora = delta > 0; // subir Hb es mejorar
    const color = mejora ? "var(--text-success)" : "var(--text-danger)";
    const signo = mejora ? "▲" : "▼";
    return ` <span title="Prueba anterior: ${prevTxt} g/dL" style="font-size:11px; font-weight:800; color:${color}; white-space:nowrap;">${signo} ${Math.abs(delta)}</span>`;
  },

  /**
   * Mini-grafica SVG de la evolucion de la Hb en el modal de historial.
   * La lista llega de la nube con la mas reciente primero, aqui se invierte a
   * orden cronologico. Con menos de dos puntos no hay evolucion y no se pinta.
   * La linea punteada marca 11.0 g/dL (umbral MINSA); cada punto lleva el
   * color de su semaforo y el ultimo se resalta con su valor.
   */
  _sparklineHb(registros) {
    const puntos = registros
      .filter(t => t.hb != null && !isNaN(Number(t.hb)))
      .slice()                       // copia: no revolvemos la lista del modal
      .reverse();                    // cronologico: mas antiguo → mas reciente
    if (puntos.length < 2) return "";

    const cont = document.getElementById("histTamListado");
    const w = Math.max(220, Math.min(520, (cont && cont.clientWidth ? cont.clientWidth : 360) - 48));
    const h = 76;
    const izq = 10, der = 46, arriba = 10, abajo = 20; // margen der para la etiqueta final
    const ancho = w - izq - der, alto = h - arriba - abajo;

    const vals = puntos.map(t => Number(t.hb));
    let lo = Math.min(...vals, 11);
    let hi = Math.max(...vals, 11);
    const holgura = Math.max((hi - lo) * 0.18, 0.6);
    lo = Math.max(0, lo - holgura);
    hi = hi + holgura;

    const px = i => izq + (i * ancho) / (puntos.length - 1);
    const py = v => arriba + ((hi - v) / (hi - lo)) * alto;

    const linea = vals.map((v, i) => `${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(' ');
    const y11 = py(11).toFixed(1);
    const y11Visible = 11 >= lo && 11 <= hi;

    const puntosSvg = puntos.map((t, i) => {
      const calc = AnemiaCalculator.calculate(vals[i]);
      const fecha = this._fechaDeRegistro(t.fecha);
      const fechaTxt = fecha && !isNaN(fecha.getTime())
        ? fecha.toLocaleDateString("es-PE", { day: "2-digit", month: "short" })
        : "sin fecha";
      const esUltimo = i === puntos.length - 1;
      return `
        <circle cx="${px(i).toFixed(1)}" cy="${py(vals[i]).toFixed(1)}" r="${esUltimo ? 4.5 : 2.8}"
          fill="${calc.color}" ${esUltimo ? 'stroke="var(--surface-1)" stroke-width="1.5"' : ''}>
          <title>${escapar(fechaTxt)}: ${escapar(vals[i])} g/dL — ${escapar(calc.label)}</title>
        </circle>`;
    }).join('');

    const ultimo = vals[vals.length - 1];
    const etiquetaFinal = `
      <text x="${(w - der + 6).toFixed(1)}" y="${(py(ultimo) + 3.5).toFixed(1)}"
        font-size="10.5" font-weight="800" font-family="var(--mono-font)"
        fill="${AnemiaCalculator.calculate(ultimo).color}">${escapar(ultimo)}</text>`;

    return `
      <div style="background:var(--surface-2); border:1px solid var(--border-subtle); border-radius:var(--radius-sm); padding:12px 14px 8px; margin-bottom:6px;">
        <div style="font-size:11px; text-transform:uppercase; font-weight:700; color:var(--text-dim); letter-spacing:0.5px; margin-bottom:4px;">
          Evolución de Hb (g/dL) · ${puntos.length} pruebas${y11Visible ? " · línea punteada = 11.0" : ""}
        </div>
        <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Evolución del valor de hemoglobina">
          ${y11Visible ? `<line x1="${izq}" y1="${y11}" x2="${(w - der).toFixed(1)}" y2="${y11}" stroke="var(--text-success)" stroke-width="1" stroke-dasharray="3 3" opacity="0.7" />` : ""}
          <polyline points="${linea}" fill="none" stroke="var(--text-brand)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          ${puntosSvg}
          ${etiquetaFinal}
        </svg>
      </div>`;
  },

  /**
   * Filas del historial, la mas reciente primero (orden con el que la nube
   * entrega la lista). Si el usuario no trae lista padronizada (datos viejos
   * de seed), el valor unico del padron se presenta como unico punto.
   */
  _renderTamizajes(b) {
    const registros = Array.isArray(b.tamizajes) && b.tamizajes.length
      ? b.tamizajes
      : (b.hb != null ? [{ fecha: "", hb: b.hb, anemia: b.anemia, peso: b.peso, talla: b.talla }] : []);

    if (registros.length === 0) {
      return `
        <div class="hist-empty">
          Sin tamizajes de hemoglobina registrados para este usuario.
        </div>`;
    }

    return this._sparklineHb(registros) + registros.map((t, idx) => {
      const calc = AnemiaCalculator.calculate(t.hb);
      const fecha = this._fechaDeRegistro(t.fecha);
      const fechaTxt = fecha && !isNaN(fecha.getTime())
        ? fecha.toLocaleDateString("es-PE", { day: "2-digit", month: "short", year: "numeric" })
        : "Fecha no registrada";
      const ptTxt = this._formatearAntropometria(t.peso, t.talla);
      const color = calc.clase === "Leve" ? "var(--gt-orange)" : calc.color;

      return `
        <div class="hist-row" role="listitem">
          <span class="hist-row-dot" aria-hidden="true" style="background:${color};"></span>
          <div class="hist-row-main">
            <div class="hist-row-top">
              <span class="hist-row-hb">${escapar(t.hb)} <span class="hist-row-unit">g/dL</span></span>
              <span class="hist-row-state">${escapar(calc.label)}</span>
              ${idx === 0 ? `<span class="chip chip--blue">Última prueba</span>` : ""}
            </div>
            <div class="hist-row-meta">${escapar(fechaTxt)}</div>
            <div class="hist-row-action">
              <strong>Acción sugerida:</strong> ${escapar(calc.accion)}
            </div>
            ${t._tamizajeId ? `
              <div id="tamDesact_${idx}" class="hist-desact" style="display:none;">
                <p class="hist-desact-aviso">
                  Vas a desactivar la prueba del <strong>${escapar(fechaTxt)}</strong> (${escapar(t.hb)} g/dL).
                  No se borra: deja de contar en el historial y queda auditada.
                </p>
                <input id="tamDesactMotivo_${idx}" type="text" class="form-control hist-desact-input" maxlength="140"
                  placeholder="Motivo (obligatorio), p. ej. captura errónea"
                  data-pdi-on="keydown"
                  ${attrsDe(`window.PDI?.SaludCredView?.teclaDesactivar ? window.PDI.SaludCredView.teclaDesactivar(event, ${idx}) : null`)} />
                <div class="hist-desact-actions">
                  <button type="button" class="btn-action btn-secondary"
                    ${attrsDe(`window.ocultarMotivoDesactivar ? window.ocultarMotivoDesactivar(${idx}) : null`)}>Cancelar</button>
                  <button type="button" class="btn-action primary"
                    ${attrsDe(`window.confirmarDesactivarPrueba ? window.confirmarDesactivarPrueba(${idx}) : null`)}>Confirmar</button>
                </div>
              </div>` : ""}
          </div>
          <div class="hist-row-side">
            <span class="hist-row-side-label">Peso / talla</span>
            <div>${ptTxt}</div>
            ${t._tamizajeId ? `
              <button type="button" class="hist-row-danger"
                ${attrsDe(`window.abrirMotivoDesactivar ? window.abrirMotivoDesactivar(${idx}) : null`)}
                title="Desactivar la prueba del ${escapar(fechaTxt)} (${escapar(t.hb)} g/dL)"
                aria-label="Desactivar la prueba del ${escapar(fechaTxt)} (${escapar(t.hb)} g/dL)">
                ${iconHtml("accion.eliminar", { size: 16 })}
              </button>` : ""}
          </div>
        </div>
      `;
    }).join("");
  },

  closeModalHistorialTamizaje() {
    const modal = document.getElementById("modalHistorialTamizaje");
    if (!modal) return;
    this._ocultarFormularioNuevaPrueba();
    // El fondo recupera su estado antes de devolver el foco: si #mainContent
    // sigue inerte, el disparador no puede recibirlo.
    this._inertarFondoHistorial(false);
    // El foco sale antes de inert/aria-hidden: así Chrome no bloquea el
    // elemento enfocado ni deja el aviso de accesibilidad en consola.
    this._sacarFocoDelModal(modal, this._focoHistorial);
    this._pruebaUsuarioId = null;
    this._focoHistorial = null;
    modal.classList.remove("open", "is-form-step");
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");
  },

  // ---------------------------------------------------------------------------
  //  Añadir prueba de hemoglobina (append-only)
  // ---------------------------------------------------------------------------
  /** Despliega el formulario de nueva prueba del usuario del modal abierto. */
  mostrarFormularioNuevaPrueba() {
    if (!this._pruebaUsuarioId) return;
    const modal = document.getElementById("modalHistorialTamizaje");
    const form = document.getElementById("formNuevaPrueba");
    if (!modal || !form) return;

    if (!this._formKeydownListo) {
      this._formKeydownListo = true;
      form.addEventListener("keydown", (evento) => {
        if (evento.key !== "Enter" || evento.isComposing) return;
        const etiqueta = evento.target?.tagName;
        if (etiqueta === "BUTTON" || etiqueta === "TEXTAREA") return;
        evento.preventDefault();
        void this.guardarNuevaPrueba();
      });
    }

    // Solo la primera entrada limpia el formulario. Volver y regresar debe
    // conservar el borrador: nunca se borra lo que la facilitadora escribió.
    if (!this._formularioIniciado) {
      const fechaInput = document.getElementById("nuevaPruebaFecha");
      if (fechaInput) {
        const hoy = new Date();
        const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
        fechaInput.max = hoyStr;
        fechaInput.value = hoyStr;
      }
      ["nuevaPruebaHb", "nuevaPruebaPeso", "nuevaPruebaTalla"].forEach(idEl => {
        const campo = document.getElementById(idEl);
        if (campo) campo.value = "";
      });
      this._formularioIniciado = true;
      this._actualizarPreviewNuevaPrueba();
    }

    form.style.display = "flex";
    this._setPasoHistorial("formulario");
    const body = modal.querySelector(".modal-body");
    if (body) body.scrollTop = 0;
    requestAnimationFrame(() => {
      const campo = document.getElementById("nuevaPruebaFecha");
      if (campo) campo.focus({ preventScroll: true });
    });
  },

  /** Recoge el formulario sin perder el listado ni el usuario activo. */
  _ocultarFormularioNuevaPrueba() {
    const form = document.getElementById("formNuevaPrueba");
    if (form) form.style.display = "none";
    this._setPasoHistorial("historial");
  },

  /** Semáforo MINSA en vivo mientras se digita el valor de Hb. */
  _actualizarPreviewNuevaPrueba() {
    const campo = document.getElementById("nuevaPruebaHb");
    const diagEl = document.getElementById("nuevaPruebaPreviewDiagnostico");
    const accionEl = document.getElementById("nuevaPruebaPreviewAccion");
    if (!campo || !diagEl || !accionEl) return;

    const calc = AnemiaCalculator.calculate(campo.value);
    const vacio = String(campo.value).trim() === "";
    diagEl.textContent = vacio ? "Completa la Hb para ver el diagnóstico." : calc.label;
    diagEl.style.color = vacio ? "var(--text-muted)" : calc.color;
    accionEl.textContent = vacio
      ? "Ingresa el valor de hemoglobina para calcular la clasificación y la acción sugerida."
      : `Acción: ${calc.accion}`;
  },

  /**
   * Valida y registra el dosaje. Reglas: fecha obligatoria no futura y sin
   * duplicar un día ya registrado para el usuario; Hb obligatoria dentro del
   * rango clinicamente plausible (3-20 g/dL); peso y talla opcionales.
   */
  async guardarNuevaPrueba() {
    const b = this._allBeneficiarios.find(x => x.id === this._pruebaUsuarioId)
      || (window.PDI?.BeneficiarioModel?.getById ? window.PDI.BeneficiarioModel.getById(this._pruebaUsuarioId) : null);
    if (!b) return;

    const valorDe = id => document.getElementById(id);
    const fechaStr = (valorDe("nuevaPruebaFecha") || {}).value || "";
    const pesoRaw = (valorDe("nuevaPruebaPeso") || {}).value || "";
    const tallaRaw = (valorDe("nuevaPruebaTalla") || {}).value || "";
    const hbVal = parseFloat((valorDe("nuevaPruebaHb") || {}).value);

    const aviso = (campo, msg) => {
      marcarError(campo, msg);
    };

    if (!fechaStr) return aviso("nuevaPruebaFecha", "Indica la fecha en que se tomó el dosaje.");
    // Comparación por día local: el <input type="date"> entrega YYYY-MM-DD y
    // comparar contra el final del día rechazaba el día de hoy hasta las 23:59.
    const hoy = new Date();
    const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    if (fechaStr > hoyStr) return aviso("nuevaPruebaFecha", "El dosaje se registra con fecha igual o anterior a hoy.");
    if (Array.isArray(b.tamizajes) && b.tamizajes.some(t => String(t.fecha || "").slice(0, 10) === fechaStr)) {
      return aviso("nuevaPruebaFecha", "Ya existe una prueba registrada para ese día; completa el formulario con otra fecha.");
    }
    if (isNaN(hbVal) || hbVal < 3 || hbVal > 20) {
      return aviso("nuevaPruebaHb", "El valor debe estar entre 3.0 y 20.0 g/dL (rango clínicamente plausible).");
    }
    const pesoVal = parseFloat(pesoRaw);
    if (pesoRaw !== "" && (isNaN(pesoVal) || pesoVal <= 0 || pesoVal > 60)) {
      return aviso("nuevaPruebaPeso", "Si se registra el peso, debe estar entre 0.1 y 60 kg.");
    }
    const tallaVal = parseFloat(tallaRaw);
    if (tallaRaw !== "" && (isNaN(tallaVal) || tallaVal <= 0 || tallaVal > 180)) {
      return aviso("nuevaPruebaTalla", "Si se registra la talla, debe estar entre 0.1 y 180 cm.");
    }

    const calc = AnemiaCalculator.calculate(hbVal);
    const prueba = {
      fecha: fechaStr,
      hb: hbVal,
      // Valor exacto del esquema: 'Regular' | 'Anemia leve' | 'Anemia moderada'
      // | 'Anemia grave'. calc.label está pensado para mostrar, no para guardar.
      resultado: calc.resultadoDb || AnemiaCalculator.resultadoDb(calc.clase) || "Regular",
      // Clave canónica: la que comparan filtros y conteos del panel.
      anemia: calc.clase || "Normal",
      peso: pesoRaw !== "" ? pesoVal : null,
      talla: tallaRaw !== "" ? tallaVal : null,
    };

    const modelo = window.PDI?.BeneficiarioModel;
    const botonGuardar = document.getElementById("btnHistGuardarDosaje");
    const botonLabel = document.getElementById("btnHistGuardarLabel");
    const estadoVivo = document.getElementById("histTamEstado");
    const form = document.getElementById("formNuevaPrueba");

    const setGuardando = (activo) => {
      if (botonGuardar) {
        botonGuardar.disabled = activo;
        botonGuardar.setAttribute("aria-busy", activo ? "true" : "false");
      }
      if (botonLabel) botonLabel.textContent = activo ? "Guardando…" : "Guardar dosaje";
      if (form) {
        form.setAttribute("aria-busy", activo ? "true" : "false");
        form.querySelectorAll("input").forEach((campo) => { campo.disabled = activo; });
      }
      if (estadoVivo) estadoVivo.textContent = activo ? "Guardando dosaje…" : "";
    };

    // El formulario no se cierra hasta que la nube confirma. Si falla, los
    // valores siguen ahí y la facilitadora puede reintentar sin volver a medir.
    setGuardando(true);
    let filaGuardada = null;
    try {
      filaGuardada = modelo?.registrarTamizaje ? await modelo.registrarTamizaje(b.id, prueba) : null;
    } catch (error) {
      filaGuardada = null;
    }
    setGuardando(false);

    if (!filaGuardada) {
      // El modelo ya revirtió el cambio optimista; no se toca la lista.
      if (estadoVivo) {
        estadoVivo.textContent = "No se pudo guardar el dosaje. Revisa la conexión y vuelve a intentar.";
      }
      ToastView.show(
        "No se pudo guardar el dosaje",
        "Revisa la conexión y vuelve a intentar. Los datos siguen en el formulario.",
        "danger",
      );
      const campoHb = document.getElementById("nuevaPruebaHb");
      if (campoHb) campoHb.focus({ preventScroll: true });
      return;
    }

    this._formularioIniciado = false;
    this._ocultarFormularioNuevaPrueba();
    this.applyFilters(); // la fila del padron pasa al nuevo valor vigente

    const pintarLista = () => {
      const listado = document.getElementById("histTamListado");
      if (listado) listado.innerHTML = this._renderTamizajes(b);
    };
    pintarLista();

    if (estadoVivo) estadoVivo.textContent = `Dosaje guardado: ${prueba.hb} g/dL, ${calc.label}.`;
    ToastView.show(
      "Dosaje guardado",
      `${prueba.hb} g/dL · ${calc.label}`,
      "success",
    );

    // Bitácora: los filtros de auditoria ya reconocen la accion "Tamizaje".
    const rol = localStorage.getItem("pdi_active_role") || "facilitadora";
    const cargo = rol === "admin"
      ? "Administrador de Sistemas TI"
      : (rol === "coord" ? "Dirección y Coordinación General" : "Facilitadora Nutricional");
    const audit = window.PDI?.AuditModel || AuditModel;
    if (audit) {
      audit.log(
        localStorage.getItem("pdi_usuario_nombre") || "Especialista Salud PDI",
        cargo,
        "Tamizaje CRED Registrado",
        b.codigo,
        `Nuevo dosaje de hemoglobina: ${b.nombres} ${b.apellidos} → ${prueba.hb} g/dL (${calc.label}).`,
        "Válido"
      );
    }


    // La nube confirma la escritura y realinea ids y fechas canonicas.
    try {
      if (window.PDI?.DB?.refrescarDesdeNube) await window.PDI.DB.refrescarDesdeNube();
      const vigente = window.PDI?.BeneficiarioModel?.getById(b.id) || b;
      if (document.getElementById("modalHistorialTamizaje")?.classList.contains("open")) {
        const listaViva = document.getElementById("histTamListado");
        if (listaViva) listaViva.innerHTML = this._renderTamizajes(vigente);
      }
    } catch (e) {
      // La interfaz ya refleja el cambio optimista; la siguiente hidratacion corrige.
    }
  },

  // ---------------------------------------------------------------------------
  //  Desactivar prueba (soft delete) y exportación del historial
  // ---------------------------------------------------------------------------
  /** Abre el panel de motivo de desactivación de la fila idx del listado. */
  abrirMotivoDesactivar(idx) {
    const panel = document.getElementById(`tamDesact_${idx}`);
    if (!panel) return;
    panel.style.display = "flex";
    const campo = document.getElementById(`tamDesactMotivo_${idx}`);
    if (campo) { campo.value = ""; campo.focus(); }
  },

  /** Recoge el panel de motivo sin tocar la fila. */
  ocultarMotivoDesactivar(idx) {
    const panel = document.getElementById(`tamDesact_${idx}`);
    if (panel) panel.style.display = "none";
  },

  /**
   * Confirma la desactivación: motivo obligatorio (queda en la bitácora, que
   * es el registro inalterable), la fila sale del historial (optimista) y la
   * nube la marca activo = false. Solo procede si la fila trae id canónico.
   */
  /** Enter confirma; el resto de teclas no hace nada. Se enlaza sin inline handler. */
  teclaDesactivar(evento, idx) {
    if (!evento || evento.key !== 'Enter') return;
    void this.confirmarDesactivarPrueba(idx);
  },

  async confirmarDesactivarPrueba(idx) {
    const b = this._allBeneficiarios.find(x => x.id === this._pruebaUsuarioId)
      || (window.PDI?.BeneficiarioModel?.getById ? window.PDI.BeneficiarioModel.getById(this._pruebaUsuarioId) : null);
    if (!b || !Array.isArray(b.tamizajes)) return;

    const fila = b.tamizajes[idx];
    if (!fila || !fila._tamizajeId) return; // fila sin id canonico (datos seed)

    const motivo = ((document.getElementById(`tamDesactMotivo_${idx}`) || {}).value || "").trim();
    if (motivo.length < 4) {
      marcarError(`tamDesactMotivo_${idx}`, "Describe por qué se desactiva la prueba (mínimo 4 caracteres).");
      return;
    }

    const fecha = this._fechaDeRegistro(fila.fecha);
    const fechaTxt = fecha && !isNaN(fecha.getTime())
      ? fecha.toLocaleDateString("es-PE", { day: "2-digit", month: "long", year: "numeric" })
      : "fecha no registrada";

    // Optimista: el modelo saca la fila en memoria; la nube confirma después.
    const modelo = window.PDI?.BeneficiarioModel;
    const pendiente = modelo?.desactivarTamizaje
      ? modelo.desactivarTamizaje(b.id, fila._tamizajeId)
      : null;

    const pintarLista = () => {
      const listado = document.getElementById("histTamListado");
      if (listado) listado.innerHTML = this._renderTamizajes(b);
    };
    pintarLista();
    this.applyFilters(); // la fila del padron pasa a su valor vigente real

    const desactivada = pendiente ? await pendiente : null;
    if (!desactivada) {
      // La nube rechazó el cambio: el modelo restauró la fila y sus valores.
      this.applyFilters();
      pintarLista();
      ToastView.show(
        "No se pudo desactivar la prueba",
        "Revisa la conexión y vuelve a intentar. La prueba sigue en el historial.",
        "danger",
      );
      return;
    }

    // Bitácora: el motivo vive aqui, en el registro inalterable de auditoría.
    const rol = localStorage.getItem("pdi_active_role") || "facilitadora";
    const cargo = rol === "admin"
      ? "Administrador de Sistemas TI"
      : (rol === "coord" ? "Dirección y Coordinación General" : "Facilitadora Nutricional");
    const audit = window.PDI?.AuditModel || AuditModel;
    if (audit) {
      audit.log(
        localStorage.getItem("pdi_usuario_nombre") || "Especialista Salud PDI",
        cargo,
        "Tamizaje CRED Desactivado",
        b.codigo,
        `Prueba del ${fechaTxt} (${fila.hb} g/dL) desactivada. Motivo: ${motivo}`,
        "Válido"
      );
    }
    (window.PDI?.ToastView || ToastView).show(
      "Prueba Desactivada",
      `La prueba del ${fechaTxt} ya no cuenta para el historial de ${b.nombres} ${b.apellidos}.`,
      "success"
    );

    try {
      if (window.PDI?.DB?.refrescarDesdeNube) await window.PDI.DB.refrescarDesdeNube();
      const vigente = window.PDI?.BeneficiarioModel?.getById(b.id) || b;
      if (document.getElementById("modalHistorialTamizaje")?.classList.contains("open")) {
        const listaViva = document.getElementById("histTamListado");
        if (listaViva) listaViva.innerHTML = this._renderTamizajes(vigente);
      }
    } catch (e) {
      // La interfaz ya reflejó el cambio optimista; la siguiente hidratacion corrige.
    }
  },

  /**
   * Exporta el historial visible del usuario como .csv (formato único global).
   */
  exportarHistorialCsv() {
    const b = this._allBeneficiarios.find(x => x.id === this._pruebaUsuarioId)
      || (window.PDI?.BeneficiarioModel?.getById ? window.PDI.BeneficiarioModel.getById(this._pruebaUsuarioId) : null);
    if (!b) return;
    const regs = Array.isArray(b.tamizajes) && b.tamizajes.length
      ? b.tamizajes
      : (b.hb != null ? [{ fecha: "", hb: b.hb, peso: b.peso, talla: b.talla }] : []);
    if (regs.length === 0) {
      (window.PDI?.ToastView || ToastView).show(
        "Sin datos para exportar", "Este usuario no tiene pruebas activas.", "warning");
      return;
    }

    const encabezados = [
      "Fecha", "Hemoglobina (g/dL)", "Peso (kg)", "Talla (cm)",
      "Diagnóstico MINSA", "Acción sugerida",
    ];
    const filas = regs.map(t => {
      const calc = AnemiaCalculator.calculate(t.hb);
      return [
        this._fechaISOlocal(t.fecha),
        t.hb ?? "", t.peso ?? "", t.talla ?? "",
        calc.label, calc.accion,
      ];
    });

    const archivo = `tamizajes_${String(b.codigo || "usuario").replace(/[^\w-]+/g, "_")}_${this._fechaISOlocal(new Date())}.csv`;
    const generar = () => CsvExporter.descargar(archivo, encabezados, filas);

    const exportador = window.PDI?.Exportar;
    if (exportador?.ejecutar) {
      return exportador.ejecutar({
        boton: document.querySelector('[data-export="salud-historial"]'),
        generar,
      });
    }
    return generar();
  },

  /**
   * Abre el historial del usuario y despliega el formulario de dosaje.
   * Se usa desde la acción de cada fila y de la tarjeta móvil.
   */
  registrarDosaje(id) {
    this.openHistorialTamizaje(id);
    this.mostrarFormularioNuevaPrueba();
    requestAnimationFrame(() => {
      const campo = document.getElementById("nuevaPruebaFecha");
      if (campo) campo.focus();
    });
  },

  /**
   * Acción desde el panel rápido: fija un filtro de forma determinista (no lo
   * alterna como el desplegable), repinta tabla, chips y panel, y baja hasta
   * la tabla de evaluaciones. Pulsar de nuevo la misma clase lo despeja.
   */
  aplicarFiltroDashboard(tipo, valor) {
    if (tipo === "clase") {
      const yaActivo = this._filterAnemia.length === 1 && this._filterAnemia[0] === valor;
      this._filterAnemia = yaActivo ? [] : [valor];
      this._updateAnemiaDropdownUI();
      this.applyFilters();
      this._persistirFiltros();
    } else if (tipo === "hb") {
      this.selectHbNivel(valor, null);
    } else if (tipo === "todo") {
      this.resetFilters();
    }
    const tabla = document.getElementById("cardSaludEvaluaciones");
    if (tabla) {
      tabla.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.SaludCredView = SaludCredView;
  window.dashboardFiltrar = (tipo, valor) => SaludCredView.aplicarFiltroDashboard(tipo, valor);
  window.filterSaludSearch = (val) => SaludCredView.filterBySearch(val);
  window.clearSaludSearch = () => SaludCredView.clearSearch();
  window.toggleSaludAnemia = (val) => SaludCredView.toggleAnemia(val);
  window.toggleSaludSede = (val) => SaludCredView.toggleSede(val);
  window.selectSaludHb = (val, label) => SaludCredView.selectHbNivel(val, label);
  window.selectSaludTamizaje = (val) => SaludCredView.selectTamizaje(val);
  window.removeSaludChip = (key, val) => SaludCredView.removeFilter(key, val);
  window.resetSaludFilters = () => SaludCredView.resetFilters();
  window.saludSetPageSize = (size) => SaludCredView.setPageSize(size);
  window.saludPrevPage = () => SaludCredView.prevPage();
  window.saludNextPage = () => SaludCredView.nextPage();
  window.openHistorialTamizaje = (id) => SaludCredView.openHistorialTamizaje(id);
  window.closeHistorialTamizaje = () => SaludCredView.closeModalHistorialTamizaje();
  window.registrarDosaje = (id) => SaludCredView.registrarDosaje(id);
  window.mostrarFormularioNuevaPrueba = () => SaludCredView.mostrarFormularioNuevaPrueba();
  window.ocultarFormularioNuevaPrueba = () => SaludCredView._ocultarFormularioNuevaPrueba();
  window.actualizarPreviewNuevaPrueba = () => SaludCredView._actualizarPreviewNuevaPrueba();
  window.guardarNuevaPrueba = () => SaludCredView.guardarNuevaPrueba();
  window.abrirMotivoDesactivar = (idx) => SaludCredView.abrirMotivoDesactivar(idx);
  window.ocultarMotivoDesactivar = (idx) => SaludCredView.ocultarMotivoDesactivar(idx);
  window.confirmarDesactivarPrueba = (idx) => SaludCredView.confirmarDesactivarPrueba(idx);
  window.exportarHistorialCsv = () => SaludCredView.exportarHistorialCsv();
}
