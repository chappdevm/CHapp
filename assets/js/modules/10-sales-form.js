/* ==========================================================================
   CH Aluminios ERP -- JS Module: 10-sales-form.js
   Module 3 (Part 2): Ventas Form & Split-View Live PDF Preview (sale.order)
   ========================================================================== */
'use strict';

  function renderSaleOrderForm(container) {
    const isNew = state.activeRecordId === 'new';
    const saleProducts = typeof getSaleProductsList === 'function' ? getSaleProductsList() : (state.data.products || []);
    const defaultProd = saleProducts[0] || { id: 1, name: 'Servicio', list_price: 1000000, tax_rate: 19 };
    const existing = isNew
      ? {
          name: 'Nueva Cotización',
          partner_id: (state.formDraft && state.formDraft.partner_id) || '',
          date_order: new Date().toISOString().slice(0, 10),
          validity_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
          salesperson: (state.data.settings.active_user && state.data.settings.active_user.name) || 'Laura Gómez',
          payment_term: (state.formDraft && state.formDraft.payment_term) || '',
          state: 'draft',
          invoice_status: 'no',
          lines: state.formDraft && state.formDraft.lines ? state.formDraft.lines : [
            { id: 1, product_id: '', product_name: '', description: '', measure: 1, uom: 'Metro Cuadrado', quantity: 1, qty_uom: 'und', price_unit: 0, discount: 0, tax_rate: '', subtotal: 0, tax_amount: 0, total: 0 }
          ],
          notes: state.data.settings.sale_terms || '',
          invoice_ids: [],
          chatter: []
        }
      : (state.data.sales || []).find((s) => Number(s.id) === Number(state.activeRecordId));

    if (!existing) {
      state.viewType = 'list';
      return renderModuleWorkspace();
    }

    if (!state.formDraft || state.formDraft.recordId !== state.activeRecordId) {
      state.activeSaleTab = existing.state === 'sale' ? 'contract' : 'lines';
      const initTerm = existing.payment_term || '';
      const initIsInst = typeof isInstallmentPaymentTerm === 'function' ? isInstallmentPaymentTerm(initTerm) : false;
      state.formDraft = {
        recordId: state.activeRecordId,
        partner_id: (state.formDraft && state.formDraft.partner_id) || existing.partner_id || '',
        payment_term: initTerm,
        financing_rate: existing.financing_rate !== undefined && existing.financing_rate !== null ? Number(existing.financing_rate) : (initIsInst ? Number((state.data.settings && state.data.settings.default_financing_rate) || 0) : 0),
        date_order: existing.date_order,
        validity_date: existing.validity_date,
        salesperson: existing.salesperson,
        notes: existing.notes || '',
        contract_data: existing.contract_data ? JSON.parse(JSON.stringify(existing.contract_data)) : {},
        lines: JSON.parse(JSON.stringify(existing.lines || [])).map((l) => ({
          ...l,
          measure: l.measure !== undefined && l.measure !== null ? Number(l.measure) : 1
        }))
      };
    }

    const draft = state.formDraft;
    const isEditable = isNew || existing.state === 'draft' || existing.state === 'sent';
    const canSave = isEditable || existing.state === 'sale';
    const selectedPartner = (state.data.contacts || []).find((c) => Number(c.id) === Number(draft.partner_id));
    const stages = [
      { id: 'draft', label: 'Cotización' },
      { id: 'sent', label: 'Cotización Enviada' },
      { id: 'sale', label: 'Pedido de Venta' },
      { id: 'delivered', label: 'Entregado' }
    ];

    if (!state.currentSaleDocType || state.currentSaleDocRecordId !== state.activeRecordId) {
      state.currentSaleDocRecordId = state.activeRecordId;
      if (existing.state === 'sale') state.currentSaleDocType = 'contract';
      else if (existing.state === 'delivered') state.currentSaleDocType = 'invoice';
      else state.currentSaleDocType = 'quote';
    }
    const currentDocType = state.currentSaleDocType || 'quote';

    const draftLines = draft.lines;
    const calcGross = draftLines.reduce((acc, l) => acc + (Number(l.quantity || 0) * Number(l.price_unit || 0)), 0);
    const calcDiscount = draftLines.reduce((acc, l) => acc + (Number(l.quantity || 0) * Number(l.price_unit || 0) * (Number(l.discount || 0) / 100)), 0);
    const calcUntaxed = calcGross - calcDiscount;
    const calcTax = draftLines.reduce((acc, l) => {
      const sub = Number(l.quantity || 0) * Number(l.price_unit || 0) * (1 - Number(l.discount || 0) / 100);
      return acc + sub * (Number(l.tax_rate || 0) / 100);
    }, 0);
    const currentPaymentTerm = String(draft.payment_term || '').trim();
    const isInstallment = typeof isInstallmentPaymentTerm === 'function' ? isInstallmentPaymentTerm(currentPaymentTerm) : (Boolean(currentPaymentTerm) && currentPaymentTerm.toLowerCase() !== 'contado' && currentPaymentTerm.toLowerCase() !== 'immediate');
    const financingRate = isInstallment ? Math.max(0, Number(draft.financing_rate || 0)) : 0;
    const calcFinancing = financingRate > 0 ? round2((calcUntaxed + calcTax) * (financingRate / 100)) : 0;
    const calcTotal = round2(calcUntaxed + calcTax + calcFinancing);
    draft.amount_total = calcTotal;
    if (typeof syncContractInstallmentsWithTerm === 'function') syncContractInstallmentsWithTerm(draft, false);
    const activeSaleTab = state.activeSaleTab === 'contract' ? 'contract' : (isInstallment && state.activeSaleTab === 'invoice_plan' ? 'invoice_plan' : 'lines');
    const allAccountingMoves = (state.data.accounting && state.data.accounting.moves) || [];
    const linkedOrderMoves = !isNew
      ? allAccountingMoves.filter((m) => (existing.invoice_ids || []).includes(m.id) || m.origin === existing.name || m.ref === existing.name)
      : [];
    const installmentPlan = typeof buildSaleInstallmentPlan === 'function'
      ? buildSaleInstallmentPlan(currentPaymentTerm, draft.date_order || existing.date_order, calcTotal, linkedOrderMoves)
      : [];

    const previewData = {
      ...existing,
      name: isNew ? 'Nueva Cotización' : (existing.name || 'Cotización'),
      partner_id: draft.partner_id || existing.partner_id,
      date_order: draft.date_order || existing.date_order,
      validity_date: draft.validity_date || existing.validity_date,
      salesperson: draft.salesperson || existing.salesperson,
      payment_term: draft.payment_term || existing.payment_term,
      financing_rate: financingRate,
      amount_financing: calcFinancing,
      notes: draft.notes !== undefined ? draft.notes : existing.notes,
      contract_data: draft.contract_data || existing.contract_data || {},
      lines: draftLines.map((l) => ({
        ...l,
        name: l.product_name || l.description || 'Producto / Servicio',
        measure: Number(l.measure !== undefined && l.measure !== null ? l.measure : 1),
        uom: l.uom || '',
        quantity: Number(l.quantity || 1),
        price_unit: Number(l.price_unit || 0),
        discount: Number(l.discount || 0),
        tax_rate: l.tax_rate !== '' && l.tax_rate !== undefined && l.tax_rate !== null ? Number(l.tax_rate) : 19,
        subtotal: Number(l.quantity || 0) * Number(l.price_unit || 0) * (1 - Number(l.discount || 0) / 100),
        total: (Number(l.quantity || 0) * Number(l.price_unit || 0) * (1 - Number(l.discount || 0) / 100)) * (1 + (l.tax_rate !== '' && l.tax_rate !== undefined && l.tax_rate !== null ? Number(l.tax_rate) : 19) / 100)
      })),
      amount_untaxed: calcUntaxed,
      amount_tax: calcTax,
      amount_total: calcTotal
    };

    const waButtonLabel = existing.state === 'sale'
      ? 'Enviar Contrato'
      : (existing.state === 'delivered' ? 'Enviar Factura' : 'Enviar Cotización');

    container.innerHTML = `
      <div class="o_invoice_split_container">
        <div class="o_invoice_left_col">
          <div class="o_form_sheet_bg">
              <div class="o_form_statusbar">
                <div class="o_statusbar_buttons">
                  ${isEditable ? `<button type="button" class="btn btn-primary" id="btnSaveSaleOrder">Guardar</button>` : ''}
                  ${!isNew && existing.state === 'sale' ? `<button type="button" class="btn btn-primary" id="btnSaveContractData">Guardar Contrato</button>` : ''}
                  ${
                    !isNew && existing.state !== 'cancel'
                      ? `<button type="button" class="btn btn-action" id="btnSendSaleWhatsApp" style="background: #25D366; border-color: #25D366; color: #fff; display: inline-flex; align-items: center; gap: 0.35rem;">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2z"></path></svg>
                          <span>${waButtonLabel}</span>
                        </button>`
                      : ''
                  }
                  ${
                    !isNew && existing.state === 'draft'
                      ? `<button type="button" class="btn btn-action" data-sale-action="send">Enviar Cotización</button>`
                      : ''
                  }
                  ${
                    !isNew && (existing.state === 'draft' || existing.state === 'sent')
                      ? `<button type="button" class="btn btn-action" data-sale-action="confirm">Confirmar Pedido</button>`
                      : ''
                  }
                  ${
                    !isNew && existing.state === 'sale'
                      ? `<button type="button" class="btn btn-action btn-success" data-sale-action="deliver" id="btnApproveContractDeliver" style="background: #10b981; border-color: #10b981; color: #fff;">Aprobar Contrato y Entregar</button>`
                      : ''
                  }
                  ${
                    !isNew && existing.state !== 'cancel' && existing.state !== 'delivered'
                      ? `<button type="button" class="btn btn-danger btn-sm" data-sale-action="cancel">Cancelar</button>`
                      : ''
                  }
                  ${
                    !isNew && (existing.state === 'cancel' || existing.state === 'sent')
                      ? `<button type="button" class="btn btn-secondary" data-sale-action="draft">Restablecer a Cotización</button>`
                      : ''
                  }
                </div>
                <div class="o_statusbar_status">
                  ${stages
                    .map((s) => `<span class="o_arrow_button ${existing.state === s.id ? 'is-current' : ''}">${s.label}</span>`)
                    .join('')}
                </div>
              </div>

              <div class="o_form_sheet">
                <div class="o_form_header_row" style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 1rem; margin-bottom: 1.25rem; border-bottom: 1px solid var(--o-border-color); padding-bottom: 0.85rem;">
                  <div class="o_form_title_group" style="margin-bottom: 0;">
                    <label style="font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--o-text-muted); font-weight: 700; display: block; margin-bottom: 0.25rem;">Documento de Venta</label>
                    <div class="o_sale_doc_name" style="font-size: 2.1rem; font-weight: 800; color: var(--o-heading, #074073); line-height: 1.15; letter-spacing: -0.01em;">${esc(existing.name)}</div>
                  </div>
                  ${
                    !isNew && existing.invoice_ids && existing.invoice_ids.length > 0
                      ? (() => {
                          const moves = (state.data.accounting && state.data.accounting.moves) || [];
                          const orderMoves = moves.filter((m) => (existing.invoice_ids || []).includes(m.id) && m.state !== 'cancel');
                          const totalInvSum = orderMoves.reduce((s, m) => s + Number(m.amount_total || 0), 0);
                          return `
                    <div class="o_button_box" style="margin-bottom: 0; padding-bottom: 0; border-bottom: none;">
                      <button type="button" class="o_stat_button oe_stat_button" id="btnOpenSaleInvoice" title="Ver facturas generadas">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
                        <div class="o_stat_info">
                          <span class="o_stat_value">${existing.invoice_ids.length} Factura(s)</span>
                          <span class="o_stat_text">Total: ${formatMoney(totalInvSum)}</span>
                        </div>
                      </button>
                    </div>
                  `;
                        })()
                      : ''
                  }
                </div>

                <div class="o_group">
                  <div class="o_field_row">
                    <label for="fSalePartner">Cliente *</label>
                    <select id="fSalePartner" class="o_select" ${!isEditable ? 'disabled' : ''}>
                      <option value="" ${!draft.partner_id ? 'selected disabled' : ''}>— Seleccione un cliente —</option>
                      ${(state.data.contacts || [])
                        .map(
                          (c) => `<option value="${c.id}" ${Number(draft.partner_id) === Number(c.id) ? 'selected' : ''}>${esc(c.name)} (${esc(c.vat || 'Sin NIT')})</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div id="salePartnerDetailsCard" class="o_partner_details_card ${!selectedPartner ? 'is-empty' : ''}">
                    ${renderSalePartnerDetailsHtml(selectedPartner)}
                  </div>
                  <div class="o_field_row">
                    <label for="fSalePaymentTerm">Plazos de Pago</label>
                    <select id="fSalePaymentTerm" class="o_select" ${!isEditable ? 'disabled' : ''}>
                      <option value="" ${!draft.payment_term ? 'selected disabled' : ''}>— Seleccione plazo de pago —</option>
                      ${(typeof SALE_PAYMENT_TERMS_OPTIONS !== 'undefined' ? SALE_PAYMENT_TERMS_OPTIONS : [
                        { value: 'Contado', label: 'Contado' },
                        { value: '15 Días', label: '15 Días (1 Cuota Quincenal)' },
                        { value: '30 Días', label: '30 Días (1 Mes / 1 Cuota)' },
                        { value: '45 Días', label: '45 Días (2 Cuotas)' },
                        { value: '60 Días', label: '60 Días (2 Meses / 2 Cuotas)' },
                        { value: '90 Días', label: '90 Días (3 Meses / 3 Cuotas)' },
                        { value: '120 Días', label: '120 Días (4 Meses / 4 Cuotas)' },
                        { value: '180 Días', label: '180 Días (6 Meses / 6 Cuotas)' },
                        { value: '360 Días', label: '360 Días (12 Meses / 12 Cuotas)' }
                      ])
                        .map((opt) => `<option value="${opt.value}" ${draft.payment_term === opt.value ? 'selected' : ''}>${opt.label}</option>`)
                        .join('')}
                    </select>
                  </div>
                  <div class="o_field_row">
                    <label for="fSaleFinancingRate">Financiación Crédito (%)</label>
                    <input type="number" id="fSaleFinancingRate" class="o_input" min="0" max="100" step="any" value="${isInstallment ? Number(draft.financing_rate || 0) : 0}" ${!isEditable || !isInstallment ? 'disabled' : ''} placeholder="0%" title="Porcentaje adicional sobre la factura cuando se financia a crédito" />
                  </div>
                  <div class="o_field_row">
                    <label for="fSaleDate">Fecha de Orden</label>
                    <input type="date" id="fSaleDate" class="o_input" value="${esc(draft.date_order)}" ${!isEditable ? 'disabled' : ''} />
                  </div>
                  <div class="o_field_row">
                    <label for="fSaleValidity">Fecha de Expiración</label>
                    <input type="date" id="fSaleValidity" class="o_input" value="${esc(draft.validity_date)}" ${!isEditable ? 'disabled' : ''} />
                  </div>
                  <div class="o_field_row">
                    <label for="fSalePerson">Comercial Asignado</label>
                    <input type="text" id="fSalePerson" class="o_input" value="${esc(draft.salesperson)}" ${!isEditable ? 'disabled' : ''} />
                  </div>
                </div>

                <div class="o_notebook_headers">
                  <button type="button" class="o_notebook_tab ${activeSaleTab === 'lines' ? 'is-active' : ''}" id="tabBtnSaleLines" data-sale-tab="lines">Líneas del Pedido</button>
                  <button type="button" class="o_notebook_tab ${activeSaleTab === 'contract' ? 'is-active' : ''}" id="tabBtnSaleContract" data-sale-tab="contract">Datos del Contrato</button>
                  ${
                    isInstallment
                      ? `<button type="button" class="o_notebook_tab ${activeSaleTab === 'invoice_plan' ? 'is-active' : ''}" id="tabBtnSaleInvoicePlan" data-sale-tab="invoice_plan">Plan de Facturas</button>`
                      : ''
                  }
                </div>

                <div id="saleTabLinesPanel" style="${activeSaleTab === 'lines' ? '' : 'display: none;'}">
                <div tabindex="0" role="region" aria-label="Líneas del pedido de venta" class="table-wrapper" style="margin-bottom: 0.75rem;">
                  <table class="o_list_table" style="--label-2: 'Medida'; --label-3: 'Und. Medida'; --label-4: 'Precio Unit.'; --label-5: 'Cant.'; --label-6: 'Unidades'; --label-7: 'Desc %'; --label-8: 'IVA %'; --label-9: 'Subtotal'; --label-10: 'Acción';">
                    <thead>
                      <tr>
                        <th>Producto / Servicio</th>
                        <th style="width: 85px;">Medida</th>
                        <th style="width: 100px;">Und. Medida</th>
                        <th style="width: 125px;">Precio Unit.</th>
                        <th style="width: 75px;">Cant.</th>
                        <th style="width: 85px; text-align: center;">Unidades</th>
                        <th style="width: 75px;">Desc.%</th>
                        <th style="width: 85px;">IVA %</th>
                        <th class="text-end" style="width: 110px;">Subtotal</th>
                        ${isEditable ? `<th style="width: 50px;"></th>` : ''}
                      </tr>
                    </thead>
                    <tbody id="saleLinesTbody">
                      ${draftLines
                        .map((l, idx) => {
                          const prod = (state.data.products || []).find((p) => Number(p.id) === Number(l.product_id));
                          const rawUom = l.uom || (prod ? prod.uom : '') || 'Metro Cuadrado';
                          const uomName = rawUom === 'Metro Lineal' || rawUom === 'Metro Liso' ? 'Metro Lineal' : 'Metro Cuadrado';
                          const measureVal = l.measure !== undefined && l.measure !== null && l.measure !== '' ? Math.max(0, Number(l.measure)) : (prod && /^und|unidad/i.test(prod.uom || '') ? 0 : 1);
                          const qtyInt = Math.max(1, Math.floor(Number(l.quantity) || 1));
                          const lineGrossSub = qtyInt * Number(l.price_unit || 0);
                          return `
                          <tr data-line-idx="${idx}">
                            <th>
                              <select class="o_select line-product" data-idx="${idx}" ${!isEditable ? 'disabled' : ''}>
                                <option value="" ${!l.product_id ? 'selected disabled' : ''}>— Seleccione producto —</option>
                                ${saleProducts
                                  .concat(prod && !saleProducts.some((sp) => Number(sp.id) === Number(prod.id)) ? [prod] : [])
                                  .map(
                                    (p) => `<option value="${p.id}" ${Number(l.product_id) === Number(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`
                                  )
                                  .join('')}
                              </select>
                            </th>
                            <td><input type="number" class="o_input line-measure" data-idx="${idx}" min="0" step="any" value="${measureVal}" ${!isEditable ? 'readonly' : ''} /></td>
                            <td><select class="o_select line-uom" data-idx="${idx}" ${!isEditable ? 'disabled' : ''} style="color: var(--o-action); font-weight: 700;"><option value="Metro Cuadrado" ${uomName === 'Metro Cuadrado' ? 'selected' : ''}>m² (Metro²)</option><option value="Metro Lineal" ${uomName === 'Metro Lineal' ? 'selected' : ''}>m (Metros)</option></select></td>
                            <td><input type="text" inputmode="numeric" data-money-input="1" class="o_input line-price" data-idx="${idx}" value="${formatMoneyInput(Number(l.price_unit || 0))}" ${!isEditable ? 'readonly' : ''} /></td>
                            <td><input type="number" class="o_input line-qty" data-idx="${idx}" min="1" step="1" inputmode="numeric" value="${qtyInt}" ${!isEditable ? 'readonly' : ''} /></td>
                            <td style="text-align: center;"><input type="text" class="o_input line-qty-uom" data-idx="${idx}" value="und" readonly style="background: var(--o-bg-subtle); color: var(--o-action); border-color: var(--o-border-color); font-weight: 700; text-align: center; cursor: default;" /></td>
                            <td><input type="number" class="o_input line-disc" data-idx="${idx}" min="0" max="100" step="any" value="${Number(l.discount || 0)}" ${!isEditable ? 'readonly' : ''} /></td>
                            <td>
                              <select class="o_select line-tax" data-idx="${idx}" ${!isEditable ? 'disabled' : ''}>
                                <option value="" ${l.tax_rate === undefined || l.tax_rate === null || l.tax_rate === '' ? 'selected disabled' : ''}>— IVA —</option>
                                ${[0, 5, 19]
                                  .map((t) => `<option value="${t}" ${l.tax_rate !== '' && Number(l.tax_rate) === t ? 'selected' : ''}>${t}%</option>`)
                                  .join('')}
                              </select>
                            </td>
                            <td class="text-end"><strong>${formatMoney(lineGrossSub)}</strong></td>
                            ${isEditable ? `<td><button type="button" class="btn btn-sm btn-danger btn-remove-line" data-idx="${idx}" title="Quitar línea">Quitar</button></td>` : ''}
                          </tr>
                        `;
                        })
                        .join('')}
                    </tbody>
                  </table>
                </div>

                ${isEditable ? `<button type="button" class="btn btn-secondary btn-sm" id="btnAddSaleLine">Agregar producto / línea</button>` : ''}
                </div>

                <div id="saleTabContractPanel" style="${activeSaleTab === 'contract' ? '' : 'display: none;'}">
                  ${typeof renderSaleContractTabHtml === 'function' ? renderSaleContractTabHtml(draft, existing, canSave) : ''}
                </div>

                ${
                  isInstallment && typeof renderSaleInstallmentPlanHtml === 'function'
                    ? `<div id="saleTabInvoicePlanPanel" style="${activeSaleTab === 'invoice_plan' ? '' : 'display: none;'}">${renderSaleInstallmentPlanHtml(installmentPlan, currentPaymentTerm, draft.date_order || existing.date_order, calcTotal, existing, isEditable)}</div>`
                    : ''
                }

                <div class="o_totals_box">
                  <div class="o_totals_row">
                    <span>Subtotal:</span>
                    <strong>${formatMoney(calcGross)}</strong>
                  </div>
                  ${calcDiscount > 0 ? `
                  <div class="o_totals_row" style="color: #b91c1c;">
                    <span>Descuento Comercial:</span>
                    <span>- ${formatMoney(calcDiscount)}</span>
                  </div>
                  ` : ''}
                  <div class="o_totals_row">
                    <span>Base Gravable:</span>
                    <strong>${formatMoney(calcUntaxed)}</strong>
                  </div>
                  <div class="o_totals_row">
                    <span>IVA:</span>
                    <strong>${formatMoney(calcTax)}</strong>
                  </div>
                  ${calcFinancing > 0 ? `<div class="o_totals_row" style="color: #0284c7;"><span>Financiación Crédito (${financingRate}%):</span><strong>+ ${formatMoney(calcFinancing)}</strong></div>` : ''}
                  <div class="o_totals_row is-grand">
                    <span>Total:</span>
                    <span>${formatMoney(calcTotal)}</span>
                  </div>
                  ${isInstallment && installmentPlan.length > 0 ? `<div class="o_totals_row" style="color: #074073; font-size: 0.86rem; border-top: 1px dashed var(--o-border-color); padding-top: 0.35rem; margin-top: 0.25rem;"><span>Plan en ${installmentPlan.length} Cuota(s) Igual(es):</span><strong>${installmentPlan.length} x ${formatMoney(Math.round(calcTotal / installmentPlan.length))}</strong></div>` : ''}
                </div>

                <div class="o_field_row" style="margin-top: 1rem;">
                  <label for="fSaleNotes">Términos y Condiciones</label>
                  <textarea id="fSaleNotes" class="o_textarea" rows="2" ${!isEditable ? 'readonly' : ''}>${esc(draft.notes || '')}</textarea>
                </div>

                ${renderOrderLinkedInvoicesHtml(existing)}
              </div>
            </div>

            ${renderChatterHtml('sales', existing)}
        </div>

        <aside class="o_invoice_pdf_panel" aria-label="Previsualización PDF del Documento">
          <div class="o_pdf_panel_header">
            <div class="o_pdf_panel_title">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align: middle; margin-right: 6px;"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
              <span>${currentDocType === 'contract' ? 'Contrato de Venta (PDF)' : (currentDocType === 'invoice' ? 'Factura de Venta (PDF)' : 'Cotización Comercial (PDF)')}</span>
            </div>
            <div class="o_pdf_doc_switcher">
              <button type="button" class="o_pdf_doc_tab ${currentDocType === 'quote' ? 'is-active' : ''}" data-doc-type="quote">Cotización</button>
              <button type="button" class="o_pdf_doc_tab ${currentDocType === 'contract' ? 'is-active' : ''}" data-doc-type="contract">Contrato</button>
              ${linkedOrderMoves.length > 0 ? `<button type="button" class="o_pdf_doc_tab ${currentDocType === 'invoice' ? 'is-active' : ''}" data-doc-type="invoice">Factura</button>` : ''}
            </div>
            <div class="o_pdf_panel_actions">
              <button type="button" class="btn btn-sm btn-secondary" id="btnPrintSalePdf" title="Imprimir documento">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"></polyline><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path><rect x="6" y="14" width="12" height="8"></rect></svg>
                Imprimir
              </button>
              <button type="button" class="btn btn-sm btn-primary" id="btnDownloadSalePdf" title="Descargar o Abrir PDF">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                Descargar
              </button>
            </div>
          </div>
          <div class="o_pdf_paper_viewport">
            ${
              currentDocType === 'contract'
                ? (typeof renderContractPdfSheetHtml === 'function' ? renderContractPdfSheetHtml(previewData) : renderSalePdfSheetHtml(previewData))
                : (currentDocType === 'invoice' && linkedOrderMoves.length > 0
                    ? (typeof renderInvoicePdfSheetHtml === 'function' ? renderInvoicePdfSheetHtml(linkedOrderMoves[0]) : renderSalePdfSheetHtml(previewData))
                    : renderSalePdfSheetHtml(previewData))
            }
          </div>
        </aside>
      </div>
      ${isEditable || (!isNew && existing.state === 'sale') ? `<div class="o_mobile_save_bar" id="saleMobileSaveBar"><div class="o_mobile_save_total"><span class="o_mobile_save_label">Total</span><strong id="saleMobileTotalVal">${formatMoney(calcTotal)}</strong></div><button type="button" class="btn btn-primary" id="btnMobileSaveSale">${isEditable ? 'Guardar' : 'Guardar Contrato'}</button></div>` : ''}
    `;

    wireChatterEvents('sales', existing.id);

    const syncSaleDraft = () => {
      if (!state.formDraft) return;
      const partnerEl = document.getElementById('fSalePartner');
      const termEl = document.getElementById('fSalePaymentTerm');
      const finEl = document.getElementById('fSaleFinancingRate');
      const dateEl = document.getElementById('fSaleDate');
      const valEl = document.getElementById('fSaleValidity');
      const personEl = document.getElementById('fSalePerson');
      const notesEl = document.getElementById('fSaleNotes');
      const prevTerm = state.formDraft.payment_term || '';
      if (partnerEl) state.formDraft.partner_id = Number(partnerEl.value);
      if (termEl) state.formDraft.payment_term = termEl.value;
      const termChanged = prevTerm !== (state.formDraft.payment_term || '');
      const nowIsInst = typeof isInstallmentPaymentTerm === 'function' ? isInstallmentPaymentTerm(state.formDraft.payment_term) : false;
      if (termChanged) {
        const prevWasInst = typeof isInstallmentPaymentTerm === 'function' ? isInstallmentPaymentTerm(prevTerm) : false;
        if (nowIsInst && !prevWasInst && !Number(state.formDraft.financing_rate || 0)) {
          state.formDraft.financing_rate = Number((state.data.settings && state.data.settings.default_financing_rate) || 0);
        } else if (!nowIsInst) {
          state.formDraft.financing_rate = 0;
        }
      } else if (finEl && nowIsInst) {
        state.formDraft.financing_rate = Math.max(0, Number(finEl.value || 0));
      }
      if (dateEl) state.formDraft.date_order = dateEl.value;
      if (valEl) state.formDraft.validity_date = valEl.value;
      if (personEl) state.formDraft.salesperson = personEl.value;
      if (notesEl) state.formDraft.notes = notesEl.value;

      container.querySelectorAll('#saleLinesTbody tr').forEach((tr) => {
        const idx = Number(tr.getAttribute('data-line-idx'));
        const line = state.formDraft.lines[idx];
        if (!line) return;
        const measureInp = tr.querySelector('.line-measure');
        if (measureInp) line.measure = measureInp.value === '' ? 0 : Math.max(0, Number(measureInp.value));
        const uomSel = tr.querySelector('.line-uom');
        if (uomSel && uomSel.value) line.uom = uomSel.value;
        const qtyInp = tr.querySelector('.line-qty');
        if (qtyInp) line.quantity = Math.max(1, Math.floor(Number(qtyInp.value) || 1));
        line.qty_uom = 'und';
        const priceInp = tr.querySelector('.line-price');
        if (priceInp) line.price_unit = parseMoneyInput(priceInp.value);
        const discInp = tr.querySelector('.line-disc');
        if (discInp) line.discount = Number(discInp.value || 0);
        const taxEl = tr.querySelector('.line-tax');
        if (taxEl) {
          const lineTaxVal = taxEl.value;
          line.tax_rate = lineTaxVal === '' ? '' : Number(lineTaxVal);
        }
      });

      if (!state.formDraft.contract_data) {
        state.formDraft.contract_data = {};
      }
      container.querySelectorAll('.contract-input').forEach((inp) => {
        const fld = inp.getAttribute('data-contract-field');
        if (fld) {
          state.formDraft.contract_data[fld] = inp.hasAttribute('data-money-input') ? String(parseMoneyInput(inp.value)) : inp.value;
        }
      });
      const checkedRadio = container.querySelector('.contract-radio:checked');
      if (checkedRadio) {
        state.formDraft.contract_data.collection_place = checkedRadio.value;
      }
      if (typeof syncContractInstallmentsWithTerm === 'function') {
        syncContractInstallmentsWithTerm(state.formDraft, termChanged);
      }
    };

    const partnerSelectEl = document.getElementById('fSalePartner');
    if (partnerSelectEl) {
      partnerSelectEl.addEventListener('change', () => {
        syncSaleDraft();
        const chosenContact = (state.data.contacts || []).find((c) => Number(c.id) === Number(state.formDraft.partner_id));
        if (chosenContact && chosenContact.payment_term && !state.formDraft.payment_term) {
          state.formDraft.payment_term = chosenContact.payment_term;
          if (typeof isInstallmentPaymentTerm === 'function' && isInstallmentPaymentTerm(chosenContact.payment_term) && !Number(state.formDraft.financing_rate || 0)) {
            state.formDraft.financing_rate = Number((state.data.settings && state.data.settings.default_financing_rate) || 0);
          }
          if (typeof syncContractInstallmentsWithTerm === 'function') syncContractInstallmentsWithTerm(state.formDraft, true);
        }
        renderSaleOrderForm(container);
      });
    }

    container.querySelectorAll('[data-sale-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        syncSaleDraft();
        state.activeSaleTab = tabBtn.getAttribute('data-sale-tab') || 'lines';
        renderSaleOrderForm(container);
      });
    });

    container.querySelectorAll('[data-doc-type]').forEach((docBtn) => {
      docBtn.addEventListener('click', () => {
        syncSaleDraft();
        state.currentSaleDocType = docBtn.getAttribute('data-doc-type') || 'quote';
        renderSaleOrderForm(container);
      });
    });

    container.querySelectorAll('.contract-input, .contract-radio').forEach((inp) => {
      inp.addEventListener('change', () => {
        syncSaleDraft();
        renderSaleOrderForm(container);
      });
    });

    const quickPlanTermEl = document.getElementById('fPlanQuickTermSelect');
    if (quickPlanTermEl) {
      quickPlanTermEl.addEventListener('change', () => {
        syncSaleDraft();
        state.formDraft.payment_term = quickPlanTermEl.value;
        if (typeof syncContractInstallmentsWithTerm === 'function') syncContractInstallmentsWithTerm(state.formDraft, true);
        state.activeSaleTab = 'invoice_plan';
        renderSaleOrderForm(container);
      });
    }

    container.querySelectorAll('.btn-invoice-plan-cuota').forEach((btn) => {
      btn.addEventListener('click', () => {
        withActionLock(btn, async () => {
          const planAmount = Number(btn.getAttribute('data-plan-amount') || 0);
          const planDate = btn.getAttribute('data-plan-date') || '';
          const moves = (state.data.accounting && state.data.accounting.moves) || [];
          const existingInvs = moves.filter((m) => (existing.invoice_ids || []).includes(m.id) && m.state !== 'cancel');
          const invoicedTotal = existingInvs.reduce((s, m) => s + Number(m.amount_total || 0), 0);
          const orderTotal = Number(existing.amount_total || 0);
          const remaining = Math.max(0, orderTotal - invoicedTotal);
          const chosenAmount = Math.min(remaining, planAmount > 0 ? planAmount : remaining);
          if (chosenAmount <= 0) {
            return showToast('Este pedido de venta ya fue facturado en su totalidad.', true);
          }
          const res = await apiCall(`/api/sales/${state.activeRecordId}/action`, 'POST', {
            action: 'create_invoice',
            amount: chosenAmount,
            due_date: planDate
          });
          state.formDraft = null;
          showToast(`Factura ${res.invoice ? res.invoice.name : ''} generada para la cuota.`);
          if (res.invoice) {
            openApp('accounting', { submenu: 'out_invoice', viewType: 'form', recordId: res.invoice.id, returnTo: { app: 'sales', submenu: state.submenu, viewType: 'form', recordId: state.activeRecordId } });
          } else {
            renderModuleWorkspace();
          }
        }).catch((err) => showToast(err.message, true));
      });
    });

    ['fSalePaymentTerm', 'fSaleFinancingRate', 'fSaleDate', 'fSaleValidity', 'fSalePerson', 'fSaleNotes'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', () => {
          syncSaleDraft();
          renderSaleOrderForm(container);
        });
      }
    });

    // Line events (preserve scroll on edit; scroll + highlight on new line)
    const rerenderKeepScroll = (focusIdx = -1, highlightNew = false) => {
      const sy = typeof window !== 'undefined' ? window.scrollY : 0;
      const ct = container.scrollTop;
      renderSaleOrderForm(container);
      if (highlightNew && focusIdx >= 0) {
        const row = container.querySelector(`#saleLinesTbody tr[data-line-idx="${focusIdx}"]`);
        if (row) { row.classList.add('is-newly-added'); row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.querySelector('.line-product')?.focus({ preventScroll: true }); }
      } else { if (typeof window !== 'undefined') window.scrollTo(0, sy); container.scrollTop = ct; }
    };

    container.querySelectorAll('.line-product').forEach((sel) => {
      sel.addEventListener('change', () => {
        syncSaleDraft();
        const idx = Number(sel.getAttribute('data-idx'));
        const prod = (state.data.products || []).find((p) => Number(p.id) === Number(sel.value));
        if (prod) {
          const line = state.formDraft.lines[idx];
          line.product_id = prod.id;
          line.product_name = prod.name;
          line.description = prod.name;
          const isUnitProd = /^und|unidad/i.test(prod.uom || '');
          line.uom = prod.uom === 'Metro Lineal' || prod.uom === 'Metro Liso' ? 'Metro Lineal' : 'Metro Cuadrado';
          const m = isUnitProd ? 0 : (line.measure !== undefined && line.measure !== null && line.measure !== '' ? Math.max(0, Number(line.measure)) : 1);
          line.measure = m;
          line.price_unit = m > 0 ? m * Number(prod.list_price || 0) : Number(prod.list_price || 0);
          line.tax_rate = prod.tax_rate !== undefined && prod.tax_rate !== null && prod.tax_rate !== '' ? prod.tax_rate : '';
          rerenderKeepScroll(idx, false);
        }
      });
    });

    container.querySelectorAll('.line-measure').forEach((inp) => {
      inp.addEventListener('change', () => {
        syncSaleDraft();
        const idx = Number(inp.getAttribute('data-idx'));
        const line = state.formDraft.lines[idx];
        if (line) {
          const prod = (state.data.products || []).find((p) => Number(p.id) === Number(line.product_id));
          const m = inp.value === '' ? 0 : Math.max(0, Number(inp.value));
          line.measure = m;
          if (prod) line.price_unit = m > 0 ? m * Number(prod.list_price || 0) : Number(prod.list_price || 0);
          rerenderKeepScroll(idx, false);
        }
      });
    });

    container.querySelectorAll('.line-uom').forEach((sel) => {
      sel.addEventListener('change', () => { syncSaleDraft(); rerenderKeepScroll(-1, false); });
    });

    container.querySelectorAll('.line-qty').forEach((inp) => {
      inp.addEventListener('keydown', (e) => { if (['.', ',', 'e', 'E', '-', '+'].includes(e.key)) e.preventDefault(); });
      inp.addEventListener('input', () => { inp.value = inp.value.replace(/[^\d]/g, ''); });
      inp.addEventListener('change', () => {
        const raw = Number(inp.value);
        if (!Number.isInteger(raw) || raw < 1) { inp.value = '1'; showToast('La cantidad debe ser un número entero mayor o igual a 1.', true); }
        syncSaleDraft();
        rerenderKeepScroll(-1, false);
      });
    });

    container.querySelectorAll('.line-price, .line-disc, .line-tax').forEach((inp) => {
      inp.addEventListener('change', () => { syncSaleDraft(); rerenderKeepScroll(-1, false); });
    });

    container.querySelectorAll('.btn-remove-line').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncSaleDraft();
        const idx = Number(btn.getAttribute('data-idx'));
        if (state.formDraft.lines.length <= 1) return showToast('El pedido debe conservar al menos una línea.', true);
        state.formDraft.lines.splice(idx, 1);
        rerenderKeepScroll(-1, false);
      });
    });

    const btnAddLineEl = document.getElementById('btnAddSaleLine');
    if (btnAddLineEl) {
      btnAddLineEl.addEventListener('click', () => {
        syncSaleDraft();
        const newIdx = state.formDraft.lines.length;
        state.formDraft.lines.push({ id: Date.now(), product_id: '', product_name: '', description: '', measure: 1, uom: 'Metro Cuadrado', quantity: 1, qty_uom: 'und', price_unit: 0, discount: 0, tax_rate: '' });
        rerenderKeepScroll(newIdx, true);
      });
    }

    const saveOrderNow = async (forceSave = false) => {
      if (!canSave) {
        showToast('No se puede modificar un pedido de venta en este estado.', true);
        throw new Error('No se puede modificar un pedido de venta en este estado.');
      }
      syncSaleDraft();
      if (!state.formDraft.partner_id) {
        showToast('Debe seleccionar un cliente para la cotización.', true);
        throw new Error('Debe seleccionar un cliente para la cotización.');
      }
      const hasEmptyProduct = (state.formDraft.lines || []).some((l) => !l.product_id);
      if (hasEmptyProduct) {
        showToast('Debe seleccionar un producto en cada línea del pedido.', true);
        throw new Error('Debe seleccionar un producto en cada línea del pedido.');
      }

      if (!isNew && !hasSaleDraftChanged(existing, state.formDraft) && !forceSave) {
        return existing;
      }

      const payload = {
        id: isNew ? undefined : existing.id,
        partner_id: Number(state.formDraft.partner_id),
        payment_term: state.formDraft.payment_term,
        financing_rate: Number(state.formDraft.financing_rate || 0),
        date_order: state.formDraft.date_order,
        validity_date: state.formDraft.validity_date,
        salesperson: state.formDraft.salesperson,
        notes: state.formDraft.notes,
        lines: state.formDraft.lines,
        contract_data: state.formDraft.contract_data || {}
      };
      const res = await apiCall('/api/sales', 'POST', payload);
      state.activeRecordId = res.order.id;
      state.formDraft = null;
      return res.order;
    };

    const btnSaveSale = document.getElementById('btnSaveSaleOrder');
    if (btnSaveSale) {
      btnSaveSale.addEventListener('click', () => {
        withActionLock(btnSaveSale, async () => {
          syncSaleDraft();
          if (!isNew && !hasSaleDraftChanged(existing, state.formDraft)) {
            showToast('No hay cambios pendientes por guardar.');
            return;
          }
          await saveOrderNow(true);
          showToast('Cotización / Pedido guardado.');
          renderModuleWorkspace();
        }).catch((err) => showToast(err.message, true));
      });
    }

    const btnSaveContract = document.getElementById('btnSaveContractData');
    if (btnSaveContract) {
      btnSaveContract.addEventListener('click', () => {
        withActionLock(btnSaveContract, async () => {
          syncSaleDraft();
          if (!isNew && !hasSaleDraftChanged(existing, state.formDraft)) {
            showToast('No hay cambios pendientes por guardar.');
            return;
          }
          await saveOrderNow(true);
          showToast('Datos del contrato guardados con éxito.');
          renderModuleWorkspace();
        }).catch((err) => showToast(err.message, true));
      });
    }

    document.getElementById('btnMobileSaveSale')?.addEventListener('click', () => document.getElementById(isEditable ? 'btnSaveSaleOrder' : 'btnSaveContractData')?.click());
    const btnSendSaleWa = document.getElementById('btnSendSaleWhatsApp');
    if (btnSendSaleWa) {
      btnSendSaleWa.addEventListener('click', () => {
        withActionLock(btnSendSaleWa, async () => {
          const savedOrder = canSave ? await saveOrderNow(false) : existing;
          const order = savedOrder || existing;
          const isDelivered = order.state === 'delivered';
          const isContract = !isDelivered && (order.state === 'sale' || currentDocType === 'contract');
          const linkedInv = isDelivered && linkedOrderMoves.length > 0 ? linkedOrderMoves[0] : null;
          const containerSelector = isContract
            ? '#contractPdfSheet'
            : (linkedInv ? '#invoicePdfSheet' : '.o_sale_pdf_preview #salePdfSheet');
          const cleanName = (order.name || 'COT').replace(/[\/\\]/g, '_');
          const filename = isContract
            ? `Contrato_${cleanName}.pdf`
            : (linkedInv ? `Factura_${String(linkedInv.name || cleanName).replace(/[\/\\]/g, '_')}.pdf` : `Cotizacion_${cleanName}.pdf`);

          await sendDocumentViaWhatsApp({
            model: 'sales',
            record: order,
            containerSelector,
            filename
          });
        }).catch((err) => showToast(err.message, true));
      });
    }

    let saleActionInFlight = false;
    container.querySelectorAll('[data-sale-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (saleActionInFlight) return;
        withActionLock(btn, async () => {
          const action = btn.getAttribute('data-sale-action');

          if (action === 'create_invoice') {
            const moves = (state.data.accounting && state.data.accounting.moves) || [];
            const existingInvs = moves.filter((m) => (existing.invoice_ids || []).includes(m.id) && m.state !== 'cancel');
            const invoicedTotal = existingInvs.reduce((s, m) => s + Number(m.amount_total || 0), 0);
            const orderTotal = Number(existing.amount_total || 0);
            const remaining = Math.max(0, orderTotal - invoicedTotal);

            if (remaining <= 0) {
              return showToast('Este pedido de venta ya fue facturado en su totalidad.', true);
            }

            promptInvoiceCreation(existing, remaining, async (chosenAmount) => {
              if (saleActionInFlight) return;
              saleActionInFlight = true;
              try {
                if (canSave) {
                  await saveOrderNow(false);
                }
                const res = await apiCall(`/api/sales/${state.activeRecordId}/action`, 'POST', {
                  action: 'create_invoice',
                  amount: chosenAmount
                });
                state.formDraft = null;
                showToast(`Factura ${res.invoice ? res.invoice.name : ''} generada exitosamente.`);
                if (res.invoice) {
                  openApp('accounting', { submenu: 'out_invoice', viewType: 'form', recordId: res.invoice.id, returnTo: { app: 'sales', submenu: state.submenu, viewType: 'form', recordId: state.activeRecordId } });
                } else {
                  renderModuleWorkspace();
                }
              } catch (err) {
                showToast(err.message, true);
              } finally {
                saleActionInFlight = false;
              }
            });
            return;
          }

          saleActionInFlight = true;
          try {
            if (canSave) {
              await saveOrderNow(false);
            }
            const res = await apiCall(`/api/sales/${state.activeRecordId}/action`, 'POST', { action });
            state.formDraft = null;
            if (action === 'confirm') {
              state.activeSaleTab = 'contract';
              state.currentSaleDocType = 'contract';
            } else if (action === 'deliver') {
              state.activeSaleTab = 'lines';
              state.currentSaleDocType = 'invoice';
            }
            showToast('Estado del pedido actualizado.');
            renderModuleWorkspace();
          } finally {
            saleActionInFlight = false;
          }
        }).catch((err) => showToast(err.message, true));
      });
    });

    const openInvoiceById = (invId) => {
      if (invId) openApp('accounting', { submenu: 'out_invoice', viewType: 'form', recordId: invId, returnTo: { app: 'sales', submenu: state.submenu, viewType: 'form', recordId: state.activeRecordId } });
    };

    document.getElementById('btnOpenSaleInvoice')?.addEventListener('click', () => {
      if (existing.invoice_ids.length === 1) return openInvoiceById(existing.invoice_ids[0]);
      const panel = container.querySelector('.o_linked_invoices_panel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth' });
      else openInvoiceById(existing.invoice_ids[existing.invoice_ids.length - 1]);
    });

    container.querySelectorAll('.o_linked_invoices_panel tbody tr[data-invoice-id]').forEach((row) => {
      row.addEventListener('click', () => openInvoiceById(Number(row.getAttribute('data-invoice-id'))));
    });

    container.querySelectorAll('.btn-goto-invoice').forEach((btn) => {
      btn.addEventListener('click', (e) => { e.stopPropagation(); openInvoiceById(Number(btn.getAttribute('data-invoice-id'))); });
    });

    container.querySelectorAll('.btn-pay-sale-invoice, .btn-pay-plan-invoice').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetMove = ((state.data.accounting && state.data.accounting.moves) || []).find((m) => Number(m.id) === Number(btn.getAttribute('data-invoice-id')));
        if (!targetMove) return showToast('Factura no encontrada.', true);
        if (typeof window.openPaymentModal === 'function') window.openPaymentModal(targetMove);
      });
    });

    container.querySelectorAll('.btn-post-sale-invoice, .btn-post-plan-invoice').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        withActionLock(btn, async () => {
          await apiCall(`/api/accounting/moves/${Number(btn.getAttribute('data-invoice-id'))}/action`, 'POST', { action: 'post' });
          state.formDraft = null;
          showToast('Factura publicada.');
          renderModuleWorkspace();
        }).catch((err) => showToast(err.message, true));
      });
    });

    const handlePdfDownload = (autoPrint) => {
      syncSaleDraft();
      if (currentDocType === 'contract' && typeof downloadContractPdf === 'function') downloadContractPdf(previewData, autoPrint);
      else if (currentDocType === 'invoice' && linkedOrderMoves.length > 0 && typeof downloadInvoicePdf === 'function') downloadInvoicePdf(linkedOrderMoves[0], autoPrint);
      else downloadSalePdf(previewData, autoPrint);
    };

    document.getElementById('btnPrintSalePdf')?.addEventListener('click', () => handlePdfDownload(true));
    document.getElementById('btnDownloadSalePdf')?.addEventListener('click', () => handlePdfDownload(false));
  }

