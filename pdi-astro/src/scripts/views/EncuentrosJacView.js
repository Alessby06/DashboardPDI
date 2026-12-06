// ===========================================================================
//  Vista: Encuentros JAC — Juntos Aprendemos en Cristo
// ===========================================================================
//  Subvista de /social para registrar círculos formativos y discipulado
//  infantil en articulación con pastores y líderes de iglesias aliadas.
// ===========================================================================
import { EncuentroJacModel } from '../models/EncuentroJacModel.js';
import { ColaboradorModel } from '../models/ColaboradorModel.js';
import { BeneficiarioModel } from '../models/BeneficiarioModel.js';
import { SedeModel } from '../models/SedeModel.js';
import { fetchBeneficiarios } from '../core/db.js';
import { alcanceCompleto, sedesDeCuenta } from '../auth/alcance.js';
import { resumenEncuentrosJac, coberturaUnica } from '../utils/actividades.js';
import { ToastView } from './ToastView.js';
import { escapar } from '../utils/HtmlHelper.js';
import { pintarFilas } from '../utils/FlipTabla.js';
import { distritoDeSede } from '../core/catalogos.js';
import { CsvExporter } from '../utils/CsvExporter.js';
import { hoyLocal } from '../utils/fechaLocal.js';

function porId(id) {
  return document.getElementById(id);
}

let focoAntesDrawer = null;

function abrirDrawer(id) {
  const modal = porId(id);
  if (!modal) return;
  focoAntesDrawer = document.activeElement;
  modal.removeAttribute('inert');
  modal.setAttribute('aria-hidden', 'false');
  modal.classList.add('open');
  const caja = modal.querySelector('.modal-box');
  if (caja) caja.focus({ preventScroll: true });
}

function cerrarDrawer(id) {
  const modal = porId(id);
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('inert', '');
  modal.setAttribute('aria-hidden', 'true');
  if (focoAntesDrawer && typeof focoAntesDrawer.focus === 'function') {
    focoAntesDrawer.focus({ preventScroll: true });
  }
  focoAntesDrawer = null;
}

function edadDe(beneficiario) {
  const directa = Number(beneficiario?.edad);
  if (Number.isFinite(directa) && directa > 0) return directa;
  const fecha = beneficiario?.fechaNacimiento;
  if (!fecha) return null;
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, new Date().getFullYear() - d.getFullYear());
}

function hoyISO() {
  return hoyLocal();
}

function usuarioActivo() {
  try {
    return {
      nombre: localStorage.getItem('pdi_usuario_nombre') || 'Equipo Social Pastoral',
      rol: localStorage.getItem('pdi_active_role') || 'social',
    };
  } catch {
    return { nombre: 'Equipo Social Pastoral', rol: 'social' };
  }
}

function obtenerAliadosJac() {
  try {
    const lista = typeof ColaboradorModel?.getAll === 'function' ? ColaboradorModel.getAll() : [];
    return lista.filter(c => {
      if (c.estado && c.estado !== 'Activo') return false;
      const est = Array.isArray(c.estrategias) ? c.estrategias : [];
      return est.some(e => {
        const low = String(e || '').toLowerCase();
        return low.includes('jac') || low.includes('juntos aprendemos');
      });
    });
  } catch {
    return [];
  }
}

function equipoPdi() {
  try {
    const lista = typeof ColaboradorModel?.getAll === 'function' ? ColaboradorModel.getAll() : [];
    return lista.filter((c) => {
      if (c.estado && c.estado !== 'Activo') return false;
      return c.categoria === 'pdi' || /facilitador|promotor/i.test(String(c.tipoColaborador || ''));
    });
  } catch {
    return [];
  }
}

/** Texto comparable: sin tildes, sin mayúsculas y sin espacios de sobra. */
function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Colaborador del equipo PDI que corresponde a la cuenta en sesión. */
function colaboradorPorNombre(nombre) {
  const objetivo = normalizar(nombre);
  if (!objetivo) return null;
  return equipoPdi().find((c) => normalizar(`${c.nombres || ''} ${c.apellidos || ''}`) === objetivo) || null;
}

export const EncuentrosJacView = {
  _boundAux: false,
  _beneficiarios: [],
  _seleccionados: null,
  _invitados: [],
  _encuentroAsistencia: null,
  _iglesiasDisponibles: [],
  _equipoDisponible: [],
  _iglesia: null,
  _apoyos: [],
  _facilitadora: null,
  _pickerModo: null,
  _pickerCfg: null,
  _pickerTemporal: null,

  async init(sedeInicial = '') {
    const panel = document.getElementById('viewSocialJac');
    if (this._panelEnlazado !== panel) {
      this._panelEnlazado = panel;
      this._boundAux = false;
    }
    if (!this._inicializado) {
      let cargado = true;
      try {
        await EncuentroJacModel.cargar();
        await EncuentroJacModel.cargarAsistencias();
        const migracion = await EncuentroJacModel.migrarLocales();
        if (migracion.errores > 0) {
          ToastView.show(
            'Migración parcial de JAC',
            `Se subieron ${migracion.migrados} encuentros; ${migracion.errores} quedaron pendientes y se conservan en este equipo.`,
            'warning'
          );
        }
      } catch (err) {
        cargado = false;
        console.warn('[EncuentrosJacView] No se pudieron cargar los encuentros:', err?.message || err);
        ToastView.show('No se pudieron cargar los encuentros', 'Revisa la conexión e inténtalo de nuevo.', 'danger');
      }
      this._inicializado = cargado;
    }
    this.enlazarFormulario();
    this.enlazarAuxiliares();
    if (!this._escuchaDatos) {
      this._escuchaDatos = true;
      document.addEventListener('pdi:datos-actualizados', () => {
        if (document.getElementById('viewSocialJac')?.classList.contains('active')) {
          this.render();
        }
      });
    }
    this.poblarAliados();
    this.poblarResponsables();
    this.aplicarAlcanceSedes();
    if (sedeInicial) {
      const selSede = porId('jacSede');
      if (selSede) {
        const existe = Array.from(selSede.options).some(o => o.value === sedeInicial);
        if (existe) selSede.value = sedeInicial;
      }
    }
    this.render();
  },

  /** Nombres de sede que la cuenta puede ver; null = todas. */
  sedesPermitidas() {
    if (alcanceCompleto()) return null;
    const ids = new Set(sedesDeCuenta());
    return new Set(
      (SedeModel.getAll() || [])
        .filter((s) => ids.has(String(s._rawId || s.id || '')))
        .map((s) => String(s.nombre || '')),
    );
  },

  puedeUsarSede(nombre) {
    const permitidas = this.sedesPermitidas();
    return !permitidas || permitidas.has(String(nombre || ''));
  },

  aplicarAlcanceSedes() {
    const permitidas = this.sedesPermitidas();
    if (!permitidas) return;
    const select = porId('jacSede');
    if (!select) return;
    [...select.options].forEach((opcion) => {
      if (opcion.value && !permitidas.has(opcion.value)) opcion.remove();
    });
    if (select.options.length === 2) select.selectedIndex = 1;
  },

  puedeEditar(item) {
    const rol = usuarioActivo().rol;
    if (rol === 'coord' || rol === 'admin') return true;
    const autor = String(item?.creadoPor || '').trim().toLowerCase();
    const actual = usuarioActivo().nombre.trim().toLowerCase();
    return Boolean(autor && actual && autor === actual);
  },

  enlazarAuxiliares() {
    if (this._boundAux) return;
    this._boundAux = true;

    porId('btnCerrarAsistenciaJac')?.addEventListener('click', () => cerrarDrawer('drawerAsistenciaJac'));
    porId('btnCancelarAsistenciaJac')?.addEventListener('click', () => cerrarDrawer('drawerAsistenciaJac'));
    porId('btnGuardarAsistenciaJac')?.addEventListener('click', () => { void this.guardarAsistencia(); });
    porId('btnCerrarEstadoJac')?.addEventListener('click', () => cerrarDrawer('drawerEstadoJac'));
    porId('btnCancelarEstadoJac')?.addEventListener('click', () => cerrarDrawer('drawerEstadoJac'));
    porId('btnGuardarEstadoJac')?.addEventListener('click', () => { void this.guardarEstado(); });
    porId('btnReporteJac')?.addEventListener('click', () => this.abrirReporte());
    porId('btnCerrarReporteJac')?.addEventListener('click', () => cerrarDrawer('drawerReporteJac'));
    porId('btnReporteJacCerrar')?.addEventListener('click', () => cerrarDrawer('drawerReporteJac'));
    porId('reporteJacMes')?.addEventListener('change', () => this.renderReporte());
    porId('reporteJacSede')?.addEventListener('change', () => this.renderReporte());
    porId('btnExportarReporteJac')?.addEventListener('click', () => this.exportarReporte());
    porId('buscarAsistenteJac')?.addEventListener('input', (e) => this.renderBeneficiarios(e.target.value));
    porId('btnAgregarInvitadoJac')?.addEventListener('click', () => this.agregarInvitado());

    porId('btnElegirIglesiaJac')?.addEventListener('click', () => this.abrirPicker('iglesia'));
    porId('btnElegirApoyosJac')?.addEventListener('click', () => this.abrirPicker('apoyos'));
    porId('btnCambiarFacilitadoraJac')?.addEventListener('click', () => this.abrirPicker('facilitadora'));
    porId('btnCerrarPickerJac')?.addEventListener('click', () => cerrarDrawer('drawerPickerJac'));
    porId('btnPickerJacCancelar')?.addEventListener('click', () => cerrarDrawer('drawerPickerJac'));
    porId('buscarPickerJac')?.addEventListener('input', (e) => this.renderPicker(e.target.value));
    porId('btnPickerJacAplicar')?.addEventListener('click', () => this.aplicarPicker());
    porId('btnPickerJacLimpiar')?.addEventListener('click', () => this.limpiarPicker());
    porId('btnPickerJacYo')?.addEventListener('click', () => this.usarMiCuenta());
    porId('drawerPickerJac')?.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      cerrarDrawer('drawerPickerJac');
    });

    porId('listaPickerJac')?.addEventListener('change', (e) => {
      const check = e.target.closest('input[data-picker-id]');
      if (!check || !this._pickerCfg?.multiple) return;
      const id = String(check.dataset.pickerId);
      if (check.checked) this._pickerTemporal.add(id);
      else this._pickerTemporal.delete(id);
      check.closest('.selector-item')?.classList.toggle('is-selected', check.checked);
      const n = this._pickerTemporal.size;
      const conteo = porId('conteoPickerJac');
      if (conteo) conteo.textContent = n === 0 ? 'Sin apoyos' : `${n} ${n === 1 ? 'apoyo' : 'apoyos'}`;
    });

    porId('listaPickerJac')?.addEventListener('click', (e) => {
      const opcion = e.target.closest('button[data-picker-id]');
      if (!opcion || this._pickerCfg?.multiple) return;
      this.seleccionarPicker(opcion.dataset.pickerId);
    });

    porId('chipsApoyosJac')?.addEventListener('click', (e) => {
      const boton = e.target.closest('button[data-quitar-apoyo]');
      if (!boton) return;
      this._apoyos = this._apoyos.filter((a) => String(a.id) !== String(boton.dataset.quitarApoyo));
      this.renderApoyos();
    });

    porId('listaBeneficiariosJac')?.addEventListener('change', (e) => {
      const check = e.target.closest('input[data-persona]');
      if (!check || !this._seleccionados) return;
      const key = check.dataset.persona;
      if (!key) return;
      if (check.checked) this._seleccionados.add(key);
      else this._seleccionados.delete(key);
    });

    porId('invitadosJac')?.addEventListener('click', (e) => {
      const boton = e.target.closest('button[data-quitar-invitado]');
      if (!boton) return;
      const i = Number(boton.dataset.quitarInvitado);
      if (Number.isInteger(i)) this._invitados.splice(i, 1);
      this.renderInvitados();
    });

    porId('tbodyEncuentrosJac')?.addEventListener('click', (e) => {
      const editar = e.target.closest('button[data-editar-jac]');
      if (editar) {
        void this.abrirEstado(editar.dataset.editarJac);
        return;
      }
      const boton = e.target.closest('button[data-asistencia-jac]');
      if (!boton) return;
      void this.abrirAsistencia(boton.dataset.asistenciaJac);
    });
  },

  async abrirAsistencia(encuentroId) {
    const encuentro = EncuentroJacModel.getAll().find((e) => String(e._id) === String(encuentroId));
    if (!encuentro) return;
    this._encuentroAsistencia = encuentro;
    this._seleccionados = new Set();
    this._invitados = [];
    const label = porId('asistenciaSesionJacLabel');
    if (label) label.textContent = `${encuentro.tipoTitulo} · ${encuentro.fecha} · ${encuentro.sede}`;

    try {
      if (!BeneficiarioModel.getAll().length) {
        BeneficiarioModel.aplicarDatos(await fetchBeneficiarios());
      }
    } catch (err) {
      console.warn('[EncuentrosJacView] No se pudo cargar el padrón:', err?.message || err);
    }
    this._beneficiarios = BeneficiarioModel.getAll() || [];

    try {
      const asistentes = await EncuentroJacModel.cargarAsistentes(encuentro._id);
      asistentes.forEach((a) => {
        if (a.personaId) this._seleccionados.add(a.personaId);
        else this._invitados.push({ nombre: a.nombre, tipo: a.tipo, edad: a.edad });
      });
    } catch (err) {
      console.warn('[EncuentrosJacView] No se pudo cargar la asistencia:', err?.message || err);
    }

    const buscar = porId('buscarAsistenteJac');
    if (buscar) buscar.value = '';
    this.renderBeneficiarios('');
    this.renderInvitados();
    abrirDrawer('drawerAsistenciaJac');
  },

  renderBeneficiarios(filtro = '') {
    const cont = porId('listaBeneficiariosJac');
    if (!cont) return;
    const texto = String(filtro || '').trim().toLowerCase();
    const lista = this._beneficiarios.filter((b) => {
      if (!texto) return true;
      const heno = `${b.nombres || ''} ${b.apellidos || ''} ${b.codigo || ''} ${b.dni || ''} ${b.sede || ''}`.toLowerCase();
      return heno.includes(texto);
    }).slice(0, 60);

    if (!lista.length) {
      cont.innerHTML = '<p class="eval-empty" style="margin: 0; padding: 12px;">No hay NNA que coincidan.</p>';
      return;
    }

    cont.innerHTML = lista.map((b) => {
      const persona = b._personaId || '';
      const marcado = persona && this._seleccionados?.has(persona) ? ' checked' : '';
      const nombre = `${b.nombres || ''} ${b.apellidos || ''}`.trim();
      const edad = edadDe(b);
      const tipo = edad != null && edad >= 13 ? 'preadolescente' : 'nino';
      return `<label class="btf-asistencia-item">
        <input type="checkbox" data-persona="${escapar(persona)}" data-edad="${edad ?? ''}" data-tipo="${tipo}"${marcado} />
        <span>${escapar(nombre)}<small>${escapar(b.codigo || '')} · ${edad != null ? `${edad} años · ` : ''}${escapar(b.sede || '')}</small></span>
      </label>`;
    }).join('');
  },

  renderInvitados() {
    const cont = porId('invitadosJac');
    if (!cont) return;
    if (!this._invitados.length) {
      cont.innerHTML = '<span style="font-size: 11.5px; color: var(--text-dim);">Sin invitados agregados.</span>';
      return;
    }
    const etiquetas = { nino: 'Niño/a', preadolescente: 'Preadolescente', lider: 'Líder' };
    cont.innerHTML = this._invitados.map((inv, i) => `<span class="btf-invitado-chip">
      ${escapar(inv.nombre)} · ${escapar(etiquetas[inv.tipo] || inv.tipo)}${inv.edad != null ? ` · ${inv.edad} años` : ''}
      <button type="button" data-quitar-invitado="${i}" aria-label="Quitar ${escapar(inv.nombre)}">×</button>
    </span>`).join('');
  },

  agregarInvitado() {
    const nombre = String(porId('invitadoNombreJac')?.value || '').trim();
    if (!nombre) {
      ToastView.show('Falta el nombre', 'Escribe el nombre del invitado.', 'warning');
      return;
    }
    const tipo = porId('invitadoTipoJac')?.value || 'nino';
    const edadRaw = porId('invitadoEdadJac')?.value;
    const edad = edadRaw === '' || edadRaw == null ? null : Number(edadRaw);
    this._invitados.push({ nombre, tipo, edad });
    porId('invitadoNombreJac').value = '';
    porId('invitadoEdadJac').value = '';
    this.renderInvitados();
  },

  async guardarAsistencia() {
    if (!this._encuentroAsistencia) return;
    const encuentro = this._encuentroAsistencia;
    const lista = [];
    (this._beneficiarios || []).forEach((b) => {
      const persona = b._personaId || '';
      if (persona && this._seleccionados?.has(persona)) {
        const edad = edadDe(b);
        lista.push({
          personaId: persona,
          nombre: `${b.nombres || ''} ${b.apellidos || ''}`.trim(),
          tipo: edad != null && edad >= 13 ? 'preadolescente' : 'nino',
          edad,
          consentimiento: encuentro.consentimiento === true,
        });
      }
    });
    this._invitados.forEach((inv) => lista.push({
      personaId: '',
      nombre: inv.nombre,
      tipo: inv.tipo,
      edad: inv.edad,
      consentimiento: encuentro.consentimiento === true,
    }));

    const boton = porId('btnGuardarAsistenciaJac');
    if (boton) boton.disabled = true;
    const res = await EncuentroJacModel.guardarAsistentes(encuentro._id, lista);
    if (boton) boton.disabled = false;
    if (!res.ok) {
      ToastView.show('No se pudo guardar la asistencia', res.error || 'Revisa la conexión.', 'danger');
      return;
    }
    ToastView.show('Asistencia guardada', `${res.asistentes.length} asistentes en el encuentro.`, 'success');
    cerrarDrawer('drawerAsistenciaJac');
    await EncuentroJacModel.cargarAsistencias({ forzar: true });
    this.render();
  },

  async abrirEstado(encuentroId) {
    const encuentro = EncuentroJacModel.getAll().find((e) => String(e._id) === String(encuentroId));
    if (!encuentro || !this.puedeEditar(encuentro)) return;
    porId('estadoJacId').value = encuentro._id;
    const label = porId('estadoJacLabel');
    if (label) label.textContent = `${encuentro.tipoTitulo} · ${encuentro.fecha} · ${encuentro.sede}`;
    if (porId('estadoJacSelect')) porId('estadoJacSelect').value = encuentro.estado || 'realizada';
    if (porId('estadoJacMotivo')) porId('estadoJacMotivo').value = encuentro.motivoCancelacion || '';
    if (porId('estadoJacObs')) porId('estadoJacObs').value = encuentro.observaciones || '';
    abrirDrawer('drawerEstadoJac');
  },

  async guardarEstado() {
    const id = porId('estadoJacId')?.value || '';
    const estado = porId('estadoJacSelect')?.value || '';
    const motivo = String(porId('estadoJacMotivo')?.value || '').trim();
    const observaciones = String(porId('estadoJacObs')?.value || '').trim();
    if (!id) return;
    if (estado === 'cancelada' && !motivo) {
      ToastView.show('Falta el motivo', 'Explica por qué se cancela el encuentro.', 'warning');
      return;
    }
    const boton = porId('btnGuardarEstadoJac');
    if (boton) boton.disabled = true;
    const res = await EncuentroJacModel.cambiarEstado(id, estado, motivo, observaciones);
    if (boton) boton.disabled = false;
    if (!res.ok) {
      ToastView.show('No se pudo actualizar', res.error || 'Revisa la conexión.', 'danger');
      return;
    }
    ToastView.show('Encuentro actualizado', `Estado: ${estado}.`, 'success');
    cerrarDrawer('drawerEstadoJac');
    await EncuentroJacModel.cargarAsistencias({ forzar: true });
    this.render();
  },

  /** Cobertura única de NNA del padrón en encuentros realizados. */
  coberturaJac() {
    const permitidas = this.sedesPermitidas();
    return coberturaUnica(
      EncuentroJacModel.getAsistencias()
        .filter((a) => !permitidas || permitidas.has(String(a.sede || ''))),
      ['nino', 'preadolescente'],
    );
  },

  abrirReporte() {
    const select = porId('reporteJacSede');
    if (select) {
      const actual = select.value;
      const permitidas = this.sedesPermitidas();
      const todas = (SedeModel.getAll() || []).map((s) => String(s.nombre || '')).filter(Boolean);
      const sedes = permitidas ? [...permitidas] : (todas.length ? todas : ['Comas', 'Carabayllo']);
      select.innerHTML = '<option value="">Todas las sedes</option>'
        + sedes.sort().map((s) => `<option value="${escapar(s)}">${escapar(s)}</option>`).join('');
      if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
    }
    const mes = porId('reporteJacMes');
    if (mes && !mes.value) mes.value = new Date().toISOString().slice(0, 7);
    this.renderReporte();
    abrirDrawer('drawerReporteJac');
  },

  renderReporte() {
    const mes = porId('reporteJacMes')?.value || new Date().toISOString().slice(0, 7);
    const sede = porId('reporteJacSede')?.value || '';
    const permitidas = this.sedesPermitidas();
    const coincideSede = (s) => !permitidas || permitidas.has(String(s || ''));
    const encuentros = EncuentroJacModel.getAll().filter((e) => (
      e.estado === 'realizada'
      && coincideSede(e.sede)
      && (!sede || e.sede === sede)
      && String(e.fecha || '').startsWith(mes)
    ));
    const asistencias = EncuentroJacModel.getAsistencias().filter((a) => (
      coincideSede(a.sede)
      && (!sede || a.sede === sede)
      && String(a.fecha || '').startsWith(mes)
      && (a.tipo === 'nino' || a.tipo === 'preadolescente')
    ));
    const unicos = coberturaUnica(asistencias);

    const filas = encuentros.map((e) => {
      const delEncuentro = asistencias.filter((a) => a.encuentroId === String(e._id));
      const unicosEncuentro = coberturaUnica(delEncuentro);
      return [e.fecha, e.sede, e.tipoTitulo, delEncuentro.length, unicosEncuentro];
    });

    this._reporteJacFilas = [['Fecha', 'Sede', 'Encuentro', 'NNA', 'Únicos'], ...filas];
    const setTxt = (id, val) => { const el = porId(id); if (el) el.textContent = String(val); };
    setTxt('reporteJacSesiones', encuentros.length);
    setTxt('reporteJacCobertura', unicos);
    setTxt('reporteJacAsistencias', asistencias.length);

    const tbody = porId('tablaReporteJac');
    if (!tbody) return;
    if (!filas.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; padding: 18px; color: var(--text-dim);">Sin encuentros realizados en ese mes.</td></tr>';
      return;
    }
    tbody.innerHTML = filas.map((f) => `<tr class="padron-tr">
      <td style="white-space: nowrap;">${escapar(f[0])}</td>
      <td>${escapar(f[1])}</td>
      <td>${escapar(f[2])}</td>
      <td style="text-align: center;">${f[3]}</td>
      <td style="text-align: center;">${f[4]}</td>
    </tr>`).join('');
  },

  exportarReporte() {
    const filas = this._reporteJacFilas || [];
    if (filas.length <= 1) {
      ToastView.show('Sin datos para exportar', 'No hay encuentros JAC en ese mes.', 'warning');
      return;
    }
    const [encabezados, ...resto] = filas;
    const mes = porId('reporteJacMes')?.value || 'reporte';
    return window.PDI?.Exportar?.solicitar({
      id: 'jac',
      boton: porId('btnExportarReporteJac'),
      titulo: 'Exportar reporte JAC',
      subtitulo: `Juntos Aprendemos en Cristo · ${mes}`,
      descripcion: 'Se generará un archivo CSV con los encuentros del mes seleccionado.',
      unidad: 'encuentros',
      datos: resto,
      generar: () => CsvExporter.descargar(`reporte_jac_${mes}.csv`, encabezados, resto),
    });
  },

  poblarResponsables() {
    this._equipoDisponible = equipoPdi()
      .map((c) => {
        const nombre = `${c.nombres || ''} ${c.apellidos || ''}`.trim();
        return {
          id: String(c._qid || ''),
          nombre,
          meta: [c.sedeInstitucion, c.tipoColaborador].filter(Boolean).join(' · '),
        };
      })
      .filter((c) => c.id && c.nombre);

    if (!this._facilitadora) {
      this.resetFacilitadora();
    } else if (this._facilitadora.id) {
      const enEquipo = this._equipoDisponible.find((c) => String(c.id) === String(this._facilitadora.id));
      if (enEquipo) this._facilitadora = { id: enEquipo.id, nombre: enEquipo.nombre };
    }
    this.renderFacilitadora();
  },

  resetFacilitadora() {
    const cuenta = usuarioActivo();
    const match = colaboradorPorNombre(cuenta.nombre);
    this._facilitadora = {
      id: String(match?._qid || ''),
      nombre: cuenta.nombre,
    };
  },

  renderFacilitadora() {
    const cuenta = usuarioActivo();
    const puedeCambiar = cuenta.rol === 'coord' || cuenta.rol === 'admin';
    const texto = porId('textoFacilitadoraJac');
    const boton = porId('btnCambiarFacilitadoraJac');
    const ayuda = porId('ayudaFacilitadoraJac');
    if (texto) texto.textContent = this._facilitadora?.nombre || cuenta.nombre;
    if (boton) boton.hidden = !puedeCambiar;
    if (ayuda) {
      ayuda.textContent = puedeCambiar
        ? 'Tu cuenta por defecto.'
        : 'Se registra con tu cuenta.';
    }
  },

  poblarAliados() {
    const permitidas = this.sedesPermitidas();
    const vistos = new Set();
    const lista = [];

    obtenerAliadosJac()
      .filter((a) => !permitidas || permitidas.has(String(a.sedeInstitucion || '')))
      .forEach((a) => {
        const id = String(a._qid || '');
        const nombre = `${a.nombres || ''} ${a.apellidos || ''}`.trim();
        const etiqueta = [nombre, a.denominacion, a.sedeInstitucion].filter(Boolean).join(' · ');
        if (!id || !etiqueta || vistos.has(etiqueta.toLowerCase())) return;
        vistos.add(etiqueta.toLowerCase());
        lista.push({
          id,
          nombre,
          denominacion: a.denominacion || '',
          meta: [a.denominacion, a.sedeInstitucion].filter(Boolean).join(' · '),
          etiqueta,
        });
      });

    this._iglesiasDisponibles = lista;
    if (this._iglesia && !lista.some((i) => String(i.id) === String(this._iglesia.id))) {
      this._iglesia = null;
    }
    this.renderIglesia();
  },

  renderIglesia() {
    const texto = porId('textoIglesiaJac');
    if (texto) texto.textContent = this._iglesia ? this._iglesia.etiqueta : 'Seleccionar iglesia';
  },

  renderApoyos() {
    const n = this._apoyos.length;
    const texto = porId('textoApoyosJac');
    const chips = porId('chipsApoyosJac');
    if (texto) texto.textContent = n === 0 ? 'Sin apoyos' : n === 1 ? '1 apoyo' : `${n} apoyos`;
    if (!chips) return;
    chips.hidden = n === 0;
    chips.innerHTML = n === 0 ? '' : this._apoyos.map((a) => `<span class="chip-seleccion">
      ${escapar(a.nombre)}
      <button type="button" data-quitar-apoyo="${escapar(a.id)}" aria-label="Quitar ${escapar(a.nombre)}">×</button>
    </span>`).join('');
  },

  abrirPicker(modo) {
    const cuenta = usuarioActivo();
    const configuraciones = {
      iglesia: {
        titulo: 'Iglesia / Pastor aliado',
        subtitulo: 'Busca por nombre, denominación o sede.',
        placeholder: 'Buscar iglesia...',
        multiple: false,
        opciones: this._iglesiasDisponibles,
        seleccion: this._iglesia?.id || '',
      },
      apoyos: {
        titulo: 'Apoyos del encuentro',
        subtitulo: 'Marca a quienes acompañaron la actividad.',
        placeholder: 'Buscar en el equipo PDI...',
        multiple: true,
        opciones: this._equipoDisponible,
        seleccion: new Set(this._apoyos.map((a) => String(a.id))),
      },
      facilitadora: {
        titulo: 'Facilitadora del encuentro',
        subtitulo: 'Por defecto se registra la cuenta en sesión.',
        placeholder: 'Buscar en el equipo PDI...',
        multiple: false,
        opciones: [{ id: '', nombre: cuenta.nombre, meta: 'Tu cuenta' }, ...this._equipoDisponible],
        seleccion: this._facilitadora?.id || '',
      },
    };

    const cfg = configuraciones[modo];
    if (!cfg) return;
    this._pickerModo = modo;
    this._pickerCfg = cfg;
    this._pickerTemporal = cfg.multiple ? new Set(cfg.seleccion) : String(cfg.seleccion);

    const titulo = porId('pickerJacTitulo');
    const subtitulo = porId('pickerJacSubtitulo');
    const buscar = porId('buscarPickerJac');
    if (titulo) titulo.textContent = cfg.titulo;
    if (subtitulo) subtitulo.textContent = cfg.subtitulo;
    if (buscar) {
      buscar.value = '';
      buscar.placeholder = cfg.placeholder;
    }
    if (porId('btnPickerJacAplicar')) porId('btnPickerJacAplicar').hidden = !cfg.multiple;
    if (porId('btnPickerJacLimpiar')) {
      porId('btnPickerJacLimpiar').hidden = modo === 'facilitadora'
        || (modo === 'iglesia' && !this._iglesia)
        || (modo === 'apoyos' && this._apoyos.length === 0);
    }
    if (porId('btnPickerJacYo')) porId('btnPickerJacYo').hidden = modo !== 'facilitadora';
    if (porId('conteoPickerJac')) porId('conteoPickerJac').hidden = !cfg.multiple;

    this.renderPicker('');
    abrirDrawer('drawerPickerJac');
    setTimeout(() => buscar?.focus({ preventScroll: true }), 80);
  },

  renderPicker(texto = '') {
    const cont = porId('listaPickerJac');
    const cfg = this._pickerCfg;
    if (!cont || !cfg) return;

    const q = normalizar(texto);
    const lista = cfg.opciones.filter((o) => {
      if (!q) return true;
      return normalizar(`${o.nombre} ${o.meta || ''}`).includes(q);
    });

    cont.innerHTML = lista.map((o) => {
      const activo = cfg.multiple
        ? this._pickerTemporal.has(String(o.id))
        : String(this._pickerTemporal) === String(o.id);
      const cuerpo = `<span class="selector-item-main">
        <strong>${escapar(o.nombre)}</strong>
        ${o.meta ? `<span>${escapar(o.meta)}</span>` : ''}
      </span>`;
      if (cfg.multiple) {
        return `<label class="selector-item${activo ? ' is-selected' : ''}">
          <input type="checkbox" data-picker-id="${escapar(o.id)}"${activo ? ' checked' : ''} />
          ${cuerpo}
        </label>`;
      }
      return `<button type="button" class="selector-item${activo ? ' is-selected' : ''}" data-picker-id="${escapar(o.id)}">
        ${cuerpo}
      </button>`;
    }).join('');

    const vacio = porId('vacioPickerJac');
    if (vacio) vacio.hidden = lista.length > 0;

    if (cfg.multiple) {
      const n = this._pickerTemporal.size;
      const conteo = porId('conteoPickerJac');
      if (conteo) {
        conteo.textContent = n === 0 ? 'Sin apoyos' : `${n} ${n === 1 ? 'apoyo' : 'apoyos'}`;
        conteo.hidden = false;
      }
    }
  },

  seleccionarPicker(id) {
    const modo = this._pickerModo;
    if (modo === 'iglesia') {
      this._iglesia = this._iglesiasDisponibles.find((o) => String(o.id) === String(id)) || null;
      this.renderIglesia();
      cerrarDrawer('drawerPickerJac');
      return;
    }
    if (modo === 'facilitadora') {
      const opcion = this._pickerCfg?.opciones.find((o) => String(o.id) === String(id));
      this._facilitadora = opcion ? { id: String(opcion.id), nombre: opcion.nombre } : null;
      this.renderFacilitadora();
      cerrarDrawer('drawerPickerJac');
    }
  },

  aplicarPicker() {
    if (this._pickerModo === 'apoyos') {
      const seleccion = this._pickerTemporal;
      this._apoyos = (this._pickerCfg?.opciones || [])
        .filter((o) => seleccion.has(String(o.id)))
        .map((o) => ({ id: String(o.id), nombre: o.nombre }));
      this.renderApoyos();
    }
    cerrarDrawer('drawerPickerJac');
  },

  limpiarPicker() {
    if (this._pickerModo === 'apoyos') {
      this._pickerTemporal.clear();
      this.renderPicker(porId('buscarPickerJac')?.value || '');
      return;
    }
    if (this._pickerModo === 'iglesia') {
      this._iglesia = null;
      this.renderIglesia();
      cerrarDrawer('drawerPickerJac');
    }
  },

  usarMiCuenta() {
    this.resetFacilitadora();
    this.renderFacilitadora();
    cerrarDrawer('drawerPickerJac');
  },

  enlazarFormulario() {
    const form = porId('formEncuentroJac');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    const inputFecha = porId('jacFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('jacSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'Indica la sede territorial donde se realizó el encuentro JAC.', 'warning');
        porId('jacSede')?.focus();
        return;
      }
      if (!this.puedeUsarSede(sede)) {
        ToastView.show('Sede no asignada', 'Tu cuenta solo puede registrar encuentros en sus sedes asignadas.', 'warning');
        return;
      }

      const tipoRadio = form.querySelector('input[name="jacTipo"]:checked');
      if (!tipoRadio) {
        ToastView.show('Selecciona el tipo de encuentro', 'Elige la modalidad formativa de JAC.', 'warning');
        return;
      }

      const fecha = porId('jacFecha')?.value || hoyISO();
      const iglesiaId = this._iglesia?.id || '';
      const iglesiaAliada = this._iglesia?.denominacion
        || this._iglesia?.nombre
        || 'Iglesia Aliada Territorial';
      const ninos = Math.max(0, parseInt(porId('jacNinos')?.value, 10) || 0);
      const preadolescentes = Math.max(0, parseInt(porId('jacPreadolescentes')?.value, 10) || 0);
      const lideres = Math.max(0, parseInt(porId('jacLideres')?.value, 10) || 0);
      const facilitadora = this._facilitadora?.nombre || usuarioActivo().nombre;
      const responsableId = this._facilitadora?.id || '';
      const apoyos = this._apoyos.map((a) => a.nombre).filter(Boolean);
      const observaciones = porId('jacObservaciones')?.value || '';
      const distrito = distritoDeSede(sede) || 'Comas';
      const estado = porId('jacEstado')?.value || 'realizada';
      const consentimiento = porId('jacConsentimiento')?.checked === true;

      const boton = form.querySelector('button[type="submit"]');
      if (boton?.disabled) return;
      if (boton) boton.disabled = true;

      const res = await EncuentroJacModel.guardarEncuentro({
        fecha,
        sede,
        distrito,
        iglesiaAliada,
        iglesiaId,
        tipoClave: tipoRadio.value,
        participantesNinos: ninos,
        participantesPreadolescentes: preadolescentes,
        lideresIglesia: lideres,
        facilitadora,
        responsableId,
        apoyos,
        observaciones,
        estado,
        consentimiento,
      });

      if (boton) boton.disabled = false;
      if (!res.ok) {
        ToastView.show('No se pudo registrar el encuentro', res.error || 'Revisa la conexión e inténtalo de nuevo.', 'danger');
        return;
      }

      const registro = res.registro;
      const totalNna = registro.participantesNinos + registro.participantesPreadolescentes;
      ToastView.show(
        'Encuentro JAC registrado',
        `${registro.tipoTitulo} en ${sede} con ${totalNna} NNA asistentes.`,
        'success'
      );

      form.reset();
      if (inputFecha) inputFecha.value = hoyISO();
      this._iglesia = null;
      this._apoyos = [];
      this.resetFacilitadora();
      this.renderIglesia();
      this.renderApoyos();
      this.renderFacilitadora();
      if (porId('jacNinos')) porId('jacNinos').value = '0';
      if (porId('jacPreadolescentes')) porId('jacPreadolescentes').value = '0';
      if (porId('jacLideres')) porId('jacLideres').value = '1';
      const firstRadio = form.querySelector('input[name="jacTipo"][value="circulo_formativo"]');
      if (firstRadio) firstRadio.checked = true;

      this.render();
    });
  },

  render() {
    this.poblarAliados();
    const permitidas = this.sedesPermitidas();
    const lista = EncuentroJacModel.getAll()
      .filter((e) => !permitidas || permitidas.has(String(e.sede || '')));
    const resumen = resumenEncuentrosJac(lista);
    const aliadosCount = obtenerAliadosJac()
      .filter((a) => !permitidas || permitidas.has(String(a.sedeInstitucion || ''))).length;

    const setTxt = (id, val) => {
      const el = porId(id);
      if (el) el.textContent = String(val);
    };

    setTxt('statJacEncuentros', resumen.totalRealizados);
    setTxt('statJacParticipantes', resumen.totalParticipantes);
    setTxt('statJacPreadolescentes', resumen.totalPreadolescentes);
    setTxt('statJacAliados', aliadosCount);
    setTxt('statJacCobertura', this.coberturaJac());

    const tbody = porId('tbodyEncuentrosJac');
    if (!tbody) return;

    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="7" style="text-align: center; padding: 24px; color: var(--text-dim);">
            Aún no hay encuentros JAC registrados. Utiliza el formulario superior para registrar un círculo formativo o actividad con iglesias aliadas.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => {
      const totalNna = (item.participantesNinos || 0) + (item.participantesPreadolescentes || 0);
      return `
        <tr class="padron-tr">
          <td style="font-weight: 600; color: var(--text-main); white-space: nowrap;">${escapar(item.fecha)}</td>
          <td>
            <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
            <div style="font-size: 11px; color: var(--text-dim); margin-top: 2px;">${escapar(item.distrito)}</div>
          </td>
          <td>
            <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
              <span class="badge-jac badge-jac--tipo">${escapar(item.tipoTitulo)}</span>
              ${item.estado === 'programada' ? '<span class="badge-jac badge-jac--programada">Programada</span>' : ''}
              ${item.estado === 'cancelada' ? '<span class="badge-jac badge-jac--cancelada">Cancelada</span>' : ''}
              ${item.consentimiento ? '<span class="badge-jac">Consentimiento</span>' : ''}
            </div>
            ${item.observaciones ? `<div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px; font-style: italic;">${escapar(item.observaciones)}</div>` : ''}
          </td>
          <td style="font-size: 12px; color: var(--text-main);">
            ${escapar(item.iglesiaAliada)}
            <div style="font-size: 11px; color: var(--text-dim);">${item.lideresIglesia || 0} líderes locales</div>
          </td>
          <td style="text-align: center;">
            ${item.estado === 'cancelada'
              ? '<span style="font-size: 12px; color: var(--text-dim);">—</span>'
              : `<span style="font-weight: 700; color: var(--chart-blue-ink);">${totalNna} NNA</span>
                 <span style="font-size: 11px; color: var(--text-dim); display: block;">${item.participantesNinos} niños · ${item.participantesPreadolescentes} pread.</span>`}
            <button type="button" class="btn-text-subtle" style="font-size: 11px; margin-top: 4px;" data-asistencia-jac="${escapar(item._id)}">Ver lista</button>
          </td>
          <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.facilitadora)}</td>
          <td style="text-align: center;">
            ${this.puedeEditar(item)
              ? `<button type="button" class="btn-text-subtle" style="font-size: 11px;" data-editar-jac="${escapar(item._id)}">Editar</button>`
              : '<span style="font-size: 11px; color: var(--text-dim);">—</span>'}
          </td>
        </tr>
      `;
    }).join(''));
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.EncuentrosJacView = EncuentrosJacView;
}
