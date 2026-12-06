// ===========================================================================
//  CONSULTA DE LA BITÁCORA
// ===========================================================================
//  Arma el WHERE y el ORDER BY a partir de la URL. Todo lo que entra es
//  texto de un usuario: el orden sale de una lista blanca y cada valor se
//  interpola con `lit`, nunca con una plantilla suelta.
//
//  Los facets se calculan excluyendo su propio filtro; si no, al elegir
//  «Sensible» los otros recuentos caerían a cero y el filtro parecería roto.
// ===========================================================================
import { lit } from './_sqlLit.mjs';
import { MODULOS, SEVERIDADES } from './_auditoriaEvento.mjs';

const ORDENES = {
  reciente: 'ORDER BY timestamp DESC',
  antigua: 'ORDER BY timestamp ASC',
  autor: 'ORDER BY usuario_nombre ASC, timestamp DESC',
  modulo: 'ORDER BY modulo ASC, timestamp DESC',
  severidad: 'ORDER BY severidad ASC, timestamp DESC',
};

const TAMANOS = [10, 20, 30, 40, 50];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function parametro(params, nombre) {
  return String(params.get(nombre) || '').trim();
}

/** Un día de Lima empieza a las 05:00 UTC. */
function instante(fecha, diaSiguiente = false) {
  const d = new Date(`${fecha}T00:00:00-05:00`);
  if (Number.isNaN(d.getTime())) return null;
  if (diaSiguiente) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

export function construirConsultaBitacora(params, { excluir = null } = {}) {
  const p = params instanceof URLSearchParams ? params : new URLSearchParams(params || '');
  const condiciones = [];

  if (excluir !== 'modulo') {
    const modulo = parametro(p, 'modulo');
    if (MODULOS.includes(modulo)) condiciones.push(`modulo = ${lit(modulo)}`);
  }

  if (excluir !== 'severidad') {
    const severidad = parametro(p, 'severidad');
    if (SEVERIDADES.includes(severidad)) condiciones.push(`severidad = ${lit(severidad)}`);
  }

  if (excluir !== 'autor') {
    const autor = parametro(p, 'autor');
    if (autor) {
      const valor = lit(autor.toLowerCase());
      condiciones.push(`(
        (autor_usuario != NONE AND string::lowercase(autor_usuario) CONTAINS ${valor}) OR
        (usuario_nombre != NONE AND string::lowercase(usuario_nombre) CONTAINS ${valor})
      )`);
    }
  }

  const desde = parametro(p, 'desde');
  const hasta = parametro(p, 'hasta');
  if (FECHA.test(desde)) {
    const inicio = instante(desde);
    if (inicio) condiciones.push(`timestamp >= type::datetime(${lit(inicio)})`);
  }
  if (FECHA.test(hasta)) {
    const fin = instante(hasta, true);
    if (fin) condiciones.push(`timestamp < type::datetime(${lit(fin)})`);
  }

  const q = parametro(p, 'q');
  if (q.length >= 2) {
    const valor = lit(q.toLowerCase());
    condiciones.push(`(
      (titulo != NONE AND string::lowercase(titulo) CONTAINS ${valor}) OR
      (subtitulo != NONE AND string::lowercase(subtitulo) CONTAINS ${valor}) OR
      (entidad_etiqueta != NONE AND string::lowercase(entidad_etiqueta) CONTAINS ${valor}) OR
      (entidad_codigo != NONE AND string::lowercase(entidad_codigo) CONTAINS ${valor}) OR
      (usuario_nombre != NONE AND string::lowercase(usuario_nombre) CONTAINS ${valor}) OR
      (autor_usuario != NONE AND string::lowercase(autor_usuario) CONTAINS ${valor}) OR
      (detalle != NONE AND string::lowercase(detalle) CONTAINS ${valor})
    )`);
  }

  const pedido = Number(p.get('tam'));
  const tam = TAMANOS.includes(pedido) ? pedido : (pedido > 50 ? 50 : 20);
  const paginaPedida = Number(p.get('pagina'));
  const pagina = Number.isFinite(paginaPedida) && paginaPedida >= 1 ? Math.trunc(paginaPedida) : 1;
  const ordenPedido = parametro(p, 'orden');
  const orden = Object.hasOwn(ORDENES, ordenPedido) ? ORDENES[ordenPedido] : ORDENES.reciente;
  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

  return {
    where,
    order: orden,
    limit: tam,
    offset: (pagina - 1) * tam,
    pagina,
    tam,
    // El cliente pide facets=0/total=0 cuando solo cambia de página o de
    // orden: el listado es nuevo, pero los recuentos no.
    incluirFacets: p.get('facets') !== '0',
    incluirTotal: p.get('total') !== '0',
  };
}

/** El recuento total de la consulta. */
export function construirConteo(params) {
  const total = construirConsultaBitacora(params);
  return `SELECT count() FROM bitacora_auditoria ${total.where} GROUP ALL;`;
}

/** Las tres consultas de faceta: severidad, módulo y autores. */
export function construirFacets(params) {
  const porSeveridad = construirConsultaBitacora(params, { excluir: 'severidad' });
  const porModulo = construirConsultaBitacora(params, { excluir: 'modulo' });
  const porAutor = construirConsultaBitacora(params, { excluir: 'autor' });

  return [
    `SELECT severidad, count() AS total FROM bitacora_auditoria ${porSeveridad.where} GROUP BY severidad;`,
    `SELECT modulo, count() AS total FROM bitacora_auditoria ${porModulo.where} GROUP BY modulo;`,
    `SELECT usuario_nombre, autor_usuario, count() AS total FROM bitacora_auditoria ${porAutor.where} GROUP BY usuario_nombre, autor_usuario ORDER BY total DESC LIMIT 50;`,
  ];
}
