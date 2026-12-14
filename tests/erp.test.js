process.env.NODE_ENV = 'test';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { createAppServer } = require('../index');

const ROOT_DIR = path.join(__dirname, '..');
const origReadFileSync = fs.readFileSync.bind(fs);
fs.readFileSync = function testModularReadFileSync(filePath, options) {
  if (typeof filePath === 'string') {
    const norm = path.resolve(filePath);
    const appJsTarget = path.resolve(ROOT_DIR, 'assets', 'js', 'app.js');
    const cssTarget = path.resolve(ROOT_DIR, 'assets', 'css', 'odoo20.css');
    if (norm === appJsTarget) {
      const modulesDir = path.join(ROOT_DIR, 'assets', 'js', 'modules');
      if (fs.existsSync(modulesDir)) {
        const files = fs.readdirSync(modulesDir).filter((f) => f.endsWith('.js')).sort();
        const combined = files
          .map((f) => origReadFileSync(path.join(modulesDir, f), 'utf8'))
          .concat([origReadFileSync(appJsTarget, 'utf8')])
          .join('\n');
        return options ? combined : Buffer.from(combined, 'utf8');
      }
    } else if (norm === cssTarget) {
      const modulesDir = path.join(ROOT_DIR, 'assets', 'css', 'modules');
      if (fs.existsSync(modulesDir)) {
        const files = fs.readdirSync(modulesDir).filter((f) => f.endsWith('.css')).sort();
        const combined = [origReadFileSync(cssTarget, 'utf8')]
          .concat(files.map((f) => origReadFileSync(path.join(modulesDir, f), 'utf8')))
          .join('\n');
        return options ? combined : Buffer.from(combined, 'utf8');
      }
    }
  }
  return origReadFileSync(filePath, options);
};

describe('CHapp ERP — End-to-End API & Workflow Suite', () => {
  let server;
  let baseUrl;
  let tempDbPath;
  let authToken = '';

  before(async () => {
    tempDbPath = path.join(os.tmpdir(), `chapp_erp_test_${Date.now()}.json`);
    server = createAppServer(tempDbPath);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'chappdevm@gmail.com', password: 'secretpassword' })
    });
    const loginJson = await loginRes.json();
    authToken = loginJson.token || '';
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (tempDbPath && fs.existsSync(tempDbPath)) {
      fs.unlinkSync(tempDbPath);
    }
  });

  async function req(endpoint, method = 'GET', body = undefined, opts = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (!opts.unauth && authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    if (opts.headers) Object.assign(headers, opts.headers);
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const json = await res.json();
    return { status: res.status, json, headers: res.headers };
  }

  it('serves the Home Menu HTML, CSS, JS, and all 5 custom PNG module icons', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /o_home_menu_background/);
    assert.match(html, /closedby="any"/);

    for (const icon of ['contacts.png', 'expenses.png', 'sales.png', 'accounting.png', 'settings.png', 'inventory.png']) {
      const iconRes = await fetch(`${baseUrl}/assets/icons/${icon}`);
      assert.equal(iconRes.status, 200, `Icon ${icon} should be served`);
      const buf = Buffer.from(await iconRes.arrayBuffer());
      assert.equal(buf[0], 0x89, `Icon ${icon} should be a valid PNG`);
      assert.equal(buf[1], 0x50);
    }

    // Verify frontend JavaScript files have zero syntax errors
    const vm = require('vm');
    const appJsContent = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    assert.doesNotThrow(() => {
      new vm.Script(appJsContent);
    }, 'assets/js/app.js must not contain any JavaScript syntax errors');
  });

  it('bootstraps clean state with all 5 modules initialized', async () => {
    const statusRes = await req('/api/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.json.ok, true);
    assert.ok(statusRes.json.supabase);
    assert.equal(typeof statusRes.json.supabase.url, 'string');

    const healthRes = await req('/api/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.json.ok, true);

    const { status, json } = await req('/api/bootstrap');
    assert.equal(status, 200);
    assert.equal(json.ok, true);
    assert.ok(Array.isArray(json.data.contacts));
    assert.ok(Array.isArray(json.data.expenses));
    assert.ok(Array.isArray(json.data.sales));
    assert.ok(Array.isArray(json.data.accounting.moves));
    assert.equal(json.data.contacts.length, 0);
    assert.equal(json.data.expenses.length, 0);
    assert.equal(json.data.sales.length, 0);
    assert.equal(json.data.accounting.moves.length, 0);
    assert.equal(json.data.settings.theme, 'dark');
  });

  it('Module 1 (Contactos): creates, updates, validates edge cases, and deletes a partner', async () => {
    // Edge case: empty name rejected
    const bad = await req('/api/contacts', 'POST', { name: '   ' });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /obligatorio/i);

    // Create new contact
    const created = await req('/api/contacts', 'POST', {
      name: 'Inversiones El Dorado S.A.S.',
      is_company: true,
      doc_type: 'NIT',
      vat: '901.555.888-0',
      city: 'Barranquilla',
      email: 'info@eldorado.co',
      category_ids: 'VIP, Costa'
    });
    assert.equal(created.status, 200);
    assert.equal(created.json.contact.name, 'Inversiones El Dorado S.A.S.');
    assert.equal(created.json.contact.doc_type, 'NIT');
    assert.deepEqual(created.json.contact.category_ids, ['VIP', 'Costa']);

    // Edge case: duplicate VAT / NIT rejected
    const dupVatRes = await req('/api/contacts', 'POST', {
      name: 'Empresa Duplicada S.A.S.',
      vat: '901.555.888-0'
    });
    assert.equal(dupVatRes.status, 400);
    assert.match(dupVatRes.json.error, /ya existe un contacto registrado con este documento/i);

    // Edge case: normalized duplicate VAT (ignoring punctuation/dashes) also rejected
    const dupCleanVatRes = await req('/api/contacts', 'POST', {
      name: 'Empresa Duplicada Limpia',
      vat: '9015558880'
    });
    assert.equal(dupCleanVatRes.status, 400);
    assert.match(dupCleanVatRes.json.error, /ya existe un contacto registrado con este documento/i);

    // Edge case: letters in phone rejected
    const badPhoneRes = await req('/api/contacts', 'POST', {
      name: 'Contacto Tel Inválido',
      phone: '320abc1122'
    });
    assert.equal(badPhoneRes.status, 400);
    assert.match(badPhoneRes.json.error, /teléfono fijo/i);

    // Edge case: excessively long mobile rejected
    const badMobileRes = await req('/api/contacts', 'POST', {
      name: 'Contacto Móvil Inválido',
      mobile: '3101234567890123456789'
    });
    assert.equal(badMobileRes.status, 400);
    assert.match(badMobileRes.json.error, /móvil\/whatsapp/i);

    // Default city on new contact without city specified is Pereira
    const defaultCityContact = await req('/api/contacts', 'POST', {
      name: 'Comercializadora Risaralda S.A.S.'
    });
    assert.equal(defaultCityContact.status, 200);
    assert.equal(defaultCityContact.json.contact.city, 'Pereira');
    await req(`/api/contacts/${defaultCityContact.json.contact.id}`, 'DELETE');

    // Update contact
    const updated = await req('/api/contacts', 'POST', {
      id: created.json.contact.id,
      name: 'Inversiones El Dorado S.A.S. Actualizado',
      city: 'Cartagena'
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.contact.city, 'Cartagena');

    // Delete contact
    const del = await req(`/api/contacts/${created.json.contact.id}`, 'DELETE');
    assert.equal(del.status, 200);
    assert.equal(del.json.removed.id, created.json.contact.id);
  });

  it('Module 2 (Gastos -> Contabilidad): runs full expense workflow (draft -> submit -> approve -> post journal entry -> pay)', async () => {
    // Edge case: zero or negative quantity rejected
    const badExp = await req('/api/expenses', 'POST', {
      name: 'Gasto inválido',
      quantity: 0,
      price_unit: 100000
    });
    assert.equal(badExp.status, 400);

    // Create draft expense
    const created = await req('/api/expenses', 'POST', {
      name: 'Vuelo corporativo Cali',
      employee_name: 'Laura Gómez',
      department: 'Comercial',
      quantity: 2,
      price_unit: 300000,
      tax_rate: 19,
      payment_mode: 'own_account'
    });
    assert.equal(created.status, 200);
    const expId = created.json.expense.id;
    assert.equal(created.json.expense.state, 'draft');
    assert.equal(created.json.expense.untaxed_amount, 600000);
    assert.equal(created.json.expense.tax_amount, 114000);
    assert.equal(created.json.expense.total_amount, 714000);

    // Cannot post directly from draft
    const prematurePost = await req(`/api/expenses/${expId}/action`, 'POST', { action: 'post' });
    assert.equal(prematurePost.status, 400);

    // Submit -> Approve -> Post -> Pay
    const sub = await req(`/api/expenses/${expId}/action`, 'POST', { action: 'submit' });
    assert.equal(sub.json.expense.state, 'submitted');

    const app = await req(`/api/expenses/${expId}/action`, 'POST', { action: 'approve' });
    assert.equal(app.json.expense.state, 'approved');

    const post = await req(`/api/expenses/${expId}/action`, 'POST', { action: 'post' });
    assert.equal(post.json.expense.state, 'posted');
    assert.ok(post.json.expense.move_id, 'Should generate linked accounting move_id');

    const pay = await req(`/api/expenses/${expId}/action`, 'POST', { action: 'pay', journal_code: 'BNK1' });
    assert.equal(pay.json.expense.state, 'paid');
    assert.ok(pay.json.expense.payment_id, 'Should generate linked accounting payment_id');
  });

  it('Module 3 & 4 (Ventas -> Contabilidad): creates quotation, confirms sale order, creates customer invoice, and registers partial & full payment', async () => {
    // Create test customer
    const cust = await req('/api/contacts', 'POST', { name: 'Cliente Ventas Corporativas S.A.S.' });
    assert.equal(cust.status, 200);
    const partnerId = cust.json.contact.id;

    // Edge case: empty lines rejected
    const emptyLines = await req('/api/sales', 'POST', { partner_id: partnerId, lines: [] });
    assert.equal(emptyLines.status, 400);

    // Create Quotation
    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      salesperson: 'Laura Gómez',
      lines: [
        {
          description: 'Licencia Corporativa',
          quantity: 2,
          price_unit: 1000000,
          discount: 10,
          tax_rate: 19
        }
      ]
    });
    assert.equal(saleRes.status, 200);
    const order = saleRes.json.order;
    assert.equal(order.state, 'draft');
    assert.equal(order.amount_untaxed, 1800000); // 2 * 1,000,000 * 0.9
    assert.equal(order.amount_tax, 342000); // 19% of 1,800,000
    assert.equal(order.amount_total, 2142000);

    // Confirm Order
    const conf = await req(`/api/sales/${order.id}/action`, 'POST', { action: 'confirm' });
    assert.equal(conf.status, 200);
    assert.equal(conf.json.order.state, 'sale');
    assert.equal(conf.json.order.invoice_status, 'to invoice');

    // Create Invoice from Sale Order
    const invRes = await req(`/api/sales/${order.id}/action`, 'POST', { action: 'create_invoice' });
    assert.equal(invRes.status, 200);
    assert.equal(invRes.json.order.invoice_status, 'invoiced');
    const invoice = invRes.json.invoice;
    assert.ok(invoice);
    assert.equal(invoice.state, 'posted');
    assert.equal(invoice.amount_total, 2142000);
    assert.equal(invoice.amount_residual, 2142000);

    // Partial payment on invoice
    const partPay = await req(`/api/accounting/moves/${invoice.id}/action`, 'POST', {
      action: 'register_payment',
      amount: 1000000,
      journal_code: 'BNK1'
    });
    assert.equal(partPay.status, 200);
    assert.equal(partPay.json.move.payment_state, 'partial');
    assert.equal(partPay.json.move.amount_residual, 1142000);

    // Overpayment rejected
    const overPay = await req(`/api/accounting/moves/${invoice.id}/action`, 'POST', {
      action: 'register_payment',
      amount: 5000000,
      journal_code: 'BNK1'
    });
    assert.equal(overPay.status, 400);

    // Final payment settles invoice
    const fullPay = await req(`/api/accounting/moves/${invoice.id}/action`, 'POST', {
      action: 'register_payment',
      amount: 1142000,
      journal_code: 'BNK1'
    });
    assert.equal(fullPay.status, 200);
    assert.equal(fullPay.json.move.payment_state, 'paid');
    assert.equal(fullPay.json.move.amount_residual, 0);

    // Verify calculation: measure * product list_price = price_unit, subtotal = price_unit * quantity * (1 - discount/100)
    const prodRes = await req('/api/products', 'POST', {
      name: 'Ventana Serie 744 Aluminio Medida Test',
      list_price: 200000,
      uom: 'Metro Cuadrado',
      tax_rate: 19
    });
    assert.equal(prodRes.status, 200);
    const prodId = prodRes.json.product.id;

    const measureSaleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      lines: [
        {
          product_id: prodId,
          measure: 2.5,
          quantity: 4,
          discount: 10,
          tax_rate: 19
        }
      ]
    });
    assert.equal(measureSaleRes.status, 200);
    const measureLine = measureSaleRes.json.order.lines[0];
    assert.equal(measureLine.measure, 2.5);
    assert.equal(measureLine.price_unit, 500000); // 2.5 * 200,000 = 500,000
    assert.equal(measureLine.subtotal, 1800000); // 500,000 * 4 * (1 - 0.10) = 1,800,000
    assert.equal(measureLine.uom, 'Metro Cuadrado');
  });

  it('Module 5 (Ajustes) & Chatter: updates company settings and logs chatter notes', async () => {
    const setRes = await req('/api/settings', 'POST', {
      company_name: 'CHapp Colombia S.A.S.',
      currency: 'USD',
      theme: 'light'
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.json.settings.company_name, 'CHapp Colombia S.A.S.');
    assert.equal(setRes.json.settings.currency_symbol, 'US$');

    const contactForChat = await req('/api/contacts', 'POST', { name: 'Contacto Para Chatter S.A.S.' });
    assert.equal(contactForChat.status, 200);
    const chatId = contactForChat.json.contact.id;

    const chatRes = await req('/api/chatter', 'POST', {
      model: 'contacts',
      id: chatId,
      text: 'Llamada de seguimiento realizada con éxito.'
    });
    assert.equal(chatRes.status, 200);
    assert.ok(chatRes.json.record.chatter.some((m) => m.text.includes('Llamada de seguimiento')));
  });

  it('enforces referential integrity when attempting to delete a contact with linked records', async () => {
    const linkedContact = await req('/api/contacts', 'POST', { name: 'Contacto Con Ventas S.A.S.' });
    assert.equal(linkedContact.status, 200);
    const linkedId = linkedContact.json.contact.id;

    await req('/api/sales', 'POST', {
      partner_id: linkedId,
      lines: [{ description: 'Servicio vinculado', quantity: 1, price_unit: 100000, tax_rate: 19 }]
    });

    const delLinked = await req(`/api/contacts/${linkedId}`, 'DELETE');
    assert.equal(delLinked.status, 400);
    assert.match(delLinked.json.error, /No se puede eliminar/i);
  });

  it('prevents duplicate invoicing, supports delta invoicing on amended orders, and blocks cancelling orders with posted invoices', async () => {
    const cust = await req('/api/contacts', 'POST', { name: 'Cliente Factura Delta S.A.S.' });
    assert.equal(cust.status, 200);
    const partnerId = cust.json.contact.id;

    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      salesperson: 'Carlos Mendoza',
      lines: [
        {
          description: 'Licencia Inicial',
          quantity: 1,
          price_unit: 1000000,
          discount: 0,
          tax_rate: 19
        }
      ]
    });
    assert.equal(saleRes.status, 200);
    const orderId = saleRes.json.order.id;

    await req(`/api/sales/${orderId}/action`, 'POST', { action: 'confirm' });
    const firstInv = await req(`/api/sales/${orderId}/action`, 'POST', { action: 'create_invoice' });
    assert.equal(firstInv.status, 200);
    assert.equal(firstInv.json.order.invoice_status, 'invoiced');
    assert.equal(firstInv.json.invoice.amount_total, 1190000);

    // Duplicate invoice attempt on already fully-invoiced order is rejected
    const dupInv = await req(`/api/sales/${orderId}/action`, 'POST', { action: 'create_invoice' });
    assert.equal(dupInv.status, 400);
    assert.match(dupInv.json.error, /facturad[oa]|pendiente/i);

    // Cancelling an order with a posted invoice is blocked
    const cancelBlocked = await req(`/api/sales/${orderId}/action`, 'POST', { action: 'cancel' });
    assert.equal(cancelBlocked.status, 400);
    assert.match(cancelBlocked.json.error, /facturas publicadas/i);

    // Attempting to modify customer or lines on a confirmed sale order is strictly rejected
    const blockedPartner = await req('/api/sales', 'POST', {
      id: orderId,
      partner_id: partnerId + 9999,
      lines: [
        {
          description: 'Licencia Inicial',
          quantity: 1,
          price_unit: 1000000,
          discount: 0,
          tax_rate: 19
        }
      ]
    });
    assert.equal(blockedPartner.status, 400);
    assert.match(blockedPartner.json.error, /no se puede modificar/i);

    const blockedLines = await req('/api/sales', 'POST', {
      id: orderId,
      partner_id: partnerId,
      lines: [
        {
          description: 'Licencia Inicial Modificada',
          quantity: 2,
          price_unit: 1000000,
          discount: 0,
          tax_rate: 19
        }
      ]
    });
    assert.equal(blockedLines.status, 400);
    assert.match(blockedLines.json.error, /no se puede modificar/i);
  });

  it('updates existing draft invoices in-place without duplicating, and rejects editing posted moves', async () => {
    const cust1 = await req('/api/contacts', 'POST', { name: 'Cliente Factura Borrador 1 S.A.S.' });
    assert.equal(cust1.status, 200);
    const partnerId1 = cust1.json.contact.id;

    const cust2 = await req('/api/contacts', 'POST', { name: 'Cliente Factura Borrador 2 S.A.S.' });
    assert.equal(cust2.status, 200);
    const partnerId2 = cust2.json.contact.id;

    // Create a draft invoice
    const created = await req('/api/accounting/moves', 'POST', {
      move_type: 'out_invoice',
      partner_id: partnerId1,
      ref: 'PO-DRAFT-1',
      lines: [
        { label: 'Servicio inicial', account_code: '413501', quantity: 1, price_unit: 500000, tax_rate: 19 }
      ]
    });
    assert.equal(created.status, 200);
    const moveId = created.json.move.id;
    assert.equal(created.json.move.state, 'draft');
    assert.equal(created.json.move.amount_total, 595000);

    // Update the draft invoice in-place and auto-post
    const updated = await req('/api/accounting/moves', 'POST', {
      id: moveId,
      move_type: 'out_invoice',
      partner_id: partnerId2,
      ref: 'PO-DRAFT-UPDATED',
      auto_post: true,
      lines: [
        { label: 'Servicio inicial', account_code: '413501', quantity: 2, price_unit: 500000, tax_rate: 19 },
        { label: 'Soporte adicional', account_code: '413501', quantity: 1, price_unit: 200000, tax_rate: 19 }
      ]
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.move.id, moveId);
    assert.equal(updated.json.move.partner_id, partnerId2);
    assert.equal(updated.json.move.ref, 'PO-DRAFT-UPDATED');
    assert.equal(updated.json.move.state, 'posted');
    assert.equal(updated.json.move.amount_total, 1428000);

    // Attempting to edit a posted move directly is rejected
    const editPosted = await req('/api/accounting/moves', 'POST', {
      id: moveId,
      partner_id: partnerId1,
      lines: [
        { label: 'Intento ilegal', account_code: '413501', quantity: 1, price_unit: 100000, tax_rate: 19 }
      ]
    });
    assert.equal(editPosted.status, 400);
    assert.match(editPosted.json.error, /borrador/i);
  });

  it('dynamically updates journal balances on payment/reimbursement and reverses payments when an invoice is reset to draft', async () => {
    const cust = await req('/api/contacts', 'POST', { name: 'Cliente Pago Banco S.A.S.' });
    assert.equal(cust.status, 200);
    const partnerId = cust.json.contact.id;

    const bootBefore = await req('/api/bootstrap');
    const bnkBefore = bootBefore.json.data.accounting.journals.find((j) => j.code === 'BNK1').balance;

    // Create & post a customer invoice for 1,000,000 (0% tax for simple math)
    const inv = await req('/api/accounting/moves', 'POST', {
      move_type: 'out_invoice',
      partner_id: partnerId,
      auto_post: true,
      lines: [
        { label: 'Consultoría exenta', account_code: '413501', quantity: 1, price_unit: 1000000, tax_rate: 0 }
      ]
    });
    const moveId = inv.json.move.id;

    // Register payment of 1,000,000 into BNK1 -> balance increases by 1,000,000
    const payRes = await req(`/api/accounting/moves/${moveId}/action`, 'POST', {
      action: 'register_payment',
      amount: 1000000,
      journal_code: 'BNK1'
    });
    assert.equal(payRes.status, 200);

    const bootAfterPay = await req('/api/bootstrap');
    const bnkAfterPay = bootAfterPay.json.data.accounting.journals.find((j) => j.code === 'BNK1').balance;
    assert.equal(bnkAfterPay, bnkBefore + 1000000);

    // Reset invoice to draft -> payment is reversed and removed, balance returns to bnkBefore
    const resetRes = await req(`/api/accounting/moves/${moveId}/action`, 'POST', {
      action: 'draft'
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.json.move.state, 'draft');
    assert.equal(resetRes.json.move.payment_state, 'not_paid');

    const bootAfterReset = await req('/api/bootstrap');
    const bnkAfterReset = bootAfterReset.json.data.accounting.journals.find((j) => j.code === 'BNK1').balance;
    assert.equal(bnkAfterReset, bnkBefore);
    assert.equal(
      bootAfterReset.json.data.accounting.payments.some((p) => p.move_id === moveId),
      false,
      'Linked payments should be removed when invoice is reset to draft'
    );
  });

  it('Module 6 (Inventario): existencias automáticas por gastos, prevención estricta de duplicados y cálculo de valoración', async () => {
    // 1. Verificación inicial de bootstrap
    const boot1 = await req('/api/bootstrap', 'GET');
    assert.equal(boot1.status, 200);
    assert.ok(Array.isArray(boot1.json.data.inventory_moves));

    // 2. Registrar gasto con artículos estructurados
    const expRes = await req('/api/expenses', 'POST', {
      name: 'Compra de Tubos de Aluminio 2x1',
      partner_name: 'Aluminios de Colombia SAS',
      supplier_vat: '900112233-4',
      quantity: 10,
      price_unit: 45000,
      total_amount: 450000,
      tax_rate: 0,
      items: [
        { description: 'Tubo de Aluminio 2x1 Pesado', quantity: 10, price_unit: 45000, subtotal: 450000 }
      ]
    });
    assert.equal(expRes.status, 200);
    const expId = expRes.json.expense.id;

    // 3. Verificar que el producto ingresó a inventario con cantidad 10
    const invRes1 = await req('/api/inventory', 'GET');
    assert.equal(invRes1.status, 200);
    const prod1 = invRes1.json.products.find((p) => p.name === 'Tubo de Aluminio 2x1 Pesado');
    assert.ok(prod1, 'El producto debe existir en catálogo de inventario');
    assert.equal(prod1.qty_available, 10, 'Stock debe ser 10 unidades');
    assert.equal(prod1.standard_price, 45000);
    assert.equal(prod1.stock_value, 450000);

    const moves1 = invRes1.json.moves.filter((m) => m.origin_id === expId);
    assert.equal(moves1.length, 1, 'Debe haber exactamente un movimiento de inventario');
    assert.equal(moves1[0].quantity, 10);

    // 4. PREVENCIÓN DE DUPLICADOS: Actualizar el mismo gasto aumentando cantidad a 15
    const expUpdateRes = await req('/api/expenses', 'POST', {
      id: expId,
      name: 'Compra de Tubos de Aluminio 2x1',
      partner_name: 'Aluminios de Colombia SAS',
      supplier_vat: '900112233-4',
      quantity: 15,
      price_unit: 45000,
      total_amount: 675000,
      items: [
        { description: 'Tubo de Aluminio 2x1 Pesado', quantity: 15, price_unit: 45000, subtotal: 675000 }
      ]
    });
    assert.equal(expUpdateRes.status, 200);

    const invRes2 = await req('/api/inventory', 'GET');
    const prod2 = invRes2.json.products.find((p) => p.name === 'Tubo de Aluminio 2x1 Pesado');
    assert.equal(prod2.qty_available, 15, 'Stock no debe duplicarse sino recalcularse a 15');
    const moves2 = invRes2.json.moves.filter((m) => m.origin_id === expId);
    assert.equal(moves2.length, 1, 'No debe generar movimientos duplicados');
    assert.equal(moves2[0].quantity, 15);

    // 5. PREVENCIÓN DE DUPLICADOS EN PRODUCTOS: Registrar un SEGUNDO gasto con el MISMO producto
    const exp2Res = await req('/api/expenses', 'POST', {
      name: 'Nueva compra Tubo de Aluminio 2x1 Pesado',
      partner_name: 'Aluminios de Colombia SAS',
      quantity: 5,
      price_unit: 45000,
      total_amount: 225000,
      items: [
        { description: 'Tubo de Aluminio 2x1 Pesado', quantity: 5, price_unit: 45000, subtotal: 225000 }
      ]
    });
    assert.equal(exp2Res.status, 200);

    const invRes3 = await req('/api/inventory', 'GET');
    const matchedProds = invRes3.json.products.filter((p) => p.name === 'Tubo de Aluminio 2x1 Pesado');
    assert.equal(matchedProds.length, 1, 'No debe crear productos duplicados');
    assert.equal(matchedProds[0].qty_available, 20, 'Stock acumulado debe ser 15 + 5 = 20');

    // 6. Eliminar gasto 2 y verificar que el stock disminuye adecuadamente
    await req(`/api/expenses/${exp2Res.json.expense.id}`, 'DELETE');
    const invRes4 = await req('/api/inventory', 'GET');
    const prodAfterDel = invRes4.json.products.find((p) => p.name === 'Tubo de Aluminio 2x1 Pesado');
    assert.equal(prodAfterDel.qty_available, 15, 'Stock debe retornar a 15 tras eliminar el gasto');

    // Limpieza
    await req(`/api/expenses/${expId}`, 'DELETE');
  });

  it('switches active user in Ajustes and verifies frontend/CSS regression contracts', async () => {
    await req('/api/settings', 'POST', {
      users: [
        { id: 1, name: 'Administrador CHapp', email: 'chappdevm@gmail.com', role: 'Administrador General', active: true },
        { id: 2, name: 'Laura Gómez', email: 'laura.gomez@chapperp.co', role: 'Ejecutiva Comercial', active: true }
      ]
    });
    const userRes = await req('/api/settings', 'POST', { active_user_id: 2 });
    assert.equal(userRes.status, 200);
    assert.equal(userRes.json.settings.active_user.id, 2);
    assert.equal(userRes.json.settings.active_user.name, 'Laura Gómez');

    // Verify CSS responsive table supports columns 8 and 9
    const cssText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(cssText.includes('td:nth-child(8)::before { content: var(--label-8'), 'CSS should support --label-8');
    assert.ok(cssText.includes('td:nth-child(9)::before { content: var(--label-9'), 'CSS should support --label-9');

    // Verify app.js contains header draft sync, dynamic bank balance, Alt+H, and 9-column labels
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(!jsText.includes('formatMoney(48500000)'), 'Should not contain hardcoded 48500000 bank balance');
    assert.ok(jsText.includes('const syncSaleDraft = () =>'), 'Should include syncSaleDraft');
    assert.ok(jsText.includes("--label-9: 'Estado'"), 'Should include --label-9: Estado');
    assert.ok(jsText.includes("e.altKey && e.key.toLowerCase() === 'h'"), 'Should include Alt+H shortcut');
  });

  it('validates comprehensive responsiveness, tap target sizes (>= 44px), and multi-screen layouts (<600px, 600-1024px, >1200px)', () => {
    const cssText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8').replace(/\r\n/g, '\n');
    const htmlText = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8').replace(/\r\n/g, '\n');

    // 1. Viewport meta & Dynamic viewport units (100dvh)
    assert.ok(htmlText.includes('<meta name="viewport" content="width=device-width, initial-scale=1.0"'), 'HTML must have responsive viewport meta');
    assert.ok(cssText.includes('100dvh'), 'CSS must use dynamic viewport units (100dvh) for mobile browser bars');
    assert.ok(cssText.includes('overflow-x: hidden'), 'CSS must prevent horizontal root scroll');

    // 2. Mobile Tap Targets (>= 44px)
    assert.ok(cssText.includes('min-height: 44px'), 'CSS must enforce >= 44px touch targets on mobile');
    assert.ok(cssText.includes('touch-action: manipulation'), 'CSS must optimize touch manipulation');

    // 3. Mobile Navbar (<768px / <600px): apps toggle, brand, submenus as scrollable pill strip, compact systray
    assert.ok(cssText.includes('.o_navbar_left {\n    display: contents;'), 'Navbar left should use display: contents on mobile to wrap submenus');
    assert.ok(cssText.includes('.o_menu_sections {\n    order: 4;'), 'Submenus must order into second responsive row on mobile');
    assert.ok(cssText.includes('#btnCommandPalette span:not(.o_systray_badge) {\n    display: none;'), 'Systray text must hide on mobile to fit icons');
    assert.ok(cssText.includes('#systrayCompany {\n    display: none;'), 'Company name must hide on mobile navbar');

    // 4. Control Panel responsive collapse on mobile (<600px)
    assert.ok(cssText.includes('.o_cp_center {\n    width: 100%;\n    max-width: 100%;'), 'Search container must take 100% width on mobile');
    assert.ok(cssText.includes('.o_cp_filter_pills {\n    display: flex;\n    overflow-x: auto;'), 'Filter pills must scroll horizontally on small screens');

    // 5. Responsive Data Tables: Container query + card layout
    assert.ok(cssText.includes('@container (width < 600px)'), 'CSS must include @container (width < 600px) for tables');
    assert.ok(cssText.includes('.table-wrapper {\n    max-block-size: none;\n    overflow-y: visible;'), 'Table wrapper must use single page scroll without inner vertical scroll on mobile');

    // 6. Responsive Forms, Totals box, and Smart Buttons on mobile (<600px)
    assert.ok(cssText.includes('.o_form_statusbar {\n    padding: 0.6rem 0.75rem;\n    flex-direction: column;\n    align-items: stretch;'), 'Form statusbar must stack on mobile');
    assert.ok(cssText.includes('.o_button_box {\n    display: grid;\n    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));'), 'Smart buttons must auto-fit on mobile');
    assert.ok(cssText.includes('.o_totals_box {\n    max-width: 100%;\n    margin-left: 0;'), 'Totals box must span 100% on mobile');

    // 7. Modals / Dialogs: light-dismiss + responsive dialog group
    assert.ok(htmlText.includes('class="o_group o_dialog_group"'), 'Payment dialog should use o_dialog_group');
    assert.ok(cssText.includes('.o_dialog_group {\n  grid-template-columns: 1fr 1fr;\n}'), 'Dialog group should be 2-column on desktop');
    assert.ok(cssText.includes('.o_dialog_group {\n    grid-template-columns: 1fr;\n  }'), 'Dialog group should be 1-column on mobile');
    assert.ok(cssText.includes('width: min(560px, calc(100vw - 1.5rem))'), 'Dialog must fit cleanly inside mobile viewports');

    // 8. Settings layout: horizontal swipeable tabs on screens < 840px
    assert.ok(cssText.includes('.o_settings_sidebar {\n    flex-direction: row;\n    overflow-x: auto;'), 'Settings sidebar must become horizontal scrollable bar on mobile');

    // 9. Quick add grids in Products & Accounts
    assert.ok(jsText.includes('class="o_group o_prod_add_grid"'), 'Product quick add should use o_prod_add_grid');
    assert.ok(jsText.includes('class="o_group o_acc_add_grid"'), 'Accounts quick add should use o_acc_add_grid');
    assert.ok(cssText.includes('.o_prod_add_grid'), 'CSS must define .o_prod_add_grid');
    assert.ok(cssText.includes('.o_acc_add_grid'), 'CSS must define .o_acc_add_grid');

    // 10. WCAG touch targets >= 44px on all mobile interactive elements
    assert.ok(cssText.includes('.o_filter_pill {\n    min-height: 44px;'), 'Filter pills must have min-height 44px on mobile');
    assert.ok(cssText.includes('.o_switch_btn {\n    min-height: 44px;'), 'Switch buttons must have min-height 44px on mobile');
    assert.ok(cssText.includes('.o_arrow_button {\n    min-height: 44px;'), 'Statusbar arrow buttons must have min-height 44px on mobile');
    assert.ok(cssText.includes('.btn-sm {\n    min-height: 44px;'), 'Small buttons must have min-height 44px on mobile');
    assert.ok(cssText.includes('.o_nav_entry {\n    min-height: 44px;'), 'Navbar entries must have min-height 44px on mobile');

    // 11. iOS Safari auto-zoom prevention (font-size: 16px on mobile inputs)
    assert.ok(cssText.includes('.o_searchview input {\n    font-size: 16px;'), 'Search input must have font-size 16px on mobile');
    assert.ok(cssText.includes('font-size: 16px;\n  }\n\n  .o_notebook_tab'), 'Form inputs must have font-size 16px on mobile');

    // 12. Top navbar compaction on mobile (theme label hidden) & Command palette
    assert.ok(cssText.includes('#btnThemeToggle .o_theme_label {\n    display: none;'), 'Theme label must be hidden on mobile');
    assert.ok(cssText.includes('.o_cmd_entry'), 'Command palette must have dedicated responsive class');
    assert.ok(jsText.includes('class="o_cmd_entry"'), 'JS command palette must use o_cmd_entry');
    assert.ok(cssText.includes('.o_badge {\n  display: inline-flex;\n  align-items: center;\n  gap: 0.25rem;\n  padding: 0.15rem 0.55rem;\n  font-size: 0.74rem;\n  font-weight: 600;\n  border-radius: 999px;\n  white-space: nowrap;\n  flex-shrink: 0;\n}'), 'Badges must have flex-shrink: 0');
  });

  it('Module 3 (Ventas -> Productos): ensures list view by default, form view on create/edit, product update in-place, and zero emojis in buttons across entire application', async () => {
    // 1. Create product via API
    const createRes = await req('/api/products', 'POST', {
      name: 'Consultoría Cloud ERP Dedicada',
      default_code: 'CLOUD-001',
      list_price: 2500000,
      standard_price: 1000000,
      category: 'Servicios Cloud',
      tax_rate: 19,
      type: 'service'
    });
    assert.equal(createRes.status, 200);
    assert.ok(createRes.json.ok);
    assert.ok(createRes.json.product.id > 0);
    assert.equal(createRes.json.product.name, 'Consultoría Cloud ERP Dedicada');
    assert.equal(createRes.json.product.list_price, 2500000);
    assert.equal(createRes.json.product.uom, 'Metro Cuadrado', 'Product UoM must default to Metro Cuadrado');

    const prodId = createRes.json.product.id;
    const initialCount = createRes.json.state.products.length;

    // 2. Update existing product via API with its id (including decimal pricing)
    const updateRes = await req('/api/products', 'POST', {
      id: prodId,
      name: 'Consultoría Cloud ERP Dedicada (Actualizada)',
      default_code: 'CLOUD-001-REV',
      list_price: 2800000.5,
      standard_price: 1100000.25,
      category: 'Infraestructura Cloud',
      tax_rate: 19,
      type: 'service',
      uom: 'Metro Liso'
    });
    assert.equal(updateRes.status, 200);
    assert.ok(updateRes.json.ok);
    assert.equal(updateRes.json.product.id, prodId);
    assert.equal(updateRes.json.product.name, 'Consultoría Cloud ERP Dedicada (Actualizada)');
    assert.equal(updateRes.json.product.list_price, 2800000.5);
    assert.equal(updateRes.json.product.standard_price, 1100000.25);
    assert.equal(updateRes.json.product.uom, 'Metro Liso', 'Product UoM must update to Metro Liso');
    assert.equal(updateRes.json.state.products.length, initialCount, 'Updating product in-place must not duplicate record');

    // 3. Verify frontend code contracts for Products list view vs detailed form card view
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
    const htmlText = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');

    assert.ok(jsText.includes('function renderProductsSubmodule(container)'), 'Must define renderProductsSubmodule');
    assert.ok(jsText.includes('function renderProductForm(container)'), 'Must define renderProductForm');
    assert.ok(jsText.includes("state.submenu === 'products'"), 'Must handle products submenu');
    assert.ok(jsText.includes("renderProductForm(container)"), 'Must route to renderProductForm on form view');
    assert.ok(jsText.includes("renderProductsSubmodule(container)"), 'Must route to renderProductsSubmodule on list view');
    assert.ok(jsText.includes("data-product-id"), 'Products table/cards must have data-product-id to open detailed card on click');
    assert.ok(jsText.includes("btnNewProductList"), 'Must provide New Product button in products catalog');
    assert.ok(jsText.includes("const isProductSubmenu = state.currentApp === 'sales' && state.submenu === 'products'"), 'Must handle product control panel');
    assert.ok(jsText.includes("const newRecordLabel = isProductSubmenu ? 'Nuevo Producto' : 'Nuevo'"), 'Control panel must use Nuevo Producto label');
    assert.ok(!jsText.includes('id="btnNewProductList">Nuevo Producto</button>'), 'Must remove duplicate creation button from product view body');
    assert.ok(!jsText.includes('<span class="o_stat_label">Almacenables / Consumibles</span>'), 'Must remove Almacenables card from banner');
    assert.ok(!jsText.includes('<span class="o_stat_label">Servicios</span>'), 'Must remove Servicios card from product banner');
    assert.ok(jsText.includes('<option value="Metro Cuadrado"'), 'Must support Metro Cuadrado in UoM');
    assert.ok(jsText.includes('<option value="Metro Liso"'), 'Must support Metro Liso in UoM');
    assert.ok(!jsText.includes('id="prodType"'), 'Must remove prodType input from form');
    assert.ok(!jsText.includes('id="prodCost"'), 'Must remove prodCost input from form');
    assert.ok(!jsText.includes('id="prodCanBeSold"'), 'Must remove prodCanBeSold checkbox from form');
    assert.ok(!jsText.includes('id="prodCanBeExpensed"'), 'Must remove prodCanBeExpensed checkbox from form');

    // Contact form regression checks: Colombian doc types, Colombian cities (default Pereira), Cliente/Proveedor radio, removed Website & numeric rank inputs
    assert.ok(jsText.includes('id="fContactDocType"'), 'Contact form must have Colombian document type select');
    assert.ok(jsText.includes("city: 'Pereira'"), 'New contact form must default city to Pereira');
    assert.ok(jsText.includes('<select id="fContactCity"'), 'Contact city field must be a dropdown select');
    assert.ok(jsText.includes('name="contact_role"'), 'Contact form must have Cliente / Proveedor role check');
    assert.ok(!jsText.includes('id="fContactWebsite"'), 'Contact form must not include Sitio Web field');
    assert.ok(!jsText.includes('id="fCustomerRank"'), 'Contact form must not include numeric Clasificación Cliente field');
    assert.ok(!jsText.includes('id="fSupplierRank"'), 'Contact form must not include numeric Clasificación Proveedor field');
    assert.ok(htmlText.includes('<title>CH Aluminios ERP</title>'), 'Browser tab title must be CH Aluminios ERP without Odoo 20');
    assert.ok(!htmlText.includes('ERP — Odoo 20'), 'HTML title must not contain Odoo 20');
    assert.ok(jsText.includes("state.activeRecordId = null;\n          state.viewType = 'list';"), 'Creating new contact must redirect back to main list view');

    // 4. Verify table column alignment and exact 6-column matching
    const cssContent = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(cssContent.includes('.o_list_table thead th {\n  padding: 0.65rem 0.85rem;') && cssContent.includes('text-align: start;'), 'Table header th must have text-align: start');
    assert.ok(cssContent.includes('.o_list_table thead th:first-child {\n  position: sticky;\n  inset-inline-start: 0;\n  z-index: 3;\n}'), 'First column header must have sticky inset-inline-start: 0');
    assert.ok(cssContent.includes('.o_list_table tbody th {\n  position: sticky;\n  inset-inline-start: 0;\n  z-index: 1;\n  background-color: var(--o-view-bg);\n  padding: 0.65rem 0.85rem;\n  font-weight: 600;\n  color: var(--o-text-main);\n  border-bottom: 1px solid var(--o-border-color);\n  white-space: nowrap;\n  text-align: start;\n}'), 'Table body th must have text-align: start');
    assert.ok(cssContent.includes('.o_list_table tbody td {\n  padding: 0.65rem 0.85rem;\n  border-bottom: 1px solid var(--o-border-color);\n  color: var(--o-gray-800);\n  vertical-align: middle;\n  text-align: start;\n}'), 'Table body td must have text-align: start');
    assert.ok(jsText.includes('<th>Producto</th>'), 'Products table must have Producto header');
    assert.ok(jsText.includes('<th>Referencia SKU</th>'), 'Products table must have Referencia SKU header');
    assert.ok(jsText.includes('<th>Categoría</th>'), 'Products table must have Categoría header');
    assert.ok(jsText.includes('<th>Unidad de Medida</th>'), 'Products table must have Unidad de Medida header');
    assert.ok(jsText.includes('<th class="text-end">Precio de Venta</th>'), 'Products table must have Precio de Venta header');
    assert.ok(jsText.includes('<th>Impuesto</th>'), 'Products table must have Impuesto header');

    // 5. Verify select menus across entire app have empty/placeholder options when unselected
    assert.ok(htmlText.includes('<option value="" disabled selected>— Seleccione un diario de pago —</option>'), 'Payment journal must have empty placeholder option');
    assert.ok(jsText.includes('<option value="" ${!existing.payment_term ? \'selected disabled\' : \'\'}>— Seleccione un plazo de pago —</option>'), 'Contact payment term select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!existing.product_id ? \'selected disabled\' : \'\'}>— Seleccione Categoría de Gasto —</option>'), 'Expense product select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!existing.partner_id ? \'selected disabled\' : \'\'}>— Seleccionar Proveedor —</option>'), 'Expense partner select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${existing.tax_rate === \'\' || existing.tax_rate === undefined || existing.tax_rate === null ? \'selected disabled\' : \'\'}>— Seleccione IVA —</option>'), 'Expense tax select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!existing.payment_mode ? \'selected disabled\' : \'\'}>— Seleccione Forma de Pago —</option>'), 'Expense payment mode select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!draft.partner_id ? \'selected disabled\' : \'\'}>— Seleccione un cliente —</option>'), 'Sale partner select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!draft.payment_term ? \'selected disabled\' : \'\'}>— Seleccione plazo de pago —</option>'), 'Sale payment term select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!l.product_id ? \'selected disabled\' : \'\'}>— Seleccione producto —</option>'), 'Sale line product select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${l.tax_rate === undefined || l.tax_rate === null || l.tax_rate === \'\' ? \'selected disabled\' : \'\'}>— IVA —</option>'), 'Sale line tax select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!existing.uom ? \'selected disabled\' : \'\'}>— Seleccione Unidad de Medida —</option>'), 'Product UoM select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${existing.tax_rate === \'\' || existing.tax_rate === undefined || existing.tax_rate === null ? \'selected disabled\' : \'\'}>— Seleccione IVA —</option>'), 'Product tax select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" disabled selected>— Seleccione Naturaleza / Tipo —</option>'), 'PUC account type select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!draft.partner_id ? \'selected disabled\' : \'\'}>— Seleccione Tercero / Contacto —</option>'), 'Accounting move partner select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!s.currency ? \'selected disabled\' : \'\'}>— Seleccione Moneda —</option>'), 'Settings currency select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!s.theme ? \'selected disabled\' : \'\'}>— Seleccione Tema —</option>'), 'Settings theme select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${s.default_sale_tax === \'\' || s.default_sale_tax === undefined || s.default_sale_tax === null ? \'selected disabled\' : \'\'}>— Seleccione IVA por Defecto —</option>'), 'Settings default sale tax select must have empty placeholder');
    assert.ok(jsText.includes('<option value="" ${!s.active_user || !s.active_user.id ? \'selected disabled\' : \'\'}>— Seleccione Usuario Activo —</option>'), 'Settings active user select must have empty placeholder');
    assert.ok(jsText.includes('Debe seleccionar la tarifa de IVA.'), 'Expense form must require selecting tax rate');
    assert.ok(jsText.includes('Debe seleccionar un producto en cada línea del pedido.'), 'Sale order form must validate products on order lines');

    // 6. Verify ZERO emojis and symbols inside <button> tags across index.html and app.js
    const emojiRegex = /[\p{Extended_Pictographic}\u2600-\u27BF\u2300-\u23FF\u2B50\u203C\u2049\u2139\u2194-\u21AA\u2702-\u27B0✕✓💾✉➕🔍]/u;
    const btnRegex = /<button[\s\S]*?<\/button>/gi;

    [htmlText, jsText].forEach((fileContent, idx) => {
      let match;
      while ((match = btnRegex.exec(fileContent)) !== null) {
        const btnHtml = match[0];
        assert.ok(
          !emojiRegex.test(btnHtml),
          `Button in ${idx === 0 ? 'index.html' : 'app.js'} must not contain emojis: ${btnHtml.replace(/\s+/g, ' ')}`
        );
        assert.ok(
          !btnHtml.includes('&times;'),
          `Button in ${idx === 0 ? 'index.html' : 'app.js'} must not contain &times; entity: ${btnHtml.replace(/\s+/g, ' ')}`
        );
      }
    });
  });

  it('supports installment/partial invoicing with consecutive invoices, residual tracking, partner autocomplete, and PDF preview branding', async () => {
    // 1. Create a partner with complete fiscal details
    const partnerRes = await req('/api/contacts', 'POST', {
      name: 'Constructora del Eje SAS',
      vat: '901.445.889-2',
      doc_type: 'NIT',
      street: 'Avenida Circunvalar # 14-20',
      city: 'Pereira',
      state_name: 'Risaralda',
      country_name: 'Colombia',
      phone: '6063345566',
      mobile: '3104567890',
      email: 'facturacion@constructoradeleje.com',
      payment_term: '30 Días',
      is_company: true
    });
    assert.equal(partnerRes.status, 200);
    const partnerId = partnerRes.json.contact.id;

    // 2. Create and confirm a sale order for $2,000,000 COP
    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      lines: [
        {
          product_id: 1,
          name: 'Ventanería de Aluminio Perfil 744 - Metro Lineal',
          quantity: 20,
          price_unit: 100000,
          discount: 0,
          tax_rate: 0
        }
      ]
    });
    assert.equal(saleRes.status, 200);
    const orderId = saleRes.json.order.id;
    assert.equal(saleRes.json.order.amount_total, 2000000);

    const confirmRes = await req(`/api/sales/${orderId}/action`, 'POST', { action: 'action_confirm' });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.json.order.state, 'sale');
    assert.equal(confirmRes.json.order.invoice_status, 'to invoice');

    // 3. Generate first installment invoice (Abono 1: $800,000)
    const inv1Res = await req(`/api/sales/${orderId}/action`, 'POST', {
      action: 'create_invoice',
      amount: 800000
    });
    assert.equal(inv1Res.status, 200);
    const inv1 = inv1Res.json.invoice;
    assert.ok(inv1, 'First installment invoice must be returned');
    assert.equal(inv1.amount_total, 800000);
    assert.equal(inv1.is_installment, true);
    assert.equal(inv1.installment_number, 1);
    assert.equal(inv1.order_residual, 1200000);
    assert.equal(inv1Res.json.order.invoice_status, 'to invoice', 'Order residual remains, so invoice_status must stay to invoice');
    assert.equal(inv1Res.json.order.invoice_ids.length, 1);

    // 4. Generate second installment invoice (Abono 2: $1,200,000)
    const inv2Res = await req(`/api/sales/${orderId}/action`, 'POST', {
      action: 'create_invoice',
      amount: 1200000
    });
    assert.equal(inv2Res.status, 200);
    const inv2 = inv2Res.json.invoice;
    assert.ok(inv2, 'Second installment invoice must be returned');
    assert.notEqual(inv1.name, inv2.name, 'Consecutive invoices must have unique names');
    assert.equal(inv2.amount_total, 1200000);
    assert.equal(inv2.is_installment, true);
    assert.equal(inv2.installment_number, 2);
    assert.equal(inv2.order_residual, 0);
    assert.equal(inv2Res.json.order.invoice_status, 'invoiced', 'Order is 100% billed, status must become invoiced');
    assert.equal(inv2Res.json.order.invoice_ids.length, 2);

    // 5. Attempting to invoice further must be rejected
    const inv3Res = await req(`/api/sales/${orderId}/action`, 'POST', {
      action: 'create_invoice',
      amount: 100000
    });
    assert.equal(inv3Res.status, 400);
    assert.match(inv3Res.json.error, /ya fue facturado en su totalidad/);

    // 6. Verify client autocomplete and PDF generation assets
    const appJsContent = fs.readFileSync(path.join(__dirname, '../assets/js/app.js'), 'utf8');
    const cssContent = fs.readFileSync(path.join(__dirname, '../assets/css/odoo20.css'), 'utf8');

    assert.ok(appJsContent.includes('renderSalePartnerDetailsHtml'), 'app.js must provide partner autocomplete details helper');
    assert.ok(appJsContent.includes('Cédula / NIT'), 'app.js partner details must include Cédula / NIT');
    assert.ok(appJsContent.includes('Celular / Teléfono'), 'app.js partner details must include Celular / Teléfono');
    assert.ok(appJsContent.includes('renderInvoicePdfSheetHtml'), 'app.js must provide invoice PDF rendering helper');
    assert.ok(appJsContent.includes('CH Aluminios'), 'app.js PDF helper must include CH Aluminios branding');
    assert.ok(appJsContent.includes('downloadInvoicePdf'), 'app.js must provide download / print invoice PDF function');
    assert.ok(appJsContent.includes('Metro Lineal'), 'app.js must offer Metro Lineal UoM');

    // Smart button styling (.oe_stat_button)
    assert.ok(cssContent.includes('.oe_stat_button'), 'CSS must define .oe_stat_button');
    assert.ok(cssContent.includes('min-height: 52px;'), 'Smart button min-height must be enlarged to 52px');

    // Verify dark mode sales icons exist
    const salesPng = fs.readFileSync(path.join(__dirname, '../assets/icons/sales.png'));
    const salesSvg = fs.readFileSync(path.join(__dirname, '../assets/icons/sales.svg'), 'utf8');
    assert.ok(salesPng.length > 5000, 'sales.png must be high resolution');
    assert.ok(salesSvg.includes('salesDropShadow') && salesSvg.includes('linearGradient') && salesSvg.includes('#E879F9'), 'sales.svg must feature luminous gradient and drop shadow for dark contrast');
  });

  it('enforces referential integrity on product deletion and handles multi-part installment abonos with precision', async () => {
    // 1. Create a standalone product and try to delete
    const prodRes = await req('/api/products', 'POST', {
      name: 'Perfil Aluminio Anonimizado 1x1',
      list_price: 35000,
      standard_price: 18000,
      uom: 'Metro Lineal'
    });
    assert.equal(prodRes.status, 200);
    const prodId = prodRes.json.product.id;

    // 2. Link this product to a sale order
    const partnerRes = await req('/api/contacts', 'POST', { name: 'Cliente Trazabilidad Cuotas SAS' });
    const partnerId = partnerRes.json.contact.id;

    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      lines: [
        { product_id: prodId, description: 'Perfil 1x1', quantity: 10, price_unit: 100000, discount: 0, tax_rate: 19 }
      ]
    });
    const orderId = saleRes.json.order.id;
    const orderTotal = saleRes.json.order.amount_total; // 1,190,000

    // 3. Attempting to delete product linked to order must be rejected
    const delFailRes = await req(`/api/products/${prodId}`, 'DELETE');
    assert.equal(delFailRes.status, 400);
    assert.match(delFailRes.json.error, /asociados/);

    // 4. Confirm order
    await req(`/api/sales/${orderId}/action`, 'POST', { action: 'confirm' });

    // 5. Test 3 fractional installment payments
    // Part 1: $400,000 abono
    const abono1 = await req(`/api/sales/${orderId}/action`, 'POST', {
      action: 'create_invoice',
      amount: 400000
    });
    assert.equal(abono1.status, 200);
    assert.equal(abono1.json.invoice.amount_total, 400000);
    assert.equal(abono1.json.invoice.order_residual, 790000);
    assert.equal(abono1.json.order.invoice_status, 'to invoice');

    // Part 2: $390,000 abono
    const abono2 = await req(`/api/sales/${orderId}/action`, 'POST', {
      action: 'create_invoice',
      amount: 390000
    });
    assert.equal(abono2.status, 200);
    assert.equal(abono2.json.invoice.amount_total, 390000);
    assert.equal(abono2.json.invoice.order_residual, 400000);
    assert.equal(abono2.json.order.invoice_status, 'to invoice');

    // Part 3: final $400,000 abono to complete order
    const abono3 = await req(`/api/sales/${orderId}/action`, 'POST', {
      action: 'create_invoice',
      amount: 400000
    });
    assert.equal(abono3.status, 200);
    assert.equal(abono3.json.invoice.amount_total, 400000);
    assert.equal(abono3.json.invoice.order_residual, 0);
    assert.equal(abono3.json.order.invoice_status, 'invoiced');
    assert.equal(abono3.json.order.invoice_ids.length, 3);

    // 6. Create unlinked product and delete successfully
    const tempProdRes = await req('/api/products', 'POST', {
      name: 'Perfil Temporal Para Eliminar',
      list_price: 20000,
      uom: 'Metro Lineal'
    });
    const tempId = tempProdRes.json.product.id;
    const delOkRes = await req(`/api/products/${tempId}`, 'DELETE');
    assert.equal(delOkRes.status, 200);
    assert.ok(delOkRes.json.ok);
    assert.equal(delOkRes.json.removed.id, tempId);
  });

  it('Module 3 & 4 (UI Layout & Dinámica Contable): Kanban por etapas, filas vinculadas clickeables, split layout PDF y facturación dinámica en abonos', async () => {
    const htmlText = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const cssText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8');
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');

    // 1. Kanban con columnas por etapas (Cotización, Enviada, Pedido de Venta)
    assert.ok(cssText.includes('.o_kanban_board'), 'CSS must define .o_kanban_board for stage columns');
    assert.ok(cssText.includes('.o_kanban_column'), 'CSS must define .o_kanban_column');
    assert.ok(cssText.includes('.o_kanban_col_header'), 'CSS must define .o_kanban_col_header');
    assert.ok(jsText.includes("title: 'Cotización'"), 'Sales kanban must have Cotización stage');
    assert.ok(jsText.includes("title: 'Cotización Enviada'"), 'Sales kanban must have Cotización Enviada stage');
    assert.ok(jsText.includes("title: 'Pedido de Venta'"), 'Sales kanban must have Pedido de Venta stage');

    // 1b. Gastos y Contactos con tableros Kanban por etapas/columnas
    assert.ok(jsText.includes("title: 'Presentado'"), 'Expenses kanban must have Presentado stage');
    assert.ok(jsText.includes("title: 'Aprobado'"), 'Expenses kanban must have Aprobado stage');
    assert.ok(jsText.includes("title: 'Clientes'"), 'Contacts kanban must have Clientes column');
    assert.ok(jsText.includes("title: 'Proveedores'"), 'Contacts kanban must have Proveedores column');

    // 1c. Facturas: switcher deshabilitado, siempre lista por defecto
    assert.ok(jsText.includes("state.currentApp === 'accounting'"), 'Must check accounting app for list-only view');
    assert.ok(jsText.includes("switcher.innerHTML = '';"), 'Invoices must hide view switcher and force list view');

    // 2. Facturas vinculadas directamente clickeables en la fila
    assert.ok(cssText.includes('.o_invoice_link_row'), 'CSS must style .o_invoice_link_row for row click navigation');
    assert.ok(jsText.includes('class="o_invoice_link_row" data-invoice-id="'), 'Linked invoice rows must have data-invoice-id on <tr>');
    assert.ok(jsText.includes("container.querySelectorAll('.o_linked_invoices_panel tbody tr[data-invoice-id]')"), 'JS must attach click listener directly to linked invoice rows');

    // 3. Layout de Factura: Tarjeta de Historial y Auditoría debajo de la tarjeta de factura, y PDF ocupando el espacio derecho (60% formulario / 40% previsualización)
    assert.ok(cssText.includes('.o_invoice_left_col'), 'CSS must define .o_invoice_left_col with flex column layout');
    assert.ok(jsText.includes('<div class="o_invoice_left_col">'), 'Invoice view must stack sheet and chatter vertically in o_invoice_left_col');
    assert.ok(cssText.includes('minmax(0, 60fr) minmax(0, 40fr)'), 'CSS must allocate 60% space for form and 40% for right-hand invoice PDF panel');

    // 4. Modal de pago con opción de generar automáticamente la factura por saldo restante
    assert.ok(htmlText.includes('id="chkGenerateResidualInvoice"'), 'Payment dialog must have chkGenerateResidualInvoice checkbox');
    assert.ok(htmlText.includes('id="payResidualOptionRow"'), 'Payment dialog must have payResidualOptionRow');

    // 5. Flujo Contable Dinámico: Pago parcial genera trazabilidad y siguiente factura por saldo restante
    const newMoveRes = await req('/api/accounting/moves', 'POST', {
      move_type: 'out_invoice',
      partner_id: 1,
      lines: [
        { name: 'Carpintería en Aluminio Arquitectónico', quantity: 1, price_unit: 1000000, tax_rate: 19 }
      ]
    });
    assert.equal(newMoveRes.status, 200);
    const originalMove = newMoveRes.json.move;

    // Confirmar y publicar factura ($1.190.000 total)
    const postRes = await req(`/api/accounting/moves/${originalMove.id}/action`, 'POST', { action: 'post' });
    assert.equal(postRes.status, 200);
    assert.equal(postRes.json.move.state, 'posted');
    assert.equal(postRes.json.move.amount_residual, 1190000);

    // Registrar abono parcial de $400.000 con generate_residual_invoice: true
    const payPartRes = await req(`/api/accounting/moves/${originalMove.id}/action`, 'POST', {
      action: 'register_payment',
      amount: 400000,
      journal_code: 'BNK1',
      date: '2026-10-27',
      generate_residual_invoice: true
    });
    assert.equal(payPartRes.status, 200);
    const updatedInv = payPartRes.json.move;
    assert.equal(updatedInv.payment_state, 'partial');
    assert.equal(updatedInv.amount_residual, 790000);
    assert.ok(Array.isArray(updatedInv.payments_history));
    assert.equal(updatedInv.payments_history.length, 1);
    assert.equal(updatedInv.payments_history[0].amount, 400000);
    assert.equal(updatedInv.payments_history[0].residual_after, 790000);

    // Siguiente factura por el saldo restante ($790.000) generada automáticamente
    const nextInvoice = payPartRes.json.next_invoice || updatedInv.next_invoice;
    assert.ok(nextInvoice, 'Should return generated next_invoice for residual');
    assert.equal(nextInvoice.amount_total, 790000);
    assert.equal(nextInvoice.amount_residual, 790000);
    assert.equal(nextInvoice.state, 'posted');
    assert.equal(nextInvoice.payment_state, 'not_paid');
    assert.equal(nextInvoice.prior_invoice_id, updatedInv.id);
    assert.equal(nextInvoice.prior_payment_amount, 400000);

    // El siguiente pago se realiza sobre la segunda factura por su saldo restante
    const payNextRes = await req(`/api/accounting/moves/${nextInvoice.id}/action`, 'POST', {
      action: 'register_payment',
      amount: 790000,
      journal_code: 'BNK1',
      date: '2026-10-28'
    });
    assert.equal(payNextRes.status, 200);
    assert.equal(payNextRes.json.move.payment_state, 'paid');
    assert.equal(payNextRes.json.move.amount_residual, 0);
  });

  it('Representación Gráfica Profesional de Facturas (Paleta CHapp ERP & Estándar Comercial): Logo, Colores de la App (#074073 / #14B5D9), Marcas de Agua, Sello de Estado, Total en Letras, Datos Bancarios, Firmas y Estilos @media print (Sin CUFE ni QR)', async () => {
    const cssText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8');
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');

    // 1. Verificación de reglas CSS para representación gráfica con la paleta de la app (#074073 y #14B5D9)
    assert.ok(cssText.includes('.o_pdf_sheet'), 'CSS debe definir contenedor .o_pdf_sheet');
    assert.ok(cssText.includes('.o_pdf_watermark'), 'CSS debe definir marcas de agua .o_pdf_watermark');
    assert.ok(cssText.includes('.o_pdf_watermark.is-paid'), 'CSS debe soportar marca de agua is-paid');
    assert.ok(cssText.includes('.o_pdf_watermark.is-draft'), 'CSS debe soportar marca de agua is-draft');
    assert.ok(cssText.includes('.o_pdf_watermark.is-cancel'), 'CSS debe soportar marca de agua is-cancel');
    assert.ok(cssText.includes('.o_pdf_watermark.is-partial'), 'CSS debe soportar marca de agua is-partial');
    assert.ok(cssText.includes('.o_pdf_watermark.is-overdue'), 'CSS debe soportar marca de agua is-overdue');
    assert.ok(cssText.includes('.o_pdf_stamp'), 'CSS debe definir sellos de estado .o_pdf_stamp');
    assert.ok(cssText.includes('.o_pdf_company_logo'), 'CSS debe definir estilos para el logo empresarial');
    assert.ok(cssText.includes('.o_pdf_logo_col'), 'CSS debe definir columna dedicada para el logo empresarial');
    assert.ok(cssText.includes('.o_pdf_resolution_bar'), 'CSS debe definir la barra de resolución');
    assert.ok(cssText.includes('.o_pdf_amount_words'), 'CSS debe definir contenedor de total en letras');
    assert.ok(cssText.includes('.o_pdf_bank_info'), 'CSS debe definir instrucciones bancarias');
    assert.ok(!cssText.includes('.o_pdf_qr_box'), 'CSS no debe incluir estilos de código QR');
    assert.ok(cssText.includes('.o_pdf_signatures_section'), 'CSS debe definir sección de firmas formales');
    assert.ok(cssText.includes('size: A4 portrait;'), 'CSS print debe configurar hoja A4 portrait');
    assert.ok(cssText.includes('print-color-adjust: exact'), 'CSS print debe forzar reproducción exacta de colores y marcas de agua');
    assert.ok(cssText.includes('table-header-group'), 'CSS print debe repetir thead en páginas sucesivas');
    assert.ok(cssText.includes('#074073'), 'CSS debe utilizar el color primario de la app (#074073)');
    assert.ok(cssText.includes('#14B5D9'), 'CSS debe utilizar el color acento de la app (#14B5D9)');

    // 2. Verificación de helpers técnicos en app.js y ausencia estricta de CUFE y QR
    assert.ok(jsText.includes('function round2'), 'app.js debe implementar helper de redondeo financiero round2');
    assert.ok(jsText.includes('function numberToWordsSpanish'), 'app.js debe implementar conversión de cifras a letras en español');
    assert.ok(!jsText.includes('function generateInvoiceCufe'), 'app.js no debe contener generador de CUFE');
    assert.ok(!jsText.includes('function renderInvoiceQrSvg'), 'app.js no debe contener generador de código QR');
    assert.ok(!jsText.includes('Firma y Sello Emisor Autorizado'), 'app.js no debe incluir bloque de firmas en representaciones gráficas');
    assert.ok(!jsText.includes('Firma y Aceptación de Recibido'), 'app.js no debe incluir bloque de firmas en representaciones gráficas');
    assert.ok(!jsText.includes('Instrucciones de Pago / Consignación'), 'app.js no debe incluir sección de instrucciones de pago en representaciones gráficas');

    // 3. Extracción y prueba funcional de los algoritmos de la factura
    const fnModule = {};
    const evalEnv = `
      const state = {
        data: {
          settings: {
            company_name: 'CH Aluminios',
            company_vat: '900.876.543-1',
            fiscal_regime: 'Responsable de IVA - Régimen Ordinario',
            company_address: 'Cra. 7 #18-45',
            company_city: 'Pereira',
            company_country: 'Colombia',
            company_email: 'chappdevm@gmail.com'
          },
          contacts: [
            { id: 10, name: 'Arquitectura y Vidrios SAS', doc_type: 'NIT', vat: '901.234.567-8', street: 'Calle 10 #15-20', city: 'Pereira', state_name: 'Risaralda', mobile: '3157778899', phone: '3201122', email: 'contabilidad@arqvidrios.com', payment_term: '30 Días' }
          ],
          sales: []
        }
      };
      function esc(str) { return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
      function formatMoney(amount, currency = '$') { const num = Number(amount) || 0; return currency + ' ' + num.toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
      
      ${jsText.substring(jsText.indexOf('function numberToWordsSpanish'), jsText.indexOf('function renderSaleOrderForm'))}
      
      module.exports = { numberToWordsSpanish, renderInvoicePdfSheetHtml };
    `;
    const vm = require('node:vm');
    const script = new vm.Script(evalEnv);
    const context = vm.createContext({ module: fnModule, console, Math, Array, String, Number, Boolean, encodeURIComponent });
    script.runInContext(context);
    const { numberToWordsSpanish, renderInvoicePdfSheetHtml } = fnModule.exports;

    // 3a. Conversión numérica a letras en español
    assert.equal(numberToWordsSpanish(1190000), 'UN MILLÓN CIENTO NOVENTA MIL PESOS M/CTE');
    assert.equal(numberToWordsSpanish(400000), 'CUATROCIENTOS MIL PESOS M/CTE');
    assert.equal(numberToWordsSpanish(790000), 'SETECIENTOS NOVENTA MIL PESOS M/CTE');
    assert.equal(numberToWordsSpanish(35000), 'TREINTA Y CINCO MIL PESOS M/CTE');
    assert.equal(numberToWordsSpanish(0), 'CERO PESOS M/CTE');
    assert.equal(numberToWordsSpanish(2000000000), 'DOS MIL MILLONES DE PESOS M/CTE');
    assert.equal(numberToWordsSpanish(1000000000), 'MIL MILLONES DE PESOS M/CTE');
    assert.equal(numberToWordsSpanish(150000.75), 'CIENTO CINCUENTA MIL PESOS CON 75/100 M/CTE');
    assert.equal(numberToWordsSpanish(1), 'UN PESO M/CTE');

    // 3b. Representación Gráfica Completa - Factura PAGADA (Sin CUFE ni QR)
    const mockInvoice = {
      id: 99,
      name: 'FE-00042',
      invoice_date: '2026-10-27',
      invoice_date_due: '2026-11-26',
      move_type: 'out_invoice',
      state: 'posted',
      payment_state: 'paid',
      partner_id: 10,
      amount_untaxed: 1000000,
      amount_tax: 190000,
      amount_total: 1190000,
      amount_residual: 0,
      lines: [
        { name: 'Perfil Ventana Serie 3825', quantity: 10, uom: 'Metro Lineal', price_unit: 100000, tax_rate: 19, subtotal: 1000000 }
      ]
    };

    const paidHtml = renderInvoicePdfSheetHtml(mockInvoice);
    assert.ok(paidHtml.includes('class="o_pdf_watermark is-paid">PAGADA</div>'), 'Debe incluir marca de agua PAGADA');
    assert.ok(paidHtml.includes('class="o_pdf_stamp is-paid"'), 'Debe incluir sello oficial PAGADA');
    assert.ok(paidHtml.includes('class="o_pdf_logo_col"'), 'Debe incluir columna dedicada para el logo');
    assert.ok(paidHtml.includes('src="/assets/icons/logo.png"'), 'Debe mostrar el logo empresarial');
    assert.ok(paidHtml.includes('class="o_pdf_company_info"'), 'Debe incluir columna de información de la empresa');
    assert.ok(paidHtml.includes('class="o_pdf_doc_box"'), 'Debe incluir recuadro de documento');
    assert.ok(paidHtml.includes('CH Aluminios'), 'Debe incluir el nombre de la empresa');
    assert.ok(paidHtml.includes('900.876.543-1'), 'Debe incluir NIT emisor');
    assert.ok(paidHtml.includes('Arquitectura y Vidrios SAS'), 'Debe incluir nombre del cliente');
    assert.ok(paidHtml.includes('901.234.567-8'), 'Debe incluir NIT receptor');
    assert.ok(paidHtml.includes('Metro Lineal'), 'Debe mostrar UoM Metro Lineal');
    assert.ok(paidHtml.includes('SON: UN MILLÓN CIENTO NOVENTA MIL PESOS M/CTE'), 'Debe incluir total en letras');
    assert.ok(!paidHtml.includes('Instrucciones de Pago / Consignación'), 'Factura no debe incluir bloque de instrucciones de pago');
    assert.ok(!paidHtml.includes('Bancolombia Cuenta Corriente'), 'Factura no debe incluir datos bancarios');
    assert.ok(!paidHtml.includes('Firma y Sello Emisor Autorizado'), 'No debe contener firma del emisor');
    assert.ok(!paidHtml.includes('Firma y Aceptación de Recibido'), 'No debe contener firma del receptor');
    assert.ok(!paidHtml.includes('CUFE'), 'No debe contener referencias a CUFE');
    assert.ok(!paidHtml.includes('o_pdf_qr_box'), 'No debe contener caja de código QR');

    // 3c. Representación Gráfica - Factura BORRADOR
    const draftInvoice = { ...mockInvoice, state: 'draft', payment_state: 'not_paid', amount_residual: 1190000 };
    const draftHtml = renderInvoicePdfSheetHtml(draftInvoice);
    assert.ok(draftHtml.includes('class="o_pdf_watermark is-draft">BORRADOR</div>'), 'Debe incluir marca de agua BORRADOR');
    assert.ok(draftHtml.includes('class="o_pdf_stamp is-draft"'), 'Debe incluir sello BORRADOR');

    // 3d. Representación Gráfica - Factura CANCELADA
    const cancelInvoice = { ...mockInvoice, state: 'cancel', payment_state: 'paid', amount_residual: 0 };
    const cancelHtml = renderInvoicePdfSheetHtml(cancelInvoice);
    assert.ok(cancelHtml.includes('class="o_pdf_watermark is-cancel">CANCELADA</div>'), 'Debe incluir marca de agua CANCELADA');
    assert.ok(cancelHtml.includes('class="o_pdf_stamp is-cancel"'), 'Debe incluir sello ANULADA');
    assert.ok(!cancelHtml.includes('class="o_pdf_watermark is-paid">PAGADA</div>'), 'Factura anulada nunca debe mostrar marca PAGADA');
    assert.ok(cancelHtml.includes('ANULADA'), 'Fila de totales debe indicar documento ANULADA');

    // 3e. Representación Gráfica - Factura con PAGO PARCIAL
    const partialInvoice = { ...mockInvoice, state: 'posted', payment_state: 'partial', amount_residual: 400000 };
    const partialHtml = renderInvoicePdfSheetHtml(partialInvoice);
    assert.ok(partialHtml.includes('class="o_pdf_watermark is-partial">PAGO PARCIAL</div>'), 'Debe incluir marca de agua PAGO PARCIAL');
    assert.ok(partialHtml.includes('class="o_pdf_stamp is-partial"'), 'Debe incluir sello PAGO PARCIAL');
    assert.ok(partialHtml.includes('Saldo Pendiente:'), 'Debe indicar fila de saldo pendiente');

    // 3f. Representación Gráfica - Factura VENCIDA (Overdue)
    const overdueInvoice = { ...mockInvoice, state: 'posted', payment_state: 'not_paid', invoice_date_due: '2020-01-01', amount_residual: 1190000 };
    const overdueHtml = renderInvoicePdfSheetHtml(overdueInvoice);
    assert.ok(overdueHtml.includes('class="o_pdf_watermark is-overdue">VENCIDA</div>'), 'Debe incluir marca de agua VENCIDA');
    assert.ok(overdueHtml.includes('class="o_pdf_stamp is-overdue"'), 'Debe incluir sello VENCIDA');

    // 3g. Representación Gráfica - Descuentos en Líneas
    const discountedInvoice = {
      ...mockInvoice,
      lines: [
        { name: 'Perfil Ventana Serie 3825', quantity: 10, uom: 'Metro Lineal', price_unit: 100000, discount: 10, tax_rate: 19, subtotal: 900000 }
      ]
    };
    const discHtml = renderInvoicePdfSheetHtml(discountedInvoice);
    assert.ok(discHtml.includes('Dcto.'), 'Debe incluir columna Dcto. cuando hay descuento');
    assert.ok(discHtml.includes('-10%'), 'Debe reflejar el porcentaje de descuento en la línea');

    // 3h. Representación Gráfica - Discriminación de Retenciones en la Fuente (Retefuente 2.5% y ReteICA 0.414%)
    const retainedInvoice = {
      ...mockInvoice,
      amount_untaxed: 1000000,
      amount_tax: 190000,
      amount_total: 1190000,
      retention_source_rate: 2.5,
      retention_source_amount: 25000,
      retention_ica_rate: 0.414,
      retention_ica_amount: 4140,
      amount_net: 1160860
    };
    const retHtml = renderInvoicePdfSheetHtml(retainedInvoice);
    assert.ok(retHtml.includes('Retefuente (2.5%)'), 'Debe incluir fila de Retefuente 2.5%');
    assert.ok(retHtml.includes('25.000'), 'Debe reflejar el monto de la Retefuente');
    assert.ok(retHtml.includes('ReteICA (0.414%)'), 'Debe incluir fila de ReteICA 0.414%');
    assert.ok(retHtml.includes('4.140'), 'Debe reflejar el monto de ReteICA');
    assert.ok(retHtml.includes('NETO A PAGAR:'), 'Debe mostrar el valor NETO A PAGAR liquidado');
    assert.ok(retHtml.includes('1.160.860'), 'Debe reflejar el valor neto a pagar');
  });

  it('Module 2 (Gastos Simplificado & IA): creación directa de gasto manual, borrado de gasto, escaneo con IA y eliminación de pestañas/estados burocráticos', async () => {
    // 1. Direct manual expense creation
    const expRes = await req('/api/expenses', 'POST', {
      name: 'Compra de Perfiles de Aluminio Estructural',
      partner_name: 'Distribuidora Metálica SAS',
      receipt_ref: 'FAC-9912',
      quantity: 1,
      price_unit: 450000,
      total_amount: 450000,
      tax_rate: 0,
      payment_mode: 'company_account',
      notes: 'Factura física escaneada'
    });
    assert.equal(expRes.status, 200);
    assert.ok(expRes.json.ok);
    assert.equal(expRes.json.expense.name, 'Compra de Perfiles de Aluminio Estructural');
    assert.equal(expRes.json.expense.total_amount, 450000);
    assert.equal(expRes.json.expense.partner_name, 'Distribuidora Metálica SAS');
    const createdExpId = expRes.json.expense.id;

    // 2. Direct expense deletion
    const delRes = await req(`/api/expenses/${createdExpId}`, 'DELETE');
    assert.equal(delRes.status, 200);
    assert.ok(delRes.json.ok);
    assert.ok(!delRes.json.state.expenses.some((e) => Number(e.id) === Number(createdExpId)));

    // 3. AI Scan endpoint validation (handles missing image gracefully)
    const badScanRes = await req('/api/expenses/ai-scan', 'POST', {});
    assert.equal(badScanRes.status, 400);

    // 4. Frontend contract checks: APPS.expenses submenus are empty, camera modal exists, action buttons exist
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    const htmlText = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

    assert.ok(htmlText.includes('id="expenseAiCameraDialog"'), 'Camera AI modal must exist in HTML');
    assert.ok(htmlText.includes('id="cameraVideo"'), 'Camera modal must have video viewfinder');
    assert.ok(htmlText.includes('id="btnCapturePhoto"'), 'Camera modal must have capture button');
    assert.ok(htmlText.includes('id="cameraFileInput"'), 'Camera modal must have file upload fallback');
    assert.ok(jsText.includes('openExpenseCameraDialog'), 'JS must define openExpenseCameraDialog');
    assert.ok(jsText.includes('btnExpensesBannerNew'), 'Expenses banner must include New Manual Expense button');
    assert.ok(jsText.includes('btnExpensesBannerScan'), 'Expenses banner must include AI camera scan button');
    assert.ok(jsText.includes('compressImageFile(file, 1280, 1280, 0.80)'), 'Camera and file upload must optimize image to 1280px quality 0.80 for rapid OCR');
    const geminiCode = fs.readFileSync(path.join(__dirname, '..', 'server', 'gemini.js'), 'utf8');
    assert.ok(geminiCode.includes('MODEL_WAVES'), 'gemini.js must define MODEL_WAVES for parallel resilient fallback');
    assert.ok(geminiCode.includes('gemini-3.8-flash'), 'gemini.js must include gemini-3.8-flash');
    assert.ok(geminiCode.includes('gemini-3.6-flash'), 'gemini.js must include gemini-3.6-flash');
    assert.ok(geminiCode.includes('gemini-3.5-flash'), 'gemini.js must include gemini-3.5-flash');
  });

  it('Module 2 (Gastos & Proveedores IA): auto-creación de proveedor y fuzzy matching riguroso para variaciones de razón social (ej: Tuberia vs Tuberia SAS)', async () => {
    // 1. Gasto con nuevo proveedor "Tubería"
    const exp1 = await req('/api/expenses', 'POST', {
      name: 'Tubos estructurales 2 pulgadas',
      partner_name: 'Tubería',
      supplier_vat: '900.555.444-1',
      receipt_ref: 'FAC-001',
      total_amount: 320000,
      quantity: 1,
      price_unit: 320000
    });
    assert.equal(exp1.status, 200);
    assert.ok(exp1.json.ok);
    assert.ok(exp1.json.expense.partner_id > 0, 'Must link to auto-created contact');
    const partnerId = exp1.json.expense.partner_id;

    // Verificar que el proveedor fue creado en contactos con rol Proveedor
    const createdContact = exp1.json.state.contacts.find((c) => Number(c.id) === Number(partnerId));
    assert.ok(createdContact, 'Supplier must exist in contacts list');
    assert.equal(createdContact.supplier_rank, 1, 'Supplier must have supplier_rank = 1');
    assert.equal(createdContact.customer_rank, 0, 'Supplier must have customer_rank = 0');
    assert.equal(createdContact.is_company, true);
    assert.equal(createdContact.vat, '900.555.444-1');

    const contactCountBefore = exp1.json.state.contacts.length;

    // 2. Segundo gasto con variación "TUBERIA S.A.S." (misma empresa con sufijo comercial y mayúsculas)
    const exp2 = await req('/api/expenses', 'POST', {
      name: 'Codos y uniones PVC',
      partner_name: 'TUBERIA S.A.S.',
      receipt_ref: 'FAC-002',
      total_amount: 150000,
      quantity: 1,
      price_unit: 150000
    });
    assert.equal(exp2.status, 200);
    assert.ok(exp2.json.ok);
    assert.equal(exp2.json.expense.partner_id, partnerId, 'Fuzzy matching must recognize TUBERIA S.A.S. as existing Tubería');
    assert.equal(exp2.json.state.contacts.length, contactCountBefore, 'Must NOT create duplicate contact for TUBERIA S.A.S.');

    // 3. Tercer gasto con variación plural "Tuberías"
    const exp3 = await req('/api/expenses', 'POST', {
      name: 'Abrazaderas galvanizadas',
      partner_name: 'Tuberías',
      receipt_ref: 'FAC-003',
      total_amount: 80000,
      quantity: 1,
      price_unit: 80000
    });
    assert.equal(exp3.status, 200);
    assert.equal(exp3.json.expense.partner_id, partnerId, 'Must recognize Tuberías as existing Tubería');
    assert.equal(exp3.json.state.contacts.length, contactCountBefore, 'Must NOT create duplicate contact for Tuberías');

    // 4. Gasto con un proveedor verdaderamente distinto ("Ferretería El Tornillo")
    const exp4 = await req('/api/expenses', 'POST', {
      name: 'Tornillos autorroscantes',
      partner_name: 'Ferretería El Tornillo',
      receipt_ref: 'FAC-004',
      total_amount: 45000,
      quantity: 1,
      price_unit: 45000
    });
    assert.equal(exp4.status, 200);
    assert.notEqual(exp4.json.expense.partner_id, partnerId, 'Different supplier must get new partner_id');
    assert.equal(exp4.json.state.contacts.length, contactCountBefore + 1, 'Must create new contact for Ferretería El Tornillo');
  });
  it('Gastos & Contabilidad: auto-generación de factura proveedor (BILL) con tabla de artículos, NIT bajo proveedor, y tablero contable simplificado', async () => {
    // 1. Crear gasto con múltiples artículos en la tabla
    const expRes = await req('/api/expenses', 'POST', {
      name: 'Compra de Insumos Metalmecánicos',
      partner_name: 'Soluciones Industriales SAS',
      supplier_vat: '901.888.777-3',
      receipt_ref: 'FAC-7701',
      date: '2026-10-28',
      items: [
        { description: 'Platinas de Acero 1/4', quantity: 10, price_unit: 25000, subtotal: 250000 },
        { description: 'Electrodos 6013 1/8', quantity: 2, price_unit: 45000, subtotal: 90000 }
      ]
    });

    assert.equal(expRes.status, 200);
    assert.ok(expRes.json.ok);
    const exp = expRes.json.expense;
    assert.equal(exp.total_amount, 340000);
    assert.equal(exp.supplier_vat, '901.888.777-3');
    assert.equal(exp.items.length, 2);
    assert.ok(exp.move_id > 0, 'Expense must link to automatically generated vendor bill');

    // 2. Verificar que la factura de proveedor (BILL) existe, está publicada y pagada de una
    const bill = expRes.json.state.accounting.moves.find((m) => Number(m.id) === Number(exp.move_id));
    assert.ok(bill, 'Vendor bill must exist in accounting moves');
    assert.equal(bill.move_type, 'in_invoice', 'Vendor bill must be move_type in_invoice');
    assert.equal(bill.state, 'posted', 'Vendor bill must be auto-posted');
    assert.equal(bill.amount_total, 340000);
    assert.equal(bill.payment_state, 'paid', 'Vendor bill must be paid automatically since proveedores se paga de una');
    assert.equal(bill.amount_residual, 0, 'Vendor bill residual must be 0');
    assert.equal(bill.lines.length, 2, 'Vendor bill must have 2 lines from the items table');
    assert.equal(bill.lines[0].name, 'Platinas de Acero 1/4');
    assert.equal(bill.lines[0].quantity, 10);
    assert.equal(bill.lines[0].price_unit, 25000);

    // 3. Frontend checks
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    assert.ok(jsText.includes("defaultSubmenu: 'dashboard'"), 'Contabilidad debe abrir por defecto en el tablero');
    assert.ok(jsText.includes('<span class="o_stat_label">Total de Ingresos</span>'), 'Tarjeta debe llamarse Total de Ingresos');
    assert.ok(!jsText.includes('<span class="o_stat_label">Cuentas por Pagar (Proveedores)</span>'), 'Tarjeta de Cuentas por Pagar debe eliminarse del banner');
    assert.ok(jsText.includes('id="fExpPartnerVat"'), 'NIT debe tener campo debajo de proveedor');
    assert.ok(jsText.includes('id="expenseItemsTable"'), 'Debe existir tabla estructurada de artículos del gasto');
    assert.ok(jsText.includes('btnAddExpenseItem'), 'Debe existir botón para agregar artículos');
  });
  it('Trazabilidad e Identificadores: navegación entre módulos conserva retorno y muestra códigos reales (EXP, INV, SO, etc.) en vez de #IDs', async () => {
    // 1. Verificar settings de la empresa
    const bootRes = await req('/api/bootstrap', 'GET');
    assert.equal(bootRes.status, 200);
    assert.ok(!bootRes.json.data.settings.company_name.includes('GH'), 'Company name must not contain GH');

    // 2. Frontend verification
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    assert.ok(jsText.includes('function getRecordIdentifier(appId, submenu, recordId)'), 'Must define getRecordIdentifier');
    assert.ok(!jsText.includes("recLabel = state.activeRecordId === 'new' ? 'Nuevo' : `#${state.activeRecordId}`;"), 'Must not fallback to bare #id in breadcrumbs');
    assert.ok(jsText.includes('crumbTraceReturn'), 'Must provide crumbTraceReturn breadcrumb for navigation traceability');
    assert.ok(jsText.includes('state.navStack'), 'Must support state.navStack for returning to originating module');
    assert.ok(jsText.includes('btnGoToOriginDoc'), 'Must support jumping to origin document');
  });
  it('Persistencia y Trazabilidad del Chatter: los eventos se acumulan sin sobreescribirse ni borrarse tras sincronización y no hay botón Volver redundante en Gastos', async () => {
    // 1. Verificar que el botón "Volver" redundante al lado de Eliminar Gasto fue eliminado
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    assert.ok(!jsText.includes('id="btnCancelExpense"'), 'El botón Volver redundante en el formulario de gastos debe ser eliminado');

    // 2. Crear una cotización de venta
    const partnerRes = await req('/api/contacts', 'POST', { name: 'Cliente Chatter Trazabilidad S.A.S.' });
    assert.equal(partnerRes.status, 200);
    const partnerId = partnerRes.json.contact.id;

    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      lines: [{ description: 'Ventana Corrediza Aluminio', quantity: 2, price_unit: 150000, tax_rate: 19 }]
    });
    assert.equal(saleRes.status, 200);
    const saleId = saleRes.json.order.id;
    const saleName = saleRes.json.order.name;

    // Verificar mensaje inicial de creación
    assert.ok(saleRes.json.order.chatter.length >= 1, 'Debe registrar mensaje de creación');
    assert.ok(saleRes.json.order.chatter.some((m) => m.text.includes('creada')), 'Debe incluir texto de cotización creada');

    // 3. Marcar como enviada
    const sendRes = await req(`/api/sales/${saleId}/action`, 'POST', { action: 'send' });
    assert.equal(sendRes.status, 200);
    assert.ok(sendRes.json.order.chatter.length >= 2, 'Chatter debe conservar mensaje de creación y de envío');
    assert.ok(sendRes.json.order.chatter.some((m) => m.text.includes('creada')));
    assert.ok(sendRes.json.order.chatter.some((m) => m.text.includes('enviada')));

    // 4. Confirmar pedido (la acción crucial mencionada por el usuario)
    const confirmRes = await req(`/api/sales/${saleId}/action`, 'POST', { action: 'confirm' });
    assert.equal(confirmRes.status, 200);
    assert.ok(confirmRes.json.order.chatter.length >= 3, 'Chatter NO debe sobreescribirse al confirmar pedido');
    assert.ok(confirmRes.json.order.chatter.some((m) => m.text.includes('creada')));
    assert.ok(confirmRes.json.order.chatter.some((m) => m.text.includes('enviada')));
    assert.ok(confirmRes.json.order.chatter.some((m) => m.text.includes('confirmada')));

    // 5. Agregar una nota manual de seguimiento
    const noteRes = await req('/api/chatter', 'POST', {
      model: 'sales',
      id: saleId,
      text: 'Cliente solicitó entrega para el próximo viernes.'
    });
    assert.equal(noteRes.status, 200);
    assert.ok(noteRes.json.record.chatter.some((m) => m.text.includes('próximo viernes')));
    const chatterCountBeforeSync = noteRes.json.record.chatter.length;
    assert.ok(chatterCountBeforeSync >= 4, 'Chatter debe acumular la nota manual');

    // 6. Ejecutar sincronización (ensureSynced(0)) y verificar que el chatter persista sin borrarse
    if (server.store && server.store.ensureSynced) {
      await server.store.ensureSynced(0);
    }
    const stateAfterSync = server.store.getBootstrapState();
    const syncedSale = stateAfterSync.sales.find((s) => Number(s.id) === Number(saleId));
    assert.ok(syncedSale, 'El pedido debe existir en el estado sincronizado');
    assert.equal(syncedSale.chatter.length, chatterCountBeforeSync, 'El chatter debe persistir y no ser borrado a [] tras la sincronización');
    assert.ok(syncedSale.chatter.some((m) => m.text.includes('próximo viernes')));
    assert.ok(syncedSale.chatter.some((m) => m.text.includes('confirmada')));
    assert.ok(syncedSale.chatter.some((m) => m.text.includes('creada')));

    // 7. Crear factura desde el pedido y verificar trazabilidad en el pedido y en la factura
    const invRes = await req(`/api/sales/${saleId}/action`, 'POST', { action: 'create_invoice', amount: 357000 });
    assert.equal(invRes.status, 200);
    assert.ok(invRes.json.order.chatter.some((m) => m.text.includes('Factura de cliente')));
    assert.ok(invRes.json.invoice.chatter.some((m) => m.text.includes('creada')));
  });

  it('Module 4 (Contabilidad & Tesorería): Tablero financiero con recaudos reales, gastos, gráficas SVG, desglose por cuenta (Nequi, Daviplata, Efectivo) y gestión de diarios', async () => {
    // 1. Crear nuevo diario financiero vía API
    const journalRes = await req('/api/accounting/journals', 'POST', {
      code: 'DVP2',
      name: 'Daviplata Negocio Secundario',
      type: 'bank',
      balance: 500000
    });
    assert.equal(journalRes.status, 200);
    assert.equal(journalRes.json.journal.code, 'DVP2');
    assert.equal(journalRes.json.journal.balance, 500000);

    // 2. Verificar que aparezca en el bootstrap
    const bootRes = await req('/api/bootstrap', 'GET');
    assert.equal(bootRes.status, 200);
    const journals = bootRes.json.data.accounting.journals;
    const foundDvp2 = journals.find((j) => j.code === 'DVP2');
    assert.ok(foundDvp2, 'El diario DVP2 debe existir en bootstrap');

    // 3. Crear gasto pagado con DVP2
    const expRes = await req('/api/expenses', 'POST', {
      name: 'Compra de Perfiles de Aluminio',
      partner_name: 'Aluminios Pereira SAS',
      partner_vat: '900888777-1',
      total_amount: 150000,
      journal_code: 'DVP2',
      payment_mode: 'company_account',
      items: [{ description: 'Perfiles 2x1', quantity: 3, price_unit: 50000, subtotal: 150000 }]
    });
    assert.equal(expRes.status, 200);
    assert.equal(expRes.json.expense.journal_code, 'DVP2');

    // 4. Verificar que se descontó del saldo de DVP2
    const stateAfterExpense = server.store.getBootstrapState();
    const dvp2After = stateAfterExpense.accounting.journals.find((j) => j.code === 'DVP2');
    assert.equal(dvp2After.balance, 350000, 'Saldo de DVP2 debe descontarse de 500.000 a 350.000');

    // 5. Verificar KPIs financieros extendidos
    const kpis = stateAfterExpense.kpis;
    assert.ok(typeof kpis.collected_revenue === 'number', 'KPI collected_revenue debe ser numérico');
    assert.ok(typeof kpis.expenses_paid_total === 'number', 'KPI expenses_paid_total debe ser numérico');
    assert.ok(typeof kpis.net_cash_balance === 'number', 'KPI net_cash_balance debe ser numérico');
    assert.equal(kpis.net_cash_balance, Math.round((kpis.collected_revenue - kpis.expenses_paid_total) * 100) / 100);

    assert.ok(Array.isArray(kpis.accounts_summary), 'accounts_summary debe ser un arreglo');
    const dvpSummary = kpis.accounts_summary.find((a) => a.code === 'DVP2');
    assert.ok(dvpSummary, 'accounts_summary debe incluir DVP2');
    assert.equal(dvpSummary.outbound_total, 150000, 'DVP2 outbound_total debe reflejar el gasto');

    assert.ok(kpis.current_month_financials, 'current_month_financials debe existir');
    assert.ok(Array.isArray(kpis.monthly_financials), 'monthly_financials debe ser un arreglo');
    assert.equal(kpis.monthly_financials.length, 6, 'monthly_financials debe contener 6 meses');
    assert.ok(Array.isArray(kpis.inflow_by_account), 'inflow_by_account debe ser un arreglo');
    assert.ok(Array.isArray(kpis.expense_breakdown), 'expense_breakdown debe ser un arreglo');
    assert.ok(Array.isArray(kpis.recent_cash_flows), 'recent_cash_flows debe ser un arreglo');
    assert.ok(kpis.recent_cash_flows.some((f) => f.journal_code === 'DVP2' && f.amount === 150000));

    // 6. Verificación de frontend en app.js y odoo20.css
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    const cssText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8');

    assert.ok(jsText.includes('generateMonthBalanceSvg'), 'app.js debe definir generateMonthBalanceSvg');
    assert.ok(jsText.includes('generateTrendSvg'), 'app.js debe definir generateTrendSvg');
    assert.ok(jsText.includes('generateDonutSvg'), 'app.js debe definir generateDonutSvg');
    assert.ok(jsText.includes('generateFlowDistributionDonutSvg'), 'app.js debe definir generateFlowDistributionDonutSvg');
    assert.ok(jsText.includes('Total Recaudos'), 'app.js debe incluir Total Recaudos');
    assert.ok(jsText.includes('Por Recaudar'), 'app.js debe incluir Por Recaudar');
    assert.ok(jsText.includes('Margen Operativo:'), 'app.js debe incluir Margen Operativo');
    assert.ok(jsText.includes('accFilterMonth'), 'Balance mes actual debe tener selector de mes');
    assert.ok(jsText.includes('accFilterYear'), 'Balance mes actual debe tener selector de año');
    assert.ok(jsText.includes('trendValueDisplayBanner'), 'Evolución 6 meses debe tener banner interactivo de valores');
    assert.ok(jsText.includes('o_trend_bar'), 'Barras de evolución deben tener clase interactiva o_trend_bar');
    assert.ok(cssText.includes('min-height: 155px'), 'o_stat_card debe ser más alto');
    assert.ok(cssText.includes('font-size: 1.05rem'), 'o_stat_card debe tener títulos más grandes');
    assert.ok(cssText.includes('.o_period_filter_bar'), 'odoo20.css debe contener estilos para .o_period_filter_bar');
    assert.ok(cssText.includes('.o_period_select'), 'odoo20.css debe contener estilos para .o_period_select');
    assert.ok(jsText.includes('Total Recaudado (Cobros Reales)'), 'app.js debe tener tarjeta de Total Recaudado');
    assert.ok(jsText.includes('Total Gastos / Compras'), 'app.js debe tener tarjeta de Total Gastos');
    assert.ok(jsText.includes('Balance Neto en Cajas y Bancos'), 'app.js debe tener tarjeta de Balance Neto');
    assert.ok(jsText.includes('o_financial_grid'), 'app.js debe renderizar o_financial_grid');
    assert.ok(jsText.includes('o_chart_card'), 'app.js debe renderizar o_chart_card');
    assert.ok(jsText.includes('id="btnAddJournal"'), 'app.js debe tener botón para agregar diarios financieros');

    assert.ok(cssText.includes('.o_financial_grid'), 'odoo20.css debe contener estilos para .o_financial_grid');
    assert.ok(cssText.includes('.o_chart_card'), 'odoo20.css debe contener estilos para .o_chart_card');
    assert.ok(cssText.includes('.o_chart_tabs'), 'odoo20.css debe contener estilos para .o_chart_tabs');
  });

  it('Module 3 (Ventas & Cotizaciones): Representación gráfica profesional en cotización con vista previa PDF en vivo, descargas y marcas de agua de cotización', async () => {
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    const cssText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8');

    // 1. Verificación estática de funciones y layout en app.js y odoo20.css
    assert.ok(jsText.includes('function renderSalePdfSheetHtml(sale)'), 'app.js debe definir renderSalePdfSheetHtml');
    assert.ok(jsText.includes('function downloadSalePdf(sale, autoPrint = false)'), 'app.js debe definir downloadSalePdf');
    assert.ok(jsText.includes('id="btnPrintSalePdf"'), 'Debe existir botón para imprimir cotización');
    assert.ok(jsText.includes('id="btnDownloadSalePdf"'), 'Debe existir botón para descargar cotización');
    assert.ok(jsText.includes('id="salePdfSheet"'), 'Debe existir contenedor salePdfSheet para la hoja');
    assert.ok(cssText.includes('.o_pdf_resolution_bar.is-quote'), 'odoo20.css debe definir .o_pdf_resolution_bar.is-quote');

    // 2. Ejecutar renderSalePdfSheetHtml en contexto VM
    const vm = require('node:vm');
    const fnModule = { exports: {} };
    const evalEnv = `
      const state = {
        data: {
          settings: {
            company_name: 'CH Aluminios',
            company_vat: '900.876.543-1',
            company_address: 'Cra. 7 #18-45',
            company_city: 'Pereira',
            company_country: 'Colombia',
            company_email: 'chappdevm@gmail.com',
            currency_symbol: '$'
          },
          contacts: [
            { id: 25, name: 'Constructora Risaralda SAS', doc_type: 'NIT', vat: '900.555.444-3', street: 'Av. Circunvalar #12-30', city: 'Pereira', state_name: 'Risaralda', mobile: '3109998877', phone: '3334455', email: 'compras@constructorarisaralda.com', payment_term: '30 Días' }
          ]
        }
      };
      function esc(str) { return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
      function formatMoney(amount, currency = '$') { const num = Number(amount) || 0; return currency + ' ' + num.toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
      
      ${jsText.substring(jsText.indexOf('function numberToWordsSpanish'), jsText.indexOf('function renderSaleOrderForm'))}
      
      module.exports = { numberToWordsSpanish, renderSalePdfSheetHtml };
    `;
    const script = new vm.Script(evalEnv);
    const context = vm.createContext({ module: fnModule, console, Math, Array, String, Number, Boolean, encodeURIComponent });
    script.runInContext(context);
    const { renderSalePdfSheetHtml } = fnModule.exports;

    // 3. Probar renderizado en estado Cotización (draft)
    const mockDraftQuote = {
      id: 50,
      name: 'COT/2026/0001',
      partner_id: 25,
      date_order: '2026-10-28',
      validity_date: '2026-11-28',
      salesperson: 'Laura Gómez',
      payment_term: '30 Días',
      state: 'draft',
      lines: [
        { name: 'Ventana Corrediza Serie 744', description: 'Aluminio blanco con vidrio 4mm', quantity: 2, price_unit: 450000, discount: 0, tax_rate: 19, subtotal: 900000 }
      ],
      amount_untaxed: 900000,
      amount_tax: 171000,
      amount_total: 1071000
    };

    const draftHtml = renderSalePdfSheetHtml(mockDraftQuote);
    assert.ok(draftHtml.includes('is-quote'), 'Barra de cotización debe tener clase is-quote');
    assert.ok(draftHtml.includes('color: #ffffff !important'), 'Barra de cotización debe tener texto blanco explícito para alto contraste');
    assert.ok(draftHtml.includes('COTIZACIÓN'), 'Marca de agua o título debe incluir COTIZACIÓN');
    assert.ok(draftHtml.includes('Cotización'), 'Caja de documento debe decir Cotización');
    assert.ok(draftHtml.includes('COT/2026/0001'), 'Debe mostrar el número de la cotización');
    assert.ok(draftHtml.includes('Constructora Risaralda SAS'), 'Debe mostrar el cliente');
    assert.ok(draftHtml.includes('Ventana Corrediza Serie 744'), 'Debe mostrar el producto');
    assert.ok(draftHtml.includes('$ 1.071.000'), 'Debe mostrar el total calculado');
    assert.ok(draftHtml.includes('SON: UN MILLÓN SETENTA Y UN MIL PESOS M/CTE'), 'Debe mostrar el total en letras');
    assert.ok(draftHtml.includes('Esta cotización comercial es una propuesta informativa'), 'Debe tener pie legal de cotización');
    assert.ok(draftHtml.includes('class="o_pdf_logo_col"'), 'Cotización debe incluir columna de logo');
    assert.ok(draftHtml.includes('class="o_pdf_company_info"'), 'Cotización debe incluir datos de empresa en columna central');
    assert.ok(draftHtml.includes('class="o_pdf_doc_box"'), 'Cotización debe incluir recuadro de documento');
    assert.ok(!draftHtml.includes('Instrucciones de Pago / Consignación'), 'Cotización no debe tener bloque de instrucciones de pago');

    // 4. Probar renderizado en estado Confirmado (sale)
    const mockConfirmedOrder = {
      ...mockDraftQuote,
      name: 'SO-00042',
      state: 'sale'
    };
    const saleHtml = renderSalePdfSheetHtml(mockConfirmedOrder);
    assert.ok(saleHtml.includes('class="o_pdf_logo_col"'), 'Pedido de venta debe incluir columna de logo');
    assert.ok(saleHtml.includes('class="o_pdf_company_info"'), 'Pedido de venta debe incluir datos de empresa en columna central');
    assert.ok(saleHtml.includes('class="o_pdf_doc_box"'), 'Pedido de venta debe incluir recuadro de documento');
    assert.ok(saleHtml.includes('Pedido de Venta'), 'Debe decir Pedido de Venta cuando está confirmado');
    assert.ok(saleHtml.includes('PEDIDO CONFIRMADO'), 'Marca de agua debe decir PEDIDO CONFIRMADO');
    assert.ok(!saleHtml.includes('Instrucciones de Pago / Consignación'), 'Pedido de venta no debe tener bloque de instrucciones de pago');
  });

  it('Module 5 (Ajustes): displays settings modularly per tab (general, sales, accounting, expenses, users) instead of displaying all at once', async () => {
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');

    // 1. Verify frontend code partitions settings into independent modules
    assert.ok(jsText.includes("if (activeTab === 'general')"), 'Settings must render General section conditionally');
    assert.ok(jsText.includes("else if (activeTab === 'sales')"), 'Settings must render Sales section conditionally');
    assert.ok(jsText.includes("else if (activeTab === 'accounting')"), 'Settings must render Accounting section conditionally');
    assert.ok(jsText.includes("else if (activeTab === 'expenses')"), 'Settings must render Expenses section conditionally');
    assert.ok(jsText.includes("else if (activeTab === 'users')"), 'Settings must render Users section conditionally');

    // 2. Verify all 5 module sections exist with data-section identifiers
    assert.ok(jsText.includes('data-section="general"'), 'General settings block must be tagged');
    assert.ok(jsText.includes('data-section="sales"'), 'Sales settings block must be tagged');
    assert.ok(jsText.includes('data-section="accounting"'), 'Accounting settings block must be tagged');
    assert.ok(jsText.includes('data-section="expenses"'), 'Expenses settings block must be tagged');
    assert.ok(jsText.includes('data-section="users"'), 'Users settings block must be tagged');

    // 3. Verify backend saves individual module updates without overwriting untouched settings
    const salesUpdate = await req('/api/settings', 'POST', {
      quotation_validity_days: 45,
      default_sale_tax: 19,
      sale_terms: 'Términos de venta de prueba actualizados'
    });
    assert.equal(salesUpdate.status, 200);
    assert.equal(salesUpdate.json.settings.quotation_validity_days, 45);
    assert.equal(salesUpdate.json.settings.sale_terms, 'Términos de venta de prueba actualizados');
    assert.ok(salesUpdate.json.settings.company_name, 'Company name must not be cleared when saving sales settings');

    const expensesUpdate = await req('/api/settings', 'POST', {
      expense_approval_required: false,
      expense_default_journal: 'EXJ'
    });
    assert.equal(expensesUpdate.status, 200);
    assert.equal(expensesUpdate.json.settings.expense_approval_required, false);
    assert.equal(expensesUpdate.json.settings.quotation_validity_days, 45, 'Quotation validity days must remain intact');

    // 4. Verify suppression of redundant top navbar in Settings and removal of Enterprise label
    assert.ok(!jsText.includes('CHapp ERP Enterprise'), 'Settings must not display Enterprise version label');
    assert.ok(jsText.includes("app.id === 'settings' || !app.submenus || !app.submenus.length"), 'Navbar submenus must be suppressed in Settings');
  });

  it('Module 3, 4 & Baileys: provides "Enviar por WhatsApp" for quotations and invoices with Baileys integration', async () => {
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');

    // 1. Verify UI contracts: "Marcar como Enviada" is replaced by "Enviar por WhatsApp"
    assert.ok(!jsText.includes('>Marcar como Enviada<'), 'Marcar como Enviada button must be replaced');
    assert.ok(jsText.includes('id="btnSendSaleWhatsApp"'), 'Quotation form must have btnSendSaleWhatsApp');
    assert.ok(jsText.includes('id="btnSendInvoiceWhatsApp"'), 'Invoice form must have btnSendInvoiceWhatsApp');
    assert.ok(jsText.includes('showWhatsAppQrModal'), 'Must provide WhatsApp QR modal handler');

    // 2. Test Baileys status endpoint
    const statusRes = await req('/api/whatsapp/status', 'GET');
    assert.equal(statusRes.status, 200);
    assert.ok(statusRes.json.ok);
    assert.ok(typeof statusRes.json.status === 'string');

    // 3. Test sending validations when client phone is missing
    const noPhoneContact = await req('/api/contacts', 'POST', { name: 'Cliente Sin Telefono S.A.S.' });
    assert.equal(noPhoneContact.status, 200);

    const saleNoPhone = await req('/api/sales', 'POST', {
      partner_id: noPhoneContact.json.contact.id,
      lines: [{ description: 'Ventana de prueba', quantity: 1, price_unit: 100000, tax_rate: 19 }]
    });
    assert.equal(saleNoPhone.status, 200);

    const failSendRes = await req('/api/whatsapp/send', 'POST', {
      model: 'sales',
      id: saleNoPhone.json.order.id,
      pdfBase64: 'data:application/pdf;base64,JVBERi0xLjQK'
    });
    assert.equal(failSendRes.status, 400);
    assert.ok(failSendRes.json.error.includes('número celular'), 'Must reject sending if client has no registered phone number');

    // 4. Test BaileysManager unit methods and PDF buffer parser
    const { baileysManager, parsePdfBuffer } = require('../server/baileys');
    assert.ok(typeof baileysManager.getStatus === 'function');
    assert.ok(typeof baileysManager.sendPdf === 'function');
    assert.ok(typeof parsePdfBuffer === 'function');

    // Test that jsPDF output('datauristring') format is properly decoded without corrupting header
    const sampleJsPdfDataUri = 'data:application/pdf;filename=Cotizacion_S00001.pdf;base64,JVBERi0xLjMKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZz4+ZW5kb2Jq';
    const buf1 = parsePdfBuffer(sampleJsPdfDataUri);
    assert.ok(Buffer.isBuffer(buf1));
    assert.equal(buf1.toString('utf8', 0, 5), '%PDF-');

    // Test standard data URI format
    const sampleStandardDataUri = 'data:application/pdf;base64,JVBERi0xLjQK';
    const buf2 = parsePdfBuffer(sampleStandardDataUri);
    assert.ok(Buffer.isBuffer(buf2));
    assert.equal(buf2.toString('utf8', 0, 5), '%PDF-');

    // Test raw base64
    const buf3 = parsePdfBuffer('JVBERi0xLjQK');
    assert.ok(Buffer.isBuffer(buf3));
    assert.equal(buf3.toString('utf8', 0, 5), '%PDF-');

    // 5. Test Baileys persistent session saving, restoring, and clean unlinking
    const { saveWhatsAppSession, loadWhatsAppSession, deleteWhatsAppSession } = require('../server/supabase');
    assert.ok(typeof saveWhatsAppSession === 'function');
    assert.ok(typeof loadWhatsAppSession === 'function');
    assert.ok(typeof deleteWhatsAppSession === 'function');

    const mockFiles = {
      'creds.json': JSON.stringify({ me: { id: '573119876543:1@s.whatsapp.net' } }),
      'pre-key-1.json': JSON.stringify({ key: 'mock-key-data' })
    };
    const savedOk = await saveWhatsAppSession({ connectedNumber: '573119876543', files: mockFiles });
    if (savedOk) {
      const loadedSession = await loadWhatsAppSession();
      assert.ok(loadedSession, 'Loaded session must exist in Supabase');
      assert.equal(loadedSession.connectedNumber, '573119876543');
      assert.ok(loadedSession.files['creds.json']);

      // Clean unlinking
      const deletedOk = await deleteWhatsAppSession();
      assert.ok(deletedOk, 'deleteWhatsAppSession must succeed');
      const loadedAfterDelete = await loadWhatsAppSession();
      assert.equal(loadedAfterDelete, null, 'Session in Supabase must be cleanly removed on unlink');
    }

    // 6. Test that /api/whatsapp/send transitions quotation state from draft to sent
    const contactWithPhone = await req('/api/contacts', 'POST', { name: 'Cliente WhatsApp Valido', mobile: '573001234567' });
    const draftQuote = await req('/api/sales', 'POST', {
      partner_id: contactWithPhone.json.contact.id,
      lines: [{ description: 'Ventana Corrediza', quantity: 1, price_unit: 500000, tax_rate: 19 }]
    });
    assert.equal(draftQuote.json.order.state, 'draft');

    const origSendPdf = baileysManager.sendPdf;
    baileysManager.sendPdf = async (phone, buf, name, caption) => ({ success: true, to: phone });
    try {
      const waSendRes = await req('/api/whatsapp/send', 'POST', {
        model: 'sales',
        id: draftQuote.json.order.id,
        pdfBase64: 'data:application/pdf;base64,JVBERi0xLjQK'
      });
      assert.equal(waSendRes.status, 200);
      assert.ok(waSendRes.json.ok);

      const bootRes = await req('/api/bootstrap', 'GET');
      const updatedOrder = (bootRes.json.data.sales || []).find((s) => Number(s.id) === Number(draftQuote.json.order.id));
      assert.ok(updatedOrder, 'Quotation must exist in bootstrap data');
      assert.equal(updatedOrder.state, 'sent', 'Quotation state must transition to sent after sending WhatsApp');
    } finally {
      baileysManager.sendPdf = origSendPdf;
    }
  });

  it('Module 2 (Gastos): factura escaneada conserva literalmente IVA por producto, subtotales y totales impresos', async () => {
    const { normalizeInvoiceData, parseNumber } = require('../server/gemini');

    assert.equal(parseNumber('1.234.567,50'), 1234567.5);
    assert.equal(parseNumber('$ 45.000'), 45000);
    assert.equal(parseNumber('19'), 19);

    const scanned = normalizeInvoiceData({
      supplier_name: 'Ferreteria Test',
      total_amount: '151.600',
      tax_amount: '24.200',
      subtotal_amount: '127.400',
      items: [
        { description: 'Tubo PVC 1/2 x 6m', quantity: 2, price_unit: '12.500', tax_rate: 19, tax_amount: '4.750', subtotal: '25.000', total: '29.750' },
        { description: 'Cemento gris 50kg', quantity: 3, price_unit: '34.133', tax_rate: '19', subtotal: '102.400' }
      ]
    });
    assert.equal(scanned.items.length, 2);
    assert.equal(scanned.items[0].description, 'Tubo PVC 1/2 x 6m');
    assert.equal(scanned.items[0].tax_amount, 4750);
    assert.equal(scanned.items[0].total, 29750);
    // Si el documento no trae IVA/total de la línea, solo se rellena el hueco
    assert.equal(scanned.items[1].subtotal, 102400);
    assert.equal(scanned.items[1].tax_amount, 19456);
    assert.equal(scanned.items[1].total, 121856);
    // Totales de la factura: literales, no recalculados
    assert.equal(scanned.total_amount, 151600);
    assert.equal(scanned.tax_amount, 24200);
    assert.equal(scanned.subtotal_amount, 127400);

    const saved = await req('/api/expenses', 'POST', {
      name: 'Compra ferreteria',
      partner_name: 'Ferreteria Test',
      supplier_vat: '900.555.444-1',
      quantity: 1,
      price_unit: 151600,
      total_amount: 151600,
      untaxed_amount: 127400,
      tax_amount: 24200,
      literal_totals: true,
      items: scanned.items
    });
    assert.equal(saved.status, 200);
    const exp = saved.json.expense;
    assert.equal(exp.total_amount, 151600);
    assert.equal(exp.tax_amount, 24200);
    assert.equal(exp.untaxed_amount, 127400);
    assert.equal(exp.items[0].tax_rate, 19);
    assert.equal(exp.items[0].tax_amount, 4750);
    assert.equal(exp.items[0].total, 29750);
    assert.equal(exp.items[1].total, 121856);

    // Sin totales literales: suma de IVA y totales por producto (sin tasa global)
    const saved2 = await req('/api/expenses', 'POST', {
      name: 'Compra mixta',
      partner_name: 'Ferreteria Test',
      quantity: 1,
      price_unit: 1,
      items: [
        { description: 'Gravado', quantity: 1, price_unit: 100000, tax_rate: 19, tax_amount: 19000, subtotal: 100000, total: 119000 },
        { description: 'Exento', quantity: 1, price_unit: 50000, tax_rate: 0, tax_amount: 0, subtotal: 50000, total: 50000 }
      ]
    });
    assert.equal(saved2.status, 200);
    assert.equal(saved2.json.expense.untaxed_amount, 150000);
    assert.equal(saved2.json.expense.tax_amount, 19000);
    assert.equal(saved2.json.expense.total_amount, 169000);

    // Verificación de contrato frontend: la tabla muestra solo IVA% y Total ($)
    const jsTextExp = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    assert.ok(jsTextExp.includes('>IVA %</th>'), 'La tabla de productos debe mostrar columna IVA %');
    assert.ok(jsTextExp.includes('>Total ($)</th>'), 'La tabla de productos debe mostrar columna Total ($)');
    assert.ok(!jsTextExp.includes('>IVA ($)</th>'), 'La tabla de productos NO debe duplicar IVA con columna IVA ($)');
    assert.ok(!jsTextExp.includes('>Subtotal ($)</th>'), 'La tabla de productos NO debe mostrar columna separada Subtotal ($)');
    assert.ok(!jsTextExp.includes('>Total con IVA ($)</th>'), 'La tabla de productos NO debe mostrar columna Total con IVA ($)');

    // Verificación de visualización ampliada de comprobante (lightbox) y compresión
    assert.ok(jsTextExp.includes('function openImageLightbox('), 'Debe existir función openImageLightbox');
    assert.ok(jsTextExp.includes('function compressImageFile('), 'Debe existir función compressImageFile');
    assert.ok(jsTextExp.includes('data-lightbox-open="1"') && jsTextExp.includes('openImageLightbox(src, title)'), 'La imagen del comprobante debe abrirse en lightbox de forma segura');
    assert.ok(!jsTextExp.includes('onclick="window.open(this.src)"'), 'No debe usar window.open en comprobantes para evitar bloqueo del navegador');

    // Verificación de ventana elegante de reintento ante fallos de lectura de imagen
    const htmlIndex = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    assert.ok(htmlIndex.includes('id="cameraErrorState"'), 'index.html debe contener el panel de error elegante');
    assert.ok(htmlIndex.includes('id="btnRetryCamera"'), 'index.html debe contener el botón de reintentar con cámara');
    assert.ok(htmlIndex.includes('id="cameraRetryFileInput"'), 'index.html debe contener input para subir otra foto');
    assert.ok(htmlIndex.includes('id="btnContinueManualWithPhoto"'), 'index.html debe contener opción de continuar manualmente con la foto');
    assert.ok(jsTextExp.includes("errorState.style.display = 'flex'"), 'Debe mostrar la ventana de error elegante al fallar la lectura');
  });

  it('Module 3 (Ventas): Pedidos de venta confirmados bloquean edición de cliente y productos, y se remueven instrucciones bancarias de representaciones gráficas', async () => {
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');

    // 1. Verificación de lógica de bloqueo en frontend (app.js)
    assert.ok(jsText.includes("const isEditable = isNew || existing.state === 'draft' || existing.state === 'sent';"), 'app.js debe determinar editabilidad solo para borradores o cotizaciones enviadas');
    assert.ok(jsText.includes('${isEditable ? `<button type="button" class="btn btn-primary" id="btnSaveSaleOrder">Guardar</button>` : \'\'}'), 'app.js debe ocultar botón Guardar si no es editable');
    assert.ok(jsText.includes('<select id="fSalePartner" class="o_select" ${!isEditable ? \'disabled\' : \'\'}>'), 'app.js debe deshabilitar select de cliente si no es editable');
    assert.ok(jsText.includes('${isEditable ? `<button type="button" class="btn btn-secondary btn-sm" id="btnAddSaleLine">Agregar producto / línea</button>` : \'\'}'), 'app.js debe ocultar botón agregar línea si no es editable');
    assert.ok(!jsText.includes('<strong>Instrucciones de Pago / Consignación:</strong>'), 'app.js no debe contener bloque de instrucciones de pago en ninguna representación gráfica');

    // 2. Crear cliente y orden de venta
    const custRes = await req('/api/contacts', 'POST', { name: 'Cliente Bloqueo Pedidos SAS', vat: '900.111.222-3' });
    assert.equal(custRes.status, 200);
    const partnerId = custRes.json.contact.id;

    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      lines: [{ description: 'Perfil 744 Aluminio', quantity: 10, price_unit: 80000, tax_rate: 19 }]
    });
    assert.equal(saleRes.status, 200);
    const saleId = saleRes.json.order.id;

    // 3. Confirmar pedido a estado 'sale'
    const confRes = await req(`/api/sales/${saleId}/action`, 'POST', { action: 'confirm' });
    assert.equal(confRes.status, 200);
    assert.equal(confRes.json.order.state, 'sale');

    // 4. Intentar cambiar cliente en pedido confirmado debe ser rechazado
    const changePartner = await req('/api/sales', 'POST', {
      id: saleId,
      partner_id: 1,
      lines: [{ description: 'Perfil 744 Aluminio', quantity: 10, price_unit: 80000, tax_rate: 19 }]
    });
    assert.equal(changePartner.status, 400);
    assert.match(changePartner.json.error, /no se puede modificar el cliente ni los productos/i);

    // 5. Intentar cambiar productos / líneas en pedido confirmado debe ser rechazado
    const changeLines = await req('/api/sales', 'POST', {
      id: saleId,
      partner_id: partnerId,
      lines: [{ description: 'Perfil 744 Modificado', quantity: 20, price_unit: 80000, tax_rate: 19 }]
    });
    assert.equal(changeLines.status, 400);
    assert.match(changeLines.json.error, /no se puede modificar el cliente ni los productos/i);
  });

  it('prevents multi-click duplication, ignores no-change saves, and guards chatter from duplicate entries', async () => {
    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');

    // 1. Verify frontend guards and action locks in app.js
    assert.ok(jsText.includes('withActionLock'), 'app.js must implement withActionLock');
    assert.ok(jsText.includes('hasSaleDraftChanged'), 'app.js must implement hasSaleDraftChanged');
    assert.ok(jsText.includes('hasMoveDraftChanged'), 'app.js must implement hasMoveDraftChanged');
    assert.ok(jsText.includes('hasExpenseDraftChanged'), 'app.js must implement hasExpenseDraftChanged');
    assert.ok(jsText.includes('hasContactDraftChanged'), 'app.js must implement hasContactDraftChanged');

    // 2. Verify withActionLock wrapped around major buttons
    assert.ok(jsText.includes('withActionLock(btnSaveSale'), 'btnSaveSale must be guarded with withActionLock');
    assert.ok(jsText.includes('withActionLock(btnSendSaleWa'), 'btnSendSaleWhatsApp must be guarded with withActionLock');
    assert.ok(jsText.includes('withActionLock(btnSaveDraft'), 'btnSaveDraftMove must be guarded with withActionLock');
    assert.ok(jsText.includes('withActionLock(btnSavePost'), 'btnSaveAndPostMove must be guarded with withActionLock');
    assert.ok(jsText.includes('withActionLock(btnSaveContactEl'), 'btnSaveContact must be guarded with withActionLock');
    assert.ok(jsText.includes('withActionLock(saveBtn'), 'btnSaveExpense must be guarded with withActionLock');
    assert.ok(jsText.includes('withActionLock(btnSave'), 'btnSaveSettings must be guarded with withActionLock');

    // 3. Create a test sale order
    const partnerRes = await req('/api/contacts', 'POST', { name: 'Cliente Multi-Click Test' });
    assert.equal(partnerRes.status, 200);

    const initialOrder = await req('/api/sales', 'POST', {
      partner_id: partnerRes.json.contact.id,
      payment_term: 'immediate',
      notes: 'Nota original',
      lines: [
        { product_id: 1, description: 'Perfil 1', quantity: 2, price_unit: 10000, discount: 0, tax_rate: 19 }
      ]
    });
    assert.equal(initialOrder.status, 200);
    const initialNoteCount = (initialOrder.json.order.notes_history || []).length;

    // 4. Send 3 identical updates to the order (simulating repeated clicks on Save without editing)
    const payloadSame = {
      id: initialOrder.json.order.id,
      partner_id: partnerRes.json.contact.id,
      payment_term: 'immediate',
      notes: 'Nota original',
      lines: [
        { product_id: 1, description: 'Perfil 1', quantity: 2, price_unit: 10000, discount: 0, tax_rate: 19 }
      ]
    };

    const rep1 = await req('/api/sales', 'POST', payloadSame);
    assert.equal(rep1.status, 200);
    assert.equal((rep1.json.order.notes_history || []).length, initialNoteCount, 'Repeated save without changes must not add chatter note');

    const rep2 = await req('/api/sales', 'POST', payloadSame);
    assert.equal(rep2.status, 200);
    assert.equal((rep2.json.order.notes_history || []).length, initialNoteCount, 'Repeated save without changes must not add chatter note');

    // 5. Test Chatter note deduplication on rapid identical messages
    const note1 = await req('/api/chatter', 'POST', {
      model: 'sales',
      id: initialOrder.json.order.id,
      text: 'Nota de seguimiento repetida'
    });
    assert.equal(note1.status, 200);
    const chatterList = note1.json.record.chatter || [];
    assert.ok(chatterList.length >= 1, 'Chatter list should have at least 1 note');
    const countBefore = chatterList.length;

    const note2 = await req('/api/chatter', 'POST', {
      model: 'sales',
      id: initialOrder.json.order.id,
      text: 'Nota de seguimiento repetida'
    });
    assert.equal(note2.status, 200);
    assert.equal((note2.json.record.chatter || []).length, countBefore, 'Identical consecutive chatter note within the same minute must be ignored');
  });

  it('verifies modular JS and CSS architecture, HTTP module delivery, and cross-module runtime execution', async () => {
    const vm = require('vm');
    const jsModulesDir = path.join(__dirname, '..', 'assets', 'js', 'modules');
    const cssModulesDir = path.join(__dirname, '..', 'assets', 'css', 'modules');

    const jsModuleFiles = fs.readdirSync(jsModulesDir).filter((f) => f.endsWith('.js')).sort();
    const cssModuleFiles = fs.readdirSync(cssModulesDir).filter((f) => f.endsWith('.css')).sort();

    assert.ok(jsModuleFiles.length >= 14, 'Should have modular JS files in assets/js/modules/');
    assert.ok(cssModuleFiles.length >= 10, 'Should have modular CSS files in assets/css/modules/');

    // Verify raw entrypoint files are modularized (not monolithic)
    const rawAppJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    const rawOdooCss = origReadFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8');
    assert.ok(rawAppJs.split(/\r?\n/).length <= 200, 'Raw assets/js/app.js entrypoint must be <= 200 lines');
    assert.ok(rawOdooCss.split(/\r?\n/).length <= 25, 'Raw assets/css/odoo20.css entrypoint must be <= 25 lines');

    // Verify every CSS and JS module is served over HTTP with status 200 and stays under 900 lines
    for (const cssFile of cssModuleFiles) {
      const res = await fetch(`${baseUrl}/assets/css/modules/${cssFile}`);
      assert.equal(res.status, 200, `CSS module ${cssFile} should be served with 200`);
      const text = await res.text();
      assert.ok(text.length > 100, `CSS module ${cssFile} should not be empty`);
      assert.ok(text.split(/\r?\n/).length < 900, `CSS module ${cssFile} should be < 900 lines`);
      assert.ok(rawOdooCss.includes(`./modules/${cssFile}`), `odoo20.css must @import ${cssFile}`);
    }

    for (const jsFile of jsModuleFiles) {
      const res = await fetch(`${baseUrl}/assets/js/modules/${jsFile}`);
      assert.equal(res.status, 200, `JS module ${jsFile} should be served with 200`);
      const text = await res.text();
      assert.ok(text.length > 100, `JS module ${jsFile} should not be empty`);
      assert.ok(text.split(/\r?\n/).length < 900, `JS module ${jsFile} should be < 900 lines`);
    }

    // Verify index.html references all 14 JS module scripts in order before app.js
    const htmlRes = await fetch(`${baseUrl}/`);
    const htmlText = await htmlRes.text();
    let lastPos = -1;
    for (const jsFile of jsModuleFiles) {
      const pos = htmlText.indexOf(`/assets/js/modules/${jsFile}`);
      assert.ok(pos > lastPos, `index.html must include ${jsFile} in ascending module order`);
      lastPos = pos;
    }
    assert.ok(htmlText.indexOf('/assets/js/app.js') > lastPos, 'index.html must load /assets/js/app.js after all 14 modules');

    // Execute all 14 JS modules + raw app.js sequentially in a shared VM browser-like context
    const elements = {};
    function makeEl(id) {
      if (!elements[id]) {
        elements[id] = {
          id,
          value: '',
          textContent: '',
          innerHTML: '',
          style: {},
          dataset: {},
          classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
          addEventListener: () => {},
          querySelector: () => makeEl('sub'),
          querySelectorAll: () => [],
          setAttribute: () => {},
          getAttribute: () => null,
          close: () => {},
          showModal: () => {},
          focus: () => {}
        };
      }
      return elements[id];
    }

    const bootstrapRes = await fetch(`${baseUrl}/api/bootstrap`, { headers: { Authorization: `Bearer ${authToken}` } });
    const bootstrapJson = await bootstrapRes.json();

    const sandbox = {
      window: {},
      HTMLDialogElement: { prototype: { closedBy: true } },
      document: {
        addEventListener: () => {},
        getElementById: (id) => makeEl(id),
        querySelector: () => makeEl('qs'),
        querySelectorAll: () => [],
        createElement: (tag) => makeEl(tag),
        documentElement: { setAttribute: () => {}, getAttribute: () => 'dark' }
      },
      localStorage: { getItem: () => null, setItem: () => {} },
      fetch: async () => ({
        ok: true,
        status: 200,
        json: async () => bootstrapJson
      }),
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      Intl,
      Number,
      String,
      Boolean,
      Array,
      Object,
      Math,
      Date,
      RegExp,
      Set,
      Map,
      Promise,
      Error
    };
    sandbox.window = sandbox;
    const ctx = vm.createContext(sandbox);

    for (const jsFile of jsModuleFiles) {
      const code = origReadFileSync(path.join(jsModulesDir, jsFile), 'utf8');
      new vm.Script(code, { filename: jsFile }).runInContext(ctx);
    }
    new vm.Script(rawAppJs, { filename: 'app.js' }).runInContext(ctx);

    // Run init() and exercise all 5 modules (list, kanban, form) + submenus + command palette
    const checkResult = await new vm.Script(`
      (async () => {
        await init();
        const renderedViews = [];
        for (const app of ['contacts', 'expenses', 'sales', 'accounting', 'settings']) {
          openApp(app);
          renderedViews.push(app + ':list:' + document.getElementById('moduleContent').innerHTML.length);
          state.viewType = 'kanban';
          renderModuleWorkspace();
          renderedViews.push(app + ':kanban:' + document.getElementById('moduleContent').innerHTML.length);
          state.viewType = 'form';
          state.activeRecordId = 1;
          renderModuleWorkspace();
          renderedViews.push(app + ':form1:' + document.getElementById('moduleContent').innerHTML.length);
          state.viewType = 'form';
          state.activeRecordId = 'new';
          renderModuleWorkspace();
          renderedViews.push(app + ':formNew:' + document.getElementById('moduleContent').innerHTML.length);
        }
        openApp('sales', { submenu: 'products' });
        state.viewType = 'kanban'; renderModuleWorkspace();
        state.viewType = 'form'; state.activeRecordId = 1; renderModuleWorkspace();
        state.viewType = 'form'; state.activeRecordId = 'new'; renderModuleWorkspace();
        for (const sub of ['dashboard', 'out_invoice', 'in_invoice', 'payments']) {
          openApp('accounting', { submenu: sub });
        }
        openCommandPalette();
        renderCommandPaletteResults('S00001');
        return {
          hasState: typeof state === 'object' && Array.isArray(APPS) && (APPS.length === 5 || APPS.length === 6),
          renderedCount: renderedViews.length,
          allNonEmpty: renderedViews.every((v) => Number(v.split(':')[2]) > 50),
          escWorks: esc('<script>"test"</script>') === '&lt;script&gt;&quot;test&quot;&lt;/script&gt;',
          escapeHtmlAlias: typeof escapeHtml === 'function' && escapeHtml('&') === '&amp;',
          zeroWords: numberToWordsSpanish(0),
          negWords: numberToWordsSpanish(-1500),
          moneyZero: formatMoney(0),
          svgBalance: generateMonthBalanceSvg({ inflow: 100000, outflow: 40000, net: 60000, margin_pct: 60 }).includes('<svg'),
          svgDonutEmpty: generateDonutSvg([], 'Total', 'Sin movimientos').includes('Sin movimientos'),
          svgDonutPopulated: generateDonutSvg([{ name: 'Nequi', amount: 100000, percentage: 100 }], 'Total', 'Sin movimientos').includes('<svg'),
          svgFlowDonut: generateFlowDistributionDonutSvg({ collected_revenue: 100000, receivables_residual: 50000, expenses_paid_total: 40000 }).includes('#10b981')
        };
      })()
    `).runInContext(ctx);

    assert.equal(checkResult.hasState, true);
    assert.equal(checkResult.renderedCount, 20);
    assert.equal(checkResult.allNonEmpty, true);
    assert.equal(checkResult.escWorks, true);
    assert.equal(checkResult.escapeHtmlAlias, true);
    assert.equal(checkResult.zeroWords, 'CERO PESOS M/CTE');
    assert.ok(checkResult.negWords.includes('MENOS'));
    assert.equal(checkResult.svgBalance, true);
    assert.equal(checkResult.svgDonutEmpty, true);
    assert.equal(checkResult.svgDonutPopulated, true);
    assert.equal(checkResult.svgFlowDonut, true);
  });

  it('Auth & Login: validates creative 3D glassmorphic login screen, logo/banner branding, and authentication endpoint', async () => {
    // 1. Verify /api/auth/login endpoint (success & strict validation)
    const loginRes = await req('/api/auth/login', 'POST', { email: 'chappdevm@gmail.com', password: 'secretpassword' });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.json.ok, true);
    assert.equal(loginRes.json.user.email, 'chappdevm@gmail.com');
    assert.ok(loginRes.json.token.startsWith('chapp_session_'));

    // Reject unknown user
    const unknownRes = await req('/api/auth/login', 'POST', { email: 'inexistente@example.com', password: '123' });
    assert.equal(unknownRes.status, 401);
    assert.equal(unknownRes.json.ok, false);
    assert.ok(unknownRes.json.error.includes('no existe'));

    // Reject wrong password
    const wrongPassRes = await req('/api/auth/login', 'POST', { email: 'chappdevm@gmail.com', password: 'wrongpassword' });
    assert.equal(wrongPassRes.status, 401);
    assert.equal(wrongPassRes.json.ok, false);
    assert.ok(wrongPassRes.json.error.includes('Contraseña incorrecta'));

    // Reject missing password
    const emptyPassRes = await req('/api/auth/login', 'POST', { email: 'chappdevm@gmail.com', password: '' });
    assert.equal(emptyPassRes.status, 400);
    assert.equal(emptyPassRes.json.ok, false);
    assert.ok(emptyPassRes.json.error.includes('ingrese su contraseña'));

    // 2. Verify HTML and CSS contracts for 3D glassmorphic login
    const htmlText = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const cssText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8');
    const authJsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '16-auth.js'), 'utf8');

    assert.ok(htmlText.includes('id="loginView"'), 'HTML must include loginView section');
    assert.ok(htmlText.includes('id="btnNavLogout"'), 'HTML must include btnNavLogout button');
    assert.ok(cssText.includes('.o_login_view'), 'CSS must include .o_login_view');
    assert.ok(cssText.includes('.o_login_card'), 'CSS must include .o_login_card');
    assert.ok(cssText.includes('backdrop-filter: blur(28px)'), 'CSS must include glassmorphic backdrop-filter');
    assert.ok(authJsText.includes('/assets/icons/logo.png'), 'Login must include logo.png');
    assert.ok(authJsText.includes('/assets/icons/nombreyslogan.png') || authJsText.includes('/assets/icons/brand-banner.png'), 'Login must include brand image');
    assert.ok(authJsText.includes('o_shape_torus'), 'Login must render 3D torus shape');
    assert.ok(authJsText.includes('o_shape_spiral'), 'Login must render 3D spiral shape');
    assert.ok(authJsText.includes('o_shape_zigzag'), 'Login must render 3D zigzag shape');
  });

  it('Insumos vs Productos & No Summarization: saves expense invoice insumos in Inventory separately and keeps finished sales products in Sales', async () => {
    // 1. Create a finished Sales Product in Ventas -> Productos
    const saleProdRes = await req('/api/products', 'POST', {
      name: 'Ventana Corrediza Monumental Acústica',
      default_code: 'PRD-VENT-900',
      uom: 'Metro Cuadrado',
      list_price: 680000,
      tax_rate: 19,
      can_be_sold: true,
      can_be_expensed: false,
      is_insumo: false
    });
    assert.equal(saleProdRes.status, 200);
    assert.equal(saleProdRes.json.product.is_insumo, false);
    assert.equal(saleProdRes.json.product.can_be_sold, true);
    assert.equal(saleProdRes.json.product.can_be_expensed, false);

    // 2. Register an Expense Invoice with 3 distinct Insumos
    const expRes = await req('/api/expenses', 'POST', {
      name: 'Compra Factura FE-8841 Aluminios del Valle',
      partner_name: 'Aluminios del Valle S.A.S.',
      supplier_vat: '900555111-2',
      receipt_ref: 'FE-8841',
      date: '2026-10-30',
      total_amount: 950000,
      items: [
        {
          id: 1,
          description: 'Perfil Aluminio Jamba 5020',
          quantity: 10,
          price_unit: 45000,
          tax_rate: 0,
          tax_amount: 0,
          subtotal: 450000,
          total: 450000
        },
        {
          id: 2,
          description: 'Vidrio Templado Incoloro 6mm',
          quantity: 4,
          price_unit: 100000,
          tax_rate: 0,
          tax_amount: 0,
          subtotal: 400000,
          total: 400000
        },
        {
          id: 3,
          description: 'Empaque EPDM Burbuja Rollo',
          quantity: 2,
          price_unit: 50000,
          tax_rate: 0,
          tax_amount: 0,
          subtotal: 100000,
          total: 100000
        }
      ]
    });
    assert.equal(expRes.status, 200);
    const savedExp = expRes.json.expense;
    assert.equal(savedExp.items.length, 3, 'Expense invoice must preserve all 3 individual insumos without summarizing');
    assert.equal(savedExp.items[0].description, 'Perfil Aluminio Jamba 5020');
    assert.equal(savedExp.items[1].description, 'Vidrio Templado Incoloro 6mm');
    assert.equal(savedExp.items[2].description, 'Empaque EPDM Burbuja Rollo');
    assert.ok(savedExp.items[0].product_id, 'Insumo 1 must have a linked product_id');
    assert.ok(savedExp.items[1].product_id, 'Insumo 2 must have a linked product_id');
    assert.ok(savedExp.items[2].product_id, 'Insumo 3 must have a linked product_id');

    // Verify the linked supplier bill in Contabilidad also keeps all 3 individual lines
    const linkedBill = expRes.json.state.accounting.moves.find((m) => Number(m.id) === Number(savedExp.move_id));
    assert.ok(linkedBill, 'Supplier bill must be created');
    assert.equal(linkedBill.lines.length, 3, 'Supplier bill must preserve all 3 insumo lines');

    // 3. Verify GET /api/inventory returns Insumos (including the 3 purchased insumos) and excludes the finished Sales Product
    const invRes = await req('/api/inventory');
    assert.equal(invRes.status, 200);
    const invInsumos = invRes.json.products;
    assert.ok(invInsumos.some((p) => p.name === 'Perfil Aluminio Jamba 5020' && p.qty_available === 10 && p.is_insumo === true && p.can_be_sold === false));
    assert.ok(invInsumos.some((p) => p.name === 'Vidrio Templado Incoloro 6mm' && p.qty_available === 4 && p.is_insumo === true && p.can_be_sold === false));
    assert.ok(invInsumos.some((p) => p.name === 'Empaque EPDM Burbuja Rollo' && p.qty_available === 2 && p.is_insumo === true && p.can_be_sold === false));
    assert.ok(
      !invInsumos.some((p) => p.name === 'Ventana Corrediza Monumental Acústica'),
      'Finished sales product must NOT appear in Inventory of Insumos'
    );

    // 4. Verify store.getSaleProducts() contains the finished sales product and excludes the insumos
    const { ERPStore } = require('../server/store');
    const reloadedStore = new ERPStore(tempDbPath, { useSupabase: false });
    const saleProducts = reloadedStore.getSaleProducts();
    const reloadedExp = reloadedStore.data.expenses.find((e) => Number(e.id) === Number(savedExp.id));
    assert.equal(reloadedExp.items.length, 3, 'Reloaded expense must still have all 3 separate insumos');
    assert.ok(saleProducts.some((p) => p.name === 'Ventana Corrediza Monumental Acústica'));
    assert.ok(!saleProducts.some((p) => p.name === 'Perfil Aluminio Jamba 5020'), 'Insumo must NOT appear in Sales Products');
    assert.ok(!saleProducts.some((p) => p.name === 'Vidrio Templado Incoloro 6mm'), 'Insumo must NOT appear in Sales Products');
    assert.ok(!saleProducts.some((p) => p.name === 'Empaque EPDM Burbuja Rollo'), 'Insumo must NOT appear in Sales Products');
  });

  it('Verifies Inventory unit summing without duplicates, Valor Unitario & Valoración Total with IVA, Scanned Invoice Photo in Chatter, and Single-Input Supplier Combobox', async () => {
    // 1. Create a Customer-only contact and a Supplier contact
    const custRes = await req('/api/contacts', 'POST', {
      name: 'Cliente Exclusivo Residencial',
      vat: '1088999111',
      customer_rank: 1,
      supplier_rank: 0,
      category_ids: ['Cliente']
    });
    assert.equal(custRes.status, 200);

    const suppRes = await req('/api/contacts', 'POST', {
      name: 'Aluminios y Vidrios El Dorado SAS',
      vat: '901555777-8',
      customer_rank: 0,
      supplier_rank: 1,
      category_ids: ['Proveedor']
    });
    assert.equal(suppRes.status, 200);
    const supplier = suppRes.json.contact;

    // 2. Register first expense with scanned invoice photo (receipt_image) and IVA 19% on insumo
    // Insumo: "Silicona Estructural Negra" -> 5 units * $20,000 = $100,000 + 19% IVA ($19,000) = $119,000 total
    const fakePhoto1 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=';
    const exp1Res = await req('/api/expenses', 'POST', {
      name: 'Compra Siliconas Estructurales',
      partner_id: supplier.id,
      partner_name: supplier.name,
      supplier_vat: supplier.vat,
      date: '2026-10-30',
      receipt_ref: 'FE-8801',
      total_amount: 119000,
      receipt_image: fakePhoto1,
      items: [
        {
          id: 1,
          description: 'Silicona Estructural Negra',
          quantity: 5,
          price_unit: 20000,
          tax_rate: 19,
          tax_amount: 19000,
          subtotal: 100000,
          total: 119000
        }
      ]
    });
    assert.equal(exp1Res.status, 200);
    const exp1 = exp1Res.json.expense;

    // Verify requirement 2: Scanned invoice photo is saved as attachment AND registered in Chatter
    assert.equal(exp1.receipt_image, fakePhoto1, 'Expense must persist receipt_image');
    assert.ok(Array.isArray(exp1.attachments) && exp1.attachments.length >= 1, 'Expense must store photo in attachments array');
    assert.equal(exp1.attachments[0].data, fakePhoto1, 'Attachment data must match scanned photo');
    assert.ok(
      exp1.chatter.some((m) => m.attachment === fakePhoto1 && m.text.includes('Foto de la factura')),
      'Chatter must have a registered message containing the scanned invoice photo attachment'
    );

    // Verify requirement 1 (first entry): Insumo created with qty_available = 5, Valor Unitario = 20000, Valoración Total = 119000 (with IVA applied)
    let invRes = await req('/api/inventory');
    let siliconas = invRes.json.products.filter((p) => p.name.toLowerCase().includes('silicona estructural negra'));
    assert.equal(siliconas.length, 1, 'Must create exactly 1 insumo record for Silicona Estructural Negra');
    assert.equal(siliconas[0].qty_available, 5, 'Initial stock must be 5 units');
    assert.equal(siliconas[0].standard_price, 23800, 'Valor Unitario (standard_price) must equal weighted average (119000 / 5 = 23800)');
    assert.equal(siliconas[0].stock_value, 119000, 'Valoración Total (stock_value) must take line total with IVA applied (119000)');

    // 3. Register second expense with same insumo (plural/case variation: "Siliconas Estructurales Negras")
    // 3 units * $22,000 = $66,000 + 19% IVA ($12,540) = $78,540 total
    const exp2Res = await req('/api/expenses', 'POST', {
      name: 'Reposición Silicona Negra',
      partner_id: supplier.id,
      partner_name: supplier.name,
      supplier_vat: supplier.vat,
      date: '2026-10-30',
      receipt_ref: 'FE-8802',
      total_amount: 78540,
      items: [
        {
          id: 1,
          description: 'Siliconas Estructurales Negras',
          quantity: 3,
          price_unit: 22000,
          tax_rate: 19,
          tax_amount: 12540,
          subtotal: 66000,
          total: 78540
        }
      ]
    });
    assert.equal(exp2Res.status, 200);

    // Verify requirement 1 (second entry): Recognizes existing insumo without creating duplicate, sums units (5 + 3 = 8), updates Valor Unitario (22000), and sums Valoración Total with IVA (119000 + 78540 = 197540)
    invRes = await req('/api/inventory');
    siliconas = invRes.json.products.filter((p) => p.name.toLowerCase().includes('silicona'));
    assert.equal(siliconas.length, 1, 'Must NOT duplicate existing insumo even with singular/plural variation');
    assert.equal(siliconas[0].qty_available, 8, 'Units must be summed (5 + 3 = 8)');
    assert.equal(siliconas[0].standard_price, 24692.5, 'Valor Unitario must equal weighted average (197540 / 8 = 24692.5)');
    assert.equal(siliconas[0].stock_value, 197540, 'Valoración Total must equal sum of expense line totals with IVA (119000 + 78540 = 197540)');

    // 4. Verify UI contracts in 15-inventory.js, 14-settings-chatter.js, and 05-expenses.js
    const invJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '15-inventory.js'), 'utf8');
    assert.ok(invJs.includes('Valor Unitario'), '15-inventory.js must display Valor Unitario');
    assert.ok(!invJs.includes('Costo Promedio'), '15-inventory.js must not display Costo Promedio');
    assert.ok(invJs.includes('Valoración Total'), '15-inventory.js must display Valoración Total');

    const chatterJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '14-settings-chatter.js'), 'utf8');
    assert.ok(chatterJs.includes('o_chatter_attachments_box'), '14-settings-chatter.js must render attachment box');
    assert.ok(chatterJs.includes('o_chatter_msg_attachment'), '14-settings-chatter.js must render inline chatter photo attachment');

    const expJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '05-expenses.js'), 'utf8');
    assert.ok(expJs.includes('fExpSupplierCombobox'), '05-expenses.js must use single unified supplier combobox');
    assert.ok(expJs.includes('fExpSupplierDropdown'), '05-expenses.js must render live supplier dropdown');
    assert.ok(expJs.includes('o_supplier_create_option'), '05-expenses.js must offer option to create new supplier when no match exists');
    assert.ok(expJs.includes('getSupplierContactsList'), '05-expenses.js must filter only suppliers via getSupplierContactsList');
    assert.ok(!expJs.includes('#1e293b'), 'Supplier dropdown must not hardcode dark #1e293b background that breaks Light theme readability');
    assert.ok(expJs.includes('var(--o-view-bg') && expJs.includes('var(--o-text-main'), 'Supplier dropdown must use theme-adaptive --o-view-bg and --o-text-main variables');
  });

  it('Module 3 (Ventas a Plazos & Plan de Facturas): genera pestaña Plan de Facturas mes a mes según el plazo con fechas, cuotas diferidas y saldos', async () => {
    const contactRes = await req('/api/contacts', 'POST', {
      name: 'Inmobiliaria Plazos SAS',
      vat: '901.777.888-1',
      payment_term: '90 Días',
      is_company: true
    });
    assert.equal(contactRes.status, 200);
    const pid = contactRes.json.contact.id;

    // 1. Crear venta a plazos de 90 Días (3 Meses / 3 Cuotas) por $ 3.000.000
    const salePlazosRes = await req('/api/sales', 'POST', {
      partner_id: pid,
      date_order: '2026-11-03',
      payment_term: '90 Días',
      lines: [
        {
          product_id: 1,
          name: 'Cerramiento en Aluminio y Vidrio Templado',
          measure: 1,
          quantity: 3,
          price_unit: 1000000,
          discount: 0,
          tax_rate: 0
        }
      ]
    });
    assert.equal(salePlazosRes.status, 200);
    const orderPlazos = salePlazosRes.json.order;
    assert.equal(orderPlazos.amount_total, 3000000);
    assert.ok(Array.isArray(orderPlazos.installment_plan), 'Order must include installment_plan array');
    assert.equal(orderPlazos.installment_plan.length, 3, '90 Días must generate 3 monthly installments');

    assert.equal(orderPlazos.installment_plan[0].installment_number, 1);
    assert.equal(orderPlazos.installment_plan[0].due_date, '2026-12-03');
    assert.equal(orderPlazos.installment_plan[0].amount, 1000000);
    assert.equal(orderPlazos.installment_plan[0].balance_after, 2000000);
    assert.equal(orderPlazos.installment_plan[0].status, 'pending');

    assert.equal(orderPlazos.installment_plan[1].installment_number, 2);
    assert.equal(orderPlazos.installment_plan[1].due_date, '2027-01-03');
    assert.equal(orderPlazos.installment_plan[1].amount, 1000000);
    assert.equal(orderPlazos.installment_plan[1].balance_after, 1000000);

    assert.equal(orderPlazos.installment_plan[2].installment_number, 3);
    assert.equal(orderPlazos.installment_plan[2].due_date, '2027-02-03');
    assert.equal(orderPlazos.installment_plan[2].amount, 1000000);
    assert.equal(orderPlazos.installment_plan[2].balance_after, 0);

    // 2. Confirmar pedido y facturar primera cuota de $ 1.000.000
    const confRes = await req(`/api/sales/${orderPlazos.id}/action`, 'POST', { action: 'confirm' });
    assert.equal(confRes.status, 200);

    const inv1Res = await req(`/api/sales/${orderPlazos.id}/action`, 'POST', {
      action: 'create_invoice',
      amount: 1000000
    });
    assert.equal(inv1Res.status, 200);
    assert.equal(inv1Res.json.invoice.invoice_date_due, '2026-12-03', 'First installment invoice must take scheduled due date 2026-12-03');
    assert.equal(inv1Res.json.order.installment_plan[0].status, 'invoiced');
    assert.equal(inv1Res.json.order.installment_plan[0].invoice_name, inv1Res.json.invoice.name);
    assert.equal(inv1Res.json.order.installment_plan[1].status, 'pending');

    // 3. Crear venta de Contado y verificar que no genera cuotas diferidas
    const saleContadoRes = await req('/api/sales', 'POST', {
      partner_id: pid,
      date_order: '2026-11-03',
      payment_term: 'Contado',
      lines: [
        {
          product_id: 1,
          name: 'Servicio de Mantenimiento',
          measure: 1,
          quantity: 1,
          price_unit: 500000,
          discount: 0,
          tax_rate: 0
        }
      ]
    });
    assert.equal(saleContadoRes.status, 200);
    assert.equal(saleContadoRes.json.order.installment_plan.length, 0, 'Contado sale must have empty installment_plan');

    // 4. Verificar contratos de UI para la pestaña Plan de Facturas al lado de Líneas del Pedido
    const salesFormJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '10-sales-form.js'), 'utf8');
    const salesViewsJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '06-sales-views.js'), 'utf8');
    assert.ok(salesFormJs.includes('id="tabBtnSaleInvoicePlan"'), '10-sales-form.js must render tabBtnSaleInvoicePlan');
    assert.ok(salesFormJs.includes('Plan de Facturas'), '10-sales-form.js must label the tab Plan de Facturas');
    assert.ok(salesFormJs.includes('id="saleTabInvoicePlanPanel"'), '10-sales-form.js must render saleTabInvoicePlanPanel');
    assert.ok(salesViewsJs.includes('buildSaleInstallmentPlan'), '06-sales-views.js must define buildSaleInstallmentPlan');
    assert.ok(salesViewsJs.includes('renderSaleInstallmentPlanHtml'), '06-sales-views.js must define renderSaleInstallmentPlanHtml');
    assert.ok(salesViewsJs.includes('id="saleInvoicePlanTable"'), '06-sales-views.js must render saleInvoicePlanTable');
  });

  it('Flujo Completo de Factura y Pagos: ciclo de vida de estados (borrador -> publicada -> parcial -> pagada), registro de pagos y sincronización visual del plan de cuotas', async () => {
    // 1. Crear cliente y orden de venta con plazos a 60 Días (2 cuotas)
    const partnerRes = await req('/api/contacts', 'POST', {
      name: 'Constructora Flujo Completo S.A.S.',
      vat: '901999888-1',
      city: 'Pereira'
    });
    assert.equal(partnerRes.status, 200);
    const pid = partnerRes.json.contact.id;

    const orderRes = await req('/api/sales', 'POST', {
      partner_id: pid,
      date_order: '2026-11-03',
      payment_term: '60 Días',
      lines: [
        {
          product_id: 1,
          name: 'Ventanas y Puertas Serie 744',
          measure: 1,
          quantity: 2,
          price_unit: 1000000,
          discount: 0,
          tax_rate: 19
        }
      ]
    });
    assert.equal(orderRes.status, 200);
    const order = orderRes.json.order;
    assert.equal(order.amount_total, 2380000);
    assert.equal(order.installment_plan.length, 2);
    assert.equal(order.installment_plan[0].amount, 1190000);
    assert.equal(order.installment_plan[1].amount, 1190000);
    assert.equal(order.installment_plan[0].status, 'pending');

    // Confirmar orden
    const confRes = await req(`/api/sales/${order.id}/action`, 'POST', { action: 'confirm' });
    assert.equal(confRes.status, 200);
    assert.equal(confRes.json.order.state, 'sale');

    // 2. Facturar Cuota #1
    const inv1Res = await req(`/api/sales/${order.id}/action`, 'POST', {
      action: 'create_invoice',
      amount: 1190000,
      due_date: '2026-12-03'
    });
    assert.equal(inv1Res.status, 200);
    const inv1 = inv1Res.json.invoice;
    assert.equal(inv1.state, 'posted', 'Factura debe nacer en estado publicada');
    assert.equal(inv1.payment_state, 'not_paid', 'Estado de pago inicial debe ser not_paid');
    assert.equal(inv1.amount_residual, 1190000);

    // Verificar que el plan de cuotas de la orden refleja cuota 1 facturada
    const updatedPlan1 = inv1Res.json.order.installment_plan;
    assert.equal(updatedPlan1[0].status, 'invoiced');
    assert.equal(updatedPlan1[0].invoice_id, inv1.id);
    assert.equal(updatedPlan1[0].payment_state, 'not_paid');
    assert.equal(updatedPlan1[0].amount_residual, 1190000);
    assert.equal(updatedPlan1[1].status, 'pending');

    // 3. Registrar Pago Parcial sobre Cuota #1 ($ 500.000)
    const payPartRes = await req(`/api/accounting/moves/${inv1.id}/action`, 'POST', {
      action: 'register_payment',
      amount: 500000,
      journal_code: 'BNK1',
      date: '2026-11-10',
      ref: 'Abono parcial cuota 1'
    });
    assert.equal(payPartRes.status, 200);
    const inv1AfterPart = payPartRes.json.move;
    assert.equal(inv1AfterPart.payment_state, 'partial', 'Estado de pago debe cambiar a partial');
    assert.equal(inv1AfterPart.amount_residual, 690000);
    assert.equal(inv1AfterPart.payments_history.length, 1);
    assert.equal(inv1AfterPart.payments_history[0].amount, 500000);

    // Verificar sincronización del plan en la orden de venta vinculada
    const freshOrder1 = (payPartRes.json.state.sales || []).find((s) => s.id === order.id);
    assert.ok(freshOrder1, 'Venta vinculada debe estar presente en el estado');
    assert.equal(freshOrder1.installment_plan[0].status, 'partial', 'Cuota 1 debe reflejar status partial');
    assert.equal(freshOrder1.installment_plan[0].payment_state, 'partial');
    assert.equal(freshOrder1.installment_plan[0].amount_residual, 690000);

    // 4. Registrar Pago Restante sobre Cuota #1 ($ 690.000)
    const payFullRes = await req(`/api/accounting/moves/${inv1.id}/action`, 'POST', {
      action: 'register_payment',
      amount: 690000,
      journal_code: 'BNK1',
      date: '2026-11-20',
      ref: 'Liquidación cuota 1'
    });
    assert.equal(payFullRes.status, 200);
    const inv1AfterFull = payFullRes.json.move;
    assert.equal(inv1AfterFull.payment_state, 'paid', 'Estado de pago debe cambiar a paid');
    assert.equal(inv1AfterFull.amount_residual, 0);

    const freshOrder2 = (payFullRes.json.state.sales || []).find((s) => s.id === order.id);
    assert.equal(freshOrder2.installment_plan[0].status, 'paid', 'Cuota 1 debe reflejar status paid');
    assert.equal(freshOrder2.installment_plan[0].payment_state, 'paid');
    assert.equal(freshOrder2.installment_plan[0].amount_residual, 0);

    // 5. Facturar Cuota #2 restante ($ 1.190.000)
    const inv2Res = await req(`/api/sales/${order.id}/action`, 'POST', {
      action: 'create_invoice',
      amount: 1190000,
      due_date: '2027-01-03'
    });
    assert.equal(inv2Res.status, 200);
    assert.equal(inv2Res.json.order.invoice_status, 'invoiced', 'Orden debe pasar a estado completamente facturada');
    const inv2 = inv2Res.json.invoice;

    // Pagar Cuota #2 totalmente
    const payInv2 = await req(`/api/accounting/moves/${inv2.id}/action`, 'POST', {
      action: 'register_payment',
      amount: 1190000,
      journal_code: 'CSH1',
      date: '2026-12-01'
    });
    assert.equal(payInv2.status, 200);
    assert.equal(payInv2.json.move.payment_state, 'paid');

    const freshOrderFinal = (payInv2.json.state.sales || []).find((s) => s.id === order.id);
    assert.equal(freshOrderFinal.installment_plan[0].status, 'paid');
    assert.equal(freshOrderFinal.installment_plan[1].status, 'paid');

    // 6. Prueba de Restablecer a Borrador: reversión contable completa y limpieza de historial
    const resetRes = await req(`/api/accounting/moves/${inv2.id}/action`, 'POST', { action: 'draft' });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.json.move.state, 'draft');
    assert.equal(resetRes.json.move.payment_state, 'not_paid');
    assert.equal(resetRes.json.move.amount_residual, 1190000);
    assert.equal(resetRes.json.move.payments_history.length, 0, 'Historial de pagos debe quedar limpio al volver a borrador');
    assert.equal(resetRes.json.move.last_payment_date, null);

    const freshOrderReset = (resetRes.json.state.sales || []).find((s) => s.id === order.id);
    assert.equal(freshOrderReset.installment_plan[1].status, 'draft', 'Cuota 2 debe reflejar status draft al restablecerse');

    // 7. Verificación de Contratos de Frontend: métodos globales y botones interactivos
    const acctFormJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '13-accounting-form.js'), 'utf8');
    const acctDashJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '12-accounting-dashboard.js'), 'utf8');
    const salesViewsJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '06-sales-views.js'), 'utf8');
    const salesFormJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '10-sales-form.js'), 'utf8');
    const appJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');

    assert.ok(acctFormJs.includes('window.openPaymentModal = openPaymentModal;'), '13-accounting-form.js must expose window.openPaymentModal');
    assert.ok(acctFormJs.includes('btnGoToOriginDoc'), '13-accounting-form.js must include btnGoToOriginDoc button');
    assert.ok(acctFormJs.includes('btnGoToOrigin.addEventListener'), '13-accounting-form.js must wire event listener for origin doc jump');
    assert.ok(acctFormJs.includes('existing.payments_history'), '13-accounting-form.js must render payments history breakdown');
    assert.ok(acctDashJs.includes("moveState === 'draft'"), '12-accounting-dashboard.js must accurately handle draft state in paymentStateBadge');
    assert.ok(acctDashJs.includes("moveState === 'cancel'"), '12-accounting-dashboard.js must accurately handle cancel state in paymentStateBadge');
    assert.ok(salesViewsJs.includes('btn-pay-sale-invoice'), '06-sales-views.js must provide btn-pay-sale-invoice');
    assert.ok(salesViewsJs.includes('btn-pay-plan-invoice'), '06-sales-views.js must provide btn-pay-plan-invoice');
    assert.ok(salesViewsJs.includes('btn-post-sale-invoice'), '06-sales-views.js must provide btn-post-sale-invoice');
    assert.ok(salesViewsJs.includes('btn-post-plan-invoice'), '06-sales-views.js must provide btn-post-plan-invoice');
    assert.ok(salesFormJs.includes('.btn-pay-sale-invoice, .btn-pay-plan-invoice'), '10-sales-form.js must listen for payment buttons');
    assert.ok(appJs.includes('state.formDraft = null;'), 'app.js must reset formDraft after registering payment');

    // 8. Verificación estricta: CERO emojis en botones de archivos modificados
    const btnEmojiRegex = /<button[\s\S]*?<\/button>/gi;
    const emojiCheck = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    [salesViewsJs, salesFormJs, acctFormJs, acctDashJs].forEach((content) => {
      const btns = content.match(btnEmojiRegex) || [];
      for (const b of btns) {
        assert.ok(!emojiCheck.test(b), `Found forbidden emoji in button: ${b}`);
      }
    });

    // 9. Verificación de límite de líneas: todos los módulos deben mantenerse < 900 líneas
    const modulesDir = path.join(__dirname, '..', 'assets', 'js', 'modules');
    fs.readdirSync(modulesDir).forEach((file) => {
      if (file.endsWith('.js')) {
        const lineCount = fs.readFileSync(path.join(modulesDir, file), 'utf8').split('\n').length;
        assert.ok(lineCount < 900, `Module ${file} has ${lineCount} lines, which exceeds or equals the 900 line limit`);
      }
    });
  });

  it('Module 3 (Ventas & Contratos): Flujo de 4 Estados (Cotización -> Cotización Enviada -> Pedido de Venta -> Entregado), Contrato Físico y Facturación Automática', async () => {
    // 1. Crear cliente y cotización borrador
    const custRes = await req('/api/contacts', 'POST', {
      name: 'Carlos Mendoza Contrato Test',
      vat: '1088234567',
      street: 'Calle 14 # 25-10',
      city: 'Pereira',
      phone: '3119988776',
      payment_term: '30 Días'
    });
    assert.equal(custRes.status, 200);
    const partnerId = custRes.json.contact.id;

    const prodRes = await req('/api/products', 'POST', {
      name: 'Ventana Corrediza 1.20 x 1.00 CH',
      list_price: 380000,
      uom: 'Metro Cuadrado',
      tax_rate: 19
    });
    assert.equal(prodRes.status, 200);
    const prodId = prodRes.json.product.id;

    // Estado 1: draft (Cotización)
    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      payment_term: '30 Días',
      lines: [
        { product_id: prodId, measure: 1.2, quantity: 1, price_unit: 380000, discount: 0, tax_rate: 19 }
      ]
    });
    assert.equal(saleRes.status, 200);
    const saleId = saleRes.json.order.id;
    assert.equal(saleRes.json.order.state, 'draft');
    assert.equal(saleRes.json.order.invoice_ids.length, 0);

    // Estado 2: sent (Cotización Enviada)
    const sendRes = await req(`/api/sales/${saleId}/action`, 'POST', { action: 'send' });
    assert.equal(sendRes.status, 200);
    assert.equal(sendRes.json.order.state, 'sent');
    assert.equal(sendRes.json.order.invoice_ids.length, 0);

    // Estado 3: sale (Pedido de Venta) - Al confirmar NO debe generar factura aún
    const confirmRes = await req(`/api/sales/${saleId}/action`, 'POST', { action: 'confirm' });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.json.order.state, 'sale');
    assert.equal(confirmRes.json.order.invoice_ids.length, 0, 'No debe generar factura al confirmar el pedido');

    // Guardar datos del contrato
    const contractPayload = {
      id: saleId,
      partner_id: partnerId,
      contract_data: {
        residence_neighborhood: 'Las Mercedes Cuba',
        work_address: 'Av 30 de Agosto # 45-12',
        work_neighborhood: 'Centro',
        work_phone: '3157778899',
        codebtor_name: 'Martha Gomez',
        codebtor_vat: '42111222',
        codebtor_phone: '3206665544',
        codebtor_address: 'Mz 10 Casa 20',
        collection_place: 'work',
        install_date: '2026-11-20',
        down_payment_date: '2026-11-10',
        ref_commercial_1: 'Ferretería El Cóndor',
        ref_commercial_phone_1: '3334445566',
        ref_family_1: 'Pedro Mendoza',
        ref_family_phone_1: '3112223344',
        observations: 'Instalar con sellador de alta resistencia'
      }
    };
    const updateRes = await req('/api/sales', 'POST', contractPayload);
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.json.order.contract_data.work_address, 'Av 30 de Agosto # 45-12');
    assert.equal(updateRes.json.order.contract_data.collection_place, 'work');
    assert.equal(updateRes.json.order.contract_data.codebtor_name, 'Martha Gomez');
    assert.equal(updateRes.json.order.invoice_ids.length, 0, 'Sigue sin facturar en estado sale');

    // Estado 4: deliver (Aprobar Contrato y Entregar) -> Genera y contabiliza factura automáticamente
    const deliverRes = await req(`/api/sales/${saleId}/action`, 'POST', { action: 'deliver' });
    assert.equal(deliverRes.status, 200);
    assert.equal(deliverRes.json.order.state, 'delivered');
    assert.equal(deliverRes.json.order.contract_approved, true);
    assert.equal(deliverRes.json.order.invoice_ids.length, 1, 'Debe haber generado exactamente 1 factura');
    assert.ok(deliverRes.json.invoice, 'Respuesta debe retornar la factura generada');
    assert.equal(deliverRes.json.invoice.state, 'posted', 'La factura generada debe estar publicada automáticamente');
    assert.equal(deliverRes.json.invoice.origin, deliverRes.json.order.name);
    assert.equal(deliverRes.json.invoice.amount_total, deliverRes.json.order.amount_total);

    // 2. Verificación de lógica y helpers frontend
    const contractJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '08b-pdf-contract.js'), 'utf8');
    const salesFormJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '10-sales-form.js'), 'utf8');
    const salesViewsJs = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '06-sales-views.js'), 'utf8');
    const contractCss = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'modules', '13-contract-sheet.css'), 'utf8');
    const odooCss = fs.readFileSync(path.join(__dirname, '..', 'assets', 'css', 'odoo20.css'), 'utf8');
    const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

    // Script & CSS imports
    assert.ok(indexHtml.includes('assets/js/modules/08b-pdf-contract.js'), 'index.html debe cargar 08b-pdf-contract.js');
    assert.ok(odooCss.includes('modules/13-contract-sheet.css'), 'odoo20.css debe importar 13-contract-sheet.css');

    // Funciones exportadas
    assert.ok(contractJs.includes('renderContractPdfSheetHtml'), '08b-pdf-contract.js debe exportar renderContractPdfSheetHtml');
    assert.ok(contractJs.includes('downloadContractPdf'), '08b-pdf-contract.js debe exportar downloadContractPdf');
    assert.ok(contractJs.includes('renderSaleContractTabHtml'), '08b-pdf-contract.js debe exportar renderSaleContractTabHtml');
    assert.ok(contractJs.includes('getSaleContractData'), '08b-pdf-contract.js debe exportar getSaleContractData');

    // Contenido del Contrato Físico idéntico
    assert.ok(contractJs.includes('ALUMINIOS C.H.') && contractJs.includes('CALIDAD PARA TU HOGAR'), 'Contrato debe incluir encabezado ALUMINIOS C.H. y CALIDAD PARA TU HOGAR');
    assert.ok(contractJs.includes('MZ 32 CASA 584 LAS MERCEDES CUBA - PEREIRA'), 'Contrato debe incluir dirección Pereira');
    assert.ok(contractJs.includes('3138483191'), 'Contrato debe incluir teléfono 3138483191');
    assert.ok(contractJs.includes('LETRA DE CAMBIO POR $'), 'Contrato debe incluir Letra de Cambio');
    assert.ok(contractJs.includes('ACEPTADA'), 'Contrato debe incluir casilla ACEPTADA');
    assert.ok(contractJs.includes('CEDULA O NIT'), 'Contrato debe incluir casilla CEDULA O NIT');
    assert.ok(contractJs.includes('Firma Cliente'), 'Contrato debe incluir firma de cliente');
    assert.ok(contractJs.includes('Firma Codeudor'), 'Contrato debe incluir firma de codeudor');
    assert.ok(contractJs.includes('Firma Vendedor'), 'Contrato debe incluir firma de vendedor');
    assert.ok(contractJs.includes('Cobrar en el trabajo'), 'Contrato debe incluir opción Cobrar en el trabajo');
    assert.ok(contractJs.includes('En la casa'), 'Contrato debe incluir opción En la casa');
    assert.ok(contractJs.includes('Paga en la oficina'), 'Contrato debe incluir opción Paga en la oficina');

    // Botones dinámicos de WhatsApp y transición en sales-form
    assert.ok(salesFormJs.includes("'Enviar Contrato'"), 'sales-form debe incluir etiqueta Enviar Contrato');
    assert.ok(salesFormJs.includes("'Enviar Factura'"), 'sales-form debe incluir etiqueta Enviar Factura');
    assert.ok(salesFormJs.includes("'Enviar Cotización'"), 'sales-form debe incluir etiqueta Enviar Cotización');
    assert.ok(salesFormJs.includes('btnApproveContractDeliver'), 'sales-form debe incluir botón Aprobar Contrato y Entregar');
    assert.ok(salesFormJs.includes('data-sale-action="send"'), 'sales-form debe incluir acción Enviar Cotización');
    assert.ok(salesFormJs.includes('btnSaveContractData'), 'sales-form debe incluir botón Guardar Contrato en estado sale');
    assert.ok(salesFormJs.includes('Datos del Contrato'), 'sales-form debe incluir pestaña Datos del Contrato');

    // Referencias completas en el tab de contrato
    assert.ok(contractJs.includes('ref_commercial_2'), 'Contrato debe soportar Referencia Comercial 2');
    assert.ok(contractJs.includes('ref_family_2'), 'Contrato debe soportar Referencia Familiar 2');

    // Alias mapping y normalización en getSaleContractData
    const testContractHelper = new Function(contractJs + '; return getSaleContractData;')();
    const parsedData = testContractHelper({
      amount_total: 500000,
      contract_data: {
        codebtor_name: 'Martha Codebtor',
        install_date: '2026-12-01',
        collection_place: 'work'
      }
    });
    assert.equal(parsedData.codeudor_name, 'Martha Codebtor', 'codebtor_name debe mapearse a codeudor_name');
    assert.equal(parsedData.installation_date, '2026-12-01', 'install_date debe mapearse a installation_date');
    assert.equal(parsedData.collection_place, 'trabajo', 'work debe normalizarse a trabajo');
    assert.equal(parsedData.residence_address, '', 'Dirección de residencia no debe contaminarse con dirección de la empresa si el cliente no la tiene');

    // Kanban columns en sales-views
    assert.ok(salesViewsJs.includes("id: 'delivered'"), 'Kanban debe incluir columna Entregado');

    // Diseño responsive del formulario de contrato
    assert.ok(contractJs.includes('o_contract_tab_wrap'), 'El formulario de contrato debe usar contenedor responsive o_contract_tab_wrap');
    assert.ok(contractJs.includes('o_contract_cards_grid'), 'El formulario de contrato debe usar rejilla responsive o_contract_cards_grid');
    assert.ok(contractJs.includes('o_contract_row_2col'), 'El formulario de contrato debe usar filas adaptables o_contract_row_2col');
    assert.ok(contractJs.includes('o_contract_radio_grid'), 'El formulario de contrato debe usar selector adaptado o_contract_radio_grid');
    assert.ok(contractCss.includes('.o_contract_tab_wrap'), 'CSS debe definir .o_contract_tab_wrap');
    assert.ok(contractCss.includes('container-type: inline-size;'), 'CSS debe habilitar container queries para el tab de contrato');
    assert.ok(contractCss.includes('@media (max-width: 580px)'), 'CSS debe incluir reglas responsive para móviles en max-width: 580px');

    // 3. Verificación de CERO emojis en botones
    const btnEmojiRegex = /<button[\s\S]*?<\/button>/gi;
    const emojiCheck = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    [contractJs, salesFormJs, salesViewsJs].forEach((content) => {
      const btns = content.match(btnEmojiRegex) || [];
      for (const b of btns) {
        assert.ok(!emojiCheck.test(b), `Found forbidden emoji in button: ${b}`);
      }
    });

    // 4. Verificación de límite de líneas < 900
    [
      path.join(__dirname, '..', 'assets', 'js', 'modules', '08b-pdf-contract.js'),
      path.join(__dirname, '..', 'assets', 'js', 'modules', '10-sales-form.js'),
      path.join(__dirname, '..', 'assets', 'js', 'modules', '06-sales-views.js'),
      path.join(__dirname, '..', 'assets', 'css', 'modules', '13-contract-sheet.css')
    ].forEach((filePath) => {
      const lc = fs.readFileSync(filePath, 'utf8').split('\n').length;
      assert.ok(lc < 900, `File ${path.basename(filePath)} has ${lc} lines, exceeds 900 limit`);
    });
  });

  it('Persistencia de Sesión WhatsApp tras Redeploy y Datos Dinámicos de Configuración en Facturas (Sin Datos Quemados)', async () => {
    // 1. Verificar que 07-pdf-invoice.js y 08-pdf-sale.js no tengan NIT, dirección ni PBX quemados
    const invPdfJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '07-pdf-invoice.js'), 'utf8');
    const salePdfJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '08-pdf-sale.js'), 'utf8');
    assert.ok(!invPdfJs.includes('900.876.543-1'), '07-pdf-invoice.js no debe quemar NIT 900.876.543-1');
    assert.ok(!invPdfJs.includes('(606) 315-0000'), '07-pdf-invoice.js no debe quemar PBX (606) 315-0000');
    assert.ok(!invPdfJs.includes('Cra. 7 #18-45'), '07-pdf-invoice.js no debe quemar dirección Cra. 7 #18-45');
    assert.ok(!salePdfJs.includes('900.876.543-1'), '08-pdf-sale.js no debe quemar NIT 900.876.543-1');
    assert.ok(!salePdfJs.includes('(606) 315-0000'), '08-pdf-sale.js no debe quemar PBX (606) 315-0000');
    assert.ok(!salePdfJs.includes('Cra. 7 #18-45'), '08-pdf-sale.js no debe quemar dirección Cra. 7 #18-45');

    // 2. Actualizar configuración de empresa y verificar que las facturas tomen todos los datos dinámicamente
    const customSettingsRes = await req('/api/settings', 'POST', {
      company_name: 'Industrias Metálicas Chimby S.A.S.',
      company_vat: '901.888.777-9',
      company_email: 'facturacion@chimby.co',
      company_phone: '3148889900',
      company_address: 'Av. Sur #45-10 Bodega 3',
      company_city: 'Dosquebradas',
      company_country: 'Colombia',
      fiscal_regime: 'Régimen Simple de Tributación'
    });
    assert.equal(customSettingsRes.status, 200);

    const jsText = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    const vm = require('node:vm');
    const fnModule = { exports: {} };
    const evalEnv = `
      const state = {
        data: {
          settings: ${JSON.stringify(customSettingsRes.json.settings)},
          contacts: [
            { id: 10, name: 'Cliente Prueba Factura', doc_type: 'NIT', vat: '900.111.222-3', street: 'Calle 20 #10-05', city: 'Pereira', state_name: 'Risaralda', mobile: '3101112233', email: 'cliente@prueba.co', payment_term: 'Contado' }
          ],
          sales: []
        }
      };
      function esc(str) { return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
      function formatMoney(amount, currency = '$') { const num = Number(amount) || 0; return currency + ' ' + num.toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
      ${jsText.substring(jsText.indexOf('function numberToWordsSpanish'), jsText.indexOf('function renderSaleOrderForm'))}
      module.exports = { renderInvoicePdfSheetHtml, renderSalePdfSheetHtml };
    `;
    new vm.Script(evalEnv).runInContext(
      vm.createContext({ module: fnModule, console, Math, Array, String, Number, Boolean, Date, encodeURIComponent })
    );

    const { renderInvoicePdfSheetHtml, renderSalePdfSheetHtml } = fnModule.exports;
    const invHtml = renderInvoicePdfSheetHtml({
      id: 77,
      name: 'INV/2026/0077',
      invoice_date: '2026-11-05',
      invoice_date_due: '2026-11-05',
      move_type: 'out_invoice',
      state: 'posted',
      payment_state: 'paid',
      partner_id: 10,
      amount_untaxed: 500000,
      amount_tax: 95000,
      amount_total: 595000,
      amount_residual: 0,
      lines: [{ name: 'Puerta Vidriera', quantity: 1, uom: 'Und', price_unit: 500000, tax_rate: 19, subtotal: 500000 }]
    });

    assert.ok(invHtml.includes('Industrias Metálicas Chimby S.A.S.'), 'Factura debe mostrar razón social de configuración');
    assert.ok(invHtml.includes('901.888.777-9'), 'Factura debe mostrar NIT de configuración');
    assert.ok(invHtml.includes('facturacion@chimby.co'), 'Factura debe mostrar correo de configuración');
    assert.ok(invHtml.includes('3148889900'), 'Factura debe mostrar teléfono de configuración');
    assert.ok(invHtml.includes('Av. Sur #45-10 Bodega 3'), 'Factura debe mostrar dirección de configuración');
    assert.ok(invHtml.includes('Dosquebradas'), 'Factura debe mostrar ciudad de configuración');
    assert.ok(invHtml.includes('Régimen Simple de Tributación'), 'Factura debe mostrar régimen tributario de configuración');
    assert.ok(!invHtml.includes('900.876.543-1'), 'Factura no debe mostrar NIT quemado');
    assert.ok(!invHtml.includes('(606) 315-0000'), 'Factura no debe mostrar teléfono quemado');

    const quoteHtml = renderSalePdfSheetHtml({
      id: 88,
      name: 'S00088',
      partner_id: 10,
      date_order: '2026-11-05',
      state: 'draft',
      amount_untaxed: 500000,
      amount_tax: 95000,
      amount_total: 595000,
      lines: [{ name: 'Puerta Vidriera', quantity: 1, uom: 'Und', price_unit: 500000, tax_rate: 19, subtotal: 500000 }]
    });
    assert.ok(quoteHtml.includes('Industrias Metálicas Chimby S.A.S.'), 'Cotización debe mostrar razón social de configuración');
    assert.ok(quoteHtml.includes('901.888.777-9'), 'Cotización debe mostrar NIT de configuración');
    assert.ok(quoteHtml.includes('facturacion@chimby.co'), 'Cotización debe mostrar correo de configuración');
    assert.ok(quoteHtml.includes('3148889900'), 'Cotización debe mostrar teléfono de configuración');

    // 3. Verificar ciclo de vida de sesión WhatsApp tras redeploy (git push) y cierre manual
    const { BaileysManager } = require('../server/baileys');
    const manager1 = new BaileysManager();
    manager1.authDir = path.join(os.tmpdir(), `baileys_test_redeploy_1_${Date.now()}`);
    fs.mkdirSync(manager1.authDir, { recursive: true });
    fs.writeFileSync(
      path.join(manager1.authDir, 'creds.json'),
      JSON.stringify({ me: { id: '573138483191:1@s.whatsapp.net' }, registered: true }),
      'utf8'
    );
    manager1.connectedNumber = '573138483191';
    const persisted = await manager1.persistSession();
    assert.ok(persisted, 'persistSession debe guardar la sesión vinculada');

    // Simular nuevo contenedor tras git push (directorio local vacío)
    const managerAfterPush = new BaileysManager();
    managerAfterPush.authDir = path.join(os.tmpdir(), `baileys_test_redeploy_2_${Date.now()}`);
    const restoredAfterPush = await managerAfterPush.restoreSessionFromRemote({ forceRemote: true });
    assert.ok(restoredAfterPush, 'La sesión debe restaurarse automáticamente tras hacer push/redeploy');
    assert.equal(managerAfterPush.connectedNumber, '573138483191');
    assert.equal(managerAfterPush.hasSavedSession, true);
    assert.ok(fs.existsSync(path.join(managerAfterPush.authDir, 'creds.json')), 'creds.json debe restaurarse en el nuevo contenedor');

    // Simular cierre manual (única forma en que se borra la sesión)
    await managerAfterPush.disconnect();
    assert.equal(managerAfterPush.status, 'DESCONECTADO');
    assert.equal(managerAfterPush.hasSavedSession, false);
    assert.equal(managerAfterPush.manualDisconnect, true);

    try {
      fs.rmSync(manager1.authDir, { recursive: true, force: true });
    } catch (_) {}
  });

  it('División en Partes Iguales de Cuotas en Cotización/Contrato/Factura y Porcentaje de Financiación a Crédito Configurable', async () => {
    const partnerRes = await req('/api/contacts', 'POST', {
      name: 'Juan Parra Financiación',
      vat: '123456789',
      doc_type: 'CC',
      city: 'Pereira',
      mobile: '3022779797'
    });
    assert.equal(partnerRes.status, 200);
    const partnerId = partnerRes.json.contact.id;

    // 1. Configurar porcentaje de financiación por defecto en Ajustes (ej. 10%)
    const setRes = await req('/api/settings', 'POST', {
      default_financing_rate: 10
    });
    assert.equal(setRes.status, 200);
    assert.equal(setRes.json.settings.default_financing_rate, 10);

    // 2. Crear cotización con plazo de pago "90 Días" (3 cuotas) por $1.000.000 (IVA 0%)
    // Al iniciar el formulario, contract_data suele traer installments_count: "1" e installment_amount: "0" del DOM inicial;
    // el backend debe normalizarlo a 3 cuotas iguales y aplicar el 10% de financiación ($100.000) -> Total $1.100.000
    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      payment_term: '90 Días',
      contract_data: {
        installments_count: '1',
        installment_amount: '0',
        payment_dates: 'De contado',
        down_payment: '0'
      },
      lines: [
        {
          product_id: 1,
          product_name: 'Cocina Integral',
          description: 'Cocina Integral',
          measure: 1,
          uom: 'Und',
          quantity: 1,
          price_unit: 1000000,
          discount: 0,
          tax_rate: 0
        }
      ]
    });
    assert.equal(saleRes.status, 200);
    const order = saleRes.json.order;
    assert.equal(order.payment_term, '90 Días');
    assert.equal(order.financing_rate, 10, 'Debe aplicar el porcentaje de financiación configurado por defecto (10%)');
    assert.equal(order.amount_untaxed, 1000000);
    assert.equal(order.amount_financing, 100000, 'Debe calcular el valor de financiación ($100.000)');
    assert.equal(order.amount_total, 1100000, 'El total debe sumar base + IVA + financiación ($1.100.000)');
    assert.equal(String(order.contract_data.installments_count), '3', 'Debe asignar 3 cuotas cuando se selecciona 90 Días');
    assert.equal(Number(order.contract_data.installment_amount), Math.floor(1100000 / 3), 'El valor base de la cuota debe usar la fórmula unificada del plan ($366.666)');
    assert.equal(order.contract_data.payment_dates, 'Mensual');

    // 3. Confirmar pedido y entregar (lo cual genera la factura automáticamente)
    const confirmRes = await req(`/api/sales/${order.id}/action`, 'POST', { action: 'confirm' });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.json.order.state, 'sale');
    assert.equal(String(confirmRes.json.order.contract_data.installments_count), '3');
    assert.equal(Number(confirmRes.json.order.contract_data.installment_amount), Math.floor(1100000 / 3));

    const deliverRes = await req(`/api/sales/${order.id}/action`, 'POST', { action: 'deliver' });
    assert.equal(deliverRes.status, 200);
    const invoice = deliverRes.json.invoice;
    assert.ok(invoice, 'Al entregar el pedido debe generarse la factura');
    assert.equal(invoice.payment_term, '90 Días', 'La factura debe conservar el plazo de 90 Días');
    assert.equal(invoice.installments_count, 3, 'La factura debe registrar 3 cuotas');
    assert.equal(invoice.installment_amount, Math.floor(1100000 / 3), 'La factura debe usar el valor base unificado del plan');
    assert.equal(invoice.financing_rate, 10, 'La factura debe conservar el porcentaje de financiación');
    assert.equal(invoice.amount_financing, 100000, 'La factura debe conservar el monto de financiación');
    assert.equal(invoice.amount_total, 1100000);
  });

  it('Listas Seleccionables Universales, Menú de Acciones Estilo Odoo y Endpoints de Eliminación', async () => {
    // 1. Verificar DELETE /api/sales/:id (cotización eliminable vs pedido con factura publicada bloqueado)
    const partnerRes = await req('/api/contacts', 'POST', { name: 'Cliente Test Selección Odoo', vat: '901222333-1' });
    assert.equal(partnerRes.status, 200);
    const partnerId = partnerRes.json.contact.id;

    const prodRes = await req('/api/products', 'POST', { name: 'Puerta Glass Odoo', list_price: 500000, standard_price: 250000, tax_rate: 0 });
    assert.equal(prodRes.status, 200);
    const prodId = prodRes.json.product.id;

    const draftSaleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      lines: [{ product_id: prodId, description: 'Puerta Glass Odoo', quantity: 1, price_unit: 500000, tax_rate: 0 }]
    });
    assert.equal(draftSaleRes.status, 200);
    const draftSaleId = draftSaleRes.json.order.id;

    const delDraftSaleRes = await req(`/api/sales/${draftSaleId}`, 'DELETE');
    assert.equal(delDraftSaleRes.status, 200, 'Debe permitir eliminar cotización sin facturas publicadas');
    assert.ok(!delDraftSaleRes.json.state.sales.some((s) => s.id === draftSaleId));

    // Crear pedido y entregarlo (genera factura publicada)
    const saleRes = await req('/api/sales', 'POST', {
      partner_id: partnerId,
      payment_term: 'Contado',
      lines: [{ product_id: prodId, description: 'Puerta Glass Odoo', quantity: 2, price_unit: 500000, tax_rate: 0 }]
    });
    const orderId = saleRes.json.order.id;
    await req(`/api/sales/${orderId}/action`, 'POST', { action: 'confirm' });
    const delivRes = await req(`/api/sales/${orderId}/action`, 'POST', { action: 'deliver' });
    assert.equal(delivRes.status, 200);
    const invId = delivRes.json.invoice.id;

    // Intentar eliminar pedido con factura publicada debe bloquearse
    const blockedSaleDel = await req(`/api/sales/${orderId}`, 'DELETE');
    assert.equal(blockedSaleDel.status, 400);
    assert.match(blockedSaleDel.json.error, /facturas publicadas/i);

    // 2. Registrar pago en factura y probar DELETE /api/accounting/payments/:id (reversión)
    const payRes = await req(`/api/accounting/moves/${invId}/action`, 'POST', {
      action: 'register_payment',
      amount: 1000000,
      journal_code: 'BNK1',
      date: '2026-11-20'
    });
    assert.equal(payRes.status, 200);
    const createdPayment = payRes.json.state.accounting.payments.find((p) => Number(p.move_id) === Number(invId));
    assert.ok(createdPayment, 'Debe existir el comprobante de pago vinculado');

    const delPayRes = await req(`/api/accounting/payments/${createdPayment.id}`, 'DELETE');
    assert.equal(delPayRes.status, 200);
    const invAfterPayDel = delPayRes.json.state.accounting.moves.find((m) => m.id === invId);
    assert.equal(invAfterPayDel.payment_state, 'not_paid', 'Eliminar pago debe restablecer estado de pago de factura');
    assert.equal(invAfterPayDel.amount_residual, 1000000, 'Eliminar pago debe restaurar el saldo pendiente');

    // 3. Eliminar factura y luego permitir eliminar el pedido
    const delInvRes = await req(`/api/accounting/moves/${invId}`, 'DELETE');
    assert.equal(delInvRes.status, 200);
    const saleAfterInvDel = delInvRes.json.state.sales.find((s) => s.id === orderId);
    assert.equal(saleAfterInvDel.invoice_ids.length, 0, 'Debe desvincular la factura eliminada del pedido');

    const nowAllowedSaleDel = await req(`/api/sales/${orderId}`, 'DELETE');
    assert.equal(nowAllowedSaleDel.status, 200);

    // 4. Verificación de cuentas contables DELETE /api/accounting/accounts/:code
    const accAdd = await req('/api/accounting/accounts', 'POST', { code: '519999', name: 'Cuenta Test Del', type: 'Gastos Operacionales' });
    assert.equal(accAdd.status, 200);
    const accDel = await req('/api/accounting/accounts/519999', 'DELETE');
    assert.equal(accDel.status, 200);

    // 5. Contratos Frontend: engine universal de listas seleccionables, CSV export y Acciones
    const routerJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '03-router-control-panel.js'), 'utf8');
    const themeJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '02-theme-camera.js'), 'utf8');
    const accDashJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '12-accounting-dashboard.js'), 'utf8');
    const invJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '15-inventory.js'), 'utf8');
    const tableCss = origReadFileSync(path.join(__dirname, '..', 'assets', 'css', 'modules', '06-kanban-tables.css'), 'utf8');

    assert.ok(routerJs.includes('function enhanceSelectableListTables'), 'Debe definir enhanceSelectableListTables');
    assert.ok(routerJs.includes("getElementById('moduleContent')"), 'Debe conectarse al contenedor real #moduleContent');
    assert.ok(routerJs.includes('WORKFLOW_ACTIONS_BY_TYPE'), 'Debe mapear acciones específicas por entidad');
    assert.ok(routerJs.includes('exportSelectedTableRowsCsv'), 'Debe soportar exportación CSV');
    assert.ok(routerJs.includes('printSelectedTableRows'), 'Debe soportar impresión de selección');
    assert.ok(routerJs.includes('MutationObserver'), 'Debe observar re-renderizados de tablas en subpestañas');
    assert.ok(routerJs.includes('o_list_selection_bar') && routerJs.includes('o_list_actions_menu'), 'Debe construir barra de selección y menú Acciones');
    assert.ok(themeJs.includes('enhanceSelectableListTables()'), 'renderModuleWorkspace debe activar la selección universal');
    assert.ok(accDashJs.includes('data-payment-id=') && accDashJs.includes('data-account-code='), 'Pagos y cuentas deben exponer IDs seleccionables');
    assert.ok(invJs.includes('data-inv-move-id='), 'Kardex de inventario debe exponer data-inv-move-id');
    assert.ok(tableCss.includes('.o_list_selection_bar') && tableCss.includes('.o_list_actions_menu'), '06-kanban-tables.css debe estilar la barra y menú');

    // Cero emojis en botones y estricto límite < 900 líneas
    const btnEmojiRegex = /<button[\s\S]*?<\/button>/gi;
    const emojiCheck = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    [routerJs, themeJs, accDashJs, invJs].forEach((content) => {
      const btns = content.match(btnEmojiRegex) || [];
      for (const b of btns) assert.ok(!emojiCheck.test(b), `Emoji prohibido en botón: ${b}`);
    });
    ['assets/js/modules/03-router-control-panel.js', 'assets/js/modules/02-theme-camera.js', 'assets/js/modules/12-accounting-dashboard.js', 'assets/js/modules/15-inventory.js', 'assets/css/modules/06-kanban-tables.css'].forEach((rel) => {
      const lc = origReadFileSync(path.join(__dirname, '..', rel), 'utf8').split(/\r?\n/).length;
      assert.ok(lc < 900, `${rel} tiene ${lc} líneas (límite < 900)`);
    });
  });

  it('Gastos: marcado en rojo de campos faltantes, N° Factura oculto en manual y visible con IA, total con puntos COP y consistencia Pagado/No Pagado en factura', async () => {
    const expJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '05-expenses.js'), 'utf8');
    const stateJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '01-state-utils.js'), 'utf8');
    const camJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '02-theme-camera.js'), 'utf8');
    const accDashJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '12-accounting-dashboard.js'), 'utf8');
    const accFormJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '13-accounting-form.js'), 'utf8');
    const formCss = origReadFileSync(path.join(__dirname, '..', 'assets', 'css', 'modules', '07-forms-chatter.css'), 'utf8');

    // 1. Marcado en rojo cuando faltan campos obligatorios (ej. monto total = 0)
    assert.ok(formCss.includes('.o_input.o_input_error'), 'Debe existir estilo rojo .o_input_error en CSS');
    assert.ok(stateJs.includes('function markFieldInvalid('), 'Debe definir helper markFieldInvalid');
    assert.ok(expJs.includes('markFieldInvalid(totalEl)'), 'Guardar gasto con monto <= 0 debe marcar en rojo fExpTotal');
    assert.ok(expJs.includes('markFieldInvalid(nameEl)'), 'Guardar gasto sin descripción debe marcar en rojo fExpName');

    // 2. Campo N° Factura / Soporte oculto al llenar a mano y visible al escanear con IA
    assert.ok(expJs.includes('id="fExpReceiptRow"') && expJs.includes("display: none;"), 'fExpReceiptRow debe estar oculto en captura manual');
    assert.ok(camJs.includes('scanned_by_ai: true'), 'Escaneo IA debe marcar scanned_by_ai: true en formDraft');
    assert.ok(expJs.includes("receiptRow.style.display = ''"), 'Escaneo IA dentro del formulario debe mostrar fExpReceiptRow');

    // 3. Parseo correcto de valores COP formateados con puntos ("2.000.000") en ítems de gasto
    assert.ok(expJs.includes('parseMoneyInput(priceInp.value)'), 'price_unit de ítem debe usar parseMoneyInput');
    assert.ok(expJs.includes('parseMoneyInput(totInp.value)'), 'total de ítem debe usar parseMoneyInput');

    // 4. Crear gasto manual por $2.000.000 y verificar total, ítems y consistencia Pagado en factura de proveedor (BILL)
    const expCreate = await req('/api/expenses', 'POST', {
      name: 'Viaticos Comercial Corteza',
      partner_name: 'COMERCIAL CORTEZA S.A.S.',
      supplier_vat: '901.458.077-1',
      date: '2026-12-01',
      journal_code: 'CSH1',
      payment_mode: 'company_account',
      price_unit: 2000000,
      total_amount: 2000000,
      items: [
        { id: 1, description: 'Viaticos', quantity: 1, price_unit: 2000000, tax_rate: 0, tax_amount: 0, subtotal: 2000000, total: 2000000 }
      ]
    });
    assert.equal(expCreate.status, 200);
    const createdExp = expCreate.json.expense;
    assert.equal(createdExp.total_amount, 2000000);
    assert.equal(createdExp.items[0].total, 2000000);
    assert.equal(createdExp.items[0].tax_amount, 0);
    assert.ok(createdExp.bill_id, 'Debe generar factura de proveedor asociada');

    const linkedBill = expCreate.json.state.accounting.moves.find((m) => Number(m.id) === Number(createdExp.bill_id));
    assert.ok(linkedBill, 'La factura de proveedor debe existir en contabilidad');
    assert.equal(linkedBill.state, 'posted');
    assert.equal(linkedBill.amount_total, 2000000);
    assert.equal(linkedBill.amount_residual, 0);
    assert.equal(linkedBill.payment_state, 'paid', 'La factura generada desde gasto debe tener payment_state=paid consistente con saldo $0');

    // 5. Verificar que editar el total del ítem en gasto existente SÍ guarda cambios y actualiza factura
    const expUpdate = await req('/api/expenses', 'POST', {
      id: createdExp.id,
      name: createdExp.name,
      partner_id: createdExp.partner_id,
      partner_name: createdExp.partner_name,
      supplier_vat: createdExp.supplier_vat,
      date: createdExp.date,
      journal_code: 'CSH1',
      payment_mode: 'company_account',
      price_unit: 2500000,
      total_amount: 2500000,
      items: [
        { id: 1, description: 'Viaticos', quantity: 1, price_unit: 2500000, tax_rate: 0, tax_amount: 0, subtotal: 2500000, total: 2500000 }
      ]
    });
    assert.equal(expUpdate.status, 200);
    assert.equal(expUpdate.json.expense.total_amount, 2500000);
    assert.equal(expUpdate.json.expense.items[0].total, 2500000);
    const updatedBill = expUpdate.json.state.accounting.moves.find((m) => Number(m.id) === Number(createdExp.bill_id));
    assert.equal(updatedBill.amount_total, 2500000);
    assert.equal(updatedBill.payment_state, 'paid');
    assert.equal(updatedBill.amount_residual, 0);

    // 6. Verificar que paymentStateBadge usa residual para evitar inconsistencias visuales Pagado/No Pagado
    assert.ok(accDashJs.includes('function paymentStateBadge(st, moveState, residual)'), 'paymentStateBadge debe aceptar residual');
    assert.ok(accFormJs.includes('paymentStateBadge(existing.payment_state, existing.state, calcResidual)'), 'Formulario contable debe pasar calcResidual al badge');
  });

  it('QA Gastos: bloquear edición de gasto pagado, validar cantidad <= 0 por ítem, flujo estricto en UI/API, borrado en cascada, permisos cámara en español y fallback 3.8 -> 3.4', async () => {
    // 1. Cantidad 0 o negativa dentro de un ítem debe ser rechazada con "mayor a 0" aunque otro ítem sea positivo
    const badItemZero = await req('/api/expenses', 'POST', {
      name: 'Gasto con ítem en cero',
      partner_name: 'Proveedor Validación',
      quantity: 1,
      price_unit: 10000,
      total_amount: 10000,
      items: [
        { description: 'Insumo OK', quantity: 2, price_unit: 5000, tax_rate: 0, total: 10000 },
        { description: 'Insumo Cero', quantity: 0, price_unit: 5000, tax_rate: 0, total: 0 }
      ]
    });
    assert.equal(badItemZero.status, 400);
    assert.match(badItemZero.json.error, /mayor a 0/i);

    const badItemNeg = await req('/api/expenses', 'POST', {
      name: 'Gasto con ítem negativo',
      partner_name: 'Proveedor Validación',
      quantity: 1,
      price_unit: 10000,
      total_amount: 10000,
      items: [
        { description: 'Insumo Negativo', quantity: -2, price_unit: 5000, tax_rate: 0, total: -10000 }
      ]
    });
    assert.equal(badItemNeg.status, 400);
    assert.match(badItemNeg.json.error, /mayor a 0/i);

    // 2. Flujo estricto: crear borrador -> bloquear saltarse pasos (aprobar/contabilizar/pagar sin paso previo) -> completar flujo -> bloquear edición en estado pagado
    const created = await req('/api/expenses', 'POST', {
      name: 'Gasto Flujo Completo QA',
      partner_name: 'Ferretería Flujo QA',
      date: '2026-12-09',
      journal_code: 'CSH1',
      payment_mode: 'company_account',
      price_unit: 50000,
      total_amount: 50000,
      items: [{ description: 'Insumo Cascada QA', quantity: 5, price_unit: 10000, tax_rate: 0, subtotal: 50000, total: 50000 }]
    });
    assert.equal(created.status, 200);
    const expId = created.json.expense.id;
    const billId = created.json.expense.bill_id;
    assert.ok(billId, 'Debe generar factura de proveedor asociada');

    // Saltarse pasos desde borrador -> error
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'approve' })).status, 400);
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'post' })).status, 400);
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'pay' })).status, 400);

    // Paso 1: Enviar
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'submit' })).json.expense.state, 'submitted');
    // Saltarse aprobar -> error
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'post' })).status, 400);

    // Paso 2: Aprobar
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'approve' })).json.expense.state, 'approved');
    // Saltarse contabilizar -> error
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'pay' })).status, 400);

    // Paso 3: Contabilizar -> Paso 4: Pagar
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'post' })).json.expense.state, 'posted');
    assert.equal((await req(`/api/expenses/${expId}/action`, 'POST', { action: 'pay', journal_code: 'CSH1' })).json.expense.state, 'paid');

    // 3. Intentar editar gasto ya pagado -> BLOQUEADO (HTTP 400)
    const editPaidRes = await req('/api/expenses', 'POST', {
      id: expId,
      name: 'Intento editar pagado',
      price_unit: 60000,
      total_amount: 60000,
      items: [{ description: 'Insumo Cascada QA', quantity: 6, price_unit: 10000, tax_rate: 0, subtotal: 60000, total: 60000 }]
    });
    assert.equal(editPaidRes.status, 400, 'Editar gasto ya pagado debe devolver HTTP 400');
    assert.match(editPaidRes.json.error, /ya está Pagado/i);

    // 4. Eliminar gasto -> borrado en cascada de factura asociada, asiento, pago de reembolso y limpieza de insumo huérfano en inventario
    const expRef = created.json.expense.reference;
    const delRes = await req(`/api/expenses/${expId}`, 'DELETE');
    assert.equal(delRes.status, 200);
    assert.ok(!delRes.json.state.accounting.moves.some((m) => Number(m.id) === Number(billId)), 'Eliminar gasto debe eliminar su factura de proveedor asociada');
    assert.ok(!delRes.json.state.accounting.payments.some((p) => p.ref === expRef || String(p.partner_name || '').includes(expRef)), 'Eliminar gasto debe eliminar también su comprobante de pago/reembolso');
    const invAfterDel = await req('/api/inventory', 'GET');
    assert.ok(!invAfterDel.json.products.some((p) => p.name === 'Insumo Cascada QA'), 'Eliminar gasto único debe limpiar el insumo huérfano en inventario');

    // 4b. Verificar que insumos con identificadores cortos distintos (ej. "Insumo X" vs "Insumo Y") NO se fusionen
    const distinctExp = await req('/api/expenses', 'POST', {
      name: 'Compra Dos Tipos Distintos',
      partner_name: 'Ferretería Flujo QA',
      date: '2026-12-09',
      journal_code: 'CSH1',
      price_unit: 40000,
      total_amount: 40000,
      items: [
        { description: 'Insumo Tipo X', quantity: 2, price_unit: 5000, tax_rate: 0, subtotal: 10000, total: 10000 },
        { description: 'Insumo Tipo Y', quantity: 3, price_unit: 10000, tax_rate: 0, subtotal: 30000, total: 30000 }
      ]
    });
    assert.equal(distinctExp.status, 200);
    const invDistinct = await req('/api/inventory', 'GET');
    const prodX = invDistinct.json.products.find((p) => p.name === 'Insumo Tipo X');
    const prodY = invDistinct.json.products.find((p) => p.name === 'Insumo Tipo Y');
    assert.ok(prodX && prodX.qty_available === 2, 'Insumo Tipo X debe crearse por separado con 2 unds');
    assert.ok(prodY && prodY.qty_available === 3, 'Insumo Tipo Y debe crearse por separado con 3 unds sin fusionarse con X');
    await req(`/api/expenses/${distinctExp.json.expense.id}`, 'DELETE');

    // 5. Contratos Frontend y Gemini OCR fallback 3.8 -> 3.4 + cámara en español
    const stateJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '01-state-utils.js'), 'utf8');
    const camJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '02-theme-camera.js'), 'utf8');
    const expJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '05-expenses.js'), 'utf8');
    const geminiJs = origReadFileSync(path.join(__dirname, '..', 'server', 'gemini.js'), 'utf8');

    assert.ok(stateJs.includes('function renderExpenseWorkflowButtonsHtml') && stateJs.includes('wireExpenseWorkflowAndLock'), 'Debe incluir botones de flujo y bloqueo solo lectura para gasto pagado');
    assert.ok(expJs.includes("La cantidad debe ser mayor a 0."), 'Frontend gastos debe validar cantidad <= 0 por ítem');
    assert.ok(camJs.includes('Permiso de cámara denegado'), 'Cámara debe mostrar mensaje claro en español para permisos denegados');
    assert.ok(geminiJs.includes('gemini-3.8-flash') && geminiJs.includes('gemini-3.4-flash'), 'gemini.js debe incluir fallback 3.8 -> 3.4');
    assert.ok(!geminiJs.includes('${lastMsg}'), 'gemini.js no debe exponer errores crudos de API al usuario');
  });

  it('Auditoría Integral Gastos: sin doble descuento en Caja/Banco, sincronización 3 vías al editar borrador (cuenta/monto/ítems), IVA mixto, adjunto sin mutar existing y búsqueda completa', async () => {
    const boot0 = await req('/api/bootstrap', 'GET');
    const csh0 = boot0.json.data.accounting.journals.find((j) => j.code === 'CSH1').balance;
    const neq0 = boot0.json.data.accounting.journals.find((j) => j.code === 'NEQ').balance;

    // 1. Crear gasto en Borrador con IVA mixto (19% + 0%) y cantidad decimal (1.5) en CSH1
    // Ítem 1: 1.5 * 100.000 = 150.000 + 19% IVA (28.500) = 178.500
    // Ítem 2: 1 * 21.500 (0% IVA) = 21.500  -> Total = 200.000
    const created = await req('/api/expenses', 'POST', {
      name: 'Compra Mixta IVA y Decimales',
      partner_name: 'Aceros Mixtos SAS',
      supplier_vat: '901.777.666-2',
      date: '2026-12-09',
      journal_code: 'CSH1',
      payment_mode: 'company_account',
      price_unit: 200000,
      total_amount: 200000,
      items: [
        { description: 'Lámina Especial Mixta', quantity: 1.5, price_unit: 100000, tax_rate: 19, tax_amount: 28500, subtotal: 150000, total: 178500 },
        { description: 'Flete Exento Temporal', quantity: 1, price_unit: 21500, tax_rate: 0, tax_amount: 0, subtotal: 21500, total: 21500 }
      ]
    });
    assert.equal(created.status, 200);
    const exp = created.json.expense;
    assert.equal(exp.untaxed_amount, 171500);
    assert.equal(exp.tax_amount, 28500);
    assert.equal(exp.total_amount, 200000);

    // Saldo CSH1 debe haber descontado exactamente 200.000
    const cshAfterCreate = created.json.state.accounting.journals.find((j) => j.code === 'CSH1').balance;
    assert.equal(cshAfterCreate, csh0 - 200000, 'CSH1 debe descontar exactamente $200.000 al crear el gasto');

    // 2. Editar borrador: cambiar cuenta CSH1 -> NEQ, quitar ítem 2 (Flete Exento Temporal) y cambiar monto a $357.000 (3 * 100.000 + 19%)
    const edited = await req('/api/expenses', 'POST', {
      id: exp.id,
      name: exp.name,
      partner_id: exp.partner_id,
      partner_name: exp.partner_name,
      supplier_vat: exp.supplier_vat,
      date: exp.date,
      journal_code: 'NEQ',
      payment_mode: 'company_account',
      price_unit: 357000,
      total_amount: 357000,
      items: [
        { description: 'Lámina Especial Mixta', quantity: 3, price_unit: 100000, tax_rate: 19, tax_amount: 57000, subtotal: 300000, total: 357000 }
      ]
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.expense.total_amount, 357000);
    assert.equal(edited.json.expense.journal_code, 'NEQ');

    // CSH1 debe restaurarse a csh0 y NEQ debe descontar exactamente 357.000
    const cshAfterEdit = edited.json.state.accounting.journals.find((j) => j.code === 'CSH1').balance;
    const neqAfterEdit = edited.json.state.accounting.journals.find((j) => j.code === 'NEQ').balance;
    assert.equal(cshAfterEdit, csh0, 'Al cambiar cuenta CSH1 -> NEQ, CSH1 debe restaurar su saldo original');
    assert.equal(neqAfterEdit, neq0 - 357000, 'NEQ debe reflejar el nuevo monto actualizado de $357.000');

    // El insumo quitado ("Flete Exento Temporal") debe limpiarse del inventario y "Lámina Especial Mixta" actualizarse a 3 unds / $357.000
    const invAfterEdit = await req('/api/inventory', 'GET');
    assert.ok(!invAfterEdit.json.products.some((p) => p.name === 'Flete Exento Temporal'), 'Insumo removido al editar borrador debe limpiarse del inventario');
    const lamina = invAfterEdit.json.products.find((p) => p.name === 'Lámina Especial Mixta');
    assert.ok(lamina && lamina.qty_available === 3 && lamina.stock_value === 357000, 'Insumo actualizado debe tener 3 unds y valoración $357.000 con IVA');

    // 3. Recorrer el flujo completo (Enviar -> Aprobar -> Contabilizar -> Pagar) y verificar CERO DOBLE DESCUENTO en NEQ
    await req(`/api/expenses/${exp.id}/action`, 'POST', { action: 'submit' });
    await req(`/api/expenses/${exp.id}/action`, 'POST', { action: 'approve' });
    await req(`/api/expenses/${exp.id}/action`, 'POST', { action: 'post' });
    const paidRes = await req(`/api/expenses/${exp.id}/action`, 'POST', { action: 'pay', journal_code: 'NEQ' });
    assert.equal(paidRes.status, 200);
    assert.equal(paidRes.json.expense.state, 'paid');

    const neqAfterWorkflow = paidRes.json.state.accounting.journals.find((j) => j.code === 'NEQ').balance;
    assert.equal(neqAfterWorkflow, neq0 - 357000, 'Completar flujo hasta Pagado NO debe descontar doble en NEQ');

    // 4. Eliminar el gasto y comprobar que NEQ regresa exactamente a neq0
    const delRes = await req(`/api/expenses/${exp.id}`, 'DELETE');
    assert.equal(delRes.status, 200);
    const neqAfterDel = delRes.json.state.accounting.journals.find((j) => j.code === 'NEQ').balance;
    assert.equal(neqAfterDel, neq0, 'Eliminar gasto debe revertir exactamente el pago y restaurar NEQ');

    // 5. Contratos Frontend: sin mutación de existing al adjuntar foto o elegir proveedor + búsqueda ampliada
    const expJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '05-expenses.js'), 'utf8');
    assert.ok(expJs.includes('let currentReceiptImage = existing.receipt_image'), 'Debe usar currentReceiptImage sin mutar existing');
    assert.ok(!expJs.includes('existing.receipt_image = imgSrc'), 'No debe mutar existing.receipt_image en sitio');
    assert.ok(expJs.includes('(e.partner_name || \'\').toLowerCase().includes(q)'), 'Buscador de gastos debe filtrar por proveedor');
    assert.ok(expJs.includes('(e.receipt_ref || \'\').toLowerCase().includes(q)'), 'Buscador de gastos debe filtrar por N° Factura');
    assert.ok(expJs.includes('Array.isArray(e.items) && e.items.some('), 'Buscador de gastos debe filtrar por insumos');
  });

  it('QA Sección 10 (PDF, Impresión y WhatsApp): impresión de contrato, visor móvil/split sin desbordes, fallback de logo/html2pdf, normalización de teléfonos, nombres/mensajes y edición de móvil en contacto', async () => {
    const vm = require('node:vm');
    const previewCss = origReadFileSync(path.join(__dirname, '..', 'assets', 'css', 'modules', '09-pdf-preview.css'), 'utf8');
    const contractCss = origReadFileSync(path.join(__dirname, '..', 'assets', 'css', 'modules', '13-contract-sheet.css'), 'utf8');
    const invoicePdfJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '07-pdf-invoice.js'), 'utf8');
    const salePdfJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '08-pdf-sale.js'), 'utf8');
    const contractPdfJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '08b-pdf-contract.js'), 'utf8');
    const whatsappJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '09-whatsapp.js'), 'utf8');
    const salesFormJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '10-sales-form.js'), 'utf8');
    const contactsJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '04-contacts.js'), 'utf8');

    // 1. Impresión de Contrato (@media print) y diseño responsive en móvil/split sin min-width: 540px
    assert.ok(!previewCss.includes('min-width: 540px'), '09-pdf-preview.css no debe forzar min-width: 540px en móvil');
    assert.ok(previewCss.includes('container-type: inline-size'), '09-pdf-preview.css debe activar container-type: inline-size en .o_pdf_paper_viewport');
    assert.ok(contractCss.includes('@container (width < 640px)'), '13-contract-sheet.css debe tener reglas @container para split-view y móvil');
    assert.ok(contractCss.includes('@media print') && contractCss.includes('.o_contract_sheet'), '13-contract-sheet.css debe incluir @media print para .o_contract_sheet');
    assert.ok(contractCss.includes('overflow-wrap: break-word'), '13-contract-sheet.css debe evitar corte de textos largos con overflow-wrap: break-word');
    assert.ok(contractCss.includes('.o_pdf_logo_fallback') && contractCss.includes('.o_pdf_banner_fallback'), 'Debe definir estilos de fallback visual para logo y banner');

    // 2. Fallback de logo y fallback de html2pdf -> impresión del navegador en Factura, Cotización y Contrato
    for (const [label, src] of [['Factura', invoicePdfJs], ['Cotización', salePdfJs], ['Contrato', contractPdfJs]]) {
      assert.ok(src.includes('o_pdf_logo_fallback'), `${label} debe mostrar monograma fallback si falla el logo`);
      assert.ok(src.includes("typeof window.html2pdf !== 'function'"), `${label} debe detectar cuando html2pdf no está disponible`);
      assert.ok(src.includes('Generador PDF no disponible; abriendo impresión del navegador'), `${label} debe avisar y caer a impresión del navegador`);
    }
    assert.ok(invoicePdfJs.includes('o_pdf_banner_fallback') && salePdfJs.includes('o_pdf_banner_fallback'), 'Factura y Cotización deben mostrar fallback del banner de marca');
    assert.ok(contractPdfJs.includes('window.print()'), 'Contrato debe caer a window.print() si html2pdf falla o no existe');

    // 3. Normalización de teléfonos WhatsApp (VM execution) + ausencia de "++" + alineación de nombre/mensaje por estado
    const startIdx = whatsappJs.indexOf('function normalizeWhatsAppPhone');
    const endIdx = whatsappJs.indexOf('function closeWhatsAppModal');
    assert.ok(startIdx >= 0 && endIdx > startIdx, '09-whatsapp.js debe definir normalizeWhatsAppPhone');
    const fnBox = { exports: {} };
    vm.runInNewContext(`${whatsappJs.slice(startIdx, endIdx)}\nmodule.exports = { normalizeWhatsAppPhone };`, { module: fnBox });
    const { normalizeWhatsAppPhone } = fnBox.exports;

    assert.equal(normalizeWhatsAppPhone('+57 310 123 4567'), '573101234567', 'Debe normalizar número con +57 y espacios');
    assert.equal(normalizeWhatsAppPhone('3101234567'), '573101234567', 'Debe anteponer 57 a móvil colombiano de 10 dígitos sin prefijo');
    assert.equal(normalizeWhatsAppPhone('310 123 4567'), '573101234567', 'Debe limpiar espacios y anteponer 57');
    assert.equal(normalizeWhatsAppPhone('573101234567'), '573101234567', 'Debe conservar prefijo 57 ya presente');
    assert.equal(normalizeWhatsAppPhone(''), '', 'Debe retornar vacío cuando no hay número');
    assert.equal(normalizeWhatsAppPhone('12345'), '', 'Debe rechazar números inválidos menores a 7 dígitos');
    assert.equal(normalizeWhatsAppPhone('abc ---'), '', 'Debe rechazar texto sin dígitos');

    assert.ok(!whatsappJs.includes('++${'), 'Toast de WhatsApp no debe duplicar el signo +');
    assert.ok(whatsappJs.includes('Contrato_${cleanOrderName}.pdf') && whatsappJs.includes('Cotizacion_${cleanOrderName}.pdf'), 'WhatsApp debe alinear nombre de archivo con Contrato/Cotización');
    assert.ok(whatsappJs.includes('Factura_${String(linkedInv.name || cleanOrderName)'), 'WhatsApp en pedido entregado debe usar nombre de la factura vinculada');
    assert.ok(whatsappJs.includes('if (offscreen && offscreen.parentElement)'), 'generateDocumentPdfBase64 debe limpiar correctamente el contenedor offscreen');

    // 4. Protección contra formDraft null en 10-sales-form.js y maxlength=20 en 04-contacts.js
    assert.ok(/const syncSaleDraft = \(\) => \{\r?\n\s*if \(!state\.formDraft\) return;/.test(salesFormJs), 'syncSaleDraft debe validar state.formDraft antes de acceder a sus propiedades');
    assert.ok(contactsJs.includes('id="fContactMobile"') && contactsJs.includes('maxlength="20"'), 'Campo móvil en Contactos debe permitir maxlength="20" para +57 con espacios');

    // 5. Persistencia al editar ÚNICAMENTE el campo mobile de un contacto existente
    const createdContact = await req('/api/contacts', 'POST', {
      name: 'Cliente QA Movil Solo',
      doc_type: 'CC',
      vat: '1088990011',
      mobile: '+57 310 123 4567'
    });
    assert.equal(createdContact.status, 200);
    const contactId = createdContact.json.contact.id;

    const updatedMobileOnly = await req('/api/contacts', 'POST', {
      id: contactId,
      name: 'Cliente QA Movil Solo',
      doc_type: 'CC',
      vat: '1088990011',
      mobile: '310 987 6543'
    });
    assert.equal(updatedMobileOnly.status, 200, 'Editar solo el campo mobile debe persistir sin rechazar por "sin cambios"');
    assert.equal(updatedMobileOnly.json.contact.mobile, '310 987 6543');

    await req(`/api/contacts/${contactId}`, 'DELETE');
  });

  it('Auditoría Profunda PDF, Impresión y WhatsApp: clonación A4 de contrato, pagebreak multipágina, compresión <4MB Vercel, bloqueo cancelados, Baileys 401/onWhatsApp, printScript y modo oscuro', async () => {
    const vm = require('node:vm');
    const previewCss = origReadFileSync(path.join(__dirname, '..', 'assets', 'css', 'modules', '09-pdf-preview.css'), 'utf8');
    const contractCss = origReadFileSync(path.join(__dirname, '..', 'assets', 'css', 'modules', '13-contract-sheet.css'), 'utf8');
    const invoicePdfJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '07-pdf-invoice.js'), 'utf8');
    const salePdfJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '08-pdf-sale.js'), 'utf8');
    const contractPdfJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '08b-pdf-contract.js'), 'utf8');
    const whatsappJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '09-whatsapp.js'), 'utf8');
    const baileysSrc = origReadFileSync(path.join(__dirname, '..', 'server', 'baileys.js'), 'utf8');
    const { baileysManager, parsePdfBuffer } = require('../server/baileys');

    // 1. Contrato clona a 210mm, sanea filename e inyecta pagebreak en los 4 exportadores html2pdf
    assert.ok(contractPdfJs.includes('targetEl = container.cloneNode(true)') && contractPdfJs.includes("targetEl.style.width = '210mm'"), 'downloadContractPdf debe clonar la hoja y forzar ancho 210mm');
    assert.ok(contractPdfJs.includes("replace(/[/\\\\]/g, '_')"), 'downloadContractPdf debe sanear barras en filename');
    for (const [name, src] of [['Factura', invoicePdfJs], ['Cotización', salePdfJs], ['Contrato', contractPdfJs], ['WhatsApp', whatsappJs]]) {
      assert.ok(src.includes("pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }"), `${name} debe configurar pagebreak para evitar cortes de página`);
    }

    // 2. printScript se calcula DESPUÉS de activar autoPrint por ausencia de html2pdf, y @media print respeta dark mode + fallback logo
    assert.ok(invoicePdfJs.indexOf("typeof window.html2pdf !== 'function'") < invoicePdfJs.indexOf('const printScript = autoPrint'), 'Factura debe promover autoPrint antes de construir printScript');
    assert.ok(salePdfJs.indexOf("typeof window.html2pdf !== 'function'") < salePdfJs.indexOf('const printScript = autoPrint'), 'Cotización debe promover autoPrint antes de construir printScript');
    assert.ok(previewCss.includes('body[data-theme="dark"]'), '09-pdf-preview.css debe forzar papel blanco en impresión bajo tema oscuro');
    assert.ok(!previewCss.includes('.o_pdf_company_logo {\n    display: block !important;') && !previewCss.includes('.o_pdf_company_logo {\r\n    display: block !important;'), '09-pdf-preview.css no debe forzar display:block !important en logos rotos al imprimir');
    assert.ok(contractCss.includes('.o_contract_letra_box') && contractCss.includes('break-inside: avoid !important'), '13-contract-sheet.css debe proteger filas, firmas y letra de cambio contra cortes');

    // 3. numberToWordsSpanish maneja acarreo de centavos (1999.999 -> DOS MIL PESOS M/CTE)
    const ntwStart = invoicePdfJs.indexOf('function numberToWordsSpanish');
    const ntwEnd = invoicePdfJs.indexOf('let cachedLogoDataUrl');
    const ntwBox = { exports: {} };
    vm.runInNewContext(`${invoicePdfJs.slice(ntwStart, ntwEnd)}\nmodule.exports = { numberToWordsSpanish };`, { module: ntwBox });
    assert.equal(ntwBox.exports.numberToWordsSpanish(1999.999), 'DOS MIL PESOS M/CTE', 'Centavos redondeados a 100 deben acarrear a la parte entera');
    assert.equal(ntwBox.exports.numberToWordsSpanish(1000000000), 'MIL MILLONES DE PESOS M/CTE');

    // 4. WhatsApp frontend: compresión adaptativa < 4 MB, bloqueo de cancelados y lock contra doble envío
    assert.ok(whatsappJs.includes('MAX_VERCEL_B64') && whatsappJs.includes('renderB64(1.25, 0.72)'), '09-whatsapp.js debe recomprimir PDFs grandes para respetar límite Vercel');
    assert.ok(whatsappJs.includes('let waSendInFlight = false') && whatsappJs.includes("record.state === 'cancel'"), '09-whatsapp.js debe bloquear doble envío y documentos cancelados');

    // 5. Baileys: corta bucle infinito ante 401 loggedOut, rechaza PDFs corruptos y valida onWhatsApp
    assert.ok(baileysSrc.includes('statusCode === DisconnectReason?.loggedOut || statusCode === 401') && baileysSrc.includes('await this.clearSavedSession()'), 'Baileys debe limpiar sesión revocada (401) en vez de reconectar en bucle infinito');
    assert.throws(() => parsePdfBuffer('data:application/pdf;base64,bm90LWEtcGRm'), /no es un PDF válido/, 'parsePdfBuffer debe rechazar archivos que no comiencen por %PDF-');

    const origSock = baileysManager.socket;
    const origStatus = baileysManager.status;
    try {
      baileysManager.status = 'CONECTADO';
      baileysManager.socket = {
        onWhatsApp: async () => [{ exists: false }],
        sendPresenceUpdate: async () => {},
        sendMessage: async () => ({ key: { id: 'mock' } })
      };
      await assert.rejects(
        () => baileysManager.sendPdf('3101234567', 'JVBERi0xLjQK', 'Test.pdf', 'Hola'),
        /no parece estar registrado en WhatsApp/,
        'sendPdf debe advertir si onWhatsApp confirma que el número no existe'
      );
      await assert.rejects(
        () => baileysManager.sendPdf('12345', 'JVBERi0xLjQK', 'Test.pdf', 'Hola'),
        /mínimo 7 dígitos/,
        'sendPdf debe rechazar teléfonos menores a 7 dígitos'
      );
    } finally {
      baileysManager.socket = origSock;
      baileysManager.status = origStatus;
    }

    // 6. Backend POST /api/whatsapp/send: bloquea cancelados, rechaza teléfono corto y registra filename en Chatter
    const cOk = await req('/api/contacts', 'POST', { name: 'Cliente Audit WA QA', mobile: '3101234567' });
    const qCancel = await req('/api/sales', 'POST', {
      partner_id: cOk.json.contact.id,
      lines: [{ description: 'Puerta Aluminio Audit', quantity: 1, price_unit: 200000, tax_rate: 0 }]
    });
    await req(`/api/sales/${qCancel.json.order.id}/action`, 'POST', { action: 'cancel' });

    const cancelSend = await req('/api/whatsapp/send', 'POST', {
      model: 'sales',
      id: qCancel.json.order.id,
      pdfBase64: 'data:application/pdf;base64,JVBERi0xLjQK'
    });
    assert.equal(cancelSend.status, 400);
    assert.ok(cancelSend.json.error.includes('cancelado'), 'Backend debe bloquear envío WhatsApp de documento cancelado');

    const qOk = await req('/api/sales', 'POST', {
      partner_id: cOk.json.contact.id,
      lines: [{ description: 'Ventana Audit Chatter', quantity: 1, price_unit: 300000, tax_rate: 0 }]
    });
    const shortSend = await req('/api/whatsapp/send', 'POST', {
      model: 'sales',
      id: qOk.json.order.id,
      to: '477',
      pdfBase64: 'data:application/pdf;base64,JVBERi0xLjQK'
    });
    assert.equal(shortSend.status, 400);
    assert.ok(shortSend.json.error.includes('mínimo 7 dígitos'), 'Backend debe rechazar teléfono corto (<7 dígitos)');

    const origSendPdf = baileysManager.sendPdf;
    baileysManager.sendPdf = async (phone, _pdf, fname) => ({ ok: true, to: '573101234567', filename: fname });
    try {
      const okSend = await req('/api/whatsapp/send', 'POST', {
        model: 'sales',
        id: qOk.json.order.id,
        filename: `Cotizacion_${qOk.json.order.name}.pdf`,
        pdfBase64: 'data:application/pdf;base64,JVBERi0xLjQK'
      });
      assert.equal(okSend.status, 200);
      const updated = okSend.json.state.sales.find((s) => Number(s.id) === Number(qOk.json.order.id));
      assert.ok(updated.chatter.some((m) => m.text.includes(`Cotizacion_${qOk.json.order.name}.pdf`) && m.text.includes('+573101234567')), 'Chatter debe registrar el archivo enviado y el destinatario');
    } finally {
      baileysManager.sendPdf = origSendPdf;
    }

    await req(`/api/sales/${qCancel.json.order.id}`, 'DELETE');
    await req(`/api/sales/${qOk.json.order.id}`, 'DELETE');
    await req(`/api/contacts/${cOk.json.contact.id}`, 'DELETE');
  });

  it('QA Sección 13 (Seguridad y Robustez): autenticación HMAC obligatoria en API, 404 en IDs inexistentes, sin XSS en adjuntos, sin claves/passwords expuestos y bloqueos anti doble clic', async () => {
    const authJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '16-auth.js'), 'utf8');
    const expJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '05-expenses.js'), 'utf8');
    const chatterJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '14-settings-chatter.js'), 'utf8');
    const salesViewsJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '06-sales-views.js'), 'utf8');
    const salesFormJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '10-sales-form.js'), 'utf8');

    // 1. Endpoints protegidos rechazan llamadas sin sesión (401) y tokens falsificados (401)
    for (const [ep, m] of [
      ['/api/bootstrap', 'GET'],
      ['/api/inventory', 'GET'],
      ['/api/whatsapp/status', 'GET'],
      ['/api/sales', 'POST'],
      ['/api/accounting/moves', 'POST'],
      ['/api/expenses', 'POST'],
      ['/api/contacts', 'POST'],
      ['/api/settings', 'POST'],
      ['/api/reset', 'POST']
    ]) {
      const r = await req(ep, m, m === 'POST' ? {} : undefined, { unauth: true });
      assert.equal(r.status, 401, `${m} ${ep} sin sesión debe responder 401`);
    }

    const forged = await req('/api/bootstrap', 'GET', undefined, {
      unauth: true,
      headers: { Authorization: 'Bearer chapp_session_eyJ1aWQiOjF9.forgedsignature' }
    });
    assert.equal(forged.status, 401, 'Token HMAC falsificado debe ser rechazado con 401');

    // 2. /api/status sin sesión NO expone URL de Supabase ni conteos; /api/auth/logout limpia cookie
    const pubStatus = await req('/api/status', 'GET', undefined, { unauth: true });
    assert.equal(pubStatus.status, 200);
    assert.equal(pubStatus.json.authenticated, false);
    assert.equal(pubStatus.json.supabase, undefined, '/api/status público no debe exponer supabase URL ni conteos');

    const logoutRes = await req('/api/auth/logout', 'POST', {});
    assert.equal(logoutRes.status, 200);
    assert.ok((logoutRes.headers.get('set-cookie') || '').includes('Max-Age=0'), 'Logout debe expirar cookie chapp_session');

    // 3. Sin contraseñas quemadas en cliente ni en /api/bootstrap; '123456' rechazado
    assert.ok(!authJs.includes("'123456'"), '16-auth.js no debe contener contraseña quemada 123456');
    const weakPass = await req('/api/auth/login', 'POST', { email: 'chappdevm@gmail.com', password: '123456' }, { unauth: true });
    assert.equal(weakPass.status, 401, 'Contraseña débil 123456 debe ser rechazada');

    const boot = await req('/api/bootstrap', 'GET');
    assert.equal(boot.status, 200);
    assert.ok((boot.json.data.settings.users || []).every((u) => !('password' in u)), 'settings.users en bootstrap nunca debe incluir campo password');

    // 4. IDs inexistentes en DELETE y POST .../action devuelven 404 controlado (no 400 ni 500)
    const nfDelSale = await req('/api/sales/999999', 'DELETE');
    assert.equal(nfDelSale.status, 404);
    const nfActSale = await req('/api/sales/999999/action', 'POST', { action: 'confirm' });
    assert.equal(nfActSale.status, 404);
    const nfDelContact = await req('/api/contacts/999999', 'DELETE');
    assert.equal(nfDelContact.status, 404);
    const nfActMove = await req('/api/accounting/moves/999999/action', 'POST', { action: 'post' });
    assert.equal(nfActMove.status, 404);

    // 5. XSS en receipt_image bloqueado en backend y sin onclick inline en adjuntos/Chatter
    assert.ok(!expJs.includes('onclick="openImageLightbox('), '05-expenses.js no debe usar onclick inline con src/título');
    assert.ok(!chatterJs.includes('onclick="openImageLightbox('), '14-settings-chatter.js no debe usar onclick inline con receipt_image');

    const xssExp = await req('/api/expenses', 'POST', {
      name: 'Gasto XSS Img Test',
      partner_name: 'Proveedor XSS Img',
      date: '2026-12-09',
      journal_code: 'CSH1',
      total_amount: 10000,
      receipt_image: "javascript:alert(1)'\"><img src=x onerror=alert(1)>",
      items: [{ description: 'Insumo XSS Img', quantity: 1, price_unit: 10000, tax_rate: 0, total: 10000 }]
    });
    assert.equal(xssExp.status, 200);
    assert.equal(xssExp.json.expense.receipt_image, '', 'Backend debe descartar receipt_image malicioso que no sea data:image/');
    await req(`/api/expenses/${xssExp.json.expense.id}`, 'DELETE');

    // 6. Bloqueos anti doble clic en modal de factura y acciones de venta
    assert.ok(salesViewsJs.includes('withActionLock(confirmInvBtn'), 'Botón confirmar factura parcial/total debe usar withActionLock');
    assert.ok(salesFormJs.includes('let saleActionInFlight = false;'), 'Acciones de venta (confirm/deliver/create_invoice) deben bloquear disparos concurrentes');

    // 7. Login: Enter con contraseña incorrecta no abre app vacía, barra oculta en login, sin botón de Laura y botón temporal de Administrador
    const indexHtml = origReadFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const rawAppJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
    const themeCamJs = origReadFileSync(path.join(__dirname, '..', 'assets', 'js', 'modules', '02-theme-camera.js'), 'utf8');
    assert.ok(indexHtml.includes('id="mainNavbar"'), 'Header debe tener id="mainNavbar" para ocultarse en pantalla de login');
    assert.ok(rawAppJs.includes("loginViewEl && loginViewEl.style.display !== 'none'"), 'Atajo Enter global no debe ejecutarse estando en pantalla de login');
    assert.ok(themeCamJs.includes('if (!state.data) {\n      if (typeof openLogin === \'function\') openLogin();') || themeCamJs.includes('if (!state.data) {\r\n      if (typeof openLogin === \'function\') openLogin();'), 'openHomeMenu/openApp deben exigir datos cargados con sesión válida');
    assert.ok(!authJs.includes('Laura Gómez'), '16-auth.js no debe mostrar botón fallback de Laura Gómez');
    assert.ok(authJs.includes('Ingresar como Administrador') && authJs.includes('quick_admin: true'), 'Debe mantener botón temporal de Ingresar como Administrador sin contraseña quemada');

    const badPass = await req('/api/auth/login', 'POST', { email: 'chappdevm@gmail.com', password: 'clave_diferente_123' }, { unauth: true });
    assert.equal(badPass.status, 401);
    assert.ok(badPass.json.error.includes('Contraseña incorrecta'));

    const quickAdmin = await req('/api/auth/login', 'POST', { user_id: 1, email: 'chappdevm@gmail.com', quick_admin: true }, { unauth: true });
    assert.equal(quickAdmin.status, 200);
    assert.ok(quickAdmin.json.token && quickAdmin.json.token.startsWith('chapp_session_'));
  });
});

