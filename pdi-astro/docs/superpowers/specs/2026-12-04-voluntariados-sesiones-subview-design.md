# Voluntariados · Sesiones de capacitación como subvista

**Fecha:** 2026-12-04
**Alcance:** `src/pages/voluntariados.astro`, `src/scripts/views/VoluntariadosView.js`, `src/scripts/models/SesionModel.js`, `src/styles/views-voluntariados.css`, pruebas de `voluntariados-*`.

## 1. Qué falla hoy

| Síntoma | Causa | Evidencia |
| --- | --- | --- |
| La sección se siente como un apéndice | La tarjeta vive después de la tabla de voluntarios, sin pestaña ni URL propia | `voluntariados.astro:229-276` |
| El estado vacío es un callejón sin salida | Se muestra una tabla de siete columnas con “Sin sesiones registradas” y un botón lejos | `VoluntariadosView.js:1210-1211` |
| El contador no informa | El badge muestra “—” cuando no hay datos | `VoluntariadosView.js:1198` |
| La tabla no se puede operar | No hay búsqueda, filtro por sede ni orden propio | `_renderSesiones()` solo pinta `SesionModel.getAll()` |
| Hay dos acciones compitiendo | “Registrar sesión” y el icono de exportar viven en la cabecera de la tarjeta | `voluntariados.astro:238-251` |
| La sección no es compartible | No hay estado de vista en la URL | — |

La tabla y las tarjetas móviles ya tienen una base razonable. El problema principal es de **jerarquía y entrada**, no de datos.

## 2. Decisiones de producto

1. **Subvista con pestañas dentro de Voluntariados:** `Voluntarios · Sesiones de capacitación`. Es el mismo patrón de subnavegación de Salud y evita una entrada nueva en el sidebar.
2. **URL propia:** `?tab=sesiones`; sin parámetro se muestra `Voluntarios`. El sidebar mantiene activo “Padrón de Voluntarios”.
3. **Una sola acción primaria:** “Registrar sesión” en la cabecera de la subvista. Exportar queda como acción secundaria de icono. Mientras la subvista de sesiones está activa, la acción “Nuevo Voluntario” del header de la página se oculta para no dejar dos primarias en pantalla.
4. **Resumen antes de la tabla:** tres métricas —Sesiones, Asistencias, Canastas— para dar lectura rápida y evitar el badge “—”.
5. **Empty state compuesto:** si no hay sesiones, no se pinta la tabla; se muestra icono, título, explicación y una acción secundaria “Registrar la primera sesión”. La primaria de la cabecera sigue siendo la principal.
6. **Estado vacío con filtros distinto:** si hay sesiones pero los filtros no devuelven nada, el copy es “Sin coincidencias” y la acción es “Limpiar filtros”.
7. **La tabla se vuelve operable:** búsqueda por sede, distrito, temática, facilitador u observaciones; filtro por sede; orden por fecha, sede o asistentes.
8. **Se reutiliza el alta existente:** `ModalSesionA6`; no se duplica el flujo ni se toca el registro de Salud.
9. **Sin columna de estado:** `SesionModel` no persiste `estado`; no se inventa.
10. **Sin animación de pestaña:** es una navegación frecuente; el estado activo inmediato es suficiente (Emil: a 100+ usos, no animar).

## 3. Caminos considerados

| | Propuesta | Gana | Pierde | Veredicto |
| --- | --- | --- | --- | --- |
| **A** | Pestañas dentro de Voluntariados | Patrón de Salud; par del padrón; URL compartible; sin sidebar nuevo | Añade una barra de pestañas a la página | **Elegida** |
| **B** | Entrada en el sidebar | Coherente con ASP | Alarga el sidebar y compite con el padrón | Descartada |
| **C** | Mejorar la tarjeta en su sitio | Menos cambios | Sigue siendo un apéndice | Descartada: no responde al pedido |

## 4. Diseño

### 4.1 Layout

```
Padrón de Voluntarios
Descripción del servicio

[ Voluntarios ] [ Sesiones de capacitación ]

— Voluntarios: cabecera, toolbar y tabla actuales.
— Sesiones:
   Sesiones de capacitación                         [Exportar] [Registrar sesión]
   Fecha, sede, temáticas, facilitador y canastas.

   [ 12 sesiones ] [ 148 asistencias ] [ 24 canastas ]

   [ Buscar sede, temática o facilitador ] [Sede] [Ordenar]

   [ tabla de sesiones / tarjetas en móvil / empty state ]
```

La pestaña activa usa el mismo lenguaje que `social-tab-btn`/`salud-tab-btn`: superficie, borde sutil, icono y texto. La implementación usa clases locales `voluntarios-view-tabs`, `voluntarios-tab-btn` y `voluntarios-subview-panel` para no importar toda `views-social.css` en una página que no la necesita.

### 4.2 Comportamiento de pestañas

- Dos botones con `role="tab"`, `aria-selected` y `aria-controls`; dos paneles con `role="tabpanel"`.
- `VoluntariadosView.cambiarVista('voluntarios' | 'sesiones', { actualizarUrl })`.
- Al cargar (`init` y `astro:page-load`), leer `?tab=sesiones` y activar el panel correspondiente.
- `history.replaceState` con `?tab=sesiones`; al volver a Voluntarios se elimina el parámetro.
- Título del documento: “Padrón de Voluntarios | Sistema PDI (Astro)” o “Sesiones de capacitación | Sistema PDI (Astro)”.
- Sin View Transitions ni animación de panel; solo cambio de estado.

### 4.3 Resumen

- **Sesiones:** `SesionModel.getAll().filter(!legado).length`.
- **Asistencias:** suma de `sesion.asistentes.length`; si no hay asistentes nominales, `participantesAdultos`.
- **Canastas:** suma de `canastasDonadas`.
- `SesionModel.stats()` se amplía con `asistencias` para que la métrica sea reusable y testeable.
- El resumen se recalcula con el conjunto filtrado? **No:** muestra el total de la subvista; la tabla muestra el filtrado. Así el resumen no “desaparece” al buscar.

### 4.4 Toolbar y estado

- Estado local: `_sesionesFiltros = { q: '', sede: 'all', orden: 'reciente' }`.
- Búsqueda: sede, distrito, temática, facilitador, observaciones.
- Sede: opciones únicas de las sesiones no legadas.
- Orden: `reciente`, `antigua`, `sede`, `asistentes`.
- `SortMenu` compartido, id `SesionesSort`, enlazado con `initSortMenu`.
- El botón de exportar usa el modelo global `Exportar` con la lista filtrada; si no hay filas, el modelo muestra “Sin datos para exportar”.

### 4.5 Tabla

| Columna | Contenido | Jerarquía |
| --- | --- | --- |
| Fecha | `_fechaCorta` | Etiqueta fuerte; primera lectura |
| Sede y distrito | Dos líneas | Sede en tinta principal; distrito en dim |
| Temáticas | Chips | Máximo 2–3 visibles; el resto en el detalle |
| Facilitador(a) | Nombre | Texto normal |
| Asistentes | Número + nombres truncados | Número tabular; nombres con `title` |
| Canastas | Número | Número tabular |
| Detalle | “Ver” con icono | Acción terciaria |

- Tabla con `table-responsive` y scroll horizontal en pantallas medianas.
- En móvil se conservan las tarjetas `sesion-a6-card`, con esta jerarquía: fecha/sede, temáticas, asistentes, canastas, facilitador, “Ver detalle”.
- Se mantiene el botón de detalle existente (`data-sesion-detalle`) y el modal `SesionDetalleModal`.

### 4.6 Empty state

Sin sesiones:

```
[icono]
Aún no hay sesiones de capacitación
Registra la primera para medir asistencia, temáticas y canastas.
[Registrar la primera sesión]   (secundaria)
```

Con filtros sin coincidencias:

```
[icono]
Sin coincidencias
Prueba con otra sede o limpia la búsqueda.
[Limpiar filtros]   (secundaria)
```

- No se pinta el `<thead>` ni una tabla vacía.
- El exportar se oculta o deshabilita cuando no hay filas.
- La acción primaria de la cabecera (“Registrar sesión”) permanece; la del empty state es secundaria para no tener dos primarias en pantalla.

### 4.7 CSS

- Añadir en `views-voluntariados.css`:
  - `voluntarios-view-tabs`, `voluntarios-tab-btn`, `voluntarios-subview-panel`.
  - `sesiones-resumen` (tres métricas con divisores; 3 columnas en escritorio, 1–3 en móvil).
  - `sesiones-toolbar` (misma densidad que `.audit-toolbar.table-toolbar`).
  - `sesiones-empty` (icono, título, texto y acción) y `sesiones-empty--filtros`.
  - Ajustes de tabla/card: números tabulares, chips, truncado accesible.
- Usar solo tokens existentes (`--surface-2`, `--border-subtle`, `--text-main`, `--text-muted`, `--radius-*`, `--shadow-sm`).
- Touch: 44 px en móvil; foco visible; sin hover-only.
- No se importa `views-social.css`; el parecido se logra con los mismos tokens y medidas.

### 4.8 Datos y permisos

- Sin cambios de esquema ni de sincronización.
- `SesionModel` sigue siendo la única fuente de las sesiones A6.
- No se toca el registro de Salud ni `AccionNutricionalModel`.
- Los roles y el alcance por sede de la página se mantienen.
- `ModalSesionA6` se reutiliza. Si el modal necesita una pasada visual, se hace en un lote aparte para no mezclar la subvista con el alta compartida.

### 4.9 Pruebas

- `?tab=sesiones` muestra el panel de sesiones; sin parámetro muestra Voluntarios; el sidebar sigue en Voluntariados.
- El empty state sin sesiones muestra el copy y la acción secundaria; no hay tabla.
- El empty state con filtros muestra “Sin coincidencias” y “Limpiar filtros”.
- `SesionModel.stats()` calcula sesiones, asistencias y canastas, con fallback a `participantesAdultos`.
- La búsqueda, el filtro por sede y el orden cambian la tabla.
- El exportar usa la lista filtrada.
- Las tarjetas móviles siguen renderizando y abren el detalle.
- No hay IDs duplicados entre pestañas, paneles y modales.

### 4.10 No objetivos

- No crear una ruta nueva ni una entrada de sidebar.
- No añadir estado de sesión (no se persiste).
- No duplicar el alta ni cambiar el modelo de datos.
- No animar el cambio de pestaña.
- No rediseñar el modal compartido en este lote.
- No tocar las vistas de sesiones de Salud.

## 5. Llamadas que quedan del constructor

- Ajustar los valores exactos de espaciado y anchos con los tokens de la página.
- Revisar el copy final del empty state y del resumen.
- Nombrar las pruebas según la convención del repo.
- Decidir si el filtro de sede se recuerda en la URL; la propuesta lo deja en memoria y solo lleva `?tab=` en la URL.
