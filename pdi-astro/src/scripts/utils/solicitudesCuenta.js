// ===========================================================================
//  SOLICITUDES DE UNA CUENTA
// ===========================================================================
//  "Mis solicitudes" debe filtrarse por identidad de cuenta, no por el nombre
//  visible que se guarda en la solicitud: dos personas pueden llamarse igual.
//  El nombre (`solicitado_por`) se conserva para mostrar quién la envió; el
//  id (`solicitante_id`) es lo que decide el acceso.
// ===========================================================================

/**
 * Devuelve solo las solicitudes enviadas por la cuenta indicada.
 * Sin id de cuenta no se devuelve nada: es preferible una lista vacía a
 * mostrar solicitudes de otra persona.
 *
 * @param {Array} solicitudes
 * @param {string} cuentaId Id de cuenta (`cuenta:...`).
 * @returns {Array}
 */
export function solicitudesDeCuenta(solicitudes, cuentaId) {
  const id = String(cuentaId || '').trim();
  if (!id) return [];
  return (Array.isArray(solicitudes) ? solicitudes : []).filter(
    (solicitud) => String(solicitud?.solicitanteId || '').trim() === id,
  );
}
