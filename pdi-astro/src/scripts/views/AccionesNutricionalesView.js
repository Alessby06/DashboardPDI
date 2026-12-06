// ===========================================================================
//  Vista: Acciones Nutricionales, Monitoreo y Campañas (Desayuno Infantil - Ficha A6)
// ===========================================================================
//  Administra las subvistas y los 4 instrumentos operativos de la Ficha A6:
//  - Pestaña 1: Control antropométrico individual CRED (SaludCredView)
//  - Pestaña 2: Monitoreo de reparto, capacitaciones, sesiones y campañas CRED
// ===========================================================================
import { AccionNutricionalModel } from '../models/AccionNutricionalModel.js';
import { BeneficiarioModel } from '../models/BeneficiarioModel.js';
import { VoluntarioModel } from '../models/VoluntarioModel.js';
import { TalleresReposteriaView } from './TalleresReposteriaView.js';
import { EncuentrosJacView } from './EncuentrosJacView.js';
import { ToastView } from './ToastView.js';
import { escapar } from '../utils/HtmlHelper.js';
import '../ui/SelectionDrawer.js';
import { pintarFilas } from '../utils/FlipTabla.js';
import { CsvExporter } from '../utils/CsvExporter.js';
import { confirmar } from '../ui/confirmacion.js';
import { resizeLenis } from '../core/ScrollPane.js';
import { registrarFallo, limpiarFallo } from '../core/registroFallos.js';
import { hoyLocal } from '../utils/fechaLocal.js';

function porId(id) {
  return document.getElementById(id);
}

function hoyISO() {
  return hoyLocal();
}

function usuarioActivo() {
  try {
    return {
      nombre: localStorage.getItem('pdi_usuario_nombre') || 'Facilitadora Nutricional',
      rol: localStorage.getItem('pdi_active_role') || 'facilitadora',
    };
  } catch {
    return { nombre: 'Facilitadora Nutricional', rol: 'facilitadora' };
  }
}

export const AccionesNutricionalesView = {
  _tabActiva: 'individual',
  _subseccionActiva: 'monitoreo',
  _raizEnlazada: null,

  init() {
    // El DOM se reemplaza al navegar con ClientRouter. El marcador es la raíz
    // de la página, no un booleano del módulo: al volver a /salud hay que
    // enlazar los botones nuevos, pero en un refresco de datos no.
    const raiz = document.getElementById('view-salud');
    const entradaNueva = Boolean(raiz && this._raizEnlazada !== raiz);
    if (entradaNueva) {
      this._raizEnlazada = raiz;
      this._colectivaSincronizada = false;
      this.enlazarPestanasPrincipales();
      this.enlazarSubsecciones();
      this.enlazarFormularioMonitoreo();
      this.enlazarFormularioCapacitacion();
      this.enlazarFormularioSesionFamilias();
      this.enlazarFormularioCampanaSalud();
      this._aplicarVistaDesdeUrl();
    }

    // Mientras la nube responde se muestra lo que haya; al hidratar o migrar
    // se vuelve a pintar con la copia confirmada.
    if (!this._escuchaDatos) {
      this._escuchaDatos = true;
      document.addEventListener('pdi:datos-actualizados', () => {
        if (this._tabActiva === 'colectiva') this._refrescarColectiva();
      });
    }

    // En una entrada nueva, la pestaña por defecto (Individual) no necesita
    // nada de esta vista. En un refresco de datos, solo se repinta la pestaña
    // visible: las demás se montan al abrirlas.
    if (!entradaNueva && this._tabActiva === 'colectiva') {
      this._refrescarColectiva();
    }
  },

  /**
   * Pinta solo la Ficha A6 (Colectiva): sus tablas y los selectores de sus
   * formularios. Se llama al abrir la pestaña o cuando llegan datos con ella
   * visible; nunca en el arranque de la pestaña Individual.
   */
  _refrescarColectiva() {
    this.poblarAsistentesCapacitacion();
    this.actualizarSelectorUsuarios();
    this.poblarFacilitadores('monRepFacilitadora');
    this.poblarFacilitadores('sesFamFacilitadora');
    this.renderTodasLasTablas();
  },

  /** La descarga de acciones y sesiones se hace la primera vez que se abre. */
  _sincronizarColectiva() {
    if (this._colectivaSincronizada) return;
    this._colectivaSincronizada = true;
    void this.sincronizar();
  },

  /** Aplica la pestaña y subsección que pide la URL al entrar a la página. */
  _aplicarVistaDesdeUrl() {
    const urlParams = new URLSearchParams(window.location.search);
    const subview = urlParams.get('subview') || urlParams.get('tab');
    if (subview === 'colectiva' || subview === 'campanas' || subview === 'capacitaciones') {
      this.cambiarPestanaPrincipal('colectiva');
      if (subview === 'campanas') this.cambiarSubseccion('campanas');
      if (subview === 'capacitaciones') this.cambiarSubseccion('capacitaciones');
    } else if (subview === 'reposteria') {
      this.cambiarPestanaPrincipal('reposteria');
    } else if (subview === 'jac') {
      this.cambiarPestanaPrincipal('jac');
    } else {
      // Entrada limpia (o regreso por SPA): la vista vuelve a Individual y el
      // estado del módulo no puede quedar apuntando a la pestaña anterior.
      this.cambiarPestanaPrincipal('individual');
    }
  },

  /** Personas del sistema para los campos de facilitación; conserva el valor. */
  poblarFacilitadores(id, actual = '') {
    const select = porId(id);
    if (!select) return;
    const elegido = String(select.value || actual || usuarioActivo().nombre).trim();
    const nombres = new Set([elegido, usuarioActivo().nombre]);
    VoluntarioModel.getAll()
      .filter((v) => v.estado !== 'Inactivo')
      .forEach((v) => {
        const nombre = `${v.nombres} ${v.apellidos}`.trim();
        if (nombre) nombres.add(nombre);
      });
    const lista = [...nombres]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    select.innerHTML = `<option value="">Selecciona...</option>`
      + lista.map((nombre) => `<option value="${escapar(nombre)}">${escapar(nombre)}</option>`).join('');
    select.value = elegido;
    window.PDI?.SelectionDrawer?.refresh?.(select);
  },

  /** Sube lo viejo de localStorage y refresca la copia de la nube. */
  async sincronizar() {
    try {
      const migracion = await AccionNutricionalModel.migrarLocales();
      if (migracion.errores > 0) {
        ToastView.show(
          'Migración parcial',
          `Se subieron ${migracion.migrados} registros; ${migracion.errores} quedaron pendientes en este equipo.`,
          'warning',
        );
      }
      await AccionNutricionalModel.recargar();
      await AccionNutricionalModel.cargarSesiones();
      limpiarFallo('acciones');
    } catch (err) {
      registrarFallo('acciones', 'No se pudieron cargar las acciones.', err?.message || err);
    }
    this.renderTodasLasTablas();
  },

  enlazarPestanasPrincipales() {
    const btnInd = porId('tabBtnSaludIndividual');
    const btnCol = porId('tabBtnSaludColectiva');
    const btnRep = porId('tabBtnSaludReposteria');
    const btnJac = porId('tabBtnSaludJac');

    if (btnInd) {
      btnInd.addEventListener('click', () => this.cambiarPestanaPrincipal('individual'));
    }
    if (btnCol) {
      btnCol.addEventListener('click', () => this.cambiarPestanaPrincipal('colectiva'));
    }
    if (btnRep) {
      btnRep.addEventListener('click', () => this.cambiarPestanaPrincipal('reposteria'));
    }
    if (btnJac) {
      btnJac.addEventListener('click', () => this.cambiarPestanaPrincipal('jac'));
    }

    // WAI-ARIA tabs: solo la pestaña activa está en el orden de tabulación y
    // las flechas mueven el foco (con activación automática). Home/End van a
    // los extremos. El listener vive en el tablist y se enlaza una sola vez
    // por documento junto con el resto de `init`.
    const tablist = document.querySelector('.salud-view-tabs[role="tablist"]');
    if (tablist) {
      tablist.addEventListener('keydown', (evento) => {
        const tabs = [...tablist.querySelectorAll('[role="tab"]')];
        const actual = tabs.indexOf(document.activeElement);
        if (actual === -1) return;

        let destino = null;
        if (evento.key === 'ArrowRight') destino = (actual + 1) % tabs.length;
        else if (evento.key === 'ArrowLeft') destino = (actual - 1 + tabs.length) % tabs.length;
        else if (evento.key === 'Home') destino = 0;
        else if (evento.key === 'End') destino = tabs.length - 1;
        if (destino === null) return;

        evento.preventDefault();
        tabs[destino].focus();
        tabs[destino].click();
      });
    }

    const btnExportMon = porId('btnExportMonitoreoRepartoCSV');
    if (btnExportMon) {
      btnExportMon.addEventListener('click', () => this.exportarMonitoreoCSV());
    }

    const btnExportCap = porId('btnExportCapacitacionesCSV');
    if (btnExportCap) {
      btnExportCap.addEventListener('click', () => this.exportarCapacitacionesCSV());
    }

    const btnExportSes = porId('btnExportSesionesFamiliasCSV');
    if (btnExportSes) {
      btnExportSes.addEventListener('click', () => this.exportarSesionesFamiliasCSV());
    }

    const btnExportCam = porId('btnExportCampanasSaludCSV');
    if (btnExportCam) {
      btnExportCam.addEventListener('click', () => this.exportarCampanasSaludCSV());
    }
  },

  cambiarPestanaPrincipal(tab) {
    this._tabActiva = tab;
    const btnInd = porId('tabBtnSaludIndividual');
    const btnCol = porId('tabBtnSaludColectiva');
    const btnRep = porId('tabBtnSaludReposteria');
    const btnJac = porId('tabBtnSaludJac');
    const viewInd = porId('viewSaludIndividual');
    const viewCol = porId('viewSaludColectiva');
    const viewRep = porId('viewSaludReposteria');
    const viewJac = porId('viewSocialJac');

    if (btnInd) {
      btnInd.classList.toggle('active', tab === 'individual');
      btnInd.setAttribute('aria-selected', tab === 'individual' ? 'true' : 'false');
      btnInd.tabIndex = tab === 'individual' ? 0 : -1;
    }
    if (btnCol) {
      btnCol.classList.toggle('active', tab === 'colectiva');
      btnCol.setAttribute('aria-selected', tab === 'colectiva' ? 'true' : 'false');
      btnCol.tabIndex = tab === 'colectiva' ? 0 : -1;
    }
    if (btnRep) {
      btnRep.classList.toggle('active', tab === 'reposteria');
      btnRep.setAttribute('aria-selected', tab === 'reposteria' ? 'true' : 'false');
      btnRep.tabIndex = tab === 'reposteria' ? 0 : -1;
    }
    if (btnJac) {
      btnJac.classList.toggle('active', tab === 'jac');
      btnJac.setAttribute('aria-selected', tab === 'jac' ? 'true' : 'false');
      btnJac.tabIndex = tab === 'jac' ? 0 : -1;
    }

    if (viewInd) viewInd.style.display = tab === 'individual' ? '' : 'none';
    if (viewCol) viewCol.style.display = tab === 'colectiva' ? '' : 'none';
    if (viewRep) viewRep.style.display = tab === 'reposteria' ? '' : 'none';
    if (viewJac) {
      viewJac.classList.toggle('active', tab === 'jac');
      viewJac.style.display = tab === 'jac' ? 'block' : 'none';
    }

    try {
      const url = new URL(window.location);
      if (tab === 'colectiva' || tab === 'reposteria' || tab === 'jac') {
        url.searchParams.set('subview', tab);
      } else {
        url.searchParams.delete('subview');
      }
      window.history.replaceState({}, '', url);
    } catch (e) {}

    if (tab === 'colectiva') {
      this._sincronizarColectiva();
      this._refrescarColectiva();
    } else if (tab === 'reposteria') {
      // init enlaza el formulario una sola vez y pinta con los datos actuales.
      TalleresReposteriaView.init();
    } else if (tab === 'jac') {
      void EncuentrosJacView.init();
    }

    const TITULOS = {
      individual: 'Desayuno Infantil',
      colectiva: 'Sesiones, Monitoreo y Campañas',
      reposteria: 'Talleres de Repostería',
      jac: 'Encuentros JAC',
    };
    document.title = `${TITULOS[tab] || TITULOS.individual} | Sistema PDI (Astro)`;

    resizeLenis(window.__pdiScroll?.main);
  },

  enlazarSubsecciones() {
    const botones = [
      { id: 'btnSubSaludMonitoreo', sub: 'monitoreo' },
      { id: 'btnSubSaludCapacitacion', sub: 'capacitacion' },
      { id: 'btnSubSaludSesiones', sub: 'sesiones' },
      { id: 'btnSubSaludCampanas', sub: 'campanas' },
    ];

    botones.forEach(({ id, sub }) => {
      const btn = porId(id);
      if (btn) {
        btn.addEventListener('click', () => this.cambiarSubseccion(sub));
      }
    });
  },

  cambiarSubseccion(sub) {
    this._subseccionActiva = sub;

    const botones = {
      monitoreo: porId('btnSubSaludMonitoreo'),
      capacitacion: porId('btnSubSaludCapacitacion'),
      sesiones: porId('btnSubSaludSesiones'),
      campanas: porId('btnSubSaludCampanas'),
    };

    const secciones = {
      monitoreo: porId('secSaludMonitoreo'),
      capacitacion: porId('secSaludCapacitacion'),
      sesiones: porId('secSaludSesiones'),
      campanas: porId('secSaludCampanas'),
    };

    Object.keys(botones).forEach(k => {
      if (botones[k]) botones[k].classList.toggle('active', k === sub);
      if (secciones[k]) secciones[k].style.display = k === sub ? '' : 'none';
    });
    resizeLenis(window.__pdiScroll?.main);
  },

  // --- 1. MONITOREO DE REPARTO E INOCUIDAD (HOJA 1) ---
  enlazarFormularioMonitoreo() {
    const form = porId('formMonitoreoReparto');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    const inputFecha = porId('monRepFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    const inputFac = porId('monRepFacilitadora');
    this.poblarFacilitadores('monRepFacilitadora', inputFac?.value || usuarioActivo().nombre);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('monRepSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'El lugar de reparto es obligatorio', 'warning');
        return;
      }

      const items = {
        incidenteAlimentos: Boolean(porId('chkIncidenteAlim')?.checked),
        sobraronRaciones: Boolean(porId('chkSobroRaciones')?.checked),
        inadecuadaManipulacion: Boolean(porId('chkInadecuadaManip')?.checked),
        baldesBolsasPiso: Boolean(porId('chkBaldesPiso')?.checked),
        ambienteSucio: Boolean(porId('chkAmbienteSucio')?.checked),
      };

      const distrito = porId('monRepDistrito')?.value || 'Comas';
      const modalidad = porId('monRepModalidad')?.value || 'Comunitaria';
      const estrategia = porId('monRepEstrategia')?.value || 'Desayuno Infantil';
      const facilitadora = porId('monRepFacilitadora')?.value || usuarioActivo().nombre;
      const fecha = porId('monRepFecha')?.value || hoyISO();
      const familias = parseInt(porId('monRepFamiliasOrientadas')?.value || '0', 10);
      const obs = porId('monRepObservaciones')?.value || '';

      if (this._guardando) return;
      this._guardando = true;
      const boton = form.querySelector('button[type="submit"]');
      if (boton) boton.disabled = true;

      try {
        const registro = await AccionNutricionalModel.guardarMonitoreo({
          fecha,
          sede,
          distrito,
          modalidad,
          estrategia,
          facilitadora,
          items,
          familiasOrientadas: familias,
          observacionesDetalle: obs,
        });
        if (!registro) return;

        ToastView.show('Monitoreo registrado', `Supervisión de reparto en ${sede} guardada exitosamente`, 'success');
        form.reset();
        if (inputFecha) inputFecha.value = hoyISO();
        if (inputFac) inputFac.value = usuarioActivo().nombre;
        this.renderTablaMonitoreos();
      } finally {
        this._guardando = false;
        if (boton) boton.disabled = false;
      }
    });
  },

  // --- 2. CAPACITACIONES A VOLUNTARIAS (HOJA 2) ---
  poblarAsistentesCapacitacion() {
    const select = porId('capVolAsistentes');
    if (!select) return;
    const marcados = new Set([...select.selectedOptions].map((opcion) => opcion.value));
    const activos = VoluntarioModel.getAll().filter((v) => v.estado !== 'Inactivo');
    select.innerHTML = activos.length
      ? activos.map((v) => {
          const nombre = `${v.nombres} ${v.apellidos}`.trim();
          return `<option value="${escapar(v._qid)}" data-codigo="${escapar(v.codigo)}">${escapar(nombre)}${v.codigo ? ` · ${escapar(v.codigo)}` : ''}</option>`;
        }).join('')
      : `<option value="" disabled>No hay voluntarias activas en el padrón.</option>`;
    [...select.options].forEach((opcion) => {
      opcion.selected = marcados.has(opcion.value);
    });
    window.PDI?.SelectionDrawer?.refresh?.(select);
    this._actualizarConteoAsistentes();
  },

  _actualizarConteoAsistentes() {
    const select = porId('capVolAsistentes');
    const total = select
      ? [...select.selectedOptions].filter((opcion) => opcion.value).length
      : 0;
    const input = porId('capVolParticipantes');
    if (input) input.value = String(total);
  },

  enlazarFormularioCapacitacion() {
    const form = porId('formCapacitacionVoluntarias');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    form.addEventListener('change', (e) => {
      if (e.target.id === 'capVolAsistentes') this._actualizarConteoAsistentes();
    });

    const inputFecha = porId('capVolFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    const selectSede = porId('capVolSede');
    const selectDistrito = porId('capVolDistrito');
    if (selectSede && selectDistrito) {
      selectSede.addEventListener('change', () => {
        const distrito = selectSede.selectedOptions?.[0]?.dataset?.distrito;
        if (distrito) selectDistrito.value = distrito;
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('capVolSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'El lugar de la capacitación es obligatorio', 'warning');
        return;
      }

      const tematicas = [...(porId('capVolTematicas')?.selectedOptions || [])]
        .filter((opcion) => opcion.value)
        .map((opcion) => opcion.value);

      if (!tematicas.length) {
        ToastView.show('Selecciona temáticas', 'Debes marcar al menos un tema abordado en la capacitación', 'warning');
        return;
      }

      const asistentes = [...(porId('capVolAsistentes')?.selectedOptions || [])]
        .filter((opcion) => opcion.value)
        .map((opcion) => ({ id: opcion.value, codigo: opcion.dataset.codigo || '' }));
      if (!asistentes.length) {
        ToastView.show('Selecciona asistentes', 'Marca al menos una voluntaria que haya asistido.', 'warning');
        return;
      }

      const fecha = porId('capVolFecha')?.value || hoyISO();
      const distrito = porId('capVolDistrito')?.value || 'Comas';
      const participantes = parseInt(porId('capVolParticipantes')?.value || '0', 10);
      const canastas = parseInt(porId('capVolCanastas')?.value || '0', 10);
      const lugares = [...(porId('capVolLugaresParticipantes')?.selectedOptions || [])]
        .filter((opcion) => opcion.value)
        .map((opcion) => opcion.textContent.trim())
        .join(', ') || sede;
      const obs = porId('capVolObservaciones')?.value || '';

      if (this._guardando) return;
      this._guardando = true;
      const boton = form.querySelector('button[type="submit"]');
      if (boton) boton.disabled = true;

      try {
        const registro = await AccionNutricionalModel.guardarCapacitacion({
          fecha,
          sede,
          distrito,
          tematicas,
          participantes,
          lugaresParticipantes: lugares,
          canastas,
          observaciones: obs,
          asistentes,
        });
        if (!registro) return;

        ToastView.show('Capacitación registrada', `Jornada para voluntarias en ${sede} guardada con éxito`, 'success');
        form.reset();
        if (inputFecha) inputFecha.value = hoyISO();
        this._actualizarConteoAsistentes();
        this.renderTablaCapacitaciones();
      } finally {
        this._guardando = false;
        if (boton) boton.disabled = false;
      }
    });
  },

  // --- 3. SESIONES EDUCATIVAS A FAMILIAS (HOJA 3) ---
  enlazarFormularioSesionFamilias() {
    const form = porId('formSesionEducativaFamilias');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    const inputFecha = porId('sesFamFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    const inputFac = porId('sesFamFacilitadora');
    this.poblarFacilitadores('sesFamFacilitadora', inputFac?.value || usuarioActivo().nombre);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('sesFamSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'El lugar de la sesión es obligatorio', 'warning');
        return;
      }

      const tematicas = [...(porId('sesFamTematicas')?.selectedOptions || [])]
        .filter((opcion) => opcion.value)
        .map((opcion) => opcion.value);

      if (!tematicas.length) {
        ToastView.show('Selecciona temáticas', 'Marca al menos una temática abordada con las familias', 'warning');
        return;
      }

      const fecha = porId('sesFamFecha')?.value || hoyISO();
      const distrito = porId('sesFamDistrito')?.value || 'Comas';
      const modalidad = porId('sesFamModalidad')?.value || 'Comunitaria';
      const estrategia = porId('sesFamEstrategia')?.value || 'Desayuno Infantil';
      const facilitadora = porId('sesFamFacilitadora')?.value || usuarioActivo().nombre;
      const adultos = parseInt(porId('sesFamAdultos')?.value || '0', 10);
      const ninos = parseInt(porId('sesFamNinos')?.value || '0', 10);
      const canastas = parseInt(porId('sesFamCanastas')?.value || '0', 10);
      const obs = porId('sesFamObservaciones')?.value || '';

      if (this._guardando) return;
      this._guardando = true;
      const boton = form.querySelector('button[type="submit"]');
      if (boton) boton.disabled = true;

      try {
        const registro = await AccionNutricionalModel.guardarSesionFamilia({
          fecha,
          sede,
          distrito,
          modalidad,
          estrategia,
          facilitadora,
          tematicas,
          participantesAdultos: adultos,
          participantesNinos: ninos,
          canastas,
          observaciones: obs,
        });
        if (!registro) return;

        ToastView.show('Sesión guardada', `Taller con ${adultos} adultos y ${canastas} canastas en ${sede}`, 'success');
        form.reset();
        if (inputFecha) inputFecha.value = hoyISO();
        if (inputFac) inputFac.value = usuarioActivo().nombre;
        this.renderTablaSesionesFamilias();
      } finally {
        this._guardando = false;
        if (boton) boton.disabled = false;
      }
    });
  },

  // --- 4. CAMPAÑAS INTEGRALES CRED (HOJA 4) ---
  enlazarFormularioCampanaSalud() {
    const form = porId('formCampanaSaludCred');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    const inputFecha = porId('camSalFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const selectUser = porId('camSalBeneficiarioSelect');
      const benefId = selectUser?.value;
      if (!benefId) {
        ToastView.show('Selecciona un usuario', 'Debes elegir el niño/a atendido en la campaña', 'warning');
        return;
      }

      const opt = selectUser.options[selectUser.selectedIndex];
      const benefNombre = opt ? opt.text : 'Usuario';

      const intervenciones = [];
      document.querySelectorAll('input[name="chkCamIntervencion"]:checked').forEach((chk) => {
        intervenciones.push(chk.value);
      });

      const fecha = porId('camSalFecha')?.value || hoyISO();
      const sede = porId('camSalSede')?.value || 'Central';
      const distrito = porId('camSalDistrito')?.value || 'Comas';
      const modalidad = porId('camSalModalidad')?.value || 'Comunitaria';
      const estrategia = porId('camSalEstrategia')?.value || 'Desayuno Infantil';
      const eess = porId('camSalEstablecimiento')?.value || 'Posta Local';
      const resultadoHb = porId('camSalResultadoHb')?.value || 'Regular';
      const obs = porId('camSalObservaciones')?.value || '';

      if (this._guardando) return;
      this._guardando = true;
      const boton = form.querySelector('button[type="submit"]');
      if (boton) boton.disabled = true;

      try {
        const registro = await AccionNutricionalModel.guardarCampanaSalud({
          fecha,
          sede,
          distrito,
          modalidad,
          estrategia,
          establecimientoSalud: eess,
          beneficiarioId: benefId,
          beneficiarioNombre: benefNombre,
          resultadoHb,
          intervenciones,
          observaciones: obs,
        });
        if (!registro) return;

        ToastView.show('Atención registrada', `Evaluación en campaña para ${benefNombre} guardada con éxito`, 'success');

        // Si incluye derivación ASP, activar flujo
        if (intervenciones.includes('Derivación ASP')) {
          const confirmarDeriv = await confirmar({
            titulo: 'Derivación ASP',
            mensaje: `Has seleccionado "Derivación ASP" para ${benefNombre}.\n¿Deseas abrir la ficha de derivación formal ahora?`,
            confirmar: 'Abrir derivación',
            cancelar: 'En otro momento',
          });
          if (confirmarDeriv) {
            const btnDerivar = porId('btnNuevaDerivacion');
            if (btnDerivar) {
              btnDerivar.click();
            } else if (window.PDI?.DerivacionView?.abrir) {
              window.PDI.DerivacionView.abrir(benefId);
            }
          }
        }

        form.reset();
        if (inputFecha) inputFecha.value = hoyISO();
        this.renderTablaCampanasSalud();
      } finally {
        this._guardando = false;
        if (boton) boton.disabled = false;
      }
    });
  },

  actualizarSelectorUsuarios() {
    const select = porId('camSalBeneficiarioSelect');
    if (!select) return;

    const beneficiarios = BeneficiarioModel.getAll();
    select.innerHTML = '<option value="">Selecciona un usuario para la campaña CRED...</option>';

    beneficiarios.forEach(b => {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = `${b.apellidos}, ${b.nombres} (${b.codigo || b.dni || 'Sin código'}) - Sede: ${b.sede || 'Sin sede'}`;
      select.appendChild(opt);
    });
    window.PDI?.SelectionDrawer?.refresh?.(select);
  },

  // --- RENDERIZADO DE TABLAS HISTÓRICAS ---
  renderTodasLasTablas() {
    this.renderTablaMonitoreos();
    this.renderTablaCapacitaciones();
    this.renderTablaSesionesFamilias();
    this.renderTablaCampanasSalud();
  },

  renderTablaMonitoreos() {
    const tbody = porId('tbodyMonitoreoReparto');
    if (!tbody) return;

    const lista = AccionNutricionalModel.getAllMonitoreos();
    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="6" style="text-align: center; padding: 24px; color: var(--text-dim);">
            No hay registros de monitoreo de reparto. Utiliza el formulario superior para registrar la supervisión de un punto de entrega.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => {
      const o = item.observacionesItems || {};
      const hallazgos = [];
      if (o.incidenteAlimentos) hallazgos.push('<span class="badge" style="background:var(--gt-red-bg); color:var(--gt-red); font-size:11px;">Incidente Alimentos</span>');
      if (o.sobraronRaciones) hallazgos.push('<span class="badge" style="background:var(--gt-yellow-bg); color:var(--gt-yellow); font-size:11px;">Sobraron Raciones</span>');
      if (o.inadecuadaManipulacion) hallazgos.push('<span class="badge" style="background:var(--gt-orange-bg); color:var(--gt-orange); font-size:11px;">Manipulación Inadecuada</span>');
      if (o.baldesBolsasPiso) hallazgos.push('<span class="badge" style="background:var(--gt-orange-bg); color:var(--gt-orange); font-size:11px;">Alimentos en Piso</span>');
      if (o.ambienteSucio) hallazgos.push('<span class="badge" style="background:var(--gt-red-bg); color:var(--gt-red); font-size:11px;">Ambiente Sucio</span>');
      if (!hallazgos.length) hallazgos.push('<span class="badge" style="background:var(--gt-green-bg); color:var(--gt-green); font-size:11px;">Conforme / Sin Incidentes</span>');

      return `
        <tr class="padron-tr">
          <td style="font-weight: 600; color: var(--text-main);">${escapar(item.fecha)}</td>
          <td>
            <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
            <div style="font-size: 11px; color: var(--text-dim); margin-top: 2px;">${escapar(item.distrito)} · ${escapar(item.modalidad)}</div>
          </td>
          <td>
            <div style="display: flex; flex-wrap: wrap; gap: 4px;">${hallazgos.join('')}</div>
            ${item.observacionesDetalle ? `<div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px;">${escapar(item.observacionesDetalle)}</div>` : ''}
          </td>
          <td style="text-align: center; font-weight: 700; color: var(--gt-green);">${item.familiasOrientadas}</td>
          <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.facilitadora || item.creadoPor)}</td>
        </tr>
      `;
    }).join(''));
  },

  renderTablaCapacitaciones() {
    const tbody = porId('tbodyCapacitacionesVoluntarias');
    if (!tbody) return;

    const lista = AccionNutricionalModel.getAllCapacitaciones();
    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="6" style="text-align: center; padding: 24px; color: var(--text-dim);">
            No hay capacitaciones a voluntarias registradas.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => `
      <tr class="padron-tr">
        <td style="font-weight: 600; color: var(--text-main);">${escapar(item.fecha)}</td>
        <td>
          <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
          <div style="font-size: 11px; color: var(--text-dim); margin-top: 2px;">${escapar(item.distrito)}</div>
        </td>
        <td>
          <div style="display: flex; flex-wrap: wrap; gap: 4px;">
            ${(item.tematicas || []).map(t => `<span class="badge" style="background:var(--gt-blue-bg); color:var(--gt-blue); font-size:11px; padding:2px 6px; border-radius:4px;">${escapar(t)}</span>`).join('')}
          </div>
          ${item.lugaresParticipantes ? `<div style="font-size: 11px; color: var(--text-dim); margin-top: 4px;">Sedes: ${escapar(item.lugaresParticipantes)}</div>` : ''}
        </td>
        <td style="text-align: center; font-weight: 700;">
          ${item.participantes}
          ${item.asistentesNombres ? `<div style="font-size: 10.5px; font-weight: 400; color: var(--text-dim); max-width: 180px; margin: 2px auto 0;">${escapar(item.asistentesNombres)}</div>` : ''}
        </td>
        <td style="text-align: center; font-weight: 700; color: var(--gt-yellow);">${item.canastas}</td>
        <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.creadoPor)}</td>
      </tr>
    `).join(''));
  },

  renderTablaSesionesFamilias() {
    const tbody = porId('tbodySesionesFamilias');
    if (!tbody) return;

    const lista = AccionNutricionalModel.getAllSesionesFamilias();
    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="7" style="text-align: center; padding: 24px; color: var(--text-dim);">
            No hay sesiones educativas a familias registradas.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => `
      <tr class="padron-tr">
        <td style="font-weight: 600; color: var(--text-main);">${escapar(item.fecha)}</td>
        <td>
          <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
          <div style="font-size: 11px; color: var(--text-dim); margin-top: 2px;">${escapar(item.distrito)} · ${escapar(item.modalidad)}</div>
        </td>
        <td>
          <div style="display: flex; flex-wrap: wrap; gap: 4px;">
            ${(item.tematicas || []).map(t => `<span class="badge" style="background:var(--gt-green-bg); color:var(--gt-green); font-size:11px; padding:2px 6px; border-radius:4px;">${escapar(t)}</span>`).join('')}
          </div>
          ${item.observaciones ? `<div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px;">${escapar(item.observaciones)}</div>` : ''}
        </td>
        <td style="text-align: center; font-weight: 600;">${item.participantesAdultos}</td>
        <td style="text-align: center; font-weight: 600; color: var(--gt-green);">${item.participantesNinos}</td>
        <td style="text-align: center; font-weight: 700; color: var(--gt-yellow);">${item.canastas}</td>
        <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.facilitadora || item.creadoPor)}</td>
      </tr>
    `).join(''));
  },

  renderTablaCampanasSalud() {
    const tbody = porId('tbodyCampanasSaludCred');
    if (!tbody) return;

    const lista = AccionNutricionalModel.getAllCampanasSalud();
    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="6" style="text-align: center; padding: 24px; color: var(--text-dim);">
            No hay atenciones de campañas CRED registradas.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => {
      let badgeHb = 'var(--gt-green)';
      let bgHb = 'var(--gt-green-bg)';
      if (item.resultadoHb === 'En riesgo') { badgeHb = 'var(--gt-yellow)'; bgHb = 'var(--gt-yellow-bg)'; }
      else if (item.resultadoHb === 'Anemia Leve') { badgeHb = 'var(--gt-orange)'; bgHb = 'var(--gt-orange-bg)'; }
      else if (item.resultadoHb === 'Anemia Moderada' || item.resultadoHb === 'Anemia Grave') { badgeHb = 'var(--gt-red)'; bgHb = 'var(--gt-red-bg)'; }

      return `
        <tr class="padron-tr">
          <td style="font-weight: 600; color: var(--text-main);">${escapar(item.fecha)}</td>
          <td style="font-weight: 600; color: var(--text-main);">${escapar(item.beneficiarioNombre)}</td>
          <td>
            <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
            <div style="font-size: 11px; color: var(--text-dim); margin-top: 2px;">C.S. ${escapar(item.establecimientoSalud || 'MINSA')}</div>
          </td>
          <td>
            <span class="badge" style="background:${bgHb}; color:${badgeHb}; font-weight:700; font-size:11.5px; padding:3px 8px; border-radius:4px;">
              ${escapar(item.resultadoHb)}
            </span>
          </td>
          <td>
            <div style="display: flex; flex-wrap: wrap; gap: 4px;">
              ${(item.intervenciones || []).map(inv => {
                const esDeriv = inv.includes('Derivación');
                const col = esDeriv ? 'var(--gt-red)' : 'var(--gt-green)';
                const bg = esDeriv ? 'var(--gt-red-bg)' : 'var(--gt-green-bg)';
                return `<span class="badge" style="background:${bg}; color:${col}; font-size:11px; padding:2px 6px; border-radius:4px;">${escapar(inv)}</span>`;
              }).join('')}
            </div>
            ${item.observaciones ? `<div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px;">${escapar(item.observaciones)}</div>` : ''}
          </td>
          <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.creadoPor)}</td>
        </tr>
      `;
    }).join(''));
  },

  // --- EXPORTACIONES A CSV ---
  exportarMonitoreoCSV() {
    const lista = AccionNutricionalModel.getAllMonitoreos();
    const headers = ['ID', 'Fecha', 'Sede', 'Distrito', 'Modalidad', 'Estrategia', 'Incidente Alimentos', 'Sobraron Raciones', 'Inadecuada Manipulacion', 'Alimentos Piso', 'Ambiente Sucio', 'Familias Orientadas', 'Observaciones', 'Facilitadora'];
    const rows = lista.map(i => [
      i.id, i.fecha, i.sede, i.distrito, i.modalidad, i.estrategia,
      i.observacionesItems?.incidenteAlimentos ? 'SÍ' : 'NO',
      i.observacionesItems?.sobraronRaciones ? 'SÍ' : 'NO',
      i.observacionesItems?.inadecuadaManipulacion ? 'SÍ' : 'NO',
      i.observacionesItems?.baldesBolsasPiso ? 'SÍ' : 'NO',
      i.observacionesItems?.ambienteSucio ? 'SÍ' : 'NO',
      i.familiasOrientadas, i.observacionesDetalle, i.facilitadora,
    ]);
    return window.PDI?.Exportar?.solicitar({
      id: 'salud-monitoreo',
      boton: document.getElementById('btnExportMonitoreoRepartoCSV'),
      titulo: 'Exportar monitoreo de reparto',
      subtitulo: 'Inocuidad alimentaria',
      descripcion: 'Se generará un archivo CSV con los monitoreos de reparto registrados.',
      unidad: 'monitoreos',
      datos: lista,
      generar: () => CsvExporter.descargar(`monitoreo_reparto_inocuidad_di_${hoyISO()}.csv`, headers, rows),
    });
  },

  exportarCapacitacionesCSV() {
    const lista = AccionNutricionalModel.getAllCapacitaciones();
    const headers = ['ID', 'Fecha', 'Sede', 'Distrito', 'Tematicas', 'Participantes', 'Asistentes', 'Lugares Participantes', 'Canastas Donadas', 'Observaciones', 'Responsable'];
    const rows = lista.map(i => [
      i.id, i.fecha, i.sede, i.distrito, (i.tematicas || []).join('; '),
      i.participantes, i.asistentesNombres, i.lugaresParticipantes, i.canastas, i.observaciones, i.creadoPor,
    ]);
    return window.PDI?.Exportar?.solicitar({
      id: 'salud-capacitaciones',
      boton: document.getElementById('btnExportCapacitacionesCSV'),
      titulo: 'Exportar capacitaciones a voluntarias',
      subtitulo: 'Servicio Alimentario',
      descripcion: 'Se generará un archivo CSV con las capacitaciones registradas.',
      unidad: 'capacitaciones',
      datos: lista,
      generar: () => CsvExporter.descargar(`capacitaciones_voluntarias_di_${hoyISO()}.csv`, headers, rows),
    });
  },

  exportarSesionesFamiliasCSV() {
    const lista = AccionNutricionalModel.getAllSesionesFamilias();
    const headers = ['ID', 'Fecha', 'Sede', 'Distrito', 'Modalidad', 'Estrategia', 'Tematicas', 'Adultos', 'Ninos', 'Canastas', 'Observaciones', 'Facilitadora'];
    const rows = lista.map(i => [
      i.id, i.fecha, i.sede, i.distrito, i.modalidad, i.estrategia,
      (i.tematicas || []).join('; '), i.participantesAdultos, i.participantesNinos, i.canastas, i.observaciones, i.facilitadora,
    ]);
    return window.PDI?.Exportar?.solicitar({
      id: 'salud-sesiones',
      boton: document.getElementById('btnExportSesionesFamiliasCSV'),
      titulo: 'Exportar sesiones educativas',
      subtitulo: 'Sesiones con familias',
      descripcion: 'Se generará un archivo CSV con las sesiones educativas registradas.',
      unidad: 'sesiones',
      datos: lista,
      generar: () => CsvExporter.descargar(`sesiones_educativas_familias_di_${hoyISO()}.csv`, headers, rows),
    });
  },

  exportarCampanasSaludCSV() {
    const lista = AccionNutricionalModel.getAllCampanasSalud();
    const headers = ['ID', 'Fecha', 'Sede', 'Distrito', 'Establecimiento Salud', 'Usuario', 'Resultado Hb', 'Intervenciones', 'Observaciones', 'Responsable'];
    const rows = lista.map(i => [
      i.id, i.fecha, i.sede, i.distrito, i.establecimientoSalud, i.beneficiarioNombre,
      i.resultadoHb, (i.intervenciones || []).join('; '), i.observaciones, i.creadoPor,
    ]);
    return window.PDI?.Exportar?.solicitar({
      id: 'salud-campanas',
      boton: document.getElementById('btnExportCampanasSaludCSV'),
      titulo: 'Exportar campañas de salud',
      subtitulo: 'Campañas integrales CRED',
      descripcion: 'Se generará un archivo CSV con las atenciones de campañas registradas.',
      unidad: 'atenciones',
      datos: lista,
      generar: () => CsvExporter.descargar(`campanas_integrales_salud_cred_${hoyISO()}.csv`, headers, rows),
    });
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.AccionesNutricionalesView = AccionesNutricionalesView;
}
