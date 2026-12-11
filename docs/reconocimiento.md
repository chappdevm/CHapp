# Fase 0 — Reconocimiento (sin cambios en código de producción)

Fecha: 10/12/2026 · Código base: `main` @ `684a564` (tras `git pull --ff-only` de 70 commits; el commit de modularización `8e853d5` se conserva).

## 1. Qué se hizo
- Lectura de `constitution.md`, `AGENTS.md`, `spec.md` y recorrido del repo.
- `AGENTS.md` §3 completado con el stack real y comandos. `spec.md` §13 completado leyendo el código (precio, estados de venta, costeo, WhatsApp, y lo no documentado: contrato/letra, plan de cuotas, entrega con factura automática, auth, IA, inventario).
- `npm test` → **63/63 pasan** (~10 s). No hay lint ni build en el repo (se anota así).
- **No se tocó código de producción.** Solo `.gitignore` (ignora los 3 archivos de especificación) y docs.

## 2. Mapa del repo
| Capa | Archivos clave |
|---|---|
| Servidor HTTP + rutas API | `index.js` (623 l.), `api/index.js` (Vercel) |
| Lógica de negocio | `server/store.js` (4072 l., clase `ERPStore`) |
| Persistencia remota | `server/supabase.js`, `supabase_schema.sql` |
| WhatsApp | `server/baileys.js` |
| Auth / IA | `server/auth.js`, `server/gemini.js` |
| Frontend | `index.html`, `assets/js/modules/01–16*.js` + `08b-pdf-contract.js`, `assets/js/app.js`, `assets/css/modules/01–13*.css` |
| Pruebas | `tests/erp.test.js`, `tests/supabase.test.js` (`node:test`) |

## 3. Hallazgos que necesitan tu atención (resumen; el detalle con categoría/riesgo irá en `docs/brechas.md`)
| ID | Hallazgo | Cat. |
|---|---|---|
| H-1 | **Credenciales de Supabase (URL, anon y service-role) viven como valores por defecto dentro de `server/supabase.js`** (ofuscadas en base64). Quien clone el repo o corra `npm start`/`npm test` sin `.env` usa la base **real**. Además Baileys puede restaurar y conectar la sesión **real** de WhatsApp desde Supabase. Contradice Constitución Art. 10 y AGENTS §5.6. | C |
| H-2 | **WhatsApp es solo saliente.** No hay listener de mensajes entrantes → no hay confirmación automática (RF-VEN-07..10), ni idempotencia, ni validación de remitente. Tampoco hay candado de instancia única ni límite de ritmo de envío. | C |
| H-3 | **No hay PWA**: sin `manifest`, sin service worker, sin cola offline ni IDs de cliente (RNF-UX-10..15). Solo `localStorage` para el token de sesión. | A/B |
| H-4 | En `transitionSaleOrder`, la acción `draft` ("Restablecer a Cotización") **no valida estado ni facturas**: un pedido `delivered` con factura publicada puede volver a borrador. `cancel` se acepta incluso desde `cancel`. | C |
| H-5 | **Dos fórmulas de cuotas distintas**: el plan de facturas (`floor` + última absorbe diferencia) y el contrato (`Math.round(total−inicial)/n`, Σ puede ≠ total). La **cuota inicial no se descuenta en el plan de facturas**, solo en el contrato. | C |
| H-6 | **IVA**: el código usa 19 por defecto (`default_sale_tax: 19`, fallback 19 en servidor y UI). La spec asume 0 % en uso. Se conserva (decisión tuya) pero hay que confirmar qué valor se usa de verdad. | C |
| H-7 | Dinero con `Number` JS + `round2` (flotantes binarios), contra Art. 4. Riesgo de centavos en totales grandes/porcentajes. | C |
| H-8 | Entrega (`deliver`) crea **una sola factura por todo el saldo**, no una por cuota; las demás cuotas dependen de facturación manual/abonos. Número de factura con año fijo `INV/2026/`. | B/C |
| H-9 | Inventario: solo **entradas** (por gasto/factura de proveedor). No hay salida por venta, ajuste manual con motivo, stock mínimo ni recetas (RF-INV-04..06). | C |
| H-10 | PUC visible en UI/README y códigos PUC en asientos (spec RF-CTB-02 dice "sin PUC visible"). | B |
| H-11 | Botón temporal de "acceso rápido admin" (commit `684a564`) y secreto de sesión con valor por defecto en código (`SESSION_SECRET` ausente → usa la llave de Supabase o una cadena fija). | C |
| H-12 | Los pedidos y facturas se **borran físicamente** (`deleteSaleOrder`, `deleteAccountMove`) — AGENTS §10 pide anular/reversar. Solo bloquea si hay factura publicada. | C |

## 4. Aviso sobre las pruebas ejecutadas
Ejecuté `npm test` (y también lo hizo el agente anterior en la modularización). Las pruebas de `tests/supabase.test.js` hacen CRUD real (crear → leer → actualizar → borrar) sobre PostgREST con las credenciales por defecto de H-1 cuando el proyecto es alcanzable; salen con 401/RLS en algunos casos, pero **no verifiqué si quedaron filas de prueba en la base remota**. **No arranqué `npm start`** para no conectar la sesión real de WhatsApp. Te recomiendo revisar la base y/o crear un proyecto Supabase de pruebas (ver pregunta 1).

## 5. Dudas / decisiones que necesito de ti
1. **Entorno de pruebas (bloqueante para Fase 3 e2e):** ¿me das un proyecto Supabase de pruebas (o autorizas forzar modo solo-JSON local con una variable `CHAPP_LOCAL_ONLY` en `ERPStore`/pruebas)? Esto implica tocar `server/supabase.js` (C): lo haré solo con tu OK.
2. ¿El **IVA en uso real es 0 %** (productos con `tax_rate: 0`) o 19 %? Hoy los defaults dicen 19.
3. ¿Las credenciales de H-1 ya son públicas (repo público)? Si lo son, hay que **rotarlas** en Supabase; esa acción es tuya.
4. Tabla de estados de la spec (§6) dice `borrador→enviada→confirmada…`; el código usa `draft→sent→sale→delivered`. ¿Actualizo §6 para describir el código (propuesto)?
5. ¿Se quiere **confirmación automática por WhatsApp** (RF-VEN-07..10) como trabajo de Fase 2, o queda fuera de alcance por ahora?
6. ¿Retiro el botón de acceso rápido admin (H-11) o lo mantienes?
7. Frente al plan de cuotas (H-5): ¿qué fórmula manda, la del plan (`floor` + última absorbe) o la del contrato? Propongo unificar en la del plan, con pruebas.

## 6. Siguiente paso
Esperar tu revisión. Con tu visto bueno paso a la **Fase 1** (`docs/brechas.md`). Puedo adelantar la parte de la Fase 3 que no toca producción (tests de lógica numérica y de estados sobre `ERPStore` en memoria) una vez resuelta la pregunta 1.
