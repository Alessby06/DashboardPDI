# Auditoría v2 — Diseño

**Fecha:** 2026-12-01
**Alcance:** `pdi-astro/src/pages/auditoria.astro`, `AuditView.js`, `AuditModel.js`, `views-auditoria.css`, `api/_cuentaBase.mjs` (lectura y escritura de `bitacora_auditoria`).

## 1. Qué falla hoy (evidencia)

| Síntoma | Causa | Evidencia |
| --- | --- | --- |
| «Entidad: `cuenta:ghugubx9sjldwwurmpx2`» | `entidad_codigo` guarda el id de registro crudo y la vista lo usa como etiqueta | `api/_cuentaBase.mjs:654`, `db.js:1571` |
| «sedes de "(vacío)" a "(vacío)"» | El alta de cuenta emite un diff con `antes === despues` y sin etiqueta | `api/_cuentaBase.mjs:1739-1742`, `:624-630` |
| La IP viaja y se muestra | Se escribe en claro en tres caminos y se pinta en la fila expandida | `_cuentaBase.mjs:1431`, `:1248`, `:1320`; `AuditView.js:967`; `ModalView.js:244` |
| El ojo despliega una fila y además abre un modal | Tres affordances para el mismo dato (fila `role=button`, ojo, «Ver Ficha») | `AuditView.js:930-960`, `:977` |
| «Crítico/Legal» se muestra como «Importante» | El badge colapsa la escala en tres etiquetas | `AuditView.js:844-847` |
| Filtro «Rol del Autor» nunca coincide | Opciones `Coordinación`/`Trabajadora Social` contra roles `coord`/`social` | `AuditView.js:30`, `:531-534`, `_cuentaBase.mjs:281` |
| El panel de fecha no restaura valores | IDs distintos entre JS y HTML | `AuditView.js:296-301` vs `auditoria.astro:186,207,222` |
| KPIs y orden cubren solo lo cargado | Se calculan sobre `_currentAuditLogs` (máx. 200/1000), no sobre el total | `AuditView.js:205-216`, `:618`; `auditoria.js:78` |
| «Rutinario» absorbe los eventos sin severidad | `contar(...) + sinSeveridad` | `AuditView.js:208`, `:213` |
| Dos paginaciones a la vez | Botón «Cargar más» + paginador local | `auditoria.astro:319-352`, `AuditView.js:803-829` |
| Filtrado del servidor muerto | La API acepta `modulo/severidad/sede/q`, el cliente solo envía `limit` | `_cuentaBase.mjs:1336-1362`, `auditoria.js:82` |
| Scoping por rol que la API no permite | La vista filtra por área; el servidor responde 403 a todo lo que no sea `coord`/`admin` | `AuditView.js:171-186`, `_cuentaBase.mjs:1374` |

## 2. Decisiones de producto

1. **Autor, no IP.** No se captura IP en la bitácora. La IP sigue usándose solo como hash para el límite de intentos de login (`intento_login`, `solicitud_recuperacion`), que es otro problema.
2. **El servidor es la única fuente de autoría.** Nombre, usuario, rol y fecha se derivan de la cookie y de `time::now()`. El cliente no los envía.
3. **Etiqueta humana primero, id técnico después.** Todo evento lleva `entidad_etiqueta` (persona, cuenta o código legible) y `registro_id` (id técnico, para enlazar). La UI muestra la etiqueta; el id queda en el pie del detalle.
4. **Severidad declarada, no inferida por regex.** Catálogo de eventos con severidad asignada. Lo que el catálogo no conoce es `sin_clasificar`; nunca «Rutinario» por defecto.
5. **Un solo acceso a detalle.** El ojo de la fila abre un panel lateral; no hay expansión en línea ni modal duplicado.
6. **Lectura: `coord` y `admin`.** Es lo que ya aplican la API y el menú. Se elimina el filtrado por área del cliente, que prometía algo que el servidor nunca sirvió.
7. **Paginación y orden en el servidor.** La UI no reordena una copia parcial.

## 3. Modelo de datos

### Campos nuevos o redefinidos en `bitacora_auditoria`

| Campo | Tipo | Regla |
| --- | --- | --- |
| `evento_id` | `option<string>` | Idempotencia (ya existe) |
| `accion_codigo` | `option<string>` | Código del catálogo: `cuenta.alta`, `perfil.clave`, … |
| `titulo` | `option<string>` | Etiqueta humana de la acción: «Alta de cuenta» |
| `entidad_etiqueta` | `option<string>` | «pierosicos06», «PDI-0042», «Sede Comas» |
| `entidad_tipo` | `option<string>` | `cuenta`, `beneficiario`, `colaborador`, `sede`, `sistema` |
| `autor_usuario` | `option<string>` | Login del autor (`pierosicos06`), estable frente a cambios de nombre |
| `severidad` | `option<string>` | `rutinario` \| `relevante` \| `critico` \| `sin_clasificar` |
| `sede_nombre` | `option<string>` | Solo si el evento conoce la sede. Sin valor, no se escribe «Central» |
| `ip_origen` | `option<string>` | **No se escribe en eventos nuevos.** Se conserva para históricos |
| `diff` | `option<array<object>>` | Solo cambios reales; en altas es `NONE` |

`usuario_nombre`, `rol`, `autor_usuario_id`, `modulo`, `submodulo`, `detalle`, `timestamp` se mantienen.

### Catálogo inicial (`api/_auditoriaEvento.mjs`)

| Código | Etiqueta | Módulo | Severidad |
| --- | --- | --- | --- |
| `cuenta.alta` | Alta de cuenta | Cuentas y Acceso | relevante |
| `cuenta.baja` | Baja de cuenta | Cuentas y Acceso | critico |
| `cuenta.usuario` | Cambio de usuario | Cuentas y Acceso | critico |
| `cuenta.rol` | Cambio de rol | Cuentas y Acceso | critico |
| `cuenta.sedes` | Cambio de sedes | Cuentas y Acceso | relevante |
| `cuenta.estado` | Activación / desactivación | Cuentas y Acceso | critico |
| `cuenta.datos` | Datos de cuenta actualizados | Cuentas y Acceso | relevante |
| `cuenta.clave` | Contraseña reiniciada | Cuentas y Acceso | critico |
| `cuenta.recuperacion_resuelta` | Recuperación resuelta | Cuentas y Acceso | critico |
| `cuenta.recuperacion_descartada` | Recuperación descartada | Cuentas y Acceso | relevante |
| `perfil.edicion` | Perfil actualizado | Cuentas y Acceso | rutinario |
| `perfil.clave` | Contraseña actualizada | Cuentas y Acceso | relevante |
| `perfil.foto` | Foto de perfil | Cuentas y Acceso | rutinario |
| `perfil.mfa_alta` | MFA activado | Cuentas y Acceso | relevante |
| `perfil.mfa_baja` | MFA desactivado | Cuentas y Acceso | critico |
| `seguridad.mfa_error` | Fallo de verificación MFA | Cuentas y Acceso | critico |
| `usuarios.inscripcion` | Inscripción de usuario | Padrón de Usuarios | rutinario |
| `usuarios.edicion` | Edición de expediente | Padrón de Usuarios | rutinario |
| `usuarios.baja` | Desactivación de usuario | Padrón de Usuarios | critico |
| `usuarios.reactivacion` | Reactivación de usuario | Padrón de Usuarios | relevante |
| `usuarios.foto_baja` | Eliminación de fotografía | Padrón de Usuarios | relevante |
| `colaboradores.alta` | Alta de colaborador | Padrón de Colaboradores | rutinario |
| `colaboradores.edicion` | Edición de colaborador | Padrón de Colaboradores | rutinario |
| `colaboradores.baja` | Baja de colaborador | Padrón de Colaboradores | critico |
| `voluntariado.alta` | Alta de voluntario | Padrón de Voluntarios | rutinario |
| `voluntariado.edicion` | Actualización de voluntario | Padrón de Voluntarios | rutinario |
| `voluntariado.canasta` | Entrega de canasta | Padrón de Voluntarios | rutinario |
| `voluntariado.capacitacion` | Capacitación acreditada | Padrón de Voluntarios | rutinario |
| `voluntariado.baja` | Baja de voluntario | Padrón de Voluntarios | critico |
| `social.kanban_*` | Transiciones de caso | Servicio Social Pastoral (ASP) | rutinario / relevante |
| `social.evaluacion_*` | Evaluaciones sociales | Servicio Social Pastoral (ASP) | relevante |
| `social.informe*` | Informe y cierre de caso | Servicio Social Pastoral (ASP) | relevante |
| `social.derivacion` / `social.atencion` | Derivación / atención | Servicio Social Pastoral (ASP) | relevante / rutinario |
| `salud.tamizaje` / `salud.tamizaje_baja` | Tamizaje CRED | Servicio Alimentario y Nutricional | rutinario / relevante |
| `sistema.otro` | (texto libre) | el que declare | sin_clasificar |

Los nombres de módulo son los oficiales que ya están escritos en la tabla; cambiarlos a slugs obligaría a reescribir el histórico para no ganar nada. El catálogo completo vive en `api/_auditoriaEvento.mjs`.

Alias legacy (texto actual de cada llamada) mapeados al código; un texto desconocido cae en `sistema.otro` con `sin_clasificar` y `console.warn` en desarrollo.

## 4. Contrato HTTP

`GET /api/auditoria`

| Parámetro | Valores |
| --- | --- |
| `q` | texto, mínimo 2 caracteres |
| `modulo` | enum de módulos |
| `severidad` | `rutinario` \| `relevante` \| `critico` \| `sin_clasificar` |
| `autor` | login o fragmento de nombre |
| `desde`, `hasta` | `YYYY-MM-DD` (zona `America/Lima`) |
| `orden` | `reciente` \| `antigua` \| `autor` \| `modulo` \| `severidad` |
| `pagina` | entero ≥ 1 |
| `tam` | 10 \| 25 \| 50 |

Respuesta:

```json
{
  "ok": true,
  "logs": [ /* eventos con los campos del modelo */ ],
  "total": 134,
  "pagina": 1,
  "tam": 25,
  "facets": {
    "severidad": { "rutinario": 111, "relevante": 22, "critico": 1, "sin_clasificar": 0 },
    "modulo": { "cuentas": 40, "usuarios": 60 },
    "autor": ["pierosicos06", "administrador"]
  }
}
```

Los facets se calculan excluyendo su propio filtro (comportamiento faceted estándar). Todo en un solo viaje a SurrealDB con `consultaLote`.

`POST /api/auditoria` deja de aceptar `ip`, `autor`, `rol` y `timestamp`: los ignora aunque lleguen.

## 5. UX final

```
Historial de cambios                                       [Exportar]
Registro inmutable · Ley N.° 29733 · 134 eventos

[ Todos 134 ] [ Relevantes 22 ] [ Críticos 1 ] [ Sin clasificar 0 ]
   ^ chips de severidad: filtran al pulsar, aria-pressed

[ Buscar por usuario, entidad o acción…        ] [Ordenar ▾] [Filtros 2] [↓]

[!] pierosicos06                     Cuentas   piero @pierosicos06   hace 3 min   (ojo)
    Alta de cuenta con rol admin
──────────────────────────────────────────────────────────────────────────────────
[•] María Quispe                     Usuarios  Lucía @lquispe          ayer 16:20   (ojo)
    Inscripción en Casita del Saber
```

- **Sin columna Severidad.** Punto de color de 6 px al inicio del título. Solo `critico` añade una píldora roja con texto; `relevante` y `rutinario` se distinguen por el punto y textos ocultos para lectores de pantalla. Una tabla donde 111 de 134 filas dicen «Rutinario» no informa, decora.
- **Sin columna Sede** mientras el dato no exista de verdad.
- **Autor** muestra nombre y `@usuario`; el rol va en el detalle.
- **Fecha** relativa (`hace 3 min`) dentro de `<time datetime>`, con el absoluto en `title`.
- **Una acción por fila:** el ojo. Ni fila clicable ni expansión ni modal paralelo.
- **Panel de detalle** (drawer derecho, 440 px): cabecera con severidad y título; «Cuándo», «Quién», «Qué» (resumen), «Cambios» (campo / antes / después), «Entidad» (enlace si es expediente), pie con id interno copiable. Sin IP.
- **Filtros:** Módulo (selección única), Período (Hoy / 7 días / 30 días / Desde–Hasta con `input[type=date]` nativo), Autor (texto con `datalist` de autores del facet). La severidad se filtra desde los chips, no duplicada en el panel.
- **Paginación:** `Mostrando 1–25 de 134` + `‹ 1 2 3 … ›` + tamaño 10/25/50, todo servidor. Se elimina «Cargar más».
- **Estados:** esqueleto de 6 filas al cargar, mensaje distinto para error de red y para vacío real, `aria-live="polite"` en el contador de resultados.
- **Móvil:** tarjetas con «Ver detalle» que abre el mismo drawer. Se elimina el acordeón.

### Antes / Después

| Antes | Después | Por qué |
| --- | --- | --- |
| Columna «Severidad» con badge en las 134 filas | Punto de 6 px + píldora solo en `critico` | El valor por defecto repetido 111 veces es ruido, no información |
| Fila `role="button"` + `<tr>` de detalle + botón «Ver Ficha» | Un botón de ojo por fila que abre un drawer | Una acción, un resultado; y `role="button"` en un `<tr>` es ARIA inválido |
| Expansión con `display:none` en línea | Drawer lateral `translateX(100%)` → `0` | El detalle no desplaza la tabla ni obliga a recorrer dos veces la fila |
| `transition`/Flip en cada tecla del buscador | Sin animación al filtrar; drawer 260 ms `--ease-drawer`, salida 160 ms `--ease-out` | Animar resultados que cambian rápido produce tirones y sensación de lentitud |
| `ip_origen` visible como `200.215.249.59` | Sin IP en ningún punto de la UI | Dato personal sin función en la lectura del cambio |
| «Entidad: `cuenta:ghugub…`» | «Entidad: pierosicos06» + id técnico en el pie | La pantalla debe nombrar personas, no registros de la base |
| Fecha `2026-12-01 10:11` sin segundos ni zona | `<time>` relativo + absoluto con zona en `title` | Ordena y se lee; el minuto solo empata filas |
| KPI «Rutinario 111» incluyendo eventos sin severidad | Chip «Sin clasificar» separado, visible si > 0 | Un hueco no es un cero (ni un rutinario) |
| «Cargar más» + paginador + orden local | Paginación y orden en servidor con total real | El orden de una copia parcial de la bitácora es una mentira |
| Panel con IDs de fecha que no existen en el HTML | `input[type=date]` nativo con ids únicos | Menos código y accesible por teclado de fábrica |
| 44 px de ojo con icono `accion.ver` a 14 px | Área táctil 40 px, `scale(.97)` al pulsar | Un control que no responde al toque se siente roto |

## 6. Permisos

- `GET /api/auditoria`: `coord`, `admin` (sin cambios).
- `POST /api/auditoria`: cualquier sesión válida; el autor sale de la cookie.
- `DELETE`/`UPDATE`: inexistentes para la aplicación.
- Menú: ya oculto para el resto.
- Se elimina `_auditLogsDelRol`. Si más adelante `social` necesita su área, se resuelve en el `WHERE` del servidor con una política explícita, no en la vista.

## 7. Migración

1. Campos nuevos (`entidad_etiqueta`, `entidad_tipo`, `autor_usuario`, `accion_codigo`) y `sede_nombre`/`ip_origen` como `option<string>`.
2. Backfill de `autor_usuario` y `entidad_etiqueta` desde `cuenta` (por `autor_usuario_id` y `registro_id`).
3. Normalización de severidad histórica: `Crítico/Legal` → `critico`, `Importante`/`Sensible` → `relevante`, `Rutinario` → `rutinario`, vacío → `sin_clasificar`.
4. Índice `idx_bitacora_modulo_fecha` sobre `modulo, timestamp`.
5. Purga de IP histórica: **decidida**. Se ejecutó con `--purgar-ip` sobre las 134 filas existentes; `ip_origen` queda en `NONE`.

Estado: aplicada el 2026-12-01. Resultado: 130 autores resueltos, 132 etiquetas, 68 códigos y 134 severidades normalizadas; 134 direcciones IP eliminadas.

No se reescriben textos históricos de `subtitulo` («Cambios: …»): son parte del registro. La UI nueva no los duplica. Los títulos históricos sí se normalizaron a la etiqueta del catálogo cuando la acción era conocida, para que la lista no mezcle «Contraseña actualizada · PDI - Perfil» con «Contraseña actualizada».

## 8. Fuera de alcance

- Firma encadenada (hash por registro) de la bitácora. Es la evolución natural de «inmutable», pero no cabe en esta entrega.
- Verificación de integridad extremo a extremo entre la outbox y la tabla.
- Cambios en el login, la recuperación o el bloqueo por IP.

## 9. Estado de ejecución

Implementado y verificado con tests unitarios y build: catálogo, escritor sin IP, consulta con facets, migración aplicada, capa de datos del cliente, página y drawer. Pendiente de verificación en navegador: la suite e2e (`e2e/auditoria-detalle.spec.js`) apunta al despliegue, así que debe ejecutarse después de publicar. El servidor de desarrollo local no estaba levantado al cerrar la sesión.
