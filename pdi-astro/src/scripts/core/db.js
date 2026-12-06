// ===========================================================================
//  DB - Capa de datos con SurrealDB Cloud (fuente única de verdad)
// ===========================================================================
//  El proyecto depende por completo de la instancia de SurrealDB Cloud:
//
//    - SIN CONEXIÓN: no se muestra ningún dato inventado; no hay fixtures ni
//      espejo permanente. La copia de sesión en sessionStorage solo acelera el
//      primer pintado tras una recarga y se borra al cerrar la pestaña o la
//      sesión. db.js reintenta sola con backoff y rehidrata apenas vuelve. 
//    - CRUD: toda mutación va SIEMPRE a la nube. Los modelos actualizan la
//      memoria en forma optimista y esta capa confirma escribiendo en las
//      tablas reales: persona, inscripcion, tamizaje_hemoglobina,
//      usuario_vinculado, sede, caso_social, solicitud_caso, voluntario,
//      asistencia_diaria y bitacora_auditoria.
//    - SINCRONIZACIÓN: suscripciones LIVE SELECT a las nueve tablas; cualquier
//      cambio de otro usuario dispara una re-hidratación con debounce y
//      refresco de la vista activa. Si la conexión cae, hay reintentos con
//      backoff hasta recuperarse.
//
//  Ya no hay valores fabricados: los campos que la nube no tiene se presentan
//  vacíos o como "Sin registro". La apariencia de datos corruptos del pasado
//  viene de mezclar datos ficticios con reales; esa mezcla está eliminada.
// ===========================================================================
import { Surreal } from 'surrealdb';
import { filtrarPorSede, filtrarCasos, sedePermitida, SEDES_OBLIGATORIAS_ACTIVAS } from '../auth/alcance.js';
import { AnemiaCalculator } from '../utils/AnemiaCalculator.js';
import { ToastView } from '../views/ToastView.js';
import { guardarSnapshot, leerSnapshot, borrarCachesSesionPrefijo } from './snapshot.js';
import { mapearBitacora } from '../utils/auditoriaFormato.js';
import { crearColaAuditoria } from './auditoriaEnvio.js';
import { crearSelloAuditoria } from './selloAuditoria.js';
import { clasificarDuplicado, marcarCasosHuerfanos } from './integridad.js';
import { estrategiasDesdePrograma, SERVICIOS_VOLUNTARIADO, nombreServicioVisible } from '../../data/opcionesBeneficiario.js';
import {
  normalizarParentesco,
  seguroDbAUi,
  seguroUiADb,
  modalidadDbAUi,
  modalidadUiADb,
  exoneracionDesdePct,
  pctDesdeExoneracion,
  distritoDeSede,
  sedeConocida,
  etiquetaSede,
  tipoDocumentoCanonico,
  tipoLocalCanonico,
  tipoAlergiaCanonico,
  severidadAlergiaCanonico,
  descripcionAlergia,
  resumenAlergias,
  alergiaPrincipal,
} from './catalogos.js';
import { campoUsuario, campoViveCon } from './esquemaCampos.js';
import { consultaCrearSesion, mapearSesiones } from './consultasSesion.js';
import { conReintentos } from '../utils/reintento.js';
import { registrarFallo, limpiarFallo } from './registroFallos.js';
import { limpiarSesionLocal } from '../auth/usuarios.js';
import { diaEnZona, construirGuardadoJornada } from './jornadaAsistencia.js';
import { calcularEvaluacion, VERSION_INSTRUMENTO } from '../utils/EvaluacionSocioeconomica.js';
import { elegirEvaluacionFlujo, elegirEvaluacionVigente } from '../utils/evaluacionVigente.js';
import { mapearColaboradores } from '../models/ColaboradorModel.js';
import { mapearAccion, aplicarDatos as aplicarAccionesPrograma } from './accionesProgramaStore.js';

const URL = import.meta.env.PUBLIC_SURREAL_URL;
const NS = import.meta.env.PUBLIC_SURREAL_NS;
const DB = import.meta.env.PUBLIC_SURREAL_DB;

// La contraseña de la base NO está aquí. El servidor (api/pdi.mjs) la usa
// para emitir tokens de sesión de corta duración y el navegador se
// autentica con ese token. En el bundle publicado no queda ninguna
// credencial de la base: solo un token que caduca en 15 minutos.
const RUTA_TOKEN = '/api/pdi';

/**
 * Pide al servidor un token de sesión para la base de datos.
 * Si el servidor no lo entrega, la app se queda sin datos: por eso el error
 * se propaga con un mensaje claro en vez de tragarse.
 */
async function pedirToken() {
  const res = await fetch(RUTA_TOKEN, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });

  // El endpoint del token exige sesión. Un 401 aquí significa que la cookie
  // ya no vale: se limpian las marcas locales y se vuelve al acceso.
  if (res.status === 401) {
    limpiarSesionLocal();
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.location.replace('/login');
    }
    throw new Error('La sesión expiró. Vuelve a iniciar sesión.');
  }

  // Una caída o un fallo de configuración no debe confundirse con una sesión
  // expirada: se reintenta sin borrar nada.
  if (res.status === 503) {
    throw new Error('El servidor no pudo verificar la sesión. Reintentando…');
  }

  if (!res.ok) {
    throw new Error('El servidor no concedio acceso a la base de datos (' + res.status + ')');
  }
  const datos = await res.json();
  if (!datos || !datos.token) {
    throw new Error('El servidor no concedio acceso a la base de datos');
  }
  return datos.token;
}

// Puente de migración: mientras producción conserve el esquema anterior y
// staging use el nuevo, la misma aplicación puede apuntar a uno u otro.
// PUBLIC_ESQUEMA_USUARIO=0 usa persona_id / persona_vinculada / menor_id;
// PUBLIC_ESQUEMA_USUARIO=1 usa usuario_id / usuario_vinculado / firmante_id.
// Cuando producción termine la migración, la bandera se retira.
const ESQUEMA_USUARIO = import.meta.env.PUBLIC_ESQUEMA_USUARIO === '1';
const F_USUARIO = campoUsuario(ESQUEMA_USUARIO);
const T_VINCULO = ESQUEMA_USUARIO ? 'usuario_vinculado' : 'persona_vinculada';
const F_MENOR = ESQUEMA_USUARIO ? 'usuario_id' : 'menor_id';
const F_FIRMANTE = ESQUEMA_USUARIO ? 'firmante_id' : 'apoderado_firmante';
// El booleano del vínculo también cambió de nombre en el esquema nuevo.
// Escribir `vive_con_usuario` contra `persona_vinculada` (SCHEMAFULL) rompe
// el alta y la edición del expediente; por eso se resuelve con la bandera.
const F_VIVE_CON = campoViveCon(ESQUEMA_USUARIO);

// `caso_social` se migró antes que el resto de tablas: en la nube solo existe
// `usuario_id`. Si se usara la bandera global con producción en 0, la consulta
// pediría `persona_id.nombres` (campo inexistente) y los casos aparecerían sin
// nombre. Se mantiene separado hasta que la migración termine en todas las
// tablas y la bandera desaparezca.
const F_CASO = 'usuario_id';

// ---------------------------------------------------------------------------
//  Estado de conexión y eventos
// ---------------------------------------------------------------------------
//  'conectando' | 'cargando' | 'ok' | 'sin_conexion' (solo internos; la
//  conexión es silenciosa: ninguna pantalla de espera ni de bloqueo).
let _estado = 'conectando';
const _oyentes = new Set();
let _db = null;
let _conectando = null;
let _iniciada = false;
let _hidratado = false;
let _jsonDeReintento = 5000;
const MAXIMO_REINTENTO_MS = 30000;
let _temporizadorReintento = null;
let _liveHandle = [];
let _liveGeneracion = 0;
let _tempDebounceLive = null;
let _ultimoError = null;
let _ultimaHidratacion = 0;
let _snapshotAplicado = false;
let _snapshotIntentado = false;
let _snapshotTimer = null;

export function estadoActual() {
  return _estado;
}

/** Último fallo de hidratación, para que la UI no lo confunda con una caída. */
export function ultimoError() {
  return _ultimoError;
}

/** Instante de la última hidratación completa, para el sello de frescura. */
export function ultimaHidratacion() {
  return _ultimaHidratacion;
}

/** Suscribe a cambios de estado de la capa. Devuelve función de des-suscripción. */
export function suscribirEstado(cb) {
  _oyentes.add(cb);
  cb(_estado);
  return () => _oyentes.delete(cb);
}

function notificarEstado() {
  _oyentes.forEach(cb => { try { cb(_estado); } catch (e) { /* oyente muerto no tumba la capa */ } });
}

function cambiarEstado(nuevo) {
  if (_estado === nuevo) return;
  _estado = nuevo;
  notificarEstado();
}

// ---------------------------------------------------------------------------
//  Conexión
// ---------------------------------------------------------------------------
async function conectar() {
  if (_db) return _db;
  if (_conectando) return _conectando;
  _conectando = (async () => {
    const db = new Surreal();
    try {
      // Autenticación por token de sesión: el SDK llama a este callback al
      // conectar y cada vez que la sesión caduca, así que la renovación es
      // automática y nadie tiene que pedirla. connect + use en una ida y
      // vuelta (medido contra São Paulo: ahorra ~2 RTT ≈ 240 ms).
      await db.connect(URL, {
        namespace: NS,
        database: DB,
        authentication: async () => await pedirToken(),
        // El probe de versión del SDK cuesta un RPC por conexión y la versión
        // ya es estable en producción (SurrealDB 3.3.2): se desactiva.
        versionCheck: false,
        // El SDK 2.x reintenta el WebSocket por su cuenta (5 veces con backoff
        // propio) y, al rendirse, deja SEIS errores "WebSocket connection
        // failed" en la consola. El reintento de la app es uno solo y con su
        // propio backoff, así que el del SDK se apaga: si la URL está mal,
        // un intento basta para saberlo.
        reconnect: { enabled: false },
      });
      _db = db;
      limpiarFallo('token');
      vigilarCaida(db);
      return db;
    } catch (errAuth) {
      // El fallo mas probable es que el servidor no entregue el token. Se
      // deja escrito con su mensaje: es la causa real, no un sintoma.
      registrarFallo('token', 'No se pudo autenticar contra la base de datos.', errAuth?.message || errAuth);
      try { await db.disconnect(); } catch (e) { /* ya estaba cerrada */ }
      throw errAuth;
    }
  })().catch(err => {
    _conectando = null;
    _db = null;
    throw err;
  });
  return _conectando;
}

/** Avisa cuando el socket se cae: el backoff de la app se encarga de rearmar. */
function vigilarCaida(db) {
  try {
    db.subscribe('disconnected', () => colapsarConexion('socket caído'));
  } catch (e) { /* el SDK no expone el evento: el backoff sigue cubriendo */ }
}

/** Desconecta a propósito y avisa el estado: el backoff se encarga de rearmar. */
function colapsarConexion(origen) {
  _db = null;
  _conectando = null;
  cambiarEstado('sin_conexion');
  registrarFallo('conexion', 'Conexión caída; reintentos automáticos activos.', origen);
  agendarReintento();
}

/**
 * Ejecuta SurrealQL. Es la única puerta de entrada a la nube: si la consulta
 * falla por transporte, colapsa la sesión para que el backoff reconecte.
 */
async function ejecutar(ql, params) {
  const escritura = esSentenciaDeEscritura(ql);
  if (escritura) {
    _escriturasEnVuelo += 1;
    _versionEscrituras += 1;
  }
  try {
    const db = await conectar();
    return await db.query(ql, params);
  } catch (err) {
    if (esErrorTransporte(err)) {
      colapsarConexion(err?.message || 'transporte');
    }
    throw err;
  } finally {
    if (escritura) {
      _escriturasEnVuelo -= 1;
      if (_escriturasEnVuelo === 0 && _hidratacionDiferida) {
        _hidratacionDiferida = false;
        hidratar(true);
      }
    }
  }
}

function esErrorTransporte(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('websocket') || msg.includes('connection') ||
    msg.includes('network') || msg.includes('fetch') ||
    msg.includes('econn') || msg.includes('timeout') ||
    (err?.name === 'VersionMismatch')
  );
}

/** Extrae el resultado de la primera sentencia respetando el formato del SDK. */
function comoLista(res) {
  if (Array.isArray(res)) {
    const primero = res[0];
    if (Array.isArray(primero)) return primero;
    if (primero && Array.isArray(primero.result)) return primero.result;
    if (primero && Array.isArray(primero.value)) return primero.value;
    return [];
  }
  return [];
}

/**
 * Ejecuta varias sentencias en UNA sola ida y vuelta. Devuelve un array con el
 * resultado de cada sentencia, en el orden en que se escribieron. Es la base
 * de la hidratación: 7 consultas cuestan lo mismo que 1.
 */
async function ejecutarLote(ql) {
  try {
    const db = await conectar();
    const res = await db.query(ql);
    return (Array.isArray(res) ? res : []).map(bloque => {
      if (Array.isArray(bloque)) return bloque;
      if (bloque && Array.isArray(bloque.result)) return bloque.result;
      if (bloque && Array.isArray(bloque.value)) return bloque.value;
      return [];
    });
  } catch (err) {
    if (esErrorTransporte(err)) {
      colapsarConexion(err?.message || 'transporte');
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
//  Encendido, hidratación y vigilancia
// ---------------------------------------------------------------------------
const TABLAS_LIVE = [
  'persona', 'inscripcion', 'tamizaje_hemoglobina', T_VINCULO,
  'sede', 'caso_social', 'solicitud_caso', 'voluntario',
  'asistencia_diaria',
  // Ya se hidratan en SQL_LOTE o aparte; sin LIVE un cambio desde otra cuenta
  // no disparaba re-hidratación. La vigilancia tolera la falla si falta la tabla.
  'accion_programa', 'evaluacion_socioeconomica', 'colaborador',
  // Las sesiones no viven en el snapshot, pero disparan recarga y el evento
  // permite que SesionModel se re-cargue (ver pages/voluntariados.js).
  'sesion', 'sesion_asistencia'
];

/**
 * Aplica la última copia de sesión si es válida para este usuario y alcance.
 * Devuelve true cuando la UI puede pintar de inmediato; la hidratación real
 * corre después y confirma o corrige. No bloquea ni inventa datos.
 */
export function aplicarSnapshotInicial() {
  if (_snapshotAplicado || _hidratado) return true;
  // Solo se intenta una vez por documento: en una navegación interna los
  // modelos ya están hidratados y no deben volver a la copia anterior.
  if (!window.PDI?.BeneficiarioModel) return false;
  if (_snapshotIntentado) return false;
  _snapshotIntentado = true;
  const snap = leerSnapshot();
  if (!snap) return false;
  try {
    aplicarDatasets(
      snap.datos.beneficiarios,
      snap.datos.sedes,
      snap.datos.casos,
      snap.datos.voluntarios,
      snap.datos.asistencia,
      snap.datos.retirados,
      (snap.datos.colaboradores && snap.datos.colaboradores.length > 0) ? snap.datos.colaboradores : undefined,
    );
    _snapshotAplicado = true;
    _ultimaHidratacion = snap.ts;
    window.PDI.__pdiSnapshotListo = true;
    cambiarEstado('ok');
    return true;
  } catch (err) {
    console.warn('[PDI] Copia de sesión descartada:', err?.message || err);
    return false;
  }
}

/** Punto de arranque de la capa: lo invoca Bootstrap en todas las páginas. */
export async function iniciarCapaDatos() {
  if (_iniciada) return;
  _iniciada = true;
  // Si Bootstrap no la aplicó antes, se intenta aquí: la copia debe estar en
  // los modelos antes de que el esqueleto se retire.
  aplicarSnapshotInicial();
  intentarLevantar();
  // El reintento lo encaja el backoff de esta misma capa (5 s -> 30 s). Antes
  // había además un intervalo de vigilancia de 8 s: dos temporizadores
  // compitiendo, que multiplicaban los intentos y los errores en consola.
}

async function intentarLevantar() {
  try {
    // Con una copia en pantalla no se baja a "conectando": las cifras se
    // quedarían en "No disponible" mientras la nube confirma.
    if (!_snapshotAplicado) cambiarEstado(_hidratado ? 'sin_conexion' : 'conectando');
    await conectar();
    // El registro LIVE y la primera hidratación viajan en paralelo: el render
    // inicial no debe esperar a las suscripciones (medido: ~0.3–1 s menos).
    await Promise.allSettled([suscribirLive(), hidratar()]);
  } catch (err) {
    registrarFallo('conexion', 'No se conectó a SurrealDB.', err?.message || err);
    cambiarEstado('sin_conexion');
    avisarSinConexion(err);
    agendarReintento();
  }
}

/**
 * Sin nube no hay datos: la aplicación queda vacía y no se puede escribir.
 * El aviso sale una vez por conexión fallida, no en cada reintento.
 */
let _avisoConexionMostrado = false;
function avisarSinConexion(err) {
  if (_avisoConexionMostrado) return;
  _avisoConexionMostrado = true;
  const bruto = String(err?.message || err || '');
  const esErrorInterno = err instanceof TypeError || /reading\s+'?href'?|cannot\s+read\s+properties/i.test(bruto);
  const detalle = esErrorInterno
    ? 'Los datos no se pueden leer ni guardar. Revisa la conexión.'
    : bruto.slice(0, 120);
  try {
    ToastView.show(
      'Sin conexión con la base de datos',
      detalle || 'Los datos no se pueden leer ni guardar. Revisa la conexión.',
      'danger',
    );
  } catch (e) { /* ToastView puede no estar listo */ }
}

async function reintentar() {
  if (_estado === 'ok') return;
  clearTimeout(_temporizadorReintento);
  try {
    await conectar();
    await Promise.allSettled([suscribirLive(), hidratar()]);
  } catch (err) {
    cambiarEstado('sin_conexion');
    agendarReintento();
  }
}

function agendarReintento() {
  clearTimeout(_temporizadorReintento);
  _temporizadorReintento = setTimeout(reintentar, _jsonDeReintento);
  _jsonDeReintento = Math.min(_jsonDeReintento * 2, MAXIMO_REINTENTO_MS);
}

/** Reintento inmediato de conexión (queda expuesto en window.PDI.DB). */
export async function reintentarAhora() {
  clearTimeout(_temporizadorReintento);
  _jsonDeReintento = 5000;
  await reintentar();
}

/**
 * Suscripciones LIVE manuales, los 9 registros en UNA ida y vuelta. La ruta
 * "managed" de SDK 2.0.10 compila la tabla como valor ligado (FROM $what) y
 * SurrealDB 3.3.2 la rechaza con "Cannot execute LIVE statement using value:
 * ..." — así que emitimos los LIVE SELECT con el nombre de la tabla en línea,
 * en un solo viaje (cada sentencia devuelve su UUID en orden; medido: ahorra
 * ~9 RTT ≈ 1.1 s), y colgamos cada suscripción con db.liveOf(id), que es
 * local (sin red: ~3 ms las diez). Los unmanaged no se re-registran solos,
 * pero este suscribirLive() se ejecuta en cada reconexión, que es
 * exactamente cuando los id viejos quedan muertos.
 */
async function suscribirLive() {
  if (!_db) return;
  const generacionActual = ++_liveGeneracion;
  try {
    while (_liveHandle.length) {
      const h = _liveHandle.pop();
      try { await h.kill(); } catch (e) { /* lo viejo ya murió */ }
    }
    // 9 LIVE SELECT en un lote: 1 RTT en lugar de 9.
    const ql = TABLAS_LIVE.map(tabla => `LIVE SELECT * FROM ${tabla};`).join('\n');
    const res = await _db.query(ql);
    const ids = (Array.isArray(res) ? res : []).map(b =>
      Array.isArray(b) ? b[0] : (b?.result ?? b?.value ?? b)
    );
    // liveOf es local: las suscripciones cuelgan en paralelo sin red. No se
    // filtra `ids` antes de mapear: el índice conserva la tabla emisora.
    const subs = await Promise.all(ids.map(async (id, i) => {
      if (!id) return null;
      const tabla = TABLAS_LIVE[i];
      const sub = await _db.liveOf(id);
      sub.subscribe(() => {
        if (generacionActual !== _liveGeneracion) return;
        if (_estado !== 'ok') return;
        if (tabla) _pendientesTablas.add(tabla);
        clearTimeout(_tempDebounceLive);
        _tempDebounceLive = setTimeout(() => {
          const tablas = [..._pendientesTablas];
          _pendientesTablas.clear();
          borrarCachesSesionPrefijo('expediente:');
          if (_estado === 'ok') hidratar(true, 'live', tablas);
        }, 400);
      });
      return sub;
    }));
    _liveHandle.push(...subs.filter(Boolean));
  } catch (e) {
    registrarFallo('live', 'Live sync no disponible.', e?.message || e);
  }
}

/**
 * Evento único de datos. `detail` describe qué cambió: `origen` ('live',
 * 'hidratar' o 'manual'), `tablas` (lista o null si se recargó todo), `ts` y
 * `version`. Los eventos ajenos sin `detail` siguen funcionando.
 */
function dispararActualizacion(origen = 'hidratar', tablas = null) {
  if (typeof document === 'undefined') return;
  document.dispatchEvent(new CustomEvent('pdi:datos-actualizados', {
    detail: { origen, tablas, ts: Date.now(), version: _versionEscrituras },
  }));
}

/** Suscripción por tabla. Sin info de tabla, se avisa por si acaso. */
export function suscribirDatos(tablas, cb) {
  if (typeof document === 'undefined' || typeof cb !== 'function') return () => {};
  const interesa = Array.isArray(tablas) ? new Set(tablas) : null;
  const handler = (e) => {
    const emitidas = e?.detail?.tablas;
    if (!interesa || !Array.isArray(emitidas)) { cb(e); return; }
    if (emitidas.some((t) => interesa.has(t))) cb(e);
  };
  document.addEventListener('pdi:datos-actualizados', handler);
  return () => document.removeEventListener('pdi:datos-actualizados', handler);
}

/** Re-hidratación por evento LIVE: una sola pasada, artistas equivalents. */
let _hidratando = null;
// La tabla colaborador puede no existir en la nube: el aviso sale una vez por
// sesión en lugar de en cada hidratación.
let _avisoColaboradores = false;

// Escrituras en vuelo. Las mutaciones son optimistas: el modelo cambia al
// instante y la nube confirma despues. Si una suscripcion LIVE dispara una
// hidratacion mientras la escritura aun no ha llegado, el snapshot traeria la
// etapa anterior y la pintaria encima (el caso "vuelve solo" a su fase). Por
// eso la aplicacion de datasets se difiere mientras haya escrituras
// pendientes y se relanza en cuanto terminan.
let _escriturasEnVuelo = 0;
// Tablas que dispararon LIVE y aún no se han notificado tras la re-hidratación.
const _pendientesTablas = new Set();
// Version monotona de escrituras. Una hidratacion anota la version al salir a
// la red; si al volver la version cambio, su snapshot es anterior a una
// escritura y se descarta (aunque la escritura ya haya terminado).
let _versionEscrituras = 0;
let _hidratacionDiferida = false;

const RE_ESCRITURA = /^\s*(INSERT|UPDATE|UPSERT|CREATE|DELETE|RELATE|REMOVE)\b/i;
// Las escrituras compuestas empiezan con LET/IF y llevan UPDATE dentro
// (resolucion de solicitudes): mirar solo el inicio las dejaba fuera del
// guard, y una hidratacion posterior podia pintar la etapa anterior.
const RE_ESCRITURA_INTERNA = /\b(INSERT|UPDATE|UPSERT|CREATE|DELETE|RELATE|REMOVE)\b/i;

function esSentenciaDeEscritura(ql) {
  const texto = String(ql || '');
  return RE_ESCRITURA.test(texto) || RE_ESCRITURA_INTERNA.test(texto);
}

function programarHidratacion() {
  _hidratacionDiferida = true;
  if (_escriturasEnVuelo > 0) return; // la relanza el finally de ejecutar
  setTimeout(() => {
    if (_escriturasEnVuelo || !_hidratacionDiferida) return;
    _hidratacionDiferida = false;
    hidratar(true);
  }, 0);
}
/**
 * Campos derivados que comparten el padrón, la ficha puntual y la Function de
 * producción. La asistencia, la canasta, la evaluación y el consentimiento se
 * leen de sus tablas; si no hay registros, el modelo devuelve null y la vista
 * dice "No registrado" en vez de inventar un valor.
 */
const SQL_DATOS_EXPEDIENTE = `
  (SELECT estado, dia FROM asistencia_diaria
   WHERE inscripcion_id.${F_USUARIO} = $parent.id AND anulado != true) AS asistencia_vigente,
  (SELECT estado, fecha FROM asistencia_diaria_archivo
   WHERE inscripcion_id.${F_USUARIO} = $parent.id) AS asistencia_archivo,
  (SELECT id, inscripcion_id, fecha, tipo_canasta, motivo, entregado_por_nombre,
     activo, anulado_por_nombre, anulado_el, motivo_anulacion
   FROM canasta_alimentaria
   WHERE inscripcion_id.${F_USUARIO} = $parent.id ORDER BY fecha DESC, creado_el DESC) AS canastas,
  (SELECT id, inscripcion_id, tema_tratado, fecha, dirigida_a, observacion,
     activo, anulado_por_nombre, anulado_el, motivo_anulacion
   FROM atencion_usuario
   WHERE inscripcion_id.${F_USUARIO} = $parent.id AND tipo = 'ORIENTACION'
   ORDER BY fecha DESC, creado_el DESC) AS orientaciones,
  (SELECT id, inscripcion_id, fecha, tipo, detalle, entregado_por_nombre,
     activo, anulado_por_nombre, anulado_el, motivo_anulacion
   FROM entrega_material
   WHERE inscripcion_id.${F_USUARIO} = $parent.id
   ORDER BY fecha DESC, creado_el DESC) AS entregas_material,
  (SELECT nombre_completo AS nombre, dni, parentesco, telefono, direccion, orden, foto_url
   FROM autorizado_salida
   WHERE autorizacion_id.inscripcion_id.${F_USUARIO} = $parent.id
   ORDER BY orden) AS retiros,
  (SELECT puntaje_total, estado, fecha_evaluacion FROM evaluacion_socioeconomica
   WHERE persona_id = $parent.id AND activo = true
   ORDER BY fecha_evaluacion DESC) AS evaluaciones,
  (SELECT eval_social, uso_fotografia, recaudacion_fondos, flujo_transfronterizo
   FROM consentimiento WHERE ${F_USUARIO} = $parent.id
   ORDER BY fecha_firma DESC LIMIT 1)[0] AS consent
`;

/** Consulta del padrón completa (también usada en el lote de hidratación). */
const SQL_PADRON = `SELECT *,
  centro_salud.nombre AS centro_salud_nombre,
  institucion_origen.nombre AS institucion_origen_nombre,
  (SELECT * FROM alergia WHERE persona_id = $parent.id) AS alergias,
  (SELECT * FROM inscripcion WHERE ${F_USUARIO} = $parent.id AND activo = true ORDER BY creado_el DESC LIMIT 1)[0] AS ins,
  (SELECT * FROM tamizaje_hemoglobina WHERE ${F_USUARIO} = $parent.id AND activo = true ORDER BY fecha_tamizaje DESC) AS tams,
  (SELECT cuidador_id.nombres AS c_nom, cuidador_id.apellidos AS c_ape, cuidador_id.numero_documento AS c_dni, cuidador_id.sexo AS c_sexo, parentesco FROM ${T_VINCULO} WHERE ${F_MENOR} = $parent.id LIMIT 1)[0] AS apo,
  (SELECT VALUE pct_exoneracion FROM aporte WHERE inscripcion_id.${F_USUARIO} = $parent.id ORDER BY periodo DESC, mes DESC LIMIT 1)[0] AS pct,
  ${SQL_DATOS_EXPEDIENTE}
FROM persona
WHERE activo = true
  AND id IN (SELECT VALUE ${F_USUARIO} FROM inscripcion WHERE activo = true);`;

/**
 * Archivo de desactivados. Es una consulta aparte y no un cambio de SQL_PADRON:
 * los inactivos no pueden entrar en el modelo que alimenta los KPIs, el
 * dashboard ni los servicios activos. Se busca la inscripción apagada, que es
 * la que deja la baja.
 */
const SQL_RETIRADOS = `SELECT *,
  centro_salud.nombre AS centro_salud_nombre,
  institucion_origen.nombre AS institucion_origen_nombre,
  (SELECT * FROM alergia WHERE persona_id = $parent.id) AS alergias,
  (SELECT * FROM inscripcion WHERE ${F_USUARIO} = $parent.id ORDER BY creado_el DESC LIMIT 1)[0] AS ins,
  (SELECT * FROM tamizaje_hemoglobina WHERE ${F_USUARIO} = $parent.id AND activo = true ORDER BY fecha_tamizaje DESC) AS tams,
  (SELECT cuidador_id.nombres AS c_nom, cuidador_id.apellidos AS c_ape, cuidador_id.numero_documento AS c_dni, cuidador_id.sexo AS c_sexo, parentesco FROM ${T_VINCULO} WHERE ${F_MENOR} = $parent.id LIMIT 1)[0] AS apo,
  (SELECT VALUE pct_exoneracion FROM aporte WHERE inscripcion_id.${F_USUARIO} = $parent.id ORDER BY periodo DESC, mes DESC LIMIT 1)[0] AS pct,
  ${SQL_DATOS_EXPEDIENTE}
FROM persona
WHERE activo = false
  AND string::lowercase(codigo) CONTAINS '-is';`;

/**
 * Lote de consultas del padrón completo. Van pegadas para que la hidratación
 * sea UNA sola ida y vuelta (ejecutarLote devuelve una lista por sentencia,
 * en este orden).
 */
const SQL_LOTE_HIDRATACION = [
  // 0 · sedes activas
  'SELECT * FROM sede WHERE activo = true ORDER BY creado_el;',
  // 1 · padrón con inscripción, tamizaje, apoderado y aporte por usuario
  SQL_PADRON,
  // 2 · casos sociales activos
  `SELECT *,
    ${F_CASO}.nombres AS p_nom,
    ${F_CASO}.apellidos AS p_ape,
    ${F_CASO}.codigo AS p_cod,
    ${F_CASO}.numero_documento AS p_dni,
    sede_id.nombre AS s_nom
  FROM caso_social WHERE activo = true ORDER BY creado_el DESC;`,
  // 3 · solicitudes de cambio de etapa
  'SELECT * FROM solicitud_caso WHERE activo = true ORDER BY fecha_solicitud DESC;',
  // 4 · voluntariados activos
  'SELECT * FROM voluntario WHERE activo = true ORDER BY fecha_ingreso DESC;',
  // 5 · asistencia de hoy para el panel general. Se calcula el día en hora de
  //     Perú con el desfase fijo (UTC-5, sin horario de verano). No alimenta
  //     la jornada de educativo: esa se consulta por día y sede.
  `SELECT inscripcion_id AS iid, estado FROM asistencia_diaria
   WHERE dia = time::format(time::now() - 5h, '%Y-%m-%d');`,
  // 6 · todas las sedes, incluidas las inactivas: el archivo de retirados
  //     necesita saber si la sede de la que se fue sigue operativa.
  'SELECT * FROM sede ORDER BY creado_el;',
  // 7 · archivo de retirados
  SQL_RETIRADOS,
  // 8 · evaluaciones activas: sin esto, cada hidratación reemplaza los casos
  //     por copias sin evaluación y el puntaje aparece y desaparece. Se traen
  //     todas las versiones para que el riel muestre borrador, enviada o
  //     rechazada; el puntaje oficial sigue saliendo de la aprobada. Sin
  //     `datos`: el formulario completo no hace falta para el tablero.
  `SELECT id, persona_id, caso_id, estado, activo, fecha_evaluacion,
     puntaje_total, clasificacion, exoneracion_sugerida, evaluador_nombre, periodo
   FROM evaluacion_socioeconomica
   WHERE activo = true
   ORDER BY fecha_evaluacion DESC;`,
  // 9 · acciones de programa (Casita del Saber y Desayuno Infantil). Antes
  //     vivían solo en localStorage; ahora una tabla única las respalda.
  `SELECT * FROM accion_programa WHERE activo = true
   ORDER BY fecha DESC, creado_el DESC;`,
].join('\n');

export async function hidratar(promedioSilencioso = false, origen = 'hidratar', tablas = null) {
  // Con una escritura en vuelo, el snapshot que traeria esta hidratacion es
  // anterior al cambio: se pospone hasta que la nube confirme.
  if (_escriturasEnVuelo > 0) {
    programarHidratacion();
    return;
  }
  if (_hidratando) return _hidratando;
  const versionAlSalir = _versionEscrituras;
  const primeraCarga = !_hidratado;
  _hidratando = (async () => {
    // Si hay copia de sesión, no se pasa a "cargando": las cifras ya están
    // pintadas y se quedarían en "No disponible" durante la revalidación.
    if (!_snapshotAplicado) cambiarEstado('cargando');
    try {
      // Dos consultas en el mismo instante: el WebSocket multiplexa, así que la
      // hidratación espera un viaje y no dos. Medido en Lima contra Azure Brazil
      // South: ~400 ms con dos viajes en serie, ~200 ms con uno. La consulta de
      // colaboradores conserva su tolerancia a fallos por separado.
      const [lote, resColab] = await Promise.all([
        ejecutarLote(SQL_LOTE_HIDRATACION),
        ejecutar('SELECT * FROM colaborador WHERE activo = true ORDER BY creado_el DESC;')
          .catch((err) => {
            // Una vez por sesión: la tabla falta y no cambia entre hidrataciones.
            if (!_avisoColaboradores) {
              _avisoColaboradores = true;
              console.warn('[PDI] La tabla colaborador no está en la nube; se usa la copia local.', err?.message || err);
            }
            return null;
          }),
      ]);
      const [sedesRaw, personasRaw, casosRaw, solicitudesRaw, voluntariosRaw, asistenciaRaw, sedesTodasRaw, retiradosRaw, evaluacionesRaw, accionesRaw] = lote;

      const sedes = mapearSedes(sedesRaw);
      // El alcance por sede recorta después de mapear: los nombres de sede se
      // resuelven con el directorio completo y solo se ocultan los registros
      // de sedes ajenas. El equipo ASP conserva las derivaciones de todas.
      const beneficiariosTodos = mapearBeneficiarios(personasRaw, sedes);
      const beneficiarios = filtrarPorSede(beneficiariosTodos);
      const retirados = filtrarPorSede(mapearRetirados(retiradosRaw, mapearSedes(sedesTodasRaw)));
      // La marca se calcula contra el padrón completo: un caso de otra sede
      // sigue teniendo expediente aunque el alcance de la cuenta lo recorte.
      const casos = marcarCasosHuerfanos(
        filtrarCasos(mapearCasos(casosRaw, solicitudesRaw, evaluacionesRaw)),
        beneficiariosTodos,
      );
      const voluntarios = mapearVoluntarios(voluntariosRaw);

      // 8 · colaboradores: llega en paralelo con el lote. Mientras la tabla no
      // exista en la nube se trabaja con la copia local del modelo (semilla de
      // 19 registros); por eso se marca de dónde vino y no se cuenta como dato
      // sincronizado. Cuando la tabla exista, la nube manda y la semilla deja
      // de usarse sin tocar este código.
      let colaboradores = [];
      let colaboradoresDeNube = false;
      try {
        const mapeados = mapearColaboradores(comoLista(resColab));
        if (mapeados && mapeados.length > 0) {
          colaboradores = mapeados;
          colaboradoresDeNube = true;
        } else {
          colaboradores = (typeof window !== 'undefined' && window.PDI?.ColaboradorModel?.getAll?.()) || [];
        }
      } catch (errColab) {
        // Tolerancia a fallos: fallback a datos en memoria o local storage
        colaboradores = (typeof window !== 'undefined' && window.PDI?.ColaboradorModel?.getAll?.()) || [];
      }

      // Solo para el KPI del panel general. La jornada de educativo tiene su
      // propia consulta por día y sede y no se sobrescribe con esta.
      const asistencia = mapearAsistencia(asistenciaRaw, beneficiarios);

      // Acciones de programa: una sola cocina para las siete hojas de
      // /educativo y /salud. El KPI de biblioteca del panel también las lee.
      const accionesPrograma = aplicarAccionesPrograma(accionesRaw);

      // Segunda comprobacion: la escritura pudo empezar (o terminar) durante
      // el viaje. En cualquier caso este snapshot es anterior a ella.
      if (_escriturasEnVuelo > 0 || _versionEscrituras !== versionAlSalir) {
        programarHidratacion();
        return;
      }

      aplicarDatasets(beneficiarios, sedes, casos, voluntarios, asistencia, retirados, colaboradores);
      _hidratado = true;
      _ultimaHidratacion = Date.now();
      _snapshotAplicado = false;
      // La copia de sesión se actualiza con lo que acaba de confirmar la nube.
      // La primera carga se guarda en el acto; las siguientes esperan un poco
      // para no escribir en cada evento LIVE.
      const datosSnapshot = { beneficiarios, sedes, casos, voluntarios, asistencia, retirados, colaboradores };
      if (primeraCarga) guardarSnapshot(datosSnapshot);
      else programarSnapshot(datosSnapshot);
      _jsonDeReintento = 5000;
      // La nube volvió: el próximo corte puede avisar de nuevo.
      _avisoConexionMostrado = false;
      _ultimoError = null;
      limpiarFallo('conexion');
      limpiarFallo('hidratacion');
      cambiarEstado('ok');
      dispararActualizacion(origen, tablas);
      refrescarVistaActual();
      if (!promedioSilencioso) {
        console.log('[PDI] Sincronización completa con SurrealDB Cloud.',
          beneficiarios.length, 'usuarios ·', sedes.length, 'sedes ·',
          casos.length, 'casos ·', voluntarios.length, 'voluntarios ·',
          colaboradores.length, colaboradoresDeNube ? 'colaboradores ·' : 'colaboradores locales ·',
          accionesPrograma, 'acciones de programa.');
      }
    } catch (err) {
      _ultimoError = {
        message: err?.message || String(err),
        name: err?.name || 'Error',
        at: Date.now(),
      };
      registrarFallo('hidratacion', 'Hidratación fallida.', err?.message || err);
      cambiarEstado('sin_conexion');
      agendarReintento();
    } finally {
      _hidratando = null;
    }
  })();
  return _hidratando;
}

/** Alias de compatibilidad con Bootstrap. */
export async function hidratarDesdeSurreal() {
  if (_estado !== 'ok') return;
  await hidratar();
}

/** Guarda la copia con retardo: los eventos LIVE no deben escribir en cada uno. */
function programarSnapshot(datos) {
  clearTimeout(_snapshotTimer);
  _snapshotTimer = setTimeout(() => guardarSnapshot(datos), 1500);
}

function aplicarDatasets(beneficiarios, sedes, casos, voluntarios, asistencia, retirados, colaboradores) {
  const pdi = (typeof window !== 'undefined' && window.PDI) || {};
  pdi.BeneficiarioModel?.aplicarDatos?.(beneficiarios);
  pdi.BeneficiarioModel?.aplicarRetirados?.(retirados || []);
  pdi.SedeModel?.aplicarDatos?.(sedes);
  pdi.CasoSocialModel?.aplicarDatos?.(casos);
  pdi.VoluntarioModel?.aplicarDatos?.(voluntarios);
  if (Array.isArray(colaboradores) && colaboradores.length > 0) {
    pdi.ColaboradorModel?.aplicarDatos?.(colaboradores);
  } else if (!pdi.ColaboradorModel?.getAll?.()?.length) {
    pdi.ColaboradorModel?.init?.();
  }
  // Solo alimenta el KPI del panel general. CasitasController guarda este
  // mapa aparte de la jornada: no puede pisar el borrador de educativo.
  pdi.CasitasController?.aplicarDatosAsistencia?.(asistencia);
  // El panel general no carga el controlador educativo; este mapa compartido
  // le permite calcular el KPI sin arrastrar toda la vista.
  pdi.asistenciaHoy = asistencia || {};
  // AjustesView y las páginas leen Restaurar desde aqui.
  pdi.recopilacionNube = { beneficiarios, sedes, casos, voluntarios, asistencia, colaboradores };
}

function refrescarVistaActual() {
  if (_estado !== 'ok') return;
  const fn = (typeof window !== 'undefined' && window.PDI?.refrescarVistaActual);
  if (typeof fn === 'function') fn();
}

/** fuerza re-hidratación desde la nube (Botón "Restablecer datos" de Ajustes). */
export async function refrescarDesdeNube() {
  if (_estado !== 'ok') return;
  await hidratar();
}

// ---------------------------------------------------------------------------
//  Funciones utilitarias y mapeos de dominio
// ---------------------------------------------------------------------------
/**
 * Clave de registro utilizable en type::record('tabla', $clave).
 *
 * SurrealDB muestra entre corchetes angulares las claves que empiezan por
 * digito (caso_social:⟨53p9b0z...⟩). Partir por ':' devolvia "⟨53p9b0z...⟩"
 * CON los corchetes y type::record construia una clave distinta: el UPDATE
 * no encontraba ninguna fila, no lanzaba error y la escritura se perdia sin
 * aviso (el caso "vuelve solo" al recargar). Aqui se quitan los corchetes.
 */
function claveRegistro(rid) {
  return String(rid == null ? '' : rid).split(':').pop().replace(/^⟨/, '').replace(/⟩$/, '');
}

/**
 * Autor de la sesión para el resumen estructurado. Solo es una proyección para
 * la vista: la autoría legal la calcula el servidor al escribir bitacora_auditoria.
 */
function camposActor(actor) {
  const a = actor || actorLocal();
  return { actorId: a.id, actorNombre: a.nombre, actorRol: a.rol };
}

/**
 * Regla única de alcance para ver un expediente: rol + área + sede.
 * El rol puede venir explícito; la sede la resuelve `alcance.js` a partir de
 * `pdi_usuario_sedes`, igual que el padrón. Sin rol no hay acceso.
 */
export function puedeVerExpediente(b, alcance = null) {
  let rol = alcance?.rol;
  if (rol == null) {
    try { rol = localStorage.getItem('pdi_active_role') || ''; } catch { rol = ''; }
  }
  if (!rol) return false;
  if (rol === 'coord' || rol === 'admin') return true;
  const areas = {
    facilitadora: /alimentari|nutricion|nutrici|desayuno|lonchera|comedor|salud|cred/i,
    promotora: /educativ|casita|saber/i,
    social: /social|pastoral|asp/i,
  };
  const patron = areas[rol];
  if (!patron) return false;
  const texto = `${b?.sede || ''} ${(b?.servicios || []).join(' ')} ${b?.estrategia || ''}`;
  if (!patron.test(texto)) return false;
  // `pdi_usuario_sedes` guarda identificadores de registro (sede:xxx), no
  // nombres: compararlos contra el texto libre siempre daba falso y ocultaba
  // el expediente a cualquier cuenta con sedes asignadas.
  return sedePermitida(b?._sedeRawId);
}

export function actorLocal() {
  let nombre = '';
  let login = '';
  try {
    nombre = localStorage.getItem('pdi_usuario_nombre') || '';
    login = localStorage.getItem('pdi_usuario_login') || '';
  } catch {}
  return {
    id: login || nombre || 'Sistema',
    nombre: nombre || login || 'Sistema',
    rol: (() => { try { return localStorage.getItem('pdi_active_role') || 'Sistema'; } catch { return 'Sistema'; } })(),
  };
}

/** Proyección de trazabilidad que viaja con cada beneficiario mapeado. */
function trazabilidadDe(m) {
  const ins = m?.ins || {};
  return {
    creadoPorId: ins.creado_por_id || '',
    creadoPorNombre: ins.creado_por_nombre || '',
    creadoPorRol: ins.creado_por_rol || '',
    actualizadoPorId: ins.actualizado_por_id || '',
    actualizadoPorNombre: ins.actualizado_por_nombre || '',
    actualizadoPorRol: ins.actualizado_por_rol || '',
    fechaBaja: isoFecha(ins.fecha_baja),
    dadoBajaPorNombre: ins.dado_baja_por_nombre || '',
    dadoBajaPorRol: ins.dado_baja_por_rol || '',
    fechaReactivacion: isoFecha(ins.fecha_reactivacion),
    motivoReactivacion: ins.motivo_reactivacion || '',
    reactivadoPorNombre: ins.reactivado_por_nombre || '',
    reactivadoPorRol: ins.reactivado_por_rol || '',
  };
}

function extraerNumeroId(codigo, idStr, fallbackIdx) {
  if (codigo) {
    const parts = String(codigo).split('-');
    const last = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(last)) return last;
  }
  if (typeof idStr === 'string') {
    const num = parseInt(idStr.replace(/\D/g, ''), 10);
    if (!isNaN(num)) return num;
  }
  return fallbackIdx;
}

export function edadDesdeFecha(fecha) {
  if (!fecha) return '';
  const nacimiento = new Date(fecha);
  if (isNaN(nacimiento.getTime())) return '';
  const hoy = new Date();
  let anios = hoy.getFullYear() - nacimiento.getFullYear();
  const faltaCumple = hoy.getMonth() > nacimiento.getMonth() ||
    (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() >= nacimiento.getDate());
  if (!faltaCumple) anios--;
  return anios <= 1 ? '1 año' : `${anios} años`;
}

function isoFecha(fecha) {
  if (!fecha) return '';
  try {
    return new Date(fecha).toISOString().slice(0, 10);
  } catch (e) {
    return '';
  }
}

/** Timestamp completo, para ordenar por momento exacto y no solo por día. */
function isoTimestamp(fecha) {
  if (!fecha) return '';
  try {
    return new Date(fecha).toISOString();
  } catch (e) {
    return '';
  }
}

function textoTiempo(fecha) {
  if (!fecha) return '';
  try {
    const d = new Date(fecha);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch (e) {
    return '';
  }
}

/** Etapas de caso: la nube es en_evaluacion/resuelto; la UI es evaluacion/cerrado. */
const ETAPA_NUBE_A_UI = { pendiente: 'pendiente', en_evaluacion: 'evaluacion', canalizado: 'canalizado', resuelto: 'cerrado' };
const ETAPA_UI_A_NUBE = { pendiente: 'pendiente', evaluacion: 'en_evaluacion', canalizado: 'canalizado', cerrado: 'resuelto' };

function etapaUi(etapaNube) {
  return ETAPA_NUBE_A_UI[etapaNube] || etapaNube || 'pendiente';
}

function etapaNubeDe(etapaUiValor) {
  return ETAPA_UI_A_NUBE[etapaUiValor] || 'pendiente';
}

function programaDesdeServicios(servicios, estrategia) {
  const junta = [...(servicios || []), estrategia || ''].join(' ').toLowerCase();
  const casita = junta.includes('casita') || junta.includes('educat') || junta.includes('acompañ');
  const nutricion = junta.includes('desayuno') || junta.includes('nutric') || junta.includes('alimento');
  const lonchera = junta.includes('lonchera');
  if (lonchera && !casita) return 'Lonchera Infantil';
  if (casita && nutricion) return 'Mixto';
  if (casita) return 'Casita del Saber';
  return 'Desayuno Infantil';
}

function resultadoDesdeAnemia(anemia) {
  // El catálogo de valores vive en AnemiaCalculator.resultadoDb: la nube exige
  // mayúscula inicial y nombres exactos ('Anemia leve', no 'anemia leve').
  return AnemiaCalculator.resultadoDb(anemia) || 'Regular';
}

function anemiaDesdeResultado(resultado) {
  const r = (resultado || '').toLowerCase();
  if (r.includes('moder')) return 'Moderada';
  if (r.includes('leve')) return 'Leve';
  if (r.includes('grave') || r.includes('sever')) return 'Severa';
  if (r.includes('riesgo')) return 'En riesgo';
  if (r.includes('regular') || r.includes('normal')) return 'Normal';
  return 'Sin tamizaje';
}

/** Convierte los tamizajes crudos de una persona en filas de historial.
 *  La nube devuelve la lista ordenada de mas reciente a mas antiguo y ese
 *  orden se conserva: el primero es el valor vigente. */
function mapearTamizajes(tamsCrudos) {
  if (!Array.isArray(tamsCrudos)) return [];
  return tamsCrudos.map(t => ({
    _tamizajeId: String(t.id),
    fecha: t.fecha_tamizaje || '',
    hb: t.hb_valor != null ? Number(t.hb_valor) : null,
    hbAjustada: t.hb_ajustada != null ? Number(t.hb_ajustada) : null,
    peso: t.peso_kg != null ? Number(t.peso_kg) : null,
    talla: t.talla_cm != null ? Number(t.talla_cm) : null,
    resultado: t.resultado || '',
    anemia: anemiaDesdeResultado(t.resultado),
    sedeId: t.sede_id ? String(t.sede_id) : '',
  }));
}

/** Aviso reutilizable cuando la nube rechaza una escritura. */
function avisarFallo(operacion, err) {
  const detalle = err?.message || String(err || 'Error desconocido');
  console.error('[PDI] Fallo al escribir en SurrealDB (' + operacion + '):', detalle);
  
  // Traducciones amigables para errores técnicos comunes
  let mensajeAmigable = detalle;
  if (detalle.includes('no such field')) {
    mensajeAmigable = 'Error al guardar: algunos campos no están disponibles en la base de datos. Contacte al administrador.';
  } else if (detalle.includes('Transaction conflict') || detalle.includes('Resource busy')) {
    mensajeAmigable = 'La operación no se pudo completar por falta de espacio temporal. Intente de nuevo en un momento.';
  } else if (detalle.includes('Found field') && detalle.includes('does not exist')) {
    mensajeAmigable = 'Error de sincronización de datos. Por favor, recargue la página e intente de nuevo.';
  }
  
  try {
    ToastView.show('No se pudo guardar en la base de datos', `${operacion}: ${mensajeAmigable}`.slice(0, 160), 'danger');
  } catch (e) {
    // Si ToastView no está listo, el error queda en consola.
  }
  return null;
}

// ---------------------------------------------------------------------------
//  LECTURAS (fetch + mapeo fiel)
// ---------------------------------------------------------------------------
/** Obtiene el directorio de Sedes desde SurrealDB. */
export async function fetchSedes() {
  return mapearSedes(comoLista(await ejecutar('SELECT * FROM sede WHERE activo = true ORDER BY creado_el;')));
}

/** Convierte los registros crudos de sedan en objetos del modelo. */
function mapearSedes(raw) {
  return raw.map((s, idx) => {
    const sid = String(s.id);
    const slug = slugDeSede(s.nombre);
    return {
      _rawId: sid,
      id: slug || extraerNumeroId(null, sid, idx + 1),
      nombre: s.nombre || '',
      distrito: s.distrito || 'Comas',
      direccion: s.direccion || '',
      referencia: s.referencia || '',
      facilitadora: s.facilitadora_nombre || '',
      facilitadoraCargo: 'Facilitadora Comunitaria PDI',
      facilitadoraTel: s.facilitadora_tel || '',
      iglesiaAliada: s.aliado_nombre || '',
      pastorAliado: s.pastor_nombre || s.pastor_aliado || s.aliado_nombre || '',
      pastorTel: s.pastor_tel || s.aliado_tel || '',
      aliadoTel: s.aliado_tel || s.facilitadora_tel || '',
      tipoAliado: s.aliado_institucion || s.tipo_local || '',
      servicios: Array.isArray(s.servicios) ? s.servicios.map(nombreServicioVisible) : [],
      aforoMax: s.aforo_max || 0,
      horario: s.horario || '',
      estado: s.estado || 'Operativa',
      activo: s.activo !== false,
      coordenadas: s.coordenadas || null,
    };
  });
}

/** Id estable de una sede a partir de su nombre (compatibilidad URL). */
function slugDeSede(nombre) {
  if (!nombre) return null;
  const slug = String(nombre)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `sede-${slug}` : null;
}

/** Obtiene el Padrón de Usuarios Beneficiarios con inscripción, tamizaje y apoderado. */
export async function fetchBeneficiarios() {
  const sedes = await fetchSedes();
  return filtrarPorSede(mapearBeneficiarios(comoLista(await ejecutar(SQL_PADRON)), sedes));
}

/**
 * Personas activas con codigo de beneficiario que no tienen inscripcion activa.
 * Alimenta el panel de integridad de Ajustes; no bloquea la hidratacion.
 */
export async function fetchExpedientesIncompletos() {
  const filas = comoLista(await ejecutar(`
    SELECT id, codigo, nombres, apellidos FROM persona
    WHERE activo = true AND string::lowercase(codigo) CONTAINS '-is'
      AND id NOT IN (SELECT VALUE ${F_USUARIO} FROM inscripcion WHERE activo = true);`));
  return filas.map(p => ({
    personaId: String(p.id),
    codigo: p.codigo || '',
    nombres: `${p.nombres || ''} ${p.apellidos || ''}`.trim(),
  }));
}

/** Consulta directa, solo para desarrollo local sin Functions. */
async function fetchExpedienteDirecto(pid, inactivo) {
  const estadoIns = inactivo ? 'false' : 'true';
  const filas = comoLista(await ejecutar(`SELECT *,
    centro_salud.nombre AS centro_salud_nombre,
    institucion_origen.nombre AS institucion_origen_nombre,
    (SELECT * FROM alergia WHERE persona_id = $parent.id) AS alergias,
    (SELECT * FROM inscripcion WHERE ${F_USUARIO} = $parent.id AND activo = ${estadoIns} LIMIT 1)[0] AS ins,
    (SELECT * FROM tamizaje_hemoglobina WHERE ${F_USUARIO} = $parent.id AND activo = true ORDER BY fecha_tamizaje DESC) AS tams,
    (SELECT cuidador_id.nombres AS c_nom, cuidador_id.apellidos AS c_ape, cuidador_id.numero_documento AS c_dni, cuidador_id.sexo AS c_sexo, parentesco FROM ${T_VINCULO} WHERE ${F_MENOR} = $parent.id LIMIT 1)[0] AS apo,
    (SELECT VALUE pct_exoneracion FROM aporte WHERE inscripcion_id.${F_USUARIO} = $parent.id ORDER BY periodo DESC, mes DESC LIMIT 1)[0] AS pct,
    ${SQL_DATOS_EXPEDIENTE}
  FROM persona
  WHERE id = type::record('persona', $pid) LIMIT 1;`, { pid }));
  if (!filas.length) return null;
  const sedes = mapearSedes(comoLista(await ejecutar('SELECT * FROM sede ORDER BY creado_el;')));
  const mapeado = inactivo ? mapearRetirados(filas, sedes) : mapearBeneficiarios(filas, sedes);
  return mapeado[0] || null;
}

/** Consulta puntual de un expediente: la API valida sesión y ámbito. */
export async function fetchExpediente(personaId, { inactivo = false } = {}) {
  const pid = claveRegistro(personaId);
  if (!pid) return null;

  const local = typeof location !== 'undefined'
    && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  // En desarrollo no hay Function: se consulta la base directo, pero se
  // mantiene la misma regla de alcance que aplicaría el servidor.
  const directo = async () => {
    const registro = await fetchExpedienteDirecto(pid, inactivo);
    return registro && puedeVerExpediente(registro) ? registro : null;
  };
  // En desarrollo no hay Function de Vercel. Ir directo a la base evita que
  // una respuesta antigua de /api/expediente pise los campos recién guardados.
  if (local) return directo();
  try {
    const params = new URLSearchParams({ persona: pid });
    if (inactivo) params.set('inactivo', '1');
    const res = await fetch(`/api/expediente?${params.toString()}`, { credentials: 'same-origin' });
    if (res.ok) {
      // En `astro dev` la ruta puede devolver HTML con 200.
      const datos = await res.json().catch(() => null);
      if (!datos?.fila) return local ? directo() : null;
      // El build del cliente y el runtime del servidor deben usar el mismo
      // puente de esquema. Si no, la ficha llega incompleta sin un error claro.
      if (datos.esquema != null && Number(datos.esquema) !== Number(ESQUEMA_USUARIO ? 1 : 0)) {
        console.error(
          `[PDI] Esquema distinto entre API (${datos.esquema}) y cliente (${ESQUEMA_USUARIO ? 1 : 0}). ` +
          'Revisa ESQUEMA_USUARIO/PUBLIC_ESQUEMA_USUARIO en el despliegue.',
        );
      }
      if (datos.sedesObligatorias != null
        && Boolean(Number(datos.sedesObligatorias)) !== SEDES_OBLIGATORIAS_ACTIVAS) {
        console.error(
          `[PDI] Sedes obligatorias distinto entre API (${datos.sedesObligatorias}) y cliente ` +
          `(${SEDES_OBLIGATORIAS_ACTIVAS ? 1 : 0}). Revisa SEDES_OBLIGATORIAS/PUBLIC_SEDES_OBLIGATORIAS.`,
        );
      }
      const sedes = Array.isArray(datos.sedes) ? datos.sedes : [];
      const mapeado = inactivo ? mapearRetirados([datos.fila], sedes) : mapearBeneficiarios([datos.fila], sedes);
      return mapeado[0] || null;
    }
    if (res.status === 401 || res.status === 403) return null;
    if (res.status === 404) return local ? directo() : null;
    if (local) return directo();
  } catch {
    if (local) return directo();
  }
  return null;
}

/**
 * Resume la asistencia registrada (jornada vigente + archivo) sin inventar.
 * Un día repetido entre las dos tablas cuenta una sola vez. "P" y "T" son
 * asistencia efectiva; "FJ" y "FI" son faltas y no inflan el porcentaje.
 */
function resumenAsistenciaRegistrada(vigente, archivo) {
  const porDia = new Map();
  const filas = [
    ...(Array.isArray(vigente) ? vigente : []),
    ...(Array.isArray(archivo) ? archivo : []),
  ];
  for (const fila of filas) {
    const dia = String(fila?.dia || isoFecha(fila?.fecha) || '').slice(0, 10);
    const estado = String(fila?.estado || '').toUpperCase();
    if (!dia || !estado) continue;
    porDia.set(dia, estado);
  }
  if (!porDia.size) return '';
  const presentes = [...porDia.values()].filter((e) => e === 'P' || e === 'T').length;
  const pct = Math.round((presentes / porDia.size) * 100);
  return `${pct}% (${presentes} de ${porDia.size} jornadas)`;
}

/** La evaluación que manda es la aprobada más reciente; sin ella no hay puntaje. */
function evaluacionAprobadaDe(lista) {
  if (!Array.isArray(lista)) return null;
  return lista.find((e) => e && (!e.estado || e.estado === 'aprobada')) || null;
}

/** Última canasta activa; null si nunca se entregó o todas se anularon. */
function resumenCanastaDe(lista) {
  const filas = Array.isArray(lista) ? lista.filter(Boolean) : [];
  const ultima = filas.find((fila) => fila.activo !== false);
  if (!ultima) return { entregada: null, detalle: '' };
  const tipo = String(ultima.tipo_canasta || 'Canasta').trim();
  const fecha = isoFecha(ultima.fecha);
  return { entregada: true, detalle: [tipo, fecha].filter(Boolean).join(' · ') };
}

/** Convierte los registros crudos de persona en objetos del modelo (requiere sedes ya mapeadas). */
function mapearBeneficiarios(personasRes, sedes, { permitirSinInscripcion = false } = {}) {
  const sedesMap = new Map(sedes.map(s => [s._rawId, s]));

  const personasRaw = permitirSinInscripcion
    ? personasRes
    : personasRes.filter(m => m.ins);

  return personasRaw.map((m, idx) => {
    const idNum = extraerNumeroId(m.codigo, String(m.id), idx + 1);
    const sedeObj = sedesMap.get(String(m.ins?.sede_id)) || null;
    // Un retirado sin historial no debe heredar un programa inventado.
    const sinInscripcion = permitirSinInscripcion && !m.ins;
    const prog = m.ins?.programa || (sinInscripcion ? '' : 'Desayuno Infantil');

    // La estrategia son varias. La nube las guarda como arreglo; si el dato
    // es anterior a ese cambio, se reconstruyen desde el programa guardado.
    const estrategias = Array.isArray(m.ins?.estrategias) && m.ins.estrategias.length
      ? m.ins.estrategias
      : (prog ? estrategiasDesdePrograma(prog) : []);
    const estrategia = estrategias.join(' + ');

    let servicios = prog ? ['Desayuno Infantil'] : [];
    if (prog === 'Mixto') {
      servicios = ['Desayuno Infantil', 'Casita del Saber'];
    } else if (prog === 'Casita del Saber') {
      servicios = ['Casita del Saber'];
    } else if (prog === 'Lonchera Infantil') {
      servicios = ['Desayuno Infantil', 'Lonchera Saludable'];
    }

    const apoderadoNom = m.apo ? `${m.apo.c_nom || ''} ${m.apo.c_ape || ''}`.trim() : '';
    const parentescoApo = m.apo?.parentesco ? normalizarParentesco(m.apo.parentesco) : '';
    // La alergia vigente es la de mayor gravedad entre las que la persona tiene.
    const alergiaVigente = alergiaPrincipal(m.alergias);

    // El tamizaje vigente es el mas reciente de la lista completa; la lista
    // entera viaja en b.tamizajes para el historial de salud.
    const tam = Array.isArray(m.tams) && m.tams.length ? m.tams[0] : null;
    const colegioOrigen = [
      m.institucion_origen_nombre,
      m.institucion_origen?.nombre,
      m.colegio,
    ].find(nombre => typeof nombre === 'string' && nombre.trim());

    const canasta = resumenCanastaDe(m.canastas);
    const canastas = Array.isArray(m.canastas) ? m.canastas.filter(Boolean) : [];
    const orientaciones = Array.isArray(m.orientaciones) ? m.orientaciones.filter(Boolean) : [];
    const entregasMaterial = Array.isArray(m.entregas_material) ? m.entregas_material.filter(Boolean) : [];
    const ultimaOrientacion = orientaciones.find((fila) => fila.activo !== false) || null;
    const ultimaEntrega = entregasMaterial.find((fila) => fila.activo !== false) || null;
    const retiros = Array.isArray(m.retiros) ? m.retiros.filter(Boolean).map((r) => ({
      nombre: r.nombre || '',
      dni: r.dni || '',
      parentesco: r.parentesco || '',
      telefono: r.telefono || '',
      direccion: r.direccion || '',
      fotoUrl: r.foto_url || '',
    })) : [];
    const evaluacion = evaluacionAprobadaDe(m.evaluaciones);
    const puntajeEvaluacion = evaluacion?.puntaje_total;

    return {
      _personaId: String(m.id),
      _inscripcionId: m.ins ? String(m.ins.id) : '',
      _tamizajeId: tam ? String(tam.id) : '',
      _sedeRawId: sedeObj ? sedeObj._rawId : '',
      id: idNum,
      codigo: m.codigo || '',
      creadoEl: isoFecha(m.creado_el),
      actualizadoEl: isoFecha(m.actualizado_el),
      actualizadoTs: isoTimestamp(m.actualizado_el),
      nombres: m.nombres || '',
      apellidos: m.apellidos || '',
      dni: m.numero_documento || '',
      fechaNacimiento: isoFecha(m.fecha_nacimiento),
      edad: edadDesdeFecha(m.fecha_nacimiento),
      sexo: m.sexo || '',
      fotoUrl: m.foto_url || '',
      direccion: m.direccion || '',
      referencia: m.referencia || '',
      distrito: sedeObj?.distrito || m.distrito || '',
      sede: sedeObj?.nombre || '',
      modalidad: m.ins ? modalidadDbAUi(m.ins.modalidad) : (sinInscripcion ? '' : 'Comunitaria'),
      programa: prog,
      estrategia,
      estrategias,
      exoneracionAporte: exoneracionDesdePct(m.pct),
      servicios,
      seguro: seguroDbAUi(m.esquema_salud),
      centroSalud: m.centro_salud_nombre || '',
      alergias: resumenAlergias(m.alergias),
      alergiaDescripcion: descripcionAlergia(alergiaVigente?.descripcion),
      alergiaTipo: tipoAlergiaCanonico(alergiaVigente?.tipo),
      alergiaSeveridad: severidadAlergiaCanonico(alergiaVigente?.severidad),
      nivelEducativo: m.nivel_educativo || '',
      grado: m.grado || '',
      colegio: colegioOrigen ? colegioOrigen.trim() : '',
      tipoDocumento: m.tipo_documento || 'DNI',
      tipoAtencion: m.ins?.tipo_atencion || '',
      apoderado: apoderadoNom,
      parentesco: parentescoApo,
      apoderadoDni: m.apo?.c_dni || '',
      sexoApoderado: m.apo?.c_sexo || '',
      telefono: m.telefono || '',
      telefonoAlt: m.telefono_alt || '',
      estado: m.ins?.estado || (sinInscripcion ? 'Inactivo' : 'Activo'),
      motivoBaja: m.ins?.motivo_baja || '',
      ...trazabilidadDe(m),
      hb: tam?.hb_valor != null ? Number(tam.hb_valor) : null,
      peso: tam?.peso_kg != null ? Number(tam.peso_kg) : null,
      talla: tam?.talla_cm != null ? Number(tam.talla_cm) : null,
      anemia: anemiaDesdeResultado(tam?.resultado),
      tamizajes: mapearTamizajes(m.tams),
      // Datos de seguimiento: se leen de sus tablas. Si no hay registros se
      // quedan en null/'' para que la vista diga "No registrado".
      canastaEntregada: canasta.entregada,
      canastaDetalle: canasta.detalle,
      canastas,
      orientacionFamiliar: ultimaOrientacion ? true : null,
      orientacionDetalle: ultimaOrientacion
        ? [ultimaOrientacion.tema_tratado, isoFecha(ultimaOrientacion.fecha)].filter(Boolean).join(' · ')
        : '',
      orientaciones,
      asistencia: resumenAsistenciaRegistrada(m.asistencia_vigente, m.asistencia_archivo),
      kits: ultimaEntrega
        ? [ultimaEntrega.tipo, ultimaEntrega.detalle, isoFecha(ultimaEntrega.fecha)].filter(Boolean).join(' · ')
        : '',
      entregasMaterial,
      vulnerabilidad: puntajeEvaluacion != null && Number.isFinite(Number(puntajeEvaluacion))
        ? Number(puntajeEvaluacion)
        : null,
      derivadoAsp: m.ins && typeof m.ins.derivado_asp === 'boolean' ? m.ins.derivado_asp : null,
      consentimientos: m.consent ? {
        evaluacionSocial: m.consent.eval_social === true,
        usoFotografia: m.consent.uso_fotografia === true,
        gestionDonaciones: m.consent.recaudacion_fondos === true,
        flujoTransfronterizo: m.consent.flujo_transfronterizo === true,
      } : null,
      retiroAutorizado: (retiros[0]?.nombre || apoderadoNom)
        ? `${retiros[0]?.nombre || apoderadoNom}${(retiros[0]?.parentesco || parentescoApo) ? ' (' + (retiros[0]?.parentesco || parentescoApo) + ')' : ''}`
        : '',
      retiroPadron: retiros.length
        ? retiros
        : (apoderadoNom ? [{
          nombre: apoderadoNom,
          parentesco: parentescoApo,
          dni: m.apo?.c_dni || '',
          telefono: m.telefono || '',
          fotoUrl: '',
        }] : []),
    };
  });
}

/**
 * Mapea el archivo de retirados con todas las sedes (no solo las activas).
 * `sedeActiva` decide si la reactivación puede devolver al usuario a su sede
 * o si antes hay que reasignarlo.
 */
function mapearRetirados(personasRes, sedesTodas) {
  const porId = new Map(sedesTodas.map(s => [s._rawId, s]));
  return mapearBeneficiarios(personasRes, sedesTodas, { permitirSinInscripcion: true }).map(b => {
    const sede = porId.get(b._sedeRawId) || null;
    return {
      ...b,
      estado: 'Inactivo',
      sedeActiva: Boolean(sede && sede.activo),
    };
  });
}

/** Obtiene los Casos Sociales (ASP) y sus solicitudes de cambio de etapa. */
export async function fetchCasosSociales() {
  const [casos, solicitudes, evaluaciones, eventos, personasConExpediente] = await ejecutarLote([
    `SELECT *, ${F_CASO}.nombres AS p_nom, ${F_CASO}.apellidos AS p_ape, ${F_CASO}.codigo AS p_cod, ${F_CASO}.numero_documento AS p_dni, sede_id.nombre AS s_nom FROM caso_social WHERE activo = true ORDER BY creado_el DESC;`,
    'SELECT * FROM solicitud_caso WHERE activo = true ORDER BY fecha_solicitud DESC;',
    `SELECT id, persona_id, caso_id, estado, activo, fecha_evaluacion,
       puntaje_total, clasificacion, exoneracion_sugerida, evaluador_nombre, periodo
     FROM evaluacion_socioeconomica
     WHERE activo = true
     ORDER BY fecha_evaluacion DESC;`,
    'SELECT * FROM evento_caso ORDER BY fecha DESC;',
    'SELECT VALUE persona_id FROM inscripcion WHERE activo = true;',
  ].join('\n'));
  const conExpediente = (personasConExpediente || []).map(id => ({ _personaId: String(id) }));
  return filtrarCasos(marcarCasosHuerfanos(
    mapearCasos(casos, solicitudes, evaluaciones, eventos),
    conExpediente,
  ));
}

/** Marca del bloque JSON que guarda la ficha mientras el esquema V2 no esté
 *  aplicado en la nube. Se retira al leer para que la vista no muestre JSON. */
const MARCA_FICHA = '\n[[FICHA_V2]]';

/** Lee el detalle de soporte y, si existe, el paquete de la ficha V2. */
function leerFichaEmpaquetada(texto) {
  const bruto = String(texto || '');
  const corte = bruto.indexOf(MARCA_FICHA);
  if (corte < 0) return { soporteDetalle: bruto.trim() };
  let datos = {};
  try {
    datos = JSON.parse(bruto.slice(corte + MARCA_FICHA.length).trim()) || {};
  } catch {
    datos = {};
  }
  return { ...datos, soporteDetalle: bruto.slice(0, corte).trim() };
}

function evaluacionPublica(e) {
  if (!e) return null;
  return {
    id: String(e.id),
    personaId: e.persona_id ? String(e.persona_id) : '',
    puntajeTotal: e.puntaje_total != null ? Number(e.puntaje_total) : null,
    clasificacion: e.clasificacion || '',
    exoneracionSugerida: e.exoneracion_sugerida || '',
    evaluador: e.evaluador_nombre || '',
    fecha: isoFecha(e.fecha_evaluacion),
    periodo: e.periodo ?? null,
    casoId: e.caso_id ? String(e.caso_id) : '',
  };
}

function eventoPublico(ev) {
  return {
    id: String(ev.id),
    casoId: ev.caso_id ? String(ev.caso_id) : '',
    tipo: ev.tipo_evento || 'Atención',
    fecha: isoFecha(ev.fecha),
    descripcion: ev.descripcion || '',
    institucion: ev.institucion_destino ? String(ev.institucion_destino) : '',
    oficio: ev.oficio_numero || '',
    responsable: ev.responsable_nombre || '',
    naturaleza: ev.naturaleza_visita || '',
    resultado: ev.resultado || '',
  };
}

/** Convierte los registros crudos de caso social en objetos del modelo. */
function mapearCasos(casosRaw, solicitudesRaw, evaluacionesRaw = [], eventosRaw = []) {
  const porCaso = new Map();
  solicitudesRaw.forEach(s => {
    const clave = String(s.caso_id);
    if (!porCaso.has(clave)) porCaso.set(clave, []);
    porCaso.get(clave).push(s);
  });

  const eventosPorCaso = new Map();
  (eventosRaw || []).forEach(ev => {
    const clave = String(ev.caso_id || '');
    if (!clave) return;
    if (!eventosPorCaso.has(clave)) eventosPorCaso.set(clave, []);
    eventosPorCaso.get(clave).push(eventoPublico(ev));
  });

  return casosRaw.map((c, idx) => {
    const idNum = c.id_numerico || extraerNumeroId(c.codigo_caso, String(c.id), 101 + idx);
    const usuarioNom = c.p_nom && c.p_ape ? `${c.p_nom} ${c.p_ape}` : '';
    const listaSol = porCaso.get(String(c.id)) || [];
    const ficha = leerFichaEmpaquetada(c.detalle_soporte_familiar);
    // La evaluación del caso manda; si no hay, se usa la de persona sin caso.
    // Nunca se toma la evaluación aprobada de otro caso de la misma persona.
    // Si cambia el origen o el significado de un campo del caso, sube
    // VERSION_DATOS en core/cache.js para invalidar copias viejas.
    const aprobada = elegirEvaluacionVigente(evaluacionesRaw, c[F_CASO], c.id);
    const evaluacion = evaluacionPublica(aprobada);
    // Riel de la tarjeta: si hay aprobada, esa manda (es el puntaje oficial);
    // si no, la versión más reciente del caso, sea borrador, enviada o rechazada.
    const flujo = aprobada || elegirEvaluacionFlujo(evaluacionesRaw, c[F_CASO], c.id);
    const evaluacionFlujo = flujo
      ? {
          estado: flujo.estado || 'borrador',
          puntajeTotal: flujo.puntaje_total != null ? Number(flujo.puntaje_total) : null,
          fecha: isoFecha(flujo.fecha_evaluacion),
        }
      : null;
    // El informe social se guarda como JSON versionado en un campo string.
    let informeSocial = null;
    if (c.informe_social) {
      try {
        informeSocial = JSON.parse(String(c.informe_social));
      } catch {
        informeSocial = { v: 1, sintesis: String(c.informe_social) };
      }
    }
    const fechaCierre = isoFecha(c.fecha_cierre);
    const ambito = c.ambito || c.tipo_problematica || ficha.ambito || '';

    const historial = listaSol.map(s => ({
      id: s.codigo_solicitud || String(s.id),
      evento: s.estado === 'pendiente' ? 'solicitud' : s.estado,
      etapaOrigen: etapaUi(s.etapa_origen),
      etapaDestino: etapaUi(s.etapa_destino),
      solicitadoPor: s.solicitado_por,
      solicitanteId: s.solicitante_id || '',
      cargoSolicitante: s.cargo_solicitante,
      fecha: textoTiempo(s.fecha_solicitud),
      motivo: s.motivo || 'Solicitud de transición de etapa',
      resueltoPor: s.resuelto_por || null,
      cargoResuelve: s.cargo_resuelve || null,
      comentario: s.comentario_resolucion || '',
    })).reverse();

    const pendiente = listaSol.find(s => s.estado === 'pendiente');
    // fecha_resolucion llega como datetime del SDK (Date), no como texto:
    // localeCompare reventaba la hidratación entera. Se ordena por instante.
    const instante = (s) => {
      const t = new Date(s.fecha_resolucion).getTime();
      return Number.isFinite(t) ? t : 0;
    };
    const resuelta = listaSol.filter(s => s.estado !== 'pendiente')
      .sort((a, b) => instante(b) - instante(a))[0];

    const retorna = {
      _casoId: String(c.id),
      _personaId: c[F_CASO] ? String(c[F_CASO]) : '',
      _sedeRawId: c.sede_id ? String(c.sede_id) : '',
      id: idNum,
      beneficiarioId: idNum,
      usuario: usuarioNom,
      codigo: c.p_cod || c.codigo_caso || '',
      dni: c.p_dni || '',
      folio: c.codigo_caso || '',
      etapa: etapaUi(c.etapa),
      urgencia: c.urgencia || 'Media',
      urgenciaRegistrada: Boolean(c.urgencia),
      tipoProblematica: ambito,
      ambito,
      etiquetas: Array.isArray(c.etiquetas) ? c.etiquetas : (Array.isArray(ficha.etiquetas) ? ficha.etiquetas : []),
      fechaDerivacion: isoFecha(c.fecha_derivacion),
      fechaSuceso: isoFecha(c.fecha_suceso || ficha.fechaSuceso),
      quienDeriva: {
        nombre: c.quien_deriva_nombre || '',
        cargo: c.quien_deriva_cargo || '',
        telefono: c.quien_deriva_tel || '',
      },
      situacionEncontrada: c.situacion_encontrada || '',
      accionesPrevias: c.acciones_previas || '',
      soporteFamiliar: {
        tiene: c.tiene_soporte_familiar ?? false,
        detalle: ficha.soporteDetalle || '',
        nombre: c.soporte_nombre || ficha.soporteNombre || '',
        parentesco: c.soporte_parentesco || ficha.soporteParentesco || '',
      },
      soporteRegistrado: c.tiene_soporte_familiar !== undefined && c.tiene_soporte_familiar !== null,
      soporteNombre: c.soporte_nombre || ficha.soporteNombre || '',
      soporteParentesco: c.soporte_parentesco || ficha.soporteParentesco || '',
      snapshot: c.snapshot || ficha.snapshot || null,
      casoAnteriorId: c.caso_anterior ? String(c.caso_anterior) : '',
      origen: c.origen || ficha.origen || 'social',
      creadoPor: c.creado_por || ficha.creadoPor || '',
      faseDocumental: c.fase_documental || ficha.faseDocumental || 'derivacion',
      servicioOrigen: c.servicio_origen || ficha.servicioOrigen || '',
      detalle: c.situacion_encontrada || '',
      sede: c.s_nom || '',
      evaluacion,
      evaluacionFlujo,
      informeSocial,
      fechaCierre,
      vulnerabilidadPuntaje: evaluacion?.puntajeTotal ?? null,
      puntajeOrigen: evaluacion ? 'evaluacion' : (c.puntaje_origen || ficha.puntajeOrigen || 'sin_evaluacion'),
      eventos: eventosPorCaso.get(String(c.id)) || [],
    };
    if (pendiente) {
      retorna.solicitudCambio = {
        id: pendiente.codigo_solicitud || String(pendiente.id),
        etapaOrigen: etapaUi(pendiente.etapa_origen),
        etapaDestino: etapaUi(pendiente.etapa_destino),
        solicitadoPor: pendiente.solicitado_por,
        solicitanteId: pendiente.solicitante_id || '',
        cargoSolicitante: pendiente.cargo_solicitante,
        fechaSolicitud: textoTiempo(pendiente.fecha_solicitud),
        motivo: pendiente.motivo || 'Solicitud de transición de etapa',
        estado: 'pendiente',
      };
    }
    if (resuelta) {
      retorna.ultimaResolucion = {
        id: resuelta.codigo_solicitud || String(resuelta.id),
        etapaOrigen: etapaUi(resuelta.etapa_origen),
        etapaDestino: etapaUi(resuelta.etapa_destino),
        solicitadoPor: resuelta.solicitado_por,
        solicitanteId: resuelta.solicitante_id || '',
        cargoSolicitante: resuelta.cargo_solicitante,
        fechaSolicitud: textoTiempo(resuelta.fecha_solicitud),
        motivo: resuelta.motivo || 'Solicitud de transición de etapa',
        estado: resuelta.estado,
        fechaResolucion: textoTiempo(resuelta.fecha_resolucion),
        resueltoPor: resuelta.resuelto_por,
        cargoResuelve: resuelta.cargo_resuelve,
        comentarioResolucion: resuelta.comentario_resolucion || '',
      };
    }
    if (historial.length) retorna.historialSolicitudes = historial;
    return retorna;
  });
}

// ---------------------------------------------------------------------------
//  ACTIVIDADES ASP: TALLERES BTF Y ENCUENTROS JAC
// ---------------------------------------------------------------------------
//  Antes vivían solo en localStorage. La nube es ahora la fuente de verdad;
//  la migración de los registros locales se hace una vez desde los modelos.

function mapearTallerBtf(t) {
  if (!t) return null;
  return {
    _id: String(t.id),
    id: t.origen_id || String(t.id),
    origenId: t.origen_id || '',
    fecha: isoFecha(t.fecha),
    sede: t.sede || '',
    distrito: t.distrito || '',
    aliado: t.aliado || '',
    sesionNumero: Number(t.sesion_numero) || 1,
    sesionTitulo: t.sesion_titulo || '',
    participantesPadres: Number(t.participantes_padres) || 0,
    familiasPadron: Number(t.familias_padron) || 0,
    responsable: t.responsable || '',
    responsableId: t.responsable_id || '',
    apoyos: Array.isArray(t.apoyos) ? t.apoyos : [],
    observaciones: t.observaciones || '',
    casoId: t.caso_id ? String(t.caso_id) : '',
    cicloId: t.ciclo_id ? String(t.ciclo_id) : '',
    estado: t.estado || 'realizada',
    motivoCancelacion: t.motivo_cancelacion || '',
    activo: t.activo !== false,
    creadoPor: t.creado_por || '',
    creadoEn: isoFecha(t.creado_el),
  };
}

function mapearCicloBtf(c) {
  if (!c) return null;
  return {
    _id: String(c.id),
    id: String(c.id),
    codigo: c.codigo || '',
    nombre: c.nombre || '',
    sede: c.sede || '',
    distrito: c.distrito || '',
    fechaInicio: isoFecha(c.fecha_inicio),
    fechaFin: c.fecha_fin ? isoFecha(c.fecha_fin) : '',
    estado: c.estado || 'abierto',
    observaciones: c.observaciones || '',
    activo: c.activo !== false,
    creadoPor: c.creado_por || '',
  };
}

function mapearEncuentroJac(e) {
  if (!e) return null;
  return {
    _id: String(e.id),
    id: e.origen_id || String(e.id),
    origenId: e.origen_id || '',
    fecha: isoFecha(e.fecha),
    sede: e.sede || '',
    distrito: e.distrito || '',
    iglesiaAliada: e.iglesia_aliada || '',
    tipoClave: e.tipo_clave || '',
    tipoTitulo: e.tipo_titulo || '',
    participantesNinos: Number(e.participantes_ninos) || 0,
    participantesPreadolescentes: Number(e.participantes_preadolescentes) || 0,
    lideresIglesia: Number(e.lideres_iglesia) || 0,
    facilitadora: e.facilitadora || '',
    responsableId: e.responsable_id || '',
    apoyos: Array.isArray(e.apoyos) ? e.apoyos : [],
    iglesiaId: e.iglesia_id ? String(e.iglesia_id) : '',
    consentimiento: e.consentimiento === true,
    estado: e.estado || 'realizada',
    motivoCancelacion: e.motivo_cancelacion || '',
    observaciones: e.observaciones || '',
    activo: e.activo !== false,
    creadoPor: e.creado_por || '',
    creadoEn: isoFecha(e.creado_el),
  };
}

/** Ciclos BTF activos; si se indica sede, solo los de esa sede. */
export async function fetchCiclosBtf({ sede = '' } = {}) {
  const filtro = sede ? 'AND sede = $sede' : '';
  const filas = comoLista(await ejecutar(
    `SELECT * FROM ciclo_btf WHERE activo = true ${filtro} ORDER BY fecha_inicio DESC;`,
    sede ? { sede } : undefined,
  ));
  return filas.map(mapearCicloBtf).filter(Boolean);
}

export async function crearCicloBtf(ui = {}) {
  const nombre = String(ui.nombre || '').trim();
  const sede = String(ui.sede || '').trim();
  if (!nombre || !sede) return { ok: false, error: 'Indica nombre y sede del ciclo.' };
  const fecha = ui.fechaInicio || new Date().toISOString().slice(0, 10);
  const codigo = String(ui.codigo || `CBTF-${Date.now()}`).trim();
  try {
    const res = await ejecutar(`CREATE ciclo_btf CONTENT {
      codigo: $codigo,
      nombre: $nombre,
      sede: $sede,
      distrito: $distrito,
      fecha_inicio: type::datetime($fecha),
      fecha_fin: NONE,
      estado: 'abierto',
      observaciones: $obs,
      activo: true,
      creado_por: $por
    } RETURN AFTER;`, {
      codigo,
      nombre,
      sede,
      distrito: String(ui.distrito || '').trim() || 'Comas',
      fecha,
      obs: String(ui.observaciones || '').trim(),
      por: String(ui.creadoPor || nombreActivo()).trim(),
    });
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'No se pudo crear el ciclo.' };
    return { ok: true, ciclo: mapearCicloBtf(fila) };
  } catch (err) {
    const error = String(err?.message || 'No se pudo guardar el ciclo BTF.');
    avisarFallo('Registro de ciclo BTF', err);
    return { ok: false, error };
  }
}

/** Talleres BTF activos, del más reciente al más antiguo. */
export async function fetchTalleresBtf({ sede = '' } = {}) {
  const filtro = sede ? 'AND sede = $sede' : '';
  const filas = comoLista(await ejecutar(
    `SELECT * FROM taller_btf WHERE activo = true ${filtro} ORDER BY fecha DESC, creado_el DESC;`,
    sede ? { sede } : undefined,
  ));
  return filas.map(mapearTallerBtf).filter(Boolean);
}

/**
 * Crea un taller BTF. `origenId` conserva el identificador del registro local
 * que se migra; si falta, se genera uno estable para la nube.
 */
export async function crearTallerBtf(ui = {}) {
  const sede = String(ui.sede || '').trim();
  if (!sede) return { ok: false, error: 'Indica la sede del taller.' };
  const sesion = Math.min(4, Math.max(1, Number(ui.sesionNumero) || 1));
  const origen = String(ui.origenId || ui.id || `BTF-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`).trim();
  const caso = claveRegistro(ui.casoId);
  const ciclo = claveRegistro(ui.cicloId);
  const aliadoId = claveRegistro(ui.aliadoId);
  const estado = ['programada', 'realizada', 'cancelada'].includes(ui.estado) ? ui.estado : 'realizada';
  const fecha = ui.fecha || new Date().toISOString().slice(0, 10);
  try {
    const res = await ejecutar(`CREATE taller_btf CONTENT {
      origen_id: $origen,
      fecha: type::datetime($fecha),
      sede: $sede,
      distrito: $distrito,
      aliado: $aliado,
      aliado_id: IF string::len($aliadoId) > 0 { type::record('colaborador', $aliadoId) } ELSE { NONE },
      sesion_numero: $sesion,
      sesion_titulo: $titulo,
      participantes_padres: $padres,
      familias_padron: $familias,
      responsable: $responsable,
      responsable_id: $respId ?? NONE,
      apoyos: $apoyos,
      observaciones: $obs,
      caso_id: IF string::len($caso) > 0 { type::record('caso_social', $caso) } ELSE { NONE },
      ciclo_id: IF string::len($ciclo) > 0 { type::record('ciclo_btf', $ciclo) } ELSE { NONE },
      estado: $estado,
      motivo_cancelacion: $motivo ?? NONE,
      activo: true,
      creado_por: $por
    } RETURN AFTER;`, {
      origen,
      fecha,
      sede,
      distrito: String(ui.distrito || '').trim() || 'Comas',
      aliado: String(ui.aliado || '').trim() || 'Local Comunal PDI',
      aliadoId,
      sesion,
      titulo: String(ui.sesionTitulo || '').trim() || `Sesión ${sesion}`,
      padres: Math.max(0, Number(ui.participantesPadres) || 0),
      familias: Math.max(0, Number(ui.familiasPadron) || 0),
      responsable: String(ui.responsable || nombreActivo()).trim(),
      respId: String(ui.responsableId || '').trim() || null,
      apoyos: Array.isArray(ui.apoyos) ? ui.apoyos.map(String) : [],
      obs: String(ui.observaciones || '').trim(),
      caso,
      ciclo,
      estado,
      motivo: String(ui.motivoCancelacion || '').trim() || null,
      por: String(ui.creadoPor || nombreActivo()).trim(),
    });
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'No se pudo crear el taller.' };
    return { ok: true, registro: mapearTallerBtf(fila) };
  } catch (err) {
    const error = String(err?.message || 'No se pudo guardar el taller BTF.');
    avisarFallo('Registro de taller BTF', err);
    return { ok: false, error };
  }
}

/** Sube una vez los talleres que quedaron en localStorage. */
export async function migrarTalleresBtf(lista = []) {
  const resumen = { migrados: 0, omitidos: 0, errores: 0 };
  for (const item of Array.isArray(lista) ? lista : []) {
    const origen = String(item?.id || item?.origenId || '').trim();
    if (!origen) { resumen.errores += 1; continue; }
    try {
      const existe = comoLista(await ejecutar(
        `SELECT VALUE id FROM taller_btf WHERE origen_id = $origen LIMIT 1;`, { origen },
      ));
      if (existe.length) { resumen.omitidos += 1; continue; }
      const res = await crearTallerBtf({ ...item, origenId: origen });
      if (res.ok) resumen.migrados += 1;
      else resumen.errores += 1;
    } catch {
      resumen.errores += 1;
    }
  }
  return resumen;
}

/** Encuentros JAC activos, del más reciente al más antiguo. */
export async function fetchEncuentrosJac({ sede = '' } = {}) {
  const filtro = sede ? 'AND sede = $sede' : '';
  const filas = comoLista(await ejecutar(
    `SELECT * FROM encuentro_jac WHERE activo = true ${filtro} ORDER BY fecha DESC, creado_el DESC;`,
    sede ? { sede } : undefined,
  ));
  return filas.map(mapearEncuentroJac).filter(Boolean);
}

export async function crearEncuentroJac(ui = {}) {
  const sede = String(ui.sede || '').trim();
  if (!sede) return { ok: false, error: 'Indica la sede del encuentro.' };
  const origen = String(ui.origenId || ui.id || `JAC-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`).trim();
  const fecha = ui.fecha || new Date().toISOString().slice(0, 10);
  const tipoClave = String(ui.tipoClave || '').trim() || 'circulo_formativo';
  const tipoTitulo = String(ui.tipoTitulo || '').trim() || 'Círculo Formativo y Valores';
  const iglesiaId = claveRegistro(ui.iglesiaId);
  const estado = ['programada', 'realizada', 'cancelada'].includes(ui.estado) ? ui.estado : 'realizada';
  try {
    const res = await ejecutar(`CREATE encuentro_jac CONTENT {
      origen_id: $origen,
      fecha: type::datetime($fecha),
      sede: $sede,
      distrito: $distrito,
      iglesia_aliada: $iglesia,
      iglesia_id: IF string::len($iglesiaId) > 0 { type::record('colaborador', $iglesiaId) } ELSE { NONE },
      tipo_clave: $tipoClave,
      tipo_titulo: $tipoTitulo,
      participantes_ninos: $ninos,
      participantes_preadolescentes: $preadolescentes,
      lideres_iglesia: $lideres,
      facilitadora: $facilitadora,
      responsable_id: $respId ?? NONE,
      apoyos: $apoyos,
      consentimiento: $consentimiento,
      estado: $estado,
      motivo_cancelacion: $motivo ?? NONE,
      observaciones: $obs,
      activo: true,
      creado_por: $por
    } RETURN AFTER;`, {
      origen,
      fecha,
      sede,
      distrito: String(ui.distrito || '').trim() || 'Comas',
      iglesia: String(ui.iglesiaAliada || '').trim() || 'Iglesia Aliada Territorial',
      iglesiaId,
      tipoClave,
      tipoTitulo,
      ninos: Math.max(0, Number(ui.participantesNinos) || 0),
      preadolescentes: Math.max(0, Number(ui.participantesPreadolescentes) || 0),
      lideres: Math.max(0, Number(ui.lideresIglesia) || 0),
      facilitadora: String(ui.facilitadora || nombreActivo()).trim(),
      respId: String(ui.responsableId || '').trim() || null,
      apoyos: Array.isArray(ui.apoyos) ? ui.apoyos.map(String) : [],
      consentimiento: ui.consentimiento === true,
      estado,
      motivo: String(ui.motivoCancelacion || '').trim() || null,
      obs: String(ui.observaciones || '').trim(),
      por: String(ui.creadoPor || nombreActivo()).trim(),
    });
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'No se pudo crear el encuentro.' };
    return { ok: true, registro: mapearEncuentroJac(fila) };
  } catch (err) {
    const error = String(err?.message || 'No se pudo guardar el encuentro JAC.');
    avisarFallo('Registro de encuentro JAC', err);
    return { ok: false, error };
  }
}

/** Sube una vez los encuentros que quedaron en localStorage. */
export async function migrarEncuentrosJac(lista = []) {
  const resumen = { migrados: 0, omitidos: 0, errores: 0 };
  for (const item of Array.isArray(lista) ? lista : []) {
    const origen = String(item?.id || item?.origenId || '').trim();
    if (!origen) { resumen.errores += 1; continue; }
    try {
      const existe = comoLista(await ejecutar(
        `SELECT VALUE id FROM encuentro_jac WHERE origen_id = $origen LIMIT 1;`, { origen },
      ));
      if (existe.length) { resumen.omitidos += 1; continue; }
      const res = await crearEncuentroJac({ ...item, origenId: origen });
      if (res.ok) resumen.migrados += 1;
      else resumen.errores += 1;
    } catch {
      resumen.errores += 1;
    }
  }
  return resumen;
}

// ---------------------------------------------------------------------------
//  ASISTENCIA NOMINAL
// ---------------------------------------------------------------------------

function mapearAsistenteBtf(a) {
  if (!a) return null;
  return {
    _id: String(a.id),
    id: String(a.id),
    tallerId: a.taller_id ? String(a.taller_id) : '',
    personaId: a.persona_id ? String(a.persona_id) : '',
    nombre: a.nombre || '',
    tipo: a.tipo || 'cuidador',
    parentesco: a.parentesco || '',
  };
}

function mapearAsistenteJac(a) {
  if (!a) return null;
  return {
    _id: String(a.id),
    id: String(a.id),
    encuentroId: a.encuentro_id ? String(a.encuentro_id) : '',
    personaId: a.persona_id ? String(a.persona_id) : '',
    nombre: a.nombre || '',
    tipo: a.tipo || 'nino',
    edad: a.edad == null ? null : Number(a.edad),
    consentimiento: a.consentimiento === true,
  };
}

export async function fetchAsistentesBtf(tallerId) {
  const tid = claveRegistro(tallerId);
  if (!tid) return [];
  const filas = comoLista(await ejecutar(
    `SELECT * FROM asistente_btf
     WHERE taller_id = type::record('taller_btf', $tid) AND activo = true
     ORDER BY tipo ASC, nombre ASC;`, { tid },
  ));
  return filas.map(mapearAsistenteBtf).filter(Boolean);
}

/** Reemplaza la lista activa de asistentes de un taller. */
export async function guardarAsistenciaBtf(tallerId, lista = []) {
  const tid = claveRegistro(tallerId);
  if (!tid) return { ok: false, error: 'Taller no válido.' };
  const asistentes = (Array.isArray(lista) ? lista : [])
    .map((a) => ({
      persona: claveRegistro(a?.personaId),
      nombre: String(a?.nombre || '').trim(),
      tipo: a?.tipo === 'invitado' ? 'invitado' : 'cuidador',
      parentesco: String(a?.parentesco || '').trim(),
    }))
    .filter((a) => a.nombre);
  try {
    await ejecutar(
      `UPDATE asistente_btf SET activo = false
       WHERE taller_id = type::record('taller_btf', $tid) AND activo = true;`, { tid },
    );
    for (const a of asistentes) {
      await ejecutar(`CREATE asistente_btf CONTENT {
        taller_id: type::record('taller_btf', $tid),
        persona_id: IF string::len($persona) > 0 { type::record('persona', $persona) } ELSE { NONE },
        nombre: $nombre,
        tipo: $tipo,
        parentesco: $parentesco ?? NONE,
        activo: true
      };`, {
        tid, persona: a.persona, nombre: a.nombre, tipo: a.tipo,
        parentesco: a.parentesco || null,
      });
    }
    const padres = asistentes.length;
    const familias = new Set(asistentes.map((a) => a.persona).filter(Boolean)).size;
    await ejecutar(
      `UPDATE type::record('taller_btf', $tid) SET
        participantes_padres = $padres,
        familias_padron = $familias,
        estado = IF $padres > 0 AND estado != 'cancelada' { 'realizada' } ELSE { estado },
        actualizado_el = time::now();`,
      { tid, padres, familias },
    );
    return { ok: true, asistentes: await fetchAsistentesBtf(tid), padres, familias };
  } catch (err) {
    const error = String(err?.message || 'No se pudo guardar la asistencia BTF.');
    avisarFallo('Asistencia BTF', err);
    return { ok: false, error };
  }
}

export async function fetchAsistentesJac(encuentroId) {
  const eid = claveRegistro(encuentroId);
  if (!eid) return [];
  const filas = comoLista(await ejecutar(
    `SELECT * FROM asistente_jac
     WHERE encuentro_id = type::record('encuentro_jac', $eid) AND activo = true
     ORDER BY tipo ASC, nombre ASC;`, { eid },
  ));
  return filas.map(mapearAsistenteJac).filter(Boolean);
}

/**
 * Asistencias BTF de sesiones realizadas, con fecha y sede de la sesión.
 * Es la base de cobertura y reportes; una sola consulta evita N+1.
 */
export async function fetchAsistenciasBtf() {
  const filas = comoLista(await ejecutar(`
    SELECT id, taller_id, persona_id, nombre, tipo, parentesco,
      taller_id.fecha AS fecha, taller_id.sede AS sede,
      taller_id.sesion_titulo AS sesion
    FROM asistente_btf
    WHERE activo = true AND taller_id.activo = true AND taller_id.estado = 'realizada'
    ORDER BY fecha DESC;`));
  return filas.map((a) => ({
    id: String(a.id),
    tallerId: a.taller_id ? String(a.taller_id) : '',
    personaId: a.persona_id ? String(a.persona_id) : '',
    nombre: a.nombre || '',
    tipo: a.tipo || 'cuidador',
    parentesco: a.parentesco || '',
    sede: a.sede || '',
    fecha: isoFecha(a.fecha),
    sesion: a.sesion || '',
  })).filter(Boolean);
}

/** Asistencias JAC de encuentros realizados, con fecha y sede. */
export async function fetchAsistenciasJac() {
  const filas = comoLista(await ejecutar(`
    SELECT id, encuentro_id, persona_id, nombre, tipo, edad, consentimiento,
      encuentro_id.fecha AS fecha, encuentro_id.sede AS sede,
      encuentro_id.tipo_titulo AS sesion
    FROM asistente_jac
    WHERE activo = true AND encuentro_id.activo = true AND encuentro_id.estado = 'realizada'
    ORDER BY fecha DESC;`));
  return filas.map((a) => ({
    id: String(a.id),
    encuentroId: a.encuentro_id ? String(a.encuentro_id) : '',
    personaId: a.persona_id ? String(a.persona_id) : '',
    nombre: a.nombre || '',
    tipo: a.tipo || 'nino',
    edad: a.edad == null ? null : Number(a.edad),
    consentimiento: a.consentimiento === true,
    sede: a.sede || '',
    fecha: isoFecha(a.fecha),
    sesion: a.sesion || '',
  })).filter(Boolean);
}

/** Reemplaza la lista activa de asistentes de un encuentro JAC. */
export async function guardarAsistenciaJac(encuentroId, lista = []) {
  const eid = claveRegistro(encuentroId);
  if (!eid) return { ok: false, error: 'Encuentro no válido.' };
  const tipos = ['nino', 'preadolescente', 'lider', 'invitado'];
  const asistentes = (Array.isArray(lista) ? lista : [])
    .map((a) => ({
      persona: claveRegistro(a?.personaId),
      nombre: String(a?.nombre || '').trim(),
      tipo: tipos.includes(a?.tipo) ? a.tipo : 'nino',
      edad: a?.edad == null || a?.edad === '' ? null : Number(a.edad),
      consentimiento: a?.consentimiento === true,
    }))
    .filter((a) => a.nombre);
  try {
    await ejecutar(
      `UPDATE asistente_jac SET activo = false
       WHERE encuentro_id = type::record('encuentro_jac', $eid) AND activo = true;`, { eid },
    );
    for (const a of asistentes) {
      await ejecutar(`CREATE asistente_jac CONTENT {
        encuentro_id: type::record('encuentro_jac', $eid),
        persona_id: IF string::len($persona) > 0 { type::record('persona', $persona) } ELSE { NONE },
        nombre: $nombre,
        tipo: $tipo,
        edad: $edad ?? NONE,
        consentimiento: $consentimiento,
        activo: true
      };`, {
        eid, persona: a.persona, nombre: a.nombre, tipo: a.tipo,
        edad: a.edad, consentimiento: a.consentimiento,
      });
    }
    const ninos = asistentes.filter((a) => a.tipo === 'nino').length;
    const preadolescentes = asistentes.filter((a) => a.tipo === 'preadolescente').length;
    const lideres = asistentes.filter((a) => a.tipo === 'lider').length;
    await ejecutar(
      `UPDATE type::record('encuentro_jac', $eid) SET
        participantes_ninos = $ninos,
        participantes_preadolescentes = $preadolescentes,
        lideres_iglesia = $lideres,
        estado = IF ($ninos + $preadolescentes + $lideres) > 0 AND estado != 'cancelada' { 'realizada' } ELSE { estado },
        actualizado_el = time::now();`,
      { eid, ninos, preadolescentes, lideres },
    );
    return { ok: true, asistentes: await fetchAsistentesJac(eid), ninos, preadolescentes, lideres };
  } catch (err) {
    const error = String(err?.message || 'No se pudo guardar la asistencia JAC.');
    avisarFallo('Asistencia JAC', err);
    return { ok: false, error };
  }
}

// ---------------------------------------------------------------------------
//  ESTADO Y CANCELACIÓN
// ---------------------------------------------------------------------------

export async function actualizarEstadoTallerBtf(tallerId, { estado, motivo = '', observaciones = null } = {}) {
  const tid = claveRegistro(tallerId);
  const estados = ['programada', 'realizada', 'cancelada'];
  if (!tid || !estados.includes(estado)) return { ok: false, error: 'Estado no válido.' };
  try {
    const res = await ejecutar(
      `UPDATE type::record('taller_btf', $tid) SET
        estado = $estado,
        motivo_cancelacion = IF $estado = 'cancelada' AND $motivo != NONE AND $motivo != NULL AND $motivo != '' { $motivo } ELSE { NONE },
        observaciones = IF $obs = NONE { observaciones } ELSE { $obs },
        actualizado_el = time::now()
       RETURN AFTER;`,
      { tid, estado, motivo: String(motivo || '').trim() || null, obs: observaciones },
    );
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'No se encontró el taller.' };
    return { ok: true, registro: mapearTallerBtf(fila) };
  } catch (err) {
    return { ok: false, error: String(err?.message || 'No se pudo actualizar el taller.') };
  }
}

export async function actualizarEstadoEncuentroJac(encuentroId, { estado, motivo = '', observaciones = null } = {}) {
  const eid = claveRegistro(encuentroId);
  const estados = ['programada', 'realizada', 'cancelada'];
  if (!eid || !estados.includes(estado)) return { ok: false, error: 'Estado no válido.' };
  try {
    const res = await ejecutar(
      `UPDATE type::record('encuentro_jac', $eid) SET
        estado = $estado,
        motivo_cancelacion = IF $estado = 'cancelada' AND $motivo != NONE AND $motivo != NULL AND $motivo != '' { $motivo } ELSE { NONE },
        observaciones = IF $obs = NONE { observaciones } ELSE { $obs },
        actualizado_el = time::now()
       RETURN AFTER;`,
      { eid, estado, motivo: String(motivo || '').trim() || null, obs: observaciones },
    );
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'No se encontró el encuentro.' };
    return { ok: true, registro: mapearEncuentroJac(fila) };
  } catch (err) {
    return { ok: false, error: String(err?.message || 'No se pudo actualizar el encuentro.') };
  }
}

/** Padrón de voluntariados. */
export async function fetchVoluntarios() {
  return mapearVoluntarios(comoLista(await ejecutar('SELECT * FROM voluntario WHERE activo = true ORDER BY fecha_ingreso DESC;')));
}

/** Convierte los registros crudos de voluntario en objetos del modelo. */
function mapearVoluntarios(volRaw) {
  return volRaw.map((v, idx) => {
    const sede = v.sede_nombre || '';
    return {
      _qid: String(v.id),
      id: extraerNumeroId(v.codigo, String(v.id), idx + 1),
      codigo: v.codigo || '',
      nombres: v.nombres || '',
      apellidos: v.apellidos || '',
      dni: v.numero_documento || '',
      celular: v.telefono || '',
      fechaNacimiento: isoFecha(v.fecha_nacimiento),
      edad: v.edad ?? '',
      domicilio: v.direccion || '',
      distrito: v.distrito || distritoDeSede(sede) || 'Comas',
      sedeAsignada: sede,
      sedeRegistrada: !sede || sedeConocida(sede),
      sedeEtiqueta: sede ? etiquetaSede(sede) : 'Sin sede',
      servicio: nombreServicioVisible(v.servicio || ''),
      rol: v.rol || '',
      estrategia: v.estrategia || 'Atención Fija',
      tipoVoluntariado: v.tipo_voluntariado || '',
      capacitaciones: Array.isArray(v.capacitaciones) ? v.capacitaciones : [],
      canastasRecibidas: v.canastas_recibidas ?? 0,
      fechaIngreso: isoFecha(v.fecha_ingreso),
      estado: v.estado || 'Activo',
      disponibilidad: v.disponibilidad || 'Disponibilidad estándar',
      observaciones: v.observaciones || '',
      fotoUrl: v.foto_url || '',
    };
  });
}

/** Cuántos eventos pide la precarga de sesión. */
export const LIMITE_BITACORA = 50;

/**
 * Bitácora de auditoría. Vive fuera del namespace clínico: se pide al
 * servidor, que filtra, ordena y pagina. Devuelve los eventos, el total real
 * y los recuentos por faceta.
 * @returns {Promise<{logs: object[], total: number, pagina: number, tam: number, facets: object, error?: string}>}
 */
export async function fetchBitacora({
  q = '', modulo = '', severidad = '', autor = '', desde = '', hasta = '',
  orden = 'reciente', pagina = 1, tam = 25, signal = null,
  facets = true, total = true,
} = {}) {
  try {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (modulo) params.set('modulo', modulo);
    if (severidad) params.set('severidad', severidad);
    if (autor) params.set('autor', autor);
    if (desde) params.set('desde', desde);
    if (hasta) params.set('hasta', hasta);
    if (orden) params.set('orden', orden);
    if (pagina) params.set('pagina', String(pagina));
    if (tam) params.set('tam', String(tam));
    if (!facets) params.set('facets', '0');
    if (!total) params.set('total', '0');

    const res = await fetch(`/api/auditoria?${params.toString()}`, {
      credentials: 'same-origin',
      signal: signal || undefined,
    });
    if (!res.ok) {
      return { logs: [], total: null, pagina, tam, facets: null, error: res.status === 403 ? 'permiso' : 'red' };
    }
    const datos = await res.json().catch(() => ({}));
    const logs = mapearBitacora(Array.isArray(datos.logs) ? datos.logs : []);
    const totalNum = datos.total == null ? null : Number(datos.total);
    return {
      logs,
      total: Number.isFinite(totalNum) ? totalNum : null,
      pagina: Number(datos.pagina) || pagina,
      tam: Number(datos.tam) || tam,
      facets: datos.facets && typeof datos.facets === 'object' ? datos.facets : null,
    };
  } catch (error) {
    // Una petición cancelada no es un fallo: el llamador la descartó.
    if (error?.name === 'AbortError') throw error;
    return { logs: [], total: null, pagina, tam, facets: null, error: 'red' };
  }
}

/** Asistencia de un día para la Casita del Saber: { [beneficiarioId]: 'P'|'T'|'FJ'|'FI' } */
export async function fetchAsistencia(dia = diaEnZona()) {
  return mapearAsistencia(
    comoLista(await ejecutar(
      'SELECT inscripcion_id AS iid, estado FROM asistencia_diaria WHERE dia = $dia;',
      { dia },
    )),
    (window.PDI?.BeneficiarioModel?.getAll?.() || []),
  );
}

/**
 * Filas de la jornada de una sede, con lo necesario para pintar el estado y
 * detectar conflictos. Se consulta por el nombre de la sede y no por un id
 * fijo: la jornada se elige por nombre y la relación con `sede` es la que
 * conserva el registro.
 */
export async function fetchAsistenciaJornada(dia, sedeNombre) {
  if (!dia || !sedeNombre) return [];
  const filas = comoLista(await ejecutar(
    `SELECT inscripcion_id, sede_id, estado, observacion, racion_entregada,
            actualizado_el, registrado_por_nombre
     FROM asistencia_diaria
     WHERE dia = $dia AND sede_id.nombre = $sede AND anulado != true;`,
    { dia, sede: sedeNombre },
  ));
  return filas.map(fila => ({
    inscripcionId: String(fila.inscripcion_id || ''),
    sedeId: String(fila.sede_id || ''),
    estado: fila.estado || '',
    observacion: fila.observacion || '',
    racionEntregada: Boolean(fila.racion_entregada),
    actualizadoEl: fila.actualizado_el ? String(fila.actualizado_el) : '',
    registradoPorNombre: fila.registrado_por_nombre || '',
  })).filter(fila => fila.inscripcionId);
}

/** Convierte las filas de una jornada en un mapa por inscripción. */
export function mapaJornada(filas) {
  const mapa = {};
  for (const fila of filas || []) {
    const marca = {
      estado: fila.estado || '',
      observacion: fila.observacion || '',
      actualizadoEl: fila.actualizadoEl || '',
      registradoPorNombre: fila.registradoPorNombre || '',
    };
    mapa[fila.inscripcionId] = marca;
  }
  return mapa;
}

/**
 * Guarda una jornada completa en UNA transacción.
 *
 * `cambios` es un mapa { [inscripcionId]: { estado, observacion, sedeId } }.
 * Un estado vacío anula la marca: la fila se conserva para auditoría y la app
 * la trata como "sin marcar"; volver a marcarla la reactiva. Antes de escribir
 * se compara lo que había al cargar con lo que hay ahora; si otro dispositivo
 * tocó a alguno de los alumnos que vamos a escribir, no se guarda nada y se
 * devuelven las diferencias.
 */
export async function guardarAsistenciaJornada({
  dia,
  sede,
  cambios,
  lineaBase = {},
  registradoPorNombre = '',
  forzar = false,
}) {
  const entradas = Object.entries(cambios || {});
  if (!dia || !sede || !entradas.length) {
    return { ok: false, error: 'No hay cambios que guardar.' };
  }

  try {
    // 1. Estado actual de la sede/día. Es la referencia del conflicto.
    const actuales = mapaJornada(await fetchAsistenciaJornada(dia, sede));

    if (!forzar) {
      const conflictos = [];
      for (const [inscripcionId, nuevo] of entradas) {
        const antes = lineaBase[inscripcionId] || {};
        const ahora = actuales[inscripcionId] || {};
        const mismoEstado = (antes.estado || '') === (ahora.estado || '');
        const mismoMotivo = (antes.observacion || '') === (ahora.observacion || '');
        if (!mismoEstado || !mismoMotivo) {
          conflictos.push({
            inscripcionId,
            antes: { estado: antes.estado || '', observacion: antes.observacion || '' },
            ahora: { estado: ahora.estado || '', observacion: ahora.observacion || '' },
            nuevo: { estado: nuevo.estado || '', observacion: nuevo.observacion || '' },
          });
        }
      }
      if (conflictos.length) return { ok: false, conflictos };
    }

    // 2. Una sola transacción: o se guarda la jornada entera o nada.
    const { ql, params } = construirGuardadoJornada({
      dia,
      cambios: Object.fromEntries(entradas),
      registradoPorNombre,
    });
    await ejecutar(ql, params);

    // Una jornada entera es un solo evento: no se audita niño por niño, que
    // llenaría la bitácora de ruido y volvería lenta la consulta.
    const marcas = entradas.filter(([, cambio]) => cambio.estado).length;
    // La bitácora no bloquea el guardado de la jornada: si el POST falla, la
    // cola/outbox la reintenta y la operación ya quedó confirmada.
    void auditarEvento(
      'educativo.asistencia_jornada',
      `${sede} · ${dia}`,
      `Jornada de asistencia guardada en ${sede} para ${dia}: ${marcas} de ${entradas.length} usuarios marcados.`,
      {
        modulo: 'Servicio de Acompañamiento Educativo',
        severidad: 'rutinario',
        entidad_tipo: 'jornada',
        entidad_etiqueta: `${sede} · ${dia}`,
        sede,
      },
    );

    // 3. La línea base pasa a ser lo recién guardado.
    return {
      ok: true,
      guardados: entradas.map(([inscripcionId, cambio]) => ({
        inscripcionId,
        estado: cambio.estado || '',
        observacion: cambio.estado === 'FJ' ? String(cambio.observacion || '').trim() : '',
      })),
    };
  } catch (err) {
    // El llamador muestra el aviso contextual; aquí solo se registra el
    // detalle técnico para no duplicar tostadas.
    console.error('[PDI] Fallo al guardar la jornada:', err?.message || err);
    return { ok: false, error: err?.message || 'No se pudo guardar la jornada.' };
  }
}

/** Convierte los registros crudos de asistencia en { [beneficiarioId]: estado }. */
function mapearAsistencia(raw, beneficiarios) {
  const mapa = {};
  raw.forEach(r => {
    if (!r.iid) return;
    const s = String(r.iid);
    for (const b of (beneficiarios || [])) {
      if (b._inscripcionId === s && r.estado) mapa[b.id] = r.estado;
    }
  });
  return mapa;
}

// ---------------------------------------------------------------------------
//  CRUD · Padrón de beneficiarios
// ---------------------------------------------------------------------------
/** Verifica documento duplicado y crea usuario + inscripción + apoderado + aporte. */
/**
 * Correlativo oficial del usuario: cuatro dígitos, "-IS" y el año, tal como lo
 * pide la ficha de inscripción A1 del programa (0001-IS2026). El correlativo
 * sale de la base y no del índice en memoria: la base es la que ordena, y así
 * dos altas seguidas no se pisan el número.
 */
async function correlativoUsuario() {
  const anio = new Date().getFullYear();
  const sufijo = `-IS${anio}`;
  const existentes = comoLista(await ejecutar(
    'SELECT VALUE codigo FROM persona WHERE codigo != NONE AND string::ends_with(codigo, $sufijo);',
    { sufijo },
  ));
  const mayor = existentes.reduce((max, codigo) => {
    const numero = parseInt(String(codigo).slice(0, 4), 10);
    return Number.isFinite(numero) && numero > max ? numero : max;
  }, 0);
  // Se salta cualquier código ya ocupado (incluidos los retirados): la base no
  // declara `persona.codigo` como único, así que el cálculo debe ser defensivo.
  const usados = new Set(existentes.map((codigo) => String(codigo).trim()));
  let siguiente = mayor + 1;
  let codigo = `${String(siguiente).padStart(4, '0')}${sufijo}`;
  while (usados.has(codigo)) {
    siguiente++;
    codigo = `${String(siguiente).padStart(4, '0')}${sufijo}`;
  }
  return codigo;
}

/**
 * Qué admite ahora mismo el esquema de `inscripcion`.
 *
 * El Lote 3 cambia dos cosas que el esquema todavía no tiene aplicadas: la
 * modalidad del programa ("I.E." en vez de "Institucion Educativa") y la
 * modalidad de atención, que solo existe en Casita del Saber y por tanto puede
 * quedar vacía. Para que un alta no se caiga por un detalle de esquema, se
 * escribe el valor canónico cuando el esquema lo admite y el valor anterior
 * cuando todavía no: en cuanto se aplique la migración, la app empieza a
 * guardar la forma nueva sin tocar nada más.
 */
let _esquemaInscripcion = null;

async function esquemaInscripcion() {
  if (_esquemaInscripcion) return _esquemaInscripcion;
  const [info] = await ejecutar('INFO FOR TABLE inscripcion;');
  const definiciones = info?.fields || {};
  const admitidos = (campo) => {
    const m = String(definiciones[campo] || '').match(/INSIDE\s+\[(.*?)\]/s);
    if (!m) return null;
    return m[1].split(',').map((v) => v.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  };
  _esquemaInscripcion = {
    modalidad: admitidos('modalidad'),
    tipo_atencion: admitidos('tipo_atencion'),
  };
  return _esquemaInscripcion;
}

/** La modalidad que el esquema admite hoy: la del programa si ya puede. */
async function modalidadGuardable(valor) {
  const esquema = await esquemaInscripcion();
  if (!esquema.modalidad) return valor;
  return esquema.modalidad.includes(valor) ? valor : 'Institución Educativa';
}

/** La modalidad de atención: vacía solo si el esquema ya lo permite. */
async function tipoAtencionGuardable(valor) {
  const esquema = await esquemaInscripcion();
  if (!esquema.tipo_atencion) return valor; // el campo admite vacio
  return valor || 'Atención fija';
}

/** Normaliza el padrón de retiro para las tablas autorizacion/autorizado. */
function normalizarRetiros(lista) {
  return (Array.isArray(lista) ? lista : [])
    .filter((p) => p && String(p.nombre || p.acreditado || '').trim())
    .slice(0, 3)
    .map((p, i) => ({
      nombre: String(p.nombre || p.acreditado || '').trim(),
      dni: String(p.dni || 'Por validar').trim(),
      parentesco: String(p.parentesco || 'Otro').trim(),
      telefono: String(p.telefono || '-').trim(),
      direccion: String(p.direccion || '').trim(),
      orden: i + 1,
      foto_url: p.fotoUrl || null,
    }));
}

export async function crearBeneficiario(m, actor = null) {
  const documento = (m.dni || '').trim();
  if (documento) {
    try {
      const dup = comoLista(await ejecutar(
        'SELECT id, activo FROM persona WHERE numero_documento = $doc LIMIT 1;', { doc: documento }));
      if (dup.length) {
        const persona = dup[0];
        const pid = claveRegistro(persona.id);
        const activa = comoLista(await ejecutar(
          `SELECT VALUE id FROM inscripcion
           WHERE ${F_USUARIO} = type::record('persona', $pid) AND activo = true LIMIT 1;`,
          { pid },
        ))[0] || null;
        const clase = clasificarDuplicado({ persona, inscripcionActiva: activa });
        const mensaje = clase === 'RETIRADO'
          ? `El documento ${documento} pertenece a un usuario retirado. Búscalo en el filtro «Inactivo» del padrón y usa Reactivar.`
          : clase === 'SIN_INSCRIPCION'
            ? `El documento ${documento} existe sin inscripción vigente. Un administrador debe reparar el expediente con el manifiesto de recuperación (scripts/reparar-inscripciones.mjs).`
            : `El documento ${documento} ya está registrado y activo en el Padrón.`;
        avisarFallo('DNI duplicado', mensaje);
        return null;
      }
    } catch (err) {
      return avisarFallo('Registro de usuario', err);
    }
  }

  // El codigo lo pone la base con el formato del programa. Solo se respeta el
  // que trae la ficha si ya viene en ese formato (importaciones y semillas).
  const cod = /^\d{4}-IS\d{4}$/.test(String(m.codigo || ''))
    ? String(m.codigo)
    : await correlativoUsuario();
  // La estrategia son varias: se guardan todas y `programa` sigue siendo el
  // resumen que usan los reportes y el indice unico.
  const progInscripcion = programaDesdeServicios(m.servicios, m.estrategia);
  const estrategiasInscripcion = (Array.isArray(m.estrategias) && m.estrategias.length)
    ? m.estrategias
    : estrategiasDesdePrograma(progInscripcion);
  const tipoDoc = !documento
    ? 'Sin Documento'
    : tipoDocumentoCanonico(m.tipoDocumento, true);
  const params = {
    cod,
    nom: (m.nombres || '').trim(),
    ape: (m.apellidos || '').trim(),
    doc: documento || 'Sin DNI-' + Date.now(),
    tipoDoc,
    fnac: m.fechaNacimiento || new Date().toISOString().slice(0, 10),
    sexo: (m.sexo || 'M').toUpperCase().includes('F') ? 'F' : 'M',
    dir: m.direccion || '',
    ref: m.referencia || null,
    dist: ['Comas', 'Carabayllo'].includes(m.distrito) ? m.distrito : 'Comas',
    tel: m.telefono || null,
    tel2: (m.telefonoAlt && m.telefonoAlt !== '-') ? m.telefonoAlt : null,
    niv: m.nivelEducativo || 'Inicial',
    // El grado se elige de la lista del nivel: si no hay, se guarda vacio en
    // vez de inventar "Inicial 4 años", que ensuciaba los reportes.
    grado: m.grado || '',
    seg: seguroUiADb(m.seguro),
    prog: progInscripcion,
    estrategias: estrategiasInscripcion,
    mod: modalidadUiADb(m.modalidad),
    periodo: new Date().getFullYear(),
    estado: ['Activo', 'Inactivo', 'Graduado', 'Trasladado', 'Retirado'].includes(m.estado) ? m.estado : 'Activo',
    facilitadora: m.facilitadora ? String(m.facilitadora).trim() : null,
    derivadoAsp: Boolean(m.derivadoAsp),
    inscribePersona: m.personaInscribe || null,
  };

  try {
    // 0) La inscripción exige una sede real: sin sede en la nube no se inscribe.
    const sedeFound = comoLista(await ejecutar(
      'SELECT id, distrito FROM sede WHERE nombre = $sedeNom LIMIT 1;', {
      sedeNom: m.sede || '',
    }));
    if (!sedeFound.length) {
      return avisarFallo('Registro de usuario', `La sede "${m.sede || '(vacío)'}" no existe en la nube. Créala en el Directorio Territorial primero.`) === null ? null : null;
    }
    params.sid = claveRegistro(sedeFound[0].id);
    // El distrito operativo sale de la sede, no de lo que haya quedado escrito
    // a mano en la ficha. Si la sede no lo trae, se conserva el valor previo.
    params.dist = sedeFound[0].distrito || params.dist;

    // 0.1) Salud y educación: el centro de salud y la I.E. son registros de
    //      institucion. Se crean o reutilizan antes de la transacción para no
    //      dejar el alta a medias si el nombre no se puede guardar.
    const centroNombre = String(m.centroSalud || '').trim();
    if (centroNombre) {
      params.centroId = await asegurarInstitucion(centroNombre, 'Centro de Salud', params.dist) || '';
      if (!params.centroId) return null;
    }
    const colegioNombre = String(m.colegio || '').trim();
    if (colegioNombre) {
      params.colegioId = await asegurarInstitucion(colegioNombre, 'Institucion Educativa', params.dist) || '';
      if (!params.colegioId) return null;
    }
    params.centroId = params.centroId || '';
    params.colegioId = params.colegioId || '';
    // La alergia no es un campo de la persona: es un registro propio con tipo
    // y gravedad. "Ninguna" no genera ninguno.
    params.algDesc = descripcionAlergia(m.alergia?.descripcion ?? m.alergias);
    params.algTipo = tipoAlergiaCanonico(m.alergia?.tipo);
    params.algSev = severidadAlergiaCanonico(m.alergia?.severidad);
    // La modalidad de atencion solo existe en Casita del Saber; en los demas
    // servicios se guarda vacia, como en la ficha del programa.
    params.tipoAtencion = String(m.tipoAtencion || '').trim() || null;
    params.tipoAtencionGuardable = await tipoAtencionGuardable(params.tipoAtencion);
    params.modalidadGuardable = await modalidadGuardable(modalidadUiADb(m.modalidad));

    // 1) Apoderado: se crea (o reutiliza) ANTES de la transacción, porque los
    //    consentimientos lo requieren como firmante.
    const nomAp = (m.apoderado || '').trim();
    let cuiId = null;
    if (nomAp) {
      cuiId = await asegurarPersonaCuidador({
        nombres: nomAp,
        documento: m.apoderadoDni || '',
        parentesco: m.parentesco || 'Madre',
        sexo: m.sexoApoderado || '',
      });
      if (!cuiId) return avisarFallo('Registro de usuario', 'No se pudo registrar al apoderado (revisa su DNI).') === null ? null : null;
    }

    // 2) Transacción: usuario + inscripción + vínculo + consentimiento + aporte.
    const pct = pctDesdeExoneracion(m.exoneracionAporte);
    const hb = m.hb != null && m.hb !== '' && !isNaN(Number(m.hb)) ? Number(m.hb) : null;
    const retiros = normalizarRetiros(m.retiroPadron);

    const res = await ejecutar(`
      LET $sede = type::record('sede', $sid);
      LET $usuario = array::first((CREATE persona CONTENT {
        tipo_documento: $tipoDoc, codigo: $cod,
        nombres: $nom, apellidos: $ape, numero_documento: $doc,
        fecha_nacimiento: type::datetime($fnac), sexo: $sexo,
        direccion: $dir, referencia: $ref ?? NONE, distrito: $dist,
        telefono: $tel ?? NONE, telefono_alt: $tel2 ?? NONE,
        nivel_educativo: $niv, grado: $grado,
        esquema_salud: $seg,
        centro_salud: IF string::len($centroId) > 0 { type::record('institucion', $centroId) } ELSE { NONE },
        institucion_origen: IF string::len($colegioId) > 0 { type::record('institucion', $colegioId) } ELSE { NONE },
        foto_url: $foto ?? NONE,
        activo: true
      } RETURN VALUE id));
      IF string::len($algDesc) > 0 {
        CREATE alergia CONTENT {
          persona_id: $usuario, tipo: $algTipo, severidad: $algSev,
          descripcion: $algDesc, activo: true
        };
      };
      LET $ins = array::first((CREATE inscripcion CONTENT {
        ${F_USUARIO}: $usuario, sede_id: $sede,
        periodo: $periodo, programa: $prog, estrategias: $estrategias,
        modalidad: $modalidadGuardable,
        tipo_atencion: $tipoAtencionGuardable ?? NONE, estado: $estado,
        facilitadora_nombre: $facilitadora ?? NONE,
        derivado_asp: $derivadoAsp ?? false,
        persona_inscribe: $inscribePersona ?? NONE,
        creado_por_id: $actorId ?? NONE,
        creado_por_nombre: $actorNombre ?? NONE,
        creado_por_rol: $actorRol ?? NONE,
        actualizado_por_id: $actorId ?? NONE,
        actualizado_por_nombre: $actorNombre ?? NONE,
        actualizado_por_rol: $actorRol ?? NONE,
        activo: true
      } RETURN VALUE id));
      IF string::len($cuiId) > 0 {
        CREATE ${T_VINCULO} CONTENT {
          ${F_MENOR}: $usuario, cuidador_id: type::record('persona', $cuiId),
          parentesco: $par, rol_vinculo: 'Responsable', ${F_VIVE_CON}: true
        };
        CREATE consentimiento CONTENT {
          ${F_USUARIO}: $usuario, ${F_FIRMANTE}: type::record('persona', $cuiId),
          periodo: $periodo,
          eval_social: $cEval, uso_fotografia: $cFoto,
          recaudacion_fondos: $cFondos, flujo_transfronterizo: $cFlujo,
          firmado: true
        };
      };
      CREATE aporte CONTENT {
        inscripcion_id: $ins,
        periodo: $periodo,
        mes: $mes,
        pct_exoneracion: $pct,
        exonerado: IF $pct = 100 { true } ELSE { false },
        monto_simbolico: 0f,
        fecha_pago: NONE
      };
      IF array::len($retiros) > 0 {
        LET $autRetiro = array::first((CREATE autorizacion_salida CONTENT {
          inscripcion_id: $ins, solo: false
        } RETURN VALUE id));
        FOR $personaRetiro IN $retiros {
          CREATE autorizado_salida CONTENT {
            autorizacion_id: $autRetiro,
            nombre_completo: $personaRetiro.nombre,
            dni: $personaRetiro.dni,
            parentesco: $personaRetiro.parentesco,
            telefono: $personaRetiro.telefono,
            direccion: $personaRetiro.direccion,
            orden: $personaRetiro.orden,
            foto_url: $personaRetiro.foto_url ?? NONE
          };
        };
      };
      IF string::len($hbStr) > 0 {
        CREATE tamizaje_hemoglobina CONTENT {
          ${F_USUARIO}: $usuario, sede_id: $sede,
          inscripcion_id: $ins,
          resultado: $res,
          hb_valor: type::decimal($hbStr), hb_ajustada: type::decimal($hbStr),
          msnm: 150, activo: true
        };
      };
      RETURN { usuario: $usuario, ins: $ins };
    `, {
      ...params,
      foto: m.fotoUrl || null,
      cuiId: cuiId ? claveRegistro(cuiId) : '',
      par: normalizarParentesco(m.parentesco || 'Otro'),
      cEval: m.consentimientos?.evaluacionSocial ?? true,
      cFoto: m.consentimientos?.usoFotografia ?? true,
      cFondos: m.consentimientos?.gestionDonaciones ?? true,
      cFlujo: m.consentimientos?.flujoTransfronterizo ?? true,
      mes: new Date().getMonth() + 1,
      pct,
      retiros,
      res: resultadoDesdeAnemia(m.anemia),
      hbStr: hb != null ? String(hb) : '',
      ...camposActor(actor),
    });

    const lista = comoLista(res);
    const paquete = lista.find(x => x && typeof x === 'object' && (x.usuario || x.ins)) || null;
    return { ok: true, personaId: paquete?.usuario ?? null, codigo: cod };
  } catch (err) {
    return avisarFallo('Registro de usuario', err);
  }
}

/**
 * Registra una nueva prueba de hemoglobina en el historial del usuario.
 * Append-only: no toca ni anula tamizajes previos; el vigente siempre es el de
 * fecha mas reciente con activo = true. El resultado (semáforo MINSA) lo
 * calcula la vista con AnemiaCalculator antes de llamar aqui; si no viene, se
 * deduce del diagnostico con el mismo mapeo que usa el alta inicial.
 */
export async function crearTamizaje(m) {
  try {
    const hoy = new Date();
    const fechaHoy = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    // Los ids crudos llegan como 'tabla:id' o ':id'; la base quiere el sufijo.
    const pid = claveRegistro(m._personaId);
    const insId = m._inscripcionId ? claveRegistro(m._inscripcionId) : '';
    const sedId = m._sedeRawId ? claveRegistro(m._sedeRawId) : '';
    const res = await ejecutar(`
      CREATE tamizaje_hemoglobina CONTENT {
        ${F_USUARIO}: type::record('persona', $pid),
        inscripcion_id: IF string::len($insId) > 0 { type::record('inscripcion', $insId) } ELSE { NONE },
        sede_id: IF string::len($sedId) > 0 { type::record('sede', $sedId) } ELSE { NONE },
        fecha_tamizaje: type::datetime($fecha),
        resultado: $res,
        hb_valor: type::decimal($hbStr), hb_ajustada: type::decimal($hbStr),
        peso_kg: IF string::len($pesoStr) > 0 { type::decimal($pesoStr) } ELSE { NONE },
        talla_cm: IF string::len($tallaStr) > 0 { type::decimal($tallaStr) } ELSE { NONE },
        msnm: 150, activo: true
      } RETURN AFTER;`, {
      pid,
      insId,
      sedId,
      fecha: (m.fecha || fechaHoy) + 'T12:00:00Z',
      res: AnemiaCalculator.resultadoDb(m.resultado) || resultadoDesdeAnemia(m.anemia),
      hbStr: String(m.hb),
      pesoStr: m.peso != null && m.peso !== '' ? String(m.peso) : '',
      tallaStr: m.talla != null && m.talla !== '' ? String(m.talla) : '',
    });
    // El id canonico viaja de vuelta para que la fila optimista pueda ofrecer
    // "Desactivar esta prueba" sin esperar a la siguiente hidratacion.
    const creado = comoLista(res)[0];
    if (!creado) return false;
    return creado.id ? String(creado.id) : true;
  } catch (err) {
    avisarFallo('Registro de tamizaje', err);
    return null;
  }
}

/**
 * Actualiza la antropometría del tamizaje vigente desde el expediente. No
 * crea historial nuevo: corrige la medición que se está viendo. Los campos
 * vacíos conservan el valor anterior.
 */
export async function actualizarTamizaje(tamId, m) {
  const tid = claveRegistro(tamId);
  if (!tid) return false;

  const campos = [];
  const params = { tid };
  if (m.peso !== null && m.peso !== undefined && m.peso !== '') {
    campos.push('peso_kg = type::decimal($peso)');
    params.peso = String(m.peso);
  }
  if (m.talla !== null && m.talla !== undefined && m.talla !== '') {
    campos.push('talla_cm = type::decimal($talla)');
    params.talla = String(m.talla);
  }
  if (m.hb !== null && m.hb !== undefined && m.hb !== '') {
    campos.push('hb_valor = type::decimal($hb)', 'hb_ajustada = type::decimal($hb)');
    params.hb = String(m.hb);
  }
  if (m.anemia || m.resultado) {
    campos.push('resultado = $res');
    params.res = AnemiaCalculator.resultadoDb(m.resultado) || resultadoDesdeAnemia(m.anemia);
  }
  if (!campos.length) return true;

  try {
    const res = await ejecutar(
      `UPDATE type::record('tamizaje_hemoglobina', $tid) SET ${campos.join(', ')} RETURN AFTER;`,
      params,
    );
    return comoLista(res).length > 0;
  } catch (err) {
    avisarFallo('Actualización de antropometría', err);
    return false;
  }
}

/**
 * Desactiva un tamizaje (soft delete: activo = false). Solo toca el campo que
 * el esquema en la nube ya conoce; el motivo de la desactivacion es un dato de
 * auditoria y como tal queda registrado en bitacora_auditoria, no aqui.
 * La lista de tamizajes de SQL_PADRON filtra activo = true, asi que la prueba
 * desaparece del historial en la proxima hidratacion.
 */
export async function desactivarTamizaje(tamId) {
  try {
    const tid = claveRegistro(tamId);
    if (!tid) return false;
    const res = await ejecutar(
      `UPDATE tamizaje_hemoglobina SET activo = false
       WHERE id = type::record('tamizaje_hemoglobina', $tid)
       RETURN AFTER;`,
      { tid },
    );
    // El UPDATE no lanza error si no coincide ninguna fila: SurrealDB responde
    // con una lista vacía y el registro queda activo en la nube. Sin esta
    // comprobación, la vista creía que la desactivación había triunfado y la
    // prueba "resucitaba" al recargar la página.
    if (!comoLista(res).length) {
      avisarFallo('Desactivación de tamizaje', 'No se encontró la prueba en la base de datos. Recargue la página e intente de nuevo.');
      return false;
    }
    return true;
  } catch (err) {
    return avisarFallo('Desactivación de tamizaje', err) !== null;
  }
}

/** Normaliza el sexo explícito de la ficha; devuelve '' si no viene. */
function normalizarSexoPersona(sexo) {
  const s = String(sexo || '').trim().toLowerCase();
  if (s === 'f' || s === 'femenino' || s === 'mujer') return 'F';
  if (s === 'm' || s === 'masculino' || s === 'hombre' || s === 'varon' || s === 'varón') return 'M';
  return '';
}

/** Crea al apoderado si no existe (DNI único) y devuelve su record id completo. */
async function asegurarPersonaCuidador(apoderado) {
  try {
    const sexoExplicito = normalizarSexoPersona(apoderado.sexo);
    const esVaron = /padre|abuelo|tio|tío|padrastro|padrasto/i.test(apoderado.parentesco || '');
    // Si la llamada no trae sexo (flujos antiguos), se conserva la inferencia
    // por parentesco. La ficha nueva lo exige y manda el valor explícito.
    const sexo = sexoExplicito || (esVaron ? 'M' : 'F');
    if (apoderado.documento) {
      const found = comoLista(await ejecutar(
        'SELECT id FROM persona WHERE numero_documento = $doc LIMIT 1;', { doc: apoderado.documento }));
      if (found.length) {
        const id = String(found[0].id);
        // El documento identifica a la persona, pero el nombre puede haberse
        // corregido en el expediente. Se actualiza sin tocar el resto.
        const partes = String(apoderado.nombres || '').trim().split(/\s+/).filter(Boolean);
        const nom = partes[0] || '';
        const ape = partes.slice(1).join(' ');
        const campos = [];
        const params = { rid: id };
        if (nom) { campos.push('nombres = $nom'); params.nom = nom; }
        if (ape) { campos.push('apellidos = $ape'); params.ape = ape; }
        if (sexoExplicito) { campos.push('sexo = $sexo'); params.sexo = sexo; }
        if (campos.length) {
          await ejecutar(
            `UPDATE type::record($rid) SET ${campos.join(', ')};`,
            params,
          );
        }
        return id;
      }
    }
    // La ficha guarda al apoderado como un solo nombre completo: se reparte en
    // nombres/apellidos (el esquema de la nube exige ambos no vacíos).
    const partes = String(apoderado.nombres || 'Apoderado').trim().split(/\s+/);
    const nom = partes[0] || 'Apoderado';
    const ape = partes.slice(1).join(' ') || 'No registrado';
    const doc = apoderado.documento || 'Sin DNI-' + Date.now();
    const res = await ejecutar(`CREATE persona CONTENT {
      tipo_documento: $tipoDoc,
      codigo: $cod,
      nombres: $nom,
      apellidos: $ape,
      numero_documento: $doc,
      fecha_nacimiento: type::datetime('1991-01-01'),
      sexo: $sexo,
      direccion: '', distrito: 'Comas',
      activo: true
    } RETURN VALUE id;`, {
      tipoDoc: doc.startsWith('Sin DNI') ? 'Sin Documento' : 'DNI',
      cod: 'APO-' + Date.now(),
      nom,
      ape,
      doc,
      sexo,
    });
    const lista = comoLista(res);
    return lista.length ? 'persona:' + claveRegistro(lista[0].id ?? lista[0]) : null;
  } catch (err) {
    return avisarFallo('Registro del apoderado', err) === null ? null : null;
  }
}

/** Crea o reutiliza una institución por nombre y tipo; devuelve su id corto. */
async function asegurarInstitucion(nombre, tipo, distrito) {
  const limpio = String(nombre || '').trim();
  if (!limpio) return null;
  try {
    const found = comoLista(await ejecutar(
      'SELECT id FROM institucion WHERE nombre = $nombre AND tipo = $tipo LIMIT 1;',
      { nombre: limpio, tipo },
    ));
    if (found.length) return claveRegistro(found[0].id);

    const res = await ejecutar(`CREATE institucion CONTENT {
      nombre: $nombre, tipo: $tipo, distrito: $distrito, activo: true
    } RETURN VALUE id;`, {
      nombre: limpio,
      tipo,
      distrito: ['Comas', 'Carabayllo', 'Otro'].includes(distrito) ? distrito : 'Comas',
    });
    const lista = comoLista(res);
    return lista.length ? claveRegistro(lista[0].id ?? lista[0]) : null;
  } catch (err) {
    avisarFallo('Registro de institución', err);
    return null;
  }
}

/**
 * Guarda la alergia de una persona. El modelo es una sola alergia vigente:
 * si el registro venía con más de una (importación o edición a mano), se
 * conserva la de mayor gravedad y las demás quedan dadas de baja. Sin
 * alergia (descripción vacía o "Ninguna") se da de baja, nunca se borra: la
 * Ley 29733 prohibe borrar datos de salud de los usuarios.
 */
async function guardarAlergia(personaId, entrada, motivo) {
  const descripcion = descripcionAlergia(entrada?.descripcion);
  const tipo = tipoAlergiaCanonico(entrada?.tipo);
  const severidad = severidadAlergiaCanonico(entrada?.severidad);
  try {
    const registros = comoLista(await ejecutar(
      "SELECT * FROM alergia WHERE persona_id = type::record('persona', $pid);",
      { pid: personaId },
    ));
    const vigentes = (registros || []).filter((r) => r && r.activo !== false);
    if (!descripcion) {
      for (const registro of vigentes) {
        await ejecutar(
          'UPDATE type::record($rid) SET activo = false, fecha_baja = time::now(), motivo_baja = $motivo;',
          { rid: String(registro.id), motivo: motivo || 'Sin alergia registrada' },
        );
      }
      return true;
    }
    // Una alergia a medias (sin tipo o sin gravedad) no se registra: no sirve
    // para decidir en una urgencia y ensucia el padrón.
    if (!tipo || !severidad) return false;
    const principal = alergiaPrincipal(vigentes);
    if (principal) {
      await ejecutar(
        'UPDATE type::record($rid) SET tipo = $tipo, severidad = $sev, descripcion = $desc, activo = true, fecha_baja = NONE, motivo_baja = NONE;',
        { rid: String(principal.id), tipo, sev: severidad, desc: descripcion },
      );
      for (const registro of vigentes) {
        if (String(registro.id) === String(principal.id)) continue;
        await ejecutar(
          'UPDATE type::record($rid) SET activo = false, fecha_baja = time::now(), motivo_baja = $motivo;',
          { rid: String(registro.id), motivo: 'Consolidado: se conserva la alergia mas grave' },
        );
      }
    } else {
      await ejecutar(
        "CREATE alergia CONTENT { persona_id: type::record('persona', $pid), tipo: $tipo, severidad: $sev, descripcion: $desc, activo: true };",
        { pid: personaId, tipo, sev: severidad, desc: descripcion },
      );
    }
    return true;
  } catch (err) {
    avisarFallo('Registro de alergia', err);
    return false;
  }
}

/** Actualiza los datos del usuario que la UI edita (expediente / servicios). */
export async function actualizarBeneficiario(b) {
  const pid = claveRegistro(b._personaId);
  if (!pid) return false;
  try {
    // Un solo viaje de ida al cuidador (si la ficha trae apoderado).
    let cuiId = '';
    const nomAp = (b.apoderado || '').trim();
    if (nomAp) {
      const creado = await asegurarPersonaCuidador({
        nombres: nomAp,
        apellidos: '',
        documento: b.apoderadoDni || '',
        parentesco: b.parentesco || 'Madre',
        sexo: b.sexoApoderado || '',
      });
      cuiId = claveRegistro(creado);
    }

    // El distrito operativo se deriva de la sede elegida. Si la sede no existe
    // en el Directorio Territorial, se conserva el distrito de la ficha.
    const sedeNom = (b.sede || '').trim();
    let distrito = ['Comas', 'Carabayllo'].includes(b.distrito) ? b.distrito : 'Comas';
    if (sedeNom) {
      const sedeFound = comoLista(await ejecutar(
        'SELECT distrito FROM sede WHERE nombre = $sedeNom LIMIT 1;', { sedeNom }));
      if (sedeFound.length) distrito = sedeFound[0].distrito || distrito;
    }

    // Salud y educación: se crean o reutilizan las instituciones antes de
    // actualizar la persona, para que el expediente no pierda estos datos.
    let centroId = '';
    const centroNombre = String(b.centroSalud || '').trim();
    if (centroNombre) {
      centroId = await asegurarInstitucion(centroNombre, 'Centro de Salud', distrito) || '';
      if (!centroId) return false;
    }
    let colegioId = '';
    const colegioNombre = String(b.colegio || '').trim();
    if (colegioNombre) {
      colegioId = await asegurarInstitucion(colegioNombre, 'Institucion Educativa', distrito) || '';
      if (!colegioId) return false;
    }

    // Personas autorizadas para el retiro: se reemplazan en bloque para que
    // el orden y las fotos queden iguales a lo que muestra el expediente.
    const retiros = normalizarRetiros(b.retiroPadron);

    // Todo lo demás en UNA sola ida y vuelta: persona + vínculo + inscripción.
    await ejecutar(`
      LET $usuario = type::record('persona', $pid);
      UPDATE $usuario SET
        nombres = $nom, apellidos = $ape, sexo = $sexo,
        direccion = $dir, referencia = $ref ?? NONE,
        telefono = $tel ?? NONE, telefono_alt = $tel2 ?? NONE,
        nivel_educativo = $niv, grado = $grado ?? NONE,
        esquema_salud = $seg, distrito = $dist, foto_url = $foto ?? NONE,
        tipo_documento = $tipoDoc,
        centro_salud = IF string::len($centroId) > 0 { type::record('institucion', $centroId) } ELSE { NONE },
        institucion_origen = IF string::len($colegioId) > 0 { type::record('institucion', $colegioId) } ELSE { NONE };
      IF string::len($cuiId) = 0 {
        DELETE ${T_VINCULO} WHERE ${F_MENOR} = $usuario;
      };
      IF string::len($cuiId) > 0 {
        DELETE ${T_VINCULO} WHERE ${F_MENOR} = $usuario;
        CREATE ${T_VINCULO} CONTENT {
          ${F_MENOR}: $usuario, cuidador_id: type::record('persona', $cuiId),
          parentesco: $par, rol_vinculo: 'Responsable', ${F_VIVE_CON}: true
        };
      };
      UPDATE inscripcion SET
        programa = $prog, estrategias = $estrategias, estado = $estado,
        modalidad = $modalidadGuardable,
        tipo_atencion = $tipoAtencionGuardable ?? NONE,
        actualizado_por_id = $actorId ?? NONE,
        actualizado_por_nombre = $actorNombre ?? NONE,
        actualizado_por_rol = $actorRol ?? NONE
      WHERE ${F_USUARIO} = $usuario AND activo = true;
      IF string::len($fnac) > 0 {
        UPDATE $usuario SET fecha_nacimiento = type::datetime($fnac);
      };
      // La sede elegida en el desplegable reemplaza la inscripcion actual; si
      // el nombre no existe en el Directorio Territorial se queda como estaba.
      IF string::len($sedeNom) > 0 {
        LET $nuevaSede = (SELECT VALUE id FROM sede WHERE nombre = $sedeNom LIMIT 1)[0];
        IF $nuevaSede != NONE {
          UPDATE inscripcion SET sede_id = $nuevaSede WHERE ${F_USUARIO} = $usuario AND activo = true;
        };
      };
      // La escala de exoneración vive en el último aporte del usuario, igual
      // que la lee el padrón. Si el usuario no tiene ningún aporte (importados
      // o registros antiguos), se crea uno: antes el UPDATE no encontraba fila
      // y el cambio se perdía en silencio.
      IF string::len($exon) > 0 {
        LET $ins = (SELECT VALUE id FROM inscripcion WHERE ${F_USUARIO} = $usuario AND activo = true LIMIT 1)[0];
        LET $aporteUltimo = (SELECT VALUE id FROM aporte WHERE inscripcion_id = $ins ORDER BY periodo DESC, mes DESC LIMIT 1)[0];
        IF $aporteUltimo != NONE {
          UPDATE $aporteUltimo SET
            pct_exoneracion = $pctAporte,
            exonerado = IF $pctAporte = 100 { true } ELSE { false };
        } ELSE IF $ins != NONE {
          CREATE aporte CONTENT {
            inscripcion_id: $ins,
            periodo: $periodoAporte,
            mes: $mesAporte,
            pct_exoneracion: $pctAporte,
            exonerado: IF $pctAporte = 100 { true } ELSE { false },
            monto_simbolico: 0f,
            fecha_pago: NONE
          };
        };
      };
      // Personas autorizadas para el retiro. Se guardan en autorizado_salida
      // colgando de una autorizacion_salida por inscripcion.
      LET $insRetiro = (SELECT VALUE id FROM inscripcion WHERE ${F_USUARIO} = $usuario AND activo = true LIMIT 1)[0];
      IF $insRetiro != NONE {
        LET $autRetiro = (SELECT VALUE id FROM autorizacion_salida WHERE inscripcion_id = $insRetiro LIMIT 1)[0];
        IF $autRetiro = NONE {
          CREATE autorizacion_salida CONTENT { inscripcion_id: $insRetiro, solo: false };
        };
        LET $autRetiroId = (SELECT VALUE id FROM autorizacion_salida WHERE inscripcion_id = $insRetiro LIMIT 1)[0];
        DELETE autorizado_salida WHERE autorizacion_id = $autRetiroId;
        FOR $personaRetiro IN $retiros {
          CREATE autorizado_salida CONTENT {
            autorizacion_id: $autRetiroId,
            nombre_completo: $personaRetiro.nombre,
            dni: $personaRetiro.dni,
            parentesco: $personaRetiro.parentesco,
            telefono: $personaRetiro.telefono,
            direccion: $personaRetiro.direccion,
            orden: $personaRetiro.orden,
            foto_url: $personaRetiro.foto_url ?? NONE
          };
        };
      };`, {
      pid, cuiId,
      ...camposActor(b._actor),
      periodoAporte: new Date().getFullYear(),
      mesAporte: new Date().getMonth() + 1,
      nom: b.nombres, ape: b.apellidos,
      sexo: (b.sexo || 'M').toUpperCase().includes('F') ? 'F' : 'M',
      tipoDoc: tipoDocumentoCanonico(b.tipoDocumento, Boolean(b.dni)),
      centroId: centroId || '',
      colegioId: colegioId || '',
      fnac: b.fechaNacimiento || '',
      dist: distrito,
      sedeNom,
      exon: b.exoneracionAporte || '',
      pctAporte: pctDesdeExoneracion(b.exoneracionAporte),
      mod: modalidadUiADb(b.modalidad),
      modalidadGuardable: await modalidadGuardable(modalidadUiADb(b.modalidad)),
      // La modalidad de atencion solo existe en Casita del Saber: si la
      // inscripcion deja de ser de Casita, el dato se vacia.
      tipoAtencionGuardable: await tipoAtencionGuardable(
        (b.estrategias || []).includes('Casita del Saber') || b.estrategia === 'Casita del Saber'
          ? (b.tipoAtencion || 'Atención fija')
          : null,
      ),
      foto: b.fotoUrl || null,
      dir: b.direccion || '', ref: b.referencia || '',
      tel: b.telefono || null, tel2: b.telefonoAlt || null,
      niv: b.nivelEducativo || 'Inicial', grado: b.grado || '',
      seg: seguroUiADb(b.seguro),
      par: normalizarParentesco(b.parentesco || 'Otro'),
      prog: programaDesdeServicios(b.servicios, b.estrategia),
      estrategias: (Array.isArray(b.estrategias) && b.estrategias.length)
        ? b.estrategias
        : estrategiasDesdePrograma(programaDesdeServicios(b.servicios, b.estrategia)),
      estado: b.estado || 'Activo',
      retiros,
    });

    // La alergia se guarda aparte, en su propia tabla. Si la vista no trae
    // el dato (flujos que no tocan salud) no se toca lo que ya está escrito.
    if (b.alergia && typeof b.alergia === 'object') {
      const alergiaOk = await guardarAlergia(pid, b.alergia, b.alergiaMotivo);
      if (!alergiaOk) return false;
    }
    return true;
  } catch (err) {
    return avisarFallo('Actualización de expediente', err) !== null ? false : false;
  }
}

/**
 * Resuelve el id canónico de la persona a partir del beneficiario de la vista.
 * Se opera por id, no por `codigo`: el código no es único en la base y una
 * baja por código desactivaba también a cualquier otra persona que lo
 * compartiera (12 → 10 registros en el Informe 13).
 */
async function resolverPersonaId(b) {
  const directo = claveRegistro(b?._personaId);
  if (directo) return directo;
  const codigo = String(b?.codigo || '').trim();
  if (!codigo) return '';
  try {
    const fila = comoLista(await ejecutar(
      'SELECT VALUE id FROM persona WHERE codigo = $codigo LIMIT 1;', { codigo }))[0];
    return claveRegistro(fila);
  } catch (err) {
    avisarFallo('Baja del usuario', err);
    return '';
  }
}

/**
 * Cuenta lo que la baja va a tocar, consultando la nube: casos activos
 * (incluidos los cerrados), solicitudes de fase pendientes y evaluaciones en
 * revisión. Devuelve null si no se pudo verificar: la vista no debe inventar
 * un cero cuando el dato falta.
 */
export async function resumenBajaUsuario(b) {
  const pid = await resolverPersonaId(b);
  if (!pid) return null;
  try {
    const fila = comoLista(await ejecutar(`
      SELECT
        array::len((SELECT VALUE id FROM caso_social
          WHERE ${F_CASO} = type::record('persona', $pid) AND activo = true)) AS casos,
        array::len((SELECT VALUE id FROM solicitud_caso
          WHERE estado = 'pendiente' AND activo = true
            AND caso_id IN (SELECT VALUE id FROM caso_social
              WHERE ${F_CASO} = type::record('persona', $pid) AND activo = true))) AS solicitudes,
        array::len((SELECT VALUE id FROM evaluacion_socioeconomica
          WHERE estado = 'enviada' AND activo = true
            AND (caso_id IN (SELECT VALUE id FROM caso_social
              WHERE ${F_CASO} = type::record('persona', $pid) AND activo = true)
              OR persona_id = type::record('persona', $pid)))) AS evaluaciones
      FROM type::record('persona', $pid);`, { pid }))[0];
    return {
      casos: Number(fila?.casos || 0),
      solicitudes: Number(fila?.solicitudes || 0),
      evaluaciones: Number(fila?.evaluaciones || 0),
    };
  } catch (err) {
    avisarFallo('Resumen de baja del usuario', err);
    return null;
  }
}

/** Baja del padrón: la Ley 29733 prohibe borrado físico; se retira con baja lógica. */
export async function darBajaBeneficiario(b, motivo = 'Baja administrativa') {
  if (!b) return false;

  const pid = await resolverPersonaId(b);
  if (!pid) return false;

  try {
    await ejecutar(`
      LET $usuario = type::record('persona', $pid);
      LET $baja = (UPDATE inscripcion SET
        activo = false, estado = 'Inactivo',
        motivo_baja = $motivo, fecha_baja = time::now(),
        dado_baja_por_id = $actorId ?? NONE,
        dado_baja_por_nombre = $actorNombre ?? NONE,
        dado_baja_por_rol = $actorRol ?? NONE
      WHERE ${F_USUARIO} = $usuario AND activo = true RETURN AFTER);
      IF array::len($baja) = 0 {
        THROW 'No hay inscripcion activa para esta persona: la baja no se aplico.';
      };
      LET $casos = (SELECT VALUE id FROM caso_social
        WHERE ${F_CASO} = $usuario AND activo = true);
      UPDATE solicitud_caso SET
        estado = 'rechazada',
        fecha_resolucion = time::now(),
        resuelto_por = $actorNombre ?? 'Sistema',
        cargo_resuelve = $actorRol ?? 'Baja de usuario',
        comentario_resolucion = 'Cancelada por baja del usuario.'
      WHERE estado = 'pendiente' AND activo = true AND caso_id IN $casos;
      UPDATE evaluacion_socioeconomica SET
        estado = 'rechazada',
        aprobado_el = time::now(),
        aprobado_por = $actorNombre ?? 'Sistema',
        comentario_resolucion = 'Cancelada por baja del usuario.'
      WHERE estado = 'enviada' AND activo = true
        AND (caso_id IN $casos OR persona_id = $usuario);
      UPDATE caso_social SET activo = false WHERE id IN $casos;
      UPDATE $usuario SET activo = false;`, {
      pid, motivo, ...camposActor(b._actor),
    });
    return true;
  } catch (err) {
    return avisarFallo('Baja del usuario', err) !== null ? false : false;
  }
}

/**
 * Reactiva a un usuario retirado. Vuelve siempre a `Activo`: el vocabulario
 * operativo es Activo / Inactivo / Retirado, y la baja no conserva el estado
 * anterior. La inscripción se enciende otra vez para que el usuario recupere
 * su sede y su servicio; la vista valida antes que ambos sigan operativos.
 */
export async function reactivarBeneficiario(b, motivo = 'Reactivación administrativa', datos = null) {
  // Igual que la baja: el id canónico manda. El código no es único y puede
  // reactivar a otra persona con el mismo código.
  let pid = claveRegistro(b?._personaId);
  if (!pid) {
    const codigo = String(b?.codigo || '').trim();
    if (!codigo) return false;
    try {
      const fila = comoLista(await ejecutar(
        'SELECT VALUE id FROM persona WHERE codigo = $codigo LIMIT 1;', { codigo }))[0];
      pid = claveRegistro(fila);
    } catch (err) {
      return avisarFallo('Reactivación del usuario', err) !== null ? false : false;
    }
  }
  if (!pid) return false;

  const sedeId = datos?.sedeId ? claveRegistro(datos.sedeId) : null;
  const programa = datos?.programa || null;
  const modalidad = datos?.modalidad || null;
  const estrategias = Array.isArray(datos?.estrategias) && datos.estrategias.length
    ? datos.estrategias
    : (programa ? estrategiasDesdePrograma(programa) : null);
  const periodo = Number(datos?.periodo) || new Date().getFullYear();

  try {
    await ejecutar(`
      LET $usuario = type::record('persona', $pid);
      LET $rea = (UPDATE inscripcion SET
        activo = true, estado = 'Activo',
        fecha_reactivacion = time::now(),
        motivo_reactivacion = $motivo,
        reactivado_por_id = $actorId ?? NONE,
        reactivado_por_nombre = $actorNombre ?? NONE,
        reactivado_por_rol = $actorRol ?? NONE
      WHERE ${F_USUARIO} = $usuario AND activo = false RETURN AFTER);
      IF array::len($rea) = 0 {
        IF $sedeId = NONE OR $programa = NONE OR $modalidad = NONE {
          THROW 'No hay inscripcion para reactivar: repara el expediente antes de reactivar a la persona.';
        };
        CREATE inscripcion CONTENT {
          ${F_USUARIO}: $usuario,
          sede_id: type::record('sede', $sedeId),
          programa: $programa,
          estrategias: $estrategias,
          modalidad: $modalidad,
          periodo: $periodo,
          estado: 'Activo',
          activo: true,
          reconstruida_el: time::now(),
          origen_reconstruccion: 'reactivacion'
        };
      };
      UPDATE $usuario SET activo = true;`, {
      pid, motivo, sedeId, programa, modalidad, estrategias, periodo,
      ...camposActor(b._actor),
    });
    return true;
  } catch (err) {
    return avisarFallo('Reactivación del usuario', err) !== null ? false : false;
  }
}

// ---------------------------------------------------------------------------
//  CRUD · Sedes
// ---------------------------------------------------------------------------
export async function crearSede(s) {
  try {
    await ejecutar(`CREATE sede CONTENT {
      nombre: $nombre, distrito: $distrito, direccion: $dir, referencia: $ref ?? NONE,
      tipo_local: $tipo, aliado_nombre: $aliado, aliado_institucion: $aliadoInst,
      pastor_nombre: $pastor ?? NONE, pastor_tel: $pastorTel ?? NONE,
      facilitadora_nombre: $fac, facilitadora_tel: $facTel ?? NONE,
      servicios: $serv, aforo_max: $aforo, horario: $horario ?? NONE,
      estado: $estado, activo: true
    };`, {
      nombre: s.nombre, distrito: s.distrito === 'Carabayllo' ? 'Carabayllo' : 'Comas',
      dir: s.direccion, ref: s.referencia || null,
      tipo: tipoLocalCanonico(s.tipoAliado),
      aliado: s.iglesiaAliada || s.pastorAliado || s.nombre,
      aliadoInst: s.tipoAliado || 'Local Comunal',
      pastor: s.pastorAliado || s.pastorNombre || null,
      pastorTel: s.pastorTel || s.aliadoTel || null,
      fac: s.facilitadora || '', facTel: s.facilitadoraTel || '',
      serv: Array.isArray(s.servicios) && s.servicios.length ? s.servicios : ['Desayuno Infantil'],
      aforo: Number(s.aforoMax) > 0 ? Number(s.aforoMax) : 30,
      horario: s.horario || null, estado: s.estado || 'Operativa',
    });
    return true;
  } catch (err) {
    return avisarFallo('Registro de sede', err) !== null;
  }
}

export async function actualizarSede(s) {
  const sid = claveRegistro(s._rawId);
  if (!sid) return false;
  try {
    await ejecutar(`UPDATE sede SET
      nombre = $nombre, distrito = $distrito, direccion = $dir, referencia = $ref ?? NONE,
      tipo_local = $tipo, aliado_nombre = $aliado, aliado_institucion = $aliadoInst,
      pastor_nombre = $pastor ?? NONE, pastor_tel = $pastorTel ?? NONE,
      facilitadora_nombre = $fac, facilitadora_tel = $facTel ?? NONE,
      servicios = $serv, aforo_max = $aforo, horario = $horario ?? NONE,
      estado = $estado
    WHERE id = type::record('sede', $sid);`, {
      sid, nombre: s.nombre, distrito: s.distrito === 'Carabayllo' ? 'Carabayllo' : 'Comas',
      dir: s.direccion, ref: s.referencia || null,
      tipo: tipoLocalCanonico(s.tipoAliado),
      aliado: s.iglesiaAliada || s.nombre,
      aliadoInst: s.tipoAliado || 'Local Comunal',
      pastor: s.pastorAliado || s.pastorNombre || null,
      pastorTel: s.pastorTel || s.aliadoTel || null,
      fac: s.facilitadora || '', facTel: s.facilitadoraTel || '',
      serv: Array.isArray(s.servicios) && s.servicios.length ? s.servicios : ['Desayuno Infantil'],
      aforo: Number(s.aforoMax) > 0 ? Number(s.aforoMax) : 30,
      horario: s.horario || null, estado: s.estado || 'Operativa',
    });
    return true;
  } catch (err) {
    return avisarFallo('Actualización de sede', err) !== null;
  }
}

// ---------------------------------------------------------------------------
//  CRUD · Casos sociales (ASP)
// ---------------------------------------------------------------------------
//  La ficha de derivación se guarda en caso_social. La atención posterior vive
//  en evento_caso y la evaluación socioeconómica en evaluacion_socioeconomica;
//  no se mezclan en el caso.
const TIPOS_DERIVACION = ['Familiar', 'Educativo', 'Salud'];
const ETIQUETAS_DERIVACION = ['Violencia', 'Abandono', 'Nutricional'];
const TIPOS_EVENTO_CASO = [
  'Visita Domiciliaria', 'Entrega BTF', 'Derivacion DEMUNA',
  'Derivacion MINSA', 'Derivacion Iglesia', 'Consejería Pastoral',
  'Entrega de Canasta', 'Orientación Familiar', 'Cierre de Caso', 'Otra Atencion',
];

// El esquema V2 de caso_social (snapshot, etiquetas, fecha_suceso, soporte
// estructurado) se aplica con scripts/migrar-esquema-derivacion.mjs. Mientras
// no esté aplicado, la escritura completa falla y se usa el modo compatible:
// el paquete de la ficha viaja como JSON al final de detalle_soporte_familiar.
let _esquemaDerivacionV2 = true;

function esErrorEsquemaDerivacion(err) {
  const m = String(err?.message || err || '').toLowerCase();
  return m.includes('field') && (
    m.includes('not defined') || m.includes('does not exist')
    || m.includes('no such field') || m.includes('found field')
  );
}

function codigoFicha(fecha) {
  const d = fecha ? new Date(fecha) : new Date();
  const anio = Number.isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
  return `DER-${anio}-${String(Date.now()).slice(-6)}`;
}

function nombreActivo() {
  try {
    return localStorage.getItem('pdi_usuario_nombre') || 'Equipo PDI';
  } catch {
    return 'Equipo PDI';
  }
}

async function auditarDerivacion(accion, entidad, detalle) {
  try {
    await window.PDI?.AuditModel?.addLog?.({
      user: nombreActivo(),
      role: 'Social',
      action: accion,
      entity: entidad,
      detail: detalle,
    });
  } catch (err) {
    console.warn('[PDI] No se pudo auditar la derivación:', err?.message || err);
  }
}

/** Un evento de auditoría con su módulo, severidad y entidad. */
async function auditarEvento(action, entity, detail, opciones = {}) {
  try {
    await window.PDI?.AuditModel?.addLog?.({
      action,
      entity,
      detail,
      ...opciones,
    });
  } catch (err) {
    console.warn('[PDI] No se pudo auditar el evento:', err?.message || err);
  }
}

/** Construye la instantánea que se imprime en la ficha. */
function snapshotFicha(beneficiario, ui, ambito, etiquetas) {
  return {
    proyecto: 'Infancia Saludable',
    fecha: ui.fecha || new Date().toISOString().slice(0, 10),
    usuario: {
      codigo: beneficiario.codigo || '',
      nombres: beneficiario.nombres || '',
      apellidos: beneficiario.apellidos || '',
      tipoDocumento: beneficiario.tipoDocumento || 'DNI',
      documento: beneficiario.dni || '',
      edad: beneficiario.edad || '',
      fechaNacimiento: beneficiario.fechaNacimiento || '',
      direccion: beneficiario.direccion || '',
      distrito: beneficiario.distrito || '',
      referencia: beneficiario.referencia || '',
      telefono: beneficiario.telefono || '',
      sede: beneficiario.sede || '',
    },
    apoderado: {
      nombre: beneficiario.apoderado || '',
      parentesco: beneficiario.parentesco || '',
      documento: beneficiario.apoderadoDni || '',
      telefono: beneficiario.telefono || '',
    },
    ficha: {
      ambito,
      naturalezaVisita: ui.naturalezaVisita || 'Domiciliaria',
      etiquetas,
      fechaSuceso: ui.fechaSuceso || '',
      situacion: ui.situacionEncontrada || '',
      acciones: ui.accionesPrevias || '',
      urgencia: ui.urgencia || 'Media',
      soporte: {
        tiene: Boolean(ui.soporteFamiliar?.tiene),
        nombre: ui.soporteFamiliar?.nombre || '',
        parentesco: ui.soporteFamiliar?.parentesco || '',
        detalle: ui.soporteFamiliar?.detalle || '',
      },
      quienDeriva: {
        nombre: ui.quienDeriva?.nombre || '',
        cargo: ui.quienDeriva?.cargo || '',
        telefono: ui.quienDeriva?.telefono || '',
      },
      servicioOrigen: ui.servicioOrigen || '',
    },
  };
}

/**
 * Alta de una ficha de derivación. Valida el usuario, la sede, los campos
 * mínimos y la regla de un caso abierto por persona. Devuelve un objeto
 * { ok, folio, caso } o { ok:false, code, error }.
 */
export async function crearDerivacion(ui = {}) {
  const beneficiarios = window.PDI?.BeneficiarioModel?.getAll?.() || [];
  const usuario = beneficiarios.find(b => String(b.id) === String(ui.beneficiarioId)
    || (ui.codigo && b.codigo && b.codigo.toLowerCase() === String(ui.codigo).toLowerCase()));

  if (!usuario || !usuario._personaId) {
    avisarElUsuarioNoEsta();
    return { ok: false, error: 'El usuario no tiene expediente en la nube todavía.' };
  }
  if (!usuario._sedeRawId) {
    return { ok: false, error: 'El usuario no tiene sede asignada en la nube.' };
  }

  const ambito = TIPOS_DERIVACION.includes(ui.ambito) ? ui.ambito : 'Familiar';
  const urgencia = ['Alta', 'Media', 'Baja'].includes(ui.urgencia) ? ui.urgencia : 'Media';
  const etiquetas = (Array.isArray(ui.etiquetas) ? ui.etiquetas : [])
    .filter(e => ETIQUETAS_DERIVACION.includes(e));
  const situacion = String(ui.situacionEncontrada || '').trim();
  const nombreDeriva = String(ui.quienDeriva?.nombre || '').trim();
  const cargoDeriva = String(ui.quienDeriva?.cargo || '').trim();

  if (situacion.length < 10) {
    return { ok: false, error: 'Describe la situación encontrada (mínimo 10 caracteres).' };
  }
  if (!nombreDeriva || !cargoDeriva) {
    return { ok: false, error: 'Completa el nombre y el cargo de quien deriva.' };
  }

  const fecha = ui.fecha || new Date().toISOString().slice(0, 10);
  const folio = codigoFicha(fecha);
  const pid = claveRegistro(usuario._personaId);
  const sid = claveRegistro(usuario._sedeRawId);
  const snapshot = snapshotFicha(usuario, ui, ambito, etiquetas);
  // Si la persona ya tuvo un caso cerrado, el nuevo caso queda vinculado para
  // que la ficha y el expediente conserven el historial.
  const casosPrevios = window.PDI?.CasoSocialModel?.getAll?.() || [];
  const anterior = casosPrevios
    .filter((c) => c.etapa === 'cerrado' && (
      (c._personaId && usuario._personaId && String(c._personaId) === String(usuario._personaId))
      || (c.codigo && usuario.codigo && String(c.codigo).toLowerCase() === String(usuario.codigo).toLowerCase())
    ))
    .sort((a, b) => String(b.fechaCierre || b.fechaDerivacion || '')
      .localeCompare(String(a.fechaCierre || a.fechaDerivacion || '')))[0] || null;
  if (anterior) {
    snapshot.casoAnterior = {
      id: String(anterior._casoId || anterior.id || ''),
      folio: anterior.folio || anterior.codigo || '',
      fecha: anterior.fechaCierre || anterior.fechaDerivacion || '',
      motivo: anterior.situacionEncontrada || '',
      etapa: anterior.etapa,
    };
  }

  try {
    // Regla de negocio: una persona solo puede tener un caso abierto. La
    // comprobación se hace contra la nube, no contra la lista en memoria.
    const abiertos = comoLista(await ejecutar(
      `SELECT id, codigo_caso FROM caso_social
       WHERE usuario_id = type::record('persona', $pid)
         AND activo = true
         AND etapa != 'resuelto'
       LIMIT 1;`,
      { pid },
    ));
    if (abiertos.length) {
      return {
        ok: false,
        code: 'CASO_ACTIVO',
        error: 'La persona ya tiene una derivación abierta.',
        caso: {
          id: String(abiertos[0].id),
          folio: abiertos[0].codigo_caso || '',
        },
      };
    }

    const datos = {
      pid, sid, cod: folio, urg: urgencia, tipo: ambito,
      fecha, fechaSuceso: ui.fechaSuceso || '',
      derNom: nombreDeriva, derCargo: cargoDeriva,
      derTel: ui.quienDeriva?.telefono || null,
      situacion,
      previas: ui.accionesPrevias || '',
      soporte: Boolean(ui.soporteFamiliar?.tiene),
      soporteDet: ui.soporteFamiliar?.detalle || null,
      soporteNom: ui.soporteFamiliar?.nombre || null,
      soportePar: ui.soporteFamiliar?.parentesco || null,
      etiquetas,
      origen: ui.origen || 'social',
      creadoPor: ui.creadoPor || nombreActivo(),
      servicio: ui.servicioOrigen || null,
      casoAnteriorId: anterior ? claveRegistro(anterior._casoId) : '',
      snapshot,
    };

    if (_esquemaDerivacionV2) {
      try {
        await ejecutar(`CREATE caso_social CONTENT {
          usuario_id: type::record('persona', $pid),
          sede_id: type::record('sede', $sid),
          codigo_caso: $cod,
          etapa: 'pendiente',
          urgencia: $urg,
          tipo_problematica: $tipo,
          ambito: $tipo,
          etiquetas: $etiquetas,
          fecha_derivacion: type::datetime($fecha),
          fecha_suceso: IF string::len($fechaSuceso) > 0 { type::datetime($fechaSuceso) } ELSE { NONE },
          quien_deriva_nombre: $derNom,
          quien_deriva_cargo: $derCargo,
          quien_deriva_tel: $derTel ?? NONE,
          situacion_encontrada: $situacion,
          acciones_previas: $previas,
          tiene_soporte_familiar: $soporte,
          detalle_soporte_familiar: $soporteDet ?? NONE,
          soporte_nombre: $soporteNom ?? NONE,
          soporte_parentesco: $soportePar ?? NONE,
          snapshot: $snapshot,
          origen: $origen,
          creado_por: $creadoPor,
          servicio_origen: $servicio ?? NONE,
          caso_anterior: IF string::len($casoAnteriorId) > 0 { type::record('caso_social', $casoAnteriorId) } ELSE { NONE },
          fase_documental: 'derivacion',
          puntaje_origen: 'sin_evaluacion',
          activo: true
        };`, datos);
        await auditarDerivacion('Derivación creada', folio, `Ficha de derivación de ${usuario.nombres} ${usuario.apellidos} (${ambito}).`);
        return { ok: true, folio, caso: { folio, usuario: `${usuario.nombres} ${usuario.apellidos}`, sede: usuario.sede, ambito, urgencia, fecha, snapshot } };
      } catch (err) {
        if (!esErrorEsquemaDerivacion(err)) throw err;
        _esquemaDerivacionV2 = false;
        console.warn('[PDI] Esquema V2 de derivación no disponible; se usa el modo compatible. '
          + 'Aplica scripts/migrar-esquema-derivacion.mjs --apply para habilitar los campos estructurados.');
      }
    }

    // Modo compatible: los campos que aún no existen viajan como JSON al final
    // de detalle_soporte_familiar. El lector los separa antes de mostrarlos.
    const paquete = {
      ambito, etiquetas, fechaSuceso: ui.fechaSuceso || '',
      soporteNombre: ui.soporteFamiliar?.nombre || '',
      soporteParentesco: ui.soporteFamiliar?.parentesco || '',
      origen: datos.origen, creadoPor: datos.creadoPor,
      faseDocumental: 'derivacion', puntajeOrigen: 'sin_evaluacion',
      servicioOrigen: datos.servicio || '', snapshot,
    };
    const detalle = [ui.soporteFamiliar?.detalle || '', MARCA_FICHA + JSON.stringify(paquete)]
      .filter(Boolean).join('');

    await ejecutar(`CREATE caso_social CONTENT {
      usuario_id: type::record('persona', $pid),
      sede_id: type::record('sede', $sid),
      codigo_caso: $cod,
      etapa: 'pendiente',
      urgencia: $urg,
      tipo_problematica: $tipo,
      fecha_derivacion: type::datetime($fecha),
      quien_deriva_nombre: $derNom,
      quien_deriva_cargo: $derCargo,
      quien_deriva_tel: $derTel ?? NONE,
      situacion_encontrada: $situacion,
      acciones_previas: $previas,
      tiene_soporte_familiar: $soporte,
      detalle_soporte_familiar: $detalle,
      activo: true
    };`, { ...datos, detalle });
    await auditarDerivacion('Derivación creada', folio, `Ficha de derivación de ${usuario.nombres} ${usuario.apellidos} (${ambito}).`);
    return { ok: true, folio, caso: { folio, usuario: `${usuario.nombres} ${usuario.apellidos}`, sede: usuario.sede, ambito, urgencia, fecha, snapshot } };
  } catch (err) {
    const mensaje = String(err?.message || 'No se pudo crear la derivación.');
    console.error('[PDI] Fallo al crear la derivación:', mensaje);
    try {
      ToastView.show('No se pudo crear la derivación', mensaje.slice(0, 160), 'danger');
    } catch { /* sin toast disponible */ }
    return { ok: false, error: mensaje };
  }
}

/**
 * Registra una orientación familiar individual.
 * La tabla ya existía para este concepto; solo se añade el nombre del
 * facilitador para no exigir un registro en `persona`.
 */
export async function registrarOrientacion(inscripcionId, datos = {}) {
  const iid = claveRegistro(inscripcionId);
  const tema = String(datos.tema || '').trim();
  if (!iid) {
    ToastView.show('Sin inscripción', 'El usuario no tiene una inscripción activa.', 'warning');
    return false;
  }
  if (!tema) {
    ToastView.show('Falta el tema', 'Escribe el tema de la orientación.', 'warning');
    return false;
  }
  const fecha = datos.fecha || new Date().toISOString().slice(0, 10);
  const dirigidaA = ['Responsable', 'Menor', 'Ambos'].includes(datos.dirigidaA)
    ? datos.dirigidaA
    : 'Responsable';
  const actor = actorLocal();
  try {
    await ejecutar(`CREATE atencion_usuario CONTENT {
      inscripcion_id: type::record('inscripcion', $iid),
      tipo: 'ORIENTACION',
      tema_tratado: $tema,
      dirigida_a: $dirigidaA,
      fecha: type::datetime($fecha),
      facilitador_nombre: $facilitador,
      observacion: $obs ?? NONE
    };`, {
      iid, tema, dirigidaA, fecha,
      facilitador: actor.nombre,
      obs: String(datos.observacion || '').trim() || null,
    });
    await auditarDerivacion('Orientación registrada', iid, tema.slice(0, 500));
    return true;
  } catch (err) {
    return avisarFallo('Registro de orientación', err) !== null;
  }
}

/** Registra una entrega de canasta alimentaria individual. */
export async function registrarCanasta(inscripcionId, datos = {}) {
  const iid = claveRegistro(inscripcionId);
  const tipo = String(datos.tipoCanasta || '').trim();
  const motivo = String(datos.motivo || '').trim();
  if (!iid) {
    ToastView.show('Sin inscripción', 'El usuario no tiene una inscripción activa.', 'warning');
    return false;
  }
  if (!tipo || !motivo) {
    ToastView.show('Faltan datos', 'Indica el tipo de canasta y el motivo de la entrega.', 'warning');
    return false;
  }
  const fecha = datos.fecha || new Date().toISOString().slice(0, 10);
  const actor = actorLocal();
  try {
    await ejecutar(`LET $ins = type::record('inscripcion', $iid);
      LET $sede = array::first(SELECT VALUE sede_id FROM $ins);
      CREATE canasta_alimentaria CONTENT {
        inscripcion_id: $ins,
        sede_id: $sede,
        fecha: type::datetime($fecha),
        tipo_canasta: $tipo,
        motivo: $motivo,
        entregado_por: NONE,
        entregado_por_nombre: $facilitador
      };`, { iid, fecha, tipo, motivo, facilitador: actor.nombre });
    await auditarDerivacion('Canasta entregada', iid, `${tipo}: ${motivo}`.slice(0, 500));
    return true;
  } catch (err) {
    return avisarFallo('Registro de canasta', err) !== null;
  }
}

/** Registra una entrega individual de kit o materiales escolares. */
export async function registrarEntregaMaterial(inscripcionId, datos = {}) {
  const iid = claveRegistro(inscripcionId);
  const tipo = String(datos.tipo || '').trim();
  if (!iid) {
    ToastView.show('Sin inscripción', 'El usuario no tiene una inscripción activa.', 'warning');
    return false;
  }
  if (!['Kit escolar', 'Útiles', 'Uniforme', 'Otro'].includes(tipo)) {
    ToastView.show('Falta el tipo', 'Indica qué material se entregó.', 'warning');
    return false;
  }
  const fecha = datos.fecha || new Date().toISOString().slice(0, 10);
  const actor = actorLocal();
  try {
    await ejecutar(`LET $ins = type::record('inscripcion', $iid);
      LET $sede = array::first(SELECT VALUE sede_id FROM $ins);
      CREATE entrega_material CONTENT {
        inscripcion_id: $ins,
        sede_id: $sede,
        fecha: type::datetime($fecha),
        tipo: $tipo,
        detalle: $detalle ?? NONE,
        entregado_por_nombre: $facilitador,
        activo: true
      };`, {
      iid, fecha, tipo,
      detalle: String(datos.detalle || '').trim() || null,
      facilitador: actor.nombre,
    });
    await auditarDerivacion('Material entregado', iid, `${tipo}: ${datos.detalle || ''}`.slice(0, 500));
    return true;
  } catch (err) {
    return avisarFallo('Registro de entrega de material', err) !== null;
  }
}

/**
 * Anula con rastro una orientación, canasta o kit. No borra la fila: la
 * marca inactiva y guarda quién, cuándo y por qué. La fila sigue en el
 * historial para que la corrección sea auditable.
 */
export async function anularRegistro(tabla, id, motivo, inscripcionId) {
  const permitidas = ["atencion_usuario", "canasta_alimentaria", "entrega_material"];
  const rid = claveRegistro(id);
  const iid = claveRegistro(inscripcionId);
  const razon = String(motivo || "").trim();
  if (!permitidas.includes(tabla) || !rid || !iid || !razon) {
    ToastView.show("No se pudo anular", "Falta el registro o el motivo de anulación.", "warning");
    return false;
  }
  const actor = actorLocal();
  try {
    await ejecutar(`UPDATE type::record($tabla, $rid) SET
      activo = false,
      anulado_por_nombre = $actor,
      anulado_el = time::now(),
      motivo_anulacion = $motivo
      WHERE inscripcion_id = type::record('inscripcion', $iid);`, {
      tabla, rid, iid, motivo: razon, actor: actor.nombre,
    });
    await auditarDerivacion("Registro anulado", `${tabla}:${rid}`, razon.slice(0, 500));
    return true;
  } catch (err) {
    return avisarFallo("Anulación de registro", err) !== null;
  }
}

/** Registra una atención del caso en evento_caso. */
export async function crearEventoCaso(caso, datos = {}) {
  const cid = claveRegistro(caso?._casoId);
  if (!cid) return false;
  const tipo = TIPOS_EVENTO_CASO.includes(datos.tipo) ? datos.tipo : 'Visita Domiciliaria';
  const descripcion = String(datos.descripcion || '').trim();
  if (!descripcion) {
    ToastView.show('Falta la descripción', 'Describe qué se hizo en la atención.', 'warning');
    return false;
  }
  const fecha = datos.fecha || new Date().toISOString().slice(0, 10);
  const responsable = String(datos.responsable || nombreActivo()).trim();
  try {
    await ejecutar(`CREATE evento_caso CONTENT {
      caso_id: type::record('caso_social', $cid),
      tipo_evento: $tipo,
      fecha: type::datetime($fecha),
      descripcion: $desc,
      institucion_destino: NONE,
      oficio_numero: $oficio ?? NONE,
      responsable_nombre: $responsable
    };`, {
      cid, tipo, fecha, desc: descripcion,
      oficio: datos.oficio || null, responsable,
    });
    await auditarDerivacion('Atención registrada', caso.folio || caso.codigo || cid,
      `${tipo}: ${descripcion}`.slice(0, 500));
    return true;
  } catch (err) {
    return avisarFallo('Registro de atención', err) !== null;
  }
}

/** Compatibilidad con los llamadores que creaban un caso desde el expediente. */
export async function crearCasoSocial(ui = {}) {
  const resultado = await crearDerivacion({
    beneficiarioId: ui.beneficiarioId,
    codigo: ui.codigo,
    ambito: TIPOS_DERIVACION.includes(ui.tipoProblematica) ? ui.tipoProblematica : 'Familiar',
    urgencia: ui.prioridad || ui.urgencia,
    fecha: ui.fecha,
    situacionEncontrada: ui.situacionEncontrada || ui.motivo || 'Derivación registrada desde el expediente.',
    accionesPrevias: ui.accionesPrevias || 'Activación del Área Social Pastoral.',
    quienDeriva: ui.quienDeriva || {
      nombre: nombreActivo(),
      cargo: 'Equipo PDI',
      telefono: '',
    },
    soporteFamiliar: ui.soporteFamiliar || { tiene: false, detalle: '' },
    origen: ui.origen || 'sistema',
    creadoPor: ui.creadoPor || nombreActivo(),
    etiquetas: [],
    fechaSuceso: '',
  });
  return Boolean(resultado?.ok);
}

function avisarElUsuarioNoEsta() {
  avisarFallo('Registro de caso social', 'El usuario no tiene expediente en la nube todavía.');
}

// ---------------------------------------------------------------------------
//  EVALUACIÓN SOCIOECONÓMICA
// ---------------------------------------------------------------------------

function mapearEvaluacion(e) {
  if (!e) return null;
  return {
    _evalId: String(e.id),
    id: String(e.id),
    personaId: e.persona_id ? String(e.persona_id) : '',
    casoId: e.caso_id ? String(e.caso_id) : '',
    usuario: e.p_nom && e.p_ape ? `${e.p_nom} ${e.p_ape}` : '',
    codigo: e.p_cod || '',
    periodo: e.periodo ?? null,
    version: e.version ?? 1,
    instrumentoVersion: e.instrumento_version || VERSION_INSTRUMENTO,
    estado: e.estado || 'borrador',
    datos: e.datos || {},
    puntajeTotal: e.puntaje_total != null ? Number(e.puntaje_total) : null,
    clasificacion: e.clasificacion || '',
    exoneracionSugerida: e.exoneracion_sugerida || '',
    evaluador: e.evaluador_nombre || '',
    fecha: isoFecha(e.fecha_evaluacion),
    enviadoEl: isoFecha(e.enviado_el),
    aprobadoEl: isoFecha(e.aprobado_el),
    aprobadoPor: e.aprobado_por || '',
    comentario: e.comentario_resolucion || '',
    activo: e.activo !== false,
  };
}

/** Evaluaciones de una persona (o todas si no se indica persona). */
export async function fetchEvaluaciones(personaId = '') {
  const pid = personaId ? claveRegistro(personaId) : '';
  const filtro = pid
    ? "WHERE persona_id = type::record('persona', $pid) AND activo = true"
    : 'WHERE activo = true';
  const filas = comoLista(await ejecutar(
    `SELECT *, persona_id.nombres AS p_nom, persona_id.apellidos AS p_ape,
       persona_id.codigo AS p_cod
     FROM evaluacion_socioeconomica ${filtro}
     ORDER BY fecha_evaluacion DESC;`,
    pid ? { pid } : undefined,
  ));
  return filas.map(mapearEvaluacion);
}

/**
 * Evaluaciones enviadas que esperan la resolución de Coordinación. Se piden sin
 * `datos` para que la bandeja no descargue los formularios completos.
 */
export async function fetchEvaluacionesPendientes() {
  const filas = comoLista(await ejecutar(
    `SELECT id, persona_id, caso_id, periodo, version, estado, puntaje_total,
       clasificacion, exoneracion_sugerida, evaluador_nombre, fecha_evaluacion,
       enviado_el, activo,
       persona_id.nombres AS p_nom, persona_id.apellidos AS p_ape,
       persona_id.codigo AS p_cod
     FROM evaluacion_socioeconomica
     WHERE estado = 'enviada' AND activo = true
     ORDER BY enviado_el ASC;`,
  ));
  return filas.map(mapearEvaluacion);
}

/** Evaluaciones ya resueltas, para el historial de la bandeja. */
export async function fetchEvaluacionesResueltas(limite = 50) {
  const n = Math.max(1, Math.min(200, Number(limite) || 50));
  const filas = comoLista(await ejecutar(
    `SELECT id, persona_id, caso_id, periodo, version, estado, puntaje_total,
       clasificacion, exoneracion_sugerida, evaluador_nombre, fecha_evaluacion,
       enviado_el, aprobado_el, aprobado_por, comentario_resolucion, activo,
       persona_id.nombres AS p_nom, persona_id.apellidos AS p_ape,
       persona_id.codigo AS p_cod
     FROM evaluacion_socioeconomica
     WHERE estado IN ['aprobada', 'rechazada'] AND activo = true
     ORDER BY aprobado_el DESC
     LIMIT ${n};`,
  ));
  return filas.map(mapearEvaluacion);
}

export async function crearEvaluacionSocioeconomica(ui = {}) {
  const pid = claveRegistro(ui.personaId || ui.persona?._personaId || '');
  if (!pid) {
    ToastView.show('Falta el usuario', 'Selecciona un usuario antes de evaluar.', 'warning');
    return { ok: false, error: 'Falta el usuario.' };
  }
  const casoId = ui.casoId ? claveRegistro(ui.casoId) : '';
  const periodo = Number(ui.periodo) || new Date().getFullYear();
  const datos = ui.datos || {};
  const calculo = ui.calculo || calcularEvaluacion(datos);
  const evaluador = String(ui.evaluador || nombreActivo()).trim();

  try {
    const previas = comoLista(await ejecutar(
      `SELECT version FROM evaluacion_socioeconomica
       WHERE persona_id = type::record('persona', $pid) AND periodo = $periodo
       ORDER BY version DESC LIMIT 1;`,
      { pid, periodo },
    ));
    const version = Number(previas[0]?.version || 0) + 1;

    const res = await ejecutar(`CREATE evaluacion_socioeconomica CONTENT {
      persona_id: type::record('persona', $pid),
      caso_id: IF string::len($casoId) > 0 { type::record('caso_social', $casoId) } ELSE { NONE },
      periodo: $periodo,
      version: $version,
      instrumento_version: $instrumento,
      estado: 'borrador',
      datos: $datos,
      puntaje_total: type::decimal($puntaje),
      clasificacion: $clasificacion,
      exoneracion_sugerida: $exoneracion,
      evaluador_nombre: $evaluador,
      fecha_evaluacion: time::now(),
      activo: true
    };`, {
      pid, casoId, periodo, version,
      instrumento: VERSION_INSTRUMENTO,
      datos,
      puntaje: calculo.puntaje,
      clasificacion: calculo.clasificacion,
      exoneracion: calculo.exoneracionSugerida,
      evaluador,
    });

    const creada = comoLista(res)[0];
    if (!creada) return { ok: false, error: 'No se pudo guardar la evaluación.' };
    await auditarDerivacion('Evaluación creada', String(creada.id),
      `Evaluación socioeconómica de ${periodo}, versión ${version}.`);
    return { ok: true, evaluacion: mapearEvaluacion({ ...creada, p_nom: ui.nombres, p_ape: ui.apellidos, p_cod: ui.codigo }), calculo };
  } catch (err) {
    const mensaje = String(err?.message || 'No se pudo crear la evaluación.');
    console.error('[PDI] Fallo al crear la evaluación:', mensaje);
    ToastView.show('No se pudo crear la evaluación', mensaje.slice(0, 160), 'danger');
    return { ok: false, error: mensaje };
  }
}

export async function actualizarEvaluacionSocioeconomica(id, ui = {}) {
  const eid = claveRegistro(id);
  if (!eid) return { ok: false, error: 'Evaluación no válida.' };
  try {
    const actual = comoLista(await ejecutar(
      `SELECT * FROM evaluacion_socioeconomica WHERE id = type::record('evaluacion_socioeconomica', $eid) LIMIT 1;`,
      { eid },
    ))[0];
    if (!actual) return { ok: false, error: 'La evaluación no existe.' };
    if (actual.estado === 'aprobada') {
      return { ok: false, error: 'Una evaluación aprobada no se edita; crea una nueva versión.' };
    }
    const datos = ui.datos || actual.datos || {};
    const calculo = ui.calculo || calcularEvaluacion(datos);
    const evaluador = String(ui.evaluador || actual.evaluador_nombre || nombreActivo()).trim();

    const res = await ejecutar(`UPDATE type::record('evaluacion_socioeconomica', $eid) SET
      datos = $datos,
      puntaje_total = type::decimal($puntaje),
      clasificacion = $clasificacion,
      exoneracion_sugerida = $exoneracion,
      evaluador_nombre = $evaluador,
      fecha_evaluacion = time::now(),
      estado = 'borrador',
      enviado_el = NONE,
      aprobado_el = NONE,
      aprobado_por = NONE,
      comentario_resolucion = NONE
    RETURN AFTER;`, {
      eid, datos,
      puntaje: calculo.puntaje,
      clasificacion: calculo.clasificacion,
      exoneracion: calculo.exoneracionSugerida,
      evaluador,
    });
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'No se pudo actualizar la evaluación.' };
    await auditarDerivacion('Evaluación actualizada', String(fila.id),
      `Evaluación socioeconómica actualizada (${calculo.puntaje}/100).`);
    return { ok: true, evaluacion: mapearEvaluacion(fila), calculo };
  } catch (err) {
    const mensaje = String(err?.message || 'No se pudo actualizar la evaluación.');
    ToastView.show('No se pudo actualizar la evaluación', mensaje.slice(0, 160), 'danger');
    return { ok: false, error: mensaje };
  }
}

export async function enviarEvaluacion(id) {
  const eid = claveRegistro(id);
  if (!eid) return { ok: false, error: 'Evaluación no válida.' };
  try {
    const res = await ejecutar(`UPDATE type::record('evaluacion_socioeconomica', $eid) SET
      estado = 'enviada',
      enviado_el = time::now()
      WHERE estado IN ['borrador', 'rechazada']
      RETURN AFTER;`, { eid });
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'La evaluación no está en borrador o ya fue enviada.' };
    await auditarDerivacion('Evaluación enviada', String(fila.id), 'Evaluación enviada a Coordinación.');
    return { ok: true, evaluacion: mapearEvaluacion(fila) };
  } catch (err) {
    return { ok: false, error: String(err?.message || 'No se pudo enviar la evaluación.') };
  }
}

export async function resolverEvaluacion(id, decision, comentario = '', autorizador = '') {
  const eid = claveRegistro(id);
  if (!eid) return { ok: false, error: 'Evaluación no válida.' };
  const estado = decision === 'aprobada' ? 'aprobada' : 'rechazada';
  const por = String(autorizador || nombreActivo()).trim();
  try {
    const res = await ejecutar(`UPDATE type::record('evaluacion_socioeconomica', $eid) SET
      estado = $estado,
      aprobado_el = time::now(),
      aprobado_por = $por,
      comentario_resolucion = IF $comentario = NONE OR $comentario = NULL OR $comentario = '' { NONE } ELSE { $comentario }
      WHERE estado = 'enviada'
      RETURN AFTER;`, { eid, estado, por, comentario: comentario || null });
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'La evaluación no está pendiente de revisión.' };

    if (estado === 'aprobada' && fila.caso_id) {
      await ejecutar(`UPDATE type::record('caso_social', $cid) SET
        evaluacion_id = type::record('evaluacion_socioeconomica', $eid),
        puntaje_origen = 'evaluacion'
        RETURN AFTER;`, { cid: claveRegistro(fila.caso_id), eid });
    }
    await auditarDerivacion(
      estado === 'aprobada' ? 'Evaluación aprobada' : 'Evaluación rechazada',
      String(fila.id),
      `${estado === 'aprobada' ? 'Aprobada' : 'Rechazada'} por ${por}. ${comentario || ''}`.slice(0, 500),
    );
    return { ok: true, evaluacion: mapearEvaluacion(fila) };
  } catch (err) {
    return { ok: false, error: String(err?.message || 'No se pudo resolver la evaluación.') };
  }
}

/**
 * Guarda el informe social de cierre en `caso_social.informe_social` (JSON) y,
 * si `cerrar`, fija `fecha_cierre` y la etapa `resuelto`.
 */
export async function guardarInformeSocial(casoId, informe, { cerrar = false, autor = '' } = {}) {
  const cid = claveRegistro(casoId);
  if (!cid) return { ok: false, error: 'Caso no válido.' };
  const json = JSON.stringify(informe || {});
  const por = String(autor || nombreActivo()).trim();
  try {
    const res = await ejecutar(
      `UPDATE type::record('caso_social', $cid) SET
        informe_social = $json,
        fecha_cierre = IF $cerrar { time::now() } ELSE { fecha_cierre },
        actualizado_por = $por,
        etapa = IF $cerrar { 'resuelto' } ELSE { etapa }
        RETURN AFTER;`,
      { cid, json, cerrar, por },
    );
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'No se encontró el caso.' };
    await auditarDerivacion(
      cerrar ? 'Informe social y cierre' : 'Informe social guardado',
      String(fila.id),
      cerrar
        ? `Caso cerrado con informe social por ${por}.`
        : `Informe social actualizado por ${por}.`,
    );
    return { ok: true, caso: fila };
  } catch (err) {
    return { ok: false, error: String(err?.message || 'No se pudo guardar el informe social.') };
  }
}

/** Movimiento directo de etapa desde el kanban (sin flujo de autorización). */
export async function cambiarEtapaCaso(caso, etapaUiValor) {
  const cid = claveRegistro(caso._casoId);
  if (!cid) return false;
  try {
    // RETURN AFTER: un UPDATE sin coincidencias no lanza error. Sin comprobar
    // la fila devuelta, una clave mal formada se reportaba como guardada y la
    // etapa volvia a la anterior al recargar (la base nunca cambio).
    const res = await ejecutar(
      `UPDATE caso_social SET
        etapa = $etapa,
        fecha_cierre = IF $etapa = 'resuelto' { time::now() } ELSE { fecha_cierre }
        WHERE id = type::record('caso_social', $cid) RETURN AFTER;`,
      { cid, etapa: etapaNubeDe(etapaUiValor) },
    );
    if (!comoLista(res).length) {
      avisarFallo('Cambio de etapa', `No se encontro el caso ${caso.codigo || cid} en la base de datos.`);
      return false;
    }
    return true;
  } catch (err) {
    return avisarFallo('Cambio de etapa', err) !== null;
  }
}

/** Registra una solicitud de cambio de estado (requiere autorización). */
export async function crearSolicitudCaso(caso, sol) {
  const cid = claveRegistro(caso._casoId);
  if (!cid) return false;
  const solicitanteId = String(
    sol.solicitanteId
    || (typeof localStorage !== 'undefined' ? localStorage.getItem('pdi_usuario_id') : '')
    || '',
  ).trim();
  try {
    const res = await ejecutar(`CREATE solicitud_caso CONTENT {
      caso_id: type::record('caso_social', $cid),
      codigo_solicitud: $codigo,
      etapa_origen: $origen, etapa_destino: $destino,
      solicitado_por: $por, solicitante_id: $solicitanteId,
      cargo_solicitante: $cargo,
      motivo: $motivo,
      estado: 'pendiente',
      activo: true
    };`, {
      cid,
      codigo: sol.id,
      origen: etapaNubeDe(sol.etapaOrigen),
      destino: etapaNubeDe(sol.etapaDestino),
      por: sol.solicitadoPor || 'Trabajadora Social ASP',
      solicitanteId,
      cargo: sol.cargoSolicitante || 'Trabajadora Social ASP',
      motivo: sol.motivo || 'Solicitud de transición de etapa',
    });
    const arr = comoLista(res);
    const qid = arr.length ? String(arr[0]?.id ?? arr[0]) : null;
    if (qid) caso._solRid = qid;
    return true;
  } catch (err) {
    return avisarFallo('Solicitud de etapa', err) !== null;
  }
}

/** Resuelve una solicitud (aprobada/rechazada); si se aprueba, cambia la etapa. */
export async function resolverSolicitudCaso(solId, caso, decision, comentario, autorizador) {
  const sid = String(solId);
  const aprobada = decision === 'aprobada';
  try {
    if (aprobada && caso?._casoId) {
      await ejecutar(`
        LET $sol = (SELECT * FROM solicitud_caso WHERE codigo_solicitud = $codigo LIMIT 1)[0];
        IF $sol {
          UPDATE $sol SET
            estado = 'aprobada',
            resuelto_por = $por,
            cargo_resuelve = $cargo,
            comentario_resolucion = $coment,
            fecha_resolucion = time::now();
          UPDATE caso_social SET
            etapa = $sol.etapa_destino,
            fecha_cierre = IF $sol.etapa_destino = 'resuelto' { time::now() } ELSE { fecha_cierre }
          WHERE id = $sol.caso_id;
        };`, {
        codigo: sid,
        por: autorizador?.nombre || 'Dirección y Coordinación General',
        cargo: autorizador?.cargo || 'Coordinación General PDI',
        coment: comentario || '',
      });
    } else {
      await ejecutar(`
        LET $sol = (SELECT * FROM solicitud_caso WHERE codigo_solicitud = $codigo LIMIT 1)[0];
        IF $sol {
          UPDATE $sol SET
            estado = 'rechazada',
            resuelto_por = $por,
            cargo_resuelve = $cargo,
            comentario_resolucion = $coment,
            fecha_resolucion = time::now();
        };`, {
        codigo: sid,
        por: autorizador?.nombre || 'Dirección y Coordinación General',
        cargo: autorizador?.cargo || 'Coordinación General PDI',
        coment: comentario || '',
      });
    }
    return true;
  } catch (err) {
    return avisarFallo('Resolución de solicitud', err) !== null;
  }
}

// ---------------------------------------------------------------------------
//  CRUD · Voluntariados (tabla nueva en la nube)
// ---------------------------------------------------------------------------
/**
 * Distrito operativo del voluntario. Manda el elegido en la ficha; la sede
 * solo se usa como respaldo para registros antiguos que no traen distrito.
 */
function distritoVoluntario(v) {
  const elegido = String(v.distrito || '').trim();
  if (elegido === 'Comas' || elegido === 'Carabayllo') return elegido;
  return distritoDeSede(v.sedeAsignada) || 'Comas';
}

export async function crearVoluntario(v) {
  try {
    const dup = comoLista(await ejecutar(
      'SELECT id FROM voluntario WHERE numero_documento = $doc LIMIT 1;', { doc: (v.dni || '').trim() }));
    if (dup.length) {
      return avisarFallo('Documento duplicado', `La voluntaria con DNI ${v.dni} ya está registrada.`) === null ? null : null;
    }
    if (v.sedeAsignada && !sedeConocida(v.sedeAsignada)) {
      console.warn(`[PDI] Sede no registrada en el catálogo de voluntariado: "${v.sedeAsignada}". Se conserva el valor.`);
    }
    const res = await ejecutar(`CREATE voluntario CONTENT {
      codigo: $codigo,
      nombres: $nom, apellidos: $ape,
      numero_documento: $doc, telefono: $tel ?? NONE,
      fecha_nacimiento: IF string::len($fnac) = 0 { NONE } ELSE { type::datetime($fnac) }, edad: $edad ?? NONE,

      direccion: $dir ?? NONE, distrito: $distrito,
      sede_nombre: $sede, servicio: $servicio,
      rol: $rol, estrategia: $estrategia,
      tipo_voluntariado: $tipo ?? NONE,
      capacitaciones: $caps,
      canastas_recibidas: $canastas,
      fecha_ingreso: type::datetime($ingreso),
      estado: $estado,
      disponibilidad: $disponibilidad,
      observaciones: $obs ?? NONE,
      foto_url: $foto ?? NONE,
      activo: true
    };`, {
      codigo: v.codigo,
      nom: v.nombres, ape: v.apellidos,
      doc: v.dni, tel: v.celular || null,
      fnac: v.fechaNacimiento || '',
      edad: v.edad ? Number(v.edad) : null,
      dir: v.domicilio || null,
      distrito: distritoVoluntario(v),
      sede: v.sedeAsignada || '', servicio: SERVICIOS_VOLUNTARIADO.includes(v.servicio) ? v.servicio : 'Desayuno Infantil',
      rol: v.rol || 'Voluntaria de Apoyo',
      estrategia: v.estrategia || 'Atención Fija',
      tipo: v.tipoVoluntariado || null,
      caps: Array.isArray(v.capacitaciones) ? v.capacitaciones : [],
      canastas: Number(v.canastasRecibidas) || 0,
      ingreso: v.fechaIngreso || new Date().toISOString().slice(0, 10),
      estado: ['Activo', 'En Pausa', 'Inactivo'].includes(v.estado) ? v.estado : 'Activo',
      disponibilidad: v.disponibilidad || 'Disponibilidad estándar',
      obs: v.observaciones || null,
      foto: v.fotoUrl || null,
    });
    const arr = comoLista(res);
    const qid = arr.length ? String(arr[0]?.id ?? arr[0]) : null;
    return { ok: true, qid };
  } catch (err) {
    return avisarFallo('Registro de voluntaria', err);
  }
}

/** Los servicios válidos salen del catálogo único de programas. */

export async function actualizarVoluntario(v) {
  // El ID completo puede venir con corchetes angulares: `voluntario:⟨...⟩`.
  // Partirlo por ':' dejaba `⟨...⟩` y type::record no encontraba la fila.
  const rid = String(v._qid || '').trim();
  if (!rid) return false;
  try {
    if (v.sedeAsignada && !sedeConocida(v.sedeAsignada)) {
      console.warn(`[PDI] Sede no registrada en el catálogo de voluntariado: "${v.sedeAsignada}". Se conserva el valor.`);
    }
    const res = await ejecutar(`UPDATE voluntario SET
      nombres = $nom, apellidos = $ape, numero_documento = $doc, telefono = $tel ?? NONE,
      fecha_nacimiento = IF string::len($fnac) = 0 { NONE } ELSE { type::datetime($fnac) },
      edad = $edad ?? NONE,
      direccion = $dir ?? NONE, distrito = $distrito,
      sede_nombre = $sede, servicio = $servicio,
      rol = $rol, estrategia = $estrategia,
      tipo_voluntariado = $tipo ?? NONE,
      estado = $estado, disponibilidad = $disponibilidad,
      observaciones = $obs ?? NONE,
      foto_url = $foto ?? NONE
    WHERE id = type::record($rid)
    RETURN AFTER;`, {
      rid, nom: v.nombres, ape: v.apellidos, doc: v.dni, tel: v.celular || null,
      fnac: v.fechaNacimiento || '', edad: v.edad ? Number(v.edad) : null,
      dir: v.domicilio || null, distrito: distritoVoluntario(v),
      sede: v.sedeAsignada || '', servicio: SERVICIOS_VOLUNTARIADO.includes(v.servicio) ? v.servicio : 'Desayuno Infantil',
      rol: v.rol || 'Voluntaria de Apoyo', estrategia: v.estrategia || 'Atención Fija',
      tipo: v.tipoVoluntariado || null,
      estado: ['Activo', 'En Pausa', 'Inactivo'].includes(v.estado) ? v.estado : 'Activo',
      disponibilidad: v.disponibilidad || 'Disponibilidad estándar',
      obs: v.observaciones || null,
      foto: v.fotoUrl || null,
    });
    // Un UPDATE sin coincidencias no lanza error: hay que comprobar que la
    // fila exista para no mostrar "guardado" cuando no cambio nada.
    if (!comoLista(res).length) {
      avisarFallo('Actualización de voluntaria', `No se encontró el registro ${v.codigo || rid} en la base de datos.`);
      return false;
    }
    return true;
  } catch (err) {
    return avisarFallo('Actualización de voluntaria', err) !== null;
  }
}

/** Baja en la nube: estado Inactivo + activo=false (Ley 29733: sin borrado físico). */
export async function darBajaVoluntario(vol) {
  const rid = String(vol._qid || '').trim();
  if (!rid) return false;
  try {
    const res = await ejecutar(`UPDATE voluntario SET estado = 'Inactivo', activo = false WHERE id = type::record($rid) RETURN AFTER;`, { rid });
    if (!comoLista(res).length) {
      avisarFallo('Baja de voluntaria', `No se encontró el registro ${vol.codigo || rid} en la base de datos.`);
      return false;
    }
    return true;
  } catch (err) {
    return avisarFallo('Baja de voluntaria', err) !== null;
  }
}

/**
 * Sesiones A6 con su asistencia nominal. Devuelve { ok, datos, error } para
 * que la vista distinga "sin sesiones" de "no se pudo leer".
 */
export async function fetchSesiones() {
  try {
    const [sesiones, asistencias] = await ejecutarLote(
      'SELECT * FROM sesion WHERE activo = true ORDER BY fecha DESC, creado_el DESC;\n'
      + 'SELECT * FROM sesion_asistencia WHERE activo = true;',
    );
    limpiarFallo('sesiones-a6');
    return { ok: true, datos: mapearSesiones(sesiones, asistencias) };
  } catch (err) {
    const error = String(err?.message || 'No se pudieron leer las sesiones de capacitación.');
    registrarFallo('sesiones-a6', 'Sesiones A6 no disponibles.', error);
    return { ok: false, datos: [], error };
  }
}

/**
 * Crea una sesión A6 y su asistencia en una sola transacción. Si algo falla,
 * no queda ni la sesión ni las asistencias a medias.
 */
export async function crearSesion(ui = {}) {
  const fecha = String(ui.fecha || '').trim();
  const tematica = String(ui.tematica || '').trim();
  const asistentes = (Array.isArray(ui.asistentes) ? ui.asistentes : [])
    .filter((a) => a && a.id)
    .map((a) => ({ id: String(a.id), codigo: String(a.codigo || '') }));

  if (!fecha) return { ok: false, error: 'Indica la fecha de la sesión.' };
  if (!tematica) return { ok: false, error: 'Indica la temática de la sesión.' };
  if (!asistentes.length && !ui.permitirSinAsistentes) {
    return { ok: false, error: 'Marca al menos una voluntaria asistente.' };
  }

  try {
    await ejecutar(consultaCrearSesion(), {
      tipo: 'capacitacion',
      fecha: `${fecha}T12:00:00Z`,
      sede: String(ui.sede || '').trim(),
      distrito: String(ui.distrito || '').trim(),
      lugares: Array.isArray(ui.lugares) ? ui.lugares : [],
      tematica,
      facilitador: String(ui.facilitadorId || '').trim(),
      facilitadorCodigo: String(ui.facilitadorCodigo || '').trim(),
      facilitadorNombre: String(ui.facilitadorNombre || '').trim(),
      adultos: Math.max(0, Number(ui.adultos) || 0),
      ninos: Math.max(0, Number(ui.ninos) || 0),
      canastas: Math.max(0, Number(ui.canastas) || 0),
      obs: String(ui.observaciones || '').trim(),
      creadoPor: nombreActivo(),
      asistentes,
    });
    return { ok: true };
  } catch (err) {
    avisarFallo('Registro de sesión de capacitación', err);
    return { ok: false, error: String(err?.message || 'No se pudo guardar la sesión.') };
  }
}

// ---------------------------------------------------------------------------
//  CRUD · Asistencia diaria (Casita del Saber)
// ---------------------------------------------------------------------------
export async function registrarAsistencia(beneficiario, estadoClave, observacion = '') {
  const inscripcionId = String(beneficiario?._inscripcionId || '');
  if (!inscripcionId) {
    avisarFallo('Asistencia', 'El usuario no tiene inscripción activa en la nube.');
    return false;
  }
  const estado = ['P', 'T', 'FJ', 'FI'].includes(estadoClave) ? estadoClave : 'P';
  const motivo = estado === 'FJ' ? String(observacion || '').trim().slice(0, 120) : '';
  if (estado === 'FJ' && !motivo) {
    avisarFallo('Asistencia', 'La falta justificada necesita un motivo.');
    return false;
  }
  try {
    // La misma transacción que usa la jornada, con un solo alumno. Así esta
    // vieja entrada no puede quedar con un SQL distinto al del guardado real.
    const { ql, params } = construirGuardadoJornada({
      dia: diaEnZona(),
      registradoPorNombre: (typeof window !== 'undefined' && localStorage.getItem('pdi_usuario_nombre')) || '',
      cambios: {
        [inscripcionId]: {
          estado,
          observacion: motivo,
          sedeId: beneficiario._sedeRawId || '',
        },
      },
    });
    await ejecutar(ql, params);
    const etiqueta = `${beneficiario?.nombres || ''} ${beneficiario?.apellidos || ''}`.trim()
      || beneficiario?.codigo
      || 'Usuario';
    void auditarEvento(
      'educativo.asistencia_individual',
      beneficiario?.codigo || etiqueta,
      `Asistencia individual de ${etiqueta}: ${estado}${motivo ? ` (${motivo})` : ''}.`,
      {
        modulo: 'Servicio de Acompañamiento Educativo',
        severidad: 'rutinario',
        entidad_tipo: 'asistencia',
        entidad_etiqueta: etiqueta,
        sede: beneficiario?.sede || null,
      },
    );
    return true;
  } catch (err) {
    avisarFallo('Registro de asistencia', err);
    return false;
  }
}

// ---------------------------------------------------------------------------
//  CRUD · Bitácora de auditoría
// ---------------------------------------------------------------------------
const CLAVE_AVISO_AUDITORIA = 'pdi_auditoria_aviso';

async function enviarBitacora(payload) {
  const res = await fetch('/api/auditoria', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (res.ok) return;
  const datos = await res.json().catch(() => ({}));
  const error = new Error(datos.error || 'No se pudo registrar.');
  // 429 sí se reintenta; un 400/403 no va a cambiar solo.
  error.permanente = res.status >= 400 && res.status < 500 && res.status !== 429;
  throw error;
}

// Una sola instancia por pestaña. Las pruebas construyen la suya con un
// almacén y un emisor falsos.
const colaAuditoria = (() => {
  try {
    const almacen = typeof localStorage !== 'undefined' ? localStorage : null;
    if (!almacen) return null;
    return crearColaAuditoria({ almacen, enviar: enviarBitacora });
  } catch {
    return null;
  }
})();

// El sello lo firma el servidor: permite escribir la outbox clínica sin cookie
// y sin que el cliente pueda inventar la autoría.
const selloAuditoria = (() => {
  try {
    const almacen = typeof localStorage !== 'undefined' ? localStorage : null;
    if (!almacen || typeof fetch !== 'function') return null;
    return crearSelloAuditoria({ almacen, fetchImpl: fetch });
  } catch {
    return null;
  }
})();

/**
 * Escribe el evento en la outbox de la base clínica. Es el respaldo durable:
 * sobrevive a que el navegador no vuelva a abrirse. Devuelve `true` si quedó
 * guardado allí.
 */
async function guardarEnOutbox(payload) {
  if (!selloAuditoria || !payload?.evento_id) return false;
  // Sin red no se puede escribir en la base: ir directo a la cola local.
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const sello = await selloAuditoria.obtener();
  if (!sello) return false;
  try {
    await ejecutar(
      `CREATE auditoria_outbox CONTENT {
        evento_id: $eid,
        sello: $sello,
        payload: $payload,
        creado_el: time::now()
      };`,
      { eid: payload.evento_id, sello, payload },
    );
    return true;
  } catch (err) {
    // Si el evento ya estaba en la outbox (reintento), no es un fallo.
    if (/idx_outbox_evento|already contains/i.test(String(err?.message || err))) return true;
    console.warn('[PDI] No se pudo escribir la outbox de auditoría:', err?.message || err);
    return false;
  }
}

/** Deja un sello listo antes de que haga falta (se llama al arrancar). */
export async function prepararSelloAuditoria() {
  if (!selloAuditoria) return null;
  // Forzar al arrancar: el sello va ligado a la identidad y una pestaña pudo
  // quedar abierta con otra cuenta.
  try { return await selloAuditoria.obtener({ forzar: true }); } catch { return null; }
}

/** Avisa como máximo una vez por sesión: un toast en cada arranque estorba. */
function avisarUnaVez(clave, titulo, mensaje, tipo = 'danger') {
  try {
    if (sessionStorage.getItem(clave) === '1') return;
    sessionStorage.setItem(clave, '1');
  } catch {}
  try { ToastView.show(titulo, mensaje, tipo); } catch {}
}

/** Estado de la cola para el indicador de la interfaz. */
export function auditoriaPendiente() {
  return colaAuditoria ? colaAuditoria.resumen() : { total: 0, listos: 0, agotados: 0 };
}

/** Reintenta los eventos que no se pudieron auditar. Idempotente por evento. */
export async function reintentarBitacorasPendientes() {
  if (!colaAuditoria) return { total: 0, listos: 0, agotados: 0, enviados: 0, guardado: true };

  const resumen = await colaAuditoria.reintentar();
  if (resumen.agotados) {
    avisarUnaVez(
      CLAVE_AVISO_AUDITORIA,
      'Auditoría pendiente',
      `${resumen.agotados} evento(s) no se pudieron enviar. No cierres sesión; avisa a coordinación.`,
    );
  } else if (resumen.total) {
    avisarUnaVez(
      CLAVE_AVISO_AUDITORIA,
      'Auditoría pendiente',
      `${resumen.total} evento(s) esperan envío. Se reintentará al volver a abrir la aplicación.`,
    );
  }
  return resumen;
}

/**
 * Al cerrar u ocultar la pestaña se disparan los pendientes con `sendBeacon`.
 * El servidor es idempotente, así que un envío repetido no duplica; la cola no
 * se borra hasta confirmar en el siguiente arranque.
 */
let ultimoBeacon = 0;

function vaciarColaConBeacon() {
  if (!colaAuditoria) return;
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return;
  // `sendBeacon` no confirma: la cola se queda y el próximo arranque reenvía
  // (el servidor deduplica). El freno evita repetir el mismo envío cada vez
  // que se cambia de pestaña.
  const ahora = Date.now();
  if (ahora - ultimoBeacon < 60_000) return;
  ultimoBeacon = ahora;
  for (const item of colaAuditoria.listos()) {
    try {
      const cuerpo = new Blob([JSON.stringify(item.payload)], { type: 'application/json' });
      navigator.sendBeacon('/api/auditoria', cuerpo);
    } catch {}
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', vaciarColaConBeacon);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') vaciarColaConBeacon();
    });
  }
}

export async function crearBitacora(entry) {
  // El servidor deriva usuario, rol e IP de la cookie de sesión: el cliente
  // no puede falsificar la autoría. Solo envía la acción y su contexto.
  const diffValido = entry.diff && typeof entry.diff === 'object' && !Array.isArray(entry.diff)
    ? [entry.diff]
    : (Array.isArray(entry.diff) ? entry.diff : null);
  const eventoId = entry.evento_id || (() => {
    try { return crypto.randomUUID(); } catch {}
    return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  })();
  const payload = {
    evento_id: eventoId,
    accion_codigo: entry.accion_codigo || entry.action || '',
    resumen: entry.resumen || entry.subtitulo || entry.detail || '',
    modulo: entry.modulo || '',
    submodulo: entry.submodulo || null,
    entidad_tipo: entry.entidad_tipo || 'sistema',
    entidad_etiqueta: entry.entidad_etiqueta || entry.entity || '',
    entity: entry.entity || '',
    detail: entry.detail || '',
    diff: diffValido,
  };
  // La sede solo viaja cuando el evento la conoce. Un «Central» por defecto
  // convertiría un dato ausente en una afirmación falsa.
  if (entry.sede) payload.sede = entry.sede;
  if (colaAuditoria) {
    const resultado = await colaAuditoria.registrar(payload, guardarEnOutbox);
    if (resultado.ok) return true;
    if (resultado.enOutbox) {
      avisarUnaVez(
        'pdi_auditoria_en_outbox',
        'Auditoría',
        'El evento quedó en la cola segura y se enviará solo.',
        'warning',
      );
      return false;
    }
    if (resultado.guardado === false) {
      avisarUnaVez(
        'pdi_auditoria_sin_almacen',
        'Auditoría',
        'No se pudo guardar el evento en este equipo. Avisa a coordinación antes de cerrar sesión.',
      );
    }
    if (resultado.descartado) {
      try {
        ToastView.show(
          'Auditoría local',
          `${resultado.descartado} evento(s) antiguo(s) se descartaron de la cola sin enviarse. Avisa a coordinación.`,
          'danger',
        );
      } catch {}
    }
    avisarFallo('Bitácora de auditoría', resultado.error);
    return false;
  }

  try {
    await enviarBitacora(payload);
    return true;
  } catch (err) {
    if (await guardarEnOutbox(payload)) {
      avisarUnaVez(
        'pdi_auditoria_en_outbox',
        'Auditoría',
        'El evento quedó en la cola segura y se enviará solo.',
        'warning',
      );
      return false;
    }
    avisarFallo('Bitácora de auditoría', err);
    return false;
  }
}

// ---------------------------------------------------------------------------
//  Colaboradores e Instituciones Aliadas (Fichas A4 y A5)
// ---------------------------------------------------------------------------

/**
 * Siguiente código correlativo, asignado por la secuencia de la base.
 *
 * El modelo solo hidrata colaboradores activos, así que numerar sobre esa
 * lista reutilizaba códigos de registros dados de baja. La secuencia cuenta
 * todos los emitidos y no depende de lo que haya en memoria.
 */
export async function siguienteCodigoColaborador() {
  try {
    const res = await ejecutar("RETURN sequence::nextval('colaborador_codigo');");
    const primero = Array.isArray(res) ? res[0] : res;
    const valor = primero && typeof primero === 'object' && 'result' in primero
      ? primero.result
      : primero;
    const n = Number(valor);
    if (!Number.isFinite(n)) return '';
    return `COL-${new Date().getFullYear()}-${String(n).padStart(3, '0')}`;
  } catch (err) {
    avisarFallo('Código de colaborador', err);
    return '';
  }
}

export async function crearColaborador(c) {
  try {
    if (c.dni) {
      const dup = comoLista(await ejecutar(
        'SELECT id FROM colaborador WHERE numero_documento = $doc AND activo = true LIMIT 1;',
        { doc: (c.dni || '').trim() }
      ));
      if (dup.length) {
        return avisarFallo('Documento duplicado', `El colaborador con DNI ${c.dni} ya está registrado.`) === null ? null : null;
      }
    }

    const res = await ejecutar(`CREATE colaborador CONTENT {
      codigo: $codigo,
      nombres: $nom,
      apellidos: $ape,
      numero_documento: $doc ?? NONE,
      telefono_celular: $cel ?? NONE,
      telefono_fijo: $fijo ?? NONE,
      email: $email ?? NONE,
      fecha_nacimiento: IF string::len($fnac) = 0 { NONE } ELSE { type::datetime($fnac) },
      direccion: $dir ?? NONE,
      distrito: $distrito,
      sede_nombre: $sede,
      institucion: $institucion ?? NONE,
      foto_url: $foto ?? NONE,
      tipo_colaborador: $tipo,
      categoria: $cat,
      codigo_modular: $modular ?? NONE,
      nivel: $nivel ?? NONE,
      turno: $turno ?? NONE,
      denominacion: $denominacion ?? NONE,
      estrategias: $estrategias,
      fecha_ingreso: type::datetime($ingreso),
      estado: $estado,
      observaciones: $obs ?? NONE,
      activo: true,
      creado_el: time::now()
    };`, {
      codigo: c.codigo,
      nom: c.nombres,
      ape: c.apellidos,
      doc: c.dni || null,
      cel: c.celular || null,
      fijo: c.telefonoFijo || null,
      email: c.email || null,
      fnac: c.fechaNacimiento || '',
      dir: c.direccion || null,
      distrito: c.distrito || distritoDeSede(c.sedeInstitucion) || 'Comas',
      sede: c.sedeInstitucion || '',
      institucion: c.institucion || null,
      foto: c.fotoUrl || null,
      tipo: c.tipoColaborador || 'Director(a) I.E.',
      cat: c.categoria || 'pdi',
      modular: c.codigoModular || null,
      nivel: c.nivel || null,
      turno: c.turno || null,
      denominacion: c.denominacion || null,
      estrategias: Array.isArray(c.estrategias) ? c.estrategias : ['Desayuno Infantil'],
      ingreso: c.fechaIngreso || new Date().toISOString().slice(0, 10),
      estado: c.estado || 'Activo',
      obs: c.observaciones || null,
    });
    const arr = comoLista(res);
    const qid = arr.length ? String(arr[0]?.id ?? arr[0]) : null;
    return { ok: true, qid };
  } catch (err) {
    return avisarFallo('Alta de colaborador', err);
  }
}

export async function actualizarColaborador(c) {
  const rid = String(c._qid || '').trim();
  if (!rid) return false;
  try {
    const res = await ejecutar(`UPDATE colaborador SET
      nombres = $nom,
      apellidos = $ape,
      numero_documento = $doc ?? NONE,
      telefono_celular = $cel ?? NONE,
      telefono_fijo = $fijo ?? NONE,
      email = $email ?? NONE,
      fecha_nacimiento = IF string::len($fnac) = 0 { NONE } ELSE { type::datetime($fnac) },
      direccion = $dir ?? NONE,
      distrito = $distrito,
      sede_nombre = $sede,
      institucion = $institucion ?? NONE,
      foto_url = $foto ?? NONE,
      tipo_colaborador = $tipo,
      categoria = $cat,
      codigo_modular = $modular ?? NONE,
      nivel = $nivel ?? NONE,
      turno = $turno ?? NONE,
      denominacion = $denominacion ?? NONE,
      estrategias = $estrategias,
      estado = $estado,
      observaciones = $obs ?? NONE
    WHERE id = type::record($rid)
    RETURN AFTER;`, {
      rid,
      nom: c.nombres,
      ape: c.apellidos,
      doc: c.dni || null,
      cel: c.celular || null,
      fijo: c.telefonoFijo || null,
      email: c.email || null,
      fnac: c.fechaNacimiento || '',
      dir: c.direccion || null,
      distrito: c.distrito || distritoDeSede(c.sedeInstitucion) || 'Comas',
      sede: c.sedeInstitucion || '',
      institucion: c.institucion || null,
      foto: c.fotoUrl || null,
      tipo: c.tipoColaborador || 'Director(a) I.E.',
      cat: c.categoria || 'pdi',
      modular: c.codigoModular || null,
      nivel: c.nivel || null,
      turno: c.turno || null,
      denominacion: c.denominacion || null,
      estrategias: Array.isArray(c.estrategias) ? c.estrategias : ['Desayuno Infantil'],
      estado: c.estado || 'Activo',
      obs: c.observaciones || null,
    });
    if (!comoLista(res).length) {
      avisarFallo('Actualización de colaborador', `No se encontró el registro ${c.codigo || rid} en la base de datos.`);
      return false;
    }
    return true;
  } catch (err) {
    return avisarFallo('Actualización de colaborador', err) !== null;
  }
}

/** Baja en la nube: estado Inactivo + activo=false (Ley 29733: sin borrado físico). */
export async function darBajaColaborador(c) {
  const rid = String(c._qid || '').trim();
  if (!rid) return false;
  try {
    const res = await ejecutar(
      `UPDATE colaborador SET estado = 'Inactivo', activo = false WHERE id = type::record($rid) RETURN AFTER;`,
      { rid }
    );
    if (!comoLista(res).length) {
      avisarFallo('Baja de colaborador', `No se encontró el registro ${c.codigo || rid} en la base de datos.`);
      return false;
    }
    return true;
  } catch (err) {
    return avisarFallo('Baja de colaborador', err) !== null;
  }
}

// ---------------------------------------------------------------------------
//  Acciones de programa (Casita del Saber y Desayuno Infantil)
// ---------------------------------------------------------------------------
/**
 * Guarda una hoja operativa en `accion_programa`. Devuelve el registro
 * mapeado o `{ ok: false }`; el llamador no debe pintar éxito sin `ok`.
 */
export async function crearAccionPrograma(registro = {}) {
  const programa = String(registro.programa || '').trim();
  const tipo = String(registro.tipo || '').trim();
  if (!programa || !tipo) {
    return { ok: false, error: 'Falta el programa o el tipo de acción.' };
  }
  const origen = String(
    registro.origenId || registro.id
    || `${tipo}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  ).trim();
  const fecha = registro.fecha || new Date().toISOString().slice(0, 10);
  try {
    const res = await ejecutar(`CREATE accion_programa CONTENT {
      programa: $programa,
      tipo: $tipo,
      origen_id: $origen,
      fecha: type::datetime($fecha),
      sede: $sede,
      distrito: $distrito,
      modalidad: $modalidad,
      estrategia: $estrategia,
      facilitadora: $facilitadora,
      grupo_etario: $grupo ?? NONE,
      establecimiento_salud: $establecimiento ?? NONE,
      resultado_hb: $resultado ?? NONE,
      beneficiario_id: $beneficiarioId ?? NONE,
      beneficiario_nombre: $beneficiarioNombre ?? NONE,
      participantes_adultos: $adultos,
      participantes_ninos: $ninos,
      participantes: $participantes,
      lugares_participantes: $lugares,
      familias_orientadas: $familias,
      libros: $libros,
      canastas: $canastas,
      acciones: $acciones,
      tematicas: $tematicas,
      intervenciones: $intervenciones,
      items: $items,
      observaciones: $observaciones,
      observaciones_detalle: $detalle,
      notas: $notas,
      creado_por: $por,
      activo: true,
      creado_el: time::now()
    } RETURN AFTER;`, {
      programa,
      tipo,
      origen,
      fecha,
      sede: String(registro.sede || '').trim() || 'Sin sede',
      distrito: String(registro.distrito || '').trim() || 'Comas',
      modalidad: String(registro.modalidad || '').trim() || 'Comunitaria',
      estrategia: String(registro.estrategia || '').trim(),
      facilitadora: String(registro.facilitadora || '').trim() || nombreActivo(),
      grupo: registro.grupoEtario ? String(registro.grupoEtario).trim() : null,
      establecimiento: registro.establecimientoSalud ? String(registro.establecimientoSalud).trim() : null,
      resultado: registro.resultadoHb ? String(registro.resultadoHb).trim() : null,
      beneficiarioId: registro.beneficiarioId ? String(registro.beneficiarioId) : null,
      beneficiarioNombre: registro.beneficiarioNombre ? String(registro.beneficiarioNombre).trim() : null,
      adultos: Math.max(0, Number(registro.participantesAdultos) || 0),
      ninos: Math.max(0, Number(registro.participantesNinos) || 0),
      participantes: Math.max(0, Number(registro.participantes) || 0),
      lugares: String(registro.lugaresParticipantes || '').trim(),
      familias: Math.max(0, Number(registro.familiasOrientadas) || 0),
      libros: Math.max(0, Number(registro.libros) || 0),
      canastas: Math.max(0, Number(registro.canastas) || 0),
      acciones: Array.isArray(registro.acciones) ? registro.acciones.map(String) : [],
      tematicas: Array.isArray(registro.tematicas) ? registro.tematicas.map(String) : [],
      intervenciones: Array.isArray(registro.intervenciones) ? registro.intervenciones.map(String) : [],
      items: registro.observacionesItems && typeof registro.observacionesItems === 'object'
        ? registro.observacionesItems
        : {},
      observaciones: String(registro.observaciones || '').trim(),
      detalle: String(registro.observacionesDetalle || '').trim(),
      notas: String(registro.notas || '').trim(),
      por: String(registro.creadoPor || nombreActivo()).trim(),
    });
    const fila = comoLista(res)[0];
    if (!fila) return { ok: false, error: 'No se pudo guardar la acción.' };
    return { ok: true, registro: mapearAccion(fila) };
  } catch (err) {
    const error = String(err?.message || 'No se pudo guardar la acción.');
    avisarFallo('Registro de acción de programa', err);
    return { ok: false, error };
  }
}

/**
 * Filas crudas de las acciones activas, de la más reciente a la más antigua.
 *
 * Devuelve las filas tal cual: el mapeo lo hace `aplicarDatos()` del store.
 * Mapearlas aquí y volver a mapearlas en el store borraba los campos
 * específicos de cada hoja (`familias_orientadas`, `observaciones_detalle`…).
 */
export async function fetchAccionesPrograma() {
  return comoLista(await ejecutar(
    `SELECT * FROM accion_programa WHERE activo = true ORDER BY fecha DESC, creado_el DESC;`,
  ));
}

/** Sube una sola vez las hojas que quedaron en localStorage. */
export async function migrarAccionesPrograma(lista = []) {
  const resumen = { migrados: 0, omitidos: 0, errores: 0 };
  for (const item of Array.isArray(lista) ? lista : []) {
    const origen = String(item?.id || item?.origenId || '').trim();
    if (!origen) { resumen.errores += 1; continue; }
    try {
      const existe = comoLista(await ejecutar(
        `SELECT VALUE id FROM accion_programa WHERE origen_id = $origen LIMIT 1;`,
        { origen },
      ));
      if (existe.length) { resumen.omitidos += 1; continue; }
      const res = await crearAccionPrograma({ ...item, origenId: origen });
      if (res.ok) resumen.migrados += 1;
      else resumen.errores += 1;
    } catch {
      resumen.errores += 1;
    }
  }
  return resumen;
}

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.DB = {
    iniciarCapaDatos, suscribirEstado, estadoActual, aplicarSnapshotInicial,
    hidratarDesdeSurreal, refrescarDesdeNube, reintentarAhora, ultimoError, ultimaHidratacion,
    crearColaborador, actualizarColaborador, darBajaColaborador, siguienteCodigoColaborador
  };
}
