/**
 * Valida que un archivo sea imagen y lo redimensiona/comprime en el navegador
 * a WebP (o JPEG como respaldo) antes de guardarlo en base de datos.
 */
export function comprimirImagen(archivo, { maxLado = 480, calidad = 0.82 } = {}) {
  if (!archivo || !String(archivo.type || "").startsWith("image/")) {
    return Promise.reject(new Error("El archivo seleccionado no es una imagen válida."));
  }

  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(new Error("No se pudo leer la imagen."));
    lector.onload = (ev) => {
      const dataUrl = ev.target?.result;
      if (typeof dataUrl !== "string" || typeof Image === "undefined") {
        reject(new Error("No se pudo procesar la imagen."));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error("El archivo de imagen está dañado o no es compatible."));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxLado || height > maxLado) {
          const escala = maxLado / Math.max(width, height);
          width = Math.round(width * escala);
          height = Math.round(height * escala);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const webp = canvas.toDataURL("image/webp", calidad);
        if (webp.startsWith("data:image/webp")) {
          resolve(webp);
        } else {
          resolve(canvas.toDataURL("image/jpeg", calidad));
        }
      };
      img.src = dataUrl;
    };
    lector.readAsDataURL(archivo);
  });
}
