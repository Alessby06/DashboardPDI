// ===========================================================================
//  VISTA: NUEVA DERIVACIÓN Y ATENCIÓN DEL CASO (ASP)
// ===========================================================================
//  La ficha de derivación se crea desde Social, con un usuario real de la
//  base. La atención posterior vive en evento_caso y no se mezcla con la
//  evaluación socioeconómica. Toda escritura pasa por db.js y se audita.
// ===========================================================================
import { crearDerivacion, crearEventoCaso, registrarCanasta, registrarOrientacion } from '../core/db.js';
import { BeneficiarioModel } from '../models/BeneficiarioModel.js';
import { ToastView } from './ToastView.js';
import { escapar } from '../utils/HtmlHelper.js';
import { validarTipo } from '../ui/tiposCampo.js';
import { moverFocoFueraDeModal } from '../utils/focoModal.js';
import { filtrarBeneficiariosDerivacion, opcionesDerivacion } from '../utils/filtrosDerivacion.js';
import { normalizarTexto } from '../utils/texto.js';
import { iconHtml } from '../../data/iconos.js';
import { hoyLocal } from '../utils/fechaLocal.js';

const ROLES = {
  coord: 'Coordinación',
  facilitadora: 'Facilitadora',
  promotora: 'Promotora',
  social: 'Trabajo Social',
  admin: 'Administración TI',
};

const ETIQUETAS = ['Violencia', 'Abandono', 'Nutricional'];

function porId(id) {
  return document.getElementById(id);
}

/** Iniciales para el avatar de las listas de personas. */
function iniciales(nombre) {
  const partes = String(nombre || '').trim().split(/\s+/).filter(Boolean);
  const letras = partes.slice(0, 2).map((parte) => parte[0] || '').join('');
  return (letras || '?').toUpperCase();
}

function hoyISO() {
  return hoyLocal();
}

function nombreActivo() {
  try {
    return localStorage.getItem('pdi_usuario_nombre') || 'Equipo PDI';
  } catch {
    return 'Equipo PDI';
  }
}

function cargoActivo() {
  try {
    const rol = localStorage.getItem('pdi_active_role') || 'social';
    return ROLES[rol] || 'Equipo PDI';
  } catch {
    return 'Equipo PDI';
  }
}

function nombreCompleto(b) {
  return `${b?.nombres || ''} ${b?.apellidos || ''}`.trim() || b?.usuario || 'Sin nombre';
}

export const DerivacionView = {
  _seleccionado: null,
  _casoActivo: null,
  _referentes: [],
  _casoAtencion: null,
  _globalBound: false,

  init() {
    const boton = porId('btnNuevaDerivacion');
    if (!boton) return;

    if (boton.dataset.derivBound !== '1') {
      boton.dataset.derivBound = '1';
      boton.addEventListener('click', () => this.abrir());
      porId('btnCerrarNuevaDerivacion')?.addEventListener('click', () => this.cerrar());
      porId('btnCancelarNuevaDerivacion')?.addEventListener('click', () => this.cerrar());
      porId('formNuevaDerivacion')?.addEventListener('submit', (e) => {
        e.preventDefault();
        this.guardar();
      });

      const modal = porId('modalNuevaDerivacion');
      modal?.addEventListener('click', (e) => {
        if (e.target === modal) this.cerrar();
      });

      const buscar = porId('derivBuscarUsuario');
      buscar?.addEventListener('input', () => this._buscar(buscar.value));
      buscar?.addEventListener('focus', () => this._buscar(buscar.value));

      ['derivFiltroSede', 'derivFiltroPrograma', 'derivFiltroSexo', 'derivOrden']
        .forEach((id) => porId(id)?.addEventListener('change', () => this._buscar()));
      ['derivFiltroEdadMin', 'derivFiltroEdadMax']
        .forEach((id) => porId(id)?.addEventListener('input', () => this._buscar()));
      porId('derivVerMas')?.addEventListener('click', () => this._verMasDerivacion());
      porId('derivLimpiarFiltros')?.addEventListener('click', () => this._limpiarFiltrosDerivacion());

      porId('derivAbrirFiltros')?.addEventListener('click', () => this._abrirFiltros());
      porId('derivCerrarFiltros')?.addEventListener('click', () => this._cerrarFiltros());
      porId('derivFiltrosAplicar')?.addEventListener('click', () => this._cerrarFiltros());
      porId('derivFiltrosSheet')?.addEventListener('click', (e) => {
        if (e.target === porId('derivFiltrosSheet')) this._cerrarFiltros();
      });

      porId('derivReferenteTrigger')?.addEventListener('click', () => this._abrirReferentes());
      porId('derivCerrarReferente')?.addEventListener('click', () => this._cerrarReferentes());
      porId('derivReferenteSheet')?.addEventListener('click', (e) => {
        if (e.target === porId('derivReferenteSheet')) this._cerrarReferentes();
      });
      porId('derivReferenteBuscar')?.addEventListener('input', (e) => this._renderReferentes(e.target.value));
      porId('derivReferentesLista')?.addEventListener('click', (e) => {
        const opcion = e.target.closest?.('[data-referente-index]');
        if (opcion) this._elegirReferente(opcion.getAttribute('data-referente-index'));
      });

      porId('derivResultadosUsuarios')?.addEventListener('click', (e) => {
        const opcion = e.target.closest?.('[data-beneficiario-id]');
        if (opcion) this._seleccionar(opcion.getAttribute('data-beneficiario-id'));
      });

      porId('derivUsuarioSeleccionado')?.addEventListener('click', (e) => {
        if (e.target.closest?.('#derivCambiarUsuario')) {
          this._limpiarSeleccion();
          return;
        }
        if (e.target.closest?.('#derivAbrirCaso')) this._abrirCasoExistente();
        if (e.target.closest?.('#derivAbrirCasoAnterior')) this._abrirCasoAnterior();
      });

      porId('derivSoporteTiene')?.addEventListener('change', () => this._toggleSoporte());
      porId('derivReferenteSelect')?.addEventListener('change', () => this._cargarReferente());

      porId('btnCerrarAtencionCaso')?.addEventListener('click', () => this.cerrarAtencion());
      porId('btnCancelarAtencionCaso')?.addEventListener('click', () => this.cerrarAtencion());
      porId('formAtencionCaso')?.addEventListener('submit', (e) => {
        e.preventDefault();
        this.guardarAtencion();
      });
      const modalAtencion = porId('modalAtencionCaso');
      modalAtencion?.addEventListener('click', (e) => {
        if (e.target === modalAtencion) this.cerrarAtencion();
      });
    }

    if (!this._globalBound) {
      this._globalBound = true;
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (porId('derivReferenteSheet')?.classList.contains('open')) {
          this._cerrarReferentes();
          return;
        }
        if (porId('derivFiltrosSheet')?.classList.contains('open')) {
          this._cerrarFiltros();
          return;
        }
        if (porId('modalAtencionCaso')?.classList.contains('open')) {
          this.cerrarAtencion();
          return;
        }
        if (porId('modalNuevaDerivacion')?.classList.contains('open')) this.cerrar();
      });
    }

    this._poblarReferentes();
  },

  abrir() {
    this._seleccionado = null;
    this._casoActivo = null;
    this._casoAnterior = null;
    this._referentes = [];
    this._cerrarHojasDerivacion();

    const modal = porId('modalNuevaDerivacion');
    if (!modal) return;

    const form = porId('formNuevaDerivacion');
    form?.reset();
    porId('derivFecha').value = hoyISO();
    porId('derivAmbito').value = 'Familiar';
    porId('derivUrgencia').value = 'Media';
    porId('derivNaturalezaVisita').value = 'Domiciliaria';
    porId('derivUsuarioId').value = '';
    porId('derivPasoDatos').hidden = true;
    porId('derivUsuarioSeleccionado').hidden = true;
    porId('derivUsuarioSeleccionado').innerHTML = '';
    porId('derivBuscarUsuario').value = '';
    this._derivFiltrados = [];
    this._derivLimite = 20;
    this._poblarFiltrosDerivacion();
    this._buscar('');
    this._feedback('');
    this._toggleSoporte();
    this._poblarReferentes();
    this._cargarDatosActivos();
    this._actualizarBoton();

    modal.classList.add('open');
    modal.removeAttribute('inert');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('pdi-derivacion-open');
    setTimeout(() => porId('derivBuscarUsuario')?.focus(), 60);
  },

  cerrar() {
    const modal = porId('modalNuevaDerivacion');
    if (!modal) return;
    const disparador = porId('btnNuevaDerivacion');
    if (disparador && typeof disparador.focus === 'function') {
      try { disparador.focus({ preventScroll: true }); } catch {}
    }
    if (modal.contains(document.activeElement)) {
      try { document.activeElement.blur(); } catch {}
    }
    this._cerrarHojasDerivacion();
    modal.classList.remove('open');
    modal.setAttribute('inert', '');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('pdi-derivacion-open');
    this._seleccionado = null;
    this._casoActivo = null;
    this._casoAnterior = null;
  },

  _feedback(texto, tipo = '') {
    const el = porId('derivFeedback');
    if (!el) return;
    el.textContent = texto || '';
    el.className = 'deriv-feedback' + (tipo ? ' is-' + tipo : '');
  },

  _cargarDatosActivos() {
    const nombre = porId('derivReferenteNombre');
    const cargo = porId('derivReferenteCargo');
    if (nombre && !nombre.value) nombre.value = nombreActivo();
    if (cargo && !cargo.value) cargo.value = cargoActivo();
  },

  _poblarReferentes() {
    const select = porId('derivReferenteSelect');
    const lista = (window.PDI?.VoluntarioModel?.getAll?.() || []).slice().sort((a, b) =>
      nombreCompleto(a).localeCompare(nombreCompleto(b), 'es'));

    this._referentes = lista.map(v => ({
      nombre: nombreCompleto(v),
      cargo: v.rol || v.servicio || 'Voluntariado',
      telefono: v.celular || '',
    }));

    if (select) {
      const opciones = ['<option value="">Escribir manualmente</option>'];
      this._referentes.forEach((r, i) => {
        opciones.push(`<option value="${i}">${escapar(r.nombre)} · ${escapar(r.cargo)}</option>`);
      });
      select.innerHTML = opciones.join('');
      select.value = '';
    }
    this._actualizarReferenteLabel('');
    this._renderReferentes('');
  },

  _cargarReferente() {
    const select = porId('derivReferenteSelect');
    if (!select) return;
    const indice = Number(select.value);
    if (!Number.isInteger(indice) || !this._referentes[indice]) return;
    const r = this._referentes[indice];
    porId('derivReferenteNombre').value = r.nombre;
    porId('derivReferenteCargo').value = r.cargo;
    porId('derivReferenteTel').value = r.telefono;
    this._actualizarReferenteLabel(r.nombre);
  },

  _actualizarReferenteLabel(nombre) {
    const label = porId('derivReferenteLabel');
    if (!label) return;
    label.textContent = String(nombre || '').trim() || 'Elegir desde voluntariado';
  },

  _renderReferentes(texto) {
    const contenedor = porId('derivReferentesLista');
    if (!contenedor) return;
    const q = normalizarTexto(texto);
    const lista = this._referentes
      .map((r, i) => ({ ...r, i }))
      .filter((r) => !q || normalizarTexto(`${r.nombre} ${r.cargo} ${r.telefono}`).includes(q));

    const manual = `
      <button type="button" class="deriv-picker-option deriv-picker-option--manual" data-referente-index="">
        <span class="deriv-picker-avatar deriv-picker-avatar--icon" aria-hidden="true">${iconHtml("accion.editar", { size: 14 })}</span>
        <span class="deriv-picker-main">
          <strong>Escribir manualmente</strong>
          <small>Completa nombre, cargo y teléfono en la ficha.</small>
        </span>
      </button>`;

    if (!lista.length) {
      contenedor.innerHTML = manual + '<p class="deriv-empty">No hay voluntarios que coincidan.</p>';
      return;
    }

    contenedor.innerHTML = manual + lista.map((r) => `
      <button type="button" class="deriv-picker-option" data-referente-index="${r.i}">
        <span class="deriv-picker-avatar" aria-hidden="true">${escapar(iniciales(r.nombre))}</span>
        <span class="deriv-picker-main">
          <strong>${escapar(r.nombre)}</strong>
          <small>${escapar([r.cargo, r.telefono].filter(Boolean).join(' · ') || 'Voluntariado')}</small>
        </span>
        <span class="deriv-picker-arrow" aria-hidden="true">${iconHtml("accion.abrir", { size: 14 })}</span>
      </button>
    `).join('');
  },

  _elegirReferente(indice) {
    const select = porId('derivReferenteSelect');
    if (indice === '' || indice == null) {
      if (select) select.value = '';
      this._actualizarReferenteLabel('Escribir manualmente');
      this._cerrarReferentes();
      porId('derivReferenteNombre')?.focus();
      return;
    }
    const i = Number(indice);
    if (!Number.isInteger(i) || !this._referentes[i]) return;
    if (select) select.value = String(i);
    this._cargarReferente();
    this._cerrarReferentes();
  },

  _buscar(texto) {
    const filtros = this._leerFiltrosDerivacion();
    if (texto != null) filtros.q = texto;
    const lista = window.PDI?.BeneficiarioModel?.getAll?.() || [];
    const casos = window.PDI?.CasoSocialModel?.getAll?.() || [];
    this._derivFiltrados = filtrarBeneficiariosDerivacion(lista, filtros, casos);
    this._derivLimite = 20;
    this._renderListaDerivacion();
    this._actualizarFiltrosUI();
  },

  _leerFiltrosDerivacion() {
    return {
      q: porId('derivBuscarUsuario')?.value || '',
      sede: porId('derivFiltroSede')?.value || '',
      edadMin: porId('derivFiltroEdadMin')?.value ?? '',
      edadMax: porId('derivFiltroEdadMax')?.value ?? '',
      programa: porId('derivFiltroPrograma')?.value || '',
      sexo: porId('derivFiltroSexo')?.value || '',
      orden: porId('derivOrden')?.value || 'nombre',
    };
  },

  _poblarFiltrosDerivacion() {
    const lista = window.PDI?.BeneficiarioModel?.getAll?.() || [];
    const casos = window.PDI?.CasoSocialModel?.getAll?.() || [];
    const disponibles = filtrarBeneficiariosDerivacion(lista, { orden: 'nombre' }, casos);
    const { sedes, programas } = opcionesDerivacion(disponibles);

    const llenar = (id, valores, etiquetaTodos) => {
      const select = porId(id);
      if (!select) return;
      select.innerHTML = `<option value="">${etiquetaTodos}</option>`
        + valores.map((v) => `<option value="${escaparEnAtributo(v)}">${escapar(v)}</option>`).join('');
      select.value = '';
    };
    llenar('derivFiltroSede', sedes, 'Todas');
    llenar('derivFiltroPrograma', programas, 'Todos');

    const sexo = porId('derivFiltroSexo');
    if (sexo) sexo.value = '';
    const orden = porId('derivOrden');
    if (orden) orden.value = 'nombre';
    const minimo = porId('derivFiltroEdadMin');
    if (minimo) minimo.value = '';
    const maximo = porId('derivFiltroEdadMax');
    if (maximo) maximo.value = '';
    const limpiar = porId('derivLimpiarFiltros');
    if (limpiar) limpiar.hidden = true;
  },

  _hayFiltrosDerivacion() {
    const filtros = this._leerFiltrosDerivacion();
    return Boolean(
      String(filtros.q || '').trim()
      || filtros.sede || filtros.edadMin || filtros.edadMax
      || filtros.programa || filtros.sexo
      || filtros.orden !== 'nombre',
    );
  },

  _limpiarFiltrosDerivacion() {
    const buscar = porId('derivBuscarUsuario');
    if (buscar) buscar.value = '';
    ['derivFiltroSede', 'derivFiltroPrograma', 'derivFiltroEdadMin', 'derivFiltroEdadMax', 'derivFiltroSexo']
      .forEach((id) => {
        const campo = porId(id);
        if (campo) campo.value = '';
      });
    const orden = porId('derivOrden');
    if (orden) orden.value = 'nombre';
    this._buscar('');
  },

  _actualizarFiltrosUI() {
    const count = porId('derivFiltrosCount');
    const sede = porId('derivFiltroSede');
    const programa = porId('derivFiltroPrograma');
    const sexo = porId('derivFiltroSexo');
    const orden = porId('derivOrden');
    const min = porId('derivFiltroEdadMin')?.value || '';
    const max = porId('derivFiltroEdadMax')?.value || '';
    const q = porId('derivBuscarUsuario')?.value?.trim() || '';

    const activos = [sede?.value, programa?.value, sexo?.value, min, max].filter(Boolean).length;
    if (count) {
      count.textContent = String(activos);
      count.hidden = activos === 0;
    }

    const limpiar = porId('derivLimpiarFiltros');
    if (limpiar) limpiar.hidden = !this._hayFiltrosDerivacion();

    const aplicar = porId('derivFiltrosAplicar');
    if (aplicar) {
      const total = this._derivFiltrados?.length || 0;
      aplicar.textContent = `Ver ${total} ${total === 1 ? 'usuario' : 'usuarios'}`;
    }

    const bar = porId('derivFiltrosChipsBar');
    const lista = porId('derivFiltrosChips');
    if (!bar || !lista) return;

    const textoOpcion = (select) => select?.options?.[select.selectedIndex]?.textContent?.trim() || select?.value || '';
    const chips = [];
    if (q) chips.push({ clave: 'q', texto: `Búsqueda: "${q}"` });
    if (sede?.value) chips.push({ clave: 'sede', texto: `Sede: ${textoOpcion(sede)}` });
    if (programa?.value) chips.push({ clave: 'programa', texto: `Programa: ${textoOpcion(programa)}` });
    if (sexo?.value) chips.push({ clave: 'sexo', texto: `Sexo: ${textoOpcion(sexo)}` });
    if (min || max) chips.push({ clave: 'edad', texto: `Edad: ${min || '0'} a ${max || '99'}` });
    if (orden?.value && orden.value !== 'nombre') chips.push({ clave: 'orden', texto: `Orden: ${textoOpcion(orden)}` });

    bar.classList.toggle('is-visible', chips.length > 0);
    lista.innerHTML = chips.map((chip) => `
      <span class="padron-chip">
        <span>${escapar(chip.texto)}</span>
        <button type="button" class="padron-chip-remove" data-deriv-chip="${chip.clave}"
          title="Quitar filtro" aria-label="Quitar filtro ${escapar(chip.texto)}">
          ${iconHtml("accion.cerrar", { size: 10 })}
        </button>
      </span>
    `).join('');

    lista.querySelectorAll('[data-deriv-chip]').forEach((boton) => {
      boton.addEventListener('click', () => {
        const clave = boton.getAttribute('data-deriv-chip');
        if (clave === 'q') {
          const buscar = porId('derivBuscarUsuario');
          if (buscar) buscar.value = '';
        } else if (clave === 'edad') {
          const minEl = porId('derivFiltroEdadMin');
          const maxEl = porId('derivFiltroEdadMax');
          if (minEl) minEl.value = '';
          if (maxEl) maxEl.value = '';
        } else if (clave === 'orden') {
          const el = porId('derivOrden');
          if (el) el.value = 'nombre';
        } else {
          const id = clave === 'sede' ? 'derivFiltroSede' : clave === 'programa' ? 'derivFiltroPrograma' : 'derivFiltroSexo';
          const el = porId(id);
          if (el) el.value = '';
        }
        this._buscar();
      });
    });
  },

  _abrirFiltros() {
    const sheet = porId('derivFiltrosSheet');
    if (!sheet) return;
    this._actualizarFiltrosUI();
    sheet.classList.add('open');
    sheet.removeAttribute('inert');
    sheet.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      sheet.querySelector('.pdi-select-trigger, select, input')?.focus();
    }, 60);
  },

  _cerrarFiltros() {
    const sheet = porId('derivFiltrosSheet');
    if (!sheet) return;
    sheet.classList.remove('open');
    sheet.setAttribute('inert', '');
    sheet.setAttribute('aria-hidden', 'true');
    porId('derivAbrirFiltros')?.focus();
  },

  _abrirReferentes() {
    const sheet = porId('derivReferenteSheet');
    if (!sheet) return;
    const buscar = porId('derivReferenteBuscar');
    if (buscar) buscar.value = '';
    this._renderReferentes('');
    sheet.classList.add('open');
    sheet.removeAttribute('inert');
    sheet.setAttribute('aria-hidden', 'false');
    setTimeout(() => buscar?.focus(), 60);
  },

  _cerrarReferentes() {
    const sheet = porId('derivReferenteSheet');
    if (!sheet) return;
    sheet.classList.remove('open');
    sheet.setAttribute('inert', '');
    sheet.setAttribute('aria-hidden', 'true');
    porId('derivReferenteTrigger')?.focus();
  },

  _cerrarHojasDerivacion() {
    ['derivFiltrosSheet', 'derivReferenteSheet'].forEach((id) => {
      const sheet = porId(id);
      if (!sheet) return;
      sheet.classList.remove('open');
      sheet.setAttribute('inert', '');
      sheet.setAttribute('aria-hidden', 'true');
    });
    const buscar = porId('derivReferenteBuscar');
    if (buscar) buscar.value = '';
  },

  _verMasDerivacion() {
    this._derivLimite += 20;
    this._renderListaDerivacion();
  },

  _renderListaDerivacion() {
    const contenedor = porId('derivResultadosUsuarios');
    if (!contenedor) return;
    const total = this._derivFiltrados.length;
    const visibles = this._derivFiltrados.slice(0, this._derivLimite);

    const conteo = porId('derivConteo');
    if (conteo) {
      if (!total) conteo.textContent = '';
      else if (total <= visibles.length) {
        conteo.textContent = `${total} ${total === 1 ? 'usuario disponible' : 'usuarios disponibles'}`;
      } else {
        conteo.textContent = `Mostrando ${visibles.length} de ${total} usuarios`;
      }
    }

    const verMas = porId('derivVerMas');
    if (verMas) verMas.hidden = total <= visibles.length;
    const limpiar = porId('derivLimpiarFiltros');
    if (limpiar) limpiar.hidden = !this._hayFiltrosDerivacion();

    contenedor.hidden = false;
    if (!total) {
      const hayFiltros = this._hayFiltrosDerivacion();
      const hayPadron = (window.PDI?.BeneficiarioModel?.getAll?.() || []).length > 0;
      contenedor.innerHTML = `<p class="deriv-empty">${hayFiltros
        ? 'No hay usuarios que coincidan con la búsqueda o los filtros.'
        : hayPadron
          ? 'Todos los usuarios del padrón ya tienen un caso activo.'
          : 'No hay usuarios en el padrón.'}</p>`;
      return;
    }

    contenedor.innerHTML = visibles.map(b => {
      const meta = [b.sede, b.programa].filter(Boolean).join(' · ');
      const sexo = b.sexo === 'F' ? 'Femenino' : b.sexo === 'M' ? 'Masculino' : '';
      const detalle = [
        b.codigo || 'Sin código',
        b.dni || 'Sin documento',
        b.edad ? `${b.edad} años` : '',
        sexo,
      ].filter(Boolean).join(' · ');
      return `
        <button type="button" class="deriv-result" data-beneficiario-id="${escaparEnAtributo(b.id)}">
          <span class="deriv-result-avatar" aria-hidden="true">${escapar(iniciales(nombreCompleto(b)))}</span>
          <span class="deriv-result-main">
            <strong>${escapar(nombreCompleto(b))}</strong>
            <span>${escapar(detalle)}</span>
          </span>
          <span class="deriv-result-meta" title="${escaparEnAtributo(meta)}">${escapar(meta || 'Sin sede')}</span>
        </button>
      `;
    }).join('');
  },

  _seleccionar(id, casoActivoForzado = null) {
    const lista = window.PDI?.BeneficiarioModel?.getAll?.() || [];
    const b = lista.find(x => String(x.id) === String(id));
    if (!b) return;

    this._seleccionado = b;
    this._casoActivo = casoActivoForzado || this._buscarCasoActivo(b);
    this._casoAnterior = this._casoActivo ? null : this._ultimoCasoCerrado(b);
    porId('derivUsuarioId').value = b.id;
    porId('derivResultadosUsuarios').hidden = true;
    porId('derivBuscarUsuario').value = '';

    const activo = this._casoActivo;
    const resumen = porId('derivUsuarioSeleccionado');
    const sexo = b.sexo === 'F' ? 'Femenino' : b.sexo === 'M' ? 'Masculino' : '';
    const detalle = [
      b.codigo || 'Sin código',
      b.dni || 'Sin documento',
      b.edad ? `${b.edad} años` : '',
      sexo,
    ].filter(Boolean).join(' · ');
    resumen.innerHTML = `
      <div class="deriv-selected-head">
        <span class="deriv-selected-avatar" aria-hidden="true">${escapar(iniciales(nombreCompleto(b)))}</span>
        <div class="deriv-selected-info">
          <span class="deriv-selected-kicker">Usuario seleccionado</span>
          <strong>${escapar(nombreCompleto(b))}</strong>
          <span>${escapar(detalle)}</span>
        </div>
        <button type="button" class="deriv-link" id="derivCambiarUsuario">Cambiar</button>
      </div>
      <div class="deriv-selected-grid">
        <span><b>Sede</b>${escapar(b.sede || 'No disponible')}</span>
        <span><b>Apoderado</b>${escapar(b.apoderado || 'No disponible')}</span>
        <span><b>Parentesco</b>${escapar(b.parentesco || 'No disponible')}</span>
        <span><b>Teléfono</b>${escapar(b.telefono || 'No disponible')}</span>
        <span><b>Dirección</b>${escapar(b.direccion || 'No disponible')}</span>
        <span><b>Distrito</b>${escapar(b.distrito || 'No disponible')}</span>
      </div>
      ${activo ? `
        <div class="deriv-warning">
          <strong>Ya tiene una derivación abierta</strong>
          <span>${escapar(activo.folio || activo.codigo || '')}</span>
          <button type="button" class="deriv-link" id="derivAbrirCaso">Abrir caso existente</button>
        </div>
      ` : ''}
      ${!activo && this._casoAnterior ? `
        <div class="deriv-anterior">
          <strong>Caso anterior</strong>
          <span>${escapar(this._casoAnterior.folio || this._casoAnterior.codigo || '')} · ${escapar(this._casoAnterior.fechaCierre || this._casoAnterior.fechaDerivacion || '')}</span>
          <button type="button" class="deriv-link" id="derivAbrirCasoAnterior">Ver caso anterior</button>
        </div>
      ` : ''}
    `;
    resumen.hidden = false;
    porId('derivPasoDatos').hidden = Boolean(activo);
    this._cargarDatosActivos();
    this._toggleSoporte();
    this._actualizarBoton();
    this._feedback(activo ? 'Esta persona ya tiene un caso abierto. Ábrelo para continuar.' : '');
  },

  _limpiarSeleccion() {
    this._seleccionado = null;
    this._casoActivo = null;
    this._casoAnterior = null;
    porId('derivUsuarioId').value = '';
    porId('derivUsuarioSeleccionado').hidden = true;
    porId('derivUsuarioSeleccionado').innerHTML = '';
    porId('derivPasoDatos').hidden = true;
    this._feedback('');
    this._actualizarBoton();
    porId('derivBuscarUsuario')?.focus();
  },

  _buscarCasoActivo(b) {
    const casos = window.PDI?.CasoSocialModel?.getAll?.() || [];
    return casos.find(c => {
      if (c.etapa === 'cerrado') return false;
      if (c._personaId && b._personaId && String(c._personaId) === String(b._personaId)) return true;
      return c.codigo && b.codigo && String(c.codigo).toLowerCase() === String(b.codigo).toLowerCase();
    }) || null;
  },

  /** Último caso cerrado de la persona, para vincular la nueva derivación. */
  _ultimoCasoCerrado(b) {
    const casos = window.PDI?.CasoSocialModel?.getAll?.() || [];
    return casos
      .filter((c) => c.etapa === 'cerrado' && (
        (c._personaId && b._personaId && String(c._personaId) === String(b._personaId))
        || (c.codigo && b.codigo && String(c.codigo).toLowerCase() === String(b.codigo).toLowerCase())
      ))
      .sort((a, c) => String(c.fechaCierre || c.fechaDerivacion || '')
        .localeCompare(String(a.fechaCierre || a.fechaDerivacion || '')))[0] || null;
  },

  _abrirCasoExistente() {
    const activo = this._casoActivo;
    if (!activo) return;
    const casos = window.PDI?.CasoSocialModel?.getAll?.() || [];
    const caso = casos.find(c => String(c._casoId) === String(activo._casoId)
      || String(c.folio) === String(activo.folio)
      || String(c.codigo) === String(activo.codigo));
    if (caso) {
      this.cerrar();
      window.PDI?.SocialKanbanView?.openDetalleCaso?.(caso._casoId || caso.id);
    } else {
      this._feedback('El caso existe, pero aún no está en la lista. Recarga la página e inténtalo de nuevo.', 'error');
    }
  },

  _abrirCasoAnterior() {
    const anterior = this._casoAnterior;
    if (!anterior) return;
    const casos = window.PDI?.CasoSocialModel?.getAll?.() || [];
    const caso = casos.find(c => String(c._casoId) === String(anterior._casoId)
      || String(c.id) === String(anterior.id)
      || String(c.folio) === String(anterior.folio)
      || String(c.codigo) === String(anterior.codigo));
    if (caso) {
      this.cerrar();
      window.PDI?.SocialKanbanView?.openDetalleCaso?.(caso._casoId || caso.id);
    } else {
      this._feedback('El caso anterior existe, pero aún no está en la lista. Recarga la página e inténtalo de nuevo.', 'error');
    }
  },

  _toggleSoporte() {
    const tiene = Boolean(porId('derivSoporteTiene')?.checked);
    const campos = porId('derivSoporteCampos');
    if (campos) campos.hidden = !tiene;
    ['derivSoporteNombre', 'derivSoporteParentesco'].forEach(id => {
      const el = porId(id);
      if (el) el.required = tiene;
    });
  },

  _actualizarBoton() {
    const boton = porId('btnGuardarDerivacion');
    if (!boton) return;
    boton.disabled = !this._seleccionado || Boolean(this._casoActivo);
  },

  _leerFormulario() {
    const etiquetas = [...document.querySelectorAll('input[name="derivEtiqueta"]:checked')]
      .map(el => el.value)
      .filter(v => ETIQUETAS.includes(v));
    return {
      beneficiarioId: this._seleccionado?.id,
      codigo: this._seleccionado?.codigo,
      ambito: porId('derivAmbito')?.value || 'Familiar',
      urgencia: porId('derivUrgencia')?.value || 'Media',
      naturalezaVisita: porId('derivNaturalezaVisita')?.value || 'Domiciliaria',
      etiquetas,
      fecha: porId('derivFecha')?.value || hoyISO(),
      fechaSuceso: porId('derivFechaSuceso')?.value || '',
      situacionEncontrada: porId('derivSituacion')?.value || '',
      accionesPrevias: porId('derivAcciones')?.value || '',
      soporteFamiliar: {
        tiene: Boolean(porId('derivSoporteTiene')?.checked),
        nombre: porId('derivSoporteNombre')?.value || '',
        parentesco: porId('derivSoporteParentesco')?.value || '',
        detalle: porId('derivSoporteDetalle')?.value || '',
      },
      quienDeriva: {
        nombre: porId('derivReferenteNombre')?.value || '',
        cargo: porId('derivReferenteCargo')?.value || '',
        telefono: porId('derivReferenteTel')?.value || '',
      },
      origen: 'social',
      creadoPor: nombreActivo(),
      servicioOrigen: this._seleccionado?.servicios?.[0] || '',
    };
  },

  async guardar() {
    if (!this._seleccionado) {
      this._feedback('Selecciona primero un usuario.', 'error');
      return;
    }
    if (this._casoActivo) {
      this._feedback('Esta persona ya tiene un caso abierto.', 'error');
      return;
    }

    const telefonoReferente = (porId('derivReferenteTel')?.value || '').trim();
    if (telefonoReferente && !validarTipo('celular', telefonoReferente)) {
      this._feedback('El teléfono del referente debe tener 9 dígitos y empezar con 9.', 'error');
      porId('derivReferenteTel')?.focus();
      return;
    }

    const form = porId('formNuevaDerivacion');
    if (form && !form.checkValidity()) {
      this._feedback('Revisa los campos obligatorios de la ficha.', 'error');
      form.reportValidity();
      return;
    }

    const boton = porId('btnGuardarDerivacion');
    const texto = boton?.textContent;
    if (boton) {
      boton.disabled = true;
      boton.textContent = 'Guardando…';
    }
    this._feedback('');

    try {
      const resultado = await crearDerivacion(this._leerFormulario());
      if (!resultado?.ok) {
        if (resultado?.code === 'CASO_ACTIVO') {
          this._seleccionar(this._seleccionado.id, resultado.caso || { folio: resultado.caso?.folio });
        }
        this._feedback(resultado?.error || 'No se pudo crear la derivación.', 'error');
        return;
      }

      ToastView.show('Derivación creada', `Ficha ${resultado.folio} generada y lista para imprimir.`, 'success');
      this.cerrar();
      this.imprimir(resultado.caso);
      window.PDI?.Bootstrap?.restaurarDatosLocales?.();
    } catch (err) {
      this._feedback(err?.message || 'No se pudo crear la derivación.', 'error');
    } finally {
      if (boton) {
        boton.disabled = false;
        boton.textContent = texto || 'Guardar y generar ficha';
      }
      this._actualizarBoton();
    }
  },

  _normalizarFicha(caso) {
    const snap = caso?.snapshot || {};
    const u = snap.usuario || {};
    const a = snap.apoderado || {};
    const f = snap.ficha || {};
    const quien = f.quienDeriva || caso?.quienDeriva || {};
    const soporte = f.soporte || caso?.soporteFamiliar || {};
    // Los casos anteriores a la ficha V2 no tienen snapshot: se completan con
    // el expediente vivo para que el documento siga siendo imprimible.
    const beneficiario = (window.PDI?.BeneficiarioModel?.getAll?.() || [])
      .find(b => (caso?._personaId && String(b._personaId) === String(caso._personaId))
        || (caso?.codigo && b.codigo && String(b.codigo).toLowerCase() === String(caso.codigo).toLowerCase()));
    return {
      folio: caso?.folio || caso?.codigo || '',
      fecha: f.fecha || caso?.fechaDerivacion || caso?.fecha || hoyISO(),
      usuario: [u.nombres, u.apellidos].filter(Boolean).join(' ').trim()
        || (beneficiario ? nombreCompleto(beneficiario) : caso?.usuario || ''),
      tipoDocumento: u.tipoDocumento || beneficiario?.tipoDocumento || 'DNI',
      documento: u.documento || beneficiario?.dni || '',
      edad: u.edad || beneficiario?.edad || '',
      direccion: u.direccion || beneficiario?.direccion || '',
      distrito: u.distrito || beneficiario?.distrito || '',
      referencia: u.referencia || beneficiario?.referencia || '',
      telefono: u.telefono || beneficiario?.telefono || '',
      sede: u.sede || caso?.sede || beneficiario?.sede || '',
      apoderado: a.nombre || beneficiario?.apoderado || '',
      apoderadoParentesco: a.parentesco || beneficiario?.parentesco || '',
      apoderadoDocumento: a.documento || beneficiario?.apoderadoDni || '',
      apoderadoTelefono: a.telefono || beneficiario?.telefono || '',
      ambito: f.ambito || caso?.ambito || caso?.tipoProblematica || '',
      naturalezaVisita: f.naturalezaVisita || caso?.naturalezaVisita || '',
      casoAnterior: snap.casoAnterior || caso?.casoAnterior || null,
      etiquetas: Array.isArray(f.etiquetas) ? f.etiquetas : (Array.isArray(caso?.etiquetas) ? caso.etiquetas : []),
      urgencia: f.urgencia || caso?.urgencia || 'Media',
      fechaSuceso: f.fechaSuceso || caso?.fechaSuceso || '',
      situacion: f.situacion || caso?.situacionEncontrada || '',
      acciones: f.acciones || caso?.accionesPrevias || '',
      soporteTiene: Boolean(soporte.tiene),
      soporteNombre: soporte.nombre || caso?.soporteNombre || '',
      soporteParentesco: soporte.parentesco || caso?.soporteParentesco || '',
      soporteDetalle: soporte.detalle || '',
      quienNombre: quien.nombre || '',
      quienCargo: quien.cargo || '',
      quienTelefono: quien.telefono || '',
    };
  },

  imprimir(caso) {
    if (!caso) {
      ToastView.show('Sin ficha', 'Abre un caso para imprimir su ficha.', 'warning');
      return;
    }
    const d = this._normalizarFicha(caso);
    const marcar = (valor) => d.ambito === valor ? '☑' : '☐';
    const siNo = (valor) => valor ? '☑' : '☐';
    const etiquetas = d.etiquetas.length
      ? d.etiquetas.map(t => `<span class="tag">${escapar(t)}</span>`).join('')
      : '<span class="muted">Sin etiquetas</span>';

    const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Ficha de derivación ${escapar(d.folio)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: #111; margin: 0; padding: 28px; font-size: 12px; }
  .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 14px; }
  .head h1 { font-size: 18px; margin: 0 0 4px; }
  .head p { margin: 0; color: #555; }
  .meta { text-align: right; font-size: 11px; line-height: 1.5; }
  .meta strong { display: block; font-size: 13px; }
  h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; background: #eee; padding: 5px 8px; margin: 14px 0 8px; }
  table { width: 100%; border-collapse: collapse; }
  td, th { border: 1px solid #bbb; padding: 6px 8px; vertical-align: top; text-align: left; }
  th { width: 24%; background: #f7f7f7; font-weight: 600; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 18px; }
  .item { border-bottom: 1px solid #ddd; padding: 4px 0; }
  .item b { display: block; font-size: 9px; text-transform: uppercase; color: #666; letter-spacing: .04em; }
  .tag { display: inline-block; border: 1px solid #999; border-radius: 10px; padding: 1px 7px; margin-right: 4px; font-size: 10px; }
  .muted { color: #777; }
  .box { border: 1px solid #bbb; padding: 8px; min-height: 42px; }
  .checks { line-height: 1.8; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; margin-top: 42px; }
  .sign div { border-top: 1px solid #111; padding-top: 6px; text-align: center; font-size: 10px; color: #555; }
  .foot { margin-top: 18px; font-size: 9px; color: #777; text-align: center; }
  @media print { body { padding: 12mm; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="head">
    <div>
      <h1>Ficha de derivación de caso social</h1>
      <p>Proyecto Infancia Saludable · Área Social Pastoral</p>
    </div>
    <div class="meta">
      <strong>${escapar(d.folio)}</strong>
      Fecha: ${escapar(d.fecha)}<br>
      Sede: ${escapar(d.sede)}
    </div>
  </div>

  <h2>Datos del colaborador, voluntario o persona que deriva</h2>
  <div class="grid">
    <div class="item"><b>Nombres y apellidos</b>${escapar(d.quienNombre || 'No disponible')}</div>
    <div class="item"><b>Cargo</b>${escapar(d.quienCargo || 'No disponible')}</div>
    <div class="item"><b>Teléfono</b>${escapar(d.quienTelefono || 'No disponible')}</div>
  </div>

  <h2>Datos del usuario derivado y apoderado</h2>
  <table>
    <tr><th>Usuario</th><td>${escapar(d.usuario || 'No disponible')}</td><th>${escapar(d.tipoDocumento)}</th><td>${escapar(d.documento || 'No disponible')}</td></tr>
    <tr><th>Edad</th><td>${escapar(d.edad || 'No disponible')}</td><th>Teléfono</th><td>${escapar(d.telefono || 'No disponible')}</td></tr>
    <tr><th>Dirección</th><td colspan="3">${escapar(d.direccion || 'No disponible')}</td></tr>
    <tr><th>Distrito</th><td>${escapar(d.distrito || 'No disponible')}</td><th>Referencia</th><td>${escapar(d.referencia || 'No disponible')}</td></tr>
    <tr><th>Apoderado</th><td>${escapar(d.apoderado || 'No disponible')}</td><th>Parentesco</th><td>${escapar(d.apoderadoParentesco || 'No disponible')}</td></tr>
    <tr><th>DNI apoderado</th><td>${escapar(d.apoderadoDocumento || 'No disponible')}</td><th>Teléfono</th><td>${escapar(d.apoderadoTelefono || 'No disponible')}</td></tr>
  </table>

  <h2>Motivo de la derivación</h2>
  <div class="checks">
    <b>Tipo de problemática:</b>
    ${marcar('Familiar')} Familiar &nbsp; ${marcar('Educativo')} Educativo &nbsp; ${marcar('Salud')} Salud
    ${etiquetas ? `<div style="margin-top:6px;">${etiquetas}</div>` : ''}
  </div>
  <div class="item"><b>Naturaleza de la visita</b>${escapar(d.naturalezaVisita || 'No registrada')}</div>
  ${d.casoAnterior ? `<div class="item"><b>Caso anterior</b>${escapar(d.casoAnterior.folio || '')} · ${escapar(d.casoAnterior.fecha || '')}${d.casoAnterior.motivo ? ` · ${escapar(d.casoAnterior.motivo)}` : ''}</div>` : ''}
  <div class="item" style="margin-top:8px;"><b>Breve situación encontrada y fecha aproximada del suceso</b>
    <div class="box">${escapar(d.situacion || 'No disponible')}</div>
    <div style="margin-top:4px;">Fecha aproximada: ${escapar(d.fechaSuceso || 'No disponible')}</div>
  </div>
  <div class="item"><b>Acciones realizadas por la usuaria / familia</b><div class="box">${escapar(d.acciones || 'No disponible')}</div></div>
  <div class="item">
    <b>Cuenta con soporte familiar</b>
    ${siNo(d.soporteTiene)} Sí &nbsp; ${siNo(!d.soporteTiene)} No
    ${d.soporteTiene ? `<div style="margin-top:4px;">${escapar(d.soporteNombre || 'No disponible')} · ${escapar(d.soporteParentesco || 'No disponible')}</div>` : ''}
    ${d.soporteDetalle ? `<div class="muted" style="margin-top:4px;">${escapar(d.soporteDetalle)}</div>` : ''}
  </div>

  <div class="sign">
    <div>Firma de quien deriva</div>
    <div>Recibido por / Área Social Pastoral</div>
  </div>
  <div class="foot">Documento generado desde el Sistema PDI · ${escapar(d.folio)} · Urgencia: ${escapar(d.urgencia)}</div>
  <script>window.onload = function () { window.print(); };<\/script>
</body>
</html>`;

    const ventana = window.open('', '_blank', 'width=920,height=760');
    if (!ventana) {
      ToastView.show('No se pudo abrir la impresión', 'Permite las ventanas emergentes para imprimir la ficha.', 'warning');
      return;
    }
    ventana.document.open();
    ventana.document.write(html);
    ventana.document.close();
  },

  abrirAtencion(caso) {
    this._focoAtencion = document.activeElement;
    if (!caso) {
      ToastView.show('Sin caso', 'Abre un caso para registrar una atención.', 'warning');
      return;
    }
    this._casoAtencion = caso;
    // El detalle vive en GlobalModals y quedaría encima de este modal.
    window.PDI?.SocialKanbanView?.closeModalDetalleCaso?.();
    const form = porId('formAtencionCaso');
    form?.reset();
    const fecha = porId('atencionFecha');
    if (fecha) fecha.value = hoyISO();
    const responsable = porId('atencionResponsable');
    if (responsable) responsable.value = nombreActivo();
    const modal = porId('modalAtencionCaso');
    if (!modal) return;
    modal.classList.add('open');
    modal.removeAttribute('inert');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('pdi-derivacion-open');
    setTimeout(() => porId('atencionDescripcion')?.focus(), 60);
  },

  cerrarAtencion(reabrirDetalle = true) {
    const modal = porId('modalAtencionCaso');
    if (!modal) return;
    const caso = this._casoAtencion;
    moverFocoFueraDeModal(document, modal, this._focoAtencion);
    this._focoAtencion = null;
    modal.classList.remove('open');
    modal.setAttribute('inert', '');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('pdi-derivacion-open');
    this._casoAtencion = null;
    if (reabrirDetalle && caso) {
      window.PDI?.SocialKanbanView?.openDetalleCaso?.(caso._casoId || caso.id);
    }
  },

  async guardarAtencion() {
    if (!this._casoAtencion) return;
    const form = porId('formAtencionCaso');
    if (form && !form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const boton = porId('btnGuardarAtencion');
    const texto = boton?.textContent;
    if (boton) {
      boton.disabled = true;
      boton.textContent = 'Guardando…';
    }
    const datos = {
      tipo: porId('atencionTipo')?.value || 'Visita Domiciliaria',
      fecha: porId('atencionFecha')?.value || hoyISO(),
      descripcion: porId('atencionDescripcion')?.value || '',
      oficio: porId('atencionOficio')?.value || '',
      responsable: porId('atencionResponsable')?.value || nombreActivo(),
    };
    try {
      const ok = await crearEventoCaso(this._casoAtencion, datos);
      if (!ok) {
        ToastView.show('No se pudo registrar la atención', 'Revisa la conexión e inténtalo de nuevo.', 'danger');
        return;
      }
      const caso = this._casoAtencion;
      // La atención del caso y el registro individual son el mismo hecho.
      // Si el segundo paso falla, el evento ya quedó guardado y se avisa para
      // que se pueda registrar desde el expediente.
      let seguimientoOk = true;
      const ben = BeneficiarioModel.getById(caso.beneficiarioId)
        || BeneficiarioModel.getByCodigo(caso.codigo);
      if (ben?._inscripcionId) {
        if (datos.tipo === 'Entrega de Canasta') {
          seguimientoOk = await registrarCanasta(ben._inscripcionId, {
            fecha: datos.fecha,
            tipoCanasta: 'Canasta Familiar',
            motivo: datos.descripcion,
          });
        } else if (datos.tipo === 'Orientación Familiar') {
          seguimientoOk = await registrarOrientacion(ben._inscripcionId, {
            fecha: datos.fecha,
            tema: datos.descripcion,
            dirigidaA: 'Responsable',
          });
        }
      }
      caso.eventos = [{
        tipo: datos.tipo, fecha: datos.fecha, descripcion: datos.descripcion,
        responsable: datos.responsable, oficio: datos.oficio,
      }, ...(caso.eventos || [])];
      this.cerrarAtencion(false);
      window.PDI?.SocialKanbanView?.openDetalleCaso?.(caso._casoId || caso.id);
      if (seguimientoOk) {
        ToastView.show('Atención registrada', `${datos.tipo} del ${datos.fecha}.`, 'success');
      } else {
        ToastView.show(
          'Atención registrada',
          'El evento quedó en el caso, pero no se pudo actualizar el expediente. Regístralo desde el expediente.',
          'warning'
        );
      }
      window.PDI?.Bootstrap?.restaurarDatosLocales?.();
    } finally {
      if (boton) {
        boton.disabled = false;
        boton.textContent = texto || 'Registrar atención';
      }
    }
  },
};

/** Escapa un valor para usarlo dentro de un atributo HTML. */
function escaparEnAtributo(valor) {
  return String(valor == null ? '' : valor)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.DerivacionView = DerivacionView;
}
