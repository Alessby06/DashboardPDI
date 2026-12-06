// ===========================================================================
//  MODELO GLOBAL DE DESCARGAS
// ===========================================================================
//  Un solo flujo para todas las secciones:
//    1. contar los registros visibles;
//    2. si no hay datos, avisar y no abrir nada;
//    3. pedir confirmación (modal en escritorio, aviso inferior en Android);
//    4. marcar el botón ocupado, generar el CSV y restaurarlo;
//    5. avisar si se descargó o si falló.
//
//  Cada sección solo aporta sus datos y el nombre del archivo. El formato vive
//  en utils/exportacion.js y el disparo en CsvExporter.
// ===========================================================================
import { confirmarDescarga } from './descargaToast.js';

function aviso(titulo, mensaje, tipo) {
  window.PDI?.ToastView?.show?.(titulo, mensaje, tipo);
}

/** Código de auditoría según la sección que se está exportando. */
function codigoExportacion(titulo) {
  const t = String(titulo || '').toLowerCase();
  if (/auditor|bit[aá]cora/.test(t)) return 'auditoria.exportacion';
  if (/padr[oó]n|usuarios/.test(t)) return 'usuarios.exportacion';
  if (/salud|cred|hemoglobina|tamizaje/.test(t)) return 'salud.exportacion';
  if (/social|derivaci|caso/.test(t)) return 'social.exportacion';
  if (/sede|iglesia/.test(t)) return 'sedes.exportacion';
  if (/colaborador/.test(t)) return 'colaboradores.exportacion';
  if (/voluntari/.test(t)) return 'voluntariado.exportacion';
  if (/educativ|casita|biblioteca/.test(t)) return 'educativo.exportacion';
  return 'sistema.exportacion';
}

function registrarExportacion(config, archivo) {
  const titulo = config?.titulo || 'Exportación CSV';
  const total = Number(config?._total ?? (Array.isArray(config?.datos) ? config.datos.length : 0)) || 0;
  try {
    void window.PDI?.AuditModel?.addLog?.({
      action: codigoExportacion(titulo),
      entity: archivo || titulo,
      detail: `Se exportó ${titulo}${total ? ` (${total} ${config.unidad || 'registros'})` : ''}.`,
      modulo: config.modulo || 'General',
      severidad: 'relevante',
      entidad_tipo: 'exportacion',
      entidad_etiqueta: titulo,
    })?.catch?.(() => {});
  } catch {}
}

function marcarOcupado(boton, ocupado) {
  if (!boton) return () => {};
  const etiqueta = boton.querySelector('span');
  const textoOriginal = etiqueta ? etiqueta.textContent : '';
  if (ocupado) {
    boton.setAttribute('aria-busy', 'true');
    boton.disabled = true;
    boton.classList.add('is-busy');
    if (etiqueta) etiqueta.textContent = 'Generando…';
  }
  return () => {
    boton.removeAttribute('aria-busy');
    boton.disabled = false;
    boton.classList.remove('is-busy');
    if (etiqueta) etiqueta.textContent = textoOriginal;
  };
}

async function contar(config) {
  if (Array.isArray(config.datos)) return config.datos.length;
  if (typeof config.contar === 'function') {
    const total = await config.contar();
    return Math.max(0, Number(total) || 0);
  }
  if (typeof config.obtener === 'function') {
    const datos = await config.obtener();
    config._datos = Array.isArray(datos) ? datos : [];
    return config._datos.length;
  }
  return 0;
}

async function ejecutar(config) {
  const boton = config.boton
    || (config.id ? document.querySelector(`[data-export="${config.id}"]`) : null);
  const restaurar = marcarOcupado(boton, true);
  try {
    const archivo = await config.generar();
    registrarExportacion(config, archivo);
    aviso(
      'Exportación lista',
      archivo ? `Se descargó ${archivo}.` : 'El archivo CSV se descargó.',
      'success',
    );
  } catch (error) {
    console.error('[PDI] Exportación fallida:', error);
    aviso('No se pudo exportar', 'Inténtalo de nuevo.', 'danger');
  } finally {
    restaurar();
  }
}

export const Exportar = {
  /**
   * @param {object} config
   * @param {string} [config.id]
   * @param {string} [config.titulo]
   * @param {string} [config.subtitulo]
   * @param {string} [config.descripcion]
   * @param {string} [config.unidad]
   * @param {string} [config.legal]
   * @param {Array} [config.datos]
   * @param {() => number|Promise<number>} [config.contar]
   * @param {() => Array|Promise<Array>} [config.obtener]
   * @param {() => string|Promise<string>} config.generar
   * @param {HTMLElement} [config.boton]
   * @param {boolean} [config.confirmar=true]
   */
  async solicitar(config = {}) {
    const total = await contar(config);
    if (!total) {
      aviso('Sin datos para exportar', 'No hay registros en esta vista.', 'warning');
      return;
    }
    config._total = total;

    const correr = () => void ejecutar(config);
    if (config.confirmar === false) {
      correr();
      return;
    }

    const opciones = {
      title: config.titulo || 'Exportar reporte',
      subtitle: config.subtitulo || '',
      description: config.descripcion
        || `Se generará un archivo CSV con ${total} ${config.unidad || 'registros'}.`,
      count: total,
      unit: config.unidad || 'registros',
      legal: config.legal || '',
      onConfirm: correr,
    };

    if (typeof window.openModalExportGeneric === 'function') {
      window.openModalExportGeneric(opciones);
      return;
    }

    // Sin el modal común (por ejemplo, una vista aislada), se usa el aviso
    // inferior con la misma confirmación explícita.
    confirmarDescarga({
      titulo: opciones.title,
      mensaje: opciones.description.replace(/<[^>]+>/g, ''),
      onConfirm: correr,
    });
  },

  /** Exportación ya confirmada por el contexto (por ejemplo, dentro de un modal). */
  ejecutar(config = {}) {
    return ejecutar(config);
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.Exportar = Exportar;
}
