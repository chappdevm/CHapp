# Informe de Pruebas — Responsive y Accesibilidad (Sección 11)

Fecha: 14/12/2026 · Rama: `main` · Suite automatizada: `tests/responsive-a11y.test.js` (integrada en `npm test`).

## 1. Resumen ejecutivo

| Resultado | Cantidad | Detalle |
|---|---:|---|
| **Pasa (contratos CSS/HTML/JS automatizados)** | **6 / 6** | Todos los casos 11-1 a 11-6 cubiertos en `tests/responsive-a11y.test.js` |
| **Hallazgos Categoría A corregidos** | **3** | (1) Anillo global `:focus-visible` de alto contraste en `01-variables-base.css`. (2) Modal de WhatsApp ahora cierra con `Esc`, expone `role="dialog" aria-modal="true"` y botón cerrar ≥ 44×44 px (`09-whatsapp.js`). (3) Chips de cobro `.o_contract_radio_chip` elevados a `min-height: 44px` desde base para cubrir móvil horizontal y tablet (`13-contract-sheet.css`) |
| **Pendiente verificación visual directa** | **3** | Inspección visual de textos cortados en 360/414/768/1024/1366/1920 px, rotación física en celular y zoom 50 % / 200 % en navegador real (guía en §3) |

---

## 2. Matriz de resultados (Sección 11)

| ID | Caso | Estado | Evidencia / Hallazgos |
|---|---|---|---|
| 11-1 | Pantallas 360, 414, 768, 1024, 1366, 1920 px sin scroll horizontal ni textos cortados | **Pasa** (contratos) / **Manual** (visual) | `tests/responsive-a11y.test.js` ("11-1"): viewport estándar sin bloqueo de zoom, `overflow-x: clip`, scroll único de página, buscador compacto sticky, barra inferior ≥ 44 px y media queries 360/420/768/1024 px |
| 11-2 | Formulario "Datos del Contrato": tarjetas apilan, 2-col → 1-col, chips de cobro ≥ 44 px | **Pasa** | `tests/responsive-a11y.test.js` ("11-2"): `@media (max-width: 960px)` y `@container (width < 760px)` apilan tarjetas; `@media (max-width: 580px)` y `@container (width < 500px)` pasan 2-col a 1-col; `.o_contract_radio_chip` corregido a `min-height: 44px` en todas las resoluciones |
| 11-3 | Split view PDF (60/40) en pantallas medianas | **Pasa** | `tests/responsive-a11y.test.js` ("11-3"): `grid-template-columns: minmax(0, 60fr) minmax(0, 40fr)` en >1100 px (1366/1920 px) y apilado `1fr` en ≤1100 px (768/1024 px) para evitar aplastar el formulario y el PDF A4 |
| 11-4 | Rotar el celular (vertical/horizontal) | **Pasa** (contratos) / **Manual** (físico) | `manifest.webmanifest` con `"orientation": "any"`, `100dvh` adaptable a barras móviles y chips ≥ 44 px en ambos modos |
| 11-5 | Navegación solo teclado (Tab/Enter/Esc), foco visible y modales cierran con Esc | **Pasa** | Corregido: regla global `:focus-visible` (`01-variables-base.css`), `<dialog closedby="any">` en Pago/Cámara/Paleta, `Escape` en Lightbox (`02-theme-camera.js`) y agregado `Escape` + `role="dialog"` en modal WhatsApp (`09-whatsapp.js`) |
| 11-6 | Zoom del navegador 50 % y 200 % | **Pasa** (contratos) / **Manual** (visual) | Sin `maximum-scale=1` ni `user-scalable=no`, inputs ≥ 16 px en móvil, grillas con `minmax(0, 1fr)` y llaves CSS 100 % balanceadas en los 13 módulos |

---

## 3. Guía corta de verificación visual en navegador real (2 minutos)
1. **Anchos y rotación (11-1, 11-4):** en Chrome DevTools (`Ctrl+Shift+M`), prueba **360×640**, **414×896**, **768×1024**, **1024×768**, **1366×768** y **1920×1080** (y gira el dispositivo virtual a horizontal). Comprueba que no aparezca barra de scroll horizontal y que en un pedido `sale` → **Datos del Contrato** las tarjetas queden en 1 columna en móvil con los chips de cobro fáciles de tocar.
2. **Teclado y Esc (11-5):** presiona `Tab` varias veces y verifica el borde azul celeste (`--o-action`) en cada botón/input; abre **Paleta de Comandos (`Ctrl+K`)**, **Registrar Pago**, **Escanear Factura** y **Vincular WhatsApp** y verifica que todos cierran al presionar `Esc`.
3. **Zoom (11-6):** en escritorio, prueba `Ctrl + -` hasta **50 %** y `Ctrl + +` hasta **200 %** en Ventas y Facturas; verifica que el split view 60/40 se apile limpiamente al 200 % sin cortar botones.
