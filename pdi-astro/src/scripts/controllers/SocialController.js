// Controlador: Tablero Kanban y Evaluación de Vulnerabilidad ASP
import { CasoSocialModel } from '../models/CasoSocialModel.js';

import { AuditModel } from '../models/AuditModel.js';

import { SocialKanbanView } from '../views/SocialKanbanView.js';
import { ToastView } from '../views/ToastView.js';

import { AnimationEngine } from '../utils/AnimationEngine.js';
import { esTransicionValida } from '../utils/transicionesCaso.js';
import { esAutorresolucion } from '../core/integridad.js';

/** La canalización solo se pide con la evaluación aprobada. */
function faltaEvaluacionParaCanalizar(caso, nuevaEtapa) {
  return nuevaEtapa === 'canalizado' && caso?.etapa === 'evaluacion' && !caso.evaluacion;
}

export const SocialController = {
  /**
   * Abre el flujo de cambio de fase. Ningún rol mueve la etapa por su cuenta:
   * la interfaz siempre crea una solicitud y Coordinación la resuelve.
   */
  async moverCaso(id, nuevaEtapa, opciones = {}) {
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const caso = model.getAll().find(c => String(c._casoId) === String(id) || String(c.id) === String(id));
    if (!caso) return;

    if (caso.etapa === "cerrado") {
      ToastView.show(
        "Caso cerrado",
        "Para retomarlo, crea una nueva derivación; el caso anterior queda como historial.",
        "warning",
      );
      return;
    }

    if (!esTransicionValida(caso.etapa, nuevaEtapa)) {
      ToastView.show(
        "Movimiento no permitido",
        "El caso solo puede pasar a la fase anterior o siguiente.",
        "warning",
      );
      return;
    }

    if (caso.solicitudCambio?.estado === "pendiente") {
      ToastView.show(
        "Solicitud en curso",
        "Espera la respuesta de Coordinación antes de pedir otro cambio.",
        "info",
      );
      return;
    }

    if (faltaEvaluacionParaCanalizar(caso, nuevaEtapa)) {
      ToastView.show(
        "Evaluación pendiente",
        "Aprueba la evaluación antes de canalizar el caso.",
        "warning",
      );
      return;
    }

    // Cerrar exige informe social. La vía normal es el modal del informe; esto
    // cubre el arrastre y cualquier llamada directa desde la interfaz.
    if (nuevaEtapa === "cerrado" && !caso.informeSocial) {
      ToastView.show(
        "Falta el informe de cierre",
        "Redacta el informe social antes de cerrar el caso.",
        "warning",
      );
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
   * Registra la solicitud de cambio de estado enviada a Coordinación y notifica al usuario.
   */
  async solicitarCambio(id, nuevaEtapa, motivo = "", opciones = {}) {
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const activeRole = localStorage.getItem("pdi_active_role") || "social";
    const userName = localStorage.getItem("pdi_usuario_nombre") || "Lic. Ruth Soto";
    const cargo = (activeRole === "coord" || activeRole === "admin") ? "Coordinación General PDI" : "Trabajadora Social ASP";

    const actual = model.getAll().find(c => String(c._casoId) === String(id) || String(c.id) === String(id));
    if (!actual) return;
    if (actual.etapa === "cerrado") {
      ToastView.show(
        "Caso cerrado",
        "Para retomarlo, crea una nueva derivación; el caso anterior queda como historial.",
        "warning",
      );
      return;
    }
    if (!esTransicionValida(actual.etapa, nuevaEtapa)) {
      ToastView.show(
        "Movimiento no permitido",
        "El caso solo puede pasar a la fase anterior o siguiente.",
        "warning",
      );
      return;
    }
    if (actual.solicitudCambio?.estado === "pendiente") {
      ToastView.show(
        "Solicitud en curso",
        "Espera la respuesta de Coordinación antes de pedir otro cambio.",
        "info",
      );
      return;
    }
    if (faltaEvaluacionParaCanalizar(actual, nuevaEtapa)) {
      ToastView.show(
        "Evaluación pendiente",
        "Aprueba la evaluación antes de canalizar el caso.",
        "warning",
      );
      return;
    }

    const caso = model.solicitarCambioEtapa(id, nuevaEtapa, motivo, {
      id: localStorage.getItem("pdi_usuario_id") || "",
      nombre: userName,
      cargo: cargo
    });
    if (!caso) return;

    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    // Enviar una solicitud no debe devolver al usuario al inicio del tablero:
    // conserva su posición para que el siguiente caso siga a la vista.
    const repintarKanban = () => {
      const scroller = document.querySelector('.content-viewport');
      const y = scroller?.scrollTop || 0;
      view?.renderKanban(model.getAll());
      if (scroller) scroller.scrollTop = y;
    };
    repintarKanban();

    const guardada = caso._solicitudPendiente ? await caso._solicitudPendiente : true;
    delete caso._solicitudPendiente;

    if (guardada === false) {
      // La nube no registro la solicitud: se retira de la vista para que no
      // quede un "en proceso" que Coordinacion jamas podra resolver.
      delete caso.solicitudCambio;
      if (Array.isArray(caso.historialSolicitudes)) caso.historialSolicitudes.shift();
      repintarKanban();
      return;
    }

    const audit = window.PDI?.AuditModel || AuditModel;
    if (audit) {
      audit.log(
        userName,
        cargo,
        "Solicitud de Transición Kanban",
        caso.codigo,
        `Solicitud de pase de etapa (${caso.etapa.toUpperCase()} → ${nuevaEtapa.toUpperCase()}) enviada para autorización de ${caso.usuario}. Motivo: ${motivo || 'Sin justificación adicional'}`,
        "Pendiente"
      );
    }

    const toast = window.PDI?.ToastView || ToastView;
    if (toast && !opciones.diferirToast) {
      toast.show(
        "Solicitud enviada",
        `Caso ${caso.codigo}: cambio a etapa "${nuevaEtapa.toUpperCase()}" en proceso de autorización.`,
        "info"
      );
    }

    if (view) {
      AnimationEngine.marcarCambio(caso._casoId || caso.id);
      view.renderKanban(model.getAll());
      view.renderVistaAutorizaciones?.();
      view.renderVistaMisSolicitudes?.();
      void view.actualizarBadgeAutorizaciones?.();
    }
    return caso;
  },

  /**
   * Resuelve una solicitud de cambio: Aprobada o Rechazada por Coordinación.
   */
  async resolverSolicitud(id, decision, comentario = "", opciones = {}) {
    const activeRole = localStorage.getItem("pdi_active_role") || "coord";
    if (activeRole !== "coord" && activeRole !== "admin") {
      window.PDI?.ToastView?.show?.(
        "Autorización restringida",
        "Solo Coordinación General o Administración TI pueden resolver solicitudes de fase.",
        "warning",
      );
      return null;
    }
    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const userName = localStorage.getItem("pdi_usuario_nombre") || "Coordinación General";
    const cargo = (activeRole === "admin") ? "Administrador de Sistemas TI" : "Dirección y Coordinación General";

    const resultado = await model.resolverSolicitudCambio(id, decision, comentario, {
      nombre: userName,
      cargo: cargo
    });
    if (!resultado) return null;

    const { caso, solicitud, aprobada } = resultado;
    const audit = window.PDI?.AuditModel || AuditModel;
    const auditStatus = aprobada ? "Válido" : "Observado";
    const accionTitulo = aprobada ? "Autorización de Transición Kanban" : "Rechazo de Transición Kanban";

    if (audit) {
      const autoria = esAutorresolucion(solicitud, userName)
        ? ' Resuelto por el solicitante.'
        : '';
      audit.log(
        userName,
        cargo,
        accionTitulo,
        caso.codigo,
        (aprobada
          ? `Coordinación APROBÓ cambio a ${solicitud.etapaDestino.toUpperCase()} para ${caso.usuario}. Observación: ${comentario || 'Aprobado sin observaciones'}`
          : `Coordinación RECHAZÓ cambio a ${solicitud.etapaDestino.toUpperCase()} para ${caso.usuario}. Se mantiene en ${caso.etapa.toUpperCase()}. Motivo: ${comentario || 'Falta documentación de sustento'}`)
          + autoria,
        auditStatus
      );
    }

    const toast = window.PDI?.ToastView || ToastView;
    if (toast && !opciones.diferirToast) {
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
    if (view && !opciones.diferirRender) {
      AnimationEngine.marcarCambio(caso._casoId || caso.id);
      view.renderKanban(model.getAll());
      view.renderVistaAutorizaciones?.();
      view.renderVistaMisSolicitudes?.();
      void view.actualizarBadgeAutorizaciones?.();
    }
    return resultado;
  },

  /** Aprueba en lote solo solicitudes de inicio de evaluación. */
  async resolverIniciosMasivo(ids = []) {
    const lista = Array.isArray(ids) ? ids.filter(Boolean) : [];
    let aprobadas = 0;
    for (const id of lista) {
      const resultado = await this.resolverSolicitud(id, "aprobada", "Aprobación masiva de inicios de evaluación", {
        diferirRender: true,
        diferirToast: true,
      });
      if (resultado?.aprobada) aprobadas += 1;
    }

    const model = window.PDI?.CasoSocialModel || CasoSocialModel;
    const view = window.PDI?.SocialKanbanView || SocialKanbanView;
    if (view) {
      view.renderKanban?.(model.getAll());
      view.renderVistaAutorizaciones?.();
      void view.actualizarBadgeAutorizaciones?.();
    }
    ToastView.show(
      aprobadas === lista.length ? "Inicios aprobados" : "Aprobación parcial",
      `${aprobadas} de ${lista.length} casos pasaron a En Evaluación.`,
      aprobadas ? "success" : "warning",
    );
    return { ok: aprobadas === lista.length, aprobadas, total: lista.length };
  },


};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.SocialController = SocialController;
}
