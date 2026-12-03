// Entidad y cargo visibles del colaborador.
//
// La sede es la zona territorial y ya tiene su columna: nunca se usa como
// entidad de relleno. En las iglesias el nombre de la iglesia vive en
// `denominacion` (deuda de modelo pendiente de migrar a `institucion`).

export function entidadDe(colab, categoria = '') {
  const institucion = String(colab?.institucion || '').trim();
  if (institucion) return institucion;
  if (categoria === 'iglesias') return String(colab?.denominacion || '').trim();
  return '';
}

export function cargoDe(colab, categoria = '') {
  const entidad = entidadDe(colab, categoria);
  const denominacion = String(colab?.denominacion || '').trim();
  if (!denominacion || denominacion === entidad) return '';
  return denominacion;
}

// La tabla muestra la entidad sin el "N.°" formal; el nombre oficial queda
// intacto en el dato, en el title y en la ficha.
export function etiquetaEntidad(nombre) {
  return String(nombre || '')
    .replace(/\bN\.?\s*[°º]\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}
