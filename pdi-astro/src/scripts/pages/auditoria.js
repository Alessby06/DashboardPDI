// ===========================================================================
//  Historial de cambios — punto de entrada de /auditoria
// ===========================================================================
//  Primero el acceso y el chrome común; si PageGuard redirige, este documento
//  no dibuja nada. La vista se encarga del estado (URL), la consulta y el
//  panel de detalle.
// ===========================================================================
import "../core/legacy-globals.js";
import { arrancarComun } from "../core/Bootstrap.js";
import { AuditView } from "../views/AuditView.js";
// El botón de exportar y el chrome común resuelven por window.PDI.
import { AppController } from "../controllers/AppController.js";

async function iniciar() {
  if (!(await arrancarComun({ datos: false }))) return;
  await window.PDI?.esperarSesion?.();
  AuditView.montar();
  console.log("[PDI] Historial de Cambios lista.");
}

document.addEventListener("astro:page-load", () => {
  if (document.body && document.body.getAttribute("data-page") === "auditoria") {
    void iniciar();
  }
});
