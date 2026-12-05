// ===========================================================================
//  Selects nativos -> dropdown propio
// ===========================================================================
//  Mejora progresiva: el <select> original sigue en el DOM (con su id, name,
//  value, required y disabled), pero se oculta visualmente y se sustituye por
//  un botón + listbox con el lenguaje del sistema. Asi los formularios, los
//  getElementById(id).value y los onchange existentes siguen funcionando.
//
//  El menu se reconstruye al abrir, de modo que las opciones que llena el JS
//  (sedes, grados, tematicas...) aparecen sin volver a inicializar nada.
// ===========================================================================

import { iconHtml } from '../../data/iconos.js';
import { normalizarTexto } from '../utils/texto.js';

const MARCA = 'data-pdi-select';
const CLASE_WRAP = 'pdi-select';
const CLASE_ABIERTO = 'is-open';

const esMejorable = (select) => {
  if (!(select instanceof HTMLSelectElement)) return false;
  // Los <select multiple> se convierten en el mismo disparador con casillas:
  // un solo lenguaje para elegir uno o varios valores.
  if (select.size && select.size > 1) return false;
  if (select.dataset.pdiSelect === 'native') return false;
  return !select.hasAttribute(MARCA);
};

const etiquetaVisible = (select) => {
  if (select.multiple) {
    const elegidas = [...select.selectedOptions].filter((opcion) => opcion.value !== '');
    if (!elegidas.length) return select.dataset.placeholder || '';
    if (elegidas.length === 1) return elegidas[0].textContent.trim();
    return `${elegidas.length} seleccionadas`;
  }
  const opcion = select.selectedOptions && select.selectedOptions[0];
  return opcion && opcion.textContent.trim() ? opcion.textContent.trim() : '';
};

const textoDeLabel = (select) => {
  if (!select.id) return '';
  const label = document.querySelector(`label[for="${CSS.escape(select.id)}"]`);
  return label ? label.textContent.trim() : '';
};

const crearTrigger = (select) => {
  const boton = document.createElement('button');
  boton.type = 'button';
  // No copiar `pdi-select-native`: es la clase que oculta al select original.
  const clases = [...select.classList].filter((clase) => clase !== 'pdi-select-native').join(' ');
  boton.className = `pdi-select-trigger ${clases}`.trim();
  boton.id = `${select.id || 'pdi-select'}-trigger`;
  boton.setAttribute('aria-haspopup', 'listbox');
  boton.setAttribute('aria-expanded', 'false');

  const ariaLabel = select.getAttribute('aria-label') || textoDeLabel(select);
  if (ariaLabel) {
    // El nombre accesible incluye el valor visible. Sin esto, el boton dice
    // "Filtrar por sede" y muestra "Todas las sedes": axe lo marca como
    // label-content-name-mismatch y el dictado no encuentra el texto.
    boton.dataset.pdiLabel = ariaLabel;
    boton.setAttribute('aria-label', `${ariaLabel}: ${etiquetaVisible(select) || 'Selecciona…'}`);
  }
  if (select.disabled) boton.disabled = true;

  // Conserva la geometria que el select tenia por estilo en linea.
  const estilo = select.getAttribute('style');
  if (estilo) {
    boton.style.cssText = estilo;
    boton.style.paddingRight = '32px';
  }

  const valor = document.createElement('span');
  valor.className = 'pdi-select-value';
  valor.textContent = etiquetaVisible(select) || 'Selecciona…';

  const caret = document.createElement('span');
  caret.className = 'pdi-select-caret';
  caret.setAttribute('aria-hidden', 'true');
  caret.innerHTML = iconHtml('nav.desplegar', { size: 12 });

  boton.append(valor, caret);
  return boton;
};

const construirMenu = (select, menu) => {
  menu.textContent = '';
  let contenedor = menu;
  let grupoActual = null;

  // Las listas largas (personas del sistema) necesitan buscar sin recorrer
  // decenas de opciones. Solo aparece cuando de verdad hay muchas.
  const muchas = select.options.length > 8;
  if (muchas) {
    const buscador = document.createElement('input');
    buscador.type = 'search';
    buscador.className = 'pdi-select-search';
    buscador.placeholder = 'Buscar...';
    buscador.setAttribute('aria-label', 'Buscar opción');
    buscador.addEventListener('input', () => {
      const q = normalizarTexto(buscador.value);
      menu.querySelectorAll('.pdi-select-option').forEach((item) => {
        item.hidden = Boolean(q) && !normalizarTexto(item.textContent).includes(q);
      });
      menu.querySelectorAll('.pdi-select-group').forEach((grupo) => {
        grupo.hidden = ![...grupo.querySelectorAll('.pdi-select-option')].some((item) => !item.hidden);
      });
    });
    menu.append(buscador);
  }

  [...select.options].forEach((opcion, indice) => {
    if (opcion.hidden) return;
    // El select puede agrupar con <optgroup>. El listbox conserva esa
    // jerarquia: un role="group" con su etiqueta visible, en vez de aplanar
    // las opciones y perder el contexto ("Distrito" / "Sedes Parroquiales").
    const grupo = opcion.parentElement instanceof HTMLOptGroupElement ? opcion.parentElement : null;
    if (grupo !== grupoActual) {
      grupoActual = grupo;
      if (grupo) {
        contenedor = document.createElement('div');
        contenedor.className = 'pdi-select-group';
        contenedor.setAttribute('role', 'group');
        contenedor.setAttribute('aria-label', grupo.label);
        const etiqueta = document.createElement('div');
        etiqueta.className = 'pdi-select-group-label';
        etiqueta.setAttribute('aria-hidden', 'true');
        etiqueta.textContent = grupo.label;
        contenedor.append(etiqueta);
        menu.append(contenedor);
      } else {
        contenedor = menu;
      }
    }
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'pdi-select-option';
    item.dataset.indice = String(indice);
    item.setAttribute('role', 'option');
    if (select.multiple) {
      const marca = document.createElement('span');
      marca.className = 'pdi-select-check';
      marca.setAttribute('aria-hidden', 'true');
      const texto = document.createElement('span');
      texto.className = 'pdi-select-option-text';
      texto.textContent = opcion.textContent.trim();
      item.append(marca, texto);
    } else {
      item.textContent = opcion.textContent.trim();
    }
    item.disabled = opcion.disabled;
    item.setAttribute('aria-selected', select.multiple
      ? (opcion.selected ? 'true' : 'false')
      : (indice === select.selectedIndex ? 'true' : 'false'));
    item.addEventListener('click', () => elegir(select, indice));
    contenedor.append(item);
  });
};

const sincronizar = (select) => {
  const wrap = select.closest(`.${CLASE_WRAP}`);
  if (!wrap) return;
  const trigger = wrap.querySelector('.pdi-select-trigger');
  const valor = wrap.querySelector('.pdi-select-value');
  const menu = wrap.__pdiMenu;
  if (!trigger || !valor) return;

  trigger.disabled = select.disabled;
  valor.textContent = etiquetaVisible(select) || 'Selecciona…';
  if (trigger.dataset.pdiLabel) {
    trigger.setAttribute('aria-label', `${trigger.dataset.pdiLabel}: ${valor.textContent}`);
  }

  if (menu) {
    menu.querySelectorAll('.pdi-select-option').forEach((item) => {
      const indice = Number(item.dataset.indice);
      const opcion = select.options[indice];
      if (!opcion) return;
      item.disabled = opcion.disabled;
      item.setAttribute('aria-selected', select.multiple
        ? (opcion.selected ? 'true' : 'false')
        : (indice === select.selectedIndex ? 'true' : 'false'));
    });
  }
};

// El menú se mueve a <body> para que ningún overflow lo recorte, pero eso lo
// saca del drawer que contiene al select: si el drawer se cierra con el menú
// abierto, el listbox seguiría flotando sobre la página. Mientras hay un menú
// abierto se vigila al dueño y se cierra con él.
let observadorDueno = null;

const soltarDueno = () => {
  observadorDueno?.disconnect();
  observadorDueno = null;
};

const vigilarDueno = (select) => {
  soltarDueno();
  if (typeof MutationObserver !== 'function') return;
  const dueno = select.closest('.modal-backdrop');
  if (!dueno) return;
  const cerrado = () => dueno.hasAttribute('inert')
    || dueno.getAttribute('aria-hidden') === 'true'
    || (!dueno.classList.contains('open') && !dueno.classList.contains('active'));
  observadorDueno = new MutationObserver(() => {
    if (cerrado()) cerrar(select);
  });
  observadorDueno.observe(dueno, {
    attributes: true,
    attributeFilter: ['inert', 'aria-hidden', 'class'],
  });
};

const cerrar = (select) => {
  const wrap = select.closest(`.${CLASE_WRAP}`);
  if (!wrap) return;
  soltarDueno();
  wrap.classList.remove(CLASE_ABIERTO);
  wrap.querySelector('.pdi-select-trigger')?.setAttribute('aria-expanded', 'false');
  wrap.__pdiMenu?.classList.remove('is-open');
};

const cerrarTodos = (excepto) => {
  document.querySelectorAll(`.${CLASE_WRAP}.${CLASE_ABIERTO}`).forEach((wrap) => {
    if (wrap === excepto) return;
    const select = wrap.querySelector('select');
    if (select) cerrar(select);
  });
};

/** Coloca el menú fijo junto al disparador, dentro del viewport. */
const posicionar = (wrap) => {
  const trigger = wrap.querySelector('.pdi-select-trigger');
  const menu = wrap.__pdiMenu;
  if (!trigger || !menu) return;

  const rect = trigger.getBoundingClientRect();
  if (rect.bottom < 0 || rect.top > window.innerHeight) {
    const select = wrap.querySelector('select');
    if (select) cerrar(select);
    return;
  }

  const margen = 6;
  const disponible = window.innerWidth - 16;
  // El menú no hereda el ancho del disparador: se ajusta a su contenido para
  // que "Distrito Carabayllo" o "50 por página (Máx)" no se partan en dos
  // líneas. El disparador marca el mínimo y el viewport el máximo.
  menu.style.maxWidth = `${disponible}px`;
  menu.style.width = 'max-content';
  menu.style.minWidth = `${Math.min(rect.width, disponible)}px`;
  const ancho = Math.min(menu.getBoundingClientRect().width, disponible);
  const izquierda = Math.max(8, Math.min(rect.left, window.innerWidth - ancho - 8));
  menu.style.position = 'fixed';
  menu.style.left = `${izquierda}px`;
  menu.style.width = `${ancho}px`;
  menu.style.minWidth = `${ancho}px`;
  menu.style.maxHeight = `${Math.min(320, window.innerHeight * 0.6)}px`;
  menu.style.top = `${rect.bottom + margen}px`;
  menu.style.bottom = 'auto';

  const alto = menu.getBoundingClientRect().height;
  const cabeAbajo = rect.bottom + margen + alto <= window.innerHeight - 8;
  const cabeArriba = rect.top - margen - alto >= 8;
  if (!cabeAbajo && cabeArriba) {
    menu.style.top = `${rect.top - margen - alto}px`;
    menu.classList.add('pdi-select-menu--up');
  } else {
    menu.classList.remove('pdi-select-menu--up');
  }
};

const abrir = (select) => {
  const wrap = select.closest(`.${CLASE_WRAP}`);
  if (!wrap) return;
  const trigger = wrap.querySelector('.pdi-select-trigger');
  const menu = wrap.__pdiMenu;
  if (!trigger || !menu || trigger.disabled) return;

  cerrarTodos(wrap);
  construirMenu(select, menu);
  // El menú vive en <body> con position:fixed: ningún modal con overflow lo
  // recorta y no depende de transforms ni de contain de los ancestros.
  if (menu.parentElement !== document.body) document.body.appendChild(menu);
  menu.classList.add('is-open');
  wrap.classList.add(CLASE_ABIERTO);
  trigger.setAttribute('aria-expanded', 'true');
  posicionar(wrap);
  vigilarDueno(select);

  const activa = menu.querySelector('[aria-selected="true"]:not(:disabled)')
    || menu.querySelector('.pdi-select-option:not(:disabled)');
  const buscador = menu.querySelector('.pdi-select-search');
  const foco = buscador || activa;
  if (foco) {
    // El menú puede abrirse hacia arriba: enfocar sin desplazar evita que la
    // primera opción quede cortada por el borde superior.
    try { foco.focus({ preventScroll: true }); }
    catch { foco.focus(); }
  }
};

const elegir = (select, indice) => {
  const opcion = select.options[indice];
  if (!opcion || opcion.disabled) return;
  if (select.multiple) {
    opcion.selected = !opcion.selected;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    sincronizar(select);
    // Elegir varios no cierra el menú: se marca uno y se sigue con el otro.
    const wrap = select.closest(`.${CLASE_WRAP}`);
    wrap?.querySelector(`.pdi-select-option[data-indice="${indice}"]`)?.focus();
    return;
  }
  select.selectedIndex = indice;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  sincronizar(select);
  cerrar(select);
  select.closest(`.${CLASE_WRAP}`)?.querySelector('.pdi-select-trigger')?.focus();
};

const FOCUSABLES = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const esVisible = (elemento) => (
  typeof elemento.checkVisibility === 'function'
    ? elemento.checkVisibility()
    : elemento.offsetParent !== null
);

/**
 * Tab dentro del menú. Como el menú vive en <body>, el orden natural del
 * navegador no lleva al campo siguiente del formulario: hay que devolver el
 * foco al disparador y avanzar al control contiguo del drawer.
 */
const avanzarFoco = (select, haciaAtras) => {
  const wrap = select.closest(`.${CLASE_WRAP}`);
  const trigger = wrap?.querySelector('.pdi-select-trigger');
  if (!trigger) return;
  const raiz = trigger.closest('.modal-backdrop') || document;
  const lista = [...raiz.querySelectorAll(FOCUSABLES)].filter((elemento) => (
    elemento !== select
    && !elemento.hasAttribute(MARCA)
    && elemento.tabIndex >= 0
    && !elemento.closest('[inert]')
    && esVisible(elemento)
  ));
  const indice = lista.indexOf(trigger);
  if (indice < 0) {
    trigger.focus();
    return;
  }
  const destino = lista[indice + (haciaAtras ? -1 : 1)];
  (destino || trigger).focus();
};

const tecladoMenu = (evento, select) => {
  const menu = evento.currentTarget;
  const items = [...menu.querySelectorAll('.pdi-select-option:not(:disabled):not([hidden])')];
  if (!items.length) return;
  const indice = items.indexOf(document.activeElement);

  if (evento.key === 'ArrowDown') {
    evento.preventDefault();
    items[Math.min(Math.max(indice + 1, 0), items.length - 1)]?.focus();
  } else if (evento.key === 'ArrowUp') {
    evento.preventDefault();
    items[Math.max(indice - 1, 0)]?.focus();
  } else if (evento.key === 'Home') {
    evento.preventDefault();
    items[0]?.focus();
  } else if (evento.key === 'End') {
    evento.preventDefault();
    items[items.length - 1]?.focus();
  } else if (evento.key === 'Escape') {
    evento.preventDefault();
    evento.stopPropagation();
    evento.stopImmediatePropagation();
    cerrar(select);
    select.closest(`.${CLASE_WRAP}`)?.querySelector('.pdi-select-trigger')?.focus();
  } else if (evento.key === 'Tab') {
    evento.preventDefault();
    cerrar(select);
    avanzarFoco(select, evento.shiftKey);
  }
};

const mejorar = (select) => {
  if (!esMejorable(select)) return;
  select.setAttribute(MARCA, '1');

  const wrap = document.createElement('span');
  wrap.className = CLASE_WRAP;
  const full = select.classList.contains('form-control')
    || /width\s*:\s*100%/i.test(select.getAttribute('style') || '');
  if (full) wrap.classList.add('pdi-select--full');

  select.parentNode.insertBefore(wrap, select);
  wrap.appendChild(select);
  select.classList.add('pdi-select-native');
  select.setAttribute('tabindex', '-1');
  select.setAttribute('aria-hidden', 'true');

  const trigger = crearTrigger(select);
  const menu = document.createElement('div');
  menu.className = 'pdi-select-menu';
  menu.id = `${select.id || 'pdi-select'}-menu`;
  // El menú tiene overflow-y:auto, pero no es un panel de la página. Sin esta
  // marca, ScrollManager lo confunde con un panel con scroll, lo envuelve en
  // .scroll-pane-content y le monta un Lenis: la primera apertura cambia de
  // ritmo y la segunda ya no. La lista se desplaza de forma nativa.
  menu.setAttribute('data-scroll-native', '');
  menu.setAttribute('role', 'listbox');
  if (select.multiple) menu.setAttribute('aria-multiselectable', 'true');
  menu.setAttribute('aria-labelledby', trigger.id);
  trigger.setAttribute('aria-controls', menu.id);

  wrap.append(trigger);
  wrap.__pdiMenu = menu;
  wrap.__pdiSelect = select;
  construirMenu(select, menu);

  trigger.addEventListener('click', () => {
    if (wrap.classList.contains(CLASE_ABIERTO)) cerrar(select);
    else abrir(select);
  });

  trigger.addEventListener('keydown', (evento) => {
    if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp' || evento.key === 'Enter' || evento.key === ' ') {
      evento.preventDefault();
      abrir(select);
    }
  });

  menu.addEventListener('keydown', (evento) => tecladoMenu(evento, select));

  // Los cambios programaticos (select.value = x) tambien actualizan el boton.
  const proto = HTMLSelectElement.prototype;
  const descValor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descValor && !select.__pdiValorParcheado) {
    Object.defineProperty(select, 'value', {
      configurable: true,
      get() { return descValor.get.call(this); },
      set(nuevo) {
        descValor.set.call(this, nuevo);
        sincronizar(this);
      },
    });
    select.__pdiValorParcheado = true;
  }
  const descIndice = Object.getOwnPropertyDescriptor(proto, 'selectedIndex');
  if (descIndice && !select.__pdiIndiceParcheado) {
    Object.defineProperty(select, 'selectedIndex', {
      configurable: true,
      get() { return descIndice.get.call(this); },
      set(nuevo) {
        descIndice.set.call(this, nuevo);
        sincronizar(this);
      },
    });
    select.__pdiIndiceParcheado = true;
  }

  select.addEventListener('change', () => sincronizar(select));

  // Opciones y estados que cambian por JS.
  const observador = new MutationObserver(() => {
    construirMenu(select, menu);
    sincronizar(select);
  });
  observador.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'required'] });
};

const init = () => {
  document.querySelectorAll('select').forEach(mejorar);
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  document.addEventListener('astro:page-load', init);

  // Selects creados despues (modales, tablas, formularios dinamicos).
  const observadorDocumento = new MutationObserver((mutaciones) => {
    mutaciones.forEach((mutacion) => {
      mutacion.addedNodes.forEach((nodo) => {
        if (!(nodo instanceof Element)) return;
        if (nodo.matches?.('select')) mejorar(nodo);
        nodo.querySelectorAll?.('select').forEach(mejorar);
      });
    });
  });
  observadorDocumento.observe(document.documentElement, { childList: true, subtree: true });

  // Clic fuera: cierra el menu abierto.
  document.addEventListener('click', (evento) => {
    document.querySelectorAll(`.${CLASE_WRAP}.${CLASE_ABIERTO}`).forEach((wrap) => {
      if (wrap.contains(evento.target) || wrap.__pdiMenu?.contains(evento.target)) return;
      const select = wrap.querySelector('select');
      if (select) cerrar(select);
    });
  });

  // El menu es fijo: al hacer scroll o cambiar el tamaño se recoloca.
  const reposicionar = () => {
    const wrap = document.querySelector(`.${CLASE_WRAP}.${CLASE_ABIERTO}`);
    if (wrap) posicionar(wrap);
  };
  window.addEventListener('scroll', reposicionar, true);
  window.addEventListener('resize', reposicionar);

  // Esc cierra el menú abierto aunque el foco se haya ido a otro sitio y evita
  // que el mismo Escape cierre también un drawer padre debajo del select.
  document.addEventListener('keydown', (evento) => {
    if (evento.key !== 'Escape') return;
    const abiertos = document.querySelectorAll(`.${CLASE_WRAP}.${CLASE_ABIERTO}`);
    if (!abiertos.length) return;
    evento.preventDefault();
    evento.stopPropagation();
    evento.stopImmediatePropagation();
    let ultimoTrigger = null;
    abiertos.forEach((wrap) => {
      const select = wrap.querySelector('select');
      if (select) cerrar(select);
      ultimoTrigger = wrap.querySelector('.pdi-select-trigger') || ultimoTrigger;
    });
    if (ultimoTrigger && document.activeElement !== ultimoTrigger) {
      ultimoTrigger.focus?.();
    }
  }, { capture: true });

  // Un label[for] abre el trigger del select mejorado.
  document.addEventListener('click', (evento) => {
    const label = evento.target.closest?.('label[for]');
    if (!label) return;
    const select = document.getElementById(label.getAttribute('for'));
    if (!select || !select.hasAttribute(MARCA)) return;
    const wrap = select.closest(`.${CLASE_WRAP}`);
    const trigger = wrap?.querySelector('.pdi-select-trigger');
    if (!trigger || trigger.disabled) return;
    evento.preventDefault();
    trigger.focus();
    abrir(select);
  });

  // Validacion nativa: el select oculto sigue siendo el valido.
  document.addEventListener('invalid', (evento) => {
    const select = evento.target;
    if (!(select instanceof HTMLSelectElement) || !select.hasAttribute(MARCA)) return;
    const wrap = select.closest(`.${CLASE_WRAP}`);
    wrap?.classList.add('is-invalid');
    wrap?.querySelector('.pdi-select-trigger')?.focus();
  }, true);

  document.addEventListener('change', (evento) => {
    const select = evento.target;
    if (!(select instanceof HTMLSelectElement) || !select.hasAttribute(MARCA)) return;
    select.closest(`.${CLASE_WRAP}`)?.classList.remove('is-invalid');
  }, true);

  // form.reset() no dispara change ni pasa por los setters de value: sin esto
  // el <select> vuelve al valor por defecto y el botón sigue mostrando el
  // anterior (se vería «El Agustino» y se guardaría «Comas»). El reset se
  // aplica después del evento, así que se repinta en el microtask siguiente.
  document.addEventListener('reset', (evento) => {
    const form = evento.target;
    if (!(form instanceof HTMLFormElement)) return;
    queueMicrotask(() => {
      form.querySelectorAll(`select[${MARCA}]`).forEach((select) => {
        sincronizar(select);
        select.closest(`.${CLASE_WRAP}`)?.classList.remove('is-invalid');
      });
    });
  }, true);
}
