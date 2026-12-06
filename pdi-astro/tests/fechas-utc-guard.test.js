import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Todo truncamiento a día sobre `new Date()` usa el día UTC. En Lima eso
// adelanta la fecha desde las 19:00, en formularios, modelos y altas.
const RAIZ = fileURLToPath(new URL('../src/scripts/', import.meta.url));
const PATRON = /new Date\(\)\.toISOString\(\)\.(slice\(0, ?10\)|split\('T'\)\[0\])/;

function archivosJs(dir) {
  const salida = [];
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) salida.push(...archivosJs(ruta));
    else if (entrada.endsWith('.js')) salida.push(ruta);
  }
  return salida;
}

test('ningún archivo de src/scripts usa el día UTC como fecha por defecto', () => {
  const infractores = [];
  for (const archivo of archivosJs(RAIZ)) {
    const lineas = readFileSync(archivo, 'utf8').split(/\r?\n/);
    lineas.forEach((linea, i) => {
      // Las cabeceras explican el patrón; no son código.
      const codigo = linea.trim();
      if (codigo.startsWith('//') || codigo.startsWith('*')) return;
      if (PATRON.test(linea)) {
        infractores.push(`${relative(RAIZ, archivo)}:${i + 1}: ${codigo}`);
      }
    });
  }
  assert.deepEqual(infractores, []);
});
