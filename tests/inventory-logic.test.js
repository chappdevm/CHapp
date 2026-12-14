process.env.NODE_ENV = 'test';
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { ERPStore } = require('../server/store');

// Aritmética independiente en centavos (BigInt) para validar valoración y costo promedio ponderado
function expectedValuation(entries) {
  let totalQtyMilli = 0n; // milésimas para soportar 3 decimales exactos
  let totalCents = 0n;
  for (const e of entries) {
    const qMilli = BigInt(Math.round(e.qty * 1000));
    const pCents = BigInt(Math.round(e.price * 100));
    // subtotal = (qMilli * pCents) / 1000 con redondeo half-up
    const subCents = (qMilli * pCents + 500n) / 1000n;
    const taxCents = (subCents * BigInt(Math.round((e.taxRate || 0) * 100)) + 5000n) / 10000n;
    totalQtyMilli += qMilli;
    totalCents += subCents + taxCents;
  }
  const avgCents = totalQtyMilli > 0n
    ? (totalCents * 1000n + totalQtyMilli / 2n) / totalQtyMilli
    : 0n;
  return {
    qty: Number(totalQtyMilli) / 1000,
    valuation: Number(totalCents) / 100,
    avgCost: Number(avgCents) / 100
  };
}

async function makeStore() {
  const dbPath = path.join(os.tmpdir(), `chapp_erp_test_inv_${Date.now()}_${Math.random().toString(16).slice(2)}.json`);
  const store = new ERPStore(dbPath, {});
  const supplier = await store.saveContact({ name: 'Aluminios del Eje SAS', vat: '900555111-2', is_company: true });
  return { store, dbPath, supplier };
}

function loadInventoryVm(stateData) {
  const rendered = { html: '', pager: '' };
  const fakeContainer = {
    set innerHTML(v) { rendered.html = v; },
    get innerHTML() { return rendered.html; },
    querySelectorAll: () => [],
    querySelector: () => null
  };
  const ctx = {
    console, Math, Number, String, Array, Object, Date, RegExp, JSON, Map, Set,
    parseInt, parseFloat, isNaN, isFinite,
    window: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    updatePager: (c, t) => { rendered.pager = `${c}/${t}`; },
    openApp: () => {},
    renderSubmenus: () => {},
    renderModuleWorkspace: () => {},
    document: {
      getElementById: (id) => (id === 'moduleContent' ? fakeContainer : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    }
  };
  vm.createContext(ctx);
  for (const mod of ['01-state-utils.js', '15-inventory.js']) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', mod), 'utf8');
    vm.runInContext(code, ctx, { filename: mod });
  }
  ctx.__initData = stateData;
  vm.runInContext('state.data = __initData;', ctx);
  return { ctx, rendered, fakeContainer };
}

describe('Inventario (Sección 8) — entradas por gastos, idempotencia, valoración, casos límite y filtros', () => {
  let ctx;
  beforeEach(async () => { ctx = await makeStore(); });
  afterEach(() => { if (fs.existsSync(ctx.dbPath)) fs.unlinkSync(ctx.dbPath); });

  it('8-1: existencias se actualizan automáticamente al registrar y contabilizar gasto con insumos', async () => {
    const exp = await ctx.store.saveExpense({
      name: 'Compra perfiles aluminio',
      partner_id: ctx.supplier.id,
      date: '2026-04-10',
      payment_mode: 'company_account',
      items: [
        { description: 'Perfil Aluminio Serie 744', quantity: 10, price_unit: 45000, tax_rate: 0 },
        { description: 'Silicona Neutra Transparente', quantity: 5, price_unit: 18000, tax_rate: 0 }
      ]
    });

    await ctx.store.transitionExpense(exp.id, 'submit');
    await ctx.store.transitionExpense(exp.id, 'approve');
    await ctx.store.transitionExpense(exp.id, 'post');

    const insumos = ctx.store.getInventoryInsumos();
    const perfil = insumos.find((p) => p.name.includes('Perfil Aluminio Serie 744'));
    const silicona = insumos.find((p) => p.name.includes('Silicona Neutra'));
    assert.ok(perfil, 'Debe crear el insumo Perfil Aluminio Serie 744');
    assert.ok(silicona, 'Debe crear el insumo Silicona Neutra');
    assert.equal(perfil.qty_available, 10);
    assert.equal(silicona.qty_available, 5);
    assert.equal(perfil.can_be_sold, false, 'Insumo de gasto no debe mezclarse en productos de venta');
  });

  it('8-2: no se duplican entradas al contabilizar dos veces, re-sincronizar ni recargar desde disco', async () => {
    const exp = await ctx.store.saveExpense({
      name: 'Compra vidrio templado',
      partner_id: ctx.supplier.id,
      date: '2026-04-11',
      payment_mode: 'company_account',
      items: [{ description: 'Vidrio Templado 6mm', quantity: 8, price_unit: 90000, tax_rate: 0 }]
    });

    await ctx.store.transitionExpense(exp.id, 'submit');
    await ctx.store.transitionExpense(exp.id, 'approve');
    await ctx.store.transitionExpense(exp.id, 'post');

    // Intentar contabilizar una segunda vez debe fallar y no duplicar
    await assert.rejects(() => ctx.store.transitionExpense(exp.id, 'post'));
    // Re-sincronizar manualmente tampoco debe duplicar
    ctx.store.syncExpenseToInventory(exp);

    const movesBefore = ctx.store.data.inventory_moves.filter((m) => m.origin_id === exp.id);
    assert.equal(movesBefore.length, 1, 'Solo debe existir 1 movimiento de entrada por el gasto');

    // Recargar desde disco
    const reloaded = new ERPStore(ctx.dbPath, {});
    const reloadedMoves = reloaded.data.inventory_moves.filter((m) => m.origin_id === exp.id);
    const vidrio = reloaded.getInventoryInsumos().find((p) => p.name.includes('Vidrio Templado 6mm'));
    assert.equal(reloadedMoves.length, 1, 'Recargar desde disco no debe duplicar entradas');
    assert.equal(vidrio.qty_available, 8);
    assert.equal(vidrio.stock_value, 720000);
  });

  it('8-3: valoración = cantidad x costo (y costo promedio ponderado exacto con aritmética independiente)', async () => {
    await ctx.store.saveExpense({
      name: 'Compra 1 perfiles',
      partner_id: ctx.supplier.id,
      date: '2026-04-01',
      items: [{ description: 'Tubo Aluminio 2x1', quantity: 10, price_unit: 40000, tax_rate: 0 }]
    });
    await ctx.store.saveExpense({
      name: 'Compra 2 perfiles',
      partner_id: ctx.supplier.id,
      date: '2026-04-05',
      items: [{ description: 'Tubo Aluminio 2x1', quantity: 10, price_unit: 60000, tax_rate: 0 }]
    });

    const expCalc = expectedValuation([
      { qty: 10, price: 40000, taxRate: 0 },
      { qty: 10, price: 60000, taxRate: 0 }
    ]);
    const tubo = ctx.store.getInventoryInsumos().find((p) => p.name.includes('Tubo Aluminio 2x1'));
    assert.equal(tubo.qty_available, expCalc.qty);
    assert.equal(tubo.stock_value, expCalc.valuation);
    assert.equal(tubo.standard_price, expCalc.avgCost);
    assert.equal(tubo.qty_available * tubo.standard_price, tubo.stock_value);

    // Con IVA 19 % también debe cuadrar valoración con aritmética independiente
    await ctx.store.saveExpense({
      name: 'Compra empaque con IVA',
      partner_id: ctx.supplier.id,
      date: '2026-04-06',
      items: [{ description: 'Empaque Caucho Rollo', quantity: 4, price_unit: 25000, tax_rate: 19 }]
    });
    const expIva = expectedValuation([{ qty: 4, price: 25000, taxRate: 19 }]);
    const emp = ctx.store.getInventoryInsumos().find((p) => p.name.includes('Empaque Caucho'));
    assert.equal(emp.qty_available, expIva.qty);
    assert.equal(emp.stock_value, expIva.valuation);
    assert.equal(emp.standard_price, expIva.avgCost);
  });

  it('8-4: movimientos de entrada registran y renderizan fecha, producto, cantidad y origen', async () => {
    const exp = await ctx.store.saveExpense({
      name: 'Compra bisagras',
      partner_id: ctx.supplier.id,
      date: '2026-04-12',
      items: [{ description: 'Bisagra Pesada Aluminio', quantity: 12, price_unit: 15000, tax_rate: 0 }]
    });

    const move = ctx.store.data.inventory_moves.find((m) => m.origin_id === exp.id);
    assert.ok(move);
    assert.equal(move.date, '2026-04-12');
    assert.equal(move.product_name, 'Bisagra Pesada Aluminio');
    assert.equal(move.quantity, 12);
    assert.equal(move.origin_ref, exp.reference);
    assert.equal(move.origin_type, 'expense');

    const { ctx: fvm, rendered } = loadInventoryVm(ctx.store.data);
    vm.runInContext("state.submenu = 'moves'; state.viewType = 'list'; renderInventoryModule();", fvm);
    assert.ok(rendered.html.includes('2026-04-12'), 'Debe mostrar fecha');
    assert.ok(rendered.html.includes('Bisagra Pesada Aluminio'), 'Debe mostrar producto');
    assert.ok(rendered.html.includes('+ 12'), 'Debe mostrar cantidad ingresada');
    assert.ok(rendered.html.includes(exp.reference), 'Debe mostrar origen EXP/...');
  });

  it('8-5: stock con decimales (2.5 + 1.5), cero (rechazado en gasto / revertido al rechazar) y negativos (rechazados)', async () => {
    // Decimales permitidos y exactos
    await ctx.store.saveExpense({
      name: 'Vidrio decimal 1',
      partner_id: ctx.supplier.id,
      date: '2026-04-13',
      items: [{ description: 'Vidrio Laminado 8mm', quantity: 2.5, price_unit: 40000, tax_rate: 0 }]
    });
    await ctx.store.saveExpense({
      name: 'Vidrio decimal 2',
      partner_id: ctx.supplier.id,
      date: '2026-04-14',
      items: [{ description: 'Vidrio Laminado 8mm', quantity: 1.5, price_unit: 60000, tax_rate: 0 }]
    });
    const expDec = expectedValuation([
      { qty: 2.5, price: 40000, taxRate: 0 },
      { qty: 1.5, price: 60000, taxRate: 0 }
    ]);
    const vid = ctx.store.getInventoryInsumos().find((p) => p.name.includes('Vidrio Laminado 8mm'));
    assert.equal(vid.qty_available, expDec.qty);
    assert.equal(vid.stock_value, expDec.valuation);
    assert.equal(vid.standard_price, expDec.avgCost);

    // Cantidad 0 y negativa rechazadas al crear gasto
    await assert.rejects(
      () => ctx.store.saveExpense({
        name: 'Gasto qty 0',
        partner_id: ctx.supplier.id,
        items: [{ description: 'Tornillo Inox', quantity: 0, price_unit: 500, tax_rate: 0 }]
      }),
      /mayor a 0/i
    );
    await assert.rejects(
      () => ctx.store.saveExpense({
        name: 'Gasto qty negativa',
        partner_id: ctx.supplier.id,
        items: [{ description: 'Tornillo Inox', quantity: -3, price_unit: 500, tax_rate: 0 }]
      }),
      /mayor a 0/i
    );

    // Stock pasa a 0 cuando el gasto es rechazado
    const expRef = await ctx.store.saveExpense({
      name: 'Compra a rechazar',
      partner_id: ctx.supplier.id,
      items: [{ description: 'Felpa Gris Rollo', quantity: 3, price_unit: 12000, tax_rate: 0 }]
    });
    await ctx.store.transitionExpense(expRef.id, 'refuse');
    const felpa = ctx.store.getInventoryInsumos().find((p) => p.name.includes('Felpa Gris'));
    assert.equal(felpa.qty_available, 0);
    assert.equal(felpa.stock_value, 0);

    // Protección ante dato negativo legado en inventory_moves: qty_available se acota a 0
    ctx.store.data.inventory_moves.push({
      id: 9999, product_id: felpa.id, product_name: felpa.name, quantity: -5, price_unit: 1000, total_value: -5000, state: 'done'
    });
    ctx.store.recomputeInventoryStock();
    assert.equal(felpa.qty_available, 0, 'Stock nunca debe mostrarse negativo');
    assert.equal(felpa.stock_value, 0, 'Valoración nunca debe ser negativa cuando el stock es 0');
  });

  it('8-6: filtros (Con Stock, Agotados, Perfilería, Herrajes), buscador en vivo y estado vacío', async () => {
    const exp1 = await ctx.store.saveExpense({
      name: 'Compra mixta',
      partner_id: ctx.supplier.id,
      items: [
        { description: 'Perfil Marco Aluminio', quantity: 6, price_unit: 30000, tax_rate: 0 },
        { description: 'Tornillo Autoperforante Caja', quantity: 2, price_unit: 20000, tax_rate: 0 }
      ]
    });
    const exp2 = await ctx.store.saveExpense({
      name: 'Compra agotada',
      partner_id: ctx.supplier.id,
      items: [{ description: 'Chapa Seguridad', quantity: 1, price_unit: 50000, tax_rate: 0 }]
    });
    await ctx.store.transitionExpense(exp2.id, 'refuse');

    const { ctx: fvm, rendered } = loadInventoryVm(ctx.store.data);
    const tbodyOf = (html) => (html.match(/<tbody>([\s\S]*?)<\/tbody>/i) || ['', ''])[1];

    // Todos
    vm.runInContext("state.submenu = 'stock'; state.viewType = 'list'; currentInventoryFilter = 'all'; state.searchQuery = ''; renderInventoryModule();", fvm);
    assert.ok(tbodyOf(rendered.html).includes('Perfil Marco Aluminio'));
    assert.ok(tbodyOf(rendered.html).includes('Tornillo Autoperforante'));
    assert.ok(tbodyOf(rendered.html).includes('Chapa Seguridad'));

    // Filtro Agotados
    vm.runInContext("currentInventoryFilter = 'out_stock'; renderInventoryModule();", fvm);
    assert.ok(tbodyOf(rendered.html).includes('Chapa Seguridad'));
    assert.ok(!tbodyOf(rendered.html).includes('Perfil Marco Aluminio'));

    // Filtro Perfilería
    vm.runInContext("currentInventoryFilter = 'materials'; renderInventoryModule();", fvm);
    assert.ok(tbodyOf(rendered.html).includes('Perfil Marco Aluminio'));
    assert.ok(!tbodyOf(rendered.html).includes('Tornillo Autoperforante'));

    // Filtro Herrajes
    vm.runInContext("currentInventoryFilter = 'hardware'; renderInventoryModule();", fvm);
    assert.ok(tbodyOf(rendered.html).includes('Tornillo Autoperforante'));
    assert.ok(!tbodyOf(rendered.html).includes('Perfil Marco Aluminio'));

    // Buscador sin resultados -> estado vacío en español
    vm.runInContext("currentInventoryFilter = 'all'; state.searchQuery = 'producto_inexistente_xyz'; renderInventoryModule();", fvm);
    assert.ok(tbodyOf(rendered.html).includes('No hay artículos que coincidan con la búsqueda'));

    // Estado vacío en Movimientos de Entrada
    const emptyStore = await makeStore();
    try {
      const { ctx: evm, rendered: erend } = loadInventoryVm(emptyStore.store.data);
      vm.runInContext("state.submenu = 'moves'; state.viewType = 'list'; renderInventoryModule();", evm);
      assert.ok(erend.html.includes('No hay movimientos de entrada registrados'));
    } finally {
      if (fs.existsSync(emptyStore.dbPath)) fs.unlinkSync(emptyStore.dbPath);
    }
    assert.ok(exp1.id > 0);
  });
});
