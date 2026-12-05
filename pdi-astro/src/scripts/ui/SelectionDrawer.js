// ===========================================================================
//  DRAWER DE SELECCIÓN
// ===========================================================================
//  Un solo patrón para elegir personas, sedes, temáticas o acciones: el
//  disparador .vol-picker-trigger abre un drawer con búsqueda y lista. Es el
//  mismo gesto que ya usan las sesiones de Voluntariados.
//
//  El <select> real sigue oculto en el formulario: los guardados existentes
//  leen sus selectedOptions igual que antes.
// ===========================================================================
import { iconHtml } from '../../data/iconos.js';
import { normalizarTexto } from '../utils/texto.js';
import { escapar } from '../utils/HtmlHelper.js';

const ID_DRAWER = 'pdiSelectionDrawer';
let drawer = null;
let selectActual = null;
let triggerActual = null;
let opciones = [];
let seleccion = new Set();
let valorUnico = '';
let single = false;
let refs = {};

const crearDrawer = () => {
  if (drawer) return drawer;
  const host = document.createElement('div');
  host.innerHTML = `
    <div class="modal-backdrop drawer" id="${ID_DRAWER}" inert aria-hidden="true">
      <div class="modal-box drawer-box drawer-narrow" tabindex="-1">
        <div class="modal-header">
          <div>
            <h2 class="vol-drawer-title" id="pdiPickerTitulo">Seleccionar</h2>
            <p class="vol-drawer-sub" id="pdiPickerSub"></p>
          </div>
          <button type="button" class="btn-close-modal" id="pdiPickerCerrar" aria-label="Cerrar selección">
            ${iconHtml('accion.cerrar', { size: 18 })}
          </button>
        </div>
        <div class="modal-body selector-body">
          <input type="search" id="pdiPickerBuscar" class="form-control" placeholder="Buscar..." autocomplete="off" aria-label="Buscar opción">
          <div class="selector-lista" id="pdiPickerLista" role="group" aria-label="Opciones disponibles"></div>
          <p class="selector-vacio" id="pdiPickerVacio" hidden>Sin coincidencias.</p>
        </div>
        <div class="modal-footer selector-footer">
          <span class="selector-conteo" id="pdiPickerConteo" aria-live="polite">Sin selección</span>
          <button type="button" class="btn-action btn-secondary" id="pdiPickerLimpiar" hidden>Limpiar</button>
          <button type="button" class="btn-action btn-secondary" id="pdiPickerCancelar">Cancelar</button>
          <button type="button" class="btn-action primary" id="pdiPickerAplicar">Listo</button>
        </div>
      </div>
    </div>`;
  drawer = host.firstElementChild;
  document.body.append(drawer);
  refs = {
    titulo: drawer.querySelector('#pdiPickerTitulo'),
    sub: drawer.querySelector('#pdiPickerSub'),
    buscar: drawer.querySelector('#pdiPickerBuscar'),
    lista: drawer.querySelector('#pdiPickerLista'),
    vacio: drawer.querySelector('#pdiPickerVacio'),
    conteo: drawer.querySelector('#pdiPickerConteo'),
    limpiar: drawer.querySelector('#pdiPickerLimpiar'),
    aplicar: drawer.querySelector('#pdiPickerAplicar'),
  };
  return drawer;
};

const resumen = (select) => {
  const elegidas = [...select.selectedOptions].filter((opcion) => opcion.value !== '');
  if (select.multiple) {
    if (!elegidas.length) return select.dataset.placeholder || 'Selecciona...';
    if (elegidas.length === 1) return elegidas[0].textContent.trim();
    return `${elegidas.length} seleccionadas`;
  }
  return elegidas[0]?.textContent.trim() || select.dataset.placeholder || 'Selecciona...';
};

const refrescar = (idOrSelect) => {
  const select = typeof idOrSelect === 'string'
    ? document.getElementById(idOrSelect)
    : idOrSelect;
  if (!select?.id) return;
  const trigger = document.querySelector(`[data-picker-trigger="${CSS.escape(select.id)}"]`);
  const valor = trigger?.querySelector('[data-picker-resumen]');
  if (valor) valor.textContent = resumen(select);
};

const refrescarTodos = () => {
  document.querySelectorAll('[data-picker-trigger]').forEach((trigger) => {
    const select = document.getElementById(trigger.dataset.pickerTrigger || '');
    if (select) refrescar(select);
  });
};

const contar = () => {
  if (!refs.conteo) return;
  if (single) {
    const opcion = opciones.find((o) => o.value === valorUnico);
    refs.conteo.textContent = opcion?.titulo || 'Sin selección';
  } else {
    refs.conteo.textContent = seleccion.size
      ? `${seleccion.size} ${seleccion.size === 1 ? 'seleccionada' : 'seleccionadas'}`
      : 'Sin selección';
  }
  if (refs.limpiar) refs.limpiar.hidden = single ? !valorUnico : seleccion.size === 0;
};

const render = (texto = '') => {
  if (!refs.lista) return;
  const q = normalizarTexto(texto);
  const visibles = opciones.filter((opcion) => !q
    || normalizarTexto(`${opcion.titulo} ${opcion.meta}`).includes(q));

  refs.lista.innerHTML = visibles.map((opcion) => {
    const activo = single ? valorUnico === opcion.value : seleccion.has(opcion.value);
    return `<label class="selector-item${activo ? ' is-selected' : ''}">
      <input type="${single ? 'radio' : 'checkbox'}"
        ${single ? 'name="pdiPickerUnico"' : ''}
        data-picker-value="${escapar(opcion.value)}" ${activo ? 'checked' : ''}>
      <span class="selector-item-main">
        <strong>${escapar(opcion.titulo)}</strong>
        ${opcion.meta ? `<span>${escapar(opcion.meta)}</span>` : ''}
      </span>
    </label>`;
  }).join('');
  if (refs.vacio) refs.vacio.hidden = visibles.length > 0;
  contar();
};

const cerrar = () => {
  if (!drawer) return;
  drawer.classList.remove('open');
  drawer.setAttribute('inert', '');
  drawer.setAttribute('aria-hidden', 'true');
  const disparador = triggerActual;
  triggerActual = null;
  selectActual = null;
  if (disparador?.isConnected) disparador.focus({ preventScroll: true });
};

const aplicar = () => {
  if (!selectActual) return;
  for (const opcion of selectActual.options) {
    if (!opcion.value) continue;
    opcion.selected = single ? opcion.value === valorUnico : seleccion.has(opcion.value);
  }
  selectActual.dispatchEvent(new Event('change', { bubbles: true }));
  refrescar(selectActual);
  cerrar();
};

const abrir = (trigger) => {
  const select = document.getElementById(trigger.dataset.pickerTrigger || '');
  if (!select) return;
  crearDrawer();
  selectActual = select;
  triggerActual = trigger;
  single = !select.multiple;
  seleccion = new Set([...select.selectedOptions].map((o) => o.value).filter(Boolean));
  valorUnico = single ? (select.value || '') : '';
  opciones = [...select.options]
    .filter((opcion) => opcion.value !== '' && !opcion.disabled)
    .map((opcion) => {
      const partes = opcion.textContent.trim().split(' · ');
      return {
        value: opcion.value,
        titulo: partes.shift() || opcion.textContent.trim(),
        meta: partes.join(' · '),
      };
    });

  refs.titulo.textContent = select.dataset.pickerTitle || 'Seleccionar';
  refs.sub.textContent = select.dataset.pickerSubtitle || '';
  refs.buscar.value = '';
  refs.buscar.placeholder = select.dataset.pickerSearch || 'Buscar...';
  render('');
  drawer.removeAttribute('inert');
  drawer.setAttribute('aria-hidden', 'false');
  drawer.classList.add('open');
  requestAnimationFrame(() => refs.buscar?.focus({ preventScroll: true }));
};

export const initSelectionDrawer = () => {
  crearDrawer();
  refrescarTodos();

  document.addEventListener('click', (evento) => {
    const trigger = evento.target.closest?.('[data-picker-trigger]');
    if (trigger) {
      evento.preventDefault();
      abrir(trigger);
      return;
    }
    if (!drawer) return;
    if (evento.target === drawer) { cerrar(); return; }
    if (evento.target.closest?.('#pdiPickerCancelar, #pdiPickerCerrar')) { cerrar(); return; }
    if (evento.target.closest?.('#pdiPickerLimpiar')) {
      seleccion.clear();
      valorUnico = '';
      render(refs.buscar?.value || '');
      refs.buscar?.focus();
      return;
    }
    if (evento.target.closest?.('#pdiPickerAplicar')) aplicar();
  });

  document.addEventListener('change', (evento) => {
    if (evento.target.closest?.('#pdiPickerLista')) {
      const input = evento.target;
      if (!input?.matches?.('input[data-picker-value]')) return;
      const valor = input.dataset.pickerValue || '';
      if (single) {
        valorUnico = valor;
        // El navegador desmarca el radio anterior: hay que apagar también su
        // fila. Antes solo se encendía la nueva y se acumulaban los brillos.
        refs.lista.querySelectorAll('.selector-item').forEach((item) => {
          const radio = item.querySelector('input[data-picker-value]');
          item.classList.toggle('is-selected', Boolean(radio?.checked));
        });
      } else if (input.checked) {
        seleccion.add(valor);
        input.closest('.selector-item')?.classList.add('is-selected');
      } else {
        seleccion.delete(valor);
        input.closest('.selector-item')?.classList.remove('is-selected');
      }
      contar();
      return;
    }
    if (evento.target.matches?.('select[data-pdi-select="native"]')) {
      refrescar(evento.target);
    }
  });

  document.addEventListener('input', (evento) => {
    if (evento.target.id === 'pdiPickerBuscar') render(evento.target.value);
  });

  document.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape' && drawer?.classList.contains('open')) {
      evento.preventDefault();
      cerrar();
    }
  });

  document.addEventListener('reset', (evento) => {
    if (!(evento.target instanceof HTMLFormElement)) return;
    queueMicrotask(refrescarTodos);
  });

  document.addEventListener('astro:page-load', refrescarTodos);
  window.PDI = window.PDI || {};
  window.PDI.SelectionDrawer = { refresh: refrescar, refreshAll: refrescarTodos };
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initSelectionDrawer);
  else initSelectionDrawer();
}
