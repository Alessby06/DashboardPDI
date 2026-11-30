// ===========================================================================
//  DESPLEGABLES GENERICOS
// ===========================================================================
//  Hay dos familias de desplegables en la aplicacion: los .custom-dropdown,
//  que son los filtros de casi todas las paginas, y los .padron-inner-dropdown,
//  que son los desplegables dentro de una celda del padron.
//
//  Los dos llevaba alternar su clase "open" DashboardView, de 53 KB, y como el
//  conmutador de la barra superior y los filtros de ocho paginas lo invocan
//  desde el marcado, el archivo de puentes arrastraba esa vista entera a las diez
//  paginas para ejecutar unas diez lineas. Aqui viven.
//
//  Cerrar al pulsar fuera ya no es cosa de este modulo: lo resuelve
//  legacy-globals con un unico escuchador en el documento, que en la MPA muere
//  con la pagina en lugar de acumularse como en la SPA.
// ===========================================================================

/**
 * El menu de una faceta se pinta fijo bajo el chip. Si la barra queda cerca
 * del borde inferior, el menu se saldria del viewport y no habria forma de
 * alcanzar sus ultimas opciones: se abre hacia arriba, o se limita su alto al
 * hueco real. Solo aplica al carril de escritorio; la hoja movil crece dentro.
 */
export function acomodarFaceta(dropdown) {
  const menu = dropdown.querySelector('.padron-inner-dropdown-menu');
  if (!menu) return;
  dropdown.classList.remove('abre-arriba');
  menu.style.removeProperty('max-height');
  if (!dropdown.closest('.audit-filters-chips') || window.innerWidth <= 768) return;

  const MARGEN = 8;
  const r = menu.getBoundingClientRect();
  if (r.bottom <= window.innerHeight - MARGEN) return;

  const boton = dropdown.querySelector('.padron-inner-dropdown-btn');
  if (!boton) return;
  const b = boton.getBoundingClientRect();
  const abajo = window.innerHeight - b.bottom - MARGEN;
  const arriba = b.top - MARGEN;

  if (arriba > abajo) {
    dropdown.classList.add('abre-arriba');
    // Si incluso arriba no cabe, el menu se queda con scroll propio.
    if (menu.getBoundingClientRect().top < MARGEN) {
      menu.style.maxHeight = `${Math.max(140, arriba - 6)}px`;
    }
  } else {
    menu.style.maxHeight = `${Math.max(140, abajo - 6)}px`;
  }
}

export const Dropdown = {
  /**
   * Alterna un .custom-dropdown y cierra los hermanos, sin tocar los anidados:
   * abrir un desplegable dentro de otro no debe cerrar al contenedor.
   */
  alternar(dropdownId) {
    // Debe coincidir con CORTE_HOJA en FilterPanel.js y con los @media de
    // views-filters.css: la hoja bloquea el scroll del fondo solo cuando de
    // verdad es una hoja.
    const CORTE_HOJA = 640;
    const target = document.getElementById(dropdownId);
    const allDropdowns = document.querySelectorAll('.custom-dropdown');
    allDropdowns.forEach(d => {
      // No cerrar dropdowns anidados ni el contenedor padre si se esta abriendo un hijo
      if (d !== target && !d.contains(target) && !target?.contains(d)) {
        d.classList.remove('open');
      }
    });
    if (target) {
      const willOpen = !target.classList.contains('open');
      if (willOpen && target.classList.contains('audit-filters-dropdown')) {
        // El panel se muestra en el top layer antes de la clase .open para que
        // la transicion no se reinicie al moverlo de capa.
        window.PDI?.FilterPanel?.prepararApertura?.(target);
      }
      target.classList.toggle('open');
      if (!willOpen) this._limpiarSubpaneles(target);
      if (target.classList.contains('audit-filters-dropdown')) {
        if (willOpen && typeof window !== 'undefined' && window.innerWidth <= CORTE_HOJA) {
          // El fondo no puede desplazarse bajo la hoja; el scroll del panel
          // vive en su propio contenedor y no depende del principal.
          document.body.classList.add('filter-sheet-open');
        } else {
          document.body.classList.remove('filter-sheet-open');
        }
        window.__pdiScroll?.syncLock?.();
      }
    }
  },

  /** Cierra todas las hojas y dropdowns de filtros abiertos, restaurando el scroll del body */
  cerrarHojasFiltro() {
    // Este método se invoca en cada clic fuera del desplegable. Solo debe
    // reanudar el scroll si había una hoja de filtros abierta: si no, deshacía
    // el bloqueo de la hoja de sedes o de una ficha.
    const habiaHoja = document.body.classList.contains('filter-sheet-open');
    document.querySelectorAll('.custom-dropdown.open, .audit-filters-dropdown.open').forEach(d => {
      this._limpiarSubpaneles(d);
      d.classList.remove('open');
    });
    // El cierre por arrastre puede dejar el disparador marcado como abierto y
    // los estilos del gesto en linea; se limpian siempre, venga de donde venga.
    document.querySelectorAll('.audit-filter-btn[aria-expanded="true"]').forEach(b => {
      b.setAttribute('aria-expanded', 'false');
    });
    document.querySelectorAll('.audit-filters-dropdown').forEach(d => {
      d.style.removeProperty('--filtro-velo');
      d.querySelectorAll('.audit-filters-menu').forEach(m => {
        if (m.style.transform) m.style.removeProperty('transform');
        if (m.style.transition) m.style.removeProperty('transition');
        if (m.style.willChange) m.style.removeProperty('will-change');
      });
    });
    if (typeof document !== 'undefined') {
      document.body.classList.remove('filter-sheet-open');
      if (habiaHoja) window.__pdiScroll?.syncLock?.();
    }
  },

  /** Al cerrar se cierran las facetas abiertas; los paneles de fecha viven
   *  dentro del menú y ya quedan ocultos con él. */
  _limpiarSubpaneles(dropdown) {
    if (!dropdown?.classList?.contains('audit-filters-dropdown')) return;
    dropdown.querySelectorAll('.padron-inner-dropdown.open').forEach(d => d.classList.remove('open'));
  },

  /** Alterna un .padron-inner-dropdown y cierra los de su misma familia. */
  alternarInterno(dropdownId) {
    const dropdown = document.getElementById(dropdownId);
    if (!dropdown) return;
    const isCurrentlyOpen = dropdown.classList.contains('open');
    const abrir = !isCurrentlyOpen;
    document.querySelectorAll('.padron-inner-dropdown.open').forEach(d => {
      if (d !== dropdown) d.classList.remove('open');
    });
    dropdown.classList.toggle('open', abrir);
    // En la hoja móvil las facetas crecen dentro del cuerpo. En escritorio flotan.
    if (abrir && dropdown.closest('.audit-filters-menu') && typeof window !== 'undefined' && window.innerWidth <= 640) {
      const lista = dropdown.querySelector('.padron-inner-dropdown-menu');
      window.setTimeout(() => {
        if (!dropdown.classList.contains('open') || !lista?.isConnected) return;
        lista.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 190);
    }
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.Dropdown = Dropdown;
}
