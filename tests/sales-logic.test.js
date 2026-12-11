process.env.NODE_ENV = 'test';
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ERPStore, splitInstallmentAmounts } = require('../server/store');

// Aritmética independiente: enteros en "centavos" (BigInt), sin reutilizar las fórmulas del código.
function expectedLine(qty, price, discountPct, taxPct) {
  const grossCents = BigInt(Math.round(qty * price * 100));
  const afterDiscount = (grossCents * BigInt(10000 - Math.round(discountPct * 100)) + 5000n) / 10000n;
  const taxCents = (afterDiscount * BigInt(Math.round(taxPct * 100)) + 5000n) / 10000n;
  return { base: Number(afterDiscount) / 100, tax: Number(taxCents) / 100, total: Number(afterDiscount + taxCents) / 100 };
}

async function makeStore() {
  const dbPath = path.join(os.tmpdir(), `chapp_erp_test_sales_${Date.now()}_${Math.random().toString(16).slice(2)}.json`);
  const store = new ERPStore(dbPath, {});
  const contact = await store.saveContact({ name: 'Cliente Prueba SAS', mobile: '3001234567', phone: '3001234567' });
  const product = await store.saveProduct({ name: 'Ventana Corrediza', list_price: 100000, tax_rate: 0, can_be_sold: true, uom: 'Metro Cuadrado' });
  return { store, dbPath, contact, product };
}

describe('Ventas — cuotas y plan de facturas (unificado)', () => {
  let ctx;
  beforeEach(async () => { ctx = await makeStore(); });
  afterEach(() => { if (fs.existsSync(ctx.dbPath)) fs.unlinkSync(ctx.dbPath); });

  async function newOrder(total, term, extra = {}) {
    return ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: term,
      date_order: extra.date_order || '2026-01-31',
      contract_data: extra.contract_data,
      lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: total, tax_rate: 0, measure: 1 }]
    });
  }

  it('splitInstallmentAmounts: la suma de cuotas es exactamente el total (1.000.000 / 3)', () => {
    const parts = splitInstallmentAmounts(1000000, 3);
    assert.deepEqual(parts, [333333, 333333, 333334]);
    assert.equal(parts.reduce((a, b) => a + b, 0), 1000000);
  });

  it('splitInstallmentAmounts: totales con centavos y n grandes siguen sumando exacto', () => {
    for (const [total, n] of [[100.1, 3], [999999.99, 7], [1, 3], [0, 4], [5000000, 12], [10, 1]]) {
      const parts = splitInstallmentAmounts(total, n);
      assert.equal(parts.length, n);
      const sumCents = parts.reduce((a, b) => a + Math.round(b * 100), 0);
      assert.equal(sumCents, Math.round(total * 100), `total ${total} / ${n}`);
    }
  });

  for (const [term, n] of [['30 Días', 1], ['60 Días', 2], ['90 Días', 3], ['120 Días', 4], ['180 Días', 6], ['360 Días', 12]]) {
    it(`plazo ${term} genera ${n} cuotas mensuales que suman el total`, async () => {
      const order = await newOrder(1000000, term);
      const plan = order.installment_plan;
      assert.equal(plan.length, n);
      assert.equal(plan.reduce((s, r) => s + r.amount, 0), 1000000);
    });
  }

  it('plazo 45 días genera 2 cuotas (30 y 45 días) y 15 días genera 1', async () => {
    assert.equal((await newOrder(900000, '45 Días')).installment_plan.length, 2);
    assert.equal((await newOrder(900000, '15 Días')).installment_plan.length, 1);
  });

  it('fechas de cuota: fin de mes se ajusta (31-ene + 1 mes = 28-feb; +2 = 31-mar)', async () => {
    const order = await newOrder(300000, '90 Días', { date_order: '2026-01-31' });
    assert.deepEqual(order.installment_plan.map((r) => r.due_date), ['2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('contado no genera plan de facturas', async () => {
    const order = await newOrder(500000, 'Contado');
    assert.deepEqual(order.installment_plan, []);
  });

  it('cuota inicial se descuenta del total diferido y la suma cuadra', async () => {
    const order = await newOrder(1000000, '90 Días', { contract_data: { down_payment: '100000' } });
    const plan = order.installment_plan;
    assert.equal(plan.reduce((s, r) => s + r.amount, 0), 900000);
    assert.deepEqual(plan.map((r) => r.amount), [300000, 300000, 300000]);
    assert.equal(order.contract_data.installment_amount, '300000');
  });

  it('contrato y plan usan la misma cuota (sin diferencias de redondeo)', async () => {
    const order = await newOrder(1000000, '90 Días');
    assert.equal(Number(order.contract_data.installment_amount), order.installment_plan[0].amount);
    assert.equal(order.installment_plan[2].amount, 333334);
  });

  it('cambiar el plazo recalcula el plan', async () => {
    const order = await newOrder(1200000, '60 Días');
    assert.equal(order.installment_plan.length, 2);
    const updated = await ctx.store.saveSaleOrder({ id: order.id, partner_id: ctx.contact.id, payment_term: '120 Días', lines: order.lines });
    assert.equal(updated.installment_plan.length, 4);
    assert.equal(updated.installment_plan.reduce((s, r) => s + r.amount, 0), 1200000);
  });
});

describe('Ventas — máquina de estados, guardas e idempotencia de entrega', () => {
  let ctx;
  beforeEach(async () => { ctx = await makeStore(); });
  afterEach(() => { if (fs.existsSync(ctx.dbPath)) fs.unlinkSync(ctx.dbPath); });

  async function createQuote(amount = 500000, term = 'Contado') {
    return ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: term,
      lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: amount, tax_rate: 0, measure: 1 }]
    });
  }

  it('flujo completo draft -> sent -> draft -> sent -> sale (sin factura) -> delivered (1 factura)', async () => {
    const q = await createQuote(800000);
    assert.equal(q.state, 'draft');
    await ctx.store.transitionSaleOrder(q.id, 'send');
    assert.equal(q.state, 'sent');
    await ctx.store.transitionSaleOrder(q.id, 'draft');
    assert.equal(q.state, 'draft');
    await ctx.store.transitionSaleOrder(q.id, 'send');
    assert.equal(q.state, 'sent');

    const conf = await ctx.store.transitionSaleOrder(q.id, 'confirm');
    assert.equal(conf.order.state, 'sale');
    assert.equal(conf.invoice, undefined, 'Confirmar pedido NO debe generar factura');
    assert.equal(conf.order.invoice_ids.length, 0);

    const del = await ctx.store.transitionSaleOrder(q.id, 'deliver');
    assert.equal(del.order.state, 'delivered');
    assert.ok(del.invoice, 'Entregar debe generar 1 factura');
    assert.equal(del.order.invoice_ids.length, 1);
  });

  it('idempotencia de entregar: segundo llamado o desde draft/sent/cancel falla sin duplicar factura', async () => {
    const q = await createQuote(400000);
    await assert.rejects(() => ctx.store.transitionSaleOrder(q.id, 'deliver'), /confirmados/);
    await ctx.store.transitionSaleOrder(q.id, 'send');
    await assert.rejects(() => ctx.store.transitionSaleOrder(q.id, 'deliver'), /confirmados/);
    await ctx.store.transitionSaleOrder(q.id, 'confirm');

    const first = await ctx.store.transitionSaleOrder(q.id, 'deliver');
    assert.equal(first.order.invoice_ids.length, 1);
    await assert.rejects(() => ctx.store.transitionSaleOrder(q.id, 'deliver'), /confirmados/);
    assert.equal(first.order.invoice_ids.length, 1, 'No debe duplicar factura en segundo intento');
  });

  it('bloquea draft y cancel en pedidos entregados o con facturas activas', async () => {
    const q = await createQuote(600000);
    await ctx.store.transitionSaleOrder(q.id, 'confirm');
    await ctx.store.transitionSaleOrder(q.id, 'deliver');

    await assert.rejects(() => ctx.store.transitionSaleOrder(q.id, 'draft'), /entregado/);
    await assert.rejects(() => ctx.store.transitionSaleOrder(q.id, 'cancel'), /entregado/);
  });

  it('bloquea draft en sale con factura activa y bloquea cancel repetido o draft desde draft', async () => {
    const q1 = await createQuote(300000);
    await assert.rejects(() => ctx.store.transitionSaleOrder(q1.id, 'draft'), /Borrador/);
    await ctx.store.transitionSaleOrder(q1.id, 'cancel');
    await assert.rejects(() => ctx.store.transitionSaleOrder(q1.id, 'cancel'), /cancelada/);
    await ctx.store.transitionSaleOrder(q1.id, 'draft');
    assert.equal(q1.state, 'draft');

    const q2 = await createQuote(300000);
    await ctx.store.transitionSaleOrder(q2.id, 'confirm');
    await ctx.store.transitionSaleOrder(q2.id, 'create_invoice');
    await assert.rejects(() => ctx.store.transitionSaleOrder(q2.id, 'draft'), /facturas activas/);
    await assert.rejects(() => ctx.store.transitionSaleOrder(q2.id, 'cancel'), /facturas publicadas/);
  });

  it('bloquea edición de cliente y líneas en pedido confirmado/entregado/cancelado', async () => {
    const other = await ctx.store.saveContact({ name: 'Otro Cliente', mobile: '3009998888' });
    const q = await createQuote(250000);
    await ctx.store.transitionSaleOrder(q.id, 'confirm');
    await assert.rejects(
      () => ctx.store.saveSaleOrder({ id: q.id, partner_id: other.id, lines: q.lines }),
      /No se puede modificar el cliente ni los productos/
    );
    await assert.rejects(
      () => ctx.store.saveSaleOrder({ id: q.id, partner_id: ctx.contact.id, lines: [{ product_id: ctx.product.id, quantity: 2, price_unit: 250000, tax_rate: 0 }] }),
      /No se puede modificar el cliente ni los productos/
    );
  });
});

describe('Ventas — aritmética de líneas, IVA (0 % y 19 %) y casos límite', () => {
  let ctx;
  beforeEach(async () => { ctx = await makeStore(); });
  afterEach(() => { if (fs.existsSync(ctx.dbPath)) fs.unlinkSync(ctx.dbPath); });

  it('el valor por defecto de IVA es 0 % en ajustes, producto y línea sin tax_rate', async () => {
    assert.equal(ctx.store.data.settings.default_sale_tax, 0);
    const p = await ctx.store.saveProduct({ name: 'Perfil Natural', list_price: 50000, can_be_sold: true });
    assert.equal(p.tax_rate, 0);
    const q = await ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: 'Contado',
      lines: [{ product_id: p.id, quantity: 3, price_unit: 50000 }]
    });
    assert.equal(q.lines[0].tax_rate, 0);
    assert.equal(q.amount_tax, 0);
    assert.equal(q.amount_untaxed, 150000);
    assert.equal(q.amount_total, 150000);
  });

  it('coincide con aritmética independiente (BigInt centavos) para IVA 0 %, IVA 19 %, descuentos y decimales', async () => {
    const cases = [
      { qty: 1, price: 150000, discount: 0, tax: 0 },
      { qty: 3, price: 245000.5, discount: 10, tax: 0 },
      { qty: 2, price: 350000, discount: 0, tax: 19 },
      { qty: 5, price: 123456.78, discount: 12.5, tax: 19 },
      { qty: 1, price: 99999999, discount: 0, tax: 0 },
      { qty: 4, price: 100000, discount: 100, tax: 19 },
      { qty: 2, price: 0, discount: 0, tax: 19 }
    ];
    const order = await ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: 'Contado',
      lines: cases.map((c, idx) => ({
        product_id: ctx.product.id,
        description: `Linea ${idx + 1}`,
        quantity: c.qty,
        price_unit: c.price,
        discount: c.discount,
        tax_rate: c.tax
      }))
    });

    let sumBase = 0;
    let sumTax = 0;
    cases.forEach((c, idx) => {
      const exp = expectedLine(c.qty, c.price, c.discount, c.tax);
      const got = order.lines[idx];
      assert.equal(got.subtotal, exp.base, `base línea ${idx + 1}`);
      assert.equal(got.tax_amount, exp.tax, `IVA línea ${idx + 1}`);
      assert.equal(got.total, exp.total, `total línea ${idx + 1}`);
      sumBase += Math.round(exp.base * 100);
      sumTax += Math.round(exp.tax * 100);
    });
    assert.equal(Math.round(order.amount_untaxed * 100), sumBase);
    assert.equal(Math.round(order.amount_tax * 100), sumTax);
    assert.equal(Math.round(order.amount_total * 100), sumBase + sumTax);

    // Al entregar, la factura debe mantener exactamente los mismos totales
    await ctx.store.transitionSaleOrder(order.id, 'confirm');
    const { invoice } = await ctx.store.transitionSaleOrder(order.id, 'deliver');
    assert.equal(invoice.amount_untaxed, order.amount_untaxed);
    assert.equal(invoice.amount_tax, order.amount_tax);
    assert.equal(invoice.amount_total, order.amount_total);
  });

  it('valida casos límite: sin cliente, sin líneas, cantidad 0/negativa/decimal, precio negativo y 20+ líneas', async () => {
    await assert.rejects(() => ctx.store.saveSaleOrder({ lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: 1000 }] }), /cliente/i);
    await assert.rejects(() => ctx.store.saveSaleOrder({ partner_id: ctx.contact.id, lines: [] }), /al menos una línea/i);
    for (const badQty of [0, -2, 0.5]) {
      await assert.rejects(
        () => ctx.store.saveSaleOrder({ partner_id: ctx.contact.id, lines: [{ product_id: ctx.product.id, quantity: badQty, price_unit: 1000 }] }),
        /entero mayor o igual a 1/i
      );
    }
    await assert.rejects(
      () => ctx.store.saveSaleOrder({ partner_id: ctx.contact.id, lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: -10 }] }),
      /no puede ser negativo/i
    );

    const manyLines = Array.from({ length: 25 }, (_, i) => ({
      product_id: ctx.product.id,
      description: `Ventana #${i + 1}`,
      quantity: 1,
      price_unit: 10000,
      tax_rate: 0
    }));
    const bigOrder = await ctx.store.saveSaleOrder({ partner_id: ctx.contact.id, payment_term: 'Contado', lines: manyLines });
    assert.equal(bigOrder.lines.length, 25);
    assert.equal(bigOrder.amount_total, 250000);
  });
});

describe('Ventas — validación de descuento y numeración con año dinámico', () => {
  let ctx;
  beforeEach(async () => { ctx = await makeStore(); });
  afterEach(() => { if (fs.existsSync(ctx.dbPath)) fs.unlinkSync(ctx.dbPath); });

  it('rechaza descuentos mayores a 100 % o negativos con mensaje claro', async () => {
    for (const badDisc of [-1, 100.1, 150]) {
      await assert.rejects(
        () => ctx.store.saveSaleOrder({
          partner_id: ctx.contact.id,
          payment_term: 'Contado',
          lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: 100000, discount: badDisc, tax_rate: 0 }]
        }),
        /entre 0% y 100%/i
      );
    }
  });

  it('usa el año de la fecha de factura (no un año fijo) en la numeración consecutiva', async () => {
    const q = await ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: 'Contado',
      lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: 100000, tax_rate: 0 }]
    });
    await ctx.store.transitionSaleOrder(q.id, 'confirm');
    const { invoice } = await ctx.store.transitionSaleOrder(q.id, 'deliver', { invoice_date: '2027-03-15' });
    assert.match(invoice.name, /^INV\/2027\/\d{4}$/);
  });
});
