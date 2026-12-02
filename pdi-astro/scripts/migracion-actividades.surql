-- ===========================================================================
--  MIGRACIÓN: Actividades del Área Social Pastoral (BTF / JAC)
-- ===========================================================================
--  Persistencia en SurrealDB de los talleres Buen Trato en Familia (ASP) y de
--  los encuentros Juntos Aprendemos en Cristo (Servicio Alimentario).
--  Ley 29733: baja lógica, nunca borrado físico.
--  Idempotente: se aplica con scripts/aplicar-migracion.mjs.
-- ===========================================================================

DEFINE TABLE IF NOT EXISTS taller_btf TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS origen_id ON taller_btf TYPE string;
DEFINE FIELD IF NOT EXISTS fecha ON taller_btf TYPE datetime;
DEFINE FIELD IF NOT EXISTS sede ON taller_btf TYPE string;
DEFINE FIELD IF NOT EXISTS distrito ON taller_btf TYPE string DEFAULT 'Comas';
DEFINE FIELD IF NOT EXISTS aliado ON taller_btf TYPE string DEFAULT 'Local Comunal PDI';
DEFINE FIELD IF NOT EXISTS aliado_id ON taller_btf TYPE option<record<colaborador>>;
DEFINE FIELD IF NOT EXISTS sesion_numero ON taller_btf TYPE int ASSERT $value >= 1 AND $value <= 4;
DEFINE FIELD IF NOT EXISTS sesion_titulo ON taller_btf TYPE string;
DEFINE FIELD IF NOT EXISTS participantes_padres ON taller_btf TYPE int ASSERT $value >= 0;
DEFINE FIELD IF NOT EXISTS familias_padron ON taller_btf TYPE int ASSERT $value >= 0;
DEFINE FIELD IF NOT EXISTS responsable ON taller_btf TYPE string;
DEFINE FIELD IF NOT EXISTS observaciones ON taller_btf TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS caso_id ON taller_btf TYPE option<record<caso_social>>;
DEFINE FIELD IF NOT EXISTS activo ON taller_btf TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS creado_por ON taller_btf TYPE string;
DEFINE FIELD IF NOT EXISTS creado_el ON taller_btf TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS actualizado_el ON taller_btf TYPE datetime VALUE time::now();

DEFINE INDEX IF NOT EXISTS idx_btf_activo ON taller_btf FIELDS activo, fecha;
DEFINE INDEX IF NOT EXISTS idx_btf_sede ON taller_btf FIELDS sede;
DEFINE INDEX IF NOT EXISTS idx_btf_origen ON taller_btf FIELDS origen_id UNIQUE;

DEFINE EVENT IF NOT EXISTS previene_delete_taller_btf ON taller_btf
  WHEN $event = 'DELETE'
  THEN { THROW 'Operacion rechazada: el taller BTF se da de baja, no se borra.' };

DEFINE TABLE IF NOT EXISTS encuentro_jac TYPE NORMAL SCHEMAFULL PERMISSIONS FULL;

DEFINE FIELD IF NOT EXISTS origen_id ON encuentro_jac TYPE string;
DEFINE FIELD IF NOT EXISTS fecha ON encuentro_jac TYPE datetime;
DEFINE FIELD IF NOT EXISTS sede ON encuentro_jac TYPE string;
DEFINE FIELD IF NOT EXISTS distrito ON encuentro_jac TYPE string DEFAULT 'Comas';
DEFINE FIELD IF NOT EXISTS iglesia_aliada ON encuentro_jac TYPE string DEFAULT 'Iglesia Aliada Territorial';
DEFINE FIELD IF NOT EXISTS iglesia_id ON encuentro_jac TYPE option<record<colaborador>>;
DEFINE FIELD IF NOT EXISTS tipo_clave ON encuentro_jac TYPE string;
DEFINE FIELD IF NOT EXISTS tipo_titulo ON encuentro_jac TYPE string;
DEFINE FIELD IF NOT EXISTS participantes_ninos ON encuentro_jac TYPE int ASSERT $value >= 0;
DEFINE FIELD IF NOT EXISTS participantes_preadolescentes ON encuentro_jac TYPE int ASSERT $value >= 0;
DEFINE FIELD IF NOT EXISTS lideres_iglesia ON encuentro_jac TYPE int ASSERT $value >= 0;
DEFINE FIELD IF NOT EXISTS facilitadora ON encuentro_jac TYPE string;
DEFINE FIELD IF NOT EXISTS observaciones ON encuentro_jac TYPE string DEFAULT '';
DEFINE FIELD IF NOT EXISTS activo ON encuentro_jac TYPE bool DEFAULT true;
DEFINE FIELD IF NOT EXISTS creado_por ON encuentro_jac TYPE string;
DEFINE FIELD IF NOT EXISTS creado_el ON encuentro_jac TYPE datetime DEFAULT time::now();
DEFINE FIELD IF NOT EXISTS actualizado_el ON encuentro_jac TYPE datetime VALUE time::now();

DEFINE INDEX IF NOT EXISTS idx_jac_activo ON encuentro_jac FIELDS activo, fecha;
DEFINE INDEX IF NOT EXISTS idx_jac_sede ON encuentro_jac FIELDS sede;
DEFINE INDEX IF NOT EXISTS idx_jac_origen ON encuentro_jac FIELDS origen_id UNIQUE;

DEFINE EVENT IF NOT EXISTS previene_delete_encuentro_jac ON encuentro_jac
  WHEN $event = 'DELETE'
  THEN { THROW 'Operacion rechazada: el encuentro JAC se da de baja, no se borra.' };

-- Cadena de derivaciones: el caso nuevo puede apuntar al caso cerrado anterior.
DEFINE FIELD IF NOT EXISTS caso_anterior ON caso_social TYPE option<record<caso_social>>;

-- La evaluación sin datos no se clasifica como "situación estable".
DEFINE FIELD OVERWRITE clasificacion ON evaluacion_socioeconomica TYPE string
  ASSERT $value INSIDE [
    'Extrema Pobreza / Vulnerabilidad Critica',
    'Extrema Pobreza / Vulnerabilidad Crítica',
    'Vulnerabilidad Alta / Prioridad Social',
    'Vulnerabilidad Moderada',
    'Baja Vulnerabilidad / Situación Estable',
    'Sin datos'
  ]
  PERMISSIONS FULL;
