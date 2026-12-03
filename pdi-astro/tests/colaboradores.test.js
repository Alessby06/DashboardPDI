import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clasificarCategoria,
  CATEGORIAS_COLABORADOR,
  PROGRAMAS_ARTICULADOS,
  validarDatosColaborador,
  normalizarColaborador,
  mapearColaboradores,
  COLABORADORES_SEMILLA,
  ColaboradorModel
} from '../src/scripts/models/ColaboradorModel.js';
import { entidadDe, cargoDe, etiquetaEntidad } from '../src/scripts/utils/colaboradoresDisplay.js';
import { filtrarColaboradores } from '../src/scripts/utils/filtrosColaboradores.js';

test('clasificarCategoria asigna correctamente colegios, iglesias y pdi', () => {
  assert.equal(clasificarCategoria('Director(a) I.E.'), CATEGORIAS_COLABORADOR.COLEGIO);
  assert.equal(clasificarCategoria('Docente Enlace'), CATEGORIAS_COLABORADOR.COLEGIO);
  assert.equal(clasificarCategoria('Pastor(a) / Líder Comunitario'), CATEGORIAS_COLABORADOR.IGLESIA);
  assert.equal(clasificarCategoria('Enlace Parroquial / Iglesia'), CATEGORIAS_COLABORADOR.IGLESIA);
  assert.equal(clasificarCategoria('Facilitador(a) Comunitario(a)'), CATEGORIAS_COLABORADOR.PDI);
  assert.equal(clasificarCategoria('Promotora Social'), CATEGORIAS_COLABORADOR.PDI);
  assert.equal(clasificarCategoria('Promotora Educativa'), CATEGORIAS_COLABORADOR.PDI);
  assert.equal(clasificarCategoria('Cualquier otro'), CATEGORIAS_COLABORADOR.PDI);
});

test('PROGRAMAS_ARTICULADOS contiene el nombre canónico de JAC', () => {
  assert.ok(PROGRAMAS_ARTICULADOS.includes('Juntos Aprendemos en Cristo (JAC)'));
  assert.ok(!PROGRAMAS_ARTICULADOS.includes('Jóvenes en Acción Comunitaria (JAC)'));
  assert.ok(PROGRAMAS_ARTICULADOS.includes('Buen Trato en Familia (BTF)'));
  assert.ok(PROGRAMAS_ARTICULADOS.includes('Repostería'));
  assert.ok(PROGRAMAS_ARTICULADOS.includes('Casita del Saber'));
  assert.ok(PROGRAMAS_ARTICULADOS.includes('Desayuno Infantil'));
});

test('validarDatosColaborador exige nombres, apellidos y sede/institución', () => {
  const sinNombres = validarDatosColaborador({ apellidos: 'Reyes', sedeInstitucion: 'Sede Comas' });
  assert.equal(sinNombres.valido, false);
  assert.ok(sinNombres.errores.some(e => e.includes('nombres')));

  const sinApellidos = validarDatosColaborador({ nombres: 'María', sedeInstitucion: 'Sede Comas' });
  assert.equal(sinApellidos.valido, false);
  assert.ok(sinApellidos.errores.some(e => e.includes('apellidos')));

  const sinSede = validarDatosColaborador({ nombres: 'María', apellidos: 'Reyes' });
  assert.equal(sinSede.valido, false);
  assert.ok(sinSede.errores.some(e => e.includes('sede')));
});

test('validarDatosColaborador rechaza celular que no empiece con 9 o de longitud distinta a 9', () => {
  const corto = validarDatosColaborador({
    nombres: 'María',
    apellidos: 'Reyes',
    sedeInstitucion: 'Sede Comas',
    celular: '12345678'
  });
  assert.equal(corto.valido, false);
  assert.ok(corto.errores.some(e => e.includes('celular')));

  const noEmpieza9 = validarDatosColaborador({
    nombres: 'María',
    apellidos: 'Reyes',
    sedeInstitucion: 'Sede Comas',
    celular: '887654321'
  });
  assert.equal(noEmpieza9.valido, false);
  assert.ok(noEmpieza9.errores.some(e => e.includes('celular')));

  const valido = validarDatosColaborador({
    nombres: 'María',
    apellidos: 'Reyes',
    sedeInstitucion: 'Sede Comas',
    celular: '987654321'
  });
  assert.equal(valido.valido, true);
});

test('validarDatosColaborador exige 7 dígitos en código modular cuando se suministra', () => {
  const invalido = validarDatosColaborador({
    nombres: 'Juan',
    apellidos: 'Pérez',
    sedeInstitucion: 'I.E. 3088',
    codigoModular: '123'
  });
  assert.equal(invalido.valido, false);
  assert.ok(invalido.errores.some(e => e.includes('modular')));

  const valido = validarDatosColaborador({
    nombres: 'Juan',
    apellidos: 'Pérez',
    sedeInstitucion: 'I.E. 3088',
    codigoModular: '0584920'
  });
  assert.equal(valido.valido, true);
});

test('validarDatosColaborador exige 8 dígitos en DNI cuando se suministra', () => {
  const invalido = validarDatosColaborador({
    nombres: 'Juan',
    apellidos: 'Pérez',
    sedeInstitucion: 'Sede Comas',
    dni: '123'
  });
  assert.equal(invalido.valido, false);
  assert.ok(invalido.errores.some(e => e.includes('DNI')));

  const valido = validarDatosColaborador({
    nombres: 'Juan',
    apellidos: 'Pérez',
    sedeInstitucion: 'Sede Comas',
    dni: '12345678'
  });
  assert.equal(valido.valido, true);
});

test('normalizarColaborador limpia espacios y asegura estrategias válidas', () => {
  const normal = normalizarColaborador({
    nombres: '  Ana  ',
    apellidos: '  Gómez  ',
    sedeInstitucion: '  I.E. 3088  ',
    celular: ' 987 654 321 ',
    dni: ' 12345678 ',
    tipoColaborador: 'Docente Enlace',
    estrategias: ['Jóvenes en Acción Comunitaria (JAC)', 'Desayuno Infantil']
  });

  assert.equal(normal.nombres, 'Ana');
  assert.equal(normal.apellidos, 'Gómez');
  assert.equal(normal.sedeInstitucion, 'I.E. 3088');
  assert.equal(normal.celular, '987654321');
  assert.equal(normal.dni, '12345678');
  assert.equal(normal.categoria, CATEGORIAS_COLABORADOR.COLEGIO);
  // Debe convertir el nombre obsoleto de JAC al canónico
  assert.ok(normal.estrategias.includes('Juntos Aprendemos en Cristo (JAC)'));
  assert.ok(!normal.estrategias.includes('Jóvenes en Acción Comunitaria (JAC)'));
});

test('normalizarColaborador limpia la institución sin tocar la sede', () => {
  const normal = normalizarColaborador({
    nombres: 'Ana',
    apellidos: 'Gómez',
    sedeInstitucion: '  Año Nuevo  ',
    institucion: '  I.E.   N.° 3058   Virgen de las Mercedes  ',
    fotoUrl: '  data:image/png;base64,abc  ',
  });
  assert.equal(normal.sedeInstitucion, 'Año Nuevo');
  assert.equal(normal.institucion, 'I.E. N.° 3058 Virgen de las Mercedes');
  assert.equal(normal.fotoUrl, 'data:image/png;base64,abc');

  const larga = normalizarColaborador({
    nombres: 'Ana',
    apellidos: 'Gómez',
    sedeInstitucion: 'Año Nuevo',
    institucion: 'I'.repeat(200),
  });
  assert.equal(larga.institucion.length, 120);
});

test('mapearColaboradores transforma registros crudos de SurrealDB con tipos canónicos', () => {
  const crudos = [
    {
      id: 'colaborador:⟨abc123⟩',
      codigo: 'COL-2026-001',
      nombres: 'Rosa',
      apellidos: 'Flores',
      numero_documento: '40123456',
      telefono: '999888777',
      sede_nombre: 'Casita El Ángel',
      tipo_colaborador: 'Facilitador(a) Comunitario(a)',
      distrito: 'Comas',
      estrategias: ['Casita del Saber', 'JAC'],
      activo: true
    },
    {
      id: 'colaborador:⟨xyz890⟩',
      codigo: 'COL-2026-002',
      nombres: 'Alberto',
      apellidos: 'Quispe',
      numero_documento: '10987654',
      telefono_celular: '+51 987 111 222',
      sede_nombre: 'Año Nuevo',
      institucion: '  I.E. 3088 Los Ángeles  ',
      foto_url: 'data:image/jpeg;base64,retrato',
      tipo_colaborador: 'Director(a) I.E.',
      codigo_modular: '0584920',
      nivel: 'Primaria',
      turno: 'Mañana',
      distrito: 'Carabayllo',
      estrategias: ['Desayuno Infantil'],
      activo: true
    }
  ];

  const mapeados = mapearColaboradores(crudos);
  assert.equal(mapeados.length, 2);

  const col1 = mapeados[0];
  assert.equal(col1._qid, 'colaborador:⟨abc123⟩');
  assert.equal(col1.codigo, 'COL-2026-001');
  assert.equal(col1.nombres, 'Rosa');
  assert.equal(col1.dni, '40123456');
  assert.equal(col1.celular, '999888777');
  assert.equal(col1.sedeInstitucion, 'Casita El Ángel');
  assert.equal(col1.institucion, '');
  assert.equal(col1.categoria, CATEGORIAS_COLABORADOR.PDI);
  assert.ok(col1.estrategias.includes('Juntos Aprendemos en Cristo (JAC)'));

  const col2 = mapeados[1];
  assert.equal(col2.celular, '987111222');
  assert.equal(col2.sedeInstitucion, 'Año Nuevo');
  assert.equal(col2.institucion, 'I.E. 3088 Los Ángeles');
  assert.equal(col2.fotoUrl, 'data:image/jpeg;base64,retrato');
  assert.equal(col2.codigoModular, '0584920');
  assert.equal(col2.nivel, 'Primaria');
  assert.equal(col2.turno, 'Mañana');
  assert.equal(col2.categoria, CATEGORIAS_COLABORADOR.COLEGIO);
});

test('ColaboradorModel.aplicarDatos y getBySede localizan colaboradores por sede', () => {
  ColaboradorModel.aplicarDatos([
    {
      id: 1,
      codigo: 'COL-2026-001',
      nombres: 'Carmen',
      apellidos: 'Vega',
      sedeInstitucion: 'Sede Comas San Juan',
      tipoColaborador: 'Facilitador(a) Comunitario(a)',
      categoria: 'pdi'
    },
    {
      id: 2,
      codigo: 'COL-2026-002',
      nombres: 'Pedro',
      apellidos: 'Soto',
      sedeInstitucion: 'Iglesia Alianza Cristiana',
      tipoColaborador: 'Pastor(a) / Líder Comunitario',
      categoria: 'iglesias'
    }
  ]);

  const porSede1 = ColaboradorModel.getBySede('Comas San Juan');
  assert.equal(porSede1.length, 1);
  assert.equal(porSede1[0].codigo, 'COL-2026-001');

  const porSede2 = ColaboradorModel.getBySede('alianza');
  assert.equal(porSede2.length, 1);
  assert.equal(porSede2[0].codigo, 'COL-2026-002');

  const noMatch = ColaboradorModel.getBySede('Inexistente');
  assert.equal(noMatch.length, 0);
});

test('validarDatosColaborador y normalizarColaborador limpian prefijo +51 de celular peruano', () => {
  const conPrefijo = validarDatosColaborador({
    nombres: 'Esther',
    apellidos: 'Mendoza',
    sedeInstitucion: 'Sede Comas',
    celular: '+51 987 654 321'
  });
  assert.equal(conPrefijo.valido, true);

  const normalizado = normalizarColaborador({
    nombres: 'Esther',
    apellidos: 'Mendoza',
    sedeInstitucion: 'Sede Comas',
    celular: '+51 987 654 321'
  });
  assert.equal(normalizado.celular, '987654321');
});

test('validarDatosColaborador tolera campos opcionales con espacios en blanco', () => {
  const res = validarDatosColaborador({
    nombres: 'Esther',
    apellidos: 'Mendoza',
    sedeInstitucion: 'Sede Comas',
    dni: '   ',
    codigoModular: '   '
  });
  assert.equal(res.valido, true);
});

test('ColaboradorModel.getBySede es insensible a tildes y mayúsculas', () => {
  ColaboradorModel.aplicarDatos([
    {
      id: 10,
      codigo: 'COL-2026-010',
      nombres: 'Lucas',
      apellidos: 'Bustamante',
      sedeInstitucion: 'Sede San José Obrero',
      tipoColaborador: 'Director(a) I.E.',
      categoria: 'colegios'
    }
  ]);

  const matchSinTilde = ColaboradorModel.getBySede('san jose');
  assert.equal(matchSinTilde.length, 1);
  assert.equal(matchSinTilde[0].codigo, 'COL-2026-010');

  const matchConTilde = ColaboradorModel.getBySede('SAN JOSÉ');
  assert.equal(matchConTilde.length, 1);
  assert.equal(matchConTilde[0].codigo, 'COL-2026-010');
});

test('ColaboradorModel.create usa el código de la secuencia y alinea el id', async () => {
  ColaboradorModel.aplicarDatos([
    {
      id: 19,
      codigo: 'COL-2026-019',
      nombres: 'Base',
      apellidos: 'Activa',
      sedeInstitucion: 'Año Nuevo',
      tipoColaborador: 'Director(a) I.E.',
      categoria: 'colegios',
      estado: 'Activo',
    },
  ]);

  const capturado = [];
  const previo = globalThis.window;
  globalThis.window = {
    PDI: {
      DB: {
        siguienteCodigoColaborador: async () => 'COL-2026-042',
        crearColaborador: async (payload) => {
          capturado.push(payload);
          return { ok: true, qid: 'colaborador:prueba' };
        },
      },
    },
  };

  try {
    const nuevo = await ColaboradorModel.create({
      nombres: 'Ana',
      apellidos: 'Secuencia',
      sedeInstitucion: 'El Progreso',
      tipoColaborador: 'Director(a) I.E.',
      fotoUrl: 'data:image/png;base64,secuencia',
    });
    assert.equal(nuevo.codigo, 'COL-2026-042');
    assert.equal(nuevo.id, 42);
    assert.equal(nuevo.fotoUrl, 'data:image/png;base64,secuencia');
    assert.equal(capturado[0].codigo, 'COL-2026-042');
    assert.equal(capturado[0].id, 42);
    assert.equal(capturado[0].fotoUrl, 'data:image/png;base64,secuencia');
  } finally {
    if (previo === undefined) delete globalThis.window;
    else globalThis.window = previo;
  }
});

test('create no inserta nada si la nube rechaza el alta', async () => {
  ColaboradorModel.aplicarDatos([
    {
      id: 1,
      codigo: 'COL-2026-001',
      nombres: 'Base',
      apellidos: 'Uno',
      sedeInstitucion: 'Año Nuevo',
      tipoColaborador: 'Director(a) I.E.',
      categoria: 'colegios',
      estado: 'Activo',
    },
  ]);

  const previo = globalThis.window;
  globalThis.window = {
    PDI: {
      DB: {
        siguienteCodigoColaborador: async () => 'COL-2026-099',
        crearColaborador: async () => null,
      },
    },
  };
  try {
    const nuevo = await ColaboradorModel.create({
      nombres: 'No',
      apellidos: 'Guardada',
      sedeInstitucion: 'El Progreso',
      tipoColaborador: 'Director(a) I.E.',
    });
    assert.equal(nuevo, null);
    assert.equal(ColaboradorModel.getAll().some((c) => c.codigo === 'COL-2026-099'), false);
  } finally {
    if (previo === undefined) delete globalThis.window;
    else globalThis.window = previo;
  }
});

test('update no toca la ficha si la nube rechaza la edición', async () => {
  ColaboradorModel.aplicarDatos([
    {
      id: 5,
      codigo: 'COL-2026-005',
      nombres: 'Original',
      apellidos: 'Ficha',
      sedeInstitucion: 'Año Nuevo',
      tipoColaborador: 'Director(a) I.E.',
      categoria: 'colegios',
      estado: 'Activo',
    },
  ]);

  const previo = globalThis.window;
  globalThis.window = { PDI: { DB: { actualizarColaborador: async () => false } } };
  try {
    const res = await ColaboradorModel.update(5, { nombres: 'Cambiado' });
    assert.equal(res, null);
    assert.equal(ColaboradorModel.getById(5).nombres, 'Original');
  } finally {
    if (previo === undefined) delete globalThis.window;
    else globalThis.window = previo;
  }
});

test('delete conserva la ficha si la nube rechaza la baja', async () => {
  ColaboradorModel.aplicarDatos([
    {
      id: 6,
      codigo: 'COL-2026-006',
      nombres: 'Sigue',
      apellidos: 'Aquí',
      sedeInstitucion: 'Año Nuevo',
      tipoColaborador: 'Director(a) I.E.',
      categoria: 'colegios',
      estado: 'Activo',
    },
  ]);

  const previo = globalThis.window;
  globalThis.window = { PDI: { DB: { darBajaColaborador: async () => false } } };
  try {
    const res = await ColaboradorModel.delete(6);
    assert.equal(res, false);
    assert.ok(ColaboradorModel.getById(6));
  } finally {
    if (previo === undefined) delete globalThis.window;
    else globalThis.window = previo;
  }
});

test('ColaboradorModel.delete y update gestionan el estado en memoria y preservan _qid', async () => {
  ColaboradorModel.aplicarDatos([
    {
      id: 50,
      _qid: 'colaborador:⟨record_50⟩',
      codigo: 'COL-2026-050',
      nombres: 'Mario',
      apellidos: 'Vargas',
      sedeInstitucion: 'Sede Carabayllo',
      tipoColaborador: 'Facilitador(a) Comunitario(a)',
      categoria: 'pdi',
      estado: 'Activo'
    }
  ]);

  const actualizado = await ColaboradorModel.update(50, { nombres: 'Mario Paul' });
  assert.equal(actualizado.nombres, 'Mario Paul');
  assert.equal(actualizado._qid, 'colaborador:⟨record_50⟩');

  const borrado = await ColaboradorModel.delete(50);
  assert.equal(borrado, true);
  assert.equal(ColaboradorModel.getById(50), null);
});

test('COLABORADORES_SEMILLA contiene las 7 facilitadoras territoriales y sedes operativas', () => {
  ColaboradorModel._data = null;
  ColaboradorModel.init();
  const todos = ColaboradorModel.getAll();

  assert.ok(todos.length >= 18, `Se esperaban al menos 18 colaboradores semilla, se obtuvieron ${todos.length}`);

  const pdi = todos.filter(c => c.categoria === 'pdi');
  assert.equal(pdi.length, 7, 'Deben existir exactamente 7 facilitadoras oficiales PDI');

  const sedesRequeridas = ['Año Nuevo', 'Carmen Alto', 'El Progreso', 'La Libertad', 'Los Bendecidos', 'San Pedro', 'Santa Rosa'];
  sedesRequeridas.forEach(sede => {
    const existeEnPdi = pdi.some(c => c.sedeInstitucion === sede);
    assert.ok(existeEnPdi, `La sede ${sede} debe contar con su facilitadora comunitaria oficial PDI`);
  });

  const iglesias = todos.filter(c => c.categoria === 'iglesias');
  assert.ok(iglesias.length >= 6, 'Deben existir al menos 6 aliados eclesiales');

  const colegios = todos.filter(c => c.categoria === 'colegios');
  assert.ok(colegios.length >= 4, 'Deben existir al menos 4 directores o docentes de colegios aliados');
});

test('ColaboradorModel.aplicarDatos([]) no sobreescribe ni borra los colaboradores cargados', () => {
  ColaboradorModel.init();
  const antes = ColaboradorModel.getAll().length;
  assert.ok(antes > 0);

  ColaboradorModel.aplicarDatos([]);
  const despues = ColaboradorModel.getAll().length;
  assert.equal(despues, antes, 'aplicarDatos([]) debe preservar los datos existentes');
});


test('la entidad no repite la sede y la iglesia usa su nombre', () => {
  const iglesia = {
    categoria: 'iglesias',
    denominacion: 'Iglesia Bíblica Emanuel',
    sedeInstitucion: 'Año Nuevo',
  };
  assert.equal(entidadDe(iglesia, 'iglesias'), 'Iglesia Bíblica Emanuel');
  assert.equal(cargoDe(iglesia, 'iglesias'), '');

  assert.equal(entidadDe({ categoria: 'colegios', sedeInstitucion: 'El Progreso' }, 'colegios'), '');
  assert.equal(entidadDe({ categoria: 'pdi', sedeInstitucion: 'Carmen Alto' }, 'pdi'), '');
  assert.equal(entidadDe({ categoria: 'colegios', institucion: 'I.E. 3058' }, 'colegios'), 'I.E. 3058');
  assert.equal(cargoDe({ categoria: 'colegios', denominacion: 'Subdirector' }, 'colegios'), 'Subdirector');
});

test('la tabla quita el N.° formal sin tocar el nombre oficial', () => {
  assert.equal(
    etiquetaEntidad('I.E. N.° 3058 Virgen de las Mercedes'),
    'I.E. 3058 Virgen de las Mercedes'
  );
  assert.equal(etiquetaEntidad('I.E. Nº 3088 Los Ángeles'), 'I.E. 3088 Los Ángeles');
  assert.equal(etiquetaEntidad('I.E. Jorge Basadre'), 'I.E. Jorge Basadre');
});

test('el buscador encuentra la iglesia por su nombre', () => {
  const lista = [{
    categoria: 'iglesias',
    nombres: 'Félix',
    apellidos: 'Alarcón Méndez',
    denominacion: 'Iglesia Cristiana Aposento Alto',
    sedeInstitucion: 'La Libertad',
    estado: 'Activo',
  }];
  assert.equal(filtrarColaboradores(lista, { q: 'Aposento' }).length, 1);
});

test('las semillas de colegios e iglesias traen su entidad', () => {
  const conEntidad = COLABORADORES_SEMILLA.filter(
    (c) => c.categoria === 'colegios' || c.categoria === 'iglesias'
  );
  assert.equal(conEntidad.length, 12);
  for (const c of conEntidad) {
    assert.ok(String(c.institucion || '').trim(), `${c.apellidos} sin institución`);
  }
});
