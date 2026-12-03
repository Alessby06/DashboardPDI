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
import { resumenEncuentrosJac } from '../utils/actividades.js';
import { ToastView } from './ToastView.js';
import { escapar } from '../utils/HtmlHelper.js';
import { pintarFilas } from '../utils/FlipTabla.js';
import { distritoDeSede } from '../core/catalogos.js';

function porId(id) {
  return document.getElementById(id);
}

function abrirDrawer(id) {
  const modal = porId(id);
  if (!modal) return;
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

export const EncuentrosJacView = {
  _boundAux: false,
  _beneficiarios: [],
  _seleccionados: null,
  _invitados: [],
  _encuentroAsistencia: null,

  async init(sedeInicial = '') {
    try {
      await EncuentroJacModel.cargar();
      const migracion = await EncuentroJacModel.migrarLocales();
      if (migracion.errores > 0) {
        ToastView.show(
          'Migración parcial de JAC',
          `Se subieron ${migracion.migrados} encuentros; ${migracion.errores} quedaron pendientes y se conservan en este equipo.`,
          'warning'
        );
      }
    } catch (err) {
      console.warn('[EncuentrosJacView] No se pudieron cargar los encuentros:', err?.message || err);
    }
    this.enlazarFormulario();
    this.enlazarAuxiliares();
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
    porId('buscarAsistenteJac')?.addEventListener('input', (e) => this.renderBeneficiarios(e.target.value));
    porId('btnAgregarInvitadoJac')?.addEventListener('click', () => this.agregarInvitado());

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
    this.render();
  },

  poblarResponsables() {
    opcionesEquipo(porId('jacFacilitadora'), { incluirYo: true });
    opcionesEquipo(porId('jacApoyos'));
  },

  poblarAliados() {
    const select = porId('jacIglesia');
    if (!select) return;
    const actual = select.value;
    const permitidas = this.sedesPermitidas();
    const aliados = obtenerAliadosJac()
      .filter((a) => !permitidas || permitidas.has(String(a.sedeInstitucion || '')));
    const vistos = new Set();
    const opciones = ['<option value="">Seleccionar iglesia...</option>'];

    aliados.forEach(a => {
      const valor = a._qid || '';
      const nombre = `${a.nombres || ''} ${a.apellidos || ''}`.trim();
      const etiqueta = [nombre, a.denominacion, a.sedeInstitucion].filter(Boolean).join(' · ');
      if (valor && etiqueta && !vistos.has(etiqueta.toLowerCase())) {
        vistos.add(etiqueta.toLowerCase());
        opciones.push(`<option value="${escapar(valor)}" data-nombre="${escapar(nombre)}" data-denominacion="${escapar(a.denominacion || '')}">${escapar(etiqueta)}</option>`);
      }
    });

    select.innerHTML = opciones.join('');
    if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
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
      const iglesiaSelect = porId('jacIglesia');
      const iglesiaId = iglesiaSelect?.value || '';
      const opcionIglesia = iglesiaSelect?.selectedOptions?.[0];
      const iglesiaAliada = opcionIglesia?.dataset?.denominacion
        || opcionIglesia?.dataset?.nombre
        || 'Iglesia Aliada Territorial';
      const ninos = Math.max(0, parseInt(porId('jacNinos')?.value, 10) || 0);
      const preadolescentes = Math.max(0, parseInt(porId('jacPreadolescentes')?.value, 10) || 0);
      const lideres = Math.max(0, parseInt(porId('jacLideres')?.value, 10) || 0);
      const facSelect = porId('jacFacilitadora');
      const facilitadora = facSelect?.selectedOptions?.[0]?.textContent?.replace(/\s*\(yo\)\s*$/i, '').trim()
        || usuarioActivo().nombre;
      const responsableId = facSelect?.value || '';
      const apoyos = [...(porId('jacApoyos')?.selectedOptions || [])]
        .map((o) => o.textContent.trim())
        .filter(Boolean);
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
      this.poblarResponsables();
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

    const tbody = porId('tbodyEncuentrosJac');
    if (!tbody) return;

    if (!lista.length) {
      pintarFilas(tbody, `
        <tr>
          <td colspan="6" style="text-align: center; padding: 24px; color: var(--text-dim);">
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
              <span class="badge" style="background: var(--chart-blue-bg); color: var(--chart-blue-ink); border: 1px solid var(--chart-blue-border); font-size: 11px; padding: 2px 7px; border-radius: 4px; font-weight: 600;">
                ${escapar(item.tipoTitulo)}
              </span>
              ${item.estado === 'programada' ? '<span class="badge" style="background: var(--gt-yellow-bg, #fdf3d8); color: var(--text-main); border: 1px solid var(--gt-yellow, #d9a400); font-size: 11px; padding: 2px 7px; border-radius: 4px; font-weight: 600;">Programada</span>' : ''}
              ${item.estado === 'cancelada' ? '<span class="badge" style="background: var(--gt-red-bg, #fbe4e4); color: var(--gt-red, #b42318); border: 1px solid var(--gt-red, #b42318); font-size: 11px; padding: 2px 7px; border-radius: 4px; font-weight: 600;">Cancelada</span>' : ''}
              ${item.consentimiento ? '<span class="badge" style="background: var(--gt-green-bg, #e7f6ec); color: var(--text-brand); border: 1px solid var(--gt-green, #2e7d32); font-size: 11px; padding: 2px 7px; border-radius: 4px; font-weight: 600;">Consentimiento</span>' : ''}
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
