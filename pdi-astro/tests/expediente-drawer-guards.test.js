import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Guardas de la costura entre la pÃ¡gina, el drawer y el padrÃ³n. No sustituyen
// la prueba de navegador; evitan que un refactor borre las piezas clave.
const RAIZ = new URL('../src/', import.meta.url);
const leer = (ruta) => readFileSync(new URL(ruta, RAIZ), 'utf8');

test('ExpedienteView separa resoluciÃ³n de URL y pintado', () => {
  const view = leer('scripts/views/ExpedienteView.js');
  assert.match(view, /_leerSolicitud\s*\(/);
  assert.match(view, /_resolverSolicitud\s*\(/);
  assert.match(view, /_pintarSinExpediente\s*\(/);
  assert.match(view, /_pintarUsuario\s*\(/);
  assert.match(view, /_repintar\s*\(/);
});

test('el drawer del expediente se monta fuera de mainContent', () => {
  const layout = leer('layouts/AppLayout.astro');
  const padron = leer('pages/padron.astro');
  const salud = leer('pages/salud.astro');
  const drawer = leer('components/expediente/ExpedienteDrawer.astro');
  const css = leer('styles/expediente-drawer.css');

  assert.match(layout, /<slot name="overlay" \/>/);
  assert.match(padron, /<ExpedienteDrawer slot="overlay" \/>/);
  assert.match(salud, /<ExpedienteDrawer slot="overlay" \/>/);
  assert.match(drawer, /id="modalExpedienteDrawer"/);
  assert.match(drawer, /class="modal-box drawer-box drawer-exp"/);
  assert.match(drawer, /aria-hidden="true"/);
  assert.match(drawer, /inert/);
  assert.match(css, /width: min\(960px, 94vw\)/);
});

test('el drawer tiene identidad en la rail y su propia cabecera', () => {
  const body = leer('components/expediente/ExpedienteBody.astro');
  const panel = leer('components/expediente/ExpedientePanel.astro');
  const view = leer('scripts/views/ExpedienteView.js');

  assert.match(body, /modo === "drawer"/);
  assert.match(body, /id="expDrawerNombre"/);
  assert.match(panel, /id="btnCerrarExpedienteDrawer"/);
  assert.doesNotMatch(panel, /expDrawerAbrirCompleto/);
  assert.match(view, /_pintarIdentidadDrawer/);
});

test('el drawer se abre, se cierra y usa historial sin cambiar la URL', () => {
  const view = leer('scripts/views/ExpedienteView.js');
  assert.match(view, /initDrawer\s*\(/);
  assert.match(view, /abrirEnDrawer\s*\(/);
  assert.match(view, /cerrarDrawer\s*\(/);
  assert.match(view, /history\.pushState/);
  assert.match(view, /popstate/);
  assert.match(view, /removeAttribute\("inert"\)/);
});

test('el padrÃ³n intercepta los enlaces al expediente', () => {
  const padronView = leer('scripts/views/BeneficiariosView.js');
  assert.match(padronView, /a\[href\^="\/expediente\?"\]/);
  assert.match(padronView, /closest\("#view-beneficiarios"\)/);
  assert.match(padronView, /import\("\.\.\/views\/ExpedienteView\.js"\)/);
  assert.match(padronView, /abrirEnDrawer\(/);
});

test('el drawer protege cambios y abre la pÃ¡gina completa', () => {
  const view = leer('scripts/views/ExpedienteView.js');
  const body = leer('components/expediente/ExpedienteBody.astro');
  const padronView = leer('scripts/views/BeneficiariosView.js');
  assert.match(view, /_puedeCerrarDrawer/);
  assert.match(view, /_hayCambiosSinGuardar/);
  assert.doesNotMatch(view, /expDrawerAbrirCompleto/);
  assert.match(body, /modo === "pagina"/);
  assert.match(padronView, /refrescarDesdeExpediente/);
});

test('la prueba e2e cubre escritorio, mÃ³vil y AtrÃ¡s', () => {
  const e2e = readFileSync(new URL('../e2e/expediente-drawer.spec.js', RAIZ), 'utf8');
  assert.match(e2e, /history\.back\(\)/);
  assert.match(e2e, /setViewportSize\(\{ width: 390/);
  assert.match(e2e, /btnCerrarExpedienteDrawer/);
  assert.doesNotMatch(e2e, /Abrir completo/);
});

test('los arreglos de la revisiÃ³n final estÃ¡n presentes', () => {
  const view = leer('scripts/views/ExpedienteView.js');
  const body = leer('components/expediente/ExpedienteBody.astro');
  const padronView = leer('scripts/views/BeneficiariosView.js');
  const page = leer('pages/expediente/print.astro');
  assert.match(padronView, /this\._lastRenderSerial = ""/);
  assert.match(view, /addEventListener\("popstate"[\s\S]{0,500}_puedeCerrarDrawer/);
  assert.match(view, /_inertarFondo\(true\)/);
  assert.match(view, /_inertarFondo\(false\)/);
  assert.match(view, /_cerrarDrawerDirecto\(\) \{[\s\S]{0,260}this\._enDrawer = false/);
  assert.match(view, /abrirEnDrawer\(href, disparador/);

  assert.match(view, /this\._id === actual\.id && !this\.isEditing/);
  assert.doesNotMatch(view, /`\$\{usuario\.edad\} años`/);
  assert.match(body, /class="expediente-tabs"/);
  assert.doesNotMatch(body, /expediente-sidebar-label/);
  const cssDrawer = leer("styles/expediente-drawer.css");
  assert.match(cssDrawer, /child-photo-card[\s\S]{0,80}display: none/);
  assert.match(cssDrawer, /\.exp-drawer-identity\s*\{/);
  assert.match(padronView, /_abrirExpedienteDrawer\(enlace\.getAttribute\("href"\), enlace\)/);
  assert.match(page, /expediente-print\.css/);
  assert.match(view, /_renderLecturaTecnica/);
  assert.match(view, /_urlCompartible/);
  assert.match(body, /exp-drawer-photo-menu/);
  assert.match(padronView, /_abrirExpedienteDesdeUrl/);
});



test('la fachada ocupa el mismo alto que el croquis y no lleva rótulo', () => {
  const body = leer('components/expediente/ExpedienteBody.astro');
  const global = leer('components/GlobalModals.astro');
  const css = leer('styles/views-comun.css');
  assert.doesNotMatch(body, /Fachada y Entorno Real/);
  assert.doesNotMatch(global, /croquis-fachada-header/);
  assert.match(css, /\.croquis-fachada-preview-box \{[\s\S]{0,220}flex: 1/);
});

test('la fachada del expediente se gestiona desde el preview', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  assert.match(vista, /Clic para agregar/);
  assert.doesNotMatch(vista, /_editando/);
  assert.match(vista, /accion === "cambiar"/);
});

test('el expediente no inventa datos cuando falta el campo', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  assert.doesNotMatch(vista, /Coordinación Pastoral PDI/);
  assert.doesNotMatch(vista, /41982341/);
  assert.doesNotMatch(vista, /Mz\. 4W/);
  assert.doesNotMatch(vista, /94\.2%|Kit Escolar Faber/);
  assert.doesNotMatch(vista, /\|\| 60\}/);
  assert.match(vista, /facilitadoraDe/);
});

test('el popover de exoneración se ancla al grupo', () => {
  const body = leer('components/expediente/ExpedienteBody.astro');
  const css = leer('styles/views-expediente.css');
  assert.match(body, /exp-exoneracion-group/);
  assert.match(css, /\.exp-exoneracion-group \.exoneracion-tooltip/);
});

test('la asistencia, la canasta y la evaluación salen de sus tablas', () => {
  const db = leer('scripts/core/db.js');
  assert.match(db, /SQL_DATOS_EXPEDIENTE/);
  assert.match(db, /asistencia_diaria/);
  assert.match(db, /asistencia_diaria_archivo/);
  assert.match(db, /canasta_alimentaria/);
  assert.match(db, /evaluacion_socioeconomica/);
  assert.match(db, /consentimiento/);
  assert.match(db, /resumenAsistenciaRegistrada/);
  assert.match(db, /evaluacionAprobadaDe/);
  assert.match(db, /vulnerabilidad: puntajeEvaluacion/);
});

test('la Function de producción consulta los mismos campos derivados', () => {
  const api = readFileSync(new URL('../../api/expediente.mjs', RAIZ), 'utf8');
  assert.match(api, /CAMPOS_EXPEDIENTE/);
  assert.match(api, /asistencia_diaria/);
  assert.match(api, /canasta_alimentaria/);
  assert.match(api, /evaluacion_socioeconomica/);
  assert.match(api, /consentimiento/);
  assert.match(api, /\$\{CAMPOS_EXPEDIENTE\}/);
});

test('el expediente no ofrece un acceso lateral a Social', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  assert.doesNotMatch(vista, /Gestionar caso en Área Social/);
  assert.doesNotMatch(vista, /href="\/social\?caso=/);
  assert.doesNotMatch(vista, /href="\/social/);
});

test('la ficha A1 marca el consentimiento real y no fija [X]', () => {
  const comp = leer('components/ModalFichaA1Oficial.astro');
  const vista = leer('scripts/views/ExpedienteView.js');
  assert.match(comp, /id="a1ChkEvalSocial"/);
  assert.match(comp, /id="a1ChkUsoImagen"/);
  assert.match(comp, /id="a1ChkDonaciones"/);
  assert.match(comp, /id="a1ChkFlujo"/);
  assert.doesNotMatch(comp, /\[X\]/);
  assert.match(vista, /marcarConsentimiento/);
  assert.match(vista, /classList\.add\("open", "active", "is-visible"\)/);
});

test('orientación, canasta y kit tienen un registro real por beneficiario', () => {
  const db = leer('scripts/core/db.js');
  const api = readFileSync(new URL('../../api/expediente.mjs', RAIZ), 'utf8');
  const body = leer('components/expediente/ExpedienteBody.astro');
  const modal = leer('components/expediente/RegistroSeguimientoModal.astro');
  const vista = leer('scripts/views/ExpedienteView.js');

  assert.match(db, /atencion_usuario/);
  assert.match(db, /entrega_material/);
  assert.match(db, /orientacionDetalle/);
  assert.match(db, /entregasMaterial/);
  assert.match(db, /registrarOrientacion/);
  assert.match(db, /registrarCanasta/);
  assert.match(db, /registrarEntregaMaterial/);
  assert.match(api, /orientaciones/);
  assert.match(api, /entregas_material/);
  assert.match(body, /data-registro="canasta"/);
  assert.match(body, /data-registro="orientacion"/);
  assert.match(body, /data-registro="kit"/);
  assert.match(modal, /id="formRegistroSeguimiento"/);
  assert.match(modal, /id="regSegTema"/);
  assert.match(modal, /id="regSegTipoCanasta"/);
  assert.match(modal, /id="regSegTipoKit"/);
  assert.match(vista, /_abrirRegistroSeguimiento/);
  assert.match(vista, /_guardarRegistroSeguimiento/);
});

test('el caso social escribe también el registro individual', () => {
  const modales = leer('components/GlobalModals.astro');
  const vista = leer('scripts/views/DerivacionView.js');
  assert.match(modales, /value="Orientación Familiar"/);
  assert.match(vista, /registrarCanasta\(/);
  assert.match(vista, /registrarOrientacion\(/);
});

test('el padrón de retiro edita fotos y admite dos personas', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  const body = leer('components/expediente/ExpedienteBody.astro');
  const css = leer('styles/views-expediente.css');
  assert.match(body, /id="btnAgregarRetiro"/);
  assert.match(vista, /data-retiro-accion="cambiar"/);
  assert.match(vista, /data-retiro-accion="eliminar"/);
  assert.match(vista, /_agregarRetiro/);
  assert.match(vista, /_sincronizarRetiroDom/);
  assert.match(css, /retiro-padron-grid--editing/);
  assert.match(css, /retiro-person-card--editing \.form-control:not\(\[readonly\]\):not\(:disabled\)/);
  assert.match(css, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
});

test('el cambio de sección no conserva la foto de la sección anterior', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  const css = leer('styles/views-expediente.css');
  const expedienteCss = leer('styles/expediente.css');
  assert.doesNotMatch(vista, /startViewTransition/);
  assert.match(vista, /requestAnimationFrame\(reiniciarDesplazamiento\)/);
  assert.match(css, /html\[data-seccion-dir\] \.expediente-content-area \.modal-tab-pane\.active/);
  assert.match(expedienteCss, /overflow-anchor: none/);
});

test('cancelar edición pide confirmación con el modal del sistema', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  assert.doesNotMatch(vista, /confirmarEnToast/);
  assert.match(vista, /async toggleEdit\(\)/);
  assert.match(vista, /const descartar = await confirmar/);
});

test('la foto de retiro es circular y sus acciones aparecen al tocarla', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  const css = leer('styles/views-expediente.css');
  assert.match(vista, /function getAdultAvatarSvg\(\)/);
  assert.doesNotMatch(vista, /isFemale/);
  assert.match(vista, /retiro-photo-actions/);
  assert.match(vista, /classList\.add\("is-open"\)/);
  assert.match(css, /retiro-photo-actions\.is-open/);
  assert.match(css, /retiro-person-photo[\s\S]{0,240}border-radius: 50%/);
});

test('la fachada solo se gestiona en edición y su menú se anima', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  const css = leer('styles/views-comun.css');
  assert.match(vista, /const puedeGestionar = this\.isEditing/);
  assert.match(vista, /this\._pintarCroquisYFachada\(b\)/);
  assert.match(vista, /classList\.add\("is-open"\)/);
  assert.match(css, /\.croquis-fachada-menu\.is-open/);
  assert.match(css, /transition: opacity 140ms/);
});

test('las personas autorizadas y sus fotos se persisten', () => {
  const db = leer('scripts/core/db.js');
  const api = readFileSync(new URL('../../api/expediente.mjs', RAIZ), 'utf8');
  const migracion = readFileSync(new URL('../scripts/migracion-retiro-autorizados.surql', RAIZ), 'utf8');
  assert.match(db, /function normalizarRetiros/);
  assert.match(db, /autorizado_salida/);
  assert.match(db, /foto_url: \$personaRetiro\.foto_url \?\? NONE/);
  assert.match(db, /IF array::len\(\$retiros\) > 0/);
  assert.match(api, /autorizado_salida/);
  assert.match(migracion, /foto_url ON autorizado_salida/);
});

test('el modo edición se abre con el método real en los dos caminos', () => {
  const vista = leer('scripts/views/ExpedienteView.js');
  assert.doesNotMatch(vista, /toggleEditMode/);
  assert.match(vista, /searchParams\.get\("editar"\) === "1"[\s\S]{0,120}this\.toggleEdit\(\)/);
  assert.match(vista, /toggleEdit\(\) \{/);
});

test('los registros se anulan con rastro y solo en modo edición', () => {
  const db = leer('scripts/core/db.js');
  const vista = leer('scripts/views/ExpedienteView.js');
  const drawerCss = leer('styles/expediente-drawer.css');
  const migracion = readFileSync(new URL('../scripts/migracion-entregas-orientacion.surql', RAIZ), 'utf8');

  assert.match(db, /export async function anularRegistro/);
  assert.match(db, /motivo_anulacion/);
  assert.match(db, /anulado_por_nombre/);
  assert.match(db, /activo !== false/);
  assert.match(db, /ORDER BY fecha DESC, creado_el DESC/);
  assert.match(vista, /_abrirAnulacion/);
  assert.match(vista, /data-anular-tabla/);
  assert.match(vista, /_hayCambiosSinGuardar/);
  assert.match(vista, /Activa Editar Datos para registrar un seguimiento/);
  assert.match(drawerCss, /body:not\(\.pdi-editando\) \.exp-record-link/);
  assert.match(migracion, /anulado_por_nombre ON atencion_usuario/);
  assert.match(migracion, /motivo_anulacion ON entrega_material/);
});

test('la ficha conserva los campos derivados al refrescar', () => {
  const modelo = leer('scripts/models/BeneficiarioModel.js');
  const vista = leer('scripts/views/ExpedienteView.js');
  assert.match(modelo, /const derivados = \[/);
  assert.match(modelo, /datos\[campo\] === undefined/);
  assert.match(vista, /this\._usuarioActual = actual/);
  assert.match(vista, /Array\.isArray\(valor\) && valor\.length === 0/);
});

test('la migración de entregas es idempotente', () => {
  const migracion = readFileSync(new URL('../scripts/migracion-entregas-orientacion.surql', RAIZ), 'utf8');
  assert.match(migracion, /DEFINE TABLE IF NOT EXISTS entrega_material/);
  assert.match(migracion, /DEFINE FIELD IF NOT EXISTS facilitador_nombre ON atencion_usuario/);
  assert.match(migracion, /DEFINE FIELD IF NOT EXISTS entregado_por_nombre ON canasta_alimentaria/);
  assert.match(migracion, /Orientación Familiar/);
});

test('el alta exige exoneración y seguro sin defaults inventados', () => {
  const ficha = leer('scripts/ui/fichaInscripcion.js');
  const ctrl = leer('scripts/controllers/BeneficiarioController.js');
  assert.match(ficha, /prepararSelectsSinValorPorDefecto/);
  assert.match(ficha, /regExoneracion/);
  assert.match(ficha, /regSeguro/);
  assert.doesNotMatch(ctrl, /getVal\("regExoneracion",/);
  assert.doesNotMatch(ctrl, /getVal\("regSeguro",/);
  assert.doesNotMatch(ctrl, /vulnerabilidad: exoneracionAporte/);
  assert.doesNotMatch(ctrl, /canastaEntregada: exoneracionAporte/);
});
