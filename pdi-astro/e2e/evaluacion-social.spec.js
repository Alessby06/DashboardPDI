// ===========================================================================
//  EVALUACIÓN SOCIOECONÓMICA EN SOCIAL
// ===========================================================================
//  El instrumento vive en la subvista de Social y exige un caso activo. La
//  ruta antigua /evaluacion se conserva como redirección con parámetros.
// ===========================================================================
import { test, expect } from '@playwright/test';
import { cuentas } from './env.js';
import { entrar } from './helpers.js';

test('la ruta antigua redirige a Social y la subvista queda activa', async ({ page }) => {
  await entrar(page, cuentas().admin);

  await page.goto('/evaluacion?persona=persona%3Apdi_001');
  await expect(page).toHaveURL(/\/social\?.*tab=evaluacion/);
  await expect(page.locator('#viewSocialEvaluacion')).toBeVisible();
  await expect(page.locator('#evalCasoSelect')).toBeVisible();

  const entrada = page.locator('#sidebarNav .nav-btn[data-subview="evaluacion"]');
  await expect(entrada).toHaveCount(0);
  await expect(page.locator('#sidebarNav .nav-btn[data-page="social"]')).toHaveClass(/active/);
});

test('el selector monta la evaluación de un caso activo', async ({ page }) => {
  await entrar(page, cuentas().admin);
  await page.goto('/social?tab=evaluacion');
  await expect(page.locator('#viewSocialEvaluacion')).toBeVisible();

  const select = page.locator('#evalCasoSelect');
  await expect.poll(async () => select.locator('option').count(), { timeout: 30_000 })
    .toBeGreaterThan(1);
  const valor = await select.locator('option').nth(1).getAttribute('value');
  await select.selectOption(valor);

  await expect(page.locator('#view-evaluacion')).not.toHaveAttribute('data-sin-evaluacion', 'true');
  await expect(page.locator('#evalSteps .eval-step')).toHaveCount(7);
  await expect(page.locator('#evalUsuario')).not.toHaveText('Evaluación socioeconómica');
  await expect(page).toHaveURL(/tab=evaluacion.*caso=/);
});

test('la bandeja de Coordinación incluye las evaluaciones por aprobar', async ({ page }) => {
  await entrar(page, cuentas().admin);
  await page.goto('/social?tab=autorizaciones');
  await expect(page.locator('#viewSocialAutorizaciones')).toBeVisible();
  await expect(page.locator('#cardEvaluacionesPendientes')).toHaveCount(1);

  if (await page.locator('#cardEvaluacionesPendientes').isVisible()) {
    const filas = page.locator('#containerEvaluacionesPendientes .social-request-card');
    await expect(filas.first()).toBeVisible();
    await expect(filas.first().getByRole('button', { name: /Revisar evaluación/ })).toBeVisible();
  }
});

test('Expediente ya no ofrece la evaluación socioeconómica', async ({ page }) => {
  await entrar(page, cuentas().admin);

  await page.goto('/padron');
  await expect(page.locator('#view-beneficiarios')).toBeVisible();
  const codigo = await page.evaluate(() => {
    const lista = window.PDI?.BeneficiarioModel?.getAll?.() || [];
    return lista[0]?.codigo || '';
  });
  test.skip(!codigo, 'No hay usuarios disponibles para abrir el expediente.');

  await page.goto('/expediente?codigo=' + encodeURIComponent(codigo));
  await expect(page.locator('#view-expediente')).toBeVisible();
  await expect(page.locator('a[href*="/evaluacion"]')).toHaveCount(0);
});
