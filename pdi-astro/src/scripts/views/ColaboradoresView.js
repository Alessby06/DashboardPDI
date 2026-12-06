import { attrsDe } from '../core/inlineCall.js';
import { prepararFilas, animarFilas, pintarTarjetas } from '../utils/FlipTabla.js';
// Vista: Padrón y Directorio de Colaboradores e Instituciones Aliadas (PDI)
// Asociación Cultural y Educativa Johannes Gutenberg - Lima Norte

import { ColaboradorModel, clasificarCategoria, CATEGORIAS_COLABORADOR, validarDatosColaborador, TIPOS_COLABORADOR } from '../models/ColaboradorModel.js';
import { filtrarColaboradores, ordenarColaboradores, contarFacetasColaboradores } from '../utils/filtrosColaboradores.js';
import { entidadDe, cargoDe, etiquetaEntidad } from '../utils/colaboradoresDisplay.js';
import { ToastView } from './ToastView.js';
import { AuditModel } from '../models/AuditModel.js';
import { escapar } from '../utils/HtmlHelper.js';
import { confirmar } from '../ui/confirmacion.js';
import { initSortMenu } from '../ui/SortMenu.js';
import { iconHtml } from '../../data/iconos.js';
import { comprimirImagen } from '../utils/ImagenHelper.js';
import { distritoDeSede, SEDES_NOMBRES } from '../core/catalogos.js';
import { CsvExporter } from '../utils/CsvExporter.js';
import { hoyLocal } from '../utils/fechaLocal.js';

const DISTRITOS = ['Comas', 'Carabayllo', 'El Agustino'];

let busquedaActual = '';
let categoriaTabActual = 'colegios';
let filtroDistritoActual = '';
let filtroEstrategiaActual = '';
let filtroRolActual = '';
let filtroEstadoActual = '';
let ordenActual = 'apellido-asc';
let listenersEnlazados = false;

function quitarDiacriticos(str) {
  return String(str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function esCelularValido(num) {
  const limpio = String(num || '').replace(/\D/g, '');
  return limpio.length === 9 && limpio.startsWith('9');
}

/** 982113355 → 982 113 355; deja intactos los fijos y los valores raros. */
function formatearTelefono(valor) {
  const limpio = String(valor || '').replace(/\D/g, '');
  if (limpio.length === 9 && limpio.startsWith('9')) {
    return `${limpio.slice(0, 3)} ${limpio.slice(3, 6)} ${limpio.slice(6)}`;
  }
  return String(valor || '');
}

// Nombres cortos para la celda; el nombre completo queda en el title y en la ficha.
const ETIQUETA_PROGRAMA = {
  'Desayuno Infantil': 'Desayuno',
  'Casita del Saber': 'Casita',
  'Buen Trato en Familia (BTF)': 'BTF',
  'Juntos Aprendemos en Cristo (JAC)': 'JAC',
  'Repostería': 'Repostería',
  'Área Social Pastoral': 'ASP',
  'Biblioteca Comunitaria': 'Biblioteca',
};

function etiquetaPrograma(nombre) {
  const valor = String(nombre || '').trim();
  if (ETIQUETA_PROGRAMA[valor]) return ETIQUETA_PROGRAMA[valor];
  // Un programa nuevo pierde el paréntesis y, si hace falta, se recorta con CSS.
  return valor.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

// El rol completo vive en el title y en la ficha; en la tabla se lee corto.
const ETIQUETA_ROL = {
  'Pastor(a) / Líder Comunitario': 'Pastor / Líder',
  'Facilitador(a) Comunitario(a)': 'Facilitador(a)',
  'Enlace Parroquial / Iglesia': 'Enlace parroquial',
};

function etiquetaRol(nombre) {
  const valor = String(nombre || '').trim();
  return ETIQUETA_ROL[valor] || valor;
}

/**
 * La celda no puede crecer con cada programa: dos chips cortos y un contador.
 * El contador abre la ficha de lectura, donde están todos los programas.
 */
function programasTablaHtml(colab) {
  const estrategias = Array.isArray(colab.estrategias)
    ? colab.estrategias.map((est) => String(est || '').trim()).filter(Boolean)
    : [];
  if (!estrategias.length) {
    return '<span class="colab-programa-vacio">No disponible</span>';
  }

  const visibles = estrategias.slice(0, 2);
  const resto = estrategias.length - visibles.length;
  const chips = visibles.map((est) => (
    `<span class="badge-estrategia-mini" title="${escapar(est)}">${escapar(etiquetaPrograma(est))}</span>`
  )).join('');

  if (!resto) return chips;

  const ocultos = `También: ${estrategias.slice(2).join(' · ')}`;
  // data-no-motion: es un chip, no un botón de acción. El contrato de botones
  // lo levantaba 1.5 px y el borde superior quedaba recortado en la fila.
  return `${chips}<button type="button" class="colab-programa-mas" data-no-motion ${attrsDe(`window.verColaborador('${escapar(colab.id)}')`)} title="${escapar(ocultos)}" aria-label="Ver ${resto} programa${resto === 1 ? '' : 's'} más">+${resto}</button>`;
}

export const ColaboradoresView = {
  init() {
    // Reiniciar estado de filtros/búsqueda en cada entrada SPA para no arrastrar
    // parámetros previos (como ?sede=... desde sedes.astro) al volver sin query.
    busquedaActual = '';
    categoriaTabActual = 'colegios';
    filtroDistritoActual = '';
    filtroEstrategiaActual = '';
    filtroRolActual = '';
    filtroEstadoActual = '';
    ordenActual = 'apellido-asc';

    this.enlazarEventos();
    this.actualizarOpcionesSede();
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab') || params.get('categoria');
      if (tabParam && ['colegios', 'iglesias', 'pdi'].includes(tabParam)) {
        categoriaTabActual = tabParam;
      }

      const input = document.getElementById('inputColabSearch');
      const clearBtn = document.getElementById('btnColabSearchClear');
      const qSede = params.get('sede') || params.get('buscar') || '';
      if (qSede) {
        if (input) input.value = qSede;
        busquedaActual = qSede.trim();
        if (clearBtn) clearBtn.style.display = 'flex';

        // Auto-seleccionar la pestaña adecuada según los colaboradores de esa sede
        const todos = ColaboradorModel.getAll();
        const qNorm = quitarDiacriticos(busquedaActual);

        // Si la pestaña actual no tiene matches para esta sede, buscar la primera categoría que sí tenga
        const tieneEnActual = todos.some(c => {
          const cat = c.categoria || clasificarCategoria(c.tipoColaborador);
          const s = quitarDiacriticos(c.sedeInstitucion);
          return cat === categoriaTabActual && (s.includes(qNorm) || qNorm.includes(s));
        });

        if (!tieneEnActual) {
          const match = todos.find(c => {
            const cat = c.categoria || clasificarCategoria(c.tipoColaborador);
            const s = quitarDiacriticos(c.sedeInstitucion);
            return (cat === 'colegios' || cat === 'iglesias') && (s.includes(qNorm) || qNorm.includes(s));
          });
          if (match) {
            categoriaTabActual = match.categoria || clasificarCategoria(match.tipoColaborador);
          }
        }
      } else {
        if (input) input.value = '';
        if (clearBtn) clearBtn.style.display = 'none';
      }
    }
    this.render();
  },

  sincronizarPestañas() {
    const tabs = [
      { id: 'tabBtnColabColegios', cat: 'colegios' },
      { id: 'tabBtnColabIglesias', cat: 'iglesias' },
    ];

    tabs.forEach(({ id, cat: c }) => {
      const btn = document.getElementById(id);
      if (btn) {
        const activo = c === categoriaTabActual;
        btn.classList.toggle('active', activo);
        btn.setAttribute('aria-selected', activo ? 'true' : 'false');
      }
    });

    const titleEl = document.getElementById('colaboradoresHeaderTitle');
    if (titleEl) {
      titleEl.textContent = categoriaTabActual === 'iglesias'
        ? 'Directorio de Iglesias y Puntos Pastorales'
        : 'Directorio de Colegios Aliados (I.E.)';
    }
  },

  enlazarEventos() {
    // Delegación limpia en el contenedor de pestañas para máxima robustez
    const tabContainer = document.querySelector('.colab-view-tabs');
    if (tabContainer) {
      tabContainer.onclick = (e) => {
        const btn = e.target.closest('[data-categoria]');
        if (btn) {
          e.preventDefault();
          const cat = btn.getAttribute('data-categoria');
          if (cat) this.setTabCategoria(cat);
        }
      };
    }

    // Tabs de categoría (enlace directo adicional de respaldo)
    const tabs = [
      { id: 'tabBtnColabColegios', cat: 'colegios' },
      { id: 'tabBtnColabIglesias', cat: 'iglesias' },
    ];

    tabs.forEach(({ id, cat }) => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.onclick = (e) => {
          e.preventDefault();
          this.setTabCategoria(cat);
        };
      }
    });

    // Toggle de campos de colegio según el rol en el modal
    const selectTipo = document.getElementById('colabTipo');
    if (selectTipo) {
      selectTipo.onchange = () => {
        this.actualizarCamposContextualesModal(selectTipo.value);
      };
    }

    // La sede es una lista cerrada: al elegirla se propone su distrito, que
    // sigue siendo editable. Antes se adivinaba por substring sobre un texto
    // libre, y "I.E. Santa Rosa" acababa asignada a Carabayllo.
    const selectSede = document.getElementById('colabSede');
    const selectDistrito = document.getElementById('colabDistrito');
    if (selectSede && selectDistrito) {
      selectSede.onchange = () => {
        const distrito = this.distritoDeSedeSeleccionada(selectSede.value);
        if (distrito) selectDistrito.value = distrito;
      };
    }

    // Submit del formulario
    const form = document.getElementById('formColaborador');
    if (form) {
      form.onsubmit = (e) => {
        e.preventDefault();
        this.guardar();
      };
    }

    // Foto del colaborador: mismo gesto que en Voluntariados.
    const fotoBox = document.getElementById('colabFotoBox');
    const fotoInput = document.getElementById('colabFotoInput');
    const fotoQuitar = document.getElementById('colabFotoQuitarBtn');
    if (fotoBox && fotoInput && !fotoBox.dataset.pdiFoto) {
      fotoBox.dataset.pdiFoto = '1';
      fotoBox.addEventListener('click', () => fotoInput.click());
      fotoInput.addEventListener('change', (e) => this._subirFoto(e.target));
    }
    if (fotoQuitar && !fotoQuitar.dataset.pdiFoto) {
      fotoQuitar.dataset.pdiFoto = '1';
      fotoQuitar.addEventListener('click', (e) => {
        // El boton vive dentro del avatar clicable: no debe abrir el selector.
        e.preventDefault();
        e.stopPropagation();
        this._quitarFoto();
      });
    }

    // Ficha de lectura (ojo): cierre, edicion y salida al cambiar de pagina.
    const verModal = document.getElementById('modalColaboradorVer');
    if (verModal && !verModal._pdiVerBound) {
      verModal._pdiVerBound = true;
      verModal.addEventListener('click', (e) => {
        if (e.target === verModal) this.cerrarVer();
      });
    }
    const cerrarVer = document.getElementById('btnCerrarColabVer');
    if (cerrarVer && !cerrarVer.dataset.pdiVer) {
      cerrarVer.dataset.pdiVer = '1';
      cerrarVer.addEventListener('click', () => this.cerrarVer());
    }
    const cerrarVerPie = document.getElementById('btnCerrarColabVerPie');
    if (cerrarVerPie && !cerrarVerPie.dataset.pdiVer) {
      cerrarVerPie.dataset.pdiVer = '1';
      cerrarVerPie.addEventListener('click', () => this.cerrarVer());
    }
    const editarDesdeVer = document.getElementById('btnEditarDesdeVer');
    if (editarDesdeVer && !editarDesdeVer.dataset.pdiVer) {
      editarDesdeVer.dataset.pdiVer = '1';
      editarDesdeVer.addEventListener('click', () => this.editarDesdeVer());
    }
    if (!this._escuchaAntesDeCambiar) {
      this._escuchaAntesDeCambiar = true;
      document.addEventListener('astro:before-swap', () => {
        if (document.getElementById('modalColaboradorVer')?.classList.contains('open')) {
          this.cerrarVer();
        }
      });
    }

    // Cerrar drawer al hacer clic fuera de la caja o presionar Escape
    const modalEl = document.getElementById('modalColaborador');
    if (modalEl && !modalEl._pdiDrawerBound) {
      modalEl._pdiDrawerBound = true;
      modalEl.addEventListener('click', (e) => {
        if (e.target === modalEl) {
          this.cerrarModal();
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modalEl.classList.contains('open')) {
          this.cerrarModal();
        }
      });
    }

    // Re-renderizar si la capa de datos sincroniza con la nube (listener global único)
    if (!listenersEnlazados) {
      listenersEnlazados = true;
      document.addEventListener('pdi:datos-actualizados', () => {
        this.render();
      });
    }
  },

  setTabCategoria(cat) {
    categoriaTabActual = cat;
    filtroRolActual = '';
    this.sincronizarPestañas();
    this.aplicarFiltrosYOrden();
  },

  render() {
    const todos = ColaboradorModel.getAll();
    this.sincronizarPestañas();
    this._initSort();
    this.renderStats(todos);
    this.aplicarFiltrosYOrden();
  },

  /**
   * El menú de orden es el componente compartido de las tablas. Esta vista
   * dibujaba el marcado pero no llamaba a su controlador: el botón abría el
   * `aria-haspopup` sin listener, no desplegaba y el caret no giraba.
   */
  _initSort() {
    this._sortMenu = initSortMenu({
      id: 'colabSort',
      onSelect: (valor) => this.sort(valor),
    });
    this._sortMenu?.sync(ordenActual);
  },

  renderStats(datos) {
    const badgeCol = document.getElementById('badgeCountColegios');
    const badgeIgl = document.getElementById('badgeCountIglesias');

    // Los badges de pestaña acompañan a la lista, que por defecto solo muestra activos.
    const activosDe = (cat) => datos.filter(c =>
      (c.categoria || clasificarCategoria(c.tipoColaborador)) === cat && c.estado === 'Activo'
    ).length;

    if (badgeCol) badgeCol.textContent = activosDe('colegios');
    if (badgeIgl) badgeIgl.textContent = activosDe('iglesias');
  },

  aplicarFiltrosYOrden() {
    const normalizados = ColaboradorModel.getAll().map((c) => ({
      ...c,
      categoria: c.categoria || clasificarCategoria(c.tipoColaborador),
    }));

    let res = filtrarColaboradores(normalizados, {
      categoria: categoriaTabActual,
      q: busquedaActual,
      distrito: filtroDistritoActual,
      estrategia: filtroEstrategiaActual,
      rol: filtroRolActual,
      estado: filtroEstadoActual,
    });

    res = ordenarColaboradores(res, ordenActual);

    // La descarga usa exactamente lo que está viendo la persona.
    this._ultimaLista = res;

    this.renderChipsActivos();
    this.actualizarFacetas();
    this.renderTable(res);
    this.renderMobileCards(res);
  },

  actualizarFacetas() {
    const todos = ColaboradorModel.getAll().map((c) => ({
      ...c,
      categoria: c.categoria || clasificarCategoria(c.tipoColaborador),
    }));
    const deCategoria = todos.filter(c => c.categoria === categoriaTabActual);

    const setBadge = (id, count) => {
      const el = document.getElementById(id);
      if (el) {
        el.textContent = `(${count})`;
        el.classList.toggle('is-zero', count === 0);
        const item = el.closest('.padron-dropdown-item');
        if (item && item.getAttribute('data-value') !== 'all') {
          item.classList.toggle('zero-facet', count === 0);
        }
      }
    };

    // 1. Facetas de Distrito: se cuentan sin la propia faceta, con rol,
    // búsqueda, programa e inactivos aplicados.
    const facetas = contarFacetasColaboradores(deCategoria, {
      categoria: categoriaTabActual,
      q: busquedaActual,
      distrito: filtroDistritoActual,
      estrategia: filtroEstrategiaActual,
      rol: filtroRolActual,
      estado: filtroEstadoActual,
    });
    setBadge('countFacetColabDistrito-all', facetas.totalDistrito);
    ['Comas', 'Carabayllo', 'El Agustino'].forEach(dist => {
      setBadge(`countFacetColabDistrito-${dist}`, facetas.porDistrito[dist] || 0);
    });

    // 2. Facetas de Estrategia
    setBadge('countFacetColabEstrategia-all', facetas.totalEstrategia);
    const estrategias = [
      'Desayuno Infantil',
      'Casita del Saber',
      'Buen Trato en Familia (BTF)',
      'Juntos Aprendemos en Cristo (JAC)',
      'Repostería',
      'Área Social Pastoral'
    ];
    estrategias.forEach(est => {
      setBadge(`countFacetColabEstrategia-${est}`, facetas.porEstrategia[est] || 0);
    });

    // 3. Facetas de Rol: el total es la base sin rol.
    setBadge('countFacetColabRol-all', facetas.total);
    TIPOS_COLABORADOR.forEach((rol) => {
      setBadge(`countFacetColabRol-${rol}`, facetas.porRol[rol] || 0);
    });

    // 4. Facetas de Estado
    setBadge('countFacetColabEstado-all', facetas.totalEstado);
    ['Activo', 'Inactivo'].forEach((estado) => {
      setBadge(`countFacetColabEstado-${estado}`, facetas.porEstado[estado] || 0);
    });
  },

  renderChipsActivos() {
    const bar = document.getElementById('colabActiveChipsBar');
    const list = document.getElementById('colabActiveChipsList');
    const contador = document.getElementById('colabActiveFiltersCount');
    const trigger = document.getElementById('btnDropdownColabFilterPanel');

    const chips = [];
    if (filtroDistritoActual) {
      chips.push({ tipo: 'distrito', label: `Distrito: ${filtroDistritoActual}` });
    }
    if (filtroEstrategiaActual) {
      chips.push({ tipo: 'estrategia', label: `Programa: ${filtroEstrategiaActual}` });
    }
    if (filtroRolActual) {
      chips.push({ tipo: 'rol', label: `Rol: ${filtroRolActual}` });
    }
    if (filtroEstadoActual) {
      chips.push({ tipo: 'estado', label: `Estado: ${filtroEstadoActual}` });
    }

    const activeCount = chips.length;

    if (contador) {
      if (activeCount > 0) {
        contador.textContent = activeCount;
        contador.style.display = 'inline-flex';
      } else {
        contador.style.display = 'none';
      }
    }

    if (trigger) {
      trigger.classList.toggle('has-filters', activeCount > 0);
    }

    // Sincronizar etiquetas de desplegables
    const labelDistrito = document.getElementById('labelColabDistritoSelect');
    if (labelDistrito) {
      labelDistrito.textContent = filtroDistritoActual || 'Todos los Distritos';
    }
    const labelEstrategia = document.getElementById('labelColabEstrategiaSelect');
    if (labelEstrategia) {
      labelEstrategia.textContent = filtroEstrategiaActual || 'Todos los Programas';
    }
    const labelRol = document.getElementById('labelColabRolSelect');
    if (labelRol) {
      labelRol.textContent = filtroRolActual || 'Todos los Roles';
    }
    const labelEstado = document.getElementById('labelColabEstadoSelect');
    if (labelEstado) {
      labelEstado.textContent = filtroEstadoActual || 'Todos los Estados';
    }

    // Sincronizar clase .selected en ítems de desplegable
    const distritoItems = document.querySelectorAll('#menuColabDistrito .padron-dropdown-item');
    distritoItems.forEach(item => {
      const val = item.getAttribute('data-value') || '';
      const isSelected = (!filtroDistritoActual && val === 'all') || (val === filtroDistritoActual);
      item.classList.toggle('selected', isSelected);
    });

    const estrategiaItems = document.querySelectorAll('#menuColabEstrategia .padron-dropdown-item');
    estrategiaItems.forEach(item => {
      const val = item.getAttribute('data-value') || '';
      const isSelected = (!filtroEstrategiaActual && val === 'all') || (val === filtroEstrategiaActual);
      item.classList.toggle('selected', isSelected);
    });

    const rolItems = document.querySelectorAll('#menuColabRol .padron-dropdown-item');
    rolItems.forEach(item => {
      const val = item.getAttribute('data-value') || '';
      const isSelected = (!filtroRolActual && val === 'all') || (val === filtroRolActual);
      item.classList.toggle('selected', isSelected);
    });

    const estadoItems = document.querySelectorAll('#menuColabEstado .padron-dropdown-item');
    estadoItems.forEach(item => {
      const val = item.getAttribute('data-value') || '';
      const isSelected = (!filtroEstadoActual && val === 'all') || (val === filtroEstadoActual);
      item.classList.toggle('selected', isSelected);
    });

    if (!bar || !list) return;

    if (chips.length === 0) {
      bar.classList.remove('is-visible');
      bar.style.display = 'none';
      list.innerHTML = '';
      return;
    }

    bar.classList.add('is-visible');
    bar.style.display = 'flex';
    list.innerHTML = chips.map(c => `
      <span class="padron-filter-chip">
        <span>${escapar(c.label)}</span>
        <button type="button" class="padron-chip-remove" ${attrsDe(`window.removeColabFilterChip('${c.tipo}')`)} title="Quitar filtro">×</button>
      </span>
    `).join('');
  },

  renderTable(datos) {
    const tbody = document.getElementById('tbodyColaboradores');
    const emptyState = document.getElementById('emptyColaboradores');
    const emptyTitle = document.getElementById('emptyColaboradoresTitle');
    const emptyText = document.getElementById('emptyColaboradoresText');
    const emptyActions = document.getElementById('emptyColaboradoresActions');

    if (!tbody) return;

    const flip = prepararFilas(tbody);

    if (!datos || datos.length === 0) {
      tbody.innerHTML = '';
      animarFilas(tbody, flip);
      if (emptyState) {
        emptyState.style.display = 'block';
        const tieneFiltros = Boolean(busquedaActual || filtroDistritoActual || filtroEstrategiaActual);
        if (tieneFiltros) {
          if (emptyTitle) emptyTitle.textContent = 'Sin resultados para los filtros aplicados';
          if (emptyText) {
            const detalles = [];
            if (busquedaActual) detalles.push(`búsqueda "${busquedaActual}"`);
            if (filtroDistritoActual) detalles.push(`distrito "${filtroDistritoActual}"`);
            if (filtroEstrategiaActual) detalles.push(`programa "${filtroEstrategiaActual}"`);
            emptyText.textContent = `No se encontraron colaboradores coincidentes con ${detalles.join(', ')} en esta categoría.`;
          }
          if (emptyActions) {
            emptyActions.innerHTML = `
              <button type="button" class="btn btn-secondary btn-sm" ${attrsDe('window.resetColabFilters()')}>
                Limpiar búsqueda y filtros
              </button>
            `;
          }
        } else {
          if (emptyTitle) emptyTitle.textContent = 'No hay colaboradores en esta categoría';
          if (emptyText) emptyText.textContent = 'Aún no se han registrado colaboradores o instituciones para esta pestaña.';
          if (emptyActions) {
            emptyActions.innerHTML = `
              <button type="button" class="btn btn-primary btn-sm" ${attrsDe('window.openNuevoColaborador()')}>
                + Registrar Colaborador
              </button>
            `;
          }
        }
      }
      return;
    }

    if (emptyState) emptyState.style.display = 'none';

    tbody.innerHTML = datos.map(c => {
      const iniciales = `${(c.nombres || '')[0] || ''}${(c.apellidos || '')[0] || ''}`.toUpperCase();
      const cat = c.categoria || clasificarCategoria(c.tipoColaborador);

      let chipClase = 'chip-colab--colegio';
      let iconName = 'educacion.libro';
      if (cat === 'iglesias') {
        chipClase = 'chip-colab--iglesia';
        iconName = 'modulo.social';
      } else if (cat === 'pdi') {
        chipClase = 'chip-colab--pdi';
        iconName = 'persona.grupo';
      }

      const programasHtml = programasTablaHtml(c);

      const telefonoPrincipal = c.celular || c.telefonoFijo || '';
      const telefonoVisible = formatearTelefono(telefonoPrincipal);

      const sedeNombre = c.sedeInstitucion || 'Por asignar';
      const entidadNombre = entidadDe(c, cat);
      const entidadVisible = etiquetaEntidad(entidadNombre) || entidadNombre;
      const cargo = cargoDe(c, cat);
      const sedeUrl = `/sedes?q=${encodeURIComponent(sedeNombre)}`;
      const estado = c.estado || 'Activo';
      const avatar = c.fotoUrl
        ? `<div class="user-avatar colab-avatar colab-avatar--${cat} is-retrato"><img src="${escapar(c.fotoUrl)}" alt=""></div>`
        : `<div class="user-avatar colab-avatar colab-avatar--${cat}">${iniciales || 'IE'}</div>`;

      return `
        <tr data-id="${escapar(c.id)}">
          <td>
            <div class="colab-user-cell">
              ${avatar}
              <div class="colab-name-group">
                <strong class="colab-person-name" title="${escapar(c.apellidos)}, ${escapar(c.nombres)}">${escapar(c.apellidos)}, ${escapar(c.nombres)}</strong>
                ${entidadVisible ? `<span class="colab-entity-name" title="${escapar(entidadNombre)}">${escapar(entidadVisible)}</span>` : ''}
                <span class="colab-meta-info">DNI: ${escapar(c.dni || 'Sin DNI')} · ${escapar(c.codigo)}</span>
              </div>
            </div>
          </td>
          <td>
            <a href="${sedeUrl}" class="colab-sede-link" title="Ver sede territorial">
              <strong>${escapar(c.sedeInstitucion || 'Sede sin asignar')}</strong>
            </a>
            <div class="colab-district-tag">${escapar(c.distrito || '')}</div>
          </td>
          <td>
            <span class="chip-colab ${chipClase}" title="${escapar(c.tipoColaborador)}">
              ${escapar(etiquetaRol(c.tipoColaborador))}
            </span>
            ${cargo ? `<div class="colab-subdetail">${escapar(cargo)}</div>` : ''}
          </td>
          <td>
            <div class="colab-estrategias">
              ${programasHtml}
            </div>
          </td>
          <td>
            <div class="colab-contact">
              ${telefonoPrincipal
                ? `<a href="tel:${escapar(telefonoPrincipal)}" class="colab-contact-main">${escapar(telefonoVisible)}</a>`
                : '<span class="colab-contact-main">Sin teléfono</span>'}
              ${c.email ? `<a href="mailto:${escapar(c.email)}" target="_blank" rel="noopener noreferrer" class="colab-contact-sub" title="${escapar(c.email)}">${escapar(c.email)}</a>` : ''}
            </div>
          </td>
          <td>
            <span class="status-mark ${estado === 'Activo' ? 'status-mark--ok' : 'status-mark--idle'}">
              <span class="status-mark-dot"></span>${escapar(estado)}
            </span>
          </td>
          <td>
            <div class="row-actions">
              <button type="button" class="row-action" ${attrsDe(`window.verColaborador('${escapar(c.id)}')`)} title="Ver ficha del colaborador" aria-label="Ver ficha del colaborador">
                ${iconHtml('accion.ver', { size: 15 })}
              </button>
              <button type="button" class="row-action" ${attrsDe(`window.editarColaborador('${escapar(c.id)}')`)} title="Editar ficha del colaborador" aria-label="Editar ficha del colaborador">
                ${iconHtml('accion.editar', { size: 15 })}
              </button>
              <button type="button" class="row-action row-action--danger" ${attrsDe(`window.eliminarColaborador('${escapar(c.id)}')`)} title="Dar de baja del directorio" aria-label="Dar de baja del directorio">
                ${iconHtml('accion.eliminar', { size: 15 })}
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    animarFilas(tbody, flip);
  },

  renderMobileCards(datos) {
    const container = document.getElementById('mobileCardsColaboradores');
    if (!container) return;

    if (!datos || datos.length === 0) {
      pintarTarjetas(container, '');
      return;
    }

    pintarTarjetas(container, datos.map(c => {
      const cat = c.categoria || clasificarCategoria(c.tipoColaborador);
      const iniciales = `${(c.nombres || '')[0] || ''}${(c.apellidos || '')[0] || ''}`.toUpperCase();
      const sedeNombre = c.sedeInstitucion || 'Por asignar';
      const entidadNombre = entidadDe(c, cat);
      const cargo = cargoDe(c, cat);
      const sedeUrl = `/sedes?q=${encodeURIComponent(sedeNombre)}`;
      const tieneCelular = esCelularValido(c.celular);
      const telefonoPrincipal = c.celular || c.telefonoFijo || '';

      let chipClase = 'chip-colab--colegio';
      if (cat === 'iglesias') chipClase = 'chip-colab--iglesia';
      else if (cat === 'pdi') chipClase = 'chip-colab--pdi';

      const estrategiasHtml = (c.estrategias || []).map(est =>
        `<span class="badge-estrategia-mini">${escapar(est)}</span>`
      ).join('');

      return `
        <article class="colab-mobile-card" data-id="${escapar(c.id)}">
          <div class="colab-card-header">
            <div style="display: flex; align-items: center; gap: 10px;">
              <div class="user-avatar colab-avatar colab-avatar--${cat} ${c.fotoUrl ? 'is-retrato' : ''}" style="width: 38px; height: 38px; font-size: 13px;">
                ${c.fotoUrl ? `<img src="${escapar(c.fotoUrl)}" alt="">` : (iniciales || 'IE')}
              </div>
              <div>
                <h4 class="colab-card-title">${escapar(c.apellidos)}, ${escapar(c.nombres)}</h4>
                ${entidadNombre ? `<div class="colab-card-subtitle">${escapar(entidadNombre)}</div>` : ''}
                <span class="chip-colab ${chipClase}">${escapar(c.tipoColaborador)}</span>
              </div>
            </div>
          </div>

          <div class="colab-card-meta">
            <div>${iconHtml('lugar.ubicacion', { size: 12 })} <strong>${escapar(c.distrito)}</strong> · <a href="${sedeUrl}" class="colab-sede-link">${escapar(sedeNombre)}</a></div>
            ${c.direccion ? `<div>${iconHtml('lugar.ubicacion', { size: 12 })} ${escapar(c.direccion)}</div>` : ''}
            ${cargo ? `<div>${iconHtml('persona.usuario', { size: 12 })} Cargo: <strong>${escapar(cargo)}</strong></div>` : ''}
            ${c.turno ? `<div>${iconHtml('estado.pendiente', { size: 12 })} Turno: <strong>${escapar(c.turno)}</strong></div>` : ''}
            ${c.codigoModular ? `<div>${iconHtml('educacion.libro', { size: 12 })} Modular: <strong>${escapar(c.codigoModular)}</strong></div>` : ''}
            <div>${iconHtml('persona.usuario', { size: 12 })} DNI: ${escapar(c.dni || 'Sin DNI')} · ${escapar(c.codigo)}</div>
          </div>

          <div class="colab-card-estrategias">
            ${estrategiasHtml}
          </div>

          <div class="colab-card-actions">
            ${telefonoPrincipal ? `
              <a href="tel:${escapar(telefonoPrincipal)}" class="btn-mobile-touch btn-mobile-call">
                ${iconHtml('comunicacion.llamar', { size: 14 })}
                <span>Llamar</span>
              </a>
            ` : ''}
            ${tieneCelular ? `
              <a href="https://wa.me/51${escapar(c.celular)}?text=Hola%20${encodeURIComponent(c.nombres)}%2C%20le%20escribimos%20del%20Programa%20Desarrollo%20Infantil%20PDI" target="_blank" rel="noopener noreferrer" class="btn-mobile-touch btn-mobile-wa">
                ${iconHtml('dispositivo.movil', { size: 14 })}
                <span>WhatsApp</span>
              </a>
            ` : ''}
            <button type="button" class="btn-mobile-touch btn-mobile-edit" ${attrsDe(`window.editarColaborador('${escapar(c.id)}')`)}>
              ${iconHtml('accion.editar', { size: 14 })}
              <span>Ficha</span>
            </button>
          </div>
        </article>
      `;
    }).join(''));
  },

  actualizarCamposContextualesModal(tipo) {
    const camposCol = document.getElementById('colabCamposColegio');
    if (!camposCol) return;

    const cat = clasificarCategoria(tipo);
    camposCol.style.display = cat === 'colegios' ? 'grid' : 'none';
  },

  filterBySearch(val) {
    busquedaActual = val || '';
    const btnClear = document.getElementById('btnColabSearchClear');
    if (btnClear) {
      btnClear.style.display = busquedaActual ? 'inline-flex' : 'none';
    }
    this.aplicarFiltrosYOrden();
  },

  clearSearch() {
    busquedaActual = '';
    const input = document.getElementById('inputColabSearch');
    if (input) input.value = '';
    const btnClear = document.getElementById('btnColabSearchClear');
    if (btnClear) btnClear.style.display = 'none';
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    this.aplicarFiltrosYOrden();
  },

  setFilterDistrito(d) {
    filtroDistritoActual = (d === 'all' || !d) ? '' : d;
    document.getElementById('dropdownColabDistrito')?.classList.remove('open');
    this.aplicarFiltrosYOrden();
  },

  setFilterEstrategia(e) {
    filtroEstrategiaActual = (e === 'all' || !e) ? '' : e;
    document.getElementById('dropdownColabEstrategia')?.classList.remove('open');
    this.aplicarFiltrosYOrden();
  },

  setFilterRol(r) {
    filtroRolActual = (r === 'all' || !r) ? '' : r;
    document.getElementById('dropdownColabRol')?.classList.remove('open');
    this.aplicarFiltrosYOrden();
  },

  setFilterEstado(est) {
    filtroEstadoActual = (est === 'all' || !est) ? '' : est;
    document.getElementById('dropdownColabEstado')?.classList.remove('open');
    this.aplicarFiltrosYOrden();
  },

  removeChip(tipo) {
    if (tipo === 'distrito') filtroDistritoActual = '';
    if (tipo === 'estrategia') filtroEstrategiaActual = '';
    if (tipo === 'rol') filtroRolActual = '';
    if (tipo === 'estado') filtroEstadoActual = '';
    this.aplicarFiltrosYOrden();
  },

  resetFilters() {
    busquedaActual = '';
    filtroDistritoActual = '';
    filtroEstrategiaActual = '';
    filtroRolActual = '';
    filtroEstadoActual = '';
    const input = document.getElementById('inputColabSearch');
    if (input) input.value = '';
    const btnClear = document.getElementById('btnColabSearchClear');
    if (btnClear) btnClear.style.display = 'none';
    if (typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    this.aplicarFiltrosYOrden();
  },

  sort(criterio) {
    ordenActual = criterio || 'apellido-asc';
    this._sortMenu?.sync(ordenActual);
    this.aplicarFiltrosYOrden();
  },

  /** Opciones del select de sede: catálogo, directorio de sedes y valores ya
   *  usados en el padrón. Hay sedes fuera del catálogo (El Agustino) que solo
   *  se conocen por los registros existentes. */
  actualizarOpcionesSede() {
    const select = document.getElementById('colabSede');
    if (!select) return;
    const actual = select.value;
    const nombres = new Set(SEDES_NOMBRES);
    (window.PDI?.SedeModel?.getAll?.() || []).forEach((s) => {
      const nombre = String(s?.nombre || '').trim();
      if (nombre) nombres.add(nombre);
    });
    ColaboradorModel.getAll().forEach((c) => {
      const nombre = String(c?.sedeInstitucion || '').trim();
      if (nombre) nombres.add(nombre);
    });
    if (actual) nombres.add(actual);
    const ordenadas = [...nombres].sort((a, b) => a.localeCompare(b, 'es'));
    select.innerHTML = '<option value="">-- Seleccionar --</option>'
      + ordenadas.map((n) => `<option value="${escapar(n)}">${escapar(n)}</option>`).join('');
    if (actual) select.value = actual;
  },

  /** Distrito de una sede: catálogo, directorio o nombre de distrito. */
  distritoDeSedeSeleccionada(nombre) {
    const valor = String(nombre || '').trim();
    if (!valor) return '';
    const delCatalogo = distritoDeSede(valor);
    if (delCatalogo) return delCatalogo;
    const sede = (window.PDI?.SedeModel?.getAll?.() || [])
      .find((s) => String(s?.nombre || '').trim() === valor);
    if (sede?.distrito) return sede.distrito;
    return DISTRITOS.includes(valor) ? valor : '';
  },

  /** Comprime y previsualiza la foto elegida en el drawer. */
  async _subirFoto(input) {
    const file = input?.files?.[0];
    if (!file) return;
    const token = (this._fotoToken || 0) + 1;
    this._fotoToken = token;
    try {
      const comprimida = await comprimirImagen(file, 'perfil');
      if (this._fotoToken !== token) return;
      this._fotoTemp = comprimida;
      this._renderFoto(comprimida);
    } catch (err) {
      if (input) input.value = '';
      ToastView.show('Imagen no válida', err?.message || 'No se pudo procesar la imagen.', 'error');
    }
  },

  _quitarFoto() {
    this._fotoToken = (this._fotoToken || 0) + 1;
    this._fotoTemp = null;
    const input = document.getElementById('colabFotoInput');
    if (input) input.value = '';
    this._renderFoto(null, this._inicialesColaborador());
  },

  _inicialesColaborador() {
    const nombres = document.getElementById('colabNombres')?.value || '';
    const apellidos = document.getElementById('colabApellidos')?.value || '';
    return `${nombres.trim().charAt(0)}${apellidos.trim().charAt(0)}`.toUpperCase();
  },

  _renderFoto(fotoUrl, iniciales = '') {
    const preview = document.getElementById('colabFotoPreview');
    const quitar = document.getElementById('colabFotoQuitarBtn');
    if (!preview) return;
    if (fotoUrl) {
      preview.innerHTML = `<img src="${escapar(fotoUrl)}" alt="">`;
    } else if (iniciales) {
      preview.innerHTML = `<span class="colab-photo-initials">${escapar(iniciales)}</span>`;
    } else {
      preview.innerHTML = `<span class="colab-photo-icon" aria-hidden="true">${iconHtml('persona.usuario', { size: 22 })}</span>`;
    }
    if (quitar) quitar.hidden = !fotoUrl;
  },

  openModalNuevo() {
    this.actualizarOpcionesSede();
    const modal = document.getElementById('modalColaborador');
    const form = document.getElementById('formColaborador');
    const title = document.getElementById('modalColabTitle');
    const idInput = document.getElementById('colabEditId');

    if (!modal || !form) return;

    form.reset();
    if (idInput) idInput.value = '';
    if (title) title.textContent = 'Nuevo Colaborador o Institución Aliada';

    // Desmarcar checkboxes de estrategias
    form.querySelectorAll('input[name="colabEstrategias"]').forEach(cb => cb.checked = false);

    // Ajustar categoría predeterminada según la pestaña activa
    const selectTipo = document.getElementById('colabTipo');
    if (selectTipo) {
      selectTipo.value = categoriaTabActual === 'iglesias'
        ? 'Pastor(a) / Líder Comunitario'
        : 'Director(a) I.E.';
      this.actualizarCamposContextualesModal(selectTipo.value);
    }

    this._fotoToken = (this._fotoToken || 0) + 1;
    this._fotoTemp = null;
    this._renderFoto(null);

    modal.removeAttribute('inert');
    modal.removeAttribute('aria-hidden');
    modal.classList.add('open');
    modal.classList.add('active');

    const resetScroll = () => {
      modal.scrollTop = 0;
      const drawerBox = modal.querySelector('.drawer-box');
      if (drawerBox) drawerBox.scrollTop = 0;
      const modalBody = modal.querySelector('.modal-body');
      if (modalBody) {
        window.__pdiScroll?.resetEl?.(modalBody);
        modalBody.scrollTop = 0;
      }
    };
    resetScroll();
    requestAnimationFrame(resetScroll);
    setTimeout(resetScroll, 60);

    this.enfocarPrimerCampo();
  },

  openModalEditar(id) {
    this.actualizarOpcionesSede();
    const colab = ColaboradorModel.getById(id);
    if (!colab) return;

    const modal = document.getElementById('modalColaborador');
    const form = document.getElementById('formColaborador');
    const title = document.getElementById('modalColabTitle');
    const idInput = document.getElementById('colabEditId');

    if (!modal || !form) return;

    if (idInput) idInput.value = colab.id;
    if (title) title.textContent = `Editar Ficha: ${colab.codigo}`;

    document.getElementById('colabNombres').value = colab.nombres || '';
    document.getElementById('colabApellidos').value = colab.apellidos || '';
    document.getElementById('colabDni').value = colab.dni || '';
    document.getElementById('colabCelular').value = colab.celular || '';
    document.getElementById('colabTelefonoFijo').value = colab.telefonoFijo || '';
    document.getElementById('colabEmail').value = colab.email || '';
    document.getElementById('colabDistrito').value = colab.distrito || 'Comas';
    document.getElementById('colabSede').value = colab.sedeInstitucion || '';
    document.getElementById('colabInstitucion').value = colab.institucion || '';
    document.getElementById('colabDenominacion').value = colab.denominacion || '';
    document.getElementById('colabDireccion').value = colab.direccion || '';
    document.getElementById('colabTipo').value = colab.tipoColaborador || 'Director(a) I.E.';
    document.getElementById('colabCodigoModular').value = colab.codigoModular || '';
    document.getElementById('colabNivel').value = colab.nivel || '';
    document.getElementById('colabTurno').value = colab.turno || '';
    document.getElementById('colabEstado').value = colab.estado || 'Activo';
    document.getElementById('colabObservaciones').value = colab.observaciones || '';

    this.actualizarCamposContextualesModal(colab.tipoColaborador);

    this._fotoTemp = colab.fotoUrl || null;
    this._renderFoto(this._fotoTemp, this._inicialesColaborador());

    // Marcar estrategias
    const ests = Array.isArray(colab.estrategias) ? colab.estrategias : [];
    form.querySelectorAll('input[name="colabEstrategias"]').forEach(cb => {
      cb.checked = ests.includes(cb.value);
    });

    modal.removeAttribute('inert');
    modal.removeAttribute('aria-hidden');
    modal.classList.add('open');
    modal.classList.add('active');

    const resetScroll = () => {
      modal.scrollTop = 0;
      const drawerBox = modal.querySelector('.drawer-box');
      if (drawerBox) drawerBox.scrollTop = 0;
      const modalBody = modal.querySelector('.modal-body');
      if (modalBody) {
        window.__pdiScroll?.resetEl?.(modalBody);
        modalBody.scrollTop = 0;
      }
    };
    resetScroll();
    requestAnimationFrame(resetScroll);
    setTimeout(resetScroll, 60);

    this.enfocarPrimerCampo();
  },

  /**
   * El <select> nativo está oculto y marcado aria-hidden por customSelect:
   * enfocarlo no muestra nada y deja el teclado sin punto de partida. El foco
   * va al disparador visible (y al select solo si aún no está mejorado).
   */
  enfocarPrimerCampo() {
    const select = document.getElementById('colabTipo');
    if (!select) return;
    const trigger = select.closest('.pdi-select')?.querySelector('.pdi-select-trigger');
    (trigger || select).focus({ preventScroll: true });
  },

  cerrarModal() {
    const modal = document.getElementById('modalColaborador');
    if (modal) {
      modal.classList.remove('active');
      modal.classList.remove('open');
      modal.setAttribute('inert', '');
      modal.setAttribute('aria-hidden', 'true');
      const drawerBox = modal.querySelector('.drawer-box');
      if (drawerBox) drawerBox.scrollTop = 0;
      const body = modal.querySelector('.modal-body');
      if (body) {
        window.__pdiScroll?.resetEl?.(body);
        body.scrollTop = 0;
      }
    }
  },

  // --- Ficha de lectura (ojo) ----------------------------------------------

  ver(id) {
    const colab = ColaboradorModel.getById(id);
    const modal = document.getElementById('modalColaboradorVer');
    if (!colab || !modal) return;

    this._verDisparador = document.activeElement;
    this._colabVer = colab;
    this._pintarVer(colab);

    modal.removeAttribute('inert');
    modal.removeAttribute('aria-hidden');
    modal.classList.add('open', 'active');

    requestAnimationFrame(() => {
      // En móvil SheetController oculta la X: el foco va a la hoja.
      const cerrar = document.getElementById('btnCerrarColabVer');
      const caja = modal.querySelector('.modal-box');
      const destino = cerrar && getComputedStyle(cerrar).display !== 'none' ? cerrar : caja;
      destino?.focus({ preventScroll: true });
    });
  },

  _pintarVer(colab) {
    const set = (id, texto) => {
      const el = document.getElementById(id);
      if (el) el.textContent = texto || '—';
    };

    const iniciales = `${(colab.nombres || '')[0] || ''}${(colab.apellidos || '')[0] || ''}`.toUpperCase();
    const foto = document.getElementById('colabVerFoto');
    if (foto) {
      foto.innerHTML = colab.fotoUrl
        ? `<img src="${escapar(colab.fotoUrl)}" alt="">`
        : `<span class="colab-ver-initials">${escapar(iniciales || 'IE')}</span>`;
    }

    set('colabVerCodigo', [colab.codigo, colab.sedeInstitucion].filter(Boolean).join(' · '));
    set('colabVerNombre', `${colab.nombres || ''} ${colab.apellidos || ''}`.trim());
    set('colabVerCodigoRail', colab.codigo || '');

    const estado = document.getElementById('colabVerEstado');
    if (estado) {
      const activo = (colab.estado || 'Activo') === 'Activo';
      estado.className = `read-status ${activo ? 'is-active' : 'is-off'}`;
      estado.innerHTML = `<span class="read-status-dot"></span>${escapar(colab.estado || 'Activo')}`;
    }

    set('colabVerInstitucion', colab.institucion || 'No registrada');
    set('colabVerRol', [colab.tipoColaborador, colab.denominacion].filter(Boolean).join(' · '));
    set('colabVerDni', colab.dni || 'Sin DNI');
    set('colabVerIngreso', colab.fechaIngreso || 'No registrado');
    set('colabVerSede', [colab.sedeInstitucion, colab.distrito].filter(Boolean).join(' · ') || 'Sin sede');

    const programas = document.getElementById('colabVerProgramas');
    if (programas) {
      const estrategias = Array.isArray(colab.estrategias) ? colab.estrategias : [];
      programas.innerHTML = estrategias.length
        ? estrategias.map((e) => `<span class="badge-estrategia-mini">${escapar(e)}</span>`).join('')
        : '<span class="colab-ver-text">No disponible</span>';
    }

    const celular = document.getElementById('colabVerCelular');
    if (celular) {
      celular.innerHTML = colab.celular
        ? `<a href="tel:${escapar(colab.celular)}">${escapar(formatearTelefono(colab.celular))}</a>`
        : 'Sin teléfono';
    }

    const email = document.getElementById('colabVerEmail');
    if (email) {
      email.innerHTML = colab.email
        ? `<a href="mailto:${escapar(colab.email)}" target="_blank" rel="noopener noreferrer">${escapar(colab.email)}</a>`
        : 'Sin correo';
    }

    set('colabVerDireccion', colab.direccion || 'No registrada');
    set('colabVerNotas', colab.observaciones || 'Sin observaciones registradas.');

    const whatsapp = document.getElementById('colabVerWhatsapp');
    if (whatsapp) {
      const cel = esCelularValido(colab.celular) ? String(colab.celular).replace(/\D/g, '') : '';
      if (cel) {
        const texto = encodeURIComponent(`Hola ${colab.nombres || ''}, le escribimos del Programa Desarrollo Infantil PDI`);
        whatsapp.href = `https://wa.me/51${cel}?text=${texto}`;
        whatsapp.hidden = false;
      } else {
        whatsapp.removeAttribute('href');
        whatsapp.hidden = true;
      }
    }

    const correo = document.getElementById('colabVerCorreo');
    if (correo) {
      if (colab.email) {
        correo.href = `mailto:${colab.email}`;
        correo.hidden = false;
      } else {
        correo.removeAttribute('href');
        correo.hidden = true;
      }
    }
  },

  cerrarVer() {
    const modal = document.getElementById('modalColaboradorVer');
    if (!modal) return;

    modal.classList.remove('active', 'open');
    modal.setAttribute('inert', '');
    modal.setAttribute('aria-hidden', 'true');

    const body = modal.querySelector('.colab-ver-body');
    if (body) body.scrollTop = 0;

    const disparador = this._verDisparador;
    this._verDisparador = null;
    this._colabVer = null;
    if (disparador?.isConnected && typeof disparador.focus === 'function') {
      disparador.focus({ preventScroll: true });
    }
  },

  editarDesdeVer() {
    const id = this._colabVer?.id;
    this.cerrarVer();
    if (id) this.openModalEditar(id);
  },

  async guardar() {
    // Un doble clic (o Enter repetido) no debe crear dos fichas: el botón
    // queda deshabilitado mientras la nube responde.
    if (this._guardando) return;

    const idInput = document.getElementById('colabEditId');
    const isEdit = idInput && idInput.value;

    const nombres = document.getElementById('colabNombres').value.trim();
    const apellidos = document.getElementById('colabApellidos').value.trim();
    const dni = document.getElementById('colabDni').value.trim();
    const celular = document.getElementById('colabCelular').value.trim();
    const telefonoFijo = document.getElementById('colabTelefonoFijo').value.trim();
    const email = document.getElementById('colabEmail').value.trim();
    const distrito = document.getElementById('colabDistrito').value;
    const sedeInstitucion = document.getElementById('colabSede').value.trim();
    const institucion = document.getElementById('colabInstitucion').value.trim();
    const denominacion = document.getElementById('colabDenominacion').value.trim();
    const direccion = document.getElementById('colabDireccion').value.trim();
    const tipoColaborador = document.getElementById('colabTipo').value;
    const codigoModular = document.getElementById('colabCodigoModular').value.trim();
    const nivel = document.getElementById('colabNivel').value;
    const turno = document.getElementById('colabTurno').value;
    const estado = document.getElementById('colabEstado').value;
    const observaciones = document.getElementById('colabObservaciones').value.trim();

    const form = document.getElementById('formColaborador');
    const estrategias = [];
    if (form) {
      form.querySelectorAll('input[name="colabEstrategias"]:checked').forEach(cb => {
        estrategias.push(cb.value);
      });
    }

    const payload = {
      nombres,
      apellidos,
      dni,
      celular,
      telefonoFijo,
      email,
      distrito,
      sedeInstitucion,
      institucion,
      fotoUrl: this._fotoTemp || '',
      denominacion,
      direccion,
      tipoColaborador,
      codigoModular,
      nivel,
      turno,
      estrategias: estrategias.length > 0 ? estrategias : ['Desayuno Infantil'],
      estado,
      observaciones
    };

    const validacion = validarDatosColaborador(payload);
    if (!validacion.valido) {
      ToastView.show('Datos Incompletos o Inválidos', validacion.errores[0], 'error');
      return;
    }

    this._guardando = true;
    const boton = document.getElementById('btnGuardarColab');
    if (boton) boton.disabled = true;

    try {
      if (isEdit) {
        const previo = ColaboradorModel.getAll().find((c) => String(c.id) === String(idInput.value));
        const act = await ColaboradorModel.update(idInput.value, payload);
        // La nube rechazó la edición: la capa de datos ya avisó el motivo y
        // la ficha visible sigue intacta. No se cierra el drawer.
        if (!act) return;
        ToastView.show('Ficha Actualizada', `${act.apellidos}, ${act.nombres} ha sido actualizado con éxito.`, 'success');
        const campos = {
          nombres: 'Nombres', apellidos: 'Apellidos', dni: 'DNI', telefono: 'Teléfono',
          email: 'Correo', distrito: 'Distrito', sedeInstitucion: 'Sede / institución',
          institucion: 'Institución', denominacion: 'Denominación', direccion: 'Dirección',
          tipoColaborador: 'Tipo de colaborador', codigoModular: 'Código modular',
          nivel: 'Nivel', turno: 'Turno', estrategias: 'Estrategias', estado: 'Estado',
          observaciones: 'Observaciones',
        };
        const recortar = (obj) => Object.fromEntries(Object.keys(campos).map((k) => [k, obj?.[k]]));
        const diff = previo && typeof AuditModel.calcularDiff === 'function'
          ? AuditModel.calcularDiff(recortar(previo), recortar(act), campos)
          : null;
        if (AuditModel && typeof AuditModel.addLog === 'function') {
          AuditModel.addLog({
            action: 'colaboradores.edicion',
            entity: act.codigo,
            detail: `Actualizó la ficha de ${act.apellidos}, ${act.nombres}.`,
            diff,
            entidad_tipo: 'colaborador',
            entidad_etiqueta: `${act.apellidos}, ${act.nombres}`,
            sede: [act.sedeInstitucion, act.distrito].filter(Boolean).join(' · '),
          });
        }
      } else {
        const creado = await ColaboradorModel.create(payload);
        if (!creado) return;
        ToastView.show('Colaborador Registrado', `${creado.codigo}: ${creado.apellidos}, ${creado.nombres} fue añadido a la red.`, 'success');
        if (AuditModel && typeof AuditModel.registrarAccion === 'function') {
          AuditModel.registrarAccion('Alta Colaborador', `Registró a ${creado.codigo} (${creado.apellidos})`, creado.codigo, [creado.sedeInstitucion, creado.distrito].filter(Boolean).join(' · '));
        }
      }

      this.cerrarModal();
      this.render();
    } finally {
      this._guardando = false;
      if (boton) boton.disabled = false;
    }
  },

  async eliminar(id) {
    // Evita abrir dos confirmaciones si se hace doble clic en la papelera.
    if (this._eliminando) return;
    const colab = ColaboradorModel.getById(id);
    if (!colab) return;

    this._eliminando = true;
    try {
      const aceptar = await confirmar({
        titulo: 'Dar de baja colaborador',
        mensaje: `¿Estás seguro de dar de baja la ficha de ${colab.apellidos}, ${colab.nombres}?`,
        confirmar: 'Dar de baja',
        cancelar: 'Cancelar',
        peligro: true,
      });
      if (!aceptar) return;

      const ok = await ColaboradorModel.delete(id);
      // Si la nube falla, la ficha sigue en el directorio y la capa de datos
      // ya mostró el motivo. No se anuncia una baja que no ocurrió.
      if (!ok) return;

      ToastView.show('Ficha Eliminada', `Se dio de baja el registro de ${colab.codigo}.`, 'info');
      if (AuditModel && typeof AuditModel.registrarAccion === 'function') {
        AuditModel.registrarAccion('Baja Colaborador', `Dio de baja la ficha de ${colab.codigo}`, colab.codigo, [colab.sedeInstitucion, colab.distrito].filter(Boolean).join(' · '));
      }
      this.render();
    } finally {
      this._eliminando = false;
    }
  },

  exportCSV() {
    const datos = this._ultimaLista?.length ? this._ultimaLista : ColaboradorModel.getAll();
    if (!datos || datos.length === 0) {
      ToastView.show('Sin datos para exportar', 'No hay colaboradores en esta vista.', 'warning');
      return '';
    }

    const encabezados = [
      'Codigo', 'Categoria', 'Rol_Institucional', 'Entidad_Sede', 'Institucion_IE', 'Codigo_Modular',
      'Nivel', 'Turno', 'Apellidos', 'Nombres', 'DNI', 'Distrito',
      'Celular_WhatsApp', 'Telefono_Fijo', 'Email', 'Programas_Articulados', 'Estado'
    ];

    const filas = datos.map(c => [
      c.codigo,
      c.categoria || clasificarCategoria(c.tipoColaborador),
      c.tipoColaborador,
      c.sedeInstitucion,
      c.institucion || '',
      c.codigoModular || '',
      c.nivel || '',
      c.turno || '',
      c.apellidos,
      c.nombres,
      c.dni || '',
      c.distrito,
      c.celular || '',
      c.telefonoFijo || '',
      c.email || '',
      (c.estrategias || []).join('; '),
      c.estado
    ]);

    return CsvExporter.descargar(
      `directorio_colaboradores_pdi_${hoyLocal()}.csv`,
      encabezados,
      filas,
    );
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.ColaboradoresView = ColaboradoresView;
  window.filterColabSearch = val => ColaboradoresView.filterBySearch(val);
  window.clearColabSearch = () => ColaboradoresView.clearSearch();
  window.openNuevoColaborador = () => ColaboradoresView.openModalNuevo();
  window.verColaborador = id => ColaboradoresView.ver(id);
  window.editarColaborador = id => ColaboradoresView.openModalEditar(id);
  window.eliminarColaborador = id => ColaboradoresView.eliminar(id);
  window.cerrarModalColaborador = () => ColaboradoresView.cerrarModal();
  window.exportColaboradoresCSV = () => {
    const boton = document.getElementById('btnExportColabCSV');
    const datos = ColaboradoresView._ultimaLista?.length
      ? ColaboradoresView._ultimaLista
      : ColaboradorModel.getAll();
    window.PDI?.Exportar?.solicitar({
      id: 'colaboradores',
      boton,
      titulo: 'Exportar directorio de colaboradores',
      subtitulo: 'Red territorial, instituciones y roles',
      descripcion: 'Se generará un archivo CSV con los colaboradores visibles y sus datos de contacto.',
      unidad: 'colaboradores',
      legal: 'Ley N.° 29733 (Datos Personales)',
      datos,
      generar: () => ColaboradoresView.exportCSV(),
    });
  };
  window.setFilterColabDistrito = d => ColaboradoresView.setFilterDistrito(d);
  window.setFilterColabEstrategia = e => ColaboradoresView.setFilterEstrategia(e);
  window.setFilterColabRol = r => ColaboradoresView.setFilterRol(r);
  window.setFilterColabEstado = est => ColaboradoresView.setFilterEstado(est);
  window.setColabTab = cat => ColaboradoresView.setTabCategoria(cat);
  window.resetColabFilters = () => ColaboradoresView.resetFilters();
  window.removeColabFilterChip = t => ColaboradoresView.removeChip(t);
  window.sortColaboradores = s => ColaboradoresView.sort(s);
}
