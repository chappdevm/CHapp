# Fase 1 — Informe de brechas (sin cambios de código)

Base: `main` @ `684a564`. Decisiones tuyas (10/12/2026): IVA real = 0 %; WhatsApp solo envía y **debe mantener la sesión conectada con la última versión estable de Baileys**; confirmación automática por WhatsApp **fuera de alcance**; se puede usar el Supabase actual (sin envíos reales de WhatsApp ni facturar en serio durante pruebas); acceso rápido admin se mantiene; cuotas se **unifican**; no se rota nada por ahora; `spec.md` §6 actualizado al código.

Leyenda — Estado: ✅ cumple · 🟡 parcial · ❌ no cumple · ❓ por verificar en Fase 3. Cat.: A seguro / B comportamiento / C crítico. Esfuerzo: S (<½ día) · M (1–2 d) · L (>2 d).

## 1. Brechas críticas (C) — requieren tu aprobación explícita + pruebas

| # | Requisito (fuente) | Estado actual | Estado | Cat. | Esf. | Riesgo | Propuesta |
|---|---|---|---|---|---|---|---|
| C1 | WhatsApp con última versión estable (decisión) | `package.json`: `^6.7.24` (instalado 6.7.24, etiqueta npm `legacy`). Última estable `latest` = **7.2.0** (salto mayor, cambios de API). | ❌ | C | M–L | Alto | Actualizar a 7.x en rama aparte; adaptar `server/baileys.js` (import, auth state, LID/JID, eventos); probar con **número de prueba**, nunca el real. |
| C2 | Sesión de WhatsApp siempre conectada (decisión; Art. 7, AGENTS §8.1) | Hay reconexión con temporizador y restauración desde Supabase, pero: (a) en **Vercel serverless no existe proceso persistente** (un socket no sobrevive entre invocaciones); (b) sin candado de instancia única (dos procesos pueden pelear la sesión); (c) sin aviso al admin al caerse; (d) sin límite de ritmo de envío. | 🟡 | C | M | Alto | Definir host con proceso permanente (p. ej. Render, que el README ya menciona) para Baileys; candado de instancia en Supabase (heartbeat/lease); alerta visible en Ajustes y toast; cola de envío con ritmo moderado. **Pregunta 1.** |
| C3 | Secretos fuera del código (Art. 10, AGENTS §5.6) | URL/anon/service-role de Supabase por defecto en `server/supabase.js`; secreto de sesión con valor por defecto. El repo es público (rotación diferida por ti). | ❌ | C | S | Alto | Por ahora **no se toca** (tu decisión). Quedará registrado como riesgo aceptado; propongo hacerlo al acercarse la entrega final. |
| C4 | Transiciones de venta seguras (RF-VEN-13, Art. 4) | `draft` (Restablecer) sin validación: un pedido `sale`/`delivered`/con facturas publicadas vuelve a borrador. `cancel` desde `cancel` o `delivered` sin facturas posteadas. | ❌ | C | S | Alto | Permitir `draft` solo desde `sent`/`sale` **sin facturas activas**; `cancel` solo desde `draft`/`sent`/`sale` sin factura publicada. Tests de transición (Fase 3). |
| C5 | Cuotas consistentes (RF-FAC-08; tu decisión "unificar") | Plan: `floor` + última absorbe diferencia (Σ = total). Contrato: `Math.round((total−inicial)/n)` (Σ puede ≠ total). Cuota inicial solo descuenta en el contrato. | ❌ | C | M | Alto | Una sola función `computeInstallments(total, inicial, n, fechaBase)` en servidor con la fórmula del plan sobre `total − inicial`; el contrato y la factura la consumen. Cubrir con tests (1.000.000/3, redondeos, fin de mes). |
| C6 | Dinero exacto (Art. 4, AGENTS §6) | `Number` + `round2` en todos los cálculos (servidor y duplicado en UI). | 🟡 | C | L | Medio | Con COP entero y descuentos/IVA acotados el riesgo real es bajo. Propuesta mínima: tests con aritmética independiente (enteros en centavos) que detecten desvíos; migrar a centavos enteros solo si aparecen fallos. |
| C7 | Inventario (RF-INV-04/05/06, Art. 4) | Solo entradas por gasto/factura proveedor; sin salida por venta, ajuste con motivo ni stock mínimo ni receta. Costeo promedio ponderado correcto en lo que existe. | ❌ | C | L | Alto | **Fuera de esta ronda salvo que lo pidas**: diseñarlo implica esquema nuevo y reglas de consumo que el código no define (AGENTS: no inventar). Pregunta 2. |
| C8 | Anular en vez de borrar (AGENTS §10; RF-FAC-04) | `deleteSaleOrder`, `deleteAccountMove` y borrado de pagos eliminan físicamente (con reversa de saldos de diario). Facturas publicadas sí se bloquean en pedidos. | 🟡 | C | M | Alto | Mantener borrado solo para borradores; documentos publicados → anular/nota crédito. Requiere tu OK (cambia comportamiento existente). |
| C9 | Factura por entrega (tu flujo 4.4) | `deliver` crea **una** factura por todo el saldo; segundas facturas por cuota solo manuales (`create_invoice` con monto). No hay bloqueo de doble clic propio del servidor aparte del estado (la 2.ª llamada falla por estado, bien). | 🟡 | C | S | Medio | Verificar en Fase 3 (doble clic/recarga). Sin cambios previstos. |
| C10 | IVA 0 % (decisión) | Defaults 19 en servidor (`?? 19`), `settings.default_sale_tax: 19`, UI, gastos y facturas de proveedor. Se conserva el cálculo por línea. | 🟡 | C | S | Medio | Cambiar **solo el default** a 0 (`default_sale_tax: 0` y fallbacks) manteniendo el cálculo y la posibilidad de usar 19; ajustar tests. Requiere tu OK porque altera totales de líneas sin IVA explícito. |
| C11 | Numeración factura (RF-FAC-01) | `INV/2026/NNNN` con año fijo en código. | 🟡 | C | S | Medio | Usar año de `invoice_date`; secuencia consecutiva (verificar que no salta al borrar). |
| C12 | Asientos sin PUC visible (RF-CTB-02) | Códigos PUC en asientos y pantalla "Plan de cuentas"/README los muestran. | 🟡 | C/B | M | Medio | Ocultar en UI lo expuesto al usuario sin tocar asientos internos. Pregunta 3. |

## 2. Brechas de comportamiento (B) — propongo, espero OK

| # | Requisito | Estado actual | Estado | Esf. | Propuesta |
|---|---|---|---|---|---|
| B1 | Estados de cotización `rechazada`/`vencida` (RF-VEN-03/04) | No existen; `validity_date` se guarda pero no cambia el estado. | ❌ | M | Ya documentado en §6 como "no existen"; si quieres vencimiento automático lo diseñamos aparte. |
| B2 | Pedidos antiguos abren sin error (tu regla) | Estados `draft/sent/sale/cancel` son válidos; `contract_data` se normaliza al guardar. | ❓ | S | Prueba de compatibilidad con `data/db.json` previo (Fase 3). |
| B3 | Mensajes claros ante `descuento > 100` | El servidor lo **recorta** a 100 sin avisar. | 🟡 | S | Mantener o rechazar con error: tu decisión (afecta totales). |
| B4 | Cantidad 0/decimal | Servidor exige entero ≥ 1 (error claro). Plan de pruebas 4.1 pide probar 0.5: dará error esperado. | ✅ | — | Documentar. |
| B5 | Cartera (RF-FAC-09) | Hay lista de facturas y plan por pedido; no hay vista de cartera por cliente con cuotas vencidas. | ❌ | M | Proponer vista simple (tarjetas) tras estabilizar. |
| B6 | Marcado automático de vencidas (RF-FAC-10) | ❓ no encontrado en servidor. | ❓ | S | Verificar. |
| B7 | Cierre de periodos (RF-CTB-04), Excel/PDF contador (RF-CTB-05) | No encontrado. | ❌ | L | Fuera de esta ronda. |

## 3. Brechas de interfaz/PWA (A) — las puedo hacer yo, en cambios pequeños

| # | Requisito | Estado actual | Estado | Esf. | Riesgo | Propuesta |
|---|---|---|---|---|---|---|
| A1 | **PWA instalable** (RNF-UX-10) | Sin `manifest.webmanifest` ni service worker; íconos ya existen en `assets/icons/`. | ❌ | S | Bajo | Manifest + `theme-color` + registro de SW mínimo (solo shell estático). |
| A2 | Caché y sync en segundo plano (RNF-UX-12) | No hay caché; cada carga pide `/api/bootstrap` completo. | ❌ | M | Medio | SW *stale-while-revalidate* para estáticos + bootstrap de solo lectura; nunca cachear acciones de dinero. |
| A3 | Cola offline con IDs de cliente (RNF-UX-13/14) | No existe; los IDs los genera el servidor. | ❌ | L | Alto | **Diferir**: tocaría creación de documentos (C). Alternativa A: borrador local de formulario (RNF-UX-11) sin cola. Pregunta 4. |
| A4 | Indicador de sincronización (RNF-UX-15) | No existe. | ❌ | S | Bajo | Chip "En línea/Sin conexión" discreto. |
| A5 | Navegación inferior en móvil (RNF-UX-01) | Hay barra superior y menú de apps; no hay barra inferior. | ❌ | M | Medio | Barra inferior: Inicio, Ventas, Inventario, Gastos, Más. Requiere tu OK de diseño. |
| A6 | Usabilidad desde 320 px (Art. 1) | Existen *media queries* desde 320 px y pruebas CSS de objetivos ≥ 44 px; muchos estilos en línea en HTML/JS. | 🟡❓ | M | Bajo | Auditoría visual en 320/360×640/390×844/768×1024 en Fase 2/3 (Playwright o guía manual). |
| A7 | Teclado correcto (`inputmode`) | 11 usos de `inputmode` en JS; falta cobertura sistemática. | 🟡 | S | Bajo | Revisar campos de dinero/teléfono/medidas. |
| A8 | Tablas largas → tarjetas en móvil | Listas con tabla; kanban en tarjetas. | ❓ | M | Bajo | Verificar vista por vista en Fase 2. |
| A9 | Estados de carga/vacío/error en español | Hay toasts y vacíos; cobertura desigual. | 🟡 | S | Bajo | Barrido de mensajes. |
| A10 | Paginación (RNF perf., Fase 5.x) | Solo contador `updatePager`; sin paginar con 100+ registros. | ❌ | M | Bajo | Paginar listas en cliente (p. ej. 50 por página). |
| A11 | Kanban no permite saltar estados | **No hay arrastrar y soltar** (sin `draggable`), por lo que no se puede saltar estados desde Kanban. | ✅ | — | — | Documentar en Fase 3. |

## 4. Revisión específica pedida

- **Idempotencia de WhatsApp:** no aplica (solo envío). Riesgo de reenvío duplicado por doble clic: mitigado en UI con `withActionLock`; verificar en Fase 3.
- **Inmutabilidad de confirmados:** cliente/líneas bloqueados en `sale/delivered/cancel` ✅; facturas publicadas no editables ✅ (`saveAccountMove` exige borrador). Falta cerrar C4 y C8.
- **IVA:** el cálculo por línea es correcto en lectura (base = qty×precio×(1−desc); IVA = base×%; total = base+IVA, `round2`). El IVA se muestra en PDF si existe (verificar `> 0` en Fase 3). Se verificará con 0 % y 19 % por aritmética independiente.

## 5. Plan propuesto de Fase 2 (orden)
1. **A1 + A4** PWA mínima + indicador (bajo riesgo).
2. **C5** unificación de cuotas + tests *(ya pediste "unifícala"; confirma que va ahora)*.
3. **C4** guardas de transición + tests.
4. **C10** default IVA = 0 + tests con 0 % y 19 %.
5. **C1/C2** Baileys 7.x + candado de instancia + alerta + ritmo de envío (rama aparte, número de prueba).
6. **A2, A5–A10** móvil/rendimiento según tu OK.
Cada punto = un commit `tipo(módulo): descripción`, con spec actualizado.

## 6. Qué necesito que decidas (numeradas)
1. **Host de WhatsApp:** para sesión *siempre* conectada hace falta un servidor permanente (Vercel no lo permite). ¿Corre en Render u otro, o seguimos en Vercel aceptando que la sesión se restaura por invocación?
2. **Inventario (C7):** ¿lo dejamos fuera de esta ronda?
3. **PUC visible (C12):** ¿lo oculto de la interfaz?
4. **Offline (A3):** ¿basta con caché de lectura + borrador local de formularios, sin cola de escritura?
5. **Aprobación por lote:** dime qué filas (C4, C5, C10, C1/C2, C8, C11, B3, A1–A10) apruebas para Fase 2.
