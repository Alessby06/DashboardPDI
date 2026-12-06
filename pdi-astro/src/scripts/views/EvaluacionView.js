// ===========================================================================
//  VISTA: EVALUACIÓN SOCIOECONÓMICA
// ===========================================================================
//  Asistente de 7 secciones para el instrumento oficial. Guarda borradores en
//  evaluacion_socioeconomica, calcula el puntaje con los pesos F/J y solo la
//  evaluación aprobada alimenta el caso. La aprobación es de Coordinación.
// ===========================================================================
import {
  fetchEvaluaciones,
  crearEvaluacionSocioeconomica,
  actualizarEvaluacionSocioeconomica,
  enviarEvaluacion,
  resolverEvaluacion,
} from '../core/db.js';
import { calcularEvaluacion, estadoSecciones, evaluarCompletitud, montoMensual } from '../utils/EvaluacionSocioeconomica.js';
import { escapar } from '../utils/HtmlHelper.js';
import { validarTipo } from '../ui/tiposCampo.js';
import { ToastView } from './ToastView.js';
import { hoyLocal } from '../utils/fechaLocal.js';

const INSTRUCCION = [
  { v: 'sin-instruccion', l: 'Sin instrucción' },
  { v: 'primaria-incompleta', l: 'Primaria incompleta' },
  { v: 'primaria-completa', l: 'Primaria completa' },
  { v: 'secundaria-incompleta', l: 'Secundaria incompleta' },
  { v: 'secundaria-completa', l: 'Secundaria completa' },
  { v: 'instituto-incompleto', l: 'Instituto incompleto' },
  { v: 'instituto-completo', l: 'Instituto completo' },
  { v: 'universidad-incompleto', l: 'Universidad incompleta' },
  { v: 'universidad-completo', l: 'Universidad completa' },
];

const OCUPACION = [
  { v: 'sin-actividad', l: 'Sin actividad por enfermedad' },
  { v: 'hogar', l: 'Trabajador/a del hogar' },
  { v: 'jubilado', l: 'Jubilado/a' },
  { v: 'estudiante', l: 'Estudiante' },
  { v: 'ama-casa', l: 'Ama de casa' },
  { v: 'microempresario', l: 'Microempresario / independiente estable' },
  { v: 'independiente-inestable', l: 'Independiente inestable / eventual' },
  { v: 'independiente-intermedio', l: 'Independiente intermedio' },
  { v: 'dependiente', l: 'Trabajo dependiente asalariado' },
];

const TIEMPO = [
  { v: 'informal-inestable', l: 'Informal inestable / por contratos' },
  { v: 'informal-estable', l: 'Informal estable (2 años o más)' },
  { v: 'formal-corto', l: 'Formal menos de 4 años / ama de casa' },
  { v: 'formal-largo', l: 'Formal 4 años o más' },
];

const FRECUENCIAS = [
  { v: 'diario', l: 'Diario' },
  { v: 'semanal', l: 'Semanal' },
  { v: 'quincenal', l: 'Quincenal' },
  { v: 'mensual', l: 'Mensual' },
];

const ETIQUETA_ESTADO = {
  borrador: 'Borrador',
  enviada: 'Enviada',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
};

const SEGURO = [
  { v: 'SIS', l: 'SIS' },
  { v: 'EsSalud', l: 'EsSalud' },
  { v: 'Posta/Hospital', l: 'Posta / Hospital' },
  { v: 'PNP', l: 'PNP / FFAA' },
  { v: 'Otro', l: 'Otro' },
  { v: 'Ninguno', l: 'No tiene' },
];

const ESTADO_CIVIL = ['Soltero/a', 'Casado/a', 'Conviviente', 'Viudo/a', 'Divorciado/a'];

const TIPO_FAMILIA = ['Nuclear', 'Monoparental', 'Extensa', 'Reconstituida'];

const RIESGOS = ['Drogadicción', 'Delincuencia', 'Desempleo'];

const PROBLEMAS_FAMILIARES = [
  'Violencia física', 'Violencia psicológica', 'Violencia sexual',
  'Violencia económica', 'Abandono familiar', 'Relaciones inadecuadas',
  'Tema legal (DNI, partida, C4)',
];

const PROBLEMAS_EDUCATIVOS = [
  'Trámites de matrícula', 'Útiles escolares', 'Problema de aprendizaje',
  'Violencia escolar', 'Otros',
];

const AYUDAS = ['Silla de ruedas', 'Muletas', 'Terapias', 'Comedor', 'Vaso de leche', 'Iglesia'];

const BIENES = [
  { v: 'propiedades', l: 'Propiedades / terreno / chacra' },
  { v: 'casa', l: 'Casa' },
  { v: 'maquinas', l: 'Máquinas industriales' },
  { v: 'mototaxi', l: 'Mototaxi' },
  { v: 'carro', l: 'Carro' },
  { v: 'moto', l: 'Moto' },
  { v: 'triciclo', l: 'Triciclo / carrito' },
  { v: 'ninguno', l: 'Ninguno' },
];

const EQUIPOS = [
  { v: 'sonido', l: 'Equipo de sonido' },
  { v: 'congeladora', l: 'Congeladora' },
  { v: 'televisor', l: 'Televisor' },
  { v: 'cocina-gas', l: 'Cocina de gas' },
  { v: 'dvd', l: 'DVD' },
  { v: 'refrigeradora', l: 'Refrigeradora' },
  { v: 'celular', l: 'Celular / teléfono' },
  { v: 'microondas', l: 'Horno microondas' },
  { v: 'computadora', l: 'Computadora' },
  { v: 'lavadora', l: 'Lavadora' },
  { v: 'otro', l: 'Otro' },
  { v: 'ninguno', l: 'No tiene' },
];

const IDENTIFICACION = [
  { v: 'bueno', l: 'Bueno' },
  { v: 'más-que-regular', l: 'Más que regular' },
  { v: 'regular', l: 'Regular' },
  { v: 'más-o-menos', l: 'Más o menos' },
  { v: 'deficiente', l: 'Deficiente' },
];

const TIPOS_SALUD = [
  { v: 'crónica', l: 'Enfermedad crónica' },
  { v: 'adicciones', l: 'Adicciones' },
  { v: 'discapacidad-mental', l: 'Discapacidad mental' },
  { v: 'discapacidad-física', l: 'Discapacidad física' },
];

function attr(valor) {
  return escapar(String(valor == null ? '' : valor));
}

function opciones(lista) {
  return (lista || []).map(o => (typeof o === 'string' ? { v: o, l: o } : o));
}

function campo(label, path, valor, opts = {}) {
  const id = 'ev_' + path.replace(/[^a-zA-Z0-9]+/g, '_');
  const full = opts.full ? ' eval-field--full' : '';
  const ph = opts.placeholder ? ` placeholder="${attr(opts.placeholder)}"` : '';
  const tipo = opts.tipo ? ` data-tipo="${attr(opts.tipo)}"` : '';
  return `<div class="eval-field${full}">
    <label for="${id}">${escapar(label)}</label>
    <input type="${opts.type || 'text'}" id="${id}" data-path="${attr(path)}" value="${attr(valor)}"${ph}${tipo}${opts.min != null ? ` min="${opts.min}"` : ''}${opts.max != null ? ` max="${opts.max}"` : ''}${opts.step ? ` step="${opts.step}"` : ''}>
  </div>`;
}

function numero(label, path, valor, opts = {}) {
  return campo(label, path, valor, { ...opts, type: 'number', min: opts.min ?? 0, step: opts.step || 'any' });
}

function area(label, path, valor, opts = {}) {
  const id = 'ev_' + path.replace(/[^a-zA-Z0-9]+/g, '_');
  return `<div class="eval-field${opts.full ? ' eval-field--full' : ''}">
    <label for="${id}">${escapar(label)}</label>
    <textarea id="${id}" data-path="${attr(path)}" rows="${opts.rows || 3}"${opts.placeholder ? ` placeholder="${attr(opts.placeholder)}"` : ''}>${escapar(valor || '')}</textarea>
  </div>`;
}

function select(label, path, valor, lista, opts = {}) {
  const id = 'ev_' + path.replace(/[^a-zA-Z0-9]+/g, '_');
  const items = opciones(lista).map(o => `<option value="${attr(o.v)}"${String(valor) === String(o.v) ? ' selected' : ''}>${escapar(o.l)}</option>`).join('');
  return `<div class="eval-field${opts.full ? ' eval-field--full' : ''}">
    <label for="${id}">${escapar(label)}</label>
    <select id="${id}" data-path="${attr(path)}">
      <option value="">Seleccionar</option>${items}
    </select>
  </div>`;
}

function check(label, path, valor) {
  const id = 'ev_' + path.replace(/[^a-zA-Z0-9]+/g, '_');
  return `<label class="eval-check" for="${id}">
    <input type="checkbox" id="${id}" data-path="${attr(path)}"${valor ? ' checked' : ''}>
    <span>${escapar(label)}</span>
  </label>`;
}

function checkGroup(path, valores, lista) {
  const activos = Array.isArray(valores) ? valores : [];
  return `<div class="eval-checks">${opciones(lista).map(o => `
    <label><input type="checkbox" data-path="${attr(path)}" data-multi="1" value="${attr(o.v)}"${activos.includes(o.v) ? ' checked' : ''}> ${escapar(o.l)}</label>
  `).join('')}</div>`;
}

function getPath(obj, path) {
  return path.split('.').reduce((acc, parte) => (acc == null ? undefined : acc[parte]), obj);
}

function setPath(obj, path, valor) {
  const partes = path.split('.');
  let actual = obj;
  partes.forEach((parte, i) => {
    if (i === partes.length - 1) {
      actual[parte] = valor;
      return;
    }
    if (actual[parte] == null) {
      actual[parte] = /^\d+$/.test(partes[i + 1]) ? [] : {};
    }
    actual = actual[parte];
  });
}

function datosIniciales() {
  return {
    cabecera: { proyecto: 'Infancia Saludable', fecha: '', direccion: '', referencia: '' },
    padres: { madre: {}, padre: {} },
    composicion: [{}],
    economia: {
      ingresos: {
        padre: { monto: '', frecuencia: 'mensual' },
        madre: { monto: '', frecuencia: 'mensual' },
        hermanos: { monto: '', frecuencia: 'mensual' },
        pareja: { monto: '', frecuencia: 'mensual' },
        otrosMiembros: { monto: '', frecuencia: 'mensual' },
        otros: { monto: '', frecuencia: 'mensual' },
      },
      egresos: {
        alimentacion: { monto: '', frecuencia: 'mensual' },
        alquiler: { monto: '', frecuencia: 'mensual' },
        luz: { monto: '', frecuencia: 'mensual' },
        gas: { monto: '', frecuencia: 'mensual' },
        agua: { monto: '', frecuencia: 'mensual' },
        telefono: { monto: '', frecuencia: 'mensual' },
        internet: { monto: '', frecuencia: 'mensual' },
        pension: { monto: '', frecuencia: 'mensual' },
        pasajes: { monto: '', frecuencia: 'mensual' },
        salud: { monto: '', frecuencia: 'mensual' },
        deudas: { monto: '', frecuencia: 'mensual' },
        otros: { monto: '', frecuencia: 'mensual' },
      },
      dependientes: '',
    },
    vivienda: {
      tipo: '', ambientes: '', personas: '', tenencia: '', piso: '', pared: '',
      techo: '', agua: '', desague: '', equipamiento: '', equipos: [], bienes: [], electricidad: true,
    },
    salud: { enfermedadCronica: false, sinAntecedentes: false, miembros: [], ayudas: [] },
    observaciones: {
      tipoFamilia: '', riesgos: [], problematicaFamiliar: [], problematicaEducativa: [],
      identificacion: '', notas: '',
    },
    otros: '',
  };
}

function fusionar(base, datos) {
  const d = datos || {};
  return {
    ...base,
    ...d,
    cabecera: { ...base.cabecera, ...(d.cabecera || {}) },
    padres: { ...base.padres, ...(d.padres || {}) },
    economia: {
      ...base.economia,
      ...(d.economia || {}),
      ingresos: { ...base.economia.ingresos, ...(d.economia?.ingresos || {}) },
      egresos: Object.fromEntries(Object.entries(base.economia.egresos).map(([clave, porDefecto]) => {
        const guardado = d.economia?.egresos?.[clave];
        if (guardado && typeof guardado === 'object') return [clave, { ...porDefecto, ...guardado }];
        return [clave, { ...porDefecto, monto: guardado ?? porDefecto.monto }];
      })),
    },
    vivienda: { ...base.vivienda, ...(d.vivienda || {}) },
    salud: { ...base.salud, ...(d.salud || {}) },
    observaciones: { ...base.observaciones, ...(d.observaciones || {}) },
  };
}

const SECCIONES = [
  {
    id: 'padres',
    titulo: 'Padres',
    desc: 'Datos de la madre y el padre o cuidadores principales.',
    html(d) {
      const bloque = (clave, titulo) => {
        const p = d.padres?.[clave] || {};
        return `<div class="eval-section-block">
          <h3>${titulo}</h3>
          <div class="eval-grid">
            ${campo('Nombres', `padres.${clave}.nombres`, p.nombres)}
            ${campo('Apellidos', `padres.${clave}.apellidos`, p.apellidos)}
            ${campo('DNI', `padres.${clave}.dni`, p.dni)}
            ${campo('Teléfono', `padres.${clave}.telefono`, p.telefono, { type: 'tel', tipo: 'telefono' })}
            ${campo('Fecha de nacimiento', `padres.${clave}.fechaNacimiento`, p.fechaNacimiento, { type: 'date' })}
            ${numero('Edad (años)', `padres.${clave}.edad`, p.edad, { max: 120 })}
            ${select('Estado civil', `padres.${clave}.estadoCivil`, p.estadoCivil, ESTADO_CIVIL)}
            ${select('Nivel de instrucción', `padres.${clave}.instruccion`, p.instruccion, INSTRUCCION)}
            ${select('Ocupación', `padres.${clave}.ocupacion`, p.ocupacion, OCUPACION)}
            ${select('Tiempo de servicio', `padres.${clave}.tiempoServicio`, p.tiempoServicio, TIEMPO)}
            ${campo('Centro laboral / estudios', `padres.${clave}.centroLaboral`, p.centroLaboral)}
            ${campo('Horario', `padres.${clave}.horario`, p.horario)}
            ${select('Seguro', `padres.${clave}.seguro`, p.seguro, SEGURO)}
          </div>
        </div>`;
      };
      const cab = d.cabecera || {};
      const cabecera = `<div class="eval-section-block">
        <h3>Datos del levantamiento</h3>
        <div class="eval-grid">
          ${campo('Proyecto', 'cabecera.proyecto', cab.proyecto)}
          ${campo('Fecha', 'cabecera.fecha', cab.fecha, { type: 'date' })}
          ${campo('Dirección', 'cabecera.direccion', cab.direccion)}
          ${campo('Referencia', 'cabecera.referencia', cab.referencia)}
        </div>
      </div>`;
      return cabecera + bloque('madre', 'Madre / adolescente madre') + bloque('padre', 'Padre');
    },
  },
  {
    id: 'composicion',
    titulo: 'Composición familiar',
    desc: 'Personas que comparten la vivienda o comen de la misma olla.',
    html(d) {
      const lista = Array.isArray(d.composicion) ? d.composicion : [];
      const bloques = lista.map((m, i) => `
        <div class="eval-member">
          <div class="eval-member-head">
            <strong>Miembro ${i + 1}</strong>
            <button type="button" class="eval-mini" data-action="remove-miembro" data-index="${i}">Quitar</button>
          </div>
          <div class="eval-grid">
            ${campo('Parentesco', `composicion.${i}.parentesco`, m.parentesco)}
            ${campo('Nombres y apellidos', `composicion.${i}.nombres`, m.nombres)}
            ${campo('Fecha de nacimiento', `composicion.${i}.fechaNacimiento`, m.fechaNacimiento, { type: 'date' })}
            ${numero('Edad (años)', `composicion.${i}.edad`, m.edad, { max: 120 })}
            ${campo('DNI', `composicion.${i}.dni`, m.dni)}
            ${select('Nivel de instrucción', `composicion.${i}.instruccion`, m.instruccion, INSTRUCCION)}
            ${select('Ocupación', `composicion.${i}.ocupacion`, m.ocupacion, OCUPACION)}
            ${campo('Centro laboral / estudios', `composicion.${i}.centro`, m.centro)}
            ${select('Tiempo de servicio', `composicion.${i}.tiempoServicio`, m.tiempoServicio, TIEMPO)}
            ${select('Estado civil', `composicion.${i}.estadoCivil`, m.estadoCivil, ESTADO_CIVIL)}
            ${select('Seguro', `composicion.${i}.seguro`, m.seguro, SEGURO)}
          </div>
        </div>`).join('');
      return `<div class="eval-section-block">
        <h3>Miembros del hogar</h3>
        <p class="eval-empty">Incluye al usuario solo si comparte la olla; no repitas a la madre ni al padre.</p>
        ${bloques || '<p class="eval-empty">Aún no agregaste miembros.</p>'}
        <button type="button" class="eval-add" data-action="add-miembro"${lista.length >= 5 ? ' disabled' : ''}>+ Agregar miembro</button>
      </div>`;
    },
  },
  {
    id: 'economia',
    titulo: 'Situación económica',
    desc: 'Ingresos, egresos y personas dependientes del hogar.',
    html(d) {
      const e = d.economia || {};
      const ingreso = (clave, label) => {
        const item = e.ingresos?.[clave] || {};
        return `<div class="eval-member">
          <strong>${label}</strong>
          <div class="eval-grid">
            ${numero('Monto (S/)', `economia.ingresos.${clave}.monto`, item.monto)}
            ${select('Frecuencia', `economia.ingresos.${clave}.frecuencia`, item.frecuencia || 'mensual', FRECUENCIAS)}
          </div>
        </div>`;
      };
      const egreso = (clave, label) => {
        const item = e.egresos?.[clave];
        const monto = item && typeof item === 'object' ? item.monto : (item ?? '');
        const frecuencia = item?.frecuencia || 'mensual';
        return `<div class="eval-egreso">
          <span>${escapar(label)}</span>
          <input type="number" min="0" step="any" data-path="economia.egresos.${clave}.monto"
            value="${attr(monto)}" aria-label="${escapar(label)}: monto">
          <select data-path="economia.egresos.${clave}.frecuencia" aria-label="${escapar(label)}: frecuencia">
            ${FRECUENCIAS.map(f => `<option value="${f.v}"${f.v === frecuencia ? ' selected' : ''}>${f.l}</option>`).join('')}
          </select>
        </div>`;
      };
      return `<div class="eval-section-block">
        <h3>Ingresos líquidos</h3>
        <div class="eval-grid">
          ${ingreso('padre', 'Padre')}
          ${ingreso('madre', 'Madre')}
          ${ingreso('hermanos', 'Hermanos')}
          ${ingreso('pareja', 'Pareja')}
          ${ingreso('otrosMiembros', 'Otros miembros')}
          ${ingreso('otros', 'Otros')}
        </div>
      </div>
      <div class="eval-section-block">
        <h3>Egresos del hogar</h3>
        <div class="eval-egresos">
          <div class="eval-egreso eval-egreso-head">
            <span>Egreso</span><span>Monto (S/)</span><span>Frecuencia</span>
          </div>
          ${egreso('alimentacion', 'Alimentación')}
          ${egreso('alquiler', 'Alquiler de vivienda')}
          ${egreso('luz', 'Luz')}
          ${egreso('gas', 'Gas')}
          ${egreso('agua', 'Agua')}
          ${egreso('telefono', 'Teléfono / celular')}
          ${egreso('internet', 'Cable / internet')}
          ${egreso('pension', 'Pensión de estudios')}
          ${egreso('pasajes', 'Pasajes')}
          ${egreso('salud', 'Consulta / medicina')}
          ${egreso('deudas', 'Deudas')}
          ${egreso('otros', 'Otros')}
        </div>
        ${numero('Personas dependientes (comen de la misma olla)', 'economia.dependientes', e.dependientes, { full: true, min: 1 })}
      </div>`;
    },
  },
  {
    id: 'vivienda',
    titulo: 'Vivienda',
    desc: 'Tipo, espacio, tenencia, materiales, servicios y equipamiento.',
    html(d) {
      const v = d.vivienda || {};
      return `<div class="eval-section-block">
        <h3>Características de la vivienda</h3>
        <div class="eval-grid">
          ${select('Tipo', 'vivienda.tipo', v.tipo, [
            { v: 'independiente', l: 'Independiente (casa, departamento)' },
            { v: 'compartida', l: 'Multifamiliar (servicios compartidos)' },
            { v: 'alojado', l: 'Multifamiliar (alojado)' },
          ])}
          ${select('Tenencia', 'vivienda.tenencia', v.tenencia, [
            { v: 'familiar', l: 'De algún familiar' },
            { v: 'alquilada', l: 'Alquilada' },
            { v: 'propia', l: 'Propia' },
            { v: 'guardiania', l: 'Guardianía' },
            { v: 'terreno', l: 'Terreno en trámite' },
          ])}
          ${numero('N° de ambientes', 'vivienda.ambientes', v.ambientes, { min: 1 })}
          ${numero('Personas en la vivienda', 'vivienda.personas', v.personas, { min: 1 })}
          ${select('Material del piso', 'vivienda.piso', v.piso, [
            { v: 'vinilicos', l: 'Vinílicos o similares' },
            { v: 'losetas', l: 'Losetas / terrazos' },
            { v: 'madera', l: 'Madera (parquet)' },
            { v: 'cemento', l: 'Cemento pulido' },
            { v: 'tierra', l: 'Tierra afirmada' },
            { v: 'falso-piso', l: 'Falso piso' },
          ])}
          ${select('Material de paredes', 'vivienda.pared', v.pared, [
            { v: 'ladrillo-sin-tarrajeo', l: 'Ladrillo sin tarrajear' },
            { v: 'ladrillo-acabado', l: 'Ladrillo concreto acabado' },
            { v: 'piedra', l: 'Piedra o sillar' },
            { v: 'adobe', l: 'Adobe' },
            { v: 'madera-prefabricada', l: 'Madera prefabricada' },
            { v: 'madera-provisional', l: 'Madera provisional' },
            { v: 'estera', l: 'Estera / plástico' },
          ])}
          ${select('Material de techos', 'vivienda.techo', v.techo, [
            { v: 'concreto', l: 'Concreto armado' },
            { v: 'estera', l: 'Estera / plástico' },
            { v: 'calamina', l: 'Calamina' },
            { v: 'cana', l: 'Caña con torta de barro' },
          ])}
          ${select('Abastecimiento de agua', 'vivienda.agua', v.agua, [
            { v: 'red-dentro', l: 'Red pública dentro de la vivienda' },
            { v: 'red-fuera', l: 'Red pública fuera de la vivienda' },
            { v: 'pilon', l: 'Pilón de uso público' },
            { v: 'cisterna', l: 'Camión cisterna' },
          ])}
          ${select('Servicio higiénico', 'vivienda.desague', v.desague, [
            { v: 'red-dentro', l: 'Red pública dentro de la vivienda' },
            { v: 'red-fuera', l: 'Red pública fuera de la vivienda' },
            { v: 'pozo', l: 'Pozo ciego / letrina' },
            { v: 'no-tiene', l: 'No tiene' },
          ])}
          ${select('Equipamiento', 'vivienda.equipamiento', v.equipamiento, [
            { v: '1-3', l: '1 a 3 cosas' },
            { v: '4-6', l: '4 a 6 cosas' },
            { v: '7-9', l: '7 a 9 cosas' },
            { v: '10+', l: 'Más de 10 cosas' },
          ])}
        </div>
        <div class="eval-field eval-field--full">
          <span class="eval-label">Equipos del hogar</span>
          ${checkGroup('vivienda.equipos', v.equipos, EQUIPOS)}
          <p class="eval-empty">Marca los equipos; la banda de equipamiento se sugiere automáticamente.</p>
        </div>
        <div class="eval-field eval-field--full">
          <span class="eval-label">Bienes y propiedades</span>
          ${checkGroup('vivienda.bienes', v.bienes, BIENES)}
        </div>
        ${check('Tiene electricidad', 'vivienda.electricidad', v.electricidad !== false)}
      </div>`;
    },
  },
  {
    id: 'salud',
    titulo: 'Salud',
    desc: 'Enfermedad crónica, discapacidad y ayudas que recibe la familia.',
    html(d) {
      const s = d.salud || {};
      const miembros = Array.isArray(s.miembros) ? s.miembros : [];
      const bloques = miembros.map((m, i) => `
        <div class="eval-member">
          <div class="eval-member-head">
            <strong>Miembro ${i + 1}</strong>
            <button type="button" class="eval-mini" data-action="remove-salud" data-index="${i}">Quitar</button>
          </div>
          <div class="eval-grid">
            ${campo('Quién (parentesco)', `salud.miembros.${i}.parentesco`, m.parentesco)}
            ${select('Tipo', `salud.miembros.${i}.tipo`, m.tipo, TIPOS_SALUD)}
            ${campo('Hospital / institución', `salud.miembros.${i}.hospital`, m.hospital)}
            ${numero('Año de diagnóstico', `salud.miembros.${i}.anio`, m.anio, { min: 1900, max: 2100 })}
          </div>
        </div>`).join('');
      return `<div class="eval-section-block">
        <h3>Salud del hogar</h3>
        ${check('Hay miembros con enfermedad crónica o discapacidad', 'salud.enfermedadCronica', s.enfermedadCronica)}
        ${check('Confirmo que no hay enfermedades crónicas ni discapacidad en el hogar', 'salud.sinAntecedentes', s.sinAntecedentes)}
        ${bloques || '<p class="eval-empty">Sin miembros registrados.</p>'}
        <button type="button" class="eval-add" data-action="add-salud"${miembros.length >= 3 ? ' disabled' : ''}>+ Agregar miembro</button>
      </div>
      <div class="eval-section-block">
        <h3>Ayudas que recibe</h3>
        ${checkGroup('salud.ayudas', s.ayudas, AYUDAS)}
      </div>`;
    },
  },
  {
    id: 'observaciones',
    titulo: 'Observaciones',
    desc: 'Tipo de familia, riesgos y problemáticas identificadas.',
    html(d) {
      const o = d.observaciones || {};
      return `<div class="eval-section-block">
        <h3>Tipo de familia</h3>
        ${select('Tipo de familia', 'observaciones.tipoFamilia', o.tipoFamilia, TIPO_FAMILIA)}
      </div>
      <div class="eval-section-block">
        <h3>Riesgos de la familia</h3>
        ${checkGroup('observaciones.riesgos', o.riesgos, RIESGOS)}
      </div>
      <div class="eval-section-block">
        <h3>Problemática familiar</h3>
        ${checkGroup('observaciones.problematicaFamiliar', o.problematicaFamiliar, PROBLEMAS_FAMILIARES)}
      </div>
      <div class="eval-section-block">
        <h3>Problemática educativa</h3>
        ${checkGroup('observaciones.problematicaEducativa', o.problematicaEducativa, PROBLEMAS_EDUCATIVOS)}
      </div>
      <div class="eval-section-block">
        ${area('Observaciones del evaluador', 'observaciones.notas', o.notas, { full: true, rows: 3 })}
      </div>`;
    },
  },
  {
    id: 'otros',
    titulo: 'Cierre',
    desc: 'Identificación con el proyecto y observaciones finales.',
    html(d) {
      const o = d.observaciones || {};
      return `<div class="eval-section-block">
        <h3>Identificación con el proyecto educativo</h3>
        <p class="eval-empty">Valoración del evaluador según la rúbrica: bueno 100, más que regular 75, regular 50, más o menos 25, deficiente 0.</p>
        ${select('Nivel de identificación', 'observaciones.identificacion', o.identificacion, IDENTIFICACION)}
      </div>
      <div class="eval-section-block">
        ${area('Otros datos relevantes', 'otros', d.otros, { full: true, rows: 3 })}
      </div>`;
    },
  },
];

export const EvaluacionView = {
  persona: null,
  caso: null,
  evaluaciones: [],
  evalId: '',
  estado: 'borrador',
  datos: datosIniciales(),
  calculo: null,
  paso: 0,
  soloLectura: false,
  _bound: false,
  _boundBody: null,
  _datosBound: false,
  _cargado: false,
  _dirty: false,
  _guardando: false,

  init() {
    const body = document.getElementById('evalStepBody');
    if (!body || this._boundBody === body) return;
    this._boundBody = body;
    this._bound = true;
    document.getElementById('evalPrev')?.addEventListener('click', () => this.irPaso(this.paso - 1));
    document.getElementById('evalNext')?.addEventListener('click', () => this.irPaso(this.paso + 1));
    document.getElementById('evalSave')?.addEventListener('click', () => this.guardar());
    document.getElementById('evalSend')?.addEventListener('click', () => this.enviar());
    document.getElementById('evalImprimir')?.addEventListener('click', () => this.imprimir());
    document.getElementById('evalSteps')?.addEventListener('click', (e) => {
      const boton = e.target.closest('[data-step]');
      if (boton) this.irPaso(Number(boton.dataset.step));
    });
    document.getElementById('evalHistory')?.addEventListener('click', (e) => {
      const boton = e.target.closest('[data-eval-id]');
      if (boton) this.abrirEvaluacion(boton.dataset.evalId);
    });
    document.getElementById('evalBanner')?.addEventListener('click', (e) => {
      const accion = e.target.closest('[data-eval-action]')?.dataset.evalAction;
      if (accion === 'aprobada' || accion === 'rechazada') this.resolver(accion);
      if (accion === 'nueva-version') this.nuevaVersion();
      if (accion === 'canalizar') this.canalizarCaso();
    });
    body.addEventListener('input', (e) => this.cambiar(e.target));
    body.addEventListener('change', (e) => this.cambiar(e.target));
    body.addEventListener('click', (e) => this.accionFila(e));
    if (!this._datosBound) {
      this._datosBound = true;
      document.addEventListener('pdi:datos-actualizados', () => {
        if (!this._cargado && this._casoIdContexto) {
          this._cargarParams(this._contextoParams());
        }
      });
    }
  },

  /** Limpia el estado del caso anterior; los listeners de init() se conservan. */
  reset() {
    this.persona = null;
    this.caso = null;
    this.casoId = '';
    this.evaluaciones = [];
    this.evalId = '';
    this.estado = 'borrador';
    this.datos = datosIniciales();
    this.calculo = null;
    this.paso = 0;
    this.soloLectura = false;
    this._cargado = false;
    this._dirty = false;
    this._casoContexto = null;
    this._casoIdContexto = '';
    this._personaIdContexto = '';
    this._evalIdContexto = '';
  },

  _contextoParams() {
    return {
      persona: this._personaIdContexto || '',
      caso: this._casoIdContexto || '',
      eval: this._evalIdContexto || '',
    };
  },

  /**
   * Monta la evaluación para un caso concreto. Es el punto de entrada desde
   * Social: conserva los listeners y recarga datos/historial al cambiar de caso.
   */
  async montar(contexto = {}) {
    this.init();
    this.reset();
    this._token = (this._token || 0) + 1;
    this._casoContexto = contexto.caso || null;
    this._casoIdContexto = String(contexto.casoId || contexto.caso?._casoId || '');
    this._personaIdContexto = String(
      contexto.personaId || contexto.caso?._personaId || contexto.caso?.codigo || '',
    );
    this._evalIdContexto = String(contexto.eval || '');

    if (!this._casoIdContexto) {
      this.mostrarSeleccion();
      return;
    }
    return this._cargarParams(this._contextoParams());
  },

  /** Estado del panel cuando todavía no hay un caso elegido. */
  mostrarSeleccion(mensaje = 'Elige un caso activo en el selector de arriba para iniciar la evaluación socioeconómica del Área Social Pastoral.') {
    const root = document.getElementById('view-evaluacion');
    const sin = document.getElementById('evalSinEvaluacion');
    if (root) root.setAttribute('data-sin-evaluacion', 'true');
    if (sin) sin.style.display = 'flex';

    const titulo = document.getElementById('evalSinTitulo');
    const detalle = document.getElementById('evalSinDetalle');
    const badge = document.getElementById('evalSinBadgeWrap');
    const usuario = document.getElementById('evalUsuario');
    const meta = document.getElementById('evalMeta');
    const volver = document.getElementById('evalVolver');
    if (titulo) titulo.textContent = 'Selecciona un caso social';
    if (detalle) detalle.textContent = mensaje;
    if (badge) badge.style.display = 'none';
    if (usuario) usuario.textContent = 'Evaluación socioeconómica';
    if (meta) meta.textContent = 'Selecciona un caso social para comenzar.';
    if (volver) {
      volver.textContent = '← Volver al tablero';
      volver.removeAttribute('href');
    }

    const score = document.getElementById('evalScoreValor');
    const clase = document.getElementById('evalScoreClase');
    const nota = document.getElementById('evalScoreNota');
    const exo = document.getElementById('evalScoreExoneracion');
    if (score) score.textContent = 'No disponible';
    if (clase) clase.textContent = 'Sin evaluar';
    if (nota) nota.textContent = 'Selecciona un caso para comenzar.';
    if (exo) exo.textContent = '';
    const pasos = document.getElementById('evalSteps');
    const cuerpo = document.getElementById('evalStepBody');
    const dimensiones = document.getElementById('evalDimensions');
    const historial = document.getElementById('evalHistory');
    if (pasos) pasos.replaceChildren();
    if (cuerpo) cuerpo.replaceChildren();
    if (dimensiones) dimensiones.replaceChildren();
    if (historial) historial.replaceChildren();
  },

  /** Carga desde la URL; se conserva para enlaces antiguos y pruebas. */
  async cargar() {
    if (this._cargado) return;
    const params = new URLSearchParams(location.search);
    return this._cargarParams({
      persona: params.get('persona') || params.get('codigo') || params.get('id') || '',
      caso: params.get('caso') || '',
      eval: params.get('eval') || '',
    });
  },

  async _cargarParams({ persona = '', caso = '', eval: evalId = '' } = {}) {
    const personaParam = persona;
    const casoParam = caso;
    const evalParam = evalId;
    const token = this._tokenResolucion = this._token || 0;
    this._personaIdContexto = personaParam;
    this._casoIdContexto = casoParam;
    this._evalIdContexto = evalParam;

    // Sin caso no se evalúa: el selector de Social es el punto de entrada.
    if (!personaParam && !casoParam) {
      this._resolver('', '', '', [], token);
      return;
    }

    const esperar = (intentos = 0) => {
      if (token !== this._tokenResolucion) return;
      const lista = window.PDI?.BeneficiarioModel?.getAll?.() || [];
      if (!lista.length && intentos < 40) {
        setTimeout(() => esperar(intentos + 1), 150);
        return;
      }
      return this._resolver(personaParam, casoParam, evalParam, lista, token);
    };
    return esperar();
  },

  async _resolver(personaParam, casoParam, evalParam, beneficiarios, token = this._tokenResolucion) {
    const norm = (v) => String(v || '').replace(/[⟨⟩]/g, '');
    const casoContexto = this._casoContexto || null;
    const refPersona = personaParam
      || casoContexto?._personaId
      || casoContexto?.codigo
      || '';
    let persona = beneficiarios.find(b =>
      norm(b._personaId) === norm(refPersona)
      || String(b.codigo) === String(refPersona)
      || String(b.id) === String(refPersona));

    // Un caso puede seguir activo aunque la persona ya esté inactiva y, por
    // tanto, fuera de BeneficiarioModel. En ese caso se usa el caso como
    // fuente mínima para no bloquear la evaluación.
    const casos = window.PDI?.CasoSocialModel?.getAll?.() || [];
    const casoModelo = casos.find(c =>
      norm(c._casoId) === norm(casoParam)
      || String(c.codigo) === String(casoParam)
      || (casoContexto && norm(c._casoId) === norm(casoContexto._casoId)));
    const caso = casoModelo || casoContexto || null;
    if (!persona && caso?._personaId) {
      persona = {
        _personaId: caso._personaId,
        codigo: caso.codigo || '',
        nombres: caso.usuario || '',
        apellidos: '',
        sede: caso.sede || '',
      };
    }
    this.caso = caso;
    this.casoId = String(caso?._casoId || casoParam || '');

    const root = document.getElementById('view-evaluacion');
    const sinEval = document.getElementById('evalSinEvaluacion');

    if (!persona) {
      if (root) root.setAttribute('data-sin-evaluacion', 'true');
      if (sinEval) sinEval.style.display = 'flex';
      const elTit = document.getElementById('evalSinTitulo');
      const elBadgeWrap = document.getElementById('evalSinBadgeWrap');
      const elBadge = document.getElementById('evalSinBadge');
      const elDet = document.getElementById('evalSinDetalle');
      const ref = personaParam || casoParam;

      if (ref) {
        if (elTit) elTit.textContent = `No se encontró el usuario (${ref})`;
        if (elBadge && elBadgeWrap) {
          elBadge.textContent = ref;
          elBadgeWrap.style.display = 'inline-flex';
        }
        if (elDet) elDet.textContent = 'No se encontró un registro clínico activo ni histórico para este identificador. Compruebe el código o vuelva a Casos Sociales.';
      } else {
        if (elTit) elTit.textContent = 'No se indicó qué usuario evaluar';
        if (elBadgeWrap) elBadgeWrap.style.display = 'none';
        if (elDet) elDet.textContent = 'Esta herramienta requiere un caso social activo del tablero ASP. Elige uno en el selector para comenzar.';
      }
      return;
    }

    if (root) root.removeAttribute('data-sin-evaluacion');
    if (sinEval) sinEval.style.display = 'none';
    this.persona = persona;

    try {
      this.evaluaciones = await fetchEvaluaciones(persona._personaId);
    } catch {
      this.evaluaciones = [];
    }
    // Si se montó otro caso mientras llegaba la respuesta, este resultado ya
    // no corresponde al panel visible.
    if (token !== this._tokenResolucion) return;

    let elegida = evalParam
      ? this.evaluaciones.find(e => String(e._evalId) === String(evalParam))
      : null;
    if (!elegida) {
      // La evaluación pertenece al caso: no se carga el borrador de otro caso
      // de la misma persona. Las evaluaciones sin caso siguen como respaldo.
      const delCaso = this._evaluacionesDelCaso();
      elegida = delCaso.find(e => e.estado === 'borrador' || e.estado === 'rechazada')
        || delCaso.find(e => e.estado === 'enviada')
        || delCaso[0]
        || null;
    }

    if (elegida) {
      this.evalId = elegida._evalId;
      this.estado = elegida.estado;
      this.datos = fusionar(datosIniciales(), elegida.datos || {});
    } else {
      this.evalId = '';
      this.estado = 'borrador';
      this.datos = datosIniciales();
    }

    this._completarCabecera(persona);
    this._cargado = true;
    this.render();
  },

  /** Completa proyecto, fecha, dirección y referencia si faltan. */
  _completarCabecera(persona) {
    const cab = this.datos.cabecera || {};
    if (!cab.proyecto) cab.proyecto = 'Infancia Saludable';
    if (!cab.fecha) cab.fecha = hoyLocal();
    if (!cab.direccion && persona?.direccion) cab.direccion = persona.direccion;
    if (!cab.referencia && persona?.referencia) cab.referencia = persona.referencia;
    this.datos.cabecera = cab;
  },

  render() {
    const nombre = this.persona ? `${this.persona.nombres || ''} ${this.persona.apellidos || ''}`.trim() : 'Evaluación socioeconómica';
    document.getElementById('evalUsuario').textContent = nombre || 'Evaluación socioeconómica';
    const meta = [
      this.persona?.codigo,
      this.persona?.sede,
      this.caso?.folio ? `Caso ${this.caso.folio}` : '',
      this.estado ? `Estado: ${ETIQUETA_ESTADO[this.estado] || this.estado}` : '',
    ].filter(Boolean).join(' · ');
    document.getElementById('evalMeta').textContent = meta || 'Selecciona un caso para comenzar.';
    const volver = document.getElementById('evalVolver');
    if (volver) {
      volver.textContent = '← Volver al caso';
      volver.dataset.caso = this.casoId || '';
    }
    this.soloLectura = this.estado === 'aprobada' || this.estado === 'enviada';
    this.renderPasos();
    this.renderPaso();
    this.renderScore();
    this.renderHistorial();
    this.renderBanner();
    this.actualizarBotones();
  },

  renderPasos() {
    const contenedor = document.getElementById('evalSteps');
    if (!contenedor) return;
    const estados = estadoSecciones(this.datos);
    contenedor.innerHTML = SECCIONES.map((s, i) => {
      const completa = Boolean(estados[s.id]);
      const opcional = s.id === 'cierre';
      return `<button type="button" class="eval-step${i === this.paso ? ' is-active' : ''}${completa ? ' is-done' : ''}" data-step="${i}"
        aria-label="${i + 1}. ${attr(s.titulo)}: ${completa ? 'completa' : opcional ? 'opcional' : 'pendiente'}"
        aria-current="${i === this.paso ? 'step' : 'false'}">
        <span class="eval-step-num" aria-hidden="true">${i + 1}</span>
        <span>${escapar(s.titulo)}</span>
      </button>`;
    }).join('');
  },

  renderPaso() {
    const seccion = SECCIONES[this.paso];
    const cuerpo = document.getElementById('evalStepBody');
    if (!seccion || !cuerpo) return;
    document.getElementById('evalStepNum').textContent = `${this.paso + 1} / ${SECCIONES.length}`;
    document.getElementById('evalStepTitle').textContent = seccion.titulo;
    document.getElementById('evalStepDesc').textContent = seccion.desc;
    cuerpo.innerHTML = seccion.html(this.datos);
    if (this.soloLectura) {
      cuerpo.querySelectorAll('input, select, textarea, button').forEach(el => {
        el.disabled = true;
      });
    }
    const prev = document.getElementById('evalPrev');
    const next = document.getElementById('evalNext');
    if (prev) prev.disabled = this.paso === 0;
    if (next) {
      next.disabled = this.paso === SECCIONES.length - 1;
      next.textContent = this.paso === SECCIONES.length - 1 ? 'Fin' : 'Siguiente';
    }
  },

  irPaso(paso) {
    if (paso < 0 || paso >= SECCIONES.length) return;
    this.paso = paso;
    this.renderPasos();
    this.renderPaso();
    this._enfocarPaso();
  },

  /** Lleva el foco al título para que el lector anuncie la sección nueva. */
  _enfocarPaso() {
    const titulo = document.getElementById('evalStepTitle');
    if (titulo) titulo.focus({ preventScroll: true });
  },

  cambiar(el) {
    if (!el || !el.dataset?.path || this.soloLectura) return;
    const path = el.dataset.path;
    if (el.type === 'checkbox') {
      if (el.dataset.multi === '1') {
        const valores = [...document.querySelectorAll('#evalStepBody input[data-multi="1"]')]
          .filter(x => x.dataset.path === path && x.checked)
          .map(x => x.value);
        setPath(this.datos, path, valores);
      } else {
        setPath(this.datos, path, el.checked);
      }
    } else if (el.type === 'number') {
      setPath(this.datos, path, el.value === '' ? '' : Number(el.value));
    } else {
      setPath(this.datos, path, el.value);
    }
    if (path === 'vivienda.equipos') this._sugerirEquipamiento();
    if (path.endsWith('.telefono') || el.type === 'number') {
      el.classList.remove('is-invalid');
      el.removeAttribute('aria-invalid');
    }
    this._dirty = true;
    this.recalcular();
  },

  /** Ajusta la banda de equipamiento al conteo de equipos marcados. */
  _sugerirEquipamiento() {
    const equipos = Array.isArray(this.datos.vivienda?.equipos) ? this.datos.vivienda.equipos : [];
    const sinNinguno = equipos.filter((equipo) => equipo !== 'ninguno');
    const cantidad = sinNinguno.length || (equipos.includes('ninguno') ? 1 : 0);
    const banda = cantidad === 0 ? '' : cantidad <= 3 ? '1-3' : cantidad <= 6 ? '4-6' : cantidad <= 9 ? '7-9' : '10+';
    this.datos.vivienda.equipamiento = banda;
    const select = document.querySelector('#evalStepBody [data-path="vivienda.equipamiento"]');
    if (select) select.value = banda;
  },

  recalcular() {
    this.calculo = calcularEvaluacion(this.datos);
    this.renderPasos();
    this.renderScore();
  },

  renderScore() {
    const r = this.calculo || calcularEvaluacion(this.datos);
    const sinDatos = Boolean(r.sinDatos);
    const hayEvaluacion = Boolean(this.evalId);
    const valor = document.getElementById('evalScoreValor');
    const clase = document.getElementById('evalScoreClase');
    const nota = document.getElementById('evalScoreNota');
    const exo = document.getElementById('evalScoreExoneracion');
    if (valor) {
      valor.textContent = sinDatos ? '—' : `${r.puntaje}`;
      valor.title = sinDatos && r.faltan?.length ? `Falta: ${r.faltan.join(', ')}` : '';
    }
    if (clase) {
      clase.textContent = sinDatos
        ? (hayEvaluacion ? 'Borrador incompleto' : 'Sin evaluar')
        : r.clasificacion;
    }
    if (nota) {
      nota.textContent = sinDatos
        ? (r.faltan?.length
            ? `Faltan: ${r.faltan.join(', ')}.`
            : 'Completa las secciones para calcular el puntaje.')
        : (!hayEvaluacion
            ? 'Listo para guardar: aún no hay una versión guardada.'
            : '');
    }
    if (exo) exo.textContent = sinDatos ? '' : `Exoneración sugerida: ${r.exoneracionSugerida}`;
    const contenedor = document.getElementById('evalDimensions');
    if (contenedor) {
      contenedor.innerHTML = r.dimensiones.map(d => `
        <div class="eval-dim">
          <div class="eval-dim-row"><span>${escapar(d.etiqueta)}</span><strong>${d.puntaje}</strong></div>
          <div class="eval-dim-bar"><span style="width:${Math.max(0, Math.min(100, d.puntaje))}%"></span></div>
        </div>
      `).join('');
    }
  },

  /** Evaluaciones visibles para el caso montado; sin caso, todas. */
  _evaluacionesDelCaso() {
    const norm = (v) => String(v || '').replace(/[⟨⟩]/g, '');
    const caso = norm(this.casoId);
    if (!caso) return this.evaluaciones.slice();
    return this.evaluaciones.filter(e => !e.casoId || norm(e.casoId) === caso);
  },

  renderHistorial() {
    const contenedor = document.getElementById('evalHistory');
    if (!contenedor) return;
    const evaluaciones = this._evaluacionesDelCaso();
    if (!evaluaciones.length) {
      contenedor.innerHTML = '<p class="eval-empty">Aún no hay evaluaciones guardadas para este caso.</p>';
      return;
    }
    contenedor.innerHTML = evaluaciones.map(e => `
      <div class="eval-history-row">
        <strong>v${e.version}</strong>
        <span>${escapar(e.fecha || '')} · ${escapar(e.clasificacion || 'Sin clasificar')}</span>
        <span>${e.puntajeTotal != null ? `${e.puntajeTotal}/100` : 'No disponible'} · ${escapar(e.estado)}</span>
        <button type="button" data-eval-id="${attr(e._evalId)}"
          aria-label="${attr(`Abrir la versión ${e.version} de la evaluación, ${e.estado || 'sin estado'}`)}">Abrir</button>
      </div>
    `).join('');
  },

  renderBanner() {
    const banner = document.getElementById('evalBanner');
    if (!banner) return;
    const rol = localStorage.getItem('pdi_active_role') || 'social';
    const puedeResolver = rol === 'coord';
    if (this.estado === 'aprobada') {
      banner.hidden = false;
      banner.className = 'eval-banner is-ok';
      const enEvaluacion = this.caso?.etapa === 'evaluacion';
      banner.innerHTML = `<div><strong>Evaluación aprobada.</strong> ${enEvaluacion
        ? 'El caso sigue en En Evaluación hasta que solicites la canalización.'
        : 'El caso ya no está en En Evaluación.'}</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          ${enEvaluacion ? '<button type="button" class="btn-action primary" data-eval-action="canalizar">Solicitar canalización</button>' : ''}
          <button type="button" class="btn-action btn-secondary" data-eval-action="nueva-version">Nueva versión</button>
        </div>`;
      return;
    }
    if (this.estado === 'enviada') {
      banner.hidden = false;
      banner.className = 'eval-banner is-warning';
      banner.innerHTML = `<div><strong>Pendiente de revisión de Coordinación.</strong> ${puedeResolver ? 'Revisa el puntaje y decide.' : 'No se puede editar mientras está en revisión.'}</div>
        ${puedeResolver ? `<div style="display:flex; flex-direction:column; gap:6px; min-width:220px;">
          <textarea id="evalComentario" rows="2" placeholder="Comentario de la decisión (opcional)" style="width:100%; padding:7px; border:1px solid var(--border-subtle); border-radius:var(--radius-sm); background:var(--surface-1); color:var(--text-main); font-family:var(--ui-font);"></textarea>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn-action primary" data-eval-action="aprobada">Aprobar</button>
            <button type="button" class="btn-action btn-secondary" data-eval-action="rechazada">Rechazar</button>
          </div>
        </div>` : ''}`;
      return;
    }
    if (this.estado === 'rechazada') {
      banner.hidden = false;
      banner.className = 'eval-banner is-danger';
      banner.innerHTML = `<div><strong>Evaluación rechazada.</strong> ${escapar(this.evaluaciones.find(e => e._evalId === this.evalId)?.comentario || 'Corrige lo observado y vuelve a enviarla.')}</div>`;
      return;
    }
    banner.hidden = true;
    banner.innerHTML = '';
  },

  actualizarBotones() {
    const save = document.getElementById('evalSave');
    const send = document.getElementById('evalSend');
    const editable = !this.soloLectura;
    if (save) save.hidden = !editable;
    if (send) send.hidden = !editable;
    if (send) send.disabled = this._guardando;
    if (save) save.disabled = this._guardando;
  },

  _feedback(texto, tipo = '') {
    const el = document.getElementById('evalFeedback');
    if (!el) return;
    el.textContent = texto || '';
    el.className = 'eval-feedback' + (tipo ? ' is-' + tipo : '');
  },

  _banner(texto, tipo = 'warning') {
    const el = document.getElementById('evalBanner');
    if (!el) return;
    el.hidden = false;
    el.className = `eval-banner is-${tipo}`;
    el.innerHTML = `<div>${escapar(texto)}</div>`;
  },

  _bloquear(activo) {
    this._guardando = activo;
    this.actualizarBotones();
  },

  _validarTelefonos() {
    const invalidos = [];
    const telefono = (valor) => String(valor || '').trim();
    const revisar = (path, valor) => {
      const texto = telefono(valor);
      if (texto && !validarTipo('telefono', texto)) invalidos.push(path);
    };
    revisar('padres.madre.telefono', this.datos?.padres?.madre?.telefono);
    revisar('padres.padre.telefono', this.datos?.padres?.padre?.telefono);
    if (!invalidos.length) return true;

    const path = invalidos[0];
    this.paso = path.startsWith('padres.') ? 0 : 1;
    this.render();
    const input = document.querySelector(`#evalStepBody [data-path="${CSS.escape(path)}"]`);
    if (input) {
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
      input.focus({ preventScroll: false });
    }
    this._feedback('El teléfono debe tener 9 dígitos y empezar con 9.', 'error');
    return false;
  },

  /**
   * Montos y cantidades no pueden ser negativos. Recorre las secciones fuera
   * de pantalla para encontrar el primer campo inválido, abre su paso y lo
   * marca igual que el teléfono.
   */
  _validarNumeros() {
    const plantilla = document.createElement('div');
    let invalido = null;
    SECCIONES.some((seccion, indice) => {
      plantilla.innerHTML = seccion.html(this.datos);
      const campos = [...plantilla.querySelectorAll('input[type="number"][data-path]')];
      const encontrado = campos.find((el) => {
        const valor = getPath(this.datos, el.dataset.path);
        if (valor === '' || valor == null) return false;
        const numero = Number(valor);
        return !Number.isFinite(numero) || numero < 0;
      });
      if (encontrado) {
        invalido = { path: encontrado.dataset.path, paso: indice };
        return true;
      }
      return false;
    });
    if (!invalido) return true;

    this.paso = invalido.paso;
    this.render();
    const input = document.querySelector(`#evalStepBody [data-path="${CSS.escape(invalido.path)}"]`);
    if (input) {
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
      input.focus({ preventScroll: false });
    }
    this._feedback('Montos y cantidades deben ser cero o mayores.', 'error');
    return false;
  },

  async guardar() {
    if (!this.persona || this.soloLectura) return false;

    if (!this._validarTelefonos()) {
      return false;
    }
    if (!this._validarNumeros()) {
      return false;
    }

    this._bloquear(true);
    try {
      const calculo = calcularEvaluacion(this.datos);
      const comun = {
        personaId: this.persona._personaId,
        casoId: this.caso?._casoId || this.casoId || '',
        datos: this.datos,
        calculo,
        evaluador: localStorage.getItem('pdi_usuario_nombre') || 'Equipo PDI',
        nombres: this.persona.nombres,
        apellidos: this.persona.apellidos,
        codigo: this.persona.codigo,
      };
      const res = this.evalId
        ? await actualizarEvaluacionSocioeconomica(this.evalId, comun)
        : await crearEvaluacionSocioeconomica(comun);
      if (!res?.ok) {
        this._feedback(res?.error || 'No se pudo guardar la evaluación.', 'error');
        return false;
      }
      this.evalId = res.evaluacion?._evalId || this.evalId;
      this.estado = res.evaluacion?.estado || 'borrador';
      this.calculo = calculo;
      this._dirty = false;
      this._feedback('Borrador guardado.', 'ok');
      const url = new URL(location.href);
      if (this.evalId) url.searchParams.set('eval', this.evalId);
      history.replaceState(null, '', url);
      await this._recargarHistorial();
      this.render();
      document.dispatchEvent(new CustomEvent('pdi:datos-actualizados'));
      ToastView.show('Evaluación guardada', 'El borrador quedó en la nube.', 'success');
      return true;
    } finally {
      this._bloquear(false);
    }
  },

  async enviar() {
    if (!this.persona || this.soloLectura) return;
    const completitud = evaluarCompletitud(this.datos);
    if (!completitud.completa) {
      // Lleva al primer paso requerido que falta; el sidebar ya muestra
      // cuáles están completos y cuáles no.
      const estados = estadoSecciones(this.datos);
      const requeridos = ['padres', 'composicion', 'economia', 'vivienda', 'salud', 'observaciones'];
      const indice = SECCIONES.findIndex((s) => requeridos.includes(s.id) && !estados[s.id]);
      if (indice >= 0) {
        this.paso = indice;
        this.render();
        this._enfocarPaso();
      }
      this._feedback(`Faltan datos para enviar: ${completitud.faltan.join(', ')}.`, 'error');
      return;
    }
    const guardado = await this.guardar();
    if (!guardado || !this.evalId) return;
    const res = await enviarEvaluacion(this.evalId);
    if (!res?.ok) {
      this._feedback(res?.error || 'No se pudo enviar la evaluación.', 'error');
      return;
    }
    this.estado = 'enviada';
    this._feedback('Evaluación enviada a Coordinación.', 'ok');
    await this._recargarHistorial();
    this.render();
    document.dispatchEvent(new CustomEvent('pdi:datos-actualizados'));
    ToastView.show('Evaluación enviada', 'Coordinación puede revisarla.', 'success');
  },

  async resolver(decision) {
    if (!this.evalId) return;
    const rol = localStorage.getItem('pdi_active_role') || 'social';
    if (rol !== 'coord') {
      ToastView.show('Solo Coordinación', 'Solo Coordinación puede aprobar o rechazar la evaluación.', 'warning');
      return;
    }
    const comentario = document.getElementById('evalComentario')?.value || '';
    const res = await resolverEvaluacion(
      this.evalId, decision, comentario,
      localStorage.getItem('pdi_usuario_nombre') || 'Coordinación',
    );
    if (!res?.ok) {
      this._feedback(res?.error || 'No se pudo resolver la evaluación.', 'error');
      return;
    }
    this.estado = res.evaluacion?.estado || decision;
    this.soloLectura = true;
    await this._recargarHistorial();
    this.render();
    document.dispatchEvent(new CustomEvent('pdi:datos-actualizados'));
    ToastView.show(decision === 'aprobada' ? 'Evaluación aprobada' : 'Evaluación rechazada',
      decision === 'aprobada' ? 'El caso ya tiene un puntaje oficial.' : 'Trabajo Social puede corregirla.', 'success');
  },

  /** Solicita la canalización; Coordinación la aprueba y recién ahí avanza. */
  canalizarCaso() {
    const casoId = this.caso?._casoId || this.casoId;
    const controller = window.PDI?.SocialController;
    if (!casoId || !controller?.moverCaso) return;
    controller.moverCaso(casoId, 'canalizado');
    window.PDI?.SocialKanbanView?.volverDeEvaluacion?.();
  },

  /** Imprime la evaluación actual en A4. */
  imprimir() {
    if (!this.persona) {
      ToastView.show('Sin usuario', 'Abre un caso para imprimir la evaluación.', 'warning');
      return;
    }
    const html = this._htmlEvaluacion();
    const ventana = window.open('', '_blank', 'width=900,height=760');
    if (!ventana) {
      ToastView.show('Ventana bloqueada', 'Permite las ventanas emergentes para imprimir la evaluación.', 'warning');
      return;
    }
    ventana.document.open();
    ventana.document.write(html);
    ventana.document.close();
    // El documento ya está completo (todo el CSS es inline): se abre el diálogo.
    // Si el navegador lo bloquea, la vista previa queda abierta para Ctrl+P.
    ventana.focus?.();
    setTimeout(() => {
      try { ventana.print(); } catch { /* sin diálogo: queda la vista previa */ }
    }, 250);
  },

  _htmlEvaluacion() {
    const d = this.datos || datosIniciales();
    const p = this.persona || {};
    const caso = this.caso || {};
    const cab = d.cabecera || {};
    const calc = this.calculo || calcularEvaluacion(d);
    const v = (valor) => (valor === '' || valor == null ? '—' : escapar(valor));
    const mapa = (tabla, valor) => v(tabla?.[valor] ?? valor);
    const et = (lista, valor) => {
      const item = (lista || []).find((o) => (typeof o === 'string' ? o === valor : o.v === valor));
      return item ? (typeof item === 'string' ? item : item.l) : (valor || '—');
    };
    const etq = (lista, valores) => (Array.isArray(valores) && valores.length
      ? valores.map((x) => et(lista, x)).join(', ')
      : '—');
    const bruto = (item) => (item && typeof item === 'object' ? item.monto : item);
    const monto = (item) => {
      const n = montoMensual(item);
      return n ? `S/ ${Math.round(n).toLocaleString('es-PE')}` : '—';
    };
    const fila = (label, valor) => `<tr><th>${escapar(label)}</th><td>${v(valor)}</td></tr>`;
    const seccion = (titulo, contenido) => `<section class="sec"><h2>${escapar(titulo)}</h2>${contenido}</section>`;

    const TIPO_VIV = {
      independiente: 'Independiente (casa, departamento)',
      compartida: 'Multifamiliar (servicios compartidos)',
      alojado: 'Multifamiliar (alojado)',
    };
    const TENENCIA = {
      familiar: 'De algún familiar', alquilada: 'Alquilada', propia: 'Propia',
      guardiania: 'Guardianía', terreno: 'Terreno en trámite',
    };
    const PISO = {
      vinilicos: 'Vinílicos o similares', losetas: 'Losetas / terrazos', madera: 'Madera (parquet)',
      cemento: 'Cemento pulido', tierra: 'Tierra afirmada', 'falso-piso': 'Falso piso',
    };
    const PARED = {
      'ladrillo-sin-tarrajeo': 'Ladrillo sin tarrajear', 'ladrillo-acabado': 'Ladrillo concreto acabado',
      piedra: 'Piedra o sillar', adobe: 'Adobe', 'madera-prefabricada': 'Madera prefabricada',
      'madera-provisional': 'Madera provisional', estera: 'Estera / plástico',
    };
    const TECHO = {
      concreto: 'Concreto armado', estera: 'Estera / plástico', calamina: 'Calamina',
      cana: 'Caña con torta de barro',
    };
    const AGUA = {
      'red-dentro': 'Red pública dentro de la vivienda', 'red-fuera': 'Red pública fuera de la vivienda',
      pilon: 'Pilón de uso público', cisterna: 'Camión cisterna',
    };
    const DESAGUE = {
      'red-dentro': 'Red pública dentro de la vivienda', 'red-fuera': 'Red pública fuera de la vivienda',
      pozo: 'Pozo ciego / letrina', 'no-tiene': 'No tiene',
    };
    const BANDA = { '1-3': '1 a 3 cosas', '4-6': '4 a 6 cosas', '7-9': '7 a 9 cosas', '10+': 'Más de 10 cosas' };
    const INGRESOS = {
      padre: 'Padre', madre: 'Madre', hermanos: 'Hermanos', pareja: 'Pareja',
      otrosMiembros: 'Otros miembros', otros: 'Otros',
    };
    const EGRESOS = {
      alimentacion: 'Alimentación', alquiler: 'Alquiler de vivienda', luz: 'Luz', gas: 'Gas',
      agua: 'Agua', telefono: 'Teléfono / celular', internet: 'Cable / internet',
      pension: 'Pensión de estudios', pasajes: 'Pasajes', salud: 'Consulta / medicina',
      deudas: 'Deudas', otros: 'Otros',
    };

    const padres = d.padres || {};
    const filaPadre = (label, clave) => `<tr><th>${escapar(label)}</th>
      <td>${v(padres.madre?.[clave])}</td><td>${v(padres.padre?.[clave])}</td></tr>`;
    const tablaPadres = `<table>
      <thead><tr><th></th><th>Madre / adolescente madre</th><th>Padre</th></tr></thead>
      <tbody>
        ${filaPadre('Nombres', 'nombres')}
        ${filaPadre('Apellidos', 'apellidos')}
        ${filaPadre('DNI', 'dni')}
        ${filaPadre('Teléfono', 'telefono')}
        ${filaPadre('Fecha de nacimiento', 'fechaNacimiento')}
        ${filaPadre('Edad', 'edad')}
        ${filaPadre('Estado civil', 'estadoCivil')}
        <tr><th>Nivel de instrucción</th><td>${v(et(INSTRUCCION, padres.madre?.instruccion))}</td><td>${v(et(INSTRUCCION, padres.padre?.instruccion))}</td></tr>
        <tr><th>Ocupación</th><td>${v(et(OCUPACION, padres.madre?.ocupacion))}</td><td>${v(et(OCUPACION, padres.padre?.ocupacion))}</td></tr>
        <tr><th>Tiempo de servicio</th><td>${v(et(TIEMPO, padres.madre?.tiempoServicio))}</td><td>${v(et(TIEMPO, padres.padre?.tiempoServicio))}</td></tr>
        ${filaPadre('Centro laboral / estudios', 'centroLaboral')}
        ${filaPadre('Horario', 'horario')}
        <tr><th>Seguro</th><td>${v(et(SEGURO, padres.madre?.seguro))}</td><td>${v(et(SEGURO, padres.padre?.seguro))}</td></tr>
      </tbody>
    </table>`;

    const composicion = Array.isArray(d.composicion) ? d.composicion : [];
    const tablaComposicion = composicion.length
      ? `<table><thead><tr>
          <th>Parentesco</th><th>Nombres</th><th>DNI</th><th>Edad</th>
          <th>Instrucción</th><th>Ocupación</th><th>Tiempo</th><th>Seguro</th>
        </tr></thead><tbody>
          ${composicion.map((m) => `<tr>
            <td>${v(m.parentesco)}</td><td>${v(m.nombres)}</td><td>${v(m.dni)}</td><td>${v(m.edad)}</td>
            <td>${v(et(INSTRUCCION, m.instruccion))}</td><td>${v(et(OCUPACION, m.ocupacion))}</td>
            <td>${v(et(TIEMPO, m.tiempoServicio))}</td><td>${v(et(SEGURO, m.seguro))}</td>
          </tr>`).join('')}
        </tbody></table>`
      : '<p class="vacio">Sin miembros registrados.</p>';

    const economia = d.economia || {};
    const ingresos = Object.entries(economia.ingresos || {});
    const egresos = Object.entries(economia.egresos || {});
    const totalIngresos = ingresos.reduce((t, [, item]) => t + montoMensual(item), 0);
    const totalEgresos = egresos.reduce((t, [, item]) => t + montoMensual(item), 0);
    const tablaIngresos = `<table><thead><tr><th>Fuente</th><th>Monto (S/)</th><th>Frecuencia</th><th>Mensual</th></tr></thead><tbody>
      ${ingresos.map(([clave, item]) => `<tr>
        <td>${v(INGRESOS[clave] || clave)}</td><td>${v(bruto(item))}</td>
        <td>${v(et(FRECUENCIAS, item?.frecuencia || 'mensual'))}</td><td>${monto(item)}</td>
      </tr>`).join('')}
      <tr><th colspan="3">Total mensual</th><td>${monto(totalIngresos)}</td></tr>
    </tbody></table>`;
    const tablaEgresos = `<table><thead><tr><th>Egreso</th><th>Monto (S/)</th><th>Frecuencia</th><th>Mensual</th></tr></thead><tbody>
      ${egresos.map(([clave, item]) => `<tr>
        <td>${v(EGRESOS[clave] || clave)}</td><td>${v(bruto(item))}</td>
        <td>${v(et(FRECUENCIAS, item?.frecuencia || 'mensual'))}</td><td>${monto(item)}</td>
      </tr>`).join('')}
      <tr><th colspan="3">Total mensual</th><td>${monto(totalEgresos)}</td></tr>
    </tbody></table>`;
    const dependientes = Number(economia.dependientes) || 0;
    const perCapita = totalIngresos / Math.max(1, dependientes);

    const viv = d.vivienda || {};
    const tablaVivienda = `<table>
      ${fila('Tipo', mapa(TIPO_VIV, viv.tipo))}
      ${fila('Tenencia', mapa(TENENCIA, viv.tenencia))}
      ${fila('N° de ambientes', viv.ambientes)}
      ${fila('Personas en la vivienda', viv.personas)}
      ${fila('Material del piso', mapa(PISO, viv.piso))}
      ${fila('Material de paredes', mapa(PARED, viv.pared))}
      ${fila('Material de techos', mapa(TECHO, viv.techo))}
      ${fila('Abastecimiento de agua', mapa(AGUA, viv.agua))}
      ${fila('Servicio higiénico', mapa(DESAGUE, viv.desague))}
      ${fila('Equipamiento', mapa(BANDA, viv.equipamiento))}
      ${fila('Electricidad', viv.electricidad === false ? 'No' : 'Sí')}
    </table>
    <p class="linea"><b>Equipos:</b> ${v(etq(EQUIPOS, viv.equipos))}</p>
    <p class="linea"><b>Bienes y propiedades:</b> ${v(etq(BIENES, viv.bienes))}</p>`;

    const salud = d.salud || {};
    const miembrosSalud = Array.isArray(salud.miembros) ? salud.miembros : [];
    const tablaSalud = `<p class="linea"><b>Enfermedad crónica o discapacidad:</b> ${salud.enfermedadCronica ? 'Sí' : 'No'}</p>
      ${miembrosSalud.length
        ? `<table><thead><tr><th>Parentesco</th><th>Tipo</th><th>Hospital / institución</th><th>Año</th></tr></thead><tbody>
            ${miembrosSalud.map((m) => `<tr><td>${v(m.parentesco)}</td><td>${v(et(TIPOS_SALUD, m.tipo))}</td><td>${v(m.hospital)}</td><td>${v(m.anio)}</td></tr>`).join('')}
          </tbody></table>`
        : '<p class="vacio">Sin miembros registrados.</p>'}
      <p class="linea"><b>Ayudas que recibe:</b> ${v(etq(AYUDAS, salud.ayudas))}</p>`;

    const obs = d.observaciones || {};
    const tablaObservaciones = `<table>
      ${fila('Tipo de familia', et(TIPO_FAMILIA, obs.tipoFamilia))}
      ${fila('Riesgos', etq(RIESGOS, obs.riesgos))}
      ${fila('Problemática familiar', etq(PROBLEMAS_FAMILIARES, obs.problematicaFamiliar))}
      ${fila('Problemática educativa', etq(PROBLEMAS_EDUCATIVOS, obs.problematicaEducativa))}
    </table>
    <p class="linea"><b>Observaciones:</b> ${v(obs.notas)}</p>`;

    const cierre = `<table>
      ${fila('Identificación con el proyecto', et(IDENTIFICACION, obs.identificacion))}
    </table>
    <p class="linea"><b>Otros datos relevantes:</b> ${v(d.otros)}</p>`;

    const dimensiones = calc.dimensiones || [];
    const puntaje = String(calc.puntaje).replace('.', ',');
    const tablaResumen = `<table><thead><tr><th>Dimensión</th><th>Puntaje</th><th>Peso</th><th>Aporte</th></tr></thead><tbody>
      ${dimensiones.map((dim) => `<tr>
        <td>${v(dim.etiqueta)}</td><td>${v(dim.puntaje)}</td>
        <td>${Math.round(Number(dim.peso || 0) * 100)}%</td><td>${v(dim.aporte)}</td>
      </tr>`).join('')}
    </tbody></table>`;

    const evaluador = this.evaluaciones?.find((e) => String(e._evalId) === String(this.evalId))?.evaluador
      || localStorage.getItem('pdi_usuario_nombre') || 'Equipo PDI';
    const usuario = [p.nombres, p.apellidos].filter(Boolean).join(' ');

    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Evaluación socioeconómica ${escapar(p.codigo || '')}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: #111; margin: 0; font-size: 9.5px; line-height: 1.35; }
  .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #111; padding-bottom: 7px; }
  .head h1 { font-size: 16px; margin: 0 0 2px; }
  .head p { margin: 0; color: #555; }
  .folio { text-align: right; font-size: 9px; line-height: 1.5; white-space: nowrap; }
  .folio strong { display: block; font-size: 11px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 16px; margin: 8px 0 0; }
  .meta div { border-bottom: 1px solid #ddd; padding-bottom: 2px; }
  .meta b { display: block; font-size: 7px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: #666; }
  .sec { margin-top: 9px; break-inside: avoid; }
  h2 { font-size: 9.5px; text-transform: uppercase; letter-spacing: .05em; background: #eee; padding: 3px 6px; margin: 0 0 4px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #bbb; padding: 2px 5px; text-align: left; vertical-align: top; }
  th { background: #f7f7f7; font-weight: 600; }
  .sec table th { width: 24%; }
  .sec table thead th { width: auto; white-space: nowrap; }
  .linea { margin: 4px 0 0; }
  .vacio { margin: 2px 0; color: #777; }
  .resumen { display: grid; grid-template-columns: 200px 1fr; gap: 10px; align-items: start; }
  .score { border: 1px solid #999; padding: 8px; text-align: center; }
  .score strong { display: block; font-size: 22px; line-height: 1.1; }
  .score span { display: block; font-size: 9px; color: #555; }
  .score .lbl { font-size: 7px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: #666; }
  .foot { margin-top: 12px; border-top: 1px solid #999; padding-top: 4px; font-size: 8px; color: #777; display: flex; justify-content: space-between; gap: 12px; }
  @media screen { body { padding: 16px; max-width: 820px; margin: 0 auto; } }
  @media print { body { padding: 0; } .sec { break-inside: avoid; } }
</style>
</head>
<body>
  <div class="head">
    <div>
      <h1>Evaluación socioeconómica</h1>
      <p>Programa Infancia Saludable · Área Social Pastoral · ${v(cab.proyecto || 'Infancia Saludable')}</p>
    </div>
    <div class="folio">
      <strong>${v(caso.folio || '')}</strong>
      ${v(cab.fecha)}<br>
      ${v(p.sede || caso.sede || '')}
    </div>
  </div>

  <div class="meta">
    <div><b>Usuario</b>${v(usuario)}</div>
    <div><b>Código</b>${v(p.codigo || '')}</div>
    <div><b>DNI / CE</b>${v(p.dni || '')}</div>
    <div><b>Edad</b>${v(p.edad || '')}</div>
    <div><b>Dirección</b>${v(cab.direccion || p.direccion || '')}</div>
    <div><b>Referencia</b>${v(cab.referencia || p.referencia || '')}</div>
    <div><b>Caso</b>${v(caso.folio || '')}</div>
    <div><b>Estado</b>${v(ETIQUETA_ESTADO[this.estado] || this.estado || '')}</div>
  </div>

  ${seccion('1. Padres', tablaPadres)}
  ${seccion('2. Composición familiar', tablaComposicion)}
  ${seccion('3. Situación económica', `
    <p class="linea"><b>Ingresos</b></p>${tablaIngresos}
    <p class="linea"><b>Egresos</b></p>${tablaEgresos}
    <p class="linea"><b>Personas dependientes:</b> ${v(dependientes || '—')} · <b>Ingreso per cápita:</b> ${monto(perCapita)}</p>
  `)}
  ${seccion('4. Vivienda', tablaVivienda)}
  ${seccion('5. Salud', tablaSalud)}
  ${seccion('6. Observaciones', tablaObservaciones)}
  ${seccion('7. Cierre', cierre)}

  <section class="sec">
    <h2>Resumen</h2>
    <div class="resumen">
      <div class="score">
        <span class="lbl">Puntaje</span>
        <strong>${v(puntaje)}</strong>
        <span>${v(calc.clasificacion)}</span>
        <span>Exoneración sugerida: ${v(calc.exoneracionSugerida)}</span>
      </div>
      <div>${tablaResumen}</div>
    </div>
  </section>

  <div class="foot">
    <span>Evaluador: ${v(evaluador)}</span>
    <span>Documento generado por el Sistema PDI</span>
  </div>
</body>
</html>`;
  },

  async nuevaVersion() {
    if (!this.persona) return;
    const res = await crearEvaluacionSocioeconomica({
      personaId: this.persona._personaId,
      casoId: this.caso?._casoId || this.casoId || '',
      datos: this.datos,
      calculo: calcularEvaluacion(this.datos),
      evaluador: localStorage.getItem('pdi_usuario_nombre') || 'Equipo PDI',
      nombres: this.persona.nombres,
      apellidos: this.persona.apellidos,
      codigo: this.persona.codigo,
    });
    if (!res?.ok) {
      this._feedback(res?.error || 'No se pudo crear la nueva versión.', 'error');
      return;
    }
    this.evalId = res.evaluacion?._evalId || '';
    this.estado = 'borrador';
    this.soloLectura = false;
    await this._recargarHistorial();
    this.render();
    document.dispatchEvent(new CustomEvent('pdi:datos-actualizados'));
    ToastView.show('Nueva versión', 'Se creó un borrador con los datos actuales.', 'success');
  },

  async _recargarHistorial() {
    if (!this.persona) return;
    try {
      this.evaluaciones = await fetchEvaluaciones(this.persona._personaId);
    } catch {
      /* sin conexión: se conserva la lista anterior */
    }
  },

  abrirEvaluacion(evalId) {
    const ev = this.evaluaciones.find(e => String(e._evalId) === String(evalId));
    if (!ev) return;
    this.evalId = ev._evalId;
    this.estado = ev.estado;
    this.datos = fusionar(datosIniciales(), ev.datos || {});
    this.paso = 0;
    this.soloLectura = ev.estado === 'aprobada' || ev.estado === 'enviada';
    const url = new URL(location.href);
    url.searchParams.set('eval', ev._evalId);
    history.replaceState(null, '', url);
    this.render();
  },

  accionFila(evento) {
    const boton = evento.target.closest('[data-action]');
    if (!boton) return;
    const accion = boton.dataset.action;
    const index = Number(boton.dataset.index);
    if (accion === 'add-miembro') {
      if (!Array.isArray(this.datos.composicion)) this.datos.composicion = [];
      if (this.datos.composicion.length >= 5) return;
      this.datos.composicion.push({});
      this.renderPaso();
    }
    if (accion === 'remove-miembro') {
      this.datos.composicion.splice(index, 1);
      this.renderPaso();
    }
    if (accion === 'add-salud') {
      if (!Array.isArray(this.datos.salud.miembros)) this.datos.salud.miembros = [];
      if (this.datos.salud.miembros.length >= 3) return;
      this.datos.salud.miembros.push({});
      this.renderPaso();
    }
    if (accion === 'remove-salud') {
      this.datos.salud.miembros.splice(index, 1);
      this.renderPaso();
    }
  },
};

if (typeof window !== 'undefined') {
  window.PDI = window.PDI || {};
  window.PDI.EvaluacionView = EvaluacionView;
}
