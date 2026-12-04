// ===========================================================================
//  Ficha de Inscripcion 2026: panel plegable y estado del boton de guardar
// ===========================================================================
//  La ficha no marca los campos con asterisco: todos los que se ven se
//  llenan. Lo que dice si se puede guardar es el boton, y al lado el texto
//  con lo que falta. Asi el formulario no se llena de asteriscos y nadie
//  descubre al final, al pulsar guardar, que faltaba un dato.
//
//  Persona Autorizada 2 es opcional y ocupa el mismo espacio que la titular.
//  Por eso va plegada: se abre solo si se la va a usar.
// ===========================================================================
import { validarTipo, etiquetaTipo } from "./tiposCampo.js";
import { iconHtml } from '../../data/iconos.js';

// Los datos que de verdad hacen falta para dar de alta a un usuario. Sexo,
// sede, modalidad, nivel educativo y parentesco tienen un valor por defecto;
// la exoneracion y el seguro no: son decisiones que se registran, no se
// deducen. Por eso se exigen y arrancan sin opcion marcada.
const OBLIGATORIOS = [
  { id: "regNombres", etiqueta: "Nombres", tipo: "nombre" },
  { id: "regApellidos", etiqueta: "Apellidos", tipo: "nombre" },
  { id: "regDni", etiqueta: "Documento del usuario" },
  { id: "regFechaNacimiento", etiqueta: "Fecha de nacimiento" },
  { id: "regDireccion", etiqueta: "Direccion" },
  { id: "regCentroSalud", etiqueta: "Centro de Salud de Referencia" },
  { id: "regAlergiaDescripcion", etiqueta: "Alergia" },
  { id: "regTipoAtencion", etiqueta: "Modalidad de atención (Casita)" },
  { id: "regGrado", etiqueta: "Grado Escolar" },
  { id: "regColegio", etiqueta: "I.E. de Origen" },
  { id: "regApoderado", etiqueta: "Apellidos y nombres del apoderado", tipo: "nombre" },
  { id: "regApoderadoDni", etiqueta: "DNI del apoderado", tipo: "dni" },
  { id: "regSexoApoderado", etiqueta: "Sexo del apoderado" },
  { id: "regTelefono", etiqueta: "Celular del apoderado", tipo: "celular" },
  { id: "regRetiroNombre1", etiqueta: "Nombre de la Persona Autorizada 1", tipo: "nombre" },
  { id: "regRetiroDni1", etiqueta: "DNI de la Persona Autorizada 1", tipo: "dni" },
  { id: "regRetiroTel1", etiqueta: "Celular de la Persona Autorizada 1", tipo: "celular" },
  { id: "regExoneracion", etiqueta: "Exoneración de aporte" },
  { id: "regSeguro", etiqueta: "Seguro de salud" },
];

// La Persona Autorizada 2 es opcional, pero si se empieza a llenar se
// completa entera: antes el sistema guardaba "Por validar" y "-" en los
// huecos, y eso terminaba en el padron de retiro.
const PERSONA_2 = [
  { id: "regRetiroNombre2", etiqueta: "Nombre de la Persona Autorizada 2", tipo: "nombre" },
  { id: "regRetiroDni2", etiqueta: "DNI de la Persona Autorizada 2", tipo: "dni" },
  { id: "regRetiroTel2", etiqueta: "Celular de la Persona Autorizada 2", tipo: "celular" },
  { id: "regRetiroParentesco2", etiqueta: "Parentesco de la Persona Autorizada 2" },
];

function valorDe(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || "").trim() : "";
}

function tipoDocumentoActual() {
  return valorDe("regTipoDocumento") || "DNI";
}

// La alergia se registra como ficha completa (descripcion, tipo y gravedad)
// solo cuando se marca afirmativamente que el usuario si cuenta con alguna.
function tieneAlergia() {
  const presencia = document.getElementById("checkAlergiaPresencia");
  if (presencia) return presencia.value === "si";
  const descripcion = valorDe("regAlergiaDescripcion");
  if (!descripcion) return false;
  return descripcion.toLowerCase() !== "ninguna";
}

/** Cambia programaticamente la seleccion de alergias y sincroniza la vista. */
export function setTieneAlergias(si) {
  const btnNo = document.getElementById("btnAlergiaNo");
  const btnSi = document.getElementById("btnAlergiaSi");
  const inputPresencia = document.getElementById("checkAlergiaPresencia");
  const detalle = document.getElementById("alergiaCamposDetalle");
  const desc = document.getElementById("regAlergiaDescripcion");
  const tipo = document.getElementById("regAlergiaTipo");
  const severidad = document.getElementById("regAlergiaSeveridad");

  if (inputPresencia) inputPresencia.value = si ? "si" : "no";

  if (btnNo) btnNo.classList.toggle("is-active", !si);
  if (btnSi) btnSi.classList.toggle("is-active", !!si);

  if (detalle) detalle.style.display = si ? "block" : "none";
  if (desc) {
    desc.disabled = !si;
    if (si && desc.value === "Ninguna") desc.value = "";
    if (!si) desc.value = "Ninguna";
  }
  if (tipo) {
    tipo.disabled = !si;
    if (!si) tipo.value = "Ninguna";
  }
  if (severidad) {
    severidad.disabled = !si;
    if (!si) severidad.value = "";
  }

  if (si && desc) {
    setTimeout(() => desc.focus(), 60);
  }

  refrescarEstadoFicha();
}

/** Lo que falta de la alergia, o '' si esta completa o si no presenta alergias. */
function avisoAlergia() {
  if (!tieneAlergia()) return "";
  const desc = valorDe("regAlergiaDescripcion");
  if (!desc || desc.toLowerCase() === "ninguna") return "Falta detallar la alergia";
  if (!valorDe("regAlergiaTipo") || valorDe("regAlergiaTipo") === "Ninguna") return "Falta el tipo de alergia";
  if (!valorDe("regAlergiaSeveridad")) return "Falta la gravedad de la alergia";
  return "";
}

/** Despliega u oculta el bloque de alergias segun la seleccion. */
function refrescarAlergias() {
  const detalle = document.getElementById("alergiaCamposDetalle");
  const desc = document.getElementById("regAlergiaDescripcion");
  const tipo = document.getElementById("regAlergiaTipo");
  const severidad = document.getElementById("regAlergiaSeveridad");
  const btnNo = document.getElementById("btnAlergiaNo");
  const btnSi = document.getElementById("btnAlergiaSi");
  const activa = tieneAlergia();

  if (btnNo) btnNo.classList.toggle("is-active", !activa);
  if (btnSi) btnSi.classList.toggle("is-active", activa);

  if (detalle) detalle.style.display = activa ? "block" : "none";
  if (desc) desc.disabled = !activa;
  if (tipo) tipo.disabled = !activa;
  if (severidad) severidad.disabled = !activa;

  if (!activa) {
    if (desc && desc.value !== "Ninguna") desc.value = "Ninguna";
    if (tipo && tipo.value !== "Ninguna") tipo.value = "Ninguna";
    if (severidad && severidad.value !== "") severidad.value = "";
    if (desc) marcarCampo(desc, false);
  }
}

/** Sincroniza el campo DNI: si es 'Sin Documento' queda disabled y no requerido. */
function refrescarDocumento() {
  const tipoDoc = tipoDocumentoActual();
  const dni = document.getElementById("regDni");
  const reqSpan = document.getElementById("regDniReq");
  if (!dni) return;

  const esSinDoc = tipoDoc === "Sin Documento";
  const esDni = tipoDoc === "DNI";
  dni.disabled = esSinDoc;
  dni.maxLength = esDni ? 8 : 20;
  if (esDni) {
    dni.setAttribute("pattern", "[0-9]{8}");
    dni.setAttribute("inputmode", "numeric");
    dni.setAttribute("data-tipo", "dni");
    dni.value = dni.value.replace(/\D/g, "").slice(0, 8);
  } else {
    dni.removeAttribute("pattern");
    dni.removeAttribute("data-tipo");
    if (!esSinDoc) dni.setAttribute("inputmode", "text");
  }
  if (reqSpan) reqSpan.style.display = esSinDoc ? "none" : "";

  if (esSinDoc) {
    dni.value = "";
    dni.placeholder = "No aplica (Sin Documento)";
    dni.removeAttribute("required");
    marcarCampo(dni, false);
  } else {
    dni.placeholder = tipoDoc === "DNI" ? "DNI de 8 dígitos" : "N° de documento";
    dni.setAttribute("required", "");
  }
}

// La modalidad de atencion (fija o itinerante) solo existe en el servicio
// educativo: la pide la ficha de Casita del Saber y no la de Desayuno ni la
// de Lonchera. Si no hay Casita marcada, el control se cierra.
function estrategiasMarcadas() {
  const control = window.PDI?.EstrategiaMultiSelect;
  if (!control?.getValues) return [];
  const valores = control.getValues("regEstrategia");
  return Array.isArray(valores) ? valores : [];
}

function esCasita() {
  return estrategiasMarcadas().some((e) => String(e).includes("Casita del Saber"));
}

function avisoAtencion() {
  if (!esCasita()) return "";
  if (!valorDe("regTipoAtencion")) return "Falta la modalidad de atención de Casita";
  return "";
}

function refrescarAtencion() {
  const select = document.getElementById("regTipoAtencion");
  if (!select) return;
  select.disabled = !esCasita();
}

/** Calcula la cantidad de años cumplidos a partir de una fecha YYYY-MM-DD local. */
export function calcularAniosDesdeFecha(fechaStr) {
  if (!fechaStr) return null;
  const partes = String(fechaStr).split("-").map(Number);
  if (partes.length < 3 || isNaN(partes[0])) return null;
  const [anio, mes, dia] = partes;
  const nacimiento = new Date(anio, mes - 1, dia);
  if (isNaN(nacimiento.getTime())) return null;

  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  if (nacimiento > hoy) return null;

  let anios = hoy.getFullYear() - nacimiento.getFullYear();
  const cumpleEsteAnio =
    hoy.getMonth() > nacimiento.getMonth() ||
    (hoy.getMonth() === nacimiento.getMonth() && hoy.getDate() >= nacimiento.getDate());
  if (!cumpleEsteAnio) anios--;
  return anios >= 0 ? anios : 0;
}

/**
 * Aplica las reglas canónicas del Programa Infancia Saludable:
 * 1. Desayuno Infantil y Lonchera Infantil: Exclusivo de 3 a 12 años cumplidos.
 * 2. Casita del Saber: Exclusivo de nivel Primaria (1.° a 6.° grado).
 * 3. Si ningún servicio resulta aplicable, muestra un aviso suave y no permite guardar.
 */
export function refrescarRestriccionesEstrategia() {
  const multi = window.PDI?.EstrategiaMultiSelect;
  if (!multi?.setOptionDisabled) return;

  const fechaNac = valorDe("regFechaNacimiento");
  const anios = calcularAniosDesdeFecha(fechaNac);

  // 1. Restricción de Desayuno y Lonchera por edad (3 a 12 años)
  if (anios !== null) {
    const fueraDeEdad = anios < 3 || anios > 12;
    const razonEdad = fueraDeEdad
      ? `Disponible solo para niños y niñas de 3 a 12 años (edad calculada: ${anios} ${anios === 1 ? 'año' : 'años'})`
      : "";
    multi.setOptionDisabled("regEstrategia", "Desayuno Infantil", fueraDeEdad, razonEdad);
    multi.setOptionDisabled("regEstrategia", "Lonchera Infantil", fueraDeEdad, razonEdad);
  } else {
    // Si aún no ingresa fecha, no inhabilitamos preventivamente por edad
    multi.setOptionDisabled("regEstrategia", "Desayuno Infantil", false);
    multi.setOptionDisabled("regEstrategia", "Lonchera Infantil", false);
  }

  // 2. Restricción de Casita del Saber por nivel educativo (solo Primaria)
  const nivel = valorDe("regNivelEducativo");
  const noEsPrimaria = nivel ? nivel !== "Primaria" : false;
  const razonCasita = noEsPrimaria
    ? `Casita del Saber es refuerzo escolar exclusivo para nivel Primaria (nivel actual: ${nivel || "No asignado"})`
    : "";
  multi.setOptionDisabled("regEstrategia", "Casita del Saber", noEsPrimaria, razonCasita);

  // 3. Aviso contextual si ninguna estrategia de atención directa es elegible
  const callout = document.getElementById("regAvisoBloqueoEstrategias");
  if (callout) {
    const sinEdad = anios !== null && (anios < 3 || anios > 12);
    const sinNivel = noEsPrimaria;
    const sinServiciosPosibles = sinEdad && sinNivel;

    callout.style.display = sinServiciosPosibles ? "flex" : "none";
    if (sinServiciosPosibles) {
      callout.innerHTML = `
        <span class="ficha-aviso-icon" aria-hidden="true">i</span>
        <div class="ficha-aviso-cuerpo">
          <strong>Sin servicios directos disponibles:</strong> El usuario (${anios} años, nivel ${nivel || "N.A."}) no cumple los criterios de edad (3 a 12 años) ni escolaridad (Primaria) para Desayuno, Lonchera o Casita del Saber. Para atención prioritaria o protección familiar, canalice mediante <em>Solicitud de Caso Social (ASP)</em>.
        </div>
      `;
    }
  }
}

/** Sin Documento no exige número; DNI exige ocho dígitos; el resto, que haya número. */
function documentoInvalido() {
  const tipo = tipoDocumentoActual();
  if (tipo === "Sin Documento") return false;
  const valor = valorDe("regDni");
  if (!valor) return true;
  if (tipo === "DNI") return !validarTipo("dni", valor);
  return false;
}

function avisoDocumento() {
  if (tipoDocumentoActual() === "Sin Documento") return "";
  if (!valorDe("regDni")) return "Documento de identidad";
  if (tipoDocumentoActual() === "DNI") {
    return "Documento del usuario (DNI de 8 dígitos)";
  }
  return "";
}

/** La firma puede ser dibujada o subida como imagen: en los dos casos queda pintada en el canvas. */
function hayFirma() {
  // El helper sabe si se dibujo sin leer un solo pixel: recorrer el canvas
  // entero en cada tecla costaba milisegundos y no cambiaba el resultado.
  const helper = window.PDI?.BeneficiarioController?.signatureCanvasHelper;
  if (helper && typeof helper.hasSignature === "function") {
    return helper.hasSignature();
  }

  // Sin helper (antes de abrir la ficha) se mira el canvas una vez.
  const canvas = document.getElementById("canvasSignature");
  if (!canvas || !canvas.width || !canvas.height) return false;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    const pixeles = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    // Se mira un punto de cada 16: alcanza para saber si hay tinta y no
    // cuesta leer el canvas entero en cada tecla.
    for (let i = 3; i < pixeles.length; i += 64) {
      if (pixeles[i] !== 0) return true;
    }
  } catch (e) {
    return false;
  }
  return false;
}

/** Devuelve que falta para poder guardar la ficha. */
export function evaluarFicha() {
  const faltantes = [];

  // Un campo puede estar vacio (falta) o lleno pero con el tipo equivocado
  // (por ejemplo un DNI de siete digitos): las dos cosas impiden guardar.
  const comprobar = (campo) => {
    if (campo.id === "regDni") {
      if (documentoInvalido()) faltantes.push(avisoDocumento());
      return;
    }
    if (campo.id === "regAlergiaDescripcion") {
      const falta = avisoAlergia();
      if (falta) faltantes.push(falta);
      return;
    }
    if (campo.id === "regTipoAtencion") {
      const falta = avisoAtencion();
      if (falta) faltantes.push(falta);
      return;
    }
    const valor = valorDe(campo.id);
    if (!valor) {
      faltantes.push(campo.etiqueta);
      return;
    }
    if (campo.tipo && !validarTipo(campo.tipo, valor)) {
      faltantes.push(`${campo.etiqueta} (${etiquetaTipo(campo.tipo)})`);
    }
  };

  OBLIGATORIOS.forEach(comprobar);

  // Una fecha futura dejaba la edad vacia y, sin este control, la ficha se
  // daba por completa igual.
  const fechaNacimiento = valorDe("regFechaNacimiento");
  if (fechaNacimiento) {
    const fecha = new Date(`${fechaNacimiento}T00:00:00`);
    const hoy = new Date();
    hoy.setHours(23, 59, 59, 999);
    if (Number.isNaN(fecha.getTime())) {
      faltantes.push("Fecha de nacimiento (fecha invalida)");
    } else if (fecha > hoy) {
      faltantes.push("Fecha de nacimiento (no puede ser futura)");
    } else if (fecha.getFullYear() < 1900) {
      faltantes.push("Fecha de nacimiento (revisa el año)");
    }
  }

  // Persona Autorizada 2: si se usa, se completa entera.
  if (PERSONA_2.some((campo) => valorDe(campo.id))) {
    PERSONA_2.forEach(comprobar);
  }

  const aniosCalculados = calcularAniosDesdeFecha(fechaNacimiento);
  const nivelActual = valorDe("regNivelEducativo");
  const sinEdad = aniosCalculados !== null && (aniosCalculados < 3 || aniosCalculados > 12);
  const sinNivel = nivelActual ? nivelActual !== "Primaria" : false;

  if (sinEdad && sinNivel) {
    faltantes.push("Perfil fuera de rango para atención directa");
  } else if (!window.PDI?.EstrategiaMultiSelect?.getValues("regEstrategia")?.length) {
    faltantes.push("Estrategia asignada");
  }

  if (!hayFirma()) {
    faltantes.push("Firma del apoderado");
  }

  return { listo: faltantes.length === 0, faltantes };
}

/**
 * Lo que se anuncia no es lo que se ve: el texto visible cambia con cada
 * tecla y un lector de pantalla no puede leer esa rafaga. La region viva
 * recibe solo avisos concretos (campo que quedo mal, ficha que ya se puede
 * guardar).
 */
function anunciar(texto) {
  const region = document.getElementById("fichaEstadoAnuncio");
  if (!region || !texto) return;
  // Se vacia antes para que el lector repita el aviso aunque sea el mismo.
  region.textContent = "";
  window.setTimeout(() => {
    region.textContent = texto;
  }, 20);
}

// Sirve para avisar una sola vez cuando la ficha pasa a estar completa.
let estabaListo = null;

/** Pinta el estado: el boton se habilita solo cuando no falta nada. */
export function refrescarEstadoFicha(pedidoDeAnuncio = false) {
  const boton = document.getElementById("btnGuardarFicha");
  const estado = document.getElementById("fichaEstadoDatos");
  if (!boton) return;

  // Sincroniza restricciones de negocio (edad y nivel escolar)
  refrescarRestriccionesEstrategia();

  const { listo, faltantes } = evaluarFicha();
  boton.disabled = !listo;
  // Sincroniza campos condicionales y dependientes
  refrescarDocumento();
  refrescarAlergias();
  refrescarAtencion();

  let resumen = "";
  if (estado) {
    if (listo) {
      estado.innerHTML = `<span class="ficha-estado-pill is-ready">${iconHtml("accion.confirmar", { size: 14 })}<span>Ficha lista para guardar</span></span>`;
      estado.classList.remove("ficha-estado--faltan");
      estado.classList.add("ficha-estado--listo");
      resumen = "Ficha lista para guardar";
    } else {
      let textoDetalle = "";
      if (faltantes.length > 3) {
        textoDetalle = "Campos obligatorios pendientes";
      } else {
        textoDetalle = `Pendiente: ${faltantes.join(", ")}`;
      }
      estado.innerHTML = `<span class="ficha-estado-pill"><span class="ficha-estado-dot"></span><span class="ficha-estado-count">${faltantes.length} pendientes</span><span class="ficha-estado-text">${textoDetalle}</span></span>`;
      estado.classList.add("ficha-estado--faltan");
      estado.classList.remove("ficha-estado--listo");
      resumen = `Faltan ${faltantes.length} datos por completar`;
    }
    resumen = estado.textContent;
  }

  const cambio = estabaListo !== null && estabaListo !== listo;
  estabaListo = listo;

  if (!pedidoDeAnuncio && !cambio) return;
  if (listo) {
    anunciar("Todo listo. Ya se puede guardar la ficha.");
  } else {
    anunciar(`Todavía no se puede guardar. ${resumen}`);
  }
}

/** Abre o cierra el panel de la Persona Autorizada 2. */
export function alternarPersona2(forzar) {
  const cuerpo = document.getElementById("cuerpoRetiro2");
  const boton = document.getElementById("btnToggleRetiro2");
  if (!cuerpo) return;
  const abrir = forzar === undefined ? cuerpo.hidden : !!forzar;
  cuerpo.hidden = !abrir;
  if (boton) {
    boton.setAttribute("aria-expanded", abrir ? "true" : "false");
    boton.style.display = abrir ? "none" : "";
  }
}

/** Quita la Persona Autorizada 2, limpia sus campos y colapsa la seccion. */
export function quitarPersona2() {
  PERSONA_2.forEach((campo) => {
    const el = document.getElementById(campo.id);
    if (el) {
      el.value = "";
      marcarCampo(el, false);
    }
  });
  const preview = document.getElementById("regFotoRetiro2Preview");
  const fileInput = document.getElementById("regFotoRetiro2Input");
  if (fileInput) fileInput.value = "";
  if (preview) {
    preview.innerHTML = `
      <div class="ficha-photo-icon-wrap ficha-photo-icon-wrap--sm">
        ${iconHtml("accion.foto", { size: 15 })}
      </div>
      <span class="ficha-photo-title">Foto P2</span>
    `;
  }
  if (window.PDI?.BeneficiarioController) {
    window.PDI.BeneficiarioController.tempFotoRetiro2 = null;
  }
  alternarPersona2(false);
  refrescarEstadoFicha();
}

/** Marca o desmarca un campo como invalido para lectores y para el borde rojo. */
function marcarCampo(el, invalido) {
  if (!el || el.nodeType !== 1 || !el.id) return;
  if (invalido) el.setAttribute("aria-invalid", "true");
  else el.removeAttribute("aria-invalid");
}

/** Al escribir, la marca roja desaparece en cuanto el dato queda bien. */
function limpiarMarcaDeCampo(el) {
  if (!el || !el.id || el.getAttribute("aria-invalid") !== "true") return;
  const campo = [...OBLIGATORIOS, ...PERSONA_2].find((item) => item.id === el.id);
  if (!campo) return;
  const valor = valorDe(campo.id);
  const sigueMal = campo.id === "regDni"
    ? documentoInvalido()
    : (!valor || (campo.tipo && !validarTipo(campo.tipo, valor)));
  if (!sigueMal) marcarCampo(el, false);
}

/**
 * El croquis se carga solo cuando alguien lo pide. Al abrir la ficha el
 * iframe de Google no recibe el domicilio del usuario: ese dato es suyo y
 * no tiene por que salir a un tercero sin una decision explicita.
 */
export function iniciarCroquis() {
  const boton = document.getElementById("btnCargarCroquis");
  const iframe = document.getElementById("regGoogleMapIframe");
  const capa = document.getElementById("regMapaActivar");
  if (!boton || !iframe) return;
  if (boton.dataset.croquisListo === "1") return;
  boton.dataset.croquisListo = "1";

  boton.addEventListener("click", () => {
    const url = iframe.dataset.src;
    if (!url) return;
    iframe.dataset.mapaAutorizado = "1";
    iframe.src = url;
    if (capa) capa.hidden = true;
  });
}

/**
 * La fachada ya cargada se abre en el visor; vacia, abre el selector de
 * archivo. Dentro del visor se puede actualizar o quitar sin salir de la
 * ficha. Idempotente: con las transiciones de Astro el marcado se repinta.
 */
export function iniciarVisorFachada() {
  const preview = document.getElementById("regFachadaPreview");
  const input = document.getElementById("regFotoFachadaInput");
  const dialogo = document.getElementById("croquisFotoDialog");
  const imagen = document.getElementById("croquisFotoDialogImg");
  if (!preview || !input || !dialogo || !imagen) return;
  if (preview.dataset.visorFachada === "1") return;
  preview.dataset.visorFachada = "1";

  const abrir = () => {
    const foto = preview.querySelector("img");
    if (!foto) {
      input.click();
      return;
    }
    imagen.src = foto.currentSrc || foto.src;
    imagen.alt = "Foto de la fachada de la vivienda";
    if (!dialogo.open) dialogo.showModal();
  };

  preview.addEventListener("click", abrir);
  preview.addEventListener("keydown", (evento) => {
    if (evento.key !== "Enter" && evento.key !== " ") return;
    if (evento.altKey || evento.ctrlKey || evento.metaKey) return;
    evento.preventDefault();
    abrir();
  });

  document.getElementById("btnCerrarCroquisFoto")?.addEventListener("click", () => {
    dialogo.close();
  });

  document.getElementById("btnActualizarCroquisFoto")?.addEventListener("click", () => {
    dialogo.close();
    input.click();
  });

  document.getElementById("btnQuitarCroquisFoto")?.addEventListener("click", () => {
    dialogo.close();
    window.PDI?.BeneficiarioController?.quitarFotoFachada?.();
    preview.focus({ preventScroll: true });
  });

  // El clic en el velo cierra; el clic dentro de la caja no.
  dialogo.addEventListener("click", (evento) => {
    if (evento.target === dialogo) dialogo.close();
  });
}

/**
 * La exoneración y el seguro no tienen un valor correcto por defecto: el
 * primero del catálogo (100% / SIS) se guardaba aunque nadie lo eligiera.
 * Se antepone una opción vacía para que la ficha los exija de verdad.
 */
function prepararSelectsSinValorPorDefecto() {
  const agregar = (id, texto) => {
    const select = document.getElementById(id);
    if (!select || select.querySelector('option[value=""]')) return;
    const opcion = document.createElement("option");
    opcion.value = "";
    opcion.textContent = texto;
    opcion.disabled = true;
    opcion.defaultSelected = true;
    opcion.selected = true;
    select.insertBefore(opcion, select.firstChild);
  };
  agregar("regExoneracion", "Seleccione la exoneración");
  agregar("regSeguro", "Seleccione el seguro");
}

/**
 * Conecta los eventos que cambian el estado de la ficha.
 */
export function iniciarFicha() {
  const form = document.getElementById("formNuevoUsuario");
  if (!form) return;
  prepararSelectsSinValorPorDefecto();
  // Idempotente: con las transiciones de Astro el script puede pedir la
  // conexion dos veces sobre el mismo formulario.
  if (form.dataset.fichaIniciada === "1") return;
  form.dataset.fichaIniciada = "1";

  // Las funciones reciben el evento como argumento: si se pasan tal cual,
  // el evento cuenta como "pedido de anuncio" y se anunciaria en cada tecla.
  form.addEventListener("input", () => {
    refrescarEstadoFicha();
    limpiarMarcaDeCampo(document.activeElement);
  });
  form.addEventListener("change", () => refrescarEstadoFicha());

  // El selector de estrategias avisa con un evento propio (no es un input):
  // cuando se marca Casita del Saber, la modalidad de atencion se abre; cuando
  // se quita, se cierra y el dato deja de contar.
  form.addEventListener("pdi:estrategia-change", () => refrescarEstadoFicha());

  // El desplegable nativo abre hacia arriba cuando el campo queda al final
  // de la ventana: la lista tapaba el formulario y habia que cerrarla a
  // ciegas. Centrando el campo al recibir el foco hay sitio debajo y la
  // lista baja, que es lo que se espera de un menu.
  form.addEventListener("focusin", (evento) => {
    const el = evento.target;
    if (el && el.tagName === "SELECT") {
      el.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
    }
  });

  // Al salir de un campo se dice que quedo mal, una sola vez. Mientras se
  // escribe no se interrumpe: el aviso espera a que la persona termine.
  form.addEventListener("focusout", (evento) => {
    const el = evento.target;
    if (!el || !el.id) return;
    const campo = [...OBLIGATORIOS, ...PERSONA_2].find((item) => item.id === el.id);
    if (!campo) return;

    if (campo.id === "regDni") {
      if (documentoInvalido()) {
        marcarCampo(el, true);
        anunciar(avisoDocumento());
      } else {
        marcarCampo(el, false);
      }
      return;
    }
    const valor = valorDe(campo.id);
    if (!valor) {
      marcarCampo(el, false);
      return;
    }
    if (campo.tipo && !validarTipo(campo.tipo, valor)) {
      marcarCampo(el, true);
      anunciar(`${campo.etiqueta}: ${etiquetaTipo(campo.tipo)}`);
      return;
    }
    marcarCampo(el, false);
  });

  // La estrategia se marca con casillas: no dispara input del formulario.
  form.addEventListener("pdi:estrategia-change", () => refrescarEstadoFicha());

  // La firma se dibuja en un canvas: tampoco dispara input.
  const canvas = document.getElementById("canvasSignature");
  ["pointerup", "mouseup", "touchend"].forEach((evento) => {
    canvas?.addEventListener(evento, () => refrescarEstadoFicha());
  });
  document.getElementById("inputUploadFirma")?.addEventListener("change", () => refrescarEstadoFicha());

  // Limpiar la firma la quita: el estado tiene que volver a decir que falta.
  document.getElementById("btnLimpiarFirma")?.addEventListener("click", () => refrescarEstadoFicha());

  const botonRetiro2 = document.getElementById("btnToggleRetiro2");
  botonRetiro2?.addEventListener("click", () => alternarPersona2(true));

  const botonQuitarRetiro2 = document.getElementById("btnQuitarRetiro2");
  botonQuitarRetiro2?.addEventListener("click", () => quitarPersona2());

  // Conmutador condicional de alergias (Botones táctiles y reactivos)
  document.getElementById("btnAlergiaNo")?.addEventListener("click", () => setTieneAlergias(false));
  document.getElementById("btnAlergiaSi")?.addEventListener("click", () => setTieneAlergias(true));

  // Selector de documento: deshabilita DNI si es 'Sin Documento'
  document.getElementById("regTipoDocumento")?.addEventListener("change", () => {
    refrescarDocumento();
    refrescarEstadoFicha();
  });

  refrescarDocumento();
  refrescarAlergias();
  refrescarEstadoFicha();
}

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.Ficha = { evaluarFicha, refrescarEstadoFicha, alternarPersona2, quitarPersona2, setTieneAlergias, iniciarFicha, iniciarCroquis, iniciarVisorFachada };
}
