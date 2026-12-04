---
name: PDI Johannes Gutenberg
description: "Gestión del Programa de Desarrollo Infantil: una sala de situación cálida, operativa y legible en sedes comunitarias, con paridad entre tema claro y oscuro."
colors:
  logo-green: "#00b494"
  action: "#1b1a17"
  action-hover: "#2b2a26"
  on-action: "#f4efe5"
  chart-blue-bg: "#dfe9ed"
  chart-blue: "#5b8fa3"
  chart-blue-ink: "#2f5c6b"
  chart-butter-bg: "#f4e7c6"
  chart-butter: "#b8862b"
  chart-butter-ink: "#7a5716"
  chart-peach-bg: "#f4d9c8"
  chart-peach: "#b06f4f"
  chart-peach-ink: "#8b4a2f"
  chart-blush-bg: "#f3ded6"
  chart-blush: "#a85a52"
  chart-blush-ink: "#8a3d32"
  interactive: "#2f5c6b"
  interactive-hover: "#244b58"
  on-interactive: "#f4efe5"
  canvas: "#f2ece1"
  paper: "#f5f0e6"
  hover: "#ece4d6"
  surface: "#fbf8f1"
  ink: "#1b1a17"
  ink-soft: "#5c574d"
  ink-dim: "#6f685c"
  rule: "#e0d8c9"
  rule-strong: "#a89d8b"
  rule-mid: "#c8bfae"
  on-solid: "#ffffff"
  on-scrim: "#ffffff"
typography:
  metric:
    fontFamily: "Manrope, sans-serif"
    fontSize: "40px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "-0.035em"
  metric-compact:
    fontFamily: "Manrope, sans-serif"
    fontSize: "30px"
    fontWeight: 800
    lineHeight: 1.05
    letterSpacing: "-0.02em"
  metric-secondary:
    fontFamily: "Manrope, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.035em"
  metric-light:
    fontFamily: "Manrope, sans-serif"
    fontSize: "30px"
    fontWeight: 300
    lineHeight: 1
    letterSpacing: "-0.04em"
  data-value:
    fontFamily: "Manrope, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Manrope, sans-serif"
    fontSize: "clamp(18px, 4.5vw, 22px)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  panel-title:
    fontFamily: "Manrope, sans-serif"
    fontSize: "14px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  card-title:
    fontFamily: "Manrope, sans-serif"
    fontSize: "16.5px"
    fontWeight: 700
    lineHeight: 1.3
  subtitle:
    fontFamily: "Manrope, sans-serif"
    fontSize: "clamp(12.5px, 3.2vw, 14px)"
    fontWeight: 400
    lineHeight: 1.45
  body:
    fontFamily: "Manrope, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: "Manrope, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Manrope, sans-serif"
    fontSize: "11px"
    fontWeight: 800
    lineHeight: 1.3
    letterSpacing: "0.1em"
  caption:
    fontFamily: "Manrope, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.5
  micro:
    fontFamily: "Manrope, sans-serif"
    fontSize: "9.5px"
    fontWeight: 600
    lineHeight: 1.3
  code:
    fontFamily: "ui-monospace, SFMono-Regular, Consolas, Liberation Mono, monospace"
    fontSize: "20px"
    fontWeight: 800
    lineHeight: 1.3
    letterSpacing: "0.08em"
rounded:
  sm: "6px"
  md: "10px"
  lg: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  xxl: "24px"
components:
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "22px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "18px 20px"
  kpi-plate:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "18px 20px"
  button-neutral:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.on-action}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
---

# Design System: PDI Johannes Gutenberg

## Overview

**Creative North Star: "La Sala de Situación"**

El sistema se lee como la sala de situación que una coordinadora revisa antes de empezar la jornada: una superficie de papel cálido, tres cifras que ordenan la lectura, una franja de atención con lo que no puede esperar y el resto dispuesto para escanearse en segundos. Nada compite con el dato. El color codifica la tríada del logo en tintes pastel: azul para lo normal y la cobertura, mantequilla para la atención, durazno para lo leve y rubor para lo severo. La acción es tinta; el verde vive solo en el logo.

La densidad es la de un documento de trabajo, no la de un panel de marketing. Cada tarjeta responde a una pregunta operativa concreta y la responde una sola vez. La jerarquía se construye con tamaño y posición, no con peso acumulado ni con cajas dentro de cajas.

El registro cálido es el del sistema completo: papel, tinta cálida y tarjetas color crema en todas las vistas, no solo en el dashboard. El dashboard es la referencia de esa gramática; `--dash-*` conserva los alias históricos del tablero y apunta a los tokens núcleo.

La referencia viva es `/dashboard`, y su gramática se organiza en seis capas: lienzo, cabecera, tira de KPI, paneles de datos, contenido y estados. Toda superficie nueva hereda esas piezas; ninguna las vuelve a dibujar por su cuenta. El sistema funciona igual en tema claro y oscuro: no son dos diseños, es el mismo con dos juegos de valores.

**Key Characteristics:**
- El sistema usa papel cálido (`#f5f0e6`) con tarjetas color crema (`#fbf8f1`); en oscuro, negro cálido (`#12110f`) con tinta crema (`#f4efe5`), no blanco puro.
- Separación por borde de 1 px; una sola sombra ambiente.
- Manrope en todo el sistema, del rótulo al número.
- Una cifra dominante por tarjeta; los conteos se quedan en tamaño micro.
- La tríada del logo (azul, mantequilla y rubor) vuelve en tintes pastel para datos, estado e interacción; el verde solo vive en el logo. La acción es tinta.
- Dos temas con paridad obligatoria: nada se aprueba mirando uno solo.

## Colors

Paleta de tinta, papel y la tríada pastel del logo. El azul codifica lo normal, la cobertura, el territorio y la interacción; la mantequilla, la atención; el durazno, el paso leve; el rubor, lo severo. El verde es únicamente el asset del logo; la acción primaria es tinta.

### Primary
- **Gutenberg Logo Green** (#00b494): solo el asset del logo. No es un color de interfaz: no rellena, no escribe, no enfoca y no marca estado.
- **Gutenberg Ink** (#1b1a17): la acción primaria en claro, con `On Action` crema (#f4efe5); hover #2b2a26. En oscuro la acción es **Gutenberg Paper** (#f4efe5) con tinta casi negra (#12110f); hover #ffffff. La acción es la tinta del tema, no un color de marca.

### Data Palette
La tríada del logo se usa como **familia de datos**, no como decoración: fondo pastel para chips y superficies, relleno pastel para las barras, marca para los puntos de 6 px y tinta oscura para el texto.
- **Sky** (`--chart-blue` #5b8fa3; fondo #dfe9ed; borde #b9cdd4; tinta #2f5c6b): normal, cobertura, territorio, información e interacción. Barra `--chart-blue-fill` #8fb6c4; marca #5b8fa3.
- **Butter** (`--chart-butter` #b8862b; fondo #f4e7c6; borde #e2cd9b; tinta #7a5716): atención, riesgo leve, pendientes. Barra `--chart-butter-fill` #d8b566; marca #b8862b.
- **Peach** (`--chart-peach` #b06f4f; fondo #f4d9c8; borde #e3bca3; tinta #8b4a2f): anemia leve, paso intermedio. Barra `--chart-peach-fill` #d79a74; marca #b06f4f.
- **Blush** (`--chart-blush` #a85a52; fondo #f3ded6; borde #e2bdb2; tinta #8a3d32): moderada/severa, alerta, social pastoral. Barra `--chart-blush-fill` #cf8b7c; marca #a85a52.
- **Interactive** (`--interactive` #2f5c6b; hover #244b58; `On Interactive` #f4efe5): enlaces, selección, pestañas activas, checkboxes. El CTA nunca usa este azul: usa `--action`.

### Secondary
- **Butter** (mantequilla): atención y riesgo leve. Relleno `#b8862b`, fondo `#f4e7c6`, texto `#7a5716`.
- **Sky** (azul): segundo distrito, cobertura e información. Relleno `#5b8fa3`, fondo `#dfe9ed`, texto `#2f5c6b`.

### Tertiary
- **Blush** (rubor): anemia moderada/severa y casos críticos. Relleno `#a85a52`, fondo `#f3ded6`, texto `#8a3d32`.
- **Peach** (durazno): anemia leve; separa «riesgo» de «moderada».
- **Normal / Success:** azul Sky. La confirmación y el estado normal usan el azul de la familia, no verde; el verde queda solo en el logo.

### Neutral
- **Canvas** (#f2ece1): fondo de página.
- **Paper** (#f5f0e6): fondo del área de contenido.
- **Sunken** (#efe8db): superficie hundida (cabecera de tabla, campo en reposo). La pista de barra usa `--chart-track`, no Sunken: una sola pista para todas las medidas.
- **Hover** (#ece4d6): estado hover neutro. No lleva tinte de marca.
- **Surface** (#fbf8f1): tarjetas, paneles y modales.
- **Ink** (#1b1a17): texto principal y cifras. **Ink Soft** (#5c574d): texto secundario. **Ink Dim** (#6f685c): rótulos, notas y metadatos.
- **Rule** (#e0d8c9): bordes y divisores. **Rule Strong** (#a89d8b): foco y hover de borde. **Rule Mid** (#c8bfae): paso intermedio para checkboxes y marcos que no llegan a Rule Strong.
- **On Action** (#f4efe5; oscuro `#12110f`): tinta sobre el primario neutral. **On Interactive** (#f4efe5; oscuro `#12110f`): tinta sobre el azul de selección. **On Solid** (#ffffff; oscuro `#00130c`): tinta sobre cualquier relleno sólido saturado (rojo, ámbar, azul). **On Scrim** (#ffffff): tinta sobre un velo oscuro que se mantiene oscuro en ambos temas.

### Warm Register (global)

El sistema usa un registro cálido de neutros. Los valores viven en `variables.css`; el dashboard conserva alias `--dash-*` que apuntan a los tokens núcleo, no una paleta paralela.

| Rol | Claro | Oscuro |
|---|---|---|
| Papel (`--dash-paper` → `--bg-base`) | `#f5f0e6` | `#12110f` |
| Superficie (`--dash-surface` → `--surface-1`) | `#fbf8f1` | `#1b1915` |
| Superficie hundida (`--dash-surface-2` → `--surface-2`) | `#efe8db` | `#191713` |
| Hover (`--dash-hover` → `--surface-hover`) | `#ece4d6` | `rgba(244,239,229,0.08)` |
| Regla (`--dash-rule` → `--border-subtle`) | `#e0d8c9` | `#2f2b25` |
| Regla fuerte (`--dash-rule-strong` → `--border-bright`) | `#a89d8b` | `#8a8172` |
| Tinta (`--dash-ink` → `--text-main`) | `#1b1a17` | `#f4efe5` |
| Secundaria (`--dash-muted`) | `#5c574d` | `#c9c2b4` |
| Dim (`--dash-dim`) | `#6f685c` | `#a39b8c` |
| Normal (`--dash-green`, azul Sky) | `#2f5c6b` | `#cfe2e8` |
| Ámbar texto (`--dash-amber`) | `#7a5716` | `#f0dfb8` |
| Rojo texto (`--dash-danger`) | `#8a3d32` | `#f0d0cb` |
| Azul texto (`--dash-info`) | `#2f5c6b` | `#cfe2e8` |

**Contraste:** tinta sobre papel 15,3:1; dim sobre papel 4,85:1; la acción neutral da 15,2:1 en claro y 16,5:1 en oscuro; el azul interactivo #2f5c6b sobre papel da 6,4:1; la tinta de cada familia sobre su fondo pastel supera 5:1. El verde no entra en la interfaz. El dim y el ámbar de la maqueta original se corrigieron para pasar AA en texto pequeño; no se usan los valores `#8b8478` ni `#b45309` sobre papel.

**The Warm Register Rule.** El registro cálido es global: los tokens núcleo de `variables.css` son la fuente. `--dash-*` son alias del dashboard y no se duplican en otras hojas.

### Login Showcase

La pantalla de acceso es una composición de 1040 px en dos columnas a partir de 1080: panel de programa (52 %) y tarjeta (48 %). Usa un registro **frío** que no altera el resto del producto: papel `#eef2f2`, panel `#d9e7ec`, superficie `#fafcfc` y tinta `#17201f`; en oscuro, `#0f1314`, `#16232a`, `#161c1d` y `#e8f0f1`. Los tokens se declaran sobre `body` en la propia página, y se **vuelven a declarar los que el núcleo deriva de otro** (`--action`, `--border-focus`): `var()` se resuelve donde se declara, así que heredar el valor calculado en `html` dejaría la tinta cálida. El panel lleva la marca, el programa en 40 px y los cuatro servicios en filas con el punto de su familia y reglas de 1 px. La tarjeta no usa cajas: el campo es una **línea de 1 px** con el rótulo en versalitas 11/800 en el azul de interacción, y el foco de teclado dibuja 2 px de tinta más el rótulo en tinta, porque un anillo no cabe en un campo sin caja. Los campos miden 40 px (44 en táctil) con texto de 15 (16 en táctil); el error cambia la línea a la tinta de alerta. Escala de la pantalla: 40 (título del panel), 26 (título de la tarjeta), 22 (diálogo), 15 (cuerpo), 13 (apoyo), 12 (pie y enlace) y 11 (rótulos). El CTA mide 44 y usa la acción neutral; la pulsación comprime a `scale(0.97)` uniforme. El acento de la tarjeta es el azul de interacción del sistema, no un color nuevo, y el verde sigue sin entrar en la interfaz: el logo es su único soporte. El titular es «Un expediente por usuario.»: la interfaz nombra a la población como usuario («Padrón de Usuarios», «Usuarios acompañados»); «beneficiario» es vocabulario del modelo de datos y no se escribe en pantalla. La tarjeta no publica usuarios de prueba ni credenciales de demostración. En móvil el panel se convierte en cabecera de color, la tarjeta va debajo con el titular a 30 px y el botón de tema queda solo con icono; el pie usa `env(safe-area-inset-bottom)` y la cabecera compensa el notch con `env(safe-area-inset-top)`. El diálogo usa radio 16, sombra Overlay y 440 px, y hereda el mismo campo de línea. El bloque de estilos es una sola capa mobile-first: no se admite una segunda tanda de overrides.

### Dark Theme

No es una paleta nueva: son los mismos roles con otros valores. El fondo es un negro cálido para separar al máximo en pantallas mates y con luz ambiente alta, sin la dureza del blanco puro sobre negro.

| Rol | Claro | Oscuro |
|---|---|---|
| Canvas / fondo | `#f2ece1` | `#12110f` |
| Surface (tarjeta) | `#fbf8f1` | `#1b1915` |
| Paper (hundido) | `#efe8db` | `#191713` |
| Rule | `#e0d8c9` | `#2f2b25` |
| Rule Strong | `#a89d8b` | `#8a8172` |
| Rule Mid | `#c8bfae` | `#4a443a` |
| Ink | `#1b1a17` | `#f4efe5` |
| Ink Soft | `#5c574d` | `#c9c2b4` |
| Ink Dim | `#6f685c` | `#a39b8c` |
| Action | `#1b1a17` | `#f4efe5` |
| Action Hover | `#2b2a26` | `#ffffff` |
| On Action | `#f4efe5` | `#12110f` |
| Sky (fondo / marca / relleno / tinta) | `#dfe9ed` / `#5b8fa3` / `#8fb6c4` / `#2f5c6b` | `#1c2a31` / `#8fb6c4` / `#8fb6c4` / `#cfe2e8` |
| Butter (fondo / marca / relleno / tinta) | `#f4e7c6` / `#b8862b` / `#d8b566` / `#7a5716` | `#2e2718` / `#d8b566` / `#d8b566` / `#f0dfb8` |
| Peach (fondo / marca / relleno / tinta) | `#f4d9c8` / `#b06f4f` / `#d79a74` / `#8b4a2f` | `#33241d` / `#d79a74` / `#d79a74` / `#f0d3c2` |
| Blush (fondo / marca / relleno / tinta) | `#f3ded6` / `#a85a52` / `#cf8b7c` / `#8a3d32` | `#33201f` / `#cf8b7c` / `#cf8b7c` / `#f0d0cb` |
| Interactive | `#2f5c6b` | `#9fc4d0` |
| On Interactive | `#f4efe5` | `#12110f` |
| On Solid | `#ffffff` | `#00130c` |
| On Scrim | `#ffffff` | `#ffffff` |

El logo conserva su verde propio (`#00b494`); no es un token de interfaz ni se usa fuera del asset.

### Named Rules
**The Logo Triad Rule.** El rojo, el amarillo y el azul del logo vuelven como tríada de datos en tintes pastel: azul normal/cobertura/interacción, mantequilla atención, durazno leve y rubor severo. El verde del logo no entra en la interfaz.

**The Pastel Data Rule.** El color de datos se compone en tres pasos: fondo pastel para chips y superficies, relleno pastel para toda barra de datos, y tinta oscura para el texto. Las barras usan `--chart-*-fill` en cualquier grosor (clínica, cobertura, distritos, evaluación, fuerza de contraseña); los puntos de 6 px usan `--chart-*` (marca), un paso más oscuro que sobre papel conserva el contraste. En oscuro ambas capas coinciden. Nunca se llena una tarjeta entera de pastel, nunca se usa pastel en un botón primario y nunca se escribe blanco sobre pastel.

**The Blue Interactive Rule.** El azul (`--interactive`/`--brand-fill`) es el color de enlaces, selección, pestañas activas y checkboxes. El CTA y los botones primarios no lo usan: siguen en tinta (`--action`). La selección se lee en azul; la acción se lee en tinta.

**The Clinical Color Rule.** El color codifica estado y serie de datos; no decora. Normal es azul Sky; atención es Butter; leve es Peach; severo es Blush. El verde solo vive en el logo.

**The Logo-Only Green Rule.** El verde vive únicamente en el logo. No rellena, no escribe, no enfoca, no marca estado ni selección. El logo es un asset; `logo-green` pertenece al asset, no a la interfaz. Los nombres legacy `--gt-green`, `--brand-green-deep` y `--chip-green-bg` se conservan por compatibilidad y resuelven a la tríada pastel; no pintan verde.

**The Ink Action Rule.** La acción primaria es la tinta del tema: `#1b1a17` en claro y `#f4efe5` en oscuro. No usa `--brand-fill`; el azul es interacción, no acción. `--action`, `--action-hover` y `--on-action` son los únicos tokens del primario. `--brand-*` es la familia interactiva (azul/pastel) y no se usa para el CTA.

**The Action Ink Rule.** La tinta del primario neutral es `On Action` (crema en claro, casi negra en oscuro); la del azul de selección es `On Interactive` (la misma pareja). La tinta de un relleno saturado (rojo, ámbar, azul) sigue siendo `On Solid` (blanco en claro, casi negra en oscuro). No hay `On Brand` verde.

**The Empty Value Rule.** Ningún valor ausente se escribe con un guion. En texto legible, mientras llega el dato se usa `Cargando…`; si el dato no existe y el usuario puede completarlo, se muestra una acción directa con nombre concreto (`Agregar correo`, `Agregar teléfono`) que abre el formulario y enfoca ese campo. Si el dato es de solo lectura o derivado, se usa `No disponible`. En cifras, el HTML trae `······` solo como marcador interno que se sustituye antes del primer pintado: si hay snapshot en caché se escribe el valor real sin animar, para que no aparezca un 0 de milisegundos; si no lo hay se escribe `0` con `data-contador-valor="0"` y `AnimationEngine.contar` anima la subida o la bajada cuando llegan los datos. El 0 es el estado de una cuenta sin fuente, no una estimación. Un texto no debe usar 0 en lugar de una acción o de `No disponible`.

**The Quiet Focus Rule.** El foco con puntero no cambia el aspecto del campo: no hay halos, brillos ni `box-shadow` al hacer clic. El foco de teclado conserva un único anillo de 2 px con offset 2 en `--border-focus`, declarado solo en `:focus-visible`. Un campo en error se distingue por el texto de ayuda y el borde del estado, nunca por una aureola.

**The Contrast Per Theme Rule.** El contraste se verifica dos veces, una por tema. Un texto que pasa en claro puede fallar en oscuro porque los tokens de tinta cambian de valor.

## Typography

**Display Font:** Manrope (fallback `sans-serif`)
**Body Font:** Manrope (una sola voz en todo el sistema)
**Numeric:** Manrope con `font-variant-numeric: tabular-nums` en toda cifra alineada.

**Character:** Una sola familia con pesos de 300 a 800. La jerarquía se resuelve por tamaño y posición; el peso se usa para densidad, nunca para gritar.

### Hierarchy
- **Metric** (500, 40 px, −0.035em): la cifra de una placa de KPI. Una por placa.
- **Metric Compact** (800, 30 px): variante para cabeceras clínicas densas que ya compiten con otras cifras. No es el valor por defecto.
- **Metric Secondary** (700, 26 px): porcentaje de detalle en tarjetas de datos.
- **Metric Light** (300, 30 px, −0.04em): cifras del panel rápido de salud; el trazo fino las separa de las métricas de cabecera.
- **Data Value** (700, 20 px): cifra de banda clínica o de fila de datos.
- **Title** (700, `clamp(18px, 4.5vw, 22px)`, −0.02em): título de página.
- **Panel Title** (800, 14 px, −0.01em): encabezado de panel de datos. Convive con icono de 16 px.
- **Card Title** (700, 16.5 px): encabezado de tarjeta de contenido.
- **Subtitle** (400, `clamp(12.5px, 3.2vw, 14px)`, 1.45): subtítulo de página, en Ink Muted.
- **Body** (400, 15 px, 1.5): texto corriente. **Body Small** (400, 13 px): celdas de tabla y apoyo.
- **Label** (800, 11 px, 0.1em, mayúsculas): rótulo de KPI y cabecera de tabla.
- **Caption** (400, 12.5 px): notas y contexto.
- **Micro** (600, 9.5 px): conteos que acompañan a una cifra.

### Named Rules
**The Single Metric Rule.** Cada tarjeta declara una sola cifra dominante. Los conteos que la acompañan se quedan en 9.5–11 px y peso ≤ 600; nunca se igualan al número principal.

**The Tabular Rule.** Toda cifra que forme columna o se compare verticalmente lleva `font-variant-numeric: tabular-nums`.

**The Closed Ramp Rule.** Solo existen estos tamaños: 9.5, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 15, 16, 16.5, 20, 22, 26, 30, 40 px, más el `clamp` del Title. Un tamaño nuevo se añade al contrato antes de usarse. **15** es el texto de campo en escritorio; **16** el de táctil, mínimo de iOS para no ampliar la página al enfocar. No se usan para prosa.

**The Panel vs Card Rule.** El título de un panel de datos es más pequeño que el de una tarjeta de contenido: 14/800 frente a 16.5/700. El panel gana densidad; la tarjeta gana lectura.

**The Code Exception.** El texto de código (p. ej. la clave temporal) usa pila monoespaciada para distinguir caracteres; no es texto corrido y no sustituye a Manrope en la prosa.

## Layout

Área de contenido con 24 px de padding en escritorio, 16/14 px por debajo de 900 px y 12/10 px por debajo de 640 px. Las vistas apilan bloques cada 24 px.

Rejillas del tablero, en este orden:
- **KPI:** `repeat(auto-fit, minmax(230px, 1fr))`, `gap` 20, margen inferior 20. En el dashboard son tres placas en una sola superficie; en el resto de las vistas, cuatro.
- **Paneles de datos:** `repeat(auto-fit, minmax(min(100%, 340px), 1fr))`, `gap` 20.
- **Contenido:** `repeat(auto-fit, minmax(350px, 1fr))`, `gap` 20.

### Subviews

- Una sección que pertenece a un servicio vive **dentro de su página madre** como panel (`.social-subview-panel`), no como página suelta ni como entrada de sidebar.
- La URL de la subvista es la de la madre con su selector: `?tab=` en ASP y `?subview=` en Salud.
- El sidebar mantiene activo al padre; la subvista actualiza el título del documento y `aria-selected`.
- Las rutas antiguas se conservan como redirección ligera, no como una segunda implementación.
- Ejemplos: BTF en `/social?tab=btf`; JAC en `/salud?subview=jac`.

### Dashboard Layout

- **Hero:** `1.3fr 1fr 1fr` sin gap; una sola superficie con divisores de 1 px.
- **Clínica + atención:** `1.55fr / 0.75fr`, gap 20.
- **Servicios:** `repeat(3, 1fr)`, gap 18.
- **Territorio + equipo:** `1.6fr / 0.75fr`, gap 20.
- **Breakpoints:** 1080 px (hero a dos columnas, clínica y territorio a una, atención primero), 900 px (márgenes del viewport), 820 px (servicios a una, clínica apilada, bandas 2×2), 640 px (hero a una, matriz en bloques), 480 px (bandas a una).

Breakpoints generales: 1024 px (KPI a dos columnas), 900 px (padding reducido), 640 px (KPI 2×2, cabeceras apiladas), 420 px (se ocultan las etiquetas de acción y queda el icono).

El ancho lo manda el contenido: las tablas se desplazan dentro de su tarjeta antes que romper la página. La densidad es compacta: filas de 11 px de padding vertical; tarjetas de 18–22 px de padding.

## Elevation & Depth

Sistema plano con borde. La tarjeta se separa del lienzo con `1 px solid Rule` y una única sombra ambiente muy tenue. No hay sombras estructurales ni capas apiladas dentro de una tarjeta: una tarjeta dentro de otra es un error de composición, no una variante.

En tema oscuro la sombra difusa desaparece y el borde asume toda la elevación; solo queda un anillo tenue de 1 px y la sombra profunda de los menús.

### Shadow Vocabulary
- **Small** (`0 1px 3px rgba(0,0,0,0.06)`): controles, chips, miniaturas y estados activos. No compite con la tarjeta.
- **Ambient** (`0 10px 25px -5px rgba(0,0,0,0.08)`; en claro `0 4px 16px -2px rgba(15,23,42,0.08), 0 1px 3px rgba(15,23,42,0.05)`): tarjetas, paneles, placas y su hover.
- **Overlay** (`0 16px 40px -8px rgba(15,23,42,0.18), 0 6px 16px -8px rgba(15,23,42,0.12)`; en oscuro `0 0 0 1px rgba(255,255,255,0.05), 0 20px 40px -16px rgba(0,0,0,0.9)`): modales, menús, popovers y tooltips.
- **Press** (sin token): el feedback de presión se resuelve con `transform: scale(0.96)`, no con sombra. Excepción: los controles que **anclan un panel** (el disparador de filtros) no mueven su caja; el panel se coloca al soltar y seguiría al botón durante la entrada. Ahí la presión es `filter: brightness(0.95)`, que solo pinta.

### Named Rules
**The Single Border Rule.** Una superficie = un borde de 1 px + una sombra ambiente. Si necesitas una segunda caja, el problema es la jerarquía, no la profundidad.

**The No Glow Rule.** No se permiten sombras de color (`rgba` del estado) para decorar tarjetas de alerta o tendencias. El estado ya lo dice el color del texto y del borde.

## Shapes

Radios cortos y contenidos: 6 px para controles pequeños, 10 px para botones, campos y desplegables, 16 px para tarjetas, paneles y placas, `9999px` solo para puntos de estado, avatares y controles circulares.

No se usan 4, 8, 12 ni 20 px en superficies, con dos excepciones documentadas: las **hojas inferiores** llevan 20 px solo en las esquinas superiores, porque nacen del borde de la pantalla y el radio inferior no existe; y las **opciones dentro de un marco de 6 px** derivan su esquina con `calc(var(--radius-sm) - 2px)` para que el resalte quede concéntrico con el marco. Las marcas de datos conservan sus medidas: pista uniforme `--chart-track`, barra de 3–10 px y punto de estado de 50 %.

## Components

### Page Header
- **Title:** rol Title, Ink, y el **único `h1` de la página**. La marca del sidebar y del login es texto, no un encabezado. Las secciones van en `h2` y las subsecciones en `h3`.
- **Subtitle:** rol Subtitle, Ink Dim, 4 px de separación.
- **Separation:** 32 px entre el bloque de título y el primer contenido de la vista (24 px del `gap` de `.app-view` + 8 px de margen de la cabecera). La cabecera nunca arranca pegada a las tarjetas.
- **Actions:** icono de 36×36 con borde Rule y radio 10; texto visible solo si hay espacio.
- **Mobile:** bajo 640 px, título y acciones se apilan; bajo 420 px la acción queda solo con icono, con un objetivo táctil de 44×44.

**The Single H1 Rule.** Cada página declara un solo `h1`: el título de la vista. La marca del sidebar y la del login se dibujan como texto, nunca como encabezado; las secciones de la vista son `h2` y las subsecciones `h3`. Un modal abierto es un contexto nuevo y su título es `h2`.

### Data Panel (signature)
- **Skin:** Surface, borde Rule, radio 16, sombra ambiente, padding 18/20/10.
- **Head:** flex con línea base compartida; icono 16 del color del área; Panel Title; enlace de 11/600 en Ink.
- **Rows:** 15 px de padding vertical, divisor Rule de 1 px, sin caja por fila.
- **States:** vacío con mensaje centrado y borde discontinuo; cargando y sin conexión usan el mismo espacio.

### Card (content)
- **Skin:** la misma que el panel, con padding 22.
- **Head:** Card Title + acción opcional alineada a la derecha.
- **Uso:** listas, bitácoras y fichas. Nunca contiene otro panel.

### KPI Plate
- **Skin:** superficie, radio 16, padding 18/20, sombra ambiente.
- **Label:** rol Label, Ink Dim. **Value:** rol Metric, Ink. **Context:** 12.5/500, Ink Soft.
- **Alert variant:** fondo `rgba(239,68,68,0.05)`, borde `rgba(239,68,68,0.26)`, textos en Alert Ink.
- **Compact variant:** Metric Compact (30/800) para cabeceras clínicas densas; se declara explícitamente.

### Status Mark

- **Forma:** punto de 6 px + etiqueta 12.5/600 en Ink Soft, separados 7 px. Sin fondo, sin borde, sin padding ni radio: la fila ya tiene su regla de 1 px y no necesita una caja dentro.
- **Color:** solo el punto. Sky (normal), Butter (atención o pendiente), Sky (informativo), Blush (crítico), Peach (severo), gris (sin dato o inactivo). La etiqueta no cambia de color: la palabra dice el estado y el color lo confirma, así el dato sobrevive a la impresión, al daltonismo y al tema oscuro.
- **Implementación:** `.status-mark` + `.status-mark-dot` en `components.css`; variantes `--ok`, `--warn`, `--info`, `--danger`, `--severe`, `--idle`. El punto es `aria-hidden`; el texto va siempre y no se sustituye por el color.
- **Los otros dos trabajos:** un conteo va en micro (9.5/600, Ink Dim, `tabular-nums`) junto a su etiqueta, sin contenedor; una etiqueta o categoría usa Chip (radio 6, tinte al 9 %). Solo el estado lleva marca.
- **Auditoría:** la severidad (“Sensible”, “Rutinario”) usa esta marca de punto + palabra; no se dibuja como píldora.

**The No Badge Rule.** Ningún estado, conteo o etiqueta se dibuja como píldora con fondo tintado y borde. El badge metía una caja y un óvalo donde el sistema pide un punto, una palabra o una regla de 1 px, y repetía en color lo que la fila ya decía. Si algo necesita fondo para leerse, el problema es la jerarquía: se corrige ahí, no añadiendo una insignia.

### Buttons
- **Neutral:** fondo Paper, borde Rule, Ink, 13.5/600, radio 10, padding 8/16.
- **Primary:** fondo Action (`--action`: #1b1a17 en claro; #f4efe5 en oscuro), tinta `On Action` (crema en claro; casi negra en oscuro) y Sombra Small; solo la acción que cierra la tarea. El hover usa `--action-hover` (#2b2a26 en claro; #ffffff en oscuro). El azul interactivo no es relleno de acción; `--brand-fill` es la familia de selección y enlaces, no el CTA.
- **Micro action:** 30×30 con icono en puntero fino; con puntero grueso, 44×44. Toda acción táctil mide al menos 44 px de alto (PRODUCT.md).
- **Hover / Focus:** fondo Hover, borde Rule Strong; foco visible con anillo de 2 px de `--border-focus` (#1b1a17 en claro; #f4efe5 en oscuro), 15,2:1 / 16,5:1. El verde no se usa para el foco.

### Downloads / Exports
- **Una sola acción:** todas las secciones usan “Exportar CSV”. Nunca “Descargar”, “Exportar” o “Descargar CSV” como variantes.
- **Dos presentaciones permitidas:** icono solo (`.btn.btn--secondary.btn--icon.export-btn`, 38 px, con recuadro como ordenar/filtrar) en toolbars; icono + texto (`.btn.btn--secondary.export-btn`, 34/38 px) en cabeceras y modales. Nunca es la acción primaria.
- **Un solo flujo:** contar lo visible → si no hay datos, avisar → confirmar (modal; aviso inferior en Android) → marcar el botón ocupado → generar → avisar → restaurar.
- **Un solo formato:** UTF-8 con BOM, separador `;`, todas las celdas entrecomilladas (RFC 4180) y CRLF. Vive en `utils/exportacion.js` y `CsvExporter.descargar`.
- **Alcance:** se exporta el conjunto filtrado/visible, no la tabla completa.
- **Estados:** vacío “Sin datos para exportar”; éxito “Exportación lista”; error “No se pudo exportar”. El botón lleva `aria-busy` y se restaura incluso si falla.

### Inputs / Fields
- **Style:** fondo Paper, borde Rule, radio 10, padding 10/14, 14 px. En los modales los campos van sobre Paper para dar un paso de tono frente a la Surface del diálogo.
- **Focus (Quiet Focus):** los campos (`input`, `textarea`, `select`) nunca muestran `outline`, anillos gruesos ni halos `box-shadow` al enfocarlos con puntero o teclado (`outline: none; box-shadow: none;` en `base.css`). Como máximo, un cambio sutil de `border-color` a Rule Strong. Prohibido añadir `outline: 2px solid var(--border-focus)` en campos de entrada.
- **Error / Disabled:** error con texto y borde Alert; deshabilitado en Ink Dim.
- **Selects:** ningún `<select>` nativo se muestra sin mejorar. `src/scripts/ui/customSelect.js` los convierte al dropdown propio (`pdi-select` + `pdi-select-trigger` + `pdi-select-menu`, hoja `custom-select.css`): mismo `<select>` vivo para `id`, `name`, `value`, `required`, `disabled` y `onchange`; menú en `<body>` con `position: fixed` para que ningún modal lo recorte; entrada de 6 px + fundido en `--dur-norm` y salida en `--dur-fast`. Un `<select>` nuevo se mejora solo; si no se puede, se marca `data-pdi-select="native"` y se documenta la excepción.

### Tables
- **Header:** 11.5/700, 0.05em, mayúsculas, fondo Paper, borde inferior.
- **Cell:** 13 px, padding 11/14, borde inferior Rule, `tabular-nums` en columnas de cifras.
- **Hover:** fila en Hover. **Mobile:** acordeón de tarjetas con la misma jerarquía.

### Chip
- **Sede / etiqueta:** radio 6, padding 4/8, 10.5/600, tinte pastel de su familia (Sky, Butter o Blush) al 9 %, texto en la tinta de la familia.
- **Count:** rol Micro en Ink Dim, separado 6 px.

### Clinical Band (signature)
- **Grid:** `8px | 1fr | 88px | 64px`, gap 12, padding 15/0, divisor inferior.
- **Punto:** 6 px; normal Sky, riesgo Butter, leve Peach, moderada/severa Blush.
- **Textos:** nombre 13.5/700; nota 10.5/500 Ink Dim; rango 10.5/600 Ink Dim; cifra Data Value; conteo Micro.
- **Barra:** 4 px, pista `--chart-track`, relleno `--chart-*-fill` según banda, transición 600 ms `spring`. Las barras de medida del tablero comparten el mismo lenguaje, no el mismo grosor: la clínica del dashboard usa 10 px, la cobertura 4 px y el equipo 2 px, cada una según su función.
- **Orden fijo:** normal, leve, moderada/severa.
- **En el dashboard:** la franja se compone como prevalencia 30/800 + barra apilada de 10 px + cuatro columnas con punto, rango, porcentaje y conteo. La fila `8px | 1fr | 88px | 64px` se conserva para las vistas clínicas que necesitan el detalle por caso.

### Dashboard — Sala de situación

- **Estructura:** una página cálida, no una hoja única. Cabecera, hero de tres cifras, clínica y atención, tríada de servicios, territorio y equipo. Las tarjetas usan `--dash-surface` y `--dash-rule`; el fondo es `--dash-paper`.
- **Cabecera:** eyebrow 11.5/800 con las sedes activas, fecha en `h1` 30/700 y sello en vivo (punto + palabra). A la derecha, selector de sede/distrito (por `customSelect`) y exportación secundaria; en móvil el export comparte la fila de chips.
- **Hero:** tres placas en una sola superficie con divisores de 1 px: niños acompañados (40/500, distribución Comas/Carabayllo/Otras), cobertura de tamizaje (40/500, barra de 4 px y aviso de pendientes) y casos ASP activos (40/500, usuarios y casos abiertos). No son cuatro KPIs simétricos y no llevan regla al pie: la barra de cobertura, las mini barras y los puntos ya dicen la serie, y una tercera regla roja hacía que «Casos ASP» se leyera como alerta.
- **Clínica y atención:** `1.55fr / 0.75fr`. La clínica lleva prevalencia 30/800, barra apilada de 10 px (normal Sky, riesgo Butter, leve Peach, moderada/severa Blush) y cuatro bandas en columnas con punto, rango, porcentaje y conteo. La atención lista tres frentes con punto de estado y texto, sin enlace: la navegación vive en el sidebar. las filas con cero se ocultan y el vacío dice “Sin pendientes abiertos.” sin inventar un cero.
- **Servicios:** tres tarjetas (alimentación, educativo, ASP) con un cuadro de icono Ficha Mate de 30 px (`--surface-2`, borde `--border-subtle`, tinta `--text-main`); la cifra 30/800, las filas de desglose y la nota de cobertura en educativo. La cifra y las filas bastan; no se añade una barra decorativa. En móvil se leen como una sola tarjeta con filas divididas y la cifra 20/600 con su unidad en la misma línea base.
- **Territorio y equipo:** `1.6fr / 0.75fr`. La matriz es una tabla semántica con grupos (tríada troncal / iniciativas); en móvil cada grupo lleva una cabecera de cuatro etiquetas y filas compactas, y las filas en cero se atenúan sin barra. Las cabeceras de Comas y Carabayllo se tiñen Sky y Butter, y el equipo lista voluntarias por servicio con brechas en Butter y sin usuarios en gris, sin badges.
- **Móvil (B2):** ≤768 px el tablero deja la sala de situación por una jerarquía de cuatro pasos: cabecera y chips, urgencia de anemia en tarjeta Blush, dos prioridades en filas compactas y un pulso de tres cifras con su serie. Cierra con cuatro módulos 2×2 (Anemia, Servicios, Territorio, Equipo) que abren una hoja inferior estándar; la hoja clona la sección real ya renderizada, así que las cifras y el detalle no se duplican. Las secciones completas siguen en el DOM para el escritorio y para la hoja, ocultas en el tablero móvil.
- **Movimiento:** la barra de cobertura y la barra clínica dibujan una vez en la primera entrada (720 ms `spring`, `transform: scaleX()`); las cifras cuentan en `--dur-count` desde el valor visible. Sin cascada por sección. El hover vive en `(hover: hover) and (pointer: fine)`.
- **Responsive:** 1080 px (hero a dos columnas, clínica y territorio a una, atención primero), 900 px (márgenes del viewport), 820 px (cabecera en columna), 768 px (layout B2 y bottom sheets; la matriz del detalle usa cabecera por grupo y cero atenuado), 480 px (bandas a una, botón solo icono).
- **Estados:** si la capa no está en `ok`, las cifras muestran “—” (no 0), el sello dice “Sincronizando…” o “Sin conexión”, y la atención muestra carga o error. La prehidratación con la copia de sesión escribe los valores antes de que llegue la nube; la hidratación real siempre tiene la última palabra.
- **Navegación interna:** el `<header>` del topbar persiste entre páginas, igual que el sidebar, para que nombre, rol y avatar no parpadeen. Las rutas visibles del menú precargan su módulo con `modulepreload` en tiempo muerto (descarga y compila, no ejecuta); al navegar, la página entrante se pinta con su marcado real desde el primer frame: no hay esqueleto de bloques grises ni velo de contenido, y los datos se escriben encima cuando llegan. El esqueleto solo reaparece si la carga falla, como tarjeta de error con reintento. Auditoría muestra “Cargando bitácora…” mientras responde el servidor.
- **Navegación y color:** el activo del sidebar y el módulo activo son superficie `surface-2` sin borde, con el icono en azul interactivo; el foco de teclado conserva su anillo de 2 px con offset. El módulo activo usa punto + palabra, sin píldora; el punto de solicitudes pendientes es Butter. El dashboard no lleva enlaces de cabecera ni de tarjeta: el sidebar es la única salida y el azul interactivo se reserva para el resto del sistema.

### Territory Row
- **Grid:** `1fr 66px`, gap 14, padding 11/0.
- **Cifra:** Metric Secondary en Ink; segundo distrito en Sky.
- **Barra:** 4 px. **Sedes:** chips al pie, agrupados por distrito.

### List Rows
- **Priority:** avatar 26 (36 en móvil), nombre 13/700, meta 11/400 Ink Dim, marca de estado, acción al final.
- **Timeline:** hilo vertical de 1 px, punto de 10, hora en 11 Ink Dim, acción 12.5 Ink Soft, meta 10.5 en mayúsculas.

### Empty / Loading / Error
- **Empty:** centrado, padding 24/16, 12.5 Ink Dim, fondo Paper, borde discontinuo, radio 10.
- **Loading:** mismo espacio, texto «Cargando datos…».
- **Sin conexión:** «Sin conexión con la base de datos. Reintentando…». Nunca se afirma que no hay datos si la hidratación está en curso.

### Filter Panel (signature)
- **Estructura:** `FilterPanel.astro` dibuja contenedor, botón, cabecera (título, Restablecer) y el cuerpo con las facetas; `FilterField.astro` dibuja cada campo estándar (etiqueta, desplegable, opción «todos», opciones y contadores). En escritorio cada faceta es un desplegable dentro del panel de dos columnas; en móvil, un acordeón en el cuerpo. Las páginas solo pasan arrays de opciones y el manejador; lo que es un widget distinto (slider de edad, paneles de fecha) va en el slot del campo.
- **Marcador:** multiselección con checkbox; selección única con radio. El radio vive en `views-filters.css` una sola vez, no copiado por vista.
- **Estado:** `FilterStore` es la única fuente. Multiselección, selección simple, dominio abierto (roles, distritos sin catálogo), «marcar todas las opciones = Todas» y `activos()` viven ahí. Las vistas no repiten esa regla.
- **Contadores:** cada opción muestra cuántas coincidencias quedarían al elegirla, calculadas con la búsqueda y el resto de facetas (nunca con su propia selección). Las opciones con cero se deshabilitan. `FacetCounts` pinta la cifra y el estado; cada vista solo aporta sus datos y su predicado.
- **Escritorio:** popover en el top layer, anclado al botón con `anchor-name` / `position-anchor`. Debajo si hay hueco; si no, encima con el mismo anclaje. 540 px y dos columnas; la edad y las fechas nativas ocupan el ancho completo. Las facetas se abren como desplegables dentro del panel y la barra de filtros aplicados queda debajo de la barra de herramientas. El respaldo (sin anclaje) calcula y reancla a mano.
- **Móvil:** hoja inferior a 85dvh, cabecera con asa de arrastre real (40×4.5 px, centrada, con feedback al presionar) y cierre; el asa sigue el dedo 1:1, cierra pasados 75 px o un flick y vuelve elástica si el gesto es corto. Pie fijo con «Ver resultados (N)». La limpieza vive en la cabecera («Restablecer») y en los chips, no duplicada en el pie.
- **Estados:** contador de facetas activas en el disparador (píldora); chips descartables de lo aplicado; contador desde el total del paginador, no contando filas; vacío con «Limpiar filtros».
- **Accesibilidad:** `aria-expanded` / `aria-controls`, `role="dialog"`, foco al primer campo, trampa de Tab, Escape por capas (faceta y luego panel) y retorno al disparador; opciones con `role="checkbox"` o `role="radio"` y teclado.
- **Motion:** la hoja se despliega, no salta. El panel nace desde el borde que toca al disparador con un `clip-path` direccional, sube o baja 6 px y funde en 220 ms `ease-out`; pliega hacia ese mismo borde en 160 ms. El submenú de cada faceta conserva su gesto de 4 px en 175 ms. En móvil el acordeón de faceta anima su **altura** (`grid-template-rows: 0fr → 1fr`, 190 ms al abrir y 150 ms al cerrar) para que el cuerpo no cambie de golpe; en escritorio el menú de faceta flota y no altera la altura del panel. La barra de chips entra y sale con la misma técnica (175 ms) y el contador del pie se actualiza a los 80 ms, no 160. En móvil la hoja sube desde el borde inferior en un desplazamiento vertical puro, sin perspectiva ni escala, para que el texto no se deforme mientras viaja: entra en `--sheet-in` (400 ms) con la curva del cajón lateral y sale en `--sheet-out` (260 ms) con `--sheet-exit-ease`. El velo entra antes (140 ms) y se apaga con la curva y la duración de la salida, de modo que la página no reaparece mientras la hoja todavía baja. El contenido entra con la hoja, sin fundido escalonado; el compás queda para el popover de escritorio. La hoja se oculta con `visibility`, no con `display`, para que una pulsación rápida no la deje abierta e invisible a medio camino. Al filtrar no se relanza la cascada de filas: los resultados cambian en el sitio.
- **Pruebas:** `npm run test:filtros` recorre las siete vistas (apertura, dirección, scroll, foco, reinicio, auto-todos, móvil) y `npm test` cubre el store.

### Bottom Sheets (móvil)

- **Estructura:** `.modal-backdrop.drawer` con `.modal-box.drawer-box` (92dvh) para las fichas, o una hoja propia (filtros, sedes). El asa `.sheet-grab` mide 44 px de alto.
- **Cierre móvil:** la hoja no muestra X. Se cierra tocando el velo, arrastrando el asa o la cabecera hacia abajo, o con Escape. La X se conserva en el drawer de escritorio. El velo móvil no usa `backdrop-filter`: el desenfoque se reserva para los modales centrados.
- **Movimiento (deslizamiento):** la misma en las nueve fichas, la hoja de filtros y el detalle de sedes. La hoja sube desde su borde inferior en un desplazamiento vertical puro, sin perspectiva ni escala, para que el contenido no se deforme; entra en `--sheet-in` (400 ms) con la curva del cajón lateral y sale en `--sheet-out` (260 ms) con `--sheet-exit-ease`. El velo se apaga con la curva y la duración de la salida. El contenido entra con la hoja, sin fundido escalonado. Solo `transform` y `visibility`; el lienzo de firma y el estado del pie se restauran al terminar la entrada.
- **Gesto:** arrastre 1:1 con captura de puntero, cierre a 80 px o con un flick y retorno elástico de 260 ms. Al cerrar por arrastre, el estado se retira al terminar la salida, con temporizador solo como respaldo.
- **Accesibilidad:** `inert` y `aria-hidden` mientras están cerradas; Escape cierra la hoja superior; foco al primer control al abrir y retorno al disparador al cerrar. La hoja de sedes se anuncia como diálogo modal con el nombre de la sede, atrapa el tabulador y ofrece un cierre visible además del asa.
- **Rendimiento:** el aviso de composición (`will-change`) queda solo en la hoja que recorre la pantalla, no en cada modal ni en el telón.

### Motion

- **Pulsación:** todo botón comprime a `scale(0.97)` en `--dur-fast`, con `--surface-3` y borde `--text-dim` en neutros; los primarios conservan su relleno y bajan `brightness(0.96)`. El botón de filtros no mueve su caja porque ancla el panel: allí solo cambia el tinte.
- **Dropdowns:** todo menú entra con fundido + 6 px en `--dur-norm` y sale en `--dur-fast`, con `@starting-style` y `display … allow-discrete`. El subnivel de facetas dentro del panel conserva su gesto de 4 px / 175 ms.
- **Hover:** todo `:hover` con efecto visual vive dentro de `@media (hover: hover) and (pointer: fine)`. En táctil el navegador deja el hover pegado tras el toque y el control parece seguir pulsado. `tests/motion-guard.test.js` lo impone.
- **Transiciones:** nunca `transition: all`. Se enumeran las propiedades visuales (`background-color`, `border-color`, `color`, `box-shadow`, `transform`, `opacity`, `filter`); animar `width`, `height` o `padding` provoca layout. El test también lo prohíbe.
- **Curvas:** todas salen de `variables.css` (`--ease-out`, `--ease-spring`, `--ease-smooth`, `--ease-drawer`, `--sheet-*`). No hay curvas con sobrepaso ni duraciones escritas a mano en las transiciones: `--dur-press`, `--dur-fast`, `--dur-popover`, `--dur-norm`, `--dur-panel`, `--dur-nav`, `--dur-rail`, `--dur-theme`, `--dur-bar`, `--dur-count` y `--dur-highlight`.
- **Keyframes:** una sola definición por nombre, en `base.css`. Las hojas de vista no redeclaran animaciones compartidas; el test falla si aparece un duplicado. `slideUp` y `pulseHighlight` se retiraron por no usarse.
- **`will-change`:** solo en elementos con movimiento real y continuo (sidebar, hojas, fantasma de arrastre). No se deja en tarjetas, botones o toasts por un hover puntual.
- **Cascadas:** una lista escalona su entrada una sola vez por contenedor. En re-renders (cambiar de pestaña, resolver, filtrar) las filas o tarjetas cambian en el sitio. `.social-requests-grid` usa `.social-cards--entrada` solo en el primer montaje.
- **Scroll:** sin scroll snap y sin GSAP. No hay parallax de login: el scroll suave vive en `ScrollManager`; `ScrollAnimations.js` se retiró con el showcase.
- **Carga y navegación:** `astro.config.mjs` activa `prefetch` con `hover` y `prefetchAll`; además, una vez que los datos están en memoria, `LoadingState` pide en tiempo muerto las rutas principales (`/dashboard`, `/padron`, `/salud`, `/social`, `/voluntariados`, `/auditoria`). En desarrollo, `vite.server.warmup.clientFiles` pretransforma las entradas de página, vistas y núcleo al arrancar, para que la primera visita no compile 0,6–2,7 s.
- **Estados vacíos y contadores:** el vacío entra con un fundido de `--dur-norm`; un contador que cambia de valor pulsa 260 ms con `contadorPulso`. El primer pintado no pulsa. Las cifras métricas usan `AnimationEngine.contar()`: cuentan desde el valor visible, no desde 0, y la primera pintura con datos se escribe directa. La fila o tarjeta que acaba de cambiar se marca con `destacar()` (`--dur-highlight`); no se relanza la cascada de filas.
- **Dashboard:** la barra de cobertura y la barra clínica se dibujan una vez en la primera entrada (720 ms `spring`); las cifras cuentan desde el valor visible; no hay cascada por sección. El registro cálido no cambia la mecánica.
- **Navegación entre páginas:** el mismo empuje lateral de Social en ambos anchos. El contenido viaja 6 % de su ancho en escritorio y 12 % en móvil, con 260 ms de entrada (`--ease-spring`) y 160 ms de salida (`--ease-out`); el saliente recorre 1,1 veces ese desplazamiento y se funde. La dirección la fija `Navigation` en `data-page-dir` según el orden del menú y se retira al terminar. La raíz no funde, así que el sidebar y el topbar no parpadean. La profundidad contenida (`pdiPageDepthIn/Out`) queda como respaldo para las rutas fuera del menú.
- **Subpaneles:** en Social, un solo gesto para las tres pestañas: el panel nuevo empuja al anterior en el sentido del orden (9 % del ancho del panel en escritorio y 12 % en móvil, no una medida fija: 24 px sobre 1120 px eran el 2 % y se leían como un fundido), con 260 ms de entrada y 160 ms de salida. El panel nuevo se aclara en el primer 30 % del recorrido y luego viaja opaco, y el saliente recorre 1,1 veces ese desplazamiento, para que los dos se separen y el gesto se lea como empuje. La raíz y el `<main>` no se animan, así que el sidebar y el topbar no parpadean y el contenido no sube mientras el panel empuja. La dirección la fija `switchSocialTab` en `data-social-dir` y se retira al terminar; sin View Transition, el mismo empuje se anima sobre el panel. En el expediente, la sección viaja sola: se retira un momento el nombre del `<main>` y la raíz no funde, de modo que el sidebar y el topbar no parpadean. La salida dura `--dur-fast` y la entrada `--dur-norm` con una espera de la mitad de la salida: la sección nueva no empieza hasta que la vieja se apagó, así que nunca se leen dos secciones superpuestas. El sentido sigue al orden del sidebar (bajar entra desde abajo, subir desde arriba) con 4-7 px de recorrido. Donde no exista View Transition, un fundido de respaldo de `--dur-fast`; nunca las dos a la vez.
- **Movimiento reducido:** el producto consulta `prefers-reduced-motion: reduce`. Se retiran escalas, traslaciones, cascadas y transiciones espaciales; se conservan opacidad, color, borde y sombra para que el cambio de estado siga siendo legible. El contador de cifras escribe el valor final de inmediato. `tests/motion-guard.test.js` exige el bloque.

### Iconografía

- **Familia:** Hugeicons Free **4.4.0** (MIT), trazo redondeado sobre retícula de 24. Los 62 iconos que usa el producto están **vendorizados** en `src/data/hugeicons.js`; no hay dependencia npm ni peticiones en runtime. `scripts/generar-hugeicons.mjs` fija la versión y regenera el archivo.
- **Fuente única:** `src/data/iconos.js` expone los alias semánticos (`accion.cerrar`, `nav.desplegar`, `estado.pendiente`…) y las dos puertas de render: `Icon.astro` para plantillas y `iconHtml()` / `iconBody()` para las vistas que construyen HTML por JS. Las vistas no escriben `<svg>` ni conocen nombres del set.
- **Trazo:** token único `--icon-stroke: 1.75` en `src/styles/iconos.css`. Ningún path lleva `stroke-width` incrustado; un cambio de peso se hace en un solo sitio. El color siempre es `currentColor`.
- **Tamaño:** lo fija la vista o el CSS existente. `size={null}` deja que el CSS dimensione; los selectores `.nav-btn svg`, `.btn-action svg`, `.audit-search-icon`, `.filter-caret` y `.caret` siguen mandando.
- **Accesibilidad:** decorativo por defecto (`aria-hidden="true"`); con `title` pasa a `role="img"` + `aria-label` + `<title>`. Los botones icono-only conservan su `aria-label`, que no se sustituye por el icono.
- **Excepciones (no son iconografía de sistema):** la silueta y los dos rostros de avatar del expediente, la serie de hemoglobina, la mascota del foco y su cursor de ayuda. El login no añade iconos fuera del set. `tests/iconos-guard.test.js` impide que aparezcan nuevos `<svg>` fuera de esa lista.
- **Contenedores de iconos (Ficha Mate):** toda caja de icono en cabeceras de tarjeta, subvistas o modales (`.settings-card-icon-box`, `.social-subview-icon-box`, `.deriv-modal-icon`, `.expediente-icon-box`, `.dash-servicio-icon`) usa **Ficha Mate**: fondo `var(--surface-2)`, borde `1px solid var(--border-subtle)`, tinta `var(--text-main)` y radio `8px` (`7px` en 30×30). Las cabeceras estáticas nunca tienen efecto `:hover` en la caja del icono.
- **Prohibido:** hex en paths, `stroke-width` por instancia, importar Hugeicons en runtime, duplicar geometría en una vista y cajas de iconos con fondos pastel translúcidos, bordes de color o tintes neón (`.blue`, `.amber`, `.green`). Si falta un icono, se añade al generador y se regenera.

## Do's and Don'ts

### Do:
- **Do** usar las primitivas compartidas (`.card`, `.panel`, `.kpi-plate`, `.data-table`, `.status-mark`, `.form-control`, `.btn-action`) antes de crear una clase.
- **Do** mantener una sola cifra dominante por tarjeta y una sola barra por fila.
- **Do** resolver hover, foco y estados con los tokens de `variables.css`.
- **Do** usar `tabular-nums` en toda cifra alineada.
- **Do** dejar el borde de 1 px como separador principal; la sombra es solo ambiente.
- **Do** verificar cada pieza en claro, en oscuro, en escritorio y en móvil antes de darla por terminada.
- **Do** declarar los tokens de un componente compartido en su propia hoja, una vez por tema, en lugar de parchear la vista.
- **Do** usar los tokens núcleo cálidos en todas las vistas; el dashboard puede usar los alias `--dash-*`, que apuntan a ellos.
- **Do** usar `--action` para la acción sólida y `--on-action` para su tinta; `--brand-*` es la familia interactiva azul/pastel, no el CTA. El verde solo vive en el logo.
- **Do** usar la tríada del logo con las tres capas: fondo pastel, marca media y tinta oscura. El color codifica dato o estado; no rellena tarjetas completas.
- **Do** usar `--border-focus` (2 px con offset 2, solo en `:focus-visible`) únicamente en botones y controles interactivos no-input (`pdi-select-trigger`, píldoras, botones); nunca en `input`, `textarea` o `select`.
- **Do** reservar el `h1` para el título de la vista y usar `h2` para sus secciones; la marca es texto.
- **Do** dar 44 px de alto a toda acción táctil con puntero grueso.
- **Do** nombrar a la población como usuario en toda la pantalla («Padrón de Usuarios», «Usuarios acompañados»); «beneficiario» pertenece al modelo de datos —`BeneficiarioModel`, payloads, ids— y no se muestra.
- **Do** escribir `Cargando…` mientras falta un dato de texto, una acción `Agregar X` si el usuario puede completarlo y `No disponible` si es de solo lectura; en cifras, dejar que el snapshot congelado gane antes del primer pintado y animar solo desde el 0 cuando no había caché.

### Don't:
- **Don't** mostrar «beneficiario» en texto visible ni renombrar el modelo por estética: los ids y las claves (`view-beneficiarios`, `pdi_beneficiarios`, el payload `beneficiarios`) son contrato de datos y de permisos.
- **Don't** redeclarar tokens núcleo (color, superficie, borde, texto, sombra) en una hoja de vista. Los tokens de componente —`--filter-border`, `--sk-base`— viven en su hoja compartida y se declaran una sola vez por tema.
- **Don't** escribir colores hex ni `rgba()` fuera de `variables.css` (incluidos blancos y negros fijos).
- **Don't** resolver la cascada con `!important`; si una regla no gana, el selector está mal planteado.
- **Don't** inventar tamaños fuera de la rampa cerrada.
- **Don't** anidar tarjetas ni duplicar la receta de tarjeta dentro de una hoja de vista.
- **Don't** usar color como relleno decorativo de secciones: cada tinte debe codificar dato o estado.
- **Don't** reutilizar una clase de otra página cambiándole tamaño o peso (el caso `.dash-kpi-value` en salud).
- **Don't** fijar un tema con valores absolutos (`#ffffff`, `#000000`) en pantalla; usa los tokens. La impresión sí puede forzar papel blanco y tinta negra.
- **Don't** dibujar badges ni píldoras tintadas para estado, conteo o etiqueta: el estado va como marca de punto + palabra, el conteo en micro y la etiqueta como Chip.
- **Don't** añadir sombras de color para señalar alertas.
- **Don't** crear una paleta paralela: `--dash-*` son alias del dashboard, no valores propios que se copian a otras hojas.
- **Don't** usar verde en la interfaz: no rellena, no escribe, no enfoca, no marca estado ni selección. La acción va con `--action` y `--on-action`; el logo es la única excepción verde.
- **Don't** usar Blush ni Butter en una barra de cobertura que no sea una alerta: la cobertura usa Sky; el estado va en el punto o en el texto, no en la longitud de la barra.
- **Don't** pintar texto con verde: los enlaces usan el azul interactivo (`--text-brand`), las etiquetas usan tinta y el verde queda solo en el logo.
- **Don't** llenar una tarjeta completa de pastel, usar pastel como relleno de un botón primario, escribir blanco sobre un pastel ni usar cajas de iconos con rellenos pastel o bordes de color (siempre **Ficha Mate**: `--surface-2` + `--border-subtle` + `--text-main`).
- **Don't** añadir botones redundantes de «Actualizar» o «Refrescar» en pestañas, bandejas o subvistas (como Autorizaciones o Solicitudes): el sistema se actualiza en vivo mediante `LIVE SELECT` y `pdi:datos-actualizados`; la sincronización manual vive únicamente en Ajustes.
- **Don't** mostrar referencias internas de hojas de cálculo o documentación como `(Hoja 1)`, `(Hoja 2)`, `(Hoja 3)`, `(Hoja 4)` o `Hoja X` en textos visibles de la interfaz (pestañas, títulos, botones o subtítulos).
- **Don't** mostrar códigos internos de fichas o formularios institucionales (`Ficha A1`, `Ficha A2`, `A1`, `A2`, `A3`, `A4`, `A5`, `A6`, `Bloque I/II/III`, `D-01`, etc.) ni la palabra «Ficha» cuando aluda a esos formatos internos en textos visibles (títulos, subtítulos, etiquetas, opciones, toasts, CSV o mensajes). Usa siempre lenguaje funcional y descriptivo para el usuario; la única excepción es el formato oficial imprimible (`ModalFichaA1Oficial.astro`).
- **Don't** poner un botón «Volver a…» dentro de una pestaña o subvista: la pestaña activa y el sidebar ya dicen dónde estás; para cambiar de sección se usa la barra de pestañas. Un botón de retorno duplica navegación y añade ruido.
- **Don't** dibujar `outline` (como `outline: 2px solid var(--border-focus)`), anillos gruesos, halos `box-shadow` ni brillos de foco en `input`, `textarea` o `select` (**Regla Quiet Focus** en `base.css`, prohibido en todas las vistas).
- **Don't** quitar el `outline` de botones o controles no-input con `:focus-visible` cuando navegan por teclado (`Tab`).
- **Don't** usar `h1` para la marca ni `h2` para el título de la página: rompe el árbol de navegación por encabezados.
- **Don't** dejar una acción táctil por debajo de 44 px de alto, aunque en escritorio se vea a 30 o 34.
- **Don't** usar `-`, `—` ni `······` como valor visible: el primero es texto ausente y los dos últimos son marcadores internos que deben desaparecer antes del primer pintado.
- **Don't** dejar un `<select>` nativo visible ni estilizarlo por vista: todo desplegable de selección pasa por `customSelect.js` y `custom-select.css`. La única excepción es un control que no pueda mejorarse (por ejemplo, `multiple` o `size > 1`); se marca `data-pdi-select="native"` y se justifica en el código.

### CSS Debt Budget

La deuda de `!important` se paga por hoja y con medición, no por intuición. `tests/important-guard.test.js` fija un tope por archivo: puede bajar, nunca subir; una hoja nueva con `!important` falla con tope 0.

Para bajar una hoja: se capturan los estilos computados de todos los elementos a 390 y 1440 px, con el estado cerrado y el estado abierto de la vista; se retira el `!important` de las reglas que no protegen una hoja inferior y se comparan las dos capturas. Solo se aplica al código si la diferencia es cero en los cuatro estados. Sedes fue la primera hoja: 199 → 113 sin un solo cambio medido.

Antes de tocar la cascada, se deduplica. Un bloque idéntico copiado en varias hojas se mueve a una hoja compartida que importan solo las páginas que lo usaban, y se mide igual. Así se hizo con el icono de exportación (siete copias) y con los botones de `.view-actions` (dos copias). La deduplicación no cambia el estilo computado; reduce lo que compite.

Las capas `@layer` no se introducen por componente. Un estilo sin capa gana a cualquiera que esté en una capa, así que envolver solo una familia hunde el componente en vez de ordenarlo: se probó con `.btn-action` y se revirtió al medir entre 70 y 125 elementos alterados por página. Migrar a capas exige mover de una vez todo lo que compite por esos elementos —en este proyecto, casi todo `base.css`, `components.css` y las vistas— y no es un piloto.

### Conformance Checklist
1. Ninguna hoja de vista declara tokens núcleo ni bloques `[data-theme]`; los de componente viven en su hoja compartida.
2. Cero hex o `rgba()` nuevos fuera de `variables.css`.
3. Toda cifra alineada lleva `tabular-nums` y pertenece a la rampa.
4. Toda superficie nueva usa una primitiva; ninguna repite la receta de tarjeta.
5. La pieza se ve correcta en ambos temas y en 375 px de ancho.
6. Ningún `<select>` nativo visible: todos pasan por `customSelect.js`; las excepciones llevan `data-pdi-select="native"` y están justificadas.
7. Ningún badge: el estado se lee como marca (punto + palabra), el conteo como micro y la etiqueta como Chip. Una píldora tintada es una violación del contrato, no una variante.
8. El registro cálido es global; `--dash-*` son alias del dashboard y no duplican valores.
9. Ningún verde entra en la interfaz: ni sólidos, ni texto, ni foco, ni selección. Las acciones usan `--action` + `--on-action`; el logo es la única excepción.
