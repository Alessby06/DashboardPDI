// ===========================================================================
//  Vista: Acciones Socio-Educativas y Monitoreo (Casita del Saber - Ficha A5)
// ===========================================================================
//  Administra las pestañas de /educativo y los instrumentos de la Ficha A5:
//  - Pestaña 1: Jornada de Asistencia diaria (CasitasView)
//  - Pestaña 2: Acciones Socio-Educativas comunitarias, Monitoreo de Sede y Seguimiento
// ===========================================================================
import { AccionEducativaModel } from '../models/AccionEducativaModel.js';
import { BeneficiarioModel } from '../models/BeneficiarioModel.js';
import { VoluntarioModel } from '../models/VoluntarioModel.js';
import { ColaboradorModel } from '../models/ColaboradorModel.js';
import { ToastView } from './ToastView.js';
import { escapar } from '../utils/HtmlHelper.js';
import { pintarFilas } from '../utils/FlipTabla.js';
import { CsvExporter } from '../utils/CsvExporter.js';
import { confirmar } from '../ui/confirmacion.js';
import { Responsive } from '../utils/Responsive.js';
import { distritoDeSede } from '../core/catalogos.js';

function porId(id) {
  return document.getElementById(id);
}

function hoyISO() {
  return new Date().toISOString().slice(0, 10);
}

function usuarioActivo() {
  try {
    return {
      nombre: localStorage.getItem('pdi_usuario_nombre') || 'Facilitadora Casita',
      rol: localStorage.getItem('pdi_active_role') || 'facilitadora',
    };
  } catch {
    return { nombre: 'Facilitadora Casita', rol: 'facilitadora' };
  }
}

const PESTANAS = [
  { clave: 'asistencia', boton: 'tabBtnEducativoAsistencia', panel: 'viewEducativoAsistencia' },
  { clave: 'acciones', boton: 'tabBtnEducativoAcciones', panel: 'viewEducativoAcciones' },
  { clave: 'biblioteca', boton: 'tabBtnEducativoBiblioteca', panel: 'viewEducativoBiblioteca' },
];

const SUBSECCIONES = [
  { clave: 'colectivas', boton: 'btnSubSecColectivas', panel: 'secEducativoColectivas', titulo: 'Acciones Colectivas y Talleres' },
  { clave: 'monitoreo', boton: 'btnSubSecMonitoreo', panel: 'secEducativoMonitoreo', titulo: 'Monitoreo de Sedes / Espacios' },
  { clave: 'seguimiento', boton: 'btnSubSecSeguimiento', panel: 'secEducativoSeguimiento', titulo: 'Seguimiento Individual a Usuarios' },
];

export const AccionesEducativasView = {
  _tabActiva: 'asistencia',
  _subseccionActiva: 'colectivas',
  _enlazado: false,
  _hojaA5: null,
  _hojaA5Nodo: null,
  _hojaA5Observer: null,

  init() {
    this.enlazarPestanas();
    this.enlazarFormularioAcciones();
    this.enlazarFormularioMonitoreo();
    this.enlazarFormularioBiblioteca();
    this.enlazarSeguimientoModal();
    this.enlazarHojaA5();
    this.renderTablas();

    // 'acciones' es el alias histórico de 'colectivas'.
    const urlParams = new URLSearchParams(window.location.search);
    const subview = urlParams.get('subview');
    const sub = subview === 'acciones' ? 'colectivas' : subview;
    if (subview === 'biblioteca') {
      this.cambiarPestana('biblioteca');
    } else if (SUBSECCIONES.some(s => s.clave === sub)) {
      // En móvil el instrumento se presenta en la hoja compartida, igual que
      // al tocar uno de los módulos que siguen a la jornada.
      if (Responsive.esMovil()) {
        this.abrirHojaA5(sub);
      } else {
        this.cambiarPestana('acciones');
        this.cambiarSubseccion(sub);
      }
    }

    // La nube puede tardar: se pinta lo que haya (local o caché) y, cuando
    // llega la hidratación o termina la migración, se vuelve a pintar.
    if (!this._escuchaDatos) {
      this._escuchaDatos = true;
      document.addEventListener('pdi:datos-actualizados', () => {
        this.poblarFacilitadores('aseFacilitadora');
        this.poblarFacilitadores('segFacilitadora');
        this.poblarDatalistVoluntarias();
        this.renderTablas();
      });
    }
    void this.sincronizar();
  },

  /** Sube lo viejo de localStorage y refresca la copia de la nube. */
  async sincronizar() {
    try {
      const migracion = await AccionEducativaModel.migrarLocales();
      if (migracion.errores > 0) {
        ToastView.show(
          'Migración parcial',
          `Se subieron ${migracion.migrados} registros; ${migracion.errores} quedaron pendientes en este equipo.`,
          'warning',
        );
      }
      await AccionEducativaModel.recargar();
    } catch (err) {
      console.warn('[AccionesEducativasView] No se pudieron cargar las acciones:', err?.message || err);
    }
    this.renderTablas();
  },

  enlazarPestanas() {
    const btnAsistencia = porId('tabBtnEducativoAsistencia');
    const btnAcciones = porId('tabBtnEducativoAcciones');
    const btnBiblioteca = porId('tabBtnEducativoBiblioteca');

    if (btnAsistencia) {
      btnAsistencia.addEventListener('click', () => this.cambiarPestana('asistencia'));
    }
    if (btnAcciones) {
      btnAcciones.addEventListener('click', () => this.cambiarPestana('acciones'));
    }
    if (btnBiblioteca) {
      btnBiblioteca.addEventListener('click', () => this.cambiarPestana('biblioteca'));
    }

    const btnSubColectivas = porId('btnSubSecColectivas');
    const btnSubMonitoreo = porId('btnSubSecMonitoreo');
    const btnSubSeguimiento = porId('btnSubSecSeguimiento');

    if (btnSubColectivas) {
      btnSubColectivas.addEventListener('click', () => this.cambiarSubseccion('colectivas'));
    }
    if (btnSubMonitoreo) {
      btnSubMonitoreo.addEventListener('click', () => this.cambiarSubseccion('monitoreo'));
    }
    if (btnSubSeguimiento) {
      btnSubSeguimiento.addEventListener('click', () => this.cambiarSubseccion('seguimiento'));
    }

    const btnExportAcciones = porId('btnExportAccionesCSV');
    if (btnExportAcciones) {
      btnExportAcciones.addEventListener('click', () => this.exportarAccionesCSV());
    }

    const btnExportMonitoreo = porId('btnExportMonitoreoCSV');
    if (btnExportMonitoreo) {
      btnExportMonitoreo.addEventListener('click', () => this.exportarMonitoreoCSV());
    }

    const btnExportBiblioteca = porId('btnExportBibliotecaCSV');
    if (btnExportBiblioteca) {
      btnExportBiblioteca.addEventListener('click', () => this.exportarBibliotecaCSV());
    }
  },

  _sincronizarPaneles(pares, panelActivo) {
    for (const { boton, panel } of pares) {
      const activo = panel === panelActivo;
      const nodo = porId(panel);
      if (nodo) {
        nodo.setAttribute('data-panel', activo ? 'activo' : 'saliente');
        if (activo) {
          nodo.removeAttribute('inert');
          nodo.removeAttribute('aria-hidden');
        } else {
          // El panel saliente deja de ser enfocable antes de cualquier transición.
          nodo.setAttribute('inert', '');
          nodo.setAttribute('aria-hidden', 'true');
        }
      }
      const btn = porId(boton);
      if (btn) {
        btn.classList.toggle('active', activo);
        btn.setAttribute('aria-selected', activo ? 'true' : 'false');
      }
    }
  },

  _escribirSubview() {
    try {
      const url = new URL(window.location);
      if (this._tabActiva === 'asistencia') {
        url.searchParams.delete('subview');
      } else if (this._tabActiva === 'biblioteca') {
        url.searchParams.set('subview', 'biblioteca');
      } else {
        url.searchParams.set('subview', this._subseccionActiva);
      }
      window.history.replaceState({}, '', url);
    } catch (e) {}
  },

  cambiarPestana(tab) {
    const pestana = PESTANAS.find(p => p.clave === tab);
    if (!pestana) return;

    this._tabActiva = pestana.clave;
    this._sincronizarPaneles(PESTANAS, pestana.panel);
    this._escribirSubview();

    if (tab === 'acciones' || tab === 'biblioteca') {
      this.renderTablas();
    }
  },

  cambiarSubseccion(sub) {
    const subseccion = SUBSECCIONES.find(s => s.clave === sub);
    if (!subseccion) return;

    this._subseccionActiva = subseccion.clave;
    this._sincronizarPaneles(SUBSECCIONES, subseccion.panel);
    this._escribirSubview();
  },

  // La hoja usa el drawer compartido: solo enlazamos los disparadores y una
  // observación de clases. Arrastre, velo y Escape los da SheetController.
  enlazarHojaA5() {
    const hoja = porId('hojaA5');
    // El singleton sobrevive al ClientRouter: el mismo nodo ya está enlazado,
    // pero uno nuevo (tras navegar) necesita oyentes y observador propios.
    if (!hoja || hoja === this._hojaA5Nodo) return;
    this._hojaA5 = null;
    this._hojaA5Nodo = hoja;
    // Un backdrop nuevo trae un observador nuevo: el anterior vigilaba el nodo
    // viejo y debe desconectarse antes de sustituirlo.
    this._hojaA5Observer?.disconnect();
    this._hojaA5Observer = null;

    document.querySelectorAll('#modulosA5Movil [data-hoja-a5]').forEach((boton) => {
      boton.addEventListener('click', () => this.abrirHojaA5(boton.dataset.hojaA5, boton));
    });
    hoja.querySelector('.btn-close-modal')?.addEventListener('click', () => this.cerrarHojaA5());

    if (typeof MutationObserver === 'function') {
      this._hojaA5Observer = new MutationObserver(() => {
        if (!hoja.classList.contains('open')) this.cerrarHojaA5();
      });
      this._hojaA5Observer.observe(hoja, { attributes: true, attributeFilter: ['class'] });
    }
  },

  abrirHojaA5(sub, origen = null) {
    const subseccion = SUBSECCIONES.find(s => s.clave === sub);
    if (!subseccion) return;

    const hoja = porId('hojaA5');
    const cuerpo = porId('cuerpoHojaA5');
    const principal = porId('view-educativo');
    const seccion = porId(subseccion.panel);
    if (!hoja || !cuerpo || !principal || !seccion) return;

    this.cerrarHojaA5();

    // Activar la pestaña antes de mover el section mantiene la URL y el estado
    // del panel de origen coherentes tanto en el móvil como en escritorio.
    this.cambiarPestana('acciones');

    const titulo = porId('hojaA5Titulo');
    if (titulo) titulo.textContent = subseccion.titulo;

    this._hojaA5 = {
      seccion,
      padre: seccion.parentElement,
      siguiente: seccion.nextSibling,
      origen: origen instanceof HTMLElement ? origen
        : (document.activeElement instanceof HTMLElement ? document.activeElement : null),
    };

    // Traslado del nodo real: se mueve, no se copia, para no repetir los IDs
    // de los formularios. Al volver se reinserta en su posición original.
    cuerpo.appendChild(seccion);
    this.cambiarSubseccion(subseccion.clave);

    principal.setAttribute('inert', '');
    hoja.removeAttribute('inert');
    hoja.removeAttribute('aria-hidden');
    hoja.classList.add('open');

    requestAnimationFrame(() => {
      if (this._hojaA5?.seccion !== seccion) return;
      hoja.querySelector('.modal-box')?.focus({ preventScroll: true });
    });
  },

  cerrarHojaA5() {
    const estado = this._hojaA5;
    if (!estado) return;
    // Se limpia antes de quitar .open: el MutationObserver no debe reentrar.
    this._hojaA5 = null;

    if (estado.siguiente && estado.siguiente.parentElement === estado.padre) {
      estado.padre.insertBefore(estado.seccion, estado.siguiente);
    } else {
      estado.padre.appendChild(estado.seccion);
    }

    const hoja = porId('hojaA5');
    if (hoja) {
      if (hoja.contains(document.activeElement)) document.activeElement.blur();
      hoja.classList.remove('open');
      hoja.setAttribute('inert', '');
      hoja.setAttribute('aria-hidden', 'true');
    }
    porId('view-educativo')?.removeAttribute('inert');

    if (estado.origen && document.contains(estado.origen)) {
      estado.origen.focus({ preventScroll: true });
    }
  },

  poblarDatalistVoluntarias() {
    const datalist = porId('datalistVoluntariasEdu');
    if (!datalist || datalist.children.length > 0) return;
    try {
      const voluntarias = typeof VoluntarioModel?.getAll === 'function' ? VoluntarioModel.getAll() : [];
      const colaboradores = typeof ColaboradorModel?.getAll === 'function' ? ColaboradorModel.getAll() : [];
      const opciones = [];
      const nombresVistos = new Set();

      voluntarias.forEach(v => {
        if (v.estado === 'Activo') {
          const nombreCompleto = `${v.nombres || ''} ${v.apellidos || ''}`.trim();
          if (nombreCompleto && !nombresVistos.has(nombreCompleto.toLowerCase())) {
            nombresVistos.add(nombreCompleto.toLowerCase());
            const servicio = v.servicio || 'Voluntaria';
            const sede = v.sede || v.distrito || '';
            opciones.push(`<option value="${escapar(nombreCompleto)}">${escapar(servicio)}${sede ? ` · ${escapar(sede)}` : ''}</option>`);
          }
        }
      });

      colaboradores.forEach(c => {
        if (c.categoria === 'pdi' && c.estado === 'Activo') {
          const nombreCompleto = `${c.nombres || ''} ${c.apellidos || ''}`.trim();
          if (nombreCompleto && !nombresVistos.has(nombreCompleto.toLowerCase())) {
            nombresVistos.add(nombreCompleto.toLowerCase());
            const cargo = c.tipoColaborador || 'Facilitadora';
            const sede = c.sedeInstitucion || c.distrito || '';
            opciones.push(`<option value="${escapar(nombreCompleto)}">${escapar(cargo)}${sede ? ` · ${escapar(sede)}` : ''}</option>`);
          }
        }
      });

      datalist.innerHTML = opciones.join('');
    } catch (err) {
      console.warn('[AccionesEducativasView] Error al poblar datalist de voluntarias:', err);
    }
  },

  poblarFacilitadores(id, actual = '') {
    const select = porId(id);
    if (!select) return;
    try {
      const elegido = String(select.value || actual || usuarioActivo().nombre).trim();
      const nombres = new Set([elegido, usuarioActivo().nombre]);
      const voluntarias = typeof VoluntarioModel?.getAll === 'function' ? VoluntarioModel.getAll() : [];
      const colaboradores = typeof ColaboradorModel?.getAll === 'function' ? ColaboradorModel.getAll() : [];

      voluntarias.forEach((v) => {
        if (v.estado !== 'Activo') return;
        const nombre = `${v.nombres || ''} ${v.apellidos || ''}`.trim();
        if (nombre) nombres.add(nombre);
      });
      colaboradores.forEach((c) => {
        if (c.categoria !== 'pdi' || c.estado !== 'Activo') return;
        const nombre = `${c.nombres || ''} ${c.apellidos || ''}`.trim();
        if (nombre) nombres.add(nombre);
      });

      const lista = [...nombres]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
      select.innerHTML = `<option value="">Selecciona...</option>`
        + lista.map((nombre) => `<option value="${escapar(nombre)}">${escapar(nombre)}</option>`).join('');
      select.value = elegido;
    } catch (err) {
      console.warn('[AccionesEducativasView] Error al poblar facilitadores:', err);
    }
  },

  // --- FORMULARIO ACCIONES COLECTIVAS (HOJA 3) ---
  enlazarFormularioAcciones() {
    const form = porId('formAccionSocioeducativa');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    // Precargar fecha y facilitadora
    const inputFecha = porId('aseFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    const inputFac = porId('aseFacilitadora');
    this.poblarFacilitadores('aseFacilitadora', inputFac?.value || usuarioActivo().nombre);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('aseSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'La sede de la acción colectiva es obligatoria', 'warning');
        return;
      }

      // Checkboxes de acciones
      const acciones = [...(porId('aseAcciones')?.selectedOptions || [])]
        .filter((opcion) => opcion.value)
        .map((opcion) => opcion.value);

      if (!acciones.length) {
        ToastView.show('Selecciona al menos una acción', 'Debes marcar al menos una actividad formativa o comunitaria', 'warning');
        return;
      }

      const adultos = Math.max(0, parseInt(porId('aseAdultos')?.value || '0', 10) || 0);
      const ninos = Math.max(0, parseInt(porId('aseNinos')?.value || '0', 10) || 0);
      const libros = Math.max(0, parseInt(porId('aseLibros')?.value || '0', 10) || 0);
      const canastas = Math.max(0, parseInt(porId('aseCanastas')?.value || '0', 10) || 0);
      const distrito = porId('aseDistrito')?.value || 'Comas';
      const modalidad = porId('aseModalidad')?.value || 'Comunitaria';
      const estrategia = porId('aseEstrategia')?.value || 'Atención fija';
      const grupoEtario = porId('aseGrupoEtario')?.value || 'Comunidad / Todos';
      const facilitadora = porId('aseFacilitadora')?.value || usuarioActivo().nombre;
      const fecha = porId('aseFecha')?.value || hoyISO();
      const obs = porId('aseObservaciones')?.value || '';

      if (this._guardando) return;
      this._guardando = true;
      const boton = form.querySelector('button[type="submit"]');
      if (boton) boton.disabled = true;

      try {
        const registro = await AccionEducativaModel.guardarAccion({
          fecha,
          sede,
          distrito,
          modalidad,
          estrategia,
          grupoEtario,
          facilitadora,
          acciones,
          participantesAdultos: adultos,
          participantesNinos: ninos,
          libros,
          canastas,
          observaciones: obs,
        });
        // Sin confirmación de la nube no hay éxito: la capa de datos ya avisó.
        if (!registro) return;

        const detalleLibros = libros > 0 ? ` (${libros} libros prestados)` : '';
        ToastView.show('Acción registrada', `Se guardó la actividad en ${sede} con ${ninos} niños${detalleLibros} y ${canastas} canastas`, 'success');
        form.reset();
        if (inputFecha) inputFecha.value = hoyISO();
        if (inputFac) inputFac.value = usuarioActivo().nombre;
        this.renderTablaAcciones();
      } finally {
        this._guardando = false;
        if (boton) boton.disabled = false;
      }
    });
  },

  // --- FORMULARIO MONITOREO DE ESPACIOS (HOJA 1) ---
  enlazarFormularioMonitoreo() {
    const form = porId('formMonitoreoSede');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    const inputFecha = porId('monFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    const inputFac = porId('monFacilitadora');
    if (inputFac && !inputFac.value) inputFac.value = usuarioActivo().nombre;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('monSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'El lugar de monitoreo es obligatorio', 'warning');
        return;
      }

      const items = {
        espacio: Boolean(porId('chkMonEspacio')?.checked),
        promotora: Boolean(porId('chkMonPromotora')?.checked),
        usuarios: Boolean(porId('chkMonUsuarios')?.checked),
        cuidadores: Boolean(porId('chkMonCuidadores')?.checked),
      };

      const distrito = porId('monDistrito')?.value || 'Comas';
      const facilitadora = porId('monFacilitadora')?.value || usuarioActivo().nombre;
      const fecha = porId('monFecha')?.value || hoyISO();
      const detalle = porId('monDetalle')?.value || '';

      if (this._guardando) return;
      this._guardando = true;
      const boton = form.querySelector('button[type="submit"]');
      if (boton) boton.disabled = true;

      try {
        const registro = await AccionEducativaModel.guardarMonitoreo({
          fecha,
          sede,
          distrito,
          facilitadora,
          items,
          observacionesDetalle: detalle,
        });
        if (!registro) return;

        ToastView.show('Monitoreo guardado', `Supervisión de ${sede} registrada correctamente`, 'success');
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

  // --- SEGUIMIENTO INDIVIDUAL SOCIO-EDUCATIVO (HOJA 2) ---
  enlazarSeguimientoModal() {
    const form = porId('formSeguimientoIndividual');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    // Llenar selector de usuarios
    this.actualizarSelectorUsuarios();
    const inputFac = porId('segFacilitadora');
    this.poblarFacilitadores('segFacilitadora', inputFac?.value || usuarioActivo().nombre);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const selectUser = porId('segBeneficiarioSelect');
      const benefId = selectUser?.value;
      if (!benefId) {
        ToastView.show('Selecciona un usuario', 'Debes elegir el niño/a para el seguimiento', 'warning');
        return;
      }

      const optSelected = selectUser.options[selectUser.selectedIndex];
      const benefNombre = optSelected ? optSelected.text : 'Usuario';

      const acciones = [...(porId('segAcciones')?.selectedOptions || [])]
        .filter((opcion) => opcion.value)
        .map((opcion) => opcion.value);

      if (!acciones.length) {
        ToastView.show('Selecciona al menos una acción', 'Marca al menos una acción realizada', 'warning');
        return;
      }

      const fecha = porId('segFecha')?.value || hoyISO();
      const sede = porId('segSede')?.value || 'Central';
      const distrito = porId('segDistrito')?.value || 'Comas';
      const modalidad = porId('segModalidad')?.value || 'Comunitaria';
      const estrategia = porId('segEstrategia')?.value || 'Atención fija';
      const facilitadora = porId('segFacilitadora')?.value || usuarioActivo().nombre;
      const notas = porId('segNotas')?.value || '';

      if (this._guardando) return;
      this._guardando = true;
      const boton = form.querySelector('button[type="submit"]');
      if (boton) boton.disabled = true;

      try {
        const registro = await AccionEducativaModel.guardarSeguimiento({
          fecha,
          sede,
          distrito,
          modalidad,
          estrategia,
          facilitadora,
          beneficiarioId: benefId,
          beneficiarioNombre: benefNombre,
          acciones,
          notas,
        });
        if (!registro) return;

        ToastView.show('Seguimiento guardado', `Acciones registradas para ${benefNombre}`, 'success');

        // Si incluye derivación ASP, ofrecer abrir el flujo formal de derivación
        if (acciones.includes('Derivación ASP')) {
          const confirmarDerivacion = await confirmar({
            titulo: 'Derivación ASP',
            mensaje: `Has marcado "Derivación ASP" para ${benefNombre}.\n¿Deseas abrir la ficha de derivación formal ahora?`,
            confirmar: 'Abrir derivación',
            cancelar: 'En otro momento',
          });
          if (confirmarDerivacion) {
            const btnDerivar = porId('btnNuevaDerivacion');
            if (btnDerivar) {
              btnDerivar.click();
            } else if (window.PDI?.DerivacionView?.abrir) {
              window.PDI.DerivacionView.abrir(benefId);
            }
          }
        }

        form.reset();
        this.renderTablaSeguimiento();
      } finally {
        this._guardando = false;
        if (boton) boton.disabled = false;
      }
    });
  },

  actualizarSelectorUsuarios() {
    const select = porId('segBeneficiarioSelect');
    if (!select) return;

    const beneficiarios = BeneficiarioModel.getAll();
    select.innerHTML = '<option value="">Selecciona un usuario de Casita del Saber...</option>';

    beneficiarios.forEach(b => {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = `${b.apellidos}, ${b.nombres} (${b.codigo || b.dni || 'Sin código'}) - Sede: ${b.sede || 'Sin sede'}`;
      select.appendChild(opt);
    });
  },

  // --- RENDERIZADO DE TABLAS ---
  renderTablas() {
    this.renderTablaAcciones();
    this.renderTablaMonitoreos();
    this.renderTablaSeguimiento();
    this.renderBiblioteca();
  },

  _accionesBiblioteca() {
    return AccionEducativaModel.getAllAcciones().filter(item => {
      const lista = Array.isArray(item.acciones) ? item.acciones : [];
      return lista.some(a => {
        const low = String(a || '').toLowerCase();
        return low.includes('biblioteca') || low.includes('cuento');
      });
    });
  },

  enlazarFormularioBiblioteca() {
    const form = porId('formBibliotecaComunitaria');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    this.poblarDatalistVoluntarias();

    const inputFecha = porId('bibFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    const inputMed = porId('bibMediadora');
    if (inputMed && !inputMed.value) inputMed.value = usuarioActivo().nombre;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('bibSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'La sede de la sesión de biblioteca es obligatoria', 'warning');
        return;
      }

      const actividad = form.querySelector('input[name="bibActividad"]:checked')?.value || 'Lectura guiada';
      const ninos = Math.max(0, parseInt(porId('bibNinos')?.value || '0', 10) || 0);
      const libros = Math.max(0, parseInt(porId('bibLibros')?.value || '0', 10) || 0);
      const adultos = Math.max(0, parseInt(porId('bibAdultos')?.value || '0', 10) || 0);
      const mediadora = (porId('bibMediadora')?.value || '').trim() || usuarioActivo().nombre;
      const fecha = porId('bibFecha')?.value || hoyISO();
      const obs = (porId('bibObservaciones')?.value || '').trim();
      const distrito = distritoDeSede(sede) || 'Comas';

      if (this._guardando) return;
      this._guardando = true;
      const boton = form.querySelector('button[type="submit"]');
      if (boton) boton.disabled = true;

      try {
        const registro = await AccionEducativaModel.guardarAccion({
          fecha,
          sede,
          distrito,
          modalidad: 'Comunitaria',
          estrategia: 'Atención fija',
          grupoEtario: 'NNA Casita del Saber',
          facilitadora: mediadora,
          acciones: ['Biblioteca Comunitaria', actividad],
          participantesAdultos: adultos,
          participantesNinos: ninos,
          libros,
          canastas: 0,
          observaciones: obs,
        });
        if (!registro) return;

        ToastView.show('Sesión registrada', `${actividad} en ${sede} (${ninos} NNA, ${libros} libros).`, 'success');
        form.reset();
        if (inputFecha) inputFecha.value = hoyISO();
        if (inputMed) inputMed.value = usuarioActivo().nombre;
        this.renderTablas();
      } finally {
        this._guardando = false;
        if (boton) boton.disabled = false;
      }
    });
  },

  renderBiblioteca() {
    const lista = this._accionesBiblioteca();

    const sesionesEl = porId('statBibSesiones');
    const ninosEl = porId('statBibNinos');
    const librosEl = porId('statBibLibros');
    if (sesionesEl) sesionesEl.textContent = String(lista.length);
    if (ninosEl) ninosEl.textContent = String(lista.reduce((s, x) => s + (Number(x.participantesNinos) || 0), 0));
    if (librosEl) librosEl.textContent = String(lista.reduce((s, x) => s + (Number(x.libros) || 0), 0));

    const tbody = porId('tbodyBibliotecaComunitaria');
    if (!tbody) return;

    if (!lista.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="educativo-celda-vacia">Aún no hay sesiones de Biblioteca Comunitaria registradas.</td></tr>';
      return;
    }

    pintarFilas(tbody, lista.map(item => {
      const extras = (item.acciones || []).filter(a => !String(a).toLowerCase().includes('biblioteca'));
      const actividad = extras[0] || 'Biblioteca Comunitaria';
      const adultosTxt = item.participantesAdultos > 0 ? ` · ${item.participantesAdultos} adultos` : '';
      return `
      <tr>
        <td class="educativo-celda-fecha">${escapar(item.fecha)}</td>
        <td>
          <div class="educativo-celda-titulo">${escapar(item.sede)}</div>
          <div class="educativo-subtitulo">${escapar(item.distrito)}</div>
        </td>
        <td>
          <div class="educativo-celda-titulo">${escapar(actividad)}</div>
          ${item.observaciones ? `<div class="educativo-subtitulo">${escapar(item.observaciones)}</div>` : ''}
        </td>
        <td class="educativo-celda-metricas">
          <strong>${item.participantesNinos || 0}</strong> NNA${adultosTxt} · <strong>${item.libros || 0}</strong> libros
        </td>
        <td class="educativo-subtitulo">${escapar(item.facilitadora || item.creadoPor)}</td>
      </tr>
    `;
    }).join(''));
  },

  exportarBibliotecaCSV() {
    const lista = this._accionesBiblioteca();
    const headers = ['ID', 'Fecha', 'Sede', 'Distrito', 'Actividad', 'NNA', 'Adultos', 'Libros', 'Observaciones', 'Mediadora'];
    const rows = lista.map(item => [
      item.id,
      item.fecha,
      item.sede,
      item.distrito,
      (item.acciones || []).join('; '),
      item.participantesNinos || 0,
      item.participantesAdultos || 0,
      item.libros || 0,
      item.observaciones || '',
      item.facilitadora || '',
    ]);
    return window.PDI?.Exportar?.solicitar({
      id: 'educativo-biblioteca',
      boton: document.getElementById('btnExportBibliotecaCSV'),
      titulo: 'Exportar historial de biblioteca',
      subtitulo: 'Biblioteca Comunitaria',
      descripcion: 'Se generará un archivo CSV con las sesiones de biblioteca visibles.',
      unidad: 'sesiones',
      datos: lista,
      generar: () => CsvExporter.descargar(`biblioteca_comunitaria_${hoyISO()}.csv`, headers, rows),
    });
  },

  renderTablaAcciones() {
    const tbody = porId('tbodyAccionesColectivas');
    if (!tbody) return;

    const lista = AccionEducativaModel.getAllAcciones();
    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="7" class="educativo-col-centrada educativo-subtitulo">
            No hay acciones socio-educativas comunitarias registradas. Utiliza el formulario superior para registrar una sesión.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => `
      <tr class="padron-tr">
        <td class="celda-fuerte">${escapar(item.fecha)}</td>
        <td>
          <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
          <div class="celda-subtexto">${escapar(item.distrito)} · ${escapar(item.modalidad)}</div>
        </td>
        <td>
          <div class="educativo-chips-lista">
            ${(item.acciones || []).map(a => {
              const esBiblio = a.toLowerCase().includes('biblioteca') || a.toLowerCase().includes('cuento');
              const icon = esBiblio ? '📚 ' : '';
              return `<span class="chip ${esBiblio ? 'chip--blue' : 'chip--green'}">${icon}${escapar(a)}</span>`;
            }).join('')}
            ${item.grupoEtario && item.grupoEtario !== 'Comunidad / Todos' ? `<span class="chip">🎯 ${escapar(item.grupoEtario)}</span>` : ''}
            ${item.libros > 0 ? `<span class="chip chip--yellow">📖 ${item.libros} libros</span>` : ''}
          </div>
          ${item.observaciones ? `<div class="educativo-subtitulo">${escapar(item.observaciones)}</div>` : ''}
        </td>
        <td class="educativo-col-centrada educativo-cifra celda-fuerte">${item.participantesAdultos}</td>
        <td class="educativo-col-centrada educativo-cifra celda-fuerte">${item.participantesNinos}</td>
        <td class="educativo-col-centrada educativo-cifra celda-fuerte">${item.canastas}</td>
        <td class="educativo-subtitulo">${escapar(item.facilitadora || item.creadoPor)}</td>
      </tr>
    `).join(''));
  },

  renderTablaMonitoreos() {
    const tbody = porId('tbodyMonitoreoEspacios');
    if (!tbody) return;

    const lista = AccionEducativaModel.getAllMonitoreos();
    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="5" class="educativo-col-centrada educativo-subtitulo">
            No hay monitoreos de sedes registrados. Utiliza el formulario para registrar la supervisión de un espacio.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => {
      const items = item.observacionesItems || {};
      return `
        <tr class="padron-tr">
          <td class="celda-fuerte">${escapar(item.fecha)}</td>
          <td>
            <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
            <div class="celda-subtexto">${escapar(item.distrito)}</div>
          </td>
          <td>
            <div class="educativo-chips-lista">
              ${items.espacio ? '<span class="chip chip--blue">Espacio / Infraestructura</span>' : ''}
              ${items.promotora ? '<span class="chip chip--green">Promotora Educativa</span>' : ''}
              ${items.usuarios ? '<span class="chip chip--yellow">Usuarios / NNA</span>' : ''}
              ${items.cuidadores ? '<span class="chip chip--green">Cuidadores / Familias</span>' : ''}
            </div>
          </td>
          <td>${escapar(item.observacionesDetalle || 'Sin observaciones adicionales')}</td>
          <td class="educativo-subtitulo">${escapar(item.facilitadora || item.creadoPor)}</td>
        </tr>
      `;
    }).join(''));
  },

  renderTablaSeguimiento() {
    const tbody = porId('tbodySeguimientoUsuarios');
    if (!tbody) return;

    const lista = AccionEducativaModel.getAllSeguimientos();
    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="5" class="educativo-col-centrada educativo-subtitulo">
            No hay registros de seguimiento socio-educativo individual.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => `
      <tr class="padron-tr">
        <td class="celda-fuerte">${escapar(item.fecha)}</td>
        <td class="celda-fuerte">${escapar(item.beneficiarioNombre)}</td>
        <td>
          <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
          <div class="celda-subtexto">${escapar(item.distrito)} · ${escapar(item.modalidad)}</div>
        </td>
        <td>
          <div class="educativo-chips-lista">
            ${(item.acciones || []).map(a => {
              const esDerivacion = a.includes('Derivación');
              return `<span class="chip ${esDerivacion ? 'chip--red' : 'chip--green'}">${escapar(a)}</span>`;
            }).join('')}
          </div>
          ${item.notas ? `<div class="educativo-subtitulo">${escapar(item.notas)}</div>` : ''}
        </td>
        <td class="educativo-subtitulo">${escapar(item.facilitadora || item.creadoPor)}</td>
      </tr>
    `).join(''));
  },

  exportarAccionesCSV() {
    const lista = AccionEducativaModel.getAllAcciones();
    const headers = ['ID', 'Fecha', 'Sede', 'Distrito', 'Modalidad', 'Estrategia', 'Acciones', 'Adultos', 'Niños', 'Canastas', 'Observaciones', 'Facilitadora'];
    const rows = lista.map(item => [
      item.id,
      item.fecha,
      item.sede,
      item.distrito,
      item.modalidad,
      item.estrategia,
      (item.acciones || []).join('; '),
      item.participantesAdultos,
      item.participantesNinos,
      item.canastas,
      item.observaciones,
      item.facilitadora,
    ]);
    return window.PDI?.Exportar?.solicitar({
      id: 'educativo-acciones',
      boton: document.getElementById('btnExportAccionesCSV'),
      titulo: 'Exportar acciones socioeducativas',
      subtitulo: 'Casita del Saber',
      descripcion: 'Se generará un archivo CSV con las acciones comunitarias registradas.',
      unidad: 'acciones',
      datos: lista,
      generar: () => CsvExporter.descargar(`acciones_socioeducativas_casita_${hoyISO()}.csv`, headers, rows),
    });
  },

  exportarMonitoreoCSV() {
    const lista = AccionEducativaModel.getAllMonitoreos();
    const headers = ['ID', 'Fecha', 'Sede', 'Distrito', 'Obs Espacio', 'Obs Promotora', 'Obs Usuarios', 'Obs Cuidadores', 'Detalle', 'Facilitadora'];
    const rows = lista.map(item => [
      item.id,
      item.fecha,
      item.sede,
      item.distrito,
      item.observacionesItems?.espacio ? 'SÍ' : 'NO',
      item.observacionesItems?.promotora ? 'SÍ' : 'NO',
      item.observacionesItems?.usuarios ? 'SÍ' : 'NO',
      item.observacionesItems?.cuidadores ? 'SÍ' : 'NO',
      item.observacionesDetalle,
      item.facilitadora,
    ]);
    return window.PDI?.Exportar?.solicitar({
      id: 'educativo-monitoreo',
      boton: document.getElementById('btnExportMonitoreoCSV'),
      titulo: 'Exportar monitoreo de lugares',
      subtitulo: 'Casita del Saber',
      descripcion: 'Se generará un archivo CSV con los monitoreos de espacios y atención.',
      unidad: 'monitoreos',
      datos: lista,
      generar: () => CsvExporter.descargar(`monitoreo_lugares_atencion_casita_${hoyISO()}.csv`, headers, rows),
    });
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.AccionesEducativasView = AccionesEducativasView;
}
