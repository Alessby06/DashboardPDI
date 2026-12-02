// ===========================================================================
//  Vista: Talleres BTF — Buen Trato en Familia (Escuelas para Padres)
// ===========================================================================
//  Subvista de /social para registrar sesiones vivenciales de crianza
//  positiva y prevención de violencia articuladas con aliados territoriales.
// ===========================================================================
import { TallerBtfModel } from '../models/TallerBtfModel.js';
import { ColaboradorModel } from '../models/ColaboradorModel.js';
import { CasoSocialModel } from '../models/CasoSocialModel.js';
import { ToastView } from './ToastView.js';
import { escapar } from '../utils/HtmlHelper.js';
import { pintarFilas } from '../utils/FlipTabla.js';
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

export const TalleresBtfView = {
  _bound: false,

  async init() {
    try {
      await TallerBtfModel.cargar();
      await TallerBtfModel.cargarCiclos();
      const migracion = await TallerBtfModel.migrarLocales();
      if (migracion.errores > 0) {
        ToastView.show(
          'Migración parcial de BTF',
          `Se subieron ${migracion.migrados} talleres; ${migracion.errores} quedaron pendientes y se conservan en este equipo.`,
          'warning'
        );
      }
    } catch (err) {
      console.warn('[TalleresBtfView] No se pudieron cargar los talleres:', err?.message || err);
    }
    this.enlazarFormulario();
    this.poblarAliados();
    this.poblarCiclos();
    this.poblarCasos();
    this.render();
  },

  /** Ciclos disponibles para agrupar las sesiones. */
  poblarCiclos() {
    const select = porId('btfCiclo');
    if (!select) return;
    const actual = select.value;
    const ciclos = TallerBtfModel.getCiclos();
    select.innerHTML = '<option value="">Sin ciclo</option>'
      + ciclos.map((c) => `<option value="${escapar(c._id)}">${escapar(c.nombre)} · ${escapar(c.sede)}</option>`).join('');
    if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
  },

  /** Casos ASP abiertos que pueden recibir la sesión como atención. */
  poblarCasos() {
    const select = porId('btfCaso');
    if (!select) return;
    const actual = select.value;
    const casos = (CasoSocialModel.getAll?.() || []).filter((c) => c.etapa !== 'cerrado');
    select.innerHTML = '<option value="">Sin caso</option>'
      + casos.map((c) => `<option value="${escapar(c._casoId)}">${escapar(c.usuario || 'Sin nombre')} · ${escapar(c.codigo || '')}</option>`).join('');
    if (actual && [...select.options].some((o) => o.value === actual)) select.value = actual;
  },

  poblarAliados() {
    const datalist = porId('datalistAliadosBtf');
    if (!datalist) return;
    const aliados = obtenerAliadosBtf();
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

    const inputResp = porId('btfResponsable');
    if (inputResp && !inputResp.value) inputResp.value = usuarioActivo().nombre;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const sede = porId('btfSede')?.value;
      if (!sede) {
        ToastView.show('Selecciona una sede', 'Indica la sede territorial donde se realizó el taller BTF.', 'warning');
        porId('btfSede')?.focus();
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
      const responsable = porId('btfResponsable')?.value || usuarioActivo().nombre;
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
      if (inputResp) inputResp.value = usuarioActivo().nombre;
      if (porId('btfPadres')) porId('btfPadres').value = '0';
      if (porId('btfFamilias')) porId('btfFamilias').value = '0';
      const firstRadio = form.querySelector('input[name="btfSesion"][value="1"]');
      if (firstRadio) firstRadio.checked = true;

      this.render();
    });
  },

  render() {
    this.poblarAliados();
    const lista = TallerBtfModel.getAll();
    const resumen = TallerBtfModel.resumenPorDistrito();
    const aliadosCount = obtenerAliadosBtf().length;

    const setTxt = (id, val) => {
      const el = porId(id);
      if (el) el.textContent = String(val);
    };

    setTxt('statBtfSesiones', resumen.totalRealizadas);
    setTxt('statBtfPadres', resumen.totalPadres);
    setTxt('statBtfFamilias', resumen.totalFamilias);
    setTxt('statBtfAliados', aliadosCount);

    const tbody = porId('tbodyTalleresBtf');
    if (!tbody) return;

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

    pintarFilas(tbody, lista.map(item => `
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
        </td>
        <td style="font-size: 12px; color: var(--text-main);">${escapar(item.aliado)}</td>
        <td style="text-align: center;">
          <span style="font-weight: 700; color: var(--chart-blue-ink);">${item.participantesPadres}</span>
          <span style="font-size: 11px; color: var(--text-dim); display: block;">(${item.familiasPadron} fam. PDI)</span>
        </td>
        <td style="font-size: 12px; color: var(--text-muted);">${escapar(item.responsable)}</td>
      </tr>
    `).join(''));
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.TalleresBtfView = TalleresBtfView;
}
