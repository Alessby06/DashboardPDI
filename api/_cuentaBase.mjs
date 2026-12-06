// ===========================================================================
//  CUENTAS DE LA APLICACIÓN
// ===========================================================================
//  Login real, sesión de servidor y perfil. Vive en api/ para que la Function
//  de Vercel y el middleware de desarrollo compartan exactamente la misma
//  lógica.
//
//  Modelo de seguridad:
//    - La contraseña se guarda como hash Argon2id generado por SurrealDB.
//    - Ese hash se cifra con AES-256-GCM usando un secreto derivado de
//      CUENTAS_SECRETO, que solo vive en el servidor.
//    - La tabla `cuenta` está en otra base (pdi_auth_ns/pdi_cuentas) y el
//      usuario del navegador (`pdi_web`) no puede autenticarse contra ella:
//      comprobado, el signin responde 401. El aislamiento de la tabla depende
//      de que pdi_web siga sin acceso a ese namespace; si algún día se le da,
//      el hash cifrado deja de estar fuera del alcance del cliente.
//    - La sesión es una cookie HttpOnly firmada con HMAC-SHA256, de 8 horas
//      deslizantes. El navegador no puede leerla ni modificarla.
//    - La recuperación es una clave temporal generada desde administración.
// ===========================================================================
import crypto from 'node:crypto';
import { crearLimite } from './_limite.mjs';
import { lit, litLista } from './_sqlLit.mjs';
import { resolverEvento, sqlInsertarEvento, normalizarSeveridadHistorica } from './_auditoriaEvento.mjs';
import { construirConsultaBitacora, construirConteo, construirFacets } from './_auditoriaConsulta.mjs';

const DURACION_SESION_MS = 8 * 60 * 60 * 1000;
// La cookie se renueva con la actividad, pero ninguna sesión puede superar
// este tope absoluto desde el login. Evita que una cookie robada viva para
// siempre mientras la víctima siga navegando.
const DURACION_MAXIMA_SESION_MS = 12 * 60 * 60 * 1000;
const NOMBRE_COOKIE = 'pdi_cuenta';
const MAX_INTENTOS = 8;
const BLOQUEO_INTENTOS_MS = 15 * 60 * 1000;
const MAX_FOTO_BYTES = 160 * 1024;

/** Secreto de firma/cifrado. Nunca sale del servidor. */
export function secretoDe(env = {}) {
  // Secreto propio de las cuentas. No depende de la contraseña de la base:
  // rotar `pdi_web` no debe dejar ilegibles los hashes.
  const dedicado = String(env.CUENTAS_SECRETO || '').trim();
  if (dedicado) return 'pdi-cuentas-v1:' + dedicado;

  // Compatibilidad con el esquema anterior mientras se ejecuta la migración.
  const base = String(env.SURREAL_PASS || '').trim();
  if (!base) {
    throw new Error('Falta CUENTAS_SECRETO (o SURREAL_PASS en el esquema anterior).');
  }
  return 'pdi-auth-v1:' + base;
}

/** Configuración de la base de cuentas. */
export function configDe(env = {}) {
  const url = String(
    env.SURREAL_AUTH_URL || env.SURREAL_URL || env.PUBLIC_SURREAL_URL || '',
  )
    .trim()
    .replace(/^ws:/, 'http:')
    .replace(/^wss:/, 'https:')
    .replace(/\/+$/, '');
  const cfg = {
    url,
    ns: env.SURREAL_AUTH_NS || env.SURREAL_NS || env.PUBLIC_SURREAL_NS,
    db: env.SURREAL_AUTH_DB || env.SURREAL_DB || env.PUBLIC_SURREAL_DB,
    user: env.SURREAL_AUTH_USER || env.SURREAL_USER,
    pass: env.SURREAL_AUTH_PASS || env.SURREAL_PASS,
    secreto: secretoDe(env),
  };
  if (!cfg.url || !cfg.ns || !cfg.db || !cfg.user || !cfg.pass) {
    throw new Error('Faltan credenciales de la base de cuentas en el servidor.');
  }
  return cfg;
}

// --- Cifrado del hash -------------------------------------------------------

function claveAes(secreto) {
  return crypto.createHash('sha256').update(String(secreto)).digest();
}

export function cifrar(texto, secreto) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', claveAes(secreto), iv);
  const datos = Buffer.concat([cipher.update(String(texto), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), datos.toString('base64url')].join('.');
}

export function descifrar(paquete, secreto) {
  const partes = String(paquete || '').split('.');
  if (partes.length !== 4 || partes[0] !== 'v1') throw new Error('Hash ilegible');
  const iv = Buffer.from(partes[1], 'base64url');
  const tag = Buffer.from(partes[2], 'base64url');
  const datos = Buffer.from(partes[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', claveAes(secreto), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(datos), decipher.final()]).toString('utf8');
}

// --- TOTP (segundo factor) --------------------------------------------------

const ALFABETO_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Codificar(buffer) {
  let bits = 0;
  let valor = 0;
  let salida = '';
  for (const byte of buffer) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO_BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) salida += ALFABETO_BASE32[(valor << (5 - bits)) & 31];
  return salida;
}

function base32Decodificar(texto) {
  const limpio = String(texto || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let valor = 0;
  const bytes = [];
  for (const caracter of limpio) {
    const indice = ALFABETO_BASE32.indexOf(caracter);
    if (indice < 0) continue;
    valor = (valor << 5) | indice;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generarSecretoTotp() {
  return base32Codificar(crypto.randomBytes(20));
}

/** Comparación en tiempo constante: un `===` filtra por el primer dígito. */
function compararCodigos(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function codigoTotp(secreto, instante = Date.now()) {
  const contador = Math.floor(instante / 30000);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(contador));
  const hmac = crypto.createHmac('sha1', base32Decodificar(secreto)).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const valor = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(valor).padStart(6, '0');
}

/**
 * Verifica un código y devuelve el paso usado, o null.
 * - Acepta solo el paso actual y el anterior (tolera relojes atrasados).
 * - Nunca acepta un paso ya consumido: el llamador guarda el contador.
 */
export function verificarTotp(secreto, codigo, ultimoContador = 0, instante = Date.now()) {
  const limpio = String(codigo || '').replace(/\D/g, '');
  if (limpio.length !== 6) return null;
  const actual = Math.floor(instante / 30000);
  const usados = Number(ultimoContador) || 0;
  for (const delta of [0, -1]) {
    const contador = actual + delta;
    if (contador <= usados) continue;
    if (compararCodigos(codigoTotp(secreto, contador * 30000), limpio)) return contador;
  }
  return null;
}

// --- Sesión -----------------------------------------------------------------

function firma(payload, secreto) {
  return crypto.createHmac('sha256', String(secreto)).update(payload).digest('base64url');
}

export function firmarSesion(datos, secreto) {
  const payload = Buffer.from(JSON.stringify(datos), 'utf8').toString('base64url');
  return `${payload}.${firma(payload, secreto)}`;
}

export function verificarSesion(token, secreto) {
  const partes = String(token || '').split('.');
  if (partes.length !== 2) return null;
  const [payload, recibida] = partes;
  const esperada = firma(payload, secreto);
  const a = Buffer.from(recibida);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const datos = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!datos || !datos.sub || !datos.exp || Number(datos.exp) <= Date.now()) return null;
    return datos;
  } catch {
    return null;
  }
}

// --- Sello de eventos de auditoría ------------------------------------------
//  Cuando la API no responde, el navegador puede dejar el evento en la outbox
//  clínica. El sello es lo que mantiene la autoría en el servidor: attests
//  identidad, rol, IP y momento con un HMAC que el cliente no puede fabricar.
//  Va ligado a un lote, no a un evento concreto, para poder cachearlo y
//  usarlo sin red.

const DURACION_SELLO_MS = 7 * 24 * 60 * 60 * 1000;

export function firmarSello(datos, secreto) {
  const payload = Buffer.from(JSON.stringify(datos), 'utf8').toString('base64url');
  return `${payload}.${firma(payload, secreto)}`;
}

export function verificarSello(sello, secreto, ahora = Date.now()) {
  const partes = String(sello || '').split('.');
  if (partes.length !== 2) return null;
  const [payload, recibida] = partes;
  const esperada = firma(payload, secreto);
  const a = Buffer.from(recibida);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const datos = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!datos || datos.v !== 1 || !datos.sub || !datos.exp) return null;
    if (Number(datos.exp) <= ahora) return null;
    return datos;
  } catch {
    return null;
  }
}

// --- Validaciones -----------------------------------------------------------

export function validarUsuario(valor) {
  const usuario = String(valor || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(usuario)) {
    return { ok: false, usuario, error: 'El usuario debe tener entre 3 y 32 caracteres: letras minúsculas, números, punto, guion o guion bajo.' };
  }
  return { ok: true, usuario, error: '' };
}

export function validarClave(valor) {
  const clave = String(valor || '');
  if (clave.length < 10) return 'La contraseña debe tener al menos 10 caracteres.';
  if (clave.length > 128) return 'La contraseña no puede superar los 128 caracteres.';
  if (!clave.trim()) return 'La contraseña no puede ser solo espacios.';
  return '';
}

/**
 * Contraseña temporal de alta o de reinicio. Se muestra una sola vez y la
 * persona debe cambiarla al entrar. Sin caracteres ambiguos (O/0, I/l/1) para
 * que se pueda dictar por teléfono sin errores.
 */
export function generarClaveTemporal(largo = 16) {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let clave = '';
  for (let i = 0; i < largo; i += 1) {
    clave += alfabeto[crypto.randomInt(0, alfabeto.length)];
  }
  return clave;
}

/**
 * Código corto de referencia para una solicitud de recuperación. Solo letras
 * mayúsculas y números, sin O/0 ni I/1, para dictarlo por teléfono.
 */
export function generarCodigoRecuperacion() {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let codigo = '';
  for (let i = 0; i < 6; i += 1) {
    codigo += alfabeto[crypto.randomInt(0, alfabeto.length)];
  }
  return codigo;
}

/** Roles que la aplicación reconoce. Un rol desconocido no da acceso a nada. */
export const ROLES_VALIDOS = ['coord', 'facilitadora', 'promotora', 'social', 'admin'];

export function validarNombre(valor) {
  const nombre = String(valor || '').trim().replace(/\s+/g, ' ');
  if (nombre.length < 2 || nombre.length > 80) return { ok: false, nombre, error: 'El nombre debe tener entre 2 y 80 caracteres.' };
  return { ok: true, nombre, error: '' };
}

export function validarCorreo(valor) {
  const correo = String(valor || '').trim().toLowerCase();
  if (!correo) return { ok: true, correo: '', error: '' };
  if (correo.length > 120 || !/^[^\s@]+@[^\s@]+\.(com|org|pe)$/.test(correo)) {
    return { ok: false, correo, error: 'El correo debe tener @ y terminar en .com, .org o .pe.' };
  }
  return { ok: true, correo, error: '' };
}

export function validarTelefono(valor) {
  const crudo = String(valor || '').trim();
  if (!crudo) return { ok: true, telefono: '', error: '' };
  const telefono = crudo.replace(/\D/g, '');
  if (!/^9\d{8}$/.test(telefono)) {
    return { ok: false, telefono: crudo, error: 'El teléfono debe tener 9 dígitos y empezar con 9.' };
  }
  return { ok: true, telefono, error: '' };
}

// --- SurrealDB --------------------------------------------------------------

// Un token por configuración (url + ns + db + usuario). Antes había una sola
// entrada: al alternar la base de cuentas y la clínica, cada viaje invalidaba
// el token del otro y se pagaba un `/signin` extra por petición.
const cacheTokens = new Map();
const MAX_TOKENS_CACHEADOS = 8;

async function tokenDe(cfg) {
  const claveCache = cfg.url + '|' + cfg.ns + '|' + cfg.db + '|' + cfg.user;
  const guardado = cacheTokens.get(claveCache);
  if (guardado && guardado.exp > Date.now() + 60_000) {
    return guardado.token;
  }
  const res = await fetch(cfg.url + '/signin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ user: cfg.user, pass: cfg.pass, ns: cfg.ns, db: cfg.db }),
  });
  if (!res.ok) throw new Error('El servidor no pudo autenticarse contra la base (' + res.status + ').');
  const datos = await res.json();
  if (!datos?.token) throw new Error('La base no devolvió un token de servicio.');
  // El token de `pdi_auth` vive 15 minutos: se renueva a los 10, no a los 20.
  cacheTokens.set(claveCache, { token: datos.token, exp: Date.now() + 10 * 60 * 1000 });
  if (cacheTokens.size > MAX_TOKENS_CACHEADOS) {
    const ahora = Date.now();
    for (const [clave, valor] of cacheTokens) {
      if (valor.exp <= ahora) cacheTokens.delete(clave);
    }
    while (cacheTokens.size > MAX_TOKENS_CACHEADOS) {
      cacheTokens.delete(cacheTokens.keys().next().value);
    }
  }
  return datos.token;
}

/** Configuración de la base clínica (personas, inscripciones, etc.). */
export function configClinicaDe(env = {}) {
  const url = String(
    env.SURREAL_URL || env.PUBLIC_SURREAL_URL || '',
  )
    .trim()
    .replace(/^ws:/, 'http:')
    .replace(/^wss:/, 'https:')
    .replace(/\/+$/, '');
  const cfg = {
    url,
    ns: env.SURREAL_NS || env.PUBLIC_SURREAL_NS,
    db: env.SURREAL_DB || env.PUBLIC_SURREAL_DB,
    user: env.SURREAL_USER,
    pass: env.SURREAL_PASS,
  };
  if (!cfg.url || !cfg.ns || !cfg.db || !cfg.user || !cfg.pass) {
    throw new Error('Faltan credenciales clínicas en el servidor.');
  }
  return cfg;
}

/** Sesión autenticada para endpoints que necesitan rol y sedes. */
export async function sesionDeRequest(request, env = {}) {
  return sesionDe(request, configDe(env));
}

/**
 * Ejecuta varias sentencias en un solo viaje a la base y devuelve una lista
 * con el resultado de cada una, en el mismo orden.
 *
 * Cada viaje cuesta ~200 ms, así que la sesión y su consulta principal viajan
 * juntas: la verificación se hace con el primer resultado y el resto se usa
 * solo si la cuenta tiene permiso.
 */
export async function consultaLote(cfg, sentencias) {
  const lista = Array.isArray(sentencias) ? sentencias : [sentencias];
  const token = await tokenDe(cfg);
  const res = await fetch(cfg.url + '/sql', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'surreal-ns': cfg.ns,
      'surreal-db': cfg.db,
      'Content-Type': 'text/plain',
      Accept: 'application/json',
    },
    body: lista.join('\n'),
  });
  const texto = await res.text();
  let datos;
  try { datos = JSON.parse(texto); } catch { throw new Error('Respuesta ilegible de la base.'); }
  if (!Array.isArray(datos)) {
    throw new Error(String(datos?.details || datos?.error || 'Error de base de datos.'));
  }
  const error = datos.find((d) => d && d.status === 'ERR');
  if (error) throw new Error(String(error.result || 'Error de base de datos.'));
  return datos.map((d) => (d && d.status === 'OK' ? d.result : null));
}

/** Ejecuta SurrealQL y devuelve el resultado de la última sentencia correcta. */
export async function consulta(cfg, sql) {
  const resultados = await consultaLote(cfg, [sql]);
  return resultados.length ? resultados[resultados.length - 1] : null;
}

export async function hashClave(cfg, clave) {
  return String(await consulta(cfg, `RETURN crypto::argon2::generate(${lit(clave)});`));
}

export async function compararClave(cfg, hash, clave) {
  return Boolean(await consulta(cfg, `RETURN crypto::argon2::compare(${lit(hash)}, ${lit(clave)});`));
}

// --- Utilidades HTTP --------------------------------------------------------

function json(datos, status = 200, cookies = []) {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(datos), { status, headers });
}

function leerCookie(request, nombre) {
  const raw = request.headers.get('cookie') || '';
  for (const parte of raw.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nombre) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return null;
}

function cookieSesion(request, datos, cfg) {
  const token = firmarSesion(datos, cfg.secreto);
  const seguro = new URL(request.url).protocol === 'https:';
  return `${NOMBRE_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(DURACION_SESION_MS / 1000)}${seguro ? '; Secure' : ''}`;
}

function cookieBorrada() {
  return `${NOMBRE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function ipDe(request) {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('x-real-ip')
    || 'local';
}

/** Identificador estable de la IP, sin guardar la dirección en claro. */
function ipHash(ip) {
  return crypto.createHash('sha256').update(String(ip || 'local')).digest('hex').slice(0, 32);
}

/** Igual que ipHash, pero ligado al secreto del servidor. Se usa en la
 *  recuperación para que el hash no sea reversible por diccionario de IPs. */
function ipHashRecuperacion(ip, secreto) {
  return crypto.createHash('sha256')
    .update(String(ip || 'local') + '|' + String(secreto || ''))
    .digest('hex')
    .slice(0, 32);
}

/** Minutos que quedan de bloqueo; 0 si no hay bloqueo vigente. */
function minutosDeBloqueo(valor) {
  if (!valor) return 0;
  const instante = new Date(valor).getTime();
  if (!Number.isFinite(instante)) return 0;
  return instante > Date.now() ? Math.ceil((instante - Date.now()) / 60000) : 0;
}

/** Cuenta los intentos de una IP; al llegar al límite la bloquea 15 min. */
async function registrarIntentoIp(cfg, ip, exito) {
  const hash = ipHash(ip);
  const filas = await consulta(cfg, `SELECT id, intentos FROM intento_login WHERE ip_hash = ${lit(hash)} LIMIT 1;`);
  const fila = Array.isArray(filas) && filas.length ? filas[0] : null;

  if (exito) {
    if (fila) {
      await consulta(cfg, `UPDATE ${idRegistro(String(fila.id))} SET intentos = 0, bloqueado_hasta = NONE;`);
    }
    return;
  }

  const intentos = (Number(fila?.intentos) || 0) + 1;
  const bloqueo = intentos >= MAX_INTENTOS
    ? `time::now() + ${Math.floor(BLOQUEO_INTENTOS_MS / 1000)}s`
    : 'NONE';
  if (fila) {
    await consulta(cfg, `UPDATE ${idRegistro(String(fila.id))} SET intentos = ${intentos}, bloqueado_hasta = ${bloqueo};`);
  } else {
    await consulta(cfg, `CREATE intento_login CONTENT {
      ip_hash: ${lit(hash)},
      intentos: ${intentos},
      bloqueado_hasta: ${bloqueo},
      actualizado_el: time::now()
    };`);
  }
}

/** Cuenta los fallos de una cuenta concreta; bloquea al llegar al límite. */
async function registrarIntentoCuenta(cfg, cuenta, exito) {
  if (exito) {
    await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET intentos_fallidos = 0, bloqueado_hasta = NONE;`);
    return;
  }
  const intentos = (Number(cuenta.intentos_fallidos) || 0) + 1;
  const bloqueo = intentos >= MAX_INTENTOS
    ? `time::now() + ${Math.floor(BLOQUEO_INTENTOS_MS / 1000)}s`
    : 'NONE';
  await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET intentos_fallidos = ${intentos}, bloqueado_hasta = ${bloqueo};`);
}

async function ipBloqueada(cfg, ip) {
  const hash = ipHash(ip);
  const filas = await consulta(cfg, `SELECT bloqueado_hasta FROM intento_login WHERE ip_hash = ${lit(hash)} LIMIT 1;`);
  return Array.isArray(filas) && filas.length ? minutosDeBloqueo(filas[0].bloqueado_hasta) : 0;
}

function origenValido(request) {
  const origen = request.headers.get('origin');
  if (!origen) return true;
  try { return new URL(origen).host === new URL(request.url).host; } catch { return false; }
}

async function cuerpo(request) {
  const largo = Number(request.headers.get('content-length') || 0);
  if (largo > 2 * 1024 * 1024) throw new Error('La petición es demasiado grande.');
  const texto = await request.text();
  if (texto.length > 2 * 1024 * 1024) throw new Error('La petición es demasiado grande.');
  if (!texto) return {};
  try { return JSON.parse(texto); } catch { throw new Error('El cuerpo no es JSON válido.'); }
}

/** Id de registro seguro para SurrealQL (`cuenta:abc123`). */
function idRegistro(id) {
  const texto = String(id || '');
  if (!/^[a-z_]+:[A-Za-z0-9_]+$/.test(texto)) throw new Error('Identificador de cuenta no válido.');
  return texto;
}

async function cuentaPorId(cfg, id) {
  const fila = await consulta(cfg, `SELECT * FROM ${idRegistro(id)} LIMIT 1;`);
  return Array.isArray(fila) && fila.length ? fila[0] : null;
}

async function cuentaPorUsuario(cfg, usuario) {
  const fila = await consulta(cfg, `SELECT * FROM cuenta WHERE usuario = ${lit(usuario)} LIMIT 1;`);
  return Array.isArray(fila) && fila.length ? fila[0] : null;
}

function publica(cuenta) {
  return {
    id: String(cuenta.id),
    usuario: cuenta.usuario,
    nombre: cuenta.nombre,
    correo: cuenta.correo || '',
    telefono: cuenta.telefono || '',
    rol: cuenta.rol,
    activo: cuenta.activo !== false,
    sedes: Array.isArray(cuenta.sedes) ? cuenta.sedes : [],
    foto: cuenta.foto || '',
    debeCambiarClave: Boolean(cuenta.debe_cambiar_clave),
    totpActivo: Boolean(cuenta.totp_activo),
    creadoEl: cuenta.creado_el || null,
    actualizadoEl: cuenta.actualizado_el || null,
  };
}

/**
 * Columnas que necesita la lista de cuentas. Deja fuera la foto (52,9 KB de
 * los 55,2 KB de la tabla) y todo lo que no debe salir de la base: el hash
 * cifrado, el secreto TOTP, la versión de sesión y los intentos fallidos.
 * La sesión y el perfil siguen usando `publica()` con la foto incluida.
 */
export const COLUMNAS_CUENTA_LISTA = [
  'id', 'usuario', 'nombre', 'correo', 'telefono', 'rol', 'activo', 'sedes',
  'debe_cambiar_clave', 'totp_activo', 'creado_el', 'actualizado_el',
].join(', ');

/** Límite de la bitácora: 200 por defecto y un techo de 1000 por petición. */
export const LIMITE_AUDITORIA = 200;

export function normalizarLimiteAuditoria(valor) {
  const numero = Math.trunc(Number(valor));
  if (!Number.isFinite(numero) || numero < 1) return LIMITE_AUDITORIA;
  return Math.min(numero, 1000);
}

function datosSesion(cuenta, emitida = Date.now()) {
  return {
    sub: String(cuenta.id),
    usuario: cuenta.usuario,
    rol: cuenta.rol,
    nombre: cuenta.nombre,
    // Versión de sesión: se incrementa al cambiar o restablecer la contraseña.
    // Las cookies anteriores dejan de valer en cuanto el número no coincide.
    sv: Number(cuenta.session_version || 0),
    // Instante del login. No se renueva con la actividad: marca el tope
    // absoluto de 12 horas.
    iat: Number(emitida) || Date.now(),
    exp: Date.now() + DURACION_SESION_MS,
  };
}

const ETIQUETAS_CAMBIO = {
  nombre: 'Nombre',
  correo: 'Correo',
  telefono: 'Teléfono',
  usuario: 'Usuario',
  rol: 'Rol',
  sedes: 'Sedes',
  activo: 'Estado',
  foto: 'Foto',
};

/** Resume el diff para la segunda línea de la tabla, no para el panel. */
function resumenCambios(diff) {
  if (!Array.isArray(diff) || !diff.length) return '';
  return diff.slice(0, 3).map((d) => {
    const campo = ETIQUETAS_CAMBIO[d.campo] || d.etiqueta || d.campo || 'Campo';
    const antes = d.antes === '' || d.antes === null || d.antes === undefined ? '(vacío)' : d.antes;
    const despues = d.despues === '' || d.despues === null || d.despues === undefined ? '(vacío)' : d.despues;
    return `${campo}: ${antes} → ${despues}`;
  }).join(' · ').slice(0, 300);
}

/**
 * Escribe un evento en la bitácora. `autor` sale de la sesión, nunca del
 * cuerpo de la petición. La IP no forma parte del evento: el autor es quien
 * responde por el cambio.
 */
async function auditar(cfg, { autor, codigo, entidad, resumen, detalle = '', cambios = null, sede = null } = {}) {
  try {
    const quien = autor || {};
    const evento = resolverEvento(codigo);
    const destino = entidad || {
      tipo: 'cuenta',
      id: String(quien.id || ''),
      etiqueta: String(quien.usuario || quien.nombre || ''),
    };

    await consulta(cfg, sqlInsertarEvento({
      eventoId: crypto.randomUUID(),
      autor: {
        id: String(quien.id || ''),
        nombre: String(quien.nombre || 'Sistema'),
        usuario: String(quien.usuario || ''),
        rol: String(quien.rol || 'Sistema'),
      },
      accionCodigo: evento.codigo,
      titulo: evento.etiqueta,
      entidad: {
        tipo: String(destino.tipo || 'cuenta'),
        id: String(destino.id || ''),
        etiqueta: String(destino.etiqueta || ''),
      },
      modulo: evento.modulo,
      submodulo: null,
      severidad: evento.severidad,
      resumen,
      detalle,
      cambios,
      sede,
    }));
  } catch (err) {
    console.error('[cuenta] no se pudo auditar:', err?.message || err);
  }
}

/**
 * Verifica la cookie y, opcionalmente, trae en el mismo viaje las consultas
 * que necesita el llamador. `extras` puede ser una sentencia o una lista; el
 * resultado queda en `sesion.extra` con la misma forma.
 */
async function sesionDe(request, cfg, extras = null) {
  const token = leerCookie(request, NOMBRE_COOKIE);
  const datos = verificarSesion(token, cfg.secreto);
  if (!datos) return null;

  // Un fallo de base NO es una sesión inválida: debe propagarse para que el
  // llamador responda 5xx sin borrar la cookie. Si se confundieran, una caída
  // transitoria de SurrealDB cerraría la sesión de todos los usuarios.
  // Las cookies anteriores no llevaban `iat`. Se les da una ventana nueva
  // cuando el servidor las reemite; no se pueden prolongar más de 12 h.
  const emitida = Number(datos.iat) || 0;
  if (emitida && Date.now() - emitida > DURACION_MAXIMA_SESION_MS) return null;

  const lista = Array.isArray(extras) ? extras : (extras ? [extras] : []);
  let cuenta = null;
  let extra = null;

  if (lista.length) {
    const [fila, ...resto] = await consultaLote(cfg, [
      `SELECT * FROM ${idRegistro(datos.sub)} LIMIT 1;`,
      ...lista,
    ]);
    cuenta = Array.isArray(fila) && fila.length ? fila[0] : null;
    extra = Array.isArray(extras) ? resto : resto[0];
  } else {
    cuenta = await cuentaPorId(cfg, datos.sub);
  }

  if (!cuenta || cuenta.activo === false) return null;
  if (Number(datos.sv || 0) !== Number(cuenta.session_version || 0)) return null;
  return lista.length ? { cuenta, datos, extra } : { cuenta, datos };
}

/**
 * Comprueba la cookie de sesión sin devolver datos de la cuenta. La usa el
 * endpoint que entrega el token de base de datos: sin sesión no hay token.
 */
export async function sesionValida(request, env = {}) {
  const cfg = configDe(env);
  return Boolean(await sesionDe(request, cfg));
}

/** Una clave temporal solo permite iniciar sesión y cambiarla. */
function bloqueoClaveTemporal(cuenta) {
  if (!cuenta?.debe_cambiar_clave) return null;
  return json({
    ok: false,
    error: 'Debes cambiar la contraseña temporal antes de continuar.',
    cambioClaveRequerido: true,
  }, 403);
}

// --- Acciones ---------------------------------------------------------------

/**
 * Solicitud pública de recuperación. No consulta `cuenta`: registra siempre
 * para no revelar si el usuario existe. Devuelve el código vigente si ya hay
 * una solicitud pendiente reciente. No genera ni entrega claves.
 */
async function solicitarRecuperacion(request, cfg) {
  if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);

  let entrada;
  try {
    entrada = await cuerpo(request);
  } catch {
    return json({ ok: false, error: 'Solicitud no válida.' }, 400);
  }

  // Honeypot: un humano no lo ve; los bots lo rellenan.
  if (String(entrada.hp || '').trim()) {
    return json({ ok: false, error: 'No se pudo procesar la solicitud.' }, 400);
  }

  // Tiempo mínimo de llenado: el diálogo envía el instante en que se abrió.
  const enviado = Number(entrada.ts);
  const ahora = Date.now();
  if (!Number.isFinite(enviado) || ahora - enviado < 1500 || ahora - enviado > 2 * 60 * 60 * 1000) {
    return json({ ok: false, error: 'No se pudo procesar la solicitud.' }, 400);
  }

  const validado = validarUsuario(entrada.usuario);
  if (!validado.ok) return json({ ok: false, error: validado.error }, 400);
  const usuario = validado.usuario;

  const hashIp = ipHashRecuperacion(ipDe(request), cfg.secreto);

  // Límite por origen y global. La tabla es pequeña: un count por carga basta.
  const [porIp] = (await consulta(cfg, `
    SELECT count() AS total FROM solicitud_recuperacion
    WHERE ip_hash = ${lit(hashIp)} AND creado_el > time::now() - 1h
    GROUP ALL;`)) || [];
  if (Number(porIp?.total || 0) >= 5) {
    return json({ ok: false, error: 'Demasiadas solicitudes desde esta conexión. Intenta más tarde.' }, 429);
  }

  const [global] = (await consulta(cfg, `
    SELECT count() AS total FROM solicitud_recuperacion
    WHERE creado_el > time::now() - 1h
    GROUP ALL;`)) || [];
  if (Number(global?.total || 0) >= 50) {
    return json({ ok: false, error: 'El servicio está recibiendo muchas solicitudes. Intenta más tarde.' }, 429);
  }

  // Una pendiente por usuario y 30 minutos: si existe, devuelve su código.
  const pendiente = await consulta(cfg, `
    SELECT codigo FROM solicitud_recuperacion
    WHERE usuario = ${lit(usuario)} AND estado = 'pendiente'
      AND creado_el > time::now() - 30m
    ORDER BY creado_el DESC LIMIT 1;`);
  const fila = Array.isArray(pendiente) ? pendiente[0] : null;
  if (fila && fila.codigo) return json({ ok: true, codigo: fila.codigo });

  let codigo = '';
  for (let intento = 0; intento < 5; intento += 1) {
    const candidato = generarCodigoRecuperacion();
    const usado = await consulta(cfg, `
      SELECT VALUE codigo FROM solicitud_recuperacion
      WHERE codigo = ${lit(candidato)} LIMIT 1;`);
    if (!Array.isArray(usado) || usado.length === 0) {
      codigo = candidato;
      break;
    }
  }
  if (!codigo) {
    return json({ ok: false, error: 'No se pudo registrar la solicitud. Intenta de nuevo.' }, 500);
  }

  await consulta(cfg, `
    CREATE solicitud_recuperacion CONTENT {
      usuario: ${lit(usuario)},
      codigo: ${lit(codigo)},
      estado: 'pendiente',
      creado_el: time::now(),
      ip_hash: ${lit(hashIp)}
    };`);

  return json({ ok: true, codigo });
}

async function login(request, cfg) {
  if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
  const ip = ipDe(request);

  // El bloqueo por IP y por cuenta vive en la base de cuentas: sobrevive a
  // reinicios y se comparte entre instancias. El mensaje no revela si el
  // usuario existe.
  if (await ipBloqueada(cfg, ip)) {
    return json({ ok: false, error: 'Demasiados intentos. Espera 15 minutos antes de volver a probar.' }, 429);
  }

  const { usuario, clave, codigo } = await cuerpo(request);
  const limpio = String(usuario || '').trim().toLowerCase();
  if (!limpio || !clave) return json({ ok: false, error: 'Escribe tu usuario y tu contraseña.' }, 400);

  const cuenta = await cuentaPorUsuario(cfg, limpio);
  const generico = 'Usuario o contraseña incorrectos.';
  if (!cuenta || cuenta.activo === false) {
    await registrarIntentoIp(cfg, ip, false);
    return json({ ok: false, error: generico }, 401);
  }
  if (minutosDeBloqueo(cuenta.bloqueado_hasta)) {
    return json({ ok: false, error: 'Demasiados intentos. Espera 15 minutos o pide a administración que desbloquee la cuenta.' }, 429);
  }

  let hash;
  try { hash = descifrar(cuenta.hash_cifrado, cfg.secreto); } catch { return json({ ok: false, error: generico }, 401); }
  if (!(await compararClave(cfg, hash, String(clave)))) {
    await registrarIntentoCuenta(cfg, cuenta, false);
    await registrarIntentoIp(cfg, ip, false);
    return json({ ok: false, error: generico }, 401);
  }

  if (cuenta.totp_activo) {
    if (!codigo) {
      // Primera etapa: la contraseña es correcta, falta el segundo factor.
      // No cuenta como intento fallido ni entrega cookie.
      return json({
        ok: false,
        requiereTotp: true,
        error: 'Escribe el código de 6 dígitos de tu aplicación de autenticación.',
      }, 401);
    }
    let secreto;
    try {
      secreto = descifrar(cuenta.totp_secret, cfg.secreto);
    } catch {
      // Fallo cerrado: un secreto ilegible no puede convertirse en una clave
      // vacía y predecible. Sin secreto no hay forma de verificar.
      await auditar(cfg.auditoria || cfg, {
        autor: cuenta,
        codigo: 'seguridad.mfa_error',
        entidad: { tipo: 'cuenta', id: String(cuenta.id), etiqueta: cuenta.usuario },
        resumen: 'No se pudo descifrar el secreto de verificación.',
      });
      return json({ ok: false, error: 'No se pudo verificar el segundo factor. Avisa a administración.' }, 500);
    }
    const contador = verificarTotp(secreto, codigo, cuenta.totp_ultimo_contador);
    if (!contador) {
      await registrarIntentoCuenta(cfg, cuenta, false);
      await registrarIntentoIp(cfg, ip, false);
      return json({
        ok: false,
        requiereTotp: true,
        error: 'El código no es correcto, ya se usó o expiró.',
      }, 401);
    }
    // Consumo atómico: dos inicios simultáneos con el mismo código no pueden
    // pasar los dos. La condición se evalúa dentro del propio UPDATE.
    const reclamado = await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET
      totp_ultimo_contador = ${contador}
      WHERE (totp_ultimo_contador IS NONE OR totp_ultimo_contador < ${contador})
      RETURN AFTER;`);
    if (!Array.isArray(reclamado) || !reclamado.length) {
      return json({
        ok: false,
        requiereTotp: true,
        error: 'Ese código ya se usó. Espera al siguiente.',
      }, 401);
    }
  }

  await registrarIntentoCuenta(cfg, cuenta, true);
  await registrarIntentoIp(cfg, ip, true);
  await auditar(cfg.auditoria || cfg, {
    autor: cuenta,
    codigo: 'cuenta.login',
    entidad: { tipo: 'cuenta', id: String(cuenta.id), etiqueta: cuenta.usuario },
    resumen: 'Inicio de sesión correcto.',
  });
  const sesion = datosSesion(cuenta);
  return json({
    ok: true,
    id: String(cuenta.id),
    usuario: cuenta.usuario,
    nombre: cuenta.nombre,
    rol: cuenta.rol,
    foto: cuenta.foto || '',
    sedes: Array.isArray(cuenta.sedes) ? cuenta.sedes : [],
    exp: sesion.exp,
    debeCambiarClave: Boolean(cuenta.debe_cambiar_clave),
  }, 200, [cookieSesion(request, sesion, cfg)]);
}

async function sesion(request, cfg) {
  const actual = await sesionDe(request, cfg);
  if (!actual) return json({ ok: false }, 401, [cookieBorrada()]);
  const nueva = datosSesion(actual.cuenta, actual.datos.iat);

  // Solo el admin ve el punto de solicitudes pendientes en el menú.
  let solicitudesPendientes = 0;
  if (actual.cuenta.rol === 'admin') {
    try {
      const [fila] = (await consulta(cfg, `
        SELECT count() AS total FROM solicitud_recuperacion
        WHERE estado = 'pendiente' GROUP ALL;`)) || [];
      solicitudesPendientes = Number(fila?.total || 0);
    } catch {
      solicitudesPendientes = 0;
    }
  }

  return json(
    { ok: true, cuenta: publica(actual.cuenta), exp: nueva.exp, solicitudesPendientes },
    200,
    [cookieSesion(request, nueva, cfg)],
  );
}

async function perfil(request, cfg) {
  const actual = await sesionDe(request, cfg);
  if (!actual) return json({ ok: false, error: 'La sesión expiró.' }, 401, [cookieBorrada()]);
  const bloqueo = bloqueoClaveTemporal(actual.cuenta);
  if (bloqueo) return bloqueo;
  const { nombre, correo, telefono } = await cuerpo(request);
  const n = validarNombre(nombre);
  if (!n.ok) return json({ ok: false, error: n.error }, 400);
  const c = validarCorreo(correo);
  if (!c.ok) return json({ ok: false, error: c.error }, 400);
  const t = validarTelefono(telefono);
  if (!t.ok) return json({ ok: false, error: t.error }, 400);

  const antes = actual.cuenta;
  const diff = [];
  if ((antes.nombre || '') !== n.nombre) diff.push({ campo: 'nombre', antes: antes.nombre, despues: n.nombre });
  if ((antes.correo || '') !== c.correo) diff.push({ campo: 'correo', antes: antes.correo || '', despues: c.correo });
  if ((antes.telefono || '') !== t.telefono) diff.push({ campo: 'telefono', antes: antes.telefono || '', despues: t.telefono });

  // Sin cambios reales no se escribe ni se audita: un guardado vacío no debe
  // dejar rastro en la bitácora ni tocar la fecha de modificación.
  if (!diff.length) {
    const nueva = datosSesion(antes, actual.datos.iat);
    return json({ ok: true, cuenta: publica(antes), exp: nueva.exp }, 200, [cookieSesion(request, nueva, cfg)]);
  }

  await consulta(cfg, `UPDATE ${idRegistro(antes.id)} SET
    nombre = ${lit(n.nombre)},
    correo = ${lit(c.correo)},
    telefono = ${lit(t.telefono)};`);

  await auditar(cfg.auditoria || cfg, {
    autor: antes,
    codigo: 'perfil.edicion',
    entidad: { tipo: 'cuenta', id: String(antes.id), etiqueta: antes.usuario },
    resumen: resumenCambios(diff) || 'Datos personales del perfil.',
    cambios: diff,
  });

  const cuenta = await cuentaPorId(cfg, String(antes.id));
  const nueva = datosSesion(cuenta, actual.datos.iat);
  return json({ ok: true, cuenta: publica(cuenta), exp: nueva.exp }, 200, [cookieSesion(request, nueva, cfg)]);
}

async function usuario(request, cfg) {
  const actual = await sesionDe(request, cfg);
  if (!actual) return json({ ok: false, error: 'La sesión expiró.' }, 401, [cookieBorrada()]);
  const bloqueo = bloqueoClaveTemporal(actual.cuenta);
  if (bloqueo) return bloqueo;
  const { usuario, clave } = await cuerpo(request);
  const v = validarUsuario(usuario);
  if (!v.ok) return json({ ok: false, error: v.error }, 400);
  if (!clave) return json({ ok: false, error: 'Escribe tu contraseña actual para confirmar.' }, 400);

  const cuenta = actual.cuenta;
  let hash;
  try { hash = descifrar(cuenta.hash_cifrado, cfg.secreto); } catch { return json({ ok: false, error: 'No se pudo verificar la cuenta.' }, 500); }
  if (!(await compararClave(cfg, hash, String(clave)))) {
    // 403, no 401: la sesión es válida; lo que falla es la confirmación.
    // Un 401 haría que el cliente creyera que la sesión expiró y lo expulsara.
    return json({ ok: false, error: 'La contraseña actual no coincide.' }, 403);
  }
  if (v.usuario === cuenta.usuario) {
    return json({ ok: true, cuenta: publica(cuenta) }, 200, [cookieSesion(request, datosSesion(cuenta, actual.datos.iat), cfg)]);
  }
  const ocupado = await cuentaPorUsuario(cfg, v.usuario);
  if (ocupado) return json({ ok: false, error: 'Ese usuario ya está en uso.' }, 409);

  await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET usuario = ${lit(v.usuario)};`);
  await auditar(cfg.auditoria || cfg, {
    autor: cuenta,
    codigo: 'cuenta.usuario',
    entidad: { tipo: 'cuenta', id: String(cuenta.id), etiqueta: v.usuario },
    resumen: 'Cambio del usuario de acceso.',
    cambios: [
      { campo: 'usuario', antes: cuenta.usuario, despues: v.usuario },
    ],
  });

  const fresca = await cuentaPorId(cfg, String(cuenta.id));
  return json({ ok: true, cuenta: publica(fresca) }, 200, [cookieSesion(request, datosSesion(fresca, actual.datos.iat), cfg)]);
}

async function clave(request, cfg) {
  const actual = await sesionDe(request, cfg);
  if (!actual) return json({ ok: false, error: 'La sesión expiró.' }, 401, [cookieBorrada()]);
  const { actual: claveActual, nueva } = await cuerpo(request);
  if (!claveActual) return json({ ok: false, error: 'Escribe tu contraseña actual.' }, 400);
  const errorPolitica = validarClave(nueva);
  if (errorPolitica) return json({ ok: false, error: errorPolitica }, 400);
  if (String(claveActual) === String(nueva)) return json({ ok: false, error: 'La nueva contraseña debe ser distinta de la actual.' }, 400);

  const cuenta = actual.cuenta;
  let hash;
  try { hash = descifrar(cuenta.hash_cifrado, cfg.secreto); } catch { return json({ ok: false, error: 'No se pudo verificar la cuenta.' }, 500); }
  if (!(await compararClave(cfg, hash, String(claveActual)))) {
    // 403, no 401: la sesión sigue siendo válida. El 401 está reservado para
    // una sesión ausente o caducada.
    return json({ ok: false, error: 'La contraseña actual no coincide.' }, 403);
  }

  const nuevoHash = cifrar(await hashClave(cfg, String(nueva)), cfg.secreto);
  const versionSesion = (Number(cuenta.session_version) || 0) + 1;
  await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET
    hash_cifrado = ${lit(nuevoHash)},
    debe_cambiar_clave = false,
    session_version = ${versionSesion};`);
  await auditar(cfg.auditoria || cfg, {
    autor: cuenta,
    codigo: 'perfil.clave',
    entidad: { tipo: 'cuenta', id: String(cuenta.id), etiqueta: cuenta.usuario },
    resumen: 'Cambio de contraseña del perfil.',
  });

  // Las demás sesiones de esta cuenta quedan invalidadas al cambiar el número
  // de versión. La sesión actual recibe una cookie nueva con el número nuevo.
  const fresca = (await cuentaPorId(cfg, String(cuenta.id))) || {
    ...cuenta,
    session_version: versionSesion,
    debe_cambiar_clave: false,
  };
  return json({ ok: true }, 200, [cookieSesion(request, datosSesion(fresca), cfg)]);
}

async function foto(request, cfg) {
  const actual = await sesionDe(request, cfg);
  if (!actual) return json({ ok: false, error: 'La sesión expiró.' }, 401, [cookieBorrada()]);
  const bloqueo = bloqueoClaveTemporal(actual.cuenta);
  if (bloqueo) return bloqueo;
  const { foto: valor } = await cuerpo(request);
  const cuenta = actual.cuenta;

  if (valor === null || valor === undefined || valor === '') {
    if (!cuenta.foto) return json({ ok: true, foto: '' });
    await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET foto = NONE;`);
    await auditar(cfg.auditoria || cfg, {
      autor: cuenta,
      codigo: 'perfil.foto',
      entidad: { tipo: 'cuenta', id: String(cuenta.id), etiqueta: cuenta.usuario },
      resumen: 'Foto de perfil retirada.',
      cambios: [{ campo: 'foto', antes: 'anterior', despues: '' }],
    });
    return json({ ok: true, foto: '' });
  }

  const texto = String(valor);
  const m = texto.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return json({ ok: false, error: 'La imagen debe ser PNG, JPG o WebP.' }, 400);
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (bytes > MAX_FOTO_BYTES) return json({ ok: false, error: 'La foto supera los 160 KB. Prueba con una imagen más pequeña.' }, 413);

  // Reenviar la misma foto (por ejemplo al deshacer dos veces) no es un cambio.
  if (cuenta.foto === texto) return json({ ok: true, foto: texto });

  await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET foto = ${lit(texto)};`);
  await auditar(cfg.auditoria || cfg, {
    autor: cuenta,
    codigo: 'perfil.foto',
    entidad: { tipo: 'cuenta', id: String(cuenta.id), etiqueta: cuenta.usuario },
    resumen: 'Foto de perfil actualizada.',
    cambios: [{ campo: 'foto', antes: 'anterior', despues: 'actualizada' }],
  });
  return json({ ok: true, foto: texto });
}

async function totp(request, cfg) {
  const actual = await sesionDe(request, cfg);
  if (!actual) return json({ ok: false, error: 'La sesión expiró.' }, 401, [cookieBorrada()]);
  const cuenta = actual.cuenta;

  const { accion, codigo, clave } = await cuerpo(request);

  if (accion === 'iniciar') {
    const secreto = generarSecretoTotp();
    const cifrado = cifrar(secreto, cfg.secreto);
    await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET
      totp_secret = ${lit(cifrado)},
      totp_activo = false,
      totp_ultimo_contador = NONE;`);
    const uri = `otpauth://totp/PDI:${encodeURIComponent(cuenta.usuario)}?secret=${secreto}&issuer=PDI&algorithm=SHA1&digits=6&period=30`;
    return json({ ok: true, secreto, uri });
  }

  if (accion === 'confirmar') {
    if (!cuenta.totp_secret) return json({ ok: false, error: 'Primero inicia la activación.' }, 400);
    let secreto;
    try { secreto = descifrar(cuenta.totp_secret, cfg.secreto); } catch {
      return json({ ok: false, error: 'No se pudo leer el secreto de verificación.' }, 500);
    }
    if (!verificarTotp(secreto, codigo)) {
      return json({ ok: false, error: 'El código no es correcto o ya expiró.' }, 400);
    }
    await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET totp_activo = true;`);
    await auditar(cfg.auditoria || cfg, {
      autor: cuenta,
      codigo: 'perfil.mfa_alta',
      entidad: { tipo: 'cuenta', id: String(cuenta.id), etiqueta: cuenta.usuario },
      resumen: 'Verificación en dos pasos activada.',
    });
    return json({ ok: true, totpActivo: true });
  }

  if (accion === 'desactivar') {
    if (!cuenta.totp_activo) {
      return json({ ok: false, error: 'La verificación en dos pasos no está activa.' }, 400);
    }
    if (!clave) return json({ ok: false, error: 'Escribe tu contraseña actual para confirmar.' }, 400);
    if (!codigo) return json({ ok: false, error: 'Escribe el código de 6 dígitos de tu aplicación.' }, 400);
    let hash;
    try { hash = descifrar(cuenta.hash_cifrado, cfg.secreto); } catch {
      return json({ ok: false, error: 'No se pudo verificar la cuenta.' }, 500);
    }
    if (!(await compararClave(cfg, hash, String(clave)))) {
      return json({ ok: false, error: 'La contraseña actual no coincide.' }, 403);
    }
    let secreto;
    try { secreto = descifrar(cuenta.totp_secret, cfg.secreto); } catch {
      return json({ ok: false, error: 'No se pudo leer el secreto de verificación.' }, 500);
    }
    if (!verificarTotp(secreto, codigo, cuenta.totp_ultimo_contador)) {
      return json({ ok: false, error: 'El código no es correcto, ya se usó o expiró.' }, 403);
    }
    await consulta(cfg, `UPDATE ${idRegistro(cuenta.id)} SET
      totp_secret = NONE,
      totp_activo = false,
      totp_ultimo_contador = NONE;`);
    await auditar(cfg.auditoria || cfg, {
      autor: cuenta,
      codigo: 'perfil.mfa_baja',
      entidad: { tipo: 'cuenta', id: String(cuenta.id), etiqueta: cuenta.usuario },
      resumen: 'Verificación en dos pasos desactivada.',
    });
    return json({ ok: true, totpActivo: false });
  }

  return json({ ok: false, error: 'Acción no válida.' }, 400);
}

async function logout(request, cfg) {
  try {
    const actual = await sesionDe(request, cfg);
    if (actual?.cuenta) {
      await auditar(cfg.auditoria || cfg, {
        autor: actual.cuenta,
        codigo: 'cuenta.logout',
        entidad: { tipo: 'cuenta', id: String(actual.cuenta.id), etiqueta: actual.cuenta.usuario },
        resumen: 'Cierre de sesión correcto.',
      });
    }
  } catch {
    // Cerrar la sesión no puede fallar por no poder auditar el cierre.
  }
  return json({ ok: true }, 200, [cookieBorrada()]);
}

// --- Auditoría --------------------------------------------------------------

/**
 * La bitácora vive en el namespace de cuentas. El navegador no puede abrir ese
 * namespace, así que toda lectura y escritura pasa por aquí, con cookie de
 * sesión. No hay ruta de actualización ni borrado: solo alta y consulta.
 */
// --- Outbox de auditoría -----------------------------------------------------
//  Tabla `auditoria_outbox` en la base clínica. El navegador la escribe solo
//  cuando el POST directo falla, junto con un sello del servidor. El drenaje
//  es perezoso: cada POST de auditoría intenta vaciar un lote pequeño.

const MAX_DRENAJE = 20;
const MAX_INTENTOS_OUTBOX = 10;
const DRENAJE_MS = 60_000;
let ultimoDrenaje = 0;

async function marcarOutbox(clinica, id, campos) {
  try {
    await consulta(clinica, `UPDATE ${idRegistro(String(id))} SET ${campos};`);
  } catch (err) {
    console.error('[outbox] no se pudo actualizar', id, err?.message || err);
  }
}

/** Marca un lote completo en un solo viaje. Si falla, se reenvía: es idempotente. */
async function marcarLoteEnviado(clinica, ids) {
  const limpios = [];
  for (const id of ids) {
    try { limpios.push(idRegistro(String(id))); } catch {}
  }
  if (!limpios.length) return;
  try {
    await consulta(clinica, `UPDATE auditoria_outbox SET enviado_el = time::now() WHERE id IN [${limpios.join(', ')}];`);
  } catch (err) {
    console.error('[outbox] no se pudo marcar el lote:', err?.message || err);
  }
}

/**
 * Vacía hasta 20 eventos pendientes. Devuelve un resumen; nunca lanza.
 * `forzar` ignora el freno de un minuto (pruebas y tareas manuales).
 */
export async function drenarOutboxAuditoria(env = {}, { forzar = false } = {}) {
  const ahora = Date.now();
  if (!forzar && ahora - ultimoDrenaje < DRENAJE_MS) return { omitido: true, procesados: 0 };
  ultimoDrenaje = ahora;

  let clinica;
  let cuentas;
  let secreto;
  try {
    clinica = configClinicaDe(env);
    cuentas = configDe(env);
    secreto = secretoDe(env);
  } catch (err) {
    console.error('[outbox] configuración:', err?.message || err);
    return { error: 'configuracion', procesados: 0 };
  }

  let filas;
  try {
    filas = await consulta(
      clinica,
      `SELECT * FROM auditoria_outbox WHERE enviado_el = NONE AND intentos < ${MAX_INTENTOS_OUTBOX} ORDER BY creado_el LIMIT ${MAX_DRENAJE};`,
    );
  } catch (err) {
    console.error('[outbox] lectura:', err?.message || err);
    return { error: 'lectura', procesados: 0 };
  }
  if (!Array.isArray(filas) || !filas.length) return { procesados: 0, enviados: 0, fallidos: 0 };

  const recortar = (valor, max) => String(valor ?? '').slice(0, max);
  const validas = [];
  const rechazadas = [];

  for (const fila of filas) {
    const id = String(fila?.id || '');
    const datos = verificarSello(fila?.sello, secreto, ahora);
    if (!datos) {
      rechazadas.push({ id, error: 'sello inválido o vencido' });
      continue;
    }

    const p = fila.payload && typeof fila.payload === 'object' ? fila.payload : {};
    const eventoId = recortar(fila.evento_id, 64);
    if (!/^[A-Za-z0-9-]{8,64}$/.test(eventoId)) {
      rechazadas.push({ id, error: 'evento_id inválido' });
      continue;
    }

    const base = resolverEvento(p.accion_codigo || p.action, { modulo: p.modulo });
    const severidad = base.conocido ? base.severidad : normalizarSeveridadHistorica(p.severidad);
    const registro = recortar(p.entity || p.registro_id || '', 120);
    const etiquetaEntidad = recortar(p.entidad_etiqueta || p.entity || '', 120);
    const diffValido = Array.isArray(p.diff) && p.diff.length
      ? JSON.stringify(p.diff.slice(0, 50).map((d) => ({
          campo: recortar(d?.campo, 80),
          etiqueta: recortar(d?.etiqueta || d?.campo, 120),
          antes: d?.antes ?? null,
          despues: d?.despues ?? null,
        })))
      : 'NONE';
    const cuando = Number(datos.iat) > 0 ? new Date(Number(datos.iat)).toISOString() : null;
    const busqueda = [
      base.etiqueta,
      recortar(p.resumen || p.subtitulo || p.detail || '', 300),
      etiquetaEntidad,
      registro,
      recortar(datos.nombre || '', 120),
      recortar(datos.usuario || '', 64),
      recortar(p.detalle || p.detail || p.resumen || '', 1000),
    ].filter(Boolean).join(' ').toLowerCase();

    validas.push({
      id,
      sql: `INSERT INTO bitacora_auditoria {
        evento_id: ${lit(eventoId)},
        accion_codigo: ${lit(base.codigo)},
        titulo: ${lit(base.etiqueta)},
        subtitulo: ${lit(recortar(p.resumen || p.subtitulo || p.detail || '', 300))},
        busqueda: ${lit(busqueda)},
        modulo: ${lit(base.modulo)},
        submodulo: ${lit(recortar(p.submodulo || '', 80))},
        severidad: ${lit(severidad)},
        entidad_tipo: ${lit(recortar(p.entidad_tipo || 'sistema', 80))},
        entidad_etiqueta: ${lit(etiquetaEntidad)},
        entidad_codigo: ${lit(registro)},
        usuario_nombre: ${lit(recortar(datos.nombre || 'Sistema', 120))},
        autor_usuario: ${lit(recortar(datos.usuario || '', 64))},
        rol: ${lit(recortar(datos.rol || 'Sistema', 40))},
        autor_usuario_id: ${lit(String(datos.sub || ''))},
        accion: ${lit(base.etiqueta)},
        entidad: ${lit(recortar(p.entidad_tipo || 'sistema', 80))},
        registro_id: ${lit(registro)},
        detalle: ${lit(recortar(p.detalle || p.detail || p.resumen || '', 1000))},
        sede_nombre: ${lit(recortar(p.sede || '', 80))},
        timestamp: ${cuando ? `type::datetime(${lit(cuando)})` : 'time::now()'},
        diff: ${diffValido}
      } ON DUPLICATE KEY UPDATE evento_id = evento_id;`,
    });
  }

  let enviados = 0;
  let fallidos = 0;

  if (validas.length) {
    try {
      // Un solo viaje a cuentas para todo el lote. `ON DUPLICATE` absorbe los
      // eventos que el POST directo ya escribió y cuyo ACK se perdió.
      await consultaLote(cuentas, validas.map((v) => v.sql));
      await marcarLoteEnviado(clinica, validas.map((v) => v.id));
      enviados = validas.length;
    } catch {
      // Aislar: una fila con un problema de esquema no debe bloquear al resto.
      for (const v of validas) {
        try {
          await consulta(cuentas, v.sql);
          await marcarOutbox(clinica, v.id, 'enviado_el = time::now()');
          enviados += 1;
        } catch (err) {
          await marcarOutbox(clinica, v.id, `intentos = intentos + 1, ultimo_error = ${lit(recortar(err?.message || err, 200))}`);
          fallidos += 1;
        }
      }
    }
  }

  for (const r of rechazadas) {
    await marcarOutbox(clinica, r.id, `intentos = intentos + 1, ultimo_error = ${lit(r.error)}`);
    fallidos += 1;
  }

  return { procesados: filas.length, enviados, fallidos };
}

// --- Sello para la outbox ----------------------------------------------------

const limiteSellos = crearLimite({ maximo: 120, ventanaMs: 60 * 60 * 1000 });

/** Entrega un sello de identidad para los eventos que se escriban sin red. */
export async function handleSello(request, env = {}) {
  if (request.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);

  let actual;
  let cfg;
  try {
    cfg = configDe(env);
    actual = await sesionDe(request, cfg);
  } catch (err) {
    console.error('[sello] sesión:', err?.message || err);
    return json({ ok: false, error: 'No se pudo verificar la sesión.' }, 503);
  }
  if (!actual?.cuenta) return json({ ok: false, error: 'Sesión requerida.' }, 401);

  const cupo = limiteSellos.permitir(String(actual.cuenta.id || 'anon'));
  if (!cupo.ok) {
    return json({ ok: false, error: 'Demasiadas solicitudes de sello. Intenta más tarde.' }, 429);
  }

  const ahora = Date.now();
  const datos = {
    v: 1,
    sub: String(actual.cuenta.id || ''),
    rol: String(actual.cuenta.rol || ''),
    nombre: String(actual.cuenta.nombre || ''),
    usuario: String(actual.cuenta.usuario || ''),
    iat: ahora,
    exp: ahora + DURACION_SELLO_MS,
    lote: crypto.randomUUID(),
  };
  return json({ ok: true, sello: firmarSello(datos, cfg.secreto), exp: datos.exp });
}

function armarFaceta(filas, campo) {
  const salida = {};
  for (const fila of Array.isArray(filas) ? filas : []) {
    const clave = String(fila?.[campo] || '');
    if (!clave) continue;
    salida[clave] = Number(fila?.total || 0);
  }
  return salida;
}

export async function handleAuditoria(request, env = {}) {
  try {
    const cfg = configDe(env);
    const esLectura = request.method === 'GET';
    const url = new URL(request.url);
    const listado = construirConsultaBitacora(url.searchParams);
    const consultas = [];
    if (esLectura) {
      consultas.push(`SELECT * FROM bitacora_auditoria ${listado.where} ${listado.order} LIMIT ${listado.limit} START ${listado.offset};`);
      if (listado.incluirTotal) consultas.push(construirConteo(url.searchParams));
      if (listado.incluirFacets) consultas.push(...construirFacets(url.searchParams));
    }

    // La sesión y la bitácora viajan en el mismo viaje. Si la cuenta no tiene
    // permiso, las filas nunca salen del servidor.
    const actual = await sesionDe(request, cfg, esLectura ? consultas : null);
    if (!actual) return json({ ok: false, error: 'La sesión expiró.' }, 401);

    if (esLectura) {
      // La bitácora es de coordinación y administración, igual que la vista.
      if (!['coord', 'admin'].includes(actual.cuenta.rol)) {
        return json({ ok: false, error: 'No tienes permiso para ver la bitácora.' }, 403);
      }

      const resultados = Array.isArray(actual.extra) ? actual.extra : [];
      const filas = resultados[0];
      let indice = 1;
      const conteo = listado.incluirTotal ? resultados[indice++] : null;
      const severidades = listado.incluirFacets ? resultados[indice++] : null;
      const modulos = listado.incluirFacets ? resultados[indice++] : null;
      const autores = listado.incluirFacets ? resultados[indice++] : null;

      const respuesta = {
        ok: true,
        logs: Array.isArray(filas) ? filas : [],
        pagina: listado.pagina,
        tam: listado.tam,
      };
      if (listado.incluirTotal) respuesta.total = Number(conteo?.[0]?.count || 0);
      if (listado.incluirFacets) {
        respuesta.facets = {
          severidad: armarFaceta(severidades, 'severidad'),
          modulo: armarFaceta(modulos, 'modulo'),
          autor: (Array.isArray(autores) ? autores : []).map((fila) => ({
            nombre: String(fila?.usuario_nombre || ''),
            usuario: String(fila?.autor_usuario || ''),
            total: Number(fila?.total || 0),
          })),
        };
      }
      return json(respuesta);
    }

    if (request.method === 'POST') {
      if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
      const entrada = await cuerpo(request);
      const accion = String(entrada.accion_codigo || entrada.action || entrada.accion || '').trim();
      if (!accion) return json({ ok: false, error: 'La acción es obligatoria.' }, 400);
      const base = resolverEvento(accion, { modulo: String(entrada.modulo || '') });
      // La severidad solo se acepta cuando el catálogo no conoce el evento:
      // un código conocido no puede venir rebajado desde el navegador.
      const severidad = base.conocido
        ? base.severidad
        : normalizarSeveridadHistorica(entrada.severidad);
      const registro = String(entrada.entity || entrada.registro || entrada.entidad_codigo || '').slice(0, 120);
      const etiquetaEntidad = String(
        entrada.entidad_etiqueta || entrada.entidadEtiqueta || entrada.entidad || registro || 'Sistema',
      ).slice(0, 120);
      const entidadTipo = String(entrada.entidad_tipo || entrada.entidadTipo || 'sistema').slice(0, 80);
      const detalle = String(entrada.detalle || entrada.detail || '').slice(0, 1000);
      const resumen = String(entrada.resumen || entrada.subtitulo || detalle).slice(0, 300);
      const submodulo = entrada.submodulo ? String(entrada.submodulo).slice(0, 80) : null;
      const sede = entrada.sede ? String(entrada.sede).slice(0, 80) : null;
      const cambios = Array.isArray(entrada.cambios)
        ? entrada.cambios
        : (Array.isArray(entrada.diff) ? entrada.diff : null);
      const eventoId = String(entrada.evento_id || '').trim();
      if (eventoId && !/^[A-Za-z0-9-]{8,64}$/.test(eventoId)) {
        return json({ ok: false, error: 'Identificador de evento no válido.' }, 400);
      }

      try {
        await consulta(cfg, sqlInsertarEvento({
          eventoId,
          autor: {
            id: String(actual.cuenta.id || ''),
            nombre: actual.cuenta.nombre || 'Sistema',
            usuario: actual.cuenta.usuario || '',
            rol: actual.cuenta.rol || 'Sistema',
          },
          accionCodigo: base.codigo,
          titulo: base.etiqueta,
          entidad: { tipo: entidadTipo, id: registro, etiqueta: etiquetaEntidad },
          modulo: base.modulo,
          submodulo,
          severidad,
          resumen,
          detalle,
          cambios,
          sede,
        }));
      } catch (err) {
        // El índice único de `evento_id` es la garantía de idempotencia. Si el
        // reintento llega después de un envío cuyo ACK se perdió, la base
        // rechaza el duplicado y el cliente debe darlo por bueno.
        const texto = String(err?.message || err);
        if (eventoId && /idx_bitacora_evento|already contains/i.test(texto)) {
          await drenarOutboxAuditoria(env);
          return json({ ok: true, duplicado: true });
        }
        throw err;
      }
      // Aprovecha el tráfico normal para vaciar la outbox clínica (frenada a
      // un intento por minuto e instancia).
      await drenarOutboxAuditoria(env);
      return json({ ok: true });
    }

    return json({ ok: false, error: 'Método no permitido.' }, 405);
  } catch (err) {
    console.error('[auditoria]', err?.message || err);
    return json({ ok: false, error: 'No se pudo acceder a la auditoría.' }, 500);
  }
}

// --- Administración de cuentas ----------------------------------------------

function normalizarRol(valor) {
  const rol = String(valor || '').trim().toLowerCase();
  return ROLES_VALIDOS.includes(rol) ? rol : null;
}

/**
 * Lista de sedes de una cuenta. Devuelve `null` si el valor no es una lista
 * válida; una lista vacía es válida y significa «sin sede asignada».
 */
function normalizarSedes(valor) {
  if (valor === null || valor === undefined) return [];
  if (!Array.isArray(valor)) return null;
  const vistos = new Set();
  for (const item of valor) {
    const id = String(item || '').trim();
    if (!/^[a-z_]+:[A-Za-z0-9_]{1,60}$/.test(id)) return null;
    vistos.add(id);
    if (vistos.size > 20) return null;
  }
  return [...vistos];
}

async function otrosAdminsActivos(cfg, excluirId) {
  const filas = await consulta(cfg, `SELECT id FROM cuenta WHERE rol = 'admin' AND activo = true;`);
  return (Array.isArray(filas) ? filas : []).filter((f) => String(f.id) !== String(excluirId));
}

async function objetivoDe(cfg, id) {
  const texto = String(id || '');
  if (!/^cuenta:[A-Za-z0-9_]+$/.test(texto)) return null;
  return cuentaPorId(cfg, texto);
}

const MAX_LOTE_CUENTAS = 100;

/**
 * Normaliza y valida un lote de IDs de cuentas contra el listado existente.
 */
function validarLoteCuentas(todas, idsObjetivo, actorId, {
  verbo = 'procesar',
  protegerPropia = false,
  mensajePropia = 'No puedes modificar tu propia cuenta.',
  protegerUltimoAdmin = false,
  mensajeUltimoAdmin = 'Debe quedar al menos una cuenta de administración activa.',
} = {}) {
  if (!Array.isArray(idsObjetivo) || !idsObjetivo.length) {
    return { ok: false, status: 400, error: `Selecciona al menos una cuenta para ${verbo}.`, objetivos: [] };
  }

  const unicos = [];
  const vistos = new Set();
  for (const crudo of idsObjetivo) {
    const id = String(crudo || '').trim();
    if (!id) continue;
    if (!/^cuenta:[A-Za-z0-9_]+$/.test(id)) {
      return { ok: false, status: 400, error: 'Identificador de cuenta no válido.', objetivos: [] };
    }
    if (!vistos.has(id)) {
      vistos.add(id);
      unicos.push(id);
    }
  }

  if (!unicos.length) {
    return { ok: false, status: 400, error: `Selecciona al menos una cuenta para ${verbo}.`, objetivos: [] };
  }
  if (unicos.length > MAX_LOTE_CUENTAS) {
    return { ok: false, status: 400, error: `Solo puedes ${verbo} hasta ${MAX_LOTE_CUENTAS} cuentas por lote.`, objetivos: [] };
  }

  const lista = Array.isArray(todas) ? todas : [];
  const porId = new Map(lista.map((c) => [String(c.id), c]));
  const objetivos = unicos.map((id) => porId.get(id)).filter(Boolean);
  if (!objetivos.length) {
    return { ok: false, status: 404, error: 'La cuenta indicada no existe.', objetivos: [] };
  }

  const loteSet = new Set(objetivos.map((o) => String(o.id)));
  if (protegerPropia && actorId && loteSet.has(String(actorId))) {
    return { ok: false, status: 400, error: mensajePropia, objetivos: [] };
  }

  if (protegerUltimoAdmin) {
    const adminsRestantes = lista.filter(
      (c) => c.rol === 'admin' && c.activo !== false && !loteSet.has(String(c.id)),
    );
    if (!adminsRestantes.length) {
      return { ok: false, status: 400, error: mensajeUltimoAdmin, objetivos: [] };
    }
  }

  return { ok: true, status: 200, error: '', objetivos };
}

/**
 * Valida las reglas de seguridad antes de eliminar una o varias cuentas.
 * Impide eliminarse a sí mismo o dejar el sistema sin cuentas `admin` activas.
 */
export function validarEliminacionCuentas(todas, idsObjetivo, actorId) {
  return validarLoteCuentas(todas, idsObjetivo, actorId, {
    verbo: 'eliminar',
    protegerPropia: true,
    mensajePropia: 'No puedes eliminar tu propia cuenta.',
    protegerUltimoAdmin: true,
    mensajeUltimoAdmin: 'Debe quedar al menos una cuenta de administración activa.',
  });
}

export function validarCambioEstadoLote(todas, idsObjetivo, actorId, activo) {
  return validarLoteCuentas(todas, idsObjetivo, actorId, {
    verbo: activo ? 'reactivar' : 'desactivar',
    protegerPropia: !activo,
    mensajePropia: 'No puedes desactivar tu propia cuenta.',
    protegerUltimoAdmin: !activo,
    mensajeUltimoAdmin: 'Debe quedar al menos una cuenta de administración activa.',
  });
}

async function ejecutarEliminacion(cfg, actor, idsCrudos, { esLote = false } = {}) {
  const todas = await consulta(cfg, 'SELECT id, usuario, nombre, rol, activo FROM cuenta;');
  const validacion = validarEliminacionCuentas(todas, idsCrudos, actor.id);
  if (!validacion.ok) {
    const error = esLote && validacion.status === 404
      ? 'Ninguna de las cuentas indicadas existe.'
      : validacion.error;
    return json({ ok: false, error }, validacion.status);
  }

  const { objetivos } = validacion;
  const sentencias = objetivos.map((o) => `DELETE ${idRegistro(o.id)};`).join('\n');
  await consulta(cfg, sentencias);

  const idsEliminados = objetivos.map((o) => String(o.id));
  if (objetivos.length === 1 && !esLote) {
    const o = objetivos[0];
    await auditar(cfg, {
      autor: actor,
      codigo: 'cuenta.baja',
      entidad: { tipo: 'cuenta', id: String(o.id), etiqueta: o.usuario },
      resumen: `Eliminación definitiva de ${o.usuario} (${o.nombre}, rol ${o.rol}).`,
      cambios: [{ campo: 'usuario', antes: o.usuario, despues: '' }],
    });
    return json({ ok: true, eliminada: idsEliminados[0] });
  }

  const muestra = objetivos.slice(0, 10).map((o) => o.usuario).join(', ');
  const extra = objetivos.length > 10 ? ` y ${objetivos.length - 10} más` : '';
  await auditar(cfg, {
    autor: actor,
    codigo: 'cuenta.baja',
    entidad: { tipo: 'cuenta', id: String(idsEliminados[0] || ''), etiqueta: `${objetivos.length} cuentas` },
    resumen: `Eliminación en lote de ${objetivos.length} cuenta(s): ${muestra}${extra}.`,
  });
  return json({ ok: true, eliminadas: idsEliminados });
}

async function admin(request, cfg) {
  const esLectura = request.method === 'GET';
  const actual = await sesionDe(request, cfg, esLectura
    ? `SELECT ${COLUMNAS_CUENTA_LISTA} FROM cuenta ORDER BY nombre ASC;`
    : null);
  if (!actual) return json({ ok: false, error: 'La sesión expiró.' }, 401, [cookieBorrada()]);
  if (actual.cuenta.rol !== 'admin') {
    return json({ ok: false, error: 'Solo administración puede gestionar cuentas.' }, 403);
  }

  if (esLectura) {
    return json({
      ok: true,
      actualId: String(actual.cuenta.id),
      cuentas: (Array.isArray(actual.extra) ? actual.extra : []).map(publica),
    });
  }

  if (request.method !== 'POST') return json({ ok: false, error: 'Método no permitido.' }, 405);
  if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);

  const entrada = await cuerpo(request);
  const accion = String(entrada.accion || '').trim();

  // --- Recuperación de acceso ----------------------------------------------
  if (accion === 'recuperacion_listar') {
    const solicitudes = await consulta(cfg, `
      SELECT id, usuario, codigo, estado, creado_el, resuelto_el, motivo_cierre
      FROM solicitud_recuperacion
      WHERE estado = 'pendiente'
      ORDER BY creado_el ASC
      LIMIT 100;`);
    return json({ ok: true, solicitudes: Array.isArray(solicitudes) ? solicitudes : [] });
  }

  if (accion === 'recuperacion_cerrar') {
    const id = String(entrada.id || '').trim();
    if (!/^solicitud_recuperacion:[A-Za-z0-9_]+$/.test(id)) {
      return json({ ok: false, error: 'Solicitud no válida.' }, 400);
    }
    const cierre = String(entrada.cierre || '').trim();
    if (cierre !== 'resolver' && cierre !== 'descartar') {
      return json({ ok: false, error: 'Cierre no válido.' }, 400);
    }
    const filas = await consulta(cfg, `SELECT * FROM ${id} LIMIT 1;`);
    const solicitud = Array.isArray(filas) ? filas[0] : null;
    if (!solicitud) return json({ ok: false, error: 'La solicitud no existe.' }, 404);
    if (solicitud.estado !== 'pendiente') {
      return json({ ok: false, error: 'La solicitud ya está cerrada.' }, 409);
    }

    const motivo = cierre === 'descartar'
      ? String(entrada.motivo || 'descartada_por_admin').slice(0, 40)
      : '';
    const estado = cierre === 'resolver' ? 'resuelta' : 'descartada';
    await consulta(cfg, `UPDATE ${id} SET
      estado = ${lit(estado)},
      resuelto_el = time::now(),
      resuelto_por = ${idRegistro(actual.cuenta.id)},
      motivo_cierre = ${lit(motivo)};`);

    await auditar(cfg, {
      autor: actual.cuenta,
      codigo: cierre === 'resolver' ? 'cuenta.recuperacion_resuelta' : 'cuenta.recuperacion_descartada',
      entidad: { tipo: 'cuenta', id: id, etiqueta: solicitud.usuario || id },
      resumen: `Solicitud ${solicitud.codigo || id} de ${solicitud.usuario}; ${cierre === 'resolver' ? 'clave restablecida' : 'descartada'}.`,
    });
    return json({ ok: true, estado });
  }

  // --- Alta ----------------------------------------------------------------
  if (accion === 'crear') {
    const nombre = validarNombre(entrada.nombre);
    if (!nombre.ok) return json({ ok: false, error: nombre.error }, 400);
    const usuario = validarUsuario(entrada.usuario);
    if (!usuario.ok) return json({ ok: false, error: usuario.error }, 400);
    const rol = normalizarRol(entrada.rol);
    if (!rol) return json({ ok: false, error: 'Elige un rol válido.' }, 400);
    const sedes = normalizarSedes(entrada.sedes);
    if (!sedes) return json({ ok: false, error: 'La lista de sedes no es válida.' }, 400);
    const correo = validarCorreo(entrada.correo);
    if (!correo.ok) return json({ ok: false, error: correo.error }, 400);
    const telefono = validarTelefono(entrada.telefono);
    if (!telefono.ok) return json({ ok: false, error: telefono.error }, 400);

    if (await cuentaPorUsuario(cfg, usuario.usuario)) {
      return json({ ok: false, error: 'Ese nombre de usuario ya existe.' }, 409);
    }

    const claveTemporal = generarClaveTemporal();
    const hash = await hashClave(cfg, claveTemporal);
    const filas = await consulta(cfg, `CREATE cuenta CONTENT {
      usuario: ${lit(usuario.usuario)},
      nombre: ${lit(nombre.nombre)},
      correo: ${lit(correo.correo)},
      telefono: ${lit(telefono.telefono)},
      rol: ${lit(rol)},
      activo: true,
      hash_cifrado: ${lit(cifrar(hash, cfg.secreto))},
      debe_cambiar_clave: true,
      session_version: 1,
      intentos_fallidos: 0,
      totp_activo: false,
      sedes: ${litLista(sedes)}
    };`);
    const creada = Array.isArray(filas) ? filas[0] : null;
    if (!creada) return json({ ok: false, error: 'No se pudo crear la cuenta.' }, 500);

    await auditar(cfg, {
      autor: actual.cuenta,
      codigo: 'cuenta.alta',
      entidad: { tipo: 'cuenta', id: String(creada.id), etiqueta: usuario.usuario },
      resumen: `Alta de ${usuario.usuario} · rol ${rol} · ${sedes.length ? `sedes ${sedes.join(', ')}` : 'sin sedes'}`,
      detalle: `Alta de la cuenta ${usuario.usuario} con rol ${rol}.`,
    });
    return json({ ok: true, cuenta: publica(creada), claveTemporal }, 201);
  }

  // --- Eliminación y acciones en lote --------------------------------------
  if (accion === 'eliminar') {
    return await ejecutarEliminacion(cfg, actual.cuenta, [entrada.id], { esLote: false });
  }
  if (accion === 'eliminar_lote') {
    return await ejecutarEliminacion(cfg, actual.cuenta, entrada.ids, { esLote: true });
  }
  if (accion === 'estado_lote') {
    const activo = entrada.activo === true || entrada.activo === 'true';
    const todas = await consulta(cfg, 'SELECT id, usuario, nombre, rol, activo FROM cuenta;');
    const validacion = validarCambioEstadoLote(todas, entrada.ids, actual.cuenta.id, activo);
    if (!validacion.ok) {
      const error = validacion.status === 404 ? 'Ninguna de las cuentas indicadas existe.' : validacion.error;
      return json({ ok: false, error }, validacion.status);
    }

    const cambiables = validacion.objetivos.filter((o) => (o.activo !== false) !== activo);
    if (cambiables.length) {
      const sentencias = cambiables
        .map((o) => (activo
          ? `UPDATE ${idRegistro(o.id)} SET activo = true;`
          : `UPDATE ${idRegistro(o.id)} SET activo = false, session_version += 1;`))
        .join('\n');
      await consulta(cfg, sentencias);

      const muestra = cambiables.slice(0, 10).map((o) => o.usuario).join(', ');
      const extra = cambiables.length > 10 ? ` y ${cambiables.length - 10} más` : '';
      await auditar(cfg, {
        autor: actual.cuenta,
        codigo: 'cuenta.estado',
        entidad: { tipo: 'cuenta', id: String(cambiables[0].id), etiqueta: `${cambiables.length} cuentas` },
        resumen: `${activo ? 'Reactivación' : 'Baja'} en lote de ${cambiables.length} cuenta(s): ${muestra}${extra}.`,
        cambios: [{ campo: 'activo', antes: activo ? 'no' : 'sí', despues: activo ? 'sí' : 'no' }],
      });
    }
    return json({ ok: true, actualizadas: cambiables.map((o) => String(o.id)) });
  }
  if (accion === 'sedes_lote') {
    const sedes = normalizarSedes(entrada.sedes);
    if (!sedes) return json({ ok: false, error: 'La lista de sedes no es válida.' }, 400);
    const todas = await consulta(cfg, 'SELECT id, usuario, nombre, rol, activo, sedes FROM cuenta;');
    const validacion = validarLoteCuentas(todas, entrada.ids, actual.cuenta.id, { verbo: 'actualizar' });
    if (!validacion.ok) {
      const error = validacion.status === 404 ? 'Ninguna de las cuentas indicadas existe.' : validacion.error;
      return json({ ok: false, error }, validacion.status);
    }

    const elegibles = validacion.objetivos.filter((o) => o.rol !== 'admin' && o.rol !== 'social');
    if (!elegibles.length) {
      return json({
        ok: false,
        error: 'Las cuentas de Administración y Trabajo social ya tienen acceso global automático.',
      }, 400);
    }

    const sentencias = elegibles
      .map((o) => `UPDATE ${idRegistro(o.id)} SET sedes = ${litLista(sedes)};`)
      .join('\n');
    await consulta(cfg, sentencias);

    const muestra = elegibles.slice(0, 10).map((o) => o.usuario).join(', ');
    const extra = elegibles.length > 10 ? ` y ${elegibles.length - 10} más` : '';
    await auditar(cfg, {
      autor: actual.cuenta,
      codigo: 'cuenta.sedes',
      entidad: { tipo: 'cuenta', id: String(elegibles[0].id), etiqueta: `${elegibles.length} cuentas` },
      resumen: `Actualización de sedes en lote para ${elegibles.length} cuenta(s): ${muestra}${extra}.`,
      cambios: [{ campo: 'sedes', antes: '', despues: sedes.join(', ') }],
    });
    return json({
      ok: true,
      actualizadas: elegibles.map((o) => String(o.id)),
      omitidas: validacion.objetivos.length - elegibles.length,
    });
  }

  // Las demás acciones siempre actúan sobre una cuenta concreta.
  const objetivo = await objetivoDe(cfg, entrada.id);
  if (!objetivo) return json({ ok: false, error: 'La cuenta indicada no existe.' }, 404);

  // --- Edición de datos básicos -------------------------------------------
  if (accion === 'editar') {
    const nombre = validarNombre(entrada.nombre);
    if (!nombre.ok) return json({ ok: false, error: nombre.error }, 400);
    const usuario = validarUsuario(entrada.usuario);
    if (!usuario.ok) return json({ ok: false, error: usuario.error }, 400);
    const correo = validarCorreo(entrada.correo);
    if (!correo.ok) return json({ ok: false, error: correo.error }, 400);
    const telefono = validarTelefono(entrada.telefono);
    if (!telefono.ok) return json({ ok: false, error: telefono.error }, 400);

    if (usuario.usuario !== objetivo.usuario) {
      const ocupado = await cuentaPorUsuario(cfg, usuario.usuario);
      if (ocupado && String(ocupado.id) !== String(objetivo.id)) {
        return json({ ok: false, error: 'Ese nombre de usuario ya existe.' }, 409);
      }
    }

    const diff = [];
    if ((objetivo.nombre || '') !== nombre.nombre) diff.push({ campo: 'nombre', antes: objetivo.nombre || '', despues: nombre.nombre });
    if ((objetivo.usuario || '') !== usuario.usuario) diff.push({ campo: 'usuario', antes: objetivo.usuario || '', despues: usuario.usuario });
    if ((objetivo.correo || '') !== correo.correo) diff.push({ campo: 'correo', antes: objetivo.correo || '', despues: correo.correo });
    if ((objetivo.telefono || '') !== telefono.telefono) diff.push({ campo: 'telefono', antes: objetivo.telefono || '', despues: telefono.telefono });

    if (!diff.length) {
      return json({ ok: true, cuenta: publica(objetivo) });
    }

    await consulta(cfg, `UPDATE ${idRegistro(objetivo.id)} SET
      nombre = ${lit(nombre.nombre)},
      usuario = ${lit(usuario.usuario)},
      correo = ${lit(correo.correo)},
      telefono = ${lit(telefono.telefono)};`);

    await auditar(cfg, {
      autor: actual.cuenta,
      codigo: 'cuenta.datos',
      entidad: { tipo: 'cuenta', id: String(objetivo.id), etiqueta: usuario.usuario },
      resumen: resumenCambios(diff) || `Actualización de datos de ${usuario.usuario}.`,
      cambios: diff,
    });

    const fresca = (await cuentaPorId(cfg, String(objetivo.id))) || {
      ...objetivo,
      nombre: nombre.nombre,
      usuario: usuario.usuario,
      correo: correo.correo,
      telefono: telefono.telefono,
    };
    return json({ ok: true, cuenta: publica(fresca) });
  }

  // --- Cambio de rol -------------------------------------------------------
  if (accion === 'rol') {
    const rol = normalizarRol(entrada.rol);
    if (!rol) return json({ ok: false, error: 'Elige un rol válido.' }, 400);
    if (objetivo.rol === rol) return json({ ok: true, cuenta: publica(objetivo) });

    if (objetivo.rol === 'admin' && objetivo.activo !== false && rol !== 'admin') {
      const otros = await otrosAdminsActivos(cfg, objetivo.id);
      if (!otros.length) {
        return json({ ok: false, error: 'Debe quedar al menos una cuenta de administración activa.' }, 400);
      }
    }

    await consulta(cfg, `UPDATE ${idRegistro(objetivo.id)} SET rol = ${lit(rol)}, session_version += 1;`);
    await auditar(cfg, {
      autor: actual.cuenta,
      codigo: 'cuenta.rol',
      entidad: { tipo: 'cuenta', id: String(objetivo.id), etiqueta: objetivo.usuario },
      resumen: resumenCambios([{ campo: 'rol', antes: objetivo.rol, despues: rol }]) || `Cambio de rol de ${objetivo.usuario}.`,
      cambios: [{ campo: 'rol', antes: objetivo.rol, despues: rol }],
    });
    return json({ ok: true });
  }

  // --- Reinicio de contraseña ---------------------------------------------
  if (accion === 'clave') {
    const claveTemporal = generarClaveTemporal();
    const hash = await hashClave(cfg, claveTemporal);
    await consulta(cfg, `UPDATE ${idRegistro(objetivo.id)} SET
      hash_cifrado = ${lit(cifrar(hash, cfg.secreto))},
      debe_cambiar_clave = true,
      session_version += 1,
      intentos_fallidos = 0,
      bloqueado_hasta = NONE;`);
    await auditar(cfg, {
      autor: actual.cuenta,
      codigo: 'cuenta.clave',
      entidad: { tipo: 'cuenta', id: String(objetivo.id), etiqueta: objetivo.usuario },
      resumen: `Se reinició la contraseña de ${objetivo.usuario}; deberá cambiarla al entrar.`,
    });
    return json({ ok: true, claveTemporal });
  }

  // --- Alta y baja ---------------------------------------------------------
  if (accion === 'estado') {
    const activo = entrada.activo === true || entrada.activo === 'true';
    const yaEsta = (objetivo.activo !== false) === activo;
    if (yaEsta) return json({ ok: true, cuenta: publica(objetivo) });

    if (!activo && String(objetivo.id) === String(actual.cuenta.id)) {
      return json({ ok: false, error: 'No puedes desactivar tu propia cuenta.' }, 400);
    }
    if (!activo && objetivo.rol === 'admin' && objetivo.activo !== false) {
      const otros = await otrosAdminsActivos(cfg, objetivo.id);
      if (!otros.length) {
        return json({ ok: false, error: 'Debe quedar al menos una cuenta de administración activa.' }, 400);
      }
    }

    await consulta(cfg, activo
      ? `UPDATE ${idRegistro(objetivo.id)} SET activo = true;`
      : `UPDATE ${idRegistro(objetivo.id)} SET activo = false, session_version += 1;`);
    await auditar(cfg, {
      autor: actual.cuenta,
      codigo: 'cuenta.estado',
      entidad: { tipo: 'cuenta', id: String(objetivo.id), etiqueta: objetivo.usuario },
      resumen: `${activo ? 'Reactivación' : 'Baja'} de la cuenta ${objetivo.usuario}.${activo ? '' : ' Sus sesiones abiertas quedaron invalidadas.'}`,
      cambios: [{ campo: 'activo', antes: objetivo.activo === false ? 'no' : 'sí', despues: activo ? 'sí' : 'no' }],
    });
    return json({ ok: true });
  }

  // --- Sedes ---------------------------------------------------------------
  if (accion === 'sedes') {
    const sedes = normalizarSedes(entrada.sedes);
    if (!sedes) return json({ ok: false, error: 'La lista de sedes no es válida.' }, 400);
    const antes = Array.isArray(objetivo.sedes) ? objetivo.sedes : [];
    await consulta(cfg, `UPDATE ${idRegistro(objetivo.id)} SET sedes = ${litLista(sedes)};`);
    await auditar(cfg, {
      autor: actual.cuenta,
      codigo: 'cuenta.sedes',
      entidad: { tipo: 'cuenta', id: String(objetivo.id), etiqueta: objetivo.usuario },
      resumen: `Se actualizaron las sedes de ${objetivo.usuario}.`,
      cambios: [{ campo: 'sedes', antes: antes.join(', '), despues: sedes.join(', ') }],
    });
    return json({ ok: true, cuenta: publica({ ...objetivo, sedes }) });
  }

  return json({ ok: false, error: 'Acción no reconocida.' }, 400);
}

// --- Entrada ----------------------------------------------------------------

export async function handleCuenta(request, env = {}) {
  try {
    const url = new URL(request.url);
    const ruta = url.pathname.replace(/\/+$/, '');
    const cfg = configDe(env);
    // La auditoría vive en el mismo namespace de cuentas, fuera del alcance
    // del token clínico que usa el navegador.
    cfg.auditoria = cfg;

    if (ruta === '/api/cuenta/login') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Se espera POST.' }, 405);
      return await login(request, cfg);
    }
    if (ruta === '/api/cuenta/logout') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Se espera POST.' }, 405);
      return await logout(request, cfg);
    }
    if (ruta === '/api/cuenta/sesion') {
      if (request.method !== 'GET') return json({ ok: false, error: 'Se espera GET.' }, 405);
      return await sesion(request, cfg);
    }
    if (ruta === '/api/cuenta/perfil') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Se espera POST.' }, 405);
      if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
      return await perfil(request, cfg);
    }
    if (ruta === '/api/cuenta/usuario') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Se espera POST.' }, 405);
      if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
      return await usuario(request, cfg);
    }
    if (ruta === '/api/cuenta/clave') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Se espera POST.' }, 405);
      if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
      return await clave(request, cfg);
    }
    if (ruta === '/api/cuenta/foto') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Se espera POST.' }, 405);
      if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
      return await foto(request, cfg);
    }
    if (ruta === '/api/cuenta/totp') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Se espera POST.' }, 405);
      if (!origenValido(request)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
      return await totp(request, cfg);
    }
    if (ruta === '/api/cuenta/recuperacion') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Se espera POST.' }, 405);
      return await solicitarRecuperacion(request, cfg);
    }
    if (ruta === '/api/cuenta/admin') {
      return await admin(request, cfg);
    }

    return json({ ok: false, error: 'Ruta no encontrada.' }, 404);
  } catch (err) {
    console.error('[cuenta]', err?.message || err);
    return json({ ok: false, error: 'No se pudo completar la operación. Intenta de nuevo.' }, 500);
  }
}
