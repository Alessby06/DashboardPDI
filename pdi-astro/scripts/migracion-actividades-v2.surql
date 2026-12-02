-- ===========================================================================
--  MIGRACIÓN v2: ciclos, asistencia nominal y estados de BTF/JAC
-- ===========================================================================
--  Complementa migracion-actividades.surql. Idempotente. Ley 29733: baja
--  lógica, nunca borrado físico.
-- ===========================================================================

DEFINE TABLE IF NOT EXISTS ciclo_btf TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS codigo ON ciclo_btf TYPE string;
DEFINE FIELD IF NOT EXISTS nombre ON ciclo_btf TYPE string;
DEFINE FIELD IF NOT EXISTS sede ON ciclo_btf TYPE string;
DEFINE FIELD IF NOT EXISTS distrito ON ciclo_btf TYPE string DEFAULT 'Comas';
DEFINE FIELD IF NOT EXISTS fecha_inicio ON ciclo_btf TYPE datetime;
DEFINE FIELD IF NOT EXISTS fecha_fin ON ciclo_btf TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS estado ON ciclo_btf TYPE string DEFAULT 'abierto'
  ASSERT $value INSIDE ['abierto', 'cerrado', 'cancelado'];
DEFINE FIELD IF NOT EXISTS observaciones ON ciclo_btf TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS activo ON ciclo_btf TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS creado_por ON ciclo_btf TYPE string;
DEFINE FIELD IF NOT EXISTS creado_el ON ciclo_btf TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS actualizado_el ON ciclo_btf TYPE datetime VALUE time::now();

DEFINE INDEX IF NOT EXISTS idx_ciclo_btf_activo ON ciclo_btf FIELDS activo, fecha_inicio;
DEFINE INDEX IF NOT EXISTS idx_ciclo_btf_sede ON ciclo_btf FIELDS sede;

DEFINE EVENT IF NOT EXISTS previene_delete_ciclo_btf ON ciclo_btf
  WHEN $event = 'DELETE'
  THEN { THROW 'Operacion rechazada: el ciclo BTF se da de baja, no se borra.' };

DEFINE FIELD IF NOT EXISTS ciclo_id ON taller_btf TYPE option<record<ciclo_btf>>;
DEFINE FIELD IF NOT EXISTS estado ON taller_btf TYPE string DEFAULT 'realizada'
  ASSERT $value INSIDE ['programada', 'realizada', 'cancelada'];
DEFINE FIELD IF NOT EXISTS responsable_id ON taller_btf TYPE option<string>;
DEFINE FIELD IF NOT EXISTS apoyos ON taller_btf TYPE array<string> DEFAULT [];
DEFINE FIELD IF NOT EXISTS apoyos.* ON taller_btf TYPE string;
DEFINE FIELD IF NOT EXISTS motivo_cancelacion ON taller_btf TYPE option<string>;

DEFINE INDEX IF NOT EXISTS idx_btf_estado ON taller_btf FIELDS estado, fecha;

DEFINE TABLE IF NOT EXISTS asistente_btf TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS taller_id ON asistente_btf TYPE record<taller_btf>;
DEFINE FIELD IF NOT EXISTS persona_id ON asistente_btf TYPE option<record<persona>>;
DEFINE FIELD IF NOT EXISTS nombre ON asistente_btf TYPE string;
DEFINE FIELD IF NOT EXISTS tipo ON asistente_btf TYPE string
  ASSERT $value INSIDE ['cuidador', 'invitado'];
DEFINE FIELD IF NOT EXISTS parentesco ON asistente_btf TYPE option<string>;
DEFINE FIELD IF NOT EXISTS activo ON asistente_btf TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS creado_el ON asistente_btf TYPE datetime DEFAULT time::now();

DEFINE INDEX IF NOT EXISTS idx_asistente_btf_taller ON asistente_btf FIELDS taller_id, activo;

DEFINE EVENT IF NOT EXISTS previene_delete_asistente_btf ON asistente_btf
  WHEN $event = 'DELETE'
  THEN { THROW 'Operacion rechazada: la asistencia BTF se da de baja, no se borra.' };

DEFINE FIELD IF NOT EXISTS iglesia_id ON encuentro_jac TYPE option<record<colaborador>>;
DEFINE FIELD IF NOT EXISTS estado ON encuentro_jac TYPE string DEFAULT 'realizada'
  ASSERT $value INSIDE ['programada', 'realizada', 'cancelada'];
DEFINE FIELD IF NOT EXISTS responsable_id ON encuentro_jac TYPE option<string>;
DEFINE FIELD IF NOT EXISTS apoyos ON encuentro_jac TYPE array<string> DEFAULT [];
DEFINE FIELD IF NOT EXISTS apoyos.* ON encuentro_jac TYPE string;
DEFINE FIELD IF NOT EXISTS consentimiento ON encuentro_jac TYPE bool DEFAULT false;
DEFINE FIELD IF NOT EXISTS motivo_cancelacion ON encuentro_jac TYPE option<string>;

DEFINE INDEX IF NOT EXISTS idx_jac_estado ON encuentro_jac FIELDS estado, fecha;
DEFINE INDEX IF NOT EXISTS idx_jac_iglesia ON encuentro_jac FIELDS iglesia_id;

DEFINE TABLE IF NOT EXISTS asistente_jac TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS encuentro_id ON asistente_jac TYPE record<encuentro_jac>;
DEFINE FIELD IF NOT EXISTS persona_id ON asistente_jac TYPE option<record<persona>>;
DEFINE FIELD IF NOT EXISTS nombre ON asistente_jac TYPE string;
DEFINE FIELD IF NOT EXISTS tipo ON asistente_jac TYPE string
  ASSERT $value INSIDE ['nino', 'preadolescente', 'lider', 'invitado'];
DEFINE FIELD IF NOT EXISTS edad ON asistente_jac TYPE option<int>;
DEFINE FIELD IF NOT EXISTS consentimiento ON asistente_jac TYPE bool DEFAULT false;
DEFINE FIELD IF NOT EXISTS activo ON asistente_jac TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS creado_el ON asistente_jac TYPE datetime DEFAULT time::now();

DEFINE INDEX IF NOT EXISTS idx_asistente_jac_encuentro ON asistente_jac FIELDS encuentro_id, activo;

DEFINE EVENT IF NOT EXISTS previene_delete_asistente_jac ON asistente_jac
  WHEN $event = 'DELETE'
  THEN { THROW 'Operacion rechazada: la asistencia JAC se da de baja, no se borra.' };
