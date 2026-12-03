// ===========================================================================
//  Página de perfil - punto de entrada de /perfil
// ===========================================================================
import { arrancarComun } from '../core/Bootstrap.js';
import { PerfilView } from '../views/PerfilView.js';

document.addEventListener('astro:before-swap', (ev) => {
  try {
    const ruta = new URL(ev.to, location.href).pathname.replace(/\/+$/, '') || '/';
    if (ruta === '/perfil') {
      PerfilView.preSwap?.(ev.newDocument, ev.to);
    }
  } catch {}
});

/**
 * Modo lectura de la ficha.
 *
 * El marcado trae los formularios y, al lado, una vista de lectura con los
 * mismos valores. Sin JavaScript los formularios se ven tal cual: no se pierde
 * nada. Con JavaScript, la ficha se lee y cada bloque se abre a pedido.
 */
let delegadoArmado = false;

function montarVista() {
  if (document.body?.getAttribute('data-page') !== 'perfil') return;

  const sincronizar = () => {
    document.querySelectorAll('[data-lectura]').forEach((destino) => {
      const origen = document.getElementById(destino.dataset.lectura);
      const valor = (origen?.value || '').trim();
      destino.textContent = valor;
      const agregar = document.querySelector(`[data-agregar="${destino.dataset.lectura}"]`);
      if (agregar) agregar.hidden = Boolean(valor);
    });
  };

  const alternar = (boton, destinoId, alAbrir) => {
    const destino = document.getElementById(destinoId);
    if (!destino) return;
    if (!boton.dataset.labelCerrado) {
      boton.dataset.labelCerrado = (boton.textContent || 'Cambiar').trim();
    }
    const abrir = destino.hidden;
    destino.hidden = !abrir;
    boton.setAttribute('aria-expanded', String(abrir));
    boton.textContent = abrir ? 'Listo' : boton.dataset.labelCerrado;
    if (abrir && alAbrir) alAbrir(destino);
  };

  if (!delegadoArmado) {
    delegadoArmado = true;

    document.addEventListener('click', (e) => {
      if (document.body?.getAttribute('data-page') !== 'perfil') return;

      const agregar = e.target.closest('[data-agregar]');
      if (agregar) {
        const form = document.getElementById(agregar.dataset.form || 'formPerfil');
        const input = document.getElementById(agregar.dataset.agregar);
        if (!form || !input) return;
        form.hidden = false;
        const lectura = document.querySelector(`[data-lectura-de="${form.id}"]`);
        if (lectura) lectura.hidden = true;
        const editar = document.querySelector(`[data-editar="${form.id}"]`);
        if (editar) {
          editar.setAttribute('aria-expanded', 'true');
          editar.textContent = 'Listo';
        }
        input.focus({ preventScroll: true });
        return;
      }

      const editar = e.target.closest('[data-editar]');
      if (editar) {
        const form = document.getElementById(editar.dataset.editar);
        if (!form) return;
        const abrir = form.hidden;
        form.hidden = !abrir;
        const lectura = document.querySelector(`[data-lectura-de="${editar.dataset.editar}"]`);
        if (lectura) lectura.hidden = abrir;
        editar.setAttribute('aria-expanded', String(abrir));
        editar.textContent = abrir ? 'Listo' : 'Editar';
        if (abrir) {
          form.querySelector('input')?.focus({ preventScroll: true });
        } else {
          if (form.id === 'formPerfil' && PerfilView.cuenta) {
            const c = PerfilView.cuenta;
            const n = document.getElementById('perfilInputNombre');
            const em = document.getElementById('perfilInputCorreo');
            const tel = document.getElementById('perfilInputTelefono');
            if (n) n.value = c.nombre || '';
            if (em) em.value = c.correo || '';
            if (tel) tel.value = c.telefono || '';
          }
          sincronizar();
        }
        return;
      }

      const abrir = e.target.closest('[data-abrir]');
      if (abrir) {
        alternar(abrir, abrir.dataset.abrir, (destino) => {
          destino.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          destino.querySelector('input')?.focus({ preventScroll: true });
        });
      }
    });

    // Al guardar, la ficha refleja lo que quedó en los campos.
    document.addEventListener('submit', (e) => {
      if (e.target.id === 'formPerfil' || e.target.id === 'formUsuario') {
        setTimeout(sincronizar, 120);
      }
    }, true);
  }

  sincronizar();

  // La cuenta llega por red: cuando el nombre se pinta, se sincroniza la ficha.
  const nombre = document.getElementById('perfilNombre');
  if (nombre && nombre.dataset.pdiObserving !== '1') {
    nombre.dataset.pdiObserving = '1';
    new MutationObserver(sincronizar).observe(nombre, { childList: true, characterData: true, subtree: true });
  }
}

async function iniciar() {
  if (document.body?.getAttribute('data-page') !== 'perfil') return;
  if (!(await arrancarComun())) return;
  PerfilView.init();
  montarVista();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', iniciar, { once: true });
} else {
  void iniciar();
}
document.addEventListener('astro:page-load', iniciar);
