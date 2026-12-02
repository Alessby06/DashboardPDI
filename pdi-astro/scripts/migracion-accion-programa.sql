-- ===========================================================================
--  MIGRACIÓN: tabla `accion_programa`
-- ===========================================================================
--  Respaldo en la nube de las siete hojas operativas que antes vivían solo en
--  localStorage:
--    · Educativas: acción colectiva, monitoreo de sede, seguimiento.
--    · Nutricionales: monitoreo de reparto, capacitación de voluntarias,
--      sesión de familias y campaña CRED.
--
--  `origen_id` conserva el id histórico de la hoja (ASE-…, MON-…, SEG-…,
--  CAP-VOL-…, SES-FAM-…, CAM-CRED-…) y hace idempotente la migración desde el
--  navegador. `programa` + `tipo` distinguen las siete variantes sin replicar
--  siete tablas.
-- ===========================================================================

USE NS johannes_gutenberg;
USE DB infancia_saludable;

DEFINE TABLE IF NOT EXISTS accion_programa TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS programa ON accion_programa TYPE string
  ASSERT $value INSIDE ['educativa', 'nutricional'];
DEFINE FIELD IF NOT EXISTS tipo ON accion_programa TYPE string
  ASSERT $value INSIDE [
    'accion_colectiva', 'monitoreo_sede', 'seguimiento',
    'monitoreo_reparto', 'capacitacion_voluntarias', 'sesion_familias', 'campana_salud'
  ];
DEFINE FIELD IF NOT EXISTS origen_id ON accion_programa TYPE string;

DEFINE FIELD IF NOT EXISTS fecha ON accion_programa TYPE datetime;
DEFINE FIELD IF NOT EXISTS sede ON accion_programa TYPE string;
DEFINE FIELD IF NOT EXISTS distrito ON accion_programa TYPE string DEFAULT 'Comas';
DEFINE FIELD IF NOT EXISTS modalidad ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS estrategia ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS facilitadora ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS grupo_etario ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS establecimiento_salud ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS resultado_hb ON accion_programa TYPE none | string;

DEFINE FIELD IF NOT EXISTS beneficiario_id ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS beneficiario_nombre ON accion_programa TYPE none | string;

DEFINE FIELD IF NOT EXISTS participantes_adultos ON accion_programa TYPE int DEFAULT 0;
DEFINE FIELD IF NOT EXISTS participantes_ninos ON accion_programa TYPE int DEFAULT 0;
DEFINE FIELD IF NOT EXISTS participantes ON accion_programa TYPE int DEFAULT 0;
DEFINE FIELD IF NOT EXISTS lugares_participantes ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS familias_orientadas ON accion_programa TYPE int DEFAULT 0;
DEFINE FIELD IF NOT EXISTS libros ON accion_programa TYPE int DEFAULT 0;
DEFINE FIELD IF NOT EXISTS canastas ON accion_programa TYPE int DEFAULT 0;

DEFINE FIELD IF NOT EXISTS acciones ON accion_programa TYPE array<string> DEFAULT [];
DEFINE FIELD IF NOT EXISTS acciones.* ON accion_programa TYPE string;
DEFINE FIELD IF NOT EXISTS tematicas ON accion_programa TYPE array<string> DEFAULT [];
DEFINE FIELD IF NOT EXISTS tematicas.* ON accion_programa TYPE string;
DEFINE FIELD IF NOT EXISTS intervenciones ON accion_programa TYPE array<string> DEFAULT [];
DEFINE FIELD IF NOT EXISTS intervenciones.* ON accion_programa TYPE string;

-- Banderas de los monitoreos (espacio, promotora, usuarios, cuidadores,
-- incidenteAlimentos, sobraronRaciones, …). Cualquier clave es válida si su
-- valor es booleano.
DEFINE FIELD IF NOT EXISTS items ON accion_programa TYPE object DEFAULT {};
DEFINE FIELD IF NOT EXISTS items.* ON accion_programa TYPE bool;

DEFINE FIELD IF NOT EXISTS observaciones ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS observaciones_detalle ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS notas ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS creado_por ON accion_programa TYPE none | string;
DEFINE FIELD IF NOT EXISTS activo ON accion_programa TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS creado_el ON accion_programa TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS actualizado_el ON accion_programa TYPE datetime VALUE time::now();

DEFINE INDEX IF NOT EXISTS idx_accion_programa_origen ON accion_programa FIELDS origen_id UNIQUE;
DEFINE INDEX IF NOT EXISTS idx_accion_programa_fecha ON accion_programa FIELDS fecha;
DEFINE INDEX IF NOT EXISTS idx_accion_programa_tipo ON accion_programa FIELDS programa, tipo, fecha;

ALTER TABLE accion_programa PERMISSIONS FULL;
