// Regresión de seguridad: el acceso no puede depender de localStorage.
//
// Antes bastaba con escribir pdi_sesion_activa y pdi_active_role a mano para
// entrar a cualquier página (login.astro saltaba al dashboard y PageGuard leía
// el rol de esas claves). Ahora el rol sale de /api/cuenta/sesion, que valida
// la cookie HttpOnly, y sin confirmación no hay acceso.
import test from 'node:test';
import assert from 'node:assert/strict';

function almacen(inicial = {}) {
  const datos = new Map(Object.entries(inicial));
  return {
    getItem: (clave) => (datos.has(clave) ? datos.get(clave) : null),
    setItem: (clave, valor) => { datos.set(clave, String(valor)); },
    removeItem: (clave) => { datos.delete(clave); },
    clear: () => { datos.clear(); },
    _datos: datos,
  };
}

globalThis.localStorage = almacen();
globalThis.sessionStorage = almacen();
globalThis.document = undefined;

const { sincronizarSesion, sesionConfirmada, cerrarSesion } = await import(
  '../src/scripts/auth/usuarios.js'
);
const { PageGuard } = await import('../src/scripts/auth/PageGuard.js');

function json(datos, status = 200) {
  return new Response(JSON.stringify(datos), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function cuenta(rol, extra = {}) {
  return {
    id: 'cuenta:x',
    usuario: 'prueba',
    nombre: 'Prueba',
    rol,
    sedes: [],
    debeCambiarClave: false,
    ...extra,
  };
}

function limpiarTodo() {
  localStorage.clear();
  sessionStorage.clear();
  cerrarSesion();
  globalThis.fetch = undefined;
}

test('el rol se toma del servidor, no de localStorage', async () => {
  limpiarTodo();
  // El atacante se pone admin antes de cargar.
  localStorage.setItem('pdi_active_role', 'admin');
  localStorage.setItem('pdi_sesion_activa', '1');
  localStorage.setItem('pdi_session_exp', String(Date.now() + 3_600_000));

  let llamadas = 0;
  globalThis.fetch = async (url) => {
    llamadas += 1;
    assert.equal(url, '/api/cuenta/sesion');
    return json({ ok: true, cuenta: cuenta('social'), exp: Date.now() + 1000 });
  };

  const confirmada = await sincronizarSesion();

  assert.equal(llamadas, 1, 'debe preguntar al servidor');
  assert.equal(confirmada.rol, 'social');
  assert.equal(localStorage.getItem('pdi_active_role'), 'social', 'el espejo se corrige');
  assert.equal(PageGuard.leerRol(), 'social');
});

test('la sesión guarda el id de cuenta para filtrar datos propios', async () => {
  limpiarTodo();
  globalThis.fetch = async () => json({ ok: true, cuenta: cuenta('social'), exp: Date.now() + 1000 });

  await sincronizarSesion();

  assert.equal(localStorage.getItem('pdi_usuario_id'), 'cuenta:x');
});

test('cerrar sesión borra el id de cuenta', async () => {
  limpiarTodo();
  localStorage.setItem('pdi_usuario_id', 'cuenta:x');
  globalThis.fetch = async () => json({ ok: true });

  await cerrarSesion();

  assert.equal(localStorage.getItem('pdi_usuario_id'), null);
});

test('la segunda llamada usa la confirmación en memoria y no vuelve a la red', async () => {
  limpiarTodo();
  let llamadas = 0;
  globalThis.fetch = async () => { llamadas += 1; return json({ ok: true, cuenta: cuenta('coord') }); };

  await sincronizarSesion(); // primera: confirma contra el servidor
  await sincronizarSesion(); // segunda: usa la confirmación en memoria
  await sincronizarSesion({ forzar: true }); // forzada: vuelve a preguntar

  assert.equal(llamadas, 2, 'solo el forzado vuelve a preguntar');
  assert.equal(sesionConfirmada().rol, 'coord');
});

test('dos llamadas simultáneas comparten una sola petición', async () => {
  limpiarTodo();
  let llamadas = 0;
  globalThis.fetch = async () => {
    llamadas += 1;
    await new Promise((r) => setTimeout(r, 10));
    return json({ ok: true, cuenta: cuenta('admin') });
  };

  const [a, b] = await Promise.all([sincronizarSesion(), sincronizarSesion()]);

  assert.equal(llamadas, 1);
  assert.equal(a.rol, 'admin');
  assert.equal(b.rol, 'admin');
});

test('una respuesta que llega tras cerrar sesión no la reabre', async () => {
  limpiarTodo();
  localStorage.setItem('pdi_active_role', 'coord');
  let resolver;
  globalThis.fetch = (url) => {
    if (String(url).includes('logout')) return Promise.resolve(json({ ok: true }));
    return new Promise((r) => { resolver = r; });
  };

  const pendiente = sincronizarSesion();
  cerrarSesion(); // el usuario sale mientras la verificación viaja
  resolver(json({ ok: true, cuenta: cuenta('admin') }));

  assert.equal(await pendiente, null);
  assert.equal(localStorage.getItem('pdi_active_role'), null);
  assert.equal(sesionConfirmada(), null);
});

test('un 401 borra las marcas y no deja rol', async () => {
  localStorage.setItem('pdi_active_role', 'admin');
  globalThis.fetch = async () => json({ ok: false }, 401);

  const r = await sincronizarSesion({ forzar: true });

  assert.equal(r, null);
  assert.equal(localStorage.getItem('pdi_active_role'), null);
  assert.equal(PageGuard.leerRol(), null);
});

test('un rol desconocido no concede sesión', async () => {
  globalThis.fetch = async () => json({ ok: true, cuenta: cuenta('superadmin') });

  const r = await sincronizarSesion({ forzar: true });

  assert.equal(r, null);
  assert.equal(PageGuard.leerRol(), null);
});

test('un 5xx no cierra la sesión: se propaga el error', async () => {
  limpiarTodo();
  localStorage.setItem('pdi_active_role', 'coord');
  globalThis.fetch = async () => json({ error: 'boom' }, 503);

  await assert.rejects(() => sincronizarSesion({ forzar: true }), /verificar la sesión/);
  assert.equal(localStorage.getItem('pdi_active_role'), 'coord', 'las marcas sobreviven');
});

test('PageGuard no cae a un rol por defecto cuando falta el valor', () => {
  limpiarTodo();
  assert.equal(PageGuard.leerRol(), null);
  localStorage.setItem('pdi_active_role', 'inexistente');
  assert.equal(PageGuard.leerRol(), null);
});
