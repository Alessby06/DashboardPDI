// ===========================================================================
//  CATÁLOGO Y SQL DE LA BITÁCORA DE AUDITORÍA
// ===========================================================================
//  Un evento se describe con un código estable (`cuenta.alta`), no con una
//  frase libre. El catálogo fija etiqueta, módulo y severidad; así el filtro
//  es exacto y la severidad no depende de buscar palabras en un texto.
//
//  Lo que el catálogo no conoce no se disfraza: queda `sin_clasificar`. Un
//  evento sin clasificar se ve en la UI como tal, y eso es información.
//
//  Los módulos conservan los nombres oficiales que ya están escritos en la
//  tabla. Cambiarlos a slugs obligaría a reescribir el histórico para ganar
//  nada: el filtro compara contra este enum.
// ===========================================================================
import { lit } from './_sqlLit.mjs';

export const SEVERIDADES = ['rutinario', 'relevante', 'sensible', 'sin_clasificar'];

export const MODULOS = [
  'Padrón de Usuarios',
  'Padrón de Colaboradores',
  'Padrón de Voluntarios',
  'Servicio Alimentario y Nutricional',
  'Servicio de Acompañamiento Educativo',
  'Servicio Social Pastoral (ASP)',
  'Sedes e Iglesias Aliadas',
  'Cuentas y Acceso',
  'General',
];

const MODULO_CUENTAS = 'Cuentas y Acceso';

/** Definición de cada evento: etiqueta visible, módulo y severidad. */
export const CATALOGO = {
  'cuenta.alta': { etiqueta: 'Alta de cuenta', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Cuenta creada'] },
  'cuenta.baja': { etiqueta: 'Baja de cuenta', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Cuenta eliminada', 'Cuentas eliminadas'] },
  'cuenta.usuario': { etiqueta: 'Cambio de usuario', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Usuario actualizado'] },
  'cuenta.rol': { etiqueta: 'Cambio de rol', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Cuenta: cambio de rol'] },
  'cuenta.sedes': { etiqueta: 'Cambio de sedes', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Cuentas: sedes actualizadas', 'Cuenta: sedes actualizadas'] },
  'cuenta.estado': { etiqueta: 'Activación o baja de cuenta', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Cuenta reactivada', 'Cuenta desactivada', 'Cuentas reactivadas', 'Cuentas desactivadas'] },
  'cuenta.datos': { etiqueta: 'Datos de cuenta actualizados', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Cuenta: datos actualizados'] },
  'cuenta.clave': { etiqueta: 'Contraseña reiniciada', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Cuenta: contraseña reiniciada', 'Clave restablecida'] },
  'cuenta.recuperacion_resuelta': { etiqueta: 'Recuperación resuelta', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Solicitud de recuperación resuelta'] },
  'cuenta.recuperacion_descartada': { etiqueta: 'Recuperación descartada', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Solicitud de recuperación descartada'] },
  'perfil.edicion': { etiqueta: 'Perfil actualizado', modulo: MODULO_CUENTAS, severidad: 'rutinario', alias: ['Perfil actualizado'] },
  'perfil.clave': { etiqueta: 'Contraseña actualizada', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['Contraseña actualizada'] },
  'perfil.foto': { etiqueta: 'Foto de perfil', modulo: MODULO_CUENTAS, severidad: 'rutinario', alias: ['Foto actualizada'] },
  'perfil.mfa_alta': { etiqueta: 'MFA activado', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['MFA activado'] },
  'perfil.mfa_baja': { etiqueta: 'MFA desactivado', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['MFA desactivado'] },
  'seguridad.mfa_error': { etiqueta: 'Fallo de verificación MFA', modulo: MODULO_CUENTAS, severidad: 'relevante', alias: ['MFA ilegible'] },

  'usuarios.inscripcion': { etiqueta: 'Inscripción de usuario', modulo: 'Padrón de Usuarios', severidad: 'rutinario', alias: ['Inscripción de Usuario'] },
  'usuarios.edicion': { etiqueta: 'Edición de expediente', modulo: 'Padrón de Usuarios', severidad: 'rutinario', alias: ['Edición de Expediente', 'Edicion de Expediente'] },
  'usuarios.baja': { etiqueta: 'Desactivación de usuario', modulo: 'Padrón de Usuarios', severidad: 'relevante', alias: ['Desactivación de Usuario'] },
  'usuarios.reactivacion': { etiqueta: 'Reactivación de usuario', modulo: 'Padrón de Usuarios', severidad: 'relevante', alias: ['Reactivación de Usuario'] },
  'usuarios.foto_baja': { etiqueta: 'Eliminación de fotografía', modulo: 'Padrón de Usuarios', severidad: 'relevante', alias: ['Eliminación de Fotografía', 'Eliminacion de Fotografia'] },

  'colaboradores.alta': { etiqueta: 'Alta de colaborador', modulo: 'Padrón de Colaboradores', severidad: 'rutinario', alias: ['Alta Colaborador'] },
  'colaboradores.edicion': { etiqueta: 'Edición de colaborador', modulo: 'Padrón de Colaboradores', severidad: 'rutinario', alias: ['Edición Colaborador', 'Edicion Colaborador'] },
  'colaboradores.baja': { etiqueta: 'Baja de colaborador', modulo: 'Padrón de Colaboradores', severidad: 'relevante', alias: ['Baja Colaborador'] },

  'voluntariado.alta': { etiqueta: 'Alta de voluntario', modulo: 'Padrón de Voluntarios', severidad: 'rutinario', alias: ['Alta de Voluntario'] },
  'voluntariado.edicion': { etiqueta: 'Actualización de voluntario', modulo: 'Padrón de Voluntarios', severidad: 'rutinario', alias: ['Actualización de Voluntario', 'Actualizacion de Voluntario'] },
  'voluntariado.canasta': { etiqueta: 'Entrega de canasta', modulo: 'Padrón de Voluntarios', severidad: 'rutinario', alias: ['Entrega de Canasta'] },
  'voluntariado.capacitacion': { etiqueta: 'Capacitación acreditada', modulo: 'Padrón de Voluntarios', severidad: 'rutinario', alias: ['Capacitación Voluntaria', 'Capacitacion Voluntaria'] },
  'voluntariado.baja': { etiqueta: 'Baja de voluntario', modulo: 'Padrón de Voluntarios', severidad: 'relevante', alias: ['Baja de Voluntario'] },

  'social.kanban_solicitud': { etiqueta: 'Solicitud de transición de caso', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'rutinario', alias: ['Solicitud de Transición Kanban'] },
  'social.kanban_directa': { etiqueta: 'Transición directa de caso', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'rutinario', alias: ['Transición Directa Kanban'] },
  'social.kanban_autorizacion': { etiqueta: 'Autorización de transición', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'relevante', alias: ['Autorización de Transición Kanban'] },
  'social.kanban_rechazo': { etiqueta: 'Rechazo de transición', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'relevante', alias: ['Rechazo de Transición Kanban'] },
  'social.evaluacion_creada': { etiqueta: 'Evaluación social creada', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'sensible', alias: ['Evaluación creada'] },
  'social.evaluacion_enviada': { etiqueta: 'Evaluación social enviada', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'sensible', alias: ['Evaluación enviada'] },
  'social.evaluacion_actualizada': { etiqueta: 'Evaluación social actualizada', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'sensible', alias: ['Evaluación actualizada'] },
  'social.evaluacion_aprobada': { etiqueta: 'Evaluación social aprobada', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'sensible', alias: ['Evaluación aprobada'] },
  'social.evaluacion_rechazada': { etiqueta: 'Evaluación social rechazada', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'sensible', alias: ['Evaluación rechazada'] },
  'social.informe': { etiqueta: 'Informe social guardado', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'sensible', alias: ['Informe social guardado'] },
  'social.informe_cierre': { etiqueta: 'Cierre de caso con informe', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'sensible', alias: ['Informe social y cierre'] },
  'social.derivacion': { etiqueta: 'Derivación creada', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'sensible', alias: ['Derivación creada'] },
  'social.atencion': { etiqueta: 'Atención registrada', modulo: 'Servicio Social Pastoral (ASP)', severidad: 'rutinario', alias: ['Atención registrada'] },

  'salud.tamizaje': { etiqueta: 'Tamizaje CRED registrado', modulo: 'Servicio Alimentario y Nutricional', severidad: 'sensible', alias: ['Tamizaje CRED Registrado'] },
  'salud.tamizaje_baja': { etiqueta: 'Tamizaje CRED desactivado', modulo: 'Servicio Alimentario y Nutricional', severidad: 'sensible', alias: ['Tamizaje CRED Desactivado'] },

  'sistema.otro': { etiqueta: 'Evento del sistema', modulo: 'General', severidad: 'sin_clasificar', alias: [] },
};

const POR_ALIAS = new Map();
for (const [codigo, definicion] of Object.entries(CATALOGO)) {
  POR_ALIAS.set(codigo, codigo);
  POR_ALIAS.set(definicion.etiqueta.toLowerCase(), codigo);
  for (const alias of definicion.alias) POR_ALIAS.set(alias.toLowerCase(), codigo);
}

/**
 * Resuelve un código o el texto legacy de un llamador.
 * Devuelve siempre la misma forma, con `conocido` para poder avisar.
 */
export function resolverEvento(codigo, opciones = {}) {
  const texto = String(codigo || '').trim();
  const clave = POR_ALIAS.get(texto.toLowerCase());
  const moduloPedido = MODULOS.includes(opciones.modulo) ? opciones.modulo : null;

  if (clave) {
    const definicion = CATALOGO[clave];
    const severidad = SEVERIDADES.includes(opciones.severidad) ? opciones.severidad : definicion.severidad;
    return {
      codigo: clave,
      etiqueta: definicion.etiqueta,
      modulo: definicion.modulo,
      severidad,
      conocido: true,
    };
  }

  return {
    codigo: 'sistema.otro',
    etiqueta: (texto || 'Evento del sistema').slice(0, 160),
    modulo: moduloPedido || 'General',
    severidad: 'sin_clasificar',
    conocido: false,
  };
}

const norm = (valor) => (valor === null || valor === undefined ? '' : String(valor)).slice(0, 500);

/**
 * Deja solo cambios reales. Un alta no es un diff de "(vacío) a (vacío)": si
 * ambos lados coinciden, la fila sobra. Devuelve `null` cuando no queda nada.
 */
export function normalizarCambios(diff) {
  if (!Array.isArray(diff) || !diff.length) return null;
  const cambios = [];
  for (const d of diff.slice(0, 50)) {
    if (!d || typeof d !== 'object') continue;
    const antes = norm(d.antes ?? d.valorAnterior);
    const despues = norm(d.despues ?? d.valorNuevo);
    if (antes === despues) continue;
    const campo = norm(d.campo).slice(0, 80);
    cambios.push({
      campo,
      etiqueta: norm(d.etiqueta || d.campo).slice(0, 120) || campo,
      antes,
      despues,
    });
  }
  return cambios.length ? cambios : null;
}

/** Normaliza las severidades que ya están escritas en la tabla. */
export function normalizarSeveridadHistorica(valor) {
  const texto = String(valor || '').trim().toLowerCase();
  if (SEVERIDADES.includes(texto)) return texto;
  if (/cr[ií]tic|legal|importante/.test(texto)) return 'relevante';
  if (/sensible|confidencial|observad|revisi/.test(texto)) return 'sensible';
  if (/rutinario|operativo/.test(texto)) return 'rutinario';
  return 'sin_clasificar';
}

/**
 * Sentencia de alta. No escribe IP: la dirección no forma parte del cambio.
 * `timestamp` lo pone el servidor de base, no el cliente.
 */
export function sqlInsertarEvento(evento) {
  const cambios = normalizarCambios(evento.cambios);
  const entidad = evento.entidad || {};
  const autor = evento.autor || {};
  const resumen = String(evento.resumen || '').slice(0, 300);
  const detalle = String(evento.detalle || '').slice(0, 1000);
  const idEntidad = String(entidad.id || '').slice(0, 120);
  const etiquetaEntidad = String(entidad.etiqueta || idEntidad || 'Sistema').slice(0, 120);

  return `CREATE bitacora_auditoria CONTENT {
    evento_id: ${lit(evento.eventoId)},
    accion_codigo: ${lit(evento.accionCodigo)},
    titulo: ${lit(String(evento.titulo || '').slice(0, 200))},
    subtitulo: ${lit(resumen)},
    modulo: ${lit(evento.modulo || 'General')},
    submodulo: ${lit(evento.submodulo)},
    severidad: ${lit(evento.severidad || 'sin_clasificar')},
    entidad_tipo: ${lit(entidad.tipo)},
    entidad_etiqueta: ${lit(etiquetaEntidad)},
    entidad_codigo: ${lit(idEntidad)},
    usuario_nombre: ${lit(String(autor.nombre || 'Sistema').slice(0, 120))},
    autor_usuario: ${lit(String(autor.usuario || '').slice(0, 64))},
    autor_usuario_id: ${lit(String(autor.id || ''))},
    rol: ${lit(String(autor.rol || 'Sistema').slice(0, 40))},
    accion: ${lit(String(evento.titulo || '').slice(0, 160))},
    entidad: ${lit(String(entidad.tipo || 'Sistema').slice(0, 80))},
    registro_id: ${lit(idEntidad)},
    detalle: ${lit(detalle || resumen)},
    sede_nombre: ${evento.sede ? lit(String(evento.sede).slice(0, 80)) : 'NONE'},
    timestamp: time::now(),
    diff: ${cambios ? JSON.stringify(cambios) : 'NONE'}
  };`;
}
