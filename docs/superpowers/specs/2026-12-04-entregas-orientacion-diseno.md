# Entregas y orientación por beneficiario — Diseño

## Intención

El expediente mostraba «Canasta Alimentaria», «Orientación Familiar en Nutrición» y «Entrega de Materiales y Kits» como campos de solo lectura que nadie escribía. El objetivo es que esos campos reflejen registros reales y que el equipo pueda registrarlos desde el mismo expediente, sin inventar valores ni duplicar tablas.

## Decisiones

- **Orientación:** `atencion_usuario` con `tipo = 'ORIENTACION'`, `dirigida_a`, `tema_tratado`, `fecha`, `facilitador_nombre` y `observacion`. Es la tabla que ya existía para ese concepto.
- **Canasta:** `canasta_alimentaria`, con `tipo_canasta`, `motivo`, `fecha`, `sede_id` y `entregado_por_nombre`. El expediente ya la leía.
- **Kit:** nueva tabla `entrega_material` con `inscripcion_id`, `fecha`, `tipo`, `detalle`, `sede_id`, `entregado_por_nombre` y `activo`. No se mete en `canasta_alimentaria` ni en `atencion_usuario` porque no son el mismo concepto.
- **Alcance:** la orientación individual es la fuente del expediente. Las sesiones grupales siguen siendo métricas agregadas; no se les inventa una lista nominal.
- **Permisos:** salud/social registran canasta y orientación; educativo registra kits; coordinación/admin pueden registrar todo.
- **Caso social:** «Entrega de Canasta» y «Orientación Familiar» escriben también la fila individual del beneficiario, para que el historial del caso y el expediente no diverjan.
- **Anulación:** no se edita una entrega guardada. Se anula con un motivo obligatorio (`activo = false`, `anulado_por_nombre`, `anulado_el`, `motivo_anulacion`), queda en el historial como «Anulado» y el campo vuelve al último registro activo. Las acciones de agregar y anular solo se muestran en modo edición; si hay cambios de ficha sin guardar, se bloquean.

## No objetivos

- No migrar `canasta_alimentaria` a una tabla genérica de entregas.
- No añadir lista de asistentes a las sesiones familiares grupales.
- No convertir el expediente en un formulario de edición de eventos.

## Criterios de aceptación

- Sin registros, los tres campos dicen «No registrado»/«No registrada».
- Con registros, muestran la última fecha y el detalle, y permiten ver el historial.
- El registro se hace desde el expediente y desde el caso social cuando aplica.
- La Function `/api/expediente` devuelve los mismos campos que el cliente.
- Las acciones respetan rol y estado del beneficiario.
