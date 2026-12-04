-- ===========================================================================
--  Entregas y orientación por beneficiario
-- ===========================================================================
--  `atencion_usuario` ya existía para orientación y acompañamiento; se le
--  añaden el nombre del facilitador y una observación opcional para no forzar
--  al personal a tener un registro en `persona`.
--
--  `canasta_alimentaria` ya existía; se le añade el nombre de quien entrega.
--
--  `entrega_material` es nueva: una entrega individual de kit escolar no es
--  una canasta ni una orientación. Se mantiene separada para que los reportes
--  no mezclen conceptos. Idempotente.
-- ===========================================================================

DEFINE FIELD IF NOT EXISTS facilitador_nombre ON atencion_usuario TYPE option<string>;
DEFINE FIELD IF NOT EXISTS observacion ON atencion_usuario TYPE option<string>;

DEFINE FIELD IF NOT EXISTS entregado_por_nombre ON canasta_alimentaria TYPE option<string>;

-- Anulación con rastro: nunca se borra la fila, se marca inactiva y se
-- guarda quién, cuándo y por qué. Las filas antiguas sin `activo` siguen
-- contando como activas (`activo != false`).
DEFINE FIELD IF NOT EXISTS creado_el ON atencion_usuario TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS activo ON atencion_usuario TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS anulado_por_nombre ON atencion_usuario TYPE option<string>;
DEFINE FIELD IF NOT EXISTS anulado_el ON atencion_usuario TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS motivo_anulacion ON atencion_usuario TYPE option<string>;

DEFINE FIELD IF NOT EXISTS creado_el ON canasta_alimentaria TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS activo ON canasta_alimentaria TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS anulado_por_nombre ON canasta_alimentaria TYPE option<string>;
DEFINE FIELD IF NOT EXISTS anulado_el ON canasta_alimentaria TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS motivo_anulacion ON canasta_alimentaria TYPE option<string>;

DEFINE TABLE IF NOT EXISTS entrega_material TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS inscripcion_id ON entrega_material TYPE record<inscripcion>;
DEFINE FIELD IF NOT EXISTS fecha ON entrega_material TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS tipo ON entrega_material TYPE string
  ASSERT $value INSIDE ['Kit escolar', 'Útiles', 'Uniforme', 'Otro'];
DEFINE FIELD IF NOT EXISTS detalle ON entrega_material TYPE option<string>;
DEFINE FIELD IF NOT EXISTS sede_id ON entrega_material TYPE record<sede>;
DEFINE FIELD IF NOT EXISTS entregado_por_nombre ON entrega_material TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS creado_el ON entrega_material TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS activo ON entrega_material TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS anulado_por_nombre ON entrega_material TYPE option<string>;
DEFINE FIELD IF NOT EXISTS anulado_el ON entrega_material TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS motivo_anulacion ON entrega_material TYPE option<string>;

DEFINE INDEX IF NOT EXISTS idx_entrega_material_inscripcion
  ON entrega_material FIELDS inscripcion_id, fecha;

-- El modal de atención del caso ya registraba "Entrega de Canasta"; se
-- amplía el catálogo con la orientación familiar para que el evento y la
-- fila individual se guarden juntos.
DEFINE FIELD OVERWRITE tipo_evento ON evento_caso TYPE string
  ASSERT $value INSIDE [
    'Visita Domiciliaria', 'Entrega BTF', 'Derivacion DEMUNA',
    'Derivacion MINSA', 'Derivacion Iglesia', 'Consejería Pastoral',
    'Entrega de Canasta', 'Orientación Familiar', 'Cierre de Caso',
    'Otra Atencion'
  ] PERMISSIONS FULL;
