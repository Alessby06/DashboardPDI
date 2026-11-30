-- La asistencia no se borra: se anula.
-- La app filtra las filas anuladas y reactiva la misma fila al volver a marcar.
-- El evento previene_delete_asistencia sigue vigente.
DEFINE FIELD IF NOT EXISTS anulado ON asistencia_diaria TYPE bool DEFAULT false PERMISSIONS FULL;
