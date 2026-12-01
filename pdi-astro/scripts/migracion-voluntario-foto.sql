-- Campo foto_url para guardar la imagen de perfil del voluntario(a).
-- La tabla voluntario es SCHEMAFULL, por lo que requiere definición explícita.

USE NS johannes_gutenberg;
USE DB infancia_saludable;

DEFINE FIELD IF NOT EXISTS foto_url ON voluntario TYPE option<string> PERMISSIONS FULL;
