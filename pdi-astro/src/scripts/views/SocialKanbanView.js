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
import { esInicioEvaluacion } from '../utils/transicionesCaso.js';
import { solicitudesDeCuenta } from '../utils/solicitudesCuenta.js';

import { escapar, escaparEnManejador } from "../utils/HtmlHelper.js";;
import { SEDES_NOMBRES } from "../core/catalogos.js";
import { iconHtml } from '../../data/iconos.js';
import { TalleresBtfView } from './TalleresBtfView.js';
import { confirmar } from '../ui/confirmacion.js';
import { prepararTarjetas, animarTarjetas } from '../utils/FlipTabla.js';
import { fetchEvaluaciones, fetchEvaluacionesPendientes, fetchEvaluacionesResueltas, resolverEvaluacion, guardarInformeSocial as guardarInformeSocialDB } from '../core/db.js';
import { moverFocoFueraDeModal } from '../utils/focoModal.js';
import { calcularEvaluacion, montoMensual } from '../utils/EvaluacionSocioeconomica.js';
import {
  FILTROS_AUTORIZACIONES,
  TIPOS_AUTORIZACION,
  filtrarAutorizaciones,
  sedesAutorizaciones,
  tipoTransicion,
} from '../utils/filtrosAutorizaciones.js';
import { hoyLocal } from '../utils/fechaLocal.js';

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

// Mis solicitudes no tiene evaluaciones ni antigüedad pendiente: sus facetas
// son las que existen en el historial de transiciones enviadas.
const FILTROS_MIS_SOLICITUDES = Object.freeze({
  q: '',
  tipo: 'all',
  sede: 'all',
  urgencia: 'all',
  orden: 'reciente',
});

const TIPOS_MIS_SOLICITUDES = [
  { v: 'all', l: 'Todos' },
  { v: 'inicio', l: 'Inicio de evaluación' },
  { v: 'canalizacion', l: 'Canalización' },
  { v: 'cierre', l: 'Cierre' },
  { v: 'retroceso', l: 'Retroceso' },
];

export const ETAPA_NOMBRES_OFICIALES = {
  pendiente: "Pendientes",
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
  _casoInforme: null,
  _focoInforme: null,
  _infBound: false,
  _atencionesInforme: null,
  _evaluacionInforme: null,
  _redApoyoInforme: null,
  _economiaInforme: null,
  _fichaInforme: null,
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
    this._authFiltros = null;
    this._authVista = 'pendientes';
    this._authSeleccion?.clear();
    this._solicitudExpandidaKey = null;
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

  _enlazarTarjetas() {
    if (this._cardClickInit) return;
    this._cardClickInit = true;
    // Delegado en document: el tablero se reemplaza al navegar con ClientRouter
    // y un listener colgado del nodo viejo se perdería.
    document.addEventListener("click", (e) => {
      const card = e.target.closest(".kanban-card");
      if (!card || !card.closest("#viewSocialKanban")) return;
      if (e.target.closest("button, a, input, select, textarea, label")) return;
      this.openDetalleCaso(card.dataset.id);
    });
  },

  init() {
    if (!this._authInit) {
      this._authInit = true;
      document.getElementById('btnAuthActualizar')?.addEventListener('click', () => { void this.renderVistaAutorizaciones(); });
      document.getElementById('btnRevisionCerrar')?.addEventListener('click', () => this.cerrarRevisionEvaluacion());
      document.getElementById('btnRevisionAprobar')?.addEventListener('click', () => { void this.resolverRevision('aprobada'); });
      document.getElementById('btnRevisionRechazar')?.addEventListener('click', () => { void this.resolverRevision('rechazada'); });
      const modalRevision = document.getElementById('modalRevisionEvaluacion');
      modalRevision?.addEventListener('click', (e) => {
        if (e.target === modalRevision) this.cerrarRevisionEvaluacion();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modalRevision?.classList.contains('open')) {
          this.cerrarRevisionEvaluacion();
        }
      });
    }
    this._enlazarTarjetas();
    this.renderKanban();
  },

  /** Abre BTF dentro de ASP. init() reengancha el DOM y solo carga datos una vez. */
  abrirBtf() {
    return TalleresBtfView.init();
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

  /** Etiqueta y pictograma de la acción principal de la evaluación. */
  _accionEvaluacion(caso) {
    const estado = caso?.evaluacionFlujo?.estado || "sin";
    const mapa = {
      sin: caso?.etapa === "evaluacion"
        ? { label: "Registrar evaluación", icon: "archivo.lista" }
        : { label: "Iniciar evaluación", icon: "accion.abrir" },
      borrador: { label: "Continuar evaluación", icon: "accion.editar" },
      enviada: { label: "Ver evaluación", icon: "accion.ver" },
      aprobada: { label: "Ver evaluación", icon: "accion.ver" },
      rechazada: { label: "Corregir evaluación", icon: "accion.editar" },
    };
    return mapa[estado] || mapa.sin;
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
    this._enlazarTarjetas();

    // El selector del simulador se llena con los codigos reales del padron;
    // las opciones fijas PDI-2026-XXX ya no correspondian a los datos.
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
      card.title = tieneSolicitud ? "Solicitud en proceso de revisión por Coordinación. Clic para ver detalles." : "Haz clic para ver la ficha completa del caso";

      let actionsHtml = "";
      if (c.etapa === "pendiente") countP++;
      else if (c.etapa === "evaluacion") countE++;
      else if (c.etapa === "canalizado") countC++;
      else if (c.etapa === "cerrado") countZ++;

      const solicitudInicio = tieneSolicitud
        && esInicioEvaluacion(c.solicitudCambio?.etapaOrigen, c.solicitudCambio?.etapaDestino);
      const rechazoInicio = !tieneSolicitud
        && c.etapa === "pendiente"
        && c.ultimaResolucion?.estado === "rechazada"
        && esInicioEvaluacion(c.ultimaResolucion?.etapaOrigen, c.ultimaResolucion?.etapaDestino);
      const rechazoCanalizacion = !tieneSolicitud
        && c.etapa === "evaluacion"
        && c.ultimaResolucion?.estado === "rechazada"
        && c.ultimaResolucion?.etapaDestino === "canalizado";

      if (tieneSolicitud) {
        if (solicitudInicio) {
          actionsHtml = `
            <div class="kanban-card-waiting">
              <button type="button" class="btn btn--secondary btn--sm btn--full" disabled
                title="Coordinación debe aprobar el inicio de la evaluación">
                ${iconHtml("estado.pendiente", { size: 13 })}
                <span>Esperando autorización</span>
              </button>
              <p class="kanban-card-waiting-hint">Solicitud de inicio de evaluación enviada a Coordinación.</p>
            </div>
          `;
        } else {
          const destEtapaNombre = ETAPA_NOMBRES_OFICIALES[c.solicitudCambio.etapaDestino] || c.solicitudCambio.etapaDestino;
          actionsHtml = `
            <div class="kanban-card-pending-notice" title="En espera de aprobación de Coordinación">
              ${iconHtml("estado.pendiente", { size: 14 })}
              <span>En proceso de autorización → ${escapar(destEtapaNombre)}</span>
            </div>
          `;
        }
      } else if (c.etapa === "pendiente") {
        const rechazo = rechazoInicio
          ? `<div class="kanban-card-rechazo" title="${escapar(c.ultimaResolucion.comentarioResolucion || 'Sin comentario')}">
              ${iconHtml("estado.alerta", { size: 14 })}
              <span><strong>Solicitud rechazada.</strong> ${escapar(c.ultimaResolucion.comentarioResolucion || 'Vuelve a solicitarla.')}</span>
            </div>`
          : "";
        actionsHtml = `${rechazo}
          <div class="kanban-actions-row">
            <button type="button" class="btn btn--primary btn--sm btn--full"
              ${attrsDe(`event.stopPropagation(); window.PDI?.SocialKanbanView?.solicitarEvaluacion('${escaparEnManejador(claveCaso(c))}')`)}>
              ${iconHtml("accion.abrir", { size: 13 })}
              <span>Iniciar evaluación</span>
            </button>
          </div>
        `;
      } else if (c.etapa === "evaluacion") {
        const accion = this._accionEvaluacion(c);
        const evalAprobada = Boolean(c.evaluacion);
        const claseAccion = evalAprobada ? "btn--secondary" : "btn--primary";
        const avisoCanalizacion = rechazoCanalizacion
          ? `<div class="kanban-card-rechazo" title="${escapar(c.ultimaResolucion.comentarioResolucion || 'Sin comentario')}">
              ${iconHtml("estado.alerta", { size: 14 })}
              <span><strong>Canalización rechazada.</strong> ${escapar(c.ultimaResolucion.comentarioResolucion || 'Vuelve a solicitarla.')}</span>
            </div>`
          : "";
        const accionCanalizar = evalAprobada
          ? attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'canalizado') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'canalizado'))`)
          : 'disabled title="Primero aprueba la evaluación"';
        actionsHtml = `${avisoCanalizacion}
          <div class="kanban-actions-col">
            <button type="button" class="btn ${claseAccion} btn--sm btn--full"
              ${attrsDe(`event.stopPropagation(); window.PDI?.SocialKanbanView?.abrirEvaluacionDeCaso('${escaparEnManejador(claveCaso(c))}')`)}>
              ${iconHtml(accion.icon, { size: 13 })}
              <span>${escapar(accion.label)}</span>
            </button>
            <div class="kanban-actions-row kanban-actions-row--plain">
              <button type="button" class="btn btn--secondary btn--sm flex-1"
                ${attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'pendiente') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'pendiente'))`)}>
                ${iconHtml("accion.volver", { size: null })}
                <span>Regresar</span>
              </button>
              <button type="button" class="btn ${evalAprobada ? 'btn--primary' : 'btn--secondary'} btn--sm flex-1"
                ${accionCanalizar}>
                ${iconHtml("comunicacion.enviar", { size: null })}
                <span>Canalizar caso</span>
              </button>
            </div>
            ${evalAprobada ? "" : '<p class="kanban-card-locked-hint">La canalización se habilita al aprobar la evaluación.</p>'}
          </div>
        `;
      } else if (c.etapa === "canalizado") {
        // El informe es la puerta del cierre: primero se redacta y después se
        // habilita "Cerrar caso". El controlador ya rechaza el cierre sin
        // informe; la tarjeta no debe ofrecer un botón que va a fallar.
        const tieneInforme = Boolean(c.informeSocial);
        const accionInforme = attrsDe(`event.stopPropagation(); window.PDI?.SocialKanbanView?.abrirInformeDeCaso('${escaparEnManejador(claveCaso(c))}')`);
        const accionCerrar = tieneInforme
          ? attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'cerrado') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'cerrado'))`)
          : 'disabled title="Primero redacta el informe de cierre"';
        actionsHtml = `
          <div class="kanban-actions-col">
            <button type="button" class="btn ${tieneInforme ? "btn--secondary" : "btn--primary"} btn--sm btn--full"
              ${accionInforme}>
              ${iconHtml("archivo.documento", { size: 13 })}
              <span>${tieneInforme ? "Ver informe de cierre" : "Redactar informe de cierre"}</span>
            </button>
            <div class="kanban-actions-row kanban-actions-row--plain">
              <button type="button" class="btn btn--secondary btn--sm flex-1" title="Regresar a En Evaluación"
                ${attrsDe(`event.stopPropagation(); window.PDI?.SocialController ? window.PDI.SocialController.moverCaso('${escaparEnManejador(claveCaso(c))}', 'evaluacion') : (window.app?.socialController?.moverCaso('${escaparEnManejador(claveCaso(c))}', 'evaluacion'))`)}>
                ${iconHtml("accion.volver", { size: null })}
                <span>Regresar</span>
              </button>
              <button type="button" class="btn ${tieneInforme ? "btn--primary" : "btn--secondary"} btn--sm flex-1"
                ${accionCerrar}>
                ${iconHtml("accion.confirmar", { size: null })}
                <span>Cerrar caso</span>
              </button>
            </div>
            ${tieneInforme ? "" : '<p class="kanban-card-locked-hint">El cierre se habilita al guardar el informe.</p>'}
          </div>
        `;
      } else if (c.etapa === "cerrado") {
        // Un caso cerrado no se reabre: se retoma con una nueva derivación.
        actionsHtml = "";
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
    const codigoEl = document.getElementById("modalCasoCodigo");
    if (codigoEl) {
      codigoEl.setAttribute("aria-label", `Abrir expediente de ${caso.codigo || "este caso"}`);
    }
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
    const scoreEl = document.getElementById("modalCasoVulnerabilidadScore");
    if (scoreEl) {
      scoreEl.textContent = puntaje != null ? `${puntaje} / 100` : "Sin evaluación";
      scoreEl.disabled = puntaje == null;
      scoreEl.setAttribute(
        "aria-label",
        puntaje != null ? "Ver evaluación socioeconómica" : "Sin evaluación socioeconómica",
      );
    }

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
      pendiente: { label: "Pendiente", tono: "danger" },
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
    const tieneEvaluacion = Boolean(caso.evaluacion?.id || caso.evaluacion?.puntajeTotal != null);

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
            ${caso.informeSocial ? `<button type="button" class="btn btn--secondary btn--sm" style="align-self:flex-start; margin-top:4px;" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirInformeSocial()`)}>Ver informe de cierre</button>` : ""}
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
        // Con una solicitud en curso el pie lo ocupa la decisión. La
        // evaluación sigue siendo la evidencia para resolver una
        // canalización, así que se ofrece aquí y no como botón fijo: en
        // Pendiente no existe y en Canalizado/Cerrado ya no se puede abrir.
        const accionEval = caso.etapa === "evaluacion" ? this._accionEvaluacion(caso) : null;
        const botonEval = accionEval
          ? `<button type="button" class="btn btn--secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirEvaluacionDeCaso('${escaparEnManejador(claveCaso(caso))}')`)}>
              ${iconHtml(accionEval.icon, { size: 15 })}
              <span>${escapar(accionEval.label)}</span>
            </button>`
          : "";
        if (puedeResolver) {
          dynamicBox.innerHTML = `
            ${botonEval}
            <button type="button" class="btn btn--primary" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirModalResolverSolicitud('${escaparEnManejador(claveCaso(caso))}')`)}>
              ${iconHtml("estado.ok", { size: 15 })}
              <span>Gestionar Autorización (Coordinación)</span>
            </button>
          `;
        } else {
          // La solicitud la resuelve Coordinación/Administración, no quien la
          // envía. Antes el rol social podía abrir el modal de aprobación.
          dynamicBox.innerHTML = `
            ${botonEval}
            <span style="font-size:12px; color:var(--text-dim); text-align:right; line-height:1.35;">
              En revisión por Coordinación General
            </span>
          `;
        }
      } else if (caso.etapa === "pendiente") {
        const rechazo = caso.ultimaResolucion
          && caso.ultimaResolucion.estado === "rechazada"
          && caso.ultimaResolucion.etapaDestino === "evaluacion"
          ? `<span class="modal-caso-rechazo">Solicitud rechazada: ${escapar(caso.ultimaResolucion.comentarioResolucion || "sin comentario")}</span>`
          : "";
        dynamicBox.innerHTML = `
          ${rechazo}
          <button type="button" class="btn btn--primary" ${attrsDe(`window.PDI?.SocialKanbanView?.solicitarEvaluacion('${escaparEnManejador(claveCaso(caso))}')`)}>
            ${iconHtml("accion.abrir", { size: 15 })}
            <span>Iniciar evaluación</span>
          </button>
        `;
      } else if (caso.etapa === "evaluacion") {
        const accion = this._accionEvaluacion(caso);
        const evalAprobada = Boolean(caso.evaluacion);
        const claseAccion = evalAprobada ? "btn--secondary" : "btn--primary";
        const avisoCanalizacion = caso.ultimaResolucion
          && caso.ultimaResolucion.estado === "rechazada"
          && caso.ultimaResolucion.etapaDestino === "canalizado"
          ? `<span class="modal-caso-rechazo">Canalización rechazada: ${escapar(caso.ultimaResolucion.comentarioResolucion || "sin comentario")}</span>`
          : "";
        dynamicBox.innerHTML = `
          ${avisoCanalizacion}
          ${evalAprobada ? "" : '<span class="modal-caso-nota">La canalización se habilita al aprobar la evaluación.</span>'}
          <button type="button" class="btn ${claseAccion}" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirEvaluacionDeCaso('${escaparEnManejador(claveCaso(caso))}')`)}>
            ${iconHtml(accion.icon, { size: 15 })}
            <span>${escapar(accion.label)}</span>
          </button>
          <button type="button" class="btn btn--secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('pendiente')`)}>
            ${iconHtml("accion.volver", { size: 15 })}
            <span>Regresar a Pendiente</span>
          </button>
          ${evalAprobada
            ? `<button type="button" class="btn btn--primary" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('canalizado')`)}>
                ${iconHtml("comunicacion.enviar", { size: 15 })}
                <span>Canalizar caso</span>
              </button>`
            : `<button type="button" class="btn btn--secondary" disabled title="Primero aprueba la evaluación">
                ${iconHtml("comunicacion.enviar", { size: 15 })}
                <span>Canalizar caso</span>
              </button>`}
        `;
      } else if (caso.etapa === "canalizado") {
        dynamicBox.innerHTML = `
          ${tieneEvaluacion ? `<button type="button" class="btn btn--secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirEvaluacionDeCaso('${escaparEnManejador(claveCaso(caso))}')`)}>
            ${iconHtml("accion.ver", { size: 15 })}
            <span>Ver evaluación</span>
          </button>` : ""}
          <button type="button" class="btn btn--secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.moverCasoFromModal('evaluacion')`)}>
            ${iconHtml("accion.volver", { size: 15 })}
            <span>Regresar a Evaluación</span>
          </button>
          <button type="button" class="btn ${caso.informeSocial ? "btn--secondary" : "btn--primary"}" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirInformeSocial()`)}>
            ${iconHtml("archivo.documento", { size: 15 })}
            <span>${caso.informeSocial ? "Ver informe de cierre" : "Redactar informe de cierre"}</span>
          </button>
        `;
      } else if (caso.etapa === "cerrado") {
        dynamicBox.innerHTML = `
          ${tieneEvaluacion ? `<button type="button" class="btn btn--secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirEvaluacionDeCaso('${escaparEnManejador(claveCaso(caso))}')`)}>
            ${iconHtml("accion.ver", { size: 15 })}
            <span>Ver evaluación</span>
          </button>` : ""}
          ${caso.informeSocial ? `<button type="button" class="btn btn--secondary" ${attrsDe(`window.PDI?.SocialKanbanView?.abrirInformeSocial()`)}>
            ${iconHtml("archivo.documento", { size: 15 })}
            <span>Ver informe de cierre</span>
          </button>` : ""}
          <span class="modal-caso-nota">Un caso cerrado no se reabre: para retomarlo, crea una nueva derivación.</span>
          <button type="button" class="btn btn--primary" ${attrsDe("window.PDI?.SocialKanbanView?.nuevaDerivacionDesdeCaso?.()")}>
            ${iconHtml("accion.actualizar", { size: 15 })}
            <span>Nueva derivación</span>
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
   * Refleja en el botón si la solicitud ya tiene justificación. El botón sigue
   * siendo enfocable y clicable a propósito: si se pulsa vacío, el aviso
   * explica qué falta en lugar de no hacer nada.
   */
  _actualizarBotonSolicitud() {
    const mot = document.getElementById("solicitudMotivoInput");
    const btn = document.getElementById("btnEnviarSolicitudCambio");
    const err = document.getElementById("solicitudMotivoError");
    const valido = Boolean(String(mot?.value || "").trim());
    if (btn) {
      btn.setAttribute("aria-disabled", String(!valido));
      btn.classList.toggle("is-disabled", !valido);
    }
    if (valido) {
      if (err) err.hidden = true;
      mot?.removeAttribute("aria-invalid");
    }
  },

  /**
   * Abre modal para que el operador justifique la solicitud de cambio de fase.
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

    const errorMotivo = document.getElementById("solicitudMotivoError");
    if (errorMotivo) errorMotivo.hidden = true;
    if (mot) {
      mot.removeAttribute("aria-invalid");
      if (!mot._solicitudBound) {
        mot._solicitudBound = true;
        mot.addEventListener("input", () => this._actualizarBotonSolicitud());
      }
    }

    const botonEnviar = document.getElementById("btnEnviarSolicitudCambio");
    if (botonEnviar && !botonEnviar._solicitudBound) {
      botonEnviar._solicitudBound = true;
      // El botón se ve inactivo, pero sigue siendo clicable a propósito: el
      // aviso explica qué falta en vez de dejar al usuario sin respuesta.
      botonEnviar.addEventListener("click", (e) => {
        e.preventDefault();
        this.confirmarSolicitudCambio();
      });
    }
    this._actualizarBotonSolicitud();

    setTxt("solicitudUsuarioNombre", caso.usuario);
    setTxt("solicitudCodigo", caso.codigo);

    const etapaNombres = {
      pendiente: "Pendiente",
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
    // La justificación es obligatoria: el botón se ve inactivo, pero sigue
    // siendo clicable para explicar qué falta.
    if (!mot) {
      const error = document.getElementById("solicitudMotivoError");
      if (error) error.hidden = false;
      inputMotivo?.setAttribute("aria-invalid", "true");
      window.PDI?.ToastView?.show?.(
        "La justificación es obligatoria",
        "Escribe el motivo del cambio antes de enviar la solicitud.",
        "warning",
      );
      inputMotivo?.focus();
      return;
    }
    const error = document.getElementById("solicitudMotivoError");
    if (error) error.hidden = true;
    inputMotivo?.removeAttribute("aria-invalid");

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
      pendiente: "Pendiente",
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

    if (decision === "rechazada" && !com.trim()) {
      const error = document.getElementById("resolverComentarioError");
      const input = document.getElementById("resolverComentarioInput");
      if (error) error.hidden = false;
      input?.setAttribute("aria-invalid", "true");
      input?.focus();
      window.PDI?.ToastView?.show?.(
        "Explica el rechazo",
        "Escribe el motivo antes de rechazar la solicitud.",
        "warning",
      );
      return;
    }

    const error = document.getElementById("resolverComentarioError");
    if (error) error.hidden = true;
    document.getElementById("resolverComentarioInput")?.removeAttribute("aria-invalid");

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

  /** Abre la evaluación desde la tarjeta o el modal del caso. */
  abrirEvaluacionDeCaso(casoId) {
    const caso = (CasoSocialModel.getAll?.() || [])
      .find((c) => String(c._casoId) === String(casoId) || String(c.id) === String(casoId));
    if (!caso) return;
    this._activeCaso = caso;
    // Abrir el instrumento nunca mueve la etapa: el pase lo resuelve
    // Coordinación a partir de una solicitud.
    this.abrirEvaluacionCaso();
  },

  /** Abre el informe de cierre del caso indicado, sin depender del drawer. */
  abrirInformeDeCaso(casoId) {
    const caso = (CasoSocialModel.getAll?.() || [])
      .find((c) => String(c._casoId) === String(casoId) || String(c.id) === String(casoId));
    if (!caso) return;
    this._activeCaso = caso;
    return this.abrirInformeSocial();
  },

  /** Solicita a Coordinación el inicio de la evaluación del caso. */
  solicitarEvaluacion(casoId) {
    window.PDI?.SocialController?.moverCaso?.(casoId, 'evaluacion');
  },

  /** Abre la evaluación socioeconómica del caso activo dentro de Social. */
  abrirEvaluacionCaso() {
    if (!this._activeCaso) return;
    const caso = this._activeCaso;
    // En Evaluación se abre para trabajar el instrumento. En Canalizado o
    // Cerrado solo se permite consultar una evaluación ya aprobada; sin ella,
    // no hay nada que mostrar y el aviso lo explica.
    const tieneEvaluacion = Boolean(caso.evaluacion?.id || caso.evaluacion?.puntajeTotal != null);
    if (caso.etapa !== 'evaluacion' && !tieneEvaluacion) {
      window.PDI?.ToastView?.show?.(
        'Sin evaluación',
        'Este caso aún no tiene una evaluación socioeconómica aprobada.',
        'warning',
      );
      return;
    }
    this.closeModalDetalleCaso();
    // Si la evaluación oficial está aprobada, "Ver evaluación" abre esa
    // versión y no un borrador posterior.
    const evalId = caso.evaluacion?.id || '';
    this.switchSocialTab('evaluacion', true, { caso, ...(evalId ? { eval: evalId } : {}) });
  },

  /** Llena el selector con los casos autorizados para evaluar. */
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
          ].filter(Boolean).join(' · ');
          return `<option value="${escapar(id)}">${escapar(detalle)}</option>`;
        }).join('')
      : '<option value="">No hay casos autorizados para evaluar</option>';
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
    // El instrumento solo se habilita para casos en En Evaluación. Revisar una
    // evaluación enviada es la excepción: Coordinación puede abrir el caso.
    const evaluables = todos.filter((caso) => caso.etapa === 'evaluacion');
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
    const coincide = (c) => claveCaso(c) === buscado || String(c.id) === buscado
      || (refPersona && (() => {
        const id = String(c._personaId || c.codigo || '');
        return id === refPersona || sinPrefijo(id) === sinPrefijo(refPersona);
      })());
    const casoContexto = contexto.caso
      && (contexto.caso.etapa === 'evaluacion' || revisar)
      ? contexto.caso
      : null;
    const caso = casoContexto
      || evaluables.find(coincide)
      || null;

    const select = document.getElementById('evalCasoSelect');
    const status = document.getElementById('evalCaseStatus');

    if (!this._casosCargados && !todos.length) {
      if (select) select.innerHTML = '<option value="">Cargando casos…</option>';
      if (status) status.textContent = 'Cargando casos…';
      return;
    }

    this._poblarSelectEvaluacion(evaluables, caso ? claveCaso(caso) : '');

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
      const noAutorizado = Boolean(buscado || refPersona)
        && todos.some((c) => coincide(c) && c.etapa !== 'evaluacion');
      if (status) {
        status.textContent = noAutorizado
          ? 'Este caso aún no tiene autorización para evaluar. Solicítala desde el tablero.'
          : evaluables.length
            ? 'Selecciona un caso en En Evaluación.'
            : 'No hay casos autorizados para evaluar.';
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
    void this.abrirRevisionEvaluacion(evalId, casoId);
  },

  /** Cierra el detalle y abre una derivación nueva para retomar el caso. */
  nuevaDerivacionDesdeCaso() {
    this.closeModalDetalleCaso();
    window.PDI?.DerivacionView?.abrir?.();
  },

  /** Abre el informe social de cierre del caso activo. */
  async abrirInformeSocial() {
    const caso = this._activeCaso;
    const modal = document.getElementById("modalInformeSocial");
    if (!caso || !modal) return;
    this._casoInforme = caso;
    this._focoInforme = document.activeElement;
    this.closeModalDetalleCaso();

    const inf = caso.informeSocial && typeof caso.informeSocial === "object"
      ? caso.informeSocial
      : {};
    // Un informe guardado conserva la foto de atenciones y evaluación del
    // momento del cierre; un informe nuevo usa lo que hay hoy en el caso.
    this._atencionesInforme = Array.isArray(inf.atenciones)
      ? inf.atenciones
      : (Array.isArray(caso.eventos) ? caso.eventos : []);
    const evalActual = caso.evaluacion
      ? {
          puntaje: caso.evaluacion.puntajeTotal,
          clasificacion: caso.evaluacion.clasificacion || "",
          exoneracion: caso.evaluacion.exoneracionSugerida || "",
        }
      : null;
    this._evaluacionInforme = inf.evaluacion || evalActual;
    this._fichaInforme = window.PDI?.DerivacionView?._normalizarFicha?.(caso) || {};
    const soporte = caso.soporteFamiliar || {};
    this._redApoyoInforme = inf.redApoyo || (
      (soporte.tiene || soporte.nombre || soporte.detalle)
        ? [soporte.nombre || "Familiar", soporte.parentesco ? `(${soporte.parentesco})` : "", soporte.detalle]
            .filter(Boolean).join(" ")
        : "Sin red de apoyo registrada."
    );
    this._economiaInforme = inf.economia || null;
    if (!this._economiaInforme && caso.evaluacion && caso._personaId) {
      try {
        const lista = await fetchEvaluaciones(caso._personaId);
        const aprobada = lista.find((e) => e.estado === "aprobada"
          && (e._evalId === caso.evaluacion.id || String(e.casoId) === String(caso._casoId)));
        if (aprobada) this._economiaInforme = this._resumenEconomia(aprobada.datos);
      } catch {
        /* sin conexión: el informe se abre con lo que haya */
      }
    }
    const set = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt || "";
    };

    set("informeCasoMeta", [caso.ambito, caso.urgencia, caso.fechaDerivacion ? `Derivado ${caso.fechaDerivacion}` : ""].filter(Boolean).join(" · "));
    set("informeCasoNombre", caso.usuario || "Caso social");
    set("informeCasoCodigo", caso.codigo || "");
    set("informeCasoSede", caso.sede || "");
    set("informeMotivo", [caso.situacionEncontrada || caso.detalle || "Sin detalle registrado."]
      .concat(caso.accionesPrevias ? [`Acciones previas: ${caso.accionesPrevias}`] : [])
      .join("\n"));
    const ficha = this._fichaInforme;
    const domicilio = [ficha.direccion, ficha.distrito, ficha.referencia ? `Ref. ${ficha.referencia}` : ""]
      .filter(Boolean).join(" · ");
    const apoderado = [ficha.apoderado, ficha.apoderadoParentesco ? `(${ficha.apoderadoParentesco})` : "", ficha.apoderadoTelefono]
      .filter(Boolean).join(" · ");
    set("informeDomicilio", domicilio || "No registrado.");
    set("informeApoderado", apoderado || "No registrado.");
    set("informeRedApoyo", this._redApoyoInforme);
    set("informeEconomia", this._economiaInforme?.texto
      || (caso.evaluacion ? "No se pudo cargar la evaluación." : "Sin evaluación aprobada."));

    const atenciones = this._atencionesInforme || [];
    const listaAtenciones = document.getElementById("informeAtenciones");
    if (listaAtenciones) {
      listaAtenciones.innerHTML = atenciones.length
        ? atenciones.map((ev) => `<div class="informe-atencion">
            <b>${escapar(ev.tipo || "Atención")}</b>${ev.fecha ? ` · ${escapar(ev.fecha)}` : ""}${ev.responsable ? ` · ${escapar(ev.responsable)}` : ""}
            <div>${escapar(ev.descripcion || "")}</div>
          </div>`).join("")
        : "Sin atenciones registradas.";
    }

    const evalCaso = this._evaluacionInforme;
    set("informeEvaluacion", evalCaso
      ? `${evalCaso.clasificacion || "Sin clasificar"} · ${evalCaso.puntaje ?? "-"}/100 · Exoneración ${evalCaso.exoneracion || "-"}`
      : (caso.evaluacionFlujo
        ? `Evaluación en estado ${caso.evaluacionFlujo.estado}. Todavía no hay puntaje oficial.`
        : "Sin evaluación aprobada."));

    const valores = {
      infSintesis: inf.sintesis || "",
      infAcciones: inf.acciones || "",
      infRecomendaciones: inf.recomendaciones || "",
      infConclusion: inf.conclusion || "",
      infResponsable: inf.responsable || localStorage.getItem("pdi_usuario_nombre") || "Equipo PDI",
      infFecha: inf.fecha || hoyLocal(),
    };
    Object.entries(valores).forEach(([id, valor]) => {
      const el = document.getElementById(id);
      if (el) el.value = valor;
    });
    const casoId = document.getElementById("informeCasoId");
    if (casoId) casoId.value = caso._casoId || "";
    const feedback = document.getElementById("informeFeedback");
    if (feedback) feedback.textContent = "";

    const yaCerrado = caso.etapa === "cerrado";
    const btnCerrar = document.getElementById("btnCerrarCasoInforme");
    const btnEnviar = document.getElementById("btnEnviarInforme");
    if (btnCerrar) btnCerrar.hidden = true;
    if (btnEnviar) {
      btnEnviar.hidden = yaCerrado;
      btnEnviar.textContent = "Solicitar cierre";
    }

    if (!this._infBound) {
      this._infBound = true;
      document.getElementById("btnCerrarInformeSocial")?.addEventListener("click", () => this.cerrarInformeSocial());
      document.getElementById("btnGuardarInforme")?.addEventListener("click", () => this.guardarInforme(false, false));
      document.getElementById("btnCerrarCasoInforme")?.addEventListener("click", () => this.guardarInforme(true, false));
      document.getElementById("btnEnviarInforme")?.addEventListener("click", () => this.guardarInforme(false, true));
      document.getElementById("btnImprimirInforme")?.addEventListener("click", () => this.imprimirInformeSocial());
    }

    modal.classList.add("open");
    modal.removeAttribute("inert");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("pdi-derivacion-open");
    setTimeout(() => document.getElementById("infSintesis")?.focus(), 60);
  },

  cerrarInformeSocial(reabrir = true) {
    const modal = document.getElementById("modalInformeSocial");
    if (!modal) return;
    const caso = this._casoInforme;
    moverFocoFueraDeModal(document, modal, this._focoInforme);
    this._focoInforme = null;
    modal.classList.remove("open");
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("pdi-derivacion-open");
    if (reabrir && caso) this.openDetalleCaso(caso._casoId);
  },

  /** Resumen legible de la economía del hogar a partir de los datos de la evaluación. */
  _resumenEconomia(datos) {
    const economia = datos?.economia || {};
    const ingresos = Object.values(economia.ingresos || {}).reduce((total, item) => total + montoMensual(item), 0);
    const egresos = Object.values(economia.egresos || {}).reduce((total, valor) => total + montoMensual(valor), 0);
    const dependientes = Number(economia.dependientes) || 0;
    const perCapita = dependientes > 0 ? ingresos / dependientes : ingresos;
    const fmt = (n) => `S/ ${Math.round(n).toLocaleString("es-PE")}`;
    return {
      ingresos: Math.round(ingresos),
      egresos: Math.round(egresos),
      dependientes,
      perCapita: Math.round(perCapita),
      texto: `Ingreso mensual estimado: ${fmt(ingresos)} · Egresos: ${fmt(egresos)} · `
        + `Personas dependientes: ${dependientes || "no registradas"} · Ingreso per cápita: ${fmt(perCapita)}`,
    };
  },

  _leerInformeSocial() {
    const valor = (id) => String(document.getElementById(id)?.value || "").trim();
    const sintesis = valor("infSintesis");
    const acciones = valor("infAcciones");
    const conclusion = valor("infConclusion");
    const responsable = valor("infResponsable");
    const fecha = valor("infFecha");
    const feedback = document.getElementById("informeFeedback");
    const fallo = (mensaje, id) => {
      if (feedback) feedback.textContent = mensaje;
      document.getElementById(id)?.focus();
      return null;
    };
    if (sintesis.length < 10) return fallo("La síntesis debe tener al menos 10 caracteres.", "infSintesis");
    if (acciones.length < 10) return fallo("Describe las acciones y resultados (mínimo 10 caracteres).", "infAcciones");
    if (conclusion.length < 10) return fallo("Escribe la conclusión del cierre (mínimo 10 caracteres).", "infConclusion");
    if (!responsable) return fallo("Indica el responsable del informe.", "infResponsable");
    if (!fecha) return fallo("Indica la fecha del informe.", "infFecha");

    const caso = this._casoInforme;
    const ficha = this._fichaInforme || {};
    const domicilio = [ficha.direccion, ficha.distrito, ficha.referencia ? `Ref. ${ficha.referencia}` : ""]
      .filter(Boolean).join(" · ");
    const apoderado = [ficha.apoderado, ficha.apoderadoParentesco ? `(${ficha.apoderadoParentesco})` : "", ficha.apoderadoTelefono]
      .filter(Boolean).join(" · ");
    return {
      v: 1,
      sintesis,
      acciones,
      recomendaciones: valor("infRecomendaciones"),
      conclusion,
      responsable,
      fecha,
      folio: caso?.folio || "",
      codigo: caso?.codigo || "",
      usuario: caso?.usuario || "",
      sede: caso?.sede || "",
      domicilio,
      apoderado,
      redApoyo: this._redApoyoInforme || "",
      economia: this._economiaInforme || null,
      atenciones: (this._atencionesInforme || []).map((ev) => ({
        tipo: ev.tipo || "Atención",
        fecha: ev.fecha || "",
        responsable: ev.responsable || "",
        descripcion: ev.descripcion || "",
      })),
      evaluacion: this._evaluacionInforme || null,
    };
  },

  async guardarInforme(cerrar = false, enviar = false) {
    const caso = this._casoInforme;
    const datos = this._leerInformeSocial();
    if (!caso || !datos) return;
    const feedback = document.getElementById("informeFeedback");
    if (feedback) feedback.textContent = "Guardando…";
    const solicitarCierre = Boolean((cerrar || enviar) && caso.etapa !== "cerrado");

    const res = await guardarInformeSocialDB(caso._casoId, datos, {
      cerrar: false,
      autor: datos.responsable,
    });
    if (!res?.ok) {
      if (feedback) feedback.textContent = res?.error || "No se pudo guardar el informe.";
      return;
    }

    let solicitudOk = false;
    if (solicitarCierre) {
      const solicitado = await window.PDI?.SocialController?.solicitarCambio?.(
        caso._casoId,
        "cerrado",
        "Informe social de cierre",
        { diferirToast: true },
      );
      solicitudOk = solicitado?.solicitudCambio?.estado === "pendiente";
    }

    this.cerrarInformeSocial(false);
    document.dispatchEvent(new CustomEvent("pdi:datos-actualizados"));
    window.PDI?.ToastView?.show?.(
      solicitudOk ? "Solicitud de cierre enviada" : "Informe guardado",
      solicitudOk
        ? "Coordinación revisará el cierre del caso."
        : "El informe quedó guardado en el caso.",
      "success",
    );
  },

  imprimirInformeSocial() {
    const datos = this._leerInformeSocial();
    if (!datos) return;
    const html = this._htmlInformeSocial(datos, this._casoInforme);
    const ventana = window.open("", "_blank", "width=900,height=760");
    if (!ventana) {
      window.PDI?.ToastView?.show?.("Ventana bloqueada", "Permite las ventanas emergentes para imprimir el informe.", "warning");
      return;
    }
    ventana.document.open();
    ventana.document.write(html);
    ventana.document.close();
  },

  _htmlInformeSocial(datos, caso) {
    const c = caso || {};
    const atenciones = (datos.atenciones || []).length
      ? datos.atenciones.map((ev) => `<tr>
          <td>${escapar(ev.fecha || "-")}</td>
          <td>${escapar(ev.tipo || "-")}</td>
          <td>${escapar(ev.responsable || "-")}</td>
          <td>${escapar(ev.descripcion || "")}</td>
        </tr>`).join("")
      : '<tr><td colspan="4">Sin atenciones registradas.</td></tr>';
    const evaluacion = datos.evaluacion
      ? `${escapar(datos.evaluacion.clasificacion || "Sin clasificar")} · ${escapar(datos.evaluacion.puntaje ?? "-")}/100 · Exoneración ${escapar(datos.evaluacion.exoneracion || "-")}`
      : "Sin evaluación aprobada.";
    const bloque = (titulo, texto) => `<h2>${titulo}</h2><div class="box">${escapar(texto || "—")}</div>`;

    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Informe social ${escapar(datos.folio || datos.codigo || "")}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: #111; margin: 0; padding: 28px; font-size: 12px; }
  .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 14px; }
  .head h1 { font-size: 18px; margin: 0 0 4px; }
  .head p { margin: 0; color: #555; }
  .meta { text-align: right; font-size: 11px; line-height: 1.5; }
  .meta strong { display: block; font-size: 13px; }
  h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; background: #eee; padding: 5px 8px; margin: 14px 0 8px; }
  table { width: 100%; border-collapse: collapse; }
  td, th { border: 1px solid #bbb; padding: 6px 8px; vertical-align: top; text-align: left; }
  th { width: 24%; background: #f7f7f7; font-weight: 600; }
  .box { border: 1px solid #bbb; padding: 8px; min-height: 38px; white-space: pre-wrap; line-height: 1.45; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 42px; }
  .sign div { border-top: 1px solid #111; padding-top: 6px; text-align: center; font-size: 10px; color: #555; }
  .foot { margin-top: 18px; font-size: 9px; color: #777; text-align: center; }
  @media print { body { padding: 12mm; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="head">
    <div>
      <h1>Informe social de cierre</h1>
      <p>Proyecto Infancia Saludable — Área Social Pastoral</p>
    </div>
    <div class="meta">
      <strong>${escapar(datos.folio || datos.codigo || "")}</strong>
      Fecha del informe: ${escapar(datos.fecha || "")}<br>
      Sede: ${escapar(datos.sede || "")}
    </div>
  </div>

  <h2>Datos del caso</h2>
  <table>
    <tr><th>Usuario</th><td>${escapar(datos.usuario || c.usuario || "")}</td><th>Código</th><td>${escapar(datos.codigo || c.codigo || "")}</td></tr>
    <tr><th>Ámbito</th><td>${escapar(c.ambito || c.tipoProblematica || "")}</td><th>Urgencia</th><td>${escapar(c.urgencia || "")}</td></tr>
    <tr><th>Derivado por</th><td>${escapar(c.quienDeriva?.nombre || "")}</td><th>Fecha de derivación</th><td>${escapar(c.fechaDerivacion || "")}</td></tr>
    <tr><th>Dirección</th><td colspan="3">${escapar(datos.domicilio || "No registrada")}</td></tr>
    <tr><th>Apoderado</th><td colspan="3">${escapar(datos.apoderado || "No registrado")}</td></tr>
  </table>

  ${bloque("Motivo de la derivación", c.situacionEncontrada || c.detalle || "")}

  <h2>Atenciones realizadas</h2>
  <table>
    <thead><tr><th>Fecha</th><th>Tipo</th><th>Responsable</th><th>Descripción</th></tr></thead>
    <tbody>${atenciones}</tbody>
  </table>

  <h2>Evaluación socioeconómica</h2>
  <div class="box">${evaluacion}</div>

  ${bloque("Red de apoyo", datos.redApoyo || "Sin red de apoyo registrada.")}
  ${bloque("Situación económica", datos.economia?.texto || "Sin evaluación aprobada.")}

  ${bloque("Síntesis del caso", datos.sintesis)}
  ${bloque("Acciones y resultados", datos.acciones)}
  ${bloque("Recomendaciones", datos.recomendaciones)}
  ${bloque("Conclusión y cierre", datos.conclusion)}

  <div class="sign">
    <div>${escapar(datos.responsable || "")}<br>Responsable del informe</div>
    <div>Coordinación General<br>Área Social Pastoral</div>
  </div>
  <p class="foot">Documento generado por el Sistema PDI. El informe queda vinculado al caso y a su auditoría.</p>
</body>
</html>`;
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
    const panelEvaluacion = document.getElementById("viewSocialEvaluacion");
    if (panelEvaluacion) panelEvaluacion.classList.toggle("active", tabKey === "evaluacion");

    // Sincronizar botones del sidebar
    const btnSocial = document.querySelector('#sidebarNav .nav-btn[data-page="social"]');
    const btnAutorizaciones = document.querySelector('#sidebarNav .nav-btn[data-subview="autorizaciones"]');
    const btnMisSolicitudes = document.querySelector('#sidebarNav .nav-btn[data-subview="mis-solicitudes"]');

    if (btnSocial) btnSocial.classList.toggle("active", tabKey === "kanban" || tabKey === "btf" || tabKey === "evaluacion");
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
        void this.abrirBtf();
      } else if (tabKey === "evaluacion") {
        void this.abrirEvaluacion(contexto || {});
      } else {
        this.renderKanban();
      }
    };

    // Dirección del empuje: avanzar en el orden de las pestañas empuja hacia la
    // izquierda y retroceder hacia la derecha. La mecánica es única: la misma
    // en escritorio y en móvil, solo cambia el recorrido (--social-dx).
    const ORDEN_TABS = ["kanban", "evaluacion", "autorizaciones", "mis-solicitudes", "btf"];
    const panelActivo = document.querySelector(".social-subview-panel.active");
    const tabActual = panelActivo?.id === "viewSocialAutorizaciones"
      ? "autorizaciones"
      : panelActivo?.id === "viewSocialMisSolicitudes"
        ? "mis-solicitudes"
        : panelActivo?.id === "viewSocialEvaluacion"
          ? "evaluacion"
          : panelActivo?.id === "viewSocialBtf" ? "btf" : "kanban";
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
   * Carga las filas de la bandeja: transiciones y evaluaciones, pendientes y
   * resueltas. Las transiciones salen del modelo; las evaluaciones, de la nube.
   */
  async _cargarAutorizaciones() {
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const solicitudes = model.getTodasLasSolicitudes?.() || [];
    const filas = solicitudes.map((s) => this._authFilaSolicitud(s));

    // Las dos consultas no dependen entre sí: en paralelo cuestan una ida y
    // vuelta en vez de dos.
    const [pendientesRes, resueltasRes] = await Promise.allSettled([
      fetchEvaluacionesPendientes(),
      fetchEvaluacionesResueltas(50),
    ]);
    const evaluacionesPendientes = pendientesRes.status === 'fulfilled'
      ? (pendientesRes.value || [])
      : [];
    let evaluacionesResueltas = [];
    if (resueltasRes.status === 'fulfilled') {
      evaluacionesResueltas = resueltasRes.value || [];
    } else {
      console.warn('[PDI] No se pudieron cargar las evaluaciones resueltas:', resueltasRes.reason?.message || resueltasRes.reason);
    }

    return {
      pendientes: [
        ...filas.filter((f) => f.estado === 'pendiente'),
        ...evaluacionesPendientes.map((ev) => this._authFilaEvaluacion(ev, true)),
      ],
      resueltas: [
        ...filas.filter((f) => f.estado !== 'pendiente'),
        ...evaluacionesResueltas.map((ev) => this._authFilaEvaluacion(ev, false)),
      ],
    };
  },

  _authDias(fecha) {
    const f = String(fecha || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return 0;
    const d = new Date(`${f}T00:00:00`);
    if (Number.isNaN(d.getTime())) return 0;
    return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
  },

  _authCasoDe(casoId) {
    const id = String(casoId || '');
    return (CasoSocialModel.getAll?.() || []).find(
      (c) => String(c._casoId) === id || String(c.id) === id || String(c.codigo) === id,
    ) || null;
  },

  _authFilaSolicitud(solicitud) {
    const tipo = tipoTransicion(solicitud.etapaOrigen, solicitud.etapaDestino);
    const estado = solicitud.estado || 'pendiente';
    const fecha = solicitud.fechaSolicitud || '';
    const fechaResolucion = solicitud.fechaResolucion || '';
    return {
      key: `sol:${solicitud.id}:${estado}`,
      clase: 'sol',
      tipo,
      tipoLabel: TIPOS_AUTORIZACION.find((t) => t.v === tipo)?.l || 'Transición',
      estado,
      usuario: solicitud.usuario || 'Sin nombre',
      codigo: solicitud.codigo || '',
      sede: solicitud.sede || 'Sede General',
      urgencia: solicitud.urgencia || 'Media',
      origen: solicitud.etapaOrigen,
      destino: solicitud.etapaDestino,
      solicitante: solicitud.solicitadoPor || 'Equipo ASP',
      cargo: solicitud.cargoSolicitante || '',
      fecha,
      fechaResolucion,
      fechaOrden: estado === 'pendiente' ? fecha : (fechaResolucion || fecha),
      motivo: solicitud.motivo || '',
      comentario: solicitud.comentarioResolucion || '',
      resueltoPor: solicitud.resueltoPor || '',
      casoId: solicitud.casoId || '',
      solicitudId: solicitud.id || '',
      esInicio: tipo === 'inicio' && estado === 'pendiente',
      dias: this._authDias(fecha),
    };
  },

  _authFilaEvaluacion(evaluacion, pendiente) {
    const caso = this._authCasoDe(evaluacion.casoId);
    const fecha = evaluacion.enviadoEl || evaluacion.fecha || '';
    const fechaResolucion = evaluacion.aprobadoEl || '';
    return {
      key: `eval:${evaluacion._evalId}`,
      clase: 'eval',
      tipo: 'evaluacion',
      tipoLabel: 'Evaluación',
      estado: pendiente ? 'pendiente' : (evaluacion.estado || 'aprobada'),
      estadoEval: evaluacion.estado,
      usuario: evaluacion.usuario || caso?.usuario || 'Sin nombre',
      codigo: evaluacion.codigo || caso?.codigo || '',
      sede: caso?.sede || 'Sede General',
      urgencia: caso?.urgencia || 'Media',
      origen: 'evaluacion',
      destino: 'resolucion',
      solicitante: evaluacion.evaluador || 'Equipo PDI',
      cargo: '',
      fecha,
      fechaResolucion,
      fechaOrden: pendiente ? fecha : (fechaResolucion || fecha),
      motivo: evaluacion.clasificacion || '',
      comentario: evaluacion.comentario || '',
      resueltoPor: evaluacion.aprobadoPor || '',
      casoId: evaluacion.casoId || caso?._casoId || '',
      evalId: evaluacion._evalId,
      evaluacion,
      puntaje: evaluacion.puntajeTotal,
      esInicio: false,
      dias: this._authDias(fecha),
    };
  },

  _authEstadoChip(fila) {
    const esEvalPendiente = fila.tipo === 'evaluacion' && fila.estado === 'pendiente';
    const mapa = {
      pendiente: { l: esEvalPendiente ? 'Por revisar' : 'Pendiente', t: 'pendiente' },
      aprobada: { l: 'Aprobada', t: 'aprobada' },
      rechazada: { l: 'Rechazada', t: 'rechazada' },
    };
    const item = mapa[fila.estado] || mapa.pendiente;
    return `<span class="auth-estado auth-estado--${item.t}">${item.l}</span>`;
  },

  _authTipoCorto(tipo) {
    const mapa = {
      inicio: 'Inicio',
      canalizacion: 'Canalización',
      cierre: 'Cierre',
      retroceso: 'Retroceso',
      evaluacion: 'Evaluación',
    };
    return mapa[tipo] || tipo;
  },

  _authMovimiento(fila) {
    if (fila.tipo === 'evaluacion') {
      return `<span class="auth-mov">Evaluación${fila.puntaje != null ? ` · ${escapar(fila.puntaje)}/100` : ''}</span>`;
    }
    const cortas = { pendiente: 'Pendiente', evaluacion: 'En Evaluación', canalizado: 'Canalizado', cerrado: 'Cerrado' };
    const origen = cortas[fila.origen] || fila.origen;
    const destino = cortas[fila.destino] || fila.destino;
    const titulo = `${ETAPA_NOMBRES_OFICIALES[fila.origen] || fila.origen} → ${ETAPA_NOMBRES_OFICIALES[fila.destino] || fila.destino}`;
    return `<span class="auth-fase" title="${escapar(titulo)}">${escapar(origen)}</span><span class="auth-arrow" aria-hidden="true">→</span><span class="auth-fase">${escapar(destino)}</span>`;
  },

  _authAcciones(fila) {
    const ver = `<button type="button" class="auth-link" data-auth-ver="${escapar(fila.casoId)}">Ver caso</button>`;
    if (fila.tipo === 'evaluacion') {
      const label = fila.estado === 'pendiente' ? 'Revisar' : 'Ver evaluación';
      const revisar = `<button type="button" class="auth-link auth-link--primary" data-auth-revisar="${escapar(fila.evalId)}" data-auth-caso="${escapar(fila.casoId)}">${label}</button>`;
      return fila.estado === 'pendiente' ? `${revisar}${ver}` : revisar;
    }
    if (fila.estado === 'pendiente') {
      return `<button type="button" class="auth-link auth-link--primary" data-auth-resolver="${escapar(fila.casoId)}">Resolver</button>${ver}`;
    }
    return ver;
  },

  _authFilaHtml(fila) {
    const check = fila.esInicio
      ? `<input type="checkbox" class="auth-check" data-auth-check="${escapar(fila.key)}" ${this._authSeleccion?.has(fila.key) ? 'checked' : ''} aria-label="Seleccionar inicio de ${escapar(fila.usuario)}">`
      : '';
    const solicitante = `${escapar(fila.solicitante)}${fila.cargo ? `<small>${escapar(fila.cargo)}</small>` : ''}`;
    const fechaBase = fila.estado === 'pendiente' ? fila.fecha : (fila.fechaResolucion || fila.fecha);
    const fecha = `${escapar(String(fechaBase || '').slice(0, 10) || '—')}${fila.estado === 'pendiente' && fila.dias ? `<small>${fila.dias} días</small>` : ''}`;
    return `<tr class="auth-row auth-row--${fila.clase}" data-auth-key="${escapar(fila.key)}">
      <td class="auth-cell-check">${check}</td>
      <td><div class="auth-user"><strong>${escapar(fila.usuario)}</strong><span>${escapar(fila.codigo || 'Sin código')} · ${escapar(fila.sede)}</span></div></td>
      <td><span class="auth-tipo auth-tipo--${fila.tipo}" title="${escapar(fila.tipoLabel)}">${escapar(this._authTipoCorto(fila.tipo))}</span></td>
      <td>${this._authMovimiento(fila)}</td>
      <td class="auth-solicitante">${solicitante}</td>
      <td class="auth-fecha">${fecha}</td>
      <td>${this._authEstadoChip(fila)}</td>
      <td class="auth-actions">${this._authAcciones(fila)}</td>
    </tr>`;
  },

  _authCardHtml(fila) {
    const check = fila.esInicio
      ? `<label class="auth-mobile-check"><input type="checkbox" class="auth-check" data-auth-check="${escapar(fila.key)}" ${this._authSeleccion?.has(fila.key) ? 'checked' : ''}> <span>Seleccionar</span></label>`
      : '';
    const fechaBase = fila.estado === 'pendiente' ? fila.fecha : (fila.fechaResolucion || fila.fecha);
    return `<article class="auth-mobile-card auth-mobile-card--${fila.clase}">
      <header>
        <div class="auth-user"><strong>${escapar(fila.usuario)}</strong><span>${escapar(fila.codigo || 'Sin código')} · ${escapar(fila.sede)}</span></div>
        ${this._authEstadoChip(fila)}
      </header>
      <div class="auth-mobile-meta">
        <span class="auth-tipo auth-tipo--${fila.tipo}">${escapar(this._authTipoCorto(fila.tipo))}</span>
        ${this._authMovimiento(fila)}
      </div>
      <div class="auth-mobile-datos">
        <span>${escapar(fila.solicitante)}${fila.cargo ? ` · ${escapar(fila.cargo)}` : ''}</span>
        <span>${escapar(String(fechaBase || '').slice(0, 10) || '—')}${fila.estado === 'pendiente' && fila.dias ? ` · ${fila.dias} días` : ''}</span>
      </div>
      <div class="auth-mobile-actions">${check}${this._authAcciones(fila)}</div>
    </article>`;
  },

  /** Edad legible de una solicitud, para priorizar sin abrirla. */
  _authHace(fecha) {
    const f = String(fecha || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return '';
    const d = new Date(`${f}T00:00:00`);
    if (Number.isNaN(d.getTime())) return '';
    const min = Math.floor((Date.now() - d.getTime()) / 60000);
    if (min < 1) return 'ahora';
    if (min < 60) return `hace ${min} min`;
    const h = Math.floor(min / 60);
    if (h < 24) return `hace ${h} h`;
    const dias = Math.floor(h / 24);
    return dias === 1 ? 'hace 1 día' : `hace ${dias} días`;
  },

  _authEstadoHtml(fila, esSeguimiento) {
    if (!esSeguimiento && fila.estado === 'pendiente') {
      const urgencia = fila.urgencia || 'Media';
      const urgClase = urgencia === 'Alta' ? 'alta' : (urgencia === 'Baja' ? 'baja' : 'media');
      return `<span class="auth-q-urg auth-q-urg--${urgClase}"><i></i>${escapar(urgencia)}</span>`;
    }
    const textos = {
      pendiente: esSeguimiento ? 'En revisión' : 'Pendiente',
      aprobada: 'Aprobada',
      rechazada: 'Rechazada',
    };
    const tonos = { pendiente: 'warn', aprobada: 'ok', rechazada: 'danger' };
    return marcaEstado(textos[fila.estado] || 'Pendiente', tonos[fila.estado] || 'warn');
  },

  /**
   * Tarjeta de la cola única. El mismo componente sirve para Autorizaciones
   * (`revision`) y Mis solicitudes (`seguimiento`): cambia el pie, no la forma.
   */
  _authQueueCardHtml(fila, { resuelta = false, modo = 'revision' } = {}) {
    const esSeguimiento = modo === 'seguimiento';
    const check = !esSeguimiento && !resuelta && fila.esInicio
      ? `<input type="checkbox" class="auth-check" data-auth-check="${escapar(fila.key)}" ${this._authSeleccion?.has(fila.key) ? 'checked' : ''} aria-label="Seleccionar inicio de ${escapar(fila.usuario)}">`
      : '';
    const fechaBase = fila.estado === 'pendiente' ? fila.fecha : (fila.fechaResolucion || fila.fecha);
    const fechaTxt = String(fechaBase || '').slice(0, 10) || '—';
    const edadTxt = this._authHace(fechaBase);
    const motivoRaw = String(fila.motivo || '').trim();
    const motivoHtml = motivoRaw
      ? `<span class="auth-q-label">${esSeguimiento ? 'Tu motivo' : 'Motivo del solicitante'}</span>
         <p class="auth-q-motivo">${escapar(motivoRaw)}</p>`
      : '';
    const expandida = this._solicitudExpandidaKey === fila.key;
    const estadoHtml = this._authEstadoHtml(fila, esSeguimiento);

    const verBtn = fila.casoId
      ? `<button type="button" class="btn btn--ghost btn--sm" data-auth-ver="${escapar(fila.casoId)}">Ver ${esSeguimiento ? 'ficha' : 'caso'}</button>`
      : '';

    let accionPrincipal = '';
    if (esSeguimiento) {
      accionPrincipal = `<button type="button" class="btn btn--ghost btn--sm" data-auth-toggle="${escapar(fila.key)}">${expandida ? 'Ocultar' : 'Ver detalle'}</button>`;
    } else if (fila.tipo === 'evaluacion' && fila.evalId) {
      const label = fila.estado === 'pendiente' ? 'Revisar' : 'Ver evaluación';
      const clase = fila.estado === 'pendiente' ? 'btn--primary' : 'btn--secondary';
      accionPrincipal = `<button type="button" class="btn ${clase} btn--sm" data-auth-revisar="${escapar(fila.evalId)}" data-auth-caso="${escapar(fila.casoId)}">${label}</button>`;
    } else if (fila.estado === 'pendiente') {
      accionPrincipal = `<button type="button" class="btn btn--primary btn--sm" data-auth-toggle="${escapar(fila.key)}">${expandida ? 'Ocultar' : 'Resolver'}</button>`;
    }

    let resolucionHtml = '';
    if (!esSeguimiento && resuelta) {
      const comentario = String(fila.comentario || '').trim();
      resolucionHtml = `<div class="auth-q-resolution">
        <span class="auth-q-label">Resolución</span>
        <p>${comentario ? `&ldquo;${escapar(comentario)}&rdquo;` : 'Sin observaciones adicionales.'}</p>
        <div class="auth-q-resolution-meta">
          <span>Respondido por ${escapar(fila.resueltoPor || 'Coordinación')}</span>
          <span>${escapar(fechaTxt)}</span>
        </div>
      </div>`;
    } else if (esSeguimiento && expandida) {
      if (resuelta) {
        const comentario = String(fila.comentario || '').trim();
        resolucionHtml = `<div class="auth-q-resolution">
          <span class="auth-q-label">Resolución</span>
          <p>${comentario ? `&ldquo;${escapar(comentario)}&rdquo;` : 'Sin observaciones adicionales.'}</p>
          <div class="auth-q-resolution-meta">
            <span>Respondido por ${escapar(fila.resueltoPor || 'Coordinación')}</span>
            <span>${escapar(fechaTxt)}</span>
          </div>
        </div>`;
      } else {
        resolucionHtml = `<div class="auth-q-resolution">
          <span class="auth-q-label">Estado</span>
          <p>En revisión por Coordinación. El caso permanece en su fase actual hasta la decisión.</p>
        </div>`;
      }
    }

    let decisionHtml = '';
    if (!esSeguimiento && !resuelta && fila.estado === 'pendiente' && fila.tipo !== 'evaluacion' && expandida) {
      const draft = escapar(this._authDraft?.[fila.key] || '');
      decisionHtml = `<div class="auth-q-decision">
        <label for="authDecision-${escapar(fila.key)}">Comentario de la decisión <span>Obligatorio si rechazas</span></label>
        <textarea id="authDecision-${escapar(fila.key)}" data-auth-decision-comment="${escapar(fila.key)}" placeholder="Explica el motivo si rechazas; es opcional si apruebas.">${draft}</textarea>
        <p class="auth-q-decision-error" data-auth-decision-error="${escapar(fila.key)}" hidden>Escribe el motivo antes de rechazar.</p>
        <div class="auth-q-decision-actions">
          <button type="button" class="btn btn--danger btn--sm" data-auth-inline="rechazada" data-auth-key="${escapar(fila.key)}" data-auth-caso="${escapar(fila.casoId)}">Rechazar</button>
          <button type="button" class="btn btn--primary btn--sm" data-auth-inline="aprobada" data-auth-key="${escapar(fila.key)}" data-auth-caso="${escapar(fila.casoId)}">Aprobar y cambiar fase</button>
        </div>
        <p class="auth-q-decision-note">Al decidir, la solicitud pasa a Resueltas y la siguiente queda a la vista.</p>
      </div>`;
    }

    return `<article class="auth-q-card${expandida ? ' is-expanded' : ''}${resuelta ? ' is-resolved' : ''}" data-auth-key="${escapar(fila.key)}">
      <div class="auth-q-top">
        <div class="auth-q-title">
          ${check}
          <button type="button" class="auth-q-name" data-auth-ver="${escapar(fila.casoId)}">${escapar(fila.usuario)}</button>
        </div>
        <div class="auth-q-top-right">${estadoHtml}</div>
      </div>
      <div class="auth-q-meta">
        <span class="auth-q-code">${escapar(fila.codigo || 'Sin código')}</span>
        <span class="auth-q-sede">${iconHtml('lugar.ubicacion', { size: 11 })}${escapar(fila.sede || 'Sede')}</span>
        <span class="auth-tipo auth-tipo--${fila.tipo}" title="${escapar(fila.tipoLabel)}">${escapar(this._authTipoCorto(fila.tipo))}</span>
      </div>
      <div class="auth-q-flow">${this._authMovimiento(fila)}</div>
      ${motivoHtml}
      ${resolucionHtml}
      ${decisionHtml}
      <div class="auth-q-footer">
        <span class="auth-q-by" title="${escapar(esSeguimiento ? 'Enviada' : fila.solicitante)}">${esSeguimiento
          ? `Enviada ${escapar(fechaTxt)}${edadTxt ? ` · ${edadTxt}` : ''}`
          : `${escapar(fila.solicitante)} · ${escapar(fechaTxt)}${edadTxt ? ` · ${edadTxt}` : ''}`}</span>
        <div class="auth-q-actions">${verBtn}${accionPrincipal}</div>
      </div>
    </article>`;
  },

  _authFiltrosActivosCount() {
    const f = this._authFiltros || FILTROS_AUTORIZACIONES;
    const resueltas = this._authVista === 'resueltas';
    let n = 0;
    if (f.tipo && f.tipo !== 'all') n++;
    if (f.sede && f.sede !== 'all') n++;
    if (f.urgencia && f.urgencia !== 'all') n++;
    if (!resueltas && f.antiguedad && f.antiguedad !== 'all') n++;
    return n;
  },

  _authShellHtml() {
    const f = this._authFiltros;
    const resueltas = this._authVista === 'resueltas';
    const sedes = sedesAutorizaciones([...this._authPendientes, ...this._authResueltas]);
    const opciones = (lista, valor) => lista.map((o) => {
      const v = typeof o === 'string' ? o : o.v;
      const l = typeof o === 'string' ? o : o.l;
      return `<option value="${escapar(v)}"${String(valor) === String(v) ? ' selected' : ''}>${escapar(l)}</option>`;
    }).join('');
    const ordenOpciones = [
      { v: 'antiguo', l: 'Más antiguas' },
      { v: 'reciente', l: 'Más recientes' },
      { v: 'urgencia', l: 'Urgencia (Alta primero)' },
      { v: 'nombre', l: 'Nombre (A-Z)' },
    ];
    const ordenActual = ordenOpciones.find((o) => o.v === f.orden) || ordenOpciones[0];
    const countFiltros = this._authFiltrosActivosCount();

    return `<div class="auth-toolbar-wrap">
      <div class="auth-segment" role="tablist" aria-label="Estado de las autorizaciones">
        <button type="button" class="auth-seg-btn${resueltas ? '' : ' active'}" data-auth-vista="pendientes" role="tab" aria-selected="${!resueltas}">
          Pendientes <span>${this._authPendientes.length}</span>
        </button>
        <button type="button" class="auth-seg-btn${resueltas ? ' active' : ''}" data-auth-vista="resueltas" role="tab" aria-selected="${resueltas}">
          Resueltas <span>${this._authResueltas.length}</span>
        </button>
      </div>

      <div class="card auth-controls-card">
        <div class="audit-toolbar table-toolbar" style="margin-bottom: 0;">
          <div class="audit-search-wrap">
            ${iconHtml('accion.buscar', { size: 15, className: 'audit-search-icon' })}
            <input type="search" class="audit-search-input" id="authBuscar"
              placeholder="Buscar por caso, usuario, código o sede..."
              value="${escapar(f.q)}" autocomplete="off" aria-label="Buscar autorización">
          </div>

          <div class="padron-sort-wrap table-sort-wrap">
            <div class="custom-dropdown padron-sort-dropdown" id="dropdownAuthSort">
              <button type="button" class="btn-action padron-sort-btn" id="btnAuthSort"
                aria-haspopup="listbox" aria-expanded="false" aria-controls="menuAuthSort">
                <span class="padron-sort-prefix">Ordenar:</span>
                <span class="padron-sort-value" id="AuthSortValue">${escapar(ordenActual.l)}</span>
                ${iconHtml('nav.desplegar', { size: 12, className: 'filter-caret' })}
              </button>
              <div class="custom-dropdown-menu padron-sort-menu" id="menuAuthSort" role="listbox" aria-labelledby="btnAuthSort">
                ${ordenOpciones.map((o) => `<button type="button" role="option" data-sort-value="${escapar(o.v)}" aria-selected="${f.orden === o.v ? 'true' : 'false'}">${escapar(o.l)}</button>`).join('')}
              </div>
            </div>
          </div>

          <div class="auth-filter-dropdown" id="authFilterDropdown">
            <button type="button" class="btn-action audit-filter-btn${countFiltros ? ' has-filters' : ''}" id="btnAuthFiltros"
              aria-haspopup="true" aria-expanded="false" aria-controls="menuAuthFiltros">
              ${iconHtml('accion.filtrar', { size: 15 })}
              <span>Filtros</span>
              <span class="filter-badge-count" id="authActiveFiltersCount" ${countFiltros ? '' : 'style="display:none;"'}>${countFiltros}</span>
              ${iconHtml('nav.desplegar', { size: 13 })}
            </button>
            <div class="auth-filter-popover" id="menuAuthFiltros" hidden>
              <div class="audit-filters-header">
                <div class="audit-filters-header-title">
                  ${iconHtml('accion.filtrar', { size: 14 })}
                  <span>Filtros de Autorizaciones</span>
                </div>
                <div class="audit-filters-header-actions">
                  <button type="button" class="btn-text-subtle" id="btnAuthResetFiltros">Restablecer</button>
                </div>
              </div>
              <div class="auth-filter-grid">
                <label class="audit-filter-field">
                  <span class="audit-field-label">Tipo</span>
                  <select id="authTipo" class="form-control">${opciones(TIPOS_AUTORIZACION, f.tipo)}</select>
                </label>
                <label class="audit-filter-field">
                  <span class="audit-field-label">Sede</span>
                  <select id="authSede" class="form-control">${opciones([{ v: 'all', l: 'Todas las sedes' }, ...sedes.map((s) => ({ v: s, l: s }))], f.sede)}</select>
                </label>
                <label class="audit-filter-field">
                  <span class="audit-field-label">Urgencia</span>
                  <select id="authUrgencia" class="form-control">${opciones([{ v: 'all', l: 'Todas' }, { v: 'Alta', l: 'Alta' }, { v: 'Media', l: 'Media' }, { v: 'Baja', l: 'Baja' }], f.urgencia)}</select>
                </label>
                <label class="audit-filter-field">
                  <span class="audit-field-label">Antigüedad</span>
                  <select id="authAntiguedad" class="form-control"${resueltas ? ' disabled title="Solo aplica a pendientes"' : ''}>${opciones([{ v: 'all', l: 'Todas' }, { v: '3', l: 'Más de 3 días' }, { v: '7', l: 'Más de 7 días' }], f.antiguedad)}</select>
                </label>
              </div>
            </div>
          </div>
        </div>

        <div class="padron-active-chips-bar" id="authActiveChipsBar">
          <span class="padron-active-chips-label">Filtros aplicados:</span>
          <div id="authActiveChipsList" style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;"></div>
          <button type="button" class="btn-text-subtle" id="btnAuthLimpiarChips" style="font-size:11.5px; cursor:pointer;">Limpiar filtros</button>
        </div>
      </div>
    </div>
    <div id="authBody"></div>`;
  },

  _leerAuthFiltros() {
    for (const [id, clave] of [
      ['authBuscar', 'q'],
      ['authTipo', 'tipo'],
      ['authSede', 'sede'],
      ['authUrgencia', 'urgencia'],
      ['authAntiguedad', 'antiguedad'],
    ]) {
      const el = document.getElementById(id);
      if (el) this._authFiltros[clave] = el.value;
    }
  },

  _bindAuthBandeja(root) {
    let hideTimer = 0;
    const togglePopover = (abrir) => {
      const btn = document.getElementById('btnAuthFiltros');
      const menu = document.getElementById('menuAuthFiltros');
      if (!btn || !menu) return;
      const abierto = !menu.hidden && menu.classList.contains('is-open');
      const estado = typeof abrir === 'boolean' ? abrir : !abierto;
      if (estado) {
        clearTimeout(hideTimer);
        document.getElementById('dropdownAuthSort')?.classList.remove('open');
        document.getElementById('btnAuthSort')?.setAttribute('aria-expanded', 'false');
        document.getElementById('authFilterDropdown')?.classList.add('open');
        menu.hidden = false;
        menu.classList.add('is-open');
        btn.setAttribute('aria-expanded', 'true');
      } else {
        document.getElementById('authFilterDropdown')?.classList.remove('open');
        menu.classList.remove('is-open');
        // Se oculta al terminar el pliegue: si `hidden` entra de golpe, la
        // transición de salida no llega a verse.
        clearTimeout(hideTimer);
        hideTimer = window.setTimeout(() => {
          if (!menu.classList.contains('is-open')) menu.hidden = true;
        }, 170);
        btn.setAttribute('aria-expanded', 'false');
      }
    };

    this._authSortMenu = initSortMenu({
      id: 'AuthSort',
      onSelect: (valor) => {
        this._authFiltros.orden = valor;
        this._authSortMenu?.sync(valor);
        this._renderAuthBody();
      },
    }) || this._authSortMenu;
    this._authSortMenu?.sync(this._authFiltros.orden);

    const resetFiltros = () => {
      this._authFiltros = {
        ...FILTROS_AUTORIZACIONES,
        orden: this._authVista === 'resueltas' ? 'reciente' : 'antiguo',
      };
      for (const [id, clave] of [
        ['authBuscar', 'q'],
        ['authTipo', 'tipo'],
        ['authSede', 'sede'],
        ['authUrgencia', 'urgencia'],
        ['authAntiguedad', 'antiguedad'],
      ]) {
        const el = document.getElementById(id);
        if (el) el.value = this._authFiltros[clave];
      }
      this._authSortMenu?.sync(this._authFiltros.orden);
      this._renderAuthBody();
    };

    if (root.dataset.authActionsBound !== '1') {
      root.dataset.authActionsBound = '1';

    document.addEventListener('click', (e) => {
      const wrap = document.getElementById('authFilterDropdown');
      const menu = document.getElementById('menuAuthFiltros');
      if (wrap && menu && !menu.hidden && !wrap.contains(e.target)) {
        togglePopover(false);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const menu = document.getElementById('menuAuthFiltros');
      if (menu && !menu.hidden) {
        togglePopover(false);
        document.getElementById('btnAuthFiltros')?.focus();
      }
    });

    root.addEventListener('click', async (e) => {
      if (e.target.closest('#btnAuthSort')) {
        togglePopover(false);
        return;
      }
      if (e.target.closest('#btnAuthFiltros')) {
        e.stopPropagation();
        togglePopover();
        return;
      }

      if (e.target.closest('#btnAuthResetFiltros') || e.target.closest('#btnAuthLimpiarChips')) {
        resetFiltros();
        togglePopover(false);
        return;
      }

      const chipClear = e.target.closest('[data-auth-clear-chip]');
      if (chipClear) {
        const clave = chipClear.dataset.authClearChip;
        if (clave === 'q') this._authFiltros.q = '';
        else if (clave in FILTROS_AUTORIZACIONES) this._authFiltros[clave] = FILTROS_AUTORIZACIONES[clave];
        const mapId = { q: 'authBuscar', tipo: 'authTipo', sede: 'authSede', urgencia: 'authUrgencia', antiguedad: 'authAntiguedad' };
        const el = document.getElementById(mapId[clave]);
        if (el) el.value = this._authFiltros[clave];
        this._renderAuthBody();
        return;
      }

      if (e.target.closest('[data-auth-ir-resueltas]')) {
        root.querySelector('[data-auth-vista="resueltas"]')?.click();
        return;
      }

      const segmento = e.target.closest('[data-auth-vista]');
      if (segmento) {
        const vista = segmento.dataset.authVista;
        if (vista !== this._authVista) {
          this._authVista = vista;
          this._solicitudExpandidaKey = null;
          this._authFiltros.orden = vista === 'resueltas' ? 'reciente' : 'antiguo';
          this._authSortMenu?.sync(this._authFiltros.orden);
          root.querySelectorAll('[data-auth-vista]').forEach((btn) => {
            const activo = btn.dataset.authVista === vista;
            btn.classList.toggle('active', activo);
            btn.setAttribute('aria-selected', String(activo));
          });
          const antiguedad = document.getElementById('authAntiguedad');
          if (antiguedad) {
            antiguedad.disabled = vista === 'resueltas';
            antiguedad.title = vista === 'resueltas' ? 'Solo aplica a pendientes' : '';
          }
          this._renderAuthBody();
        }
        return;
      }

      const toggle = e.target.closest('[data-auth-toggle]');
      if (toggle) {
        const key = toggle.dataset.authToggle;
        const abriendo = this._solicitudExpandidaKey !== key;
        this._solicitudExpandidaKey = abriendo ? key : null;
        this._renderAuthBody();
        if (abriendo) {
          const ta = [...root.querySelectorAll('[data-auth-decision-comment]')]
            .find((el) => el.dataset.authDecisionComment === key);
          ta?.focus();
        }
        return;
      }

      const inline = e.target.closest('[data-auth-inline]');
      if (inline) {
        const decision = inline.dataset.authInline;
        const key = inline.dataset.authKey;
        const casoId = inline.dataset.authCaso;
        const ta = [...root.querySelectorAll('[data-auth-decision-comment]')]
          .find((el) => el.dataset.authDecisionComment === key);
        const error = [...root.querySelectorAll('[data-auth-decision-error]')]
          .find((el) => el.dataset.authDecisionError === key);
        const comentario = String(ta?.value ?? this._authDraft?.[key] ?? '').trim();

        if (decision === 'rechazada' && !comentario) {
          if (error) error.hidden = false;
          ta?.setAttribute('aria-invalid', 'true');
          ta?.focus();
          return;
        }

        inline.disabled = true;
        const res = await window.PDI?.SocialController?.resolverSolicitud?.(casoId, decision, comentario, { diferirRender: true });
        if (!res) {
          inline.disabled = false;
          window.PDI?.ToastView?.show?.('No se pudo resolver', 'Inténtalo de nuevo.', 'warning');
          return;
        }
        if (this._authDraft) delete this._authDraft[key];
        this._solicitudExpandidaKey = null;
        await this.renderVistaAutorizaciones();
        void this.actualizarBadgeAutorizaciones();
        return;
      }

      const revisar = e.target.closest('[data-auth-revisar]');
      if (revisar) {
        await this.abrirRevisionEvaluacion(revisar.dataset.authRevisar, revisar.dataset.authCaso);
        return;
      }

      const ver = e.target.closest('[data-auth-ver]');
      if (ver) {
        this.openDetalleCaso(ver.dataset.authVer);
        return;
      }

      if (e.target.closest('[data-auth-bulk-aprobar]')) {
        await this._authAprobarSeleccion();
        return;
      }

      if (e.target.closest('[data-auth-bulk-limpiar]')) {
        this._authSeleccion.clear();
        this._renderAuthBody();
      }
    });

    root.addEventListener('change', (e) => {
      if (e.target.matches('[data-auth-check-all]')) {
        const inicios = (this._authVisibles || []).filter((f) => f.esInicio);
        if (e.target.checked) inicios.forEach((f) => this._authSeleccion.add(f.key));
        else inicios.forEach((f) => this._authSeleccion.delete(f.key));
        this._renderAuthBody();
        return;
      }
      if (e.target.matches('[data-auth-check]')) {
        const key = e.target.dataset.authCheck;
        if (e.target.checked) this._authSeleccion.add(key);
        else this._authSeleccion.delete(key);
        this._renderAuthBody();
      }
    });

    root.addEventListener('input', (e) => {
      const ta = e.target.closest('[data-auth-decision-comment]');
      if (!ta) return;
      const key = ta.dataset.authDecisionComment;
      this._authDraft = this._authDraft || {};
      this._authDraft[key] = ta.value;
      const error = [...root.querySelectorAll('[data-auth-decision-error]')]
        .find((el) => el.dataset.authDecisionError === key);
      if (error) error.hidden = true;
      ta.removeAttribute('aria-invalid');
    });
    }

    for (const id of ['authBuscar', 'authTipo', 'authSede', 'authUrgencia', 'authAntiguedad']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.addEventListener('input', () => {
        this._leerAuthFiltros();
        this._renderAuthBody();
      });
      el.addEventListener('change', () => {
        this._leerAuthFiltros();
        this._renderAuthBody();
      });
    }
  },

  _renderAuthChips() {
    const f = this._authFiltros || FILTROS_AUTORIZACIONES;
    const resueltas = this._authVista === 'resueltas';
    const count = this._authFiltrosActivosCount();

    const badge = document.getElementById('authActiveFiltersCount');
    const btn = document.getElementById('btnAuthFiltros');
    if (badge) {
      badge.textContent = String(count);
      badge.style.display = count > 0 ? 'inline-flex' : 'none';
    }
    if (btn) btn.classList.toggle('has-filters', count > 0);

    const bar = document.getElementById('authActiveChipsBar');
    const list = document.getElementById('authActiveChipsList');
    if (!bar || !list) return;

    const chips = [];
    if (String(f.q || '').trim()) chips.push({ k: 'q', l: `Búsqueda: "${f.q.trim()}"` });
    if (f.tipo !== 'all') {
      const lbl = TIPOS_AUTORIZACION.find((t) => t.v === f.tipo)?.l || f.tipo;
      chips.push({ k: 'tipo', l: `Tipo: ${lbl}` });
    }
    if (f.sede !== 'all') chips.push({ k: 'sede', l: `Sede: ${f.sede}` });
    if (f.urgencia !== 'all') chips.push({ k: 'urgencia', l: `Urgencia: ${f.urgencia}` });
    if (!resueltas && f.antiguedad !== 'all') chips.push({ k: 'antiguedad', l: `Antigüedad: +${f.antiguedad} días` });

    bar.classList.toggle('is-visible', chips.length > 0);
    list.innerHTML = chips.map((c) => `
      <span class="active-filter-chip">
        <span>${escapar(c.l)}</span>
        <button type="button" class="chip-remove" data-auth-clear-chip="${escapar(c.k)}" aria-label="Quitar ${escapar(c.l)}">×</button>
      </span>
    `).join('');
  },

  _renderAuthBody() {
    const body = document.getElementById('authBody');
    if (!body) return;
    const scroller = document.querySelector('.content-viewport');
    const scrollY = scroller?.scrollTop || 0;
    const resueltas = this._authVista === 'resueltas';
    const base = resueltas ? this._authResueltas : this._authPendientes;
    const filas = filtrarAutorizaciones(base, this._authFiltros, { resueltas });
    this._authVisibles = filas;
    this._renderAuthChips();

    const hayFiltros = Boolean(
      String(this._authFiltros.q || '').trim()
      || this._authFiltros.tipo !== 'all'
      || this._authFiltros.sede !== 'all'
      || this._authFiltros.urgencia !== 'all'
      || (!resueltas && this._authFiltros.antiguedad !== 'all'),
    );

    if (!filas.length) {
      body.innerHTML = `<div class="auth-empty">
        ${iconHtml(resueltas ? 'estado.ok' : 'estado.pendiente', { size: 26 })}
        <strong>${hayFiltros
          ? 'Sin coincidencias'
          : resueltas
            ? 'Todavía no hay resoluciones'
            : 'No hay autorizaciones pendientes'}</strong>
        <p>${hayFiltros
          ? 'Prueba con otro texto o limpia los filtros.'
          : resueltas
            ? 'Las decisiones de Coordinación aparecerán aquí.'
            : 'Todo está al día. Las nuevas solicitudes aparecerán aquí.'}</p>
      </div>`;
      if (scroller) scroller.scrollTop = scrollY;
      return;
    }

    const inicios = resueltas ? [] : filas.filter((f) => f.esInicio);
    const seleccionados = inicios.filter((f) => this._authSeleccion.has(f.key)).length;
    const totalSeleccion = resueltas ? 0 : this._authSeleccion.size;

    const bulk = (!resueltas && inicios.length)
      ? `<div class="auth-bulk" role="region" aria-label="Aprobación masiva">
          <span><strong>${totalSeleccion}</strong> ${totalSeleccion === 1 ? 'inicio seleccionado' : 'inicios seleccionados'}</span>
          <div class="auth-bulk-actions">
            <button type="button" class="btn btn--primary btn--sm" data-auth-bulk-aprobar${totalSeleccion ? '' : ' disabled'}>Aprobar inicios de evaluación</button>
            <button type="button" class="btn btn--secondary btn--sm" data-auth-bulk-limpiar${totalSeleccion ? '' : ' disabled'}>Limpiar</button>
          </div>
        </div>`
      : '';

    const head = resueltas ? '' : `<div class="auth-queue-head">
      ${inicios.length
        ? `<label class="auth-queue-selectall"><input type="checkbox" class="auth-check" data-auth-check-all ${seleccionados === inicios.length ? 'checked' : ''} aria-label="Seleccionar todos los inicios de evaluación"> Seleccionar inicios de evaluación</label>`
        : ''}
      <span class="auth-queue-count" style="margin-left:auto;">${filas.length} ${filas.length === 1 ? 'solicitud' : 'solicitudes'}${hayFiltros ? ' con estos filtros' : ''}</span>
    </div>`;

    body.innerHTML = `
      <div class="auth-queue">
        ${head}
        ${bulk}
        <div class="auth-queue-list">
          ${filas.map((f) => this._authQueueCardHtml(f, { resuelta: resueltas })).join('')}
        </div>
      </div>`;

    const checkAll = body.querySelector('[data-auth-check-all]');
    if (checkAll && inicios.length) {
      checkAll.indeterminate = seleccionados > 0 && seleccionados < inicios.length;
    }
    if (scroller) scroller.scrollTop = scrollY;
  },

  async _authAprobarSeleccion() {
    const filas = this._authPendientes.filter((f) => f.esInicio && this._authSeleccion.has(f.key));
    if (!filas.length) return;
    const seguir = await confirmar({
      titulo: 'Aprobar inicios de evaluación',
      mensaje: `Vas a aprobar ${filas.length} ${filas.length === 1 ? 'solicitud' : 'solicitudes'} de inicio. ${filas.length === 1 ? 'La tarjeta pasará' : 'Las tarjetas pasarán'} a En Evaluación.`,
      confirmar: 'Aprobar',
      cancelar: 'Volver',
    });
    if (!seguir) return;
    const ids = filas.map((f) => f.casoId).filter(Boolean);
    const controller = window.PDI?.SocialController;
    await controller?.resolverIniciosMasivo?.(ids);
    this._authSeleccion.clear();
    this.renderVistaAutorizaciones();
    void this.actualizarBadgeAutorizaciones();
  },

  /** Placeholder honesto mientras la capa de datos entrega los casos. */
  _mostrarCargandoAutorizaciones() {
    const root = document.getElementById('authBandeja');
    if (root && !root.querySelector('.auth-queue, .auth-empty, .auth-toolbar-wrap')) {
      root.innerHTML = '<p class="auth-loading">Cargando autorizaciones…</p>';
    }
  },

  /**
   * Renderiza la bandeja de autorizaciones: tabla, filtros y aprobación masiva.
   */
  async renderVistaAutorizaciones() {
    const root = document.getElementById('authBandeja');
    if (!root) return;

    const rol = localStorage.getItem('pdi_active_role') || 'coord';
    if (rol !== 'coord' && rol !== 'admin') {
      // Refrescar una subvista no debe navegar. Este render se llama también
      // al enviar o resolver una solicitud para mantener la bandeja al día;
      // cambiar de pestaña aquí hacía que la página pareciera recargarse y
      // sacaba a la trabajadora social de "Mis solicitudes".
      return;
    }

    // En la carga inicial montar() se ejecuta antes de que la capa entregue
    // los casos; sin la bandera, este render solo duplicaba las consultas de
    // evaluaciones. cargarCasosCompletos() vuelve a llamarlo con los datos.
    if (!this._casosCargados) {
      this._mostrarCargandoAutorizaciones();
      return;
    }

    this._authFiltros = this._authFiltros || { ...FILTROS_AUTORIZACIONES };
    this._authVista = this._authVista || 'pendientes';
    this._authSeleccion = this._authSeleccion || new Set();

    const token = (this._authToken || 0) + 1;
    this._authToken = token;
    if (!root.querySelector('.auth-queue, .auth-empty, .auth-toolbar-wrap')) {
      this._mostrarCargandoAutorizaciones();
    }

    const { pendientes, resueltas } = await this._cargarAutorizaciones();
    if (token !== this._authToken) return;

    this._authPendientes = pendientes;
    this._authResueltas = resueltas;
    this._authSeleccion.clear();
    const total = document.getElementById('authTotalCount');
    if (total) total.textContent = `${pendientes.length} pendientes`;

    root.innerHTML = this._authShellHtml();
    this._bindAuthBandeja(root);
    this._renderAuthBody();
    void this.actualizarBadgeAutorizaciones(pendientes.length);
  },

  /** Actualiza el contador del sidebar con las autorizaciones pendientes. */
  async actualizarBadgeAutorizaciones(total = null) {
    const badge = document.querySelector('[data-autorizaciones-badge]');
    if (!badge) return;
    const rol = localStorage.getItem('pdi_active_role') || 'coord';
    if (rol !== 'coord' && rol !== 'admin') {
      badge.hidden = true;
      return;
    }
    let n = Number(total);
    if (!Number.isFinite(n)) {
      const model = window.PDI?.CasoSocialModel || CasoSocialModel;
      const transiciones = model.getCasosConSolicitudPendiente?.().length || 0;
      let evaluaciones = 0;
      try {
        evaluaciones = (await fetchEvaluacionesPendientes()).length;
      } catch {
        evaluaciones = 0;
      }
      n = transiciones + evaluaciones;
    }
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.hidden = n === 0;
    badge.setAttribute('aria-label', `${n} autorizaciones pendientes`);
  },

  _authPersonaDe(evaluacion, caso) {
    const lista = window.PDI?.BeneficiarioModel?.getAll?.() || [];
    const persona = lista.find((b) => (
      (evaluacion?.personaId && String(b._personaId) === String(evaluacion.personaId))
      || (evaluacion?.codigo && String(b.codigo).toLowerCase() === String(evaluacion.codigo).toLowerCase())
      || (caso?._personaId && String(b._personaId) === String(caso._personaId))
    ));
    if (persona) return persona;
    return {
      nombres: evaluacion?.usuario || caso?.usuario || 'Sin nombre',
      apellidos: '',
      codigo: evaluacion?.codigo || caso?.codigo || '',
      dni: '',
      edad: '',
      sede: caso?.sede || '',
      direccion: caso?.snapshot?.usuario?.direccion || '',
      referencia: caso?.snapshot?.usuario?.referencia || '',
    };
  },

  /** Abre la evaluación en lectura dentro de la bandeja, con la decisión. */
  async abrirRevisionEvaluacion(evalId, casoId) {
    const fila = [...(this._authPendientes || []), ...(this._authResueltas || [])]
      .find((f) => f.tipo === 'evaluacion' && String(f.evalId) === String(evalId));
    const caso = this._authCasoDe(casoId || fila?.casoId);
    let evaluacion = fila?.evaluacion || null;

    if (!evaluacion || !evaluacion.datos || !Object.keys(evaluacion.datos).length) {
      try {
        const personaId = evaluacion?.personaId || caso?._personaId || '';
        const todas = await fetchEvaluaciones(personaId);
        evaluacion = todas.find((e) => String(e._evalId) === String(evalId)) || evaluacion;
      } catch {
        evaluacion = null;
      }
    }
    if (!evaluacion) {
      window.PDI?.ToastView?.show?.('No se pudo cargar', 'Vuelve a actualizar la bandeja e inténtalo de nuevo.', 'warning');
      return;
    }

    const persona = this._authPersonaDe(evaluacion, caso);
    const calculo = calcularEvaluacion(evaluacion.datos || {});
    const temp = {
      datos: evaluacion.datos || {},
      persona,
      caso: caso || { folio: evaluacion.casoId || '', codigo: evaluacion.codigo || '', sede: '' },
      calculo,
      estado: evaluacion.estado,
      evaluaciones: [evaluacion],
      evalId: evaluacion._evalId,
    };
    let html = '';
    try {
      const { EvaluacionView } = await import('./EvaluacionView.js');
      html = EvaluacionView._htmlEvaluacion.call(temp);
    } catch {
      window.PDI?.ToastView?.show?.('No se pudo cargar', 'El instrumento no está disponible.', 'warning');
      return;
    }

    const modal = document.getElementById('modalRevisionEvaluacion');
    if (!modal) return;
    const setTxt = (id, valor) => {
      const el = document.getElementById(id);
      if (el) el.textContent = valor || '—';
    };
    setTxt('revisionEvalUsuario', evaluacion.usuario || caso?.usuario);
    setTxt('revisionEvalCodigo', [evaluacion.codigo, caso?.folio].filter(Boolean).join(' · '));
    setTxt('revisionEvalPuntaje', evaluacion.puntajeTotal != null ? `${evaluacion.puntajeTotal}/100` : 'Sin puntaje');
    const estadoLegible = {
      borrador: 'Borrador',
      enviada: 'En revisión',
      aprobada: 'Aprobada',
      rechazada: 'Rechazada',
    }[evaluacion.estado] || evaluacion.estado;
    setTxt('revisionEvalEstado', estadoLegible);
    setTxt('revisionEvalMeta', [evaluacion.evaluador, evaluacion.enviadoEl || evaluacion.fecha].filter(Boolean).join(' · '));

    const frame = document.getElementById('revisionEvalFrame');
    if (frame) {
      frame.srcdoc = html;
      frame.onload = () => {
        try {
          frame.style.height = `${frame.contentDocument.documentElement.scrollHeight}px`;
        } catch { /* sin acceso al documento */ }
      };
    }

    const comentario = document.getElementById('revisionEvalComentario');
    if (comentario) comentario.value = '';
    const rol = localStorage.getItem('pdi_active_role') || 'social';
    const puede = rol === 'coord' && evaluacion.estado === 'enviada';
    const aprobar = document.getElementById('btnRevisionAprobar');
    const rechazar = document.getElementById('btnRevisionRechazar');
    if (aprobar) aprobar.hidden = !puede;
    if (rechazar) rechazar.hidden = !puede;
    const decisionBox = modal.querySelector('.revision-eval-decision');
    if (decisionBox) decisionBox.hidden = !puede;
    const nota = document.getElementById('revisionEvalNota');
    if (nota) {
      nota.textContent = puede
        ? 'Revisa el instrumento y decide.'
        : evaluacion.estado === 'enviada'
          ? 'Solo Coordinación puede aprobar o rechazar esta evaluación.'
          : 'Esta evaluación ya fue resuelta.';
    }

    this._revision = { evalId: evaluacion._evalId, casoId: evaluacion.casoId || caso?._casoId || '', estado: evaluacion.estado };
    modal.classList.add('open');
    modal.removeAttribute('inert');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => (puede ? comentario : document.getElementById('btnRevisionCerrar'))?.focus?.(), 80);
  },

  cerrarRevisionEvaluacion() {
    const modal = document.getElementById('modalRevisionEvaluacion');
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('inert', '');
    this._revision = null;
  },

  async resolverRevision(decision) {
    const revision = this._revision;
    if (!revision) return;
    const rol = localStorage.getItem('pdi_active_role') || 'social';
    if (rol !== 'coord') {
      window.PDI?.ToastView?.show?.('Solo Coordinación', 'Solo Coordinación puede aprobar o rechazar la evaluación.', 'warning');
      return;
    }
    const comentario = document.getElementById('revisionEvalComentario')?.value || '';
    const nombre = localStorage.getItem('pdi_usuario_nombre') || 'Coordinación';
    const res = await resolverEvaluacion(revision.evalId, decision, comentario, nombre);
    if (!res?.ok) {
      window.PDI?.ToastView?.show?.('No se pudo resolver', res?.error || 'Inténtalo de nuevo.', 'warning');
      return;
    }
    this.cerrarRevisionEvaluacion();
    window.PDI?.ToastView?.show?.(
      decision === 'aprobada' ? 'Evaluación aprobada' : 'Evaluación rechazada',
      decision === 'aprobada' ? 'El caso conserva la evaluación aprobada.' : 'Trabajo Social puede corregirla.',
      'success',
    );
    document.dispatchEvent(new CustomEvent('pdi:datos-actualizados'));
    await this.renderVistaAutorizaciones();
    void this.actualizarBadgeAutorizaciones();
  },


  _misFiltrosActivosCount() {
    const f = this._misFiltros || FILTROS_MIS_SOLICITUDES;
    let n = 0;
    if (String(f.q || "").trim()) n++;
    if (f.tipo !== "all") n++;
    if (f.sede !== "all") n++;
    if (f.urgencia !== "all") n++;
    return n;
  },

  _misFilasVisibles() {
    const filas = this._misFilas || [];
    const porEstado = this._misTab === "todas"
      ? filas
      : filas.filter((f) => f.estado === this._misTab);
    return filtrarAutorizaciones(porEstado, this._misFiltros, { resueltas: true });
  },

  _renderMisChips() {
    const f = this._misFiltros || FILTROS_MIS_SOLICITUDES;
    const count = this._misFiltrosActivosCount();

    const badge = document.getElementById("misActiveFiltersCount");
    const btn = document.getElementById("btnMisFiltros");
    if (badge) {
      badge.textContent = String(count);
      badge.style.display = count > 0 ? "inline-flex" : "none";
    }
    if (btn) btn.classList.toggle("has-filters", count > 0);

    const bar = document.getElementById("misActiveChipsBar");
    const list = document.getElementById("misActiveChipsList");
    if (!bar || !list) return;

    const chips = [];
    if (String(f.q || "").trim()) chips.push({ k: "q", l: `Búsqueda: "${f.q.trim()}"` });
    if (f.tipo !== "all") {
      const lbl = TIPOS_MIS_SOLICITUDES.find((t) => t.v === f.tipo)?.l || f.tipo;
      chips.push({ k: "tipo", l: `Tipo: ${lbl}` });
    }
    if (f.sede !== "all") chips.push({ k: "sede", l: `Sede: ${f.sede}` });
    if (f.urgencia !== "all") chips.push({ k: "urgencia", l: `Urgencia: ${f.urgencia}` });

    bar.classList.toggle("is-visible", chips.length > 0);
    list.innerHTML = chips.map((c) => `
      <span class="active-filter-chip">
        <span>${escapar(c.l)}</span>
        <button type="button" class="chip-remove" data-mis-clear-chip="${escapar(c.k)}" aria-label="Quitar ${escapar(c.l)}">×</button>
      </span>
    `).join("");
  },

  _renderMisBody() {
    const body = document.getElementById("misBody");
    if (!body) return;

    const f = this._misFiltros || FILTROS_MIS_SOLICITUDES;
    const filas = this._misFilas || [];
    const visibles = this._misFilasVisibles();
    const hayFiltros = Boolean(
      String(f.q || "").trim()
      || f.tipo !== "all"
      || f.sede !== "all"
      || f.urgencia !== "all",
    );
    this._renderMisChips();

    if (!visibles.length) {
      const vacio = !filas.length
        ? "Todavía no enviaste solicitudes"
        : hayFiltros
          ? "Sin coincidencias"
          : "No hay solicitudes en este estado";
      body.innerHTML = `<div class="auth-empty">
        ${iconHtml("archivo.documento", { size: 26 })}
        <strong>${vacio}</strong>
        <p>${!filas.length
          ? "Cuando envíes una solicitud de fase, aparecerá aquí con su estado y la resolución de Coordinación."
          : hayFiltros
            ? "Prueba con otro texto, cambia de pestaña o limpia los filtros."
            : "Cambia de pestaña para ver las solicitudes en otro estado."}</p>
      </div>`;
      return;
    }

    body.innerHTML = `<div class="auth-queue">
      <div class="auth-queue-head">
        <span class="auth-queue-count">${visibles.length} ${visibles.length === 1 ? "solicitud" : "solicitudes"}${hayFiltros ? " con estos filtros" : ""}</span>
      </div>
      <div class="auth-queue-list">
        ${visibles.map((fila) => this._authQueueCardHtml(fila, {
          resuelta: fila.estado !== "pendiente",
          modo: "seguimiento",
        })).join("")}
      </div>
    </div>`;
  },

  /**
   * Renderiza la subvista completa del Historial y Estado de Solicitudes (visible exclusivamente para rol social).
   */
  renderVistaMisSolicitudes() {
    const container = document.getElementById("containerListaMisSolicitudes");
    if (!container) return;

    const rol = localStorage.getItem("pdi_active_role") || "coord";
    if (rol !== "social") {
      // Igual que en Autorizaciones: este render es un refresco, no una
      // navegación. Antes forzaba un cambio de pestaña con View Transition,
      // que al enviar una solicitud se veía como una recarga de la página.
      return;
    }

    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const todas = model.getTodasLasSolicitudes ? model.getTodasLasSolicitudes() : [];
    // "Mis solicitudes" es del usuario social que las envía, no la bandeja
    // completa de Coordinación. El filtro es por id de cuenta: el nombre
    // visible puede repetirse entre dos personas.
    const cuentaId = String(localStorage.getItem("pdi_usuario_id") || "").trim();
    if (!cuentaId) {
      container.innerHTML = `<div class="auth-empty">
        ${iconHtml("estado.pendiente", { size: 26 })}
        <strong>No se pudo identificar tu cuenta</strong>
        <p>Vuelve a iniciar sesión para ver las solicitudes que enviaste.</p>
      </div>`;
      return;
    }
    const solicitudes = solicitudesDeCuenta(todas, cuentaId);

    const filas = solicitudes.map((s) => this._authFilaSolicitud(s));
    this._misFilas = filas;
    this._misTab = this._misTab || "todas";
    this._misFiltros = this._misFiltros || { ...FILTROS_MIS_SOLICITUDES };
    const f = this._misFiltros;

    const cuenta = {
      todas: filas.length,
      pendiente: filas.filter((fila) => fila.estado === "pendiente").length,
      aprobada: filas.filter((fila) => fila.estado === "aprobada").length,
      rechazada: filas.filter((fila) => fila.estado === "rechazada").length,
    };

    const tabs = [
      ["todas", "Todas"],
      ["pendiente", "Pendientes"],
      ["aprobada", "Aprobadas"],
      ["rechazada", "Rechazadas"],
    ];
    const sedes = sedesAutorizaciones(filas);
    const opciones = (lista, valor) => lista.map((o) => {
      const v = typeof o === "string" ? o : o.v;
      const l = typeof o === "string" ? o : o.l;
      return `<option value="${escapar(v)}"${String(valor) === String(v) ? " selected" : ""}>${escapar(l)}</option>`;
    }).join("");
    const ordenOpciones = [
      { v: "reciente", l: "Más recientes" },
      { v: "antiguo", l: "Más antiguas" },
      { v: "urgencia", l: "Urgencia (Alta primero)" },
      { v: "nombre", l: "Nombre (A-Z)" },
    ];
    const ordenActual = ordenOpciones.find((o) => o.v === f.orden) || ordenOpciones[0];
    const countFiltros = this._misFiltrosActivosCount();

    container.innerHTML = `<div class="auth-toolbar-wrap">
      <div class="auth-segment" role="tablist" aria-label="Estado de mis solicitudes">
        ${tabs.map(([v, l]) => `<button type="button" class="auth-seg-btn${this._misTab === v ? " active" : ""}" data-mis-tab="${v}" role="tab" aria-selected="${this._misTab === v}">${l} <span>${cuenta[v]}</span></button>`).join("")}
      </div>
      <div class="card auth-controls-card">
        <div class="audit-toolbar table-toolbar" style="margin-bottom:0;">
          <div class="audit-search-wrap">
            ${iconHtml("accion.buscar", { size: 15, className: "audit-search-icon" })}
            <input type="search" class="audit-search-input" id="misBuscar"
              placeholder="Buscar caso, código, sede o motivo..."
              value="${escapar(f.q)}" autocomplete="off" aria-label="Buscar en mis solicitudes">
          </div>

          <div class="padron-sort-wrap table-sort-wrap">
            <div class="custom-dropdown padron-sort-dropdown" id="dropdownMisSort">
              <button type="button" class="btn-action padron-sort-btn" id="btnMisSort"
                aria-haspopup="listbox" aria-expanded="false" aria-controls="menuMisSort">
                <span class="padron-sort-prefix">Ordenar:</span>
                <span class="padron-sort-value" id="MisSortValue">${escapar(ordenActual.l)}</span>
                ${iconHtml("nav.desplegar", { size: 12, className: "filter-caret" })}
              </button>
              <div class="custom-dropdown-menu padron-sort-menu" id="menuMisSort" role="listbox" aria-labelledby="btnMisSort">
                ${ordenOpciones.map((o) => `<button type="button" role="option" data-sort-value="${escapar(o.v)}" aria-selected="${f.orden === o.v ? "true" : "false"}">${escapar(o.l)}</button>`).join("")}
              </div>
            </div>
          </div>

          <div class="auth-filter-dropdown" id="misFilterDropdown">
            <button type="button" class="btn-action audit-filter-btn${countFiltros ? " has-filters" : ""}" id="btnMisFiltros"
              aria-haspopup="true" aria-expanded="false" aria-controls="menuMisFiltros">
              ${iconHtml("accion.filtrar", { size: 15 })}
              <span>Filtros</span>
              <span class="filter-badge-count" id="misActiveFiltersCount" ${countFiltros ? "" : 'style="display:none;"'}>${countFiltros}</span>
              ${iconHtml("nav.desplegar", { size: 13 })}
            </button>
            <div class="auth-filter-popover" id="menuMisFiltros" hidden>
              <div class="audit-filters-header">
                <div class="audit-filters-header-title">
                  ${iconHtml("accion.filtrar", { size: 14 })}
                  <span>Filtros de Mis solicitudes</span>
                </div>
                <div class="audit-filters-header-actions">
                  <button type="button" class="btn-text-subtle" id="btnMisResetFiltros">Restablecer</button>
                </div>
              </div>
              <div class="auth-filter-grid">
                <label class="audit-filter-field">
                  <span class="audit-field-label">Tipo</span>
                  <select id="misTipo" class="form-control">${opciones(TIPOS_MIS_SOLICITUDES, f.tipo)}</select>
                </label>
                <label class="audit-filter-field">
                  <span class="audit-field-label">Sede</span>
                  <select id="misSede" class="form-control">${opciones([{ v: "all", l: "Todas las sedes" }, ...sedes.map((s) => ({ v: s, l: s }))], f.sede)}</select>
                </label>
                <label class="audit-filter-field">
                  <span class="audit-field-label">Urgencia</span>
                  <select id="misUrgencia" class="form-control">${opciones([{ v: "all", l: "Todas" }, { v: "Alta", l: "Alta" }, { v: "Media", l: "Media" }, { v: "Baja", l: "Baja" }], f.urgencia)}</select>
                </label>
              </div>
            </div>
          </div>
        </div>

        <div class="padron-active-chips-bar" id="misActiveChipsBar">
          <span class="padron-active-chips-label">Filtros aplicados:</span>
          <div id="misActiveChipsList" style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;"></div>
          <button type="button" class="btn-text-subtle" id="btnMisLimpiarChips" style="font-size:11.5px; cursor:pointer;">Limpiar filtros</button>
        </div>
      </div>
    </div>
    <div id="misBody"></div>`;

    this._bindMisSolicitudes(container);
    this._renderMisBody();
  },

  _bindMisSolicitudes(container) {
    let hideTimer = 0;
    const togglePopover = (abrir) => {
      const btn = document.getElementById("btnMisFiltros");
      const menu = document.getElementById("menuMisFiltros");
      if (!btn || !menu) return;
      const abierto = !menu.hidden && menu.classList.contains("is-open");
      const estado = typeof abrir === "boolean" ? abrir : !abierto;
      if (estado) {
        clearTimeout(hideTimer);
        document.getElementById("dropdownMisSort")?.classList.remove("open");
        document.getElementById("btnMisSort")?.setAttribute("aria-expanded", "false");
        document.getElementById("misFilterDropdown")?.classList.add("open");
        menu.hidden = false;
        menu.classList.add("is-open");
        btn.setAttribute("aria-expanded", "true");
      } else {
        document.getElementById("misFilterDropdown")?.classList.remove("open");
        menu.classList.remove("is-open");
        clearTimeout(hideTimer);
        hideTimer = window.setTimeout(() => {
          if (!menu.classList.contains("is-open")) menu.hidden = true;
        }, 170);
        btn.setAttribute("aria-expanded", "false");
      }
    };

    const resetFiltros = () => {
      this._misFiltros = { ...FILTROS_MIS_SOLICITUDES };
      for (const [id, clave] of [
        ["misBuscar", "q"],
        ["misTipo", "tipo"],
        ["misSede", "sede"],
        ["misUrgencia", "urgencia"],
      ]) {
        const el = document.getElementById(id);
        if (el) el.value = this._misFiltros[clave];
      }
      this._misSortMenu?.sync(this._misFiltros.orden);
      this._renderMisBody();
    };

    // El menú de orden se reengancha cuando el render reemplaza su DOM.
    this._misSortMenu = initSortMenu({
      id: "MisSort",
      onSelect: (valor) => {
        this._misFiltros.orden = valor;
        this._misSortMenu?.sync(valor);
        this._renderMisBody();
      },
    }) || this._misSortMenu;
    this._misSortMenu?.sync(this._misFiltros.orden);

    if (container.dataset.misBound !== "1") {
      container.dataset.misBound = "1";

      document.addEventListener("click", (e) => {
        const wrap = document.getElementById("misFilterDropdown");
        const menu = document.getElementById("menuMisFiltros");
        if (wrap && menu && !menu.hidden && !wrap.contains(e.target)) {
          togglePopover(false);
        }
      });

      document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        const menu = document.getElementById("menuMisFiltros");
        if (menu && !menu.hidden) {
          togglePopover(false);
          document.getElementById("btnMisFiltros")?.focus();
        }
      });

      container.addEventListener("click", (e) => {
        const tab = e.target.closest("[data-mis-tab]");
        if (tab) {
          this._misTab = tab.dataset.misTab;
          this._solicitudExpandidaKey = null;
          container.querySelectorAll("[data-mis-tab]").forEach((btn) => {
            const activo = btn.dataset.misTab === this._misTab;
            btn.classList.toggle("active", activo);
            btn.setAttribute("aria-selected", String(activo));
          });
          this._renderMisBody();
          return;
        }

        if (e.target.closest("#btnMisSort")) {
          togglePopover(false);
          return;
        }

        if (e.target.closest("#btnMisFiltros")) {
          togglePopover();
          return;
        }

        if (e.target.closest("#btnMisResetFiltros") || e.target.closest("#btnMisLimpiarChips")) {
          resetFiltros();
          togglePopover(false);
          return;
        }

        const chipClear = e.target.closest("[data-mis-clear-chip]");
        if (chipClear) {
          const clave = chipClear.dataset.misClearChip;
          this._misFiltros[clave] = FILTROS_MIS_SOLICITUDES[clave];
          const mapId = { q: "misBuscar", tipo: "misTipo", sede: "misSede", urgencia: "misUrgencia" };
          const el = document.getElementById(mapId[clave]);
          if (el) el.value = this._misFiltros[clave];
          this._renderMisBody();
          return;
        }

        const toggle = e.target.closest("[data-auth-toggle]");
        if (toggle) {
          const key = toggle.dataset.authToggle;
          this._solicitudExpandidaKey = this._solicitudExpandidaKey === key ? null : key;
          this._renderMisBody();
          return;
        }

        const ver = e.target.closest("[data-auth-ver]");
        if (ver) this.openDetalleCaso(ver.dataset.authVer);
      });

      container.addEventListener("input", (e) => {
        if (e.target.id !== "misBuscar") return;
        this._misFiltros.q = e.target.value;
        this._renderMisBody();
      });

      container.addEventListener("change", (e) => {
        const map = { misTipo: "tipo", misSede: "sede", misUrgencia: "urgencia" };
        const clave = map[e.target.id];
        if (!clave) return;
        this._misFiltros[clave] = e.target.value;
        this._renderMisBody();
      });
    }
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
