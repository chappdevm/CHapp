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

const vm = require('vm');

function loadFrontendVm(extraStateData = {}) {
  const ctx = {
    console,
    Math,
    Number,
    String,
    Array,
    Object,
    Date,
    RegExp,
    JSON,
    Map,
    Set,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    window: {},
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  };
  vm.createContext(ctx);
  for (const mod of ['01-state-utils.js', '06-sales-views.js', '07-pdf-invoice.js', '08-pdf-sale.js', '08b-pdf-contract.js']) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', mod), 'utf8');
    vm.runInContext(code, ctx, { filename: mod });
  }
  ctx.__initData = {
    settings: { company_name: 'CH Aluminios', company_vat: '900123456-7', company_city: 'Pereira', company_phone: '3001112233' },
    contacts: [],
    products: [],
    sales: [],
    accounting: { moves: [], payments: [], journals: [] },
    ...extraStateData
  };
  vm.runInContext('state.data = __initData;', ctx);
  return ctx;
}

describe('Ventas — contrato, letra de cambio, pagos en cuotas, compatibilidad y productos', () => {
  let ctx;
  beforeEach(async () => { ctx = await makeStore(); });
  afterEach(() => { if (fs.existsSync(ctx.dbPath)) fs.unlinkSync(ctx.dbPath); });

  it('letra de cambio: numberToWordsSpanish convierte 0, 1, 1.000, 1.500.000 y 1.000.001 correctamente', () => {
    const fvm = loadFrontendVm();
    assert.equal(fvm.numberToWordsSpanish(0), 'CERO PESOS M/CTE');
    assert.equal(fvm.numberToWordsSpanish(1), 'UN PESO M/CTE');
    assert.equal(fvm.numberToWordsSpanish(1000), 'MIL PESOS M/CTE');
    assert.equal(fvm.numberToWordsSpanish(1000000), 'UN MILLÓN DE PESOS M/CTE');
    assert.equal(fvm.numberToWordsSpanish(2000000), 'DOS MILLONES DE PESOS M/CTE');
    assert.equal(fvm.numberToWordsSpanish(1500000), 'UN MILLÓN QUINIENTOS MIL PESOS M/CTE');
    assert.equal(fvm.numberToWordsSpanish(1000001), 'UN MILLÓN UN PESOS M/CTE');
  });

  it('contrato: persiste todos los campos tras recargar disco, soporta campos vacíos, escapa XSS y maneja <=7 y >7 líneas', async () => {
    const order = await ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: '90 Días',
      lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: 1500000, tax_rate: 0 }]
    });
    await ctx.store.transitionSaleOrder(order.id, 'confirm');

    const fullContract = {
      residence_address: 'Calle 10 # 20-30',
      neighborhood: 'Centro',
      work_address: 'Av. 30 de Agosto',
      cosigner_name: 'Carlos Codeudor',
      cosigner_vat: '1088123456',
      ref_comm_1_name: 'Ferretería A',
      ref_comm_2_name: 'Vidrios B',
      ref_fam_1_name: 'María Familiar',
      ref_fam_2_name: 'Pedro Familiar',
      collection_place: 'Domicilio cliente',
      observations: 'Ojo <script>alert("xss")</script> & "comillas" \'simples\''
    };
    await ctx.store.saveSaleOrder({ id: order.id, contract_data: fullContract });

    // Recargar desde disco
    const reloaded = new ERPStore(ctx.dbPath, {});
    const saved = reloaded.data.sales.find((s) => s.id === order.id);
    assert.equal(saved.contract_data.residence_address, 'Calle 10 # 20-30');
    assert.equal(saved.contract_data.cosigner_name, 'Carlos Codeudor');
    assert.equal(saved.contract_data.observations, fullContract.observations);

    const fvm = loadFrontendVm({ contacts: reloaded.data.contacts, sales: reloaded.data.sales });
    const html = fvm.renderContractPdfSheetHtml(saved);
    assert.ok(!html.includes('<script>alert'), 'XSS en observaciones debe quedar escapado');
    assert.ok(html.includes('&lt;script&gt;alert'), 'Debe contener entidades HTML escapadas');
    assert.ok(html.includes('ACEPTADA'), 'Debe incluir sello ACEPTADA en letra de cambio');
    assert.ok(/C[EÉ]DULA O NIT/i.test(html), 'Debe incluir CEDULA O NIT');
    assert.ok(html.includes('UN MILLÓN QUINIENTOS MIL PESOS M/CTE'), 'Debe incluir valor en letras correcto');

    // Campos vacíos
    const emptyOrder = await ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: 'Contado',
      lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: 100000, tax_rate: 0 }]
    });
    const emptyHtml = fvm.renderContractPdfSheetHtml(emptyOrder);
    assert.ok(emptyHtml.includes('ACEPTADA'), 'Contrato con campos vacíos debe generarse sin error');

    const emptyRows = (emptyHtml.match(/class="o_item_desc"/g) || []).length;
    assert.equal(emptyRows, 7, 'Contrato con 1 línea debe rellenar mínimo 7 filas');

    // Pedido con 10 líneas (> 7)
    const manyLinesOrder = await ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: 'Contado',
      lines: Array.from({ length: 10 }, (_, i) => ({ product_id: ctx.product.id, description: `Item ${i + 1}`, quantity: 1, price_unit: 50000, tax_rate: 0 }))
    });
    const manyHtml = fvm.renderContractPdfSheetHtml(manyLinesOrder);
    const manyRows = (manyHtml.match(/class="o_item_desc"/g) || []).length;
    assert.equal(manyRows, 10, 'Contrato con >7 líneas debe renderizar todas las 10 filas sin truncar');
  });

  it('plan de cuotas: refleja pagos (pending -> invoiced -> partial -> paid)', async () => {
    const order = await ctx.store.saveSaleOrder({
      partner_id: ctx.contact.id,
      payment_term: '60 Días',
      lines: [{ product_id: ctx.product.id, quantity: 1, price_unit: 600000, tax_rate: 0 }]
    });
    assert.equal(order.installment_plan[0].status, 'pending');
    await ctx.store.transitionSaleOrder(order.id, 'confirm');

    const { invoice: inv1 } = await ctx.store.transitionSaleOrder(order.id, 'create_invoice', { amount: 300000 });
    ctx.store.recomputeSaleOrderInvoiceStatus(order);
    assert.equal(order.installment_plan[0].status, 'invoiced');
    assert.equal(order.installment_plan[1].status, 'pending');

    await ctx.store.transitionAccountMove(inv1.id, 'register_payment', { journal_code: 'CSH1', amount: 100000, date: '2026-02-01' });
    ctx.store.recomputeSaleOrderInvoiceStatus(order);
    assert.equal(order.installment_plan[0].status, 'partial');

    await ctx.store.transitionAccountMove(inv1.id, 'register_payment', { journal_code: 'CSH1', amount: 200000, date: '2026-02-15' });
    ctx.store.recomputeSaleOrderInvoiceStatus(order);
    assert.equal(order.installment_plan[0].status, 'paid');
  });

  it('pedidos antiguos (sin contract_data ni installment_plan) se abren y normalizan sin error', () => {
    const legacySale = {
      id: 999,
      name: 'S00999',
      partner_id: ctx.contact.id,
      partner_name: ctx.contact.name,
      date_order: '2025-11-10',
      payment_term: '30 Días',
      state: 'sale',
      invoice_status: 'to invoice',
      lines: [{ id: 1, product_id: ctx.product.id, product_name: 'Ventana', quantity: 1, price_unit: 300000, discount: 0, tax_rate: 0, subtotal: 300000, tax_amount: 0, total: 300000 }],
      amount_untaxed: 300000,
      amount_tax: 0,
      amount_total: 300000,
      invoice_ids: []
    };
    ctx.store.data.sales.push(legacySale);
    ctx.store.normalizeSaleContractInstallments(legacySale);
    ctx.store.recomputeSaleOrderInvoiceStatus(legacySale);
    assert.equal(legacySale.installment_plan.length, 1);
    const fvm = loadFrontendVm({ contacts: ctx.store.data.contacts, sales: ctx.store.data.sales });
    assert.ok(fvm.renderContractPdfSheetHtml(legacySale).includes('S00999'));
  });

  it('productos: crear, editar, precio decimal, servicio/producto, uom y bloqueo al eliminar si tiene ventas', async () => {
    const p1 = await ctx.store.saveProduct({ name: 'Puerta Vidrio', list_price: 450000.75, type: 'product', uom: 'Metro Cuadrado', can_be_sold: true });
    assert.equal(p1.list_price, 450000.75);
    assert.equal(p1.uom, 'Metro Cuadrado');
    const p1Ed = await ctx.store.saveProduct({ id: p1.id, name: 'Puerta Vidrio Templado', list_price: 499999.5, type: 'service', uom: 'Metro Cuadrado', can_be_sold: true });
    assert.equal(p1Ed.name, 'Puerta Vidrio Templado');
    assert.equal(p1Ed.type, 'service');

    const pFree = await ctx.store.saveProduct({ name: 'Producto Borrable', list_price: 1000, can_be_sold: true });
    await ctx.store.deleteProduct(pFree.id);
    assert.ok(!ctx.store.data.products.some((p) => p.id === pFree.id));

    await ctx.store.saveSaleOrder({ partner_id: ctx.contact.id, payment_term: 'Contado', lines: [{ product_id: p1.id, quantity: 1, price_unit: 499999.5, tax_rate: 0 }] });
    await assert.rejects(() => ctx.store.deleteProduct(p1.id), /no se puede eliminar/i);
  });

  it('Kanban de ventas no permite arrastrar entre columnas (no salta estados)', () => {
    const salesViewsSrc = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '06-sales-views.js'), 'utf8');
    assert.ok(!/draggable\s*=\s*["']true["']/.test(salesViewsSrc), 'Kanban no debe habilitar drag-and-drop para evitar saltar estados');
  });
});
