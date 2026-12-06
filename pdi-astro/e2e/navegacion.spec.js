import { test, expect } from '@playwright/test';
import { cuentas } from './env.js';
import { entrar } from './helpers.js';

/** Espera a que la capa de datos haya hidratado en esta sesión. */
async function esperarDatos(page) {
  await page.waitForFunction(
    () => window.PDI?.DB?.estadoActual?.() === 'ok',
    null,
    { timeout: 30_000 },
  );
}

/** Espera a que la ruta tenga su módulo precargado.
 *
 * La precarga es por intención: se pasa el puntero por el enlace del menú,
 * que es lo que hace el usuario antes de hacer clic. La ruta actual ya figura
 * como lista porque su módulo se está ejecutando. Los enlaces del menú del
 * avatar (/perfil, /ajustes) están ocultos hasta abrirlo, así que ahí se
 * dispara la intención sin desplegar el menú. */
async function esperarRuta(page, ruta) {
  const enlace = page.locator(`a[href="${ruta}"]`).first();
  if (await enlace.isVisible().catch(() => false)) {
    await enlace.hover();
  } else {
    await page.evaluate((destino) => {
      document
        .querySelector(`a[href="${destino}"]`)
        ?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    }, ruta);
  }
  await page.waitForFunction(
    (destino) => !!window.PDI?.__pdiRutasListas?.has(destino),
    ruta,
    { timeout: 20_000 },
  );
}

/**
 * Observa el cambio de documento desde `astro:after-swap` y devuelve:
 *  - `cubierto`: la página entrante estaba tapada por el esqueleto.
 *  - `yaPintado`: el dato pedido ya estaba en el documento entrante, porque la
 *    vista lo adelantó antes del intercambio (preSwap).
 *  - `ms`: cuánto tardó en pintarse el dato pedido, o -1 si no llegó.
 */
function observarSwap(page, selector, patron) {
  return page.evaluate(
    ({ selector, patron }) => new Promise((resolve) => {
      document.addEventListener('astro:after-swap', () => {
        // Se mide en el primer frame pintado, no en el instante del evento:
        // el usuario ve fotogramas, y entre el intercambio y el primer pintado
        // todavía no hay nada que mirar.
        requestAnimationFrame(() => {
          const contenido = document.querySelector('#pdiViewContent');
          const esqueleto = document.querySelector('#pdiSkeleton');
          const estiloContenido = contenido ? getComputedStyle(contenido) : null;
          const estiloEsqueleto = esqueleto ? getComputedStyle(esqueleto) : null;
          const contenidoOculto = !estiloContenido
            || estiloContenido.visibility === 'hidden'
            || Number(estiloContenido.opacity) === 0;
          const esqueletoVisible = !!estiloEsqueleto
            && estiloEsqueleto.display !== 'none'
            && Number(estiloEsqueleto.opacity) > 0;
          const cubierto = contenidoOculto || esqueletoVisible;
          const yaPintado = new RegExp(patron).test(
            document.querySelector(selector)?.textContent?.trim() || '',
          );

          const inicio = performance.now();
          const expresion = new RegExp(patron);
          const revisar = () => {
            const texto = document.querySelector(selector)?.textContent?.trim() || '';
            if (expresion.test(texto)) {
              obs.disconnect();
              clearTimeout(limite);
              resolve({ cubierto, yaPintado, ms: Math.round(performance.now() - inicio) });
            }
          };
          const obs = new MutationObserver(revisar);
          obs.observe(document.body, { childList: true, subtree: true, characterData: true });
          const limite = setTimeout(() => {
            obs.disconnect();
            resolve({ cubierto, yaPintado, ms: -1 });
          }, 4000);
          revisar();
        });
      }, { once: true });
    }),
    { selector, patron },
  );
}

test.describe('navegación interna — sin estados vacíos', () => {
  test('precarga los módulos de las secciones del menú', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);

    // Las tres rutas de tabla que se quejaban de llegar vacías, más el panel.
    await esperarRuta(page, '/padron');
    await esperarRuta(page, '/salud');
    await esperarRuta(page, '/auditoria');

    const listas = await page.evaluate(() => [...(window.PDI?.__pdiRutasListas || [])]);
    expect(listas).toContain('/padron');
    expect(listas).toContain('/salud');
    expect(listas).toContain('/auditoria');
  });

  test('el encabezado persiste y las cifras aparecen al cambiar de sección', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await esperarRuta(page, '/padron');
    await esperarRuta(page, '/dashboard');

    // Marca sobre el nodo real: si Astro lo recrea, la marca desaparece.
    await page.evaluate(() => {
      window.__topbarMarca = Math.random().toString(36).slice(2);
      document.querySelector('.topbar').__marca = window.__topbarMarca;
    });

    // Padrón: el esqueleto tapa la página hasta que hay filas.
    const padron = observarSwap(page, '#tbodyBeneficiarios tr', '.+');
    await page.waitForTimeout(60);
    await page.click('a[href="/padron"]');
    await page.waitForURL(/\/padron/);
    await expect(page.locator('#tbodyBeneficiarios tr').first()).toBeVisible();
    const padronResultado = await padron;
    // Puede llegar tapado por el esqueleto (sin datos en memoria) o ya pintado
    // por la vista antes del intercambio. Lo que no puede es verse vacío.
    expect(
      padronResultado.cubierto || padronResultado.yaPintado,
      'el padrón entró vacío: ni esqueleto ni filas adelantadas',
    ).toBe(true);
    expect(padronResultado.ms).toBeGreaterThanOrEqual(0);
    expect(padronResultado.ms).toBeLessThan(1500);

    const visible = await page.locator('#pdiViewContent').evaluate((el) => {
      const estilo = getComputedStyle(el);
      return estilo.visibility === 'visible' && Number(estilo.opacity) === 1;
    });
    expect(visible).toBe(true);

    const encabezado = await page.evaluate(() => ({
      misma: document.querySelector('.topbar')?.__marca === window.__topbarMarca,
      iniciales: document.querySelector('#topbarAvatarIniciales')?.textContent?.trim() || '',
      nombre: document.querySelector('#topbarUsuarioNombre')?.textContent?.trim() || '',
    }));
    expect(encabezado.misma).toBe(true);
    expect(encabezado.iniciales).not.toBe('?');
    expect(encabezado.nombre).toBe('E2E coord');

    // Dashboard: las cifras no pueden quedarse en "…" esperando la bitácora.
    const cifras = observarSwap(page, '#dashAlimUsuarios', '^\\d+$');
    await page.waitForTimeout(60);
    await page.click('a[href="/dashboard"]');
    await page.waitForURL(/\/dashboard/);
    await expect(page.locator('#dashAlimUsuarios')).toHaveText(/^\d+$/);
    const cifrasResultado = await cifras;
    expect(
      cifrasResultado.cubierto || cifrasResultado.yaPintado,
      'el dashboard entró sin cifras: ni esqueleto ni valores adelantados',
    ).toBe(true);
    expect(cifrasResultado.ms).toBeGreaterThanOrEqual(0);
    expect(cifrasResultado.ms).toBeLessThan(1500);
  });

  test('conserva la posición del menú lateral al cambiar de sección', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await esperarRuta(page, '/padron');

    const nav = page.locator('#sidebarNav');
    const antes = await nav.evaluate((el) => {
      const destino = Math.min(120, Math.max(0, el.scrollHeight - el.clientHeight));
      const pane = window.__pdiPanes?.get(el);
      if (pane?.lenis) pane.lenis.scrollTo(destino, { immediate: true, force: true });
      else el.scrollTop = destino;
      return { destino, desborda: el.scrollHeight > el.clientHeight + 4 };
    });
    expect(antes.desborda).toBe(true);
    expect(antes.destino).toBeGreaterThan(40);
    await page.waitForTimeout(250);

    // Navegación programática para que Playwright no desplace el enlace a la
    // vista antes de pulsarlo y falsee la medición.
    await page.evaluate(() => { window.PDI.navigate('/padron'); });
    await page.waitForURL(/\/padron/);
    await page.waitForTimeout(400);

    const despues = await nav.evaluate((el) => el.scrollTop);
    expect(despues).toBeGreaterThanOrEqual(antes.destino - 4);
  });

  test('un rol sin permiso entiende por qué no entra a Cuentas', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);

    await page.goto('/cuentas');

    // PageGuard redirige a la primera página permitida y el motivo viaja por
    // sessionStorage: el toast del documento denegado no sobrevive al cambio.
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.locator('.toast-msg')).toContainText(/no tiene acceso/i);
    await expect(page.locator('.nav-btn[data-page="cuentas"]')).toBeHidden();
  });

  test('cuentas pinta la copia en memoria al volver', async ({ page }) => {
    await entrar(page, cuentas().admin);
    await esperarDatos(page);
    await esperarRuta(page, '/cuentas');

    await page.evaluate(() => { window.PDI.navigate('/cuentas'); });
    await page.waitForURL(/\/cuentas/);
    await expect(page.locator('.cuenta-fila').first()).toBeVisible({ timeout: 20_000 });
    expect(await page.locator('.cuenta-fila').count()).toBeGreaterThan(0);

    await page.evaluate(() => { window.PDI.navigate('/dashboard'); });
    await page.waitForURL(/\/dashboard/);

    // Segunda vuelta con el servidor lento: la lista sale de memoria.
    await page.route('**/api/cuenta/admin', async (route) => {
      if (route.request().method() === 'GET') {
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      await route.continue();
    });

    await page.evaluate(() => { window.PDI.navigate('/cuentas'); });
    await page.waitForURL(/\/cuentas/);
    await expect(page.locator('.cuenta-fila').first()).toBeVisible({ timeout: 500 });
    await expect(page.locator('#cuentasLista')).not.toContainText('Cargando cuentas', { timeout: 500 });
    await page.waitForTimeout(900);
  });

  test('perfil pinta la copia en memoria al volver', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await esperarRuta(page, '/perfil');

    await page.evaluate(() => { window.PDI.navigate('/perfil'); });
    await page.waitForURL(/\/perfil/);
    await expect(page.locator('#perfilNombre')).toHaveText('E2E coord', { timeout: 20_000 });

    await page.evaluate(() => { window.PDI.navigate('/padron'); });
    await page.waitForURL(/\/padron/);

    // El topbar y el perfil comparten el endpoint de sesión; se retrasa para
    // comprobar que el perfil no espera a la red en la segunda vuelta.
    await page.route('**/api/cuenta/sesion', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });

    await page.evaluate(() => { window.PDI.navigate('/perfil'); });
    await page.waitForURL(/\/perfil/);
    await expect(page.locator('#perfilNombre')).toHaveText('E2E coord', { timeout: 500 });
    await page.waitForTimeout(900);
  });

  test('la recarga pinta la copia de sesión sin esperar a la nube', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await page.waitForFunction(
      () => !!sessionStorage.getItem('pdi_snapshot_v1'),
      null,
      { timeout: 10_000 },
    );

    const antes = await page.evaluate(() => JSON.parse(sessionStorage.getItem('pdi_snapshot_v1')));
    expect(antes.usuario).toBeTruthy();
    expect(antes.datos.beneficiarios.length).toBeGreaterThan(0);

    await page.reload();
    await page.waitForFunction(
      () => window.PDI?.__pdiSnapshotListo === true,
      null,
      { timeout: 15_000 },
    );
    await expect(page.locator('#dashAlimUsuarios')).toHaveText(/^\d+$/, { timeout: 1000 });

    const despues = await page.evaluate(() => JSON.parse(sessionStorage.getItem('pdi_snapshot_v1')));
    expect(despues.usuario).toBe(antes.usuario);
  });

  test('el contador de cifras aterriza y respeta movimiento reducido', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    // Deja terminar la hidratación real para que no pise la cifra de prueba.
    await page.waitForTimeout(1500);

    const cifra = page.locator('#dashAlimUsuarios');
    await expect(cifra).toHaveText(/^\d+$/);
    const base = Number(await cifra.innerText());
    const objetivo = base + 7;

    await page.evaluate((destino) => {
      window.PDI.AnimationEngine.contar(
        document.getElementById('dashAlimUsuarios'),
        destino,
        { formato: (n) => String(Math.round(n)) },
      );
    }, objetivo);
    await expect(cifra).toHaveText(String(objetivo), { timeout: 1500 });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => {
      window.PDI.AnimationEngine.contar(
        document.getElementById('dashAlimUsuarios'),
        3,
        { formato: (n) => String(Math.round(n)) },
      );
    });
    await expect(cifra).toHaveText('3', { timeout: 120 });
  });

  test('las métricas de las demás vistas también aterrizan', async ({ page }) => {
    const errores = [];
    page.on('pageerror', (error) => errores.push(error.message));
    await entrar(page, cuentas().coord);
    await esperarDatos(page);

    const destinos = [
      { ruta: '/voluntariados', selector: '#volRepartoTotal', patron: /^\d+$/ },
      { ruta: '/sedes', selector: '#sedesMasterCountBadge', patron: /^\d+ sedes?$/ },
      { ruta: '/social', selector: '#kanbanCountPendientes', patron: /^\d+$/ },
      { ruta: '/auditoria', selector: '#auditKpiTotal', patron: /^\d+$/ },
    ];

    for (const { ruta, selector, patron } of destinos) {
      await page.evaluate((destino) => { window.PDI.navigate(destino); }, ruta);
      await page.waitForURL((url) => url.pathname === ruta);
      await page.waitForTimeout(700);
      await expect(page.locator(selector)).toHaveText(patron, { timeout: 20_000 });
    }

    expect(errores).toEqual([]);
  });

  test('el registro que cambia se resalta en su fila', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await page.evaluate(() => { window.PDI.navigate('/padron'); });
    await page.waitForURL(/\/padron/);
    await expect(page.locator('#tbodyBeneficiarios tr[data-id]').first()).toBeVisible({ timeout: 20_000 });

    const resaltado = await page.evaluate(() => {
      const fila = document.querySelector('#tbodyBeneficiarios tr[data-id]');
      if (!fila) return false;
      window.PDI.AnimationEngine.marcarCambio(fila.dataset.id);
      window.PDI.AnimationEngine.destacarCambio(document.getElementById('tbodyBeneficiarios'));
      return fila.classList.contains('ixd-destello');
    });
    expect(resaltado).toBe(true);
  });

  test('auditoría pinta la copia de sesión al recargar', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await page.evaluate(() => { window.PDI.navigate('/auditoria'); });
    await page.waitForURL(/\/auditoria/);
    await expect(page.locator('#tbodyAuditLogs tr').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForFunction(
      () => !!sessionStorage.getItem('pdi_cache_v1:bitacora'),
      null,
      { timeout: 10_000 },
    );

    await page.route('**/api/auditoria*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await route.continue();
    });
    await page.reload();
    await expect(page.locator('#tbodyAuditLogs')).not.toContainText('Cargando bitácora…', { timeout: 1000 });
    await expect(page.locator('#tbodyAuditLogs tr').first()).toBeVisible({ timeout: 1000 });
    await page.waitForTimeout(1200);
  });

  test('cuentas pinta la copia de sesión al recargar', async ({ page }) => {
    await entrar(page, cuentas().admin);
    await esperarDatos(page);
    await page.evaluate(() => { window.PDI.navigate('/cuentas'); });
    await page.waitForURL(/\/cuentas/);
    await expect(page.locator('.cuenta-fila').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForFunction(
      () => !!sessionStorage.getItem('pdi_cache_v1:cuentas'),
      null,
      { timeout: 10_000 },
    );

    await page.route('**/api/cuenta/admin', async (route) => {
      if (route.request().method() === 'GET') {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
      await route.continue();
    });
    await page.reload();
    await expect(page.locator('#cuentasLista')).not.toContainText('Cargando cuentas', { timeout: 1000 });
    await expect(page.locator('.cuenta-fila').first()).toBeVisible({ timeout: 1000 });
    await page.waitForTimeout(1200);
  });

  test('la firma del alta se puede dibujar al abrir la ficha', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await page.evaluate(() => { window.PDI.navigate('/padron'); });
    await page.waitForURL(/\/padron/);
    await page.click('#btnNuevoBeneficiario');
    await expect(page.locator('#modalNuevoUsuario')).toHaveClass(/open/);
    await page.waitForTimeout(500);

    const resultado = await page.evaluate(() => {
      const canvas = document.getElementById('canvasSignature');
      const helper = window.PDI?.BeneficiarioController?.signatureCanvasHelper;
      if (!canvas || !helper) return { ok: false };
      const rect = canvas.getBoundingClientRect();
      const x = rect.left + 20;
      const y = rect.top + 20;
      canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: x, clientY: y }));
      canvas.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x + 40, clientY: y + 20 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return {
        ok: true,
        width: canvas.width,
        height: canvas.height,
        firma: helper.hasSignature(),
      };
    });

    expect(resultado.ok).toBe(true);
    expect(resultado.width).toBeGreaterThan(0);
    expect(resultado.height).toBeGreaterThan(0);
    expect(resultado.firma).toBe(true);
  });

  test('el archivo abre el expediente de la persona correcta', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await page.evaluate(() => { window.PDI.navigate('/padron?vista=archivo'); });
    await page.waitForURL(/\/padron\?vista=archivo/);

    const filas = page.locator('#tbodyBeneficiarios tr[data-id]');
    const total = await filas.count();
    test.skip(total === 0, 'No hay usuarios en el archivo para verificar.');

    // El archivo se repinta cuando termina de llegar el padrón completo, así que
    // la primera fila cambia de identidad. Se espera a que se quede quieta: si
    // no, se lee el nombre de una fila y se hace clic en el enlace de otra.
    await page.waitForFunction(() => {
      const id = document.querySelector('#tbodyBeneficiarios tr[data-id]')?.getAttribute('data-id');
      const previo = window.__pdiPrimeraFila;
      window.__pdiPrimeraFila = id;
      return !!id && previo === id;
    }, null, { timeout: 15_000, polling: 250 });

    // Nombre y enlace se leen del mismo nodo: dos locutores separados pueden
    // resolver a filas distintas si la tabla se repinta entre medio.
    const primera = filas.first();
    const { nombreFila, href } = await primera.evaluate((tr) => ({
      nombreFila: (tr.querySelector('.padron-user-cell .padron-user-name')?.textContent || '')
        .replace(/\s+/g, ' ').trim(),
      href: tr.querySelector('a.row-action')?.getAttribute('href') || '',
    }));
    expect(href).toContain('persona=');

    await page.click(`a.row-action[href="${href}"]`);
    await page.waitForURL(/\/expediente/);
    // El expediente se hidrata después del intercambio: comparar antes de que
    // sus campos tengan valor daría "" y un fallo falso.
    await page.waitForFunction(
      () => !!document.querySelector('#expNombres')?.value,
      null,
      { timeout: 20_000 },
    );
    const nombreExp = `${await page.locator('#expNombres').inputValue()} ${await page.locator('#expApellidos').inputValue()}`
      .replace(/\s+/g, ' ').trim();
    expect(nombreExp).toBe(nombreFila);
  });

  test('auditoría anuncia la carga en vez de una tabla vacía', async ({ page }) => {
    await entrar(page, cuentas().coord);
    await esperarDatos(page);
    await esperarRuta(page, '/auditoria');

    await page.click('a[href="/auditoria"]');
    await page.waitForURL(/\/auditoria/);

    // Antes de que responda la bitácora no se afirma "sin registros".
    const textoInicial = await page.locator('#tbodyAuditLogs').innerText();
    expect(textoInicial).not.toContain('No se encontraron eventos');

    await expect(page.locator('#tbodyAuditLogs tr').first()).toBeVisible();
    await expect(page.locator('#tbodyAuditLogs')).not.toContainText('Cargando bitácora…', {
      timeout: 20_000,
    });
  });
});
