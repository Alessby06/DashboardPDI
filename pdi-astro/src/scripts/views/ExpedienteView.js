// ===========================================================================
//  VISTA: Expediente Integral del Beneficiario
// ===========================================================================
//  Antes de la conversion a MPA el expediente era una ventana sobre el padron:
//  ModalView.openExpediente() llenaba #modalExpediente y lo abria encima. Como
//  pagina es un documento mas, con su propia URL, y eso cambia tres cosas:
//
//    1. Ya no hay una ventana que abrir. Esta vista se pinta sobre el DOM que
//       declara expediente.html, y no hay ningun 'modal.classList'.
//    2. El usuario lo decide la URL (expediente?id=3), no un argumento. Por eso
//       render() lo lee, y por eso se puede compartir y recargar.
//    3. Una URL sin id, o con un id que no existe, es un caso real: un enlace
//       viejo, un usuario dado de baja mientras el enlace circulaba. Se dice en
//       pantalla en vez de pintar un expediente vacio sin explicacion.
//
//  El marcado de las seis secciones no se toco: se movio del modal a la pagina.
//  Solo se reescribio el envoltura (cabecera y barra de acciones). Por eso las
//  clases modal-tab-btn y modal-tab-pane siguen llamandose asi: las selecciona
//  css/views.css y renombrarlas no compensaba el riesgo.
import { PageGuard } from "../auth/PageGuard.js";
import { puedeAcceder } from "../auth/RouteMap.js";
import { puedeReactivar } from "../core/integridad.js";
import { moverFocoFueraDeModal } from "../utils/focoModal.js";
import { BeneficiarioModel } from "../models/BeneficiarioModel.js";
import { CasoSocialModel } from "../models/CasoSocialModel.js";
import { SedeModel } from "../models/SedeModel.js";
import { AuditModel } from "../models/AuditModel.js";
import { ToastView } from "./ToastView.js";
import { comprimirImagen } from "../utils/ImagenHelper.js";
import { confirmar } from "../ui/confirmacion.js";
import { confirmarEnToast } from "../ui/toastConfirmacion.js";
import { crear as crearFiltros } from "../utils/Filters.js";
import { edadDesdeFecha, estadoActual, fetchExpediente, actorLocal, puedeVerExpediente, resumenBajaUsuario, registrarOrientacion, registrarCanasta, registrarEntregaMaterial, anularRegistro } from "../core/db.js";
import { guardarCacheSesion, leerCacheSesionDetalle, borrarCacheSesion } from "../core/snapshot.js";
import { PARENTESCOS, PROGRAMAS, valoresDeGrado } from "../../data/opcionesBeneficiario.js";
import {
  severidadAlergiaCanonico,
  pesoSeveridadAlergia,
  descripcionAlergia,
  resumenAlergias,
} from "../core/catalogos.js";
import { iconHtml } from '../../data/iconos.js';
import { pintarGrados, conectarGrado } from "../ui/gradoEscolar.js";

import { escapar } from "../utils/HtmlHelper.js";
import { marcarError } from "../utils/FieldError.js";
import { avatarSeed, claseServicio, esFemenino, inicialesDe, retratoFemenino } from "../utils/Avatar.js";
import { validarTipo } from "../ui/tiposCampo.js";

const TTL_EXPEDIENTE_MS = 15 * 60 * 1000;
const claveCacheExpediente = (pid) => `expediente:${String(pid || '').split(':').pop()}`;

/** Estado de anemia con las mismas etiquetas que usan los filtros y tableros. */
function estadoAnemia(hb) {
  const valor = Number.parseFloat(hb);
  if (!Number.isFinite(valor)) return "Sin tamizaje";
  if (valor < 7) return "Severa";
  if (valor < 10) return "Moderada";
  if (valor < 11) return "Leve";
  return "Normal";
}

/** Escribe un numero en un campo, dejandolo vacio si no hay dato. */
function escribirNumero(id, valor) {
  const el = document.getElementById(id);
  if (!el) return;
  el.value = (valor === null || valor === undefined || valor === "") ? "" : valor;
}

/**
 * Selecciona un valor en un <select>. Si el dato guardado es anterior al
 * catalogo actual (por ejemplo, una sede que ya no esta en la lista), se
 * agrega como opcion propia para no pintar el campo en blanco ni mentir.
 */
function seleccionarValor(id, valor) {
  const sel = document.getElementById(id);
  if (!sel || valor === undefined || valor === null || valor === "") return;
  if (![...sel.options].some((opcion) => opcion.value === valor)) {
    sel.add(new Option(valor, valor));
  }
  sel.value = valor;
}

/**
 * Facilitadora de la sede del usuario. La sede es la fuente autoritativa;
 * `b.facilitadora` queda como respaldo para registros viejos y, si no hay
 * ninguno, se dice "No asignada" en vez de inventar un nombre.
 */
function facilitadoraDe(b) {
  const sede = SedeModel.getPorNombre(b?.sede);
  return sede?.facilitadora || b?.facilitadora || "No asignada";
}

/** Opciones del desplegable de parentesco, con la opcion guardada marcada. */
function opcionesParentescoHtml(seleccionado) {
  const valor = seleccionado || "No registrado";
  const opciones = PARENTESCOS.map((parentesco) =>
    `<option value="${escapar(parentesco)}"${parentesco === valor ? " selected" : ""}>${escapar(parentesco)}</option>`
  );
  if (!PARENTESCOS.includes(valor)) {
    opciones.unshift(`<option value="${escapar(valor)}" selected>${escapar(valor)}</option>`);
  }
  return opciones.join("");
}
// Portada del carnet cuando el usuario no tiene fotografia. Un expediente de
// DEMUNA tiene que poder imprimirse, y el retrato no puede depender de la red.
// Chicas: retrato vectorial estable de /avatars. Chicos: iniciales sobre el
// color del servicio, igual que el avatar del padron.
function portadaInfantil(b) {
  if (esFemenino(b?.sexo)) {
    return `<img src="${retratoFemenino(avatarSeed(b))}" alt="" width="240" height="260" decoding="async">`;
  }
  return `<div class="portada-iniciales ${claseServicio(b)}" aria-hidden="true">${escapar(inicialesDe(b))}</div>`;
}

function getAdultAvatarSvg(parentesco) {
  const isFemale = /madre|mama|mamá|tia|tía|abuela|hermana/i.test(parentesco || "");
  const bgColor = isFemale ? "#241829" : "#131b2e";
  const accent = isFemale ? "#f472b6" : "#38bdf8";
  const skin = isFemale ? "#e8ab80" : "#d99b6e";
  const hair = "#1e1b18";

  if (!isFemale) {
    return `<svg viewBox="0 0 100 100" width="100%" height="100%">
          <rect width="100" height="100" rx="8" fill="${bgColor}"/>
          <circle cx="50" cy="42" r="21" fill="${skin}"/>
          <path d="M30 38 C30 24, 40 18, 50 18 C60 18, 70 24, 70 38 C64 33, 56 32, 50 32 C44 32, 36 33, 30 38 Z" fill="${hair}"/>
          <path d="M40 37 L46 37" stroke="#1e293b" stroke-width="2" stroke-linecap="round"/>
          <path d="M54 37 L60 37" stroke="#1e293b" stroke-width="2" stroke-linecap="round"/>
          <circle cx="43" cy="42" r="2.5" fill="#1e293b"/>
          <circle cx="57" cy="42" r="2.5" fill="#1e293b"/>
          <path d="M44 51 Q50 56 56 51" stroke="#92400e" stroke-width="2" fill="none" stroke-linecap="round"/>
          <path d="M44 62 L56 62 L58 72 L42 72 Z" fill="${skin}"/>
          <path d="M22 100 C22 76, 36 70, 50 70 C64 70, 78 76, 78 100 Z" fill="${accent}"/>
          <polygon points="50,70 44,82 56,82" fill="#ffffff" opacity="0.9"/>
        </svg>`;
  }
  return `<svg viewBox="0 0 100 100" width="100%" height="100%">
          <rect width="100" height="100" rx="8" fill="${bgColor}"/>
          <circle cx="50" cy="42" r="21" fill="${skin}"/>
          <path d="M28 42 C26 22, 38 16, 50 16 C62 16, 74 22, 72 42 C72 58, 68 64, 66 68 C64 56, 64 40, 64 32 C54 34, 46 34, 36 32 C36 40, 36 56, 34 68 C32 64, 28 58, 28 42 Z" fill="${hair}"/>
          <circle cx="28" cy="48" r="2" fill="#fbbf24"/>
          <circle cx="72" cy="48" r="2" fill="#fbbf24"/>
          <path d="M40 37 Q43 35 46 37" stroke="#1e293b" stroke-width="1.8" fill="none"/>
          <path d="M54 37 Q57 35 60 37" stroke="#1e293b" stroke-width="1.8" fill="none"/>
          <circle cx="43" cy="42" r="2.5" fill="#1e293b"/>
          <circle cx="57" cy="42" r="2.5" fill="#1e293b"/>
          <path d="M44 52 Q50 57 56 52" stroke="#b91c1c" stroke-width="2" fill="none" stroke-linecap="round"/>
          <path d="M44 62 L56 62 L58 72 L42 72 Z" fill="${skin}"/>
          <path d="M20 100 C20 76, 35 70, 50 70 C65 70, 80 76, 80 100 Z" fill="${accent}"/>
          <path d="M42 70 Q50 80 58 70" fill="#ffffff" opacity="0.9"/>
        </svg>`;
}

// El unico estado que vive en la URL es el id del usuario. Se declara con
// Filters.js y no a mano para que la escritura de la barra de direcciones siga
// having un solo responsable, y para que una URL editada a mano no rompa nada.
const FILTROS_EXPEDIENTE = {
  id: { valor: null, numeros: { min: 1 } },
  // Los inactivos se abren por código: su id numérico puede coincidir con el
  // de un usuario activo.
  codigo: { valor: null },
};

// Leyenda por omision de la referencia de ubicacion: se muestra en el campo
// cuando el usuario no tiene referencia registrada, pero nunca viaja a la nube.
const LEYENDA_SIN_REFERENCIA = "Sin referencia adicional";

// Campos que pasa a editar el modo edicion. estan en la vista y no en el DOM:
// repetirlos en el marcado y aqui es la forma de que se separen.
const CAMPOS_EDITABLES = [
  "expNombres", "expApellidos", "expDni", "expFechaNac",
  "expDireccion", "expReferencia", "expDistritoSede", "expModalidad", "expEstrategia",
  "expExoneracion", "expSeguro", "expCentroSalud",
  "expAlergiaDescripcion", "expAlergiaTipo", "expAlergiaSeveridad",
  "expNivelEducativo", "expGrado", "expColegio",
  "expApoderadoNombre", "expApoderadoParentesco", "expApoderadoSexo", "expApoderadoDni",
  "expApoderadoTel", "expTelefonoAlt", "expPeso", "expTalla", "expHb",
];

export const ExpedienteView = {
  _id: null,
  _usuarioActual: null,
  _esArchivo: false,
  isEditing: false,
  _editServicios: [],
  _enlazado: false,
  _enDrawer: false,
  _drawerDisparador: null,
  _drawerHref: "",
  _drawerHistorial: false,
  _drawerPopstate: false,
  _drawerNavApi: false,
  _drawerReset: false,
  _drawerFondo: null,
  _urlAntesDrawer: "",
  _seccionActiva: "identidad",
  _modoRegistro: "",
  _focoRegistro: null,
  _escapeRegistroBound: false,
  _anularDelegateBound: false,

  _obtenerFiltros() {
    if (!this._filtros) this._filtros = crearFiltros(FILTROS_EXPEDIENTE);
    return this._filtros;
  },

  /** Escucha lo que solo ocurre una vez por carga. */
  init() {
    if (typeof document !== "undefined") {
      document.body.classList.remove("pdi-editando");
    }
    this._enlazarSecciones();
    this._enlazarNavegacion();
    // El grado se elige de la lista que corresponde al nivel educativo.
    conectarGrado(
      document.getElementById("expNivelEducativo"),
      document.getElementById("expGrado"),
    );
  },

  _enlazarNavegacion() {
    this._pintarPosicion();
    const volver = document.getElementById("expBackToPadron");
    if (volver) {
      const url = window.PDI?.RouteMap?.urlDe?.("padron");
      if (url) volver.href = url;
    }
  },

  /**
   * Las seis secciones del expediente.
   *
   * Antes eran pestanas de un modal y el ambito era el propio modal; aqui es la
   * pagina entera, asi que el ambito es #view-expediente. Se acota a proposito:
   * sin el, un .modal-tab-btn de otro sitio (el modal deNuevoUsuario tambien
   * tiene) cambiaria de estilo al hacer clic.
   *
   * Un clic hace cuatro cosas: devuelve el desplazamiento al principio de la
   * seccion, cambia el panel con un fundido, deja la seccion en la URL y mueve
   * el foco con la misma logica que una lista de pestanas. Antes solo encendia
   * y apagaba paneles: al cambiar desde el final de una seccion larga se
   * aterrizaba a mitad de la siguiente.
   */
  _enlazarSecciones() {
    const raiz = document.getElementById("view-expediente");
    if (!raiz) return;

    const botones = Array.from(raiz.querySelectorAll(".modal-tab-btn"));
    if (!botones.length) return;
    const paneles = Array.from(raiz.querySelectorAll(".modal-tab-pane"));
    let indiceVisible = -1;
    // Turno de la transicion en curso: si dos cambios se solapan, solo el
    // ultimo retira la clase que silencia la transicion del <main>.
    let turnoSeccion = 0;

    // En escritorio desplaza el panel; en movil, la pagina entera. Lenis puede
    // llevar cualquiera de los dos, asi que se le pide a el cuando existe.
    const area = raiz.querySelector(".expediente-content-area");
    const viewport = this._enDrawer ? null : document.querySelector(".content-viewport");

    const reiniciarDesplazamiento = () => {
      const pane = area ? window.__pdiPanes?.get(area) : null;
      pane?.lenis?.scrollTo(0, { immediate: true, force: true });
      if (area) area.scrollTop = 0;
      if (viewport) viewport.scrollTop = 0;
      if (!this._enDrawer) {
        window.__pdiScroll?.main?.scrollTo(0, { immediate: true, force: true });
      }
    };

    // data-tab="tab-salud" -> "salud", el nombre que viaja en la URL.
    const slugDe = (boton) => String(boton?.dataset?.tab || "").replace(/^tab-/, "");

    /**
     * La direccion la marca el orden del sidebar: al bajar, el panel viejo sale
     * hacia arriba y el nuevo entra desde abajo; al subir, al reves. Se anota
     * antes de arrancar la View Transition porque el navegador resuelve los
     * estilos de los pseudo-elementos antes de ejecutar su callback.
     */
    const marcarDireccion = (boton) => {
      const indice = botones.indexOf(boton);
      const anterior = indiceVisible;
      indiceVisible = indice;
      if (anterior === -1 || indice === anterior) return;
      document.documentElement.dataset.seccionDir =
        indice > anterior ? "abajo" : "arriba";
    };

    const pintar = (boton) => {
      if (!boton) return;
      indiceVisible = botones.indexOf(boton);

      reiniciarDesplazamiento();
      botones.forEach((b) => {
        const activo = b === boton;
        b.classList.toggle("active", activo);
        b.setAttribute("aria-selected", activo ? "true" : "false");
        // Roving tabindex: el grupo es una sola parada de tabulador.
        b.tabIndex = activo ? 0 : -1;
      });
      paneles.forEach((p) => {
        const activo = p.id === boton.dataset.tab;
        p.style.display = activo ? "block" : "none";
        // El nombre de la View Transition vive en el panel activo. Sin esta
        // clase el CSS no sabria cual de los seis fotografiar.
        p.classList.toggle("active", activo);
      });
    };

    const escribirUrl = (boton) => {
      const slug = slugDe(boton);
      if (!slug) return;
      this._seccionActiva = slug;
      // El drawer vive sobre /padron: su URL guarda expediente, archivo y
      // seccion para que el enlace se pueda compartir y recargar.
      if (this._enDrawer) {
        window.history.replaceState(window.history.state, "", this._urlCompartible());
        return;
      }
      try {
        const url = new URL(window.location.href);
        // La seccion por defecto no ensucia la direccion.
        if (slug === "identidad") url.searchParams.delete("seccion");
        else url.searchParams.set("seccion", slug);
        window.history.replaceState(window.history.state, "", url.toString());
      } catch (e) { /* sin History la seccion sigue funcionando */ }
    };

    /**
     * La View Transition nativa es la misma que usa Social: un fundido. Si el
     * navegador no la tiene, la pestaña esta oculta o el cambio falla, se
     * aplica igual sin animar. Nunca se hacen las dos cosas a la vez
     * (DESIGN.md, "Subpaneles").
     */
    const activar = (boton, { url = true, foco = false } = {}) => {
      if (!boton) return;
      // Repetir la seccion ya abierta no lanza una transicion vacia.
      if (botones.indexOf(boton) === indiceVisible) {
        if (url) escribirUrl(boton);
        return;
      }
      marcarDireccion(boton);
      if (foco) {
        // El foco se mueve con el teclado. `preventScroll` evita que la pagina
        // salte en vertical; el `inline: nearest` mantiene visible el chip en la
        // tira horizontal del telefono.
        boton.focus({ preventScroll: true });
        boton.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      const aplicar = () => pintar(boton);
      if (typeof document.startViewTransition === "function"
        && document.visibilityState === "visible") {
        const html = document.documentElement;
        const turno = ++turnoSeccion;
        // El <main> lleva su propia transicion de ruta (pdi-main-section) y
        // volveria a mover el lienzo entero a la vez que el panel. Aqui se
        // retira un momento: el unico movimiento es el de la seccion.
        html.classList.add("pdi-cambiando-seccion");
        const soltar = () => {
          if (turno === turnoSeccion) html.classList.remove("pdi-cambiando-seccion");
        };
        try {
          const vt = document.startViewTransition(aplicar);
          if (vt?.finished) vt.finished.then(soltar, soltar);
          else soltar();
        } catch (e) {
          soltar();
          aplicar();
        }
      } else {
        aplicar();
      }
      if (url) escribirUrl(boton);
    };

    botones.forEach((boton) => {
      // onclick y no addEventListener: init() puede repetirse y asi no se
      // acumulan manejadores.
      boton.onclick = () => activar(boton);
      boton.onkeydown = (e) => {
        const i = botones.indexOf(boton);
        let destino = null;
        if (e.key === "ArrowDown" || e.key === "ArrowRight") {
          destino = botones[(i + 1) % botones.length];
        } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
          destino = botones[(i - 1 + botones.length) % botones.length];
        } else if (e.key === "Home") {
          destino = botones[0];
        } else if (e.key === "End") {
          destino = botones[botones.length - 1];
        }
        if (!destino) return;
        e.preventDefault();
        activar(destino, { foco: true });
      };
    });

    // Entrada directa con ?seccion=salud (o recarga): se restaura sin animar y
    // sin reescribir la direccion.
    const pedida = this._enDrawer
      ? null
      : new URLSearchParams(window.location.search).get("seccion");
    const inicial = botones.find((b) => slugDe(b) === pedida || b.dataset.tab === pedida)
      || botones.find((b) => b.classList.contains("active"))
      || botones[0];
    this._seccionActiva = slugDe(inicial) || "identidad";
    pintar(inicial);
  },

  /**
   * Punto de dibujado. Lee la URL, resuelve el usuario y pinta.
   *
   * No lleva guardia de una sola ejecucion, al contrario que en las paginas de
   * listados: aqui releer la URL en cada repintado es justo lo que hace falta,
   * porque el boton de atras y el de siguiente cambian el id sin recargar.
   */
  _leerSolicitud() {
    const params = new URLSearchParams(window.location.search);
    return {
      id: params.get("id"),
      codigo: params.get("codigo"),
      persona: params.get("persona"),
      archivo: params.get("archivo"),
    };
  },

  _resolverSolicitud(solicitud, { reescribirUrl = true } = {}) {
    const s = { ...solicitud };
    let codigoNoEncontrado = null;

    // Un enlace del archivo manda sobre la coincidencia con un activo.
    if (s.archivo === "1" && this._rolEsDirectivo()) {
      const retirado = (s.persona && BeneficiarioModel.getRetiradoByPersonaId(s.persona))
        || (s.codigo && BeneficiarioModel.getRetiradoByCodigo(s.codigo))
        || (s.id && BeneficiarioModel.getRetiradoById(s.id));
      if (retirado) {
        return {
          usuario: retirado,
          codigoNoEncontrado: null,
          f: { id: retirado.id, codigo: retirado.codigo },
          solicitud: s,
        };
      }
    }

    if (s.codigo) {
      if (s.id) {
        if (reescribirUrl) this._obtenerFiltros().escribir({}, { quitar: ["codigo"] });
        s.codigo = null;
      } else {
        const activoPorCodigo = BeneficiarioModel.getByCodigo(s.codigo);
        const archivoPorCodigo = this._rolEsDirectivo()
          ? BeneficiarioModel.getRetiradoByCodigo(s.codigo)
          : null;
        if (activoPorCodigo) {
          if (reescribirUrl) this._obtenerFiltros().escribir({ id: activoPorCodigo.id }, { quitar: ["codigo"] });
          s.id = String(activoPorCodigo.id);
          s.codigo = null;
        } else if (!archivoPorCodigo) {
          codigoNoEncontrado = s.codigo;
        }
      }
    }

    const f = reescribirUrl
      ? this._obtenerFiltros().leer()
      : { id: s.id || null, codigo: s.codigo || null };

    let usuario = null;
    if (s.persona && this._rolEsDirectivo()) {
      usuario = BeneficiarioModel.getRetiradoByPersonaId(s.persona);
    } else {
      usuario = f.id
        ? (BeneficiarioModel.getById(f.id)
          || (this._rolEsDirectivo() ? BeneficiarioModel.getRetiradoById(f.id) : null))
        : (f.codigo && this._rolEsDirectivo()
          ? BeneficiarioModel.getRetiradoByCodigo(f.codigo)
          : null);
    }

    return { usuario, codigoNoEncontrado, f, solicitud: s };
  },

  _pintarSinExpediente({ solicitud, resultado }) {
    const estadoSinExpediente = document.getElementById("expSinExpediente");
    const f = resultado.f;
    const codigoNoEncontrado = resultado.codigoNoEncontrado;
    const codigoPedido = solicitud.codigo;

    if (!resultado.usuario) {
      this._id = null;
      this._pidHidratado = null;
      this._usuarioActual = null;
      this._esArchivo = false;
      this.isEditing = false;

      // Mientras la capa de datos sigue conectando o hidratando, un id sin
      // usuario no significa que no exista: significa que todavia no llego. Se
      // deja la pagina vacia (el pre-hidratado ya marco lo que pudo) sin
      // cartel de error, y el repintado que lanza la hidratacion resolvera el
      // expediente. El aviso solo tiene sentido con los datos ya descargados.
      const estadoCapa = estadoActual();
      const hayDatos = (BeneficiarioModel.getAll() || []).length > 0;

      // Mientras la capa de datos sigue conectando o hidratando Y aún no hay datos
      // en memoria, se aguarda sin exponer el formulario en blanco.
      if (!hayDatos && (estadoCapa === "conectando" || estadoCapa === "cargando")) {
        const viewRoot = document.getElementById("view-expediente");
        if (viewRoot) {
          viewRoot.removeAttribute("data-sin-expediente");
          viewRoot.setAttribute("data-cargando", "true");
        }
        if (estadoSinExpediente) estadoSinExpediente.style.display = "none";
        document.getElementById("expPageTitle").textContent = "Expediente Integral del Usuario";
        const subCarga = document.getElementById("expPageSubtitle");
        if (subCarga) subCarga.textContent = "";
        return;
      }

      if (estadoSinExpediente) estadoSinExpediente.style.display = "flex";
      const viewRoot = document.getElementById("view-expediente");
      if (viewRoot) {
        viewRoot.removeAttribute("data-cargando");
        viewRoot.setAttribute("data-sin-expediente", "true");
      }

      document.getElementById("expPageTitle").textContent = "Expediente Integral del Usuario";
      const sub = document.getElementById("expPageSubtitle");
      if (sub) sub.textContent = "";

      const pageBody = document.querySelector(".expediente-page-body");
      if (pageBody) pageBody.style.setProperty("display", "none", "important");
      const pageActions = document.querySelector(".expediente-page-actions");
      if (pageActions) pageActions.style.setProperty("display", "none", "important");
      const pageNav = document.querySelector(".expediente-page-nav");
      if (pageNav) pageNav.style.setProperty("display", "none", "important");

      const badgeWrap = document.getElementById("expSinExpedienteBadgeWrap");
      const badge = document.getElementById("expSinExpedienteBadge");
      const auditBtn = document.getElementById("expSinExpedienteBtnAuditoria");

      // Se nombra lo que se pidio. Con un codigo inexistente decir "no se
      // indico que expediente abrir" seria falso: si se indico, y no existe.
      const buscadoCodigo = codigoNoEncontrado || codigoPedido || null;
      const buscadoId = f.id || null;

      if (buscadoCodigo || buscadoId) {
        const refTexto = buscadoCodigo ? `código ${buscadoCodigo}` : `ID #${buscadoId}`;
        const refValor = buscadoCodigo || buscadoId;
        const elTitulo = document.getElementById("expSinExpedienteTitulo");
        if (elTitulo) elTitulo.textContent = `No hay ningún usuario con el ${refTexto}`;

        if (badge && badgeWrap) {
          badge.textContent = refValor;
          badgeWrap.style.display = "inline-flex";
        }

        const elDetalle = document.getElementById("expSinExpedienteDetalle");
        if (elDetalle) {
          elDetalle.textContent =
            "No se encontró un registro activo ni histórico para este identificador. Puede que el usuario haya sido dado de baja definitiva, o que el enlace provenga de otra instalación.";
        }

        if (auditBtn) {
          auditBtn.href = `/auditoria?q=${encodeURIComponent(refValor)}`;
          auditBtn.style.display = "inline-flex";
        }
      } else {
        const elTitulo = document.getElementById("expSinExpedienteTitulo");
        if (elTitulo) elTitulo.textContent = "No se indicó qué expediente abrir";

        if (badgeWrap) badgeWrap.style.display = "none";

        const elDetalle = document.getElementById("expSinExpedienteDetalle");
        if (elDetalle) {
          elDetalle.textContent =
            "Esta página necesita saber a qué usuario corresponde. Se llega a ella directamente desde el Padrón de Usuarios seleccionando una fila.";
        }

        if (auditBtn) {
          auditBtn.style.display = "none";
        }
      }
      return;
    }
  },

  _pintarIdentidadDrawer(usuario) {
    const iniciales = `${(usuario.nombres || "").charAt(0)}${(usuario.apellidos || "").charAt(0)}`.toUpperCase();
    const foto = document.getElementById("expDrawerFoto");
    if (foto) {
      foto.innerHTML = usuario.fotoUrl
        ? `<img src="${escapar(usuario.fotoUrl)}" alt="">`
        : `<span class="read-initials">${escapar(iniciales || "IE")}</span>`;
    }
    // El nombre accesible incluye las iniciales visibles; sin foto, el botón
    // anunciaría solo "Foto del usuario" y ocultaría el texto que se ve.
    const botonFoto = document.getElementById("expDrawerFotoBtn");
    if (botonFoto) {
      botonFoto.setAttribute(
        "aria-label",
        usuario.fotoUrl ? "Foto del usuario" : `Foto del usuario ${iniciales || "IE"}`,
      );
    }

    const nombre = document.getElementById("expDrawerNombre");
    if (nombre) nombre.textContent = `${usuario.nombres || ""} ${usuario.apellidos || ""}`.trim();

    const estado = document.getElementById("expDrawerEstado");
    if (estado) {
      const valor = usuario.estado || "Sin estado";
      const tono = valor === "Activo" ? "is-active" : (valor === "En Pausa" ? "is-paused" : "is-off");
      estado.className = `read-status ${tono}`;
      estado.innerHTML = `<span class="read-status-dot"></span>${escapar(valor)}`;
    }

    const codigo = document.getElementById("expDrawerCodigo");
    if (codigo) codigo.textContent = usuario.codigo || "";

    const meta = document.getElementById("expDrawerMeta");
    if (meta) {
      const edad = usuario.edad || "";
      const sede = usuario.sede || usuario.distrito || "";
      meta.textContent = [edad, sede].filter(Boolean).join(" · ");
      this._iniciarMenuFotoDrawer();
      this._sincronizarMenuFotoDrawer(usuario);
    }
  },

  _cerrarMenuFotoDrawer() {
    const wrap = document.getElementById("expDrawerAvatarWrap");
    const btn = document.getElementById("expDrawerFotoBtn");
    const menu = document.getElementById("expDrawerFotoMenu");
    if (!menu) return;
    menu.classList.remove("is-open");
    menu.hidden = true;
    wrap?.classList.remove("is-menu-open");
    btn?.setAttribute("aria-expanded", "false");
  },

  _abrirMenuFotoDrawer() {
    const wrap = document.getElementById("expDrawerAvatarWrap");
    const btn = document.getElementById("expDrawerFotoBtn");
    const menu = document.getElementById("expDrawerFotoMenu");
    if (!menu) return;
    menu.hidden = false;
    requestAnimationFrame(() => menu.classList.add("is-open"));
    wrap?.classList.add("is-menu-open");
    btn?.setAttribute("aria-expanded", "true");
  },

  _iniciarMenuFotoDrawer() {
    const wrap = document.getElementById("expDrawerAvatarWrap");
    const btn = document.getElementById("expDrawerFotoBtn");
    const menu = document.getElementById("expDrawerFotoMenu");
    if (!wrap || !btn || !menu || wrap.dataset.fotoMenuBound === "1") return;
    wrap.dataset.fotoMenuBound = "1";

    let fijadoPorClic = false;

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const abierto = menu.classList.contains("is-open");
      if (abierto && fijadoPorClic) {
        fijadoPorClic = false;
        this._cerrarMenuFotoDrawer();
      } else {
        fijadoPorClic = true;
        this._abrirMenuFotoDrawer();
      }
    });

    if (false) { // solo clic/toque abre el menú, igual que en perfil.astro
      wrap.addEventListener("mouseenter", () => {
        if (!fijadoPorClic) this._abrirMenuFotoDrawer();
      });
      wrap.addEventListener("mouseleave", () => {
        if (!fijadoPorClic) this._cerrarMenuFotoDrawer();
      });
    }

    menu.addEventListener("click", (e) => {
      const item = e.target.closest(".exp-drawer-photo-item");
      if (!item || item.disabled) return;
      fijadoPorClic = false;
      this._cerrarMenuFotoDrawer();
    });

    document.addEventListener("click", (e) => {
      if (!wrap.contains(e.target) && menu.classList.contains("is-open")) {
        fijadoPorClic = false;
        this._cerrarMenuFotoDrawer();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && menu.classList.contains("is-open")) {
        fijadoPorClic = false;
        this._cerrarMenuFotoDrawer();
        btn.focus();
      }
    });
  },

  _sincronizarMenuFotoDrawer(usuario) {
    const tieneFoto = Boolean(usuario?.fotoUrl);
    const btnVer = document.getElementById("expDrawerFotoVer");
    const btnCambiar = document.getElementById("expDrawerFotoActualizar");
    const btnEliminar = document.getElementById("expDrawerFotoEliminar");
    if (btnVer) {
      btnVer.disabled = !tieneFoto;
      btnVer.title = tieneFoto ? "Ver fotografía ampliada" : "Sin fotografía registrada";
    }
    if (btnCambiar) {
      btnCambiar.disabled = !this.isEditing;
      btnCambiar.title = this.isEditing ? "Subir o cambiar fotografía" : "Activa Editar Datos para cambiar la foto";
    }
    if (btnEliminar) {
      btnEliminar.disabled = !this.isEditing || !tieneFoto;
      btnEliminar.title = !this.isEditing
        ? "Activa Editar Datos para eliminar la foto"
        : (tieneFoto ? "Eliminar fotografía" : "Sin fotografía registrada");
    }
  },

  _pintarUsuario(usuario) {
    const estadoSinExpediente = document.getElementById("expSinExpediente");
    const viewRoot = document.getElementById("view-expediente");
    if (viewRoot) {
      viewRoot.removeAttribute("data-cargando");
      viewRoot.removeAttribute("data-sin-expediente");
    }
    if (estadoSinExpediente) estadoSinExpediente.style.display = "none";
    const pageBody = document.querySelector(".expediente-page-body");
    if (pageBody) pageBody.style.removeProperty("display");
    const pageActions = document.querySelector(".expediente-page-actions");
    if (pageActions) pageActions.style.removeProperty("display");
    const pageNav = document.querySelector(".expediente-page-nav");
    if (pageNav) pageNav.style.removeProperty("display");

    this._aplicarCacheExpediente(usuario);
    const casos = CasoSocialModel.getAll();
    const caso = casos.find(c => c.codigo === usuario.codigo);

    this._hidratarExpediente(usuario);
    this._pintar(usuario, caso);
    this._pintarIdentidadDrawer(usuario);
    this._renderLecturaTecnica();
    this._pintarPosicion();
  },

  /**
   * Convierte los campos simples en filas label/valor para la lectura del
   * drawer. Los widgets con iframe, imagen o archivo se dejan intactos.
   */
  _renderLecturaTecnica() {
    if (!this._enDrawer) return;
    const raiz = document.getElementById("modalExpedienteDrawer");
    if (!raiz) return;

    raiz.querySelectorAll(".modal-tab-pane .form-group").forEach((grupo) => {
      if (grupo.querySelector("iframe, img, canvas, input[type=file], .croquis-embed-grid")) return;
      const etiqueta = grupo.querySelector("label");
      if (!etiqueta) return;

      let salida = grupo.querySelector(":scope > .exp-read-value");
      if (!salida) {
        salida = document.createElement("span");
        salida.className = "exp-read-value";
        const ancla = etiqueta.parentElement === grupo ? etiqueta : etiqueta.parentElement;
        ancla.insertAdjacentElement("afterend", salida);
      }
      salida.textContent = this._valorLectura(grupo);
      grupo.classList.add("exp-readible");
    });
  },

  _valorLectura(grupo) {
    const valores = [];
    const trigger = grupo.querySelector(".pdi-select-trigger");
    if (trigger) valores.push(trigger.textContent.trim());

    grupo.querySelectorAll("input:not([type=file]):not([type=hidden]), select, textarea").forEach((campo) => {
      if (campo.tagName === "SELECT") {
        const opcion = campo.options?.[campo.selectedIndex];
        if (opcion?.text?.trim()) valores.push(opcion.text.trim());
        return;
      }
      if (campo.type === "checkbox" || campo.type === "radio") {
        if (!campo.checked) return;
        const texto = campo.closest("label")?.textContent?.trim() || campo.value;
        if (texto) valores.push(texto);
        return;
      }
      const texto = String(campo.value || "").trim();
      if (texto) valores.push(texto);
    });

    const unicos = Array.from(new Set(valores.filter(Boolean)));
    return unicos.length ? unicos.join(" · ") : "—";
  },

  _repintar() {
    if (this._usuarioActual) {
      this._pintarUsuario(this._usuarioActual);
      return;
    }
    this.render();
  },

  initDrawer() {
    this._enlazarSecciones();
    this._enlazarRegistrosSeguimiento();
    conectarGrado(
      document.getElementById("expNivelEducativo"),
      document.getElementById("expGrado"),
    );

    const modal = document.getElementById("modalExpedienteDrawer");
    const cerrar = document.getElementById("btnCerrarExpedienteDrawer");
    if (cerrar) cerrar.onclick = () => { void this.cerrarDrawer(); };
    if (modal) {
      modal.onclick = (evento) => {
        if (evento.target === modal) void this.cerrarDrawer();
      };
    }

    if (!this._drawerReset) {
      this._drawerReset = true;
      const limpiarSiNoHayDrawer = () => {
        if (document.getElementById("modalExpedienteDrawer")) return;
        this._enDrawer = false;
        this._drawerHistorial = false;
        this._drawerDisparador = null;
        this._drawerHref = "";
        this._inertarFondo(false);
      };
      document.addEventListener("astro:page-load", limpiarSiNoHayDrawer);
      document.addEventListener("astro:after-swap", limpiarSiNoHayDrawer);
    }

    if (window.navigation?.addEventListener && !this._drawerNavApi) {
      this._drawerNavApi = true;
      // Atrás debe cerrar la hoja, no disparar la navegación de Astro, que
      // reemplazaría el padrón y borraría filtros, scroll y manejadores.
      window.navigation.addEventListener("navigate", (evento) => {
        if (evento.navigationType !== "traverse" || !this._enDrawer) return;
        evento.preventDefault();
        void this.cerrarDrawer();
      });
    } else if (!this._drawerPopstate) {
      this._drawerPopstate = true;
      window.addEventListener("popstate", () => {
        if (!this._enDrawer || !this._drawerHistorial) return;
        this._drawerHistorial = false;
        void this._puedeCerrarDrawer().then((puede) => {
          if (!puede) {
            // Atrás no se puede cancelar aquí: se repone la entrada para no
            // dejar la hoja abierta sin historial.
            window.history.pushState({ pdiExpedienteDrawer: true }, "", window.location.href);
            this._drawerHistorial = true;
            return;
          }
          this._cerrarDrawerDirecto();
        });
      }, true);
    }
  },

  abrirEnDrawer(href, disparador = null) {
    const modal = document.getElementById("modalExpedienteDrawer");
    if (!modal) return false;

    const url = new URL(href, window.location.origin);
    const solicitud = {
      id: url.searchParams.get("id"),
      codigo: url.searchParams.get("codigo"),
      persona: url.searchParams.get("persona"),
    };
    const resultado = this._resolverSolicitud(solicitud, { reescribirUrl: false });
    if (!resultado.usuario) return false;

    const yaAbierto = this._enDrawer;
    this._drawerHref = href;
    this._drawerDisparador = disparador || document.activeElement;
    if (!yaAbierto) this._urlAntesDrawer = this._urlLimpia().toString();
    this._enDrawer = true;
    if (!this._escapeDrawerBound) {
      this._escapeDrawerBound = true;
      document.addEventListener("keydown", (evento) => {
        if (evento.key !== "Escape" || !this._enDrawer || evento.defaultPrevented) return;
        if (document.querySelector(".pdi-select.is-open")) return;
        if (document.getElementById("modalConfirmacion")?.classList.contains("open")) return;
        // Solo si el expediente es el modal superior: una ficha A1 o una
        // confirmación encima deben consumir su propio Escape.
        const abiertos = Array.from(document.querySelectorAll(".modal-backdrop.open"));
        if (abiertos[abiertos.length - 1] !== document.getElementById("modalExpedienteDrawer")) return;
        evento.preventDefault();
        evento.stopPropagation();
        void this.cerrarDrawer();
      }, true);
    }
    this.initDrawer();
    this._inertarFondo(true);
    this._pintarUsuario(resultado.usuario);
    if (typeof url !== "undefined" && url.searchParams.get("editar") === "1" && !this.isEditing) {
      this.toggleEdit();
    }

    const urlCompartible = this._urlCompartible().toString();
    if (!this._drawerHistorial) {
      window.history.pushState({ pdiExpedienteDrawer: true }, "", urlCompartible);
      this._drawerHistorial = true;
    } else {
      window.history.replaceState(window.history.state, "", urlCompartible);
    }

    modal.removeAttribute("inert");
    modal.removeAttribute("aria-hidden");
    modal.classList.add("open", "active");

    requestAnimationFrame(() => {
      const cerrar = document.getElementById("btnCerrarExpedienteDrawer");
      const caja = modal.querySelector(".modal-box");
      const destino = cerrar && getComputedStyle(cerrar).display !== "none" ? cerrar : caja;
      destino?.focus({ preventScroll: true });
    });

    return true;
  },

  _urlLimpia() {
    const url = new URL(window.location.href);
    ["expediente", "id", "codigo", "persona", "archivo", "seccion"].forEach((clave) => {
      url.searchParams.delete(clave);
    });
    return url;
  },

  _urlCompartible() {
    const url = this._urlLimpia();
    const origen = new URL(this._drawerHref || "/expediente", window.location.origin);
    const p = origen.searchParams;
    let valor = "";
    if (p.get("persona")) valor = `persona:${p.get("persona")}`;
    else if (p.get("codigo")) valor = `codigo:${p.get("codigo")}`;
    else if (p.get("id")) valor = p.get("id");

    if (valor) url.searchParams.set("expediente", valor);
    if (p.get("archivo") === "1" || valor.startsWith("persona:") || valor.startsWith("codigo:")) {
      url.searchParams.set("archivo", "1");
    }
    if (this._seccionActiva && this._seccionActiva !== "identidad") {
      url.searchParams.set("seccion", this._seccionActiva);
    }
    return url;
  },

  async _puedeCerrarDrawer() {
    if (!this.isEditing || !this._hayCambiosSinGuardar()) return true;
    const acepta = await confirmar({
      titulo: "¿Descartar cambios?",
      mensaje: "Los cambios sin guardar se perderán.",
      confirmar: "Descartar cambios",
      cancelar: "Seguir editando",
      peligro: true,
      origen: document.getElementById("btnCerrarExpedienteDrawer"),
    });
    if (!acepta) return false;
    this._descartarEdicion();
    return true;
  },

  async cerrarDrawer() {
    if (!this._enDrawer) return true;
    // Cerrar desde la UI no navega: Astro reemplazaría el padrón al volver.
    // La entrada de historial se queda marcada como cerrada y Atrás la
    // consume con el listener de Navigation API.
    if (!(await this._puedeCerrarDrawer())) return false;
    this._cerrarDrawerDirecto();
    return true;
  },

  _inertarFondo(activo) {
    if (activo) {
      this._drawerFondo = [
        document.getElementById("mainContent"),
        document.querySelector(".sidebar"),
        document.querySelector(".topbar"),
      ].filter(Boolean);
      this._drawerFondo.forEach((el) => el.setAttribute("inert", ""));
      return;
    }
    (this._drawerFondo || []).forEach((el) => {
      if (el.isConnected) el.removeAttribute("inert");
    });
    this._drawerFondo = null;
  },

  _cerrarDrawerDirecto() {
    const modal = document.getElementById("modalExpedienteDrawer");
    const disparador = this._drawerDisparador;
    const href = this._drawerHref;
    const urlAntes = this._urlAntesDrawer;
    this._drawerDisparador = null;
    this._enDrawer = false;
    this._drawerHistorial = false;
    this._urlAntesDrawer = "";

    this._inertarFondo(false);

    if (modal) modal.classList.remove("open", "active");

    let destino = disparador;
    if (!destino?.isConnected && href) {
      destino = Array.from(document.querySelectorAll("#view-beneficiarios a[href]"))
        .find((a) => a.getAttribute("href") === href) || null;
    }
    // El foco sale antes de inert/aria-hidden; si no, Chrome lo bloquea.
    if (destino?.isConnected && typeof destino.focus === "function") {
      destino.focus({ preventScroll: true });
    }

    if (urlAntes) {
      try {
        window.history.replaceState(window.history.state, "", urlAntes);
      } catch (e) { /* sin History el cierre sigue funcionando */ }
    }

    if (!modal) return;
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");
    const area = modal.querySelector(".expediente-content-area");
    if (area) area.scrollTop = 0;
  },

  render() {
    const solicitud = this._leerSolicitud();
    const resultado = this._resolverSolicitud(solicitud, { reescribirUrl: true });
    if (!resultado.usuario) return this._pintarSinExpediente({ solicitud, resultado });
    this._pintarUsuario(resultado.usuario);
    if (typeof url !== "undefined" && url.searchParams.get("editar") === "1" && !this.isEditing) {
      this.toggleEdit();
    }
  },

  /** Aplica la copia de sesión sobre el objeto que se va a pintar. */
  _aplicarCacheExpediente(usuario) {
    const pid = usuario?._personaId;
    if (!pid) return;
    const copia = leerCacheSesionDetalle(claveCacheExpediente(pid), { ttlMs: TTL_EXPEDIENTE_MS });
    if (!copia?.datos) return;
    // La caché puede venir de una versión anterior de la ficha. No debe borrar
    // un dato real del modelo con un valor vacío.
    for (const [clave, valor] of Object.entries(copia.datos)) {
      const vacio = valor === undefined || valor === null || valor === ""
        || (Array.isArray(valor) && valor.length === 0);
      const actual = usuario[clave];
      const actualVacio = actual === undefined || actual === null || actual === ""
        || (Array.isArray(actual) && actual.length === 0);
      if (vacio && !actualVacio) continue;
      usuario[clave] = valor;
    }
    usuario._trazVencida = Boolean(copia.vencido);
  },

  /** Consulta puntual en segundo plano: el expediente no espera al lote global. */
  async _hidratarExpediente(usuario) {
    const pid = usuario?._personaId;
    if (!pid) return;
    if (this._pidHidratado === pid) return;
    this._pidHidratado = pid;

    const clave = claveCacheExpediente(pid);
    try {
      const fresco = await fetchExpediente(pid, {
        inactivo: Boolean(usuario.estado === 'Inactivo' || usuario.estado === 'Retirado'),
      });
      if (!fresco) return;
      fresco._trazVencida = false;
      const actual = BeneficiarioModel.reemplazarDesdeNube(fresco);
      guardarCacheSesion(clave, fresco, { ttlMs: TTL_EXPEDIENTE_MS, maxBytes: 512000 });
      if (actual && this._id === actual.id && !this.isEditing) {
        // Pintar la versión fresca, no la copia anterior: si no, el registro
        // recién guardado no aparece hasta cerrar y volver a abrir la ficha.
        this._usuarioActual = actual;
        this._repintar();
      }
    } catch (err) {
      console.warn('[PDI] No se pudo refrescar el expediente puntual:', err?.message || err);
    }
  },

  _pintar(b, caso) {
    this._id = b.id;
    this._usuarioActual = b;
    this._casoActual = caso;
    this._esArchivo = b.estado === "Inactivo" || b.estado === "Retirado";
    if (this.isEditing) {
      this.isEditing = false;
      this._respaldoEdicion = null;
      if (typeof document !== "undefined") {
        document.body.classList.remove("pdi-editando");
      }
    }
    this._editServicios = Array.isArray(b.servicios) ? [...b.servicios] : [];

    this._pintarBotones();
    this._pintarCabecera(b);
    this._pintarIdentidad(b);
    this._pintarSalud(b);
    this._pintarEscolaridad(b);
    this._pintarEntornoFamiliar(b);
    this._pintarConsentimiento(b);
    this._pintarSocial(b, caso);
    this._pintarHistorialRegistros(b);
    this._pintarTrazabilidad(b);
    this.renderProgramasInscritos(b.servicios, false);
    this._pintarCroquisYFachada(b);
    // Al repintar se sale de edicion: los campos vuelven a quedar bloqueados.
    // Antes solo `toggleEdit` aplicaba el candado, asi que tras guardar los
    // campos seguian editables aunque el boton ya dijera "Editar Datos".
    this._aplicarBloqueoCampos();
  },

  // --- cabecera, estado de los botones y navegacion entre usuarios ------------

  _pintarCabecera(b) {
    const titulo = document.getElementById("expPageTitle");
    if (titulo) titulo.textContent = `Expediente Integral: ${b.nombres} ${b.apellidos} (${b.codigo})`;

    const sub = document.getElementById("expPageSubtitle");
    if (sub) {
      const sede = b.sede ? `Sede ${b.sede}` : "Sin sede asignada";
      // b.edad ya viene con su unidad desde data/fixtures ("4 años"), igual que
      // en el padron y en salud. Pegarle aqui un sufijo segundo producia
      // "4 años anios" en el subtitulo.
      sub.textContent = `${b.edad} - ${b.sexo === "M" ? "Masculino" : "Femenino"} - ${sede}`;
    }
  },

  _puedeRegistrarSeguimiento(modo) {
    const rol = PageGuard.leerRol();
    if (modo === "kit") return puedeAcceder("educativo", rol);
    return puedeAcceder("salud", rol) || puedeAcceder("social", rol);
  },

  _enlazarRegistrosSeguimiento() {
    document.querySelectorAll("[data-registro]").forEach((boton) => {
      boton.onclick = () => this._abrirRegistroSeguimiento(boton.dataset.registro);
    });
    const form = document.getElementById("formRegistroSeguimiento");
    if (form) form.onsubmit = (evento) => this._guardarRegistroSeguimiento(evento);
    const cerrar = document.getElementById("btnCerrarRegistroSeguimiento");
    if (cerrar) cerrar.onclick = () => this._cerrarRegistroSeguimiento();
    const cancelar = document.getElementById("btnCancelarRegistroSeguimiento");
    if (cancelar) cancelar.onclick = () => this._cerrarRegistroSeguimiento();
    const modal = document.getElementById("modalRegistroSeguimiento");
    if (modal) {
      modal.onclick = (evento) => {
        if (evento.target === modal) this._cerrarRegistroSeguimiento();
      };
    }
    if (!this._escapeRegistroBound) {
      this._escapeRegistroBound = true;
      document.addEventListener("keydown", (evento) => {
        if (evento.key !== "Escape") return;
        const abierto = document.getElementById("modalRegistroSeguimiento");
        if (!abierto?.classList.contains("open")) return;
        evento.preventDefault();
        evento.stopPropagation();
        this._cerrarRegistroSeguimiento();
      }, true);
    }
    if (!this._anularDelegateBound) {
      this._anularDelegateBound = true;
      document.addEventListener("click", (evento) => {
        const boton = evento.target.closest?.("[data-anular-id]");
        if (!boton) return;
        evento.preventDefault();
        void this._abrirAnulacion(
          boton.dataset.anularTabla,
          boton.dataset.anularId,
          boton.dataset.anularResumen || "",
          boton.dataset.anularInscripcion || ""
        );
      });
    }
  },

  _abrirRegistroSeguimiento(modo) {
    if (!this.isEditing) {
      ToastView.show("Modo lectura", "Activa Editar Datos para registrar un seguimiento.", "warning");
      return;
    }
    if (this._hayCambiosSinGuardar()) {
      ToastView.show(
        "Cambios sin guardar",
        "Guarda o descarta los cambios de la ficha antes de registrar un seguimiento.",
        "warning"
      );
      return;
    }
    const b = this._usuarioActual;
    if (!b?._inscripcionId) {
      ToastView.show("Sin inscripción", "El usuario no tiene una inscripción activa.", "warning");
      return;
    }
    if (b.estado === "Inactivo" || b.estado === "Retirado") return;
    if (!this._puedeRegistrarSeguimiento(modo)) return;

    const modal = document.getElementById("modalRegistroSeguimiento");
    const form = document.getElementById("formRegistroSeguimiento");
    if (!modal || !form) return;

    this._modoRegistro = modo;
    this._focoRegistro = document.activeElement;
    form.reset();
    const hoy = new Date().toISOString().slice(0, 10);
    const fecha = document.getElementById("regSegFecha");
    if (fecha) {
      fecha.value = hoy;
      fecha.max = hoy;
    }
    const responsable = document.getElementById("regSegResponsable");
    if (responsable) responsable.value = actorLocal().nombre;
    const titulos = { orientacion: "Registrar orientación", canasta: "Registrar canasta", kit: "Registrar kit" };
    document.getElementById("regSegTitle").textContent = titulos[modo] || "Registrar seguimiento";
    document.querySelectorAll("[data-regseg-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.regsegPanel !== modo;
    });
    // Solo el campo visible puede ser obligatorio: los paneles ocultos no
    // deben bloquear el submit del formulario.
    ["regSegTema", "regSegMotivo"].forEach((id) => {
      const campo = document.getElementById(id);
      if (campo) campo.required = false;
    });
    const requerido = modo === "orientacion" ? "regSegTema" : (modo === "canasta" ? "regSegMotivo" : null);
    if (requerido) {
      const campo = document.getElementById(requerido);
      if (campo) campo.required = true;
    }
    const feedback = document.getElementById("regSegFeedback");
    if (feedback) {
      feedback.textContent = "";
      feedback.removeAttribute("data-ok");
    }

    modal.removeAttribute("inert");
    modal.setAttribute("aria-hidden", "false");
    modal.classList.add("open", "active", "is-visible");
    document.body.style.overflow = "hidden";
    const primero = modo === "orientacion" ? "regSegTema" : (modo === "canasta" ? "regSegTipoCanasta" : "regSegTipoKit");
    setTimeout(() => document.getElementById(primero)?.focus(), 60);
  },

  async _abrirAnulacion(tabla, id, resumen, inscripcionId) {
    if (!this.isEditing) {
      ToastView.show("Modo lectura", "Activa Editar Datos para anular un registro.", "warning");
      return;
    }
    if (this._hayCambiosSinGuardar()) {
      ToastView.show(
        "Cambios sin guardar",
        "Guarda o descarta los cambios de la ficha antes de anular un registro.",
        "warning"
      );
      return;
    }
    const modo = tabla === "atencion_usuario"
      ? "orientacion"
      : (tabla === "canasta_alimentaria" ? "canasta" : "kit");
    if (!this._puedeRegistrarSeguimiento(modo)) return;

    const motivo = await confirmar({
      titulo: "Anular registro",
      mensaje: `Se anulará «${resumen}». El registro quedará en el historial con el motivo.`,
      confirmar: "Anular",
      cancelar: "Cancelar",
      peligro: true,
      campo: {
        etiqueta: "Motivo de anulación",
        placeholder: "Ej. Se registró el kit equivocado",
      },
    });
    if (!motivo) return;

    const ok = await anularRegistro(tabla, id, motivo, inscripcionId || this._usuarioActual?._inscripcionId || "");
    if (!ok) return;
    ToastView.show("Registro anulado", "El campo muestra ahora el registro activo anterior.", "success");
    this.isEditing = false;
    document.body.classList.remove("pdi-editando");
    this._pidHidratado = null;
    await this._hidratarExpediente(this._usuarioActual);
  },

  _cerrarRegistroSeguimiento() {
    const modal = document.getElementById("modalRegistroSeguimiento");
    if (!modal) return;
    moverFocoFueraDeModal(document, modal, this._focoRegistro);
    this._focoRegistro = null;
    this._modoRegistro = "";
    modal.setAttribute("inert", "");
    modal.setAttribute("aria-hidden", "true");
    modal.classList.remove("open", "active", "is-visible");
    document.body.style.overflow = "";
  },

  async _guardarRegistroSeguimiento(evento) {
    evento.preventDefault();
    const feedback = document.getElementById("regSegFeedback");
    if (!this.isEditing) {
      if (feedback) feedback.textContent = "Activa Editar Datos antes de guardar un seguimiento.";
      return;
    }
    if (this._hayCambiosSinGuardar()) {
      if (feedback) feedback.textContent = "Guarda o descarta los cambios de la ficha antes de registrar un seguimiento.";
      return;
    }
    const b = this._usuarioActual;
    const modo = this._modoRegistro || document.getElementById("regSegModo")?.value || "";
    const form = document.getElementById("formRegistroSeguimiento");
    if (!b?._inscripcionId || !modo) return;
    if (form && !form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const hoy = new Date().toISOString().slice(0, 10);
    const fecha = document.getElementById("regSegFecha")?.value || "";
    if (!fecha || fecha > hoy) {
      if (feedback) feedback.textContent = "La fecha no puede ser futura.";
      return;
    }

    const boton = document.getElementById("btnGuardarRegistroSeguimiento");
    const texto = boton?.textContent;
    if (boton) {
      boton.disabled = true;
      boton.textContent = "Guardando…";
    }
    if (feedback) {
      feedback.textContent = "";
      feedback.removeAttribute("data-ok");
    }

    let guardado = false;
    try {
      if (modo === "orientacion") {
        guardado = await registrarOrientacion(b._inscripcionId, {
          fecha,
          tema: document.getElementById("regSegTema")?.value || "",
          dirigidaA: document.getElementById("regSegDirigidaA")?.value || "Responsable",
          observacion: document.getElementById("regSegObservacion")?.value || "",
        });
      } else if (modo === "canasta") {
        guardado = await registrarCanasta(b._inscripcionId, {
          fecha,
          tipoCanasta: document.getElementById("regSegTipoCanasta")?.value || "",
          motivo: document.getElementById("regSegMotivo")?.value || "",
        });
      } else if (modo === "kit") {
        guardado = await registrarEntregaMaterial(b._inscripcionId, {
          fecha,
          tipo: document.getElementById("regSegTipoKit")?.value || "",
          detalle: document.getElementById("regSegDetalle")?.value || "",
        });
      }
    } finally {
      if (boton) {
        boton.disabled = false;
        boton.textContent = texto || "Guardar registro";
      }
    }

    if (!guardado) {
      if (feedback) feedback.textContent = "No se pudo guardar. Revisa la conexión e inténtalo de nuevo.";
      return;
    }

    this._cerrarRegistroSeguimiento();
    ToastView.show("Registro guardado", "El expediente se actualizó con el nuevo registro.", "success");
    // El registro ya está confirmado y no había cambios de ficha pendientes:
    // se sale de edición para que el repintado muestre el dato nuevo.
    this.isEditing = false;
    document.body.classList.remove("pdi-editando");
    this._pidHidratado = null;
    await this._hidratarExpediente(b);
  },

  _pintarBotones() {
    const editBtn = document.getElementById("btnToggleEditExp");
    const saveBtn = document.getElementById("btnSaveExpChanges");
    const delBtn = document.getElementById("btnDeleteBeneficiario");
    const reBtn = document.getElementById("btnReactivarBeneficiario");

    const b = this._usuarioActual
      || BeneficiarioModel.getById(this._id)
      || BeneficiarioModel.getRetiradoById(this._id);
    const inactivo = this._esArchivo
      || b?.estado === "Inactivo"
      || b?.estado === "Retirado";

    if (editBtn) {
      editBtn.style.display = inactivo ? "none" : "inline-flex";
      editBtn.classList.remove("danger");
      editBtn.innerHTML = `
        ${iconHtml("accion.editar", { size: 15 })}
        <span>Editar Datos</span>`;
    }
    if (saveBtn) saveBtn.style.display = "none";
    if (delBtn) delBtn.style.display = !inactivo && this._rolEsDirectivo() ? "inline-flex" : "none";
    if (reBtn) reBtn.style.display = inactivo && this._rolEsDirectivo() ? "inline-flex" : "none";

    const rol = PageGuard.leerRol();
    const puedeSalud = puedeAcceder("salud", rol) || puedeAcceder("social", rol);
    const puedeEducativo = puedeAcceder("educativo", rol);
    const mostrar = (modo, permitido) => {
      document.querySelectorAll(`[data-registro="${modo}"]`).forEach((boton) => {
        boton.style.display = !inactivo && permitido ? "" : "none";
      });
    };
    mostrar("canasta", puedeSalud);
    mostrar("orientacion", puedeSalud);
    mostrar("kit", puedeEducativo);

    const acciones = document.querySelector(".expediente-page-actions");
    if (acciones) {
      acciones.style.display = this._enDrawer && inactivo ? "none" : "";
    }
  },

  _rolEsDirectivo() {
    const rol = PageGuard.leerRol();
    return rol === "coord" || rol === "admin";
  },

  /**
   * Recorre el padron en su orden natural. Va con pushState y no con replaceState
   * porque pasar de usuario a usuario si es un paso por el que se quiere volver con
   * el boton atras, a diferencia de cambiar un filtro.
   *
   * Recorre el padron entero, no el subconjunto que se estaba viendo en el
   * padron: la pagina no sabe que filtros tenia aplicados, y adivinarlo
   * produciria saltos que el usuario no pidio. Si algun dia hace falta, el
   * lugar es pasar los filtros aplicados en el enlace, no suponerlos aqui.
   */
  desplazar(direccion) {
    return this._desplazar(direccion);
  },

  _desplazar(direccion) {
    let idActual = this._id;
    if (idActual === null || idActual === undefined) {
      const params = new URLSearchParams(window.location.search);
      const paramId = params.get("id");
      if (paramId) {
        idActual = Number(paramId);
      } else {
        const paramCod = params.get("codigo");
        if (paramCod) {
          const usuarioCod = BeneficiarioModel.getByCodigo(paramCod);
          if (usuarioCod) idActual = usuarioCod.id;
        }
      }
    }
    if (!idActual) {
      const elCod = document.getElementById("expCodigo");
      if (elCod && elCod.value) {
        const usuarioDom = BeneficiarioModel.getByCodigo(elCod.value);
        if (usuarioDom) idActual = usuarioDom.id;
      }
    }
    if (!idActual) return;

    let lista = BeneficiarioModel.getAll();
    if (this._enDrawer) {
      const filtrada = window.PDI?.BeneficiariosView?._filteredBeneficiarios;
      if (Array.isArray(filtrada) && filtrada.length) lista = filtrada;
    }
    if (!Array.isArray(lista) || !lista.length) {
      lista = BeneficiarioModel.init();
    }
    if (!Array.isArray(lista) || !lista.length) return;

    const indice = lista.findIndex(b => Number(b.id) === Number(idActual));
    if (indice === -1) return;

    if (direccion === -1 && indice <= 0) return;
    if (direccion === 1 && indice >= lista.length - 1) return;

    const destino = lista[indice + direccion];
    if (!destino) return;

    this.isEditing = false;
    if (this._enDrawer) {
      const href = window.PDI?.BeneficiariosView?._urlExpediente?.(destino)
        || `/expediente?id=${encodeURIComponent(destino.id)}`;
      this.abrirEnDrawer(href, null);
      return;
    }
    this._id = destino.id;
    this._obtenerFiltros().anadir({ id: destino.id }, () => this.render());
    this.render();
    window.scrollTo(0, 0);
  },

  _pintarPosicion() {
    let lista = BeneficiarioModel.getAll();
    if (this._enDrawer) {
      const filtrada = window.PDI?.BeneficiariosView?._filteredBeneficiarios;
      if (Array.isArray(filtrada) && filtrada.length) lista = filtrada;
    }
    if (!Array.isArray(lista) || !lista.length) {
      lista = BeneficiarioModel.init();
    }
    let idActual = this._id;
    if (idActual === null || idActual === undefined) {
      const params = new URLSearchParams(window.location.search);
      const paramId = params.get("id");
      if (paramId) idActual = Number(paramId);
    }

    const indice = lista.findIndex(b => Number(b.id) === Number(idActual));
    const total = lista.length;

    const prev = document.getElementById("expPrevBtn");
    const next = document.getElementById("expNextBtn");
    if (prev) {
      const deshabilitado = indice <= 0;
      prev.disabled = deshabilitado;
      prev.classList.toggle("is-disabled", deshabilitado);
      prev.setAttribute("aria-disabled", deshabilitado ? "true" : "false");
      prev.title = !deshabilitado
        ? `Expediente ${indice} de ${total}: ${lista[indice - 1].nombres} ${lista[indice - 1].apellidos}`
        : "Primer expediente del padrón (sin anteriores)";
      prev.onclick = (e) => {
        if (e) e.preventDefault();
        if (deshabilitado) return;
        this._desplazar(-1);
      };
    }
    if (next) {
      const deshabilitado = indice === -1 || indice >= total - 1;
      next.disabled = deshabilitado;
      next.classList.toggle("is-disabled", deshabilitado);
      next.setAttribute("aria-disabled", deshabilitado ? "true" : "false");
      next.title = !deshabilitado
        ? `Expediente ${indice + 2} de ${total}: ${lista[indice + 1].nombres} ${lista[indice + 1].apellidos}`
        : "Último expediente del padrón (sin siguientes)";
      next.onclick = (e) => {
        if (e) e.preventDefault();
        if (deshabilitado) return;
        this._desplazar(1);
      };
    }
  },

  // --- secciones ------------------------------------------------------------

  /** Coordinación y Admin ven todo; el resto, solo área + sede. */
  _puedeVerTrazabilidad(b) {
    return puedeVerExpediente(b);
  },

  _pintarTrazabilidad(b) {
    const boton = document.getElementById("tabBtn-trazabilidad");
    const permitido = this._puedeVerTrazabilidad(b);
    if (boton) boton.style.display = permitido ? "" : "none";

    const aviso = document.getElementById("expTrazAviso");
    if (aviso) {
      aviso.style.display = permitido && b?._trazVencida ? "block" : "none";
      aviso.textContent = "Copia local antigua: los datos pueden estar desactualizados. Guardar está desactivado hasta reconectar.";
    }
    if (!permitido) return;

    const autor = (nombre, id, rol) => [nombre || id || 'No registrado', rol ? `(${rol})` : ''].filter(Boolean).join(' ');
    this._set("expTrazCreadoPor", autor(b?.creadoPorNombre, b?.creadoPorId, b?.creadoPorRol));
    this._set("expTrazCreadoFecha", b?.creadoEl || "No registrado");
    this._set("expTrazActualizadoPor", autor(b?.actualizadoPorNombre, b?.actualizadoPorId, b?.actualizadoPorRol));
    this._set("expTrazActualizadoFecha", b?.actualizadoEl || "No registrado");
    this._set("expTrazEstado", b?.estado || "No registrado");
    this._set("expTrazBajaFecha", b?.fechaBaja || "No registrado");
    this._set("expTrazBajaPor", autor(b?.dadoBajaPorNombre, '', b?.dadoBajaPorRol));
    this._set("expTrazBajaMotivo", b?.motivoBaja || "No registrado");
    this._set("expTrazReactivacionFecha", b?.fechaReactivacion || "No registrado");
    this._set("expTrazReactivadoPor", autor(b?.reactivadoPorNombre, '', b?.reactivadoPorRol));
    this._set("expTrazReactivacionMotivo", b?.motivoReactivacion || "No registrado");
  },

  /** Asigna un valor a un campo, o "-" si el dato no existe. */
  _set(id, valor) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === "INPUT") el.value = valor || "-";
    else el.textContent = valor || "-";
  },

  _cacheFotos: new Map(),

  _precargarFoto(url) {
    if (!url || typeof Image === "undefined" || this._cacheFotos.has(url)) return;
    if (this._cacheFotos.size >= 40) {
      const primera = this._cacheFotos.keys().next().value;
      if (primera !== undefined) this._cacheFotos.delete(primera);
    }
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    this._cacheFotos.set(url, img);
  },

  _pintarIdentidad(b) {
    const marco = document.getElementById("expChildPhotoFrame");
    if (marco) {
      if (b.fotoUrl) {
        this._precargarFoto(b.fotoUrl);
        marco.innerHTML = `<img src="${escapar(b.fotoUrl)}" alt="Foto de ${escapar(b.nombres)}" decoding="async" fetchpriority="high">`;
      } else {
        marco.innerHTML = portadaInfantil(b);
      }
    }
    this._set("expPhotoName", `${b.nombres} ${b.apellidos}`);
    this._set("expPhotoCode", b.codigo);
    this._set("expPhotoMeta", `${b.edad} - ${b.sexo === "M" ? "Masculino" : "Femenino"} - ${b.sede ? `Sede ${b.sede}` : "Sin sede asignada"}`);

    // La foto se guarda en cuanto se elige, sin pasar por Guardar Cambios: es un
    // archivo, no un campo, y el guardado de datos no tiene por que arrastrarlo.
    const actualizarFoto = document.getElementById("expDrawerFotoActualizar");
    if (actualizarFoto) {
      actualizarFoto.onclick = () => document.getElementById("childPhotoInput")?.click();
    }

    const input = document.getElementById("childPhotoInput");
    if (input) {
      input.onchange = async (e) => {
        const archivo = e.target.files && e.target.files[0];
        if (!archivo) return;
        const anterior = b.fotoUrl;
        try {
          b.fotoUrl = await comprimirImagen(archivo, "perfil");
        } catch (err) {
          input.value = "";
          ToastView.show("Imagen no válida", err?.message || "No se pudo procesar la imagen.", "error");
          return;
        }
        const guardado = await BeneficiarioModel.updateConfirmado(b.id, b, actorLocal());
        if (!guardado) {
          // La nube rechazó la foto: se conserva la anterior y db.js ya avisó.
          b.fotoUrl = anterior;
          return;
        }
        this._precargarFoto(b.fotoUrl);
        if (marco) {
          marco.innerHTML = `<img src="${escapar(b.fotoUrl)}" alt="Foto de ${escapar(b.nombres)}" decoding="async" fetchpriority="high">`;
        }

        if (this._enDrawer) { this._pintarIdentidadDrawer(b);
        }
      };
    }

    this._set("expCodigo", b.codigo);
    this._set("expNombres", b.nombres);
    this._set("expApellidos", b.apellidos);
    this._set("expDni", b.dni);
    this._set("expFechaNac", b.fechaNacimiento || "");
    // La edad nunca se escribe a mano: sale del calculo. El sexo vive en el
    // desplegable, con el mismo control que usa el formulario de alta.
    this._set("expEdad", b.edad || "");
    this._set("expEdadSexo", `${b.edad} / ${b.sexo}`);
    // El estado del carnet sale del dato, no de un "Usuario Activo" fijo.
    const estadoCarnet = b.estado || "Sin estado";
    const tonoCarnet = estadoCarnet === "Activo" ? "ok" : (estadoCarnet === "En Pausa" ? "warn" : "idle");
    const estadoCarnetEl = document.getElementById("expPhotoStatus");
    if (estadoCarnetEl) estadoCarnetEl.className = `status-mark status-mark--${tonoCarnet}`;
    const estadoCarnetTexto = document.getElementById("expPhotoStatusText");
    if (estadoCarnetTexto) estadoCarnetTexto.textContent = estadoCarnet;
    const selSexo = document.getElementById("expSexo");
    if (selSexo) selSexo.value = b.sexo === "F" ? "Femenino (F)" : "Masculino (M)";
    // El sexo es un dato del alta: display-only en el expediente (desplegable
    // bloqueado de siempre), asi que aqui no se toca al guardar.

    this._set("expDireccion", b.direccion || "No registrada");
    // La referencia no se imprime como texto en el campo: se deja vacia con su
    // placeholder ("Sin referencia adicional"), para que el dato guardado no
    // arrastre leyendas escritas como si fueran datos. Va a mano y no con _set,
    // porque ese helper reemplaza el vacio por "-" y taparia el placeholder.
    // En vista la leyenda se muestra como valor por omision (con tinta de
    // dato normal); al entrar a edicion el ciclo la cambia por vacio y
    // placeholder, y al salir vuelve sin haberse guardado nunca.
    const inputReferencia = document.getElementById("expReferencia");
    if (inputReferencia) inputReferencia.value = b.referencia || LEYENDA_SIN_REFERENCIA;

    // Distrito y Sede bajan a un desplegable con las mismas sedes de la ficha
    // de inscripcion. Si la sede del usuario no esta en la lista (alta con sede
    // vieja o borrada) se agrega como opcion propia, para no mostrar mentiras.
    const selDistritoSede = document.getElementById("expDistritoSede");
    if (selDistritoSede) {
      const valorDS = `${b.distrito || ""} - ${b.sede || ""}`;
      if (b.sede && ![...selDistritoSede.options].some(o => o.value === valorDS)) {
        selDistritoSede.add(new Option(`${b.distrito || "Sin distrito"}: ${b.sede}`, valorDS));
      }
      selDistritoSede.value = valorDS;
    }
    this._set("expSede", (b.distrito || b.sede)
      ? `${b.distrito || "Sin distrito"} - Sede ${b.sede || "Sin sede"}`
      : "No registrado");

    // Exoneracion: desplegable con las 3 escalas de la ficha de inscripcion.
    // El dato guardado puede traer nomenclatura vieja ("50% (Aporte Reducido)",
    // cortos tipo "100%"), asi que se normaliza a la escala completa antes de
    // pintar; un valor desconocido se conserva tal cual con su propia opcion.
    const txtExon = String(b.exoneracionAporte || "");
    let valorExon = "";
    if (txtExon.includes("100%")) valorExon = "100% (Exonerado Vulnerabilidad Extrema)";
    else if (txtExon.includes("50%")) valorExon = "50% (Semi-exonerado)";
    else if (txtExon.includes("0%")) valorExon = "0% (Aporte Ordinario)";
    else if (txtExon) valorExon = txtExon;
    seleccionarValor("expExoneracion", valorExon || "No registrado");

    // Modalidad y estrategia: los dos desplegables del alta que antes no
    // llegaban al expediente. Se pintan con el mismo catalogo compartido.
    seleccionarValor("expModalidad", b.modalidad || "No registrada");
    // La estrategia son varias: se marcan las casillas de las que trae el
    // usuario y, si el dato viene de una versión anterior, se reconstruye.
    const textoEstrategia = String(b.estrategia || "");
    const derivadas = textoEstrategia.includes("Mixto")
      ? ["Desayuno Infantil", "Casita del Saber"]
      : textoEstrategia.split("+").map((s) => s.trim()).filter(Boolean);
    const estrategias = Array.isArray(b.estrategias) && b.estrategias.length
      ? b.estrategias
      : derivadas;

    // El control puede inicializarse después que esta vista, sobre todo en
    // una navegación interna de Astro. Se deja el valor en el puente global
    // y se intenta pintar: cualquiera de los dos caminos termina mostrándolo.
    window.__pdiEstrategias = window.__pdiEstrategias || {};
    window.__pdiEstrategias["expEstrategia"] = estrategias;
    window.PDI?.EstrategiaMultiSelect?.setValues("expEstrategia", estrategias);
    this._set("expFacilitadora", facilitadoraDe(b));
    const badgeAsp = document.getElementById("expDerivadoAspBadge");
    if (badgeAsp) {
      badgeAsp.style.display = b.derivadoAsp ? "inline-block" : "none";
    }
  },

  _pintarSalud(b) {
    seleccionarValor("expSeguro", b.seguro || "No registrado");
    // El centro de salud y la I.E. no se inventan: si no estan registrados,
    // el campo queda vacio para que se escriba el dato real.
    this._set("expCentroSalud", b.centroSalud || "");
    this._set("expAlergiaDescripcion", b.alergiaDescripcion || "No registrada");
    const entradaAlergia = document.getElementById("expAlergiaDescripcion");
    if (entradaAlergia) {
      const tieneAlergia = b.alergiaDescripcion && b.alergiaDescripcion.toLowerCase() !== "ninguna";
      entradaAlergia.style.color = tieneAlergia ? "var(--status-danger, #ef4444)" : "var(--text-main)";
      entradaAlergia.style.fontWeight = tieneAlergia ? "700" : "500";
    }
    seleccionarValor("expAlergiaTipo", b.alergiaTipo || "No registrada");
    seleccionarValor("expAlergiaSeveridad", b.alergiaSeveridad || "No registrada");
    this._refrescarGravedadAlergia();
    // Peso, talla y hemoglobina son numeros, no una cadena compuesta: se
    // editan con su unidad en la etiqueta y se guardan como numero.
    escribirNumero("expPeso", b.peso);
    escribirNumero("expTalla", b.talla);
    escribirNumero("expHb", b.hb);
    this._set("expEstadoHb", b.anemia || "Sin tamizaje");
    this._set(
      "expCanasta",
      b.canastaEntregada === true
        ? (b.canastaDetalle ? `Entregada · ${b.canastaDetalle}` : "Entregada (Canasta Nutricional)")
        : "No registrado"
    );
    this._set(
      "expOrientacion",
      b.orientacionDetalle ? `Completada · ${b.orientacionDetalle}` : "No registrada"
    );
  },

  /** Historial breve bajo cada campo; la fuente es la tabla, no un contador. */
  _pintarHistorialRegistros(b) {
    const pintar = (id, filas, tabla, modo, formato) => {
      const detalle = document.getElementById(id);
      if (!detalle) return;
      const items = Array.isArray(filas) ? filas.filter(Boolean).slice(0, 8) : [];
      const lista = detalle.querySelector("ul");
      if (!items.length) {
        detalle.hidden = true;
        if (lista) lista.innerHTML = "";
        return;
      }
      detalle.hidden = false;
      if (!lista) return;
      const puedeAnular = this._puedeRegistrarSeguimiento(modo);
      lista.innerHTML = items.map((fila) => {
        const texto = formato(fila);
        const anulado = fila.activo === false;
        const motivo = anulado && fila.motivo_anulacion
          ? `<span class="exp-record-reason">${escapar(fila.motivo_anulacion)}</span>`
          : "";
        const boton = !anulado && puedeAnular && fila.id
          ? `<button type="button" class="exp-record-annul"
              data-anular-tabla="${tabla}"
              data-anular-id="${escapar(String(fila.id))}"
              data-anular-inscripcion="${escapar(String(fila.inscripcion_id || ""))}"
              data-anular-resumen="${escapar(texto)}">Anular</button>`
          : "";
        return `<li class="${anulado ? "is-anulado" : ""}">
          <span class="exp-record-text">${escapar(texto)}</span>
          ${anulado ? '<span class="exp-record-badge">Anulado</span>' : ""}
          ${motivo}
          ${boton}
        </li>`;
      }).join("");
    };

    const fecha = (valor) => String(valor || "").slice(0, 10);
    pintar("expCanastaHistorial", b.canastas, "canasta_alimentaria", "canasta", (f) =>
      [fecha(f.fecha), f.tipo_canasta, f.motivo, f.entregado_por_nombre].filter(Boolean).join(" · "));
    pintar("expOrientacionHistorial", b.orientaciones, "atencion_usuario", "orientacion", (f) =>
      [fecha(f.fecha), f.tema_tratado, f.dirigida_a, f.observacion].filter(Boolean).join(" · "));
    pintar("expKitsHistorial", b.entregasMaterial, "entrega_material", "kit", (f) =>
      [fecha(f.fecha), f.tipo, f.detalle, f.entregado_por_nombre].filter(Boolean).join(" · "));
  },

  /** La gravedad solo se pide cuando hay una alergia que gravedar. */
  _refrescarGravedadAlergia() {
    const select = document.getElementById("expAlergiaSeveridad");
    if (!select) return;
    const entrada = document.getElementById("expAlergiaDescripcion");
    const descripcion = descripcionAlergia(entrada ? entrada.value : "");
    select.disabled = !(this.isEditing && descripcion);
  },

  _pintarEscolaridad(b) {
    const grado = String(b.grado || "");
    const nivel = b.nivelEducativo
      || (grado.includes("Prim") ? "Primaria" : grado.includes("Secund") ? "Secundaria" : "Inicial");
    seleccionarValor("expNivelEducativo", nivel);
    // El grado es un desplegable: se repinta con la lista del nivel antes de
    // seleccionar, o el navegador no encontraria la opcion guardada.
    pintarGrados(document.getElementById("expGrado"), nivel, grado);
    this._set("expColegio", b.colegio || "");
    this._set("expAsistencia", b.asistencia || "No registrado");
    this._set("expKits", b.kits || "No registrado");
  },

  _pintarEntornoFamiliar(b) {
    // `expApoderado` no existe en el marcado actual: el nombre vive en
    // `expApoderadoNombre`. Cada campo se pinta por separado y sin inventar
    // el parentesco ni el DNI cuando faltan.
    this._set("expApoderadoNombre", b.apoderado || "No registrado");
    seleccionarValor("expApoderadoParentesco", b.parentesco || "No registrado");
    seleccionarValor("expApoderadoSexo", b.sexoApoderado || "");
    this._set("expApoderadoDni", b.apoderadoDni || "-");
    this._set("expTelefono", b.telefono || "-");
    this._set("expApoderadoTel", b.telefono || "-");
    this._set("expTelefonoAlt", b.telefonoAlt || "No registrado");
    this._set("expRetiro", b.retiroAutorizado || (b.apoderado ? `${b.apoderado} (Apoderado Principal)` : "No registrado"));

    // Persona que Realizó la Inscripción (Ficha A1 - Bloque III)
    const inscribe = b.personaInscribe || null;
    const esMismo = !inscribe || inscribe.mismoApoderado !== false;
    const badgeMismo = document.getElementById("expInscribeEsMismoBadge");
    if (badgeMismo) {
      badgeMismo.textContent = esMismo ? "Mismo Apoderado Titular" : "Tercero / Familiar";
      badgeMismo.style.background = esMismo ? "var(--surface-2)" : "var(--status-approved-bg)";
      badgeMismo.style.color = esMismo ? "var(--text-muted)" : "var(--status-approved)";
    }
    this._set("expInscribeNombre", (inscribe && !esMismo && inscribe.nombre) ? inscribe.nombre : b.apoderado);
    this._set("expInscribeDni", (inscribe && !esMismo && inscribe.dni) ? inscribe.dni : (b.apoderadoDni || "-"));
    this._set("expInscribeParentesco", (inscribe && !esMismo && inscribe.parentesco) ? inscribe.parentesco : (b.parentesco || "Apoderado(a)"));
    this._set("expInscribeTelefono", (inscribe && !esMismo && inscribe.telefono) ? inscribe.telefono : (b.telefono || "-"));

    this._pintarRetiro(b);
  },

  /**
   * Padron de retiro autorizado.
   *
   * En vista son tarjetas de lectura. En edicion se convierten en los mismos
   * campos del alta (nombre, DNI, parentesco y telefono): antes una persona
   * autorizada no se podia corregir sin volver a inscribir al usuario.
   */
  _pintarRetiro(b) {
    const contenedor = document.getElementById("expRetiroPadronContainer");
    if (!contenedor) return;

    // Si no hay ninguno, se muestra el apoderado principal: un expediente sin
    // ninguna persona autorizada deja un hueco en el control de retiro seguro.
    const lista = (b.retiroPadron && b.retiroPadron.length > 0)
      ? b.retiroPadron
      : [{ nombre: b.apoderado || "No registrado", dni: b.apoderadoDni || "", parentesco: b.parentesco || "No registrado", telefono: b.telefono || "", fotoUrl: "" }];
    if (this.isEditing && (!Array.isArray(b.retiroPadron) || b.retiroPadron.length === 0)) {
      b.retiroPadron = lista;
    }
    contenedor.classList.toggle("retiro-padron-grid--editing", this.isEditing);
    const addBtn = document.getElementById("btnAgregarRetiro");
    if (addBtn) addBtn.style.display = this.isEditing && lista.length < 2 ? "inline-flex" : "none";

    if (this.isEditing) {
      contenedor.innerHTML = lista.map((p, idx) => `
        <div class="retiro-person-card retiro-person-card--editing" data-retiro-card="${idx}">
          <div class="retiro-person-photo-col">
            <div class="retiro-person-photo" data-retiro-foto="${idx}" role="button" tabindex="0"
              title="${p.fotoUrl ? "Ver foto" : "Sin foto"}">
              ${p.fotoUrl ? `<img src="${escapar(p.fotoUrl)}" alt="${escapar(p.nombre)}">` : getAdultAvatarSvg(p.parentesco)}
            </div>
            <div class="retiro-photo-actions" role="group" aria-label="Opciones de foto de la persona autorizada">
              <button type="button" class="retiro-photo-action" data-retiro-accion="ver" data-retiro-idx="${idx}"
                aria-label="Ver foto" title="Ver foto" ${p.fotoUrl ? "" : "disabled"}>
                ${iconHtml("accion.ver", { size: 14 })}
              </button>
              <button type="button" class="retiro-photo-action" data-retiro-accion="cambiar" data-retiro-idx="${idx}"
                aria-label="Cambiar foto" title="Cambiar foto">
                ${iconHtml("accion.foto", { size: 14 })}
              </button>
              <button type="button" class="retiro-photo-action retiro-photo-action--danger" data-retiro-accion="eliminar" data-retiro-idx="${idx}"
                aria-label="Eliminar foto" title="Eliminar foto" ${p.fotoUrl ? "" : "disabled"}>
                ${iconHtml("accion.eliminar", { size: 14 })}
              </button>
            </div>
            <input type="file" accept="image/*" hidden data-retiro-foto-input="${idx}">
          </div>
          <div class="retiro-person-fields">
            <div class="form-group retiro-person-field retiro-person-field--ancho">
              <label for="retiroNombre${idx}">Nombres y Apellidos</label>
              <input type="text" class="form-control" id="retiroNombre${idx}" data-retiro-campo="nombre" data-tipo="nombre" maxlength="80"
                value="${escapar(p.nombre || (idx === 0 ? b.apoderado : "") || "")}">
            </div>
            <div class="form-group retiro-person-field">
              <label for="retiroDni${idx}">DNI</label>
              <input type="text" class="form-control" id="retiroDni${idx}" data-retiro-campo="dni" data-tipo="dni" maxlength="8" inputmode="numeric"
                placeholder="8 dígitos" value="${escapar(String(p.dni || "").replace(/\D/g, "").slice(0, 8))}">
            </div>
            <div class="form-group retiro-person-field">
              <label for="retiroParentesco${idx}">Parentesco</label>
              <select class="form-control" id="retiroParentesco${idx}" data-retiro-campo="parentesco">
                ${opcionesParentescoHtml(p.parentesco)}
              </select>
            </div>
            <div class="form-group retiro-person-field">
              <label for="retiroTelefono${idx}">Teléfono</label>
              <input type="text" class="form-control" id="retiroTelefono${idx}" data-retiro-campo="telefono" data-tipo="telefono" maxlength="9" inputmode="numeric"
                value="${escapar(String(p.telefono || "").replace(/\D/g, "").slice(0, 9))}">
            </div>
          </div>
        </div>
      `).join("");
      // Los campos de retiro se dibujan ahora: hay que volver a conectarlos
      // para que el filtro de tipo entre en ellos.
      window.PDI?.TiposCampo?.iniciarTiposCampo?.();
      this._enlazarFotosRetiro(b);
      return;
    }

    contenedor.innerHTML = lista.map((p, idx) => `
      <div class="retiro-person-card">
        <div class="retiro-person-photo" data-retiro-foto="${idx}"
          role="${p.fotoUrl ? "button" : "img"}" tabindex="${p.fotoUrl ? "0" : "-1"}"
          title="${p.fotoUrl ? "Ver foto" : "Sin foto"}">
          ${p.fotoUrl ? `<img src="${escapar(p.fotoUrl)}" alt="${escapar(p.nombre)}">` : getAdultAvatarSvg(p.parentesco)}
        </div>
        <strong class="retiro-person-name">${escapar(p.nombre || (idx === 0 ? b.apoderado : "") || "")}</strong>
        <span class="retiro-person-dni">DNI ${escapar(p.dni)}</span>
        <span class="chip">${escapar(p.parentesco)}</span>
        <span class="retiro-person-phone">${iconHtml("comunicacion.llamar", { size: 12 })}Tel: ${escapar(p.telefono || "-")}</span>
      </div>
    `).join("");
    this._enlazarFotosRetiro(b);
  },

  _enlazarFotosRetiro(b) {
    const cont = document.getElementById("expRetiroPadronContainer");
    if (!cont) return;

    const abrir = (idx) => {
      const p = b.retiroPadron?.[idx];
      if (p?.fotoUrl) this._abrirLightbox(p.fotoUrl, `Foto de ${p.nombre || "persona autorizada"}`);
    };

    cont.onclick = (evento) => {
      const accion = evento.target.closest("[data-retiro-accion]");
      if (accion) {
        evento.preventDefault();
        const idx = Number(accion.dataset.retiroIdx);
        const tipo = accion.dataset.retiroAccion;
        this._sincronizarRetiroDom(b);
        const p = b.retiroPadron?.[idx];
        if (!p) return;
        if (tipo === "ver") return abrir(idx);
        if (tipo === "cambiar") {
          cont.querySelector(`[data-retiro-foto-input="${idx}"]`)?.click();
          return;
        }
        if (tipo === "eliminar" && p.fotoUrl) {
          p.fotoUrl = "";
          this._actualizarFotoRetiroDom(b, idx);
        }
        return;
      }
      const foto = evento.target.closest("[data-retiro-foto]");
      if (foto) abrir(Number(foto.dataset.retiroFoto));
    };

    cont.onkeydown = (evento) => {
      if (evento.key !== "Enter" && evento.key !== " ") return;
      const foto = evento.target.closest("[data-retiro-foto]");
      if (!foto) return;
      evento.preventDefault();
      abrir(Number(foto.dataset.retiroFoto));
    };

    cont.querySelectorAll("[data-retiro-foto-input]").forEach((input) => {
      input.onchange = async () => {
        const idx = Number(input.dataset.retiroFotoInput);
        this._sincronizarRetiroDom(b);
        const p = b.retiroPadron?.[idx];
        const archivo = input.files?.[0];
        if (!p || !archivo) return;
        try {
          p.fotoUrl = await comprimirImagen(archivo, "retiro");
          this._actualizarFotoRetiroDom(b, idx);
        } catch (err) {
          ToastView.show("Imagen no válida", err?.message || "No se pudo procesar la imagen.", "error");
        } finally {
          input.value = "";
        }
      };
    });

    const addBtn = document.getElementById("btnAgregarRetiro");
    if (addBtn) addBtn.onclick = () => this._agregarRetiro(b);
  },

  /** Vuelca lo escrito en las tarjetas antes de añadir o quitar una persona. */
  _sincronizarRetiroDom(b) {
    const cont = document.getElementById("expRetiroPadronContainer");
    if (!cont) return;
    const tarjetas = Array.from(cont.querySelectorAll("[data-retiro-card]"));
    b.retiroPadron = tarjetas.map((tarjeta, idx) => ({
      nombre: tarjeta.querySelector('[data-retiro-campo="nombre"]')?.value.trim() || "",
      dni: tarjeta.querySelector('[data-retiro-campo="dni"]')?.value.trim() || "",
      parentesco: tarjeta.querySelector('[data-retiro-campo="parentesco"]')?.value || "",
      telefono: tarjeta.querySelector('[data-retiro-campo="telefono"]')?.value.trim() || "",
      fotoUrl: b.retiroPadron?.[idx]?.fotoUrl || "",
    }));
  },

  _agregarRetiro(b) {
    if (!this.isEditing) return;
    this._sincronizarRetiroDom(b);
    if (!Array.isArray(b.retiroPadron)) b.retiroPadron = [];
    if (b.retiroPadron.length >= 2) return;
    b.retiroPadron.push({ nombre: "", dni: "", parentesco: "Madre", telefono: "", fotoUrl: "" });
    this._pintarRetiro(b);
    const tarjetas = document.querySelectorAll("#expRetiroPadronContainer [data-retiro-card]");
    tarjetas[tarjetas.length - 1]?.querySelector('[data-retiro-campo="nombre"]')?.focus();
  },

  _actualizarFotoRetiroDom(b, idx) {
    const cont = document.getElementById("expRetiroPadronContainer");
    const p = b.retiroPadron?.[idx];
    if (!cont || !p) return;
    const foto = cont.querySelector(`[data-retiro-foto="${idx}"]`);
    if (foto) {
      foto.innerHTML = p.fotoUrl
        ? `<img src="${escapar(p.fotoUrl)}" alt="${escapar(p.nombre)}">`
        : getAdultAvatarSvg(p.parentesco);
    }
    const ver = cont.querySelector(`[data-retiro-accion="ver"][data-retiro-idx="${idx}"]`);
    const eliminar = cont.querySelector(`[data-retiro-accion="eliminar"][data-retiro-idx="${idx}"]`);
    if (ver) ver.disabled = !p.fotoUrl;
    if (eliminar) eliminar.disabled = !p.fotoUrl;
  },

  _pintarConsentimiento(b) {
    const cont = document.getElementById("expConsentimientoChecksContainer");
    if (!cont) return;

    const tarjeta = (titulo, desc, norma) => `
      <div class="ley-consent-card">
        <div class="ley-card-header">
          <div class="ley-card-title">
            ${iconHtml("accion.confirmar", { size: 15 })}
            <span>${titulo}</span>
          </div>
        </div>
        <div class="ley-card-desc">${desc}</div>
        <span class="ley-card-art">${norma}</span>
      </div>`;

    cont.innerHTML = `
      <div class="ley-consent-grid">
        ${tarjeta("Evaluación y Seguimiento Social", "Elaboración de historias de vida, encuestas de vulnerabilidad y métricas de impacto socioeconómico.", "Art. 13, num. 5 y 6 Ley N.° 29733")}
        ${tarjeta("Registro Audiovisual Institucional", "Toma de fotografías y videos para memorias anuales, rendición de cuentas e informes a benefactores.", "Art. 13, num. 5 Ley N.° 29733")}
        ${tarjeta("Gestión de Fondos y Sostenibilidad", "Recaudación de aportes, auditorías de donantes y reportes financieros de permanencia del programa.", "Art. 13, num. 5 y 6 Ley N.° 29733")}
        ${tarjeta("Flujo Transfronterizo de Datos", "Transferencia a la entidad cooperante Kinderwerk Lima e.V. (Alemania) con cifrado y medidas de seguridad.", "D.S. N.° 016-2024-JUS")}
      </div>
      <div class="ley-cert-box">
        <div class="ley-cert-icon">
          ${iconHtml("estado.ok", { size: 24 })}
        </div>
        <div class="ley-cert-text">
          <strong>Certificación de Consentimiento Informado Válido</strong><br>
          Otorgado y firmado digitalmente por el apoderado legal: <strong>${escapar(b.apoderado || "No registrado")}</strong> (DNI: <strong>${escapar(b.apoderadoDni || "No registrado")}</strong>). Cumplimiento normativo vigente bajo la <strong>Ley N.° 29733</strong> y el <strong>D.S. N.° 016-2024-JUS</strong>.
        </div>
      </div>`;
  },

  _pintarSocial(b, caso) {
    // El puntaje del caso activo manda; si no tiene evaluación, se usa la
    // evaluación aprobada de la persona. Sin ninguna de las dos no hay dato.
    const puntaje = caso?.vulnerabilidadPuntaje ?? b.vulnerabilidad;
    this._set("expVulnerabilidad", puntaje !== undefined && puntaje !== null && puntaje !== ""
      ? `${puntaje}/100`
      : "No registrado");
    const urgencia = caso?.urgenciaRegistrada ? caso.urgencia : "";
    this._set(
      "expEstadoCasoSocial",
      caso ? `Derivación Activa · Urgencia ${urgencia || "No registrada"}` : "Sin derivación registrada"
    );
    const cont = document.getElementById("expCasoSocialDetail");
    if (!cont) return;

    if (!caso) {
      cont.innerHTML = `
        <div style="background:var(--surface-hover); padding:12px; border-radius:var(--radius-sm); font-size:12px; color:var(--text-muted);">
          Este usuario no tiene una derivación social registrada.
        </div>`;
      const timeElVacio = document.getElementById("expAtencionesTimeline");
      if (timeElVacio) {
        timeElVacio.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted); text-align:center; padding:12px;">Sin atenciones ni visitas domiciliarias registradas.</div>`;
      }
      return;
    }

    const quien = caso.quienDeriva?.nombre
      ? `${caso.quienDeriva.nombre}${caso.quienDeriva.cargo ? ` (${caso.quienDeriva.cargo})` : ""}`
      : "No registrado";
    const telefono = String(caso.quienDeriva?.telefono || "-").replace(/-/g, "") || "-";
    const tipo = caso.tipoProblematica ? caso.tipoProblematica.toUpperCase() : "NO REGISTRADA";
    const soporte = !caso.soporteRegistrado
      ? "No registrado"
      : (caso.soporteFamiliar.tiene
        ? "Sí cuenta con soporte familiar"
        : (caso.soporteFamiliar.detalle ? "No cuenta con soporte: " + caso.soporteFamiliar.detalle : "No cuenta con soporte"));
    const urgenciaTexto = urgencia || "No registrada";
    const urgenciaClase = urgencia === "Alta" ? "danger" : (urgencia === "Media" ? "warn" : "idle");

    cont.innerHTML = `
      <div style="background:var(--surface-2); padding:14px; border-radius:var(--radius-md); border:1px solid var(--border-subtle);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <div>
            <strong style="font-size:13px; color:var(--text-warning);">Derivación Activa: Problemática ${escapar(tipo)}</strong>
            <div style="font-size:11.5px; color:var(--text-dim);">Derivado por: ${escapar(quien)} &bull; Tel: ${escapar(telefono)}</div>
          </div>
          <span class="status-mark status-mark--${urgenciaClase}">
            <span class="status-mark-dot" aria-hidden="true"></span>
            <span>Urgencia: ${escapar(urgenciaTexto)}</span>
          </span>
        </div>
        <div style="font-size:12.5px; color:var(--text-main); margin-bottom:6px;"><strong>Situación Encontrada:</strong> ${escapar(caso.situacionEncontrada || caso.detalle || "No registrada")}</div>
        <div style="font-size:12px; color:var(--text-dim); margin-bottom:4px;"><strong>Acciones Realizadas:</strong> ${escapar(caso.accionesPrevias || "No registradas")}</div>
        <div style="font-size:12px; color:var(--text-dim);"><strong>Soporte Familiar:</strong> ${escapar(soporte)}</div>
      </div>`;

    const timeEl = document.getElementById("expAtencionesTimeline");
    if (timeEl) {
      const eventos = Array.isArray(caso.eventos) ? caso.eventos : [];
      if (eventos.length === 0) {
        timeEl.innerHTML = `<div style="font-size:12.5px; color:var(--text-muted); text-align:center; padding:12px;">El caso social está activo, pero aún no registra atenciones o visitas en el Área Social.</div>`;
      } else {
        timeEl.innerHTML = eventos.map(ev => {
          const isVisita = (ev.tipo || ev.tipo_evento || '').toLowerCase().includes('visita');
          const isDemuna = (ev.tipo || ev.tipo_evento || '').toLowerCase().includes('demuna');
          // Etiqueta de categoria, no estado solido: Chip con tinte y tinta
          // (DESIGN.md). El relleno brillante con blanco daba 2,64:1.
          let chipBg = 'var(--surface-2)';
          let chipInk = 'var(--text-muted)';
          let chipBorder = 'var(--border-subtle)';
          if (isVisita) {
            chipBg = 'var(--chip-green-bg)';
            chipInk = 'var(--text-success)';
            chipBorder = 'var(--gt-green-border)';
          } else if (isDemuna) {
            chipBg = 'var(--chip-red-bg)';
            chipInk = 'var(--text-danger)';
            chipBorder = 'var(--gt-red-border)';
          }

          return `
            <div style="padding:10px 12px; border-bottom:1px solid var(--border-subtle); display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
              <div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                  <span style="font-size:10.5px; font-weight:600; padding:3px 8px; border-radius:var(--radius-sm); background:${chipBg}; color:${chipInk}; border:1px solid ${chipBorder};">
                    ${escapar(ev.tipo || ev.tipo_evento || 'Atención')}
                  </span>
                  <strong style="font-size:12.5px; color:var(--text-main);">${escapar(ev.responsable || 'Personal PDI')}</strong>
                  ${ev.oficio ? `<span style="font-size:11px; color:var(--text-dim); font-family:var(--mono-font);">Ref: ${escapar(ev.oficio)}</span>` : ''}
                </div>
                <div style="font-size:12px; color:var(--text-muted); margin-top:4px; line-height:1.4;">
                  ${escapar(ev.descripcion || 'Sin detalle.')}
                </div>
              </div>
              <span style="font-size:11px; font-family:var(--mono-font); color:var(--text-dim); white-space:nowrap;">
                ${escapar(ev.fecha || '')}
              </span>
            </div>
          `;
        }).join('');
      }
    }
  },

  /**
   * Croquis del domicilio y foto de fachada.
   *
   * El iframe de Google Maps es lo unico del expediente que sale a la red, asi
   * que va en loading="lazy": sin el, abrir un expediente pedia la peticion
   * aunque el usuario no bajara nunca a esa seccion.
   */
  _pintarCroquisYFachada(b) {
    const consulta = encodeURIComponent(`${b.direccion || ""}, ${b.distrito || "Comas"}, Lima, Peru`);
    const hayCoordenadas = b.coordenadas && b.coordenadas.lat && b.coordenadas.lng;
    // La fachada solo se gestiona en edición; en lectura, como mucho, se amplía.
    const puedeGestionar = this.isEditing;

    const iframe = document.getElementById("expGoogleMapIframe");
    const mapaUrl = hayCoordenadas
      ? `https://maps.google.com/maps?q=${b.coordenadas.lat},${b.coordenadas.lng}&t=&z=17&ie=UTF8&iwloc=&output=embed`
      : `https://maps.google.com/maps?q=${consulta}&t=&z=16&ie=UTF8&iwloc=&output=embed`;

    if (iframe) {
      iframe.loading = "lazy";
      // Si ya tiene IntersectionObserver activo, desconectar
      if (this._mapObserver) {
        this._mapObserver.disconnect();
      }
      // Diferir carga de mapa: solo conectar cuando sea visible para no retrasar la renderización inicial
      if ("IntersectionObserver" in window) {
        this._mapObserver = new IntersectionObserver((entries, obs) => {
          entries.forEach(entry => {
            if (entry.isIntersecting) {
              if (iframe.src !== mapaUrl) iframe.src = mapaUrl;
              obs.unobserve(entry.target);
            }
          });
        }, { rootMargin: "100px" });
        this._mapObserver.observe(iframe);
      } else {
        iframe.src = mapaUrl;
      }
    }

    const enlace = document.getElementById("expLinkGoogleMapsNav");
    if (enlace) {
      enlace.href = hayCoordenadas
        ? `https://www.google.com/maps/dir/?api=1&destination=${b.coordenadas.lat},${b.coordenadas.lng}`
        : `https://www.google.com/maps/dir/?api=1&destination=${consulta}`;
      enlace.removeAttribute("aria-disabled");
    }

    const renderizarFachada = (url) => {
      if (!vista) return;
      if (url) {
        this._precargarFoto(url);
        vista.innerHTML = `<img src="${escapar(url)}" alt="Fachada de vivienda de ${escapar(b.nombres)}" decoding="async" fetchpriority="high">`;
      } else {
        vista.innerHTML = `
          <div class="croquis-fachada-placeholder">
            ${iconHtml("nav.inicio", { size: 24 })}
            <span>Sin foto de fachada</span>
            ${puedeGestionar ? '<span style="font-size: 10.5px; color: var(--text-dim);">Clic para agregar</span>' : ""}
          </div>`;
      }
    };

    const vista = document.getElementById("expFachadaPreview");
    const menu = document.getElementById("expFachadaMenu");
    const input = document.getElementById("expFotoFachadaInput");
    if (menu) {
      menu.classList.remove("is-open");
      menu.hidden = true;
    }
    renderizarFachada(b.fotoFachada);

    let menuTimer = null;
    const abrirMenuFachada = () => {
      if (!menu) return;
      clearTimeout(menuTimer);
      menu.hidden = false;
      requestAnimationFrame(() => menu.classList.add("is-open"));
    };
    const cerrarMenuFachada = () => {
      if (!menu) return;
      menu.classList.remove("is-open");
      menuTimer = window.setTimeout(() => {
        if (!menu.classList.contains("is-open")) menu.hidden = true;
      }, 160);
    };
    const alternarMenuFachada = () => {
      if (!menu) return;
      if (menu.hidden || !menu.classList.contains("is-open")) abrirMenuFachada();
      else cerrarMenuFachada();
    };

    if (vista) {
      vista.onclick = (e) => {
        e.stopPropagation();
        const actual = BeneficiarioModel.getById(this._id) || b;
        if (!puedeGestionar) {
          if (actual.fotoFachada) {
            this._abrirLightbox(actual.fotoFachada, `Fachada de vivienda de ${actual.nombres} ${actual.apellidos}`);
          }
          return;
        }
        if (!menu) return;
        const btnVer = menu.querySelector('[data-fachada-accion="ver"]');
        const btnCambiar = menu.querySelector('[data-fachada-accion="cambiar"]');
        const btnEliminar = menu.querySelector('[data-fachada-accion="eliminar"]');
        if (btnVer) btnVer.hidden = !actual.fotoFachada;
        if (btnCambiar) btnCambiar.hidden = false;
        if (btnEliminar) btnEliminar.hidden = !actual.fotoFachada;
        alternarMenuFachada();
      };

      // La fachada es un div con role="button": Enter y Space deben abrir el
      // menú igual que el clic.
      vista.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          vista.click();
        }
      };
    }

    if (menu) {
      menu.onclick = async (e) => {
        const btn = e.target.closest("[data-fachada-accion]");
        if (!btn) return;
        e.stopPropagation();
        const accion = btn.dataset.fachadaAccion;
        cerrarMenuFachada();
        if (!puedeGestionar) return;
        const actual = BeneficiarioModel.getById(this._id) || b;

        if (accion === "ver" && actual.fotoFachada) {
          this._abrirLightbox(actual.fotoFachada, `Fachada de vivienda de ${actual.nombres} ${actual.apellidos}`);
        } else if (accion === "cambiar" && input) {
          input.value = "";
          input.click();
        } else if (accion === "eliminar" && actual.fotoFachada) {
          const anterior = actual.fotoFachada;
          actual.fotoFachada = "";
          const guardado = await BeneficiarioModel.updateConfirmado(actual.id, actual, actorLocal());
          if (!guardado) {
            actual.fotoFachada = anterior;
            return;
          }
          renderizarFachada("");
          ToastView.show("Fachada Eliminada", "La fotografía de fachada fue retirada del expediente.", "info");
        }
      };
    }

    if (!this._fachadaClickFueraBound) {
      this._fachadaClickFueraBound = true;
      document.addEventListener("click", () => {
        const m = document.getElementById("expFachadaMenu");
        if (m) m.hidden = true;
      });
    }

    if (input) {
      input.onchange = async (e) => {
        const archivo = e.target.files && e.target.files[0];
        if (!archivo || !this.isEditing) return;
        const actual = BeneficiarioModel.getById(this._id) || b;
        const anterior = actual.fotoFachada;
        try {
          actual.fotoFachada = await comprimirImagen(archivo, "fachada");
        } catch (err) {
          input.value = "";
          ToastView.show("Imagen no válida", err?.message || "No se pudo procesar la imagen.", "error");
          return;
        }
        const guardado = await BeneficiarioModel.updateConfirmado(actual.id, actual, actorLocal());
        if (!guardado) {
          // La nube rechazó la foto: se conserva la anterior y db.js ya avisó.
          actual.fotoFachada = anterior;
          return;
        }
        renderizarFachada(actual.fotoFachada);
      };
    }
  },

  // --- programas inscritos y edicion ----------------------------------------

  renderProgramasInscritos(serviciosList, isEditing = false) {
    const cont = document.getElementById("expProgramasInscritosContainer");
    if (!cont) return;

    const servicios = Array.isArray(serviciosList) ? serviciosList : [];
    const incluye = (clave) => servicios.some(s => s && s.toLowerCase().includes(clave));

    const programas = [
      {
        nombre: "Desayuno Infantil",
        desc: "Racion matutina balanceada, complemento alimentario y tamizaje antropometrico periodico",
        activo: incluye("aliment") || incluye("nutric") || incluye("desayuno") || incluye("lonchera"),
      },
      {
        nombre: "Servicio Acompanamiento Educativo",
        desc: "Acompanamiento psicopedagogico, tutoria, refuerzo escolar y entrega de kits de utiles",
        activo: incluye("educat") || incluye("acomp") || incluye("casita") || incluye("refuerzo"),
      },
      {
        nombre: "Area Social Pastoral",
        desc: "Acompanamiento espiritual-familiar, soporte socioemocional y visitas de riesgo",
        activo: incluye("pastoral") || incluye("social") || incluye("asp"),
      },
    ];

    cont.innerHTML = programas.map(p => `
      <div class="programa-item programa-item--chip ${p.activo ? "active" : ""} ${isEditing ? "editable" : ""}"
           ${isEditing ? `title="Haga clic para ${p.activo ? "deseleccionar" : "seleccionar"} este servicio"`
                       : `title="${p.activo ? "Inscrito" : "No inscrito"}"`}
           ${isEditing ? `data-prog-btn="${p.nombre}"` : ""}>
        <div class="programa-check-box">
          ${p.activo ? `${iconHtml("accion.confirmar", { size: 14 })}` : ""}
        </div>
        <span class="programa-name">${escapar(p.nombre)}</span>
      </div>
    `).join("");

    // El clic va delegado en el contenedor, no como onclick en cada fila. Las
    // filas se redibujan en cada cambio, y un onclick por fila habria que
    // volver a colar tras cada repintado.
    if (isEditing) {
      cont.onclick = (e) => {
        const fila = e.target.closest("[data-prog-btn]");
        if (fila) this.toggleEditServicio(fila.dataset.progBtn);
      };
    } else {
      cont.onclick = null;
    }
  },

  toggleEditServicio(nombrePrograma) {
    if (!this.isEditing) return;
    if (!Array.isArray(this._editServicios)) this._editServicios = [];

    // El padron guarda los servicios con nombres largos ("Servicio Acompanamiento
    // Educativo") y con nombres cortos ("Casita del Saber"). Se canoniza a una
    // sola forma para que la comparacion no falle por como se escribio.
    const canonico = {
      "Desayuno Infantil": ["aliment", "nutric", "desayuno", "lonchera"],
      "Servicio Acompanamiento Educativo": ["educat", "casita", "acomp", "refuerzo"],
      "Area Social Pastoral": ["pastoral", "social", "asp"],
    };
    const bajo = (nombrePrograma || "").toLowerCase();
    const destino = Object.keys(canonico).find(k => canonico[k].some(c => bajo.includes(c)));
    if (!destino) return;

    const esElMismo = (s) => {
      const sb = (s || "").toLowerCase();
      return sb === destino.toLowerCase() || canonico[destino].some(c => sb.includes(c));
    };

    const indice = this._editServicios.findIndex(esElMismo);
    if (indice !== -1) this._editServicios.splice(indice, 1);
    else this._editServicios.push(destino);

    this.renderProgramasInscritos(this._editServicios, true);
  },

  toggleEdit() {
    if (!this._id) return;
    if (this._guardandoExpediente) return;
    // Un inactivo se consulta y se reactiva, no se edita: sus datos ya no
    // están en el padrón operativo. No se busca por id: puede coincidir con el
    // de un activo y abriría el expediente equivocado.
    if (this._esArchivo) return;
    const actualExp = BeneficiarioModel.getById(this._id);
    if (!actualExp) return;
    if (actualExp._trazVencida || this._usuarioActual?._trazVencida) {
      ToastView.show("Copia desactualizada", "Reconecta para actualizar el expediente antes de editarlo.", "warning");
      return;
    }

    // Cancelar la edición descarta cualquier cambio no confirmado. El respaldo
    // se toma al entrar; si el guardado falló, la vista no puede quedarse
    // mostrando valores que la nube rechazó. Antes de descartar se comprueba el
    // formulario: solo se pregunta cuando de verdad hay algo que perder.
    if (this.isEditing) {
      if (this._hayCambiosSinGuardar()) {
        confirmarEnToast({
          titulo: "¿Descartar cambios?",
          mensaje: "Los cambios sin guardar se perderán.",
          textoConfirmar: "Descartar cambios",
          textoCancelar: "Seguir editando",
          peligro: true,
          onConfirm: () => this._descartarEdicion(),
        });
        return;
      }
      this._descartarEdicion();
      return;
    } else {
      const actual = BeneficiarioModel.getById(this._id);
      this._respaldoEdicion = actual ? structuredClone(actual) : null;
    }

    this.isEditing = !this.isEditing;

    // Marca de cuerpo para que el foco no vuelva a enmarcar en verde los
    // campos que el modo edicion ya marco: un solo recuadro, no dos.
    if (typeof document !== "undefined") {
      document.body.classList.toggle("pdi-editando", this.isEditing);
    }

    const b = BeneficiarioModel.getById(this._id);
    this._editServicios = b && Array.isArray(b.servicios) ? [...b.servicios] : [];
    this.renderProgramasInscritos(this.isEditing ? this._editServicios : (b ? b.servicios : []), this.isEditing);

    // El padron de retiro tambien cambia de piel: tarjetas en vista, campos
    // editables mientras dura la edicion.
    if (b) {
      this._pintarRetiro(b);
      this._pintarCroquisYFachada(b);
      this._sincronizarMenuFotoDrawer(b);
    }

    this._aplicarBloqueoCampos();

    // La gravedad de la alergia depende de si hay algo que gravedar: si la
    // descripcion queda en "Ninguna", el desplegable se cierra.
    this._refrescarGravedadAlergia();
    const descripcionAlergiaEl = document.getElementById("expAlergiaDescripcion");
    if (descripcionAlergiaEl) {
      descripcionAlergiaEl.oninput = this.isEditing
        ? () => this._refrescarGravedadAlergia()
        : null;
    }

    // Mientras se escribe la hemoglobina, el estado se recalcula a la vista.
    const hb = document.getElementById("expHb");
    if (hb) {
      hb.oninput = this.isEditing
        ? () => {
            const estado = document.getElementById("expEstadoHb");
            if (estado) estado.value = estadoAnemia(hb.value);
          }
        : null;
    }

    const subidaFachada = document.getElementById("expFachadaUploadControls");
    if (subidaFachada) subidaFachada.style.display = this.isEditing ? "block" : "none";

    // La referencia cambia de piel al editar: la leyenda por omision deja
    // paso a un campo vacio con placeholder, y al salir vuelve sin que la
    // leyenda jamas se guarde como si fuera un dato.
    const referencia = document.getElementById("expReferencia");
    if (referencia) {
      if (this.isEditing) {
        if (referencia.value === LEYENDA_SIN_REFERENCIA) referencia.value = "";
        referencia.placeholder = "Agregar referencia...";
      } else {
        referencia.placeholder = LEYENDA_SIN_REFERENCIA;
        if (!referencia.value) referencia.value = LEYENDA_SIN_REFERENCIA;
      }
    }

    const editBtn = document.getElementById("btnToggleEditExp");
    const saveBtn = document.getElementById("btnSaveExpChanges");

    if (this.isEditing) {
      if (editBtn) {
        editBtn.innerHTML = `
          ${iconHtml("accion.cerrar", { size: 15 })}
          <span>Cancelar Edicion</span>`;
      }
      if (saveBtn) saveBtn.style.display = "inline-flex";

    } else {
      if (editBtn) {
        editBtn.classList.remove("danger");
        editBtn.innerHTML = `
          ${iconHtml("accion.editar", { size: 15 })}
          <span>Editar Datos</span>`;
      }
      if (saveBtn) saveBtn.style.display = "none";
    }

    // El retrato se toma al final, cuando el modo edición ya ajustó placeholders
    // y desbloqueó los campos. Comparar antes marcaría cambios que no existen.
    this._snapshotEdicion = this.isEditing ? this._capturarFormulario() : null;
  },

  /** Descarta la edición y vuelve a pintar el expediente con el respaldo. */
  _descartarEdicion() {
    if (this._respaldoEdicion) {
      BeneficiarioModel.restaurar(this._id, this._respaldoEdicion);
    }
    this._respaldoEdicion = null;
    this._snapshotEdicion = null;
    this.isEditing = false;
    if (typeof document !== "undefined") {
      document.body.classList.remove("pdi-editando");
    }
    this._repintar();
  },

  /**
   * Retrato de los controles editables. El guardado lee del DOM
   * (`saveChanges`), no del modelo, así que la única comparación honesta es
   * formulario contra formulario.
   */
  _capturarFormulario() {
    const cont = document.getElementById("view-expediente")
      || document.querySelector(".expediente-page-body")
      || document.body;
    const campos = [];
    cont.querySelectorAll("input, select, textarea").forEach((el, idx) => {
      if (el.type === "file") return;
      const clave = el.id || el.name || `campo-${idx}`;
      const esMarca = el.type === "checkbox" || el.type === "radio";
      campos.push([clave, esMarca ? (el.checked ? "1" : "0") : el.value]);
    });
    const servicios = [...(this._editServicios || [])].sort();
    return JSON.stringify({ campos, servicios });
  },

  _hayCambiosSinGuardar() {
    if (!this._snapshotEdicion) return false;
    return this._capturarFormulario() !== this._snapshotEdicion;
  },

  /**
   * Aplica el candado de los campos según `this.isEditing`. Vive aparte porque
   * lo necesitan dos caminos: entrar o salir de edición (`toggleEdit`) y cada
   * repintado (`_pintar`). Sin esta segunda llamada, guardar dejaba los campos
   * editables aunque el botón ya hubiera vuelto a "Editar Datos".
   */
  _aplicarBloqueoCampos() {
    CAMPOS_EDITABLES.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;

      // La estrategia es un control propio (pisoras con casilla): no es un
      // input, así que su candado y su estado visual los lleva el control.
      if (el.dataset && el.dataset.estrategiaMultiselect !== undefined) {
        window.PDI?.EstrategiaMultiSelect?.setDisabled(id, !this.isEditing);
        el.style.borderColor = this.isEditing ? "var(--gt-green)" : "var(--border-subtle)";
        return;
      }

      // El desplegable de sexo no entiende readOnly: su único candado honesto
      // es disabled, así que cada tipo de control lleva el suyo.
      if (el.tagName === "SELECT") el.disabled = !this.isEditing;
      else el.readOnly = !this.isEditing;

      if (this.isEditing) {
        el.style.borderColor = "var(--gt-green)";
        el.style.backgroundColor = "var(--surface-1)";
        // El fondo y la tinta salen del tema, no de un blanco fijo: en oscuro
        // un campo blanco con tinta clara dejaba el texto invisible.
        el.style.color = "var(--text-main)";
        el.style.boxShadow = "none";
        // Un desplegable no se escribe: el cursor de texto sobre un select
        // promete una interacción que el control no tiene.
        el.style.cursor = el.tagName === "SELECT" ? "pointer" : "text";
      } else {
        el.style.borderColor = "var(--border-subtle)";
        el.style.backgroundColor = "var(--surface-2)";
        el.style.color = "";
        el.style.boxShadow = "none";
        el.style.cursor = "default";
      }
    });
  },

  async saveChanges() {
    if (!this._id) return;
    if (this._esArchivo) return;
    if (this._guardandoExpediente) return;
    const b = BeneficiarioModel.getById(this._id);
    if (!b) return;
    if (b._trazVencida || this._usuarioActual?._trazVencida) {
      ToastView.show("Copia desactualizada", "Reconecta para actualizar el expediente antes de guardar cambios.", "warning");
      return;
    }
    const antesAntropometria = { peso: b.peso, talla: b.talla, hb: b.hb };

    this._guardandoExpediente = true;
    const saveBtn = document.getElementById("btnSaveExpChanges");
    if (saveBtn) saveBtn.disabled = true;

    try {

    const valor = (id) => {
      const el = document.getElementById(id);
      return el && el.value ? el.value.trim() : "";
    };

    // Cada campo cae al valor anterior si el usuario lo dejo vacio. Un
    // expediente es un documento oficial: vaciar un campo por descuido no debe
    // borrar un dato, la pulsacion se ignora y el valor anterior se conserva.
    // Los DNI, si se escriben, deben venir completos (8 digitos): el informe de
    // Beta Testing pide no guardar documentos a medias.
    let dniNuevo = valor("expDni");
    if (dniNuevo && !/^\d{8}$/.test(dniNuevo)) {
      marcarError("expDni", "El DNI del usuario debe tener exactamente 8 digitos numericos. Se conservo el valor anterior.");
      dniNuevo = "";
    }
    let dniApoderadoNuevo = valor("expApoderadoDni");
    if (dniApoderadoNuevo && !/^\d{8}$/.test(dniApoderadoNuevo)) {
      marcarError("expApoderadoDni", "El DNI del apoderado debe tener exactamente 8 digitos numericos. Se conservo el valor anterior.");
      dniApoderadoNuevo = "";
    }

    b.nombres = valor("expNombres") || b.nombres;
    b.apellidos = valor("expApellidos") || b.apellidos;
    b.dni = dniNuevo || b.dni;
    b.direccion = valor("expDireccion") || b.direccion;
    // La leyenda por omision no es un dato: referencias vacia o igual a ella
    // conservan lo que ya estaba guardado.
    const referenciaNueva = valor("expReferencia");
    if (referenciaNueva && referenciaNueva !== LEYENDA_SIN_REFERENCIA) {
      b.referencia = referenciaNueva;
    }
    b.seguro = valor("expSeguro") || b.seguro;
    b.centroSalud = valor("expCentroSalud") || b.centroSalud;
    // La alergia se guarda como ficha: descripcion, tipo y gravedad. Si el
    // operador baja la gravedad de la que estaba registrada, se le pregunta:
    // el dato mas severo es el que decide en una urgencia.
    const alergiaAntes = {
      descripcion: b.alergiaDescripcion || "",
      severidad: b.alergiaSeveridad || "",
    };
    const alergiaDescripcion = valor("expAlergiaDescripcion");
    const alergiaTipo = valor("expAlergiaTipo");
    const gravedadAntes = b.alergiaSeveridad || "";
    const gravedadNueva = severidadAlergiaCanonico(valor("expAlergiaSeveridad"));
    const bajaGravedad = Boolean(
      gravedadAntes && gravedadNueva
      && pesoSeveridadAlergia(gravedadNueva) < pesoSeveridadAlergia(gravedadAntes),
    );
    if (bajaGravedad) {
      const acepta = await confirmar({
        titulo: "Bajar la gravedad de la alergia",
        mensaje: `La alergia registrada era "${gravedadAntes}" y se está guardando como "${gravedadNueva}". Bajar la gravedad hace que la clínica ya no la trate como urgente. ¿Continuar?`,
        confirmar: "Continuar",
        cancelar: "Conservar",
        peligro: true,
        origen: document.getElementById("btnSaveExpChanges"),
      });
      if (!acepta) {
        seleccionarValor("expAlergiaSeveridad", gravedadAntes);
        marcarError("expAlergiaSeveridad", "Se conservó la gravedad registrada. Vuelve a guardar si de verdad quieres bajarla.");
        return;
      }
    }
    b.alergia = {
      descripcion: alergiaDescripcion,
      tipo: alergiaTipo,
      severidad: gravedadNueva,
    };
    b.alergiaDescripcion = descripcionAlergia(alergiaDescripcion);
    b.alergiaTipo = alergiaTipo;
    b.alergiaSeveridad = gravedadNueva;
    b.alergias = resumenAlergias([{
      descripcion: alergiaDescripcion,
      tipo: alergiaTipo,
      severidad: gravedadNueva,
      activo: true,
    }]);
    b.grado = valor("expGrado") || b.grado;
    b.colegio = valor("expColegio") || b.colegio;
    b.apoderado = valor("expApoderadoNombre") || b.apoderado;
    b.parentesco = valor("expApoderadoParentesco") || b.parentesco;
    b.sexoApoderado = valor("expApoderadoSexo") || b.sexoApoderado;
    b.apoderadoDni = dniApoderadoNuevo || b.apoderadoDni;
    b.telefono = valor("expApoderadoTel") || b.telefono;
    b.telefonoAlt = valor("expTelefonoAlt") || b.telefonoAlt;

    // El sexo baja del desplegable, que siempre esta bloqueado (dato definido
    // solo en el alta), y la edad no se escribe nunca a mano: se
    // recalcula desde la fecha de nacimiento, que es el dato que viaja a la
    // nube. Una fecha futura o invalida se ignora y se conserva la anterior.
    const fechaNueva = valor("expFechaNac");
    if (fechaNueva && fechaNueva !== (b.fechaNacimiento || "")) {
      const [anioNac, mesNac, diaNac] = fechaNueva.split("-").map(Number);
      const nacimiento = new Date(anioNac, mesNac - 1, diaNac);
      const hoy = new Date();
      hoy.setHours(0, 0, 0, 0);
      if (!isNaN(nacimiento.getTime()) && nacimiento <= hoy) {
        b.fechaNacimiento = fechaNueva;
        b.edad = edadDesdeFecha(fechaNueva);
      } else {
        marcarError("expFechaNac", "La fecha de nacimiento no puede ser futura. Se conservo la fecha anterior.");
      }
    }

    // Distrito y Sede y Exoneracion ya no se teclean: llegan de sus propios
    // desplegables, con las opciones exactas de la ficha de inscripcion.
    const distritoSedeNueva = valor("expDistritoSede");
    if (distritoSedeNueva) {
      const [distritoNuevo, sedeNueva] = distritoSedeNueva.split(" - ");
      b.distrito = distritoNuevo || b.distrito;
      b.sede = sedeNueva || b.sede;
    }
    b.exoneracionAporte = valor("expExoneracion") || b.exoneracionAporte;
    b.modalidad = valor("expModalidad") || b.modalidad;
    // La estrategia se marca de a varias. Si el control no llego a leerse (no
    // se estaba editando) se conserva lo que ya traia el usuario.
    const estrategias = window.PDI?.EstrategiaMultiSelect?.getValues("expEstrategia") || [];
    if (estrategias.length) {
      b.estrategias = estrategias;
      b.estrategia = estrategias.join(" + ");
    }
    // El grado depende del nivel: no se guarda una pareja imposible (un
    // usuario de Primaria con grado de Inicial). Si se cambio el nivel hay que
    // elegir el grado nuevo antes de guardar.
    const nivelNuevo = valor("expNivelEducativo");
    if (nivelNuevo && nivelNuevo !== b.nivelEducativo
      && !valoresDeGrado(nivelNuevo).includes(valor("expGrado"))) {
      marcarError("expGrado", `Elija el grado escolar de ${nivelNuevo} antes de guardar.`);
      return;
    }
    b.nivelEducativo = nivelNuevo || b.nivelEducativo;

    // Antropometria y hemoglobina: numeros reales. Antes eran dos cadenas
    // compuestas que se dejaban editar pero no se guardaban; ahora cada valor
    // se persiste por separado y el estado de anemia se recalcula.
    const numero = (id) => {
      const el = document.getElementById(id);
      if (!el) return null;
      const crudo = String(el.value || "").trim().replace(",", ".");
      if (!crudo) return null;
      const n = Number.parseFloat(crudo);
      return Number.isFinite(n) ? n : null;
    };
    const pesoNuevo = numero("expPeso");
    const tallaNueva = numero("expTalla");
    const hbNueva = numero("expHb");
    if (pesoNuevo !== null && pesoNuevo > 0) b.peso = pesoNuevo;
    if (tallaNueva !== null && tallaNueva > 0) b.talla = tallaNueva;
    if (hbNueva !== null && hbNueva > 0) {
      b.hb = hbNueva;
      b.anemia = estadoAnemia(hbNueva);
    }

    // Padron de retiro: se leen las tarjetas editables y se conserva la foto
    // que ya tuviera cada persona por su posicion.
    const tarjetasRetiro = document.querySelectorAll("#expRetiroPadronContainer [data-retiro-card]");
    if (tarjetasRetiro.length > 0) {
      // La foto vive solo en la copia que se está editando hasta que se guarda.
      // Una hidratación de fondo puede reemplazar el modelo; no debe borrar la
      // foto que el usuario acaba de elegir.
      const padronAnterior = Array.isArray(this._usuarioActual?.retiroPadron)
        ? this._usuarioActual.retiroPadron
        : (Array.isArray(b.retiroPadron) ? b.retiroPadron : []);
      let dniRetiroIncompleto = false;
      let campoDniRetiroIncompleto = null;
      let telefonoRetiroIncompleto = false;
      let campoTelefonoRetiroIncompleto = null;
      const padronNuevo = Array.from(tarjetasRetiro).map((tarjeta, indice) => {
        const campo = (nombre) => {
          const el = tarjeta.querySelector(`[data-retiro-campo="${nombre}"]`);
          return el ? String(el.value || "").trim() : "";
        };
        const inputDni = tarjeta.querySelector('[data-retiro-campo="dni"]');
        let dni = inputDni ? String(inputDni.value || "").trim() : "";
        if (dni && !/^\d{8}$/.test(dni)) {
          dniRetiroIncompleto = true;
          campoDniRetiroIncompleto = campoDniRetiroIncompleto || inputDni;
          dni = padronAnterior[indice]?.dni || "";
        }
        const inputTelefono = tarjeta.querySelector('[data-retiro-campo="telefono"]');
        let telefono = campo("telefono");
        if (telefono && !validarTipo("telefono", telefono)) {
          telefonoRetiroIncompleto = true;
          campoTelefonoRetiroIncompleto = campoTelefonoRetiroIncompleto || inputTelefono;
          telefono = padronAnterior[indice]?.telefono || "";
        }
        return {
          nombre: campo("nombre"),
          dni: dni || "Por validar",
          parentesco: campo("parentesco") || b.parentesco || "Madre",
          telefono: telefono || "-",
          fotoUrl: padronAnterior[indice]?.fotoUrl || null,
        };
      }).filter((persona) => persona.nombre);

      if (padronNuevo.length > 0) {
        b.retiroPadron = padronNuevo;
        b.retiroAutorizado = `${padronNuevo[0].nombre} (${padronNuevo[0].parentesco})`;
      }
      if (dniRetiroIncompleto) {
        marcarError(campoDniRetiroIncompleto, "El DNI de una persona autorizada debe tener 8 digitos numericos. Se conservo el valor anterior.");
      }
      if (telefonoRetiroIncompleto) {
        marcarError(campoTelefonoRetiroIncompleto, "El teléfono de una persona autorizada debe tener 9 dígitos y empezar con 9. Se conservó el valor anterior.");
      }
    }

    if (Array.isArray(this._editServicios)) {
      b.servicios = Array.from(new Set(this._editServicios));
    }

    // Se espera la confirmación de la nube: sin ella no hay éxito ni auditoría.
    // Si falla, la ficha sigue en edición con los datos para poder reintentar.
    const guardado = await BeneficiarioModel.updateConfirmado(b.id, b, actorLocal());
    if (!guardado) return;

    // Activar el Area Social Pastoral implica que el usuario tiene caso social. Si
    // no lo tenia, se crea: de lo contrario el expediente prometeria un
    // acompanhamento que en el kanban no existe.
    if (b.servicios && b.servicios.some(s => s && /pastoral|social|asp/i.test(s))) {
      const casos = CasoSocialModel.getAll();
      const existe = casos.find(c => c.beneficiarioId === Number(b.id) || (c.codigo || "").toLowerCase() === (b.codigo || "").toLowerCase());
      if (!existe && CasoSocialModel.addCaso) {
        CasoSocialModel.addCaso({
          beneficiarioId: Number(b.id),
          codigo: b.codigo,
          usuario: `${b.nombres} ${b.apellidos}`,
          sede: b.sede,
          distrito: b.distrito,
          estado: "Evaluacion",
          prioridad: "Alta",
          motivo: "Activacion de Area Social Pastoral desde Expediente",
          fecha: new Date().toISOString().split("T")[0],
          scoreVulnerabilidad: b.vulnerabilidad ?? null,
          apoderado: b.apoderado,
          telefono: b.telefono,
        });
      }
    }

    const usuarioActivo = localStorage.getItem("pdi_usuario_nombre") || "Coordinador General";
    // La auditoria deja escrito como estaba la alergia antes del cambio: es
    // el dato que la clinica necesita para saber que se rebajo una gravedad.
    const cambioAlergia = alergiaAntes.descripcion !== (b.alergiaDescripcion || "")
      || alergiaAntes.severidad !== (b.alergiaSeveridad || "");
    if (AuditModel && AuditModel.addLog) {
      const etiquetas = {
        nombres: 'Nombres', apellidos: 'Apellidos', dni: 'DNI', fechaNacimiento: 'Fecha de nacimiento',
        sexo: 'Sexo', direccion: 'Dirección', referencia: 'Referencia', telefono: 'Teléfono',
        sede: 'Sede', servicios: 'Servicios', estrategia: 'Estrategia', modalidad: 'Modalidad',
        apoderado: 'Apoderado', parentesco: 'Parentesco', centroSalud: 'Centro de salud',
        colegio: 'Institución de origen', exoneracionAporte: 'Exoneración de aporte',
        alergiaDescripcion: 'Alergia', alergiaSeveridad: 'Gravedad de alergia',
      };
      const antes = {};
      const despues = {};
      Object.keys(etiquetas).forEach((k) => {
        antes[k] = this._snapshotEdicion?.[k];
        despues[k] = b[k];
      });
      const diffEdicion = AuditModel.calcularDiff
        ? AuditModel.calcularDiff(antes, despues, etiquetas)
        : null;
      await AuditModel.addLog({
        user: usuarioActivo,
        role: "Direccion",
        action: "Edicion de Expediente",
        entity: b.codigo,
        detail: `Actualizacion de datos y servicios del usuario ${b.nombres} ${b.apellidos} en el padron`
          + (cambioAlergia
            ? ` | Alergia: ${alergiaAntes.descripcion || "Ninguna"} (${alergiaAntes.severidad || "sin gravedad"}) -> ${b.alergiaDescripcion || "Ninguna"} (${b.alergiaSeveridad || "sin gravedad"})`
            : ""),
        status: "Auditado",
        diff: diffEdicion,
        sede: [b.sede, b.distrito].filter(Boolean).join(' · '),
        entidad_tipo: 'beneficiario',
        entidad_etiqueta: b.codigo,
      });
    }

    // Peso, talla y hemoglobina viven en el tamizaje, no en persona/inscripcion:
    // updateConfirmado no los toca. Se guardan aparte solo si cambiaron.
    const cambioAntropometria = b.peso !== antesAntropometria.peso
      || b.talla !== antesAntropometria.talla
      || b.hb !== antesAntropometria.hb;
    if (cambioAntropometria) {
      const okAntropometria = await BeneficiarioModel.actualizarAntropometria(b.id, {
        peso: b.peso,
        talla: b.talla,
        hb: b.hb,
        anemia: b.anemia,
      });
      if (!okAntropometria) {
        ToastView.show(
          "No se guardó la antropometría",
          "Los demás datos se actualizaron, pero talla, peso o hemoglobina no. Revisa la conexión e inténtalo de nuevo.",
          "warning",
        );
      }
    }

    this.isEditing = false;
    this._respaldoEdicion = null;
    this._snapshotEdicion = null;
    if (typeof document !== "undefined") {
      document.body.classList.remove("pdi-editando");
    }
    this._repintar();
    window.PDI?.BeneficiariosView?.refrescarDesdeExpediente?.();
    ToastView.show("Expediente Actualizado", `Los cambios en ${b.nombres} ${b.apellidos} se guardaron y auditaron correctamente.`, "success");
    } finally {
      this._guardandoExpediente = false;
      if (saveBtn) saveBtn.disabled = false;
    }
  },

  /**
   * Acciones de la foto del carnet. Como la actualizacion, viven fuera del
   * "Guardar Cambios": la foto es un archivo, no un campo del formulario.
   */
  _abrirLightbox(url, alt = "") {
    let caja = document.getElementById("pdiFotoLightbox");
    if (!caja) {
      caja = document.createElement("div");
      caja.id = "pdiFotoLightbox";
      caja.style.cssText = "position:fixed; inset:0; z-index:9999; display:flex; align-items:center; justify-content:center; background:rgba(3,10,8,0.88); padding:24px; cursor:zoom-out;";
      caja.addEventListener("click", () => { caja.style.display = "none"; });
      document.body.appendChild(caja);
    }
    caja.innerHTML = `<img src="${escapar(url)}" alt="${escapar(alt)}"
      style="max-width:92vw; max-height:92vh; border-radius:10px; box-shadow:0 12px 44px rgba(0,0,0,0.65);">`;
    caja.style.display = "flex";
  },

  verFoto() {
    const b = BeneficiarioModel.getById(this._id);
    if (!b) return;
    if (!b.fotoUrl) {
      ToastView.show("Sin Fotografia", "El usuario no tiene foto registrada. Use Actualizar Foto para agregarla.", "info");
      return;
    }
    this._abrirLightbox(b.fotoUrl, `Foto de ${b.nombres} ${b.apellidos}`);
  },

  async eliminarFoto() {
    const b = BeneficiarioModel.getById(this._id);
    if (!b) return;
    if (!b.fotoUrl) {
      ToastView.show("Sin Fotografia", "No hay ninguna foto que eliminar para este usuario.", "info");
      return;
    }

    const acepta = await confirmar({
      titulo: "Eliminar fotografía",
      mensaje: `¿Eliminar la fotografía de ${b.nombres} ${b.apellidos} (${b.codigo})? Se quitará del expediente y la acción quedará registrada en la auditoría.`,
      confirmar: "Eliminar",
      cancelar: "Cancelar",
      peligro: true,
      origen: document.querySelector('button[onclick*="eliminarFotoExpediente"]'),
    });
    if (!acepta) return;

    const anterior = b.fotoUrl;
    b.fotoUrl = "";
    const guardado = await BeneficiarioModel.updateConfirmado(b.id, b, actorLocal());
    if (!guardado) {
      b.fotoUrl = anterior;
      return;
    }

    // Mismo trato que la actualizacion: se repinta solo el carnet, sin meter
    // la foto en el formulario de Guardar Cambios.
    const marco = document.getElementById("expChildPhotoFrame");
    if (marco) marco.innerHTML = portadaInfantil(b);
    if (this._enDrawer) this._pintarIdentidadDrawer(b);

    const usuarioActivo = localStorage.getItem("pdi_usuario_nombre") || "Coordinador General";
    if (AuditModel && AuditModel.addLog) {
      AuditModel.addLog({
        user: usuarioActivo,
        role: "Direccion",
        action: "Eliminacion de Fotografia",
        entity: b.codigo,
        detail: `Se quito la fotografia del usuario ${b.nombres} ${b.apellidos} en el expediente`,
        status: "Auditado",
        sede: [b.sede, b.distrito].filter(Boolean).join(' · '),
        entidad_tipo: 'beneficiario',
        entidad_etiqueta: b.codigo,
      });
    }

    ToastView.show("Fotografia Eliminada", `Se quito la fotografia de ${b.nombres} ${b.apellidos}.`, "success");
  },

  async deleteBeneficiario() {
    if (!this._rolEsDirectivo()) {
      ToastView.show("Accion Restringida", "Unicamente el Coordinador General o el Administrador TI pueden dar de baja a un usuario.", "danger");
      return;
    }
    if (!this._id) return;

    const b = BeneficiarioModel.getById(this._id);
    if (!b) return;

    const resumen = await resumenBajaUsuario(b);
    const casosBaja = resumen?.casos ?? null;
    const solicitudesPend = resumen?.solicitudes ?? null;
    const evaluacionesPend = resumen?.evaluaciones ?? null;
    const resumenCasos = resumen
      ? (casosBaja
        ? `Tiene ${casosBaja} ${casosBaja === 1 ? "caso" : "casos"} en el tablero (incluidos los cerrados): se desactivarán y saldrán de Social.`
          + (solicitudesPend ? ` Se cancelarán ${solicitudesPend} ${solicitudesPend === 1 ? "solicitud pendiente" : "solicitudes pendientes"}.` : "")
          + (evaluacionesPend ? ` Se cancelarán ${evaluacionesPend} ${evaluacionesPend === 1 ? "evaluación en revisión" : "evaluaciones en revisión"}.` : "")
        : "No tiene casos en Social.")
      : "Se desactivarán sus casos en Social (incluidos los cerrados) y se cancelarán sus autorizaciones pendientes.";

    const acepta = await confirmar({
      titulo: "Desactivar usuario",
      mensaje: `¿Desactivar a ${b.nombres} ${b.apellidos} (${b.codigo})? Pasará a Inactivo: dejará de aparecer en los servicios activos y podrá reactivarse después desde el filtro «Inactivo». ${resumenCasos} La acción quedará registrada en la auditoría.`,
      confirmar: "Desactivar",
      cancelar: "Cancelar",
      peligro: true,
      origen: document.getElementById("btnDeleteBeneficiario"),
    });
    if (!acepta) return;

    if (this._eliminando) return;
    this._eliminando = true;
    let bajaOk = false;
    try {
      bajaOk = await BeneficiarioModel.delete(b.id, actorLocal());
    } finally {
      this._eliminando = false;
    }

    if (!bajaOk) {
      ToastView.show(
        "Baja no completada",
        `No se pudo dar de baja a ${b.nombres} ${b.apellidos} en la base de datos. El expediente sigue activo.`,
        "danger",
      );
      return;
    }

    const usuarioActivo = localStorage.getItem("pdi_usuario_nombre") || "Coordinador General";
    if (AuditModel && AuditModel.addLog) {
      await AuditModel.addLog({
        user: usuarioActivo,
        role: "Direccion / Admin",
        action: "Desactivación de Usuario",
        entity: b.codigo,
        detail: `Desactivación del usuario ${b.nombres} ${b.apellidos} autorizada por rol directivo; queda Inactivo y puede reactivarse. ${resumen
          ? `Casos desactivados: ${casosBaja}. Solicitudes canceladas: ${solicitudesPend}. Evaluaciones canceladas: ${evaluacionesPend}.`
          : 'El resumen de casos y autorizaciones no se pudo verificar antes de la baja.'}`,
        status: "Ejecutado",
        sede: [b.sede, b.distrito].filter(Boolean).join(' · '),
        entidad_tipo: 'beneficiario',
        entidad_etiqueta: b.codigo,
      });
    }

    // Tras desactivar, el expediente ya no existe. Se vuelve al padrón con el
    // filtro «Retirados» puesto: si se volviera a la lista de activos, el
    // usuario desaparecería sin dejar rastro visible de dónde quedó.
    const base = window.PDI?.RouteMap?.urlDe?.("padron") || "/padron";
    const destino = `${base}${base.includes("?") ? "&" : "?"}vista=archivo`;
    window.location.href = destino;
  },

  /**
   * Devuelve al usuario retirado al padrón. Antes valida que su sede siga
   * operativa y que conserve al menos un servicio del catálogo; sin eso, el
   * usuario volvería a una sede fantasma o sin programa.
   */
  async reactivarUsuario() {
    if (!this._rolEsDirectivo()) {
      ToastView.show("Accion Restringida", "Unicamente el Coordinador General o el Administrador TI pueden reactivar a un usuario.", "danger");
      return;
    }
    if (this._reactivando) return;

    const b = this._esArchivo
      ? this._usuarioActual
      : BeneficiarioModel.getRetiradoById(this._id);
    if (!b) return;

    // Sin inscripcion no hay sede ni servicio que encender. Es un expediente
    // incompleto, no una sede inactiva: se dice tal cual y se manda a reparar.
    const estadoReactivacion = puedeReactivar(b);
    if (!estadoReactivacion.ok) {
      const falta = estadoReactivacion.faltan.join(", ");
      ToastView.show(
        "Expediente incompleto",
        `No hay inscripción vigente para ${b.nombres} ${b.apellidos}. Falta: ${falta}. Un administrador debe repararla con el manifiesto de recuperación (scripts/reparar-inscripciones.mjs).`,
        "warning",
      );
      return;
    }

    if (!b.sedeActiva) {
      ToastView.show(
        "Sede inactiva",
        `La sede de ${b.nombres} ${b.apellidos} ya no está operativa. Reasigne una sede activa antes de reactivar.`,
        "danger",
      );
      return;
    }

    const catalogo = new Set([...PROGRAMAS.map(p => p.valor), "Área Social Pastoral", "Lonchera Saludable"]);
    const servicios = Array.isArray(b.servicios) ? b.servicios : [];
    if (!servicios.some(s => catalogo.has(s))) {
      ToastView.show(
        "Servicio no vigente",
        `Los servicios de ${b.nombres} ${b.apellidos} ya no están en el catálogo. Reasigne el servicio antes de reactivar.`,
        "danger",
      );
      return;
    }

    const motivo = await confirmar({
      titulo: "Reactivar expediente",
      mensaje: `¿Reactivar a ${b.nombres} ${b.apellidos} (${b.codigo})? Volverá al padrón activo. El motivo quedará registrado en la trazabilidad.`,
      confirmar: "Reactivar",
      cancelar: "Cancelar",
      origen: document.getElementById("btnReactivarBeneficiario"),
      campo: {
        etiqueta: "Motivo de la reactivación (obligatorio)",
        placeholder: "Ej. Regularización de sede y servicios",
      },
    });
    if (!motivo) return;

    this._reactivando = true;
    let ok = false;
    try {
      ok = await BeneficiarioModel.reactivar(b.codigo, motivo, actorLocal());
    } finally {
      this._reactivando = false;
    }

    if (!ok) {
      ToastView.show(
        "Reactivación no completada",
        `No se pudo reactivar a ${b.nombres} ${b.apellidos} en la base de datos.`,
        "danger",
      );
      return;
    }

    const usuarioActivo = localStorage.getItem("pdi_usuario_nombre") || "Coordinador General";
    if (AuditModel && AuditModel.addLog) {
      await AuditModel.addLog({
        user: usuarioActivo,
        role: "Direccion / Admin",
        action: "Reactivación de Usuario",
        entity: b.codigo,
        detail: `Reactivación del usuario ${b.nombres} ${b.apellidos} en la sede ${b.sede || "sin sede"}; vuelve como Activo. Motivo: ${motivo}. Motivo de la baja: ${b.motivoBaja || "no registrado"}`,
        status: "Ejecutado",
        sede: [b.sede, b.distrito].filter(Boolean).join(' · '),
        entidad_tipo: 'beneficiario',
        entidad_etiqueta: b.codigo,
      });
    }

    this.render();
    ToastView.show("Usuario Reactivado", `${b.nombres} ${b.apellidos} volvió al padrón como Activo.`, "success");
  },

  abrirModalFichaA1() {
    this._focoFichaA1 = document.activeElement;
    const b = this._usuarioActual;
    if (!b) {
      if (typeof ToastView !== "undefined") {
        ToastView.show("Ficha de Inscripción", "No hay un expediente activo para generar la ficha de inscripción.", "warning");
      }
      return;
    }

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = (val !== undefined && val !== null && String(val).trim() !== "") ? String(val) : "No disponible";
    };

    // Folio y Cabecera
    setTxt("a1FolioCodigo", b.codigo || "No registrado");
    setTxt("a1FolioFecha", b.fechaIngreso || b.creadoEl || "No registrada");
    setTxt("a1FolioSede", b.sede ? `Sede ${b.sede}` : "Sin sede");

    // Franja Superior
    setTxt("a1TxtModalidad", b.modalidad || "No registrada");
    const estrList = Array.isArray(b.estrategias) && b.estrategias.length ? b.estrategias.join(", ") : (b.estrategia || "No registrada");
    setTxt("a1TxtEstrategias", estrList);
    setTxt("a1TxtExoneracion", b.exoneracionAporte || "No registrado");
    setTxt("a1TxtFacilitadora", facilitadoraDe(b));
    const casoAsp = this._casoActual || CasoSocialModel.getAll().find((c) =>
      c.beneficiarioId === Number(b.id)
      || (c.codigo && c.codigo.toLowerCase() === String(b.codigo || "").toLowerCase())
    );
    const derivadoAsp = casoAsp ? true : (typeof b.derivadoAsp === "boolean" ? b.derivadoAsp : null);
    setTxt(
      "a1TxtDerivadoAsp",
      derivadoAsp === true
        ? "[ SÍ ] Derivado Social Pastoral"
        : (derivadoAsp === false ? "[ NO ] Regular" : "No registrado")
    );

    // Bloque I: Datos Generales NNA
    setTxt("a1ValApellidos", b.apellidos || "No disponible");
    setTxt("a1ValNombres", b.nombres || "No disponible");
    setTxt("a1ValDni", b.dni || "No disponible");
    setTxt("a1ValNacEdad", `${b.fechaNacimiento || "No disponible"} (${b.edad || "No disponible"})`);
    setTxt("a1ValSexo", b.sexo === "F" ? "Femenino" : (b.sexo === "M" ? "Masculino" : (b.sexo || "No disponible")));
    setTxt("a1ValDireccion", b.direccion || "No disponible");
    setTxt("a1ValReferencia", b.referencia || "Sin referencia adicional");
    setTxt("a1ValSeguro", b.seguro || "No registrado");
    setTxt("a1ValColegio", b.colegio || "No disponible");
    setTxt("a1ValGrado", b.grado || "No disponible");
    setTxt("a1ValDistrito", b.distrito || "No disponible");
    setTxt("a1ValCentroSalud", b.centroSalud || "No disponible");

    let txtAlergias = "No registrada";
    if (b.alergias && Array.isArray(b.alergias) && b.alergias.length > 0) {
      txtAlergias = b.alergias.map(a => `${a.tipo || "Alergia"}: ${a.descripcion || ""}`).join("; ");
    } else if (b.alergiasNotas) {
      txtAlergias = b.alergiasNotas;
    }
    setTxt("a1ValAlergias", txtAlergias);

    // Bloque II: Datos del Apoderado. Los IDs del marcado usan "Apo", no
    // "Apod": antes la ficha imprimía siempre "No disponible".
    setTxt("a1ValApoNombre", b.apoderado || "No registrado");
    setTxt("a1ValApoDni", b.apoderadoDni || "No disponible");
    setTxt("a1ValApoParentesco", b.parentesco || "No registrado");
    setTxt("a1ValApoTel", b.telefono || "No disponible");
    setTxt("a1ValApoTelAlt", b.telefonoAlt || "No registrado");

    // Bloque III: Persona Quien Inscribe
    const inscribe = b.personaInscribe || null;
    const esMismo = !inscribe || inscribe.mismoApoderado !== false;
    setTxt("a1ValInscribeCondicion", esMismo ? "Mismo apoderado titular" : "Tercero / familiar");
    if (esMismo) {
      setTxt("a1ValInscribeNombre", b.apoderado || "No registrado");
      setTxt("a1ValInscribeDni", b.apoderadoDni || "No disponible");
      setTxt("a1ValInscribeParentesco", `${b.parentesco || "No registrado"} (Misma persona titular)`);
      setTxt("a1ValInscribeTel", b.telefono || "No disponible");
    } else {
      setTxt("a1ValInscribeNombre", inscribe.nombre || b.apoderado || "No registrado");
      setTxt("a1ValInscribeDni", inscribe.dni || b.apoderadoDni || "No disponible");
      setTxt("a1ValInscribeParentesco", inscribe.parentesco || "Tercero / Familiar");
      setTxt("a1ValInscribeTel", inscribe.telefono || b.telefono || "No disponible");
    }

    // Bloque V: Declaraciones y Consentimientos. Sin consentimiento firmado no
    // se afirma que autorizó: la casilla queda en "No registrado".
    const c = b.consentimientos;
    const marcarConsentimiento = (id, valor) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = valor === true ? "[X]" : (valor === false ? "[ ]" : "[–]");
      el.title = valor === true ? "Autorizado" : (valor === false ? "Denegado" : "No registrado");
    };
    marcarConsentimiento("a1ChkEvalSocial", c?.evaluacionSocial);
    marcarConsentimiento("a1ChkUsoImagen", c?.usoFotografia);
    marcarConsentimiento("a1ChkDonaciones", c?.gestionDonaciones);
    marcarConsentimiento("a1ChkFlujo", c?.flujoTransfronterizo);

    // Pie de Firma
    setTxt("a1SigApoNombre", b.apoderado || "Firma del Padre / Madre o Apoderado");
    setTxt("a1SigApoDni", b.apoderadoDni ? `DNI: ${b.apoderadoDni}` : "DNI: ___________");
    setTxt("a1SigFacilitadoraNombre", `Firma y Sello · ${facilitadoraDe(b)}`);

    const modal = document.getElementById("modalFichaA1Oficial");
    if (modal) {
      modal.removeAttribute("inert");
      modal.setAttribute("aria-hidden", "false");
      // El CSS global abre los modales con .open/.active; .is-visible solo no
      // alcanzaba y la ficha quedaba en display:none.
      modal.classList.add("open", "active", "is-visible");
      document.body.style.overflow = "hidden";
    }
  },

  cerrarModalFichaA1() {
    const modal = document.getElementById("modalFichaA1Oficial");
    if (modal) {
      moverFocoFueraDeModal(document, modal, this._focoFichaA1);
      this._focoFichaA1 = null;
      modal.setAttribute("inert", "");
      modal.setAttribute("aria-hidden", "true");
      modal.classList.remove("open", "active", "is-visible");
      document.body.style.overflow = "";
    }
  },

  imprimirDocumentoA1() {
    window.print();
  },

  abrirRegistroAtencionExpediente() {
    const caso = this._casoActual;
    if (caso && window.PDI?.DerivacionView?.abrirAtencion) {
      window.PDI.DerivacionView.abrirAtencion(caso);
    } else {
      if (typeof ToastView !== "undefined") {
        ToastView.show(
          "Sin Caso Social Activo",
          "Para registrar visitas domiciliarias o atenciones tipificadas, el usuario debe tener una ficha de derivación activa en /social.",
          "info"
        );
      }
    }
  },
};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.ExpedienteView = ExpedienteView;
  window.desplazarExpediente = (dir) => ExpedienteView._desplazar(dir);
  window.abrirModalFichaA1 = () => ExpedienteView.abrirModalFichaA1();
  window.cerrarModalFichaA1 = () => ExpedienteView.cerrarModalFichaA1();
  window.imprimirDocumentoA1 = () => ExpedienteView.imprimirDocumentoA1();
  window.abrirRegistroAtencionExpediente = () => ExpedienteView.abrirRegistroAtencionExpediente();
}
