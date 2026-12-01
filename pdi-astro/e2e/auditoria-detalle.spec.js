import { test, expect } from '@playwright/test';
import { cuentas } from './env.js';
import { entrar } from './helpers.js';

test('el ojo abre el panel de detalle y no expande la fila', async ({ page }) => {
  await entrar(page, cuentas().coord);
  await page.goto('/auditoria');

  const fila = page.locator('#tbodyAuditLogs tr[data-audit-row]').first();
  await expect(fila).toBeVisible({ timeout: 30_000 });
  const filasAntes = await page.locator('#tbodyAuditLogs tr').count();

  await fila.locator('.audit-detail-btn').click();

  await expect(page.locator('#auditDrawer')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('#auditDrawer .audit-drawer')).toContainText('Autor');
  await expect(page.locator('#auditDrawer')).not.toContainText('IP de origen');
  // El detalle no añade ni quita filas: no hay expansión en línea.
  await expect(page.locator('#tbodyAuditLogs tr')).toHaveCount(filasAntes);

  await page.keyboard.press('Escape');
  await expect(page.locator('#auditDrawer')).toHaveAttribute('aria-hidden', 'true');
});

test('la severidad se filtra desde los chips y queda en la URL', async ({ page }) => {
  await entrar(page, cuentas().coord);
  await page.goto('/auditoria');

  await expect(page.locator('#auditKpiTotal')).toHaveText(/^\d+$/, { timeout: 30_000 });
  await page.locator('[data-severidad="relevante"]').click();

  await expect(page).toHaveURL(/severidad=relevante/);
  await expect(page.locator('[data-severidad="relevante"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#auditActiveChipsList')).toContainText('Severidad: Relevante');
});

test('el orden y la página se piden al servidor', async ({ page }) => {
  const peticiones = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/auditoria')) peticiones.push(request.url());
  });

  await entrar(page, cuentas().coord);
  await page.goto('/auditoria');
  await expect(page.locator('#auditKpiTotal')).toHaveText(/^\d+$/, { timeout: 30_000 });

  await page.locator('#btnAuditPageNext').click();
  await expect(page).toHaveURL(/pagina=2/);

  const ultima = peticiones[peticiones.length - 1] || '';
  expect(ultima).toContain('pagina=2');
  expect(ultima).toContain('orden=reciente');
});
