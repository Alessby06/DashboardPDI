import { attrsDe } from '../core/inlineCall.js';
// Vista: Tablero Kanban de Casos Sociales (ASP), Filtros y Ficha Detallada
import { CasoSocialModel } from '../models/CasoSocialModel.js';
import { AnimationEngine } from '../utils/AnimationEngine.js';
import { crear as crearFiltros } from '../utils/Filters.js';
import { crearStore } from '../utils/FilterStore.js';
import { contarOpciones } from '../utils/FacetCounts.js';
import { KanbanDrag } from '../utils/KanbanDrag.js';
import { initSortMenu } from '../ui/SortMenu.js';
import { filtrarCasosSociales, ordenarCasosSociales } from '../utils/filtrosSocial.js';

import { escapar, escaparEnManejador } from "../utils/HtmlHelper.js";;
import { SEDES_NOMBRES } from "../core/catalogos.js";
import { iconHtml } from '../../data/iconos.js';
import { TalleresBtfView } from './TalleresBtfView.js';
import { EncuentrosJacView } from './EncuentrosJacView.js';
import { confirmar } from '../ui/confirmacion.js';
import { prepararTarjetas, animarTarjetas } from '../utils/FlipTabla.js';
import { fetchEvaluacionesPendientes } from '../core/db.js';

/** Clave única del caso. El id numérico es heredado del código de usuario y
 *  puede repetirse entre un caso cerrado y uno nuevo de la misma persona. */
function claveCaso(caso) {
  return String(caso?._casoId || caso?.id || '');
}

const TONO_URGENCIA = { Alta: 'danger', Media: 'warn', Baja: 'info' };

/** Marca de estado (punto + palabra), el reemplazo del badge. */
function marcaEstado(texto, tono) {
  return `<span class="status-mark status-mark--${tono || 'idle'}"><span class="status-mark-dot" aria-hidden="true"></span><span>${texto}</span></span>`;
}
// Filtros del tablero que viajan en la URL. Los valores son los de los
// desplegables de social.html.
const FILTROS_SOCIAL = {
  q:        { valor: "" },
  urgencia: { valor: "all", valores: ["all", "Alta", "Media", "Baja"] },
  sede:     { valor: "all", valores: ["all", ...SEDES_NOMBRES] },
  desde:    { valor: "" },
  hasta:    { valor: "" },
  orden:    { valor: "urgencia", valores: ["urgencia", "fecha", "nombre"] },
  // En movil el tablero muestra una etapa por vez. Tambien es estado de vista,
  // asi que va en la URL: compartir un enlace debe mostrar la misma columna.
  etapa:    { valor: "pendiente", valores: ["pendiente", "evaluacion", "canalizado", "cerrado"] },
};

export const ETAPA_NOMBRES_OFICIALES = {
  pendiente: "Pendientes / Alerta",
  evaluacion: "En Evaluación Social",
  canalizado: "Canalizados (DEMUNA / BTF)",
  cerrado: "Cerrados con Informe"
};

/**
 * Contador de caracteres de los cuadros de texto con tope. El cuadro tiene
 * `maxlength`, asi que el navegador recorta solo: el contador dice cuanto
 * queda, para que nadie descubra el recorte al escribir.
 */
function conectarContador(inputId, contadorId) {
  const input = document.getElementById(inputId);
  const salida = document.getElementById(contadorId);
  if (!input || !salida) return;
  const max = input.getAttribute("maxlength") || "500";
  const refrescar = () => {
    salida.textContent = `${input.value.length} / ${max}`;
  };
  input.oninput = refrescar;
  refrescar();
}

// Titulo del tab del navegador por pestana de /social, con el mismo nombre que
// la sidebar (ver activarPanelDirecto(), el punto unico de cambio de tab).
const TITULOS_TAB = {
  kanban: "Área Social Pastoral",
  evaluacion: "Evaluación socioeconómica",
  autorizaciones: "Autorizaciones ASP",
  "mis-solicitudes": "Mis Solicitudes ASP",
  btf: "Talleres BTF (Buen Trato en Familia)",
  jac: "Encuentros JAC (Juntos Aprendemos en Cristo)",
};

const FACETAS_SOCIAL = {
  urgencia: { tipo: "single", defecto: "all" },
  sede: { tipo: "single", defecto: "all" },
};

export const SocialKanbanView = {
  _searchQuery: "",
  _filterUrgencia: "all",
  _filterSede: "all",
  _filterDesde: "",
  _filterHasta: "",
  _orden: "urgencia",
  _sortMenu: null,
  _activeCaso: null,
  _casoEvaluacion: null,
  _casosCargados: false,
  _filteredCasos: [],
  _mobileActiveStage: "pendiente",
  _haEntrado: false,
  _lastRenderSerial: "",

  _store: null,

  _obtenerStore() {
    if (!this._store) this._store = crearStore(FACETAS_SOCIAL);
    return this._store;
  },

  _espejarStore() {
    this._filterUrgencia = this._obtenerStore().valor("urgencia");
    this._filterSede = this._obtenerStore().valor("sede");
  },

  reiniciarEntrada() {
    this._haEntrado = false;
    this._lastRenderSerial = "";
    this._filtrosLeidos = false;
    this._filtros = null;
  },

  _filtros: null,
  _filtrosLeidos: false,

  _obtenerFiltros() {
    if (!this._filtros) {
      this._filtros = crearFiltros(FILTROS_SOCIAL);
    }
    return this._filtros;
  },

  _persistirFiltros(extra) {
    this._obtenerFiltros().escribir({
      q: this._searchQuery,
      urgencia: this._filterUrgencia,
      sede: this._filterSede,
      desde: this._filterDesde,
      hasta: this._filterHasta,
      orden: this._orden,
      etapa: this._mobileActiveStage,
      ...(extra || {}),
    });
  },

  _leerFiltrosDeURL() {
    if (this._filtrosLeidos) return;
    this._filtrosLeidos = true;

    const f = this._obtenerFiltros().leer();
    this._searchQuery = f.q;
    this._filterUrgencia = f.urgencia;
    this._filterSede = f.sede;
    let desdeUrl = f.desde;
    let hastaUrl = f.hasta;
    if (desdeUrl && hastaUrl && desdeUrl > hastaUrl) [desdeUrl, hastaUrl] = [hastaUrl, desdeUrl];
    this._filterDesde = desdeUrl;
    this._filterHasta = hastaUrl;
    this._orden = f.orden;
    this._mobileActiveStage = f.etapa;

    this._obtenerStore().cargar({
      urgencia: f.urgencia,
      sede: f.sede,
    });

    const input = document.getElementById("inputSearchCasosSociales");
    if (input) input.value = f.q;

    const desde = document.getElementById("socialFechaDesde");
    if (desde) desde.value = desdeUrl;
    const hasta = document.getElementById("socialFechaHasta");
    if (hasta) hasta.value = hastaUrl;

    this._sortMenu = initSortMenu({
      id: "SocialSort",
      onSelect: (valor) => (window.PDI?.SocialKanbanView || SocialKanbanView).setOrden(valor),
    }) || this._sortMenu;
    this._sortMenu?.sync(this._orden);

    this._updateUrgenciaUI();
    this._updateSedeUI();

    // El HTML trae data-mobile-active-stage="pendiente" fijo. Sin esto, un
    // enlace con ?etapa=evaluacion mostraria el tablero de alerta en movil
    // mientras el selector dice "Evaluacion".
    const board = document.getElementById("kanbanCasosSociales");
    if (board) board.setAttribute("data-mobile-active-stage", f.etapa);
  },

  init() {
    this.renderKanban();
  },

  /** Busqueda comun a la lista y a los contadores de faceta. */
  _aplicaBusqueda(lista) {
    return filtrarCasosSociales(lista, {
      q: this._searchQuery,
      desde: this._filterDesde,
      hasta: this._filterHasta,
    });
  },

  /**
   * Contadores de urgencia y sede. Cada faceta se cuenta con la busqueda y la
   * otra faceta aplicadas, sin su propia seleccion.
   */
  _updateFacetCounts(allCasos) {
    const base = this._aplicaBusqueda(allCasos);

    const sinUrgencia = this._filterSede === "all"
      ? base
      : base.filter(c => c.sede && c.sede.includes(this._filterSede));

    const sinSede = this._filterUrgencia === "all"
      ? base
      : base.filter(c => c.urgencia === this._filterUrgencia);

    contarOpciones("menuSocialUrgencia", sinUrgencia, (c, valor) => c.urgencia === valor);
    contarOpciones("menuSocialSede", sinSede, (c, valor) => !!c.sede && c.sede.includes(valor));
  },

  /**
   * Marcado del estado vacio de una fase. Un icono dibujado (mismo trazo que
   * el resto del sistema), un titulo y una salida clara: arrastrar o usar los
   * botones. El bloque no captura el puntero, asi que el carril entero sigue
   * siendo zona de drop.
   */
  _htmlEstadoVacio(etapa, hayFiltros = false) {
    const nombre = ETAPA_NOMBRES_OFICIALES[etapa] || "esta fase";
    const titulo = hayFiltros ? "Sin coincidencias" : "Sin casos en esta fase";
    const puedeArrastrar = typeof window === "undefined"
      || !window.matchMedia
      || window.matchMedia("(min-width: 769px)").matches;
    const ayuda = hayFiltros
      ? "Ningún caso coincide con la búsqueda o los filtros activos."
      : puedeArrastrar
        ? `${escapar(nombre)} está vacía. Arrastra una tarjeta aquí o usa los botones de cada caso.`
        : `${escapar(nombre)} está vacía. Usa los botones de cada caso para moverlo de fase.`;
    return `
      <div class="kanban-empty">
        <span class="kanban-empty-icon" aria-hidden="true">
          ${iconHtml("archivo.bandeja", { size: 18 })}
        </span>
        <span class="kanban-empty-title">${titulo}</span>
        <span class="kanban-empty-hint">${ayuda}</span>
      </div>
    `;
  },

  /**
   * Garantiza cuatro pistas iguales en escritorio midiendo el tablero real.
   * Es un cinturon sobre la regla CSS: si una hoja cacheada, una extension o
   * cualquier override deja el grid descentrado, aqui se fija en linea con el
   * ancho exacto de cada pista. En movil retira el override.
   */
  _igualarCarriles() {
    const board = document.getElementById("kanbanCasosSociales");
    if (!board) return;
    const escritorio = typeof window !== "undefined"
      && window.matchMedia
      && window.matchMedia("(min-width: 769px)").matches;

    if (!escritorio) {
      board.style.removeProperty("grid-template-columns");
      board.style.removeProperty("display");
      board.style.removeProperty("align-items");
      return;
    }

    const estilo = getComputedStyle(board);
    const relleno = parseFloat(estilo.paddingLeft) + parseFloat(estilo.paddingRight);
    const hueco = parseFloat(estilo.columnGap) || 18;
    // clientWidth = caja de relleno: excluye los bordes de 1 px del tablero.
    // Restando el padding queda el ancho real disponible para pistas + gaps.
    const disponible = board.clientWidth - relleno - hueco * 3;
    // Reparto siempre igual: si el tablero se estrecha, las cuatro pistas
    // menguan por igual antes que provocar una barra horizontal.
    const anchoPista = Math.floor(disponible / 4);
    if (!(anchoPista > 0)) return;

    board.style.display = "grid";
    board.style.alignItems = "stretch";
    board.style.gridTemplateColumns = `repeat(4, ${anchoPista}px)`;
  },

  /** Anchos reales de las cuatro columnas; util para comprobar el layout. */
  medirCarriles() {
    return Array.from(document.querySelectorAll(".kanban-col"))
      .map((col) => Math.round(col.getBoundingClientRect().width));
  },

  /**
   * Riel de la evaluación en la tarjeta: tres pasos sin fondo ni borde.
   * Sin evaluación · Borrador · Enviada · Aprobada (con puntaje) · Rechazada.
   */
  _htmlRielEvaluacion(caso) {
    const flujo = caso?.evaluacionFlujo || null;
    // Sin evaluación solo se muestra dentro de la columna de evaluación: en el
    // resto de fases sería ruido repetido en casi todas las tarjetas.
    if (!flujo && caso?.etapa !== "evaluacion") return "";
    const estado = flujo?.estado || "sin";
    const clases = {
      borrador: "is-draft",
      enviada: "is-sent",
      aprobada: "is-approved",
      rechazada: "is-rejected",
    };
    const etiquetas = {
      borrador: "Borrador",
      enviada: "Enviada",
      aprobada: "Aprobada",
      rechazada: "Rechazada",
    };
    const clase = clases[estado] || "is-none";
    const etiqueta = etiquetas[estado] || "Sin evaluación";
    const puntaje = estado === "aprobada" && flujo?.puntajeTotal != null
      ? `<span class="track-score">${escapar(flujo.puntajeTotal)}/100</span>`
      : "";

    const nodo = (tipo) => tipo === "done"
      ? '<span class="track-node is-done"></span>'
      : tipo === "current"
        ? '<span class="track-node is-current"></span>'
        : '<span class="track-node"></span>';
    const linea = (hecha) => `<span class="track-line${hecha ? " is-done" : ""}"></span>`;
    const pasos = {
      borrador: nodo("current") + linea(false) + nodo() + linea(false) + nodo(),
      rechazada: nodo("current") + linea(false) + nodo() + linea(false) + nodo(),
      enviada: nodo("done") + linea(true) + nodo("current") + linea(false) + nodo(),
      aprobada: nodo("done") + linea(true) + nodo("done") + linea(true) + nodo("done"),
    };
    const aria = `Evaluación ${etiqueta}${estado === "aprobada" && flujo?.puntajeTotal != null
      ? `, ${flujo.puntajeTotal} de 100`
      : ""}`;

    return `<div class="eval-track ${clase}" aria-label="${escapar(aria)}">
      <span class="track-label">Evaluación</span>
      <span class="track-steps" aria-hidden="true">${pasos[estado] || nodo() + linea(false) + nodo() + linea(false) + nodo()}</span>
      <span class="track-state">${etiqueta}</span>
      ${puntaje}
    </div>`;
  },

  renderKanban(casos, forzarAnimacion = false) {
    // El selector del simulador se llena con los codigos reales del padron;
    // las opciones fijas PDI-2026-XXX ya no correspondian a los datos.
    this._poblarSelectSimulador();
    // Un re-render a mitad del arrastre arrancaria el nodo de debajo del dedo.
    // Se difiere: el gesto termina y entonces se repinta con los datos frescos.
    if (KanbanDrag.arrastrando()) {
      this._renderPendiente = true;
      return;
    }

    this._leerFiltrosDeURL();

    const pCol = document.getElementById("kanbanColPendientes");
    const eCol = document.getElementById("kanbanColEvaluacion");
    const cCol = document.getElementById("kanbanColCanalizados");
    const zCol = document.getElementById("kanbanColCerrados");

    if (!pCol || !eCol || !cCol || !zCol) return;

    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const allCasos = casos || (model.getAll ? model.getAll() : []);

    // Aplicar búsqueda, urgencia, sede, rango de fechas y orden
    const filtered = ordenarCasosSociales(filtrarCasosSociales(allCasos, {
      q: this._searchQuery,
      urgencia: this._filterUrgencia,
      sede: this._filterSede,
      desde: this._filterDesde,
      hasta: this._filterHasta,
    }), this._orden);

    this._updateFacetCounts(allCasos);

    // Se guarda el conjunto ya filtrado para que la exportacion a CSV baje
    // exactamente lo que se esta viendo y no la bandeja entera.
    this._filteredCasos = filtered;

    const esPrimeraEntrada = !this._haEntrado;
    this._haEntrado = true;

    // Si no es primera entrada y los datos no cambiaron, evitar parpadeo y no reconstruir el DOM
    const serial = `${this._searchQuery}_${this._filterUrgencia}_${this._filterSede}_${this._filterDesde}_${this._filterHasta}_${this._orden}_` + 
      filtered.map(c => `${c._casoId || c.id}_${c.etapa}_${c.urgencia}_${c.solicitudCambio ? c.solicitudCambio.estado : 'none'}`).join("|");

    if (!esPrimeraEntrada && !forzarAnimacion && this._lastRenderSerial === serial && (pCol.children.length > 0 || eCol.children.length > 0 || cCol.children.length > 0 || zCol.children.length > 0)) {
      return;
    }
    this._lastRenderSerial = serial;

    const columnas = [pCol, eCol, cCol, zCol];
    const flips = !esPrimeraEntrada ? columnas.map(col => prepararTarjetas(col)) : null;

    pCol.innerHTML = "";
    eCol.innerHTML = "";
    cCol.innerHTML = "";
    zCol.innerHTML = "";

    let countP = 0;
    let countE = 0;
    let countC = 0;
    let countZ = 0;

    filtered.forEach(c => {
      const card = document.createElement("div");
      card.className = "kanban-card";
      card.dataset.id = claveCaso(c);
      card.dataset.casoId = claveCaso(c);
      card.dataset.etapa = c.etapa;
      const tieneSolicitud = !!(c.solicitudCambio && c.solicitudCambio.estado === "pendiente");
      if (tieneSolicitud) {
        card.classList.add("en-proceso-autorizacion");
        // Con una solicitud en curso la etapa esta en manos de Coordinacion:
        // la tarjeta no se arrastra, igual que no ofrece botones.
        card.dataset.bloqueada = "1";
      }
      card.setAttribute("data-urgencia", c.urgencia || "Media");
      card.setAttribute("onclick", `window.PDI?.SocialKanbanView ? window.PDI.SocialKanbanView.openDetalleCaso('${escaparEnManejador(claveCaso(c))}') : null`);
      card.title = tieneSolicitud ? "Solicitud en proceso de revisión por Coordinación. Clic para ver detalles." : "Haz clic para ver la ficha completa del caso";

      let actionsHtml = "";
      if (c.etapa === "pendiente") countP++;
      else if (c.etapa === "evaluacion") countE++;
      else if (c.etapa === "canalizado") countC++;
      else if (c.etapa === "cerrado") countZ++;

      if (tieneSolicitud) {
        const destEtapaNombre = ETAPA_NOMBRES_OFICIALES[c.solicitudCambio.etapaDestino] || c.solicitudCambio.etapaDestino;

        actionsHtml = `
          <div class="kanban-card-pending-notice" title="En espera de aprobación de Coordinación">
            ${iconHtml("estado.pendiente", { size: 14 })}
            <span>En proceso de autorización → ${escapar(destEtapaNombre)}</span>
          </div>
        `;
      } else if (c.etapa === "pendiente") {
        actionsHtml = `
          <div class="kanban-actions-row">
            <button type="button" class="kanban-btn primary full-width"
              ${attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'evaluacion') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'evaluacion'))`)}>
              ${iconHtml("accion.editar", { size: 13 })}
              <span>Iniciar Evaluación</span>
            </button>
          </div>
        `;
      } else if (c.etapa === "evaluacion") {
        actionsHtml = `
          <div class="kanban-actions-row">
            <button type="button" class="kanban-btn secondary flex-1"
              ${attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'pendiente') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'pendiente'))`)}>
              ${iconHtml("accion.volver", { size: null })}
              <span>Alerta</span>
            </button>
            <button type="button" class="kanban-btn primary flex-1"
              ${attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'canalizado') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'canalizado'))`)}>
              ${iconHtml("comunicacion.enviar", { size: null })}
              <span>Canalizar</span>
            </button>
          </div>
        `;
      } else if (c.etapa === "canalizado") {
        actionsHtml = `
          <div class="kanban-actions-row">
            <button type="button" class="kanban-btn secondary flex-1"
              ${attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'evaluacion') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'evaluacion'))`)}>
              ${iconHtml("accion.volver", { size: null })}
              <span>Evaluar</span>
            </button>
            <button type="button" class="kanban-btn success flex-1"
              ${attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'cerrado') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'cerrado'))`)}>
              ${iconHtml("accion.confirmar", { size: null })}
              <span>Cerrar</span>
            </button>
          </div>
        `;
      } else if (c.etapa === "cerrado") {
        actionsHtml = `
          <div class="kanban-actions-row">
            <button type="button" class="kanban-btn warning full-width"
              ${attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'canalizado') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'canalizado'))`)}>
              ${iconHtml("accion.actualizar", { size: null })}
              <span>Reabrir Caso</span>
            </button>
          </div>
        `;
      }

      card.innerHTML = `
        <div class="kanban-card-header-row">
          <strong class="kanban-card-title" title="${escapar(c.usuario)}">${escapar(c.usuario)}</strong>
          ${c.sinExpediente ? `<span class="kanban-card-alerta" data-sin-expediente="1" title="La persona no tiene inscripción activa en el padrón">Sin expediente</span>` : ""}
          ${marcaEstado(escapar(c.urgencia), TONO_URGENCIA[c.urgencia] || 'idle')}
        </div>
        ${this._htmlRielEvaluacion(c)}
        <div class="kanban-card-meta">
          <button type="button" ${attrsDe(`event.stopPropagation(); window.openExpedienteByCodigo('${escaparEnManejador(c.codigo)}')`)} class="kanban-card-code-link" title="Abrir expediente">
            ${escapar(c.codigo)}
          </button>
          <span class="kanban-card-sede" title="${escapar(c.sede)}">
            ${iconHtml("lugar.ubicacion", { size: 11 })}
            <span>${escapar(c.sede)}</span>
          </span>
        </div>
        <div class="kanban-card-desc">
          ${escapar(c.situacionEncontrada || c.detalle)}
        </div>
        <div class="kanban-card-footer">
          <span>Deriva: <strong>${escapar(c.quienDeriva ? c.quienDeriva.nombre.split(' ')[0] + ' ' + (c.quienDeriva.nombre.split(' ')[1] || '') : 'PDI')}</strong></span>
          <span class="kanban-card-date">${escapar(c.fechaDerivacion)}</span>
        </div>
        ${actionsHtml}
      `;

      if (c.etapa === "pendiente") pCol.appendChild(card);
      if (c.etapa === "evaluacion") eCol.appendChild(card);
      if (c.etapa === "canalizado") cCol.appendChild(card);
      if (c.etapa === "cerrado") zCol.appendChild(card);
    });

    // Estado vacio por fase: el carril explica que esta vacio y como llenarlo.
    // En escritorio es ademas la zona de drop; en movil, el mismo bloque sirve.
    const carriles = [
      [pCol, countP, "pendiente"],
      [eCol, countE, "evaluacion"],
      [cCol, countC, "canalizado"],
      [zCol, countZ, "cerrado"],
    ];
    const hayFiltros = Boolean(
      this._searchQuery || this._filterUrgencia !== "all" || this._filterSede !== "all",
    );
    for (const [columna, total, etapa] of carriles) {
      const carril = columna.closest(".kanban-col");
      if (carril) carril.toggleAttribute("data-empty", total === 0);
      if (total === 0) columna.innerHTML = this._htmlEstadoVacio(etapa, hayFiltros);
    }

    const setBadge = (id, count) => {
      AnimationEngine.escribir(id, count, { formato: (n) => String(Math.round(n)) });
    };
    setBadge("kanbanCountPendientes", countP);
    setBadge("kanbanCountEvaluacion", countE);
    setBadge("kanbanCountCanalizados", countC);
    setBadge("kanbanCountCerrados", countZ);

    // Actualizar contadores en selector de pastillas móvil
    setBadge("mobileSegCountPendientes", countP);
    setBadge("mobileSegCountEvaluacion", countE);
    setBadge("mobileSegCountCanalizados", countC);
    setBadge("mobileSegCountCerrados", countZ);
    this._syncMobileStageSelector();

    // Las tarjetas entran en cascada solo al montar por primera vez o al interactuar con filtros
    if (flips) {
      columnas.forEach((col, idx) => {
        if (flips[idx]) animarTarjetas(col, flips[idx]);
      });
    } else if (esPrimeraEntrada) {
      for (const col of columnas) {
        AnimationEngine.entradaEscalonada(col, ":scope > .kanban-card", { paso: 24, maxDesfase: 8 });
      }
    }

    // Actualizar barra de chips y contador de filtros
    this._updateFilterChips();

    // Un solo punto de escritura para los cuatro filtros: handleSearch(),
    // filterByUrgencia(), filterBySede() y clearFilters() terminan todos aqui,
    // y en cuanto cambian un filtro lo unico que hacen falta es repintar.
    this._persistirFiltros({ q: this._searchQuery });

    // Cinturon de layout: cuatro pistas identicas y re-medicion al redimensionar.
    this._igualarCarriles();
    if (!this._resizeCarriles) {
      this._resizeCarriles = true;
      let cuadro = 0;
      window.addEventListener("resize", () => {
        cancelAnimationFrame(cuadro);
        cuadro = requestAnimationFrame(() => this._igualarCarriles());
      });
    }

    AnimationEngine.destacarCambio(document.getElementById("kanbanCasosSociales"));
    window.__pdiScroll?.refresh?.();
  },

  handleSearch(query) {
    this._searchQuery = query || "";
    this.renderKanban(null, true);
  },

  filterByUrgencia(urgencia) {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view._obtenerStore().fijar("urgencia", urgencia);
    view._espejarStore();
    view._updateUrgenciaUI();
    document.getElementById("dropdownSocialUrgencia")?.classList.remove("open");
    view.renderKanban(null, true);
  },

  _updateUrgenciaUI() {
    const label = document.getElementById("labelSocialUrgenciaSelect");
    if (label) {
      label.textContent = (this._filterUrgencia === 'all') ? "Todas las Urgencias" : this._filterUrgencia;
    }

    const items = document.querySelectorAll("#menuSocialUrgencia .padron-dropdown-item");
    items.forEach(item => {
      item.classList.toggle("selected", item.getAttribute("data-value") === this._filterUrgencia);
    });
  },

  filterBySede(sede) {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view._obtenerStore().fijar("sede", sede);
    view._espejarStore();
    view._updateSedeUI();
    document.getElementById("dropdownSocialSede")?.classList.remove("open");
    view.renderKanban(null, true);
  },

  _updateSedeUI() {
    const label = document.getElementById("labelSocialSedeSelect");
    if (label) {
      label.textContent = (this._filterSede === 'all') ? "Todas las Sedes" : this._filterSede;
    }

    const items = document.querySelectorAll("#menuSocialSede .padron-dropdown-item");
    items.forEach(item => {
      item.classList.toggle("selected", item.getAttribute("data-value") === this._filterSede);
    });
  },

  clearFilters() {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view._searchQuery = "";
    view._filterDesde = "";
    view._filterHasta = "";
    view._orden = "urgencia";
    view._obtenerStore().limpiar();
    view._espejarStore();

    const searchInput = document.getElementById("inputSearchCasosSociales");
    if (searchInput) searchInput.value = "";
    const desde = document.getElementById("socialFechaDesde");
    if (desde) desde.value = "";
    const hasta = document.getElementById("socialFechaHasta");
    if (hasta) hasta.value = "";
    view._sortMenu?.sync("urgencia");

    document.querySelectorAll("#menuSocialFilterPanel .padron-inner-dropdown.open").forEach(d => d.classList.remove("open"));

    view._updateUrgenciaUI();
    view._updateSedeUI();

    view.renderKanban(null, true);
  },

  setSocialFechas(desde, hasta) {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    let d = String(desde || "").slice(0, 10);
    let h = String(hasta || "").slice(0, 10);
    if (d && h && d > h) [d, h] = [h, d];
    view._filterDesde = d;
    view._filterHasta = h;
    const inputD = document.getElementById("socialFechaDesde");
    if (inputD) inputD.value = d;
    const inputH = document.getElementById("socialFechaHasta");
    if (inputH) inputH.value = h;
    view.renderKanban(null, true);
  },

  setSocialFechaDesde(valor) {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view.setSocialFechas(valor, view._filterHasta);
  },

  setSocialFechaHasta(valor) {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view.setSocialFechas(view._filterDesde, valor);
  },

  clearSocialFechas() {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view.setSocialFechas("", "");
  },

  setOrden(orden) {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view._orden = ["urgencia", "fecha", "nombre"].includes(orden) ? orden : "urgencia";
    view._sortMenu?.sync(view._orden);
    view.renderKanban(null, true);
  },

  _updateFilterChips() {
    const chipsBar = document.getElementById("socialActiveChipsBar");
    const chipsList = document.getElementById("socialActiveChipsList");
    const countBadge = document.getElementById("socialActiveFiltersCount");

    let activeCount = 0;
    const chips = [];

    if (this._filterUrgencia !== "all") {
      activeCount++;
      chips.push({
        label: `Urgencia: ${this._filterUrgencia}`,
        clear: () => this.filterByUrgencia("all")
      });
    }

    if (this._filterSede !== "all") {
      activeCount++;
      chips.push({
        label: `Sede: ${this._filterSede}`,
        clear: () => this.filterBySede("all")
      });
    }

    if (this._filterDesde || this._filterHasta) {
      activeCount++;
      chips.push({
        label: `Fechas: ${this._filterDesde || "…"} a ${this._filterHasta || "…"}`,
        clear: () => this.setSocialFechas("", "")
      });
    }

    if (countBadge) {
      if (activeCount > 0) {
        AnimationEngine.escribir(countBadge, activeCount, { formato: (n) => String(Math.round(n)) });
        countBadge.style.display = "inline-flex";
      } else {
        countBadge.style.display = "none";
      }
    }

    const trigger = document.getElementById("btnDropdownSocialFilterPanel");
    if (trigger) trigger.classList.toggle("has-filters", activeCount > 0);

    if (!chipsBar || !chipsList) return;

    if (chips.length > 0) {
      chipsBar.classList.add("is-visible");
      chipsList.innerHTML = "";
      chips.forEach(chip => {
        const chipEl = document.createElement("span");
        chipEl.className = "padron-chip";
        chipEl.innerHTML = `
          <span>${escapar(chip.label)}</span>
          <button type="button" class="padron-chip-remove" title="Quitar filtro">
            ${iconHtml("accion.cerrar", { size: 10 })}
          </button>
        `;
        chipEl.querySelector(".padron-chip-remove").onclick = chip.clear;
        chipsList.appendChild(chipEl);
      });
    } else {
      chipsBar.classList.remove("is-visible");
      chipsList.innerHTML = "";
    }
  },

  toggleSimulador() {
    const card = document.getElementById("cardSimuladorVulnerabilidad");
    const body = document.getElementById("simuladorSocioBody");
    if (!card || !body) return;

    const isOpen = card.classList.contains("open");
    if (isOpen) {
      card.classList.remove("open");
      body.style.display = "none";
    } else {
      card.classList.add("open");
      body.style.display = "block";
    }
  },

  /**
   * El selector del simulador se llena con los beneficiarios reales. Las
   * opciones fijas del HTML usaban PDI-2026-XXX, mientras los datos usan
   * 0007-IS2026: seleccionar una opción no cargaba ninguna evaluación.
   */
  _poblarSelectSimulador() {
    const select = document.getElementById("selBeneficiarioSimulador");
    if (!select) return;
    const bModel = window.PDI?.BeneficiarioModel;
    const lista = (bModel?.getAll?.() || []).slice().sort((a, b) =>
      `${a.apellidos || ""} ${a.nombres || ""}`.localeCompare(`${b.apellidos || ""} ${b.nombres || ""}`, "es")
    );
    const actual = select.value;
    const opciones = ['<option value="custom">-- Calificación Manual / Libre --</option>'];
    lista.forEach((b) => {
      const nombre = `${b.nombres || ""} ${b.apellidos || ""}`.trim();
      const sede = b.sede ? ` (${b.sede})` : "";
      opciones.push(`<option value="${escapar(b.codigo || "")}">${escapar(nombre + sede)}</option>`);
    });
    select.innerHTML = opciones.join("");
    if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
  },

  openDetalleCaso(id) {
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const all = model.getAll ? model.getAll() : [];
    const caso = all.find(c => String(c._casoId) === String(id) || String(c.id) === String(id));
    if (!caso) return;

    this._activeCaso = caso;

    const setTxt = (elId, val) => {
      const el = document.getElementById(elId);
      if (el) el.textContent = val || "-";
    };

    setTxt("modalCasoUsuarioNombre", caso.usuario);
    setTxt("modalCasoCodigo", caso.codigo);
    setTxt("modalCasoSede", caso.sede);
    const ambito = caso.ambito || caso.tipoProblematica || "Evaluación Social General";
    setTxt("modalCasoProblematica", ambito);
    setTxt("modalCasoSituacion", caso.situacionEncontrada || caso.detalle);
    setTxt("modalCasoFecha", caso.fechaDerivacion);
    setTxt("modalCasoFechaSuceso", caso.fechaSuceso || "No registrada");

    const etiquetas = Array.isArray(caso.etiquetas) ? caso.etiquetas : [];
    const etiquetasEl = document.getElementById("modalCasoEtiquetas");
    if (etiquetasEl) {
      etiquetasEl.innerHTML = etiquetas.length
        ? etiquetas.map(t => `<span class="chip">${escapar(t)}</span>`).join("")
        : "";
    }

    const puntaje = caso.evaluacion?.puntajeTotal;
    setTxt("modalCasoVulnerabilidadScore",
      puntaje != null ? `${puntaje} / 100` : "Sin evaluación");

    if (caso.quienDeriva) {
      setTxt("modalCasoDerivadorNombre", caso.quienDeriva.nombre);
      setTxt("modalCasoDerivadorCargo", caso.quienDeriva.cargo || "Equipo PDI");
      setTxt("modalCasoDerivadorTel", `Tel: ${caso.quienDeriva.telefono || 'Sin teléfono'}`);
    } else {
      setTxt("modalCasoDerivadorNombre", "Área Social Pastoral");
      setTxt("modalCasoDerivadorCargo", "Equipo PDI");
      setTxt("modalCasoDerivadorTel", "Tel: S/N");
    }

    const soporteNombre = caso.soporteNombre || caso.soporteFamiliar?.nombre || "";
    const soporteParentesco = caso.soporteParentesco || caso.soporteFamiliar?.parentesco || "";
    const soporteDetalle = caso.soporteFamiliar?.detalle || "";
    const soporteTexto = [
      soporteNombre ? `${soporteNombre}${soporteParentesco ? ` (${soporteParentesco})` : ""}` : "",
      soporteDetalle,
    ].filter(Boolean).join(" · ");
    setTxt("modalCasoSoporteFamiliar", soporteTexto || (caso.soporteFamiliar?.tiene ? "Cuenta con soporte familiar" : "Sin red de soporte familiar"));

    setTxt("modalCasoAccionesPrevias", caso.accionesPrevias || "Sin acciones previas registradas.");

    const atencionesEl = document.getElementById("modalCasoAtencionesLista");
    if (atencionesEl) {
      const eventos = Array.isArray(caso.eventos) ? caso.eventos : [];
      atencionesEl.innerHTML = eventos.length
        ? eventos.map(ev => `
            <div style="padding:7px 0; border-bottom:1px solid var(--border-subtle);">
              <div style="display:flex; justify-content:space-between; gap:8px;">
                <strong style="color:var(--text-main); font-size:12px;">${escapar(ev.tipo)}</strong>
                <span style="font-family:var(--mono-font); font-size:11px; color:var(--text-dim);">${escapar(ev.fecha || '')}</span>
              </div>
              <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">${escapar(ev.descripcion || '')}</div>
              <div style="font-size:11px; color:var(--text-dim); margin-top:2px;">
                ${escapar(ev.responsable || '')}${ev.oficio ? ` · Oficio ${escapar(ev.oficio)}` : ''}
              </div>
            </div>
          `).join("")
        : "Sin atenciones registradas.";
    }

    // Badges de urgencia y etapa
    const urgBadge = document.getElementById("modalCasoUrgenciaBadge");
    if (urgBadge) {
      urgBadge.className = `status-mark status-mark--${TONO_URGENCIA[caso.urgencia] || 'idle'}`;
      const label = urgBadge.lastElementChild;
      if (label) label.textContent = caso.urgencia;
    }

    const etapaBadge = document.getElementById("modalCasoEtapaBadge");
    const etapaMap = {
      pendiente: { label: "Pendiente / Alerta", tono: "danger" },
      evaluacion: { label: "En Evaluación Social", tono: "warn" },
      canalizado: { label: "Canalizado (DEMUNA / BTF)", tono: "info" },
      cerrado: { label: "Cerrado con Informe", tono: "ok" }
    };
    if (etapaBadge) {
      const eInfo = etapaMap[caso.etapa] || { label: caso.etapa, tono: "idle" };
      etapaBadge.className = `status-mark status-mark--${eInfo.tono}`;
      const label = etapaBadge.lastElementChild;
      if (label) label.textContent = eInfo.label;
    }

    // Dynamic actions in modal footer
    const dynamicBox = document.getElementById("modalCasoDynamicActions");
    const tieneSolicitud = !!(caso.solicitudCambio && caso.solicitudCambio.estado === "pendiente");

    // Sección de Autorización de Coordinación en Detalle
    const secAut = document.getElementById("modalCasoSeccionAutorizacion");
    const badgeAut = document.getElementById("modalCasoBadgeAutorizacion");
    const detSol = document.getElementById("modalCasoDetalleSolicitudActiva");
    const listSol = document.getElementById("modalCasoHistorialSolicitudesLista");

    if (secAut) {
      if (tieneSolicitud || (Array.isArray(caso.historialSolicitudes) && caso.historialSolicitudes.length > 0)) {
        secAut.style.display = "block";
        if (tieneSolicitud) {
          if (badgeAut) {
            badgeAut.className = "status-mark status-mark--warn";
            const label = badgeAut.lastElementChild;
            if (label) label.textContent = "Pendiente de Autorización";
          }
          if (detSol) {
            detSol.style.display = "block";
            detSol.innerHTML = `
              <div style="font-weight: 700; color: var(--text-warning); margin-bottom: 3px;">
                Solicitud en curso: ${caso.solicitudCambio.etapaOrigen.toUpperCase()} → ${caso.solicitudCambio.etapaDestino.toUpperCase()}
              </div>
              <div><strong>Motivo:</strong> ${escapar(caso.solicitudCambio.motivo)}</div>
              <div style="font-size: 11px; color: var(--text-dim); margin-top: 4px;">
                Enviada por ${escapar(caso.solicitudCambio.solicitadoPor)} (${escapar(caso.solicitudCambio.cargoSolicitante)}) el ${escapar(caso.solicitudCambio.fechaSolicitud)}
              </div>
            `;
          }
        } else {
          if (badgeAut) {
            badgeAut.className = "status-mark status-mark--idle";
            const label = badgeAut.lastElementChild;
            if (label) label.textContent = "Sin solicitudes activas";
          }
          if (detSol) detSol.style.display = "none";
        }

        if (listSol && Array.isArray(caso.historialSolicitudes) && caso.historialSolicitudes.length > 0) {
          listSol.innerHTML = `
            <div style="font-weight: 600; color: var(--text-dim); margin-top: 4px;">Bitácora de Solicitudes y Respuestas:</div>
            ${caso.historialSolicitudes.map(h => `
              <div style="padding: 6px 8px; background: var(--surface-2); border-radius: 4px; border: 1px solid var(--border-subtle);">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <strong style="color: ${h.evento === 'aprobada' ? 'var(--text-success)' : (h.evento === 'rechazada' ? 'var(--text-danger)' : 'var(--text-warning)')};">
                    ${h.evento === 'aprobada' ? 'Aprobada por Coordinación' : (h.evento === 'rechazada' ? 'Rechazada por Coordinación' : 'Solicitud Enviada')}
                  </strong>
                  <span style="font-family: var(--mono-font); font-size: 10px;">${escapar(h.fecha)}</span>
                </div>
                <div style="margin-top: 2px;">
                  ${h.comentario ? `<strong>Respuesta:</strong> ${escapar(h.comentario)}` : `<strong>Motivo:</strong> ${escapar(h.motivo || '')}`}
                </div>
              </div>
            `).join("")}
          `;
        } else if (listSol) {
          listSol.innerHTML = "";
        }
      } else {
        secAut.style.display = "none";
      }
    }

    if (dynamicBox) {
      dynamicBox.innerHTML = "";
      const rolActivo = localStorage.getItem("pdi_active_role") || "social";
      const puedeResolver = rolActivo === "coord" || rolActivo === "admin";
      if (tieneSolicitud) {
        if (puedeResolver) {
          dynamicBox.innerHTML = `
            <button type="button" class="btn-action warning" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirModalResolverSolicitud('${escaparEnManejador(claveCaso(caso))}')`)}>
              ${iconHtml("estado.ok", { size: 15 })}
              <span>Gestionar Autorización (Coordinación)</span>
            </button>
          `;
        } else {
          // La solicitud la resuelve Coordinación/Administración, no quien la
          // envía. Antes el rol social podía abrir el modal de aprobación.
          dynamicBox.innerHTML = `
            <span style="font-size:12px; color:var(--text-dim); text-align:right; line-height:1.35;">
              En revisión por Coordinación General
            </span>
          `;
        }
      } else if (caso.etapa === "pendiente") {
        dynamicBox.innerHTML = `
          <button type="button" class="btn-action primary" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('evaluacion')`)}>
            ${iconHtml("accion.editar", { size: 15 })}
            <span>Iniciar Evaluación</span>
          </button>
        `;
      } else if (caso.etapa === "evaluacion") {
        dynamicBox.innerHTML = `
          <button type="button" class="btn-action btn-secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('pendiente')`)}>
            ${iconHtml("accion.volver", { size: 15 })}
            <span>Regresar a Alerta</span>
          </button>
          <button type="button" class="btn-action primary" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('canalizado')`)}>
            ${iconHtml("comunicacion.enviar", { size: 15 })}
            <span>Canalizar Caso</span>
          </button>
        `;
      } else if (caso.etapa === "canalizado") {
        dynamicBox.innerHTML = `
          <button type="button" class="btn-action btn-secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('evaluacion')`)}>
            ${iconHtml("accion.volver", { size: 15 })}
            <span>Regresar a Evaluación</span>
          </button>
          <button type="button" class="btn-action success" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('cerrado')`)}>
            ${iconHtml("accion.confirmar", { size: 15 })}
            <span>Cerrar Caso con Informe</span>
          </button>
        `;
      } else if (caso.etapa === "cerrado") {
        dynamicBox.innerHTML = `
          <button type="button" class="btn-action btn-secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('canalizado')`)}>
            ${iconHtml("accion.actualizar", { size: 15 })}
            <span>Reabrir Caso</span>
          </button>
        `;
      }
    }

    const modal = document.getElementById("modalDetalleCasoSocial");
    if (modal) {
      modal.classList.add("open");
    }
  },

  closeModalDetalleCaso() {
    const modal = document.getElementById("modalDetalleCasoSocial");
    if (modal) {
      modal.classList.remove("open");
    }
  },

  moverCasoFromModal(nuevaEtapa) {
    if (!this._activeCaso) return;
    const casoId = this._activeCaso._casoId || this._activeCaso.id;
    this.closeModalDetalleCaso();
    this.abrirModalSolicitarCambio(casoId, nuevaEtapa);
  },

  /**
   * Abre modal para que el operador justifique la solicitud de cambio de fase hacia Coordinación.
   */
  abrirModalSolicitarCambio(id, nuevaEtapa) {
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const caso = model.getAll().find(c => String(c._casoId) === String(id) || String(c.id) === String(id) || c.id === Number(id));
    if (!caso) return;

    const modal = document.getElementById("modalSolicitarCambioEtapa");
    if (!modal) {
      // Fallback si no está el modal en el DOM
      const controller = window.PDI?.SocialController;
      if (controller) controller.solicitarCambio(id, nuevaEtapa, "Solicitud directa de pase de fase");
      return;
    }

    const setTxt = (elId, val) => {
      const el = document.getElementById(elId);
      if (el) el.textContent = val || "";
    };

    const cId = document.getElementById("solicitudCasoId");
    const nEt = document.getElementById("solicitudNuevaEtapa");
    const mot = document.getElementById("solicitudMotivoInput");

    if (cId) cId.value = caso._casoId || caso.id;
    if (nEt) nEt.value = nuevaEtapa;
    if (mot) mot.value = "";

    setTxt("solicitudUsuarioNombre", caso.usuario);
    setTxt("solicitudCodigo", caso.codigo);

    const etapaNombres = {
      pendiente: "Pendiente / Alerta",
      evaluacion: "Evaluación Social",
      canalizado: "Canalizado",
      cerrado: "Cerrado con Informe"
    };

    const bOrigen = document.getElementById("solicitudEtapaOrigenBadge");
    const bDest = document.getElementById("solicitudEtapaDestinoBadge");

    if (bOrigen) bOrigen.textContent = etapaNombres[caso.etapa] || caso.etapa;
    if (bDest) bDest.textContent = etapaNombres[nuevaEtapa] || nuevaEtapa;

    // Aviso visible cuando se pide canalizar sin evaluación aprobada.
    const avisoEvaluacion = document.getElementById("solicitudAvisoEvaluacion");
    if (avisoEvaluacion) {
      avisoEvaluacion.hidden = !(nuevaEtapa === "canalizado" && !caso.evaluacion);
    }

    modal.classList.add("open");
    conectarContador("solicitudMotivoInput", "solicitudMotivoContador");
    if (mot) mot.focus();
  },

  cerrarModalSolicitarCambio() {
    const modal = document.getElementById("modalSolicitarCambioEtapa");
    if (modal) modal.classList.remove("open");
  },

  confirmarSolicitudCambio() {
    const cId = document.getElementById("solicitudCasoId")?.value;
    const nEt = document.getElementById("solicitudNuevaEtapa")?.value;
    const inputMotivo = document.getElementById("solicitudMotivoInput");
    const mot = (inputMotivo?.value || "").trim();

    if (!cId || !nEt) return;
    // La etiqueta dice "Requerido para Coordinación": no se puede enviar una
    // solicitud sin justificación y dejar que el modelo ponga un texto genérico.
    if (!mot) {
      window.PDI?.ToastView?.show?.(
        "Falta la justificación",
        "Escribe el motivo del cambio de fase antes de enviar la solicitud.",
        "warning",
      );
      inputMotivo?.focus();
      return;
    }

    const controller = window.PDI?.SocialController;
    if (controller && controller.solicitarCambio) {
      controller.solicitarCambio(cId, nEt, mot);
    }

    this.cerrarModalSolicitarCambio();
  },

  /**
   * Abre modal para que Coordinación apruebe o rechace la solicitud con comentarios.
   */
  abrirModalResolverSolicitud(id) {
    const rolActivo = localStorage.getItem("pdi_active_role") || "social";
    if (rolActivo !== "coord" && rolActivo !== "admin") {
      window.PDI?.ToastView?.show?.(
        "Autorización restringida",
        "Solo Coordinación General o Administración TI pueden resolver solicitudes de fase.",
        "warning",
      );
      return;
    }
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const caso = model.getAll().find(c => String(c._casoId) === String(id) || String(c.id) === String(id) || c.id === Number(id));
    if (!caso || !caso.solicitudCambio) return;

    this.closeModalDetalleCaso();

    const modal = document.getElementById("modalResolverSolicitudCambio");
    if (!modal) return;

    const setTxt = (elId, val) => {
      const el = document.getElementById(elId);
      if (el) el.textContent = val || "";
    };

    const rId = document.getElementById("resolverCasoId");
    const com = document.getElementById("resolverComentarioInput");

    if (rId) rId.value = caso._casoId || caso.id;
    if (com) com.value = "";

    setTxt("resolverUsuarioNombre", caso.usuario);
    setTxt("resolverCodigoBadge", caso.codigo);
    setTxt("resolverSolicitante", caso.solicitudCambio.solicitadoPor);
    setTxt("resolverFechaSolicitud", caso.solicitudCambio.fechaSolicitud);
    setTxt("resolverMotivoTexto", caso.solicitudCambio.motivo);

    const etapaNombres = {
      pendiente: "Pendiente / Alerta",
      evaluacion: "Evaluación Social",
      canalizado: "Canalizado",
      cerrado: "Cerrado con Informe"
    };

    const bOrigen = document.getElementById("resolverEtapaOrigenBadge");
    const bDest = document.getElementById("resolverEtapaDestinoBadge");

    if (bOrigen) bOrigen.textContent = etapaNombres[caso.solicitudCambio.etapaOrigen] || caso.solicitudCambio.etapaOrigen;
    if (bDest) bDest.textContent = etapaNombres[caso.solicitudCambio.etapaDestino] || caso.solicitudCambio.etapaDestino;

    modal.classList.add("open");
    conectarContador("resolverComentarioInput", "resolverComentarioContador");
    if (com) com.focus();
  },

  cerrarModalResolverSolicitud() {
    const modal = document.getElementById("modalResolverSolicitudCambio");
    if (modal) modal.classList.remove("open");
  },

  ejecutarResolucion(decision) {
    const rolActivo = localStorage.getItem("pdi_active_role") || "social";
    if (rolActivo !== "coord" && rolActivo !== "admin") {
      window.PDI?.ToastView?.show?.(
        "Autorización restringida",
        "Solo Coordinación General o Administración TI pueden resolver solicitudes de fase.",
        "warning",
      );
      return;
    }
    const rId = document.getElementById("resolverCasoId")?.value;
    const com = document.getElementById("resolverComentarioInput")?.value || "";

    if (!rId) return;

    const controller = window.PDI?.SocialController;
    if (controller && controller.resolverSolicitud) {
      controller.resolverSolicitud(rId, decision, com);
    }

    this.cerrarModalResolverSolicitud();
    this.renderVistaAutorizaciones();
    this.renderVistaMisSolicitudes();
  },

  /**
   * Bandeja superior en desuso (reemplazada por la vista dedicada Autorizaciones ASP).
   */
  renderBandejaAutorizaciones() {},

  openExpedienteFromModal() {
    if (!this._activeCaso) return;
    const codigo = this._activeCaso.codigo;
    this.closeModalDetalleCaso();
    window.openExpedienteByCodigo(codigo);
  },

  /** Abre la evaluación socioeconómica del caso activo dentro de Social. */
  abrirEvaluacionCaso() {
    if (!this._activeCaso) return;
    const caso = this._activeCaso;
    if (caso.etapa === 'cerrado') {
      window.PDI?.ToastView?.show?.(
        'Caso cerrado',
        'Reabre el caso antes de crear una nueva evaluación.',
        'warning',
      );
      return;
    }
    this.closeModalDetalleCaso();
    this.switchSocialTab('evaluacion', true, { caso });
  },

  /** Llena el selector de casos activos del panel de evaluación. */
  _poblarSelectEvaluacion(casos, seleccionado = '') {
    const select = document.getElementById('evalCasoSelect');
    if (!select) return;
    const actual = String(seleccionado || select.value || '');
    select.innerHTML = casos.length
      ? '<option value="">Selecciona un caso…</option>' + casos.map((caso) => {
          const id = claveCaso(caso);
          const detalle = [
            caso.usuario || 'Sin nombre',
            caso.codigo || '',
            caso.etapa || '',
          ].filter(Boolean).join(' · ');
          return `<option value="${escapar(id)}">${escapar(detalle)}</option>`;
        }).join('')
      : '<option value="">No hay casos activos</option>';
    if (actual && [...select.options].some((opcion) => opcion.value === actual)) {
      select.value = actual;
    }
    if (!select._evalBound) {
      select._evalBound = true;
      select.addEventListener('change', async () => {
        if (window.PDI?.EvaluacionView?._dirty) {
          const seguir = await confirmar({
            titulo: 'Cambios sin guardar',
            mensaje: 'Si cambias de caso se pierde la evaluación que no guardaste.',
            confirmar: 'Cambiar de caso',
            cancelar: 'Seguir editando',
            peligro: true,
            origen: select,
          });
          if (!seguir) {
            select.value = this._casoEvaluacion ? claveCaso(this._casoEvaluacion) : '';
            return;
          }
        }
        if (select.value) this.abrirEvaluacion({ casoId: select.value });
        else this.abrirEvaluacion({ casoId: '' });
      });
    }
  },

  /**
   * Punto único de montaje de la evaluación dentro de Social. Si no hay caso,
   * deja el selector y el estado vacío; si lo hay, monta EvaluacionView.
   */
  async abrirEvaluacion(contexto = {}) {
    const todos = CasoSocialModel.getAll?.() || [];
    const activos = todos.filter((caso) => caso.etapa !== 'cerrado');
    const params = new URLSearchParams(location.search);
    const tieneContexto = 'caso' in contexto || 'casoId' in contexto;
    const buscado = String(
      contexto.caso?._casoId
      || contexto.casoId
      || (!tieneContexto ? params.get('caso') : '')
      || '',
    );
    // Un enlace antiguo puede traer solo la persona: se resuelve su caso activo.
    const refPersona = String(contexto.personaId || '');
    const sinPrefijo = (v) => String(v || '').split(':').pop().replace(/[⟨⟩]/g, '');
    // Revisar una evaluación ya enviada sí puede abrir un caso cerrado.
    const revisar = Boolean(contexto.eval || contexto.evalId);
    const casoCerrado = contexto.caso?.etapa === 'cerrado';
    const caso = (contexto.caso && (!casoCerrado || revisar) ? contexto.caso : null)
      || activos.find((c) => claveCaso(c) === buscado || String(c.id) === buscado)
      || (refPersona
        ? activos.find((c) => {
            const id = String(c._personaId || c.codigo || '');
            return id === refPersona || sinPrefijo(id) === sinPrefijo(refPersona);
          })
        : null)
      || null;

    const select = document.getElementById('evalCasoSelect');
    const status = document.getElementById('evalCaseStatus');

    if (!this._casosCargados && !todos.length) {
      if (select) select.innerHTML = '<option value="">Cargando casos…</option>';
      if (status) status.textContent = 'Cargando casos…';
      return;
    }

    this._poblarSelectEvaluacion(activos, caso ? claveCaso(caso) : '');

    // Una actualización LIVE de casos no debe remontar la evaluación y borrar
    // un borrador que la persona está escribiendo.
    const evalView = window.PDI?.EvaluacionView;
    const cuerpoActual = document.getElementById('evalStepBody');
    if (
      caso
      && this._casoEvaluacion
      && claveCaso(caso) === claveCaso(this._casoEvaluacion)
      && evalView?._cargado
      && evalView?._boundBody === cuerpoActual
      && !contexto.forzar
    ) {
      if (status) status.textContent = 'Caso cargado.';
      return;
    }

    this._casoEvaluacion = caso;
    const evalId = contexto.eval ?? contexto.evalId
      ?? (!tieneContexto ? (params.get('eval') || '') : '');
    const url = new URL(location.href);
    url.searchParams.set('tab', 'evaluacion');

    if (!caso) {
      if (status) {
        status.textContent = activos.length
          ? 'Selecciona un caso activo.'
          : 'No hay casos activos para evaluar.';
      }
      ['caso', 'persona', 'codigo', 'eval'].forEach((clave) => url.searchParams.delete(clave));
      history.replaceState(history.state, '', url.toString());
      const { EvaluacionView } = await import('./EvaluacionView.js');
      EvaluacionView.montar({ casoId: '' });
      return;
    }

    if (status) status.textContent = 'Caso cargado.';
    url.searchParams.set('caso', claveCaso(caso));
    if (caso._personaId) {
      url.searchParams.set('persona', caso._personaId);
      url.searchParams.delete('codigo');
    } else if (caso.codigo) {
      url.searchParams.set('codigo', caso.codigo);
      url.searchParams.delete('persona');
    }
    if (evalId) url.searchParams.set('eval', evalId);
    else url.searchParams.delete('eval');
    history.replaceState(history.state, '', url.toString());

    const { EvaluacionView } = await import('./EvaluacionView.js');
    EvaluacionView.montar({
      caso,
      casoId: claveCaso(caso),
      personaId: caso._personaId || caso.codigo || '',
      eval: evalId,
    });
    if (select) select.value = claveCaso(caso);
  },

  /** Vuelve al tablero con el caso evaluado abierto. */
  volverDeEvaluacion() {
    const caso = this._casoEvaluacion;
    this.switchSocialTab('kanban', true);
    if (!caso) return;
    const id = claveCaso(caso);
    const url = new URL(location.href);
    url.searchParams.delete('tab');
    url.searchParams.set('caso', id);
    history.replaceState(history.state, '', url.toString());
    this.openDetalleCaso(id);
  },

  /** Abre una evaluación enviada desde la bandeja de Coordinación. */
  revisarEvaluacion(evalId, casoId) {
    const norm = (v) => String(v || '').replace(/[⟨⟩]/g, '');
    const caso = (CasoSocialModel.getAll?.() || []).find(
      (c) => norm(claveCaso(c)) === norm(casoId),
    ) || null;
    if (!caso) {
      window.PDI?.ToastView?.show?.(
        'Caso no disponible',
        'Vuelve a cargar la bandeja para sincronizar los casos.',
        'warning',
      );
      return;
    }
    this.switchSocialTab('evaluacion', true, { caso, casoId: claveCaso(caso), eval: evalId, forzar: true });
  },

  openInSimuladorFromModal() {
    if (!this._activeCaso) return;
    // El código del caso y el del beneficiario comparten el formato
    // 0007-IS2026 en este esquema. El selector se puebla con ese mismo código;
    // antes tenía opciones fijas PDI-2026-XXX que no existían en los datos.
    const codigo = this._activeCaso.codigo;
    this.closeModalDetalleCaso();

    // Abrir acordeón del simulador
    const card = document.getElementById("cardSimuladorVulnerabilidad");
    const body = document.getElementById("simuladorSocioBody");
    if (card && body) {
      card.classList.add("open");
      body.style.display = "block";
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // Seleccionar usuario y cargar caso
    const select = document.getElementById("selBeneficiarioSimulador");
    if (select) {
      select.value = codigo;
    }

    const controller = window.PDI?.SocialController;
    if (controller && controller.cargarCasoEnSimulador) {
      controller.cargarCasoEnSimulador(codigo);
    }
  },

  _syncMobileStageSelector() {
    const stage = this._mobileActiveStage || "pendiente";
    const segButtons = document.querySelectorAll("#socialMobileStageSegmented .stage-seg-btn");
    segButtons.forEach(btn => {
      const isCurrent = btn.getAttribute("data-stage") === stage;
      btn.classList.toggle("active", isCurrent);
      btn.setAttribute("aria-selected", isCurrent ? "true" : "false");
    });
  },

  setMobileActiveStage(stage) {
    this._mobileActiveStage = stage;
    const board = document.getElementById("kanbanCasosSociales");
    if (board) {
      board.setAttribute("data-mobile-active-stage", stage);
    }

    this._syncMobileStageSelector();

    // Este metodo no repinta el tablero: cambiar de columna en movil no altera
    // los datos. Aun asi la etapa es parte de lo que se esta viendo, asi que
    // va a la URL.
    this._persistirFiltros();
  },

  /**
   * Sincroniza la visibilidad de los paneles y el estado activo en el sidebar directamente.
   */
  activarPanelDirecto(tabKey) {
    const rol = localStorage.getItem("pdi_active_role") || "coord";
    if (tabKey === "autorizaciones" && rol !== "coord" && rol !== "admin") tabKey = "kanban";
    if (tabKey === "mis-solicitudes" && rol !== "social") tabKey = "kanban";

    // Paneles de subvistas principales
    const panelKanban = document.getElementById("viewSocialKanban");
    const panelAutorizaciones = document.getElementById("viewSocialAutorizaciones");
    const panelMisSolicitudes = document.getElementById("viewSocialMisSolicitudes");

    if (panelKanban) panelKanban.classList.toggle("active", tabKey === "kanban");
    if (panelAutorizaciones) panelAutorizaciones.classList.toggle("active", tabKey === "autorizaciones");
    if (panelMisSolicitudes) panelMisSolicitudes.classList.toggle("active", tabKey === "mis-solicitudes");
    const panelBtf = document.getElementById("viewSocialBtf");
    if (panelBtf) panelBtf.classList.toggle("active", tabKey === "btf");
    const panelJac = document.getElementById("viewSocialJac");
    if (panelJac) panelJac.classList.toggle("active", tabKey === "jac");
    const panelEvaluacion = document.getElementById("viewSocialEvaluacion");
    if (panelEvaluacion) panelEvaluacion.classList.toggle("active", tabKey === "evaluacion");

    // Sincronizar botones del sidebar
    const btnSocial = document.querySelector('#sidebarNav .nav-btn[data-page="social"]');
    const btnAutorizaciones = document.querySelector('#sidebarNav .nav-btn[data-subview="autorizaciones"]');
    const btnMisSolicitudes = document.querySelector('#sidebarNav .nav-btn[data-subview="mis-solicitudes"]');

    if (btnSocial) btnSocial.classList.toggle("active", tabKey === "kanban" || tabKey === "btf" || tabKey === "jac" || tabKey === "evaluacion");
    if (btnAutorizaciones) btnAutorizaciones.classList.toggle("active", tabKey === "autorizaciones");
    if (btnMisSolicitudes) btnMisSolicitudes.classList.toggle("active", tabKey === "mis-solicitudes");

    // El tab del navegador refleja la pestana activa con el mismo nombre que la
    // sidebar y el sufijo estandar de la app ("X | Sistema PDI (Astro)"). Este
    // metodo es el punto comun de todo cambio de tab (carga inicial por
    // montar() y clic interno por switchSocialTab), asi que una linea aca
    // cubre todas las rutas, incluidas las entradas directas por URL.
    document.title =
      `${TITULOS_TAB[tabKey] || TITULOS_TAB.kanban} | Sistema PDI (Astro)`;
  },

  /**
   * Cambia la pestaña activa de /social (Tablero, Bandeja de Autorizaciones, Estado de Solicitudes).
   */
  switchSocialTab(tabKey, actualizarUrl = true, contexto = null) {
    const rol = localStorage.getItem("pdi_active_role") || "coord";

    // 1. Autorizaciones Pendientes: SOLO accesible para Coordinación General y Administración
    if (tabKey === "autorizaciones" && rol !== "coord" && rol !== "admin") {
      tabKey = "kanban";
    }

    // 2. Estado de Solicitudes: SOLO accesible para rol social (Trabajadora Social)
    // Para coordinador y admin esta sección NO existe ni debe ser accesible
    if (tabKey === "mis-solicitudes" && rol !== "social") {
      tabKey = "kanban";
    }

    // 3. Evaluación socioeconómica: Coordinación, Social y Administración.
    if (tabKey === "evaluacion" && rol !== "coord" && rol !== "social" && rol !== "admin") {
      tabKey = "kanban";
    }

    const aplicarCambioDeVista = () => {
      this.activarPanelDirecto(tabKey);

      // Renderizar la vista correspondiente
      if (tabKey === "autorizaciones") {
        this.renderVistaAutorizaciones();
      } else if (tabKey === "mis-solicitudes") {
        this.renderVistaMisSolicitudes();
      } else if (tabKey === "btf") {
        TalleresBtfView.render();
      } else if (tabKey === "jac") {
        EncuentrosJacView.render();
      } else if (tabKey === "evaluacion") {
        void this.abrirEvaluacion(contexto || {});
      } else {
        this.renderKanban();
      }
    };

    // Dirección del empuje: avanzar en el orden de las pestañas empuja hacia la
    // izquierda y retroceder hacia la derecha. La mecánica es única: la misma
    // en escritorio y en móvil, solo cambia el recorrido (--social-dx).
    const ORDEN_TABS = ["kanban", "evaluacion", "autorizaciones", "mis-solicitudes", "btf", "jac"];
    const panelActivo = document.querySelector(".social-subview-panel.active");
    const tabActual = panelActivo?.id === "viewSocialAutorizaciones"
      ? "autorizaciones"
      : panelActivo?.id === "viewSocialMisSolicitudes"
        ? "mis-solicitudes"
        : panelActivo?.id === "viewSocialEvaluacion"
          ? "evaluacion"
          : panelActivo?.id === "viewSocialBtf" ? "btf" : panelActivo?.id === "viewSocialJac" ? "jac" : "kanban";
    const desde = ORDEN_TABS.indexOf(tabActual);
    const hasta = ORDEN_TABS.indexOf(tabKey);
    document.documentElement.dataset.socialDir =
      desde >= 0 && hasta >= 0 && hasta < desde ? "prev" : "next";

    // Con cambios encadenados, la transición anterior se cancela y su promesa
    // se resuelve antes de que acabe la nueva. El token evita que esa limpieza
    // retire la dirección de la transición en curso.
    this._socialDirToken = (this._socialDirToken || 0) + 1;
    const tokenDireccion = this._socialDirToken;
    const limpiarDireccion = () => {
      if (this._socialDirToken !== tokenDireccion) return;
      delete document.documentElement.dataset.socialDir;
    };

    // Actualizar parámetro en la URL
    if (actualizarUrl) {
      const url = new URL(window.location.href);
      if (tabKey === "kanban") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", tabKey);
      }
      window.history.replaceState(window.history.state, "", url.toString());
    }

    // View Transitions API nativa: animación fluida si el navegador lo soporta.
    // Si la pestaña está oculta, Chromium aborta la transición con
    // InvalidStateError; en ese caso se aplica el cambio sin animación.
    if (typeof document !== "undefined"
      && document.visibilityState === "visible"
      && typeof document.startViewTransition === "function") {
      try {
        const transicion = document.startViewTransition(() => {
          aplicarCambioDeVista();
        });
        transicion?.finished?.then(limpiarDireccion).catch(limpiarDireccion);
      } catch {
        aplicarCambioDeVista();
        window.setTimeout(limpiarDireccion, 400);
      }
    } else {
      aplicarCambioDeVista();
      window.setTimeout(limpiarDireccion, 400);
    }
  },

  /**
   * La cascada de tarjetas se ve una sola vez por contenedor. En los
   * re-renders (cambiar de pestaña, resolver) las tarjetas aparecen en el
   * sitio, sin repetir el desfase.
   */
  _activarCascada(container) {
    if (!container) return;
    if (container.dataset.cascada === "1") {
      container.classList.remove("social-cards--entrada");
      return;
    }
    container.dataset.cascada = "1";
    container.classList.add("social-cards--entrada");
    window.setTimeout(() => container.classList.remove("social-cards--entrada"), 900);
  },

  /**
   * Evaluaciones enviadas por Trabajo Social que esperan aprobación. Se pinta
   * en la bandeja de Coordinación, arriba de las solicitudes de cambio de fase.
   */
  async _renderEvaluacionesPendientes() {
    const contenedor = document.getElementById("containerEvaluacionesPendientes");
    const tarjeta = document.getElementById("cardEvaluacionesPendientes");
    const contador = document.getElementById("authEvalCount");
    if (!contenedor || !tarjeta) return;

    const token = (this._evalPendToken || 0) + 1;
    this._evalPendToken = token;
    let pendientes;
    try {
      pendientes = await fetchEvaluacionesPendientes();
    } catch {
      if (token !== this._evalPendToken) return;
      tarjeta.hidden = false;
      if (contador) contador.textContent = "!";
      contenedor.innerHTML = `<p style="font-size: 12.5px; color: var(--text-muted); margin: 8px 0;">
        No se pudieron cargar las evaluaciones pendientes. Usa “Actualizar” para reintentar.
      </p>`;
      return;
    }
    if (token !== this._evalPendToken) return;

    if (!pendientes.length) {
      tarjeta.hidden = true;
      contenedor.innerHTML = "";
      if (contador) contador.textContent = "0";
      return;
    }

    tarjeta.hidden = false;
    if (contador) contador.textContent = String(pendientes.length);

    const norm = (v) => String(v || "").replace(/[⟨⟩]/g, "");
    const casos = CasoSocialModel.getAll?.() || [];
    const casoDe = (id) => casos.find((c) => norm(claveCaso(c)) === norm(id)) || null;

    contenedor.innerHTML = `
      <div class="social-requests-grid">
        ${pendientes.map((evaluacion, idx) => {
          const caso = casoDe(evaluacion.casoId);
          const folio = caso?.folio ? `Caso ${caso.folio}` : "";
          const puntaje = evaluacion.puntajeTotal != null
            ? `${evaluacion.puntajeTotal}/100`
            : "Sin puntaje";
          return `
            <div class="social-request-card" style="--item-index: ${idx};">
              <div class="social-request-card-header">
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                  <strong style="font-size: 14.5px; color: var(--text-main);">
                    ${escapar(evaluacion.usuario || "Sin nombre")}
                  </strong>
                  ${evaluacion.codigo ? `<span class="kanban-card-code-link">${escapar(evaluacion.codigo)}</span>` : ""}
                  <span class="chip">${escapar(puntaje)}</span>
                  ${folio ? `<span class="chip">${escapar(folio)}</span>` : ""}
                </div>
                <div style="font-size: 11.5px; color: var(--text-dim);">
                  Enviada: <strong>${escapar(evaluacion.enviadoEl || evaluacion.fecha || "-")}</strong>
                </div>
              </div>
              <div style="font-size: 12px; color: var(--text-muted); margin: 2px 0 8px;">
                Evaluador: <strong style="color: var(--text-main);">${escapar(evaluacion.evaluador || "Equipo PDI")}</strong>
                · ${escapar(evaluacion.clasificacion || "Sin clasificar")}
              </div>
              <div style="display: flex; justify-content: flex-end;">
                <button type="button" class="btn-action primary"
                  ${attrsDe(`window.PDI?.SocialKanbanView?.revisarEvaluacion(${escaparEnManejador(evaluacion._evalId)}, ${escaparEnManejador(evaluacion.casoId || "")})`)}>
                  ${iconHtml("archivo.documento", { size: 14 })}
                  <span>Revisar evaluación</span>
                </button>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  },

  /**
   * Renderiza la subvista completa de Bandeja de Autorizaciones para Coordinación General.
   */
  renderVistaAutorizaciones() {
    const container = document.getElementById("containerListaAutorizacionesPendientes");
    if (!container) return;

    const rol = localStorage.getItem("pdi_active_role") || "coord";
    if (rol !== "coord" && rol !== "admin") {
      this.switchSocialTab("kanban", true);
      return;
    }

    // Las evaluaciones enviadas y los cambios de fase comparten bandeja.
    void this._renderEvaluacionesPendientes();

    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const pendientes = model.getCasosConSolicitudPendiente ? model.getCasosConSolicitudPendiente() : [];

    if (pendientes.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 48px 20px; color: var(--text-dim);">
          <div style="width: 56px; height: 56px; border-radius: 50%; background: var(--status-success-bg); color: var(--status-success); display: flex; align-items: center; justify-content: center; margin: 0 auto 14px auto;">
            ${iconHtml("accion.confirmar", { size: 28 })}
          </div>
          <h4 style="font-size: 15px; font-weight: 700; color: var(--text-main); margin-bottom: 6px;">Sin solicitudes de transición pendientes</h4>
          <p style="font-size: 13px; color: var(--text-muted); max-width: 440px; margin: 0 auto;">
            No hay cambios de fase esperando aprobación de Coordinación General.
          </p>
        </div>
      `;
      return;
    }

    this._activarCascada(container);
    container.innerHTML = `
      <div class="social-requests-grid">
        ${pendientes.map((caso, idx) => {
          const sol = caso.solicitudCambio || {};
          return `
            <div class="social-request-card" id="authCard-${escaparEnManejador(claveCaso(caso))}" style="--item-index: ${idx};">
              <div class="social-request-card-header">
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                  <strong style="font-size: 14.5px; color: var(--text-main); cursor: pointer;"
                    ${attrsDe(`window.PDI?.SocialKanbanView?.openDetalleCaso(${escaparEnManejador(claveCaso(caso))})`)}
                    title="Clic para ver expediente completo">
                    ${escapar(caso.usuario)}
                  </strong>
                  <span class="kanban-card-code-link" style="cursor: pointer;"
                    ${attrsDe(`window.PDI?.SocialKanbanView?.openDetalleCaso(${escaparEnManejador(claveCaso(caso))})`)}>
                    ${escapar(caso.codigo)}
                  </span>
                  ${marcaEstado(escapar(caso.urgencia || 'Media'), TONO_URGENCIA[caso.urgencia] || 'idle')}
                  <span class="chip">
                    ${iconHtml("lugar.ubicacion", { size: 11 })}
                    ${escapar(caso.sede || 'Sede General')}
                  </span>
                </div>
                <div style="font-size: 11.5px; color: var(--text-dim);">
                  Solicitado: <strong>${escapar(sol.fechaSolicitud || '-')}</strong>
                </div>
              </div>

                <!-- Flujo de Transición -->
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: 4px 0;">
                <div class="auth-transition-flow">
                  <span class="auth-phase-tag from">${escapar(ETAPA_NOMBRES_OFICIALES[sol.etapaOrigen] || sol.etapaOrigen)}</span>
                  <span style="color: var(--text-dim);">&rarr;</span>
                  <span class="auth-phase-tag to">${escapar(ETAPA_NOMBRES_OFICIALES[sol.etapaDestino] || sol.etapaDestino)}</span>
                </div>
                <div style="font-size: 12px; color: var(--text-muted);">
                  Solicitante: <strong style="color: var(--text-main);">${escapar(sol.solicitadoPor || 'Operador ASP')}</strong> 
                  <span style="font-size: 11px; color: var(--text-dim);">(${escapar(sol.cargoSolicitante || 'Trabajadora Social')})</span>
                </div>
              </div>

              <!-- Motivo de la solicitud -->
              <div class="auth-justification-box">
                <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-warning); margin-bottom: 3px; letter-spacing: 0.3px;">
                  Sustento y Justificación Operativa:
                </div>
                <div style="font-size: 12.5px; line-height: 1.4; color: var(--text-main);">
                  &ldquo;${escapar(sol.motivo || 'Sin justificación detallada')}&rdquo;
                </div>
              </div>

              <!-- Botones de Acción de Coordinación -->
              <div style="display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 6px; padding-top: 8px; border-top: 1px solid var(--border-subtle);">
                <button type="button" class="btn-action" style="font-size: 12px; padding: 6px 12px;"
                  ${attrsDe(`window.PDI?.SocialKanbanView?.openDetalleCaso(${escaparEnManejador(claveCaso(caso))})`)}>
                  ${iconHtml("accion.ver", { size: 13 })}
                  <span>Ver Ficha</span>
                </button>
                <button type="button" class="btn-action primary" style="font-size: 12px; padding: 6px 16px; font-weight: 700;"
                  ${attrsDe(`window.PDI?.SocialKanbanView?.abrirModalResolverSolicitud(${escaparEnManejador(claveCaso(caso))})`)}>
                  ${iconHtml("estado.ok", { size: 14 })}
                  <span>Revisar y Resolver</span>
                </button>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  },

  /**
   * Renderiza la subvista completa del Historial y Estado de Solicitudes (visible exclusivamente para rol social).
   */
  renderVistaMisSolicitudes() {
    const container = document.getElementById("containerListaMisSolicitudes");
    if (!container) return;

    const rol = localStorage.getItem("pdi_active_role") || "coord";
    if (rol !== "social") {
      this.switchSocialTab("kanban", true);
      return;
    }

    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const userName = String(localStorage.getItem("pdi_usuario_nombre") || "").trim();
    const todas = model.getTodasLasSolicitudes ? model.getTodasLasSolicitudes() : [];
    // "Mis Solicitudes" es del usuario social que las envía, no la bandeja
    // completa de Coordinación. Antes mostraba las solicitudes de todos.
    const solicitudes = userName
      ? todas.filter((s) => String(s.solicitadoPor || "").trim() === userName)
      : [];

    // Actualizar contadores en las tarjetas de estadísticas
    const totalCount = solicitudes.length;
    const pendCount = solicitudes.filter(s => s.estado === "pendiente").length;
    const aprobCount = solicitudes.filter(s => s.estado === "aprobada").length;
    const rechCount = solicitudes.filter(s => s.estado === "rechazada").length;

    const elTotal = document.getElementById("statMisSolicitudesTotal");
    const elPend = document.getElementById("statMisSolicitudesPendientes");
    const elAprob = document.getElementById("statMisSolicitudesAprobadas");
    const elRech = document.getElementById("statMisSolicitudesRechazadas");

    if (elTotal) AnimationEngine.escribir(elTotal, totalCount, { formato: (n) => String(Math.round(n)) });
    if (elPend) AnimationEngine.escribir(elPend, pendCount, { formato: (n) => String(Math.round(n)) });
    if (elAprob) AnimationEngine.escribir(elAprob, aprobCount, { formato: (n) => String(Math.round(n)) });
    if (elRech) AnimationEngine.escribir(elRech, rechCount, { formato: (n) => String(Math.round(n)) });

    if (solicitudes.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 48px 20px; color: var(--text-dim);">
          <div style="width: 56px; height: 56px; border-radius: 50%; background: var(--surface-2); color: var(--text-dim); display: flex; align-items: center; justify-content: center; margin: 0 auto 14px auto;">
            ${iconHtml("archivo.documento", { size: 28 })}
          </div>
          <h4 style="font-size: 15px; font-weight: 700; color: var(--text-main); margin-bottom: 6px;">No hay solicitudes registradas</h4>
          <p style="font-size: 13px; color: var(--text-muted); max-width: 440px; margin: 0 auto;">
            Cuando el equipo operativo solicite una transición de fase en el tablero de derivaciones, aparecerá listada aquí con su estado y retroalimentación de Coordinación.
          </p>
        </div>
      `;
      return;
    }

    this._activarCascada(container);
    container.innerHTML = `
      <div class="social-requests-grid">
        ${solicitudes.map((sol, idx) => {
          let badgeEstado = marcaEstado('En revisión', 'warn');
          if (sol.estado === "aprobada") {
            badgeEstado = marcaEstado('Aprobada', 'ok');
          } else if (sol.estado === "rechazada") {
            badgeEstado = marcaEstado('Rechazada', 'danger');
          }

          return `
            <div class="social-request-card" style="--item-index: ${idx};">
              <div class="social-request-card-header">
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                  <strong style="font-size: 14.5px; color: var(--text-main); cursor: pointer;"
                    ${attrsDe(`window.PDI?.SocialKanbanView?.openDetalleCaso(${escaparEnManejador(sol.casoId)})`)}>
                    ${escapar(sol.usuario)}
                  </strong>
                  <span class="kanban-card-code-link" style="cursor: pointer;"
                    ${attrsDe(`window.PDI?.SocialKanbanView?.openDetalleCaso(${escaparEnManejador(sol.casoId)})`)}>
                    ${escapar(sol.codigo)}
                  </span>
                  ${badgeEstado}
                  <span class="chip">
                    ${iconHtml("lugar.ubicacion", { size: 11 })}
                    ${escapar(sol.sede || 'Sede General')}
                  </span>
                </div>
                <div style="font-size: 11.5px; color: var(--text-dim);">
                  Solicitud: <strong>${escapar(sol.fechaSolicitud || '-')}</strong>
                </div>
              </div>

              <!-- Flujo de Transición -->
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
                <div class="auth-transition-flow">
                  <span class="auth-phase-tag from">${escapar(ETAPA_NOMBRES_OFICIALES[sol.etapaOrigen] || sol.etapaOrigen)}</span>
                  <span style="color: var(--text-dim);">&rarr;</span>
                  <span class="auth-phase-tag to">${escapar(ETAPA_NOMBRES_OFICIALES[sol.etapaDestino] || sol.etapaDestino)}</span>
                </div>
                <div style="font-size: 12px; color: var(--text-muted);">
                  Solicitó: <strong>${escapar(sol.solicitadoPor || 'Operador ASP')}</strong> 
                  <span style="font-size: 11px; color: var(--text-dim);">(${escapar(sol.cargoSolicitante || 'Trabajadora Social')})</span>
                </div>
              </div>

              <!-- Motivo original -->
              <div class="auth-justification-box" style="border-left-color: var(--border-bright); background: var(--surface-1);">
                <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 2px;">
                  Motivo enviado por el solicitante:
                </div>
                <div style="font-size: 12px; line-height: 1.4; color: var(--text-main);">
                  &ldquo;${escapar(sol.motivo || 'Sin motivo especificado')}&rdquo;
                </div>
              </div>

              <!-- Respuesta / Dictamen de Coordinación si ya fue resuelta -->
              ${(sol.estado === "aprobada" || sol.estado === "rechazada") ? `
                <div class="coordination-feedback-box ${sol.estado}">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
                    <div style="display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; color: ${sol.estado === 'aprobada' ? 'var(--text-success)' : 'var(--text-danger)'};">
                      ${sol.estado === 'aprobada'
                        ? iconHtml('accion.confirmar', { size: 13 })
                        : iconHtml('accion.cerrar', { size: 13 })}
                      <span>Dictamen de Coordinación: ${sol.estado.toUpperCase()}</span>
                    </div>
                    <div style="font-size: 11px; color: var(--text-dim);">
                      Resuelto por: <strong>${escapar(sol.resueltoPor || 'Coordinación General')}</strong> (${escapar(sol.fechaResolucion || '-')})
                    </div>
                  </div>
                  <div style="font-size: 12.5px; line-height: 1.4; color: var(--text-main); font-weight: 500;">
                    ${sol.comentarioResolucion ? `&ldquo;${escapar(sol.comentarioResolucion)}&rdquo;` : `<em>Sin observaciones adicionales registradas.</em>`}
                  </div>
                </div>
              ` : `
                <div style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-warning); background: var(--chip-yellow-bg); padding: 7px 12px; border-radius: var(--radius-sm); border: 1px dashed var(--gt-yellow-border);">
                  ${iconHtml("estado.pendiente", { size: 14 })}
                  <span>Esperando resolución de Coordinación General. El caso permanece en su fase actual hasta su aprobación.</span>
                </div>
              `}

              <!-- Botón rápido para ver caso -->
              <div style="display: flex; justify-content: flex-end; margin-top: 4px;">
                <button type="button" class="btn-action" style="font-size: 11.5px; padding: 4px 10px;"
                  ${attrsDe(`window.PDI?.SocialKanbanView?.openDetalleCaso(${escaparEnManejador(sol.casoId)})`)}>
                  ${iconHtml("accion.ver", { size: 12 })}
                  <span>Ver Ficha del Caso</span>
                </button>
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }
};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.SocialKanbanView = SocialKanbanView;

  window.filterSocialByUrgencia = function (urg) {
    if (window.PDI?.SocialKanbanView) window.PDI.SocialKanbanView.filterByUrgencia(urg);
    else SocialKanbanView.filterByUrgencia(urg);
  };
  window.filterSocialBySede = function (sede) {
    if (window.PDI?.SocialKanbanView) window.PDI.SocialKanbanView.filterBySede(sede);
    else SocialKanbanView.filterBySede(sede);
  };
  window.clearSocialFilters = function () {
    if (window.PDI?.SocialKanbanView) window.PDI.SocialKanbanView.clearFilters();
    else SocialKanbanView.clearFilters();
  };
  window.setSocialFechaDesde = function () {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view.setSocialFechaDesde(this && this.value);
  };
  window.setSocialFechaHasta = function () {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view.setSocialFechaHasta(this && this.value);
  };
  window.clearSocialFechas = function () {
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view.clearSocialFechas();
  };
}
