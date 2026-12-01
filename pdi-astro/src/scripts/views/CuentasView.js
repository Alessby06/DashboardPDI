// ===========================================================================
//  VISTA: CUENTAS DEL SISTEMA Y PERMISOS
// ===========================================================================
//  Administración de cuentas del equipo (solo rol `admin`).
//  Cada operación se valida localmente según reglas de negocio / Ley N.° 29733
//  y se confirma en `/api/cuenta/admin`.
// ===========================================================================
import { iconHtml } from '../../data/iconos.js';
import { AnimationEngine } from '../utils/AnimationEngine.js';
import { escapar } from '../utils/HtmlHelper.js';
import { iniciarSheets } from '../utils/SheetController.js';
import { clasificarCuentaBasura } from '../utils/cuentasBasura.js';
import {
  esRolAlcanceGlobal,
  validarFormularioCrearCuenta,
  validarFormularioEditarCuenta,
  validarPermisosCuenta,
} from '../utils/cuentasValidacion.js';
import { fetchSedes } from '../core/db.js';
import { SedeModel } from '../models/SedeModel.js';
import { guardarCache, leerCache, TTL } from '../core/snapshot.js';
import { confirmar } from '../ui/confirmacion.js';
import { confirmarDescarga } from '../ui/descargaToast.js';
import { initSortMenu } from '../ui/SortMenu.js';

// La lista de cuentas se cachea aparte del snapshot; su TTL vive en cache.js.

const ROLES = {
  facilitadora: 'Facilitadora',
  promotora: 'Promotora',
  social: 'Trabajo social',
  coord: 'Coordinación',
  admin: 'Administración',
};

const ESTADOS_FILTRO = {
  activas: 'Solo activas',
  inactivas: 'Solo desactivadas',
  'clave-pendiente': 'Clave temporal pendiente',
  sospechosas: 'Cuentas de prueba o revisión',
};

const SEDE_GLOBAL_VALOR = '__global__';

const PICKER_CREATE = {
  rolId: 'ctaRol',
  gridId: 'ctaSedes',
  globalId: 'ctaSedesGlobal',
  toggleBtnId: 'btnCtaMarcarTodas',
  resumenId: 'ctaSedesResumen',
  hintId: 'ctaSedesHint',
  errorId: 'ctaSedesError',
  campoSelector: '[data-campo="sedes"]',
  hintBase: 'Ley N.° 29733: asigna solo las sedes necesarias o marca acceso global de forma explícita.',
};

const PICKER_PERMISOS = {
  rolId: 'permRol',
  gridId: 'permSedesLista',
  globalId: 'permSedesGlobal',
  toggleBtnId: 'btnPermMarcarTodas',
  resumenId: 'permSedesResumen',
  hintId: 'permSedesHint',
  errorId: 'permSedesError',
  campoSelector: '[data-campo="permSedes"]',
  hintBase: 'Ley N.° 29733: limita el alcance a las sedes que atiende esta persona, salvo autorización global.',
};

const PICKER_LOTE_SEDES = {
  rolId: null,
  gridId: 'loteSedesLista',
  globalId: 'loteSedesGlobal',
  toggleBtnId: 'btnLoteMarcarTodas',
  resumenId: 'loteSedesResumen',
  hintId: 'loteSedesHint',
  errorId: 'loteSedesError',
  campoSelector: '[data-campo="loteSedes"]',
  hintBase: 'Ley N.° 29733: reemplaza las sedes de las cuentas operativas seleccionadas. Administración y Trabajo social conservan alcance global.',
};

const SELECTOR_ENFOCABLES = [
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled]):not(.pdi-select-native)',
  'textarea:not([disabled])',
  '[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

let cuentas = [];
let sedes = [];
let actualId = '';
let filtro = { texto: '', roles: new Set(), sedes: new Set(), estado: '' };
let ordenActual = 'nombre-asc';
let paginaActual = 1;
let tamanoPagina = 20;
let documentoEnlazado = false;
let cuerpoEnlazado = null;
let usuarioTocado = false;
let cuentaPermisosId = '';
let cuentaEditarId = '';
let sortMenuCtrl = null;
let busquedaTimer = 0;
let focoAntesDeModal = null;
let focoModalRespaldoId = '';
let copiarClaveTemporal = '';
let claveCopiada = false;
let confirmandoCierreClave = false;
let alCerrarClave = null;
let solicitudesRecuperacion = [];
let cargandoSedes = false;
let menuCuentaId = '';
let menuOrigenTrigger = null;

const seleccionadas = new Set();

function porId(id) {
  return document.getElementById(id);
}

function aviso(titulo, mensaje, tipo = 'success') {
  try {
    if (window.PDI?.ToastView?.show) window.PDI.ToastView.show(titulo, mensaje, tipo);
    else window.showToast?.(titulo, mensaje, tipo);
  } catch {
    // El aviso es complementario al resultado en servidor.
  }
}

async function pedir(url, opciones = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(opciones.headers || {}) },
    ...opciones,
  });
  const datos = await res.json().catch(() => ({}));
  if (res.status === 401) {
    window.location.replace('/login');
    throw new Error('Sesión expirada');
  }
  if (res.status === 403) {
    aviso('Sin permiso', datos.error || 'Solo administración puede gestionar cuentas.', 'danger');
    window.location.replace('/dashboard');
    throw new Error('Sin permiso');
  }
  return { res, datos };
}

function inicialesDe(nombre) {
  return String(nombre || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte.charAt(0).toUpperCase())
    .join('') || '?';
}

function nombreSede(id) {
  const encontrada = sedes.find((s) => s._rawId === id);
  return encontrada?.nombre || String(id || '').replace(/^sede:/, '').replace(/_/g, ' ');
}

function normalizarListaSedes(lista) {
  return [...new Set((Array.isArray(lista) ? lista : []).map((s) => String(s || '').trim()).filter(Boolean))].sort();
}

function arreglosIguales(a, b) {
  if (a.length !== b.length) return false;
  return a.every((valor, idx) => valor === b[idx]);
}

/** `Camila Quispe Rojas` → `camila.quispe`. */
function usuarioSugerido(nombre) {
  const partes = String(nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!partes.length) return '';
  const base = partes.length > 1 ? `${partes[0]}.${partes[1]}` : partes[0];
  return base.slice(0, 32);
}

// --- Errores y campos ------------------------------------------------------

function marcarErrorCampo(campoId, errorId, mensaje) {
  const campo = porId(campoId);
  const errorEl = porId(errorId);
  const contenedor = campo?.closest('.cuentas-field');
  if (campo) campo.setAttribute('aria-invalid', 'true');
  if (contenedor) contenedor.classList.add('is-invalid');
  if (errorEl) {
    errorEl.textContent = mensaje || '';
    errorEl.hidden = !mensaje;
  }
}

function limpiarErrorCampo(campoId, errorId) {
  const campo = porId(campoId);
  const errorEl = porId(errorId);
  const contenedor = campo?.closest('.cuentas-field');
  if (campo) campo.removeAttribute('aria-invalid');
  if (contenedor) contenedor.classList.remove('is-invalid');
  if (errorEl) {
    errorEl.textContent = '';
    errorEl.hidden = true;
  }
}

function mostrarErrorBloque(picker, mensaje) {
  const errorEl = porId(picker.errorId);
  const contenedor = errorEl?.closest('.cuentas-field') || document.querySelector(picker.campoSelector);
  if (contenedor) contenedor.classList.toggle('is-invalid', Boolean(mensaje));
  if (errorEl) {
    errorEl.textContent = mensaje || '';
    errorEl.hidden = !mensaje;
  }
}

function mostrarAlertaGeneral(errorId, mensaje) {
  const el = porId(errorId);
  if (!el) return;
  el.textContent = mensaje || '';
  el.hidden = !mensaje;
}

// --- Modales y foco --------------------------------------------------------

function setEstadoModalAbierto(modal, abierto) {
  if (!modal) return;
  if (abierto) {
    modal.removeAttribute('inert');
    modal.removeAttribute('aria-hidden');
    modal.classList.add('open');
  } else {
    if (modal.contains(document.activeElement)) {
      try { document.activeElement.blur(); } catch {}
    }
    modal.classList.remove('open');
    modal.setAttribute('inert', '');
    modal.setAttribute('aria-hidden', 'true');
  }
}

function enfocarPrimerElemento(contenedor) {
  if (!contenedor) return;
  const candidato = contenedor.querySelector('[data-autofocus]')
    || Array.from(contenedor.querySelectorAll(SELECTOR_ENFOCABLES)).find((el) => {
      if (el.classList.contains('btn-close-modal')) return false;
      return el.getClientRects().length > 0;
    })
    || contenedor.querySelector('.btn-close-modal');
  if (!candidato) return;
  try {
    candidato.focus({ preventScroll: true });
  } catch {
    // El usuario entra con teclado si focus no aplica.
  }
}

function abrirModal(id, origen = null, respaldoCuentaId = '') {
  const modal = porId(id);
  if (!modal) return;
  cerrarMenuFila({ devolverFoco: false });
  focoAntesDeModal = origen instanceof HTMLElement
    ? origen
    : (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  focoModalRespaldoId = respaldoCuentaId || '';
  setEstadoModalAbierto(modal, true);
  requestAnimationFrame(() => enfocarPrimerElemento(modal.querySelector('.modal-box') || modal));
}

function cerrarModal(id) {
  const modal = porId(id);
  if (!modal) return;

  let destino = focoAntesDeModal && document.contains(focoAntesDeModal)
    ? focoAntesDeModal
    : null;
  if (!destino && focoModalRespaldoId) {
    destino = document.querySelector(
      `.cuenta-fila[data-id="${CSS.escape(focoModalRespaldoId)}"] .btn-row-permisos`,
    );
  }
  if (!destino) {
    destino = porId('btnNuevaCuenta') || porId('cuentasBuscar');
  }
  focoAntesDeModal = null;
  focoModalRespaldoId = '';

  if (destino instanceof HTMLElement) {
    try {
      destino.focus({ preventScroll: true });
    } catch {
      // Sin elemento enfocable disponible.
    }
  }

  setEstadoModalAbierto(modal, false);
}

async function solicitarCierreModal(id, disparador = null) {
  if (!id) return;
  if (id === 'cuentasClaveModal' && !claveCopiada) {
    if (confirmandoCierreClave) return;
    confirmandoCierreClave = true;
    try {
      const cerrarIgual = await confirmar({
        titulo: '¿Cerrar sin copiar la contraseña?',
        mensaje: 'Esta contraseña temporal no se volverá a mostrar. Si no la copiaste, deberás reiniciarla más adelante.',
        confirmar: 'Cerrar de todas formas',
        cancelar: 'Seguir viendo la clave',
        peligro: true,
        origen: disparador || porId('btnCopiarClave'),
      });
      if (!cerrarIgual) {
        porId('btnCopiarClave')?.focus({ preventScroll: true });
        return;
      }
    } finally {
      confirmandoCierreClave = false;
    }
  }
  const alCerrar = id === 'cuentasClaveModal' ? alCerrarClave : null;
  if (id === 'cuentasClaveModal') alCerrarClave = null;
  cerrarModal(id);
  if (alCerrar) await alCerrar();
}

// --- Reglas de negocio y filtros ------------------------------------------

function adminsActivosCount() {
  return cuentas.filter((c) => c.rol === 'admin' && c.activo).length;
}

function motivoNoEliminable(cuenta) {
  if (!cuenta) return 'Cuenta no válida.';
  if (actualId && cuenta.id === actualId) return 'No puedes eliminar tu propia cuenta.';
  if (cuenta.rol === 'admin' && cuenta.activo && adminsActivosCount() <= 1) {
    return 'Debe quedar al menos una cuenta de administración activa.';
  }
  return '';
}

function puedeEliminar(cuenta) {
  return !motivoNoEliminable(cuenta);
}

function cuentasDetectadas() {
  return cuentas.filter(
    (c) => (!actualId || c.id !== actualId) && clasificarCuentaBasura(c) && puedeEliminar(c),
  );
}

function tieneAccesoGlobal(cuenta) {
  if (!cuenta) return false;
  if (esRolAlcanceGlobal(cuenta.rol)) return true;
  return normalizarListaSedes(cuenta.sedes).length === 0;
}

function coincide(cuenta, { omitir = '' } = {}) {
  const texto = filtro.texto.trim().toLowerCase();
  if (texto) {
    const nombresSedes = (Array.isArray(cuenta.sedes) ? cuenta.sedes : []).map(nombreSede).join(' ');
    const heno = `${cuenta.nombre} ${cuenta.usuario} ${cuenta.correo || ''} ${cuenta.telefono || ''} ${nombresSedes}`.toLowerCase();
    if (!heno.includes(texto)) return false;
  }

  if (omitir !== 'rol' && filtro.roles.size > 0 && !filtro.roles.has(cuenta.rol)) {
    return false;
  }

  if (omitir !== 'sede' && filtro.sedes.size > 0) {
    const global = tieneAccesoGlobal(cuenta);
    const sedesCuenta = normalizarListaSedes(cuenta.sedes);
    const coincideGlobal = filtro.sedes.has(SEDE_GLOBAL_VALOR) && global;
    const coincideSede = !global && sedesCuenta.some((id) => filtro.sedes.has(id));
    if (!coincideGlobal && !coincideSede) return false;
  }

  if (omitir !== 'estado' && filtro.estado) {
    if (filtro.estado === 'activas' && !cuenta.activo) return false;
    if (filtro.estado === 'inactivas' && cuenta.activo) return false;
    if (filtro.estado === 'clave-pendiente' && !cuenta.debeCambiarClave) return false;
    if (filtro.estado === 'sospechosas' && !clasificarCuentaBasura(cuenta)) return false;
  }

  return true;
}

function marcaTemporal(valor) {
  if (!valor) return 0;
  const ms = new Date(valor).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function ordenarCuentas(lista) {
  const copia = [...lista];
  const coll = (a, b) => String(a || '').localeCompare(String(b || ''), 'es', { sensitivity: 'base' });
  copia.sort((a, b) => {
    if (ordenActual === 'nombre-desc') return coll(b.nombre, a.nombre);
    if (ordenActual === 'rol-asc') {
      const r = coll(ROLES[a.rol] || a.rol, ROLES[b.rol] || b.rol);
      return r !== 0 ? r : coll(a.nombre, b.nombre);
    }
    if (ordenActual === 'creado-desc') {
      const d = marcaTemporal(b.creadoEl) - marcaTemporal(a.creadoEl);
      return d !== 0 ? d : coll(a.nombre, b.nombre);
    }
    if (ordenActual === 'actualizado-desc') {
      const d = marcaTemporal(b.actualizadoEl || b.creadoEl) - marcaTemporal(a.actualizadoEl || a.creadoEl);
      return d !== 0 ? d : coll(a.nombre, b.nombre);
    }
    return coll(a.nombre, b.nombre);
  });
  return copia;
}

// --- Picker unificado de sedes ---------------------------------------------

function pintarSedesEnGrid(gridId, seleccionadasIds = []) {
  const caja = porId(gridId);
  if (!caja) return;

  if (!sedes.length) {
    const etiqueta = cargandoSedes ? 'Cargando sedes...' : 'No se pudieron cargar las sedes.';
    const botonReintento = cargandoSedes
      ? ''
      : '<button type="button" class="btn-action" data-accion="reintentar-sedes">Reintentar</button>';
    caja.innerHTML = `<div class="cuentas-sedes-estado"><span>${etiqueta}</span>${botonReintento}</div>`;
    return;
  }

  const marcadas = new Set(normalizarListaSedes(seleccionadasIds));
  caja.innerHTML = sedes
    .map(
      (sede) => `
      <label class="cuentas-sede-item">
        <input type="checkbox" value="${escapar(sede._rawId)}"${marcadas.has(sede._rawId) ? ' checked' : ''} />
        <span>${escapar(sede.nombre)}</span>
      </label>`,
    )
    .join('');
}

function leerSeleccionSedes(picker) {
  const rol = porId(picker.rolId)?.value || 'facilitadora';
  const caja = porId(picker.gridId);
  const globalEl = porId(picker.globalId);
  const sedesSeleccionadas = Array.from(
    caja?.querySelectorAll('input[type="checkbox"]:checked') || [],
  ).map((el) => el.value);
  return {
    rol,
    sedesSeleccionadas,
    accesoGlobal: Boolean(globalEl?.checked),
  };
}

function sincronizarPickerSedes(picker) {
  const caja = porId(picker.gridId);
  const globalEl = porId(picker.globalId);
  const btnToggle = porId(picker.toggleBtnId);
  const resumenEl = porId(picker.resumenId);
  const hintEl = porId(picker.hintId);
  if (!caja) return;

  const rol = picker.rolId ? (porId(picker.rolId)?.value || 'facilitadora') : 'facilitadora';
  const rolGlobal = picker.rolId ? esRolAlcanceGlobal(rol) : false;
  const casillas = Array.from(caja.querySelectorAll('input[type="checkbox"]'));

  if (globalEl) {
    if (rolGlobal) {
      globalEl.checked = true;
      globalEl.disabled = true;
    } else {
      globalEl.disabled = false;
    }
  }

  const accesoGlobal = rolGlobal || Boolean(globalEl?.checked);
  caja.classList.toggle('is-locked', accesoGlobal);
  for (const casilla of casillas) {
    casilla.disabled = accesoGlobal;
  }

  if (btnToggle) {
    const todasMarcadas = casillas.length > 0 && casillas.every((c) => c.checked);
    btnToggle.disabled = accesoGlobal || casillas.length === 0;
    btnToggle.textContent = todasMarcadas ? 'Desmarcar todas' : 'Marcar todas';
  }

  const marcadasCount = casillas.filter((c) => c.checked).length;

  if (resumenEl) {
    if (rolGlobal) {
      resumenEl.textContent = 'Acceso global por rol';
    } else if (accesoGlobal) {
      resumenEl.textContent = 'Todas las sedes (global)';
    } else if (!sedes.length) {
      resumenEl.textContent = 'Sin sedes disponibles';
    } else {
      resumenEl.textContent = `${marcadasCount} de ${casillas.length} sedes`;
    }
  }

  if (hintEl) {
    if (rolGlobal) {
      hintEl.textContent = 'Administración y Trabajo social tienen acceso global automático a todas las sedes.';
    } else if (accesoGlobal) {
      hintEl.textContent = 'Autorización global activa (incluye sedes futuras). Desmárcala si quieres limitar por sede.';
    } else {
      hintEl.textContent = picker.hintBase;
    }
  }

  if (rolGlobal || accesoGlobal || marcadasCount > 0) {
    mostrarErrorBloque(picker, '');
  }
}

function alternarTodasSedes(picker) {
  const caja = porId(picker.gridId);
  if (!caja) return;
  const casillas = Array.from(caja.querySelectorAll('input[type="checkbox"]:not(:disabled)'));
  if (!casillas.length) return;
  const marcar = !casillas.every((c) => c.checked);
  for (const casilla of casillas) casilla.checked = marcar;
  sincronizarPickerSedes(picker);
}

function poblarFacetSedes() {
  const menu = porId('menuCuentasSede');
  if (!menu || !sedes.length) return;

  const opciones = [
    { valor: SEDE_GLOBAL_VALOR, etiqueta: 'Acceso global (todas)' },
    ...sedes.map((s) => ({
      valor: s._rawId,
      etiqueta: s.distrito ? `${s.nombre} (${s.distrito})` : s.nombre,
    })),
  ];

  const itemHtml = (valor, etiqueta, countId, seleccionada) => {
    const argsJson = JSON.stringify([valor]).replace(/"/g, '&quot;');
    return `
      <div
        class="padron-dropdown-item${seleccionada ? ' selected' : ''}"
        data-value="${escapar(valor)}"
        data-pdi-call="toggleCuentasSede"
        data-pdi-args="${argsJson}"
      >
        <div class="padron-item-left">
          <span class="padron-item-checkbox">${iconHtml('accion.confirmar', { size: 10 })}</span>
          <span class="padron-item-label">${escapar(etiqueta)}</span>
        </div>
        <span class="padron-item-count" id="${escapar(countId)}">(0)</span>
      </div>`;
  };

  menu.innerHTML = [
    itemHtml('all', 'Todas las sedes', 'countFacetCuentasSede-all', filtro.sedes.size === 0),
    ...opciones.map((op) =>
      itemHtml(op.valor, op.etiqueta, `countFacetCuentasSede-${op.valor}`, filtro.sedes.has(op.valor)),
    ),
  ].join('');

  window.PDI?.FilterPanel?.mejorar?.();
}

async function cargarSedes({ forzar = false } = {}) {
  if (!sedes.length) {
    const enMemoria = SedeModel?.getAll?.() || [];
    if (Array.isArray(enMemoria) && enMemoria.length) {
      sedes = enMemoria;
    }
  }

  if (sedes.length && !forzar) {
    poblarFacetSedes();
    pintarSedesEnGrid('ctaSedes', []);
    sincronizarPickerSedes(PICKER_CREATE);
    fetchSedes()
      .then((lista) => {
        const nuevas = Array.isArray(lista) ? lista : [];
        if (!nuevas.length) return;
        sedes = nuevas;
        poblarFacetSedes();
        const marcadas = leerSeleccionSedes(PICKER_CREATE).sedesSeleccionadas;
        pintarSedesEnGrid('ctaSedes', marcadas);
        sincronizarPickerSedes(PICKER_CREATE);
        render();
      })
      .catch(() => { /* conserva caché en memoria */ });
    return;
  }

  cargandoSedes = true;
  pintarSedesEnGrid('ctaSedes', leerSeleccionSedes(PICKER_CREATE).sedesSeleccionadas);
  if (porId('cuentasPermisosModal')?.classList.contains('open')) {
    pintarSedesEnGrid('permSedesLista', leerSeleccionSedes(PICKER_PERMISOS).sedesSeleccionadas);
  }
  if (porId('cuentasLoteSedesModal')?.classList.contains('open')) {
    pintarSedesEnGrid('loteSedesLista', leerSeleccionSedes(PICKER_LOTE_SEDES).sedesSeleccionadas);
  }

  try {
    const lista = await fetchSedes();
    sedes = Array.isArray(lista) ? lista : [];
  } catch {
    sedes = [];
  } finally {
    cargandoSedes = false;
  }

  poblarFacetSedes();
  pintarSedesEnGrid('ctaSedes', leerSeleccionSedes(PICKER_CREATE).sedesSeleccionadas);
  sincronizarPickerSedes(PICKER_CREATE);
  if (porId('cuentasPermisosModal')?.classList.contains('open')) {
    const cuenta = cuentas.find((c) => c.id === cuentaPermisosId);
    const marcadas = cuenta ? cuenta.sedes : leerSeleccionSedes(PICKER_PERMISOS).sedesSeleccionadas;
    pintarSedesEnGrid('permSedesLista', marcadas);
    sincronizarPickerSedes(PICKER_PERMISOS);
  }
  if (porId('cuentasLoteSedesModal')?.classList.contains('open')) {
    pintarSedesEnGrid('loteSedesLista', leerSeleccionSedes(PICKER_LOTE_SEDES).sedesSeleccionadas);
    sincronizarPickerSedes(PICKER_LOTE_SEDES);
  }
}

// --- Render de listado, filtros, paginación y lote -----------------------

function sedesColumnaHtml(cuenta) {
  if (esRolAlcanceGlobal(cuenta.rol)) {
    return '<span class="cuenta-sedes-texto is-global">Todas las sedes</span>';
  }
  const sedesCuenta = normalizarListaSedes(cuenta.sedes);
  if (!sedesCuenta.length) {
    return '<span class="cuenta-sedes-texto is-global">Todas las sedes (global)</span>';
  }
  const nombres = sedesCuenta.map(nombreSede);
  const visibles = nombres.slice(0, 2).join(', ');
  if (nombres.length <= 2) {
    return `<span class="cuenta-sedes-texto" title="${escapar(nombres.join(', '))}">${escapar(visibles)}</span>`;
  }
  return `
    <span class="cuenta-sedes-texto" title="${escapar(nombres.join(', '))}">${escapar(visibles)}</span>
    <span class="cuenta-sedes-extra" title="${escapar(nombres.join(', '))}">+${nombres.length - 2} más</span>`;
}

function filaHtml(cuenta) {
  const esYo = Boolean(actualId && cuenta.id === actualId);
  const marcada = seleccionadas.has(cuenta.id);
  const enRevision = filtro.estado === 'sospechosas';
  const det = enRevision ? clasificarCuentaBasura(cuenta) : null;

  const clases = ['cuenta-fila'];
  if (!cuenta.activo) clases.push('is-desactivada');
  if (marcada) clases.push('is-seleccionada');

  const meta = [`@${escapar(cuenta.usuario)}`];
  if (cuenta.correo) meta.push(escapar(cuenta.correo));
  if (cuenta.telefono) meta.push(escapar(cuenta.telefono));
  if (cuenta.debeCambiarClave) meta.push('Clave pendiente');
  if (cuenta.totpActivo) meta.push('2FA');

  const estadoTexto = cuenta.activo ? 'Activa' : 'Desactivada';
  const estadoMarcaClase = cuenta.activo ? 'status-mark--ok' : 'status-mark--idle';
  const estadoClase = cuenta.activo
    ? 'cuenta-estado-mark--activa'
    : 'cuenta-estado-mark--inactiva';

  return `
    <div class="${clases.join(' ')}" role="listitem" data-id="${escapar(cuenta.id)}">
      <div class="cuenta-ident">
        <label class="cuenta-check" aria-label="Seleccionar a ${escapar(cuenta.nombre)}">
          <input type="checkbox" data-seleccionar="${escapar(cuenta.id)}"${marcada ? ' checked' : ''}${esYo ? ' disabled' : ''} />
        </label>
        <span class="cuenta-avatar" aria-hidden="true">${escapar(inicialesDe(cuenta.nombre))}</span>
        <div class="cuenta-ident-texto">
          <div class="cuenta-nombre-linea">
            <span class="cuenta-nombre">${escapar(cuenta.nombre)}</span>
            ${esYo ? '<span class="cuenta-yo-tag">(Tú)</span>' : ''}
          </div>
          <span class="cuenta-sub">${meta.join(' · ')}</span>
          ${det ? `<span class="cuenta-motivo-nota" title="${escapar(det.motivo)}">${escapar(det.etiqueta)}: ${escapar(det.motivo)}</span>` : ''}
        </div>
      </div>

      <div class="cuenta-rol-col">
        <span class="cuenta-celda-label">Rol</span>
        <span class="cuenta-rol-texto">${escapar(ROLES[cuenta.rol] || cuenta.rol)}</span>
      </div>

      <div class="cuenta-sedes-col">
        <span class="cuenta-celda-label">Sedes asignadas</span>
        ${sedesColumnaHtml(cuenta)}
      </div>

      <div class="cuenta-acciones-col">
        <span class="status-mark ${estadoMarcaClase} ${estadoClase}"><span class="status-mark-dot" aria-hidden="true"></span>${estadoTexto}</span>
        <div class="cuenta-acciones-grupo">
          <button
            type="button"
            class="btn-action btn-row-permisos"
            data-accion="permisos"
          >
            Editar permisos
          </button>
          <button
            type="button"
            class="btn-action btn-row-menu"
            data-accion="menu-fila"
            aria-haspopup="menu"
            aria-expanded="false"
            aria-label="Más acciones para ${escapar(cuenta.nombre)}"
          >
            ${iconHtml('accion.mas', { size: 16 })}
          </button>
        </div>
      </div>
    </div>`;
}

function sincronizarCheckPagina() {
  const chkMaster = porId('chkCuentasSeleccionarPagina');
  const lista = porId('cuentasLista');
  if (!chkMaster || !lista) return;
  const habilitados = Array.from(lista.querySelectorAll('input[data-seleccionar]:not(:disabled)'));
  if (!habilitados.length) {
    chkMaster.checked = false;
    chkMaster.indeterminate = false;
    chkMaster.disabled = true;
    return;
  }
  chkMaster.disabled = false;
  const marcados = habilitados.filter((el) => el.checked).length;
  chkMaster.checked = marcados === habilitados.length;
  chkMaster.indeterminate = marcados > 0 && marcados < habilitados.length;
}

function sincronizarChecks() {
  const lista = porId('cuentasLista');
  if (!lista) return;
  lista.querySelectorAll('input[data-seleccionar]').forEach((input) => {
    const id = input.getAttribute('data-seleccionar') || '';
    input.checked = !input.disabled && seleccionadas.has(id);
    input.closest('.cuenta-fila')?.classList.toggle('is-seleccionada', input.checked);
  });
  sincronizarCheckPagina();
}

function cuentasSeleccionadasValidas() {
  const porIdCuenta = new Map(cuentas.map((c) => [c.id, c]));
  const lista = [];
  for (const id of [...seleccionadas]) {
    const cuenta = porIdCuenta.get(id);
    if (!cuenta || (actualId && cuenta.id === actualId)) {
      seleccionadas.delete(id);
    } else {
      lista.push(cuenta);
    }
  }
  return lista;
}

function renderLoteBar(paginaItems = []) {
  const bar = porId('cuentasLoteBar');
  const texto = porId('cuentasLoteTexto');
  const btnMarcarPruebas = porId('btnLoteMarcarPruebas');
  const btnSeleccionarPagina = porId('btnLoteSeleccionarPagina');
  const btnLimpiar = porId('btnLoteLimpiar');
  const btnSalirRevision = porId('btnLoteSalirRevision');
  const btnSedes = porId('btnLoteSedes');
  const btnReactivar = porId('btnLoteReactivar');
  const btnDesactivar = porId('btnLoteDesactivar');
  const btnEliminar = porId('btnLoteEliminar');
  const btnEliminarTexto = porId('btnLoteEliminarTexto');
  if (!bar || !texto) return;

  const elegidas = cuentasSeleccionadasValidas();
  const detectadas = cuentasDetectadas();
  const enRevision = filtro.estado === 'sospechosas';
  const haySeleccion = elegidas.length > 0;

  if (!haySeleccion && !enRevision) {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;

  if (haySeleccion) {
    const sufijo = elegidas.length === 1 ? 'cuenta seleccionada' : 'cuentas seleccionadas';
    texto.textContent = `${elegidas.length} ${sufijo}`;
  } else {
    texto.textContent = detectadas.length
      ? `${detectadas.length} cuenta(s) en revisión de prueba`
      : 'No hay cuentas de prueba detectadas';
  }

  const seleccionablesPagina = paginaItems.filter((c) => !actualId || c.id !== actualId);
  const faltanPagina = seleccionablesPagina.some((c) => !seleccionadas.has(c.id));

  if (btnMarcarPruebas) {
    const faltan = detectadas.some((c) => !seleccionadas.has(c.id));
    btnMarcarPruebas.hidden = !enRevision || !detectadas.length || !faltan;
    btnMarcarPruebas.textContent = `Seleccionar detectadas (${detectadas.length})`;
  }
  if (btnSeleccionarPagina) {
    btnSeleccionarPagina.hidden = !haySeleccion || !faltanPagina;
  }
  if (btnLimpiar) btnLimpiar.hidden = !haySeleccion;
  if (btnSalirRevision) btnSalirRevision.hidden = !enRevision;

  if (btnSedes) {
    const hayOperativas = elegidas.some((c) => !esRolAlcanceGlobal(c.rol));
    btnSedes.hidden = !haySeleccion || !hayOperativas;
  }
  if (btnReactivar) {
    btnReactivar.hidden = !elegidas.some((c) => !c.activo);
  }
  if (btnDesactivar) {
    btnDesactivar.hidden = !elegidas.some((c) => c.activo);
  }
  if (btnEliminar && btnEliminarTexto) {
    const eliminables = elegidas.filter(puedeEliminar);
    btnEliminar.hidden = !eliminables.length;
    btnEliminarTexto.textContent = `Eliminar (${eliminables.length})`;
  }
}

function renderAvisoRevision() {
  const avisoBox = porId('cuentasAvisoRevision');
  const avisoTexto = porId('cuentasAvisoRevisionTexto');
  const btnRevisar = porId('btnRevisarPruebas');
  if (!avisoBox || !avisoTexto || !btnRevisar) return;

  const detectadas = cuentasDetectadas().length;
  const enRevision = filtro.estado === 'sospechosas';
  if (!detectadas && !enRevision) {
    avisoBox.hidden = true;
    return;
  }

  avisoBox.hidden = false;
  if (enRevision) {
    avisoTexto.textContent = `Mostrando ${detectadas} cuenta(s) en revisión o de prueba.`;
    btnRevisar.textContent = 'Salir de revisión';
  } else {
    avisoTexto.textContent = `Se detectaron ${detectadas} cuenta(s) de prueba o revisión.`;
    btnRevisar.textContent = 'Revisar';
  }
}

function setFacetBadge(id, count) {
  const el = porId(id);
  if (!el) return;
  el.textContent = `(${count})`;
  el.classList.toggle('is-zero', count === 0);
  const item = el.closest('.padron-dropdown-item');
  if (item && item.dataset.value !== 'all') {
    item.classList.toggle('zero-facet', count === 0);
  }
}

function sincronizarFacetasUI() {
  const syncGrupo = (dropdownId, labelId, seleccionados, etiquetaTodos, mapaNombres) => {
    const dd = porId(dropdownId);
    const lbl = porId(labelId);
    if (!dd) return;
    dd.querySelectorAll('.padron-dropdown-item').forEach((item) => {
      const val = item.dataset.value;
      const activo = val === 'all' ? seleccionados.size === 0 : seleccionados.has(val);
      item.classList.toggle('selected', activo);
    });
    if (lbl) {
      if (seleccionados.size === 0) lbl.textContent = etiquetaTodos;
      else if (seleccionados.size === 1) {
        const unico = [...seleccionados][0];
        lbl.textContent = mapaNombres(unico);
      } else {
        lbl.textContent = `${seleccionados.size} seleccionados`;
      }
    }
    dd.classList.toggle('has-active-filter', seleccionados.size > 0);
  };

  syncGrupo('dropdownCuentasRol', 'labelCuentasRolSelect', filtro.roles, 'Todos los roles', (v) => ROLES[v] || v);
  syncGrupo(
    'dropdownCuentasSede',
    'labelCuentasSedeSelect',
    filtro.sedes,
    'Todas las sedes',
    (v) => (v === SEDE_GLOBAL_VALOR ? 'Acceso global' : nombreSede(v)),
  );

  const estadoSet = filtro.estado ? new Set([filtro.estado]) : new Set();
  syncGrupo('dropdownCuentasEstado', 'labelCuentasEstadoSelect', estadoSet, 'Todos los estados', (v) => ESTADOS_FILTRO[v] || v);
}

function actualizarFacetas() {
  const baseRol = cuentas.filter((c) => coincide(c, { omitir: 'rol' }));
  setFacetBadge('countFacetCuentasRol-all', baseRol.length);
  for (const rol of Object.keys(ROLES)) {
    setFacetBadge(`countFacetCuentasRol-${rol}`, baseRol.filter((c) => c.rol === rol).length);
  }

  const baseSede = cuentas.filter((c) => coincide(c, { omitir: 'sede' }));
  setFacetBadge('countFacetCuentasSede-all', baseSede.length);
  setFacetBadge(
    `countFacetCuentasSede-${SEDE_GLOBAL_VALOR}`,
    baseSede.filter((c) => tieneAccesoGlobal(c)).length,
  );
  for (const sede of sedes) {
    setFacetBadge(
      `countFacetCuentasSede-${sede._rawId}`,
      baseSede.filter((c) => !tieneAccesoGlobal(c) && normalizarListaSedes(c.sedes).includes(sede._rawId)).length,
    );
  }

  const baseEstado = cuentas.filter((c) => coincide(c, { omitir: 'estado' }));
  setFacetBadge('countFacetCuentasEstado-all', baseEstado.length);
  setFacetBadge('countFacetCuentasEstado-activas', baseEstado.filter((c) => c.activo).length);
  setFacetBadge('countFacetCuentasEstado-inactivas', baseEstado.filter((c) => !c.activo).length);
  setFacetBadge('countFacetCuentasEstado-clave-pendiente', baseEstado.filter((c) => c.debeCambiarClave).length);
  setFacetBadge('countFacetCuentasEstado-sospechosas', baseEstado.filter((c) => Boolean(clasificarCuentaBasura(c))).length);
}

function renderChipsActivos() {
  const bar = porId('cuentasActiveChipsBar');
  const list = porId('cuentasActiveChipsList');
  const contador = porId('cuentasActiveFiltersCount');
  const trigger = porId('btnDropdownCuentasFilterPanel');

  const chips = [];
  for (const rol of filtro.roles) {
    chips.push({ tipo: 'rol', valor: rol, label: `Rol: ${ROLES[rol] || rol}` });
  }
  for (const sedeId of filtro.sedes) {
    const nom = sedeId === SEDE_GLOBAL_VALOR ? 'Acceso global' : nombreSede(sedeId);
    chips.push({ tipo: 'sede', valor: sedeId, label: `Sede: ${nom}` });
  }
  if (filtro.estado) {
    chips.push({ tipo: 'estado', valor: filtro.estado, label: `Estado: ${ESTADOS_FILTRO[filtro.estado] || filtro.estado}` });
  }

  const total = chips.length;
  if (contador) {
    contador.textContent = String(total);
    contador.style.display = total > 0 ? 'inline-flex' : 'none';
  }
  if (trigger) {
    trigger.classList.toggle('has-filters', total > 0);
  }
  if (bar && list) {
    if (!total) {
      bar.classList.remove('is-visible');
      list.innerHTML = '';
      return;
    }
    bar.classList.add('is-visible');
    list.innerHTML = chips
      .map(
        (c) => `
        <span class="padron-chip">
          <span>${escapar(c.label)}</span>
          <button
            type="button"
            class="padron-chip-remove"
            data-chip-tipo="${escapar(c.tipo)}"
            data-chip-valor="${escapar(c.valor)}"
            aria-label="Quitar filtro ${escapar(c.label)}"
          >
            ${iconHtml('accion.cerrar', { size: 10 })}
          </button>
        </span>`,
      )
      .join('');
  }
}

function renderPaginacion(total, inicio, fin, pag, totalPaginas, doc = document) {
  const bar = doc.getElementById('cuentasPaginationBar');
  const info = doc.getElementById('cuentasPaginationInfo');
  const num = doc.getElementById('cuentasCurrentPageNum');
  const prev = doc.getElementById('btnCuentasPagePrev');
  const next = doc.getElementById('btnCuentasPageNext');
  if (!bar) return;

  if (!total) {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;
  if (info) {
    info.setAttribute('data-total-registros', String(total));
    info.textContent = `Mostrando ${inicio + 1}–${fin} de ${total} ${total === 1 ? 'cuenta' : 'cuentas'}`;
  }
  if (num) {
    num.textContent = `Página ${pag} de ${totalPaginas}`;
  }
  if (prev) prev.disabled = pag <= 1;
  if (next) next.disabled = pag >= totalPaginas;
}

function obtenerFiltradasYOrdenadas() {
  return ordenarCuentas(cuentas.filter((c) => coincide(c)));
}

function render({ destacar = false } = {}) {
  const lista = porId('cuentasLista');
  const head = porId('cuentasListaHead');
  const vacio = porId('cuentasVacio');
  const wrap = porId('cuentasListaWrap');
  if (!lista) return;

  cerrarMenuFila({ devolverFoco: false });

  sincronizarFacetasUI();
  actualizarFacetas();
  renderChipsActivos();
  renderAvisoRevision();

  const filtradas = obtenerFiltradasYOrdenadas();
  const total = filtradas.length;
  const totalPaginas = Math.max(1, Math.ceil(total / tamanoPagina));
  if (paginaActual > totalPaginas) paginaActual = totalPaginas;
  if (paginaActual < 1) paginaActual = 1;

  const inicio = (paginaActual - 1) * tamanoPagina;
  const fin = Math.min(inicio + tamanoPagina, total);
  const visibles = filtradas.slice(inicio, fin);

  renderLoteBar(visibles);
  renderPaginacion(total, inicio, fin, paginaActual, totalPaginas);

  if (!visibles.length) {
    lista.innerHTML = '';
    if (head) head.hidden = true;
    if (wrap) wrap.setAttribute('data-vacio', 'true');
    if (vacio) {
      const hayFiltro = Boolean(
        filtro.texto.trim() || filtro.roles.size > 0 || filtro.sedes.size > 0 || filtro.estado,
      );
      vacio.innerHTML = cuentas.length
        ? `<p class="cuentas-vacio-titulo">Ninguna cuenta coincide con los filtros</p>
           <p class="cuentas-vacio-sub">Ajusta la búsqueda o limpia el filtro actual para ver todo el equipo.</p>
           ${hayFiltro ? '<button type="button" class="btn-action" id="btnLimpiarFiltros">Limpiar filtros</button>' : ''}`
        : `<p class="cuentas-vacio-titulo">Todavía no hay cuentas registradas</p>
           <p class="cuentas-vacio-sub">Crea la primera cuenta con el botón «Nueva cuenta».</p>`;
      vacio.hidden = false;
    }
    sincronizarCheckPagina();
    return;
  }

  if (vacio) {
    vacio.hidden = true;
    vacio.innerHTML = '';
  }
  if (wrap) wrap.removeAttribute('data-vacio');
  if (head) head.hidden = false;

  lista.innerHTML = visibles.map(filaHtml).join('');
  sincronizarCheckPagina();
  if (destacar) AnimationEngine.destacarCambio(lista);
}

async function cargar({ destacar = false } = {}) {
  const res = await pedir('/api/cuenta/admin', { method: 'GET' });
  if (!res.res.ok || !res.datos.ok) {
    throw new Error(res.datos.error || 'No se pudieron cargar las cuentas.');
  }
  actualId = String(res.datos.actualId || '');
  cuentas = Array.isArray(res.datos.cuentas) ? res.datos.cuentas : [];
  render({ destacar });
  guardarCache('cuentas', cuentas, { ttlMs: TTL.cuentas });
}

// --- Menú contextual accesible por fila ------------------------------------

function obtenerMenuFlotante() {
  let menu = porId('cuentaMenuFlotante');
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'cuentaMenuFlotante';
    menu.className = 'cuenta-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    document.body.appendChild(menu);
  }
  return menu;
}

function posicionarMenuFlotante(menu, trigger) {
  menu.style.top = '0px';
  menu.style.left = '0px';
  const trigRect = trigger.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();

  const espacioAbajo = window.innerHeight - trigRect.bottom;
  const abrirArriba = espacioAbajo < menuRect.height + 16 && trigRect.top > menuRect.height + 16;
  const top = abrirArriba
    ? Math.max(12, trigRect.top - menuRect.height - 6)
    : Math.min(window.innerHeight - menuRect.height - 12, trigRect.bottom + 6);
  const left = Math.max(
    12,
    Math.min(trigRect.right - menuRect.width, window.innerWidth - menuRect.width - 12),
  );

  menu.style.setProperty('--cuentas-menu-origin', abrirArriba ? 'bottom right' : 'top right');
  menu.style.top = `${Math.round(top)}px`;
  menu.style.left = `${Math.round(left)}px`;
}

function cerrarMenuFila({ devolverFoco = false } = {}) {
  const menu = porId('cuentaMenuFlotante');
  if (menu) menu.hidden = true;
  if (menuOrigenTrigger instanceof HTMLElement) {
    menuOrigenTrigger.setAttribute('aria-expanded', 'false');
    if (devolverFoco && document.contains(menuOrigenTrigger)) {
      menuOrigenTrigger.focus({ preventScroll: true });
    }
  }
  menuCuentaId = '';
  menuOrigenTrigger = null;
}

function abrirMenuFila(cuenta, trigger) {
  if (!cuenta || !trigger) return;
  if (menuOrigenTrigger === trigger && !porId('cuentaMenuFlotante')?.hidden) {
    cerrarMenuFila({ devolverFoco: true });
    return;
  }
  cerrarMenuFila({ devolverFoco: false });

  const esYo = Boolean(actualId && cuenta.id === actualId);
  const unSoloAdminActivo = cuenta.rol === 'admin' && cuenta.activo && adminsActivosCount() <= 1;
  const bloqueoEstado = esYo
    ? 'No puedes desactivar tu propia cuenta.'
    : unSoloAdminActivo
      ? 'Debe quedar al menos una administración activa.'
      : '';
  const bloqueoEliminar = motivoNoEliminable(cuenta);

  const menu = obtenerMenuFlotante();
  menu.setAttribute('aria-label', `Acciones para ${cuenta.nombre}`);
  menu.innerHTML = `
    <button type="button" class="cuenta-menu-item" role="menuitem" data-menu-accion="editar">
      ${iconHtml('accion.editar', { size: 15 })}
      <span>Editar datos</span>
    </button>
    <button type="button" class="cuenta-menu-item" role="menuitem" data-menu-accion="clave">
      ${iconHtml('seguridad.candado', { size: 15 })}
      <span>Reiniciar contraseña</span>
    </button>
    <button
      type="button"
      class="cuenta-menu-item"
      role="menuitem"
      data-menu-accion="estado"
      ${bloqueoEstado ? `disabled title="${escapar(bloqueoEstado)}"` : ''}
    >
      ${iconHtml(cuenta.activo ? 'accion.desactivar' : 'accion.reactivar', { size: 15 })}
      <span>${cuenta.activo ? 'Desactivar cuenta' : 'Reactivar cuenta'}</span>
    </button>
    <div class="cuenta-menu-sep" role="separator"></div>
    <button
      type="button"
      class="cuenta-menu-item cuenta-menu-item--danger"
      role="menuitem"
      data-menu-accion="eliminar"
      ${bloqueoEliminar ? `disabled title="${escapar(bloqueoEliminar)}"` : ''}
    >
      ${iconHtml('accion.eliminar', { size: 15 })}
      <span>Eliminar cuenta</span>
    </button>`;

  menuCuentaId = cuenta.id;
  menuOrigenTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');
  menu.hidden = false;
  posicionarMenuFlotante(menu, trigger);

  const primerItem = menu.querySelector('.cuenta-menu-item:not([disabled])');
  primerItem?.focus({ preventScroll: true });
}

function manejarTecladoMenuFila(evento, menu) {
  if (!menu || menu.hidden) return false;
  if (evento.key === 'Escape' || evento.key === 'Tab') {
    evento.preventDefault();
    evento.stopPropagation();
    cerrarMenuFila({ devolverFoco: true });
    return true;
  }

  const items = Array.from(menu.querySelectorAll('.cuenta-menu-item:not([disabled])'));
  if (!items.length) return false;
  const idx = items.indexOf(document.activeElement);

  if (evento.key === 'ArrowDown') {
    evento.preventDefault();
    items[(idx + 1) % items.length]?.focus();
    return true;
  }
  if (evento.key === 'ArrowUp') {
    evento.preventDefault();
    items[(idx - 1 + items.length) % items.length]?.focus();
    return true;
  }
  if (evento.key === 'Home') {
    evento.preventDefault();
    items[0]?.focus();
    return true;
  }
  if (evento.key === 'End') {
    evento.preventDefault();
    items[items.length - 1]?.focus();
    return true;
  }
  return false;
}

// --- Clave temporal y resguardo de copia ----------------------------------

function actualizarEstadoCopia(copiada, mensaje = '') {
  claveCopiada = Boolean(copiada);
  const estado = porId('claveCopiaEstado');
  const textoBoton = porId('btnCopiarClaveTexto');
  if (estado) {
    estado.classList.toggle('is-copied', claveCopiada);
    estado.textContent = mensaje || (claveCopiada
      ? 'Copiada al portapapeles. Compártela por un canal privado.'
      : 'Pendiente de copiar: no se volverá a mostrar después de cerrar.');
  }
  if (textoBoton) {
    textoBoton.textContent = claveCopiada ? 'Copiada' : 'Copiar';
  }
  const btn = porId('btnCopiarClave');
  if (btn) {
    btn.classList.toggle('is-copied', claveCopiada);
  }
}

function mostrarClave(titulo, usuarioEtiqueta, clave, origen = null, alCerrar = null) {
  alCerrarClave = typeof alCerrar === 'function' ? alCerrar : null;
  copiarClaveTemporal = String(clave || '');
  const elTitulo = porId('claveModalTitulo');
  const elUsuario = porId('claveModalUsuario');
  const elValor = porId('claveModalValor');
  if (elTitulo) elTitulo.textContent = titulo;
  if (elUsuario) elUsuario.textContent = usuarioEtiqueta;
  if (elValor) elValor.textContent = copiarClaveTemporal;
  actualizarEstadoCopia(false);
  abrirModal('cuentasClaveModal', origen);
}

async function copiarClaveAlPortapapeles() {
  if (!copiarClaveTemporal) return;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(copiarClaveTemporal);
      actualizarEstadoCopia(true);
      aviso('Copiada', 'La contraseña está en el portapapeles. Compártela por un canal privado.', 'info');
      return;
    }
  } catch {
    // Intenta el respaldo con área de selección temporal.
  }

  const area = document.createElement('textarea');
  area.value = copiarClaveTemporal;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.left = '-9999px';
  document.body.appendChild(area);
  area.select();
  let exito = false;
  try {
    exito = Boolean(document.execCommand?.('copy'));
  } catch {
    exito = false;
  } finally {
    area.remove();
  }

  if (exito) {
    actualizarEstadoCopia(true);
    aviso('Copiada', 'La contraseña está en el portapapeles. Compártela por un canal privado.', 'info');
    return;
  }

  const valorEl = porId('claveModalValor');
  if (valorEl && window.getSelection) {
    const rango = document.createRange();
    rango.selectNodeContents(valorEl);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(rango);
  }
  aviso('Selección lista', 'Presiona Ctrl+C para copiar la contraseña antes de cerrar.', 'warning');
}

// --- Acciones CRUD ---------------------------------------------------------

function reiniciarFormulario() {
  const form = porId('cuentasForm');
  if (form) form.reset();
  usuarioTocado = false;

  const rol = porId('ctaRol');
  if (rol) {
    rol.value = 'facilitadora';
    rol.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const globalEl = porId('ctaSedesGlobal');
  if (globalEl) globalEl.checked = false;

  limpiarErrorCampo('ctaNombre', 'ctaNombreError');
  limpiarErrorCampo('ctaUsuario', 'ctaUsuarioError');
  limpiarErrorCampo('ctaCorreo', 'ctaCorreoError');
  limpiarErrorCampo('ctaTelefono', 'ctaTelefonoError');
  mostrarErrorBloque(PICKER_CREATE, '');
  mostrarAlertaGeneral('ctaError', '');

  pintarSedesEnGrid('ctaSedes', []);
  sincronizarPickerSedes(PICKER_CREATE);
}

function enfocarPrimerErrorCrear(errores) {
  const orden = [
    ['nombre', 'ctaNombre'],
    ['usuario', 'ctaUsuario'],
    ['correo', 'ctaCorreo'],
    ['telefono', 'ctaTelefono'],
  ];
  for (const [clave, campoId] of orden) {
    if (errores[clave]) {
      porId(campoId)?.focus();
      return;
    }
  }
  if (errores.sedes) {
    const primerSede = porId('ctaSedes')?.querySelector('input:not(:disabled)') || porId('ctaSedesGlobal');
    primerSede?.focus();
  }
}

async function crearCuenta(evento) {
  evento.preventDefault();
  const boton = porId('btnCrearCuenta');
  mostrarAlertaGeneral('ctaError', '');

  limpiarErrorCampo('ctaNombre', 'ctaNombreError');
  limpiarErrorCampo('ctaUsuario', 'ctaUsuarioError');
  limpiarErrorCampo('ctaCorreo', 'ctaCorreoError');
  limpiarErrorCampo('ctaTelefono', 'ctaTelefonoError');
  mostrarErrorBloque(PICKER_CREATE, '');

  const seleccionSedes = leerSeleccionSedes(PICKER_CREATE);
  const validacion = validarFormularioCrearCuenta({
    nombre: porId('ctaNombre')?.value,
    usuario: porId('ctaUsuario')?.value,
    rol: seleccionSedes.rol,
    correo: porId('ctaCorreo')?.value,
    telefono: porId('ctaTelefono')?.value,
    sedes: seleccionSedes.sedesSeleccionadas,
    accesoGlobal: seleccionSedes.accesoGlobal,
    sedesDisponiblesCount: sedes.length,
  });

  if (!validacion.ok) {
    if (validacion.errores.nombre) marcarErrorCampo('ctaNombre', 'ctaNombreError', validacion.errores.nombre);
    if (validacion.errores.usuario) marcarErrorCampo('ctaUsuario', 'ctaUsuarioError', validacion.errores.usuario);
    if (validacion.errores.correo) marcarErrorCampo('ctaCorreo', 'ctaCorreoError', validacion.errores.correo);
    if (validacion.errores.telefono) marcarErrorCampo('ctaTelefono', 'ctaTelefonoError', validacion.errores.telefono);
    if (validacion.errores.sedes) mostrarErrorBloque(PICKER_CREATE, validacion.errores.sedes);
    enfocarPrimerErrorCrear(validacion.errores);
    return;
  }

  const original = boton?.textContent || '';
  if (boton) {
    boton.disabled = true;
    boton.textContent = 'Creando…';
  }

  try {
    const { datos: payload } = validacion;
    const { res, datos } = await pedir('/api/cuenta/admin', {
      method: 'POST',
      body: JSON.stringify({ accion: 'crear', ...payload }),
    });

    if (!res.ok || !datos.ok) {
      const msg = datos.error || 'No se pudo crear la cuenta.';
      const lower = msg.toLowerCase();
      if (lower.includes('usuario')) {
        marcarErrorCampo('ctaUsuario', 'ctaUsuarioError', msg);
        porId('ctaUsuario')?.focus();
      } else if (lower.includes('correo')) {
        marcarErrorCampo('ctaCorreo', 'ctaCorreoError', msg);
        porId('ctaCorreo')?.focus();
      } else if (lower.includes('teléfono') || lower.includes('telefono')) {
        marcarErrorCampo('ctaTelefono', 'ctaTelefonoError', msg);
        porId('ctaTelefono')?.focus();
      } else if (lower.includes('nombre')) {
        marcarErrorCampo('ctaNombre', 'ctaNombreError', msg);
        porId('ctaNombre')?.focus();
      } else {
        mostrarAlertaGeneral('ctaError', msg);
      }
      return;
    }

    const creada = datos.cuenta;
    const respaldoId = creada?.id || '';
    cerrarModal('cuentasModal');
    reiniciarFormulario();
    mostrarClave(
      'Cuenta creada',
      `${creada?.nombre || payload.nombre} (@${creada?.usuario || payload.usuario})`,
      datos.claveTemporal,
      porId('btnNuevaCuenta'),
    );
    if (respaldoId) focoModalRespaldoId = respaldoId;
    aviso('Cuenta creada', `${creada?.nombre || payload.nombre} ya puede ingresar.`);
    AnimationEngine.marcarCambio(creada?.id);
    await cargar({ destacar: true });
  } catch (err) {
    mostrarAlertaGeneral('ctaError', err?.message || 'No se pudo crear la cuenta.');
  } finally {
    if (boton) {
      boton.disabled = false;
      boton.textContent = original || 'Crear cuenta y generar clave';
    }
  }
}

function actualizarAvisoRolPermisos(cuenta) {
  const avisoRol = porId('permRolAviso');
  const rolSelect = porId('permRol');
  if (!avisoRol || !rolSelect || !cuenta) return;

  const esYo = Boolean(actualId && cuenta.id === actualId);
  const unicoAdmin = cuenta.rol === 'admin' && cuenta.activo && adminsActivosCount() <= 1;

  if (esYo) {
    avisoRol.textContent = 'No puedes cambiar tu propio rol desde esta pantalla.';
    avisoRol.hidden = false;
  } else if (unicoAdmin) {
    avisoRol.textContent = 'Es la única cuenta de administración activa: asigna otro administrador antes de cambiar su rol.';
    avisoRol.hidden = false;
  } else if (rolSelect.value !== cuenta.rol) {
    avisoRol.textContent = 'Cambiar el rol cerrará la sesión activa de esta cuenta para aplicar los nuevos permisos.';
    avisoRol.hidden = false;
  } else {
    avisoRol.hidden = true;
  }
}

function abrirPermisos(cuenta, origen = null) {
  cuentaPermisosId = cuenta.id;
  const sub = porId('permModalSub');
  if (sub) sub.textContent = `Configura el rol y alcance por sede de ${cuenta.nombre} (@${cuenta.usuario}).`;

  mostrarAlertaGeneral('permError', '');
  mostrarErrorBloque(PICKER_PERMISOS, '');

  const rolSelect = porId('permRol');
  const esYo = Boolean(actualId && cuenta.id === actualId);
  const unicoAdmin = cuenta.rol === 'admin' && cuenta.activo && adminsActivosCount() <= 1;
  if (rolSelect) {
    rolSelect.disabled = esYo || unicoAdmin;
    rolSelect.value = cuenta.rol;
    rolSelect.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const sedesCuenta = normalizarListaSedes(cuenta.sedes);
  pintarSedesEnGrid('permSedesLista', sedesCuenta);

  const globalEl = porId('permSedesGlobal');
  if (globalEl) {
    globalEl.checked = !esRolAlcanceGlobal(cuenta.rol) && sedesCuenta.length === 0;
  }

  actualizarAvisoRolPermisos(cuenta);
  sincronizarPickerSedes(PICKER_PERMISOS);
  abrirModal('cuentasPermisosModal', origen, cuenta.id);
}

async function guardarPermisos(evento) {
  evento.preventDefault();
  const cuenta = cuentas.find((c) => c.id === cuentaPermisosId);
  if (!cuenta) return;

  mostrarAlertaGeneral('permError', '');
  mostrarErrorBloque(PICKER_PERMISOS, '');

  const seleccion = leerSeleccionSedes(PICKER_PERMISOS);
  const permisos = validarPermisosCuenta({
    rol: seleccion.rol,
    sedes: seleccion.sedesSeleccionadas,
    accesoGlobal: seleccion.accesoGlobal,
    sedesDisponiblesCount: sedes.length,
  });

  if (!permisos.ok) {
    mostrarErrorBloque(PICKER_PERMISOS, permisos.error || 'Selecciona al menos una sede.');
    const primero = porId('permSedesLista')?.querySelector('input:not(:disabled)') || porId('permSedesGlobal');
    primero?.focus();
    return;
  }

  const sedesActuales = normalizarListaSedes(cuenta.sedes);
  const sedesNuevas = normalizarListaSedes(permisos.sedes);
  const cambioRol = seleccion.rol !== cuenta.rol;
  const cambioSedes = !arreglosIguales(sedesActuales, sedesNuevas);
  const activaAccesoGlobal =
    !esRolAlcanceGlobal(seleccion.rol) &&
    sedesNuevas.length === 0 &&
    (sedesActuales.length > 0 || esRolAlcanceGlobal(cuenta.rol));

  if (!cambioRol && !cambioSedes) {
    cerrarModal('cuentasPermisosModal');
    return;
  }

  const boton = porId('btnGuardarPermisos');
  if (cambioRol || activaAccesoGlobal) {
    const partes = [];
    if (cambioRol) {
      partes.push(
        `El rol de ${cuenta.nombre} pasará de ${ROLES[cuenta.rol] || cuenta.rol} a ${ROLES[seleccion.rol] || seleccion.rol} y se cerrará su sesión actual.`,
      );
    }
    if (activaAccesoGlobal) {
      partes.push(
        'Ley N.° 29733: activar acceso a todas las sedes otorgará visibilidad territorial completa, incluidas futuras sedes.',
      );
    }
    const confirmado = await confirmar({
      titulo: cambioRol ? 'Confirmar cambio de rol' : 'Confirmar acceso territorial global',
      mensaje: partes.join(' '),
      confirmar: cambioRol ? 'Guardar rol y permisos' : 'Confirmar acceso global',
      origen: boton,
    });
    if (!confirmado) return;
  }

  const original = boton?.textContent || '';
  if (boton) {
    boton.disabled = true;
    boton.textContent = 'Guardando…';
  }

  try {
    if (cambioRol) {
      const { res, datos } = await pedir('/api/cuenta/admin', {
        method: 'POST',
        body: JSON.stringify({ accion: 'rol', id: cuenta.id, rol: seleccion.rol }),
      });
      if (!res.ok || !datos.ok) {
        mostrarAlertaGeneral('permError', datos.error || 'No se pudo actualizar el rol.');
        return;
      }
    }

    if (cambioSedes) {
      const { res, datos } = await pedir('/api/cuenta/admin', {
        method: 'POST',
        body: JSON.stringify({ accion: 'sedes', id: cuenta.id, sedes: sedesNuevas }),
      });
      if (!res.ok || !datos.ok) {
        mostrarAlertaGeneral('permError', datos.error || 'No se pudieron actualizar las sedes.');
        return;
      }
    }

    cerrarModal('cuentasPermisosModal');
    aviso(
      'Permisos actualizados',
      cambioRol ? `${cuenta.nombre} deberá volver a ingresar.` : cuenta.nombre,
    );
    AnimationEngine.marcarCambio(cuenta.id);
    await cargar({ destacar: true });
  } catch (err) {
    mostrarAlertaGeneral('permError', err?.message || 'No se pudieron guardar los permisos.');
  } finally {
    if (boton) {
      boton.disabled = false;
      boton.textContent = original || 'Guardar cambios';
    }
  }
}

function abrirEditarDatos(cuenta, origen = null) {
  cuentaEditarId = cuenta.id;
  const sub = porId('editCuentaModalSub');
  if (sub) sub.textContent = `Actualiza los datos de identificación y contacto de ${cuenta.nombre} (@${cuenta.usuario}).`;

  limpiarErrorCampo('editNombre', 'editNombreError');
  limpiarErrorCampo('editUsuario', 'editUsuarioError');
  limpiarErrorCampo('editCorreo', 'editCorreoError');
  limpiarErrorCampo('editTelefono', 'editTelefonoError');
  mostrarAlertaGeneral('editCuentaError', '');

  if (porId('editNombre')) porId('editNombre').value = cuenta.nombre || '';
  if (porId('editUsuario')) porId('editUsuario').value = cuenta.usuario || '';
  if (porId('editCorreo')) porId('editCorreo').value = cuenta.correo || '';
  if (porId('editTelefono')) porId('editTelefono').value = cuenta.telefono || '';

  abrirModal('cuentasEditarModal', origen, cuenta.id);
}

async function guardarEditarDatos(evento) {
  evento.preventDefault();
  const cuenta = cuentas.find((c) => c.id === cuentaEditarId);
  if (!cuenta) return;

  mostrarAlertaGeneral('editCuentaError', '');
  limpiarErrorCampo('editNombre', 'editNombreError');
  limpiarErrorCampo('editUsuario', 'editUsuarioError');
  limpiarErrorCampo('editCorreo', 'editCorreoError');
  limpiarErrorCampo('editTelefono', 'editTelefonoError');

  const validacion = validarFormularioEditarCuenta({
    nombre: porId('editNombre')?.value,
    usuario: porId('editUsuario')?.value,
    correo: porId('editCorreo')?.value,
    telefono: porId('editTelefono')?.value,
  });

  if (!validacion.ok) {
    const { errores } = validacion;
    if (errores.nombre) marcarErrorCampo('editNombre', 'editNombreError', errores.nombre);
    if (errores.usuario) marcarErrorCampo('editUsuario', 'editUsuarioError', errores.usuario);
    if (errores.correo) marcarErrorCampo('editCorreo', 'editCorreoError', errores.correo);
    if (errores.telefono) marcarErrorCampo('editTelefono', 'editTelefonoError', errores.telefono);
    const primero = ['nombre', 'usuario', 'correo', 'telefono'].find((k) => errores[k]);
    if (primero) porId(`edit${primero.charAt(0).toUpperCase()}${primero.slice(1)}`)?.focus();
    return;
  }

  const { datos: payload } = validacion;
  const sinCambios =
    (cuenta.nombre || '') === payload.nombre &&
    (cuenta.usuario || '') === payload.usuario &&
    (cuenta.correo || '') === payload.correo &&
    (cuenta.telefono || '') === payload.telefono;

  if (sinCambios) {
    cerrarModal('cuentasEditarModal');
    return;
  }

  const boton = porId('btnGuardarEditarCuenta');
  const original = boton?.textContent || '';
  if (boton) {
    boton.disabled = true;
    boton.textContent = 'Guardando…';
  }

  try {
    const { res, datos } = await pedir('/api/cuenta/admin', {
      method: 'POST',
      body: JSON.stringify({ accion: 'editar', id: cuenta.id, ...payload }),
    });
    if (!res.ok || !datos.ok) {
      const msg = datos.error || 'No se pudieron guardar los datos.';
      const lower = msg.toLowerCase();
      if (lower.includes('usuario')) {
        marcarErrorCampo('editUsuario', 'editUsuarioError', msg);
        porId('editUsuario')?.focus();
      } else if (lower.includes('correo')) {
        marcarErrorCampo('editCorreo', 'editCorreoError', msg);
        porId('editCorreo')?.focus();
      } else if (lower.includes('teléfono') || lower.includes('telefono')) {
        marcarErrorCampo('editTelefono', 'editTelefonoError', msg);
        porId('editTelefono')?.focus();
      } else if (lower.includes('nombre')) {
        marcarErrorCampo('editNombre', 'editNombreError', msg);
        porId('editNombre')?.focus();
      } else {
        mostrarAlertaGeneral('editCuentaError', msg);
      }
      return;
    }

    cerrarModal('cuentasEditarModal');
    aviso('Datos actualizados', `${payload.nombre} (@${payload.usuario})`);
    AnimationEngine.marcarCambio(cuenta.id);
    await cargar({ destacar: true });
  } catch (err) {
    mostrarAlertaGeneral('editCuentaError', err?.message || 'No se pudieron guardar los datos.');
  } finally {
    if (boton) {
      boton.disabled = false;
      boton.textContent = original || 'Guardar datos';
    }
  }
}

async function cambiarEstado(cuenta, origen = null) {
  const desactivar = cuenta.activo;
  const confirmado = await confirmar({
    titulo: desactivar ? 'Desactivar cuenta' : 'Reactivar cuenta',
    mensaje: desactivar
      ? `${cuenta.nombre} dejará de poder ingresar y sus sesiones abiertas se cerrarán en el acto. Su historial se conserva.`
      : `${cuenta.nombre} podrá volver a ingresar con su contraseña vigente.`,
    confirmar: desactivar ? 'Desactivar cuenta' : 'Reactivar cuenta',
    peligro: desactivar,
    origen,
  });
  if (!confirmado) return;

  const { res, datos } = await pedir('/api/cuenta/admin', {
    method: 'POST',
    body: JSON.stringify({ accion: 'estado', id: cuenta.id, activo: !desactivar }),
  });
  if (!res.ok || !datos.ok) {
    aviso('No se pudo cambiar', datos.error || 'Intenta de nuevo.', 'danger');
    return;
  }
  aviso(desactivar ? 'Cuenta desactivada' : 'Cuenta reactivada', cuenta.nombre);
  AnimationEngine.marcarCambio(cuenta.id);
  await cargar({ destacar: true });
}

async function reiniciarClave(cuenta, origen = null, solicitudId = null) {
  const confirmado = await confirmar({
    titulo: 'Reiniciar contraseña',
    mensaje: `Se generará una nueva contraseña temporal para ${cuenta.nombre} y se cerrarán sus sesiones activas. La clave anterior dejará de funcionar.`,
    confirmar: 'Generar contraseña',
    peligro: true,
    origen,
  });
  if (!confirmado) return;

  const { res, datos } = await pedir('/api/cuenta/admin', {
    method: 'POST',
    body: JSON.stringify({ accion: 'clave', id: cuenta.id }),
  });
  if (!res.ok || !datos.ok) {
    aviso('No se pudo reiniciar', datos.error || 'Intenta de nuevo.', 'danger');
    return;
  }
  const alCerrar = solicitudId
    ? async () => {
        const entregada = await confirmar({
          titulo: '¿Entregaste la clave?',
          mensaje: 'Marca la solicitud como resuelta solo si ya la entregaste por un canal verificado.',
          confirmar: 'Sí, resolver',
          cancelar: 'Aún no',
          origen,
        });
        if (entregada) await cerrarSolicitudRecuperacion(solicitudId, 'resolver');
      }
    : null;
  mostrarClave(
    'Contraseña reiniciada',
    `${cuenta.nombre} (@${cuenta.usuario})`,
    datos.claveTemporal,
    origen,
    alCerrar,
  );
}

function enfocarFilaCercana(indicePrevio) {
  const filas = Array.from(document.querySelectorAll('#cuentasLista .cuenta-fila'));
  if (!filas.length) {
    porId('cuentasBuscar')?.focus({ preventScroll: true });
    return;
  }
  const objetivo = filas[Math.min(indicePrevio, filas.length - 1)];
  objetivo?.querySelector('.btn-row-permisos')?.focus({ preventScroll: true });
}

async function eliminarCuenta(cuenta, origen = null) {
  const bloqueo = motivoNoEliminable(cuenta);
  if (bloqueo) {
    aviso('No se puede eliminar', bloqueo, 'warning');
    return;
  }

  const visiblesAntes = cuentas.filter(coincide);
  const indicePrevio = Math.max(0, visiblesAntes.findIndex((c) => c.id === cuenta.id));

  const confirmado = await confirmar({
    titulo: 'Eliminar cuenta',
    mensaje: `Se eliminará definitivamente la cuenta de ${cuenta.nombre} (@${cuenta.usuario}). No podrá volver a ingresar y esta acción no se puede deshacer.`,
    confirmar: 'Eliminar cuenta',
    peligro: true,
    origen,
  });
  if (!confirmado) return;

  try {
    const { res, datos } = await pedir('/api/cuenta/admin', {
      method: 'POST',
      body: JSON.stringify({ accion: 'eliminar', id: cuenta.id }),
    });
    if (!res.ok || !datos.ok) {
      aviso('No se pudo eliminar', datos.error || 'Intenta de nuevo.', 'danger');
      return;
    }
    seleccionadas.delete(cuenta.id);
    aviso('Cuenta eliminada', `${cuenta.nombre} (@${cuenta.usuario})`);
    await cargar();
    if (filtro.estado === 'sospechosas' && !cuentasDetectadas().length) {
      restablecerFiltroEstado();
    }
    enfocarFilaCercana(indicePrevio);
  } catch (err) {
    aviso('No se pudo eliminar', err?.message || 'Intenta de nuevo.', 'danger');
  }
}

async function eliminarSeleccionadas(origen = null) {
  const porIdCuenta = new Map(cuentas.map((c) => [c.id, c]));
  const objetivoLista = [...seleccionadas]
    .map((id) => porIdCuenta.get(id))
    .filter((c) => c && puedeEliminar(c));

  if (!objetivoLista.length) {
    seleccionadas.clear();
    renderLoteBar();
    return;
  }

  const muestra = objetivoLista.slice(0, 5).map((c) => `@${c.usuario}`).join(', ');
  const extra = objetivoLista.length > 5 ? ` y ${objetivoLista.length - 5} más` : '';
  const confirmado = await confirmar({
    titulo: 'Eliminar cuentas seleccionadas',
    mensaje: `Se eliminarán definitivamente ${objetivoLista.length} cuenta(s): ${muestra}${extra}. Esta acción no se puede deshacer.`,
    confirmar: `Eliminar ${objetivoLista.length} cuenta(s)`,
    peligro: true,
    origen,
  });
  if (!confirmado) return;

  if (origen) origen.disabled = true;
  try {
    const { res, datos } = await pedir('/api/cuenta/admin', {
      method: 'POST',
      body: JSON.stringify({ accion: 'eliminar_lote', ids: objetivoLista.map((c) => c.id) }),
    });
    if (!res.ok || !datos.ok) {
      aviso('No se pudieron eliminar', datos.error || 'Intenta de nuevo.', 'danger');
      return;
    }
    for (const c of objetivoLista) seleccionadas.delete(c.id);
    const total = Array.isArray(datos.eliminadas) ? datos.eliminadas.length : objetivoLista.length;
    aviso('Cuentas eliminadas', `Se eliminaron ${total} cuenta(s).`);
    await cargar();
    if (filtro.estado === 'sospechosas' && !cuentasDetectadas().length) {
      restablecerFiltroEstado();
    }
    enfocarFilaCercana(0);
  } catch (err) {
    aviso('No se pudieron eliminar', err?.message || 'Intenta de nuevo.', 'danger');
  } finally {
    if (origen && document.contains(origen)) origen.disabled = false;
  }
}

async function cambiarEstadoLote(activo, origen = null) {
  const elegidas = cuentasSeleccionadasValidas().filter((c) => c.activo !== activo);
  if (!elegidas.length) return;

  if (!activo) {
    const adminsRestantes = cuentas.filter(
      (c) => c.rol === 'admin' && c.activo && !elegidas.some((e) => e.id === c.id),
    );
    if (!adminsRestantes.length) {
      aviso('No se puede desactivar', 'Debe quedar al menos una cuenta de administración activa.', 'warning');
      return;
    }
  }

  const muestra = elegidas.slice(0, 5).map((c) => `@${c.usuario}`).join(', ');
  const extra = elegidas.length > 5 ? ` y ${elegidas.length - 5} más` : '';
  const confirmado = await confirmar({
    titulo: activo ? 'Reactivar cuentas seleccionadas' : 'Desactivar cuentas seleccionadas',
    mensaje: activo
      ? `Se reactivarán ${elegidas.length} cuenta(s): ${muestra}${extra}.`
      : `Se desactivarán ${elegidas.length} cuenta(s) y se cerrarán sus sesiones abiertas: ${muestra}${extra}.`,
    confirmar: activo ? `Reactivar ${elegidas.length}` : `Desactivar ${elegidas.length}`,
    peligro: !activo,
    origen,
  });
  if (!confirmado) return;

  if (origen) origen.disabled = true;
  try {
    const { res, datos } = await pedir('/api/cuenta/admin', {
      method: 'POST',
      body: JSON.stringify({ accion: 'estado_lote', ids: elegidas.map((c) => c.id), activo }),
    });
    if (!res.ok || !datos.ok) {
      aviso('No se pudieron actualizar', datos.error || 'Intenta de nuevo.', 'danger');
      return;
    }
    const total = Array.isArray(datos.actualizadas) ? datos.actualizadas.length : elegidas.length;
    seleccionadas.clear();
    aviso(
      activo ? 'Cuentas reactivadas' : 'Cuentas desactivadas',
      `Se actualizaron ${total} cuenta(s).`,
    );
    await cargar({ destacar: true });
  } catch (err) {
    aviso('No se pudieron actualizar', err?.message || 'Intenta de nuevo.', 'danger');
  } finally {
    if (origen && document.contains(origen)) origen.disabled = false;
  }
}

function abrirLoteSedes(origen = null) {
  const operativas = cuentasSeleccionadasValidas().filter((c) => !esRolAlcanceGlobal(c.rol));
  if (!operativas.length) {
    aviso('Sin cuentas operativas', 'Administración y Trabajo social ya tienen acceso global.', 'info');
    return;
  }
  const sub = porId('loteSedesModalSub');
  if (sub) {
    const totalElegidas = cuentasSeleccionadasValidas().length;
    const omitidas = totalElegidas - operativas.length;
    sub.textContent = omitidas > 0
      ? `Se actualizarán ${operativas.length} cuenta(s) operativa(s); ${omitidas} con rol global no requieren sedes.`
      : `Se reemplazarán las sedes asignadas de ${operativas.length} cuenta(s) seleccionada(s).`;
  }
  mostrarAlertaGeneral('loteSedesFormError', '');
  mostrarErrorBloque(PICKER_LOTE_SEDES, '');
  const globalEl = porId('loteSedesGlobal');
  if (globalEl) globalEl.checked = false;
  pintarSedesEnGrid('loteSedesLista', []);
  sincronizarPickerSedes(PICKER_LOTE_SEDES);
  abrirModal('cuentasLoteSedesModal', origen);
}

async function guardarLoteSedes(evento) {
  evento.preventDefault();
  const operativas = cuentasSeleccionadasValidas().filter((c) => !esRolAlcanceGlobal(c.rol));
  if (!operativas.length) {
    cerrarModal('cuentasLoteSedesModal');
    return;
  }

  mostrarAlertaGeneral('loteSedesFormError', '');
  mostrarErrorBloque(PICKER_LOTE_SEDES, '');

  const seleccion = leerSeleccionSedes(PICKER_LOTE_SEDES);
  const validacion = validarPermisosCuenta({
    rol: 'facilitadora',
    sedes: seleccion.sedesSeleccionadas,
    accesoGlobal: seleccion.accesoGlobal,
    sedesDisponiblesCount: sedes.length,
  });

  if (!validacion.ok) {
    mostrarErrorBloque(PICKER_LOTE_SEDES, validacion.error || 'Selecciona al menos una sede.');
    return;
  }

  const boton = porId('btnGuardarLoteSedes');
  const original = boton?.textContent || '';
  if (boton) {
    boton.disabled = true;
    boton.textContent = 'Aplicando…';
  }

  try {
    const { res, datos } = await pedir('/api/cuenta/admin', {
      method: 'POST',
      body: JSON.stringify({
        accion: 'sedes_lote',
        ids: operativas.map((c) => c.id),
        sedes: validacion.sedes,
      }),
    });
    if (!res.ok || !datos.ok) {
      mostrarAlertaGeneral('loteSedesFormError', datos.error || 'No se pudieron actualizar las sedes.');
      return;
    }
    cerrarModal('cuentasLoteSedesModal');
    seleccionadas.clear();
    const total = Array.isArray(datos.actualizadas) ? datos.actualizadas.length : operativas.length;
    aviso('Sedes actualizadas', `Se aplicó el alcance territorial a ${total} cuenta(s).`);
    await cargar({ destacar: true });
  } catch (err) {
    mostrarAlertaGeneral('loteSedesFormError', err?.message || 'No se pudieron actualizar las sedes.');
  } finally {
    if (boton) {
      boton.disabled = false;
      boton.textContent = original || 'Aplicar sedes';
    }
  }
}

function restablecerFiltroEstado(valor = '') {
  filtro.estado = valor;
  paginaActual = 1;
  render();
}

function limpiarTodosLosFiltros() {
  filtro = { texto: '', roles: new Set(), sedes: new Set(), estado: '' };
  paginaActual = 1;
  const buscar = porId('cuentasBuscar');
  if (buscar) buscar.value = '';
  const btnClear = porId('btnCuentasSearchClear');
  if (btnClear) btnClear.style.display = 'none';
  render();
  buscar?.focus({ preventScroll: true });
}

function exportarCsv() {
  const lista = obtenerFiltradasYOrdenadas();
  if (!lista.length) {
    aviso('Sin registros', 'No hay cuentas en la vista actual para exportar.', 'warning');
    return;
  }

  const celda = (valor) => {
    let texto = String(valor ?? '');
    if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
    return `"${texto.replace(/"/g, '""')}"`;
  };

  confirmarDescarga({
    titulo: 'Exportar listado de cuentas',
    mensaje: `Se descargará un archivo CSV con ${lista.length} ${lista.length === 1 ? 'cuenta' : 'cuentas'} (sin contraseñas ni secretos).`,
    onConfirm: () => {
      const encabezados = ['Nombre', 'Usuario', 'Rol', 'Sedes', 'Estado', 'Correo', 'Teléfono', 'Clave pendiente', '2FA'];
      const filas = lista.map((c) => {
        const sedesTexto = esRolAlcanceGlobal(c.rol) || !normalizarListaSedes(c.sedes).length
          ? 'Todas las sedes'
          : normalizarListaSedes(c.sedes).map(nombreSede).join('; ');
        return [
          c.nombre,
          `@${c.usuario}`,
          ROLES[c.rol] || c.rol,
          sedesTexto,
          c.activo ? 'Activa' : 'Desactivada',
          c.correo || '',
          c.telefono || '',
          c.debeCambiarClave ? 'Sí' : 'No',
          c.totpActivo ? 'Activo' : 'No',
        ].map(celda).join(',');
      });
      const csv = '\uFEFF' + [encabezados.map(celda).join(','), ...filas].join('\r\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cuentas-pdi-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },
  });
}

// --- Delegación de eventos -------------------------------------------------

function alHacerClic(evento) {
  const objetivo = evento.target;
  if (!(objetivo instanceof Element)) return;

  const btnCerrar = objetivo.closest('[data-cerrar]');
  if (btnCerrar) {
    solicitarCierreModal(btnCerrar.getAttribute('data-cerrar'), btnCerrar);
    return;
  }

  if (objetivo.classList.contains('modal-backdrop') && objetivo.hasAttribute('data-cuentas-modal')) {
    solicitarCierreModal(objetivo.id, objetivo);
    return;
  }

  const menuItem = objetivo.closest('#cuentaMenuFlotante [data-menu-accion]');
  if (menuItem && !menuItem.hasAttribute('disabled')) {
    const accion = menuItem.getAttribute('data-menu-accion');
    const cuenta = cuentas.find((c) => c.id === menuCuentaId);
    const filaTrigger = menuOrigenTrigger;
    const respaldo = document.querySelector(
      `.cuenta-fila[data-id="${CSS.escape(menuCuentaId)}"] .btn-row-menu`,
    ) || filaTrigger;
    cerrarMenuFila({ devolverFoco: false });
    if (!cuenta) return;
    if (accion === 'editar') abrirEditarDatos(cuenta, respaldo);
    else if (accion === 'clave') reiniciarClave(cuenta, respaldo);
    else if (accion === 'estado') cambiarEstado(cuenta, respaldo);
    else if (accion === 'eliminar') eliminarCuenta(cuenta, respaldo);
    return;
  }

  if (!objetivo.closest('#cuentaMenuFlotante') && !objetivo.closest('[data-accion="menu-fila"]')) {
    cerrarMenuFila({ devolverFoco: false });
  }

  if (objetivo.closest('[data-accion="reintentar-sedes"]')) {
    cargarSedes({ forzar: true });
    return;
  }

  if (objetivo.closest('#btnRevisarPruebas')) {
    restablecerFiltroEstado(filtro.estado === 'sospechosas' ? '' : 'sospechosas');
    return;
  }

  const quitarChip = objetivo.closest('.padron-chip-remove[data-chip-tipo]');
  if (quitarChip) {
    const tipo = quitarChip.getAttribute('data-chip-tipo');
    const valor = quitarChip.getAttribute('data-chip-valor');
    if (tipo === 'rol') filtro.roles.delete(valor);
    else if (tipo === 'sede') filtro.sedes.delete(valor);
    else if (tipo === 'estado') filtro.estado = '';
    paginaActual = 1;
    render();
    return;
  }

  if (objetivo.closest('#btnLimpiarFiltros') || objetivo.closest('#btnLimpiarFiltrosChips')) {
    limpiarTodosLosFiltros();
    return;
  }

  const accionFila = objetivo.closest('#cuentasLista [data-accion]');
  if (accionFila) {
    const fila = accionFila.closest('.cuenta-fila');
    const cuenta = cuentas.find((c) => c.id === fila?.dataset.id);
    if (!cuenta) return;
    const accion = accionFila.getAttribute('data-accion');
    if (accion === 'permisos') abrirPermisos(cuenta, accionFila);
    else if (accion === 'menu-fila') abrirMenuFila(cuenta, accionFila);
  }
}

function alCambiar(evento) {
  const chkMaster = evento.target.closest?.('#chkCuentasSeleccionarPagina');
  if (chkMaster) {
    const lista = porId('cuentasLista');
    if (!lista) return;
    const marcar = chkMaster.checked;
    lista.querySelectorAll('input[data-seleccionar]:not(:disabled)').forEach((input) => {
      const id = input.getAttribute('data-seleccionar') || '';
      if (!id) return;
      if (marcar) seleccionadas.add(id);
      else seleccionadas.delete(id);
    });
    sincronizarChecks();
    renderLoteBar(obtenerFiltradasYOrdenadas().slice((paginaActual - 1) * tamanoPagina, paginaActual * tamanoPagina));
    return;
  }

  const check = evento.target.closest?.('#cuentasLista input[data-seleccionar]');
  if (!check) return;
  const id = check.getAttribute('data-seleccionar') || '';
  const cuenta = cuentas.find((c) => c.id === id);
  if (!cuenta || (actualId && cuenta.id === actualId)) {
    check.checked = false;
    return;
  }
  if (check.checked) seleccionadas.add(id);
  else seleccionadas.delete(id);
  sincronizarChecks();
  renderLoteBar(obtenerFiltradasYOrdenadas().slice((paginaActual - 1) * tamanoPagina, paginaActual * tamanoPagina));
}

function alTeclear(evento) {
  const menu = porId('cuentaMenuFlotante');
  if (menu && !menu.hidden && manejarTecladoMenuFila(evento, menu)) return;

  if (evento.key !== 'Tab') return;
  const abiertos = Array.from(document.querySelectorAll('[data-cuentas-modal].open'));
  const abierto = abiertos[abiertos.length - 1];
  if (!abierto) return;
  const caja = abierto.querySelector('.modal-box');
  if (!caja) return;
  const enfocables = Array.from(caja.querySelectorAll(SELECTOR_ENFOCABLES))
    .filter((el) => el.getClientRects().length > 0);
  if (!enfocables.length) return;
  const primero = enfocables[0];
  const ultimo = enfocables[enfocables.length - 1];
  if (evento.shiftKey && document.activeElement === primero) {
    evento.preventDefault();
    ultimo.focus();
  } else if (!evento.shiftKey && document.activeElement === ultimo) {
    evento.preventDefault();
    primero.focus();
  }
}

function enlazarCamposCrear() {
  porId('cuentasForm')?.addEventListener('submit', crearCuenta);

  porId('ctaNombre')?.addEventListener('input', (evento) => {
    limpiarErrorCampo('ctaNombre', 'ctaNombreError');
    if (usuarioTocado) return;
    const campo = porId('ctaUsuario');
    if (campo) campo.value = usuarioSugerido(evento.target.value);
    limpiarErrorCampo('ctaUsuario', 'ctaUsuarioError');
  });

  porId('ctaUsuario')?.addEventListener('input', () => {
    usuarioTocado = true;
    limpiarErrorCampo('ctaUsuario', 'ctaUsuarioError');
  });

  porId('ctaCorreo')?.addEventListener('input', () => limpiarErrorCampo('ctaCorreo', 'ctaCorreoError'));
  porId('ctaTelefono')?.addEventListener('input', () => limpiarErrorCampo('ctaTelefono', 'ctaTelefonoError'));

  porId('ctaRol')?.addEventListener('change', () => sincronizarPickerSedes(PICKER_CREATE));
  porId('ctaSedes')?.addEventListener('change', () => sincronizarPickerSedes(PICKER_CREATE));
  porId('ctaSedesGlobal')?.addEventListener('change', () => sincronizarPickerSedes(PICKER_CREATE));
  porId('btnCtaMarcarTodas')?.addEventListener('click', () => alternarTodasSedes(PICKER_CREATE));
}

function enlazarCamposPermisos() {
  porId('permForm')?.addEventListener('submit', guardarPermisos);
  porId('permRol')?.addEventListener('change', () => {
    const cuenta = cuentas.find((c) => c.id === cuentaPermisosId);
    actualizarAvisoRolPermisos(cuenta);
    sincronizarPickerSedes(PICKER_PERMISOS);
  });
  porId('permSedesLista')?.addEventListener('change', () => sincronizarPickerSedes(PICKER_PERMISOS));
  porId('permSedesGlobal')?.addEventListener('change', () => sincronizarPickerSedes(PICKER_PERMISOS));
  porId('btnPermMarcarTodas')?.addEventListener('click', () => alternarTodasSedes(PICKER_PERMISOS));
}

function enlazarCamposEditar() {
  porId('editCuentaForm')?.addEventListener('submit', guardarEditarDatos);
  porId('editNombre')?.addEventListener('input', () => limpiarErrorCampo('editNombre', 'editNombreError'));
  porId('editUsuario')?.addEventListener('input', () => limpiarErrorCampo('editUsuario', 'editUsuarioError'));
  porId('editCorreo')?.addEventListener('input', () => limpiarErrorCampo('editCorreo', 'editCorreoError'));
  porId('editTelefono')?.addEventListener('input', () => limpiarErrorCampo('editTelefono', 'editTelefonoError'));
}

function enlazarCamposLoteSedes() {
  porId('loteSedesForm')?.addEventListener('submit', guardarLoteSedes);
  porId('loteSedesLista')?.addEventListener('change', () => sincronizarPickerSedes(PICKER_LOTE_SEDES));
  porId('loteSedesGlobal')?.addEventListener('change', () => sincronizarPickerSedes(PICKER_LOTE_SEDES));
  porId('btnLoteMarcarTodas')?.addEventListener('click', () => alternarTodasSedes(PICKER_LOTE_SEDES));
}

function enlazarFiltrosYLote() {
  const buscar = porId('cuentasBuscar');
  const btnLimpiarBuscar = porId('btnCuentasSearchClear');
  const sincronizarLimpiarBuscar = () => {
    if (!btnLimpiarBuscar || !buscar) return;
    btnLimpiarBuscar.style.display = buscar.value.trim().length > 0 ? 'flex' : 'none';
  };
  sincronizarLimpiarBuscar();
  buscar?.addEventListener('input', () => {
    filtro.texto = buscar.value;
    sincronizarLimpiarBuscar();
    paginaActual = 1;
    clearTimeout(busquedaTimer);
    busquedaTimer = setTimeout(() => {
      render();
    }, 120);
  });
  btnLimpiarBuscar?.addEventListener('click', () => {
    clearTimeout(busquedaTimer);
    if (!buscar) return;
    buscar.value = '';
    filtro.texto = '';
    paginaActual = 1;
    sincronizarLimpiarBuscar();
    buscar.focus({ preventScroll: true });
    render();
  });

  porId('btnExportCuentasCSV')?.addEventListener('click', exportarCsv);

  porId('selectCuentasPageSize')?.addEventListener('change', (evento) => {
    const nuevo = Number(evento.target.value) || 20;
    tamanoPagina = Math.max(10, Math.min(50, nuevo));
    paginaActual = 1;
    render();
  });

  porId('btnCuentasPagePrev')?.addEventListener('click', () => {
    if (paginaActual <= 1) return;
    paginaActual -= 1;
    render();
  });

  porId('btnCuentasPageNext')?.addEventListener('click', () => {
    const total = obtenerFiltradasYOrdenadas().length;
    const totalPaginas = Math.max(1, Math.ceil(total / tamanoPagina));
    if (paginaActual >= totalPaginas) return;
    paginaActual += 1;
    render();
  });

  porId('btnLoteMarcarPruebas')?.addEventListener('click', () => {
    for (const c of cuentasDetectadas()) seleccionadas.add(c.id);
    sincronizarChecks();
    renderLoteBar(obtenerFiltradasYOrdenadas().slice((paginaActual - 1) * tamanoPagina, paginaActual * tamanoPagina));
  });

  porId('btnLoteSeleccionarPagina')?.addEventListener('click', () => {
    const paginaItems = obtenerFiltradasYOrdenadas().slice((paginaActual - 1) * tamanoPagina, paginaActual * tamanoPagina);
    for (const c of paginaItems) {
      if (!actualId || c.id !== actualId) seleccionadas.add(c.id);
    }
    sincronizarChecks();
    renderLoteBar(paginaItems);
  });

  porId('btnLoteLimpiar')?.addEventListener('click', () => {
    seleccionadas.clear();
    sincronizarChecks();
    renderLoteBar(obtenerFiltradasYOrdenadas().slice((paginaActual - 1) * tamanoPagina, paginaActual * tamanoPagina));
  });

  porId('btnLoteSalirRevision')?.addEventListener('click', () => {
    restablecerFiltroEstado('');
  });

  porId('btnLoteSedes')?.addEventListener('click', (evento) => {
    abrirLoteSedes(evento.currentTarget);
  });

  porId('btnLoteReactivar')?.addEventListener('click', (evento) => {
    cambiarEstadoLote(true, evento.currentTarget);
  });

  porId('btnLoteDesactivar')?.addEventListener('click', (evento) => {
    cambiarEstadoLote(false, evento.currentTarget);
  });

  porId('btnLoteEliminar')?.addEventListener('click', (evento) => {
    eliminarSeleccionadas(evento.currentTarget);
  });
}

function enlazar() {
  if (!documentoEnlazado) {
    documentoEnlazado = true;
    document.addEventListener('click', alHacerClic);
    document.addEventListener('change', alCambiar);
    document.addEventListener('keydown', alTeclear);
    window.addEventListener('resize', () => cerrarMenuFila({ devolverFoco: false }));
    window.addEventListener('scroll', () => cerrarMenuFila({ devolverFoco: false }), true);
  }

  sortMenuCtrl = initSortMenu({
    id: 'CuentasSort',
    onSelect: (valor) => {
      ordenActual = valor || 'nombre-asc';
      paginaActual = 1;
      sortMenuCtrl?.sync(ordenActual);
      render();
    },
  });
  sortMenuCtrl?.sync(ordenActual);

  if (cuerpoEnlazado === document.body) return;
  cuerpoEnlazado = document.body;

  // Mueve los drawers al <body> para evitar recortes u opacidad del contenedor
  // de carga, y vuelve a enganchar SheetController tras moverlos.
  document.querySelectorAll('[data-cuentas-modal]').forEach((modal) => {
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    setEstadoModalAbierto(modal, false);
  });
  iniciarSheets();

  porId('btnNuevaCuenta')?.addEventListener('click', (evento) => {
    reiniciarFormulario();
    abrirModal('cuentasModal', evento.currentTarget);
  });

  porId('btnCopiarClave')?.addEventListener('click', copiarClaveAlPortapapeles);
  porId('claveModalValor')?.addEventListener('copy', () => {
    actualizarEstadoCopia(true);
  });

  enlazarCamposCrear();
  enlazarCamposPermisos();
  enlazarCamposEditar();
  enlazarCamposLoteSedes();
  enlazarFiltrosYLote();
}

function fechaSolicitud(valor) {
  try {
    return new Date(valor).toLocaleString('es-PE', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function montarRecuperacion() {
  if (porId('cuentasRecuperacion')) return;
  const ancla = porId('cardCuentasSistema') || porId('cuentasListaWrap');
  if (!ancla || !ancla.parentElement) return;
  const seccion = document.createElement('section');
  seccion.id = 'cuentasRecuperacion';
  seccion.className = 'cuentas-recuperacion';
  seccion.hidden = true;
  seccion.setAttribute('aria-labelledby', 'cuentasRecTitulo');
  seccion.innerHTML = `
    <div class="cuentas-rec-head">
      <div>
        <h2 class="cuentas-rec-titulo" id="cuentasRecTitulo">Solicitudes de recuperación</h2>
        <p class="cuentas-rec-sub" id="cuentasRecSub"></p>
      </div>
      <button type="button" class="btn-action" id="btnRecActualizar">Actualizar</button>
    </div>
    <div class="cuentas-rec-lista" id="cuentasRecLista"></div>`;
  ancla.parentElement.insertBefore(seccion, ancla);

  porId('btnRecActualizar')?.addEventListener('click', () => cargarRecuperacion());
  porId('cuentasRecLista')?.addEventListener('click', (evento) => {
    const boton = evento.target.closest('[data-rec-accion]');
    if (!boton) return;
    const id = boton.getAttribute('data-rec-id') || '';
    const solicitud = solicitudesRecuperacion.find((s) => s.id === id);
    if (!solicitud) return;
    if (boton.getAttribute('data-rec-accion') === 'resolver') {
      const cuenta = cuentas.find((c) => c.usuario === solicitud.usuario && c.activo !== false);
      if (!cuenta) {
        aviso('Cuenta no encontrada', 'Descarta la solicitud o revisa el usuario.', 'warning');
        return;
      }
      reiniciarClave(cuenta, boton, solicitud.id);
    } else {
      descartarSolicitud(solicitud, boton);
    }
  });
}

function renderRecuperacion() {
  const seccion = porId('cuentasRecuperacion');
  const lista = porId('cuentasRecLista');
  const sub = porId('cuentasRecSub');
  if (!seccion || !lista) return;

  const total = solicitudesRecuperacion.length;
  if (!total) {
    seccion.hidden = true;
    lista.innerHTML = '';
    if (sub) sub.textContent = '';
    return;
  }

  seccion.hidden = false;
  if (sub) {
    sub.textContent = `${total} ${total === 1 ? 'solicitud pendiente' : 'solicitudes pendientes'} · verifica la identidad antes de restablecer.`;
  }

  lista.innerHTML = solicitudesRecuperacion.map((solicitud) => {
    const cuenta = cuentas.find((c) => c.usuario === solicitud.usuario && c.activo !== false);
    const id = escapar(solicitud.id);
    const usuario = escapar(solicitud.usuario);
    const codigo = escapar(solicitud.codigo || 'No disponible');
    const fecha = escapar(fechaSolicitud(solicitud.creado_el));
    const resolver = cuenta
      ? `<button type="button" class="btn-action" data-rec-accion="resolver" data-rec-id="${id}">Restablecer y resolver</button>`
      : '<span class="cuentas-rec-aviso">Cuenta no encontrada</span>';
    return `
      <div class="cuentas-rec-fila">
        <div class="cuentas-rec-dato">
          <b>${usuario}</b>
          <span>${fecha} · código ${codigo}</span>
        </div>
        <div class="cuentas-rec-acciones">
          ${resolver}
          <button type="button" class="btn-action" data-rec-accion="descartar" data-rec-id="${id}">Descartar</button>
        </div>
      </div>`;
  }).join('');
}

async function cargarRecuperacion() {
  const { res, datos } = await pedir('/api/cuenta/admin', {
    method: 'POST',
    body: JSON.stringify({ accion: 'recuperacion_listar' }),
  });
  if (!res.ok || !datos.ok) {
    solicitudesRecuperacion = [];
    renderRecuperacion();
    return;
  }
  solicitudesRecuperacion = Array.isArray(datos.solicitudes) ? datos.solicitudes : [];
  renderRecuperacion();
}

async function descartarSolicitud(solicitud, origen = null) {
  const confirmado = await confirmar({
    titulo: 'Descartar solicitud',
    mensaje: `Se cerrará la solicitud ${solicitud.codigo} de ${solicitud.usuario} sin restablecer la clave. La persona deberá volver a solicitarla.`,
    confirmar: 'Descartar',
    cancelar: 'Cancelar',
    peligro: true,
    origen,
  });
  if (!confirmado) return;
  await cerrarSolicitudRecuperacion(solicitud.id, 'descartar');
}

async function cerrarSolicitudRecuperacion(id, cierre) {
  const { res, datos } = await pedir('/api/cuenta/admin', {
    method: 'POST',
    body: JSON.stringify({
      accion: 'recuperacion_cerrar',
      id,
      cierre,
      motivo: cierre === 'descartar' ? 'descartada_por_admin' : '',
    }),
  });
  if (!res.ok || !datos.ok) {
    aviso('No se pudo cerrar', datos.error || 'Intenta de nuevo.', 'danger');
    return;
  }
  aviso(
    cierre === 'resolver' ? 'Solicitud resuelta' : 'Solicitud descartada',
    cierre === 'resolver'
      ? 'La clave temporal se entregó y el caso quedó cerrado.'
      : 'La solicitud se cerró sin restablecer la clave.',
  );
  await cargarRecuperacion();
  window.PDI?.Auth?.sincronizarSesion?.({ forzar: true });
}

async function iniciar() {
  enlazar();
  montarRecuperacion();

  const lista = porId('cuentasLista');
  if (!lista) return;

  if (!cuentas.length) {
    const cache = leerCache('cuentas', { ttlMs: TTL.cuentas });
    if (Array.isArray(cache) && cache.length) cuentas = cache;
  }
  if (cuentas.length) {
    render();
  } else {
    // Sin datos todavía: feedback inmediato en vez de un área en blanco mientras
    // llega la red (o la precarga por intención deja la caché lista).
    const vacio = porId('cuentasVacio');
    const head = porId('cuentasListaHead');
    if (head) head.hidden = true;
    if (vacio) {
      vacio.innerHTML = '<p class="cuentas-vacio-sub">Cargando cuentas…</p>';
      vacio.hidden = false;
    }
  }
  if (sedes.length) {
    pintarSedesEnGrid('ctaSedes', []);
    sincronizarPickerSedes(PICKER_CREATE);
  }

  const cargaRec = cargarRecuperacion().catch(() => {});
  try {
    await Promise.all([cargarSedes(), cargar()]);
  } catch (err) {
    if (cuentas.length) {
      aviso('No se pudieron actualizar las cuentas', 'Se muestra la última copia cargada.', 'warning');
    } else {
      const head = porId('cuentasListaHead');
      const vacio = porId('cuentasVacio');
      if (head) head.hidden = true;
      if (vacio) {
        vacio.innerHTML = `
          <p class="cuentas-vacio-titulo">No se pudieron cargar las cuentas</p>
          <p class="cuentas-vacio-sub">${escapar(err?.message || 'Revisa la conexión y vuelve a intentarlo.')}</p>
          <button type="button" class="btn-action" id="btnReintentarCuentas">Reintentar</button>`;
        vacio.hidden = false;
        porId('btnReintentarCuentas')?.addEventListener('click', () => {
          vacio.innerHTML = '<p class="cuentas-vacio-sub">Cargando cuentas…</p>';
          iniciar();
        });
      }
    }
  }

  try {
    await cargaRec;
  } catch {
    // La bandeja es complementaria: un fallo no debe tumbar la vista.
  }
}

function preSwap(doc, url) {
  if (!doc) return false;
  if (url) {
    try {
      const ruta = new URL(url, location.href).pathname.replace(/\/+$/, '') || '/';
      if (ruta !== '/cuentas') return false;
    } catch {
      return false;
    }
  }
  const lista = doc.getElementById('cuentasLista');
  if (!lista) return false;

  if (!cuentas.length) {
    const cache = leerCache('cuentas', { ttlMs: TTL.cuentas });
    if (Array.isArray(cache) && cache.length) cuentas = cache;
  }
  if (!sedes.length) {
    const enMemoria = SedeModel?.getAll?.() || [];
    if (Array.isArray(enMemoria) && enMemoria.length) sedes = enMemoria;
  }

  if (!cuentas.length) return false;

  const filtradas = obtenerFiltradasYOrdenadas();
  const total = filtradas.length;
  const totalPaginas = Math.max(1, Math.ceil(total / tamanoPagina));
  const pag = Math.min(Math.max(1, paginaActual), totalPaginas);
  const inicio = (pag - 1) * tamanoPagina;
  const fin = Math.min(inicio + tamanoPagina, total);
  const visibles = filtradas.slice(inicio, fin);

  const head = doc.getElementById('cuentasListaHead');
  const vacio = doc.getElementById('cuentasVacio');
  const wrap = doc.getElementById('cuentasListaWrap');

  if (vacio) {
    vacio.hidden = true;
    vacio.innerHTML = '';
  }
  if (wrap) wrap.removeAttribute('data-vacio');
  if (head) head.hidden = !visibles.length;

  renderPaginacion(total, inicio, fin, pag, totalPaginas, doc);
  lista.innerHTML = visibles.map(filaHtml).join('');
  return true;
}

function toggleMultiFiltro(conjunto, valor) {
  if (valor === 'all') {
    conjunto.clear();
  } else if (conjunto.has(valor)) {
    conjunto.delete(valor);
  } else {
    conjunto.add(valor);
  }
  paginaActual = 1;
  render();
}

export const CuentasView = { iniciar, cargar, preSwap };

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.CuentasView = CuentasView;
  window.toggleCuentasRol = (valor) => toggleMultiFiltro(filtro.roles, valor);
  window.toggleCuentasSede = (valor) => toggleMultiFiltro(filtro.sedes, valor);
  window.selectCuentasEstado = (valor) => {
    const val = valor === 'all' ? '' : valor;
    filtro.estado = filtro.estado === val ? '' : val;
    paginaActual = 1;
    render();
  };
  window.resetCuentasFilters = () => limpiarTodosLosFiltros();
}
