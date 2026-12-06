import { Dropdown } from '../utils/Dropdown.js';
import { initSortMenu } from '../ui/SortMenu.js';
import { Responsive } from '../utils/Responsive.js';
import { escapar } from '../utils/HtmlHelper.js';
import { iconHtml } from '../../data/iconos.js';
import { guardarCache, leerCache, TTL } from '../core/snapshot.js';
import { fetchBitacora } from '../core/db.js';
import { ToastView } from './ToastView.js';
import { CsvExporter } from '../utils/CsvExporter.js';
import {
  ETIQUETA_SEVERIDAD,
  formatearFechaAbsoluta,
  formatearFechaRelativa,
  iniciales,
  sedeDe,
} from '../utils/auditoriaFormato.js';
import { AuditoriaDrawer } from './AuditoriaDrawer.js';

// ===========================================================================
//  VISTA DE AUDITORÍA
// ===========================================================================
//  La vista no filtra ni ordena: pide al servidor el estado completo
//  (q, módulo, severidad, autor, fechas, orden, página y tamaño) y pinta lo
//  que recibe. Cada cambio de filtro es UNA petición; la anterior se cancela.
//
//  El estado vive en la URL. Recargar o compartir el enlace conserva la
//  consulta, y el botón «atrás» del navegador devuelve a la anterior.
// ===========================================================================

const ORDENES = ['reciente', 'antigua', 'autor', 'modulo', 'severidad'];
const TAMANOS = [10, 20, 30, 40, 50];
const PERIODOS = ['all', 'today', 'week', 'month', 'custom'];
// Los recuentos no cambian al paginar ni al ordenar. Se reutilizan durante un
// minuto; un cambio de filtro sí invalida la clave y los vuelve a pedir.
const TTL_RECUENTOS = 60_000;

// El contenedor móvil y la tabla se alternan por CSS. El callback se registra
// una sola vez, aunque la vista se monte en cada navegación.
let varianteEnlazada = false;

function estadoInicial() {
  return {
    q: '',
    modulo: '',
    severidad: '',
    autor: '',
    periodo: 'all',
    desde: '',
    hasta: '',
    orden: 'reciente',
    pagina: 1,
    tam: 20,
  };
}

function leerEstado() {
  const estado = estadoInicial();
  let params;
  try { params = new URLSearchParams(window.location.search); } catch { return estado; }

  estado.q = params.get('q') || '';
  estado.modulo = params.get('modulo') || '';
  estado.severidad = params.get('severidad') || '';
  estado.autor = params.get('autor') || '';
  estado.periodo = PERIODOS.includes(params.get('periodo')) ? params.get('periodo') : 'all';
  estado.desde = params.get('desde') || '';
  estado.hasta = params.get('hasta') || '';
  estado.orden = ORDENES.includes(params.get('orden')) ? params.get('orden') : 'reciente';
  const pagina = Number(params.get('pagina'));
  estado.pagina = Number.isFinite(pagina) && pagina >= 1 ? Math.trunc(pagina) : 1;
  const tam = Number(params.get('tam'));
  estado.tam = TAMANOS.includes(tam) ? tam : 20;
  return estado;
}

function escribirEstado(estado) {
  const params = new URLSearchParams();
  if (estado.q) params.set('q', estado.q);
  if (estado.modulo) params.set('modulo', estado.modulo);
  if (estado.severidad) params.set('severidad', estado.severidad);
  if (estado.autor) params.set('autor', estado.autor);
  if (estado.periodo !== 'all') params.set('periodo', estado.periodo);
  if (estado.desde) params.set('desde', estado.desde);
  if (estado.hasta) params.set('hasta', estado.hasta);
  if (estado.orden !== 'reciente') params.set('orden', estado.orden);
  if (estado.pagina > 1) params.set('pagina', String(estado.pagina));
  if (estado.tam !== 20) params.set('tam', String(estado.tam));
  const query = params.toString();
  const url = `${window.location.pathname}${query ? `?${query}` : ''}`;
  try { window.history.replaceState(null, '', url); } catch { /* sin history */ }
}

function hoyLima() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
}

function sumarDias(iso, dias) {
  const fecha = new Date(`${iso}T12:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

function fechasDePeriodo(periodo) {
  if (periodo === 'today') return { desde: hoyLima(), hasta: hoyLima() };
  if (periodo === 'week') return { desde: sumarDias(hoyLima(), -6), hasta: hoyLima() };
  if (periodo === 'month') return { desde: sumarDias(hoyLima(), -29), hasta: hoyLima() };
  return { desde: '', hasta: '' };
}

function claseSeveridad(valor) {
  return `sev-${valor === 'sin_clasificar' ? 'sinclasificar' : valor}`;
}

export const AuditView = {
  _estado: estadoInicial(),
  _eventos: [],
  _facets: {},
  _facetsKey: '',
  _facetsAt: 0,
  _total: 0,
  _totalKey: '',
  _totalAt: 0,
  _cargando: false,
  _enlazado: false,
  _abort: null,
  _abortRecuentos: null,
  _temporizadorBusqueda: null,
  _temporizadorAutor: null,
  _sortMenu: null,
  _disparadorDetalle: null,

  // --- Montaje --------------------------------------------------------------

  montar() {
    this._estado = leerEstado();
    this._eventos = [];
    this._total = 0;
    this._facets = {};
    this._facetsKey = '';
    this._facetsAt = 0;
    this._totalKey = '';
    this._totalAt = 0;
    // Astro reemplaza el DOM en cada navegación y este módulo sigue vivo:
    // los listeners deben engancharse a los elementos nuevos, no a los viejos.
    this._enlazado = false;
    this._enlazar();
    this._sincronizarControles();
    this._pintarChips();

    // La copia guarda la respuesta completa (eventos, total y facets), no solo
    // las filas: así los KPIs y la paginación también se pintan al instante y
    // no aparecen un segundo después. Con filtros activos no se usa: mostraría
    // eventos que no cumplen la consulta y el filtro parecería roto.
    const sinFiltros = !this._estado.q && !this._estado.modulo && !this._estado.severidad
      && !this._estado.autor && !this._estado.desde && !this._estado.hasta;
    const cache = leerCache('bitacora', { ttlMs: TTL.bitacora });
    const guardado = Array.isArray(cache)
      ? { logs: cache, total: cache.length, facets: null }
      : cache;
    const filas = Array.isArray(guardado?.logs) ? guardado.logs : [];
    if (sinFiltros && this._estado.orden === 'reciente' && this._estado.pagina === 1
      && filas.length && filas[0]?.autor) {
      this._eventos = filas.slice(0, this._estado.tam);
      if (guardado.facets) {
        this._total = Number(guardado.total) || filas.length;
        this._facets = guardado.facets;
        this._facetsKey = this._claveFiltros();
        this._facetsAt = Date.now();
        this._totalKey = this._facetsKey;
        this._totalAt = Date.now();
        this._pintarKpis();
        this._pintarContadoresFaceta();
        this._renderAutores();
        this._pintarPaginacion();
      }
      this._pintarTabla();
    }

    void this.recargar();
  },

  _enlazar() {
    if (this._enlazado) return;
    this._enlazado = true;

    const buscar = document.getElementById('inputAuditSearch');
    if (buscar) {
      buscar.addEventListener('input', () => {
        window.clearTimeout(this._temporizadorBusqueda);
        this._temporizadorBusqueda = window.setTimeout(() => {
          this._estado.q = buscar.value.trim();
          this._estado.pagina = 1;
          this._pintarBotonLimpiarBusqueda();
          void this.recargar();
        }, 250);
      });
    }

    document.getElementById('btnAuditSearchClear')?.addEventListener('click', () => {
      if (buscar) buscar.value = '';
      this._estado.q = '';
      this._estado.pagina = 1;
      this._pintarBotonLimpiarBusqueda();
      void this.recargar();
    });

    document.getElementById('btnAuditClearFilters')?.addEventListener('click', () => this.limpiarFiltros());

    document.getElementById('selectAuditPageSize')?.addEventListener('change', (ev) => {
      this._estado.tam = Number(ev.target.value) || 25;
      this._estado.pagina = 1;
      void this.recargar();
    });

    document.getElementById('btnAuditPagePrev')?.addEventListener('click', () => this.irAPagina(this._estado.pagina - 1));
    document.getElementById('btnAuditPageNext')?.addEventListener('click', () => this.irAPagina(this._estado.pagina + 1));

    // Severidad: los chips son el único control de esa faceta.
    document.querySelector('.audit-summary-bar')?.addEventListener('click', (ev) => {
      const chip = ev.target.closest('[data-severidad]');
      if (!chip) return;
      const valor = chip.dataset.severidad || '';
      this._estado.severidad = this._estado.severidad === valor ? '' : valor;
      this._estado.pagina = 1;
      void this.recargar();
    });

    document.getElementById('tbodyAuditLogs')?.addEventListener('click', (ev) => {
      const boton = ev.target.closest('[data-audit-id]');
      if (!boton) return;
      this.abrirDetalle(boton.dataset.auditId, boton);
    });

    document.getElementById('mobileCardsAuditoria')?.addEventListener('click', (ev) => {
      const boton = ev.target.closest('[data-audit-id]');
      if (!boton) return;
      this.abrirDetalle(boton.dataset.auditId, boton);
    });

    document.getElementById('inputAuditAutor')?.addEventListener('input', (ev) => {
      window.clearTimeout(this._temporizadorAutor);
      this._temporizadorAutor = window.setTimeout(() => {
        this._estado.autor = ev.target.value.trim();
        this._estado.pagina = 1;
        void this.recargar();
      }, 300);
    });

    for (const [id, clave] of [['inputAuditDesde', 'desde'], ['inputAuditHasta', 'hasta']]) {
      document.getElementById(id)?.addEventListener('change', (ev) => {
        this._estado[clave] = ev.target.value || '';
        this._estado.periodo = 'custom';
        this._estado.pagina = 1;
        void this.recargar();
      });
    }

    const cerrarDrawer = document.getElementById('btnAuditDrawerClose');
    if (cerrarDrawer && cerrarDrawer.dataset.auditCerrar !== '1') {
      cerrarDrawer.dataset.auditCerrar = '1';
      cerrarDrawer.addEventListener('click', () => AuditoriaDrawer.cerrar());
    }

    const btnExportAudit = document.getElementById('btnExportAuditCSV');
    if (btnExportAudit && btnExportAudit.dataset.exportBound !== '1') {
      btnExportAudit.dataset.exportBound = '1';
      btnExportAudit.addEventListener('click', () => {
        window.PDI?.Exportar?.solicitar({
          id: 'auditoria',
          boton: btnExportAudit,
          titulo: 'Exportar bitácora de auditoría',
          subtitulo: 'Confirmación de generación de reporte forense',
          descripcion: 'Se generará un archivo CSV con la trazabilidad de los eventos filtrados.',
          unidad: 'eventos',
          legal: 'Ley N.° 29733 (Datos Personales)',
          contar: () => this._total,
          generar: () => this.exportarCSV(),
        });
      });
    }

    this._sortMenu = initSortMenu({
      id: 'AuditoriaSort',
      onSelect: (valor) => {
        this._estado.orden = ORDENES.includes(valor) ? valor : 'reciente';
        this._estado.pagina = 1;
        void this.recargar();
      },
    });

    if (!varianteEnlazada) {
      varianteEnlazada = true;
      Responsive.alCambiarDeVariante(() => this._pintarTabla());
    }
  },

  _sincronizarControles() {
    const e = this._estado;
    const buscar = document.getElementById('inputAuditSearch');
    if (buscar) buscar.value = e.q;
    this._pintarBotonLimpiarBusqueda();

    const autor = document.getElementById('inputAuditAutor');
    if (autor) autor.value = e.autor;

    const desde = document.getElementById('inputAuditDesde');
    const hasta = document.getElementById('inputAuditHasta');
    if (desde) desde.value = e.desde;
    if (hasta) hasta.value = e.hasta;

    const panel = document.getElementById('panelAuditRango');
    if (panel) panel.hidden = e.periodo !== 'custom';

    const size = document.getElementById('selectAuditPageSize');
    if (size) size.value = String(e.tam);

    this._sortMenu?.sync(e.orden);
    this._pintarChipActivo();
    this._pintarEtiquetaModulo();
    this._pintarSeleccionModulo();
    this._pintarSeleccionPeriodo();
  },

  _pintarBotonLimpiarBusqueda() {
    const boton = document.getElementById('btnAuditSearchClear');
    if (boton) boton.style.display = this._estado.q ? 'inline-flex' : 'none';
  },

  // --- Consulta -------------------------------------------------------------

  _claveFiltros() {
    return JSON.stringify({
      q: this._estado.q,
      modulo: this._estado.modulo,
      severidad: this._estado.severidad,
      autor: this._estado.autor,
      desde: this._estado.desde,
      hasta: this._estado.hasta,
    });
  },

  async recargar() {
    this._abort?.abort();
    this._abortRecuentos?.abort();
    this._abortRecuentos = null;
    const control = new AbortController();
    this._abort = control;

    this._cargando = true;
    document.getElementById('tbodyAuditLogs')?.setAttribute('aria-busy', 'true');
    escribirEstado(this._estado);
    this._pintarChips();
    this._pintarChipActivo();
    this._pintarEtiquetaModulo();
    this._pintarSeleccionModulo();
    this._pintarSeleccionPeriodo();
    this._renderAutores();

    const clave = this._claveFiltros();
    const facetsVigentes = Object.keys(this._facets || {}).length > 0
      && this._facetsKey === clave
      && Date.now() - this._facetsAt < TTL_RECUENTOS;
    const totalVigente = Number.isFinite(this._total)
      && this._totalKey === clave
      && Date.now() - this._totalAt < TTL_RECUENTOS;

    try {
      // Primero el listado: una sola consulta. Los recuentos viajan después,
      // en segundo plano, para que la tabla no espere por los KPIs.
      const respuesta = await fetchBitacora({
        q: this._estado.q,
        modulo: this._estado.modulo,
        severidad: this._estado.severidad,
        autor: this._estado.autor,
        desde: this._estado.desde,
        hasta: this._estado.hasta,
        orden: this._estado.orden,
        pagina: this._estado.pagina,
        tam: this._estado.tam,
        signal: control.signal,
        facets: false,
        total: false,
      });
      if (control.signal.aborted) return;

      this._cargando = false;

      if (respuesta.error) {
        const mensaje = respuesta.error === 'permiso'
          ? 'Tu cuenta no tiene permiso para ver la bitácora.'
          : 'No se pudo cargar la bitácora. Se muestra la última copia disponible.';
        if (respuesta.error !== 'permiso' && this._eventos.length) {
          // Una copia en pantalla no se borra por un fallo de red.
          ToastView.show('Auditoría', mensaje, 'warning');
          this._pintarPaginacion();
        } else {
          this._eventos = [];
          this._total = 0;
          this._facets = {};
          this._facetsKey = '';
          this._facetsAt = 0;
          this._totalKey = '';
          this._totalAt = 0;
          this._pintarAviso(mensaje);
        }
        return;
      }

      this._eventos = respuesta.logs;

      // Un filtro pudo quedarse fuera de rango tras otra consulta.
      if (this._estado.pagina > 1 && !respuesta.logs.length) {
        this._estado.pagina = 1;
        escribirEstado(this._estado);
        void this.recargar();
        return;
      }

      this._pintarKpis();
      this._pintarContadoresFaceta();
      this._renderAutores();
      this._pintarTabla();
      this._pintarPaginacion();

      if (!facetsVigentes || !totalVigente) {
        void this._cargarRecuentos(clave);
      }
    } catch (error) {
      if (error?.name === 'AbortError') return;
      this._cargando = false;
      if (this._eventos.length) {
        // El fallo de red no borra lo que ya estaba en pantalla.
        ToastView.show('Auditoría', 'No se pudo cargar la bitácora. Se muestra la última copia disponible.', 'warning');
      } else {
        this._pintarAviso('No se pudo cargar la bitácora. Revisa la conexión y vuelve a intentarlo.');
      }
    } finally {
      if (this._abort === control) {
        document.getElementById('tbodyAuditLogs')?.removeAttribute('aria-busy');
      }
    }
  },

  /**
   * Los recuentos llegan después de la tabla. Se descartan si el usuario ya
   * cambió de filtro mientras viajaban.
   */
  async _cargarRecuentos(clave) {
    this._abortRecuentos?.abort();
    const control = new AbortController();
    this._abortRecuentos = control;
    try {
      const respuesta = await fetchBitacora({
        q: this._estado.q,
        modulo: this._estado.modulo,
        severidad: this._estado.severidad,
        autor: this._estado.autor,
        desde: this._estado.desde,
        hasta: this._estado.hasta,
        orden: this._estado.orden,
        pagina: 1,
        tam: this._estado.tam,
        signal: control.signal,
        facets: true,
        total: true,
      });
      if (control.signal.aborted || this._claveFiltros() !== clave) return;

      if (respuesta.total != null) {
        this._total = respuesta.total;
        this._totalKey = clave;
        this._totalAt = Date.now();
      }
      if (respuesta.facets) {
        this._facets = respuesta.facets;
        this._facetsKey = clave;
        this._facetsAt = Date.now();
      }

      this._pintarKpis();
      this._pintarContadoresFaceta();
      this._renderAutores();
      this._pintarPaginacion();

      const sinFiltros = !this._estado.q && !this._estado.modulo && !this._estado.severidad
        && !this._estado.autor && !this._estado.desde && !this._estado.hasta;
      if (this._eventos.length && this._facets && sinFiltros
        && this._estado.pagina === 1 && this._estado.orden === 'reciente') {
        guardarCache('bitacora', {
          logs: this._eventos,
          total: this._total,
          pagina: 1,
          tam: this._estado.tam,
          facets: this._facets,
        }, { ttlMs: TTL.bitacora, maxBytes: 2_000_000 });
      }
    } catch (error) {
      if (error?.name !== 'AbortError') {
        // Los recuentos son secundarios: si fallan, la tabla y los valores
        // anteriores siguen siendo válidos.
      }
    } finally {
      if (this._abortRecuentos === control) this._abortRecuentos = null;
    }
  },

  // --- Acciones de filtro ---------------------------------------------------

  aplicarModulo(valor) {
    this._estado.modulo = valor === 'all' ? '' : valor;
    this._estado.pagina = 1;
    void this.recargar();
  },

  aplicarPeriodo(valor) {
    this._estado.periodo = PERIODOS.includes(valor) ? valor : 'all';
    const fechas = fechasDePeriodo(this._estado.periodo);
    this._estado.desde = fechas.desde;
    this._estado.hasta = fechas.hasta;
    this._estado.pagina = 1;

    const panel = document.getElementById('panelAuditRango');
    if (panel) panel.hidden = this._estado.periodo !== 'custom';
    if (this._estado.periodo !== 'custom') {
      const desde = document.getElementById('inputAuditDesde');
      const hasta = document.getElementById('inputAuditHasta');
      if (desde) desde.value = '';
      if (hasta) hasta.value = '';
    }
    void this.recargar();
  },

  alternarFiltroInterno(id) {
    Dropdown.alternarInterno(id);
  },

  irAPagina(pagina) {
    if (!Number.isFinite(pagina) || pagina < 1) return;
    const totalPaginas = Math.max(1, Math.ceil(this._total / this._estado.tam));
    if (pagina > totalPaginas) return;
    this._estado.pagina = pagina;
    void this.recargar();
  },

  limpiarFiltros() {
    const { orden, tam } = this._estado;
    this._estado = { ...estadoInicial(), orden, tam };
    const buscar = document.getElementById('inputAuditSearch');
    if (buscar) buscar.value = '';
    this._sincronizarControles();
    void this.recargar();
  },

  quitarChip(clave) {
    if (clave === 'periodo') {
      this.aplicarPeriodo('all');
      return;
    }
    if (clave === 'desde' || clave === 'hasta') {
      this._estado[clave] = '';
      this._estado.periodo = 'custom';
    } else if (clave === 'q') {
      const buscar = document.getElementById('inputAuditSearch');
      if (buscar) buscar.value = '';
      this._estado.q = '';
      this._pintarBotonLimpiarBusqueda();
    } else if (clave === 'severidad') {
      this._estado.severidad = '';
    } else {
      this._estado[clave] = '';
    }
    this._estado.pagina = 1;
    void this.recargar();
  },

  // --- Pintura --------------------------------------------------------------

  _pintarKpis() {
    const porSeveridad = this._facets?.severidad || {};
    const relevante = Number(porSeveridad.relevante) || 0;
    const sensible = Number(porSeveridad.sensible) || 0;
    const sinClasificar = Number(porSeveridad.sin_clasificar) || 0;
    const rutinario = Number(porSeveridad.rutinario) || 0;
    // Cada chip se cuenta sin su propio filtro, así que «Todos» es la suma de
    // la faceta y no el total ya filtrado.
    const universo = relevante + sensible + sinClasificar + rutinario;

    const asignar = (id, valor) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(valor);
    };
    asignar('auditKpiTotal', universo);
    asignar('auditKpiRutinario', rutinario);
    asignar('auditKpiRelevante', relevante);
    asignar('auditKpiSensible', sensible);
    asignar('auditKpiSinClasificar', sinClasificar);

    const chipSin = document.querySelector('[data-severidad="sin_clasificar"]');
    if (chipSin) chipSin.hidden = sinClasificar === 0;
  },

  _pintarContadoresFaceta() {
    const porModulo = this._facets?.modulo || {};
    // «Todos los módulos» se cuenta sin el filtro de módulo, igual que cada
    // opción: el total ya filtrado no sirve para volver a «todos».
    const universo = Object.values(porModulo).reduce((suma, n) => suma + (Number(n) || 0), 0);
    const poner = (id, valor) => {
      const el = document.getElementById(id);
      if (el) el.textContent = `(${valor})`;
    };
    poner('countFacetAuditModulo-all', universo);
    document.querySelectorAll('[id^="countFacetAuditModulo-"]').forEach((el) => {
      const valor = el.id.slice('countFacetAuditModulo-'.length);
      if (valor !== 'all') poner(el.id, Number(porModulo[valor]) || 0);
    });
  },

  _pintarChipActivo() {
    document.querySelectorAll('.audit-kpi-chip[data-severidad]').forEach((chip) => {
      chip.setAttribute('aria-pressed', String((chip.dataset.severidad || '') === this._estado.severidad));
    });
  },

  _pintarEtiquetaModulo() {
    const el = document.getElementById('labelAuditModulo');
    if (el) el.textContent = this._estado.modulo || 'Todos los módulos';
  },

  _pintarSeleccionModulo() {
    document.querySelectorAll('#menuAuditModulo .padron-dropdown-item').forEach((item) => {
      const valor = item.getAttribute('data-value');
      item.classList.toggle('selected', valor === 'all' ? !this._estado.modulo : valor === this._estado.modulo);
    });
  },

  _pintarSeleccionPeriodo() {
    const valor = this._estado.periodo;
    document.querySelectorAll('#menuAuditPeriodo .padron-dropdown-item').forEach((item) => {
      item.classList.toggle('selected', item.getAttribute('data-value') === valor);
    });
    const etiquetas = {
      all: 'Todas las fechas',
      today: 'Hoy',
      week: 'Últimos 7 días',
      month: 'Últimos 30 días',
      custom: 'Desde / hasta',
    };
    const label = document.getElementById('labelAuditPeriodo');
    if (label) label.textContent = etiquetas[valor] || etiquetas.all;
  },

  _renderAutores() {
    const lista = document.getElementById('auditAutores');
    if (!lista) return;
    const autores = Array.isArray(this._facets?.autor) ? this._facets.autor : [];
    lista.innerHTML = autores
      .map((a) => {
        const valor = a.usuario || a.nombre;
        const etiqueta = a.usuario ? `${a.nombre} (@${a.usuario})` : a.nombre;
        return `<option value="${escapar(valor)}">${escapar(etiqueta)}</option>`;
      })
      .join('');
  },

  _pintarChips() {
    const barra = document.getElementById('auditActiveChipsBar');
    const lista = document.getElementById('auditActiveChipsList');
    if (!barra || !lista) return;

    const chips = [];
    const e = this._estado;
    if (e.q) chips.push({ clave: 'q', texto: `Búsqueda: “${e.q}”` });
    if (e.modulo) chips.push({ clave: 'modulo', texto: `Módulo: ${e.modulo}` });
    if (e.severidad) chips.push({ clave: 'severidad', texto: `Severidad: ${ETIQUETA_SEVERIDAD[e.severidad] || e.severidad}` });
    if (e.autor) chips.push({ clave: 'autor', texto: `Autor: ${e.autor}` });
    if (e.periodo === 'custom' && (e.desde || e.hasta)) {
      chips.push({ clave: 'periodo', texto: `Fechas: ${e.desde || '…'} a ${e.hasta || '…'}` });
    } else if (e.periodo !== 'all' && e.periodo !== 'custom') {
      const etiqueta = { today: 'Hoy', week: 'Últimos 7 días', month: 'Últimos 30 días' }[e.periodo];
      chips.push({ clave: 'periodo', texto: `Período: ${etiqueta}` });
    }

    barra.classList.toggle('is-visible', chips.length > 0);
    lista.innerHTML = chips.map((chip) => `
      <span class="padron-chip">
        <span>${escapar(chip.texto)}</span>
        <button type="button" class="padron-chip-remove" data-quitar-chip="${escapar(chip.clave)}"
          aria-label="Quitar filtro ${escapar(chip.texto)}">
          ${iconHtml('accion.cerrar', { size: 10 })}
        </button>
      </span>
    `).join('');

    if (!lista.dataset.enlazado) {
      lista.dataset.enlazado = '1';
      lista.addEventListener('click', (ev) => {
        const boton = ev.target.closest('[data-quitar-chip]');
        if (boton) this.quitarChip(boton.dataset.quitarChip);
      });
    }

    // El contador del botón «Filtros» cuenta solo lo que vive en ese panel:
    // la búsqueda y la severidad tienen su propio control a la vista.
    const enPanel = [e.modulo, e.autor, e.periodo !== 'all' ? e.periodo : ''].filter(Boolean).length;
    const contador = document.getElementById('auditActiveFiltersCount');
    if (contador) {
      contador.textContent = String(enPanel);
      contador.style.display = enPanel ? 'inline-flex' : 'none';
    }
    document.getElementById('btnDropdownAuditFilterPanel')
      ?.classList.toggle('has-filters', enPanel > 0);
  },

  _pintarTabla() {
    const tbody = document.getElementById('tbodyAuditLogs');
    const movil = document.getElementById('mobileCardsAuditoria');
    const enMovil = Responsive.esMovil();
    if (tbody) tbody.innerHTML = '';
    if (movil) movil.innerHTML = '';

    if (!this._eventos.length) {
      const mensaje = this._cargando
        ? 'Cargando bitácora…'
        : 'No hay eventos con estos filtros.';
      if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="audit-estado-celda">${escapar(mensaje)}</td></tr>`;
      if (movil) movil.innerHTML = `<div class="audit-estado-celda">${escapar(mensaje)}</div>`;
      return;
    }

    if (enMovil) {
      if (movil) movil.innerHTML = this._eventos.map((evento) => this._tarjeta(evento)).join('');
      return;
    }

    if (tbody) tbody.innerHTML = this._eventos.map((evento) => this._fila(evento)).join('');
  },

  _fila(evento) {
    const id = escapar(evento.id);
    const fecha = this._fecha(evento);
    const severidad = ETIQUETA_SEVERIDAD[evento.severidad] || 'Sin clasificar';
    return `
      <tr class="audit-row" data-audit-row="${id}">
        <td class="audit-col-sev">
          <div class="audit-sev-cell">
            <span class="audit-sev-dot ${claseSeveridad(evento.severidad)}" aria-hidden="true"></span>
            <span class="audit-sev-label">${escapar(severidad)}</span>
          </div>
        </td>
        <td>
          <div class="audit-evento">
            <div class="audit-evento-texto">
              <strong class="audit-titulo">${escapar(evento.titulo)}</strong>
              ${evento.resumen ? `<span class="audit-resumen">${escapar(evento.resumen)}</span>` : ''}
            </div>
          </div>
        </td>
        <td><span class="audit-modulo">${escapar(evento.modulo)}</span></td>
        <td>
          <div class="audit-autor">
            <span class="audit-avatar" aria-hidden="true">${escapar(iniciales(evento.autor.nombre))}</span>
            <div class="audit-autor-texto">
              <span class="audit-autor-nombre">${escapar(evento.autor.nombre)}</span>
              <span class="audit-autor-detalle">
                ${evento.autor.usuario ? `@${escapar(evento.autor.usuario)}` : ''}
                ${evento.autor.rol ? `· ${escapar(evento.autor.rol)}` : ''}
              </span>
            </div>
          </div>
        </td>
        <td class="audit-registro" title="${escapar(evento.entidad.etiqueta || '')}">${evento.entidad.etiqueta ? escapar(evento.entidad.etiqueta) : '—'}</td>
        <td class="audit-sede">${escapar(this._sede(evento))}</td>
        <td class="audit-fecha">${fecha}</td>
        <td class="audit-col-accion">
          <div class="row-actions">
            <button type="button" class="row-action audit-detail-btn" data-audit-id="${id}"
              aria-label="Ver detalle del cambio: ${escapar(evento.titulo)}" title="Ver detalle">
              ${iconHtml('accion.ver', { size: 15 })}
            </button>
          </div>
        </td>
      </tr>
    `;
  },

  _tarjeta(evento) {
    const id = escapar(evento.id);
    const severidad = ETIQUETA_SEVERIDAD[evento.severidad] || 'Sin clasificar';
    return `
      <article class="audit-card">
        <div class="audit-card-top">
          <span class="audit-sev-dot ${claseSeveridad(evento.severidad)}" aria-hidden="true"></span>
          <div class="audit-evento-texto">
            <strong class="audit-titulo">${escapar(evento.titulo)}</strong>
            ${evento.resumen ? `<span class="audit-resumen">${escapar(evento.resumen)}</span>` : ''}
          </div>
          <span class="audit-sev-label">${escapar(severidad)}</span>
        </div>
        <dl class="audit-card-meta">
          <div><dt>Módulo</dt><dd>${escapar(evento.modulo)}</dd></div>
          <div><dt>Autor</dt><dd>${escapar(evento.autor.nombre)}${evento.autor.usuario ? ` (@${escapar(evento.autor.usuario)})` : ''}</dd></div>
          <div><dt>Registro</dt><dd>${evento.entidad.etiqueta ? escapar(evento.entidad.etiqueta) : '—'}</dd></div>
          <div><dt>Sede</dt><dd>${escapar(this._sede(evento))}</dd></div>
          <div><dt>Fecha</dt><dd>${this._fecha(evento)}</dd></div>
        </dl>
        <button type="button" class="btn-action secondary audit-card-btn" data-audit-id="${id}">
          ${iconHtml('accion.ver', { size: 14 })} Ver detalle
        </button>
      </article>
    `;
  },

  _fecha(evento) {
    const absoluta = formatearFechaAbsoluta(evento.iso);
    const relativa = formatearFechaRelativa(evento.iso);
    return `<time datetime="${escapar(evento.iso)}" title="${escapar(absoluta)}">${escapar(relativa)}</time>`;
  },

  /**
   * La sede no existe para todos los tipos de cambio. Una cuenta o un ajuste
   * de administración no pertenece a una sede: se dice «Global» en lugar de
   * dejar un guion que parece un dato faltante.
   */
  _sede(evento) {
    return sedeDe(evento);
  },

  _pintarPaginacion() {
    const info = document.getElementById('auditPaginationInfo');
    const total = Number(this._total) || 0;
    const tam = this._estado.tam;
    const pagina = this._estado.pagina;
    const inicio = total ? (pagina - 1) * tam + 1 : 0;
    const fin = Math.min(pagina * tam, total);

    if (info) {
      info.textContent = total
        ? `Mostrando ${inicio}–${fin} de ${total} eventos`
        : 'Sin eventos';
    }

    const totalPaginas = Math.max(1, Math.ceil(total / tam));
    const prev = document.getElementById('btnAuditPagePrev');
    const next = document.getElementById('btnAuditPageNext');
    if (prev) prev.disabled = pagina <= 1;
    if (next) next.disabled = pagina >= totalPaginas;

    const actual = document.getElementById('auditCurrentPageNum');
    if (actual) actual.textContent = `Página ${pagina} de ${totalPaginas}`;
  },

  _pintarAviso(mensaje) {
    const tbody = document.getElementById('tbodyAuditLogs');
    const movil = document.getElementById('mobileCardsAuditoria');
    if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="audit-estado-celda">${escapar(mensaje)}</td></tr>`;
    if (movil) movil.innerHTML = `<div class="audit-estado-celda">${escapar(mensaje)}</div>`;
  },

  // --- Detalle --------------------------------------------------------------

  abrirDetalle(id, disparador) {
    const evento = this._eventos.find((e) => e.id === id);
    if (!evento) return;
    this._disparadorDetalle = disparador || null;
    AuditoriaDrawer.abrir(evento, disparador || null);
  },

  openLogDetail(id) {
    this.abrirDetalle(id);
  },

  // --- Exportación ----------------------------------------------------------

  async exportarCSV() {
    const filas = [];
    let pagina = 1;
    let total = Infinity;
    while (filas.length < 1000 && filas.length < total) {
      const respuesta = await fetchBitacora({
        q: this._estado.q,
        modulo: this._estado.modulo,
        severidad: this._estado.severidad,
        autor: this._estado.autor,
        desde: this._estado.desde,
        hasta: this._estado.hasta,
        orden: this._estado.orden,
        pagina,
        tam: 50,
        facets: false,
        total: pagina === 1,
      });
      if (respuesta.error) break;
      if (respuesta.total != null) total = respuesta.total;
      filas.push(...respuesta.logs);
      if (!respuesta.logs.length) break;
      pagina += 1;
    }

    if (!filas.length) throw new Error('No se pudo cargar la bitácora.');

    const encabezados = ['Fecha', 'Título', 'Módulo', 'Severidad', 'Autor', 'Usuario', 'Rol', 'Entidad', 'Resumen'];
    const cuerpo = filas.map((e) => [
      formatearFechaAbsoluta(e.iso),
      e.titulo,
      e.modulo,
      ETIQUETA_SEVERIDAD[e.severidad] || '',
      e.autor.nombre,
      e.autor.usuario,
      e.autor.rol,
      e.entidad.etiqueta,
      e.resumen,
    ]);

    return CsvExporter.descargar(`auditoria_${hoyLima()}.csv`, encabezados, cuerpo);
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.AuditView = AuditView;
  window.toggleAuditRow = (id) => AuditView.abrirDetalle(id);
}
