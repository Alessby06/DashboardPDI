-- ===========================================================================
--  FASE 2: sesiones A6 y asistencia nominal de voluntariado
-- ===========================================================================
--  Una sesión es el registro real de la ficha A6: fecha, lugar, temática,
--  facilitador, participantes y canastas donadas. La asistencia nominal
--  reemplaza al contador `capacitaciones[]` por voluntaria.
--
--  `legado = true` marca las acreditaciones antiguas migradas desde
--  `voluntario.capacitaciones[]`: no tienen fecha ni sede originales y no se
--  inventan. Idempotente.
-- ===========================================================================

DEFINE TABLE IF NOT EXISTS sesion TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS tipo ON sesion TYPE string DEFAULT 'capacitacion'
  ASSERT $value INSIDE ['capacitacion', 'familias', 'cred'];
DEFINE FIELD IF NOT EXISTS fecha ON sesion TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS sede ON sesion TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS distrito ON sesion TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS lugares ON sesion TYPE array<string> DEFAULT [];
DEFINE FIELD IF NOT EXISTS lugares.* ON sesion TYPE string;
DEFINE FIELD IF NOT EXISTS tematica ON sesion TYPE string;
DEFINE FIELD IF NOT EXISTS facilitador_id ON sesion TYPE option<record<voluntario>>;
DEFINE FIELD IF NOT EXISTS facilitador_codigo ON sesion TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS facilitador_nombre ON sesion TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS participantes_adultos ON sesion TYPE int DEFAULT 0
  ASSERT $value >= 0;
DEFINE FIELD IF NOT EXISTS participantes_ninos ON sesion TYPE int DEFAULT 0
  ASSERT $value >= 0;
DEFINE FIELD IF NOT EXISTS canastas_donadas ON sesion TYPE int DEFAULT 0
  ASSERT $value >= 0;
DEFINE FIELD IF NOT EXISTS observaciones ON sesion TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS legado ON sesion TYPE bool DEFAULT false;
DEFINE FIELD IF NOT EXISTS activo ON sesion TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS creado_por ON sesion TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS creado_el ON sesion TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS actualizado_el ON sesion TYPE datetime VALUE time::now();

DEFINE INDEX IF NOT EXISTS idx_sesion_fecha ON sesion FIELDS fecha;
DEFINE INDEX IF NOT EXISTS idx_sesion_sede ON sesion FIELDS sede, fecha;
DEFINE INDEX IF NOT EXISTS idx_sesion_legado ON sesion FIELDS legado;

DEFINE EVENT IF NOT EXISTS previene_delete_sesion ON sesion
  WHEN $event = 'DELETE'
  THEN { THROW 'Operacion rechazada: la sesion se da de baja, no se borra.' };

-- Asistencia nominal: una fila por voluntaria y sesión.
DEFINE TABLE IF NOT EXISTS sesion_asistencia TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS sesion_id ON sesion_asistencia TYPE record<sesion>;
DEFINE FIELD IF NOT EXISTS voluntario_id ON sesion_asistencia TYPE record<voluntario>;
DEFINE FIELD IF NOT EXISTS voluntario_codigo ON sesion_asistencia TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS asistio ON sesion_asistencia TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS activo ON sesion_asistencia TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS creado_el ON sesion_asistencia TYPE datetime DEFAULT time::now();

DEFINE INDEX IF NOT EXISTS idx_sesion_asistencia_sesion
  ON sesion_asistencia FIELDS sesion_id, activo;
DEFINE INDEX IF NOT EXISTS idx_sesion_asistencia_voluntario
  ON sesion_asistencia FIELDS voluntario_id, activo;
DEFINE INDEX IF NOT EXISTS idx_sesion_asistencia_unica
  ON sesion_asistencia FIELDS sesion_id, voluntario_id UNIQUE;

DEFINE EVENT IF NOT EXISTS previene_delete_sesion_asistencia ON sesion_asistencia
  WHEN $event = 'DELETE'
  THEN { THROW 'Operacion rechazada: la asistencia se da de baja, no se borra.' };
