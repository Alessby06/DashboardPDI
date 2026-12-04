# Entregas y orientación por beneficiario — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el expediente muestre y permita registrar la orientación familiar, la canasta alimentaria y el kit escolar reales de cada beneficiario, sin valores inventados ni tablas superpuestas.

**Architecture:** Se usan las tablas existentes `atencion_usuario` (orientación) y `canasta_alimentaria` (canasta), y se añade una tabla pequeña `entrega_material` para kits. El expediente lee la última fila de cada tabla y ofrece un registro contextual; el modal de atención del caso social escribe también la fila individual cuando corresponde.

**Tech Stack:** Astro 5, JavaScript ES modules, SurrealDB 3.x, Playwright, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-04-entregas-orientacion-diseno.md`

## Global Constraints

- No inventar datos: sin fila → «No registrado».
- No tocar archivos de otras sesiones. Rutas explícitas en cada commit.
- `atencion_usuario.tipo` solo admite `ORIENTACION` y `ACOMPANAMIENTO`.
- `dirigida_a` solo admite `Responsable`, `Menor`, `Ambos`.
- El personal se guarda por nombre (`facilitador_nombre`, `entregado_por_nombre`); no se fuerza a `persona`.
- Las acciones se muestran por rol: salud/social para canasta y orientación; educativo para kits.
- El expediente es un drawer sobre `/padron`; el modal nuevo vive fuera del `.modal-box` para no recortarse.

## Review Focus

- Un beneficiario sin inscripción activa no debe poder registrar una entrega; el botón se oculta y la función devuelve error.
- Un registro con fecha futura o sin tema/motivo no debe guardarse.
- El historial no debe mostrar filas de otra inscripción del mismo hermano.
- El modal debe abrirse y cerrarse con foco y Escape, incluso sobre el drawer.
- La Function `/api/expediente` y el cliente deben devolver los mismos campos derivados.

---

### Task 1: Esquema

**Files:**
- Create: `pdi-astro/scripts/migracion-entregas-orientacion.surql`
- Test: `pdi-astro/tests/expediente-drawer-guards.test.js`

**Interfaces:**
- Produces: tabla `entrega_material`; campos `atencion_usuario.facilitador_nombre`, `atencion_usuario.observacion`, `canasta_alimentaria.entregado_por_nombre`.

- [ ] Escribir el DDL idempotente.
- [ ] Verificar con `node scripts/aplicar-migracion.mjs --file ... --verify`.
- [ ] Crear backup de las tablas afectadas y aplicar con `--apply`.

### Task 2: Consulta y mapeo

**Files:**
- Modify: `pdi-astro/src/scripts/core/db.js`
- Modify: `api/expediente.mjs`
- Test: `pdi-astro/tests/expediente-drawer-guards.test.js`

**Interfaces:**
- `SQL_DATOS_EXPEDIENTE` añade `orientaciones` y `entregas_material`.
- `mapearBeneficiario` produce `orientacionDetalle`, `orientaciones`, `kits`, `entregasMaterial`, `canastas`.

- [ ] Añadir subconsultas a `SQL_DATOS_EXPEDIENTE` y a `CAMPOS_EXPEDIENTE`.
- [ ] Pintar la última orientación/kit y conservar los arrays para el historial.
- [ ] Guardas de SQL y de la Function.

### Task 3: Registro en la base

**Files:**
- Modify: `pdi-astro/src/scripts/core/db.js`

**Interfaces:**
- `registrarOrientacion(inscripcionId, { fecha, tema, dirigidaA, observacion }) -> Promise<boolean>`
- `registrarCanasta(inscripcionId, { fecha, tipoCanasta, motivo, sedeId }) -> Promise<boolean>`
- `registrarEntregaMaterial(inscripcionId, { fecha, tipo, detalle, sedeId }) -> Promise<boolean>`

- [ ] Validar inscripción, fecha y campos obligatorios.
- [ ] Crear la fila y auditar.
- [ ] Devolver `true/false` y avisar con `avisarFallo`.

### Task 4: UI del expediente

**Files:**
- Create: `pdi-astro/src/components/expediente/RegistroSeguimientoModal.astro`
- Modify: `pdi-astro/src/components/expediente/ExpedienteBody.astro`
- Modify: `pdi-astro/src/components/expediente/ExpedienteDrawer.astro`
- Modify: `pdi-astro/src/styles/views-expediente.css`
- Modify: `pdi-astro/src/scripts/views/ExpedienteView.js`

**Interfaces:**
- Botones `[data-registro="canasta|orientacion|kit"]`.
- Formulario `#formRegistroSeguimiento`, campos `#regSeg*`.
- `ExpedienteView._abrirRegistroSeguimiento(modo)`, `_guardarRegistroSeguimiento(evento)`.

- [ ] Añadir acciones e historial bajo los tres campos.
- [ ] Crear el modal con paneles por modo y foco/Escape.
- [ ] Mostrar/ocultar por rol y estado del beneficiario.
- [ ] Guardar, refrescar el expediente y avisar.

### Task 5: Integración con el caso social

**Files:**
- Modify: `pdi-astro/src/components/GlobalModals.astro` (solo el `<select id="atencionTipo">`, coordinar con la sesión que lo tenga abierto)
- Modify: `pdi-astro/src/scripts/views/DerivacionView.js`

**Interfaces:**
- Nueva opción `Orientación Familiar`.
- Al guardar «Entrega de Canasta» u «Orientación Familiar», escribir también la fila individual.

- [ ] Añadir la opción.
- [ ] Resolver el beneficiario por `beneficiarioId`/`codigo`.
- [ ] Llamar a `registrarCanasta`/`registrarOrientacion` y avisar si falla el segundo paso.

### Task 6: Verificación

- [ ] `node --test` de las guardas.
- [ ] `npm run build`.
- [ ] axe del expediente.
- [ ] Playwright local y producción: registrar una orientación/canasta/kit de prueba, ver el campo y el historial, y limpiar el registro de prueba.
- [ ] Commit con rutas explícitas y push.
