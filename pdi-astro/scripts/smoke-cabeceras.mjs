// ===========================================================================
//  Smoke test de cabeceras de caché/seguridad contra un deployment real.
// ===========================================================================
//  Los tests unitarios (tests/cabeceras-vercel.test.js) validan el JSON de
//  vercel.json, no la precedencia real ni el `Age`/`x-vercel-cache` del borde.
//  Este script hace `fetch` sobre un preview/ producción y falla con detalle.
//
//  Uso: node scripts/smoke-cabeceras.mjs <baseUrl>   (o PREVIEW_URL)
// ===========================================================================

const base = process.argv[2] || process.env.PREVIEW_URL;
if (!base) {
  console.error('Uso: node scripts/smoke-cabeceras.mjs <baseUrl>  (ej. https://mi-preview.vercel.app)');
  process.exit(2);
}

let fallos = 0;

function ok(cond, msg) {
  if (cond) {
    console.log(`  ok   ${msg}`);
  } else {
    fallos++;
    console.error(`  FAIL ${msg}`);
  }
}

async function comprobar(ruta, checks) {
  const url = new URL(ruta, base.endsWith('/') ? base : `${base}/`);
  console.log(`\n→ ${url.toString()}`);
  let res;
  try {
    res = await fetch(url, { redirect: 'manual' });
  } catch (err) {
    fallos++;
    console.error(`  FAIL no se pudo obtener: ${err?.message || err}`);
    return;
  }
  const cc = (res.headers.get('cache-control') || '').toLowerCase();
  console.log(`  status=${res.status} cache-control=${res.headers.get('cache-control') || ''} age=${res.headers.get('age') || ''} x-vercel-cache=${res.headers.get('x-vercel-cache') || ''}`);
  for (const check of checks) check(res, cc);
}

// HTML: instantáneo + revalidar en segundo plano + CSP + no confundir con assets.
await comprobar('/padron', [
  (_res, cc) => ok(cc.includes('max-age=0'), 'HTML max-age=0'),
  (_res, cc) => ok(cc.includes('stale-while-revalidate=86400'), 'HTML stale-while-revalidate=86400'),
  (res) => ok(!!res.headers.get('content-security-policy'), 'HTML con Content-Security-Policy'),
  (res) => ok((res.headers.get('content-security-policy') || '').includes("default-src 'self'"), "CSP default-src 'self'"),
]);

// Script sin hash: revalidar antes que servir una copia vieja.
await comprobar('/js/pdi-inline-handlers.js', [
  (_res, cc) => ok(cc.includes('must-revalidate') || cc.includes('no-cache'), 'JS sin hash revalida'),
  (_res, cc) => ok(!cc.includes('immutable'), 'JS sin hash no es immutable'),
  (_res, cc) => ok(!cc.includes('stale-while-revalidate=86400'), 'JS sin hash no hereda SWR del HTML'),
]);

// Fuente: no se revalida en cada visita.
await comprobar('/fonts/manrope-latin.woff2', [
  (_res, cc) => ok(cc.includes('max-age='), 'fuente con max-age'),
]);

// API: nunca cachear.
await comprobar('/api/cuenta/sesion', [
  (_res, cc) => ok(cc.includes('no-store'), 'API no-store'),
]);

console.log(`\n${fallos === 0 ? 'SMOKE CABECERAS: OK' : `SMOKE CABECERAS: ${fallos} fallo(s)`}`);
process.exit(fallos === 0 ? 0 : 1);
