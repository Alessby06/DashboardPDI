import { attrsDe } from '../core/inlineCall.js';
import { prepararFilas, animarFilas, pintarTarjetas } from '../utils/FlipTabla.js';
// Vista: Padrón y Gestión de Voluntariados y Personal Comunitario (PDI)
// Asociación Cultural Johannes Gutenberg - Lima Norte

import { VoluntarioModel } from '../models/VoluntarioModel.js';
import { SesionModel } from '../models/SesionModel.js';
import { TEMATICAS_A6, normalizarLugares } from '../core/consultasSesion.js';
import { crear as crearFiltros } from '../utils/Filters.js';
import { crearStore } from '../utils/FilterStore.js';
import { Responsive } from '../utils/Responsive.js';
import { AnimationEngine } from '../utils/AnimationEngine.js';
import { ToastView } from './ToastView.js';
import { AuditModel } from '../models/AuditModel.js';
import { escapar, escaparEnManejador } from "../utils/HtmlHelper.js";
import { marcarError } from "../utils/FieldError.js";
import { OPCIONES_VOLUNTARIADO, SERVICIOS_VOLUNTARIADO, claseAvatarServicio, claseLineaServicio, nombreServicioVisible } from '../../data/opcionesBeneficiario.js';
import { SEDES_POR_DISTRITO, etiquetaSede } from '../core/catalogos.js';
import { SedeModel } from '../models/SedeModel.js';
import { contarOpciones } from "../utils/FacetCounts.js";
import { CsvExporter } from '../utils/CsvExporter.js';
import { initSortMenu } from "../ui/SortMenu.js";
import { confirmar } from "../ui/confirmacion.js";
import { iconHtml } from '../../data/iconos.js';
import { comprimirImagen } from '../utils/ImagenHelper.js';
import {
  formatearDisponibilidad,
  parseDisponibilidad,
  rangoDisponibilidadValido,
} from '../utils/disponibilidad.js';
import {
  copyEstadoSesiones,
  estadisticasSesiones,
  estadoSesiones,
  filtrarSesiones,
  sedesDeSesiones,
} from '../utils/sesionesVista.js';
import { hoyLocal } from '../utils/fechaLocal.js';
// Etiquetas de servicio desde el catálogo único de programas: un programa
// nuevo aparece en chips y desplegables sin tocar nada aquí.
const SERVICIO_LABELS = Object.fromEntries(
  OPCIONES_VOLUNTARIADO.map((opcion) => [opcion.valor, opcion.etiqueta]),
);

// Filtros del padrón de voluntarios que viajan en la URL.
const FILTROS_VOLUNTARIOS = {
  q:        { valor: "" },
  distrito: { valor: [], valores: Object.keys(SEDES_POR_DISTRITO), multiple: true },
  servicio: { valor: [], valores: SERVICIOS_VOLUNTARIADO, multiple: true },
  // El rol no tiene desplegable: se marca desde las pildoras de cada fila, asi
  // que el dominio son los roles que existan en los datos, no una lista cerrada.
  // Por eso se declara sin `valores` y Filters.js lo acota por longitud y
  // caracteres. Fijar aqui una lista seria hacer que un rol nuevo no se pudiera
  // filtrar ni compartir por enlace.
  rol:      { valor: [], multiple: true },
  estado:   { valor: "all", valores: ["all", "Activo", "En Pausa", "Inactivo"] },
};

const FACETAS_VOLUNTARIOS = {
  distrito: { tipo: "multi", opciones: Object.keys(SEDES_POR_DISTRITO), defecto: [] },
  servicio: { tipo: "multi", opciones: SERVICIOS_VOLUNTARIADO, defecto: [] },
  rol: { tipo: "multi", defecto: [] },
  estado: { tipo: "single", opciones: FILTROS_VOLUNTARIOS.estado.valores, defecto: "all" },
};

export const VoluntariadosView = {
  _voluntarios: [],
  _searchQuery: "",
  _filterDistrito: [],
  _filterServicio: [],
  _filterRol: [],
  _filterEstado: "all",
  _filteredList: [],
  _haEntrado: false,
  _lastRenderSerial: "",
  _currentPage: 1,
  _pageSize: 20,
  _sortKey: "apellido",
  _sortDir: "asc",
  _guardando: false,
  _guardandoSesion: false,
  _eliminando: false,
  _sesionVoluntarioId: null,
  _sesionDisparador: null,
  _sesionPickerLugares: null,
  _sesionPickerAsistentes: null,
  _sesionPickerFacilitador: "",
  _sesionEstadoListo: null,
  _sesionesFiltros: { q: "", sede: "all", orden: "reciente" },
  _vistaVoluntarios: "voluntarios",
  _disponibilidadLegacy: "",

  reiniciarEntrada() {
    this._haEntrado = false;
    this._lastRenderSerial = "";
    this._filtrosLeidos = false;
    this._sesionesFiltros = { q: "", sede: "all", orden: "reciente" };
  },

  _getEffectivePageSize() {
    if (Responsive.esMovil()) {
      return Math.min(20, this._pageSize || 20);
    }
    return Math.min(50, this._pageSize || 20);
  },

  _syncPageSizeSelectUI() {
    const select = document.getElementById("selectVoluntariosPageSize");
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
    const totalPages = Math.max(1, Math.ceil(this._filteredList.length / pageSize));
    this._currentPage = Math.min(totalPages, Math.max(1, page));
    this._renderTableAndCards(this._filteredList);
  },

  prevPage() {
    if (this._currentPage > 1) {
      this.goToPage(this._currentPage - 1);
    }
  },

  nextPage() {
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(this._filteredList.length / pageSize));
    if (this._currentPage < totalPages) {
      this.goToPage(this._currentPage + 1);
    }
  },

  _renderPagination(totalCount) {
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const startRecord = totalCount === 0 ? 0 : (this._currentPage - 1) * pageSize + 1;
    const endRecord = Math.min(totalCount, this._currentPage * pageSize);

    const infoEl = document.getElementById("voluntariosPaginationInfo");
    if (infoEl) {
      infoEl.textContent = totalCount === 0
        ? "Mostrando 0 de 0 voluntarios"
        : `Mostrando ${startRecord}–${endRecord} de ${totalCount} voluntarios`;
    }

    const pageNumEl = document.getElementById("voluntariosCurrentPageNum");
    if (pageNumEl) {
      pageNumEl.textContent = `Página ${this._currentPage} de ${totalPages}`;
    }

    const btnPrev = document.getElementById("btnVoluntariosPagePrev");
    if (btnPrev) {
      btnPrev.disabled = this._currentPage <= 1 || totalCount === 0;
    }

    const btnNext = document.getElementById("btnVoluntariosPageNext");
    if (btnNext) {
      btnNext.disabled = this._currentPage >= totalPages || totalCount === 0;
    }

    this._syncPageSizeSelectUI();
  },

  // Estado de edicion en curso. No va en la URL: es un modal, no una vista, y
  // relajar a alguien a mitad de una ficha es peor que no recorderlo.
  _currentEditingId: null,

  _filtros: null,
  _filtrosLeidos: false,

  _store: null,

  _obtenerStore() {
    if (!this._store) {
      this._store = crearStore(FACETAS_VOLUNTARIOS);
    }
    return this._store;
  },

  _espejarStore() {
    const s = this._obtenerStore().instantanea();
    this._filterDistrito = s.distrito;
    this._filterServicio = s.servicio;
    this._filterRol = s.rol;
    this._filterEstado = s.estado;
  },

  _obtenerFiltros() {
    if (!this._filtros) {
      this._filtros = crearFiltros(FILTROS_VOLUNTARIOS);
    }
    return this._filtros;
  },

  _persistirFiltros(extra) {
    this._obtenerFiltros().escribir({
      q: this._searchQuery,
      distrito: this._filterDistrito,
      servicio: this._filterServicio,
      rol: this._filterRol,
      estado: this._filterEstado,
      ...(extra || {}),
    });
  },

  _leerFiltrosDeURL() {
    if (this._filtrosLeidos) return;
    this._filtrosLeidos = true;

    const f = this._obtenerFiltros().leer();
    this._searchQuery = (f.q || "").toLowerCase();
    this._obtenerStore().cargar({
      distrito: f.distrito,
      servicio: f.servicio,
      rol: f.rol,
      estado: f.estado,
    });
    this._espejarStore();

    const input = document.getElementById("inputVoluntariosSearch");
    if (input) input.value = f.q;
    const clearBtn = document.getElementById("btnVoluntariosSearchClear");
    if (clearBtn) clearBtn.style.display = f.q ? "inline-flex" : "none";

    this._updateFilterDropdownUI();
  },

  init(voluntarios) {
    this._voluntarios = voluntarios || VoluntarioModel.getAll();
    this._attachEventListeners();
  },

  _attachEventListeners() {
    // Search input
    const searchInput = document.getElementById("inputVoluntariosSearch");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        this._searchQuery = e.target.value.toLowerCase().trim();
        const clearBtn = document.getElementById("btnVoluntariosSearchClear");
        if (clearBtn) clearBtn.style.display = this._searchQuery ? "inline-flex" : "none";
        this.applyFilters();
        this._persistirFiltros({ q: e.target.value });
      });
    }

    // Foto de perfil en el drawer de inscripción
    const fotoBox = document.getElementById("volFotoBox");
    const fotoInput = document.getElementById("volFotoInput");
    const fotoQuitarBtn = document.getElementById("volFotoQuitarBtn");
    if (fotoBox && fotoInput) {
      fotoBox.addEventListener("click", () => fotoInput.click());
      fotoInput.addEventListener("change", (e) => this._handleFotoUpload(e.target));
    }
    if (fotoQuitarBtn) {
      fotoQuitarBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this._resetFoto();
      });
    }

    // Disponibilidad: rango de días y horas; el texto se genera solo.
    ["volDispDiaInicio", "volDispDiaFin", "volDispHoraInicio", "volDispHoraFin"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("change", () => this._actualizarDisponibilidad());
    });

    // Sesiones: un alta compartida con Salud y un detalle de solo lectura.
    const btnNuevaSesion = document.getElementById("btnNuevaSesionA6");
    if (btnNuevaSesion) btnNuevaSesion.onclick = () => this.openModalSesionA6();
    const btnExportarSesiones = document.getElementById("btnExportSesionesCSV");
    if (btnExportarSesiones) btnExportarSesiones.onclick = () => this.exportarSesionesCSV();

    const btnCerrarDetalle = document.getElementById("btnCerrarDetalleSesion");
    if (btnCerrarDetalle) btnCerrarDetalle.onclick = () => this.closeDetalleSesion();
    const btnCerrarDetalleFoot = document.getElementById("btnCerrarDetalleSesionFoot");
    if (btnCerrarDetalleFoot) btnCerrarDetalleFoot.onclick = () => this.closeDetalleSesion();

    // La tabla y las tarjetas móviles se redibujan, así que el detalle va por
    // delegación: un solo listener aunque cambien las filas.
    document.addEventListener("click", (e) => {
      const boton = e.target.closest?.("[data-sesion-detalle]");
      if (boton) this.openDetalleSesion(boton.getAttribute("data-sesion-detalle"));
    });

    // Close dropdowns on outside click
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".custom-dropdown")) {
        document.querySelectorAll(".custom-dropdown.open").forEach(d => {
          if (d.id.startsWith("dropdownVoluntarios") || d.id === "dropdownVoluntariosFilterPanel") {
            d.classList.remove("open");
          }
        });
      }
    });
  },

  _initSort() {
    this._sortMenu = initSortMenu({
      id: "VoluntariosSort",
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
    this.applyFilters(false);
  },

  _ordenarLista(lista) {
    const dir = this._sortDir === "desc" ? -1 : 1;
    const nombre = (v) => `${v.apellidos || ""} ${v.nombres || ""}`;
    const peso = { Activo: 0, "En Pausa": 1, Inactivo: 2, Retirado: 3 };
    return [...lista].sort((a, b) => {
      let cmp = 0;
      switch (this._sortKey) {
        case "sede":
          cmp = String(a.sedeAsignada || "").localeCompare(String(b.sedeAsignada || ""), "es");
          break;
        case "distrito":
          cmp = String(a.distrito || "").localeCompare(String(b.distrito || ""), "es");
          break;
        case "servicio":
          cmp = String(a.servicio || "").localeCompare(String(b.servicio || ""), "es");
          break;
        case "rol":
          cmp = String(a.rol || "").localeCompare(String(b.rol || ""), "es");
          break;
        case "estado":
          cmp = (peso[a.estado] ?? 9) - (peso[b.estado] ?? 9);
          break;
        case "ingreso":
          cmp = String(a.fechaIngreso || "").localeCompare(String(b.fechaIngreso || ""));
          break;
        default:
          cmp = nombre(a).localeCompare(nombre(b), "es");
      }
      if (cmp === 0) cmp = nombre(a).localeCompare(nombre(b), "es");
      return cmp * dir;
    });
  },

  render(forzarAnimacion = false) {
    const esPrimeraEntrada = !this._haEntrado || forzarAnimacion;
    this._haEntrado = true;

    this._leerFiltrosDeURL();
    const tab = new URLSearchParams(window.location.search).get("tab");
    this._aplicarVista(tab === "sesiones" ? "sesiones" : "voluntarios", { actualizarUrl: false });
    this._initSort();
    this._voluntarios = VoluntarioModel.getAll();
    this._renderActiveChips();
    this._vigilarVariante();
    this.applyFilters(esPrimeraEntrada);
  },

  /**
   * Adelanta la tabla de Voluntariados en el documento entrante, para que la
   * instantánea de la View Transition no sea solo el renglón de carga. Se usa
   * la lista que la vista ya tenía en memoria; el render real la reemplaza en
   * cuanto corre, así que una diferencia de filtros se corrige en el siguiente
   * frame. Devuelve false si no hay nada que adelantar.
   */
  preSwap(doc, url) {
    if (!doc || !doc.getElementById('tbodyVoluntarios')) return false;
    if (url) {
      const ruta = new URL(url, location.href).pathname.replace(/\/+$/, '') || '/';
      if (ruta !== '/voluntariados') return false;
    }
    const lista = Array.isArray(this._filteredList) && this._filteredList.length
      ? this._filteredList
      : VoluntarioModel.getAll();
    if (!lista || !lista.length) return false;
    this._renderTableAndCards(lista, doc);
    doc.getElementById('voluntariosCargando')?.remove();
    return true;
  },

  /**
   * Se suscribe una sola vez por carga al cruce del corte de 768 px. Cuando se
   * cruza hay que repintar, porque la variante que estaba vacia es la que pasa
   * a verse: solo se dibuja la que se ve, y no las dos.
   */
  _vigilarVariante() {
    if (this._vigilaVariante) return;
    this._vigilaVariante = true;
    Responsive.alCambiarDeVariante(() => this.applyFilters(false));
  },

  /** Busqueda comun a la lista y a los contadores de faceta. */
  _aplicaBusqueda(lista) {
    if (!this._searchQuery) return lista;
    const normalize = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const q = normalize(this._searchQuery);
    return lista.filter(v => {
      const fullName = `${normalize(v.nombres)} ${normalize(v.apellidos)}`;
      const reverseName = `${normalize(v.apellidos)} ${normalize(v.nombres)}`;
      return fullName.includes(q) ||
        reverseName.includes(q) ||
        (v.dni && v.dni.includes(q)) ||
        (v.codigo && normalize(v.codigo).includes(q)) ||
        (v.sedeAsignada && normalize(v.sedeAsignada).includes(q)) ||
        (v.distrito && normalize(v.distrito).includes(q)) ||
        (v.servicio && normalize(v.servicio).includes(q)) ||
        (v.rol && normalize(v.rol).includes(q)) ||
        (v.celular && v.celular.includes(q));
    });
  },

  /**
   * Contadores de distrito, servicio, rol y estado. Cada faceta se cuenta con
   * las otras tres y la busqueda aplicadas, sin su propia seleccion.
   */
  _updateFacetCounts() {
    const base = this._aplicaBusqueda([...(this._voluntarios || [])]);

    const distritoOk = (v) => this._filterDistrito.length === 0 || this._filterDistrito.includes(v.distrito);
    const servicioOk = (v) => this._filterServicio.length === 0 || this._filterServicio.includes(v.servicio);
    const rolOk = (v) => this._filterRol.length === 0 || this._filterRol.includes(v.rol);
    const estadoOk = (v) => this._filterEstado === "all" || v.estado === this._filterEstado;

    const sinDistrito = base.filter(v => servicioOk(v) && rolOk(v) && estadoOk(v));
    const sinServicio = base.filter(v => distritoOk(v) && rolOk(v) && estadoOk(v));
    const sinRol = base.filter(v => distritoOk(v) && servicioOk(v) && estadoOk(v));
    const sinEstado = base.filter(v => distritoOk(v) && servicioOk(v) && rolOk(v));

    contarOpciones("menuVoluntariosDistrito", sinDistrito, (v, valor) => v.distrito === valor);
    contarOpciones("menuVoluntariosServicio", sinServicio, (v, valor) => v.servicio === valor);
    contarOpciones("menuVoluntariosRol", sinRol, (v, valor) => v.rol === valor);
    contarOpciones("menuVoluntariosEstado", sinEstado, (v, valor) => v.estado === valor);
  },

  applyFilters(animar = false) {
    let list = [...this._voluntarios];

    // Búsqueda inteligente: insensible a tildes y búsqueda de nombre completo
    list = this._aplicaBusqueda(list);

    // Filter Distrito
    if (this._filterDistrito.length > 0) {
      list = list.filter(v => this._filterDistrito.includes(v.distrito));
    }

    // Filter Servicio
    if (this._filterServicio.length > 0) {
      list = list.filter(v => this._filterServicio.includes(v.servicio));
    }

    // Filter Rol
    if (this._filterRol.length > 0) {
      list = list.filter(v => this._filterRol.includes(v.rol));
    }

    // Filter Estado
    if (this._filterEstado !== "all") {
      list = list.filter(v => v.estado === this._filterEstado);
    }

    // La clave debe representar lo que se va a pintar, no solo lo que se
    // filtró: ordenar antes evita que sortBy cambie el menú y deje la tabla
    // quieta porque el serial seguía siendo el de la lista sin ordenar.
    list = this._ordenarLista(list);

    // La variante activa también entra en la clave: al cruzar 768 px la otra
    // tabla queda como residuo y no debe contar como contenido pintado.
    const enMovil = Responsive.esMovil();

    const serial = `${enMovil ? 'M' : 'D'}|${this._sortKey}-${this._sortDir}|${this._searchQuery}_${this._filterDistrito.join(',')}_${this._filterServicio.join(',')}_${this._filterRol.join(',')}_${this._filterEstado}_` +
      list.map(v => [
        v.id, v.estado, v.nombres, v.apellidos, v.dni, v.celular,
        v.distrito, v.sedeAsignada, v.servicio, v.rol, v.estrategia,
        SesionModel.contarDeVoluntario(v.codigo),
      ].join('~')).join('|');

    const tbody = document.getElementById("tbodyVoluntarios");
    const mobileContainer = document.getElementById("mobileCardsVoluntarios");
    // Solo cuenta la variante que va a pintarse; la otra es residuo del corte anterior.
    const hasContent = enMovil
      ? (mobileContainer && mobileContainer.children.length > 0)
      : (tbody && tbody.children.length > 0);

    if (!animar && this._lastRenderSerial === serial && hasContent) {
      return;
    }
    this._lastRenderSerial = serial;

    this._filteredList = list;
    this._updateFacetCounts();
    this._updateActiveFilterBadge();
    this._renderActiveChips();
    this._renderTableAndCards(list);

    // La entrada se dispara solo cuando corresponde (primera carga o filtro manual)
    if (animar) {
      AnimationEngine.entradaEscalonada("tbodyVoluntarios", ":scope > tr", { paso: 22, maxDesfase: 10 });
      AnimationEngine.entradaEscalonada("mobileCardsVoluntarios", ":scope > *", { paso: 22, maxDesfase: 10 });
    }
  },

  _updateActiveFilterBadge() {
    const count = this._obtenerStore().contarActivos();

    const contador = document.getElementById("voluntariosActiveFiltersCount");
    if (contador) {
      contador.textContent = count;
      contador.style.display = count > 0 ? "inline-flex" : "none";
    }

    const btn = document.getElementById("btnDropdownVoluntariosFilterPanel");
    if (btn) btn.classList.toggle("has-filters", count > 0);
  },

  _renderActiveChips() {
    const bar = document.getElementById("voluntariosActiveChipsBar");
    const list = document.getElementById("voluntariosActiveChipsList");
    if (!bar || !list) return;

    const chips = [];

    if (this._filterDistrito.length > 0) {
      this._filterDistrito.forEach(d => {
        chips.push({ id: "distrito", val: d, label: `Distrito: ${d}` });
      });
    }

    if (this._filterServicio.length > 0) {
      this._filterServicio.forEach(s => {
        chips.push({ id: "servicio", val: s, label: `Servicio: ${SERVICIO_LABELS[s] || s}` });
      });
    }

    if (this._filterRol.length > 0) {
      this._filterRol.forEach(r => {
        chips.push({ id: "rol", val: r, label: `Rol: ${r}` });
      });
    }

    if (this._filterEstado !== "all") {
      chips.push({ id: "estado", val: this._filterEstado, label: `Estado: ${this._filterEstado}` });
    }

    if (chips.length > 0) {
      bar.classList.add("is-visible");
      list.innerHTML = chips.map(chip => `
        <span class="padron-chip">
          <span>${escapar(chip.label)}</span>
          <button type="button" class="padron-chip-remove" ${attrsDe(`window.removeVoluntarioChip ? window.removeVoluntarioChip('${escaparEnManejador(chip.id)}', '${escaparEnManejador(chip.val || '')}') : null`)} title="Eliminar filtro">
            ${iconHtml("accion.cerrar", { size: 10 })}
          </button>
        </span>
      `).join("");
    } else {
      bar.classList.remove("is-visible");
      list.innerHTML = "";
    }
  },

  _renderTableAndCards(voluntarios, doc = document) {
    const tbody = doc.getElementById("tbodyVoluntarios");
    const mobileContainer = doc.getElementById("mobileCardsVoluntarios");
    const paginationBar = doc.getElementById("voluntariosPaginationBar");
    // En el documento entrante (preSwap) todavía no hay interacción ni
    // animación que medir: el render real repinta al terminar la transición.
    const esDestino = doc !== document;

    const totalCount = voluntarios.length;
    const pageSize = this._getEffectivePageSize();
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    if (this._currentPage > totalPages) this._currentPage = totalPages;
    if (this._currentPage < 1) this._currentPage = 1;

    const startIndex = (this._currentPage - 1) * pageSize;
    const pageItems = voluntarios.slice(startIndex, startIndex + pageSize);

    if (!esDestino) this._renderPagination(totalCount);
    if (paginationBar) {
      paginationBar.style.display = totalCount === 0 ? "none" : "flex";
    }

    const enMovil = Responsive.esMovil();

    // La que no se dibuja se vacia, y no se deja con lo que hubiera de antes:
    // si no, girar el movil con la ventana sola dejaria las dos pintadas.
    if (enMovil) { if (tbody) tbody.innerHTML = ""; }
    else { if (mobileContainer) mobileContainer.innerHTML = ""; }

    const flip = tbody && !enMovil && !esDestino ? prepararFilas(tbody) : null;

    if (voluntarios.length === 0) {
      const emptyHtml = `
        <tr>
          <td colspan="7" style="text-align: center; padding: 40px 16px;">
            <div style="width: 48px; height: 48px; margin: 0 auto 12px; border-radius: 50%; background: var(--gt-green-bg); display: flex; align-items: center; justify-content: center; color: var(--gt-green);">
              ${iconHtml("persona.grupo", { size: 24 })}
            </div>
            <div style="font-weight: 700; color: var(--text-main); font-size: 15px;">No se encontraron voluntarias o personal comunitario</div>
            <div style="color: var(--text-muted); font-size: 12.5px; margin-top: 4px;">Prueba ajustando el término de búsqueda o restableciendo los filtros.</div>
          </td>
        </tr>
      `;
      if (tbody && !enMovil) tbody.innerHTML = emptyHtml;

      if (mobileContainer && enMovil) {
        pintarTarjetas(mobileContainer, `
          <div style="text-align: center; padding: 36px 16px; background: var(--surface-1); border-radius: var(--radius-md); border: 1px solid var(--border-subtle); margin-top: 8px;">
            <div style="width: 48px; height: 48px; margin: 0 auto 12px; border-radius: 50%; background: var(--gt-green-bg); display: flex; align-items: center; justify-content: center; color: var(--gt-green);">
              ${iconHtml("persona.grupo", { size: 24 })}
            </div>
            <div style="font-weight: 700; color: var(--text-main); font-size: 14px;">No se encontraron registros</div>
            <div style="color: var(--text-muted); font-size: 12px; margin-top: 4px;">No hay voluntarias que coincidan con la búsqueda o filtros.</div>
          </div>
        `);
      }
      if (!esDestino) animarFilas(tbody, flip);
      return;
    }

    // Render Table (PC)
    if (tbody && !enMovil) {
      tbody.innerHTML = pageItems.map(v => {
        const servColorClass = claseAvatarServicio(v.servicio);
        const servClaseLinea = claseLineaServicio(v.servicio);
        const servNombre = nombreServicioVisible(v.servicio);

        let estadoDotClass = v.estado === "Activo" ? "dot-green" : (v.estado === "En Pausa" ? "dot-amber" : "dot-gray");
        const capCount = SesionModel.contarDeVoluntario(v.codigo);

        // Formato limpio de teléfono: 987 342 119
        const celularFormateado = v.celular ? v.celular.replace(/-/g, " ") : "Sin teléfono";

        return `
          <tr class="padron-tr" data-id="${escapar(v.id)}">
            <td>
              <div class="padron-user-cell">
                ${this._avatarVoluntarioHtml(v, servColorClass)}
                <div class="padron-user-info">
                  <div class="padron-user-name">${escapar(v.nombres)} ${escapar(v.apellidos)}</div>
                  <div class="padron-user-meta">
                    <span class="padron-code">${escapar(v.codigo)}</span>
                    <span class="padron-meta-sep">&bull;</span>
                    <span>DNI ${escapar(v.dni)}</span>
                  </div>
                </div>
              </div>
            </td>
            <td>
              <div class="padron-location-title">${escapar(v.sedeAsignada)}</div>
              <div class="padron-location-sub">${escapar(v.distrito)} &bull; ${escapar(v.estrategia)}</div>
            </td>
            <td>
              <div class="padron-service-stack">
                <span class="servicio-registro ${servClaseLinea}">${escapar(servNombre)}</span>
                <span class="padron-role-text" title="Rol asignado">
                  ${escapar(v.rol)}
                </span>
              </div>
            </td>
            <td>
              <div class="padron-contact-phone">${escapar(celularFormateado)}</div>
              <div class="padron-contact-sub">${v.edad ? `${escapar(v.edad)} años` : "Edad no reg."}</div>
            </td>
            <td>
              <div class="padron-rewards-wrap">
                <div class="padron-metric-item" title="Capacitaciones cursadas">
                  ${iconHtml("educacion.grado", { size: 13 })}
                  <span>${capCount} ${capCount === 1 ? "capacitación" : "capacitaciones"}</span>
                </div>
              </div>
            </td>
            <td>
              <div class="padron-status-tag ${v.estado === 'Activo' ? 'is-active' : (v.estado === 'En Pausa' ? 'is-paused' : 'is-inactive')}">
                <span class="padron-dot ${estadoDotClass}"></span>
                <span>${escapar(v.estado)}</span>
              </div>
            </td>
            <td>
              <div class="row-actions">
                <button type="button" class="row-action" ${attrsDe(`window.openFichaVoluntario ? window.openFichaVoluntario(${escaparEnManejador(v.id)}) : null`)} title="Ver ficha y credencial" aria-label="Ver ficha y credencial">
                  ${iconHtml("accion.ver", { size: 15 })}
                </button>
                <button type="button" class="row-action row-action--edit" ${attrsDe(`window.openEditVoluntario ? window.openEditVoluntario(${escaparEnManejador(v.id)}) : null`)} title="Editar voluntario" aria-label="Editar voluntario">
                  ${iconHtml("accion.editar", { size: 15 })}
                </button>
                <button type="button" class="row-action row-action--danger" ${attrsDe(`window.eliminarVoluntario ? window.eliminarVoluntario(${escaparEnManejador(v.id)}) : null`)} title="Dar de baja del padrón" aria-label="Dar de baja del padrón">
                  ${iconHtml("accion.eliminar", { size: 15 })}
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join("");
      if (!esDestino) animarFilas(tbody, flip);
    }

    // Render Cards (Mobile)
    if (mobileContainer && enMovil) {
      pintarTarjetas(mobileContainer, pageItems.map(v => {
        const servColorClass = claseAvatarServicio(v.servicio);
        const servClaseLinea = claseLineaServicio(v.servicio);
        const servNombre = nombreServicioVisible(v.servicio);

        const estadoTono = v.estado === "Activo" ? "ok" : (v.estado === "En Pausa" ? "warn" : "idle");
        const capCount = SesionModel.contarDeVoluntario(v.codigo);

        return `
          <div class="padron-mobile-card" data-id="${escapar(v.id)}">
            <!-- Header: Avatar + Nombre + Estado -->
            <div class="padron-mcard-header">
              <div class="padron-mcard-identity">
                ${this._avatarVoluntarioHtml(v, servColorClass, "padron-mcard-avatar")}
                <div class="padron-mcard-title-group">
                  <div class="padron-mcard-name">${escapar(v.nombres)} ${escapar(v.apellidos)}</div>
                  <div class="padron-user-meta">
                    <span class="padron-code">${escapar(v.codigo)}</span>
                    <span class="padron-meta-sep">&bull;</span>
                    <span>DNI ${escapar(v.dni)}</span>
                  </div>
                </div>
              </div>
              <span class="status-mark status-mark--${estadoTono}">
                <span class="status-mark-dot" aria-hidden="true"></span>
                <span>${escapar(v.estado)}</span>
              </span>
            </div>

            <!-- Datos limpios sin caja interna (Anti-containeritis) -->
            <div class="padron-mcard-body">
              <div class="padron-mcard-detail-item">
                <span class="padron-mcard-detail-label">Sede / Territorio</span>
                <div class="padron-mcard-detail-val">
                  <strong>${escapar(v.sedeAsignada)}</strong>
                  <span class="padron-mcard-detail-sub">(${escapar(v.distrito)})</span>
                </div>
              </div>

              <div class="padron-mcard-detail-item">
                <span class="padron-mcard-detail-label">Contacto</span>
                <div class="padron-mcard-detail-val">
                  <a href="tel:${escapar(v.celular)}" class="padron-mcard-phone-link">${escapar(v.celular)}</a>
                </div>
              </div>

              <div class="padron-mcard-detail-item">
                <span class="padron-mcard-detail-label">Servicio</span>
                <span class="servicio-registro ${servClaseLinea}">${escapar(servNombre)}</span>
              </div>

              <div class="padron-mcard-detail-item">
                <span class="padron-mcard-detail-label">Rol</span>
                <button type="button" class="padron-role-pill" ${attrsDe(`window.toggleVoluntariosRol ? window.toggleVoluntariosRol('${escaparEnManejador(v.rol)}') : null`)} title="Filtrar por rol: ${escapar(v.rol)}">
                  ${escapar(v.rol)}
                </button>
              </div>
            </div>

            <!-- Footer: Métricas comunitarias + Acciones primarias -->
            <div class="padron-mcard-footer">
              <div class="padron-rewards-wrap">
                <span class="padron-metric-chip chip-talleres">
                  ${iconHtml("educacion.grado", { size: 12 })}
                  <span>${capCount} ${capCount === 1 ? "capacitación" : "capacitaciones"}</span>
                </span>
              </div>
              <div class="padron-mcard-actions">
                <button type="button" class="padron-btn-ficha" ${attrsDe(`window.openFichaVoluntario ? window.openFichaVoluntario(${escaparEnManejador(v.id)}) : null`)}>
                  Ficha
                </button>
                <button type="button" class="padron-btn-edit" ${attrsDe(`window.openEditVoluntario ? window.openEditVoluntario(${escaparEnManejador(v.id)}) : null`)}>
                  Editar
                </button>
              </div>
            </div>
          </div>
        `;
      }).join(""));
    }

    AnimationEngine.destacarCambio(enMovil ? mobileContainer : tbody);
    this._renderSesiones();
  },


  handleDistritoChange(distrito) {
    this.updateSedeSelectOptions(distrito);
  },

  updateSedeSelectOptions(distrito, selectedSede = null) {
    const sedeSelect = document.getElementById("volSelectSede");
    if (!sedeSelect) return;
    const sedes = [...(SEDES_POR_DISTRITO[distrito] || SEDES_POR_DISTRITO["Comas"])];
    // Una sede antigua o fuera de catálogo se conserva como opción propia:
    // nunca se cambia en silencio al abrir la ficha.
    if (selectedSede && !sedes.includes(selectedSede)) sedes.push(selectedSede);
    sedeSelect.innerHTML = sedes.map(s => `
      <option value="${s}" ${selectedSede === s ? 'selected' : ''}>${etiquetaSede(s)}</option>
    `).join("");
    if (!selectedSede && sedes.length > 0) {
      sedeSelect.value = sedes[0];
    }
  },

  _tempFotoVoluntario: null,
  _fotoToken: 0,

  _avatarVoluntarioHtml(v, servColorClass, claseExtra = "") {
    const clases = ["padron-avatar", claseExtra, servColorClass, v.fotoUrl ? "is-retrato" : ""].filter(Boolean).join(" ");
    if (v.fotoUrl) {
      return `<div class="${clases}" aria-hidden="true"><img src="${escapar(v.fotoUrl)}" alt="" style="width:100%; height:100%; object-fit:cover; border-radius:inherit;"></div>`;
    }
    return `<div class="${clases}" aria-hidden="true">${escapar((v.nombres || "").charAt(0))}${escapar((v.apellidos || "").charAt(0))}</div>`;
  },

  _renderFotoPreview(fotoUrl) {
    const previewEl = document.getElementById("volFotoPreview");
    const quitarBtn = document.getElementById("volFotoQuitarBtn");
    if (quitarBtn) quitarBtn.hidden = !fotoUrl;
    if (!previewEl) return;
    if (fotoUrl) {
      previewEl.innerHTML = `<img src="${escapar(fotoUrl)}" style="width:100%; height:100%; object-fit:cover; border-radius:6px;" alt="Foto">`;
      return;
    }
    previewEl.innerHTML = `
      <div class="ficha-photo-icon-wrap">${iconHtml("accion.foto", { size: 20 })}</div>
      <span class="ficha-photo-title">Foto Voluntario(a)</span>
      <span class="ficha-photo-hint">Subir imagen</span>
    `;
  },

  async _handleFotoUpload(input) {
    const file = input?.files?.[0];
    if (!file) return;
    const token = ++this._fotoToken;
    try {
      const comprimida = await comprimirImagen(file, 'perfil');
      if (this._fotoToken !== token) return;
      this._tempFotoVoluntario = comprimida;
      this._renderFotoPreview(comprimida);
    } catch (err) {
      if (input) input.value = "";
      ToastView?.show?.("Imagen no válida", err?.message || "No se pudo procesar la imagen.", "error");
    }
  },

  _resetFoto() {
    this._fotoToken += 1;
    this._tempFotoVoluntario = null;
    const input = document.getElementById("volFotoInput");
    if (input) input.value = "";
    this._renderFotoPreview(null);
  },

  // Modal Inscripción (Ficha A4 / A5)
  _pintarDisponibilidad(texto) {
    const rango = parseDisponibilidad(texto);
    this._disponibilidadLegacy = rango ? "" : String(texto || "").trim();
    const setSelect = (id, valor) => {
      const el = document.getElementById(id);
      if (!el) return;
      const v = valor == null ? "" : String(valor);
      if (v && ![...el.options].some((opcion) => opcion.value === v)) {
        el.add(new Option(v, v));
      }
      el.value = v;
    };
    if (rango) {
      setSelect("volDispDiaInicio", rango.diaInicio);
      setSelect("volDispDiaFin", rango.diaFin);
      setSelect("volDispHoraInicio", rango.horaInicio);
      setSelect("volDispHoraFin", rango.horaFin);
    } else {
      setSelect("volDispDiaInicio", "");
      setSelect("volDispDiaFin", "");
      setSelect("volDispHoraInicio", "");
      setSelect("volDispHoraFin", "");
    }
    this._actualizarDisponibilidad();
  },

  _actualizarDisponibilidad() {
    const diaInicio = document.getElementById("volDispDiaInicio")?.value;
    const diaFin = document.getElementById("volDispDiaFin")?.value;
    const horaInicio = document.getElementById("volDispHoraInicio")?.value;
    const horaFin = document.getElementById("volDispHoraFin")?.value;
    const hidden = document.getElementById("volInputDisponibilidad");
    const resumen = document.getElementById("volDispResumen");
    const aviso = document.getElementById("volDispAviso");

    const completo = diaInicio !== "" && diaFin !== "" && Boolean(horaInicio) && Boolean(horaFin);
    if (!completo) {
      if (hidden) hidden.value = this._disponibilidadLegacy || "";
      if (resumen) {
        resumen.textContent = this._disponibilidadLegacy
          ? `Valor actual: ${this._disponibilidadLegacy}`
          : "Sin turno definido";
      }
      if (aviso) {
        aviso.hidden = true;
        aviso.textContent = "";
      }
      return;
    }

    const rango = {
      diaInicio: Number(diaInicio),
      diaFin: Number(diaFin),
      horaInicio,
      horaFin,
    };
    if (!rangoDisponibilidadValido(rango)) {
      if (hidden) hidden.value = "";
      if (resumen) resumen.textContent = "Revisa el rango de días y horas.";
      if (aviso) {
        aviso.hidden = false;
        aviso.textContent = rango.diaInicio > rango.diaFin
          ? "El día final debe ser igual o posterior al inicial."
          : "La hora final debe ser posterior a la inicial.";
      }
      return;
    }

    const texto = formatearDisponibilidad(rango);
    this._disponibilidadLegacy = "";
    if (hidden) hidden.value = texto;
    if (resumen) resumen.textContent = texto;
    if (aviso) {
      aviso.hidden = true;
      aviso.textContent = "";
    }
  },

  openModalInscripcion(voluntarioId = null) {
    this._currentEditingId = voluntarioId;
    const modal = document.getElementById("modalInscripcionVoluntario");
    const titleEl = document.getElementById("modalInscripcionVoluntarioTitle");
    const form = document.getElementById("formInscripcionVoluntario");
    if (!modal) return;

    if (form) form.reset();
    this._resetFoto();

    if (voluntarioId) {
      const vol = VoluntarioModel.getById(voluntarioId);
      if (vol) {
        if (titleEl) titleEl.textContent = `Editar Ficha de Voluntario(a) • ${vol.codigo}`;
        this._tempFotoVoluntario = vol.fotoUrl || null;
        this._renderFotoPreview(this._tempFotoVoluntario);
        this._setVal("volInputNombres", vol.nombres);
        this._setVal("volInputApellidos", vol.apellidos);
        this._setVal("volInputDni", vol.dni);
        this._setVal("volInputCelular", vol.celular);
        this._setVal("volInputFechaNac", vol.fechaNacimiento);
        this._setVal("volInputDomicilio", vol.domicilio);
        this._setVal("volSelectDistrito", vol.distrito || "Comas");
        this.updateSedeSelectOptions(vol.distrito || "Comas", vol.sedeAsignada);
        this._setVal("volSelectServicio", vol.servicio);
        this._setVal("volSelectRol", vol.rol);
        this._setVal("volSelectEstrategia", vol.estrategia);
        this._setVal("volSelectTipo", vol.tipoVoluntariado);
        this._setVal("volSelectEstado", vol.estado);
        this._pintarDisponibilidad(vol.disponibilidad);
        this._setVal("volInputObservaciones", vol.observaciones);
      }
    } else {
      if (titleEl) titleEl.textContent = "Nueva Ficha de Inscripción de Voluntario(a)";
      this._setVal("volSelectDistrito", "Comas");
      this.updateSedeSelectOptions("Comas", SEDES_POR_DISTRITO["Comas"][0]);
      this._setVal("volSelectServicio", "Desayuno Infantil");
      this._setVal("volSelectRol", "Voluntaria de Apoyo");
      this._setVal("volSelectEstrategia", "Atención Fija");
      this._setVal("volSelectTipo", "Distribución y Cocina");
      this._setVal("volSelectEstado", "Activo");
      this._pintarDisponibilidad("");
    }

    modal.classList.add("open");
  },

  closeModalInscripcion() {
    const modal = document.getElementById("modalInscripcionVoluntario");
    if (modal) modal.classList.remove("open");
    this._currentEditingId = null;
  },

  async saveInscripcion(e) {
    if (e) e.preventDefault();
    // El guardado ahora espera a la nube: un doble clic no debe crear dos altas.
    if (this._guardando) return;
    const nombres = this._getVal("volInputNombres");
    const apellidos = this._getVal("volInputApellidos");
    const dni = this._getVal("volInputDni");
    const celular = this._getVal("volInputCelular");
    const fechaNacimiento = this._getVal("volInputFechaNac");
    const domicilio = this._getVal("volInputDomicilio");
    const distrito = this._getVal("volSelectDistrito");
    const sedeAsignada = this._getVal("volSelectSede");
    const servicio = this._getVal("volSelectServicio");
    const rol = this._getVal("volSelectRol");
    const estrategia = this._getVal("volSelectEstrategia");
    const tipoVoluntariado = this._getVal("volSelectTipo");
    const estado = this._getVal("volSelectEstado");
    const disponibilidad = this._getVal("volInputDisponibilidad");
    const observaciones = this._getVal("volInputObservaciones");

    // Disponibilidad: si se empezó a elegir un rango, debe quedar completo y
    // ordenado. Si no se tocó, se conserva el texto anterior o queda vacío.
    const dispDiaInicio = this._getVal("volDispDiaInicio");
    const dispDiaFin = this._getVal("volDispDiaFin");
    const dispHoraInicio = this._getVal("volDispHoraInicio");
    const dispHoraFin = this._getVal("volDispHoraFin");
    const dispElegidos = [dispDiaInicio, dispDiaFin, dispHoraInicio, dispHoraFin].filter(Boolean).length;
    if (dispElegidos > 0 && dispElegidos < 4) {
      marcarError("volDispHoraFin", "Completa el rango de días y horas de disponibilidad.", { focus: true });
      return;
    }
    if (dispElegidos === 4) {
      const rangoDisp = {
        diaInicio: Number(dispDiaInicio),
        diaFin: Number(dispDiaFin),
        horaInicio: dispHoraInicio,
        horaFin: dispHoraFin,
      };
      if (!rangoDisponibilidadValido(rangoDisp)) {
        const diaInvalido = rangoDisp.diaInicio > rangoDisp.diaFin;
        marcarError(
          diaInvalido ? "volDispDiaFin" : "volDispHoraFin",
          diaInvalido
            ? "El día final debe ser igual o posterior al inicial."
            : "La hora final debe ser posterior a la inicial.",
          { focus: true },
        );
        return;
      }
    }

    // La sede y el distrito deben pertenecer al mismo territorio. Se conserva
    // una sede antigua fuera de catalogo solo si el registro ya estaba asi y no
    // se cambio de distrito.
    const sedesDelDistrito = SEDES_POR_DISTRITO[distrito] || [];
    const registroActual = this._currentEditingId ? VoluntarioModel.getById(this._currentEditingId) : null;
    const conservaSede = registroActual
      && registroActual.distrito === distrito
      && registroActual.sedeAsignada === sedeAsignada;
    if (sedeAsignada && !sedesDelDistrito.includes(sedeAsignada) && !conservaSede) {
      marcarError("volSelectSede", `La sede "${sedeAsignada}" no pertenece al distrito ${distrito}. Elige una sede de ese distrito.`);
      return;
    }

    if (!nombres || !apellidos || !dni) {
      const faltantes = [
        !nombres && ["volInputNombres", "Ingrese los nombres del voluntario."],
        !apellidos && ["volInputApellidos", "Ingrese los apellidos del voluntario."],
        !dni && ["volInputDni", "Ingrese el DNI del voluntario."],
      ].filter(Boolean);
      faltantes.forEach(([id, msg], i) => marcarError(id, msg, { focus: i === 0 }));
      return;
    }

    if (!/^\d{8}$/.test(dni)) {
      marcarError("volInputDni", "El DNI peruano debe contener exactamente 8 dígitos numéricos.");
      return;
    }

    // Validación de DNI único para evitar duplicados accidentales
    const existing = VoluntarioModel.getByDni(dni);
    if (existing && String(existing.id) !== String(this._currentEditingId || "")) {
      marcarError("volInputDni", `Ya existe un registro a nombre de ${existing.nombres} ${existing.apellidos} con el DNI ${dni}.`);
      return;
    }

    const payload = {
      nombres,
      apellidos,
      dni,
      celular,
      fechaNacimiento,
      domicilio,
      distrito,
      sedeAsignada,
      servicio,
      rol,
      estrategia,
      tipoVoluntariado,
      estado,
      disponibilidad,
      observaciones,
      fotoUrl: this._tempFotoVoluntario || null
    };

    this._guardando = true;
    try {
      if (this._currentEditingId) {
        const previo = VoluntarioModel.getAll()
          .find((v) => String(v.id) === String(this._currentEditingId));
        const savedRecord = await VoluntarioModel.update(this._currentEditingId, payload);
        // Si la nube rechaza el cambio, la ficha sigue abierta para corregir.
        if (!savedRecord) {
          this.render();
          return;
        }
        AnimationEngine.marcarCambio(savedRecord.id);

        const campos = {
          nombres: 'Nombres', apellidos: 'Apellidos', dni: 'DNI', celular: 'Celular',
          fechaNacimiento: 'Fecha de nacimiento', domicilio: 'Domicilio', distrito: 'Distrito',
          sedeAsignada: 'Sede asignada', servicio: 'Servicio', rol: 'Rol',
          estrategia: 'Estrategia', tipoVoluntariado: 'Tipo de voluntariado', estado: 'Estado',
          disponibilidad: 'Disponibilidad', observaciones: 'Observaciones',
        };
        const recortar = (obj) => Object.fromEntries(Object.keys(campos).map((k) => [k, obj?.[k]]));
        const diff = previo && typeof AuditModel.calcularDiff === 'function'
          ? AuditModel.calcularDiff(recortar(previo), recortar(savedRecord), campos)
          : null;

        if (AuditModel && AuditModel.log) {
          AuditModel.log(
            'Sistema', 'Coordinación', 'voluntariado.edicion', payload.dni,
            `Actualizó la ficha de ${nombres} ${apellidos}.`,
            diff, null, [payload.sedeAsignada, payload.distrito].filter(Boolean).join(' · '),
            {
              modulo: 'Padrón de Voluntarios',
              severidad: 'rutinario',
              entidad_tipo: 'voluntario',
              entidad_etiqueta: `${nombres} ${apellidos}`,
            },
          );
        }
      } else {
        const savedRecord = await VoluntarioModel.create(payload);
        // Sin confirmación de la base no hay alta: se retira la fila optimista
        // y la ficha queda abierta con el aviso de error.
        if (!savedRecord) {
          this.render();
          return;
        }
        AnimationEngine.marcarCambio(savedRecord.id);

        if (AuditModel && AuditModel.log) {
          AuditModel.log("Sistema", "Coordinación", "Alta de Voluntario", payload.dni, `Inscripción de ${nombres} ${apellidos} (${payload.sedeAsignada})`, null, null, [payload.sedeAsignada, payload.distrito].filter(Boolean).join(' · '));
        }
      }

      this.closeModalInscripcion();
      this._lastRenderSerial = null;
      this.render();
    } finally {
      this._guardando = false;
    }
  },

  // Ficha de lectura del voluntario(a): mismo esqueleto que colaboradores.
  openModalFicha(id) {
    const vol = VoluntarioModel.getById(id);
    const modal = document.getElementById("modalFichaVoluntario");
    if (!vol || !modal) return;

    // Si la ficha ya está abierta (por ejemplo al acreditar una canasta), el
    // disparador original sigue siendo el ojo de la fila, no un botón interno.
    if (!modal.classList.contains("open")) {
      this._fichaDisparador = document.activeElement;
    }

    const iniciales = `${(vol.nombres || "").charAt(0)}${(vol.apellidos || "").charAt(0)}`.toUpperCase();
    const foto = document.getElementById("fichaVolFoto");
    if (foto) {
      foto.innerHTML = vol.fotoUrl
        ? `<img src="${escapar(vol.fotoUrl)}" alt="">`
        : `<span class="read-initials">${escapar(iniciales || "IE")}</span>`;
    }

    const set = (idDestino, texto) => {
      const el = document.getElementById(idDestino);
      if (el) el.textContent = texto || "—";
    };

    set("fichaVolNombre", `${vol.nombres || ""} ${vol.apellidos || ""}`.trim());
    set("fichaVolCodigoHeader", [vol.codigo, vol.sedeAsignada].filter(Boolean).join(" · "));
    set("fichaVolCodigoRail", vol.codigo || "");
    set("fichaVolDni", vol.dni || "Sin DNI");
    set("fichaVolEdad", vol.edad
      ? `${vol.edad} años${vol.fechaNacimiento ? ` (${vol.fechaNacimiento})` : ""}`
      : "No registrada");
    set("fichaVolIngreso", vol.fechaIngreso || "No registrado");

    // A4/A5: el lugar y la dirección de reparto son de la sede, no de la
    // voluntaria. La dirección personal se queda en `direccion`.
    const sede = SedeModel.getPorNombre(vol.sedeAsignada);
    set("fichaVolDistrito", vol.distrito || "No registrado");
    set("fichaVolRepartoDir", sede?.direccion || "No registrada");
    const servicio = String(vol.servicio || "");
    const responsable = /desayuno|lonchera|aliment/i.test(servicio)
      ? "Social"
      : (/casita|biblioteca/i.test(servicio) ? "Educativo" : "No aplica");
    set("fichaVolResponsable", responsable);

    set("fichaVolSede", vol.sedeEtiqueta || [vol.sedeAsignada, vol.distrito].filter(Boolean).join(" · ") || "Sin sede");
    set("fichaVolServicio", vol.servicio || "Sin servicio");
    set("fichaVolRol", vol.rol || "Sin rol");
    set("fichaVolEstrategia", vol.estrategia || "No registrada");
    set("fichaVolTipo", vol.tipoVoluntariado || "No registrado");
    set("fichaVolDisponibilidad", vol.disponibilidad || "No registrada");
    set("fichaVolDomicilio", vol.domicilio || "No registrado");
    set("fichaVolObservaciones", vol.observaciones || "Sin observaciones registradas.");

    const estado = document.getElementById("fichaVolEstado");
    if (estado) {
      const valor = vol.estado || "Activo";
      const tono = valor === "Activo" ? "is-active" : (valor === "En Pausa" ? "is-paused" : "is-off");
      estado.className = `read-status ${tono}`;
      estado.innerHTML = `<span class="read-status-dot"></span>${escapar(valor)}`;
    }

    const celular = document.getElementById("fichaVolCelular");
    if (celular) {
      const limpio = String(vol.celular || "").replace(/[^\d+]/g, "");
      celular.innerHTML = limpio
        ? `<a href="tel:${escapar(limpio)}">${escapar(vol.celular)}</a>`
        : "Sin teléfono";
    }

    const whatsapp = document.getElementById("fichaVolWhatsapp");
    if (whatsapp) {
      const limpio = String(vol.celular || "").replace(/\D/g, "");
      if (limpio.length === 9 && limpio.startsWith("9")) {
        const texto = encodeURIComponent(`Hola ${vol.nombres || ""}, le escribimos del Programa Desarrollo Infantil PDI`);
        whatsapp.href = `https://wa.me/51${limpio}?text=${texto}`;
        whatsapp.hidden = false;
      } else {
        whatsapp.removeAttribute("href");
        whatsapp.hidden = true;
      }
    }

    const sesiones = SesionModel.getDeVoluntario(vol.codigo);
    const caps = document.getElementById("fichaVolCapacitacionesList");
    if (caps) {
      const historicas = sesiones.filter((sesion) => sesion.legado || !sesion.fecha).length;
      const chips = sesiones.map((sesion) => {
        const fecha = sesion.legado || !sesion.fecha ? "" : this._fechaCorta(sesion.fecha);
        const titulo = fecha
          ? `${sesion.tematica} · ${fecha}`
          : `${sesion.tematica} · histórico sin fecha`;
        return `<span class="read-chip" title="${escapar(titulo)}">${escapar(sesion.tematica)}${fecha ? ` · ${escapar(fecha)}` : ""}</span>`;
      }).join("");
      caps.innerHTML = sesiones.length
        ? `${chips}${historicas ? `<div class="read-text" style="flex-basis: 100%; margin-top: 2px;">${historicas} ${historicas === 1 ? "acreditación histórica" : "acreditaciones históricas"} sin fecha original.</div>` : ""}`
        : `<span class="read-text">Sin capacitaciones registradas.</span>`;
    }
    set("fichaVolSesiones", String(sesiones.length));
    set("fichaVolCanastasDonadas", String(
      sesiones.reduce((total, sesion) => total + (Number(sesion.canastasDonadas) || 0), 0),
    ));

    const btnEdit = document.getElementById("btnFichaVolEditar");
    if (btnEdit) {
      btnEdit.onclick = () => {
        this.closeModalFicha();
        this.openModalInscripcion(vol.id);
      };
    }

    const cerrar = document.getElementById("btnCerrarFichaVol");
    if (cerrar) cerrar.onclick = () => this.closeModalFicha();
    const cerrarPie = document.getElementById("btnCerrarFichaVolPie");
    if (cerrarPie) cerrarPie.onclick = () => this.closeModalFicha();

    // En escritorio el velo no lo cierra SheetController: lo hace la vista.
    modal.onclick = (evento) => {
      if (evento.target === modal) this.closeModalFicha();
    };

    modal.removeAttribute("inert");
    modal.removeAttribute("aria-hidden");
    modal.classList.add("open");

    requestAnimationFrame(() => {
      // En móvil SheetController oculta la X: el foco va a la hoja.
      const cerrar = document.getElementById("btnCerrarFichaVol");
      const caja = modal.querySelector(".modal-box");
      const destino = cerrar && getComputedStyle(cerrar).display !== "none" ? cerrar : caja;
      destino?.focus({ preventScroll: true });
    });
  },

  closeModalFicha() {
    const modal = document.getElementById("modalFichaVoluntario");
    if (!modal) return;

    modal.classList.remove("open");
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");

    const body = modal.querySelector(".read-body");
    if (body) body.scrollTop = 0;

    const disparador = this._fichaDisparador;
    this._fichaDisparador = null;
    if (disparador?.isConnected && typeof disparador.focus === "function") {
      disparador.focus({ preventScroll: true });
    }
  },

  // ------------------------------------------------------------------
  //  Sesiones A6 (ficha A6: capacitación a voluntarias)
  // ------------------------------------------------------------------
  _fechaCorta(fecha) {
    const [anio, mes, dia] = String(fecha || "").slice(0, 10).split("-");
    return anio && mes && dia ? `${dia}/${mes}/${anio}` : String(fecha || "");
  },

  _nombreVoluntario(codigo) {
    const vol = VoluntarioModel.getByCodigo(codigo);
    return vol ? `${vol.nombres} ${vol.apellidos}`.trim() : String(codigo || "");
  },

  _cortar(texto, limite) {
    const limpio = String(texto || "");
    return limpio.length > limite ? `${limpio.slice(0, limite - 1).trimEnd()}…` : limpio;
  },

  _resumenAsistentes(asistentes, sesion) {
    if (asistentes.length) return { numero: asistentes.length, texto: asistentes.join(", ") };
    const numero = Number(sesion?.participantesAdultos) || 0;
    return {
      numero,
      texto: numero ? `${numero} participante(s) sin detalle nominal` : "Sin asistentes registrados",
    };
  },

  _sesionesVisibles() {
    return filtrarSesiones(SesionModel.getAll(), this._sesionesFiltros);
  },

  _sesionesSedes() {
    return sedesDeSesiones(SesionModel.getAll());
  },

  _sesionesResumen() {
    return estadisticasSesiones(SesionModel.getAll());
  },

  _estadoSesiones() {
    if (SesionModel.getError()) return "error";
    return estadoSesiones(SesionModel.getAll(), this._sesionesFiltros);
  },

  _aplicarVista(vista, { actualizarUrl = true } = {}) {
    const destino = vista === "sesiones" ? "sesiones" : "voluntarios";
    this._vistaVoluntarios = destino;

    const btnVol = document.getElementById("tabBtnVoluntarios");
    const btnSes = document.getElementById("tabBtnSesiones");
    const panelVol = document.getElementById("viewVoluntariosPadron");
    const panelSes = document.getElementById("viewVoluntariosSesiones");
    const acciones = document.getElementById("voluntariosHeaderActions");

    if (btnVol) {
      btnVol.classList.toggle("active", destino === "voluntarios");
      btnVol.setAttribute("aria-selected", String(destino === "voluntarios"));
    }
    if (btnSes) {
      btnSes.classList.toggle("active", destino === "sesiones");
      btnSes.setAttribute("aria-selected", String(destino === "sesiones"));
    }
    if (panelVol) panelVol.classList.toggle("active", destino === "voluntarios");
    if (panelSes) panelSes.classList.toggle("active", destino === "sesiones");
    // Con la subvista de sesiones abierta, "Nuevo Voluntario" no compite con
    // "Registrar sesión": queda una sola accion primaria en pantalla.
    if (acciones) acciones.hidden = destino === "sesiones";

    document.title = `${destino === "sesiones" ? "Sesiones de capacitación" : "Padrón de Voluntarios"} | Sistema PDI (Astro)`;

    if (actualizarUrl) {
      const url = new URL(window.location.href);
      if (destino === "sesiones") url.searchParams.set("tab", "sesiones");
      else url.searchParams.delete("tab");
      window.history.replaceState(window.history.state, "", url.toString());
    }
  },

  cambiarVista(vista, opciones = {}) {
    this._aplicarVista(vista, opciones);
    if (this._vistaVoluntarios === "sesiones") this._renderSesiones();
  },

  /**
   * Reengancha los controles de la subvista. Se llama en cada render porque
   * Astro reemplaza el DOM al navegar y los listeners puestos una vez en
   * init() quedarian muertos. Las propiedades on* se sobrescriben, no se
   * acumulan.
   */
  _bindControlesSesiones() {
    const btnVol = document.getElementById("tabBtnVoluntarios");
    if (btnVol) btnVol.onclick = () => this.cambiarVista("voluntarios");
    const btnSes = document.getElementById("tabBtnSesiones");
    if (btnSes) btnSes.onclick = () => this.cambiarVista("sesiones");

    const buscarSesion = document.getElementById("buscarSesion");
    if (buscarSesion) {
      if (buscarSesion.value !== this._sesionesFiltros.q) buscarSesion.value = this._sesionesFiltros.q;
      buscarSesion.oninput = (e) => {
        this._sesionesFiltros.q = e.target.value;
        this._renderSesiones();
      };
    }

    const filtroSesionSede = document.getElementById("filtroSesionSede");
    if (filtroSesionSede) {
      filtroSesionSede.onchange = (e) => {
        this._sesionesFiltros.sede = e.target.value;
        this._renderSesiones();
      };
    }

    const btnSesionVacia = document.getElementById("btnSesionVacia");
    if (btnSesionVacia) btnSesionVacia.onclick = () => this.openModalSesionA6();

    const btnNuevaSesion = document.getElementById("btnNuevaSesionA6");
    if (btnNuevaSesion) btnNuevaSesion.onclick = () => this.openModalSesionA6();
    const btnExportarSesiones = document.getElementById("btnExportSesionesCSV");
    if (btnExportarSesiones) btnExportarSesiones.onclick = () => this.exportarSesionesCSV();

    this._sesionesSortMenu = initSortMenu({
      id: "SesionesSort",
      onSelect: (valor) => {
        this._sesionesFiltros.orden = valor;
        this._renderSesiones();
      },
    });
    this._sesionesSortMenu?.sync(this._sesionesFiltros.orden);
  },

  _limpiarFiltrosSesiones() {
    this._sesionesFiltros = { q: "", sede: "all", orden: "reciente" };
    const buscar = document.getElementById("buscarSesion");
    if (buscar) buscar.value = "";
    const select = document.getElementById("filtroSesionSede");
    if (select) select.value = "all";
    this._sesionesSortMenu?.sync("reciente");
    this._renderSesiones();
  },

  _renderSesiones() {
    this._bindControlesSesiones();

    const tbody = document.getElementById("tbodySesionesA6");
    const movil = document.getElementById("mobileCardsSesionesA6");
    if (!tbody && !movil) return;

    const resumen = this._sesionesResumen();
    const setTexto = (id, valor) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(valor);
    };
    setTexto("sesionesStatTotal", resumen.total);
    setTexto("sesionesStatAsistencias", resumen.asistencias);
    setTexto("sesionesStatCanastas", resumen.canastas);

    const selectSede = document.getElementById("filtroSesionSede");
    if (selectSede) {
      const actual = this._sesionesFiltros.sede;
      const sedes = this._sesionesSedes();
      selectSede.innerHTML = '<option value="all">Todas las sedes</option>'
        + sedes.map((sede) => `<option value="${escapar(sede)}">${escapar(sede)}</option>`).join("");
      selectSede.value = [...selectSede.options].some((opcion) => opcion.value === actual) ? actual : "all";
      this._sesionesFiltros.sede = selectSede.value;
    }

    const estado = this._estadoSesiones();
    const tablaWrap = document.getElementById("sesionesTablaWrap");
    const vacio = document.getElementById("sesionesEmpty");
    const exportar = document.getElementById("btnExportSesionesCSV");
    const accionVacia = document.getElementById("btnSesionVacia");

    if (estado !== "lista") {
      if (tablaWrap) tablaWrap.hidden = true;
      if (movil) movil.hidden = true;
      if (vacio) vacio.hidden = false;
      if (exportar) exportar.disabled = true;

      const titulo = document.getElementById("sesionesEmptyTitle");
      const texto = document.getElementById("sesionesEmptyText");
      const copy = copyEstadoSesiones(estado, SesionModel.getError());
      if (copy) {
        if (titulo) titulo.textContent = copy.titulo;
        if (texto) texto.textContent = copy.texto;
        if (accionVacia) {
          accionVacia.textContent = copy.accion;
          if (estado === "error") {
            accionVacia.onclick = () => {
              void SesionModel.cargar().then(() => this._renderSesiones());
            };
          } else if (estado === "vacio") {
            accionVacia.onclick = () => this.openModalSesionA6();
          } else {
            accionVacia.onclick = () => this._limpiarFiltrosSesiones();
          }
        }
      }
      if (tbody) tbody.innerHTML = "";
      return;
    }

    if (vacio) vacio.hidden = true;
    if (tablaWrap) tablaWrap.hidden = false;
    if (movil) movil.hidden = false;
    if (exportar) exportar.disabled = false;

    // Las acreditaciones históricas (sin fecha ni sede) viven en la ficha de
    // cada voluntaria; aquí solo se listan sesiones reales.
    const sesiones = this._sesionesVisibles();

    const filas = sesiones.map((sesion) => {
      const asistentes = (sesion.asistentes || [])
        .map((a) => this._nombreVoluntario(a.codigo))
        .filter(Boolean);
      return {
        sesion,
        asistentes,
        tematicas: String(sesion.tematica || "")
          .split(" · ")
          .map((tema) => tema.trim())
          .filter(Boolean),
        fecha: this._fechaCorta(sesion.fecha),
        canastas: Number(sesion.canastasDonadas) || 0,
        qid: escapar(sesion._qid || sesion.id || ""),
      };
    });

    if (tbody) {
      tbody.innerHTML = filas.map(({ sesion, asistentes, tematicas, fecha, canastas, qid }) => {
        const { numero, texto } = this._resumenAsistentes(asistentes, sesion);
        const temas = tematicas.length
          ? tematicas.map((tema) => `<span class="sesion-tema">${escapar(tema)}</span>`).join("")
          : `<span class="sesion-tema sesion-tema--vacio">—</span>`;
        return `
          <tr>
            <td class="sesiones-col-fecha">${escapar(fecha)}</td>
            <td>
              <span class="sesion-sede">${escapar(sesion.sede || "—")}</span>
              ${sesion.distrito ? `<span class="sesion-distrito">${escapar(sesion.distrito)}</span>` : ""}
            </td>
            <td><div class="sesion-temas">${temas}</div></td>
            <td>${escapar(sesion.facilitadorNombre || "—")}</td>
            <td class="sesiones-col-num">
              <span class="sesion-num">${numero}</span>
              <span class="sesion-num-label" title="${escapar(texto)}">${escapar(this._cortar(texto, 40))}</span>
            </td>
            <td class="sesiones-col-num">
              <span class="sesion-num">${canastas}</span>
              <span class="sesion-num-label">canastas</span>
            </td>
            <td class="sesiones-col-detail">
              <button type="button" class="btn-ver-detalle" data-sesion-detalle="${qid}"
                aria-label="Ver detalle de la sesión del ${escapar(fecha)}" title="Ver detalle">
                ${iconHtml("accion.abrir", { size: 14 })}
                <span>Ver</span>
              </button>
            </td>
          </tr>
        `;
      }).join("");
    }

    if (movil) {
      movil.innerHTML = filas.map(({ sesion, asistentes, tematicas, fecha, canastas, qid }) => {
        const { numero, texto } = this._resumenAsistentes(asistentes, sesion);
        return `
          <article class="sesion-a6-card">
            <div class="sesion-a6-card-top">
              <span class="sesion-a6-card-fecha">${escapar(fecha)}</span>
              <span class="sesion-a6-card-sede">${escapar(sesion.sede || "—")}</span>
            </div>
            <div class="sesion-a6-card-tema">${escapar(tematicas.join(" · ") || "—")}</div>
            <div class="sesion-a6-card-asistentes" title="${escapar(texto)}">
              ${numero} asistente${numero === 1 ? "" : "s"} · ${escapar(this._cortar(texto, 54))}
            </div>
            <div class="sesion-a6-card-meta">
              <span>Facilitador: ${escapar(sesion.facilitadorNombre || "—")}</span>
              <span>${canastas} canasta${canastas === 1 ? "" : "s"}</span>
            </div>
            <button type="button" class="btn-ver-detalle sesion-a6-card-detalle" data-sesion-detalle="${qid}">
              Ver detalle ${iconHtml("accion.abrir", { size: 13 })}
            </button>
          </article>
        `;
      }).join("");
    }
  },

  _sesionSedeChange() {
    const select = document.getElementById("sesionSede");
    const distrito = select?.selectedOptions?.[0]?.dataset?.distrito || "";
    const destino = document.getElementById("sesionDistrito");
    if (destino) destino.value = distrito;
  },

  _sesionTematicaChange() {
    const wrap = document.getElementById("sesionTematicaOtraWrap");
    const otra = document.getElementById("sesionTematicaOtra");
    const esOtra = document.querySelector('#sesionTematica input[value="__otra__"]')?.checked || false;
    if (wrap) wrap.hidden = !esOtra;
    if (otra) {
      otra.required = esOtra;
      if (!esOtra) otra.value = "";
    }
  },

  _actualizarConteoParticipantes() {
    const adultos = document.getElementById("sesionAdultos");
    if (!adultos) return;
    adultos.value = document.querySelectorAll("#sesionAsistentes input[type=checkbox]:checked").length;
    this._refrescarEstadoSesion();
  },

  _sesionFacilitadorChange() {
    const select = document.getElementById("sesionFacilitador");
    const wrap = document.getElementById("sesionFacilitadorOtroWrap");
    const otro = document.getElementById("sesionFacilitadorOtro");
    const esOtro = select?.value === "__otro__";
    if (wrap) wrap.hidden = !esOtro;
    if (otro) {
      otro.required = esOtro;
      if (!esOtro) otro.value = "";
    }
    const resumen = document.getElementById("sesionFacilitadorResumen");
    if (resumen) {
      const nombre = select?.selectedOptions?.[0]?.dataset?.nombre || "";
      resumen.textContent = esOtro
        ? (String(otro?.value || "").trim() || "Otra persona")
        : (nombre || "Sin facilitador");
    }
  },

  openDetalleSesion(qid) {
    const sesion = SesionModel.getAll()
      .find((item) => String(item._qid || item.id || "") === String(qid || ""));
    const modal = document.getElementById("modalDetalleSesion");
    if (!sesion || !modal) return;

    this._detalleDisparador = document.activeElement;
    const asistentes = (sesion.asistentes || [])
      .map((item) => this._nombreVoluntario(item.codigo))
      .filter(Boolean);
    const tematicas = String(sesion.tematica || "")
      .split(" · ")
      .map((tema) => tema.trim())
      .filter(Boolean);
    const fecha = this._fechaCorta(sesion.fecha);

    const escribir = (id, valor) => {
      const nodo = document.getElementById(id);
      if (nodo) nodo.textContent = valor || "—";
    };
    escribir("detalleSesionTitulo", tematicas[0] || "Sesión de capacitación");
    escribir("detalleSesionSubtitulo", `${fecha}${sesion.sede ? ` · ${sesion.sede}` : ""}`);
    escribir("detalleSesionFecha", fecha);
    escribir("detalleSesionSede", [sesion.sede, sesion.distrito].filter(Boolean).join(" · "));
    escribir("detalleSesionTematica", tematicas.join(" · "));
    escribir("detalleSesionFacilitador", sesion.facilitadorNombre);
    escribir("detalleSesionCanastas", `${Number(sesion.canastasDonadas) || 0} canastas donadas`);
    escribir("detalleSesionLugares", (sesion.lugares || []).join(", ") || sesion.sede);
    escribir("detalleSesionObservaciones", sesion.observaciones || "Sin observaciones.");

    const chips = document.getElementById("detalleSesionAsistentes");
    if (chips) {
      chips.replaceChildren();
      if (!asistentes.length) {
        const vacio = document.createElement("span");
        vacio.className = "sesion-detalle-vacio";
        vacio.textContent = `Sin asistencia nominal. Participantes registrados: ${Number(sesion.participantesAdultos) || 0}.`;
        chips.append(vacio);
      } else {
        for (const nombre of asistentes) {
          const chip = document.createElement("span");
          chip.className = "sesion-detalle-chip";
          chip.textContent = nombre;
          chips.append(chip);
        }
      }
    }

    modal.onclick = (evento) => {
      if (evento.target === modal) this.closeDetalleSesion();
    };
    modal.removeAttribute("inert");
    modal.removeAttribute("aria-hidden");
    modal.classList.add("open");
    requestAnimationFrame(() => {
      document.getElementById("btnCerrarDetalleSesion")?.focus({ preventScroll: true });
    });
  },

  closeDetalleSesion() {
    const modal = document.getElementById("modalDetalleSesion");
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");

    const disparador = this._detalleDisparador;
    this._detalleDisparador = null;
    if (disparador?.isConnected && typeof disparador.focus === "function") {
      disparador.focus({ preventScroll: true });
    }
  },

  openModalSesionA6(voluntarioId = null) {
    const modal = document.getElementById("modalSesionA6");
    if (!modal) return;

    this._bindControlesSesionModal();
    this._sesionVoluntarioId = voluntarioId;
    this._sesionDisparador = document.activeElement;

    const form = document.getElementById("formSesionA6");
    if (form) form.reset();

    const fecha = document.getElementById("sesionFecha");
    if (fecha) fecha.value = hoyLocal();

    const sede = document.getElementById("sesionSede");
    if (sede) {
      sede.innerHTML = `<option value="">Selecciona sede…</option>`
        + Object.entries(SEDES_POR_DISTRITO).flatMap(([distrito, lista]) =>
          lista.map((nombre) => `<option value="${escapar(nombre)}" data-distrito="${escapar(distrito)}">${escapar(etiquetaSede(nombre))}</option>`),
        ).join("");
    }

    const vol = voluntarioId ? VoluntarioModel.getById(voluntarioId) : null;
    if (vol?.sedeAsignada && sede) {
      const opcion = [...sede.options].find((o) => o.value === vol.sedeAsignada);
      if (opcion) sede.value = vol.sedeAsignada;
    }
    this._sesionSedeChange();

    const tema = document.getElementById("sesionTematica");
    if (tema) {
      tema.innerHTML = [
        ...TEMATICAS_A6.map((nombre) => `
          <label class="sesion-check-card">
            <input type="checkbox" name="chkSesionTematica" value="${escapar(nombre)}">
            <span>${escapar(nombre)}</span>
          </label>`),
        `<label class="sesion-check-card">
          <input type="checkbox" name="chkSesionTematica" value="__otra__">
          <span>Otra temática…</span>
        </label>`,
      ].join("");
    }
    this._sesionTematicaChange();

    const facilitador = document.getElementById("sesionFacilitador");
    if (facilitador) {
      const activos = VoluntarioModel.getAll().filter((v) => v.estado !== "Inactivo");
      facilitador.innerHTML = `<option value="">— Sin facilitador —</option>`
        + activos.map((v) => {
            const nombre = `${v.nombres} ${v.apellidos}`.trim();
            return `<option value="${escapar(v._qid)}" data-codigo="${escapar(v.codigo)}" data-nombre="${escapar(nombre)}">${escapar(nombre)} · ${escapar(v.codigo)}</option>`;
          }).join("")
        + `<option value="__otro__">Otra persona…</option>`;
    }
    this._sesionFacilitadorChange();

    this._sesionPickerFacilitador = "";
    this._sesionPickerAsistentes = new Set();
    if (vol?._qid) this._sesionPickerAsistentes.add(String(vol._qid));
    this._renderAsistentesOcultos();
    this._actualizarResumenAsistentes();
    this._actualizarConteoParticipantes();

    this._sesionPickerLugares = new Set();
    const lugaresInput = document.getElementById("sesionLugares");
    if (lugaresInput) lugaresInput.value = "";
    this._actualizarResumenLugares();

    const subtitulo = document.getElementById("sesionA6Subtitulo");
    if (subtitulo) {
      subtitulo.textContent = vol
        ? `Capacitación a voluntarias · ${vol.nombres} ${vol.apellidos}`
        : "Capacitación a voluntarias";
    }

    modal.onclick = (evento) => {
      if (evento.target === modal) this.closeModalSesionA6();
    };
    modal.removeAttribute("inert");
    modal.removeAttribute("aria-hidden");
    modal.classList.add("open");
    this._refrescarEstadoSesion();

    requestAnimationFrame(() => {
      document.getElementById("sesionFecha")?.focus({ preventScroll: true });
    });
  },

  closeModalSesionA6() {
    const modal = document.getElementById("modalSesionA6");
    if (!modal) return;
    ["lugares", "facilitador", "asistentes"].forEach((tipo) => this._cerrarPickerSesion(tipo, false));
    modal.classList.remove("open");
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");

    const disparador = this._sesionDisparador;
    this._sesionDisparador = null;
    this._sesionVoluntarioId = null;
    if (disparador?.isConnected && typeof disparador.focus === "function") {
      disparador.focus({ preventScroll: true });
    }
  },

  _pickerModal(tipo) {
    const ids = {
      lugares: "drawerPickerLugaresSesion",
      facilitador: "drawerPickerFacilitadorSesion",
      asistentes: "drawerPickerAsistentesSesion",
    };
    return document.getElementById(ids[tipo] || "");
  },

  _pickerTrigger(tipo) {
    const ids = {
      lugares: "btnElegirLugaresSesion",
      facilitador: "btnElegirFacilitadorSesion",
      asistentes: "btnElegirAsistentesSesion",
    };
    return document.getElementById(ids[tipo] || "");
  },

  _bindControlesSesionModal() {
    const setClick = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.onclick = fn;
    };
    setClick("btnCerrarSesionA6", () => this.closeModalSesionA6());
    setClick("btnCancelarSesionA6", () => this.closeModalSesionA6());

    const form = document.getElementById("formSesionA6");
    if (form) {
      form.onsubmit = (e) => this.saveSesionA6(e);
      form.oninput = () => this._refrescarEstadoSesion();
      form.onchange = () => this._refrescarEstadoSesion();
    }

    const sede = document.getElementById("sesionSede");
    if (sede) sede.onchange = () => {
      this._sesionSedeChange();
      this._refrescarEstadoSesion();
    };

    const temas = document.getElementById("sesionTematica");
    if (temas) temas.onchange = (e) => {
      if (e.target?.matches?.("input[type=checkbox]")) {
        this._sesionTematicaChange();
        this._refrescarEstadoSesion(true);
      }
    };

    const facilitador = document.getElementById("sesionFacilitador");
    if (facilitador) facilitador.onchange = () => {
      this._sesionFacilitadorChange();
      this._refrescarEstadoSesion();
    };
    const facilitadorOtro = document.getElementById("sesionFacilitadorOtro");
    if (facilitadorOtro) facilitadorOtro.oninput = () => {
      this._sesionFacilitadorChange();
      this._refrescarEstadoSesion();
    };
    const tematicaOtra = document.getElementById("sesionTematicaOtra");
    if (tematicaOtra) tematicaOtra.oninput = () => this._refrescarEstadoSesion();

    setClick("btnElegirLugaresSesion", () => this._abrirPickerSesion("lugares"));
    setClick("btnElegirFacilitadorSesion", () => this._abrirPickerSesion("facilitador"));
    setClick("btnElegirAsistentesSesion", () => this._abrirPickerSesion("asistentes"));

    const pickerIds = {
      lugares: ["Lugares"],
      facilitador: ["Facilitador"],
      asistentes: ["Asistentes"],
    };
    for (const [tipo, [sufijo]] of Object.entries(pickerIds)) {
      setClick(`btnCerrarPicker${sufijo}Sesion`, () => this._cerrarPickerSesion(tipo));
      setClick(`btnPicker${sufijo}SesionCancelar`, () => this._cerrarPickerSesion(tipo));
      setClick(`btnPicker${sufijo}SesionAplicar`, () => this._aplicarPickerSesion(tipo));
      setClick(`btnPicker${sufijo}SesionLimpiar`, () => this._limpiarPickerSesion(tipo));
      const buscar = document.getElementById(`buscarPicker${sufijo}Sesion`);
      if (buscar) buscar.oninput = (e) => this._renderPickerSesion(tipo, e.target.value);
      const lista = document.getElementById(`listaPicker${sufijo}Sesion`);
      if (lista) lista.onchange = (e) => this._togglePickerSesion(tipo, e.target);
      const modal = this._pickerModal(tipo);
      if (modal) modal.onclick = (e) => {
        if (e.target === modal) this._cerrarPickerSesion(tipo);
      };
    }
  },

  _abrirPickerSesion(tipo) {
    const modal = this._pickerModal(tipo);
    if (!modal) return;
    if (tipo === "lugares") {
      this._sesionPickerLugares = new Set(normalizarLugares(document.getElementById("sesionLugares")?.value));
    } else if (tipo === "asistentes") {
      this._sesionPickerAsistentes = new Set(
        [...document.querySelectorAll("#sesionAsistentes input[type=checkbox]:checked")].map((input) => String(input.value)),
      );
    } else {
      this._sesionPickerFacilitador = document.getElementById("sesionFacilitador")?.value || "";
    }
    const buscar = document.getElementById(`buscarPicker${tipo === "lugares" ? "Lugares" : tipo === "facilitador" ? "Facilitador" : "Asistentes"}Sesion`);
    if (buscar) buscar.value = "";
    this._renderPickerSesion(tipo, "");
    modal.removeAttribute("inert");
    modal.setAttribute("aria-hidden", "false");
    modal.classList.add("open");
    requestAnimationFrame(() => buscar?.focus({ preventScroll: true }));
  },

  _cerrarPickerSesion(tipo, enfocar = true) {
    const modal = this._pickerModal(tipo);
    if (!modal) return;
    modal.classList.remove("open");
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");
    if (enfocar) {
      requestAnimationFrame(() => this._pickerTrigger(tipo)?.focus({ preventScroll: true }));
    }
  },

  _normalizarPicker(valor) {
    return String(valor || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  },

  _opcionesPicker(tipo) {
    if (tipo === "lugares") {
      return Object.entries(SEDES_POR_DISTRITO).flatMap(([distrito, lista]) =>
        lista.map((nombre) => ({ value: nombre, titulo: nombre, meta: distrito })),
      );
    }
    if (tipo === "asistentes") {
      return VoluntarioModel.getAll()
        .filter((v) => v.estado !== "Inactivo")
        .map((v) => ({
          value: String(v._qid),
          titulo: `${v.nombres} ${v.apellidos}`.trim(),
          meta: v.codigo || "",
        }));
    }
    const select = document.getElementById("sesionFacilitador");
    const opciones = [{ value: "", titulo: "Sin facilitador", meta: "La sesión no tiene una persona asignada" }];
    for (const opcion of select?.options || []) {
      if (!opcion.value || opcion.value === "__otro__") continue;
      opciones.push({
        value: opcion.value,
        titulo: opcion.dataset.nombre || opcion.textContent.trim(),
        meta: opcion.dataset.codigo || "",
      });
    }
    opciones.push({ value: "__otro__", titulo: "Otra persona", meta: "Escribe el nombre en la ficha" });
    return opciones;
  },

  _renderPickerSesion(tipo, texto = "") {
    const sufijo = tipo === "lugares" ? "Lugares" : tipo === "facilitador" ? "Facilitador" : "Asistentes";
    const lista = document.getElementById(`listaPicker${sufijo}Sesion`);
    const vacio = document.getElementById(`vacioPicker${sufijo}Sesion`);
    if (!lista) return;

    const q = this._normalizarPicker(texto);
    const opciones = this._opcionesPicker(tipo).filter((opcion) => !q
      || this._normalizarPicker(`${opcion.titulo} ${opcion.meta}`).includes(q));

    const seleccion = tipo === "lugares"
      ? this._sesionPickerLugares
      : tipo === "asistentes"
        ? this._sesionPickerAsistentes
        : null;
    const valorUnico = tipo === "facilitador" ? this._sesionPickerFacilitador : "";

    lista.innerHTML = opciones.map((opcion) => {
      const activo = seleccion ? seleccion.has(opcion.value) : valorUnico === opcion.value;
      return `<label class="selector-item${activo ? " is-selected" : ""}">
        <input type="${tipo === "facilitador" ? "radio" : "checkbox"}"
          ${tipo === "facilitador" ? 'name="facilitadorSesionPick"' : ""}
          data-picker-value="${escapar(opcion.value)}" ${activo ? "checked" : ""}>
        <span class="selector-item-main">
          <strong>${escapar(opcion.titulo)}</strong>
          <span>${escapar(opcion.meta)}</span>
        </span>
      </label>`;
    }).join("");
    if (vacio) vacio.hidden = opciones.length > 0;
    this._actualizarConteoPicker(tipo);
  },

  _togglePickerSesion(tipo, input) {
    if (!input?.matches?.("input[data-picker-value]")) return;
    const valor = input.dataset.pickerValue || "";
    if (tipo === "facilitador") {
      this._sesionPickerFacilitador = valor;
      document.querySelectorAll('#listaPickerFacilitadorSesion .selector-item').forEach((item) => {
        item.classList.toggle("is-selected", item.querySelector("input")?.dataset.pickerValue === valor);
      });
    } else {
      const set = tipo === "lugares" ? this._sesionPickerLugares : this._sesionPickerAsistentes;
      if (input.checked) set.add(valor);
      else set.delete(valor);
      input.closest(".selector-item")?.classList.toggle("is-selected", input.checked);
    }
    this._actualizarConteoPicker(tipo);
  },

  _actualizarConteoPicker(tipo) {
    const sufijo = tipo === "lugares" ? "Lugares" : tipo === "facilitador" ? "Facilitador" : "Asistentes";
    const conteo = document.getElementById(`conteoPicker${sufijo}Sesion`);
    const limpiar = document.getElementById(`btnPicker${sufijo}SesionLimpiar`);
    if (tipo === "facilitador") {
      const opcion = this._opcionesPicker("facilitador").find((o) => o.value === this._sesionPickerFacilitador);
      if (conteo) conteo.textContent = opcion && opcion.value ? opcion.titulo : "Sin facilitador";
      if (limpiar) limpiar.hidden = !this._sesionPickerFacilitador;
      return;
    }
    const n = (tipo === "lugares" ? this._sesionPickerLugares : this._sesionPickerAsistentes)?.size || 0;
    if (conteo) {
      const etiqueta = tipo === "lugares"
        ? (n === 1 ? "lugar" : "lugares")
        : (n === 1 ? "asistente" : "asistentes");
      conteo.textContent = n ? `${n} ${etiqueta}` : tipo === "lugares" ? "Sin lugares" : "Sin asistentes";
    }
    if (limpiar) limpiar.hidden = n === 0;
  },

  _limpiarPickerSesion(tipo) {
    if (tipo === "facilitador") this._sesionPickerFacilitador = "";
    else if (tipo === "lugares") this._sesionPickerLugares = new Set();
    else this._sesionPickerAsistentes = new Set();
    const buscar = document.getElementById(`buscarPicker${tipo === "lugares" ? "Lugares" : tipo === "facilitador" ? "Facilitador" : "Asistentes"}Sesion`);
    this._renderPickerSesion(tipo, buscar?.value || "");
  },

  _aplicarPickerSesion(tipo) {
    if (tipo === "facilitador") {
      const select = document.getElementById("sesionFacilitador");
      if (select) select.value = this._sesionPickerFacilitador;
      this._sesionFacilitadorChange();
      this._cerrarPickerSesion(tipo);
      this._refrescarEstadoSesion();
      return;
    }
    if (tipo === "asistentes") {
      this._renderAsistentesOcultos();
      this._actualizarResumenAsistentes();
      this._actualizarConteoParticipantes();
      this._refrescarEstadoSesion();
    } else {
      const input = document.getElementById("sesionLugares");
      if (input) input.value = [...this._sesionPickerLugares].join(", ");
      this._actualizarResumenLugares();
    }
    this._cerrarPickerSesion(tipo);
  },

  _renderAsistentesOcultos() {
    const contenedor = document.getElementById("sesionAsistentes");
    if (!contenedor) return;
    const porId = new Map(VoluntarioModel.getAll().map((v) => [String(v._qid), v]));
    contenedor.innerHTML = [...(this._sesionPickerAsistentes || [])].map((qid) => {
      const vol = porId.get(String(qid));
      return `<input type="checkbox" value="${escapar(qid)}" data-codigo="${escapar(vol?.codigo || "")}" checked>`;
    }).join("");
  },

  _actualizarResumenAsistentes() {
    const resumen = document.getElementById("sesionAsistentesResumen");
    if (!resumen) return;
    const n = this._sesionPickerAsistentes?.size || 0;
    resumen.textContent = n ? `${n} asistente${n === 1 ? "" : "s"}` : "Sin asistentes";
  },

  _actualizarResumenLugares() {
    const resumen = document.getElementById("sesionLugaresResumen");
    if (!resumen) return;
    const n = this._sesionPickerLugares?.size || 0;
    resumen.textContent = n ? `${n} lugar${n === 1 ? "" : "es"} adicional${n === 1 ? "" : "es"}` : "Sin lugares adicionales";
  },

  _faltantesSesion() {
    const fecha = document.getElementById("sesionFecha")?.value || "";
    const sede = document.getElementById("sesionSede")?.value || "";
    const marcadas = [...document.querySelectorAll('#sesionTematica input[name="chkSesionTematica"]:checked')];
    const otra = marcadas.some((input) => input.value === "__otra__");
    const otraTexto = String(document.getElementById("sesionTematicaOtra")?.value || "").trim();
    const tematicasOk = marcadas.some((input) => input.value !== "__otra__") || (otra && otraTexto);
    const asistentes = document.querySelectorAll("#sesionAsistentes input[type=checkbox]:checked").length;
    const faltantes = [];
    if (!fecha) faltantes.push("fecha");
    if (!sede) faltantes.push("sede");
    if (!tematicasOk) faltantes.push("temáticas");
    if (!asistentes) faltantes.push("asistentes");
    return faltantes;
  },

  _refrescarEstadoSesion(anunciar = false) {
    const faltantes = this._faltantesSesion();
    const listo = faltantes.length === 0;
    const boton = document.getElementById("btnGuardarSesionA6");
    if (boton) boton.disabled = !listo || this._guardandoSesion;

    const cuenta = document.getElementById("sesionEstadoCuenta");
    const texto = document.getElementById("sesionEstadoTexto");
    const pill = document.querySelector("#sesionEstadoDatos .ficha-estado-pill");
    if (cuenta) {
      cuenta.hidden = listo;
      cuenta.textContent = listo ? "" : String(faltantes.length);
    }
    if (texto) {
      texto.textContent = listo
        ? "Sesión lista para guardar"
        : faltantes.length > 3 ? "Campos obligatorios pendientes" : `Faltan: ${faltantes.join(", ")}`;
    }
    if (pill) pill.classList.toggle("is-ready", listo);

    if (anunciar && this._sesionEstadoListo !== listo) {
      const anuncio = document.getElementById("sesionEstadoAnuncio");
      if (anuncio) {
        anuncio.textContent = listo
          ? "Sesión lista para guardar"
          : `Faltan ${faltantes.length} datos: ${faltantes.join(", ")}`;
      }
      this._sesionEstadoListo = listo;
    }
  },

  async saveSesionA6(evento) {
    if (evento) evento.preventDefault();
    if (this._guardandoSesion) return;

    const fecha = document.getElementById("sesionFecha")?.value || "";
    const sedeEl = document.getElementById("sesionSede");
    const sede = sedeEl?.value || "";
    const distrito = sedeEl?.selectedOptions?.[0]?.dataset?.distrito || "";

    const tematicas = [...document.querySelectorAll('#sesionTematica input[name="chkSesionTematica"]:checked')]
      .map((input) => (input.value === "__otra__"
        ? String(document.getElementById("sesionTematicaOtra")?.value || "").trim()
        : input.value))
      .filter(Boolean);
    const tematica = tematicas.join(" · ");

    const facilitadorEl = document.getElementById("sesionFacilitador");
    let facilitadorId = facilitadorEl?.value || "";
    let facilitadorCodigo = facilitadorEl?.selectedOptions?.[0]?.dataset?.codigo || "";
    let facilitadorNombre = facilitadorEl?.selectedOptions?.[0]?.dataset?.nombre || "";
    if (facilitadorId === "__otro__") {
      facilitadorId = "";
      facilitadorCodigo = "";
      facilitadorNombre = String(document.getElementById("sesionFacilitadorOtro")?.value || "").trim();
    }

    const asistentes = [...document.querySelectorAll("#sesionAsistentes input[type=checkbox]:checked")]
      .map((input) => ({ id: input.value, codigo: input.dataset.codigo || "" }));
    const lugares = normalizarLugares(document.getElementById("sesionLugares")?.value);

    if (!fecha) {
      ToastView.show("Falta la fecha", "Indica el día en que se realizó la sesión.", "warning");
      return;
    }
    if (!sede) {
      ToastView.show("Falta la sede", "Selecciona el lugar donde se realizó la sesión.", "warning");
      return;
    }
    if (!tematica) {
      ToastView.show("Faltan temáticas", "Marca al menos una temática o escribe la que se impartió.", "warning");
      return;
    }
    if (!asistentes.length) {
      ToastView.show("Faltan asistentes", "Marca al menos una voluntaria que haya asistido.", "warning");
      return;
    }

    this._guardandoSesion = true;
    const btnGuardar = document.getElementById("btnGuardarSesionA6");
    if (btnGuardar) btnGuardar.disabled = true;

    try {
      const res = await SesionModel.crear({
        fecha,
        sede,
        distrito,
        lugares,
        tematica,
        facilitadorId,
        facilitadorCodigo,
        facilitadorNombre,
        adultos: Number(document.getElementById("sesionAdultos")?.value) || 0,
        ninos: Number(document.getElementById("sesionNinos")?.value) || 0,
        canastas: Number(document.getElementById("sesionCanastas")?.value) || 0,
        observaciones: document.getElementById("sesionObservaciones")?.value || "",
        asistentes,
      });

      // En error de nube, db.js ya mostró el aviso; no se duplica.
      if (!res?.ok) return;

      this.closeModalSesionA6();
      ToastView.show(
        "Sesión registrada",
        `"${tematica}" con ${asistentes.length} voluntaria${asistentes.length === 1 ? "" : "s"}.`,
        "success",
      );
      if (AuditModel && AuditModel.log) {
        AuditModel.log(
          "Sistema",
          "Coordinación",
          "Sesión de capacitación",
          "VOLUNTARIADO",
          `Sesión "${tematica}" (${fecha}) en ${sede || "sin sede"} con ${asistentes.length} asistentes`,
          null,
          null,
          [sede, distrito].filter(Boolean).join(" · "),
        );
      }

      this._lastRenderSerial = null;
      this.render();
    } finally {
      this._guardandoSesion = false;
      this._refrescarEstadoSesion();
    }
  },

  async eliminarVoluntario(id) {
    if (this._eliminando) return;
    const vol = VoluntarioModel.getById(id);
    if (!vol) return;

    this._eliminando = true;
    try {
      const aceptar = await confirmar({
        titulo: 'Dar de baja voluntaria',
        mensaje: `¿Estás seguro de dar de baja la ficha de ${vol.nombres} ${vol.apellidos}? Dejará de aparecer en el padrón de voluntariados.`,
        confirmar: 'Dar de baja',
        cancelar: 'Cancelar',
        peligro: true,
      });
      if (!aceptar) return;

      const ok = await VoluntarioModel.delete(id);
      // La nube manda: si la baja falla, la fila sigue en el padrón.
      if (!ok) return;

      ToastView.show('Voluntaria dada de baja', `Se dio de baja el registro de ${vol.codigo}.`, 'info');
      if (AuditModel && typeof AuditModel.log === 'function') {
        AuditModel.log(
          'Sistema', 'Coordinación', 'Baja de Voluntario', vol.codigo,
          `Baja del padrón de ${vol.nombres} ${vol.apellidos}`,
          null, null, [vol.sedeAsignada, vol.distrito].filter(Boolean).join(' · '),
        );
      }
      this._lastRenderSerial = null;
      this.render();
    } finally {
      this._eliminando = false;
    }
  },

  // Exportar Padrón en CSV
  exportCSV() {
    const list = (this._filteredList && this._filteredList.length > 0) ? this._filteredList : VoluntarioModel.getAll();
    if (list.length === 0) {
      ToastView.show("Sin datos para exportar", "No hay voluntariados en esta vista.", "warning");
      return "";
    }

    const headers = ["Código", "Nombres", "Apellidos", "DNI", "Celular", "Edad", "Distrito", "Sede Asignada", "Servicio", "Rol", "Estrategia", "Capacitaciones", "Estado"];
    const rows = list.map(v => [
      v.codigo,
      v.nombres,
      v.apellidos,
      v.dni,
      v.celular,
      v.edad,
      v.distrito,
      v.sedeAsignada,
      v.servicio,
      v.rol,
      v.estrategia,
      SesionModel.tematicasDeVoluntario(v.codigo).join('; '),
      v.estado
    ]);

    return CsvExporter.descargar(
      `padron_voluntariados_pdi_${hoyLocal()}.csv`,
      headers,
      rows,
    );
  },

  // Exportar sesiones de capacitación (mismo registro que Salud)
  exportarSesionesCSV() {
    const sesiones = this._sesionesVisibles();
    const headers = ["Fecha", "Sede", "Distrito", "Tematicas", "Facilitador", "Asistentes", "Canastas"];
    const rows = sesiones.map((sesion) => {
      const asistentes = (sesion.asistentes || [])
        .map((a) => this._nombreVoluntario(a.codigo))
        .filter(Boolean);
      const { texto } = this._resumenAsistentes(asistentes, sesion);
      return [
        this._fechaCorta(sesion.fecha),
        sesion.sede || "",
        sesion.distrito || "",
        sesion.tematica || "",
        sesion.facilitadorNombre || "",
        texto || "",
        Number(sesion.canastasDonadas) || 0,
      ];
    });

    return window.PDI?.Exportar?.solicitar({
      id: "voluntariados-sesiones",
      boton: document.getElementById("btnExportSesionesCSV"),
      titulo: "Exportar sesiones de capacitación",
      subtitulo: "Sesiones A6 compartidas con el servicio alimentario",
      descripcion: "Se generará un archivo CSV con las sesiones, asistentes y canastas registradas.",
      unidad: "sesiones",
      datos: sesiones,
      generar: () => CsvExporter.descargar(
        `sesiones_capacitacion_${hoyLocal()}.csv`,
        headers,
        rows,
      ),
    });
  },

  // Helpers
  _setVal(id, val) {
    const el = document.getElementById(id);
    if (el) el.value = val !== undefined && val !== null ? val : "";
  },

  _getVal(id) {
    const el = document.getElementById(id);
    return el ? el.value : "";
  },

  _setTxt(id, txt) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = txt !== undefined && txt !== null ? txt : "";
  },

  clearSearch() {
    this._searchQuery = "";
    const input = document.getElementById("inputVoluntariosSearch");
    if (input) input.value = "";
    const clearBtn = document.getElementById("btnVoluntariosSearchClear");
    if (clearBtn) clearBtn.style.display = "none";
    this.applyFilters();
    this._persistirFiltros();
  },

  toggleDistrito(dist) {
    this._obtenerStore().alternar("distrito", dist);
    this._espejarStore();
    this._updateFilterDropdownUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  toggleServicio(serv) {
    this._obtenerStore().alternar("servicio", serv);
    this._espejarStore();
    this._updateFilterDropdownUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  toggleRol(rol) {
    // El rol no tiene catálogo cerrado: el store acepta cualquier valor.
    this._obtenerStore().alternar("rol", rol);
    this._espejarStore();
    this._updateFilterDropdownUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  toggleEstado(estado) {
    this._obtenerStore().fijar("estado", estado);
    this._espejarStore();
    this._updateFilterDropdownUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  removeFilter(filterKey, specificVal) {
    if (filterKey === "distrito") {
      if (specificVal) this.toggleDistrito(specificVal);
      else this.toggleDistrito("all");
    }
    if (filterKey === "servicio") {
      if (specificVal) this.toggleServicio(specificVal);
      else this.toggleServicio("all");
    }
    if (filterKey === "rol") {
      if (specificVal) this.toggleRol(specificVal);
      else this.toggleRol("all");
    }
    if (filterKey === "estado") {
      this.toggleEstado("all");
    }
  },

  resetFilters() {
    this._searchQuery = "";
    this._obtenerStore().limpiar();
    this._espejarStore();

    const input = document.getElementById("inputVoluntariosSearch");
    if (input) input.value = "";
    const clearBtn = document.getElementById("btnVoluntariosSearchClear");
    if (clearBtn) clearBtn.style.display = "none";

    this._updateFilterDropdownUI();
    this.applyFilters();
    this._persistirFiltros();
  },

  _updateDistritoDropdownUI() {
    const isAll = this._filterDistrito.length === 0;
    const items = document.querySelectorAll("#menuVoluntariosDistrito .padron-dropdown-item");
    items.forEach(item => {
      const v = item.getAttribute("data-value");
      if (v === "all") {
        item.classList.toggle("selected", isAll);
      } else {
        item.classList.toggle("selected", !isAll && this._filterDistrito.includes(v));
      }
    });

    const label = document.getElementById("labelVoluntariosDistritoSelect");
    if (label) {
      if (isAll) label.textContent = "Todos los Distritos";
      else if (this._filterDistrito.length === 1) label.textContent = this._filterDistrito[0];
      else label.textContent = `${this._filterDistrito.length} seleccionados`;
    }
  },

  _updateServicioDropdownUI() {
    const isAll = this._filterServicio.length === 0;
    const items = document.querySelectorAll("#menuVoluntariosServicio .padron-dropdown-item");
    items.forEach(item => {
      const v = item.getAttribute("data-value");
      if (v === "all") {
        item.classList.toggle("selected", isAll);
      } else {
        item.classList.toggle("selected", !isAll && this._filterServicio.includes(v));
      }
    });

    const label = document.getElementById("labelVoluntariosServicioSelect");
    if (label) {
      if (isAll) {
        label.textContent = "Todos los Servicios";
      } else if (this._filterServicio.length === 1) {
        label.textContent = SERVICIO_LABELS[this._filterServicio[0]] || this._filterServicio[0];
      } else {
        label.textContent = `${this._filterServicio.length} seleccionados`;
      }
    }
  },

  _updateEstadoDropdownUI() {
    const items = document.querySelectorAll("#menuVoluntariosEstado .padron-dropdown-item");
    items.forEach(item => {
      item.classList.toggle("selected", item.getAttribute("data-value") === this._filterEstado);
    });

    const label = document.getElementById("labelVoluntariosEstadoSelect");
    if (label) {
      label.textContent = this._filterEstado === "all" ? "Todos los Estados" : this._filterEstado;
    }
  },


  _updateRolDropdownUI() {
    const isAll = this._filterRol.length === 0;
    const items = document.querySelectorAll("#menuVoluntariosRol .padron-dropdown-item");
    items.forEach(item => {
      const v = item.getAttribute("data-value");
      if (v === "all") {
        item.classList.toggle("selected", isAll);
      } else {
        item.classList.toggle("selected", !isAll && this._filterRol.includes(v));
      }
    });

    const label = document.getElementById("labelVoluntariosRolSelect");
    if (label) {
      if (isAll) {
        label.textContent = "Todos los Roles";
      } else if (this._filterRol.length === 1) {
        label.textContent = this._filterRol[0];
      } else {
        label.textContent = `${this._filterRol.length} seleccionados`;
      }
    }
  },

  _updateFilterDropdownUI() {
    this._updateDistritoDropdownUI();
    this._updateServicioDropdownUI();
    this._updateRolDropdownUI();
    this._updateEstadoDropdownUI();
  }
};

// Global handlers for window onclick bindings
//
// Los de abrir y guardar son de esta pagina, asi que viven aqui. Los de cerrar el
// modal no: los botones de cerrar estan en el chrome, que va en las diez paginas,
// y esta vista solo se importa en la suya. Esos cuatro los define
// legacy-globals.js, para que existan tambien donde la vista no esta cargada. Un
// puente, un solo dueno: antes cada uno estaba definido aqui y alla, y ganaba el
// ultimo en evaluarse.
if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.VoluntariadosView = VoluntariadosView;

  window.openInscripcionVoluntario = () => VoluntariadosView.openModalInscripcion();
  window.openEditVoluntario = (id) => VoluntariadosView.openModalInscripcion(id);
  window.openFichaVoluntario = (id) => VoluntariadosView.openModalFicha(id);
  window.eliminarVoluntario = (id) => VoluntariadosView.eliminarVoluntario(id);
  window.saveInscripcionVoluntario = (e) => VoluntariadosView.saveInscripcion(e);
  window.removeVoluntarioChip = (k, v) => VoluntariadosView.removeFilter(k, v);
  window.resetVoluntariosFilters = () => VoluntariadosView.resetFilters();
  window.voluntariosSetPageSize = (size) => VoluntariadosView.setPageSize(size);
  window.voluntariosPrevPage = () => VoluntariadosView.prevPage();
  window.voluntariosNextPage = () => VoluntariadosView.nextPage();
  window.clearVoluntariosSearch = () => VoluntariadosView.clearSearch();
  window.exportVoluntariosCSV = () => VoluntariadosView.exportCSV();
  window.toggleVoluntariosDistrito = (d) => VoluntariadosView.toggleDistrito(d);
  window.toggleVoluntariosServicio = (s) => VoluntariadosView.toggleServicio(s);
  window.toggleVoluntariosRol = (r) => VoluntariadosView.toggleRol(r);
  window.toggleVoluntariosEstado = (e) => VoluntariadosView.toggleEstado(e);
  window.toggleVoluntariosInnerDropdown = function (dropdownId) {
    const dropdown = document.getElementById(dropdownId);
    if (!dropdown) return;
    const isOpen = dropdown.classList.contains("open");
    // Cerrar los demás dropdowns internos del panel
    document.querySelectorAll("#menuVoluntariosFilterPanel .padron-inner-dropdown.open").forEach(d => {
      if (d !== dropdown) d.classList.remove("open");
    });
    dropdown.classList.toggle("open", !isOpen);
  };
}
