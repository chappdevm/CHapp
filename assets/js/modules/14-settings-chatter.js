/* ==========================================================================
   CH Aluminios ERP -- JS Module: 14-settings-chatter.js
   Module 5: Ajustes (res.config.settings), Audit Chatter & Command Palette (Ctrl+K)
   ========================================================================== */
'use strict';

  // ==================== MODULE 5: AJUSTES (res.config.settings) ====================
  function renderSettingsModule() {
    const container = document.getElementById('moduleContent');
    const s = state.data.settings || {};
    const activeTab = (state.submenu && state.submenu !== 'all') ? state.submenu : 'general';

    let contentHtml = '';

    if (activeTab === 'general') {
      contentHtml = `
        <div class="o_settings_block" data-section="general">
          <h3>Datos de la Compañía y Apariencia</h3>
          <div class="o_group">
            <div class="o_field_row">
              <label for="setCompanyName">Razón Social de la Empresa</label>
              <input type="text" id="setCompanyName" class="o_input" value="${esc(s.company_name)}" />
            </div>
            <div class="o_field_row">
              <label for="setCompanyVat">NIT Tributario</label>
              <input type="text" id="setCompanyVat" class="o_input" value="${esc(s.company_vat)}" />
            </div>
            <div class="o_field_row">
              <label for="setCompanyEmail">Correo Corporativo</label>
              <input type="email" id="setCompanyEmail" class="o_input" value="${esc(s.company_email)}" />
            </div>
            <div class="o_field_row">
              <label for="setCompanyPhone">Teléfono Principal</label>
              <input type="text" id="setCompanyPhone" class="o_input" value="${esc(s.company_phone)}" />
            </div>
            <div class="o_field_row">
              <label for="setCompanyCity">Ciudad</label>
              <input type="text" id="setCompanyCity" class="o_input" value="${esc(s.company_city || '')}" />
            </div>
            <div class="o_field_row">
              <label for="setCompanyCountry">País</label>
              <input type="text" id="setCompanyCountry" class="o_input" value="${esc(s.company_country || 'Colombia')}" />
            </div>
            <div class="o_field_row">
              <label for="setCompanyAddress">Dirección</label>
              <input type="text" id="setCompanyAddress" class="o_input" value="${esc(s.company_address || '')}" />
            </div>
            <div class="o_field_row">
              <label for="setFiscalRegime">Régimen Tributario</label>
              <input type="text" id="setFiscalRegime" class="o_input" value="${esc(s.fiscal_regime || '')}" />
            </div>
            <div class="o_field_row">
              <label for="setCurrency">Moneda Funcional</label>
              <select id="setCurrency" class="o_select">
                <option value="" ${!s.currency ? 'selected disabled' : ''}>— Seleccione Moneda —</option>
                <option value="COP" ${s.currency === 'COP' ? 'selected' : ''}>COP — Peso Colombiano ($)</option>
                <option value="USD" ${s.currency === 'USD' ? 'selected' : ''}>USD — Dólar Estadounidense (US$)</option>
                <option value="EUR" ${s.currency === 'EUR' ? 'selected' : ''}>EUR — Euro (€)</option>
              </select>
            </div>
            <div class="o_field_row">
              <label for="setTheme">Tema Visual</label>
              <select id="setTheme" class="o_select">
                <option value="" ${!s.theme ? 'selected disabled' : ''}>— Seleccione Tema —</option>
                <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Modo Oscuro (Predeterminado)</option>
                <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Modo Claro</option>
              </select>
            </div>
          </div>
        </div>

        <div class="o_settings_block" data-section="general-whatsapp">
          <h3>Integración WhatsApp Empresarial (Baileys)</h3>
          <p style="font-size: 0.84rem; color: var(--o-text-muted); margin-bottom: 0.85rem;">
            Vinculación del número oficial de la empresa para el envío directo de cotizaciones y facturas en formato PDF a los clientes.
          </p>
          <div id="settingsWaStatusBox" style="display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; background: var(--o-gray-100); padding: 1rem; border-radius: 8px; border: 1px solid var(--o-border-color);">
            <div>
              <div style="font-size: 0.78rem; color: var(--o-text-muted); text-transform: uppercase;">Estado de Conexión</div>
              <div id="settingsWaStatusText" style="font-size: 0.95rem; font-weight: 700; color: var(--o-primary);">Consultando estado...</div>
            </div>
            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
              <button type="button" class="btn btn-action" id="btnSettingsConnectWa" style="background: #25D366; border-color: #25D366; color: #fff;">Vincular Dispositivo (QR)</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btnSettingsDisconnectWa">Desvincular</button>
            </div>
          </div>
        </div>
      `;
    } else if (activeTab === 'sales') {
      contentHtml = `
        <div class="o_settings_block" data-section="sales">
          <h3>Parámetros del Módulo de Ventas</h3>
          <div class="o_group">
            <div class="o_field_row">
              <label for="setValidityDays">Validez predeterminada de cotizaciones (días)</label>
              <input type="number" id="setValidityDays" class="o_input" value="${Number(s.quotation_validity_days || 30)}" min="1" />
            </div>
            <div class="o_field_row">
              <label for="setDefaultSaleTax">IVA de Ventas por Defecto (%)</label>
              <select id="setDefaultSaleTax" class="o_select">
                <option value="" ${s.default_sale_tax === '' || s.default_sale_tax === undefined || s.default_sale_tax === null ? 'selected disabled' : ''}>— Seleccione IVA por Defecto —</option>
                ${[19, 5, 0].map((t) => `<option value="${t}" ${s.default_sale_tax !== '' && Number(s.default_sale_tax) === t ? 'selected' : ''}>${t}%</option>`).join('')}
              </select>
            </div>
            <div class="o_field_row">
              <label for="setDefaultFinancingRate">Financiación / Crédito por Defecto (%)</label>
              <input type="number" id="setDefaultFinancingRate" class="o_input" value="${Number(s.default_financing_rate ?? 0)}" min="0" max="100" step="any" placeholder="Ej: 10" />
            </div>
            <div class="o_field_row">
              <label for="setSaleTerms">Términos y Condiciones en Cotizaciones</label>
              <input type="text" id="setSaleTerms" class="o_input" value="${esc(s.sale_terms)}" />
            </div>
            <div class="o_field_row">
              <label for="setLineDiscounts">Descuentos por Línea en Cotizaciones</label>
              <select id="setLineDiscounts" class="o_select">
                <option value="true" ${s.enable_line_discounts !== false ? 'selected' : ''}>Habilitado (Permitir descuentos individuales por línea)</option>
                <option value="false" ${s.enable_line_discounts === false ? 'selected' : ''}>Deshabilitado</option>
              </select>
            </div>
          </div>
        </div>
      `;
    } else if (activeTab === 'accounting') {
      contentHtml = `
        <div class="o_settings_block" data-section="accounting">
          <h3>Parámetros Tributarios y Contables</h3>
          <div class="o_group">
            <div class="o_field_row">
              <label for="setFiscalRegime">Régimen Tributario</label>
              <input type="text" id="setFiscalRegime" class="o_input" value="${esc(s.fiscal_regime)}" />
            </div>
            <div class="o_field_row">
              <label for="setDefaultPurchaseTax">IVA de Compras por Defecto (%)</label>
              <select id="setDefaultPurchaseTax" class="o_select">
                ${[19, 5, 0].map((t) => `<option value="${t}" ${Number(s.default_purchase_tax ?? 19) === t ? 'selected' : ''}>${t}%</option>`).join('')}
              </select>
            </div>
            <div class="o_field_row">
              <label for="setDefaultFinancingRate">Financiación / Crédito en Facturas por Defecto (%)</label>
              <input type="number" id="setDefaultFinancingRate" class="o_input" value="${Number(s.default_financing_rate ?? 0)}" min="0" max="100" step="any" placeholder="Ej: 10" />
            </div>
          </div>
        </div>

        <div class="o_settings_block" id="blockSettingsAccounting" data-section="accounting-journals">
          <h3>Cuentas Financieras & Medios de Pago</h3>
          <p style="font-size: 0.84rem; color: var(--o-text-muted); margin-bottom: 0.85rem;">
            Configure sus cuentas bancarias, billeteras móviles (Nequi, Daviplata) y cajas en efectivo para recaudos y compras.
          </p>

          <div tabindex="0" role="region" aria-label="Cuentas financieras configuradas" class="table-wrapper" style="margin-bottom: 1.25rem;">
            <table class="o_list_table" style="--label-2: 'Código'; --label-3: 'Nombre'; --label-4: 'Tipo'; --label-5: 'Saldo';">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Nombre de la Cuenta</th>
                  <th>Tipo</th>
                  <th class="text-end">Saldo Actual</th>
                </tr>
              </thead>
              <tbody>
                ${((state.data.accounting && state.data.accounting.journals) || [])
                  .filter((j) => (j.type === 'bank' || j.type === 'cash') && j.active !== false)
                  .map((j) => `
                    <tr>
                      <th><span class="o_badge ${j.code === 'NEQ' ? 'o_badge_info' : j.code === 'DVP' ? 'o_badge_danger' : 'o_badge_success'}">${esc(j.code)}</span></th>
                      <td><strong>${esc(j.name)}</strong></td>
                      <td>${j.type === 'bank' ? 'Banco / Billetera Digital' : 'Caja Efectivo'}</td>
                      <td class="text-end"><strong>${formatMoney(j.balance || 0)}</strong></td>
                    </tr>
                  `).join('')}
              </tbody>
            </table>
          </div>

          <div style="background: var(--o-gray-100); border-radius: 8px; padding: 1.15rem; border: 1px solid var(--o-border-color);">
            <h4 style="font-size: 0.95rem; margin: 0 0 0.75rem 0; font-weight: 600;">Agregar Nueva Cuenta Financiera</h4>
            <div class="o_group" style="margin-bottom: 0.75rem;">
              <div class="o_field_row">
                <label for="newJournalCode">Código Corto (ej. NEQ2, BBVA, CSH2) *</label>
                <input type="text" id="newJournalCode" class="o_input" placeholder="ej. BBVA" maxlength="6" />
              </div>
              <div class="o_field_row">
                <label for="newJournalName">Nombre de la Cuenta *</label>
                <input type="text" id="newJournalName" class="o_input" placeholder="ej. BBVA Cuenta Corriente" />
              </div>
              <div class="o_field_row">
                <label for="newJournalType">Tipo de Cuenta *</label>
                <select id="newJournalType" class="o_select">
                  <option value="bank">Banco / Billetera Digital (Nequi, Daviplata, etc.)</option>
                  <option value="cash">Caja Efectivo</option>
                </select>
              </div>
              <div class="o_field_row">
                <label for="newJournalBalance">Saldo Inicial ($)</label>
                <input type="text" inputmode="numeric" data-money-input="1" id="newJournalBalance" class="o_input" value="0" />
              </div>
            </div>
            <button type="button" class="btn btn-action" id="btnAddJournal">Guardar Cuenta Financiera</button>
          </div>
        </div>
      `;
    } else if (activeTab === 'expenses') {
      contentHtml = `
        <div class="o_settings_block" data-section="expenses">
          <h3>Políticas y Parámetros de Gastos</h3>
          <div class="o_group">
            <div class="o_field_row">
              <label for="setExpenseApproval">Aprobación Gerencial de Gastos</label>
              <select id="setExpenseApproval" class="o_select">
                <option value="true" ${s.expense_approval_required !== false ? 'selected' : ''}>Requerir aprobación antes de contabilizar o pagar</option>
                <option value="false" ${s.expense_approval_required === false ? 'selected' : ''}>Aprobación automática inmediata</option>
              </select>
            </div>
            <div class="o_field_row">
              <label for="setExpenseJournal">Diario Contable Predeterminado de Gastos</label>
              <input type="text" id="setExpenseJournal" class="o_input" value="${esc(s.expense_default_journal || 'EXJ')}" placeholder="EXJ" />
            </div>
          </div>
        </div>
      `;
    } else if (activeTab === 'users') {
      contentHtml = `
        <div class="o_settings_block" data-section="users">
          <h3>Usuarios Activos y Mantenimiento de Base de Datos</h3>
          <div class="o_group" style="margin-bottom: 0.85rem;">
            <div class="o_field_row">
              <label for="setActiveUser">Usuario Activo de Sesión</label>
              <select id="setActiveUser" class="o_select">
                <option value="" ${!s.active_user || !s.active_user.id ? 'selected disabled' : ''}>— Seleccione Usuario Activo —</option>
                ${(s.users || [])
                  .map(
                    (u) =>
                      `<option value="${u.id}" ${s.active_user && Number(s.active_user.id) === Number(u.id) ? 'selected' : ''}>${esc(u.name)} — ${esc(u.role)}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>
          <p style="font-size: 0.84rem; color: var(--o-text-muted); margin-bottom: 0.85rem;">
            Usuarios configurados: ${(s.users || []).map((u) => `<strong>${esc(u.name)}</strong> (${esc(u.role)})`).join(' · ')}
          </p>
          <div style="display: flex; gap: 0.65rem; flex-wrap: wrap;">
            <button type="button" class="btn btn-secondary" id="btnExportDbJson">Exportar Respaldo JSON</button>
            <button type="button" class="btn btn-danger" id="btnResetDemoData">Restaurar Datos de Fábrica</button>
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="o_settings_layout">
        <aside class="o_settings_sidebar" aria-label="Secciones de ajustes">
          <button type="button" class="o_settings_tab ${activeTab === 'general' ? 'is-active' : ''}" data-set-tab="general">
            <img src="/assets/icons/settings.png" alt="" />
            <span>Compañía y General</span>
          </button>
          <button type="button" class="o_settings_tab ${activeTab === 'sales' ? 'is-active' : ''}" data-set-tab="sales">
            <img src="/assets/icons/sales.png" alt="" />
            <span>Ventas</span>
          </button>
          <button type="button" class="o_settings_tab ${activeTab === 'accounting' ? 'is-active' : ''}" data-set-tab="accounting">
            <img src="/assets/icons/accounting.png" alt="" />
            <span>Contabilidad</span>
          </button>
          <button type="button" class="o_settings_tab ${activeTab === 'expenses' ? 'is-active' : ''}" data-set-tab="expenses">
            <img src="/assets/icons/expenses.png" alt="" />
            <span>Gastos</span>
          </button>
          <button type="button" class="o_settings_tab ${activeTab === 'users' ? 'is-active' : ''}" data-set-tab="users">
            <img src="/assets/icons/contacts.png" alt="" />
            <span>Usuarios y Sistema</span>
          </button>
        </aside>

        <div>
          <div class="o_form_statusbar" style="margin-bottom: 1rem;">
            <div class="o_statusbar_buttons">
              <button type="button" class="btn btn-action" id="btnSaveSettings">Guardar Ajustes</button>
              <button type="button" class="btn btn-secondary" id="btnBackHomeFromSettings">Volver al Panel Principal</button>
            </div>
          </div>

          ${contentHtml}
        </div>
      </div>
    `;

    const collectSettingsInputsInto = (target) => {
      const el = (id) => document.getElementById(id);
      if (el('setCompanyName')) target.company_name = el('setCompanyName').value;
      if (el('setCompanyVat')) target.company_vat = el('setCompanyVat').value;
      if (el('setCompanyEmail')) target.company_email = el('setCompanyEmail').value;
      if (el('setCompanyPhone')) target.company_phone = el('setCompanyPhone').value;
      if (el('setCompanyCity')) target.company_city = el('setCompanyCity').value;
      if (el('setCompanyCountry')) target.company_country = el('setCompanyCountry').value;
      if (el('setCompanyAddress')) target.company_address = el('setCompanyAddress').value;
      if (el('setCurrency')) target.currency = el('setCurrency').value;
      if (el('setTheme')) target.theme = el('setTheme').value;

      if (el('setValidityDays')) target.quotation_validity_days = Number(el('setValidityDays').value || 30);
      if (el('setDefaultSaleTax')) target.default_sale_tax = Number(el('setDefaultSaleTax').value ?? 19);
      if (el('setDefaultFinancingRate')) target.default_financing_rate = Math.max(0, Number(el('setDefaultFinancingRate').value ?? 0));
      if (el('setSaleTerms')) target.sale_terms = el('setSaleTerms').value;
      if (el('setLineDiscounts')) target.enable_line_discounts = el('setLineDiscounts').value === 'true';

      if (el('setFiscalRegime')) target.fiscal_regime = el('setFiscalRegime').value;
      if (el('setDefaultPurchaseTax')) target.default_purchase_tax = Number(el('setDefaultPurchaseTax').value ?? 19);

      if (el('setExpenseApproval')) target.expense_approval_required = el('setExpenseApproval').value === 'true';
      if (el('setExpenseJournal')) target.expense_default_journal = el('setExpenseJournal').value;

      if (el('setActiveUser')) target.active_user_id = Number(el('setActiveUser').value || 1);
      return target;
    };

    container.querySelectorAll('[data-set-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        if (state.data && state.data.settings) {
          collectSettingsInputsInto(state.data.settings);
        }
        state.submenu = b.getAttribute('data-set-tab');
        renderSettingsModule();
      });
    });

    const btnBackHome = document.getElementById('btnBackHomeFromSettings');
    if (btnBackHome) {
      btnBackHome.addEventListener('click', openHomeMenu);
    }

    const btnSave = document.getElementById('btnSaveSettings');
    if (btnSave) {
      btnSave.addEventListener('click', () => {
        withActionLock(btnSave, async () => {
          const payload = { ...(state.data.settings || {}) };
          collectSettingsInputsInto(payload);

          const res = await apiCall('/api/settings', 'POST', payload);
          state.data.settings = res.settings;
          updateSystray();
          showToast('Ajustes del sistema guardados.');
        }).catch((err) => showToast(err.message, true));
      });
    }

    const btnAddJournal = document.getElementById('btnAddJournal');
    if (btnAddJournal) {
      btnAddJournal.addEventListener('click', async () => {
        try {
          const codeInput = document.getElementById('newJournalCode');
          const nameInput = document.getElementById('newJournalName');
          const typeInput = document.getElementById('newJournalType');
          const balanceInput = document.getElementById('newJournalBalance');

          const code = (codeInput ? codeInput.value : '').trim().toUpperCase();
          const name = (nameInput ? nameInput.value : '').trim();
          const type = typeInput ? typeInput.value : 'bank';
          const balance = parseMoneyInput(balanceInput ? balanceInput.value : 0);

          if (!code || !name) {
            showToast('El código y el nombre de la cuenta son obligatorios.', true);
            return;
          }

          await apiCall('/api/accounting/journals', 'POST', { code, name, type, balance });
          showToast('Cuenta financiera guardada exitosamente.');
          const res = await fetch('/api/bootstrap');
          if (res.ok) {
            const json = await res.json();
            state.data = json.data;
          }
          renderSettingsModule();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    }

    const btnExport = document.getElementById('btnExportDbJson');
    if (btnExport) {
      btnExport.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'chapp_erp_backup.json';
        a.click();
        URL.revokeObjectURL(url);
      });
    }

    const btnReset = document.getElementById('btnResetDemoData');
    if (btnReset) {
      btnReset.addEventListener('click', async () => {
        try {
          await apiCall('/api/reset', 'POST');
          showToast('Datos de demostración restaurados.');
          renderSettingsModule();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    }

    const waStatusText = document.getElementById('settingsWaStatusText');
    const updateSettingsWaUi = async () => {
      if (!waStatusText) return;
      try {
        const res = await apiCall('/api/whatsapp/status', 'GET');
        if (res.status === 'CONECTADO') {
          waStatusText.innerHTML = `<span style="color: #10b981;">Conectado (+ ${res.connectedNumber || 'OK'})</span>`;
        } else if (res.status === 'ESPERANDO_QR') {
          waStatusText.innerHTML = `<span style="color: #f59e0b;">Esperando escaneo QR</span>`;
        } else if (res.status === 'CONECTANDO') {
          waStatusText.innerHTML = `<span style="color: #38bdf8;">Reconectando sesión activa${res.connectedNumber ? ` (+${res.connectedNumber})` : ''}...</span>`;
          setTimeout(updateSettingsWaUi, 2500);
        } else {
          waStatusText.innerHTML = `<span style="color: #ef4444;">Desconectado</span>`;
        }
      } catch (e) {
        waStatusText.textContent = 'Error consultando estado';
      }
    };
    updateSettingsWaUi();

    const btnSetConnectWa = document.getElementById('btnSettingsConnectWa');
    if (btnSetConnectWa) {
      btnSetConnectWa.addEventListener('click', async () => {
        showWhatsAppQrModal(() => updateSettingsWaUi());
      });
    }

    const btnSetDisconnectWa = document.getElementById('btnSettingsDisconnectWa');
    if (btnSetDisconnectWa) {
      btnSetDisconnectWa.addEventListener('click', async () => {
        try {
          await apiCall('/api/whatsapp/disconnect', 'POST');
          showToast('WhatsApp desvinculado.');
          updateSettingsWaUi();
        } catch (e) {
          showToast(e.message, true);
        }
      });
    }
  }

  // ==================== CHATTER COMPONENT ====================
  function renderChatterHtml(model, record) {
    if (!record || !record.id) {
      return `
        <aside class="o_chatter">
          <div class="o_chatter_header">
            <span>Historial y Notas (Chatter)</span>
          </div>
          <p style="font-size: 0.82rem; color: var(--o-text-muted);">Guarda el registro para habilitar el historial de auditoría y notas.</p>
        </aside>
      `;
    }
    const msgs = (record.chatter || []).slice().reverse();
    const safeRecordImg = typeof sanitizeImageSrc === 'function' ? sanitizeImageSrc(record.receipt_image) : '';
    const hasReceiptAttachment = Boolean(safeRecordImg);
    const anyMsgHasAttachment = msgs.some((m) => Boolean(typeof sanitizeImageSrc === 'function' ? sanitizeImageSrc(m.attachment) : ''));
    const defaultAttName = `Factura_${String(record.receipt_ref || record.reference || record.name || 'Soporte').replace(/[\/\\]/g, '_')}.jpg`;
    return `
      <aside class="o_chatter" aria-label="Historial y notas del documento">
        <div class="o_chatter_header">
          <span>Historial y Auditoría ${record.reference || record.name ? `— <strong>${esc(record.reference || record.name)}</strong>` : ''}</span>
          <div style="display: flex; gap: 6px; align-items: center;">
            ${hasReceiptAttachment ? `<span class="o_badge o_badge_info" title="Archivo adjunto registrado">📎 1 Adjunto</span>` : ''}
            <span class="o_badge o_badge_muted">${msgs.length} evento(s)</span>
          </div>
        </div>
        ${hasReceiptAttachment ? `
          <div class="o_chatter_attachments_box" style="margin-bottom: 0.75rem; padding: 0.65rem 0.85rem; background: var(--o-gray-100); border: 1px solid var(--o-border-color); border-radius: 8px; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap;">
            <div style="display: flex; align-items: center; gap: 0.65rem;">
              <img src="${esc(safeRecordImg)}" alt="Adjunto factura" style="width: 44px; height: 44px; object-fit: cover; border-radius: 6px; cursor: pointer; border: 1px solid var(--o-border-color);" data-lightbox-open="1" data-lightbox-title="${esc(defaultAttName)}" />
              <div>
                <div style="font-size: 0.84rem; font-weight: 700;">${esc(defaultAttName)}</div>
                <div style="font-size: 0.75rem; color: var(--o-text-muted);">Archivo adjunto de factura registrada</div>
              </div>
            </div>
            <div style="display: flex; gap: 6px;">
              <button type="button" class="btn btn-sm btn-secondary" data-lightbox-open="1" data-lightbox-title="${esc(defaultAttName)}">Ver</button>
              <a href="${esc(safeRecordImg)}" download="${esc(defaultAttName)}" class="btn btn-sm btn-secondary" style="text-decoration: none;">Descargar</a>
            </div>
          </div>
        ` : ''}
        <div class="o_chatter_composer">
          <textarea id="chatterInputText" class="o_textarea" rows="2" placeholder="Escribir una nota interna o seguimiento..."></textarea>
          <button type="button" class="btn btn-sm btn-secondary" id="btnSendChatterNote" style="align-self: flex-end;">Publicar Nota</button>
        </div>
        <div class="o_chatter_messages">
          ${msgs
            .map(
              (m, mIdx) => {
                const rawAtt = m.attachment || (!anyMsgHasAttachment && hasReceiptAttachment && mIdx === msgs.length - 1 ? safeRecordImg : '');
                const msgAttachment = typeof sanitizeImageSrc === 'function' ? sanitizeImageSrc(rawAtt) : '';
                const msgAttName = m.attachment_name || defaultAttName;
                return `
              <div class="o_chatter_msg">
                <div class="o_chatter_msg_meta">
                  <strong>${esc(m.author)}</strong>
                  <span>${esc(m.date)}</span>
                </div>
                <div>${esc(m.text)}</div>
                ${msgAttachment ? `
                  <div class="o_chatter_msg_attachment" style="margin-top: 0.5rem; padding: 0.5rem; background: var(--o-view-bg); border: 1px solid var(--o-border-color); border-radius: 6px; display: inline-flex; flex-direction: column; gap: 6px; max-width: 240px;">
                    <img src="${esc(msgAttachment)}" alt="${esc(msgAttName)}" style="max-width: 220px; max-height: 150px; object-fit: contain; border-radius: 4px; cursor: pointer;" data-lightbox-open="1" data-lightbox-title="${esc(msgAttName)}" title="Clic para ampliar foto registrada en el chatter" />
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 0.75rem;">
                      <span style="color: var(--o-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">📎 ${esc(msgAttName)}</span>
                      <a href="${esc(msgAttachment)}" download="${esc(msgAttName)}" style="color: var(--o-action); font-weight: 600; text-decoration: none;">Descargar</a>
                    </div>
                  </div>
                ` : ''}
              </div>
            `;
              }
            )
            .join('')}
        </div>
      </aside>
    `;
  }

  function wireChatterEvents(model, recordId) {
    if (!recordId) return;
    const btn = document.getElementById('btnSendChatterNote');
    const input = document.getElementById('chatterInputText');
    if (btn && input) {
      btn.addEventListener('click', () => {
        withActionLock(btn, async () => {
          const text = input.value.trim();
          if (!text) return;
          input.value = '';
          await apiCall('/api/chatter', 'POST', { model, id: recordId, text });
          showToast('Nota registrada en el historial.');
          renderModuleWorkspace();
        }).catch((err) => showToast(err.message, true));
      });
    }
  }

  // ==================== COMMAND PALETTE (Ctrl+K) ====================
  let activeCmdIndex = 0;

  function openCommandPalette() {
    const dialog = document.getElementById('commandPaletteDialog');
    const input = document.getElementById('commandPaletteInput');
    if (!dialog) return;
    activeCmdIndex = 0;
    input.value = '';
    renderCommandPaletteResults('');
    dialog.showModal();
    input.focus();
  }

  function renderCommandPaletteResults(query) {
    const resultsEl = document.getElementById('commandPaletteResults');
    if (!resultsEl || !state.data) return;
    const rawQ = (query || '').trim();
    const qNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(rawQ) : rawQ.toLowerCase();

    const items = [];

    // 1. Navigation items (Apps and Submenus)
    APPS.forEach((a) => {
      const aNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(a.name) : a.name.toLowerCase();
      if (!qNorm || aNorm.includes(qNorm)) {
        items.push({
          type: 'Módulo',
          label: `Abrir módulo: ${a.name}`,
          action: () => openApp(a.id)
        });
      }
      (a.submenus || []).forEach((sub) => {
        const subNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(sub.label) : sub.label.toLowerCase();
        const matchesSub = qNorm && subNorm.includes(qNorm);
        const matchesAlias = qNorm && (
          (qNorm.includes('factur') && (sub.id === 'out_invoice' || sub.id === 'in_invoice')) ||
          (qNorm.includes('client') && (sub.id === 'customers' || sub.id === 'out_invoice')) ||
          (qNorm.includes('proveed') && (sub.id === 'suppliers' || sub.id === 'in_invoice')) ||
          (qNorm.includes('pedid') && sub.id === 'orders') ||
          (qNorm.includes('cotiz') && sub.id === 'quotations') ||
          (qNorm.includes('product') && sub.id === 'products') ||
          ((qNorm.includes('stock') || qNorm.includes('inventar') || qNorm.includes('existenc')) && sub.id === 'stock') ||
          (qNorm.includes('pago') && sub.id === 'payments')
        );

        if (matchesSub || matchesAlias) {
          items.push({
            type: 'Menú',
            label: `${a.name} / ${sub.label}`,
            action: () => openApp(a.id, { submenu: sub.id })
          });
        }
      });
    });

    if (qNorm) {
      // 2. Facturas y Asientos Contables
      const isInvoiceQuery = qNorm.includes('factur') || qNorm.includes('inv') || qNorm.includes('bill');
      (state.data.accounting?.moves || []).forEach((m) => {
        const nameNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(m.name) : (m.name || '').toLowerCase();
        const partnerNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(m.partner_name) : (m.partner_name || '').toLowerCase();
        const originNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(m.invoice_origin) : (m.invoice_origin || '').toLowerCase();
        if (
          isInvoiceQuery ||
          nameNorm.includes(qNorm) ||
          partnerNorm.includes(qNorm) ||
          originNorm.includes(qNorm)
        ) {
          const moveTitle = m.move_type === 'in_invoice' ? 'Factura Proveedor' : m.move_type === 'out_invoice' ? 'Factura Cliente' : 'Asiento Contable';
          items.push({
            type: 'Contabilidad',
            label: `${moveTitle}: ${m.name} — ${m.partner_name || 'Sin contacto'} (${formatMoney(m.amount_total)})`,
            action: () =>
              openApp('accounting', {
                submenu: m.move_type === 'in_invoice' ? 'in_invoice' : m.move_type === 'out_invoice' ? 'out_invoice' : 'entries',
                viewType: 'form',
                recordId: m.id
              })
          });
        }
      });

      // 3. Contactos
      const isClientQuery = qNorm.includes('client');
      const isSupplierQuery = qNorm.includes('proveed');
      (state.data.contacts || []).forEach((c) => {
        const nameNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(c.name) : (c.name || '').toLowerCase();
        const vatNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(c.vat) : (c.vat || '').toLowerCase();
        const phoneNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(c.phone || c.mobile) : (c.phone || c.mobile || '').toLowerCase();
        const emailNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(c.email) : (c.email || '').toLowerCase();
        const isClient = c.is_customer !== false && c.supplier_rank === 0;
        const isSupplier = c.supplier_rank > 0;

        if (
          (isClientQuery && isClient) ||
          (isSupplierQuery && isSupplier) ||
          nameNorm.includes(qNorm) ||
          vatNorm.includes(qNorm) ||
          phoneNorm.includes(qNorm) ||
          emailNorm.includes(qNorm)
        ) {
          const roleLabel = isSupplier ? 'Proveedor' : c.is_company ? 'Compañía' : 'Cliente';
          items.push({
            type: 'Contacto',
            label: `${c.name} [${roleLabel}] ${c.vat ? `(NIT/CC: ${c.vat})` : ''}`,
            action: () => openApp('contacts', { viewType: 'form', recordId: c.id })
          });
        }
      });

      // 4. Ventas (Cotizaciones y Pedidos)
      const isSaleQuery = qNorm.includes('pedid') || qNorm.includes('cotiz') || qNorm.includes('vent');
      (state.data.sales || []).forEach((s) => {
        const nameNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(s.name) : (s.name || '').toLowerCase();
        const partnerNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(s.partner_name) : (s.partner_name || '').toLowerCase();
        if (isSaleQuery || nameNorm.includes(qNorm) || partnerNorm.includes(qNorm)) {
          const typeLabel = s.state === 'draft' || s.state === 'sent' ? 'Cotización' : 'Pedido de Venta';
          items.push({
            type: 'Ventas',
            label: `${typeLabel} ${s.name} — ${s.partner_name} (${formatMoney(s.amount_total)})`,
            action: () => openApp('sales', { viewType: 'form', recordId: s.id })
          });
        }
      });

      // 5. Productos / Insumos
      const isProductQuery = qNorm.includes('product') || qNorm.includes('insum');
      (state.data.products || []).forEach((p) => {
        const nameNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(p.name) : (p.name || '').toLowerCase();
        const codeNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(p.default_code) : (p.default_code || '').toLowerCase();
        if (isProductQuery || nameNorm.includes(qNorm) || codeNorm.includes(qNorm)) {
          items.push({
            type: 'Producto',
            label: `[${p.default_code || 'PROD'}] ${p.name} (${formatMoney(p.list_price)})`,
            action: () => openApp('sales', { submenu: 'products', viewType: 'form', recordId: p.id })
          });
        }
      });

      // 6. Gastos
      const isExpenseQuery = qNorm.includes('gast');
      (state.data.expenses || []).forEach((e) => {
        const refNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(e.reference) : (e.reference || '').toLowerCase();
        const nameNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(e.name) : (e.name || '').toLowerCase();
        const empNorm = typeof normalizeSearchText === 'function' ? normalizeSearchText(e.employee_name) : (e.employee_name || '').toLowerCase();
        if (isExpenseQuery || refNorm.includes(qNorm) || nameNorm.includes(qNorm) || empNorm.includes(qNorm)) {
          items.push({
            type: 'Gasto',
            label: `${e.reference || 'EXP'} — ${e.name} (${formatMoney(e.total_amount)})`,
            action: () => openApp('expenses', { viewType: 'form', recordId: e.id })
          });
        }
      });
    }

    const displayedItems = items.slice(0, 16);
    window._currentCmdItems = displayedItems;

    if (displayedItems.length === 0) {
      resultsEl.innerHTML = `<div style="text-align: center; color: var(--o-text-muted); padding: 1.5rem; font-size: 0.9rem;">No se encontraron resultados para "${esc(rawQ)}"</div>`;
      return;
    }

    if (activeCmdIndex >= displayedItems.length) activeCmdIndex = 0;

    resultsEl.innerHTML = displayedItems
      .map(
        (it, i) => `
        <button type="button" class="o_cmd_entry"${i === activeCmdIndex ? ' data-focused="true"' : ''} data-cmd-idx="${i}">
          <span class="o_cmd_label">${esc(it.label)}</span>
          <span class="o_badge o_badge_info">${esc(it.type)}</span>
        </button>
      `
      )
      .join('');

    resultsEl.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-cmd-idx'));
        document.getElementById('commandPaletteDialog').close();
        if (displayedItems[idx]) displayedItems[idx].action();
      });
    });
  }

