-- ===========================================================================
--  COLABORADOR · FOTO DE PERFIL
-- ===========================================================================
--  La foto se guarda comprimida en base64, igual que la del voluntariado
--  (`comprimirImagen(file, 'perfil')`). La tabla la muestra en el avatar de
--  36 px; sin foto, conserva las iniciales.
-- ===========================================================================

USE NS johannes_gutenberg;
USE DB infancia_saludable;

DEFINE FIELD IF NOT EXISTS foto_url ON colaborador TYPE option<string> PERMISSIONS FULL;
