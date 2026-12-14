# Informe de Pruebas — Módulo de Inventario (Sección 8)

Fecha: 14/12/2026 · Rama: `main` · Suite ejecutada: `npm test` (`tests/inventory-logic.test.js` integrada en la suite global).

## 1. Resumen ejecutivo

| Resultado | Cantidad | Detalle |
|---|---:|---|
| **Pasa (automatizado)** | **6 / 6** | Todos los casos 8-1 a 8-6 automatizados en `tests/inventory-logic.test.js` (aritmética independiente en `BigInt` centavos + VM frontend `15-inventory.js`) |
| **Falla crítica / alta** | **0** | Ningún fallo de integridad en operación normal (solo entradas por gastos, según tu definición) |
| **Hallazgo Categoría A (corregido)** | **1** | Etiquetas móviles `--label-*` desfasadas por 1 columna en la tabla de **Movimientos de Entrada** (`assets/js/modules/15-inventory.js:329`), corregido |
| **Hallazgo Categoría C (reportado, no tocado)** | **1** | En `server/store.js:1235` (`recomputeInventoryStock`), si existiera un movimiento legado con cantidad/valor negativo, `qty_available` se acota a `0` (`Math.max(0, ...)`), pero `stock_value` no se acota a `>= 0` (podría quedar negativo con stock 0). En flujo normal no ocurre porque `saveExpense` exige cantidad > 0 y no hay salidas |

---

## 2. Matriz de resultados (Sección 8)

| ID | Caso | Estado | Evidencia / Archivo |
|---|---|---|---|
| 8-1 | Existencias se actualizan automáticamente al contabilizar gasto con insumos | **Pasa** | `tests/inventory-logic.test.js` ("8-1"): gasto con 2 insumos (10 perfiles + 5 siliconas) → `submit` → `approve` → `post`; crea insumos con `can_be_sold: false` y suma exacto |
| 8-2 | No se duplican entradas al contabilizar dos veces o recargar | **Pasa** | `tests/inventory-logic.test.js` ("8-2"): segundo `post` rechazado, `syncExpenseToInventory` deduplica por `(origin_type, origin_id)` y recarga desde disco (`new ERPStore`) mantiene 1 solo movimiento y stock exacto |
| 8-3 | Valoración = cantidad × costo (verificado con aritmética independiente) | **Pasa** | `tests/inventory-logic.test.js` ("8-3"): verificado con `expectedValuation()` en `BigInt` centavos para múltiples compras a distinto costo (promedio ponderado: `10×40.000 + 10×60.000 = 1.000.000`, costo unitario `50.000`) y compra con IVA 19 % |
| 8-4 | Movimientos de entrada listan fecha, producto, cantidad y origen | **Pasa** | `tests/inventory-logic.test.js` ("8-4"): verifica objeto `inventory_moves` y render HTML de `renderInventoryMovesSubmodule()` (`date`, `product_name`, `+ 12`, `EXP/...`). Se corrigieron además las etiquetas móviles `--label-2..10` en `15-inventory.js:329` |
| 8-5 | Stock con decimales, 0 y negativos | **Pasa** (con nota C) | `tests/inventory-logic.test.js` ("8-5"): decimales (`2.5 × 40.000 + 1.5 × 60.000 = 190.000`, `qty = 4`, costo `47.500`) exactos; `qty = 0` y `qty = -3` rechazados al crear gasto; rechazo de gasto revierte stock a `0`; movimiento legado negativo acota `qty_available` a `0` (ver hallazgo C en §1 sobre `stock_value`) |
| 8-6 | Filtros y buscador; estado vacío | **Pasa** | `tests/inventory-logic.test.js` ("8-6"): probados filtros `Todos`, `Agotados`, `Perfilería`, `Herrajes`, búsqueda sin resultados (`No hay artículos que coincidan con la búsqueda`) y estado vacío en Movimientos (`No hay movimientos de entrada registrados`) |

---

## 3. Propuesta para el único hallazgo Categoría C (esperando tu OK)
- **Archivo:** `server/store.js:1235` (`recomputeInventoryStock`).
- **Propuesta:** cambiar `p.stock_value = round2(stock.totalVal);` a `p.stock_value = p.qty_available > 0 ? Math.max(0, round2(stock.totalVal)) : 0;` para garantizar que nunca exista valoración negativa cuando el stock sea `0`.

## 4. Guía corta de verificación visual en móvil (360×640 / 390×844)
1. Entra a **Inventario → Movimientos de Entrada** en celular y comprueba que cada tarjeta muestre correctamente `Comprobante`, `SKU`, `Cantidad`, `Valor Unitario`, `Valoración Total`, `Proveedor` y `Responsable` (ya alineados tras la corrección).
2. Toca los filtros (`Con Stock`, `Agotados`, `Perfilería y Materiales`, `Herrajes y Accesorios`) y escribe un texto inexistente en el buscador sticky superior para confirmar el mensaje de estado vacío.
