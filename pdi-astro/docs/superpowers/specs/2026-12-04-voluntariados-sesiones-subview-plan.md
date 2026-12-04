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

Dentro de `#cardSesionesA6`, mantener los IDs existentes (`cardSesionesA6`, `tbodySesionesA6`, `mobileCardsSesionesA6`, `btnExportSesionesCSV`) y estructurar así:

- **Cabecera:** `h2.card-title` con “Sesiones de capacitación”; subtítulo exacto “Fecha, sede, temáticas, facilitador y canastas. La asistencia se marca por voluntaria.”; acciones: export icon `btnExportSesionesCSV` (`.btn.btn--secondary.btn--icon.export-btn`, `data-export="voluntariados-sesiones"`, `aria-label`/`title` “Exportar CSV: sesiones de capacitación”) y primaria `btnNuevaSesionA6` (`.btn.btn--primary`, icono `accion.agregar`, texto “Registrar sesión”).
- **Resumen:** `.sesiones-resumen` con tres `.sesiones-resumen-item`; labels “Sesiones”, “Asistencias”, “Canastas” y valores `#sesionesStatTotal`, `#sesionesStatAsistencias`, `#sesionesStatCanastas` en `.sesiones-resumen-val`.
- **Toolbar:** `.audit-toolbar.sesiones-toolbar` (sin `table-toolbar`: esa clase impone una rejilla de cuatro columnas con el sort en la columna 2 y choca con el select de sede) con buscador `#buscarSesion` (placeholder “Buscar sede, temática o facilitador…”, `aria-label="Buscar sesiones"`), `<select class="form-control" id="filtroSesionSede" aria-label="Filtrar por sede">` con `Todas las sedes`, y `<SortMenu id="SesionesSort" options={OPCIONES_ORDEN_SESIONES} selected="reciente" />`.
- **Empty state:** `#sesionesEmpty` (`hidden`) con icono `archivo.lista`, `#sesionesEmptyTitle` “Aún no hay sesiones de capacitación”, `#sesionesEmptyText` “Registra la primera para medir asistencia, temáticas y canastas.” y `#btnSesionVacia` (`.btn.btn--secondary`, “Registrar la primera sesión”).
- **Tabla/móvil:** conservar `#sesionesTablaWrap` (`.table-responsive`) con la tabla actual, y `#mobileCardsSesionesA6` debajo.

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
- Modify: `src/scripts/views/VoluntariadosView.js` (`render`, `reiniciarEntrada`, `_renderSesiones`, nuevos helpers)
- Test: `tests/voluntariados-sesiones-subview.test.js`

**Interfaces:**
- Consumes: helpers de Task 2; `initSortMenu`; `ModalSesionA6` vía `openModalSesionA6()`.
- Produces:
  - `VoluntariadosView._vistaVoluntarios: 'voluntarios' | 'sesiones'`.
  - `_aplicarVista(vista, { actualizarUrl = true } = {})`: solo estado DOM, `aria-selected`, título y URL.
  - `cambiarVista(vista, opciones)`: aplica la vista y repinta sesiones si toca.
  - `_bindControlesSesiones(): void`: enlaza pestañas, buscador, sede, empty state y sort menu; idempotente porque se llama en cada `_renderSesiones()`.
  - `_limpiarFiltrosSesiones(): void`.
  - `_renderSesiones()` actualiza resumen, sede, empty state y tabla.
- Nota de ciclo de vida: en navegación SPA, `init()` corre una sola vez por carga, pero `render()` corre en cada entrada. Por eso las pestañas y controles se sincronizan en `render()`/`_renderSesiones()`, no en `init()`.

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
  assert.match(vista, /_bindControlesSesiones/);
  assert.match(vista, /_aplicarVista/);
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

_aplicarVista(vista, { actualizarUrl = true } = {}) {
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

  if (actualizarUrl) {
    const url = new URL(window.location.href);
    if (destino === 'sesiones') url.searchParams.set('tab', 'sesiones');
    else url.searchParams.delete('tab');
    window.history.replaceState(window.history.state, '', url.toString());
  }
},

cambiarVista(vista, opciones = {}) {
  this._aplicarVista(vista, opciones);
  if (this._vistaVoluntarios === 'sesiones') this._renderSesiones();
},
```

En `reiniciarEntrada()`, añadir:

```js
this._sesionesFiltros = { q: '', sede: 'all', orden: 'reciente' };
```

En `render()` (línea ~361), después de `_leerFiltrosDeURL()` y antes de `applyFilters(...)`, sincronizar la pestaña con la URL:

```js
const tab = new URLSearchParams(window.location.search).get('tab');
this._aplicarVista(tab === 'sesiones' ? 'sesiones' : 'voluntarios', { actualizarUrl: false });
```

Así `applyFilters()` (que ya llama a `_renderSesiones()`) pinta la subvista correcta en cada entrada SPA, sin depender de que `init()` vuelva a correr.

Crear `_bindControlesSesiones()` y llamarlo como primera línea de `_renderSesiones()`:

```js
_bindControlesSesiones() {
  const btnVol = document.getElementById('tabBtnVoluntarios');
  if (btnVol) btnVol.onclick = () => this.cambiarVista('voluntarios');
  const btnSes = document.getElementById('tabBtnSesiones');
  if (btnSes) btnSes.onclick = () => this.cambiarVista('sesiones');

  const buscarSesion = document.getElementById('buscarSesion');
  if (buscarSesion) {
    if (buscarSesion.value !== this._sesionesFiltros.q) buscarSesion.value = this._sesionesFiltros.q;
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

  const btnNuevaSesion = document.getElementById('btnNuevaSesionA6');
  if (btnNuevaSesion) btnNuevaSesion.onclick = () => this.openModalSesionA6();
  const btnExportarSesiones = document.getElementById('btnExportSesionesCSV');
  if (btnExportarSesiones) btnExportarSesiones.onclick = () => this.exportarSesionesCSV();

  this._sesionesSortMenu = initSortMenu({
    id: 'SesionesSort',
    onSelect: (valor) => {
      this._sesionesFiltros.orden = valor;
      this._renderSesiones();
    },
  });
  this._sesionesSortMenu?.sync(this._sesionesFiltros.orden);
},
```

No añadir estas líneas a `_attachEventListeners()`: ese método corre una sola vez y el DOM puede cambiar tras una navegación SPA. Usar propiedades `onclick`/`oninput`/`onchange` (no `addEventListener`) evita listeners duplicados al repintar.

- [ ] **Step 4: Rewrite `_renderSesiones()`**

Sustituir la cabecera y el `mensaje()` viejo por este flujo; conservar el `map` que enriquece `filas` y el render actual de tabla/tarjetas. Eliminar del método las referencias a `sesionesCountBadge` y el helper `mensaje()`: el estado vacío/error ya no vive dentro de la tabla.

0. Llamar primero a `this._bindControlesSesiones()` para reenganchar pestañas, buscador, sede, empty state y sort menu tras cada repintado o navegación SPA.
1. Escribir `#sesionesStatTotal`, `#sesionesStatAsistencias` y `#sesionesStatCanastas` con `_sesionesResumen()`.
2. Repoblar `#filtroSesionSede` con “Todas las sedes” + `_sesionesSedes()` (usar `escapar`); conservar la sede actual si sigue existiendo, si no `all`, y reflejar el valor final en `this._sesionesFiltros.sede` para que el filtro no quede apuntando a una sede desaparecida.
3. Si `_estadoSesiones() !== 'lista'`: ocultar `#sesionesTablaWrap` y `#mobileCardsSesionesA6`, mostrar `#sesionesEmpty`, deshabilitar `#btnExportSesionesCSV` y configurar el copy con `copyEstadoSesiones(estado, SesionModel.getError())` (helper puro en `sesionesVista.js`):
   - `error`: título “No se pudieron cargar las sesiones”, texto `SesionModel.getError()`, acción “Reintentar” → `SesionModel.cargar().then(() => this._renderSesiones())`.
   - `vacio`: título “Aún no hay sesiones de capacitación”, texto “Registra la primera para medir asistencia, temáticas y canastas.”, acción “Registrar la primera sesión” → `openModalSesionA6()`.
   - `sin-coincidencias`: título “Sin coincidencias”, texto “Prueba con otra sede o limpia la búsqueda.”, acción “Limpiar filtros” → `_limpiarFiltrosSesiones()`.
4. Si es `lista`: ocultar `#sesionesEmpty`, mostrar tabla/móvil, habilitar export, tomar `const sesiones = this._sesionesVisibles()` y mantener el `map` actual de `filas` (`sesion`, `asistentes`, `tematicas`, `fecha`, `canastas`, `qid`).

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

.voluntarios-subview-panel > .sesiones-card {
  margin-top: 0;
}

.sesiones-card-header {
  padding: 16px 16px 0;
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

.sesiones-toolbar .padron-sort-wrap {
  width: 100%;
  min-width: 0;
}

.sesiones-toolbar .padron-sort-btn {
  width: 100%;
  min-width: 0;
}

/* views-filters-pc.css aplica una rejilla de cuatro columnas y manda el sort
   a la columna 2 a #mainContent .card > .audit-toolbar. Dos IDs recuperan la
   rejilla propia: buscador, sede, orden. */
#mainContent #view-voluntarios .sesiones-toolbar {
  grid-template-columns: minmax(0, 1fr) 180px 210px;
  grid-template-rows: auto;
  padding: 0;
  margin: 0 16px 12px;
  border-bottom: 0;
  background: transparent;
}

#mainContent #view-voluntarios .sesiones-toolbar .audit-search-wrap {
  grid-column: 1;
  grid-row: 1;
}

#mainContent #view-voluntarios .sesiones-toolbar .pdi-select {
  grid-column: 2;
  grid-row: 1;
  width: 100%;
}

#mainContent #view-voluntarios .sesiones-toolbar .padron-sort-wrap {
  grid-column: 3;
  grid-row: 1;
  width: 100%;
  justify-self: stretch;
  white-space: normal;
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

.sesiones-cargando {
  padding: 24px 16px;
  text-align: center;
  font-size: 12.5px;
  color: var(--text-dim);
}

.sesiones-card-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.sesiones-table .sesiones-col-num {
  font-variant-numeric: tabular-nums;
}

@media (max-width: 900px) {
  #mainContent #view-voluntarios .sesiones-toolbar {
    grid-template-columns: 1fr;
  }

  #mainContent #view-voluntarios .sesiones-toolbar .audit-search-wrap,
  #mainContent #view-voluntarios .sesiones-toolbar .pdi-select,
  #mainContent #view-voluntarios .sesiones-toolbar .padron-sort-wrap {
    grid-column: 1;
    grid-row: auto;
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

@media (pointer: coarse) {
  .voluntarios-tab-btn {
    min-height: 44px;
  }
}
```

Notas de conflicto con estilos existentes:

- `.sesiones-empty` ya existe para el mensaje dentro de la tabla. La fila “Cargando sesiones…” usa `.sesiones-cargando` para que las medidas del empty state (flex, padding 40px, márgenes) no deformen la celda de carga.
- `.sesiones-toolbar` no lleva `.table-toolbar`: esa clase compartida fija cuatro columnas y asigna el sort a la columna 2, donde choca con el select de sede. La rejilla propia es de tres columnas.
- `views-filters-pc.css` vuelve a imponer cuatro columnas a `#mainContent .card > .audit-toolbar` en ≥769 px; el bloque con dos IDs lo neutraliza y restaura buscador → sede → orden.
- La regla móvil `#view-voluntarios .audit-toolbar` del final de la hoja lleva `:not(.sesiones-toolbar)`: su `padding:10px 12px !important` no debe aplicarse a la toolbar de sesiones.
- `.voluntarios-tab-btn` mantiene 44 px en `pointer: coarse`, no solo por debajo de 640 px.
- `.sesiones-card-header` recibe padding de 16px porque `#view-voluntarios .card` no tiene padding y el resumen/toolbar se alinean a ese mismo inset.
- El `margin-top: 16px` original de `.sesiones-card` se anula dentro del panel para no duplicar la separación de las pestañas.
- La exportación usa `this._sesionesVisibles()`: exporta lo mismo que la tabla filtrada, no todas las sesiones.
- El copy del empty state vive en `copyEstadoSesiones(estado, detalle)` para probar los tres estados sin DOM.
- `.sesiones-card-actions` ya existe con `display:flex`; esta regla añade `flex-wrap: wrap` para que el subtítulo largo no empuje las acciones.
- `.sesiones-table .sesiones-col-num` ya tiene ancho y centrado; solo se añade `font-variant-numeric`.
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

test('la exportacion de sesiones usa la lista filtrada', () => {
  const vista = leer('src/scripts/views/VoluntariadosView.js');
  const inicio = vista.indexOf('\n  exportarSesionesCSV() {');
  const fin = vista.indexOf('\n  },', inicio);
  const cuerpo = vista.slice(inicio, fin);
  assert.match(cuerpo, /this\._sesionesVisibles\(\)/);
  assert.doesNotMatch(cuerpo, /getAll\(\)\.filter/);
});

test('la toolbar de sesiones neutraliza la rejilla compartida y cumple touch', () => {
  const css = leer('src/styles/views-voluntariados.css');
  assert.match(css, /#mainContent #view-voluntarios \.sesiones-toolbar/);
  assert.match(css, /#view-voluntarios \.audit-toolbar:not\(\.sesiones-toolbar\)/);
  assert.match(css, /@media \(pointer: coarse\)[\s\S]{0,160}\.voluntarios-tab-btn/);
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
5. Navegar a otra sección y volver con el botón del sidebar a Voluntariados: debe abrir el padrón (sin `tab`), con la pestaña “Voluntarios” activa.
6. Navegar a `/voluntariados?tab=sesiones` por SPA (no recarga completa): la subvista de sesiones debe abrir y sus controles responder.
7. Buscar algo sin coincidencias: “Sin coincidencias” + “Limpiar filtros”.
8. Móvil: tarjetas y resumen apilado, sin scroll horizontal en el panel.

- [ ] **Step 6: Commit**

```bash
git add tests/voluntariados-sesiones-subview.test.js tests/voluntariados-fase2.test.js
git commit -m "test(voluntariados): regresion de subvista de sesiones"
```

---

## Self-Review

- **Spec coverage:** pestañas (Task 3/4), resumen (Task 1/2/4), toolbar (Task 3/4), tabla/tarjetas (Task 4), empty states (Task 4/5), URL/título/sidebar (Task 4), CSS/tokens (Task 5), pruebas (Task 1-6).
- **Type consistency:** `SesionModel.stats()` devuelve `{ total, asistencias, canastas }` y `_sesionesResumen()` devuelve lo mismo; `cambiarVista` acepta `'voluntarios' | 'sesiones'`.
- **Ciclo de vida SPA:** la pestaña se resuelve desde la URL en `render()` y los controles se reenlazan en cada `_renderSesiones()` con `_bindControlesSesiones()`; `init()` no es el único punto de entrada. Esto cubre volver a Voluntariados desde otra sección y los enlaces con `?tab=sesiones`.
- **Review Focus:** los cinco casos tienen prueba o verificación manual: vacío, sin coincidencias, legado, fallback de asistentes y deep link/SPA.
- **Proportion:** el plan define interfaces, IDs, copy y estilos; no transcribe el render completo de la tabla, que ya existe y se reutiliza.
