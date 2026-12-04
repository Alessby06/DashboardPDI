// ===========================================================================
//  Vista: Talleres BTF — Buen Trato en Familia (Escuelas para Padres)
// ===========================================================================
//  Subvista de /social para registrar sesiones vivenciales de crianza
//  positiva y prevención de violencia articuladas con aliados territoriales.
// ===========================================================================
import { TallerBtfModel } from '../models/TallerBtfModel.js';
import { ColaboradorModel } from '../models/ColaboradorModel.js';
import { CasoSocialModel } from '../models/CasoSocialModel.js';
import { BeneficiarioModel } from '../models/BeneficiarioModel.js';
import { SedeModel } from '../models/SedeModel.js';
import { fetchBeneficiarios } from '../core/db.js';
import { alcanceCompleto, sedesDeCuenta } from '../auth/alcance.js';
import { resumenTalleresBtf, coberturaUnica } from '../utils/actividades.js';
import { ToastView } from './ToastView.js';
import { escapar } from '../utils/HtmlHelper.js';
import { pintarFilas } from '../utils/FlipTabla.js';
import { distritoDeSede } from '../core/catalogos.js';
import { CsvExporter } from '../utils/CsvExporter.js';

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

function hoyISO() {
  return new Date().toISOString().slice(0, 10);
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

function obtenerAliadosBtf() {
  try {
    const lista = typeof ColaboradorModel?.getAll === 'function' ? ColaboradorModel.getAll() : [];
    return lista.filter(c => {
      if (c.estado && c.estado !== 'Activo') return false;
      const est = Array.isArray(c.estrategias) ? c.estrategias : [];
      return est.some(e => {
        const low = String(e || '').toLowerCase();
        return low.includes('btf') || low.includes('buen trato');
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

function opcionesEquipo(select, { incluirYo = false } = {}) {
  if (!select) return;
  const actual = select.value;
  const yo = usuarioActivo().nombre;
  const equipo = equipoPdi();
  const vistos = new Set();
  const opciones = [];

  if (incluirYo) {
    opciones.push(`<option value="">${escapar(yo)} (yo)</option>`);
    vistos.add(yo.toLowerCase());
  }
  equipo.forEach((c) => {
    const nombre = `${c.nombres || ''} ${c.apellidos || ''}`.trim();
    const clave = `${c._qid || ''}`;
    if (!nombre || !clave || vistos.has(nombre.toLowerCase())) return;
    vistos.add(nombre.toLowerCase());
    opciones.push(`<option value="${escapar(clave)}">${escapar(nombre)}</option>`);
  });
  select.innerHTML = opciones.join('');
  if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
  else if (incluirYo) select.selectedIndex = 0;
}

export const TalleresBtfView = {
  _bound: false,
  _boundAux: false,
  _beneficiarios: [],
  _seleccionados: null,
  _invitados: [],
  _tallerAsistencia: null,
  _equipoDisponible: [],
  _apoyos: [],
  _pickerTemporal: null,

  async init() {
    const panel = document.getElementById('viewSocialBtf');
    if (this._panelEnlazado !== panel) {
      this._panelEnlazado = panel;
      this._boundAux = false;
    }
    if (!this._inicializado) {
      let cargado = true;
      try {
        await TallerBtfModel.cargar();
        await TallerBtfModel.cargarCiclos();
        await TallerBtfModel.cargarAsistencias();
        const migracion = await TallerBtfModel.migrarLocales();
        if (migracion.errores > 0) {
          ToastView.show(
            'Migración parcial de BTF',
            `Se subieron ${migracion.migrados} talleres; ${migracion.errores} quedaron pendientes y se conservan en este equipo.`,
            'warning'
          );
        }
      } catch (err) {
        cargado = false;
        console.warn('[TalleresBtfView] No se pudieron cargar los talleres:', err?.message || err);
        ToastView.show('No se pudieron cargar los talleres', 'Revisa la conexión e inténtalo de nuevo.', 'danger');
      }
      this._inicializado = cargado;
    }
    this.enlazarFormulario();
    this.enlazarAuxiliares();
    if (!this._escuchaDatos) {
      this._escuchaDatos = true;
      document.addEventListener('pdi:datos-actualizados', () => {
        if (document.getElementById('viewSocialBtf')?.classList.contains('active')) {
          this.poblarCasos();
          this.render();
        }
      });
    }
    this.poblarAliados();
    this.poblarResponsables();
    this.poblarCiclos();
    this.poblarCasos();
    this.renderCiclos();
    this.aplicarAlcanceSedes();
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

  /** Oculta las sedes no asignadas en los selectores. */
  aplicarAlcanceSedes() {
    const permitidas = this.sedesPermitidas();
    if (!permitidas) return;
    ['btfSede', 'cicloSede'].forEach((id) => {
      const select = porId(id);
      if (!select) return;
      [...select.options].forEach((opcion) => {
        if (opcion.value && !permitidas.has(opcion.value)) opcion.remove();
      });
      if (select.options.length === 2) select.selectedIndex = 1;
    });
  },

  /** Autor y coordinación/admin pueden editar o cancelar. */
  puedeEditar(item) {
    const rol = usuarioActivo().rol;
    if (rol === 'coord' || rol === 'admin') return true;
    const autor = String(item?.creadoPor || '').trim().toLowerCase();
    const actual = usuarioActivo().nombre.trim().toLowerCase();
    return Boolean(autor && actual && autor === actual);
  },

  /** Ciclos disponibles para agrupar las sesiones. */
  poblarCiclos() {
    const select = porId('btfCiclo');
    if (!select) return;
    const actual = select.value;
    const permitidas = this.sedesPermitidas();
    const ciclos = TallerBtfModel.getCiclos()
      .filter((c) => !permitidas || permitidas.has(String(c.sede || '')));
    select.innerHTML = '<option value="">Sin ciclo</option>'
      + ciclos.map((c) => `<option value="${escapar(c._id)}">${escapar(c.nombre)} · ${escapar(c.sede)}</option>`).join('');
    if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
  },

  /** Casos ASP abiertos que pueden recibir la sesión como atención. */
  poblarCasos() {
    const select = porId('btfCaso');
    if (!select) return;
    const actual = select.value;
    const permitidas = this.sedesPermitidas();
    const casos = (CasoSocialModel.getAll?.() || [])
      .filter((c) => c.etapa !== 'cerrado')
      .filter((c) => !permitidas || permitidas.has(String(c.sede || '')));
    select.innerHTML = '<option value="">Sin caso</option>'
      + casos.map((c) => `<option value="${escapar(c._casoId)}">${escapar(c.usuario || 'Sin nombre')} · ${escapar(c.codigo || '')}</option>`).join('');
    if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
  },

  /** Tarjetas de ciclos con su avance S1–S4. */
  /** Cobertura única de familias del padrón en sesiones realizadas. */
  coberturaBtf() {
    const permitidas = this.sedesPermitidas();
    return coberturaUnica(
      TallerBtfModel.getAsistencias()
        .filter((a) => !permitidas || permitidas.has(String(a.sede || ''))),
    );
  },

  abrirReporte() {
    const select = porId('reporteBtfSede');
    if (select) {
      const actual = select.value;
      const permitidas = this.sedesPermitidas();
      const todas = (SedeModel.getAll() || []).map((s) => String(s.nombre || '')).filter(Boolean);
      const sedes = permitidas ? [...permitidas] : (todas.length ? todas : ['Comas', 'Carabayllo']);
      select.innerHTML = '<option value="">Todas las sedes</option>'
        + sedes.sort().map((s) => `<option value="${escapar(s)}">${escapar(s)}</option>`).join('');
      if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
    }
    const mes = porId('reporteBtfMes');
    if (mes && !mes.value) mes.value = new Date().toISOString().slice(0, 7);
    this.renderReporte();
    abrirDrawer('drawerReporteBtf');
  },

  renderReporte() {
    const mes = porId('reporteBtfMes')?.value || new Date().toISOString().slice(0, 7);
    const sede = porId('reporteBtfSede')?.value || '';
    const permitidas = this.sedesPermitidas();
    const coincideSede = (s) => !permitidas || permitidas.has(String(s || ''));
    const sesiones = TallerBtfModel.getAll().filter((t) => (
      t.estado === 'realizada'
      && coincideSede(t.sede)
      && (!sede || t.sede === sede)
      && String(t.fecha || '').startsWith(mes)
    ));
    const asistencias = TallerBtfModel.getAsistencias().filter((a) => (
      coincideSede(a.sede)
      && (!sede || a.sede === sede)
      && String(a.fecha || '').startsWith(mes)
    ));
    const unicos = coberturaUnica(asistencias);

    const filas = sesiones.map((s) => {
      const delSesion = asistencias.filter((a) => a.tallerId === String(s._id));
      const unicosSesion = coberturaUnica(delSesion);
      return [s.fecha, s.sede, s.sesionTitulo, delSesion.length, unicosSesion];
    });

    this._reporteBtfFilas = [['Fecha', 'Sede', 'Sesión', 'Asistentes', 'Únicos'], ...filas];
    const setTxt = (id, val) => { const el = porId(id); if (el) el.textContent = String(val); };
    setTxt('reporteBtfSesiones', sesiones.length);
    setTxt('reporteBtfCobertura', unicos);
    setTxt('reporteBtfAsistencias', asistencias.length);

    const tbody = porId('tablaReporteBtf');
    if (!tbody) return;
    if (!filas.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; padding: 18px; color: var(--text-dim);">Sin sesiones realizadas en ese mes.</td></tr>';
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
    const filas = this._reporteBtfFilas || [];
    if (filas.length <= 1) {
      ToastView.show('Sin datos para exportar', 'No hay sesiones BTF en ese mes.', 'warning');
      return;
    }
    const [encabezados, ...resto] = filas;
    const mes = porId('reporteBtfMes')?.value || 'reporte';
    return window.PDI?.Exportar?.solicitar({
      id: 'btf',
      boton: porId('btnExportarReporteBtf'),
      titulo: 'Exportar reporte BTF',
      subtitulo: `Buen Trato en Familia · ${mes}`,
      descripcion: 'Se generará un archivo CSV con las sesiones del mes seleccionado.',
      unidad: 'sesiones',
      datos: resto,
      generar: () => CsvExporter.descargar(`reporte_btf_${mes}.csv`, encabezados, resto),
    });
  },

  renderCiclos() {
    const cont = porId('listaCiclosBtf');
    if (!cont) return;
    const permitidas = this.sedesPermitidas();
    const ciclos = TallerBtfModel.getCiclos()
      .filter((c) => !permitidas || permitidas.has(String(c.sede || '')));
    if (!ciclos.length) {
      cont.innerHTML = '<p class="eval-empty" style="margin: 0; padding: 12px;">Aún no hay ciclos. Crea el primero para agrupar las cuatro sesiones.</p>';
      return;
    }
    const sesiones = TallerBtfModel.getAll();
    cont.innerHTML = ciclos.map((c) => {
      const delCiclo = sesiones.filter((s) => String(s.cicloId) === String(c._id));
      const realizadas = delCiclo.filter((s) => s.estado === 'realizada').length;
      const programadas = delCiclo.filter((s) => s.estado === 'programada').length;
      const pct = Math.min(100, Math.round((delCiclo.length / 4) * 100));
      return `<div class="btf-ciclo-card">
        <div class="btf-ciclo-head">
          <span class="btf-ciclo-name">${escapar(c.nombre)}</span>
          <span class="badge" style="background: var(--surface-1); border: 1px solid var(--border-subtle); color: var(--text-muted); font-size: 10.5px; padding: 2px 6px; border-radius: 4px;">${escapar(c.estado)}</span>
        </div>
        <div class="btf-ciclo-meta">${escapar(c.sede)} · desde ${escapar(c.fechaInicio)}</div>
        <div class="btf-ciclo-progress">
          <span>${delCiclo.length}/4</span>
          <div class="btf-ciclo-bar"><span style="width:${pct}%"></span></div>
        </div>
        <div class="btf-ciclo-meta">${realizadas} realizadas${programadas ? ` · ${programadas} programadas` : ''}</div>
      </div>`;
    }).join('');
  },

  enlazarAuxiliares() {
    if (this._boundAux) return;
    this._boundAux = true;

    porId('btnNuevoCicloBtf')?.addEventListener('click', () => {
      const fecha = porId('cicloFecha');
      if (fecha && !fecha.value) fecha.value = hoyISO();
      abrirDrawer('drawerCicloBtf');
    });
    porId('btnCerrarCicloBtf')?.addEventListener('click', () => cerrarDrawer('drawerCicloBtf'));
    porId('btnCancelarCicloBtf')?.addEventListener('click', () => cerrarDrawer('drawerCicloBtf'));
    porId('btnGuardarCicloBtf')?.addEventListener('click', () => { void this.guardarCiclo(); });

    porId('btnCerrarAsistenciaBtf')?.addEventListener('click', () => cerrarDrawer('drawerAsistenciaBtf'));
    porId('btnCancelarAsistenciaBtf')?.addEventListener('click', () => cerrarDrawer('drawerAsistenciaBtf'));
    porId('btnGuardarAsistenciaBtf')?.addEventListener('click', () => { void this.guardarAsistencia(); });
    porId('btnCerrarEstadoBtf')?.addEventListener('click', () => cerrarDrawer('drawerEstadoBtf'));
    porId('btnCancelarEstadoBtf')?.addEventListener('click', () => cerrarDrawer('drawerEstadoBtf'));
    porId('btnGuardarEstadoBtf')?.addEventListener('click', () => { void this.guardarEstado(); });
    porId('btnReporteBtf')?.addEventListener('click', () => this.abrirReporte());
    porId('btnCerrarReporteBtf')?.addEventListener('click', () => cerrarDrawer('drawerReporteBtf'));
    porId('btnReporteBtfCerrar')?.addEventListener('click', () => cerrarDrawer('drawerReporteBtf'));
    porId('reporteBtfMes')?.addEventListener('change', () => this.renderReporte());
    porId('reporteBtfSede')?.addEventListener('change', () => this.renderReporte());
    porId('btnExportarReporteBtf')?.addEventListener('click', () => this.exportarReporte());
    porId('buscarAsistenteBtf')?.addEventListener('input', (e) => this.renderBeneficiarios(e.target.value));
    porId('btnAgregarInvitadoBtf')?.addEventListener('click', () => this.agregarInvitado());

    porId('btnElegirApoyosBtf')?.addEventListener('click', () => this.abrirPickerApoyos());
    porId('btnCerrarPickerBtf')?.addEventListener('click', () => cerrarDrawer('drawerPickerBtf'));
    porId('btnPickerBtfCancelar')?.addEventListener('click', () => cerrarDrawer('drawerPickerBtf'));
    porId('buscarPickerBtf')?.addEventListener('input', (e) => this.renderPickerApoyos(e.target.value));
    porId('btnPickerBtfAplicar')?.addEventListener('click', () => this.aplicarPickerApoyos());
    porId('btnPickerBtfLimpiar')?.addEventListener('click', () => this.limpiarPickerApoyos());
    porId('drawerPickerBtf')?.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      cerrarDrawer('drawerPickerBtf');
    });

    porId('listaPickerBtf')?.addEventListener('change', (e) => {
      const check = e.target.closest('input[data-picker-id]');
      if (!check) return;
      const id = String(check.dataset.pickerId);
      if (check.checked) this._pickerTemporal.add(id);
      else this._pickerTemporal.delete(id);
      check.closest('.selector-item')?.classList.toggle('is-selected', check.checked);
      this.renderConteoPickerApoyos();
    });

    porId('chipsApoyosBtf')?.addEventListener('click', (e) => {
      const boton = e.target.closest('button[data-quitar-apoyo]');
      if (!boton) return;
      this._apoyos = this._apoyos.filter((a) => String(a.id) !== String(boton.dataset.quitarApoyo));
      this.renderApoyos();
    });

    porId('listaBeneficiariosBtf')?.addEventListener('change', (e) => {
      const check = e.target.closest('input[data-persona]');
      if (!check || !this._seleccionados) return;
      const key = check.dataset.persona;
      if (!key) return;
      if (check.checked) this._seleccionados.add(key);
      else this._seleccionados.delete(key);
    });

    porId('invitadosBtf')?.addEventListener('click', (e) => {
      const boton = e.target.closest('button[data-quitar-invitado]');
      if (!boton) return;
      const i = Number(boton.dataset.quitarInvitado);
      if (Number.isInteger(i)) this._invitados.splice(i, 1);
      this.renderInvitados();
    });

    porId('tbodyTalleresBtf')?.addEventListener('click', (e) => {
      const editar = e.target.closest('button[data-editar]');
      if (editar) {
        void this.abrirEstado(editar.dataset.editar);
        return;
      }
      const boton = e.target.closest('button[data-asistencia]');
      if (!boton) return;
      void this.abrirAsistencia(boton.dataset.asistencia);
    });
  },

  async guardarCiclo() {
    const nombre = String(porId('cicloNombre')?.value || '').trim();
    const sede = String(porId('cicloSede')?.value || '').trim();
    if (!nombre || !sede) {
      ToastView.show('Faltan datos', 'Indica el nombre y la sede del ciclo.', 'warning');
      return;
    }
    const boton = porId('btnGuardarCicloBtf');
    if (boton) boton.disabled = true;
    const res = await TallerBtfModel.crearCiclo({
      nombre,
      sede,
      fechaInicio: porId('cicloFecha')?.value || hoyISO(),
      observaciones: porId('cicloObs')?.value || '',
      creadoPor: usuarioActivo().nombre,
    });
    if (boton) boton.disabled = false;
    if (!res.ok) {
      ToastView.show('No se pudo crear el ciclo', res.error || 'Revisa la conexión.', 'danger');
      return;
    }
    ToastView.show('Ciclo creado', `${res.ciclo.nombre} · ${res.ciclo.sede}`, 'success');
    ['cicloNombre', 'cicloSede', 'cicloObs'].forEach((id) => { const el = porId(id); if (el) el.value = ''; });
    cerrarDrawer('drawerCicloBtf');
    this.poblarCiclos();
    this.renderCiclos();
  },

  async abrirEstado(tallerId) {
    const taller = TallerBtfModel.getAll().find((t) => String(t._id) === String(tallerId));
    if (!taller || !this.puedeEditar(taller)) return;
    porId('estadoBtfId').value = taller._id;
    const label = porId('estadoBtfLabel');
    if (label) label.textContent = `${taller.sesionTitulo} · ${taller.fecha} · ${taller.sede}`;
    if (porId('estadoBtfSelect')) porId('estadoBtfSelect').value = taller.estado || 'realizada';
    if (porId('estadoBtfMotivo')) porId('estadoBtfMotivo').value = taller.motivoCancelacion || '';
    if (porId('estadoBtfObs')) porId('estadoBtfObs').value = taller.observaciones || '';
    abrirDrawer('drawerEstadoBtf');
  },

  async guardarEstado() {
    const id = porId('estadoBtfId')?.value || '';
    const estado = porId('estadoBtfSelect')?.value || '';
    const motivo = String(porId('estadoBtfMotivo')?.value || '').trim();
    const observaciones = String(porId('estadoBtfObs')?.value || '').trim();
    if (!id) return;
    if (estado === 'cancelada' && !motivo) {
      ToastView.show('Falta el motivo', 'Explica por qué se cancela la sesión.', 'warning');
      return;
    }
    const boton = porId('btnGuardarEstadoBtf');
    if (boton) boton.disabled = true;
    const res = await TallerBtfModel.cambiarEstado(id, estado, motivo, observaciones);
    if (boton) boton.disabled = false;
    if (!res.ok) {
      ToastView.show('No se pudo actualizar', res.error || 'Revisa la conexión.', 'danger');
      return;
    }
    ToastView.show('Sesión actualizada', `Estado: ${estado}.`, 'success');
    cerrarDrawer('drawerEstadoBtf');
    await TallerBtfModel.cargarAsistencias({ forzar: true });
    this.render();
    this.renderCiclos();
  },

  async abrirAsistencia(tallerId) {
    const sesion = TallerBtfModel.getAll().find((t) => String(t._id) === String(tallerId));
    if (!sesion) return;
    this._tallerAsistencia = sesion;
    this._seleccionados = new Set();
    this._invitados = [];
    const label = porId('asistenciaSesionLabel');
    if (label) label.textContent = `${sesion.sesionTitulo} · ${sesion.fecha} · ${sesion.sede}`;

    try {
      if (!BeneficiarioModel.getAll().length) {
        BeneficiarioModel.aplicarDatos(await fetchBeneficiarios());
      }
    } catch (err) {
      console.warn('[TalleresBtfView] No se pudo cargar el padrón para asistencia:', err?.message || err);
    }
    this._beneficiarios = BeneficiarioModel.getAll() || [];

    try {
      const asistentes = await TallerBtfModel.cargarAsistentes(sesion._id);
      asistentes.forEach((a) => {
        if (a.personaId) this._seleccionados.add(a.personaId);
        else this._invitados.push({ nombre: a.nombre, parentesco: a.parentesco || '' });
      });
    } catch (err) {
      console.warn('[TalleresBtfView] No se pudo cargar la asistencia:', err?.message || err);
    }

    const buscar = porId('buscarAsistenteBtf');
    if (buscar) buscar.value = '';
    this.renderBeneficiarios('');
    this.renderInvitados();
    abrirDrawer('drawerAsistenciaBtf');
  },

  renderBeneficiarios(filtro = '') {
    const cont = porId('listaBeneficiariosBtf');
    if (!cont) return;
    const texto = String(filtro || '').trim().toLowerCase();
    const lista = this._beneficiarios.filter((b) => {
      if (!texto) return true;
      const heno = `${b.nombres || ''} ${b.apellidos || ''} ${b.codigo || ''} ${b.dni || ''} ${b.sede || ''}`.toLowerCase();
      return heno.includes(texto);
    }).slice(0, 60);

    if (!lista.length) {
      cont.innerHTML = '<p class="eval-empty" style="margin: 0; padding: 12px;">No hay usuarios que coincidan.</p>';
      return;
    }

    cont.innerHTML = lista.map((b) => {
      const persona = b._personaId || '';
      const marcado = persona && this._seleccionados?.has(persona) ? ' checked' : '';
      const nombre = `${b.nombres || ''} ${b.apellidos || ''}`.trim();
      return `<label class="btf-asistencia-item">
        <input type="checkbox" data-persona="${escapar(persona)}"${marcado} />
        <span>${escapar(nombre)}<small>${escapar(b.codigo || '')} · ${escapar(b.sede || '')}</small></span>
      </label>`;
    }).join('');
  },

  renderInvitados() {
    const cont = porId('invitadosBtf');
    if (!cont) return;
    if (!this._invitados.length) {
      cont.innerHTML = '<span style="font-size: 11.5px; color: var(--text-dim);">Sin invitados agregados.</span>';
      return;
    }
    cont.innerHTML = this._invitados.map((inv, i) => `<span class="btf-invitado-chip">
      ${escapar(inv.nombre)}${inv.parentesco ? ` · ${escapar(inv.parentesco)}` : ''}
      <button type="button" data-quitar-invitado="${i}" aria-label="Quitar ${escapar(inv.nombre)}">×</button>
    </span>`).join('');
  },

  agregarInvitado() {
    const nombre = String(porId('invitadoNombreBtf')?.value || '').trim();
    if (!nombre) {
      ToastView.show('Falta el nombre', 'Escribe el nombre del invitado.', 'warning');
      return;
    }
    this._invitados.push({ nombre, parentesco: String(porId('invitadoParentescoBtf')?.value || '').trim() });
    porId('invitadoNombreBtf').value = '';
    porId('invitadoParentescoBtf').value = '';
    this.renderInvitados();
  },

  async guardarAsistencia() {
    if (!this._tallerAsistencia) return;
    const lista = [];
    (this._beneficiarios || []).forEach((b) => {
      const persona = b._personaId || '';
      if (persona && this._seleccionados?.has(persona)) {
        lista.push({
          personaId: persona,
          nombre: `${b.nombres || ''} ${b.apellidos || ''}`.trim(),
          tipo: 'cuidador',
          parentesco: '',
        });
      }
    });
    this._invitados.forEach((inv) => lista.push({
      personaId: '',
      nombre: inv.nombre,
      tipo: 'invitado',
      parentesco: inv.parentesco,
    }));

    const boton = porId('btnGuardarAsistenciaBtf');
    if (boton) boton.disabled = true;
    const res = await TallerBtfModel.guardarAsistentes(this._tallerAsistencia._id, lista);
    if (boton) boton.disabled = false;
    if (!res.ok) {
      ToastView.show('No se pudo guardar la asistencia', res.error || 'Revisa la conexión.', 'danger');
      return;
    }
    ToastView.show('Asistencia guardada', `${res.asistentes.length} asistentes en la sesión.`, 'success');
    cerrarDrawer('drawerAsistenciaBtf');
    await TallerBtfModel.cargarAsistencias({ forzar: true });
    this.render();
    this.renderCiclos();
  },

  poblarResponsables() {
    opcionesEquipo(porId('btfResponsable'), { incluirYo: true });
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
    this.renderApoyos();
  },

  renderApoyos() {
    const n = this._apoyos.length;
    const texto = porId('textoApoyosBtf');
    const chips = porId('chipsApoyosBtf');
    if (texto) texto.textContent = n === 0 ? 'Sin apoyos' : n === 1 ? '1 apoyo' : `${n} apoyos`;
    if (!chips) return;
    chips.hidden = n === 0;
    chips.innerHTML = n === 0 ? '' : this._apoyos.map((a) => `<span class="chip-seleccion">
      ${escapar(a.nombre)}
      <button type="button" data-quitar-apoyo="${escapar(a.id)}" aria-label="Quitar ${escapar(a.nombre)}">×</button>
    </span>`).join('');
  },

  abrirPickerApoyos() {
    this._pickerTemporal = new Set(this._apoyos.map((a) => String(a.id)));
    const buscar = porId('buscarPickerBtf');
    if (buscar) buscar.value = '';
    if (porId('btnPickerBtfLimpiar')) porId('btnPickerBtfLimpiar').hidden = this._apoyos.length === 0;
    this.renderPickerApoyos('');
    abrirDrawer('drawerPickerBtf');
    setTimeout(() => buscar?.focus({ preventScroll: true }), 80);
  },

  renderPickerApoyos(texto = '') {
    const cont = porId('listaPickerBtf');
    if (!cont) return;
    const q = normalizar(texto);
    const lista = (this._equipoDisponible || []).filter((o) => {
      if (!q) return true;
      return normalizar(`${o.nombre} ${o.meta || ''}`).includes(q);
    });

    cont.innerHTML = lista.map((o) => {
      const activo = this._pickerTemporal.has(String(o.id));
      return `<label class="selector-item${activo ? ' is-selected' : ''}">
        <input type="checkbox" data-picker-id="${escapar(o.id)}"${activo ? ' checked' : ''} />
        <span class="selector-item-main">
          <strong>${escapar(o.nombre)}</strong>
          ${o.meta ? `<span>${escapar(o.meta)}</span>` : ''}
        </span>
      </label>`;
    }).join('');

    const vacio = porId('vacioPickerBtf');
    if (vacio) vacio.hidden = lista.length > 0;
    this.renderConteoPickerApoyos();
  },

  renderConteoPickerApoyos() {
    const n = this._pickerTemporal?.size || 0;
    const conteo = porId('conteoPickerBtf');
    if (conteo) conteo.textContent = n === 0 ? 'Sin apoyos' : `${n} ${n === 1 ? 'apoyo' : 'apoyos'}`;
  },

  aplicarPickerApoyos() {
    this._apoyos = (this._equipoDisponible || []).filter((o) => this._pickerTemporal.has(String(o.id)));
    this.renderApoyos();
    cerrarDrawer('drawerPickerBtf');
  },

  limpiarPickerApoyos() {
    this._pickerTemporal.clear();
    this.renderPickerApoyos(porId('buscarPickerBtf')?.value || '');
  },

  poblarAliados() {
    const datalist = porId('datalistAliadosBtf');
    if (!datalist) return;
    const permitidas = this.sedesPermitidas();
    const aliados = obtenerAliadosBtf()
      .filter((a) => !permitidas || permitidas.has(String(a.sedeInstitucion || a.distrito || '')));
    const vistos = new Set();
    const opciones = [];

    aliados.forEach(a => {
      const nombre = `${a.nombres || ''} ${a.apellidos || ''}`.trim();
      const sede = a.sedeInstitucion || a.distrito || '';
      const etiqueta = sede ? `${sede} — ${nombre}` : nombre;
      if (etiqueta && !vistos.has(etiqueta.toLowerCase())) {
        vistos.add(etiqueta.toLowerCase());
        opciones.push(`<option value="${escapar(etiqueta)}">${escapar(a.tipoColaborador || 'Aliado BTF')} · ${escapar(a.distrito || '')}</option>`);
      }
    });

    datalist.innerHTML = opciones.join('');
  },

  enlazarFormulario() {
    const form = porId('formTallerBtf');
    if (!form || form.dataset.bound === 'true') return;
    form.dataset.bound = 'true';

    const inputFecha = porId('btfFecha');
    if (inputFecha && !inputFecha.value) inputFecha.value = hoyISO();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('btfSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'Indica la sede territorial donde se realizó el taller BTF.', 'warning');
        porId('btfSede')?.focus();
        return;
      }
      if (!this.puedeUsarSede(sede)) {
        ToastView.show('Sede no asignada', 'Tu cuenta solo puede registrar sesiones en sus sedes asignadas.', 'warning');
        return;
      }

      const sesionRadio = form.querySelector('input[name="btfSesion"]:checked');
      if (!sesionRadio) {
        ToastView.show('Selecciona la sesión', 'Elige la sesión del ciclo Buen Trato en Familia (1 a 4).', 'warning');
        return;
      }

      const fecha = porId('btfFecha')?.value || hoyISO();
      const aliado = porId('btfAliado')?.value || 'Local Comunal PDI';
      const padres = Math.max(0, parseInt(porId('btfPadres')?.value, 10) || 0);
      const familias = Math.max(0, parseInt(porId('btfFamilias')?.value, 10) || 0);
      const respSelect = porId('btfResponsable');
      const responsable = respSelect?.selectedOptions?.[0]?.textContent?.replace(/\s*\(yo\)\s*$/i, '').trim()
        || usuarioActivo().nombre;
      const responsableId = respSelect?.value || '';
      const apoyos = this._apoyos.map((a) => a.nombre).filter(Boolean);
      const observaciones = porId('btfObservaciones')?.value || '';
      const distrito = distritoDeSede(sede) || 'Comas';
      const estado = porId('btfEstado')?.value || 'realizada';
      const cicloId = porId('btfCiclo')?.value || '';
      const casoId = porId('btfCaso')?.value || '';

      const boton = form.querySelector('button[type="submit"]');
      if (boton?.disabled) return;
      if (boton) boton.disabled = true;

      const res = await TallerBtfModel.guardarTaller({
        fecha,
        sede,
        distrito,
        aliado,
        sesionNumero: Number(sesionRadio.value),
        participantesPadres: padres,
        familiasPadron: familias,
        responsable,
        responsableId,
        apoyos,
        observaciones,
        estado,
        cicloId,
        casoId,
      });

      if (boton) boton.disabled = false;
      if (!res.ok) {
        ToastView.show('No se pudo registrar el taller', res.error || 'Revisa la conexión e inténtalo de nuevo.', 'danger');
        return;
      }

      const registro = res.registro;
      ToastView.show(
        'Taller BTF registrado',
        `Sesión ${registro.sesionNumero} en ${sede} con ${padres} padres/cuidadores.`,
        'success'
      );

      form.reset();
      if (inputFecha) inputFecha.value = hoyISO();
      this._apoyos = [];
      this.poblarResponsables();
      if (porId('btfPadres')) porId('btfPadres').value = '0';
      if (porId('btfFamilias')) porId('btfFamilias').value = '0';
      const firstRadio = form.querySelector('input[name="btfSesion"][value="1"]');
      if (firstRadio) firstRadio.checked = true;

      this.render();
    });
  },

  render() {
    this.poblarAliados();
    const permitidas = this.sedesPermitidas();
    const lista = TallerBtfModel.getAll()
      .filter((t) => !permitidas || permitidas.has(String(t.sede || '')));
    const resumen = resumenTalleresBtf(lista);
    const aliadosCount = obtenerAliadosBtf()
      .filter((a) => !permitidas || permitidas.has(String(a.sedeInstitucion || a.distrito || ''))).length;

    const setTxt = (id, val) => {
      const el = porId(id);
      if (el) el.textContent = String(val);
    };

    setTxt('statBtfSesiones', resumen.totalRealizadas);
    setTxt('statBtfPadres', resumen.totalPadres);
    setTxt('statBtfFamilias', resumen.totalFamilias);
    setTxt('statBtfAliados', aliadosCount);
    setTxt('statBtfCobertura', this.coberturaBtf());

    const tbody = porId('tbodyTalleresBtf');
    if (!tbody) return;
    const ciclos = TallerBtfModel.getCiclos();

    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="6" style="text-align: center; padding: 24px; color: var(--text-dim);">
            Aún no hay sesiones de Buen Trato en Familia (BTF) registradas. Utiliza el formulario superior para registrar la primera escuela para padres.
          </td>
        </tr>
      `);
      return;
    }

    pintarFilas(tbody, lista.map(item => {
      const ciclo = ciclos.find((c) => String(c._id) === String(item.cicloId));
      return `
      <tr class="padron-tr">
        <td style="font-weight: 600; color: var(--text-main); white-space: nowrap;">${escapar(item.fecha)}</td>
        <td>
          <span class="padron-tag padron-tag-sede">${escapar(item.sede)}</span>
          <div style="font-size: 11px; color: var(--text-dim); margin-top: 2px;">${escapar(item.distrito)}</div>
        </td>
        <td>
          <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
            <span class="badge" style="background: var(--chart-blue-bg); color: var(--chart-blue-ink); border: 1px solid var(--chart-blue-border); font-size: 11px; padding: 2px 7px; border-radius: 4px; font-weight: 600;">
              Sesión ${escapar(String(item.sesionNumero))}: ${escapar(item.sesionTitulo)}
            </span>
            ${item.estado === 'programada' ? '<span class="badge" style="background: var(--gt-yellow-bg, #fdf3d8); color: var(--text-main); border: 1px solid var(--gt-yellow, #d9a400); font-size: 11px; padding: 2px 7px; border-radius: 4px; font-weight: 600;">Programada</span>' : ''}
            ${item.estado === 'cancelada' ? '<span class="badge" style="background: var(--gt-red-bg, #fbe4e4); color: var(--gt-red, #b42318); border: 1px solid var(--gt-red, #b42318); font-size: 11px; padding: 2px 7px; border-radius: 4px; font-weight: 600;">Cancelada</span>' : ''}
          </div>
          ${item.observaciones ? `<div style="font-size: 11.5px; color: var(--text-muted); margin-top: 4px; font-style: italic;">${escapar(item.observaciones)}</div>` : ''}
          ${ciclo ? `<div style="font-size: 11px; color: var(--text-dim); margin-top: 4px;">Ciclo: ${escapar(ciclo.nombre)}</div>` : ''}
        </td>
        <td style="font-size: 12px; color: var(--text-main);">${escapar(item.aliado)}</td>
        <td style="text-align: center;">
          ${item.estado === 'cancelada'
            ? '<span style="font-size: 12px; color: var(--text-dim);">—</span>'
            : `<span style="font-weight: 700; color: var(--chart-blue-ink);">${item.participantesPadres}</span>
               <span style="font-size: 11px; color: var(--text-dim); display: block;">(${item.familiasPadron} fam. PDI)</span>`}
          <button type="button" class="btn-text-subtle" style="font-size: 11px; margin-top: 4px;" data-asistencia="${escapar(item._id)}">Ver lista</button>
        </td>
        <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.responsable)}</td>
        <td style="text-align: center;">
          ${this.puedeEditar(item)
            ? `<button type="button" class="btn-text-subtle" style="font-size: 11px;" data-editar="${escapar(item._id)}">Editar</button>`
            : '<span style="font-size: 11px; color: var(--text-dim);">—</span>'}
        </td>
      </tr>
    `;
    }).join(''));
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.TalleresBtfView = TalleresBtfView;
}
