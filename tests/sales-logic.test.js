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
