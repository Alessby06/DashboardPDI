// ===========================================================================
//  TRANSICIONES DEL CASO SOCIAL
// ===========================================================================
//  Las fases avanzan o retroceden de a una. El tablero, el arrastre y las
//  solicitudes comparten esta regla para no crear saltos imposibles.
// ===========================================================================

export const ETAPAS_CASO = ['pendiente', 'evaluacion', 'canalizado', 'cerrado'];

export function esTransicionValida(origen, destino) {
  const i = ETAPAS_CASO.indexOf(origen);
  const j = ETAPAS_CASO.indexOf(destino);
  return i !== -1 && j !== -1 && Math.abs(i - j) === 1;
}

export function esInicioEvaluacion(origen, destino) {
  return origen === 'pendiente' && destino === 'evaluacion';
}
