// ===========================================================================
//  Vista: Encuentros JAC — Juntos Aprendemos en Cristo
// ===========================================================================
//  Subvista de /social para registrar círculos formativos y discipulado
//  infantil en articulación con pastores y líderes de iglesias aliadas.
// ===========================================================================
import { EncuentroJacModel } from '../models/EncuentroJacModel.js';
import { ColaboradorModel } from '../models/ColaboradorModel.js';
import { BeneficiarioModel } from '../models/BeneficiarioModel.js';
import { fetchBeneficiarios } from '../core/db.js';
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
    if (sedeInicial) {
      const selSede = porId('jacSede');
      if (selSede) {
        const existe = Array.from(selSede.options).some(o => o.value === sedeInicial);
        if (existe) selSede.value = sedeInicial;
      }
    }
    this.render();
  },

  enlazarAuxiliares() {
    if (this._boundAux) return;
    this._boundAux = true;

    porId('btnCerrarAsistenciaJac')?.addEventListener('click', () => cerrarDrawer('drawerAsistenciaJac'));
    porId('btnCancelarAsistenciaJac')?.addEventListener('click', () => cerrarDrawer('drawerAsistenciaJac'));
    porId('btnGuardarAsistenciaJac')?.addEventListener('click', () => { void this.guardarAsistencia(); });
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

  poblarAliados() {
    const select = porId('jacIglesia');
    if (!select) return;
    const actual = select.value;
    const aliados = obtenerAliadosJac();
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

    const inputFac = porId('jacFacilitadora');
    if (inputFac && !inputFac.value) inputFac.value = usuarioActivo().nombre;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('jacSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'Indica la sede territorial donde se realizó el encuentro JAC.', 'warning');
        porId('jacSede')?.focus();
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
      const facilitadora = porId('jacFacilitadora')?.value || usuarioActivo().nombre;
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
      if (inputFac) inputFac.value = usuarioActivo().nombre;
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
    const lista = EncuentroJacModel.getAll();
    const resumen = EncuentroJacModel.resumenPorDistrito();
    const aliadosCount = obtenerAliadosJac().length;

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
            <span style="font-weight: 700; color: var(--chart-blue-ink);">${totalNna} NNA</span>
            <span style="font-size: 11px; color: var(--text-dim); display: block;">${item.participantesNinos} niños · ${item.participantesPreadolescentes} pread.</span>
            <button type="button" class="btn-text-subtle" style="font-size: 11px; margin-top: 4px;" data-asistencia-jac="${escapar(item._id)}">Ver lista</button>
          </td>
          <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.facilitadora)}</td>
        </tr>
      `;
    }).join(''));
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.EncuentrosJacView = EncuentrosJacView;
}
