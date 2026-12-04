# Voluntariados · Sesiones de capacitación como subvista — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convertir “Sesiones de capacitación” en una subvista con pestañas dentro de Voluntariados, con resumen, búsqueda, filtro, orden, empty state y tabla/tarjetas consistentes con las demás subvistas.

**Architecture:** Dos paneles dentro de `voluntariados.astro` (`Voluntarios` y `Sesiones de capacitación`) gobernados por `VoluntariadosView.cambiarVista()`. La subvista reutiliza `SesionModel` y `ModalSesionA6`; el modelo gana una métrica de asistencias y la vista gana estado de filtros/orden y un render con empty state. Los estilos nuevos viven en `views-voluntariados.css` usando los tokens existentes.

**Tech Stack:** Astro (página estática), JavaScript ES modules sin framework, CSS con variables del proyecto, `node:test` para pruebas de fuente y helpers puros.

**Spec:** `docs/superpowers/specs/2026-12-04-voluntariados-sesiones-subview-design.md`

## Global Constraints

- Tocar solo: `src/pages/voluntariados.astro`, `src/scripts/views/VoluntariadosView.js`, `src/scripts/models/SesionModel.js`, `src/scripts/utils/sesionesVista.js`, `src/styles/views-voluntariados.css`, `tests/voluntariados-sesiones-subview.test.js`. Si una aserción existente de `tests/voluntariados-fase2.test.js` se rompe por el markup, actualizarla solo para reflejar los IDs que se conservan.
- Conservar estos IDs y contratos: `cardSesionesA6`, `tbodySesionesA6`, `mobileCardsSesionesA6`, `btnExportSesionesCSV`, `ModalSesionA6`, `SesionDetalleModal`, `exportarSesionesCSV`, `openDetalleSesion`.
- No crear ruta nueva ni entrada de sidebar. La URL de la subvista es `/voluntariados?tab=sesiones`.
- Reutilizar `SesionModel` y `ModalSesionA6`; no cambiar esquema, sincronización ni el alta compartida con Salud.
- Sin columna “Estado”: `SesionModel` no persiste `estado`.
- Sin animación de pestaña; solo estado activo y `aria-selected`.
- Usar tokens existentes (`--surface-1`, `--surface-2`, `--border-subtle`, `--text-main`, `--text-muted`, `--text-dim`, `--radius-*`, `--shadow-sm`). Sin hex nuevos.
- Sin `!important`, sin `transition: all`, sin hover fuera de `@media (hover: hover) and (pointer: fine)`.
- Touch mínimo 44 px en móvil; foco visible; nada depende solo de hover.
- Baseline de pruebas: 4 fallos conocidos (`dashboard-casos-sueltos:47`, `educativo-ui:90`, `educativo-ui:129`, `motion-guard:145`). No introducir fallos nuevos.
- No iniciar servidores de fondo. La verificación visual se hace en el navegador con HMR existente.

## Review Focus

- **Sin sesiones:** no debe quedar una tabla vacía; debe verse el empty state con “Registrar la primera sesión” y el exportar no debe ofrecer una descarga vacía.
- **Filtros sin coincidencias:** el copy y la acción cambian a “Sin coincidencias” + “Limpiar filtros”; no debe invitar a registrar la primera sesión.
- **Sesiones legadas:** `legado: true` no cuenta en métricas, tabla ni filtros; el historial nominal sigue viviendo en la ficha de cada voluntaria.
- **Asistencias sin detalle nominal:** si `asistentes` está vacío pero `participantesAdultos > 0`, la métrica suma esos adultos; no debe mostrar 0.
- **Deep link / SPA:** `/voluntariados?tab=sesiones` abre la subvista y la pestaña correcta; volver a Voluntariados sin `tab` abre el padrón; el sidebar sigue en “Padrón de Voluntarios”.

---

### Task 1: Helpers puros y métrica de asistencias

**Files:**
- Create: `src/scripts/utils/sesionesVista.js`
- Modify: `src/scripts/models/SesionModel.js:71-79`
- Test: `tests/voluntariados-sesiones-subview.test.js` (create)

**Interfaces:**
- Consumes: la forma de sesión de `mapearSesiones()` (`fecha`, `sede`, `distrito`, `tematica`, `facilitadorNombre`, `observaciones`, `asistentes`, `participantesAdultos`, `canastasDonadas`, `legado`).
- Produces:
  - `asistentesDeSesion(sesion): number`
  - `estadisticasSesiones(sesiones): { total: number, asistencias: number, canastas: number }`
  - `SesionModel.stats(): { total: number, asistencias: number, canastas: number }` delegando en `estadisticasSesiones(this._data)`.

- [ ] **Step 1: Write the failing test**

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { asistentesDeSesion, estadisticasSesiones } from '../src/scripts/utils/sesionesVista.js';

const sesionesStats = [
  { asistentes: [{ codigo: 'V1' }, { codigo: 'V2' }], participantesAdultos: 0, canastasDonadas: 5, legado: false },
  { asistentes: [], participantesAdultos: 3, canastasDonadas: 2, legado: false },
  { asistentes: [{ codigo: 'V9' }], participantesAdultos: 0, canastasDonadas: 99, legado: true },
];

test('asistentesDeSesion usa el detalle nominal o el total de adultos', () => {
  assert.equal(asistentesDeSesion(sesionesStats[0]), 2);
  assert.equal(asistentesDeSesion(sesionesStats[1]), 3);
  assert.equal(asistentesDeSesion({}), 0);
});

test('estadisticasSesiones suma sesiones, asistencias y canastas sin legado', () => {
  assert.deepEqual(estadisticasSesiones(sesionesStats), { total: 2, asistencias: 5, canastas: 7 });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: FAIL; el módulo `sesionesVista.js` no existe.

- [ ] **Step 3: Create the pure helpers and delegate from the model**

`src/scripts/utils/sesionesVista.js`:

```js
export function asistentesDeSesion(sesion) {
  return Array.isArray(sesion?.asistentes) && sesion.asistentes.length
    ? sesion.asistentes.length
    : Number(sesion?.participantesAdultos) || 0;
}

export function estadisticasSesiones(sesiones = []) {
  const vigentes = (Array.isArray(sesiones) ? sesiones : []).filter((sesion) => !sesion.legado);
  return {
    total: vigentes.length,
    asistencias: vigentes.reduce((total, sesion) => total + asistentesDeSesion(sesion), 0),
    canastas: vigentes.reduce((total, sesion) => total + (Number(sesion.canastasDonadas) || 0), 0),
  };
}
```

En `SesionModel.stats()`:

```js
import { estadisticasSesiones } from '../utils/sesionesVista.js';

stats() {
  return estadisticasSesiones(this._data);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: PASS con 2 tests.

- [ ] **Step 5: Commit**

```bash
git add src/scripts/utils/sesionesVista.js src/scripts/models/SesionModel.js tests/voluntariados-sesiones-subview.test.js
git commit -m "feat(voluntariados): helpers puros y asistencias de sesiones"
```

---

### Task 2: Filtros, orden y estado de la subvista

**Files:**
- Modify: `src/scripts/utils/sesionesVista.js`
- Modify: `src/scripts/views/VoluntariadosView.js` (wrappers cerca de `_renderSesiones`, estado en el objeto)
- Test: `tests/voluntariados-sesiones-subview.test.js`

**Interfaces:**
- Consumes: `asistentesDeSesion`, `estadisticasSesiones`.
- Produces:
  - `normalizarTexto(valor): string`
  - `filtrarSesiones(sesiones, filtros): Session[]` con `filtros = { q, sede, orden }`
  - `sedesDeSesiones(sesiones): string[]`
  - `estadoSesiones(sesiones, filtros): 'vacio' | 'sin-coincidencias' | 'lista'`
  - `VoluntariadosView._sesionesFiltros: { q: string, sede: string, orden: 'reciente' | 'antigua' | 'sede' | 'asistentes' }`
  - `_sesionesVisibles(): Session[]`, `_sesionesSedes(): string[]`, `_sesionesResumen(): { total, asistencias, canastas }`, `_estadoSesiones(): 'vacio' | 'sin-coincidencias' | 'lista' | 'error'`

- [ ] **Step 1: Write the failing tests**

Añadir al mismo test file (sin importar el modelo ni la vista, que dependen de `db.js`/DOM):

```js
import {
  estadoSesiones,
  filtrarSesiones,
  sedesDeSesiones,
} from '../src/scripts/utils/sesionesVista.js';

const sesiones = [
  { id: 's1', fecha: '2026-10-01', sede: 'Comas', distrito: 'Comas', tematica: 'Higiene', facilitadorNombre: 'Ana', asistentes: [{ codigo: 'V1' }], participantesAdultos: 1, canastasDonadas: 2, legado: false },
  { id: 's2', fecha: '2026-10-03', sede: 'Carabayllo', distrito: 'Carabayllo', tematica: 'Malnutrición', facilitadorNombre: 'Luis', asistentes: [], participantesAdultos: 4, canastasDonadas: 3, legado: false },
  { id: 's3', fecha: '2026-10-02', sede: 'Comas', distrito: 'Comas', tematica: 'Lactancia', facilitadorNombre: 'Ana', asistentes: [{ codigo: 'V2' }, { codigo: 'V3' }], participantesAdultos: 2, canastasDonadas: 1, legado: false },
  { id: 'legado', fecha: '2025-01-01', sede: 'Comas', tematica: 'Viejo', asistentes: [{ codigo: 'V9' }], canastasDonadas: 99, legado: true },
];

test('filtrarSesiones busca sin tildes y ordena por fecha reciente', () => {
  const filtros = { q: 'malnutricion', sede: 'all', orden: 'reciente' };
  assert.deepEqual(filtrarSesiones(sesiones, filtros).map((s) => s.id), ['s2']);
});

test('filtrarSesiones filtra por sede y ordena por asistentes', () => {
  const filtros = { q: '', sede: 'Comas', orden: 'asistentes' };
  assert.deepEqual(filtrarSesiones(sesiones, filtros).map((s) => s.id), ['s3', 's1']);
});

test('sedesDeSesiones excluye legado y ordena A-Z', () => {
  assert.deepEqual(sedesDeSesiones(sesiones), ['Carabayllo', 'Comas']);
});

test('estadoSesiones distingue vacio, sin coincidencias y lista', () => {
  assert.equal(estadoSesiones([], { q: '', sede: 'all', orden: 'reciente' }), 'vacio');
  assert.equal(estadoSesiones(sesiones, { q: 'no-existe', sede: 'all', orden: 'reciente' }), 'sin-coincidencias');
  assert.equal(estadoSesiones(sesiones, { q: '', sede: 'all', orden: 'reciente' }), 'lista');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: FAIL; faltan `filtrarSesiones`, `sedesDeSesiones`, `estadoSesiones`.

- [ ] **Step 3: Implement the pure helpers**

Añadir a `sesionesVista.js`:

```js
export function normalizarTexto(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filtrarSesiones(sesiones = [], filtros = {}) {
  const q = normalizarTexto(filtros.q);
  const sede = String(filtros.sede || 'all');
  let lista = (Array.isArray(sesiones) ? sesiones : []).filter((sesion) => !sesion.legado);
  if (sede !== 'all') lista = lista.filter((sesion) => sesion.sede === sede);
  if (q) {
    lista = lista.filter((sesion) => normalizarTexto([
      sesion.sede, sesion.distrito, sesion.tematica, sesion.facilitadorNombre, sesion.observaciones,
    ].join(' ')).includes(q));
  }
  const porFecha = (a, b) => String(b.fecha || '').localeCompare(String(a.fecha || ''));
  return lista.sort((a, b) => {
    if (filtros.orden === 'antigua') return -porFecha(a, b);
    if (filtros.orden === 'sede') return String(a.sede || '').localeCompare(String(b.sede || ''), 'es') || porFecha(a, b);
    if (filtros.orden === 'asistentes') return asistentesDeSesion(b) - asistentesDeSesion(a) || porFecha(a, b);
    return porFecha(a, b);
  });
}

export function sedesDeSesiones(sesiones = []) {
  return [...new Set(
    (Array.isArray(sesiones) ? sesiones : [])
      .filter((sesion) => !sesion.legado)
      .map((sesion) => sesion.sede)
      .filter(Boolean),
  )].sort((a, b) => String(a).localeCompare(String(b), 'es'));
}

export function estadoSesiones(sesiones = [], filtros = {}) {
  const vigentes = (Array.isArray(sesiones) ? sesiones : []).filter((sesion) => !sesion.legado);
  if (!vigentes.length) return 'vacio';
  return filtrarSesiones(vigentes, filtros).length ? 'lista' : 'sin-coincidencias';
}
```

En `VoluntariadosView`, añadir `_sesionesFiltros: { q: '', sede: 'all', orden: 'reciente' }` y wrappers:

```js
_sesionesVisibles() {
  return filtrarSesiones(SesionModel.getAll(), this._sesionesFiltros);
},

_sesionesSedes() {
  return sedesDeSesiones(SesionModel.getAll());
},

_sesionesResumen() {
  return estadisticasSesiones(SesionModel.getAll());
},

_estadoSesiones() {
  if (SesionModel.getError()) return 'error';
  return estadoSesiones(SesionModel.getAll(), this._sesionesFiltros);
},
```

Importar los helpers:

```js
import {
  estadisticasSesiones,
  estadoSesiones,
  filtrarSesiones,
  sedesDeSesiones,
} from '../utils/sesionesVista.js';
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: PASS con 6 tests.

- [ ] **Step 5: Commit**

```bash
git add src/scripts/utils/sesionesVista.js src/scripts/views/VoluntariadosView.js tests/voluntariados-sesiones-subview.test.js
git commit -m "feat(voluntariados): filtros y resumen de sesiones"
```

---

### Task 3: Markup de pestañas, paneles y subvista

**Files:**
- Modify: `src/pages/voluntariados.astro:48-277`
- Test: `tests/voluntariados-sesiones-subview.test.js`

**Interfaces:**
- Consumes: `SortMenu`, `SEDES_OPERATIVAS`, `ModalSesionA6`, `SesionDetalleModal`.
- Produces DOM IDs:
  - `tabBtnVoluntarios`, `tabBtnSesiones`
  - `viewVoluntariosPadron`, `viewVoluntariosSesiones`
  - `sesionesStatTotal`, `sesionesStatAsistencias`, `sesionesStatCanastas`
  - `buscarSesion`, `filtroSesionSede`, `SesionesSort`
  - `sesionesEmpty`, `btnSesionVacia`, `sesionesTablaWrap`

- [ ] **Step 1: Write the failing source test**

Añadir al test file:

```js
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.join(import.meta.dirname, '..');
const leer = (ruta) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');

test('la pagina declara las dos subvistas y el resumen de sesiones', () => {
  const pagina = leer('src/pages/voluntariados.astro');
  for (const id of [
    'tabBtnVoluntarios', 'tabBtnSesiones',
    'viewVoluntariosPadron', 'viewVoluntariosSesiones',
    'voluntariosHeaderActions',
    'sesionesStatTotal', 'sesionesStatAsistencias', 'sesionesStatCanastas',
    'buscarSesion', 'filtroSesionSede',
    'sesionesEmpty', 'btnSesionVacia', 'sesionesTablaWrap',
  ]) {
    assert.match(pagina, new RegExp(`id="${id}"`));
  }
  assert.match(pagina, /<SortMenu[\s\S]{0,80}id="SesionesSort"/);
  assert.match(pagina, /OPCIONES_ORDEN_SESIONES/);
  assert.match(pagina, /id="cardSesionesA6"/);
  assert.match(pagina, /id="tbodySesionesA6"/);
  assert.match(pagina, /id="mobileCardsSesionesA6"/);
  assert.match(pagina, /id="btnExportSesionesCSV"/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: FAIL; faltan IDs y `OPCIONES_ORDEN_SESIONES`.

- [ ] **Step 3: Add the tab bar and wrap the panels**

En el frontmatter, añadir:

```js
const OPCIONES_ORDEN_SESIONES = [
  { valor: 'reciente', etiqueta: 'Más recientes' },
  { valor: 'antigua', etiqueta: 'Más antiguas' },
  { valor: 'sede', etiqueta: 'Sede (A-Z)' },
  { valor: 'asistentes', etiqueta: 'Más asistentes' },
];
```

Después del `</div>` del `view-header` (línea ~62) y antes de `#cardVoluntariosPadron`, añadir `id="voluntariosHeaderActions"` al `<div class="view-actions">` del header (para ocultar “Nuevo Voluntario” cuando la subvista de sesiones esté activa) y colocar la barra de pestañas:

```html
<div class="voluntarios-view-tabs" role="tablist" aria-label="Secciones de Voluntariados">
  <button type="button" class="voluntarios-tab-btn active" id="tabBtnVoluntarios"
    role="tab" aria-selected="true" aria-controls="viewVoluntariosPadron">
    <Icon name="persona.grupo" size={16} />
    <span>Voluntarios</span>
  </button>
  <button type="button" class="voluntarios-tab-btn" id="tabBtnSesiones"
    role="tab" aria-selected="false" aria-controls="viewVoluntariosSesiones">
    <Icon name="archivo.lista" size={16} />
    <span>Sesiones de capacitación</span>
  </button>
</div>
```

Abrir `viewVoluntariosPadron` antes de `#cardVoluntariosPadron` y cerrarlo después de su tarjeta:

```html
<div class="voluntarios-subview-panel active" id="viewVoluntariosPadron" role="tabpanel" aria-labelledby="tabBtnVoluntarios">
  <div class="card" id="cardVoluntariosPadron" ...>
    ...
  </div>
</div>
```

Abrir `viewVoluntariosSesiones` antes de `#cardSesionesA6` y cerrarlo después de la tarjeta:

```html
<div class="voluntarios-subview-panel" id="viewVoluntariosSesiones" role="tabpanel" aria-labelledby="tabBtnSesiones">
  <div class="card sesiones-card" id="cardSesionesA6">
    ...
  </div>
</div>
```

- [ ] **Step 4: Rebuild the sessions card interior**

Dentro de `#cardSesionesA6`, reemplazar la cabecera y añadir resumen/toolbar/empty state. Mantener los IDs existentes.

Cabecera:

```html
<div class="card-header sesiones-card-header">
  <div class="sesiones-card-heading">
    <h2 class="card-title">Sesiones de capacitación</h2>
    <p class="sesiones-card-subtitle">
      Fecha, sede, temáticas, facilitador y canastas. La asistencia se marca por voluntaria.
    </p>
  </div>
  <div class="sesiones-card-actions">
    <button type="button" class="btn btn--secondary btn--icon export-btn"
      id="btnExportSesionesCSV" data-export="voluntariados-sesiones"
      aria-label="Exportar CSV: sesiones de capacitación" title="Exportar CSV: sesiones de capacitación">
      <Icon name="accion.descargar" size={16} />
    </button>
    <button type="button" class="btn btn--primary" id="btnNuevaSesionA6">
      <Icon name="accion.agregar" size={16} />
      <span>Registrar sesión</span>
    </button>
  </div>
</div>
```

Resumen:

```html
<div class="sesiones-resumen" aria-label="Resumen de sesiones">
  <div class="sesiones-resumen-item">
    <span class="sesiones-resumen-label">Sesiones</span>
    <strong class="sesiones-resumen-val" id="sesionesStatTotal">0</strong>
  </div>
  <div class="sesiones-resumen-item">
    <span class="sesiones-resumen-label">Asistencias</span>
    <strong class="sesiones-resumen-val" id="sesionesStatAsistencias">0</strong>
  </div>
  <div class="sesiones-resumen-item">
    <span class="sesiones-resumen-label">Canastas</span>
    <strong class="sesiones-resumen-val" id="sesionesStatCanastas">0</strong>
  </div>
</div>
```

Toolbar:

```html
<div class="audit-toolbar table-toolbar sesiones-toolbar">
  <div class="audit-search-wrap">
    <Icon name="accion.buscar" size={15} class="audit-search-icon" />
    <input type="search" class="audit-search-input" id="buscarSesion"
      placeholder="Buscar sede, temática o facilitador…" autocomplete="off" aria-label="Buscar sesiones">
  </div>
  <select class="form-control" id="filtroSesionSede" aria-label="Filtrar por sede">
    <option value="all">Todas las sedes</option>
  </select>
  <SortMenu id="SesionesSort" options={OPCIONES_ORDEN_SESIONES} selected="reciente" />
</div>
```

Empty state y tabla:

```html
<div class="sesiones-empty" id="sesionesEmpty" hidden>
  <div class="sesiones-empty-icon" aria-hidden="true">
    <Icon name="archivo.lista" size={20} />
  </div>
  <strong id="sesionesEmptyTitle">Aún no hay sesiones de capacitación</strong>
  <p id="sesionesEmptyText">Registra la primera para medir asistencia, temáticas y canastas.</p>
  <button type="button" class="btn btn--secondary" id="btnSesionVacia">Registrar la primera sesión</button>
</div>

<div class="table-responsive" id="sesionesTablaWrap">
  <table class="data-table sesiones-table">…</table>
</div>
<div class="sesiones-a6-mobile" id="mobileCardsSesionesA6"></div>
```

- [ ] **Step 5: Run test to verify it passes**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: PASS; los IDs nuevos existen y los viejos se conservan.

- [ ] **Step 6: Commit**

```bash
git add src/pages/voluntariados.astro tests/voluntariados-sesiones-subview.test.js
git commit -m "feat(voluntariados): markup de subvista de sesiones"
```

---

### Task 4: Comportamiento de pestañas y render de sesiones

**Files:**
- Modify: `src/scripts/views/VoluntariadosView.js` (`init`, `_attachEventListeners`, `_renderSesiones`)
- Test: `tests/voluntariados-sesiones-subview.test.js`

**Interfaces:**
- Consumes: helpers de Task 2; `initSortMenu`; `ModalSesionA6` vía `openModalSesionA6()`.
- Produces:
  - `VoluntariadosView.cambiarVista(vista, { actualizarUrl = true } = {})` con `vista: 'voluntarios' | 'sesiones'`.
  - `_limpiarFiltrosSesiones(): void`.
  - `_renderSesiones()` actualiza resumen, sede, empty state y tabla.

- [ ] **Step 1: Write the failing source test**

```js
test('la vista cambia de panel y limpia filtros', () => {
  const vista = leer('src/scripts/views/VoluntariadosView.js');
  assert.match(vista, /cambiarVista\(vista/);
  assert.match(vista, /viewVoluntariosSesiones/);
  assert.match(vista, /_limpiarFiltrosSesiones/);
  assert.match(vista, /sesionesStatTotal/);
  assert.match(vista, /sesionesEmpty/);
  assert.match(vista, /_estadoSesiones\(\)/);
  assert.match(vista, /_sesionesVisibles\(\)/);
  assert.match(vista, /getError\(\)/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: FAIL; faltan `cambiarVista`, `_limpiarFiltrosSesiones` y los IDs en el render.

- [ ] **Step 3: Implement tab switching and bindings**

Añadir a `VoluntariadosView`:

```js
_vistaVoluntarios: 'voluntarios',

cambiarVista(vista, { actualizarUrl = true } = {}) {
  const destino = vista === 'sesiones' ? 'sesiones' : 'voluntarios';
  this._vistaVoluntarios = destino;

  const btnVol = document.getElementById('tabBtnVoluntarios');
  const btnSes = document.getElementById('tabBtnSesiones');
  const panelVol = document.getElementById('viewVoluntariosPadron');
  const panelSes = document.getElementById('viewVoluntariosSesiones');
  const acciones = document.getElementById('voluntariosHeaderActions');

  if (btnVol) {
    btnVol.classList.toggle('active', destino === 'voluntarios');
    btnVol.setAttribute('aria-selected', String(destino === 'voluntarios'));
  }
  if (btnSes) {
    btnSes.classList.toggle('active', destino === 'sesiones');
    btnSes.setAttribute('aria-selected', String(destino === 'sesiones'));
  }
  if (panelVol) panelVol.classList.toggle('active', destino === 'voluntarios');
  if (panelSes) panelSes.classList.toggle('active', destino === 'sesiones');
  if (acciones) acciones.hidden = destino === 'sesiones';

  document.title = `${destino === 'sesiones' ? 'Sesiones de capacitación' : 'Padrón de Voluntarios'} | Sistema PDI (Astro)`;

  if (destino === 'sesiones') this._renderSesiones();

  if (actualizarUrl) {
    const url = new URL(window.location.href);
    if (destino === 'sesiones') url.searchParams.set('tab', 'sesiones');
    else url.searchParams.delete('tab');
    window.history.replaceState(window.history.state, '', url.toString());
  }
},
```

En `reiniciarEntrada()`, añadir:

```js
this._sesionesFiltros = { q: '', sede: 'all', orden: 'reciente' };
```

En `_attachEventListeners()`:

```js
const btnVol = document.getElementById('tabBtnVoluntarios');
if (btnVol) btnVol.onclick = () => this.cambiarVista('voluntarios');
const btnSes = document.getElementById('tabBtnSesiones');
if (btnSes) btnSes.onclick = () => this.cambiarVista('sesiones');

const buscarSesion = document.getElementById('buscarSesion');
if (buscarSesion) {
  buscarSesion.oninput = (e) => {
    this._sesionesFiltros.q = e.target.value;
    this._renderSesiones();
  };
}
const filtroSesionSede = document.getElementById('filtroSesionSede');
if (filtroSesionSede) {
  filtroSesionSede.onchange = (e) => {
    this._sesionesFiltros.sede = e.target.value;
    this._renderSesiones();
  };
}
const btnSesionVacia = document.getElementById('btnSesionVacia');
if (btnSesionVacia) btnSesionVacia.onclick = () => this.openModalSesionA6();

this._sesionesSortMenu = initSortMenu({
  id: 'SesionesSort',
  onSelect: (valor) => {
    this._sesionesFiltros.orden = valor;
    this._renderSesiones();
  },
});
this._sesionesSortMenu?.sync(this._sesionesFiltros.orden);
```

Al final de `_attachEventListeners()` o en `init()`:

```js
const tab = new URLSearchParams(window.location.search).get('tab');
this.cambiarVista(tab === 'sesiones' ? 'sesiones' : 'voluntarios', { actualizarUrl: false });
```

- [ ] **Step 4: Rewrite `_renderSesiones()`**

```js
_renderSesiones() {
  const estado = this._estadoSesiones();
  const resumen = this._sesionesResumen();
  const setTxt = (id, valor) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(valor);
  };
  setTxt('sesionesStatTotal', resumen.total);
  setTxt('sesionesStatAsistencias', resumen.asistencias);
  setTxt('sesionesStatCanastas', resumen.canastas);

  const select = document.getElementById('filtroSesionSede');
  if (select) {
    const actual = this._sesionesFiltros.sede;
    select.innerHTML = '<option value="all">Todas las sedes</option>'
      + this._sesionesSedes().map((sede) => `<option value="${escapar(sede)}">${escapar(sede)}</option>`).join('');
    select.value = [...select.options].some((o) => o.value === actual) ? actual : 'all';
    this._sesionesFiltros.sede = select.value;
  }

  const vacio = document.getElementById('sesionesEmpty');
  const tabla = document.getElementById('sesionesTablaWrap');
  const movil = document.getElementById('mobileCardsSesionesA6');
  const exportar = document.getElementById('btnExportSesionesCSV');
  const titulo = document.getElementById('sesionesEmptyTitle');
  const texto = document.getElementById('sesionesEmptyText');
  const accion = document.getElementById('btnSesionVacia');

  if (estado !== 'lista') {
    if (tabla) tabla.hidden = true;
    if (movil) movil.hidden = true;
    if (vacio) vacio.hidden = false;
    if (exportar) exportar.disabled = true;
    if (estado === 'error') {
      if (titulo) titulo.textContent = 'No se pudieron cargar las sesiones';
      if (texto) texto.textContent = SesionModel.getError();
      if (accion) {
        accion.textContent = 'Reintentar';
        accion.onclick = () => { void SesionModel.cargar().then(() => this._renderSesiones()); };
      }
    } else if (estado === 'vacio') {
      if (titulo) titulo.textContent = 'Aún no hay sesiones de capacitación';
      if (texto) texto.textContent = 'Registra la primera para medir asistencia, temáticas y canastas.';
      if (accion) { accion.textContent = 'Registrar la primera sesión'; accion.onclick = () => this.openModalSesionA6(); }
    } else {
      if (titulo) titulo.textContent = 'Sin coincidencias';
      if (texto) texto.textContent = 'Prueba con otra sede o limpia la búsqueda.';
      if (accion) { accion.textContent = 'Limpiar filtros'; accion.onclick = () => this._limpiarFiltrosSesiones(); }
    }
    return;
  }

  if (vacio) vacio.hidden = true;
  if (tabla) tabla.hidden = false;
  if (movil) movil.hidden = false;
  if (exportar) exportar.disabled = false;

  const sesiones = this._sesionesVisibles();
  const filas = sesiones.map((sesion) => {
    const asistentes = (sesion.asistentes || [])
      .map((a) => this._nombreVoluntario(a.codigo))
      .filter(Boolean);
    return {
      sesion,
      asistentes,
      tematicas: String(sesion.tematica || '').split(' · ').map((t) => t.trim()).filter(Boolean),
      fecha: this._fechaCorta(sesion.fecha),
      canastas: Number(sesion.canastasDonadas) || 0,
      qid: escapar(sesion._qid || sesion.id || ''),
    };
  });
  // ... mantener el render actual de tabla y tarjetas, usando `filas` ...
}
```

`_limpiarFiltrosSesiones()`:

```js
_limpiarFiltrosSesiones() {
  this._sesionesFiltros = { q: '', sede: 'all', orden: 'reciente' };
  const buscar = document.getElementById('buscarSesion');
  if (buscar) buscar.value = '';
  const select = document.getElementById('filtroSesionSede');
  if (select) select.value = 'all';
  this._sesionesSortMenu?.sync('reciente');
  this._renderSesiones();
},
```

- [ ] **Step 5: Run tests and manual check**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: PASS.

Manual: abrir `/voluntariados`, verificar que el padrón sigue visible; clic en “Sesiones de capacitación”, verificar resumen, toolbar, empty state y “Registrar sesión”. Con `?tab=sesiones`, recargar y confirmar que abre en sesiones.

- [ ] **Step 6: Commit**

```bash
git add src/scripts/views/VoluntariadosView.js tests/voluntariados-sesiones-subview.test.js
git commit -m "feat(voluntariados): pestañas y render de sesiones"
```

---

### Task 5: Estilos de pestañas, resumen, toolbar y empty state

**Files:**
- Modify: `src/styles/views-voluntariados.css`
- Test: `tests/voluntariados-sesiones-subview.test.js`

**Interfaces:**
- Consumes: clases nuevas del markup (`voluntarios-view-tabs`, `voluntarios-tab-btn`, `voluntarios-subview-panel`, `sesiones-resumen`, `sesiones-toolbar`, `sesiones-empty`).
- Produces: estilos con tokens existentes, responsive y touch.

- [ ] **Step 1: Write the failing CSS source test**

```js
test('los estilos de la subvista usan clases y tokens del sistema', () => {
  const css = leer('src/styles/views-voluntariados.css');
  for (const clase of [
    '.voluntarios-view-tabs', '.voluntarios-tab-btn', '.voluntarios-subview-panel',
    '.sesiones-resumen', '.sesiones-toolbar', '.sesiones-empty',
  ]) {
    assert.ok(css.includes(clase), `Falta ${clase}`);
  }
  assert.doesNotMatch(css, /transition:\s*all/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: FAIL; faltan las clases.

- [ ] **Step 3: Add the styles**

Añadir al final de `views-voluntariados.css`:

```css
/* Subvista de Voluntariados */
.voluntarios-view-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0 0 16px;
}

.voluntarios-tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 38px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
}

.voluntarios-tab-btn.active {
  background: var(--surface-1);
  border-color: var(--border-subtle);
  color: var(--text-main);
  box-shadow: var(--shadow-sm);
}

.voluntarios-subview-panel {
  display: none;
}

.voluntarios-subview-panel.active {
  display: block;
}

.sesiones-resumen {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  margin: 0 16px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--surface-1);
  overflow: hidden;
}

.sesiones-resumen-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px;
  border-right: 1px solid var(--border-subtle);
}

.sesiones-resumen-item:last-child {
  border-right: 0;
}

.sesiones-resumen-label {
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-dim);
}

.sesiones-resumen-val {
  font-size: 24px;
  font-weight: 800;
  line-height: 1;
  color: var(--text-main);
  font-variant-numeric: tabular-nums;
}

.sesiones-toolbar {
  display: grid;
  grid-template-columns: minmax(220px, 1fr) 180px 210px;
  gap: 10px;
  align-items: center;
  margin: 0 16px 12px;
}

.sesiones-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin: 0 16px 16px;
  padding: 40px 24px;
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--surface-1);
  text-align: center;
}

.sesiones-empty-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid var(--border-subtle);
  background: var(--surface-2);
  color: var(--text-main);
}

.sesiones-empty strong {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-main);
}

.sesiones-empty p {
  max-width: 420px;
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--text-muted);
}

.sesiones-empty .btn {
  margin-top: 6px;
}

@media (max-width: 900px) {
  .sesiones-toolbar {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .voluntarios-tab-btn {
    min-height: 44px;
  }

  .sesiones-resumen {
    grid-template-columns: 1fr;
  }

  .sesiones-resumen-item {
    border-right: 0;
    border-bottom: 1px solid var(--border-subtle);
  }

  .sesiones-resumen-item:last-child {
    border-bottom: 0;
  }
}
```

Ajustar si hace falta:
- `.sesiones-card-actions` ya existe; asegurar `display:flex; gap:8px; flex-wrap:wrap; align-items:center;`.
- `.sesiones-table .sesiones-col-num` ya existe; añadir `font-variant-numeric: tabular-nums;`.
- No añadir hover sin `@media (hover: hover)`.

- [ ] **Step 4: Run test and build**

Run: `node --test tests/voluntariados-sesiones-subview.test.js`
Expected: PASS.

Run: `npm run build`
Expected: 20 páginas, CSP verificado.

- [ ] **Step 5: Commit**

```bash
git add src/styles/views-voluntariados.css tests/voluntariados-sesiones-subview.test.js
git commit -m "style(voluntariados): subvista y empty state de sesiones"
```

---

### Task 6: Regresión y verificación final

**Files:**
- Test: `tests/voluntariados-sesiones-subview.test.js`
- Modify: `tests/voluntariados-fase2.test.js` solo si el cambio de markup rompe una aserción existente.

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: suite verde salvo los 4 fallos conocidos.

- [ ] **Step 1: Add regression assertions**

```js
test('la subvista conserva los contratos existentes', () => {
  const pagina = leer('src/pages/voluntariados.astro');
  const vista = leer('src/scripts/views/VoluntariadosView.js');
  assert.match(pagina, /<ModalSesionA6 \/>/);
  assert.match(pagina, /<SesionDetalleModal \/>/);
  assert.match(vista, /exportarSesionesCSV/);
  assert.match(vista, /openDetalleSesion/);
});

test('las pestañas no animan el cambio de subvista', () => {
  const css = leer('src/styles/views-voluntariados.css');
  assert.doesNotMatch(css, /voluntarios-subview-panel[^}]*transition/s);
});
```

- [ ] **Step 2: Run the focused suite**

Run: `node --test tests/voluntariados-sesiones-subview.test.js tests/voluntariados-fase1.test.js tests/voluntariados-fase2.test.js`
Expected: PASS.

- [ ] **Step 3: Run the full suite**

Run: `npm test`
Expected: pasa todo excepto los 4 fallos conocidos: `dashboard-casos-sueltos:47`, `educativo-ui:90`, `educativo-ui:129`, `motion-guard:145`.

- [ ] **Step 4: Build and CSP**

Run: `npm run build`
Expected: 20 páginas, `CSP verificado`.

- [ ] **Step 5: Manual check**

Abrir en el navegador con HMR:

1. `/voluntariados`: se ve el padrón, la pestaña “Voluntarios” activa.
2. Clic “Sesiones de capacitación”: resumen, toolbar, empty state; el sidebar sigue en Voluntariados.
3. “Registrar sesión” abre el modal A6; cancelar vuelve a la subvista.
4. `/voluntariados?tab=sesiones`: recarga y abre en sesiones.
5. Buscar algo sin coincidencias: “Sin coincidencias” + “Limpiar filtros”.
6. Móvil: tarjetas y resumen apilado, sin scroll horizontal en el panel.

- [ ] **Step 6: Commit**

```bash
git add tests/voluntariados-sesiones-subview.test.js tests/voluntariados-fase2.test.js
git commit -m "test(voluntariados): regresion de subvista de sesiones"
```

---

## Self-Review

- **Spec coverage:** pestañas (Task 3/4), resumen (Task 1/2/4), toolbar (Task 3/4), tabla/tarjetas (Task 4), empty states (Task 4/5), URL/título/sidebar (Task 4), CSS/tokens (Task 5), pruebas (Task 1-6).
- **Type consistency:** `SesionModel.stats()` devuelve `{ total, asistencias, canastas }` y `_sesionesResumen()` devuelve lo mismo; `cambiarVista` acepta `'voluntarios' | 'sesiones'`.
- **Review Focus:** los cinco casos tienen prueba o verificación manual: vacío, sin coincidencias, legado, fallback de asistentes y deep link/SPA.
- **Proportion:** el plan define interfaces, IDs, copy y estilos; no transcribe el render completo de la tabla, que ya existe y se reutiliza.
