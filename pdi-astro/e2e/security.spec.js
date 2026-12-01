import { test, expect } from '@playwright/test';
import { BASE, cuentas } from './env.js';

test('sin sesión no se lee la auditoría ni se emite token', async ({ playwright }) => {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  expect((await ctx.get('/api/auditoria')).status()).toBe(401);
  expect((await ctx.post('/api/pdi')).status()).toBe(401);
  await ctx.dispose();
});

test('escribir las marcas locales no abre la aplicación', async ({ page }) => {
  // Antes bastaba con esto para entrar a cualquier página: login saltaba al
  // dashboard y PageGuard leía el rol de localStorage. Ahora la sesión la
  // confirma el servidor y, sin cookie, no hay acceso.
  await page.addInitScript(() => {
    localStorage.setItem('pdi_sesion_activa', '1');
    localStorage.setItem('pdi_active_role', 'admin');
    localStorage.setItem('pdi_usuario_login', 'admin');
    localStorage.setItem('pdi_session_exp', String(Date.now() + 60 * 60 * 1000));
  });

  await page.goto('/cuentas');
  await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
});

test('el rol no se puede subir editando localStorage', async ({ page }) => {
  const { promo } = cuentas();
  await page.goto('/login');
  await page.fill('#inputUsuario', promo.usuario);
  await page.fill('#inputClave', promo.clave);
  await page.click('#btnLogin');
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });

  await page.evaluate(() => localStorage.setItem('pdi_active_role', 'admin'));
  await page.goto('/cuentas');

  // El servidor sigue diciendo «promotora»: la página de administración no se
  // muestra y el guardián devuelve a la primera página permitida.
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });
});

test('la promotora no puede leer la bitácora', async ({ playwright }) => {
  const { promo } = cuentas();
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const login = await ctx.post('/api/cuenta/login', {
    data: { usuario: promo.usuario, clave: promo.clave },
  });
  expect(login.ok()).toBeTruthy();
  expect((await ctx.get('/api/auditoria?limit=1')).status()).toBe(403);
  await ctx.dispose();
});

test('coordinación lee la bitácora y recibe un token clínico', async ({ playwright }) => {
  const { coord } = cuentas();
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const login = await ctx.post('/api/cuenta/login', {
    data: { usuario: coord.usuario, clave: coord.clave },
  });
  expect(login.ok()).toBeTruthy();

  expect((await ctx.get('/api/auditoria?limit=1')).status()).toBe(200);

  const respuesta = await ctx.post('/api/pdi');
  expect(respuesta.ok()).toBeTruthy();
  const datos = await respuesta.json();
  expect(typeof datos.token).toBe('string');
  expect(datos.token.length).toBeGreaterThan(20);
  await ctx.dispose();
});
