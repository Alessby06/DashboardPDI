// Controlador: Tablero Kanban y Evaluación de Vulnerabilidad ASP
import { CasoSocialModel } from '../models/CasoSocialModel.js';

import { AuditModel } from '../models/AuditModel.js';

import { SocialKanbanView } from '../views/SocialKanbanView.js';
import { ToastView } from '../views/ToastView.js';

import { AnimationEngine } from '../utils/AnimationEngine.js';
import { confirmar } from '../ui/confirmacion.js';

export const SocialController = {
  /**
   * Dispara el flujo de cambio de estado.
   * Si el rol es Coordinación General o Administrador TI, el cambio se ejecuta DE MANERA INMEDIATA
   * sin requerir solicitud de autorización. Si es otro rol (Trabajadora Social, etc.), se abre
   * el modal de solicitud de cambio de fase con justificación.
   */
  async moverCaso(id, nuevaEtapa, opciones = {}) {
    const activeRole = localStorage.getItem("pdi_active_role") || "coord";
    const esCoordinacionOAdmin = activeRole === "coord" || activeRole === "admin";

    // Cerrar exige informe social. La vía normal es el modal del informe; esto
    // cubre el arrastre y cualquier llamada directa desde la interfaz.
    if (nuevaEtapa === "cerrado") {
      const model = window.PDI?.CasoSocialModel || CasoSocialModel;
      const caso = model.getAll().find(c => String(c._casoId) === String(id) || String(c.id) === String(id));
      if (caso && !caso.informeSocial) {
        window.PDI?.ToastView?.show?.(
          "Falta el informe de cierre",
          "Redacta el informe social antes de cerrar el caso.",
          "warning",
        );
        return;
      }
    }

    // Canalizar sin evaluación aprobada deja el caso sin puntaje oficial. Se
    // avisa a quien tiene el poder de moverlo; el pedido de Social se advierte
    // dentro del modal de solicitud.
    if (nuevaEtapa === "canalizado" && esCoordinacionOAdmin && !opciones.omitirAviso) {
      const model = window.PDI?.CasoSocialModel || CasoSocialModel;
      const caso = model.getAll().find(c => String(c._casoId) === String(id) || String(c.id) === String(id));
      if (caso && !caso.evaluacion) {
        const seguir = await confirmar({
          titulo: "Caso sin evaluación aprobada",
          mensaje: "La evaluación socioeconómica no está aprobada. Si canalizas ahora, el caso quedará sin puntaje oficial.",
          confirmar: "Canalizar igualmente",
          cancelar: "Volver",
          peligro: true,
        });
        if (!seguir) return;
      }
    }

    if (esCoordinacionOAdmin) {
      this.moverCasoInmediato(id, nuevaEtapa);
      return;
    }

    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    if (view && typeof view.abrirModalSolicitarCambio === 'function') {
      view.abrirModalSolicitarCambio(id, nuevaEtapa);
    } else {
      this.solicitarCambio(id, nuevaEtapa, "Cambio de etapa solicitado desde el tablero Kanban");
    }
  },

  /**
   * Ejecuta el cambio de fase inmediato por parte de Coordinación General / Dirección.
   * La vista se mueve de forma optimista, pero el exito solo se anuncia cuando
   * SurrealDB confirma. Si la nube rechaza, la tarjeta vuelve a su fase.
   */
  async moverCasoInmediato(id, nuevaEtapa) {
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const activeRole = localStorage.getItem("pdi_active_role") || "coord";
    const userName = localStorage.getItem("pdi_usuario_nombre") || "Coordinación General";
    const cargo = (activeRole === "admin") ? "Administrador de Sistemas TI" : "Dirección y Coordinación General";

    const previa = model.getAll().find(c => String(c._casoId) === String(id) || String(c.id) === String(id))?.etapa;
    const caso = model.updateStage(id, nuevaEtapa);
    if (!caso) return;

    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    // Optimista: la tarjeta viaja ya. La hidratacion no pisara este cambio
    // mientras la escritura siga en vuelo (ver guard en db.js).
    view?.renderKanban(model.getAll());

    const guardado = caso._guardadoPendiente ? await caso._guardadoPendiente : true;
    delete caso._guardadoPendiente;

    if (guardado === false) {
      // La nube rechazo la escritura (db.js ya aviso el motivo): se deshace
      // el movimiento local para no mentir en el tablero.
      model.olvidarEtapaPendiente?.(caso, previa);
      if (previa) caso.etapa = previa;
      view?.renderKanban(model.getAll());
      return;
    }

    // Si había una solicitud pendiente para este caso, se cierra/resuelve como aprobada directamente
    if (caso.solicitudCambio && caso.solicitudCambio.estado === "pendiente") {
      model.resolverSolicitudCambio(id, "aprobada", "Aprobado directamente por Coordinación General", {
        nombre: userName,
        cargo: cargo
      });
    }

    const audit = window.PDI?.AuditModel || AuditModel;
    if (audit) {
      audit.log(
        userName,
        cargo,
        "Transición Directa Kanban",
        caso.codigo,
        `Coordinación trasladó inmediatamente a ${caso.usuario} a la etapa: ${nuevaEtapa.toUpperCase()}`,
        "Válido"
      );
    }

    AnimationEngine.marcarCambio(caso._casoId || caso.id);
    view?.renderKanban(model.getAll());
  },

  /**
   * Registra la solicitud de cambio de estado enviada a Coordinación y notifica al usuario.
   */
  async solicitarCambio(id, nuevaEtapa, motivo = "") {
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const activeRole = localStorage.getItem("pdi_active_role") || "social";
    const userName = localStorage.getItem("pdi_usuario_nombre") || "Lic. Ruth Soto";
    const cargo = (activeRole === "coord" || activeRole === "admin") ? "Coordinación General PDI" : "Trabajadora Social ASP";

    const caso = model.solicitarCambioEtapa(id, nuevaEtapa, motivo, {
      nombre: userName,
      cargo: cargo
    });
    if (!caso) return;

    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    view?.renderKanban(model.getAll());

    const guardada = caso._solicitudPendiente ? await caso._solicitudPendiente : true;
    delete caso._solicitudPendiente;

    if (guardada === false) {
      // La nube no registro la solicitud: se retira de la vista para que no
      // quede un "en proceso" que Coordinacion jamas podra resolver.
      delete caso.solicitudCambio;
      if (Array.isArray(caso.historialSolicitudes)) caso.historialSolicitudes.shift();
      view?.renderKanban(model.getAll());
      return;
    }

    const audit = window.PDI?.AuditModel || AuditModel;
    if (audit) {
      audit.log(
        userName,
        cargo,
        "Solicitud de Transición Kanban",
        caso.codigo,
        `Solicitud de pase de etapa (${caso.etapa.toUpperCase()} → ${nuevaEtapa.toUpperCase()}) enviada a Coordinación para ${caso.usuario}. Motivo: ${motivo || 'Sin justificación adicional'}`,
        "Pendiente"
      );
    }

    const toast = window.PDI?.ToastView || ToastView;
    if (toast) {
      toast.show(
        "Solicitud Enviada a Coordinación",
        `Caso ${caso.codigo}: cambio a etapa "${nuevaEtapa.toUpperCase()}" en proceso de autorización.`,
        "info"
      );
    }

    if (view) {
      AnimationEngine.marcarCambio(caso._casoId || caso.id);
      view.renderKanban(model.getAll());
      view.renderVistaAutorizaciones?.();
      view.renderVistaMisSolicitudes?.();
    }
  },

  /**
   * Resuelve una solicitud de cambio: Aprobada o Rechazada por Coordinación.
   */
  resolverSolicitud(id, decision, comentario = "") {
    const activeRole = localStorage.getItem("pdi_active_role") || "coord";
    if (activeRole !== "coord" && activeRole !== "admin") {
      window.PDI?.ToastView?.show?.(
        "Autorización restringida",
        "Solo Coordinación General o Administración TI pueden resolver solicitudes de fase.",
        "warning",
      );
      return;
    }
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const userName = localStorage.getItem("pdi_usuario_nombre") || "Coordinación General";
    const cargo = (activeRole === "admin") ? "Administrador de Sistemas TI" : "Dirección y Coordinación General";

    const resultado = model.resolverSolicitudCambio(id, decision, comentario, {
      nombre: userName,
      cargo: cargo
    });
    if (!resultado) return;

    const { caso, solicitud, aprobada } = resultado;
    const audit = window.PDI?.AuditModel || AuditModel;
    const auditStatus = aprobada ? "Válido" : "Observado";
    const accionTitulo = aprobada ? "Autorización de Transición Kanban" : "Rechazo de Transición Kanban";

    if (audit) {
      audit.log(
        userName,
        cargo,
        accionTitulo,
        caso.codigo,
        aprobada
          ? `Coordinación APROBÓ cambio a ${solicitud.etapaDestino.toUpperCase()} para ${caso.usuario}. Observación: ${comentario || 'Aprobado sin observaciones'}`
          : `Coordinación RECHAZÓ cambio a ${solicitud.etapaDestino.toUpperCase()} para ${caso.usuario}. Se mantiene en ${caso.etapa.toUpperCase()}. Motivo: ${comentario || 'Falta documentación de sustento'}`,
        auditStatus
      );
    }

    const toast = window.PDI?.ToastView || ToastView;
    if (toast) {
      if (aprobada) {
        toast.show(
          "Solicitud Aprobada",
          `Caso ${caso.codigo} ahora en etapa: ${caso.etapa.toUpperCase()}`,
          "success"
        );
      } else {
        toast.show(
          "Solicitud Rechazada",
          `Caso ${caso.codigo} se mantiene en: ${caso.etapa.toUpperCase()}`,
          "warning"
        );
      }
    }

    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    if (view) {
      AnimationEngine.marcarCambio(caso._casoId || caso.id);
      view.renderKanban(model.getAll());
      view.renderVistaAutorizaciones?.();
      view.renderVistaMisSolicitudes?.();
    }
  },


};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.SocialController = SocialController;
}
