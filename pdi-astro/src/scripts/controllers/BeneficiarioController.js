import { iconHtml } from '../../data/iconos.js';
// Controlador: Alta y edicion de usuarios beneficiarios
// Maneja el 100% de los campos normativos de inscripción PDI
import { BeneficiarioModel } from '../models/BeneficiarioModel.js';
import { CasoSocialModel } from '../models/CasoSocialModel.js';
import { AuditModel } from '../models/AuditModel.js';
import { BeneficiariosView } from '../views/BeneficiariosView.js';
import { ModalView } from '../views/ModalView.js';
import { ToastView } from '../views/ToastView.js';
import { AnimationEngine } from '../utils/AnimationEngine.js';
import { CanvasHelper } from '../utils/CanvasHelper.js';
import { SEDES_OPERATIVAS } from '../../data/opcionesBeneficiario.js';
import { distritoDeSede, resumenAlergias } from '../core/catalogos.js';
import { actorLocal } from '../core/db.js';

import { escapar } from "../utils/HtmlHelper.js";;
import { marcarError } from "../utils/FieldError.js";
import { comprimirImagen } from "../utils/ImagenHelper.js";

const CAMPOS_FOTO = {
  usuario: 'tempFotoUsuario',
  apoderado: 'tempFotoApoderado',
  retiro1: 'tempFotoRetiro1',
  retiro2: 'tempFotoRetiro2',
  fachada: 'tempFotoFachada',
};

export const BeneficiarioController = {
  signatureCanvasHelper: null,
  _fotoTokens: {},
  tempFotoUsuario: null,
  tempFotoApoderado: null,
  tempFotoRetiro1: null,
  tempFotoRetiro2: null,
  tempFotoFachada: null,
  tempCoords: null,
  debounceMapTimer: null,

  initSignature() {
    const helper = CanvasHelper.init("canvasSignature");
    this.signatureCanvasHelper = helper;
    helper?.resize?.();
    return helper;
  },

  clearSignature() {
    if (this.signatureCanvasHelper) {
      this.signatureCanvasHelper.clear();
    }
  },

  handleAddressDebounce(context = 'reg') {
    if (this.debounceMapTimer) {
      clearTimeout(this.debounceMapTimer);
    }

    const indicator = document.getElementById(context === 'reg' ? 'regMapLoadingIndicator' : 'expMapLoadingIndicator');
    if (indicator) indicator.style.display = 'flex';

    this.debounceMapTimer = setTimeout(() => {
      this.updateMapPreview(context);
    }, 2000);
  },

  /**
   * Vista previa del croquis a partir de la direccion escrita.
   *
   * El croquis es donde vive el usuario; la sede es la asignacion operativa
   * (que local del PDI lo atiende). Son dos cosas distintas. Antes esta
   * funcion sacaba el distrito del desplegable de sede, asi que cambiar de
   * sede movia el mapa a otro distrito. Ahora el mapa sale solo de la
   * direccion.
   */
  updateMapPreview(context = 'reg') {
    const dirInput = document.getElementById(context === 'reg' ? 'regDireccion' : 'expDireccion');
    const iframe = document.getElementById(context === 'reg' ? 'regGoogleMapIframe' : 'expGoogleMapIframe');
    const indicator = document.getElementById(context === 'reg' ? 'regMapLoadingIndicator' : 'expMapLoadingIndicator');

    if (!iframe) return;

    // Con GPS ya hay una ubicacion exacta: una busqueda aproximada de la
    // direccion solo la empeoraria.
    if (this.tempCoords) {
      if (indicator) indicator.style.display = 'none';
      return;
    }

    const direccion = dirInput ? dirInput.value.trim() : "";
    if (!direccion) {
      // Sin direccion no hay nada que buscar: se deja el mapa como esta.
      if (indicator) indicator.style.display = 'none';
      return;
    }

    const searchQuery = encodeURIComponent(`${direccion}, Lima, Peru`);
    const url = `https://maps.google.com/maps?q=${searchQuery}&t=&z=16&ie=UTF8&iwloc=&output=embed`;

    if (context === 'reg') {
      // En la ficha el croquis espera a que alguien pulse "Ver croquis": el
      // domicilio del usuario no se manda a Google solo por escribir.
      iframe.dataset.src = url;
      if (iframe.dataset.mapaAutorizado === '1') iframe.src = url;
    } else {
      iframe.src = url;
    }

    // Actualizar enlace de navegación si está en expediente
    const navLink = document.getElementById("expLinkGoogleMapsNav");
    if (navLink) {
      navLink.href = `https://www.google.com/maps/dir/?api=1&destination=${searchQuery}`;
      navLink.removeAttribute("aria-disabled");
    }

    if (indicator) indicator.style.display = 'none';
  },

  capturarGps(context = 'reg') {
    const toast = window.PDI?.ToastView || ToastView;
    if (!navigator.geolocation) {
      if (toast) toast.show("GPS no soportado", "Su navegador no soporta geolocalización satelital.", "warning");
      return;
    }

    const indicator = document.getElementById(context === 'reg' ? 'regMapLoadingIndicator' : 'expMapLoadingIndicator');
    if (indicator) indicator.style.display = 'flex';

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        this.tempCoords = { lat, lng };

        const iframe = document.getElementById(context === 'reg' ? 'regGoogleMapIframe' : 'expGoogleMapIframe');
        if (iframe) {
          const url = `https://maps.google.com/maps?q=${lat},${lng}&t=&z=17&ie=UTF8&iwloc=&output=embed`;
          if (context === 'reg') {
            // Pedir el GPS es una decision explicita: ya se puede mostrar.
            iframe.dataset.src = url;
            iframe.dataset.mapaAutorizado = '1';
            const capa = document.getElementById('regMapaActivar');
            if (capa) capa.hidden = true;
          }
          iframe.src = url;
        }

        const navLink = document.getElementById("expLinkGoogleMapsNav");
        if (navLink) {
          navLink.href = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
          navLink.removeAttribute("aria-disabled");
        }

        if (indicator) indicator.style.display = 'none';

      },
      (error) => {
        if (indicator) indicator.style.display = 'none';
        if (toast) toast.show("Aviso de GPS", "No se pudo obtener la señal satelital directa. Se utilizará la dirección escrita.", "info");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  },

  async handleFotoUpload(input, previewId, roleKey) {
    const file = input?.files?.[0];
    if (!file) return;
    const token = (this._fotoTokens[roleKey] = (this._fotoTokens[roleKey] || 0) + 1);
    const preset = roleKey === 'fachada' ? 'fachada' : 'perfil';
    let base64;
    try {
      base64 = await comprimirImagen(file, preset);
    } catch (err) {
      if (input) input.value = "";
      ToastView.show("Imagen no válida", err?.message || "No se pudo procesar la imagen.", "error");
      return;
    }
    if (this._fotoTokens[roleKey] !== token) return;

    const imgHtml = `<img src="${escapar(base64)}" style="width:100%; height:100%; object-fit:cover; border-radius:6px;" alt="Foto">`;
    const previewEl = document.getElementById(previewId);
    if (previewEl) previewEl.innerHTML = imgHtml;

    const prop = CAMPOS_FOTO[roleKey];
    if (prop) this[prop] = base64;

    if (roleKey === 'apoderado') {
      const checkMismo = document.getElementById("checkMismoApoderado1");
      if (checkMismo && checkMismo.checked) {
        this.tempFotoRetiro1 = base64;
        const p1Preview = document.getElementById("regFotoRetiro1Preview");
        if (p1Preview) p1Preview.innerHTML = imgHtml;
      }
    }
  },

  _fachadaVacia() {
    return `
      <div class="croquis-fachada-placeholder ficha-photo-preview">
        <div class="ficha-photo-icon-wrap">${iconHtml("nav.inicio", { size: 20 })}</div>
        <span class="ficha-photo-title">Foto Fachada</span>
        <span class="ficha-photo-hint">Opcional en visita</span>
      </div>
    `;
  },

  quitarFotoFachada() {
    this._fotoTokens.fachada = (this._fotoTokens.fachada || 0) + 1;
    this.tempFotoFachada = null;
    const input = document.getElementById("regFotoFachadaInput");
    if (input) input.value = "";
    const caja = document.getElementById("regFachadaPreview");
    if (caja) caja.innerHTML = this._fachadaVacia();
  },

  resetPhotos() {
    Object.keys(CAMPOS_FOTO).forEach((k) => {
      this._fotoTokens[k] = (this._fotoTokens[k] || 0) + 1;
    });
    this.tempFotoUsuario = null;
    this.tempFotoApoderado = null;
    this.tempFotoRetiro1 = null;
    this.tempFotoRetiro2 = null;
    this.tempFotoFachada = null;
    this.tempCoords = null;

    this.quitarFotoFachada();

    const resetBox = (id, label) => {
      const el = document.getElementById(id);
      if (el) {
        el.innerHTML = `
          ${iconHtml("accion.foto", { size: 22 })}
          <span style="font-size:9.5px; font-weight:600; color:var(--text-muted);">${escapar(label)}</span>
        `;
      }
    };

    resetBox("regFotoUsuarioPreview", "Foto Usuario");
    resetBox("regFotoApoderadoPreview", "Foto Apoderado");
    resetBox("regFotoRetiro1Preview", "Foto P1");
    resetBox("regFotoRetiro2Preview", "Foto P2");

    const ids = ["regFotoUsuarioInput", "regFotoApoderadoInput", "regFotoRetiro1Input", "regFotoRetiro2Input", "regFotoFachadaInput"];
    ids.forEach(i => {
      const input = document.getElementById(i);
      if (input) input.value = "";
    });

    const box1 = document.getElementById("boxFotoRetiro1");
    if (box1) {
      box1.style.pointerEvents = "auto";
      box1.style.opacity = "1";
    }
  },

  loadSignatureFile(file) {
    if (this.signatureCanvasHelper && file) {
      this.signatureCanvasHelper.loadFromImage(file, () => {
        // La firma subida tambien cuenta: el boton de guardar tiene que
        // enterarse sin esperar a que se toque otro campo.
        window.PDI?.Ficha?.refrescarEstadoFicha?.();
      });
    }
  },

  cambiarModalidadRetiro(tipo) {
    const hidden = document.getElementById("checkModalidadRetiro");
    const btnAcomp = document.getElementById("btnRetiroAcompanado");
    const btnSolo = document.getElementById("btnRetiroSolo");
    const contenedor = document.getElementById("contenedorPersonasRetiro");
    const avisoSolo = document.getElementById("avisoRetiroSolo");

    if (hidden) hidden.value = tipo;

    if (tipo === "solo") {
      if (btnSolo) {
        btnSolo.style.background = "var(--accent)";
        btnSolo.style.color = "var(--accent-contrast)";
      }
      if (btnAcomp) {
        btnAcomp.style.background = "transparent";
        btnAcomp.style.color = "var(--text-muted)";
      }
      if (contenedor) contenedor.style.display = "none";
      if (avisoSolo) avisoSolo.style.display = "block";
      const req1 = document.getElementById("regRetiroNombre1");
      if (req1) req1.removeAttribute("required");
    } else {
      if (btnAcomp) {
        btnAcomp.style.background = "var(--accent)";
        btnAcomp.style.color = "var(--accent-contrast)";
      }
      if (btnSolo) {
        btnSolo.style.background = "transparent";
        btnSolo.style.color = "var(--text-muted)";
      }
      if (contenedor) contenedor.style.display = "block";
      if (avisoSolo) avisoSolo.style.display = "none";
      const req1 = document.getElementById("regRetiroNombre1");
      if (req1) req1.setAttribute("required", "required");
    }
  },

  cambiarPersonaInscribe(tipo) {
    const hidden = document.getElementById("checkInscribeMismo");
    const btnMismo = document.getElementById("btnInscribeMismo");
    const btnOtro = document.getElementById("btnInscribeOtro");
    const detalle = document.getElementById("inscribeCamposDetalle");
    if (hidden) hidden.value = tipo === "otro" ? "no" : "si";

    if (tipo === "otro") {
      if (btnOtro) {
        btnOtro.style.background = "var(--accent)";
        btnOtro.style.color = "var(--accent-contrast)";
      }
      if (btnMismo) {
        btnMismo.style.background = "transparent";
        btnMismo.style.color = "var(--text-muted)";
      }
      if (detalle) detalle.style.display = "block";
    } else {
      if (btnMismo) {
        btnMismo.style.background = "var(--accent)";
        btnMismo.style.color = "var(--accent-contrast)";
      }
      if (btnOtro) {
        btnOtro.style.background = "transparent";
        btnOtro.style.color = "var(--text-muted)";
      }
      if (detalle) detalle.style.display = "none";
    }
  },

  syncMismoApoderado(checked) {
    const getVal = (id) => document.getElementById(id)?.value || "";
    const nombre1 = document.getElementById("regRetiroNombre1");
    const dni1 = document.getElementById("regRetiroDni1");
    const parentesco1 = document.getElementById("regRetiroParentesco1");
    const tel1 = document.getElementById("regRetiroTel1");
    const p1Preview = document.getElementById("regFotoRetiro1Preview");
    const box1 = document.getElementById("boxFotoRetiro1");

    if (checked) {
      if (nombre1) {
        nombre1.value = getVal("regApoderado");
        nombre1.readOnly = true;
        nombre1.style.background = "var(--surface-hover)";
        nombre1.style.color = "var(--text-muted)";
      }
      if (dni1) {
        dni1.value = getVal("regApoderadoDni");
        dni1.readOnly = true;
        dni1.style.background = "var(--surface-hover)";
        dni1.style.color = "var(--text-muted)";
      }
      if (parentesco1) {
        parentesco1.value = getVal("regParentesco") || "Madre";
        parentesco1.disabled = true;
        parentesco1.style.background = "var(--surface-hover)";
        parentesco1.style.color = "var(--text-muted)";
      }
      if (tel1) {
        tel1.value = getVal("regTelefono");
        tel1.readOnly = true;
        tel1.style.background = "var(--surface-hover)";
        tel1.style.color = "var(--text-muted)";
      }
      if (this.tempFotoApoderado) {
        this.tempFotoRetiro1 = this.tempFotoApoderado;
        if (p1Preview) {
          p1Preview.innerHTML = `<img src="${escapar(this.tempFotoApoderado)}" style="width:100%; height:100%; object-fit:cover; border-radius:6px;" alt="Foto">`;
        }
      }
      if (box1) {
        box1.style.pointerEvents = "none";
        box1.style.opacity = "0.75";
      }
    } else {
      if (nombre1) {
        nombre1.readOnly = false;
        nombre1.style.background = "var(--surface-1)";
        nombre1.style.color = "var(--text-main)";
      }
      if (dni1) {
        dni1.readOnly = false;
        dni1.style.background = "var(--surface-1)";
        dni1.style.color = "var(--text-main)";
      }
      if (parentesco1) {
        parentesco1.disabled = false;
        parentesco1.style.background = "var(--surface-1)";
        parentesco1.style.color = "var(--text-main)";
      }
      if (tel1) {
        tel1.readOnly = false;
        tel1.style.background = "var(--surface-1)";
        tel1.style.color = "var(--text-main)";
      }
      if (box1) {
        box1.style.pointerEvents = "auto";
        box1.style.opacity = "1";
      }
    }
  },

  search(query) {
    const model = window.PDI?.BeneficiarioModel || BeneficiarioModel;
    const view = window.PDI?.BeneficiariosView || BeneficiariosView;
    const filtered = model.search(query);
    view.renderTable(filtered);
  },

  async saveNuevoUsuario(event, onComplete) {
    event.preventDefault();

    // El boton de guardar solo se habilita cuando no falta ningun dato. Si se
    // entra por el Enter en un campo el formulario se manda igual, asi que
    // aqui se corta el paso y se dice que falta.
    const ficha = window.PDI?.Ficha?.evaluarFicha?.();
    if (ficha && !ficha.listo) {
      ToastView.show(
        "Faltan datos",
        `Todavia falta: ${ficha.faltantes.slice(0, 3).join(", ")}.`,
        "warning"
      );
      window.PDI?.Ficha?.refrescarEstadoFicha?.();
      return;
    }

    const getVal = (id, fallback = "") => {
      const el = document.getElementById(id);
      return el ? el.value.trim() : fallback;
    };

    const getChecked = (id) => {
      const el = document.getElementById(id);
      return el ? el.checked : true;
    };

    const nombres = getVal("regNombres");
    const apellidos = getVal("regApellidos");
    const dni = getVal("regDni");
    const tipoDocumento = getVal("regTipoDocumento", "DNI");
    const fechaNacimiento = getVal("regFechaNacimiento");
    const edad = getVal("regEdad");
    const sexo = getVal("regSexo", "M");
    const direccion = getVal("regDireccion");
    const referencia = getVal("regReferencia");

    const distritoSedeVal = getVal("regDistritoSede") || getVal("regDistrito");
    const distSedeParts = distritoSedeVal.includes(" - ") ? distritoSedeVal.split(" - ") : distritoSedeVal.split(": ");
    const sede = distSedeParts[1] || SEDES_OPERATIVAS[0].nombre;
    const distrito = distSedeParts[0] || distritoDeSede(sede) || "Comas";

    const modalidad = getVal("regModalidad", "Comunitaria");
    // La estrategia se marca de a varias: se leen las casillas marcadas, no
    // un desplegable. La primera marcada es la principal.
    const estrategias = window.PDI?.EstrategiaMultiSelect?.getValues("regEstrategia") || [];
    const estrategia = estrategias.join(" + ");
    // La modalidad de atencion (fija o itinerante) solo la pide el servicio
    // educativo: la ficha A1 de Casita del Saber. En los demas servicios no
    // existe el dato, asi que no se escribe.
    const esCasita = estrategias.some((e) => String(e).includes("Casita del Saber"));
    const tipoAtencion = esCasita ? getVal("regTipoAtencion", "Atención fija") : "";
    const exoneracionAporte = getVal("regExoneracion");
    const facilitadora = getVal("regFacilitadora", "");
    const derivadoAsp = getChecked("regDerivadoAsp");

    const seguro = getVal("regSeguro");
    // El centro de salud y la I.E. no se inventan: si no se escriben, no se
    // guardan, y la institucion no se crea con un nombre de relleno.
    const centroSalud = getVal("regCentroSalud", "");
    // La alergia se captura como ficha: descripcion, tipo y gravedad. "Ninguna"
    // significa que no tiene y no genera ningun registro en la base.
    const alergiaDescripcion = getVal("regAlergiaDescripcion", "Ninguna");
    const alergiaTipo = getVal("regAlergiaTipo", "Ninguna");
    const alergiaSeveridad = getVal("regAlergiaSeveridad", "");
    const nivelEducativo = getVal("regNivelEducativo", "Inicial");
    // Sin valor por defecto: el grado se elige de la lista y no se inventa.
    const grado = getVal("regGrado");
    const colegio = getVal("regColegio", "");

    const apoderado = getVal("regApoderado");
    const apoderadoDni = getVal("regApoderadoDni");
    const parentesco = getVal("regParentesco", "Madre");
    const sexoApoderado = getVal("regSexoApoderado");
    const apoderadoEdad = getVal("regApoderadoEdad");
    const telefono = getVal("regTelefono");
    const telefonoAlt = getVal("regTelefonoAlt");

    if (apoderado && !sexoApoderado) {
      marcarError("regSexoApoderado", "Seleccione el sexo del apoderado para completar la ficha.");
      return;
    }

    const modalidadRetiro = getVal("checkModalidadRetiro", "acompanado");
    const saleSolo = modalidadRetiro === "solo";

    // Datos de Persona Autorizada 1 (Ficha A2)
    const retiroNombre1 = saleSolo ? "Sale solo(a)" : (getVal("regRetiroNombre1") || apoderado);
    const retiroDni1 = saleSolo ? "-" : (getVal("regRetiroDni1") || apoderadoDni);
    const retiroParentesco1 = saleSolo ? "Salida individual autorizada" : (getVal("regRetiroParentesco1") || parentesco);
    const retiroTel1 = saleSolo ? "-" : (getVal("regRetiroTel1") || telefono);

    // Datos de Persona Autorizada 2 (Opcional)
    const retiroNombre2 = getVal("regRetiroNombre2");
    const retiroDni2 = getVal("regRetiroDni2");
    const retiroParentesco2 = getVal("regRetiroParentesco2") || "Familiar";
    const retiroTel2 = getVal("regRetiroTel2");

    // Datos Ficha A1 Bloque 3: Persona que Inscribe (cuando difiere del apoderado)
    const inscribeMismo = getVal("checkInscribeMismo", "si") === "si";
    const inscribeNombre = inscribeMismo ? apoderado : (getVal("regInscribeNombre") || apoderado);
    const inscribeDni = inscribeMismo ? apoderadoDni : (getVal("regInscribeDni") || apoderadoDni);
    const inscribeParentesco = inscribeMismo ? parentesco : (getVal("regInscribeParentesco") || parentesco);
    const inscribeTelefono = inscribeMismo ? telefono : (getVal("regInscribeTelefono") || telefono);

    const consentimientos = {
      evaluacionSocial: getChecked("checkHistorialVida"),
      usoFotografia: getChecked("checkFotoVideo"),
      gestionDonaciones: getChecked("checkDonaciones"),
      flujoTransfronterizo: getChecked("checkTransfronterizo")
    };

    const toast = window.PDI?.ToastView || ToastView;

    // Guarda del informe de Beta Testing: el sistema calcula la edad, asi que
    // no se acepta una fecha de nacimiento futura ni invalida en el alta.
    if (fechaNacimiento) {
      const [anioReg, mesReg, diaReg] = fechaNacimiento.split("-").map(Number);
      const nacimientoReg = new Date(anioReg, mesReg - 1, diaReg);
      const hoyReg = new Date();
      hoyReg.setHours(0, 0, 0, 0);
      if (isNaN(nacimientoReg.getTime()) || nacimientoReg > hoyReg) {
        marcarError("regFechaNacimiento", "La fecha de nacimiento no puede ser posterior a hoy. Revise el dato e intente otra vez.");
        return;
      }
    }

    // Validación de firma digital (Ley 29733)
    if (this.signatureCanvasHelper && !this.signatureCanvasHelper.hasSignature()) {
      const bloqueFirma = document.querySelector(".ficha-signature-block");
      marcarError("canvasSignature", "El apoderado debe estampar o subir su firma para validar el Consentimiento Ley N.° 29733.", {
        contenedor: bloqueFirma,
        marca: bloqueFirma,
        foco: document.querySelector(".btn-upload-firma"),
      });
      return;
    }

    // La estrategia es obligatoria: sin al menos una marcada no hay inscripcion.
    if (!estrategias.length) {
      const est = document.getElementById("regEstrategia");
      marcarError(est, "Marque al menos una estrategia de intervencion para el usuario.", {
        contenedor: est,
        marca: est,
        foco: est?.querySelector(".estr-chip"),
      });
      return;
    }

    const bModel = window.PDI?.BeneficiarioModel || BeneficiarioModel;
    const list = bModel.getAll();
    const newId = list.length + 1;
    // Provisional: el correlativo oficial lo asigna la base y se corrige solo
    // cuando la escritura termina (formato 0001-IS2026 de la ficha A1).
    const correlativo = `${String(newId).padStart(4, "0")}-IS${new Date().getFullYear()}`;

    const padronRetiro = [];
    if (retiroNombre1) {
      padronRetiro.push({
        nombre: retiroNombre1,
        dni: retiroDni1,
        parentesco: retiroParentesco1,
        telefono: retiroTel1,
        fotoUrl: this.tempFotoRetiro1 || this.tempFotoApoderado || null
      });
    }
    if (retiroNombre2) {
      padronRetiro.push({
        nombre: retiroNombre2,
        dni: retiroDni2 || "Por validar",
        parentesco: retiroParentesco2,
        telefono: retiroTel2 || "-",
        fotoUrl: this.tempFotoRetiro2 || null
      });
    }
    if (padronRetiro.length === 0) {
      padronRetiro.push({
        nombre: apoderado,
        dni: apoderadoDni,
        parentesco: parentesco,
        telefono: telefono,
        fotoUrl: this.tempFotoApoderado || null
      });
    }

    const nuevoObj = {
      id: newId,
      codigo: correlativo,
      nombres,
      apellidos,
      dni,
      tipoDocumento,
      fotoUrl: this.tempFotoUsuario || null,
      fechaNacimiento: fechaNacimiento || "2022-01-01",
      edad: edad || "4 años",
      sexo,
      direccion: direccion || "Sector Local PDI",
      referencia: referencia || "-",
      distrito,
      sede,
      modalidad,
      estrategia,
      estrategias,
      exoneracionAporte,
      facilitadora,
      derivadoAsp,
      personaInscribe: {
        mismoApoderado: inscribeMismo,
        nombre: inscribeNombre,
        dni: inscribeDni,
        parentesco: inscribeParentesco,
        telefono: inscribeTelefono,
      },
      servicios: (() => {
        const s = new Set();
        const estLow = (estrategia || "").toLowerCase();
        if (estLow.includes("desayuno") || estLow.includes("lonchera") || estLow.includes("alimento") || estLow.includes("nutric") || estLow.includes("mixto")) {
          s.add("Desayuno Infantil");
        }
        if (estLow.includes("casita") || estLow.includes("educativ") || estLow.includes("acompañ") || estLow.includes("mixto")) {
          s.add("Casita del Saber");
        }
        if (estLow.includes("pastoral") || estLow.includes("social") || (exoneracionAporte && exoneracionAporte.includes("100%"))) {
          s.add("Área Social Pastoral");
        }
        if (s.size === 0) s.add("Desayuno Infantil");
        return Array.from(s);
      })(),
      tipoAtencion,
      seguro,
      centroSalud,
      alergias: resumenAlergias([{
        descripcion: alergiaDescripcion,
        tipo: alergiaTipo,
        severidad: alergiaSeveridad,
        activo: true,
      }]),
      alergia: {
        descripcion: alergiaDescripcion,
        tipo: alergiaTipo,
        severidad: alergiaSeveridad,
      },
      nivelEducativo,
      grado,
      colegio,
      apoderado,
      parentesco,
      sexoApoderado,
      apoderadoDni,
      apoderadoEdad: apoderadoEdad ? Number(apoderadoEdad) : null,
      telefono,
      telefonoAlt: telefonoAlt || "-",
      estado: "Activo",
      hb: null,
      peso: null,
      talla: null,
      anemia: "Sin tamizaje",
      // La canasta, la orientación y la vulnerabilidad no se deducen de la
      // exoneración: se registran en sus propias tablas y, si faltan, la ficha
      // las muestra como "No registrado".
      canastaEntregada: null,
      orientacionFamiliar: null,
      retiroAutorizado: saleSolo ? "Sale solo(a) (Salida autorizada)" : `${retiroNombre1} (${retiroParentesco1})`,
      retiroSolo: saleSolo,
      retiroPadron: saleSolo ? [] : padronRetiro,
      coordenadas: this.tempCoords || null,
      fotoFachada: this.tempFotoFachada || null,
      consentimientos,
      firmaDigital: true,
      vulnerabilidad: null
    };

    // El alta solo se cierra cuando la nube confirma. Mientras tanto el boton
    // queda bloqueado para que un doble clic no cree dos registros.
    if (this._guardandoAlta) return;
    this._guardandoAlta = true;
    const btnGuardar = document.getElementById("btnGuardarFicha");
    if (btnGuardar) btnGuardar.disabled = true;

    let creado = null;
    try {
      creado = await bModel.add(nuevoObj, actorLocal());
    } catch (error) {
      console.error("[PDI] No se pudo completar el alta:", error);
    } finally {
      this._guardandoAlta = false;
      if (btnGuardar) {
        btnGuardar.disabled = false;
        window.PDI?.Ficha?.refrescarEstadoFicha?.();
      }
    }

    // Sin confirmación de la base no hay alta: la ficha sigue abierta con los
    // datos y el error ya lo mostró db.js. No se audita ni se muestra éxito.
    if (!creado) return;

    // Registro en Log de Auditoría Inviolable
    const audit = window.PDI?.AuditModel || AuditModel;
    if (audit) {
      const alta = actorLocal();
      await audit.addLog({
        user: alta.nombre,
        role: alta.rol,
        action: "Inscripción de Usuario",
        entity: creado.codigo || nuevoObj.codigo,
        detail: `Alta integral y consentimiento Ley 29733: ${nombres} ${apellidos} (DNI ${dni})`,
        status: "Ejecutado",
        modulo: "Padrón de Usuarios",
      });
    }

    toast.show(
      "Usuario Incorporado",
      `${nombres} ${apellidos} registrado exitosamente con código ${creado.codigo || nuevoObj.codigo}`,
      "success",
    );

    const mView = window.PDI?.ModalView || ModalView;
    mView.closeNuevoUsuario();
    const form = document.getElementById("formNuevoUsuario");
    if (form) form.reset();
    this.clearSignature();
    this.resetPhotos();

    AnimationEngine.marcarCambio(creado.id);
    if (onComplete) onComplete();
  },

  toggleServicio(id, servicioNombre) {
    const bModel = window.PDI?.BeneficiarioModel || BeneficiarioModel;
    const usuario = bModel.getById(id);
    if (!usuario) return;

    if (!Array.isArray(usuario.servicios)) usuario.servicios = [];

    // Resolver nombre canónico oficial
    let canonicalName = servicioNombre;
    const low = (servicioNombre || "").toLowerCase();
    if (low.includes("nutric") || low.includes("aliment") || low.includes("desayuno") || low.includes("lonchera")) {
      canonicalName = "Desayuno Infantil";
    } else if (low.includes("educat") || low.includes("casita") || low.includes("acompañ") || low.includes("refuerzo")) {
      canonicalName = "Casita del Saber";
    } else if (low.includes("pastoral") || low.includes("social") || low.includes("asp")) {
      canonicalName = "Área Social Pastoral";
    }

    const idx = usuario.servicios.findIndex(s => {
      const sLow = (s || "").toLowerCase();
      if (canonicalName === "Desayuno Infantil") {
        return s === canonicalName || sLow.includes("nutric") || sLow.includes("aliment") || sLow.includes("desayuno") || sLow.includes("lonchera");
      }
      if (canonicalName === "Casita del Saber") {
        return s === canonicalName || sLow.includes("educat") || sLow.includes("casita") || sLow.includes("acompañ");
      }
      if (canonicalName === "Área Social Pastoral") {
        return s === canonicalName || sLow.includes("pastoral") || sLow.includes("social") || sLow.includes("asp");
      }
      return s === canonicalName;
    });

    // Retirar ASP con un caso abierto dejaria el caso sin servicio de origen.
    // Se exige cerrar el caso primero; no se bloquea el alta del servicio.
    if (idx !== -1 && (low.includes("pastoral") || low.includes("social") || low.includes("asp"))) {
      const socialModel = window.PDI?.CasoSocialModel || CasoSocialModel;
      if (socialModel?.tieneCasoAbierto?.(usuario._personaId || usuario.id)) {
        ToastView.show(
          "Caso social abierto",
          "Cierra el caso en Social antes de retirar el servicio de Área Social Pastoral.",
          "warning",
        );
        return;
      }
    }

    let isAdded = false;
    if (idx !== -1) {
      usuario.servicios.splice(idx, 1);
      isAdded = false;
    } else {
      usuario.servicios.push(canonicalName);
      isAdded = true;
    }

    // Actualizar en el modelo y persistir
    bModel.update(id, { servicios: usuario.servicios });

    // Sincronizar con CasoSocialModel si es Área Social Pastoral
    if (canonicalName === "Área Social Pastoral") {
      const socialModel = window.PDI?.CasoSocialModel || CasoSocialModel;
      if (socialModel) {
        if (isAdded) {
          const listCasos = socialModel.getAll ? socialModel.getAll() : [];
          const existing = listCasos.find(c => c.beneficiarioId === Number(id) || (c.codigo && c.codigo.toLowerCase() === (usuario.codigo || "").toLowerCase()));
          if (!existing) {
            socialModel.addCaso?.({
              beneficiarioId: Number(id),
              codigo: usuario.codigo,
              usuario: `${usuario.nombres} ${usuario.apellidos}`,
              sede: usuario.sede,
              distrito: usuario.distrito,
              estado: "Evaluación",
              prioridad: "Alta",
              motivo: "Activación de Área Social Pastoral desde Expediente",
              fecha: new Date().toISOString().split("T")[0],
              scoreVulnerabilidad: usuario.vulnerabilidad ?? null,
              apoderado: usuario.apoderado,
              telefono: usuario.telefono
            });
          }
        }
      }
    }

    // Registro en Log de Auditoría Inviolable
    const audit = window.PDI?.AuditModel || AuditModel;
    if (audit) {
      audit.log(
        "Usuario Activo",
        "Coordinación",
        isAdded ? "Activación de Servicio" : "Desactivación de Servicio",
        usuario.codigo,
        `${isAdded ? 'Habilitado' : 'Deshabilitado'} servicio "${canonicalName}" para el usuario ${usuario.nombres} ${usuario.apellidos}`,
        "Válido"
      );
    }

    // Un solo refresco: el de la pagina que esta abierta.
    //
    // Esto antes redibujaba el padron, las casitas y el kanban a la vez, porque
    // las tres vivian en el mismo documento y por eso la SPA tenia un
    // window.app con las nueve vistas colgando. En la MPA cada pagina carga solo
    // la suya, asi que la pregunta no es "que vistas hay" sino "cual se esta
    // viendo": la contesta publicarRefresco(), que cada pagina registro en su
    // arranque. Asi el mismo codigo sirve para activar un servicio desde el
    // padron, desde salud o desde el propio expediente, sin enumerarlos.
    AnimationEngine.marcarCambio(id);
    window.PDI?.refrescarVistaActual?.();
  }
};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.BeneficiarioController = BeneficiarioController;
  window.cambiarModalidadRetiro = (tipo) => BeneficiarioController.cambiarModalidadRetiro(tipo);
  window.cambiarPersonaInscribe = (tipo) => BeneficiarioController.cambiarPersonaInscribe(tipo);
}
