-- ===========================================================================
--  Foto de las personas autorizadas para el retiro
-- ===========================================================================
--  `autorizado_salida` ya guardaba nombre, DNI, parentesco, teléfono y orden.
--  La foto vivía solo en memoria y se perdía al recargar. Este campo la
--  persiste junto con la persona autorizada.
-- ===========================================================================

DEFINE FIELD IF NOT EXISTS foto_url ON autorizado_salida TYPE option<string>;
