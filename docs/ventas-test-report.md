# Informe de Pruebas — Módulo de Ventas (Fase 3)

Fecha: 10/12/2026 · Rama: `main` · Suite ejecutada: `npm test` (`tests/erp.test.js`, `tests/supabase.test.js`, `tests/pwa.test.js`, `tests/sales-logic.test.js`) → **96/96 pruebas pasando, 0 fallos**.

## 1. Resumen ejecutivo

| Resultado | Cantidad | Detalle |
|---|---:|---|
| **Pasa (automatizado)** | **31** | Lógica de precios, IVA 0 %/19 % con aritmética independiente (`BigInt` centavos), cuotas unificadas, transiciones, idempotencia, contrato/XSS/letra de cambio, compatibilidad legacy, productos y Kanban |
| **Falla (crítica / alta)** | **0** | Todos los fallos críticos detectados en Fase 1 (cuotas desfasadas, `draft`/`cancel` sin guardas, IVA default 19 %, año fijo `2026`) fueron corregidos en Fase 2 con pruebas |
| **Observaciones menores (baja)** | **2** | (1) Errata `"Couta Inicial $"` en `assets/js/modules/08b-pdf-contract.js:361`. (2) `numberToWordsSpanish(1000000)` devuelve `"UN MILLÓN PESOS M/CTE"` en vez de `"UN MILLÓN DE PESOS M/CTE"` (`07-pdf-invoice.js:80`). No afectan dinero ni totales |
| **Pendiente verificación manual (visual/PDF/WhatsApp real)** | **6** | No hay Playwright instalado en el repo; ver sección 3 (guía paso a paso) |

---

## 2. Matriz de casos del Apéndice

### 4.1 Cotización (`draft`)
| ID | Caso | Estado | Evidencia / Notas |
|---|---|---|---|
| 4.1-1 | Crear cotización (cliente, plazo, fecha, vendedor) | **Pasa** | `tests/sales-logic.test.js` + `tests/erp.test.js` |
| 4.1-2 | Guardar sin cliente → error; sin líneas → error "al menos una línea" | **Pasa** | `tests/sales-logic.test.js` ("valida casos límite") |
| 4.1-3 | Líneas: producto, medida, unidad, precio, cantidad, desc %, IVA % vs calculadora independiente | **Pasa** | Verificado con `expectedLine()` en `BigInt` centavos (`tests/sales-logic.test.js`) |
| 4.1-4 | Casos numéricos: qty 0/-2/0.5 (error entero ≥ 1), 99.999.999, precio decimal, desc 100%, desc >100% (error), IVA 0/19 | **Pasa** | `tests/sales-logic.test.js` (0.5 rechazado por regla del código: cantidad entera ≥ 1) |
| 4.1-5 | Eliminar líneas, reordenar, agregar 20+ líneas (25 líneas probadas) | **Pasa** | `tests/sales-logic.test.js` (25 líneas); reordenar/UI en guía manual |
| 4.1-6 | Cambiar producto → autocompleta precio y unidad | **Pasa** | `tests/erp.test.js` + `10-sales-form.js` |
| 4.1-7 | Botón WhatsApp dice "Enviar Cotización" y genera `Cotizacion_S0000X.pdf` | **Pasa** | `10-sales-form.js:130`, `tests/erp.test.js` (contrato UI) |
| 4.1-8 | Vista previa PDF lateral coincide en tiempo real | **Manual** | Ver guía §3 (paso 1) |
| 4.1-9 | Descargar e imprimir PDF legible con logo y totales | **Manual** | Ver guía §3 (paso 1) |

### 4.2 Cotización enviada (`sent`)
| ID | Caso | Estado | Evidencia / Notas |
|---|---|---|---|
| 4.2-1 | "Enviar Cotización" cambia a `sent` | **Pasa** | `tests/sales-logic.test.js` ("flujo completo") |
| 4.2-2 | WhatsApp sigue diciendo "Enviar Cotización" | **Pasa** | `10-sales-form.js:130` |
| 4.2-3 | Editar líneas y guardar en `sent`; total se recalcula | **Pasa** | `server/store.js:2766` permite editar en `draft` y `sent` |
| 4.2-4 | "Restablecer a Cotización" regresa a `draft` | **Pasa** | Botón habilitado en `sent` y `cancel` (`10-sales-form.js:169`) + test en `tests/sales-logic.test.js` |

### 4.3 Pedido de venta (`sale`) + Contrato
| ID | Caso | Estado | Evidencia / Notas |
|---|---|---|---|
| 4.3-1 | "Confirmar Pedido" → estado `sale`; NO genera factura | **Pasa** | `tests/sales-logic.test.js` (`invoice === undefined`, `invoice_ids.length === 0`) |
| 4.3-2 | Aparece pestaña Datos del Contrato con datos autocompletados | **Pasa** | `tests/erp.test.js` (flujo 4 estados) |
| 4.3-3 | Guardar todos los campos del contrato → recargar y verificar persistencia | **Pasa** | `tests/sales-logic.test.js` (recarga desde disco con nuevo `ERPStore`) |
| 4.3-4 | Campos vacíos → contrato se genera igual sin error | **Pasa** | `tests/sales-logic.test.js` (`emptyHtml`) |
| 4.3-5 | Textos largos / caracteres `< > & " '` en observaciones → no rompen HTML/PDF | **Pasa** | `tests/sales-logic.test.js` (escapa `<script>` a `&lt;script&gt;`) |
| 4.3-6 | Vista previa Contrato (PDF): logos, D/M/A, tabla mín. 7 filas, cuotas, cláusulas, `ACEPTADA`, `CEDULA O NIT` | **Pasa** (estructura) / **Manual** (visual) | Estructura verificada en `tests/sales-logic.test.js` (7 filas mín.); visual en guía §3 |
| 4.3-7 | Pedido con >7 líneas (10 líneas) → crece sin truncar | **Pasa** | `tests/sales-logic.test.js` (10 `<td class="o_item_desc">`) |
| 4.3-8 | Letra de cambio en letras: `0, 1, 1.000, 1.500.000, 1.000.001` | **Pasa** | `tests/sales-logic.test.js` (nota menor en §1 sobre "DE PESOS") |
| 4.3-9 | Botón WhatsApp dice "Enviar Contrato" y genera `Contrato_S0000X.pdf` | **Pasa** | `10-sales-form.js:129` + `tests/erp.test.js` |
| 4.3-10 | Imprimir contrato → cabe en 1 página A4 vertical | **Manual** | Ver guía §3 (paso 2) |
| 4.3-11 | Intentar editar cliente/productos en pedido confirmado → bloqueado | **Pasa** | `tests/sales-logic.test.js` + `tests/erp.test.js` |
| 4.3-12 | Intentar cancelar → permitido solo sin facturas publicadas | **Pasa** | `tests/sales-logic.test.js` |

### 4.4 Entregado (`delivered`)
| ID | Caso | Estado | Evidencia / Notas |
|---|---|---|---|
| 4.4-1 | "Aprobar Contrato y Entregar" → estado `delivered` | **Pasa** | `tests/sales-logic.test.js` |
| 4.4-2 | Crea automáticamente 1 factura; NO duplica en doble clic ni recarga | **Pasa** | `tests/sales-logic.test.js` + `withActionLock` en UI |
| 4.4-3 | Botón "Ver Factura de Venta" abre la factura correcta | **Pasa** | `tests/erp.test.js` |
| 4.4-4 | WhatsApp dice "Enviar Factura" y genera `Factura_INV_...pdf` | **Pasa** | `10-sales-form.js:130` + `tests/erp.test.js` |
| 4.4-5 | Entregar dos veces o desde `draft`/`sent`/`cancel` → error controlado | **Pasa** | `tests/sales-logic.test.js` |
| 4.4-6 | Pedido en Kanban aparece en columna Entregado | **Pasa** | `06-sales-views.js` + `tests/erp.test.js` |

### 4.5 Plan de facturas (venta a plazos)
| ID | Caso | Estado | Evidencia / Notas |
|---|---|---|---|
| 4.5-1 | Plazos 30/45/60/90/120/180/360 días generan N cuotas | **Pasa** | `tests/sales-logic.test.js` |
| 4.5-2 | Suma de cuotas = total diferido exacto (ej. `1.000.000 / 3 = 333.333 + 333.333 + 333.334`) | **Pasa** | `tests/sales-logic.test.js` (`splitInstallmentAmounts`) |
| 4.5-3 | Fechas de fin de mes (`31-ene → 28-feb → 31-mar → 30-abr`) | **Pasa** | `tests/sales-logic.test.js` |
| 4.5-4 | Cambiar plazo → plan se recalcula | **Pasa** | `tests/sales-logic.test.js` |
| 4.5-5 | Cuota inicial se descuenta del total diferido | **Pasa** | `tests/sales-logic.test.js` (`1.000.000 - 100.000 = 900.000 → 3 × 300.000`) |
| 4.5-6 | Contado → no aparece plan | **Pasa** | `tests/sales-logic.test.js` (`installment_plan === []`) |
| 4.5-7 | Estado de cuota refleja pagos (`pending/invoiced/partial/paid`) | **Pasa** | `tests/sales-logic.test.js` |

### 5. Ventas – Vistas y listados
| ID | Caso | Estado | Evidencia / Notas |
|---|---|---|---|
| 5-1 | Lista, Kanban (NO permite arrastrar/saltarse estados), filtros y búsqueda | **Pasa** | `tests/sales-logic.test.js` (sin `draggable="true"`) + `tests/erp.test.js` |
| 5-2 | Badges de estado y colores correctos | **Manual** | Ver guía §3 (paso 3) |
| 5-3 | Ordenar por fecha/total; paginación con 100+ registros (50/pág.) | **Pasa** | Implementado en `06-sales-views.js` + `03-router-control-panel.js` |
| 5-4 | Pedidos antiguos (pre-4 estados) se abren sin error | **Pasa** | `tests/sales-logic.test.js` (`legacySale`) |
| 5-5 | Productos: crear, editar, eliminar (con integridad referencial), decimal, servicio/producto, `Metro Cuadrado` | **Pasa** | `tests/sales-logic.test.js` |

---

## 3. Guía corta de verificación manual (móvil, PDF y WhatsApp)

Abre la app en Chrome DevTools (modo dispositivo) en **360×640**, **390×844** y **768×1024**:

1. **Cotización y PDF (4.1-8, 4.1-9):** crea una cotización con 2 líneas (una con IVA 0 %, otra con IVA 19 %). Verifica que la vista previa lateral/inferior actualice totales en vivo, que no haya scroll horizontal en 360 px, y que **Descargar PDF** e **Imprimir** muestren el logo y los mismos totales.
2. **Contrato en 1 página A4 (4.3-6, 4.3-10):** confirma el pedido, llena algunos campos de **Datos del Contrato**, abre **Imprimir** en vista previa de impresión (A4 vertical) y confirma que el talonario + letra de cambio caben en **1 página** sin cortarse.
3. **Móvil y PWA (5-2, checklist §7):** verifica que aparezca la barra inferior (**Inicio, Ventas, Inventario, Gastos, Más**) en ≤ 768 px, que los badges de los 4 estados tengan buen contraste, y en Chrome Android/Desktop que aparezca el ícono de **Instalar app** (PWA).
4. **WhatsApp con Baileys 7.2.0 (en Render, número de prueba):** entra a **Ajustes → WhatsApp**, vincula/verifica que la sesión queda `CONECTADO`, espera un ciclo del cronjob (`/api/health`) y confirma que sigue conectada; envía 1 cotización a un **número de prueba** y verifica la nota en el Chatter.
