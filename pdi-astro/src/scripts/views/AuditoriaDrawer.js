import { escapar } from '../utils/HtmlHelper.js';
import {
  ETIQUETA_SEVERIDAD,
  formatearFechaAbsoluta,
  sedeDe,
} from '../utils/auditoriaFormato.js';

// ===========================================================================
//  PANEL DE DETALLE DE UN CAMBIO
// ===========================================================================
//  Un solo panel para escritorio y móvil. Se abre desde el ojo de la fila,
//  no expandiendo la tabla: el detalle no desplaza las filas ni obliga a
//  recorrer la misma información dos veces.
//
//  Accesibilidad: role=dialog + aria-modal, foco atrapado mientras está
//  abierto, Escape cierra y el foco vuelve al botón que lo abrió.
// ===========================================================================

let disparadorPrevio = null;
let abierto = false;

function el(id) {
  return document.getElementById(id);
}

function pintarAutor(evento) {
  const partes = [escapar(evento.autor.nombre)];
  if (evento.autor.usuario) partes.push(`<span class="audit-drawer-muted">@${escapar(evento.autor.usuario)}</span>`);
  if (evento.autor.rol) partes.push(`<span class="audit-drawer-muted">${escapar(evento.autor.rol)}</span>`);
  return partes.join(' · ');
}

function pintarEntidad(evento) {
  const etiqueta = evento.entidad.etiqueta || evento.entidad.id;
  if (!etiqueta) return 'Sin entidad asociada';
  const esExpediente = /^PDI-/.test(evento.entidad.id) || evento.entidad.tipo === 'beneficiario';
  if (esExpediente && typeof window.openExpedienteByCodigo === 'function') {
    return `<button type="button" class="audit-entity-link" data-expediente="${escapar(evento.entidad.id)}">
      ${escapar(etiqueta)} <span aria-hidden="true">→</span>
    </button>`;
  }
  return escapar(etiqueta);
}

const TIPO_ENTIDAD = {
  cuenta: 'Cuenta',
  beneficiario: 'Usuario',
  colaborador: 'Colaborador',
  voluntario: 'Voluntario',
  sede: 'Sede',
  sistema: '',
};

function pintarRegistro(evento) {
  const etiqueta = pintarEntidad(evento);
  const tipo = TIPO_ENTIDAD[evento.entidad.tipo] || '';
  const sufijo = tipo && tipo !== evento.entidad.etiqueta
    ? ` <span class="audit-drawer-muted">· ${escapar(tipo)}</span>`
    : '';
  return `${etiqueta}${sufijo}`;
}

function pintarCambios(cambios) {
  if (!Array.isArray(cambios) || !cambios.length) {
    return '<p class="audit-drawer-empty">Sin cambios de valores en este evento.</p>';
  }
  return `
    <table class="audit-diff-table-inner audit-diff-tecnica">
      <colgroup><col><col><col></colgroup>
      <thead>
        <tr>
          <th scope="col">Campo</th>
          <th scope="col">Antes</th>
          <th scope="col">Después</th>
        </tr>
      </thead>
      <tbody>
        ${cambios.map((cambio) => `
          <tr>
            <td class="diff-campo">${escapar(cambio.etiqueta || cambio.campo || 'Campo')}</td>
            <td class="diff-antes">${escapar(cambio.antes === '' ? '(vacío)' : cambio.antes)}</td>
            <td class="diff-despues">${escapar(cambio.despues === '' ? '(vacío)' : cambio.despues)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function enfocables(panel) {
  return [...panel.querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
  )].filter((nodo) => !nodo.disabled && nodo.offsetParent !== null);
}

function alTeclear(ev) {
  if (!abierto || ev.key !== 'Tab') return;
  const panel = document.querySelector('#auditDrawer .modal-box');
  if (!panel) return;
  const lista = enfocables(panel);
  if (!lista.length) return;
  const primero = lista[0];
  const ultimo = lista[lista.length - 1];
  if (ev.shiftKey && document.activeElement === primero) {
    ev.preventDefault();
    ultimo.focus();
  } else if (!ev.shiftKey && document.activeElement === ultimo) {
    ev.preventDefault();
    primero.focus();
  }
}

export const AuditoriaDrawer = {
  abrir(evento, disparador = null) {
    const shell = el('auditDrawer');
    const panel = shell?.querySelector('.modal-box');
    if (!shell || !panel || !evento) return;

    disparadorPrevio = disparador || document.activeElement;

    const severidad = ETIQUETA_SEVERIDAD[evento.severidad] || 'Sin clasificar';
    const marca = el('auditDrawerSeverity');
    if (marca) {
      marca.textContent = severidad;
      const clase = evento.severidad === 'sin_clasificar' ? 'sinclasificar' : evento.severidad;
      marca.className = `audit-drawer-severity sev-${clase}`;
    }
    if (el('auditDrawerTitle')) el('auditDrawerTitle').textContent = evento.titulo;
    if (el('auditDrawerWhen')) {
      el('auditDrawerWhen').textContent = `${formatearFechaAbsoluta(evento.iso)} · Lima`;
    }
    if (el('auditDrawerAuthor')) el('auditDrawerAuthor').innerHTML = pintarAutor(evento);
    if (el('auditDrawerRegistro')) el('auditDrawerRegistro').innerHTML = pintarRegistro(evento);
    if (el('auditDrawerModulo')) el('auditDrawerModulo').textContent = evento.modulo;
    if (el('auditDrawerSede')) el('auditDrawerSede').textContent = sedeDe(evento);
    const narrativa = evento.detalle && evento.detalle !== evento.resumen
      ? evento.detalle
      : evento.resumen;
    if (el('auditDrawerSummary')) el('auditDrawerSummary').textContent = narrativa || 'Sin descripción adicional.';
    if (el('auditDrawerChanges')) el('auditDrawerChanges').innerHTML = pintarCambios(evento.cambios);

    shell.removeAttribute('inert');
    shell.setAttribute('aria-hidden', 'false');
    shell.classList.add('open');
    abierto = true;
    document.removeEventListener('keydown', alTeclear, true);
    document.addEventListener('keydown', alTeclear, true);

    const cerrar = el('btnAuditDrawerClose');
    window.requestAnimationFrame(() => {
      if (cerrar && cerrar.offsetParent !== null) cerrar.focus();
      else panel.focus();
    });
  },

  cerrar() {
    const shell = el('auditDrawer');
    if (!shell) return;
    shell.setAttribute('aria-hidden', 'true');
    shell.setAttribute('inert', '');
    shell.classList.remove('open');
    abierto = false;
    document.removeEventListener('keydown', alTeclear, true);
    // Al cambiar de vista el disparador ya no existe: devolverle el foco
    // dejaría el foco en un nodo suelto y el teclado sin destino.
    if (disparadorPrevio?.isConnected && typeof disparadorPrevio.focus === 'function') {
      disparadorPrevio.focus();
    }
    disparadorPrevio = null;
  },
};

// El panel vive en los modales globales, que persisten entre páginas: si se
// navega con él abierto, el velo seguiría tapando la vista nueva.
document.addEventListener('astro:before-swap', () => {
  if (abierto) AuditoriaDrawer.cerrar();
});

// Delegación del enlace al expediente: el panel se rellena con HTML, así que
// un listener fijo evita volver a engancharlo en cada apertura.
document.addEventListener('click', (ev) => {
  const enlace = ev.target.closest?.('[data-expediente]');
  if (!enlace) return;
  const codigo = enlace.getAttribute('data-expediente');
  if (codigo && typeof window.openExpedienteByCodigo === 'function') {
    window.openExpedienteByCodigo(codigo);
  }
});

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.AuditoriaDrawer = AuditoriaDrawer;
}
