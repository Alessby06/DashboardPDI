// ===========================================================================
//  Procesamiento estandarizado de imágenes antes de guardar en BD
// ===========================================================================
//  Unifica validación de tipo/peso, recorte (1:1 para retratos, proporcional
//  para evidencias/fachada) y compresión adaptativa bajo tope de bytes.
// ===========================================================================

export const PERFILES_IMAGEN = {
  perfil: {
    maxLado: 480,
    maxBytes: 120 * 1024,
    maxArchivoBytes: 6 * 1024 * 1024,
    recorteCuadrado: true,
    sesgoVertical: 0.42,
    calidadInicial: 0.86,
    calidadMinima: 0.45,
    pasoCalidad: 0.08,
    formato: 'auto',
  },
  fachada: {
    maxLado: 800,
    maxBytes: 220 * 1024,
    maxArchivoBytes: 6 * 1024 * 1024,
    recorteCuadrado: false,
    sesgoVertical: 0.5,
    calidadInicial: 0.84,
    calidadMinima: 0.45,
    pasoCalidad: 0.08,
    formato: 'auto',
  },
};

const TIPOS_IMAGEN_VALIDOS = /^image\/(png|jpeg|webp)$/i;

/** Valida existencia, formato permitido y tamaño máximo del archivo original. */
export function validarArchivoImagen(
  archivo,
  {
    maxArchivoBytes = 6 * 1024 * 1024,
    tiposPermitidos = TIPOS_IMAGEN_VALIDOS,
  } = {},
) {
  if (!archivo) {
    return { ok: false, error: 'No se eligió ningún archivo.' };
  }
  if (!tiposPermitidos.test(String(archivo.type || ''))) {
    return { ok: false, error: 'Usa una imagen PNG, JPG o WebP.' };
  }
  if (typeof archivo.size === 'number' && archivo.size > maxArchivoBytes) {
    const mb = Math.round(maxArchivoBytes / (1024 * 1024));
    return { ok: false, error: `La imagen original no puede superar ${mb} MB.` };
  }
  return { ok: true, error: '' };
}

/** Calcula los bytes binarios aproximados de un Data URL base64. */
export function bytesBase64(dataUrl) {
  const texto = String(dataUrl || '');
  const idx = texto.indexOf(',');
  const payload = idx >= 0 ? texto.slice(idx + 1) : texto;
  return Math.floor((payload.length * 3) / 4);
}

/**
 * Calcula origen y destino para `ctx.drawImage`.
 * En `recorteCuadrado: true`, recorta 1:1 con `sesgoVertical` (0.42 evita
 * cortar la frente en retratos). En `false`, escala proporcionalmente sin
 * recortar ni agrandar imágenes pequeñas.
 */
export function calcularRecorte(
  ancho,
  alto,
  { maxLado = 480, recorteCuadrado = true, sesgoVertical = 0.42 } = {},
) {
  const w = Math.max(1, Number(ancho) || 1);
  const h = Math.max(1, Number(alto) || 1);

  if (recorteCuadrado) {
    const lado = Math.min(w, h);
    const sx = (w - lado) / 2;
    const sy = (h - lado) * sesgoVertical;
    const escala = Math.min(1, maxLado / lado);
    const destino = Math.max(1, Math.round(lado * escala));
    return { sx, sy, sw: lado, sh: lado, dw: destino, dh: destino };
  }

  const escala = Math.min(1, maxLado / Math.max(w, h));
  const dw = Math.max(1, Math.round(w * escala));
  const dh = Math.max(1, Math.round(h * escala));
  return { sx: 0, sy: 0, sw: w, sh: h, dw, dh };
}

function leerDataUrl(archivo) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    lector.onload = () => {
      if (typeof lector.result !== 'string') {
        reject(new Error('No se pudo procesar la imagen.'));
        return;
      }
      resolve(lector.result);
    };
    lector.readAsDataURL(archivo);
  });
}

function cargarImagen(dataUrl) {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('El entorno no soporta procesamiento de imágenes.'));
      return;
    }
    const img = new Image();
    img.onerror = () => reject(new Error('El archivo de imagen está dañado o no es compatible.'));
    img.onload = () => resolve(img);
    img.src = dataUrl;
  });
}

function mimeDestino(canvas, formato) {
  if (formato === 'jpeg') return 'image/jpeg';
  const prueba = canvas.toDataURL('image/webp', 0.8);
  return prueba.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
}

function codificarConTope(canvas, opts) {
  const mime = mimeDestino(canvas, opts.formato);
  let calidad = opts.calidadInicial;
  let data = canvas.toDataURL(mime, calidad);

  while (bytesBase64(data) > opts.maxBytes && calidad > opts.calidadMinima) {
    calidad = Math.max(opts.calidadMinima, calidad - opts.pasoCalidad);
    data = canvas.toDataURL(mime, calidad);
    if (calidad === opts.calidadMinima) break;
  }

  if (bytesBase64(data) > opts.maxBytes) {
    throw new Error('La foto sigue siendo pesada. Prueba con otra imagen.');
  }
  return data;
}

/**
 * Valida, recorta/redimensiona y comprime una imagen antes de guardarla.
 * `presetOpciones` puede ser `'perfil'`, `'fachada'` o un objeto de opciones.
 */
export async function comprimirImagen(archivo, presetOpciones = 'perfil') {
  const base = typeof presetOpciones === 'string'
    ? (PERFILES_IMAGEN[presetOpciones] || PERFILES_IMAGEN.perfil)
    : { ...PERFILES_IMAGEN.perfil, ...presetOpciones };

  const validacion = validarArchivoImagen(archivo, base);
  if (!validacion.ok) {
    throw new Error(validacion.error);
  }

  const dataUrl = await leerDataUrl(archivo);
  const img = await cargarImagen(dataUrl);
  const { sx, sy, sw, sh, dw, dh } = calcularRecorte(img.width, img.height, base);

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('El navegador no pudo procesar la imagen.');
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

  return codificarConTope(canvas, base);
}
