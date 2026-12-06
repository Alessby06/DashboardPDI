import { test, expect } from '@playwright/test';

const CUENTA = {
  ok: true,
  cuenta: { id: 'layout', usuario: 'admin', nombre: 'Layout', rol: 'admin', sedes: [] },
  exp: Date.now() + 3600000,
  solicitudesPendientes: 0,
};

const BENEFICIARIO = {
  id: 1,
  codigo: '0010-IS2026',
  nombres: 'Lucas Alejandro',
  apellidos: 'Torres Vilchez',
  dni: '88564378',
  estado: 'Activo',
  sede: 'Los Bendecidos',
  distrito: 'Carabayllo',
  modalidad: 'Comunitaria',
  edad: '4 años',
  celular: '947889900',
  apoderado: 'Sonia Vilchez Romero',
  estrategias: ['Desayuno Infantil', 'Casita del Saber'],
  servicios: ['Desayuno Infantil'],
  peso: 15.2,
  talla: 98,
  hb: 11.4,
  anemia: 'Normal',
  tamizajes: [{ fecha: '2026-11-18' }],
};

// Fila cruda tal como la devuelve /api/auditoria: la vista la mapea con
// mapearBitacora (usuario_nombre, autor_usuario, entidad_etiqueta…).
const EVENTO_AUDITORIA = {
  id: 'bitacora:1',
  timestamp: '2026-12-05T15:00:00Z',
  severidad: 'rutinario',
  titulo: 'Inscripción de usuario',
  subtitulo: 'Alta de Lucas Alejandro Torres Vilchez en Los Bendecidos',
  detalle: 'Alta de usuario desde el padrón',
  modulo: 'Padrón de Usuarios',
  usuario_nombre: 'Coordinación',
  autor_usuario: 'admin',
  rol: 'admin',
  entidad_tipo: 'beneficiario',
  entidad_etiqueta: '0010-IS2026',
  entidad_codigo: '0010-IS2026',
  sede_nombre: 'Los Bendecidos',
};

const VOLUNTARIO = {
  id: 1,
  _qid: 'voluntario:1',
  codigo: 'VOL-2026-001',
  nombres: 'María José',
  apellidos: 'Gutiérrez Vega',
  dni: '87654321',
  estado: 'Activo',
  sedeAsignada: 'Año Nuevo',
  distrito: 'Comas',
  servicio: 'Desayuno Infantil',
  rol: 'Voluntaria de Apoyo',
  estrategia: 'Atención Fija',
  edad: 28,
  celular: '987654321',
};

async function preparar(page, ruta, { esperarListo = true } = {}) {
  await page.addInitScript(() => {
    const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
    set('pdi_sesion_activa', '1');
    set('pdi_active_role', 'admin');
    set('pdi_usuario_nombre', 'Layout');
    set('pdi_usuario_login', 'layout');
    set('pdi_session_exp', String(Date.now() + 3600000));
    set('pdi_usuario_sedes', '[]');
    window.PDI = window.PDI || {};
    window.PDI.__pdiSnapshotListo = true;
  });

  await page.route('**/api/cuenta/sesion', (r) => r.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(CUENTA),
  }));
  await page.route('**/api/pdi', (r) => r.fulfill({
    status: 503,
    contentType: 'application/json',
    body: '{}',
  }));
  // Solo el listado de bitácora: /api/auditoria/sellos es otra ruta.
  await page.route(
    (url) => url.pathname === '/api/auditoria',
    (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true, logs: [EVENTO_AUDITORIA], total: 1, pagina: 1, tam: 50,
        facets: { severidad: [], modulo: [], autor: [] },
      }),
    }),
  );

  const errores = [];
  page.on('pageerror', (e) => errores.push(String(e)));

  await page.goto(ruta);
  // Auditoría arranca con arrancarComun({ datos: false }): no enciende el
  // esqueleto global, así que su test espera la tabla, no `is-ready`.
  if (esperarListo) {
    await page.waitForFunction(
      () => document.getElementById('pdiViewShell')?.classList.contains('is-ready'),
      null,
      { timeout: 20_000 },
    );
  }
  return errores;
}

async function sembrarSalud(page) {
  await page.waitForFunction(() => typeof window.PDI?.refrescarVistaActual === 'function');
  await page.evaluate((fila) => {
    window.PDI.BeneficiarioModel.aplicarDatos([fila]);
    window.PDI.refrescarVistaActual();
    document.querySelectorAll('.toast').forEach((t) => t.remove());
  }, BENEFICIARIO);
  await page.waitForSelector('#tbodySaludCred tr[data-id], #mobileCardsSalud .mobile-card-item');
}

async function sembrarPadron(page) {
  await page.waitForFunction(() => typeof window.PDI?.BeneficiariosView?.applyFilters === 'function');
  await page.evaluate((fila) => {
    window.PDI.BeneficiarioModel.aplicarDatos([fila]);
    window.PDI.BeneficiariosView.applyFilters(true, false);
    document.querySelectorAll('.toast').forEach((t) => t.remove());
  }, BENEFICIARIO);
  await page.waitForSelector('#tbodyBeneficiarios tr[data-id], #mobileCardsBeneficiarios .mobile-card-item');
}

async function sembrarVoluntariados(page) {
  await page.waitForFunction(() => typeof window.PDI?.VoluntariadosView?.render === 'function');
  await page.evaluate((fila) => {
    window.PDI.VoluntarioModel.aplicarDatos([fila]);
    window.PDI.VoluntariadosView.render();
    document.querySelectorAll('.toast').forEach((t) => t.remove());
  }, VOLUNTARIO);
  await page.waitForSelector('#tbodyVoluntarios tr[data-id], #mobileCardsVoluntarios .padron-mobile-card');
}

async function medidas(page) {
  return page.evaluate(() => {
    const tabla = document.querySelector('table.data-table--acciones');
    const fila = tabla?.querySelector('tbody tr[data-id]');
    const th = tabla?.querySelector('thead th:last-child');
    const td = fila?.lastElementChild;
    const meta = fila?.querySelector('.padron-user-meta');
    const acciones = fila ? [...fila.querySelectorAll('.row-action')] : [];
    const derecha = tabla ? tabla.getBoundingClientRect().right : 0;
    // La tabla puede desplazarse dentro de su tarjeta: si lo hace, identidad
    // (primera columna) y acciones (última) deben quedar fijas.
    const cont = tabla?.closest('.table-container');
    const primeraTh = tabla?.querySelector('thead th:first-child');
    const ultimaTh = tabla?.querySelector('thead th:last-child');
    // Sin contenedor propio, el borde de referencia es la propia tabla.
    const caja = (cont || tabla)?.getBoundingClientRect();
    return {
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      tabla: Boolean(tabla),
      th: th ? Math.round(th.getBoundingClientRect().width) : null,
      td: td ? Math.round(td.getBoundingClientRect().width) : null,
      botones: acciones.length,
      botonesDentro: acciones.every((b) => b.getBoundingClientRect().right <= derecha + 1),
      dniCompleto: meta ? meta.scrollWidth <= meta.clientWidth + 1 : null,
      contScroll: cont ? cont.scrollWidth > cont.clientWidth : false,
      primeraSticky: primeraTh ? getComputedStyle(primeraTh).position : null,
      ultimaSticky: ultimaTh ? getComputedStyle(ultimaTh).position : null,
      primeraVisible: primeraTh && caja ? primeraTh.getBoundingClientRect().left >= caja.left - 1 : null,
      ultimaVisible: ultimaTh && caja ? ultimaTh.getBoundingClientRect().right <= caja.right + 1 : null,
    };
  });
}

function comprobarTabla(m, { conScrollPropio = false } = {}) {
  expect(m.tabla, 'tabla de acciones').toBe(true);
  expect(m.overflowX, 'scroll horizontal').toBe(false);
  expect(m.th, 'cabecera de Acciones').toBeGreaterThanOrEqual(130);
  expect(m.td, 'celda de Acciones').toBeGreaterThanOrEqual(130);
  expect(m.botones, 'tres acciones por fila').toBe(3);
  expect(m.botonesDentro, 'botones dentro de la tabla').toBe(true);
  expect(m.dniCompleto, 'DNI completo').toBe(true);
  if (conScrollPropio && m.contScroll) {
    // Con scroll interno, la identidad y las acciones no se pierden.
    expect(m.primeraSticky, 'primera columna fija').toBe('sticky');
    expect(m.ultimaSticky, 'última columna fija').toBe('sticky');
  } else {
    expect(m.primeraVisible, 'primera columna visible').toBe(true);
    expect(m.ultimaVisible, 'última columna visible').toBe(true);
  }
}

for (const ancho of [1440, 1280, 1024]) {
  test.describe(`tablas con acciones a ${ancho}px`, () => {
    test.use({ viewport: { width: ancho, height: 900 } });

    test('Padrón reserva Acciones y no corta el DNI', async ({ page }) => {
      const errores = await preparar(page, '/padron');
      await sembrarPadron(page);
      comprobarTabla(await medidas(page), { conScrollPropio: true });
      expect(errores).toEqual([]);
    });

    test('Voluntariados reserva Acciones y no corta el DNI', async ({ page }) => {
      const errores = await preparar(page, '/voluntariados');
      await sembrarVoluntariados(page);
      comprobarTabla(await medidas(page), { conScrollPropio: true });
      expect(errores).toEqual([]);
    });

    test('CRED reserva Acciones y no corta el DNI', async ({ page }) => {
      const errores = await preparar(page, '/salud');
      await sembrarSalud(page);
      comprobarTabla(await medidas(page), { conScrollPropio: true });
      expect(errores).toEqual([]);
    });
  });
}

test.describe('tablas con acciones a 768px', () => {
  test.use({ viewport: { width: 768, height: 900 } });

  const comprobarMovil = (m) => {
    expect(m.overflowX, 'scroll horizontal de página').toBe(false);
    expect(m.tarjeta, 'tarjeta móvil').toBe(true);
    expect(m.acciones, 'acciones en la tarjeta').toBeGreaterThanOrEqual(2);
  };

  test('Padrón usa la tarjeta móvil', async ({ page }) => {
    await preparar(page, '/padron');
    await sembrarPadron(page);
    comprobarMovil(await page.evaluate(() => {
      const t = document.querySelector('#mobileCardsBeneficiarios .mobile-card-item');
      return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth, tarjeta: !!t, acciones: t ? t.querySelectorAll('.row-action, .btn-action').length : 0 };
    }));
  });

  test('Voluntariados usa la tarjeta móvil', async ({ page }) => {
    await preparar(page, '/voluntariados');
    await sembrarVoluntariados(page);
    comprobarMovil(await page.evaluate(() => {
      const t = document.querySelector('#mobileCardsVoluntarios .padron-mobile-card');
      return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth, tarjeta: !!t, acciones: t ? t.querySelectorAll('.padron-mcard-actions button').length : 0 };
    }));
  });

  test('CRED usa la tarjeta móvil', async ({ page }) => {
    await preparar(page, '/salud');
    await sembrarSalud(page);
    comprobarMovil(await page.evaluate(() => {
      const t = document.querySelector('#mobileCardsSalud .mobile-card-item');
      return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth, tarjeta: !!t, acciones: t ? t.querySelectorAll('.row-action, .btn-action').length : 0 };
    }));
  });
});

async function medidasAuditoria(page) {
  return page.evaluate(() => {
    const cont = document.querySelector('.table-container');
    const tabla = cont?.querySelector('table');
    const ths = tabla ? [...tabla.querySelectorAll('thead th')] : [];
    const caja = cont?.getBoundingClientRect();
    const primera = ths[0]?.getBoundingClientRect();
    const ultima = ths[ths.length - 1]?.getBoundingClientRect();
    return {
      vw: innerWidth,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      hayTabla: Boolean(tabla),
      filas: tabla ? tabla.querySelectorAll('tbody tr.audit-row').length : 0,
      contScroll: cont ? cont.scrollWidth > cont.clientWidth : false,
      primeraSticky: ths[0] ? getComputedStyle(ths[0]).position : null,
      ultimaSticky: ths.length ? getComputedStyle(ths[ths.length - 1]).position : null,
      primeraVisible: primera && caja ? primera.left >= caja.left - 1 : null,
      ultimaVisible: ultima && caja ? ultima.right <= caja.right + 1 : null,
    };
  });
}

for (const ancho of [1440, 1024]) {
  test.describe(`Auditoría a ${ancho}px`, () => {
    test.use({ viewport: { width: ancho, height: 900 } });

    test('no desborda la página y conserva identidad y detalle', async ({ page }) => {
      const errores = await preparar(page, '/auditoria', { esperarListo: false });
      await page.waitForSelector('#tbodyAuditLogs tr.audit-row');
      const m = await medidasAuditoria(page);
      expect(m.overflowX, 'scroll horizontal de página').toBe(false);
      expect(m.hayTabla, 'tabla de auditoría').toBe(true);
      expect(m.filas, 'filas pintadas').toBe(1);
      // La auditoría ajusta el contenido (ancho 100 %, celdas que envuelven):
      // no hay scroll interno que justifique columnas fijas.
      expect(m.contScroll, 'la tabla de auditoría no scrollea').toBe(false);
      expect(m.primeraVisible, 'primera columna visible').toBe(true);
      expect(m.ultimaVisible, 'última columna visible').toBe(true);
      expect(await page.locator('#tbodyAuditLogs').innerText()).toContain('Coordinación');
      expect(await page.locator('#tbodyAuditLogs').innerText()).toContain('Los Bendecidos');
      expect(errores).toEqual([]);
    });
  });
}

test('la sesión se adelanta y se consume una sola vez', async ({ page }) => {
  let sesiones = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/cuenta/sesion')) sesiones += 1;
  });

  const errores = await preparar(page, '/salud');
  await page.waitForTimeout(300);

  expect(sesiones, 'peticiones de sesión por carga').toBe(1);
  expect(await page.evaluate(() => window.__pdiSesionPrefetch)).toBeNull();
  expect(errores).toEqual([]);
});

test('el snapshot se muestra antes de confirmar y bloquea acciones', async ({ page }) => {
  const snapshot = {
    v: 5,
    usuario: 'admin',
    ts: Date.now(),
    datos: {
      beneficiarios: [BENEFICIARIO],
      sedes: [],
      casos: [],
      voluntarios: [],
      asistencia: {},
      retirados: [],
      colaboradores: [],
    },
  };
  const prueba = { usuario: 'admin', rol: 'admin', sedes: [], verificadoEn: Date.now() };

  await page.addInitScript(({ snapshot, prueba }) => {
    const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
    set('pdi_sesion_activa', '1');
    set('pdi_active_role', 'admin');
    set('pdi_usuario_nombre', 'Layout');
    set('pdi_usuario_login', 'admin');
    set('pdi_session_exp', String(Date.now() + 3600000));
    set('pdi_usuario_sedes', '[]');
    set('pdi_snapshot_v1', JSON.stringify(snapshot));
    set('pdi_sesion_reciente_v1', JSON.stringify(prueba));
  }, { snapshot, prueba });

  await page.route('**/api/cuenta/sesion', async (r) => {
    await new Promise((res) => setTimeout(res, 5000));
    await r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(CUENTA),
    });
  });
  await page.route('**/api/pdi', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));

  await page.goto('/salud');
  await page.waitForSelector('#tbodySaludCred tr[data-id]', { timeout: 15_000 });

  const enCurso = await page.evaluate(() => ({
    banner: !document.getElementById('pdiRevalidando')?.hidden,
    revalidando: window.PDI?.__pdiRevalidando === true,
  }));
  expect(enCurso).toEqual({ banner: true, revalidando: true });

  await page.evaluate(() => {
    const boton = document.querySelector('#tbodySaludCred .row-action');
    window.__clicksBloqueados = 0;
    boton?.addEventListener('click', () => { window.__clicksBloqueados += 1; });
  });
  await page.locator('#tbodySaludCred .row-action').first().click({ force: true });
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => window.__clicksBloqueados)).toBe(0);

  await page.waitForFunction(
    () => window.PDI?.__pdiRevalidando === false,
    null,
    { timeout: 12_000 },
  );
  expect(await page.evaluate(() => document.getElementById('pdiRevalidando')?.hidden)).toBe(true);
});

test('Voluntariados adelanta la tabla antes de la transición', async ({ page }) => {
  await preparar(page, '/voluntariados');
  await sembrarVoluntariados(page);

  const resultado = await page.evaluate(async () => {
    const html = await (await fetch('/voluntariados', { credentials: 'same-origin' })).text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const antes = doc.querySelectorAll('#tbodyVoluntarios tr').length;
    window.PDI.preSwap(doc, '/voluntariados');
    return {
      antes,
      filas: doc.querySelectorAll('#tbodyVoluntarios tr[data-id]').length,
      cargando: Boolean(doc.getElementById('voluntariosCargando')),
      nombre: doc.querySelector('#tbodyVoluntarios tr[data-id]')?.textContent || '',
    };
  });

  expect(resultado.antes).toBe(1); // solo la fila de «Cargando voluntarios.»
  expect(resultado.filas).toBeGreaterThan(0);
  expect(resultado.cargando).toBe(false);
  expect(resultado.nombre).toContain('María José');
});

test('Voluntariados pinta el snapshot sin esperar la confirmación de sesión', async ({ page }) => {
  // Con la red caída la confirmación de sesión puede no llegar nunca: si la
  // tabla espera esa promesa, queda «Cargando voluntarios…» para siempre.
  const snapshot = {
    v: 5,
    usuario: 'admin',
    ts: Date.now(),
    datos: {
      beneficiarios: [], sedes: [], casos: [], voluntarios: [VOLUNTARIO],
      asistencia: {}, retirados: [], colaboradores: [],
    },
  };
  const prueba = { usuario: 'admin', rol: 'admin', sedes: [], verificadoEn: Date.now() };

  await page.addInitScript(({ snapshot, prueba }) => {
    const set = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
    set('pdi_sesion_activa', '1');
    set('pdi_active_role', 'admin');
    set('pdi_usuario_nombre', 'Layout');
    set('pdi_usuario_login', 'admin');
    set('pdi_session_exp', String(Date.now() + 3600000));
    set('pdi_usuario_sedes', '[]');
    set('pdi_snapshot_v1', JSON.stringify(snapshot));
    set('pdi_sesion_reciente_v1', JSON.stringify(prueba));
  }, { snapshot, prueba });

  // La sesión no responde a tiempo: lo que se pinte debe venir del snapshot.
  await page.route('**/api/cuenta/sesion', async (r) => {
    await new Promise((res) => setTimeout(res, 20_000));
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CUENTA) });
  });
  await page.route('**/api/pdi', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));

  await page.goto('/voluntariados');
  await expect(page.locator('#tbodyVoluntarios tr[data-id]').first()).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('#voluntariosCargando')).toHaveCount(0);
});

test('Salud mantiene el patrón de pestañas y el teclado', async ({ page }) => {
  const errores = await preparar(page, '/salud');
  await sembrarSalud(page);

  const a11y = await page.evaluate(() => {
    const ths = [...document.querySelectorAll('#view-salud th')];
    const campos = [...document.querySelectorAll('#view-salud input:not([type="hidden"]), #view-salud select, #view-salud textarea')]
      .filter((el) => !el.hidden && el.offsetParent !== null);
    const sinNombre = campos.filter((el) => {
      if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return false;
      if (el.labels && el.labels.length) return false;
      return !el.closest('label');
    });
    return {
      tabs: document.querySelectorAll('.salud-view-tabs [role="tab"]').length,
      panels: document.querySelectorAll('#view-salud [role="tabpanel"]').length,
      ths: ths.length,
      scope: ths.filter((t) => t.getAttribute('scope') === 'col').length,
      sinNombre: sinNombre.length,
    };
  });

  expect(a11y.tabs).toBe(4);
  expect(a11y.panels).toBe(4);
  expect(a11y.scope).toBe(a11y.ths);
  expect(a11y.sinNombre).toBe(0);

  await page.focus('#tabBtnSaludIndividual');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#tabBtnSaludColectiva')).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => document.getElementById('tabBtnSaludColectiva')?.tabIndex)).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('.salud-view-tabs [role="tab"]')].filter((t) => t.tabIndex === 0).length)).toBe(1);
  expect(errores).toEqual([]);
});
