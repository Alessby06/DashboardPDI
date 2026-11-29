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
];

const SUBSECCIONES = [
  { clave: 'colectivas', boton: 'btnSubSecColectivas', panel: 'secEducativoColectivas' },
  { clave: 'monitoreo', boton: 'btnSubSecMonitoreo', panel: 'secEducativoMonitoreo' },
  { clave: 'seguimiento', boton: 'btnSubSecSeguimiento', panel: 'secEducativoSeguimiento' },
];

export const AccionesEducativasView = {
  _tabActiva: 'asistencia',
  _subseccionActiva: 'colectivas',
  _enlazado: false,
  _hojaA5: null,
  _hojaA5Nodo: null,

  init() {
    this.enlazarPestanas();
    this.enlazarFormularioAcciones();
    this.enlazarFormularioMonitoreo();
    this.enlazarSeguimientoModal();
    this.enlazarHojaA5();
    this.renderTablas();

    // 'acciones' es el alias histórico de 'colectivas'.
    const urlParams = new URLSearchParams(window.location.search);
    const subview = urlParams.get('subview');
    const sub = subview === 'acciones' ? 'colectivas' : subview;
    if (SUBSECCIONES.some(s => s.clave === sub)) {
      this.cambiarPestana('acciones');
      this.cambiarSubseccion(sub);
    }
  },

  enlazarPestanas() {
    const btnAsistencia = porId('tabBtnEducativoAsistencia');
    const btnAcciones = porId('tabBtnEducativoAcciones');

    if (btnAsistencia) {
      btnAsistencia.addEventListener('click', () => this.cambiarPestana('asistencia'));
    }
    if (btnAcciones) {
      btnAcciones.addEventListener('click', () => this.cambiarPestana('acciones'));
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

    if (tab === 'acciones') {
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

    document.querySelectorAll('#modulosA5Movil [data-hoja-a5]').forEach((boton) => {
      boton.addEventListener('click', () => this.abrirHojaA5(boton.dataset.hojaA5, boton));
    });
    hoja.querySelector('.btn-close-modal')?.addEventListener('click', () => this.cerrarHojaA5());

    if (typeof MutationObserver === 'function') {
      new MutationObserver(() => {
        if (!hoja.classList.contains('open')) this.cerrarHojaA5();
      }).observe(hoja, { attributes: true, attributeFilter: ['class'] });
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

      // Voluntarias de Biblioteca y Casita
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

      // Facilitadoras PDI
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

  // --- FORMULARIO ACCIONES COLECTIVAS (HOJA 3) ---
  enlazarFormularioAcciones() {
    const form = porId('formAccionSocioeducativa');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    this.poblarDatalistVoluntarias();

    // Precargar fecha y facilitadora
    const inputFecha = porId('aseFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    const inputFac = porId('aseFacilitadora');
    if (inputFac && !inputFac.value) inputFac.value = usuarioActivo().nombre;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('aseSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'La sede de la acción colectiva es obligatoria', 'warning');
        return;
      }

      // Checkboxes de acciones
      const acciones = [];
      document.querySelectorAll('input[name="chkAccionEducativa"]:checked').forEach(chk => {
        acciones.push(chk.value);
      });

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

      AccionEducativaModel.guardarAccion({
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

      const detalleLibros = libros > 0 ? ` (${libros} libros prestados)` : '';
      ToastView.show('Acción registrada', `Se guardó la actividad en ${sede} con ${ninos} niños${detalleLibros} y ${canastas} canastas`, 'success');
      form.reset();
      if (inputFecha) inputFecha.value = hoyISO();
      if (inputFac) inputFac.value = usuarioActivo().nombre;
      this.renderTablaAcciones();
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

      AccionEducativaModel.guardarMonitoreo({
        fecha,
        sede,
        distrito,
        facilitadora,
        items,
        observacionesDetalle: detalle,
      });

      ToastView.show('Monitoreo guardado', `Supervisión de ${sede} registrada correctamente`, 'success');
      form.reset();
      if (inputFecha) inputFecha.value = hoyISO();
      if (inputFac) inputFac.value = usuarioActivo().nombre;
      this.renderTablaMonitoreos();
    });
  },

  // --- SEGUIMIENTO INDIVIDUAL SOCIO-EDUCATIVO (HOJA 2) ---
  enlazarSeguimientoModal() {
    const form = porId('formSeguimientoIndividual');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    // Llenar selector de usuarios
    this.actualizarSelectorUsuarios();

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

      const acciones = [];
      document.querySelectorAll('input[name="chkAccionSeguimiento"]:checked').forEach(chk => {
        acciones.push(chk.value);
      });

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

      AccionEducativaModel.guardarSeguimiento({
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
  },

  renderTablaAcciones() {
    const tbody = porId('tbodyAccionesColectivas');
    if (!tbody) return;

    const lista = AccionEducativaModel.getAllAcciones();
    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="7" style="text-align: center; padding: 24px; color: var(--text-dim);">
            No hay acciones socio-educativas comunitarias registradas. Utiliza el formulario superior para registrar una sesión.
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
          <div style="display: flex; flex-wrap: wrap; gap: 4px; align-items: center;">
            ${(item.acciones || []).map(a => {
              const esBiblio = a.toLowerCase().includes('biblioteca') || a.toLowerCase().includes('cuento');
              const bg = esBiblio ? 'rgba(59, 130, 246, 0.12)' : 'var(--gt-green-bg)';
              const col = esBiblio ? '#2563eb' : 'var(--gt-green)';
              const icon = esBiblio ? '📚 ' : '';
              return `<span class="badge" style="background: ${bg}; color: ${col}; font-size: 11px; padding: 2px 6px; border-radius: 4px;">${icon}${escapar(a)}</span>`;
            }).join('')}
            ${item.grupoEtario && item.grupoEtario !== 'Comunidad / Todos' ? `<span class="badge" style="background: var(--surface-2); color: var(--text-muted); font-size: 10.5px; padding: 2px 5px; border-radius: 4px; border: 1px solid var(--border-subtle);">🎯 ${escapar(item.grupoEtario)}</span>` : ''}
            ${item.libros > 0 ? `<span class="badge" style="background: rgba(245, 158, 11, 0.12); color: #d97706; font-size: 10.5px; padding: 2px 5px; border-radius: 4px; font-weight: 600;">📖 ${item.libros} libros</span>` : ''}
          </div>
          ${item.observaciones ? `<div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px; font-style: italic;">${escapar(item.observaciones)}</div>` : ''}
        </td>
        <td style="text-align: center; font-weight: 600;">${item.participantesAdultos}</td>
        <td style="text-align: center; font-weight: 600; color: var(--gt-green);">${item.participantesNinos}</td>
        <td style="text-align: center; font-weight: 700; color: var(--gt-yellow);">${item.canastas}</td>
        <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.facilitadora || item.creadoPor)}</td>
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
          <td colspan="5" style="text-align: center; padding: 24px; color: var(--text-dim);">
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
          <td style="font-weight: 600; color: var(--text-main);">${escapar(item.fecha)}</td>
          <td>
            <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
            <div style="font-size: 11px; color: var(--text-dim); margin-top: 2px;">${escapar(item.distrito)}</div>
          </td>
          <td>
            <div style="display: flex; flex-wrap: wrap; gap: 4px;">
              ${items.espacio ? '<span class="badge" style="background: var(--gt-blue-bg); color: var(--gt-blue); font-size: 11px; padding: 2px 6px; border-radius: 4px;">Espacio / Infraestructura</span>' : ''}
              ${items.promotora ? '<span class="badge" style="background: var(--gt-green-bg); color: var(--gt-green); font-size: 11px; padding: 2px 6px; border-radius: 4px;">Promotora Educativa</span>' : ''}
              ${items.usuarios ? '<span class="badge" style="background: var(--gt-yellow-bg); color: var(--gt-yellow); font-size: 11px; padding: 2px 6px; border-radius: 4px;">Usuarios / NNA</span>' : ''}
              ${items.cuidadores ? '<span class="badge" style="background: var(--chip-green-bg); color: var(--brand-green-deep); font-size: 11px; padding: 2px 6px; border-radius: 4px;">Cuidadores / Familias</span>' : ''}
            </div>
          </td>
          <td style="font-size: 12.5px; color: var(--text-main);">${escapar(item.observacionesDetalle || 'Sin observaciones adicionales')}</td>
          <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.facilitadora || item.creadoPor)}</td>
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
          <td colspan="5" style="text-align: center; padding: 24px; color: var(--text-dim);">
            No hay registros de seguimiento socio-educativo individual.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => `
      <tr class="padron-tr">
        <td style="font-weight: 600; color: var(--text-main);">${escapar(item.fecha)}</td>
        <td style="font-weight: 600; color: var(--text-main);">${escapar(item.beneficiarioNombre)}</td>
        <td>
          <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
          <div style="font-size: 11px; color: var(--text-dim); margin-top: 2px;">${escapar(item.distrito)} · ${escapar(item.modalidad)}</div>
        </td>
        <td>
          <div style="display: flex; flex-wrap: wrap; gap: 4px;">
            ${(item.acciones || []).map(a => {
              const esDerivacion = a.includes('Derivación');
              const bg = esDerivacion ? 'var(--gt-red-bg)' : 'var(--gt-green-bg)';
              const col = esDerivacion ? 'var(--gt-red)' : 'var(--gt-green)';
              return `<span class="badge" style="background: ${bg}; color: ${col}; font-size: 11px; padding: 2px 6px; border-radius: 4px;">${escapar(a)}</span>`;
            }).join('')}
          </div>
          ${item.notas ? `<div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px;">${escapar(item.notas)}</div>` : ''}
        </td>
        <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.facilitadora || item.creadoPor)}</td>
      </tr>
    `).join(''));
  },

  exportarAccionesCSV() {
    const lista = AccionEducativaModel.getAllAcciones();
    if (!lista.length) {
      ToastView.show('Sin datos', 'No hay acciones registradas para exportar', 'warning');
      return;
    }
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
    CsvExporter._descargar(`Acciones_SocioEducativas_Casita_${hoyISO()}.csv`, headers, rows);
    ToastView.show('Descarga iniciada', 'Reporte CSV de acciones socio-educativas descargado', 'success');
  },

  exportarMonitoreoCSV() {
    const lista = AccionEducativaModel.getAllMonitoreos();
    if (!lista.length) {
      ToastView.show('Sin datos', 'No hay monitoreos registrados para exportar', 'warning');
      return;
    }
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
    CsvExporter._descargar(`Monitoreo_Lugares_Atencion_Casita_${hoyISO()}.csv`, headers, rows);
    ToastView.show('Descarga iniciada', 'Reporte CSV de monitoreo descargado', 'success');
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.AccionesEducativasView = AccionesEducativasView;
}
