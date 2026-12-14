const fs = require('fs');
const path = require('path');
const { SupabasePersistence, isSupabaseConfigured } = require('./supabase');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'db.json');

function nowISO() {
  return new Date().toISOString();
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function yearOf(dateStr) {
  const m = String(dateStr || '').trim().match(/^(\d{4})/);
  return m ? m[1] : String(new Date().getUTCFullYear());
}

function addDays(dateStr, days) {
  const d = new Date((dateStr || todayStr()) + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonths(dateStr, monthsToAdd) {
  const clean = String(dateStr || todayStr()).slice(0, 10);
  const parts = clean.split('-').map(Number);
  const y = parts[0] || new Date().getUTCFullYear();
  const m = (parts[1] || 1) - 1;
  const d = parts[2] || 1;
  const targetMonthTotal = m + Number(monthsToAdd || 0);
  const targetYear = y + Math.floor(targetMonthTotal / 12);
  const targetMonth = ((targetMonthTotal % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const finalDay = Math.min(d, maxDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
}

function round2(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

// Reparte un total en n cuotas: base entera (o a centavos) y la ultima cuota absorbe la diferencia (suma exacta).
function splitInstallmentAmounts(total, count) {
  const t = Math.max(0, round2(total));
  const n = Math.max(1, Math.floor(Number(count)) || 1);
  const base = Number.isInteger(t) ? Math.floor(t / n) : Math.floor((t / n) * 100) / 100;
  const amounts = [];
  let accumulated = 0;
  for (let k = 1; k <= n; k++) {
    const amount = k === n ? Math.max(0, round2(t - accumulated)) : base;
    accumulated = round2(accumulated + amount);
    amounts.push(amount);
  }
  return amounts;
}

function isInstallmentPaymentTerm(paymentTerm) {
  const s = String(paymentTerm || '').trim().toLowerCase();
  if (!s || s === 'contado' || s === 'immediate' || s === 'inmediato') return false;
  return true;
}

function getInstallmentsCountFromTerm(paymentTerm) {
  const raw = String(paymentTerm || '').trim();
  const lower = raw.toLowerCase();
  if (!isInstallmentPaymentTerm(raw)) return 1;
  if (lower.includes('15') && lower.includes('d')) return 1;
  if (lower.includes('45') && lower.includes('d')) return 2;
  const matchMonths = lower.match(/(\d+)\s*(?:mes|meses|cuota|cuotas)/i);
  if (matchMonths) return Math.max(1, parseInt(matchMonths[1], 10));
  const matchDays = lower.match(/(\d+)\s*d[ií]a/i);
  if (matchDays) {
    const days = parseInt(matchDays[1], 10);
    return Math.max(1, Math.round(days / 30));
  }
  return 1;
}

function getPaymentPeriodicityFromTerm(paymentTerm, numCuotas) {
  if (!isInstallmentPaymentTerm(paymentTerm)) return 'De contado';
  const lower = String(paymentTerm || '').toLowerCase();
  if (lower.includes('15')) return 'Quincenal';
  if (lower.includes('45')) return '2 Cuotas (30 y 45 Días)';
  return numCuotas >= 1 ? 'Mensual' : 'De contado';
}

function createInitialData() {
  return {
  "meta": {
    "version": "20.0.1.0",
    "based_on": "CHapp ERP Enterprise",
    "sequences": {
      "contact": 1,
      "product": 1,
      "expense": 1,
      "sale": 1,
      "move_inv": 1,
      "move_bill": 1,
      "move_misc": 1,
      "payment": 1,
      "account": 12,
      "tax": 5
    }
  },
  "settings": {
    "company_name": "CH Aluminios",
    "company_vat": "",
    "company_email": "chappdevm@gmail.com",
    "company_phone": "",
    "company_city": "Bogotá D.C.",
    "company_country": "Colombia",
    "company_address": "",
    "currency": "COP",
    "currency_symbol": "$",
    "theme": "dark",
    "quotation_validity_days": 30,
    "enable_line_discounts": true,
    "default_sale_tax": 0,
    "default_purchase_tax": 0,
    "default_financing_rate": 0,
    "fiscal_regime": "Responsable de IVA - Régimen Ordinario",
    "expense_approval_required": true,
    "expense_default_journal": "EXJ",
    "default_bank_journal": "BNK1",
    "sale_terms": "Condiciones de pago y entrega según cotización.",
    "active_user": {
      "id": 1,
      "name": "Administrador CHapp",
      "email": "chappdevm@gmail.com",
      "role": "Administrador General"
    },
    "users": [
      {
        "id": 1,
        "name": "Administrador CHapp",
        "email": "chappdevm@gmail.com",
        "role": "Administrador General",
        "active": true
      }
    ]
  },
  "contacts": [],
  "products": [],
  "expenses": [],
  "sales": [],
  "accounting": {
    "journals": [
      {
        "id": 1,
        "code": "INV",
        "name": "Facturas de Clientes",
        "type": "sale",
        "default_account": "413501"
      },
      {
        "id": 2,
        "code": "BILL",
        "name": "Facturas de Proveedores",
        "type": "purchase",
        "default_account": "519530"
      },
      {
        "id": 3,
        "code": "BNK1",
        "name": "Banco Bancolombia Cta Cte",
        "type": "bank",
        "default_account": "111005",
        "balance": 0
      },
      {
        "id": 4,
        "code": "CSH1",
        "name": "Caja General Efectivo",
        "type": "cash",
        "default_account": "110505",
        "balance": 0
      },
      {
        "id": 5,
        "code": "NEQ",
        "name": "Nequi",
        "type": "bank",
        "default_account": "111010",
        "balance": 0
      },
      {
        "id": 6,
        "code": "DVP",
        "name": "Daviplata",
        "type": "bank",
        "default_account": "111015",
        "balance": 0
      },
      {
        "id": 7,
        "code": "EXJ",
        "name": "Gastos de Empleados",
        "type": "purchase",
        "default_account": "510506"
      }
    ],
    "accounts": [
      {
        "id": 1,
        "code": "110505",
        "name": "Caja General",
        "type": "Activo Corriente / Liquidez",
        "reconcile": false
      },
      {
        "id": 2,
        "code": "111005",
        "name": "Bancos Nacionales - Moneda Funcional",
        "type": "Activo Corriente / Banco",
        "reconcile": false
      },
      {
        "id": 3,
        "code": "130505",
        "name": "Clientes Nacionales (Cuentas por Cobrar)",
        "type": "Por Cobrar",
        "reconcile": true
      },
      {
        "id": 4,
        "code": "220505",
        "name": "Proveedores Nacionales (Cuentas por Pagar)",
        "type": "Por Pagar",
        "reconcile": true
      },
      {
        "id": 5,
        "code": "233595",
        "name": "Costos y Gastos por Pagar / Reembolsos",
        "type": "Pasivo Corriente",
        "reconcile": true
      },
      {
        "id": 6,
        "code": "240801",
        "name": "IVA Generado en Ventas (19%)",
        "type": "Impuestos Pasivo",
        "reconcile": false
      },
      {
        "id": 7,
        "code": "240802",
        "name": "IVA Descontable en Compras y Gastos (19%)",
        "type": "Impuestos Activo",
        "reconcile": false
      },
      {
        "id": 8,
        "code": "310505",
        "name": "Capital Suscrito y Pagado",
        "type": "Patrimonio",
        "reconcile": false
      },
      {
        "id": 9,
        "code": "413501",
        "name": "Ingresos por Servicios de Software y Consultoría",
        "type": "Ingresos Operacionales",
        "reconcile": false
      },
      {
        "id": 10,
        "code": "510506",
        "name": "Gastos de Viaje, Viáticos y Representación",
        "type": "Gastos de Administración",
        "reconcile": false
      },
      {
        "id": 11,
        "code": "519530",
        "name": "Gastos de Tecnología, Licencias y Suministros",
        "type": "Gastos Operacionales",
        "reconcile": false
      }
    ],
    "taxes": [
      {
        "id": 1,
        "name": "IVA 19% Ventas",
        "amount": 19,
        "type_tax_use": "sale",
        "account_code": "240801",
        "active": true
      },
      {
        "id": 2,
        "name": "IVA 19% Compras",
        "amount": 19,
        "type_tax_use": "purchase",
        "account_code": "240802",
        "active": true
      },
      {
        "id": 3,
        "name": "IVA 5% Servicios Especiales",
        "amount": 5,
        "type_tax_use": "sale",
        "account_code": "240801",
        "active": true
      },
      {
        "id": 4,
        "name": "Exento / Excluido 0%",
        "amount": 0,
        "type_tax_use": "all",
        "account_code": "240801",
        "active": true
      }
    ],
    "moves": [],
    "payments": []
  },
  "inventory_moves": []
};
}

function cleanDigits(val) {
  if (!val) return '';
  return String(val).replace(/\D/g, '');
}

function normalizeSupplierName(name) {
  if (!name) return '';
  let str = String(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Remove corporate entity suffixes
  str = str
    .replace(/\b(s\.?\s*a\.?\s*s\.?|sociedad por acciones simplificada)\b/gi, ' ')
    .replace(/\b(s\.?\s*a\.?|sociedad anonima)\b/gi, ' ')
    .replace(/\b(ltda\.?|limitada)\b/gi, ' ')
    .replace(/\b(e\.?\s*u\.?|empresa unipersonal)\b/gi, ' ')
    .replace(/\b(s\.?\s*en\s*c\.?)\b/gi, ' ')
    .replace(/\b(cia\.?|compania|corp\.?|inc\.?)\b/gi, ' ')
    .replace(/\b(sucursal colombia)\b/gi, ' ')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip trailing 's' if word > 5 chars (e.g. tuberias -> tuberia)
  if (str.endsWith('s') && str.length > 5) {
    str = str.slice(0, -1);
  }
  return str;
}

function levenshteinDist(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
    }
  }
  return d[m][n];
}

function isSupplierMatch(nameA, nameB) {
  const nA = normalizeSupplierName(nameA);
  const nB = normalizeSupplierName(nameB);
  if (!nA || !nB) return false;
  if (nA === nB) return true;

  if (nA + 's' === nB || nB + 's' === nA) return true;

  if (nA.includes(nB) || nB.includes(nA)) {
    const minLen = Math.min(nA.length, nB.length);
    const maxLen = Math.max(nA.length, nB.length);
    if (minLen / maxLen >= 0.7) return true;
  }

  const maxLen = Math.max(nA.length, nB.length);
  const dist = levenshteinDist(nA, nB);
  if (maxLen >= 5 && dist <= 1) return true;
  if (maxLen >= 8 && dist <= 2) return true;

  return false;
}


function areSaleLinesSemanticEqual(linesA = [], linesB = []) {
  if (!Array.isArray(linesA) || !Array.isArray(linesB)) return false;
  if (linesA.length !== linesB.length) return false;
  for (let i = 0; i < linesA.length; i++) {
    const a = linesA[i];
    const b = linesB[i];
    if (Number(a.product_id) !== Number(b.product_id)) return false;
    if (Number(a.measure || 1) !== Number(b.measure || 1)) return false;
    if (Number(a.quantity) !== Number(b.quantity)) return false;
    if (Number(a.price_unit) !== Number(b.price_unit)) return false;
    if (Number(a.discount || 0) !== Number(b.discount || 0)) return false;
    if (Number(a.tax_rate ?? 0) !== Number(b.tax_rate ?? 0)) return false;
    if (String(a.description || a.product_name || '').trim() !== String(b.description || b.product_name || '').trim()) return false;
  }
  return true;
}

function areMoveLinesSemanticEqual(linesA = [], linesB = []) {
  if (!Array.isArray(linesA) || !Array.isArray(linesB)) return false;
  if (linesA.length !== linesB.length) return false;
  for (let i = 0; i < linesA.length; i++) {
    const a = linesA[i];
    const b = linesB[i];
    if (Number(a.product_id) !== Number(b.product_id)) return false;
    if (Number(a.quantity) !== Number(b.quantity)) return false;
    if (Number(a.price_unit) !== Number(b.price_unit)) return false;
    if (Number(a.discount || 0) !== Number(b.discount || 0)) return false;
    if (Number(a.tax_rate ?? 0) !== Number(b.tax_rate ?? 0)) return false;
    if (String(a.name || a.description || '').trim() !== String(b.name || b.description || '').trim()) return false;
  }
  return true;
}

function areExpenseItemsSemanticEqual(itemsA = [], itemsB = []) {
  if (!Array.isArray(itemsA) || !Array.isArray(itemsB)) return false;
  if (itemsA.length !== itemsB.length) return false;
  for (let i = 0; i < itemsA.length; i++) {
    const a = itemsA[i];
    const b = itemsB[i];
    if (Number(a.product_id || 0) !== Number(b.product_id || 0)) return false;
    if (Number(a.quantity) !== Number(b.quantity)) return false;
    if (Number(a.price_unit || 0) !== Number(b.price_unit || 0)) return false;
    if (Number(a.subtotal || 0) !== Number(b.subtotal || 0)) return false;
    if (Number(a.tax_rate || 0) !== Number(b.tax_rate || 0)) return false;
    if (Number(a.tax_amount || 0) !== Number(b.tax_amount || 0)) return false;
    if (Number(a.total || 0) !== Number(b.total || 0)) return false;
    if (String(a.description || '').trim() !== String(b.description || '').trim()) return false;
  }
  return true;
}

function normalizeInsumoKey(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !['de', 'del', 'la', 'el', 'los', 'las', 'para', 'en', 'con', 'por'].includes(w))
    .map((w) => {
      if (w.length > 4 && w.endsWith('es') && !['mes', 'tres'].includes(w)) return w.slice(0, -2);
      if (w.length > 3 && w.endsWith('s')) return w.slice(0, -1);
      return w;
    })
    .join(' ')
    .trim();
}

function isInsumoNameMatch(nameA, nameB) {
  const kA = normalizeInsumoKey(nameA);
  const kB = normalizeInsumoKey(nameB);
  if (!kA || !kB) return false;
  if (kA === kB) return true;
  const digitsA = kA.replace(/\D/g, '');
  const digitsB = kB.replace(/\D/g, '');
  if (digitsA === digitsB && Math.min(kA.length, kB.length) >= 6) {
    // Evitar agrupar insumos con identificadores cortos distintos (ej. "Insumo X" vs "Insumo Y", "Tipo A" vs "Tipo B")
    const shortA = kA.split(' ').filter((w) => w.length <= 2).join('|');
    const shortB = kB.split(' ').filter((w) => w.length <= 2).join('|');
    if (shortA !== shortB) return false;
    if (levenshteinDist(kA, kB) <= 1) return true;
  }
  return false;
}

function isInsumoProduct(p) {
  if (!p) return false;
  if (p.is_insumo === true || p.type === 'insumo') return true;
  if (p.is_insumo === false) return false;
  if (p.can_be_expensed === true && p.can_be_sold === false) return true;
  return false;
}

class ERPStore {
  constructor(dbPath = DEFAULT_DB_PATH, options = {}) {
    this.dbPath = dbPath;
    this.options = options;
    const isTestPath = typeof dbPath === 'string' && dbPath.includes('chapp_erp_test_');
    const useSupabase = options.useSupabase !== undefined
      ? Boolean(options.useSupabase)
      : (process.env.NODE_ENV !== 'test' && !isTestPath && isSupabaseConfigured());
    this.supabase = useSupabase ? new SupabasePersistence() : null;
    this.data = null;
    this._hasSyncedOnce = false;
    this._lastSyncTime = 0;
    this._syncPromise = null;
    this.load();
    if (this.supabase && this.supabase.isReady() && !isTestPath && options.autoSync !== false) {
      this.ensureSynced(0).catch(() => {});
    }
  }

  load() {
    try {
      if (fs.existsSync(this.dbPath)) {
        const raw = fs.readFileSync(this.dbPath, 'utf8');
        this.data = JSON.parse(raw);
        if (this.data && this.data.accounting && Array.isArray(this.data.accounting.journals)) {
          const jList = this.data.accounting.journals;
          if (!jList.some((j) => j.code === 'NEQ')) {
            jList.push({ id: 5, code: 'NEQ', name: 'Nequi', type: 'bank', default_account: '111010', balance: 0, active: true });
          }
          if (!jList.some((j) => j.code === 'DVP')) {
            jList.push({ id: 6, code: 'DVP', name: 'Daviplata', type: 'bank', default_account: '111015', balance: 0, active: true });
          }
        }
        if (!Array.isArray(this.data.inventory_moves)) {
          this.data.inventory_moves = [];
        }
        if (Array.isArray(this.data.expenses) && this.data.expenses.length > 0) {
          this.data.inventory_moves = [];
          const sortedExp = [...this.data.expenses].sort((a, b) => Number(a.id) - Number(b.id));
          sortedExp.forEach((e) => this.syncExpenseToInventory(e));
          const sortedBills = [...((this.data.accounting && this.data.accounting.moves) || [])].sort((a, b) => Number(a.id) - Number(b.id));
          sortedBills.forEach((m) => {
            if (m.move_type === 'in_invoice' && m.state === 'posted') {
              this.syncBillToInventory(m);
            }
          });
        }
        this.recomputeInventoryStock();
        this.updateSequencesFromData();
      } else {
        this.data = createInitialData();
        this.updateSequencesFromData();
        this.save();
      }
    } catch (err) {
      this.data = createInitialData();
      this.updateSequencesFromData();
      this.save();
    }
  }

  async ensureSynced(maxAgeMs = 0) {
    if (!this.supabase || !this.supabase.isReady()) return;
    const now = Date.now();
    const needsSync = !this._hasSyncedOnce || !this._lastSyncTime || maxAgeMs <= 0 || (now - this._lastSyncTime >= maxAgeMs);
    if (!needsSync) return;

    if (this._syncPromise) {
      return this._syncPromise;
    }
    this._syncPromise = (async () => {
      try {
        await this.syncFromSupabaseIfAvailable();
      } finally {
        this._syncPromise = null;
      }
    })();
    return this._syncPromise;
  }

  async syncFromSupabaseIfAvailable() {
    if (!this.supabase || !this.supabase.isReady()) return;
    try {
      const remote = await this.supabase.loadAll(this.data);
      if (remote) {
        const isServiceRole = Boolean(this.supabase.config && this.supabase.config.isServiceRole);

        // Helper to decide if local data should be preserved rather than wiped
        const shouldPreserveLocal = (remoteArr, localArr) => {
          if (!Array.isArray(remoteArr)) return true;
          // If remote is empty, but local has items, and it's not a verified service_role: protect against RLS wipe
          if (remoteArr.length === 0 && !isServiceRole && Array.isArray(localArr) && localArr.length > 0) {
            return true;
          }
          return false;
        };

        const preserveLocalChatter = (remoteArr, localArr) => {
          if (!Array.isArray(remoteArr) || !Array.isArray(localArr)) return;
          for (const rem of remoteArr) {
            const loc = localArr.find((x) => Number(x.id) === Number(rem.id));
            if (loc && Array.isArray(loc.chatter) && loc.chatter.length > 0) {
              if (!Array.isArray(rem.chatter) || rem.chatter.length === 0) {
                rem.chatter = [...loc.chatter];
              } else {
                const existingKeys = new Set(rem.chatter.map((m) => `${m.id || ''}_${m.text || ''}`));
                for (const msg of loc.chatter) {
                  const key = `${msg.id || ''}_${msg.text || ''}`;
                  if (!existingKeys.has(key)) {
                    rem.chatter.push(msg);
                  }
                }
              }
            }
          }
        };

        if (Array.isArray(remote.contacts) && !shouldPreserveLocal(remote.contacts, this.data.contacts)) {
          preserveLocalChatter(remote.contacts, this.data.contacts);
          this.data.contacts = remote.contacts;
        }
        if (Array.isArray(remote.products) && !shouldPreserveLocal(remote.products, this.data.products)) {
          this.data.products = remote.products;
        }
        if (Array.isArray(remote.expenses) && !shouldPreserveLocal(remote.expenses, this.data.expenses)) {
          preserveLocalChatter(remote.expenses, this.data.expenses);
          this.data.expenses = remote.expenses;
        }
        if (Array.isArray(remote.sales) && !shouldPreserveLocal(remote.sales, this.data.sales)) {
          preserveLocalChatter(remote.sales, this.data.sales);
          this.data.sales = remote.sales;
        }
        if (this.data.accounting) {
          if (Array.isArray(remote.moves) && !shouldPreserveLocal(remote.moves, this.data.accounting.moves)) {
            preserveLocalChatter(remote.moves, this.data.accounting.moves);
            this.data.accounting.moves = remote.moves;
          }
          if (Array.isArray(remote.payments) && !shouldPreserveLocal(remote.payments, this.data.accounting.payments)) {
            this.data.accounting.payments = remote.payments;
          }
        }
        if (remote.settings) {
          this.data.settings = remote.settings;
        }

        const existingProdIdsBefore = new Set((this.data.products || []).map((p) => Number(p.id)));
        const newlyCreatedInsumos = [];
        this.data.inventory_moves = [];
        const sortedExpenses = [...(this.data.expenses || [])].sort((a, b) => Number(a.id) - Number(b.id));
        for (const exp of sortedExpenses) {
          const touched = this.syncExpenseToInventory(exp) || [];
          for (const tp of touched) {
            if (!existingProdIdsBefore.has(Number(tp.id)) && !newlyCreatedInsumos.some((x) => Number(x.id) === Number(tp.id))) {
              newlyCreatedInsumos.push(tp);
            }
          }
        }
        const sortedMoves = [...((this.data.accounting && this.data.accounting.moves) || [])].sort((a, b) => Number(a.id) - Number(b.id));
        for (const mv of sortedMoves) {
          if (mv.move_type === 'in_invoice' && mv.state === 'posted') {
            const touched = this.syncBillToInventory(mv) || [];
            for (const tp of touched) {
              if (!existingProdIdsBefore.has(Number(tp.id)) && !newlyCreatedInsumos.some((x) => Number(x.id) === Number(tp.id))) {
                newlyCreatedInsumos.push(tp);
              }
            }
          }
        }
        this.recomputeInventoryStock();
        this.updateSequencesFromData();
        this.save();

        if (newlyCreatedInsumos.length > 0 && this.supabase) {
          for (const insumoProd of newlyCreatedInsumos) {
            try {
              await this.supabase.saveProduct(insumoProd);
            } catch (_) {
              // ignore individual sync error
            }
          }
        }
      }
      this._hasSyncedOnce = true;
      this._lastSyncTime = Date.now();
    } catch (err) {
      console.warn('[Store] syncFromSupabase error:', err.message);
    }
  }

  updateSequencesFromData() {
    if (!this.data) return;
    if (!this.data.meta) this.data.meta = { sequences: {} };
    if (!this.data.meta.sequences) this.data.meta.sequences = {};
    const seq = this.data.meta.sequences;

    // Contacts
    const maxContact = (this.data.contacts || []).reduce((m, c) => Math.max(m, Number(c.id) || 0), 0);
    seq.contact = Math.max(seq.contact || 1, maxContact + 1);

    // Products
    const maxProduct = (this.data.products || []).reduce((m, p) => Math.max(m, Number(p.id) || 0), 0);
    seq.product = Math.max(seq.product || 1, maxProduct + 1);

    // Expenses: check ID and reference numbers (e.g. EXP/2026/0005)
    let maxExpense = (this.data.expenses || []).reduce((m, e) => Math.max(m, Number(e.id) || 0), 0);
    (this.data.expenses || []).forEach((e) => {
      const match = e.reference && String(e.reference).match(/(\d+)$/);
      if (match) maxExpense = Math.max(maxExpense, parseInt(match[1], 10));
    });
    seq.expense = Math.max(seq.expense || 1, maxExpense + 1);

    // Sales: check ID and order names (e.g. S00007)
    let maxSale = (this.data.sales || []).reduce((m, s) => Math.max(m, Number(s.id) || 0), 0);
    (this.data.sales || []).forEach((s) => {
      const match = s.name && String(s.name).match(/(\d+)$/);
      if (match) maxSale = Math.max(maxSale, parseInt(match[1], 10));
    });
    seq.sale = Math.max(seq.sale || 1, maxSale + 1);

    // Accounting moves & prefixes
    const moves = (this.data.accounting && this.data.accounting.moves) || [];
    let maxInv = moves.filter((m) => m.move_type === 'out_invoice').reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
    let maxBill = moves.filter((m) => m.move_type === 'in_invoice').reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
    let maxMisc = moves.filter((m) => m.move_type === 'entry').reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);

    // Inventory moves sequence
    const maxInvMove = (this.data.inventory_moves || []).reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
    seq.inventory_move = Math.max(seq.inventory_move || 1, maxInvMove + 1);

    moves.forEach((m) => {
      const match = m.name && String(m.name).match(/(\d+)$/);
      const num = match ? parseInt(match[1], 10) : 0;
      const id = Number(m.id) || 0;
      const val = Math.max(num, id);
      if (m.move_type === 'out_invoice' || (m.name && m.name.startsWith('INV/'))) {
        maxInv = Math.max(maxInv, val);
      } else if (m.move_type === 'in_invoice' || (m.name && m.name.startsWith('BILL/'))) {
        maxBill = Math.max(maxBill, val);
      } else {
        maxMisc = Math.max(maxMisc, val);
      }
    });

    seq.move_inv = Math.max(seq.move_inv || 1, maxInv + 1);
    seq.move_bill = Math.max(seq.move_bill || 1, maxBill + 1);
    seq.move_misc = Math.max(seq.move_misc || 1, maxMisc + 1);

    // Payments: check ID and payment names (e.g. PAY/2026/0003)
    const payments = (this.data.accounting && this.data.accounting.payments) || [];
    let maxPay = payments.reduce((m, p) => Math.max(m, Number(p.id) || 0), 0);
    payments.forEach((p) => {
      const match = p.name && String(p.name).match(/(\d+)$/);
      if (match) maxPay = Math.max(maxPay, parseInt(match[1], 10));
    });
    seq.payment = Math.max(seq.payment || 1, maxPay + 1);
  }

  save() {
    try {
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.dbPath, JSON.stringify(this.data, null, 2), 'utf8');
    } catch (err) {
      if (err.code === 'EROFS' || err.code === 'EACCES' || err.code === 'EPERM') {
        // Read-only filesystem in serverless environments (e.g. Vercel)
      } else {
        console.warn('[Store] Local file write error:', err.message);
      }
    }
  }

  async reset() {
    this.data = createInitialData();
    this.save();
    if (this.supabase) {
      await this.supabase.resetData();
    }
    return this.getBootstrapState();
  }

  nextSeq(key) {
    if (!this.data.meta.sequences[key]) {
      this.data.meta.sequences[key] = 1;
    }
    const val = this.data.meta.sequences[key];
    this.data.meta.sequences[key] += 1;
    return val;
  }

  padSeq(num, len = 4) {
    return String(num).padStart(len, '0');
  }

  formatNowShort() {
    const d = new Date();
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }

  nextChatterId() {
    this._chatterSeq = (this._chatterSeq || 0) + 1;
    return Date.now() * 1000 + (this._chatterSeq % 1000);
  }

  getActiveAuthor() {
    return (this.data.settings && this.data.settings.active_user && this.data.settings.active_user.name) || 'Administrador CHapp';
  }

  // Enriches contacts with smart-button statistics (linked sales, invoices, expenses)
  getEnrichedContacts() {
    return this.data.contacts.map((c) => {
      const sales = this.data.sales.filter((s) => Number(s.partner_id) === Number(c.id) && s.state !== 'cancel');
      const moves = this.data.accounting.moves.filter(
        (m) => Number(m.partner_id) === Number(c.id) && m.state === 'posted' && (m.move_type === 'out_invoice' || m.move_type === 'in_invoice')
      );
      const expenses = this.data.expenses.filter((e) => Number(e.partner_id) === Number(c.id));
      return {
        ...c,
        sales_count: sales.length,
        sales_total: round2(sales.reduce((acc, s) => acc + Number(s.amount_total || 0), 0)),
        invoices_count: moves.length,
        invoiced_total: round2(moves.reduce((acc, m) => acc + Number(m.amount_total || 0), 0)),
        expenses_count: expenses.length
      };
    });
  }

  getSummaryKPIs() {
    const salesConfirmed = this.data.sales.filter((s) => s.state === 'sale' || s.state === 'delivered');
    const quotations = this.data.sales.filter((s) => s.state === 'draft' || s.state === 'sent');
    const expensesToSubmit = this.data.expenses.filter((e) => e.state === 'draft');
    const expensesSubmitted = this.data.expenses.filter((e) => e.state === 'submitted');
    const expensesApproved = this.data.expenses.filter((e) => e.state === 'approved');
    const expensesPosted = this.data.expenses.filter((e) => e.state === 'posted');
    const expensesPaid = this.data.expenses.filter((e) => e.state === 'paid');

    const outInvoices = (this.data.accounting && this.data.accounting.moves || []).filter((m) => m.move_type === 'out_invoice' && m.state === 'posted');
    const inInvoices = (this.data.accounting && this.data.accounting.moves || []).filter((m) => m.move_type === 'in_invoice' && m.state === 'posted');
    const payments = (this.data.accounting && this.data.accounting.payments || []);
    const journals = (this.data.accounting && this.data.accounting.journals || []);

    // 1. Dinero real recaudado (cobros de clientes) y pagado (proveedores/gastos)
    const collectedRevenue = round2(
      payments
        .filter((p) => p.payment_type === 'inbound' && p.state !== 'cancel')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0)
    );

    const totalExpensesAll = round2(
      (this.data.expenses || [])
        .filter((e) => e.state !== 'cancel')
        .reduce((sum, e) => sum + Number(e.total_amount || 0), 0)
    );
    const paymentsOutTotal = round2(
      payments
        .filter((p) => p.payment_type === 'outbound' && p.state !== 'cancel')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0)
    );
    // El gasto siempre se asume pagado
    const expensesPaidTotal = Math.max(totalExpensesAll, paymentsOutTotal);

    const netCashBalance = round2(collectedRevenue - expensesPaidTotal);

    // 2. Desglose detallado por Cuenta Financiera / Diario
    const bankCashJournals = journals.filter((j) => (j.type === 'bank' || j.type === 'cash') && j.active !== false);
    const accountsSummary = bankCashJournals.map((j) => {
      const inAmount = round2(
        payments
          .filter((p) => p.journal_code === j.code && p.payment_type === 'inbound' && p.state !== 'cancel')
          .reduce((sum, p) => sum + Number(p.amount || 0), 0)
      );
      const outAmount = round2(
        payments
          .filter((p) => p.journal_code === j.code && p.payment_type === 'outbound' && p.state !== 'cancel')
          .reduce((sum, p) => sum + Number(p.amount || 0), 0)
      );
      return {
        id: j.id,
        code: j.code,
        name: j.name,
        type: j.type,
        balance: Number(j.balance || 0),
        inbound_total: inAmount,
        outbound_total: outAmount,
        net_flow: round2(inAmount - outAmount)
      };
    });

    // 3. Gráfica 1: Mes actual (Ingresos recaudados vs Gastos pagados)
    const currentMonthKey = new Date().toISOString().slice(0, 7);
    const monthInflow = round2(
      payments
        .filter((p) => p.payment_type === 'inbound' && p.state !== 'cancel' && (p.date || '').startsWith(currentMonthKey))
        .reduce((sum, p) => sum + Number(p.amount || 0), 0)
    );
    // Gastos del mes: toma el total de gastos ya que el gasto siempre se asume que está pagado
    const monthExpensesTotal = round2(
      (this.data.expenses || [])
        .filter((e) => e.state !== 'cancel' && (e.date || '').startsWith(currentMonthKey))
        .reduce((sum, e) => sum + Number(e.total_amount || 0), 0)
    );
    const monthOutPayments = round2(
      payments
        .filter((p) => p.payment_type === 'outbound' && p.state !== 'cancel' && (p.date || '').startsWith(currentMonthKey))
        .reduce((sum, p) => sum + Number(p.amount || 0), 0)
    );
    const monthOutflow = Math.max(monthExpensesTotal, monthOutPayments);
    const monthMarginPct = monthInflow > 0 ? Math.round(((monthInflow - monthOutflow) / monthInflow) * 100) : 0;

    // 4. Gráfica 2: Histórico mensual últimos 6 meses
    const monthlyFinancials = [];
    const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const key = `${y}-${m}`;
      const label = `${monthNames[d.getMonth()]} ${String(y).slice(-2)}`;

      const mIn = round2(
        payments
          .filter((p) => p.payment_type === 'inbound' && p.state !== 'cancel' && (p.date || '').startsWith(key))
          .reduce((sum, p) => sum + Number(p.amount || 0), 0)
      );
      const mExpensesTotal = round2(
        (this.data.expenses || [])
          .filter((e) => e.state !== 'cancel' && (e.date || '').startsWith(key))
          .reduce((sum, e) => sum + Number(e.total_amount || 0), 0)
      );
      const mOutPayments = round2(
        payments
          .filter((p) => p.payment_type === 'outbound' && p.state !== 'cancel' && (p.date || '').startsWith(key))
          .reduce((sum, p) => sum + Number(p.amount || 0), 0)
      );
      const mOut = Math.max(mExpensesTotal, mOutPayments);
      monthlyFinancials.push({
        key,
        label,
        inflow: mIn,
        outflow: mOut,
        net: round2(mIn - mOut)
      });
    }

    // 5. Gráfica 3: Distribución de ingresos por cuenta y gastos por proveedor/categoría
    const inflowByAccount = accountsSummary
      .filter((a) => a.inbound_total > 0)
      .map((a) => ({
        code: a.code,
        name: a.name,
        amount: a.inbound_total,
        percentage: collectedRevenue > 0 ? Math.round((a.inbound_total / collectedRevenue) * 100) : 0
      }));

    // Desglose de gastos por proveedor
    const supplierExpensesMap = {};
    (this.data.expenses || []).forEach((e) => {
      const supp = e.partner_name || 'Proveedor General';
      supplierExpensesMap[supp] = (supplierExpensesMap[supp] || 0) + Number(e.total_amount || 0);
    });
    const totalExpAll = Object.values(supplierExpensesMap).reduce((a, b) => a + b, 0);
    const expenseBreakdown = Object.entries(supplierExpensesMap)
      .map(([name, amount]) => ({
        name,
        amount: round2(amount),
        percentage: totalExpAll > 0 ? Math.round((amount / totalExpAll) * 100) : 0
      }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6);

    // 6. Últimos movimientos de caja/bancos
    const recentCashFlows = [...payments]
      .filter((p) => p.state !== 'cancel')
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || Number(b.id) - Number(a.id))
      .slice(0, 8)
      .map((p) => ({
        id: p.id,
        name: p.name,
        date: p.date,
        type: p.payment_type, // 'inbound' | 'outbound'
        partner_name: p.partner_name || (p.payment_type === 'inbound' ? 'Cliente' : 'Proveedor'),
        ref: p.ref || '',
        journal_code: p.journal_code,
        journal_name: p.journal_name,
        amount: Number(p.amount || 0)
      }));

    return {
      contacts_total: this.data.contacts.length,
      companies_total: this.data.contacts.filter((c) => c.is_company).length,
      customers_total: this.data.contacts.filter((c) => Number(c.customer_rank) > 0).length,
      suppliers_total: this.data.contacts.filter((c) => Number(c.supplier_rank) > 0).length,
      quotations_count: quotations.length,
      quotations_total: round2(quotations.reduce((s, o) => s + Number(o.amount_total || 0), 0)),
      sales_orders_count: salesConfirmed.length,
      sales_orders_total: round2(salesConfirmed.reduce((s, o) => s + Number(o.amount_total || 0), 0)),
      to_invoice_count: salesConfirmed.filter((s) => s.invoice_status === 'to invoice').length,
      expenses_draft_total: round2(expensesToSubmit.reduce((s, e) => s + Number(e.total_amount || 0), 0)),
      expenses_submitted_total: round2(expensesSubmitted.reduce((s, e) => s + Number(e.total_amount || 0), 0)),
      expenses_approved_total: round2(expensesApproved.reduce((s, e) => s + Number(e.total_amount || 0), 0)),
      expenses_reimburse_total: round2(expensesPosted.reduce((s, e) => s + Number(e.total_amount || 0), 0)),
      expenses_paid_total: expensesPaidTotal || round2(expensesPaid.reduce((s, e) => s + Number(e.total_amount || 0), 0)),
      collected_revenue: collectedRevenue,
      net_cash_balance: netCashBalance,
      receivables_residual: round2(outInvoices.reduce((s, m) => s + Number(m.amount_residual || 0), 0)),
      invoiced_revenue: round2(outInvoices.reduce((s, m) => s + Number(m.amount_total || 0), 0)),
      payables_residual: round2(inInvoices.reduce((s, m) => s + Number(m.amount_residual || 0), 0)),
      accounts_summary: accountsSummary,
      current_month_financials: {
        inflow: monthInflow,
        outflow: monthOutflow,
        net: round2(monthInflow - monthOutflow),
        margin_pct: monthMarginPct
      },
      monthly_financials: monthlyFinancials,
      inflow_by_account: inflowByAccount,
      expense_breakdown: expenseBreakdown,
      recent_cash_flows: recentCashFlows
    };
  }

  normalizeSaleContractInstallments(order) {
    if (!order || typeof order !== 'object') return;
    if (!order.contract_data || typeof order.contract_data !== 'object') {
      order.contract_data = {};
    }
    const cd = order.contract_data;
    const term = String(order.payment_term || '').trim();
    const isCredit = isInstallmentPaymentTerm(term);
    const numCuotasFromTerm = getInstallmentsCountFromTerm(term);

    const rawCount = cd.installments_count !== undefined && cd.installments_count !== '' ? Number(cd.installments_count) : 0;
    let effectiveCuotas = numCuotasFromTerm;
    if (rawCount > 1 && numCuotasFromTerm <= 1 && isCredit) {
      effectiveCuotas = rawCount;
    } else if (numCuotasFromTerm > 1) {
      effectiveCuotas = numCuotasFromTerm;
    } else if (rawCount > 0) {
      effectiveCuotas = rawCount;
    } else {
      effectiveCuotas = 1;
    }
    if (!isCredit) effectiveCuotas = 1;

    cd.installments_count = String(effectiveCuotas);
    const downPayment = cd.down_payment !== undefined && cd.down_payment !== '' ? Math.max(0, Number(cd.down_payment) || 0) : 0;
    const totalAmount = Math.max(0, Number(order.amount_total || 0));
    const financedTotal = Math.max(0, round2(totalAmount - downPayment));
    const equalInstallmentVal = effectiveCuotas > 0 ? splitInstallmentAmounts(financedTotal, effectiveCuotas)[0] : 0;
    cd.installment_amount = String(equalInstallmentVal);

    if (isCredit) {
      if (!cd.payment_dates || cd.payment_dates === 'De contado') {
        cd.payment_dates = getPaymentPeriodicityFromTerm(term, effectiveCuotas);
      }
    } else {
      cd.payment_dates = 'De contado';
    }
  }

  normalizeExpensesAndMoves() {
    (this.data.expenses || []).forEach((exp) => {
      if (!exp || typeof exp !== 'object') return;
      if (Array.isArray(exp.items) && exp.items.length > 0) {
        let fixedAny = false;
        exp.items.forEach((it) => {
          const qty = Math.max(0.001, Number(it.quantity || 1));
          const rate = Math.max(0, Number(it.tax_rate || 0));
          const sub = Math.max(0, round2(Number(it.subtotal || 0) || qty * Number(it.price_unit || 0)));
          const rawTax = Number(it.tax_amount ?? 0);
          const rawTot = Number(it.total ?? 0);
          if (rawTax < 0 || (sub > 0 && rawTot <= 0)) {
            const tax = round2(sub * (rate / 100));
            it.subtotal = sub;
            it.tax_amount = tax;
            it.total = round2(sub + tax);
            if (!Number(it.price_unit || 0) && qty > 0) it.price_unit = round2(sub / qty);
            fixedAny = true;
          }
        });
        if (fixedAny || Number(exp.tax_amount || 0) < 0 || (Number(exp.untaxed_amount || 0) > 0 && Number(exp.total_amount || 0) <= 0)) {
          exp.untaxed_amount = round2(exp.items.reduce((a, it) => a + Number(it.subtotal || 0), 0));
          exp.tax_amount = Math.max(0, round2(exp.items.reduce((a, it) => a + Number(it.tax_amount || 0), 0)));
          exp.total_amount = round2(exp.items.reduce((a, it) => a + Number(it.total || 0), 0));
        }
      }
    });

    const moves = (this.data.accounting && this.data.accounting.moves) || [];
    moves.forEach((m) => {
      if (!m || typeof m !== 'object') return;
      if (Array.isArray(m.lines) && m.lines.length > 0) {
        let fixedLines = false;
        m.lines.forEach((l) => {
          const sub = Math.max(0, round2(Number(l.subtotal || 0) || Number(l.quantity || 1) * Number(l.price_unit || 0)));
          const rate = Math.max(0, Number(l.tax_rate || 0));
          if (Number(l.tax_amount || 0) < 0 || (sub > 0 && Number(l.total || 0) <= 0)) {
            l.subtotal = sub;
            l.tax_amount = round2(sub * (rate / 100));
            l.total = round2(sub + l.tax_amount);
            fixedLines = true;
          }
        });
        if (fixedLines || Number(m.amount_tax || 0) < 0 || (Number(m.amount_untaxed || 0) > 0 && Number(m.amount_total || 0) <= 0)) {
          m.amount_untaxed = round2(m.lines.reduce((s, l) => s + Number(l.subtotal || 0), 0));
          m.amount_tax = Math.max(0, round2(m.lines.reduce((s, l) => s + Number(l.tax_amount || 0), 0)));
          m.amount_total = round2(m.amount_untaxed + m.amount_tax + Number(m.amount_financing || 0));
        }
      }
      if (m.state === 'posted' && Number(m.amount_total || 0) > 0 && Number(m.amount_residual ?? 0) <= 0.001) {
        m.amount_residual = 0;
        m.payment_state = 'paid';
      }
    });
  }

  getBootstrapState() {
    this.normalizeExpensesAndMoves();
    (this.data.sales || []).forEach((s) => {
      this.normalizeSaleContractInstallments(s);
      s.installment_plan = this.buildSaleInstallmentPlan(s);
    });
    const rawSettings = this.data.settings || {};
    const safeSettings = {
      ...rawSettings,
      users: Array.isArray(rawSettings.users)
        ? rawSettings.users.map((u) => {
            if (!u || typeof u !== 'object') return u;
            const { password, password_hash, secret, token, ...safeUser } = u;
            return safeUser;
          })
        : []
    };
    return {
      meta: this.data.meta,
      settings: safeSettings,
      contacts: this.getEnrichedContacts(),
      products: this.data.products,
      expenses: this.data.expenses,
      sales: this.data.sales,
      accounting: this.data.accounting,
      inventory_moves: this.data.inventory_moves || [],
      kpis: this.getSummaryKPIs()
    };
  }


  // ==================== INVENTARIO (stock) ====================
  deduplicateInsumoProducts() {
    if (!this.data || !Array.isArray(this.data.products)) return [];
    const canonicalByKey = new Map();
    const keptProducts = [];
    const remapIds = new Map();
    const removedIds = [];

    for (const p of this.data.products) {
      if (!isInsumoProduct(p)) {
        keptProducts.push(p);
        continue;
      }
      const key = normalizeInsumoKey(p.name);
      if (!key) {
        keptProducts.push(p);
        continue;
      }
      let existingCanonical = canonicalByKey.get(key);
      if (!existingCanonical) {
        for (const [k, cand] of canonicalByKey.entries()) {
          if (isInsumoNameMatch(k, key)) {
            existingCanonical = cand;
            break;
          }
        }
      }
      if (!existingCanonical) {
        canonicalByKey.set(key, p);
        keptProducts.push(p);
      } else {
        remapIds.set(Number(p.id), existingCanonical);
        removedIds.push(Number(p.id));
        if (Number(p.standard_price || 0) > 0) {
          existingCanonical.standard_price = Number(p.standard_price);
        }
      }
    }

    if (remapIds.size > 0) {
      this.data.products = keptProducts;
      if (Array.isArray(this.data.inventory_moves)) {
        this.data.inventory_moves.forEach((m) => {
          const target = remapIds.get(Number(m.product_id));
          if (target) {
            m.product_id = target.id;
            m.product_name = target.name;
            m.product_code = target.default_code || '';
          }
        });
      }
      if (Array.isArray(this.data.expenses)) {
        this.data.expenses.forEach((e) => {
          if (Array.isArray(e.items)) {
            e.items.forEach((it) => {
              const target = remapIds.get(Number(it.product_id));
              if (target) it.product_id = target.id;
            });
          }
        });
      }
    }
    return removedIds;
  }

  recomputeInventoryStock() {
    if (!this.data) return;
    this.deduplicateInsumoProducts();
    const moves = this.data.inventory_moves || [];
    const products = this.data.products || [];

    const stockMap = new Map();
    moves.forEach((m) => {
      if (m.state !== 'cancel') {
        const pid = Number(m.product_id);
        if (!stockMap.has(pid)) {
          stockMap.set(pid, { qty: 0, totalVal: 0, lastPriceUnit: 0 });
        }
        const entry = stockMap.get(pid);
        const q = Number(m.quantity || 0);
        const pu = Number(m.price_unit || 0);
        const lineTotal = m.total_value !== undefined && m.total_value !== null && Number(m.total_value) > 0
          ? Number(m.total_value)
          : round2(q * pu);
        entry.qty += q;
        entry.totalVal += lineTotal;
        if (!entry.lastPriceUnit && pu > 0) {
          entry.lastPriceUnit = pu;
        }
      }
    });

    products.forEach((p) => {
      const pid = Number(p.id);
      const stock = stockMap.get(pid);
      if (stock) {
        p.qty_available = Math.max(0, round2(stock.qty));
        p.stock_value = p.qty_available > 0 ? Math.max(0, round2(stock.totalVal)) : 0;
        if (p.qty_available > 0 && p.stock_value > 0) {
          p.standard_price = round2(p.stock_value / p.qty_available);
        } else if (stock.lastPriceUnit > 0) {
          p.standard_price = round2(stock.lastPriceUnit);
        }
      } else if (isInsumoProduct(p)) {
        p.qty_available = 0;
        p.stock_value = 0;
      } else {
        p.qty_available = Number(p.qty_available || 0);
        p.stock_value = round2((p.qty_available || 0) * (p.standard_price || 0));
      }
    });
  }

  getInventoryInsumos() {
    this.recomputeInventoryStock();
    const moves = this.data.inventory_moves || [];
    const moveProdIds = new Set(moves.filter((m) => m.state !== 'cancel').map((m) => Number(m.product_id)));
    return (this.data.products || []).filter((p) => {
      if (isInsumoProduct(p)) return true;
      if (p.can_be_sold === true && p.can_be_expensed === false) return false;
      return moveProdIds.has(Number(p.id));
    });
  }

  getSaleProducts() {
    return (this.data.products || []).filter((p) => !isInsumoProduct(p) && p.can_be_sold !== false);
  }

  _inferInsumoCategoryAndUom(desc) {
    const lowerDesc = String(desc || '').toLowerCase();
    let category = 'Materiales y Perfilería';
    let uom = 'Unidad';

    if (lowerDesc.includes('metro') || lowerDesc.includes('perfil') || lowerDesc.includes('tubo') || lowerDesc.includes('varilla') || lowerDesc.includes('aluminio')) {
      category = 'Materiales y Perfilería';
      uom = lowerDesc.includes('cuadrado') || lowerDesc.includes('m2') ? 'Metro Cuadrado' : (lowerDesc.includes('lineal') || lowerDesc.includes('ml') || lowerDesc.includes('metro') ? 'Metro Lineal' : 'Unidad');
    } else if (lowerDesc.includes('vidrio') || lowerDesc.includes('cristal') || lowerDesc.includes('espejo') || lowerDesc.includes('templado')) {
      category = 'Vidrios y Paneles';
      uom = 'Metro Cuadrado';
    } else if (lowerDesc.includes('tornillo') || lowerDesc.includes('remache') || lowerDesc.includes('chapa') || lowerDesc.includes('bisagra') || lowerDesc.includes('felpa') || lowerDesc.includes('empaque') || lowerDesc.includes('escuadra') || lowerDesc.includes('silicona')) {
      category = 'Herrajes y Accesorios';
      uom = lowerDesc.includes('caja') ? 'Caja' : (lowerDesc.includes('rollo') ? 'Rollo' : 'Unidad');
    } else if (lowerDesc.includes('transporte') || lowerDesc.includes('viatico') || lowerDesc.includes('almuerzo') || lowerDesc.includes('hotel') || lowerDesc.includes('asesoria') || lowerDesc.includes('servicio')) {
      category = 'Gastos Operativos';
      uom = 'Unidad';
    }
    return { category, uom };
  }

  _findOrCreateInsumoProduct(desc, priceUnit, taxRate, explicitProductId = null) {
    const normCodeTarget = String(desc || '').toLowerCase().trim();
    let product = null;

    if (explicitProductId) {
      const candidate = this.data.products.find((p) => Number(p.id) === Number(explicitProductId));
      if (candidate && (isInsumoProduct(candidate) || isInsumoNameMatch(candidate.name, desc))) {
        product = candidate;
      }
    }

    // 1. Prefer matching existing insumo by normalized insumo key or SKU code
    if (!product) {
      product = this.data.products.find((p) => {
        if (!isInsumoProduct(p)) return false;
        const normCode = (p.default_code || '').toLowerCase().trim();
        return isInsumoNameMatch(p.name, desc) || (normCode && normCode === normCodeTarget);
      });
    }

    // 2. Fallback: match any product that is not strictly a sales-only product
    if (!product) {
      product = this.data.products.find((p) => {
        if (p.can_be_sold === true && p.can_be_expensed === false) return false;
        const normCode = (p.default_code || '').toLowerCase().trim();
        return isInsumoNameMatch(p.name, desc) || (normCode && normCode === normCodeTarget);
      });
    }

    if (!product) {
      const seqNum = this.nextSeq('product');
      const defaultCode = `INS-${this.padSeq(seqNum, 3)}`;
      const { category, uom } = this._inferInsumoCategoryAndUom(desc);

      product = {
        id: seqNum,
        name: desc,
        default_code: defaultCode,
        type: 'insumo',
        is_insumo: true,
        list_price: 0,
        standard_price: priceUnit,
        tax_rate: Number(taxRate ?? 0),
        category,
        can_be_sold: false,
        can_be_expensed: true,
        uom,
        qty_available: 0
      };
      this.data.products.push(product);
    } else {
      product.type = 'insumo';
      product.is_insumo = true;
      product.can_be_sold = false;
      product.can_be_expensed = true;
      if (priceUnit > 0) {
        product.standard_price = priceUnit;
      }
    }

    return product;
  }

  syncExpenseToInventory(expense) {
    if (!expense || !this.data) return [];
    this.data.inventory_moves = Array.isArray(this.data.inventory_moves) ? this.data.inventory_moves : [];

    // DEDUPLICACIÓN ESTRICTA: Eliminar movimientos previos de este mismo gasto antes de aplicar los nuevos
    this.data.inventory_moves = this.data.inventory_moves.filter(
      (m) => !(m.origin_type === 'expense' && Number(m.origin_id) === Number(expense.id))
    );

    // Si el gasto fue rechazado o cancelado, el inventario se revierte
    if (expense.state === 'refused' || expense.state === 'cancel') {
      this.recomputeInventoryStock();
      return [];
    }

    const rawItems = Array.isArray(expense.items) && expense.items.length > 0
      ? expense.items
      : [{
          id: 1,
          description: expense.name,
          quantity: Number(expense.quantity || 1),
          price_unit: Number(expense.price_unit || expense.total_amount || 0),
          tax_rate: Number(expense.tax_rate || 0),
          tax_amount: Number(expense.tax_amount || 0),
          subtotal: Number(expense.untaxed_amount || expense.total_amount || 0),
          total: Number(expense.total_amount || 0)
        }];

    const touchedProducts = [];

    for (let i = 0; i < rawItems.length; i++) {
      const item = rawItems[i];
      const desc = String(item.description || item.name || expense.name || '').trim();
      if (!desc) continue;
      const qty = Math.max(0.001, Number(item.quantity || 1));
      const priceUnit = Math.max(0, Number(item.price_unit || 0));
      const itemTaxRate = Number(item.tax_rate !== undefined ? item.tax_rate : (expense.tax_rate || 0));
      const itemSubtotal = item.subtotal !== undefined && item.subtotal !== null && Number(item.subtotal) > 0
        ? round2(Number(item.subtotal))
        : round2(qty * priceUnit);
      const itemTaxAmount = item.tax_amount !== undefined && item.tax_amount !== null && Number(item.tax_amount) >= 0
        ? round2(Number(item.tax_amount))
        : round2(itemSubtotal * (itemTaxRate / 100));
      // Valoración total de la línea de gasto con el IVA ya aplicado
      const lineTotalWithIva = item.total !== undefined && item.total !== null && Number(item.total) > 0
        ? round2(Number(item.total))
        : round2(itemSubtotal + itemTaxAmount);

      const product = this._findOrCreateInsumoProduct(desc, priceUnit, itemTaxRate, item.product_id || null);
      item.product_id = product.id;

      if (!touchedProducts.some((tp) => Number(tp.id) === Number(product.id))) {
        touchedProducts.push(product);
      }

      // Registrar movimiento de almacén trazable por cada insumo de la factura de gasto
      const moveId = this.nextSeq('inventory_move');
      const invMove = {
        id: moveId,
        date: expense.date || todayStr(),
        product_id: product.id,
        product_name: product.name,
        product_code: product.default_code || '',
        quantity: qty,
        uom: product.uom || 'Unidad',
        price_unit: priceUnit,
        tax_rate: itemTaxRate,
        tax_amount: itemTaxAmount,
        subtotal: itemSubtotal,
        total_value: lineTotalWithIva,
        origin_type: 'expense',
        origin_id: expense.id,
        origin_ref: expense.reference,
        item_id: item.id || (i + 1),
        partner_id: expense.partner_id || null,
        partner_name: expense.partner_name || 'Proveedor General',
        supplier_vat: expense.supplier_vat || '',
        employee_name: expense.employee_name || 'Administrador',
        notes: `Entrada de insumo a almacén por factura de gasto ${expense.reference}`,
        state: 'done'
      };
      this.data.inventory_moves.unshift(invMove);
    }

    this.recomputeInventoryStock();
    return touchedProducts;
  }

  syncBillToInventory(move) {
    if (!move || !this.data || move.move_type !== 'in_invoice') return [];
    // Si esta factura de proveedor proviene de un Gasto (EXP/...), syncExpenseToInventory ya gestiona sus insumos
    const originStr = String(move.origin || '');
    const isLinkedToExpense =
      originStr.startsWith('Gasto EXP/') ||
      (this.data.expenses || []).some((e) => Number(e.move_id) === Number(move.id) || Number(e.bill_id) === Number(move.id));
    if (isLinkedToExpense) return [];

    this.data.inventory_moves = Array.isArray(this.data.inventory_moves) ? this.data.inventory_moves : [];
    this.data.inventory_moves = this.data.inventory_moves.filter(
      (m) => !(m.origin_type === 'bill' && Number(m.origin_id) === Number(move.id))
    );

    if (move.state !== 'posted') {
      this.recomputeInventoryStock();
      return [];
    }

    const lines = Array.isArray(move.lines) && move.lines.length > 0 ? move.lines : [];
    const touchedProducts = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const desc = String(line.name || line.description || move.ref || move.name || '').trim();
      if (!desc) continue;
      const qty = Math.max(0.001, Number(line.quantity || 1));
      const priceUnit = Math.max(0, Number(line.price_unit || 0));
      const lineTaxRate = Number(line.tax_rate ?? 0);
      const lineSub = line.subtotal !== undefined && line.subtotal !== null && Number(line.subtotal) > 0
        ? round2(Number(line.subtotal))
        : round2(qty * priceUnit);
      const lineTax = line.tax_amount !== undefined && line.tax_amount !== null && Number(line.tax_amount) >= 0
        ? round2(Number(line.tax_amount))
        : round2(lineSub * (lineTaxRate / 100));
      const lineTotalWithIva = line.total !== undefined && line.total !== null && Number(line.total) > 0
        ? round2(Number(line.total))
        : round2(lineSub + lineTax);

      const product = this._findOrCreateInsumoProduct(desc, priceUnit, lineTaxRate, line.product_id || null);
      line.product_id = product.id;

      if (!touchedProducts.some((tp) => Number(tp.id) === Number(product.id))) {
        touchedProducts.push(product);
      }

      const moveId = this.nextSeq('inventory_move');
      this.data.inventory_moves.unshift({
        id: moveId,
        date: move.invoice_date || todayStr(),
        product_id: product.id,
        product_name: product.name,
        product_code: product.default_code || '',
        quantity: qty,
        uom: product.uom || 'Unidad',
        price_unit: priceUnit,
        tax_rate: lineTaxRate,
        tax_amount: lineTax,
        subtotal: lineSub,
        total_value: lineTotalWithIva,
        origin_type: 'bill',
        origin_id: move.id,
        origin_ref: move.name,
        item_id: line.id || (i + 1),
        partner_id: move.partner_id || null,
        partner_name: move.partner_name || 'Proveedor General',
        supplier_vat: '',
        employee_name: this.getActiveAuthor(),
        notes: `Entrada de insumo a almacén por factura de proveedor ${move.name}`,
        state: 'done'
      });
    }

    this.recomputeInventoryStock();
    return touchedProducts;
  }

  getInventorySummary() {
    const products = this.getInventoryInsumos();
    const moves = this.data.inventory_moves || [];
    const totalUnits = products.reduce((acc, p) => acc + (Number(p.qty_available) || 0), 0);
    const totalValue = products.reduce((acc, p) => acc + (Number(p.stock_value) || 0), 0);
    const inStockCount = products.filter((p) => (Number(p.qty_available) || 0) > 0).length;
    const lastMove = moves.length > 0 ? moves[0] : null;

    return {
      total_units: round2(totalUnits),
      total_value: round2(totalValue),
      in_stock_count: inStockCount,
      total_products: products.length,
      last_move: lastMove
    };
  }

  // ==================== CONTACTOS (res.partner) ====================
  async saveContact(payload) {
    if (!payload || typeof payload !== 'object') {
      throw new Error('Datos de contacto inválidos.');
    }
    const name = String(payload.name || '').trim();
    if (!name) {
      throw new Error('El nombre del contacto es obligatorio.');
    }

    const vat = String(payload.vat || '').trim();
    if (vat) {
      const cleanVat = vat.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      const currentId = payload.id ? Number(payload.id) : null;
      const dup = (this.data.contacts || []).find((c) => {
        if (currentId && Number(c.id) === currentId) return false;
        const cVat = String(c.vat || '').trim();
        if (!cVat) return false;
        if (cVat.toLowerCase() === vat.toLowerCase()) return true;
        const cCleanVat = cVat.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
        return cleanVat.length >= 3 && cleanVat === cCleanVat;
      });
      if (dup) {
        throw new Error(`Ya existe un contacto registrado con este documento (${dup.name} - ${dup.doc_type || 'NIT/CC'}: ${dup.vat}).`);
      }
    }

    // Validación de Teléfono Fijo
    const rawPhone = payload.phone !== undefined ? String(payload.phone).trim() : '';
    if (rawPhone) {
      if (/[a-zA-Z]/.test(rawPhone)) {
        throw new Error('El teléfono fijo no puede contener letras.');
      }
      const digitsPhone = rawPhone.replace(/\D/g, '');
      if (digitsPhone.length < 7 || digitsPhone.length > 12) {
        throw new Error('El teléfono fijo debe tener entre 7 y 10 dígitos (o hasta 12 con prefijo nacional/internacional).');
      }
    }

    // Validación de Móvil / WhatsApp
    const rawMobile = payload.mobile !== undefined ? String(payload.mobile).trim() : '';
    if (rawMobile) {
      if (/[a-zA-Z]/.test(rawMobile)) {
        throw new Error('El número móvil/WhatsApp no puede contener letras.');
      }
      const digitsMobile = rawMobile.replace(/\D/g, '');
      if (digitsMobile.length < 10 || digitsMobile.length > 13) {
        throw new Error('El número móvil/WhatsApp debe tener entre 10 y 12 dígitos (ej. 310 123 4567 o +57 310 123 4567).');
      }
    }

    const categories = Array.isArray(payload.category_ids)
      ? payload.category_ids.map((t) => String(t).trim()).filter(Boolean)
      : String(payload.category_ids || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);

    if (payload.id) {
      const idx = this.data.contacts.findIndex((c) => Number(c.id) === Number(payload.id));
      if (idx === -1) throw new Error('Contacto no encontrado.');
      const existing = this.data.contacts[idx];
      const isCompanyVal = payload.is_company !== undefined ? Boolean(payload.is_company) : existing.is_company;
      const updated = {
        ...existing,
        name,
        is_company: isCompanyVal,
        company_name: payload.company_name !== undefined ? String(payload.company_name).trim() : existing.company_name,
        doc_type: payload.doc_type !== undefined ? String(payload.doc_type).trim() : (existing.doc_type || (isCompanyVal ? 'NIT' : 'CC')),
        vat: payload.vat !== undefined ? String(payload.vat).trim() : existing.vat,
        function: payload.function !== undefined ? String(payload.function).trim() : existing.function,
        street: payload.street !== undefined ? String(payload.street).trim() : existing.street,
        city: payload.city !== undefined ? String(payload.city).trim() : existing.city,
        state_name: payload.state_name !== undefined ? String(payload.state_name).trim() : existing.state_name,
        country: payload.country !== undefined ? String(payload.country).trim() : existing.country,
        email: payload.email !== undefined ? String(payload.email).trim() : existing.email,
        phone: payload.phone !== undefined ? String(payload.phone).trim() : existing.phone,
        mobile: payload.mobile !== undefined ? String(payload.mobile).trim() : existing.mobile,
        website: payload.website !== undefined ? String(payload.website).trim() : existing.website,
        customer_rank: payload.customer_rank !== undefined ? Number(payload.customer_rank) : existing.customer_rank,
        supplier_rank: payload.supplier_rank !== undefined ? Number(payload.supplier_rank) : existing.supplier_rank,
        category_ids: payload.category_ids !== undefined ? categories : existing.category_ids,
        payment_term: payload.payment_term !== undefined ? String(payload.payment_term).trim() : existing.payment_term,
        notes: payload.notes !== undefined ? String(payload.notes).trim() : existing.notes
      };
      const isContactChanged =
        name !== existing.name ||
        isCompanyVal !== existing.is_company ||
        (updated.doc_type !== existing.doc_type) ||
        (String(updated.company_name || '').trim() !== String(existing.company_name || '').trim()) ||
        (String(updated.vat || '').trim() !== String(existing.vat || '').trim()) ||
        (String(updated.function || '').trim() !== String(existing.function || '').trim()) ||
        (String(updated.email || '').trim() !== String(existing.email || '').trim()) ||
        (String(updated.phone || '').trim() !== String(existing.phone || '').trim()) ||
        (String(updated.mobile || '').trim() !== String(existing.mobile || '').trim()) ||
        (String(updated.street || '').trim() !== String(existing.street || '').trim()) ||
        (String(updated.city || '').trim() !== String(existing.city || '').trim()) ||
        (String(updated.payment_term || '').trim() !== String(existing.payment_term || '').trim()) ||
        (Number(updated.customer_rank || 0) !== Number(existing.customer_rank || 0)) ||
        (Number(updated.supplier_rank || 0) !== Number(existing.supplier_rank || 0)) ||
        (JSON.stringify(updated.category_ids || []) !== JSON.stringify(existing.category_ids || [])) ||
        (String(updated.notes || '').trim() !== String(existing.notes || '').trim());

      if (!isContactChanged) {
        return this.getEnrichedContacts().find((c) => Number(c.id) === Number(existing.id));
      }

      updated.chatter = [...(existing.chatter || [])];
      updated.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Ficha de contacto actualizada.'
      });
      this.data.contacts[idx] = updated;
      this.save();
      if (this.supabase) {
        try {
          await this.supabase.savePartner(updated);
        } catch (err) {
          this.data.contacts[idx] = existing;
          this.save();
          throw err;
        }
      }
      return this.getEnrichedContacts().find((c) => Number(c.id) === Number(updated.id));
    }

    const id = this.nextSeq('contact');
    const isCompanyNew = payload.is_company !== undefined ? Boolean(payload.is_company) : true;
    const newContact = {
      id,
      name,
      is_company: isCompanyNew,
      company_name: String(payload.company_name || '').trim(),
      doc_type: String(payload.doc_type || (isCompanyNew ? 'NIT' : 'CC')).trim(),
      vat: String(payload.vat || '').trim(),
      function: String(payload.function || (isCompanyNew ? 'Empresa' : 'Contacto')).trim(),
      street: String(payload.street || '').trim(),
      city: String(payload.city || 'Pereira').trim(),
      state_name: String(payload.state_name || 'Risaralda').trim(),
      country: String(payload.country || 'Colombia').trim(),
      email: String(payload.email || '').trim(),
      phone: String(payload.phone || '').trim(),
      mobile: String(payload.mobile || '').trim(),
      website: String(payload.website || '').trim(),
      customer_rank: payload.customer_rank !== undefined ? Number(payload.customer_rank) : 1,
      supplier_rank: payload.supplier_rank !== undefined ? Number(payload.supplier_rank) : 0,
      category_ids: categories.length ? categories : ['Contacto'],
      payment_term: String(payload.payment_term || '30 Días').trim(),
      color: (id % 11) + 1,
      notes: String(payload.notes || '').trim(),
      active: true,
      created_at: nowISO(),
      chatter: [
        { id: this.nextChatterId(), author: this.getActiveAuthor(), date: this.formatNowShort(), text: 'Contacto creado en el directorio.' }
      ]
    };
    this.data.contacts.unshift(newContact);
    this.save();
    if (this.supabase) {
      try {
        await this.supabase.savePartner(newContact);
      } catch (err) {
        this.data.contacts.shift();
        this.save();
        throw err;
      }
    }
    return this.getEnrichedContacts().find((c) => Number(c.id) === Number(id));
  }

  async deleteContact(id) {
    const idx = this.data.contacts.findIndex((c) => Number(c.id) === Number(id));
    if (idx === -1) throw new Error('Contacto no encontrado.');
    const hasSales = this.data.sales.some((s) => Number(s.partner_id) === Number(id));
    const hasMoves = this.data.accounting.moves.some((m) => Number(m.partner_id) === Number(id));
    const hasExpenses = this.data.expenses.some((e) => Number(e.partner_id) === Number(id));
    if (hasSales || hasMoves || hasExpenses) {
      throw new Error('No se puede eliminar el contacto porque tiene ventas, facturas o gastos asociados.');
    }
    const removed = this.data.contacts.splice(idx, 1)[0];
    this.save();
    if (this.supabase) {
      try {
        await this.supabase.deletePartner(id);
      } catch (err) {
        this.data.contacts.splice(idx, 0, removed);
        this.save();
        throw err;
      }
    }
    return removed;
  }

  adjustJournalBalance(journalCode, delta) {
    const j = (this.data.accounting.journals || []).find((x) => x.code === journalCode);
    if (j && typeof j.balance === 'number') {
      j.balance = round2(j.balance + Number(delta || 0));
    }
  }

  buildSaleInstallmentPlan(order) {
    if (!order) return [];
    const rawTerm = String(order.payment_term || '').trim();
    const lower = rawTerm.toLowerCase();
    if (!rawTerm || lower === 'contado' || lower === 'immediate' || lower === 'inmediato') {
      return [];
    }

    const baseDate = String(order.date_order || todayStr()).slice(0, 10);
    const orderTotal = Math.max(0, round2(order.amount_total || 0));
    const downPaymentRaw = order.contract_data && order.contract_data.down_payment !== undefined && order.contract_data.down_payment !== '' ? Number(order.contract_data.down_payment) : 0;
    const downPayment = Math.min(orderTotal, Math.max(0, Number.isFinite(downPaymentRaw) ? round2(downPaymentRaw) : 0));
    const total = Math.max(0, round2(orderTotal - downPayment));

    let schedule = [];
    if (lower.includes('15') && lower.includes('d')) {
      schedule = [{ installment_number: 1, period_label: 'Quincena (15 Días)', due_date: addDays(baseDate, 15) }];
    } else if (lower.includes('45') && lower.includes('d')) {
      schedule = [
        { installment_number: 1, period_label: 'Mes 1 (30 Días)', due_date: addMonths(baseDate, 1) },
        { installment_number: 2, period_label: 'Plazo Final (45 Días)', due_date: addDays(baseDate, 45) }
      ];
    } else {
      let numCuotas = 1;
      const matchMonths = lower.match(/(\d+)\s*(?:mes|meses|cuota|cuotas)/i);
      const matchDays = lower.match(/(\d+)\s*d[ií]a/i);
      if (matchMonths) {
        numCuotas = Math.max(1, parseInt(matchMonths[1], 10));
      } else if (matchDays) {
        const days = parseInt(matchDays[1], 10);
        numCuotas = Math.max(1, Math.round(days / 30));
      }
      for (let k = 1; k <= numCuotas; k++) {
        schedule.push({
          installment_number: k,
          period_label: `Mes ${k} (${k * 30} Días)`,
          due_date: addMonths(baseDate, k)
        });
      }
    }

    const n = schedule.length;
    const splitAmounts = n > 0 ? splitInstallmentAmounts(total, n) : [];

    const moves = (this.data && this.data.accounting && this.data.accounting.moves) || [];
    const validMoves = moves
      .filter((m) => m && m.state !== 'cancel' && ((order.invoice_ids || []).includes(m.id) || m.origin === order.name || m.ref === order.name))
      .sort((a, b) => Number(a.id) - Number(b.id));
    const totalInvoiced = round2(validMoves.reduce((s, m) => s + Number(m.amount_total || 0), 0));

    let accumulated = 0;
    return schedule.map((item, idx) => {
      const cuotaNum = idx + 1;
      const amount = splitAmounts[idx];
      accumulated = round2(accumulated + amount);
      const balanceAfter = Math.max(0, round2(total - accumulated));
      const pct = total > 0 ? round2((amount / total) * 100) : round2(100 / n);

      const matchedInv = validMoves.find((m) => Number(m.installment_number) === cuotaNum) || validMoves[idx] || null;
      let status = 'pending';
      if (matchedInv) {
        if (matchedInv.state === 'draft') {
          status = 'draft';
        } else if (matchedInv.payment_state === 'paid') {
          status = 'paid';
        } else if (matchedInv.payment_state === 'partial') {
          status = 'partial';
        } else {
          status = 'invoiced';
        }
      } else if (total > 0 && totalInvoiced >= round2(downPayment + accumulated)) {
        status = 'invoiced';
      }

      return {
        installment_number: cuotaNum,
        total_installments: n,
        period_label: item.period_label,
        due_date: item.due_date,
        percentage: pct,
        amount,
        accumulated,
        balance_after: balanceAfter,
        status,
        invoice_id: matchedInv ? matchedInv.id : null,
        invoice_name: matchedInv ? matchedInv.name : null,
        invoice_state: matchedInv ? matchedInv.state : null,
        payment_state: matchedInv ? matchedInv.payment_state : null,
        amount_residual: matchedInv ? matchedInv.amount_residual : 0,
        amount_total: matchedInv ? matchedInv.amount_total : 0
      };
    });
  }

  recomputeSaleOrderInvoiceStatus(order) {
    if (!order) return;
    order.installment_plan = this.buildSaleInstallmentPlan(order);
    if (order.state !== 'sale' && order.state !== 'delivered') return;
    const validMoves = (order.invoice_ids || [])
      .map((mid) => this.data.accounting.moves.find((m) => Number(m.id) === Number(mid)))
      .filter((m) => m && m.state !== 'cancel');
    const invoicedTotal = round2(validMoves.reduce((sum, m) => sum + Number(m.amount_total || 0), 0));
    order.invoice_status = invoicedTotal >= round2(order.amount_total) && invoicedTotal > 0 ? 'invoiced' : 'to invoice';
  }

  // ==================== PRODUCTOS (product.template) ====================
  async saveProduct(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Datos de producto inválidos.');
    const name = String(payload.name || '').trim();
    if (!name) throw new Error('El nombre del producto es obligatorio.');
    const listPrice = round2(payload.list_price ?? 0);
    const standardPrice = round2(payload.standard_price ?? 0);
    if (listPrice < 0 || standardPrice < 0) throw new Error('El precio y el costo no pueden ser negativos.');

    if (payload.id) {
      const idx = this.data.products.findIndex((p) => Number(p.id) === Number(payload.id));
      if (idx === -1) throw new Error('Producto no encontrado.');
      const oldProd = { ...this.data.products[idx] };
      const nextCanBeSold = payload.can_be_sold !== undefined ? Boolean(payload.can_be_sold) : this.data.products[idx].can_be_sold;
      const nextCanBeExpensed = payload.can_be_expensed !== undefined ? Boolean(payload.can_be_expensed) : this.data.products[idx].can_be_expensed;
      const nextIsInsumo = payload.is_insumo !== undefined
        ? Boolean(payload.is_insumo)
        : (payload.type === 'insumo' || (nextCanBeExpensed === true && nextCanBeSold === false));
      this.data.products[idx] = {
        ...this.data.products[idx],
        name,
        default_code: String(payload.default_code ?? this.data.products[idx].default_code).trim(),
        type: nextIsInsumo ? 'insumo' : (payload.type || this.data.products[idx].type),
        is_insumo: nextIsInsumo,
        list_price: listPrice,
        standard_price: standardPrice,
        tax_rate: Number(payload.tax_rate ?? this.data.products[idx].tax_rate),
        category: String(payload.category ?? this.data.products[idx].category).trim(),
        can_be_sold: nextIsInsumo ? false : nextCanBeSold,
        can_be_expensed: nextIsInsumo ? true : nextCanBeExpensed,
        uom: String(payload.uom || this.data.products[idx].uom || 'Metro Cuadrado').trim()
      };
      this.save();
      if (this.supabase) {
        try {
          await this.supabase.saveProduct(this.data.products[idx]);
        } catch (err) {
          this.data.products[idx] = oldProd;
          this.save();
          throw err;
        }
      }
      return this.data.products[idx];
    }

    const id = this.nextSeq('product');
    const isExplicitInsumo = Boolean(
      payload.is_insumo === true ||
      payload.type === 'insumo' ||
      (payload.can_be_expensed === true && payload.can_be_sold === false)
    );
    const prod = {
      id,
      name,
      default_code: String(payload.default_code || `${isExplicitInsumo ? 'INS' : 'PRD'}-${this.padSeq(id, 3)}`).trim(),
      type: isExplicitInsumo ? 'insumo' : (payload.type || 'service'),
      is_insumo: isExplicitInsumo,
      list_price: listPrice,
      standard_price: standardPrice,
      tax_rate: Number(payload.tax_rate ?? this.data.settings.default_sale_tax ?? 0),
      category: String(payload.category || 'General').trim(),
      can_be_sold: isExplicitInsumo ? false : (payload.can_be_sold !== undefined ? Boolean(payload.can_be_sold) : true),
      can_be_expensed: isExplicitInsumo ? true : (payload.can_be_expensed !== undefined ? Boolean(payload.can_be_expensed) : false),
      uom: String(payload.uom || 'Metro Cuadrado').trim()
    };
    this.data.products.push(prod);
    this.save();
    if (this.supabase) {
      try {
        await this.supabase.saveProduct(prod);
      } catch (err) {
        this.data.products.pop();
        this.save();
        throw err;
      }
    }
    return prod;
  }

  async deleteProduct(id) {
    const idx = this.data.products.findIndex((p) => Number(p.id) === Number(id));
    if (idx === -1) throw new Error('Producto no encontrado.');
    const hasSalesLines = this.data.sales.some((s) => (s.lines || []).some((l) => Number(l.product_id) === Number(id)));
    const hasExpenses = this.data.expenses.some((e) => Number(e.product_id) === Number(id));
    if (hasSalesLines || hasExpenses) {
      throw new Error('No se puede eliminar el producto porque tiene ventas o gastos asociados.');
    }
    const removed = this.data.products.splice(idx, 1)[0];
    this.save();
    if (this.supabase) {
      try {
        await this.supabase.deleteProduct(id);
      } catch (err) {
        this.data.products.splice(idx, 0, removed);
        this.save();
        throw err;
      }
    }
    return removed;
  }

  findMatchingContact(name, vat = '') {
    const list = this.data.contacts || [];
    const cleanVat = cleanDigits(vat);

    // 1. Check NIT / VAT if provided and length >= 6
    if (cleanVat && cleanVat.length >= 6) {
      const vatMatch = list.find((c) => {
        const cVat = cleanDigits(c.vat);
        if (!cVat || cVat.length < 6) return false;
        return cVat === cleanVat || cVat.startsWith(cleanVat) || cleanVat.startsWith(cVat);
      });
      if (vatMatch) return vatMatch;
    }

    // 2. Fuzzy name comparison
    if (!name || !String(name).trim()) return null;
    return (
      list.find((c) => isSupplierMatch(c.name, name) || (c.company_name && isSupplierMatch(c.company_name, name))) ||
      null
    );
  }

  async resolveOrCreateSupplier(supplierName, supplierVat = '') {
    const cleanName = String(supplierName || '').trim();
    if (!cleanName && !supplierVat) return null;

    let matched = this.findMatchingContact(cleanName, supplierVat);
    if (matched) {
      // If contact didn't have VAT but now we have one from invoice scan, enrich it
      if (!matched.vat && supplierVat) {
        matched.vat = String(supplierVat).trim();
        this.save();
        if (this.supabase) {
          try {
            await this.supabase.savePartner(matched);
          } catch (e) {
            /* ignore */
          }
        }
      }
      return matched;
    }

    // Automatically create new supplier contact!
    const newContact = await this.saveContact({
      name: cleanName || 'Proveedor General',
      company_name: cleanName,
      is_company: true,
      doc_type: 'NIT',
      vat: supplierVat ? String(supplierVat).trim() : '',
      customer_rank: 0,
      supplier_rank: 1,
      category_ids: ['Proveedor'],
      city: 'Pereira',
      state_name: 'Risaralda',
      country: 'Colombia',
      payment_term: '30 Días',
      notes: 'Proveedor creado automáticamente desde escaneo de factura de compra.'
    });

    return newContact;
  }

  // ==================== GASTOS (hr.expense) ====================
  async saveExpense(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Datos de gasto inválidos.');
    const name = String(payload.name || '').trim();
    if (!name) throw new Error('La descripción del gasto es obligatoria.');

    const quantity = Number(payload.quantity ?? 1);
    const priceUnit = Number(payload.price_unit ?? 0);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('La cantidad debe ser mayor a 0.');
    if (!Number.isFinite(priceUnit) || priceUnit < 0) throw new Error('El valor unitario no puede ser negativo.');

    const taxRate = Number(payload.tax_rate ?? 0);

    // Artículos estructurados del gasto (en tabla con descripción, cantidad, valor unitario y subtotal)
    const rawItems = Array.isArray(payload.items) && payload.items.length > 0 ? payload.items : null;
    let items = [];
    // Si el gasto viene de una factura escaneada (literal) o los artículos traen IVA propio,
    // se respetan literalmente los valores de la factura (sin recalcular).
    const hasItemTax = Boolean(rawItems) && rawItems.some((it) => it.tax_rate !== undefined || it.tax_amount !== undefined || it.total !== undefined);
    if (rawItems) {
      items = rawItems.map((it, idx) => {
        const rawQ = it.quantity !== undefined && it.quantity !== null && it.quantity !== '' ? Number(it.quantity) : 1;
        if (!Number.isFinite(rawQ) || rawQ <= 0) {
          throw new Error('La cantidad debe ser mayor a 0.');
        }
        const q = rawQ;
        const p = Math.max(0, Number(it.price_unit ?? 0) || 0);
        const rawSub = it.subtotal !== undefined && it.subtotal !== null ? Number(it.subtotal) : q * p;
        const sub = round2(rawSub > 0 ? rawSub : q * p);
        const itRate = it.tax_rate !== undefined && it.tax_rate !== null && it.tax_rate !== '' ? Math.max(0, Number(it.tax_rate)) : (hasItemTax ? 0 : taxRate);
        const rawItTax = it.tax_amount !== undefined && it.tax_amount !== null && it.tax_amount !== '' ? Number(it.tax_amount) : NaN;
        const itTax = Number.isFinite(rawItTax) && rawItTax >= 0 ? round2(rawItTax) : round2(sub * (itRate / 100));
        const rawItTotal = it.total !== undefined && it.total !== null && it.total !== '' ? Number(it.total) : 0;
        const itTotal = rawItTotal > 0 ? round2(rawItTotal) : round2(sub + itTax);
        return {
          id: it.id || idx + 1,
          product_id: it.product_id ? Number(it.product_id) : null,
          description: String(it.description || it.name || name).trim(),
          quantity: q,
          price_unit: p > 0 ? p : (q > 0 ? round2(sub / q) : 0),
          tax_rate: itRate,
          tax_amount: itTax,
          subtotal: sub,
          total: itTotal
        };
      });
      if (items.length === 1 && items[0].total <= 0 && priceUnit > 0) {
        const it = items[0];
        const fallbackTotal = round2(quantity * priceUnit);
        it.total = fallbackTotal;
        it.subtotal = it.tax_rate > 0 ? round2(fallbackTotal / (1 + it.tax_rate / 100)) : fallbackTotal;
        it.tax_amount = Math.max(0, round2(fallbackTotal - it.subtotal));
        it.price_unit = it.quantity > 0 ? round2(it.subtotal / it.quantity) : fallbackTotal;
      }
    } else {
      items = [
        {
          id: 1,
          description: name,
          quantity,
          price_unit: priceUnit,
          tax_rate: taxRate,
          tax_amount: round2(quantity * priceUnit * (taxRate / 100)),
          subtotal: round2(quantity * priceUnit),
          total: round2(quantity * priceUnit * (1 + taxRate / 100))
        }
      ];
    }

    const itemsSum = round2(items.reduce((acc, it) => acc + it.subtotal, 0));
    let untaxed = itemsSum > 0 ? itemsSum : round2(quantity * priceUnit);
    let taxAmount;
    let totalAmount;
    if (hasItemTax) {
      taxAmount = round2(items.reduce((acc, it) => acc + it.tax_amount, 0));
      totalAmount = round2(items.reduce((acc, it) => acc + it.total, 0));
    } else {
      taxAmount = round2(untaxed * (taxRate / 100));
      totalAmount = round2(untaxed + taxAmount);
    }
    // Totales literales impresos al pie de la factura escaneada
    if (payload.literal_totals) {
      const lTotal = Number(payload.total_amount);
      if (Number.isFinite(lTotal) && lTotal > 0) {
        totalAmount = round2(lTotal);
        const lTax = Number(payload.tax_amount);
        taxAmount = Number.isFinite(lTax) && lTax >= 0 ? round2(lTax) : taxAmount;
        const lSub = Number(payload.untaxed_amount);
        untaxed = Number.isFinite(lSub) && lSub > 0 ? round2(lSub) : round2(totalAmount - taxAmount);
      }
    }

    const product = this.data.products.find((p) => Number(p.id) === Number(payload.product_id));
    let partner = this.data.contacts.find((c) => Number(c.id) === Number(payload.partner_id));
    if (!partner && (payload.partner_name || payload.supplier_name || payload.supplier_vat)) {
      const suppName = payload.partner_name || payload.supplier_name || '';
      const suppVat = payload.supplier_vat || payload.vat || '';
      partner = await this.resolveOrCreateSupplier(suppName, suppVat);
    }
    const suppVat = String(payload.supplier_vat || payload.vat || (partner ? partner.vat : '') || '').trim();
    if (partner && suppVat && !partner.vat) {
      partner.vat = suppVat;
    }

    if (payload.id) {
      const idx = this.data.expenses.findIndex((e) => Number(e.id) === Number(payload.id));
      if (idx === -1) throw new Error('Gasto no encontrado.');
      const existing = this.data.expenses[idx];
      if (existing.state === 'paid') {
        throw new Error('No se puede editar un gasto que ya está Pagado.');
      }
      const updated = {
        ...existing,
        name,
        employee_name: String(payload.employee_name || existing.employee_name).trim(),
        department: String(payload.department || existing.department).trim(),
        product_id: product ? product.id : existing.product_id,
        product_name: product ? product.name : String(payload.product_name || existing.product_name),
        date: payload.date || existing.date,
        journal_code: payload.journal_code ? String(payload.journal_code).trim() : (existing.journal_code || 'CSH1'),
        payment_mode: payload.payment_mode || existing.payment_mode,
        quantity,
        price_unit: priceUnit,
        tax_rate: taxRate,
        untaxed_amount: untaxed,
        tax_amount: taxAmount,
        total_amount: totalAmount,
        partner_id: partner ? partner.id : existing.partner_id,
        partner_name: partner ? partner.name : String(payload.partner_name || existing.partner_name || ''),
        supplier_vat: suppVat || existing.supplier_vat || (partner ? partner.vat : '') || '',
        analytic_account: String(payload.analytic_account ?? existing.analytic_account).trim(),
        receipt_ref: String(payload.receipt_ref ?? existing.receipt_ref).trim(),
        scanned_by_ai: Boolean(payload.scanned_by_ai !== undefined ? payload.scanned_by_ai : existing.scanned_by_ai),
        notes: String(payload.notes ?? existing.notes).trim(),
        receipt_image: payload.receipt_image !== undefined
          ? (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(String(payload.receipt_image || '').trim()) || /^\/assets\/[A-Za-z0-9._/-]+$/.test(String(payload.receipt_image || '').trim()) ? String(payload.receipt_image).trim() : '')
          : (existing.receipt_image || ''),
        items
      };
      if (updated.receipt_image) {
        const attName = `Factura_${String(updated.receipt_ref || updated.reference || updated.id).replace(/[\/\\]/g, '_')}.jpg`;
        updated.attachments = [{ id: 1, name: attName, type: 'image/jpeg', data: updated.receipt_image, date: this.formatNowShort() }];
      } else {
        updated.attachments = existing.attachments || [];
      }
      const isReceiptImageChanged = Boolean(payload.receipt_image !== undefined && String(payload.receipt_image || '') !== String(existing.receipt_image || ''));
      const isItemsChanged = !areExpenseItemsSemanticEqual(items, existing.items);
      const isExpenseChanged =
        isReceiptImageChanged ||
        (partner && Number(partner.id) !== Number(existing.partner_id)) ||
        (name && name !== existing.name) ||
        (payload.date && payload.date !== existing.date) ||
        (payload.receipt_ref && payload.receipt_ref !== existing.receipt_ref) ||
        (String(updated.journal_code || '') !== String(existing.journal_code || '')) ||
        (payload.notes !== undefined && String(payload.notes).trim() !== String(existing.notes || '').trim()) ||
        Math.abs(totalAmount - Number(existing.total_amount || 0)) > 0.01;

      if (!isItemsChanged && !isExpenseChanged) {
        return existing;
      }

      updated.chatter = [...(existing.chatter || [])];
      updated.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: `Gasto actualizado ($ ${totalAmount.toLocaleString('es-CO')}).`
      });
      if (updated.receipt_image && (isReceiptImageChanged || !updated.chatter.some((m) => Boolean(m.attachment)))) {
        const attName = `Factura_${String(updated.receipt_ref || updated.reference || updated.id).replace(/[\/\\]/g, '_')}.jpg`;
        updated.chatter.push({
          id: this.nextChatterId(),
          author: this.getActiveAuthor(),
          date: this.formatNowShort(),
          text: `Foto de la factura adjuntada como archivo de soporte (${attName}).`,
          attachment: updated.receipt_image,
          attachment_name: attName
        });
      }
      const oldExpense = { ...existing };
      const oldProdIds = new Set((existing.items || []).map((it) => Number(it.product_id || 0)).filter(Boolean));
      this.data.expenses[idx] = updated;
      const touchedProducts = this.syncExpenseToInventory(updated) || [];

      // Limpiar insumos huérfanos si al editar el borrador se quitó un insumo que no tiene más movimientos
      if (oldProdIds.size > 0 && Array.isArray(this.data.products)) {
        const newProdIds = new Set((updated.items || []).map((it) => Number(it.product_id || 0)).filter(Boolean));
        for (const oldPid of oldProdIds) {
          if (newProdIds.has(oldPid)) continue;
          const prod = this.data.products.find((p) => Number(p.id) === oldPid);
          if (!prod || !isInsumoProduct(prod)) continue;
          const hasMoves = (this.data.inventory_moves || []).some((m) => Number(m.product_id) === oldPid && m.state !== 'cancel');
          const hasExpRef = (this.data.expenses || []).some((e) => Number(e.product_id) === oldPid || (Array.isArray(e.items) && e.items.some((it) => Number(it.product_id) === oldPid)));
          if (!hasMoves && !hasExpRef && Number(prod.qty_available || 0) <= 0) {
            this.data.products = this.data.products.filter((p) => Number(p.id) !== oldPid);
            if (this.supabase) {
              try { await this.supabase.deleteProduct(oldPid); } catch (_) {}
            }
          }
        }
      }

      // Mantener sincronizada la factura de proveedor asociada, su pago y el saldo del diario
      let linkedVendorBill = null;
      let updatedBillPayment = null;
      const linkedBillId = updated.bill_id || updated.move_id;
      if (linkedBillId && this.data.accounting && Array.isArray(this.data.accounting.moves)) {
        linkedVendorBill = this.data.accounting.moves.find((m) => Number(m.id) === Number(linkedBillId));
        if (linkedVendorBill) {
          linkedVendorBill.partner_id = updated.partner_id;
          linkedVendorBill.partner_name = updated.partner_name;
          linkedVendorBill.invoice_date = updated.date;
          linkedVendorBill.ref = updated.receipt_ref || updated.reference;
          linkedVendorBill.amount_untaxed = updated.untaxed_amount;
          linkedVendorBill.amount_tax = updated.tax_amount;
          linkedVendorBill.amount_total = updated.total_amount;
          if (linkedVendorBill.state === 'posted' && Number(linkedVendorBill.amount_total || 0) > 0 && Number(linkedVendorBill.amount_residual ?? 0) <= 0.001) {
            linkedVendorBill.amount_residual = 0;
            linkedVendorBill.payment_state = 'paid';
          }
          linkedVendorBill.lines = updated.items.map((it, lIdx) => ({
            id: it.id || lIdx + 1,
            product_id: it.product_id || null,
            name: it.description,
            account_code: '519530',
            account_name: 'Gastos de Tecnología, Licencias y Suministros',
            quantity: it.quantity,
            price_unit: it.price_unit,
            tax_rate: it.tax_rate !== undefined ? it.tax_rate : taxRate,
            subtotal: it.subtotal,
            tax_amount: it.tax_amount,
            total: it.total
          }));
          linkedVendorBill.journal_items = [
            { account_code: '519530', account_name: 'Gastos de Tecnología, Licencias y Suministros', label: 'Compras / Gastos', debit: updated.untaxed_amount, credit: 0 },
            ...(updated.tax_amount > 0 ? [{ account_code: '240802', account_name: 'IVA Descontable en Compras y Gastos (19%)', label: 'IVA Descontable', debit: updated.tax_amount, credit: 0 }] : []),
            { account_code: '220505', account_name: 'Proveedores Nacionales (Cuentas por Pagar)', label: updated.partner_name || 'Proveedor General', debit: 0, credit: updated.total_amount }
          ];

          // Sincronizar pago de la factura y saldo del diario contable al editar el borrador del gasto
          const billPayment = (this.data.accounting.payments || []).find(
            (p) => Number(p.move_id) === Number(linkedVendorBill.id) && p.state !== 'cancel'
          );
          if (billPayment) {
            const oldAmt = Number(billPayment.amount || 0);
            const oldJournal = billPayment.journal_code || 'CSH1';
            const newJournal = updated.journal_code || oldJournal;
            if (Math.abs(oldAmt - updated.total_amount) > 0.001 || oldJournal !== newJournal || billPayment.partner_name !== updated.partner_name || billPayment.date !== updated.date) {
              this.adjustJournalBalance(oldJournal, oldAmt);
              const jObj = (this.data.accounting.journals || []).find((j) => j.code === newJournal);
              billPayment.amount = updated.total_amount;
              billPayment.journal_code = newJournal;
              billPayment.journal_name = jObj ? jObj.name : (newJournal === 'CSH1' ? 'Caja General Efectivo' : 'Banco Bancolombia Cta Cte');
              billPayment.partner_id = updated.partner_id;
              billPayment.partner_name = updated.partner_name;
              billPayment.date = updated.date;
              this.adjustJournalBalance(newJournal, -updated.total_amount);
              if (Array.isArray(linkedVendorBill.payments_history)) {
                const ph = linkedVendorBill.payments_history.find((h) => Number(h.id) === Number(billPayment.id) || Number(h.payment_id) === Number(billPayment.id));
                if (ph) {
                  ph.amount = updated.total_amount;
                  ph.journal_code = newJournal;
                  ph.journal_name = billPayment.journal_name;
                  ph.date = updated.date;
                }
              }
              linkedVendorBill.last_payment_amount = updated.total_amount;
              linkedVendorBill.last_payment_date = updated.date;
              updatedBillPayment = billPayment;
            }
          }
        }
      }

      this.save();
      if (this.supabase) {
        try {
          for (const prod of touchedProducts) {
            await this.supabase.saveProduct(prod);
          }
          if (linkedVendorBill) {
            await this.supabase.saveAccountMove(linkedVendorBill);
          }
          if (updatedBillPayment) {
            await this.supabase.savePayment(updatedBillPayment);
          }
          await this.supabase.saveExpense(updated);
        } catch (err) {
          this.data.expenses[idx] = oldExpense;
          this.save();
          throw err;
        }
      }
      return updated;
    }

    const id = this.nextSeq('expense');
    const reference = `EXP/${yearOf(payload.date || todayStr())}/${this.padSeq(id, 4)}`;
    const newExpense = {
      id,
      reference,
      name,
      employee_name: String(payload.employee_name || this.getActiveAuthor()).trim(),
      department: String(payload.department || 'Operaciones & Proyectos').trim(),
      product_id: product ? product.id : (payload.product_id ? Number(payload.product_id) : null),
      product_name: product ? product.name : String(payload.product_name || 'Viáticos y Alojamiento Corporativo'),
      date: payload.date || todayStr(),
      journal_code: String(payload.journal_code || payload.payment_journal_code || 'CSH1').trim(),
      payment_mode: payload.payment_mode || 'own_account',
      quantity,
      price_unit: priceUnit,
      tax_rate: taxRate,
      untaxed_amount: untaxed,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      currency: this.data.settings.currency || 'COP',
      partner_id: partner ? partner.id : null,
      partner_name: partner ? partner.name : String(payload.partner_name || 'Proveedor General'),
      supplier_vat: suppVat || (partner ? partner.vat : '') || '',
      analytic_account: String(payload.analytic_account || 'General').trim(),
      receipt_ref: String(payload.receipt_ref || '').trim(),
      scanned_by_ai: Boolean(payload.scanned_by_ai),
      notes: String(payload.notes || '').trim(),
      receipt_image: (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(String(payload.receipt_image || '').trim()) || /^\/assets\/[A-Za-z0-9._/-]+$/.test(String(payload.receipt_image || '').trim())) ? String(payload.receipt_image).trim() : '',
      attachments: (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(String(payload.receipt_image || '').trim()) || /^\/assets\/[A-Za-z0-9._/-]+$/.test(String(payload.receipt_image || '').trim()))
        ? [{
            id: 1,
            name: `Factura_${String(payload.receipt_ref || reference).replace(/[\/\\]/g, '_')}.jpg`,
            type: 'image/jpeg',
            data: String(payload.receipt_image).trim(),
            date: this.formatNowShort()
          }]
        : [],
      state: 'draft',
      refuse_reason: '',
      move_id: null,
      bill_id: null,
      bill_name: null,
      payment_id: null,
      items,
      chatter: [
        { id: this.nextChatterId(), author: this.getActiveAuthor(), date: this.formatNowShort(), text: `Gasto ${reference} creado en estado Borrador.` },
        ...(payload.receipt_image && (/^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(String(payload.receipt_image).trim()) || /^\/assets\/[A-Za-z0-9._/-]+$/.test(String(payload.receipt_image).trim()))
          ? [{
              id: this.nextChatterId(),
              author: this.getActiveAuthor(),
              date: this.formatNowShort(),
              text: `Foto de la factura escaneada guardada como archivo adjunto (Factura_${String(payload.receipt_ref || reference).replace(/[\/\\]/g, '_')}.jpg).`,
              attachment: String(payload.receipt_image).trim(),
              attachment_name: `Factura_${String(payload.receipt_ref || reference).replace(/[\/\\]/g, '_')}.jpg`
            }]
          : [])
      ]
    };

    // Registrar primero los insumos en el inventario para vincular cada product_id de insumo
    const touchedProducts = this.syncExpenseToInventory(newExpense) || [];

    // Generar automáticamente la factura de proveedor asociada (BILL) con los datos del gasto y sus artículos detallados
    try {
      const billLines = newExpense.items.map((it, idx) => ({
        id: idx + 1,
        product_id: it.product_id || null,
        name: it.description,
        quantity: it.quantity,
        price_unit: it.price_unit,
        discount: 0,
        tax_rate: it.tax_rate !== undefined ? it.tax_rate : taxRate,
        subtotal: it.subtotal,
        tax_amount: it.tax_amount !== undefined ? it.tax_amount : round2(it.subtotal * (taxRate / 100)),
        literal_subtotal: it.subtotal,
        literal_tax: it.tax_amount !== undefined ? it.tax_amount : round2(it.subtotal * (taxRate / 100))
      }));

      const vendorBill = await this.saveAccountMove({
        move_type: 'in_invoice',
        partner_id: newExpense.partner_id,
        partner_name: newExpense.partner_name,
        invoice_date: newExpense.date,
        invoice_date_due: newExpense.date,
        ref: newExpense.receipt_ref || newExpense.reference,
        origin: `Gasto ${newExpense.reference}`,
        lines: billLines,
        auto_post: true
      });

      if (vendorBill && vendorBill.id) {
        // Pagar automáticamente la factura de proveedor ("todo lo de proveedores se paga de una")
        try {
          await this.transitionAccountMove(vendorBill.id, 'register_payment', {
            amount: vendorBill.amount_total,
            journal_code: newExpense.journal_code || 'CSH1',
            date: newExpense.date,
            ref: `Pago compra/gasto ${newExpense.reference}`
          });
        } catch (payErr) {
          // Log pero sin bloquear
        }
        newExpense.move_id = vendorBill.id;
        newExpense.bill_id = vendorBill.id;
        newExpense.bill_name = vendorBill.name;
        newExpense.chatter.push({
          id: this.nextChatterId(),
          author: this.getActiveAuthor(),
          date: this.formatNowShort(),
          text: `Factura de proveedor asociada ${vendorBill.name} generada y pagada automáticamente.`
        });
      }
    } catch (billErr) {
      console.warn('[saveExpense] Error generando factura de proveedor asociada:', billErr.message);
    }

    this.data.expenses.unshift(newExpense);
    this.save();
    if (this.supabase) {
      try {
        for (const prod of touchedProducts) {
          await this.supabase.saveProduct(prod);
        }
        await this.supabase.saveExpense(newExpense);
      } catch (err) {
        this.data.expenses.shift();
        this.save();
        throw err;
      }
    }
    return newExpense;
  }

  async deleteExpense(id) {
    const idx = this.data.expenses.findIndex((e) => Number(e.id) === Number(id));
    if (idx === -1) throw new Error(`Gasto #${id} no encontrado.`);
    const [removed] = this.data.expenses.splice(idx, 1);

    const expRef = String(removed.reference || '').trim();
    const extraMoves = (this.data.accounting && Array.isArray(this.data.accounting.moves) ? this.data.accounting.moves : [])
      .filter((m) => expRef && (m.origin === expRef || m.origin === `Gasto ${expRef}` || m.ref === expRef))
      .map((m) => Number(m.id));
    const linkedMoveIds = Array.from(
      new Set([removed.bill_id, removed.move_id, ...extraMoves].filter((v) => v !== null && v !== undefined && Number(v) > 0).map(Number))
    );
    const touchedProdIds = new Set();
    if (removed.product_id) touchedProdIds.add(Number(removed.product_id));
    if (Array.isArray(removed.items)) {
      removed.items.forEach((it) => { if (it && it.product_id) touchedProdIds.add(Number(it.product_id)); });
    }
    if (Array.isArray(this.data.inventory_moves)) {
      this.data.inventory_moves.forEach((m) => {
        const isExpMove = m.origin_type === 'expense' && Number(m.origin_id) === Number(id);
        const isBillMove = m.origin_type === 'bill' && linkedMoveIds.includes(Number(m.origin_id));
        if ((isExpMove || isBillMove) && m.product_id) {
          touchedProdIds.add(Number(m.product_id));
        }
      });
      this.data.inventory_moves = this.data.inventory_moves.filter(
        (m) => !(m.origin_type === 'expense' && Number(m.origin_id) === Number(id))
      );
    }

    // 1. Eliminar primero el registro en hr_expense en Supabase para liberar la FK (hr_expense.move_id -> account_move.id)
    if (this.supabase) {
      await this.supabase.deleteExpense(id);
    }

    // 2. Limpieza en cascada de la factura de proveedor / asiento asociado al gasto (y sus pagos vinculados)
    for (const mid of linkedMoveIds) {
      const linkedMove = (this.data.accounting && this.data.accounting.moves || []).find((m) => Number(m.id) === mid);
      if (linkedMove) {
        try {
          await this.deleteAccountMove(mid);
        } catch (err) {
          console.warn('[deleteExpense] No se pudo eliminar factura asociada #' + mid + ':', err.message);
        }
      }
    }

    // 3. Limpiar cualquier pago de reembolso remanente vinculado al gasto por payment_id o referencia
    const orphanPayments = (this.data.accounting && Array.isArray(this.data.accounting.payments) ? this.data.accounting.payments : []).filter(
      (p) =>
        (removed.payment_id && Number(p.id) === Number(removed.payment_id)) ||
        (expRef && (p.ref === expRef || String(p.partner_name || '').includes(`Reembolso ${expRef}`)))
    );
    for (const op of orphanPayments) {
      try {
        await this.deletePayment(op.id);
      } catch (err) {
        console.warn('[deleteExpense] No se pudo eliminar pago de reembolso #' + op.id + ':', err.message);
      }
    }

    // 4. Recalcular stock y limpiar insumos huérfanos creados únicamente por este gasto
    this.recomputeInventoryStock();
    if (touchedProdIds.size > 0 && Array.isArray(this.data.products)) {
      for (const pid of touchedProdIds) {
        const prod = this.data.products.find((p) => Number(p.id) === pid);
        if (!prod || !isInsumoProduct(prod)) continue;
        const hasMoves = (this.data.inventory_moves || []).some((m) => Number(m.product_id) === pid && m.state !== 'cancel');
        const hasExpRef = (this.data.expenses || []).some((e) => Number(e.product_id) === pid || (Array.isArray(e.items) && e.items.some((it) => Number(it.product_id) === pid)));
        const hasSaleRef = (this.data.sales || []).some((s) => Array.isArray(s.lines) && s.lines.some((l) => Number(l.product_id) === pid));
        if (!hasMoves && !hasExpRef && !hasSaleRef && Number(prod.qty_available || 0) <= 0) {
          this.data.products = this.data.products.filter((p) => Number(p.id) !== pid);
          if (this.supabase) {
            try { await this.supabase.deleteProduct(pid); } catch (_) {}
          }
        }
      }
    }

    this.save();
    return removed;
  }

  async transitionExpense(id, action, extra = {}) {
    const exp = this.data.expenses.find((e) => Number(e.id) === Number(id));
    if (!exp) throw new Error('Gasto no encontrado.');
    exp.chatter = Array.isArray(exp.chatter) ? exp.chatter : [];

    if (action === 'submit') {
      if (exp.state !== 'draft') throw new Error('Solo los gastos en borrador pueden enviarse.');
      exp.state = 'submitted';
      exp.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Reporte de gasto enviado a aprobación.'
      });
    } else if (action === 'approve') {
      if (exp.state !== 'submitted') {
        throw new Error('El gasto debe estar Enviado antes de aprobarse.');
      }
      exp.state = 'approved';
      exp.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Gasto aprobado por gerencia.'
      });
    } else if (action === 'post') {
      if (exp.state !== 'approved') {
        throw new Error('El gasto debe estar Aprobado antes de contabilizar el asiento.');
      }
      const seq = this.nextSeq('move_misc');
      const moveId = this.data.accounting.moves.reduce((m, x) => Math.max(m, Number(x.id)), 0) + 1;
      const moveName = `MISC/${yearOf(exp.date)}/${this.padSeq(seq, 4)}`;
      const creditAccount = exp.payment_mode === 'company_account'
        ? { code: '111005', name: 'Bancos Nacionales - Moneda Funcional' }
        : { code: '233595', name: 'Costos y Gastos por Pagar / Reembolsos' };

      const journalItems = [
        {
          account_code: '510506',
          account_name: 'Gastos de Viaje, Viáticos y Representación',
          label: `${exp.reference} - ${exp.name}`,
          debit: exp.untaxed_amount,
          credit: 0
        }
      ];
      if (exp.tax_amount > 0) {
        journalItems.push({
          account_code: '240802',
          account_name: 'IVA Descontable en Compras y Gastos (19%)',
          label: `IVA Gasto ${exp.reference}`,
          debit: exp.tax_amount,
          credit: 0
        });
      }
      journalItems.push({
        account_code: creditAccount.code,
        account_name: creditAccount.name,
        label: exp.payment_mode === 'company_account' ? `Pago compañía ${exp.reference}` : `Por reembolsar a ${exp.employee_name}`,
        debit: 0,
        credit: exp.total_amount
      });

      const move = {
        id: moveId,
        name: moveName,
        move_type: 'entry',
        journal_id: 5,
        journal_code: 'EXJ',
        journal_name: 'Gastos de Empleados',
        partner_id: exp.partner_id || null,
        partner_name: exp.partner_name || exp.employee_name,
        invoice_date: exp.date || todayStr(),
        invoice_date_due: exp.date || todayStr(),
        ref: exp.reference,
        origin: exp.reference,
        state: 'posted',
        payment_state: exp.payment_mode === 'company_account' ? 'paid' : 'not_paid',
        lines: (Array.isArray(exp.items) && exp.items.length > 0)
          ? exp.items.map((it, idx) => ({
              id: it.id || idx + 1,
              product_id: it.product_id || exp.product_id || null,
              name: it.description || exp.name,
              account_code: '510506',
              account_name: 'Gastos de Viaje, Viáticos y Representación',
              quantity: it.quantity,
              price_unit: it.price_unit,
              tax_rate: it.tax_rate !== undefined ? it.tax_rate : exp.tax_rate,
              subtotal: it.subtotal,
              tax_amount: it.tax_amount,
              total: it.total
            }))
          : [
              {
                id: 1,
                product_id: exp.product_id,
                name: exp.name,
                account_code: '510506',
                account_name: 'Gastos de Viaje, Viáticos y Representación',
                quantity: exp.quantity,
                price_unit: exp.price_unit,
                tax_rate: exp.tax_rate,
                subtotal: exp.untaxed_amount,
                tax_amount: exp.tax_amount,
                total: exp.total_amount
              }
            ],
        journal_items: journalItems,
        amount_untaxed: exp.untaxed_amount,
        amount_tax: exp.tax_amount,
        amount_total: exp.total_amount,
        amount_residual: exp.payment_mode === 'company_account' ? 0 : exp.total_amount,
        chatter: [
          { id: this.nextChatterId(), author: this.getActiveAuthor(), date: this.formatNowShort(), text: `Asiento contable generado desde Gasto ${exp.reference}.` }
        ]
      };
      this.data.accounting.moves.unshift(move);
      exp.move_id = move.id;
      exp.state = 'posted';
      exp.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: `Asiento contable ${moveName} publicado en Contabilidad.`
      });
    } else if (action === 'pay') {
      if (exp.state !== 'posted') {
        throw new Error('El gasto debe estar Publicado para registrar su reembolso.');
      }
      if (!exp.move_id) {
        await this.transitionExpense(id, 'post');
      }
      // Evitar doble descuento en Caja/Banco si la factura de proveedor vinculada (BILL) ya fue pagada automáticamente
      const existingBillPayment = exp.bill_id
        ? (this.data.accounting.payments || []).find((p) => Number(p.move_id) === Number(exp.bill_id) && p.state !== 'cancel')
        : null;
      const linkedMove = this.data.accounting.moves.find((m) => Number(m.id) === Number(exp.move_id));
      if (linkedMove) {
        linkedMove.payment_state = 'paid';
        linkedMove.amount_residual = 0;
      }
      if (existingBillPayment) {
        exp.payment_id = existingBillPayment.id;
        exp.state = 'paid';
        exp.chatter.push({
          id: this.nextChatterId(),
          author: this.getActiveAuthor(),
          date: this.formatNowShort(),
          text: `Pago confirmado con comprobante existente ${existingBillPayment.name} (${existingBillPayment.journal_name}) sin duplicar egreso.`
        });
      } else {
        const paySeq = this.nextSeq('payment');
        const payId = this.data.accounting.payments.reduce((m, p) => Math.max(m, Number(p.id)), 0) + 1;
        const payName = `PAY/${yearOf(todayStr())}/${this.padSeq(paySeq, 4)}`;
        const jCode = extra.journal_code || exp.journal_code || 'BNK1';
        const jObj = (this.data.accounting.journals || []).find((j) => j.code === jCode);
        const payment = {
          id: payId,
          name: payName,
          payment_type: 'outbound',
          partner_id: exp.partner_id || null,
          partner_name: `${exp.employee_name} (Reembolso ${exp.reference})`,
          amount: exp.total_amount,
          date: todayStr(),
          journal_code: jCode,
          journal_name: jObj ? jObj.name : (jCode === 'CSH1' ? 'Caja General Efectivo' : 'Banco Bancolombia Cta Cte'),
          ref: exp.reference,
          move_id: exp.move_id,
          state: 'posted'
        };
        this.data.accounting.payments.unshift(payment);
        this.adjustJournalBalance(jCode, -exp.total_amount);
        exp.payment_id = payment.id;
        exp.state = 'paid';
        exp.chatter.push({
          id: this.nextChatterId(),
          author: this.getActiveAuthor(),
          date: this.formatNowShort(),
          text: `Reembolso pagado mediante comprobante ${payName}.`
        });
      }
    } else if (action === 'refuse') {
      exp.state = 'refused';
      exp.refuse_reason = String(extra.reason || 'Rechazado por políticas de gasto').trim();
      this.syncExpenseToInventory(exp);
      exp.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: `Gasto rechazado. Motivo: ${exp.refuse_reason}`
      });
    } else if (action === 'reset') {
      exp.state = 'draft';
      exp.refuse_reason = '';
      this.syncExpenseToInventory(exp);
      exp.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Gasto restablecido a Borrador.'
      });
    } else {
      throw new Error(`Acción de gasto no soportada: ${action}`);
    }

    this.save();
    if (this.supabase) {
      if (exp.move_id) {
        const move = this.data.accounting.moves.find((m) => Number(m.id) === Number(exp.move_id));
        if (move) await this.supabase.saveAccountMove(move);
      }
      if (exp.payment_id) {
        const pay = this.data.accounting.payments.find((p) => Number(p.id) === Number(exp.payment_id));
        if (pay) await this.supabase.savePayment(pay);
      }
      await this.supabase.saveExpense(exp);
    }
    return exp;
  }

  // ==================== VENTAS (sale.order) ====================
  normalizeOrderLines(rawLines) {
    if (!Array.isArray(rawLines) || rawLines.length === 0) {
      throw new Error('El pedido debe tener al menos una línea de producto.');
    }
    return rawLines.map((line, idx) => {
      const product = this.data.products.find((p) => Number(p.id) === Number(line.product_id));
      const measure = line.measure !== undefined && line.measure !== null && !isNaN(Number(line.measure)) ? Number(line.measure) : 1;
      const qty = Number(line.quantity ?? 1);
      const basePrice = product ? Number(product.list_price || 0) : 0;
      const price = Number(line.price_unit ?? (measure * basePrice || basePrice));
      const rawDiscount = Number(line.discount ?? 0);
      if (!Number.isFinite(rawDiscount) || rawDiscount < 0 || rawDiscount > 100) {
        throw new Error(`El descuento en la línea ${idx + 1} debe estar entre 0% y 100%.`);
      }
      const discount = rawDiscount;
      const taxRate = Number(line.tax_rate ?? (product ? product.tax_rate : 0));

      if (!Number.isFinite(qty) || qty < 1 || !Number.isInteger(qty)) {
        throw new Error(`La cantidad en la línea ${idx + 1} debe ser un número entero mayor o igual a 1.`);
      }
      if (!Number.isFinite(price) || price < 0) {
        throw new Error(`El precio unitario en la línea ${idx + 1} no puede ser negativo.`);
      }

      const gross = qty * price;
      const subtotal = round2(gross * (1 - discount / 100));
      const taxAmount = round2(subtotal * (taxRate / 100));
      const total = round2(subtotal + taxAmount);

      return {
        id: line.id || idx + 1,
        product_id: product ? product.id : (line.product_id ? Number(line.product_id) : null),
        product_name: product ? product.name : String(line.product_name || 'Servicio / Producto').trim(),
        description: String(line.description || (product ? product.name : 'Servicio')).trim(),
        measure: Number.isFinite(measure) && measure >= 0 ? measure : 1,
        quantity: qty,
        qty_uom: String(line.qty_uom || 'und').trim(),
        uom: String(line.uom || (product ? product.uom : 'Metro Cuadrado')),
        price_unit: price,
        discount,
        tax_rate: taxRate,
        subtotal,
        tax_amount: taxAmount,
        total
      };
    });
  }

  async saveSaleOrder(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Datos de pedido inválidos.');

    let existing = null;
    let idx = -1;
    if (payload.id) {
      idx = this.data.sales.findIndex((s) => Number(s.id) === Number(payload.id));
      if (idx === -1) throw new Error('Pedido de venta no encontrado.');
      existing = this.data.sales[idx];
      if (existing.state === 'sale' || existing.state === 'delivered' || existing.state === 'cancel') {
        const isPartnerChanged = payload.partner_id !== undefined && Number(payload.partner_id) !== Number(existing.partner_id);
        if (payload.lines !== undefined) {
          const lines = this.normalizeOrderLines(payload.lines);
          const existingLinesNorm = (existing.lines || []).map((l) => ({
            product_id: l.product_id ? Number(l.product_id) : '',
            name: String(l.name || l.description || '').trim(),
            description: String(l.description || l.name || '').trim(),
            measure: Number(l.measure || 1),
            quantity: Number(l.quantity || 0),
            price_unit: Number(l.price_unit || 0),
            discount: Number(l.discount || 0),
            tax_rate: l.tax_rate !== '' && l.tax_rate !== undefined && l.tax_rate !== null ? Number(l.tax_rate) : 0
          }));
          const newLinesNorm = lines.map((l) => ({
            product_id: l.product_id ? Number(l.product_id) : '',
            name: String(l.name || l.description || '').trim(),
            description: String(l.description || l.name || '').trim(),
            measure: Number(l.measure || 1),
            quantity: Number(l.quantity || 0),
            price_unit: Number(l.price_unit || 0),
            discount: Number(l.discount || 0),
            tax_rate: l.tax_rate !== '' && l.tax_rate !== undefined && l.tax_rate !== null ? Number(l.tax_rate) : 0
          }));
          const isLinesChanged = JSON.stringify(existingLinesNorm) !== JSON.stringify(newLinesNorm);
          if (isPartnerChanged || isLinesChanged) {
            throw new Error('No se puede modificar el cliente ni los productos de un pedido de venta confirmado o cancelado.');
          }
        } else if (isPartnerChanged) {
          throw new Error('No se puede modificar el cliente ni los productos de un pedido de venta confirmado o cancelado.');
        }
      }
    }

    const targetPartnerId = payload.partner_id !== undefined ? payload.partner_id : (existing ? existing.partner_id : null);
    const partner = this.data.contacts.find((c) => Number(c.id) === Number(targetPartnerId));
    if (!partner && !payload.partner_name && (!existing || !existing.partner_name)) {
      throw new Error('Debe seleccionar un cliente para la cotización/pedido.');
    }

    const linesInput = payload.lines !== undefined ? payload.lines : (existing ? existing.lines : []);
    const lines = this.normalizeOrderLines(linesInput);
    const amountUntaxed = round2(lines.reduce((s, l) => s + l.subtotal, 0));
    const amountTax = round2(lines.reduce((s, l) => s + l.tax_amount, 0));

    const resolvedTerm = String(payload.payment_term !== undefined ? payload.payment_term : (existing ? existing.payment_term : (partner && partner.payment_term) || '30 Días')).trim();
    const isCreditOrder = isInstallmentPaymentTerm(resolvedTerm);
    const defaultFinRate = Math.max(0, Number((this.data.settings && this.data.settings.default_financing_rate) || 0));
    let financingRate = 0;
    if (isCreditOrder) {
      if (payload.financing_rate !== undefined && payload.financing_rate !== '' && payload.financing_rate !== null) {
        financingRate = Math.max(0, Number(payload.financing_rate) || 0);
      } else if (existing && existing.financing_rate !== undefined && isInstallmentPaymentTerm(existing.payment_term)) {
        financingRate = Math.max(0, Number(existing.financing_rate) || 0);
      } else {
        financingRate = defaultFinRate;
      }
    }
    const amountFinancing = isCreditOrder && financingRate > 0 ? round2((amountUntaxed + amountTax) * (financingRate / 100)) : 0;
    const amountTotal = round2(amountUntaxed + amountTax + amountFinancing);

    if (existing) {
      const contractData = payload.contract_data !== undefined
        ? JSON.parse(JSON.stringify(payload.contract_data || {}))
        : JSON.parse(JSON.stringify(existing.contract_data || {}));
      if (payload.payment_term !== undefined && String(payload.payment_term).trim() !== String(existing.payment_term || '').trim()) {
        const nextCuotas = getInstallmentsCountFromTerm(resolvedTerm);
        contractData.installments_count = String(nextCuotas);
        contractData.payment_dates = getPaymentPeriodicityFromTerm(resolvedTerm, nextCuotas);
      }
      const updated = {
        ...existing,
        partner_id: partner ? partner.id : existing.partner_id,
        partner_name: partner ? partner.name : String(payload.partner_name || existing.partner_name),
        date_order: payload.date_order || existing.date_order,
        validity_date: payload.validity_date || existing.validity_date,
        salesperson: String(payload.salesperson || existing.salesperson).trim(),
        payment_term: resolvedTerm,
        financing_rate: financingRate,
        amount_financing: amountFinancing,
        contract_data: contractData,
        lines,
        amount_untaxed: amountUntaxed,
        amount_tax: amountTax,
        amount_total: amountTotal,
        notes: String(payload.notes ?? existing.notes).trim()
      };
      this.normalizeSaleContractInstallments(updated);
      this.recomputeSaleOrderInvoiceStatus(updated);
      const isLinesChanged = !areSaleLinesSemanticEqual(lines, existing.lines);
      const isContractChanged = JSON.stringify(updated.contract_data) !== JSON.stringify(existing.contract_data || {});
      const isSaleChanged =
        (partner && Number(partner.id) !== Number(existing.partner_id)) ||
        (payload.date_order && String(payload.date_order) !== String(existing.date_order)) ||
        (payload.validity_date && String(payload.validity_date) !== String(existing.validity_date)) ||
        (payload.payment_term !== undefined && String(payload.payment_term).trim() !== String(existing.payment_term || '').trim()) ||
        (payload.salesperson !== undefined && String(payload.salesperson).trim() !== String(existing.salesperson || '').trim()) ||
        (payload.notes !== undefined && String(payload.notes).trim() !== String(existing.notes || '').trim()) ||
        Number(financingRate) !== Number(existing.financing_rate || 0) ||
        isContractChanged ||
        Math.abs(amountTotal - Number(existing.amount_total || 0)) > 0.01;

      if (!isLinesChanged && !isSaleChanged) {
        return existing;
      }

      updated.chatter = [...(existing.chatter || [])];
      updated.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: `Orden actualizada. Total: $ ${amountTotal.toLocaleString('es-CO')}.`
      });
      const oldOrder = { ...existing };
      this.data.sales[idx] = updated;
      this.save();
      if (this.supabase) {
        try {
          await this.supabase.saveSaleOrder(updated);
        } catch (err) {
          this.data.sales[idx] = oldOrder;
          this.save();
          throw err;
        }
      }
      return updated;
    }

    const id = this.nextSeq('sale');
    const name = `S${this.padSeq(id, 5)}`;
    const dateOrder = payload.date_order || todayStr();
    const validityDays = Number(this.data.settings.quotation_validity_days || 30);
    const newOrder = {
      id,
      name,
      partner_id: partner ? partner.id : null,
      partner_name: partner ? partner.name : String(payload.partner_name).trim(),
      date_order: dateOrder,
      validity_date: payload.validity_date || addDays(dateOrder, validityDays),
      salesperson: String(payload.salesperson || this.getActiveAuthor()).trim(),
      payment_term: resolvedTerm,
      financing_rate: financingRate,
      amount_financing: amountFinancing,
      state: 'draft',
      invoice_status: 'no',
      lines,
      contract_data: payload.contract_data ? JSON.parse(JSON.stringify(payload.contract_data)) : {},
      amount_untaxed: amountUntaxed,
      amount_tax: amountTax,
      amount_total: amountTotal,
      notes: String(payload.notes || this.data.settings.sale_terms || '').trim(),
      invoice_ids: [],
      chatter: [
        { id: this.nextChatterId(), author: this.getActiveAuthor(), date: this.formatNowShort(), text: `Cotización ${name} creada.` }
      ]
    };
    this.normalizeSaleContractInstallments(newOrder);
    newOrder.installment_plan = this.buildSaleInstallmentPlan(newOrder);
    this.data.sales.unshift(newOrder);
    this.save();
    if (this.supabase) {
      try {
        await this.supabase.saveSaleOrder(newOrder);
      } catch (err) {
        this.data.sales.shift();
        this.save();
        throw err;
      }
    }
    return newOrder;
  }

  async deleteSaleOrder(id) {
    const idx = this.data.sales.findIndex((s) => Number(s.id) === Number(id));
    if (idx === -1) throw new Error('Pedido de venta no encontrado.');
    const order = this.data.sales[idx];
    const linkedMoves = (this.data.accounting.moves || []).filter(
      (m) => (order.invoice_ids || []).includes(Number(m.id)) || m.origin === order.name
    );
    const hasPostedMoves = linkedMoves.some((m) => m.state === 'posted');
    if (hasPostedMoves) {
      throw new Error(`No se puede eliminar el pedido ${order.name} porque tiene facturas publicadas asociadas. Cancele o elimine las facturas primero.`);
    }

    const removedMoves = [];
    if (linkedMoves.length > 0) {
      const linkedIds = new Set(linkedMoves.map((m) => Number(m.id)));
      this.data.accounting.moves = this.data.accounting.moves.filter((m) => {
        if (linkedIds.has(Number(m.id))) {
          removedMoves.push(m);
          return false;
        }
        return true;
      });
    }

    const removed = this.data.sales.splice(idx, 1)[0];
    this.save();
    if (this.supabase) {
      try {
        for (const m of removedMoves) {
          await this.supabase.deleteAccountMove(m.id);
        }
        await this.supabase.deleteSaleOrder(id);
      } catch (err) {
        this.data.sales.splice(idx, 0, removed);
        if (removedMoves.length > 0) {
          this.data.accounting.moves.unshift(...removedMoves);
        }
        this.save();
        throw err;
      }
    }
    return removed;
  }

  _createSaleInvoiceInternal(order, reqAmount = null, params = {}) {
    this.normalizeSaleContractInstallments(order);
    const existingInvoices = (order.invoice_ids || [])
      .map((mid) => this.data.accounting.moves.find((m) => Number(m.id) === Number(mid)))
      .filter((m) => m && m.state !== 'cancel');
    const invoicedUntaxed = round2(existingInvoices.reduce((s, m) => s + Number(m.amount_untaxed || 0), 0));
    const invoicedTax = round2(existingInvoices.reduce((s, m) => s + Number(m.amount_tax || 0), 0));
    const invoicedFinancing = round2(existingInvoices.reduce((s, m) => s + Number(m.amount_financing || 0), 0));
    const invoicedTotal = round2(existingInvoices.reduce((s, m) => s + Number(m.amount_total || 0), 0));

    const deltaUntaxed = round2(order.amount_untaxed - invoicedUntaxed);
    const deltaTax = round2(order.amount_tax - invoicedTax);
    const deltaFinancing = round2(Number(order.amount_financing || 0) - invoicedFinancing);
    const deltaTotal = round2(order.amount_total - invoicedTotal);

    if (deltaTotal <= 0) {
      throw new Error('Este pedido de venta ya fue facturado en su totalidad.');
    }

    let billTotal = deltaTotal;
    let isPartialInstallment = false;

    if (reqAmount !== null && Number.isFinite(reqAmount) && reqAmount > 0) {
      if (reqAmount > deltaTotal) {
        throw new Error(`El valor del abono (${reqAmount}) no puede superar el saldo pendiente de facturar (${deltaTotal}).`);
      }
      billTotal = reqAmount;
      if (billTotal < deltaTotal) {
        isPartialInstallment = true;
      }
    }

    let billUntaxed = 0;
    let billTax = 0;
    let billFinancing = 0;
    if (Math.abs(billTotal - deltaTotal) < 0.001) {
      billUntaxed = deltaUntaxed;
      billTax = deltaTax;
      billFinancing = deltaFinancing;
    } else {
      const orderTotal = round2(order.amount_total);
      const taxRatio = orderTotal > 0 ? (order.amount_tax / orderTotal) : 0;
      const finRatio = orderTotal > 0 ? (Number(order.amount_financing || 0) / orderTotal) : 0;
      billTax = round2(billTotal * taxRatio);
      billFinancing = round2(billTotal * finRatio);
      billUntaxed = round2(billTotal - billTax - billFinancing);
    }

    const pendingResidualAfterThis = round2(deltaTotal - billTotal);
    const installmentNum = existingInvoices.length + 1;
    const isAbono = isPartialInstallment || existingInvoices.length > 0;
    const isDeltaInvoice = existingInvoices.length > 0 && invoicedTotal > 0;

    const invSeq = this.nextSeq('move_inv');
    const moveId = this.data.accounting.moves.reduce((m, x) => Math.max(m, Number(x.id)), 0) + 1;
    const planItems = this.buildSaleInstallmentPlan(order);
    const matchedPlanItem = planItems.find((p) => Number(p.installment_number) === Number(installmentNum));
    const lastPlanItem = planItems.length > 0 ? planItems[planItems.length - 1] : null;
    const invDate = (params && params.invoice_date) ? String(params.invoice_date).trim() : todayStr();
    const invName = `INV/${yearOf(invDate)}/${this.padSeq(invSeq, 4)}`;
    const dueDate = (params && params.due_date)
      ? String(params.due_date).trim()
      : (isAbono && matchedPlanItem && matchedPlanItem.due_date
          ? matchedPlanItem.due_date
          : (lastPlanItem && lastPlanItem.due_date ? lastPlanItem.due_date : addDays(invDate, 30)));

    const totalInstallmentsCount = planItems.length > 0 ? planItems.length : getInstallmentsCountFromTerm(order.payment_term);
    const equalInstallmentAmount = planItems.length > 0 ? planItems[0].amount : (totalInstallmentsCount > 0 ? splitInstallmentAmounts(order.amount_total, totalInstallmentsCount)[0] : billTotal);

    const conceptNote = isAbono
      ? `Abono / Cuota #${installmentNum} de ${totalInstallmentsCount} a la orden ${order.name} (Saldo restante: $ ${pendingResidualAfterThis.toLocaleString('es-CO')})`
      : `Facturación orden ${order.name}`;

    const moveLines = (!isAbono && !isDeltaInvoice)
      ? order.lines.map((l, i) => ({
          id: i + 1,
          product_id: l.product_id,
          name: `${l.product_name}${l.description && l.description !== l.product_name ? ' - ' + l.description : ''}`,
          account_code: '413501',
          account_name: 'Ingresos por Servicios de Software y Consultoría',
          quantity: l.quantity,
          price_unit: round2(l.subtotal / l.quantity),
          tax_rate: l.tax_rate,
          subtotal: l.subtotal,
          tax_amount: l.tax_amount,
          total: l.total
        }))
      : [
          {
            id: 1,
            product_id: order.lines[0] ? order.lines[0].product_id : 1,
            name: conceptNote,
            account_code: '413501',
            account_name: 'Ingresos por Servicios de Software y Consultoría',
            quantity: 1,
            price_unit: billUntaxed,
            tax_rate: billUntaxed > 0 ? round2((billTax / billUntaxed) * 100) : 0,
            subtotal: billUntaxed,
            tax_amount: billTax,
            total: round2(billUntaxed + billTax)
          }
        ];

    const journalItems = [
      {
        account_code: '130505',
        account_name: 'Clientes Nacionales (Cuentas por Cobrar)',
        label: `${invName} - ${order.partner_name}`,
        debit: billTotal,
        credit: 0
      },
      {
        account_code: '413501',
        account_name: 'Ingresos por Servicios de Software y Consultoría',
        label: `${conceptNote}`,
        debit: 0,
        credit: billUntaxed
      }
    ];
    if (billFinancing > 0) {
      journalItems.push({
        account_code: '421005',
        account_name: `Ingresos Financieros / Financiación Crédito (${Number(order.financing_rate || 0)}%)`,
        label: `Financiación Crédito ${invName}`,
        debit: 0,
        credit: billFinancing
      });
    }
    if (billTax > 0) {
      journalItems.push({
        account_code: '240801',
        account_name: 'IVA Generado en Ventas (19%)',
        label: `IVA Generado ${invName}`,
        debit: 0,
        credit: billTax
      });
    }

    const invoice = {
      id: moveId,
      name: invName,
      move_type: 'out_invoice',
      journal_id: 1,
      journal_code: 'INV',
      journal_name: 'Facturas de Clientes',
      partner_id: order.partner_id,
      partner_name: order.partner_name,
      payment_term: order.payment_term || 'Contado',
      financing_rate: Number(order.financing_rate || 0),
      amount_financing: billFinancing,
      installments_count: totalInstallmentsCount,
      installment_amount: equalInstallmentAmount,
      invoice_date: invDate,
      invoice_date_due: dueDate,
      ref: order.name,
      origin: order.name,
      state: 'posted',
      payment_state: 'not_paid',
      lines: moveLines,
      journal_items: journalItems,
      amount_untaxed: billUntaxed,
      amount_tax: billTax,
      amount_total: billTotal,
      amount_residual: billTotal,
      order_total: round2(order.amount_total),
      invoiced_prior: invoicedTotal,
      advance_amount: billTotal,
      order_residual: pendingResidualAfterThis,
      installment_number: installmentNum,
      is_installment: isAbono,
      chatter: [
        {
          id: this.nextChatterId(),
          author: this.getActiveAuthor(),
          date: this.formatNowShort(),
          text: isAbono
            ? `Factura ${invName} creada y publicada por concepto de Abono Cuota #${installmentNum} ($ ${billTotal.toLocaleString('es-CO')}). Saldo pendiente de la orden: $ ${pendingResidualAfterThis.toLocaleString('es-CO')}.`
            : `Factura ${invName} creada y publicada desde el pedido ${order.name}${totalInstallmentsCount > 1 ? ` (${totalInstallmentsCount} cuotas iguales de $ ${equalInstallmentAmount.toLocaleString('es-CO')})` : ''}.`
        }
      ]
    };

    this.data.accounting.moves.unshift(invoice);
    order.invoice_ids = [...(order.invoice_ids || []), invoice.id];
    const newInvoicedTotal = round2(invoicedTotal + billTotal);
    order.invoice_status = newInvoicedTotal >= round2(order.amount_total) ? 'invoiced' : 'to invoice';
    order.installment_plan = this.buildSaleInstallmentPlan(order);
    order.chatter.push({
      id: this.nextChatterId(),
      author: this.getActiveAuthor(),
      date: this.formatNowShort(),
      text: isAbono
        ? `Factura de cliente ${invName} emitida por Abono Cuota #${installmentNum} de $ ${billTotal.toLocaleString('es-CO')}. Total facturado: $ ${newInvoicedTotal.toLocaleString('es-CO')}. Saldo restante: $ ${pendingResidualAfterThis.toLocaleString('es-CO')}.`
        : `Factura de cliente ${invName} creada en Contabilidad.`
    });

    return invoice;
  }

  async transitionSaleOrder(id, action, params = {}) {
    const order = this.data.sales.find((s) => Number(s.id) === Number(id));
    if (!order) throw new Error('Pedido de venta no encontrado.');
    order.chatter = Array.isArray(order.chatter) ? order.chatter : [];
    const oldOrderSnapshot = JSON.parse(JSON.stringify(order));
    const oldMovesSnapshot = this.data.accounting ? [...this.data.accounting.moves] : [];
    let invoice = null;

    if (action === 'send') {
      if (order.state !== 'draft') throw new Error('Solo las cotizaciones en borrador se marcan como enviadas.');
      order.state = 'sent';
      order.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Cotización enviada por correo electrónico al cliente.'
      });
    } else if (action === 'confirm' || action === 'action_confirm') {
      if (order.state !== 'draft' && order.state !== 'sent') {
        throw new Error('Solo las cotizaciones pueden confirmarse como Pedido de Venta.');
      }
      order.state = 'sale';
      this.recomputeSaleOrderInvoiceStatus(order);
      order.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: `Cotización confirmada -> Pedido de Venta ${order.name}.`
      });
    } else if (action === 'create_invoice') {
      if (order.state !== 'sale' && order.state !== 'delivered') {
        throw new Error('Debe confirmar el pedido de venta antes de crear la factura.');
      }
      const rawReq = params && (params.amount !== undefined ? params.amount : params.advance_amount);
      const reqAmount = rawReq !== undefined && rawReq !== null && String(rawReq).trim() !== ''
        ? round2(Number(rawReq))
        : null;
      invoice = this._createSaleInvoiceInternal(order, reqAmount, params);
    } else if (action === 'deliver' || action === 'action_deliver' || action === 'approve_contract') {
      if (order.state !== 'sale') {
        throw new Error('Solo los pedidos de venta confirmados pueden aprobarse y entregarse.');
      }
      order.state = 'delivered';
      order.contract_approved = true;
      order.delivered_date = todayStr();
      this.recomputeSaleOrderInvoiceStatus(order);

      // Automatically create and post customer invoice for the pending residual
      const existingInvoices = (order.invoice_ids || [])
        .map((mid) => this.data.accounting.moves.find((m) => Number(m.id) === Number(mid)))
        .filter((m) => m && m.state !== 'cancel');
      const invoicedTotal = round2(existingInvoices.reduce((s, m) => s + Number(m.amount_total || 0), 0));
      const deltaTotal = round2(order.amount_total - invoicedTotal);

      if (deltaTotal > 0) {
        invoice = this._createSaleInvoiceInternal(order, deltaTotal, params);
      }

      order.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: `Contrato aprobado y pedido entregado.${invoice ? ' Factura ' + invoice.name + ' generada automáticamente.' : ''}`
      });
    } else if (action === 'cancel') {
      if (order.state === 'cancel') {
        throw new Error('La orden ya se encuentra cancelada.');
      }
      if (order.state === 'delivered') {
        throw new Error('No se puede cancelar un pedido ya entregado.');
      }
      const hasPostedInvoices = (order.invoice_ids || []).some((mid) => {
        const m = this.data.accounting.moves.find((x) => Number(x.id) === Number(mid));
        return m && m.state === 'posted';
      });
      if (hasPostedInvoices) {
        throw new Error('No se puede cancelar un pedido con facturas publicadas. Cancele o restablezca la factura primero.');
      }
      order.state = 'cancel';
      order.invoice_status = 'no';
      order.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Orden cancelada.'
      });
    } else if (action === 'draft') {
      if (order.state === 'draft') {
        throw new Error('La cotización ya está en estado Borrador.');
      }
      if (order.state === 'delivered') {
        throw new Error('No se puede restablecer a borrador un pedido ya entregado.');
      }
      const hasActiveInvoices = (order.invoice_ids || []).some((mid) => {
        const m = this.data.accounting.moves.find((x) => Number(x.id) === Number(mid));
        return m && m.state !== 'cancel';
      });
      if (hasActiveInvoices) {
        throw new Error('No se puede restablecer a borrador un pedido con facturas activas. Cancele las facturas primero.');
      }
      order.state = 'draft';
      order.invoice_status = 'no';
      order.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Orden restablecida a Cotización Borrador.'
      });
    } else {
      throw new Error(`Acción de ventas no soportada: ${action}`);
    }

    this.save();
    if (this.supabase) {
      try {
        await this.supabase.saveSaleOrder(order);
        if (invoice) {
          await this.supabase.saveAccountMove(invoice);
        }
      } catch (err) {
        Object.assign(order, oldOrderSnapshot);
        if (this.data.accounting) {
          this.data.accounting.moves = oldMovesSnapshot;
        }
        this.save();
        throw err;
      }
    }
    return { order, ...(invoice ? { invoice } : {}) };
  }

  // ==================== CONTABILIDAD (account.move & account.payment) ====================
  async saveAccountMove(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Datos de documento contable inválidos.');
    const existingIdx = payload.id ? this.data.accounting.moves.findIndex((m) => Number(m.id) === Number(payload.id)) : -1;
    const existing = existingIdx !== -1 ? this.data.accounting.moves[existingIdx] : null;
    if (payload.id && !existing) {
      throw new Error('Documento contable no encontrado.');
    }
    if (existing && existing.state !== 'draft') {
      throw new Error('Solo se pueden editar documentos contables en estado Borrador.');
    }

    const moveType = payload.move_type || (existing ? existing.move_type : 'out_invoice');
    const partnerId = payload.partner_id !== undefined ? payload.partner_id : existing ? existing.partner_id : null;
    const partner = this.data.contacts.find((c) => Number(c.id) === Number(partnerId));
    const partnerName = partner
      ? partner.name
      : String(payload.partner_name || (existing && existing.partner_name) || 'Tercero General').trim();

    if (!Array.isArray(payload.lines) || payload.lines.length === 0) {
      throw new Error('El documento contable debe incluir al menos una línea.');
    }

    const defaultAccountCode = moveType === 'out_invoice' ? '413501' : '519530';
    const defaultAccountName =
      moveType === 'out_invoice'
        ? 'Ingresos por Servicios de Software y Consultoría'
        : 'Gastos de Tecnología, Licencias y Suministros';

    const lines = payload.lines.map((l, idx) => {
      const qty = Number(l.quantity ?? 1);
      const price = Number(l.price_unit ?? 0);
      const taxRate = Number(l.tax_rate ?? 0);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(`Cantidad inválida en línea ${idx + 1}.`);
      if (!Number.isFinite(price) || price < 0) throw new Error(`Precio inválido en línea ${idx + 1}.`);
      const hasLiteral = l.literal_subtotal !== undefined && l.literal_subtotal !== null;
      const subtotal = hasLiteral ? round2(Number(l.literal_subtotal)) : round2(qty * price);
      const taxAmount = hasLiteral && l.literal_tax !== undefined && l.literal_tax !== null
        ? round2(Number(l.literal_tax))
        : round2(subtotal * (taxRate / 100));
      const total = round2(subtotal + taxAmount);
      return {
        id: idx + 1,
        product_id: l.product_id ? Number(l.product_id) : null,
        name: String(l.name || 'Concepto contable').trim(),
        account_code: String(l.account_code || defaultAccountCode),
        account_name: String(l.account_name || defaultAccountName),
        quantity: qty,
        price_unit: price,
        tax_rate: taxRate,
        subtotal,
        tax_amount: taxAmount,
        total
      };
    });

    const amountUntaxed = round2(lines.reduce((s, l) => s + l.subtotal, 0));
    const amountTax = round2(lines.reduce((s, l) => s + l.tax_amount, 0));

    const paymentTerm = String(
      payload.payment_term !== undefined
        ? payload.payment_term
        : (existing && existing.payment_term) || (partner && partner.payment_term) || 'Contado'
    ).trim();
    const isCreditMove = moveType === 'out_invoice' && isInstallmentPaymentTerm(paymentTerm);
    const defaultFinRate = Math.max(0, Number((this.data.settings && this.data.settings.default_financing_rate) || 0));
    let financingRate = 0;
    if (isCreditMove) {
      if (payload.financing_rate !== undefined && payload.financing_rate !== '' && payload.financing_rate !== null) {
        financingRate = Math.max(0, Number(payload.financing_rate) || 0);
      } else if (existing && existing.financing_rate !== undefined && isInstallmentPaymentTerm(existing.payment_term)) {
        financingRate = Math.max(0, Number(existing.financing_rate) || 0);
      } else {
        financingRate = defaultFinRate;
      }
    }
    const amountFinancing = isCreditMove && financingRate > 0 ? round2((amountUntaxed + amountTax) * (financingRate / 100)) : 0;
    const amountTotal = round2(amountUntaxed + amountTax + amountFinancing);
    const installmentsCount = moveType === 'out_invoice'
      ? Math.max(1, Number(payload.installments_count || getInstallmentsCountFromTerm(paymentTerm) || 1))
      : 1;
    const installmentAmount = installmentsCount > 0 ? Math.round(amountTotal / installmentsCount) : amountTotal;

    const retSourceRate = Number(payload.retention_source_rate !== undefined ? payload.retention_source_rate : (existing ? existing.retention_source_rate : 0) || 0);
    const retIcaRate = Number(payload.retention_ica_rate !== undefined ? payload.retention_ica_rate : (existing ? existing.retention_ica_rate : 0) || 0);
    const retSourceAmount = round2(amountUntaxed * (retSourceRate / 100));
    const retIcaAmount = round2(amountUntaxed * (retIcaRate / 100));
    const totalRetentions = round2(retSourceAmount + retIcaAmount);
    const amountNet = Math.max(0, round2(amountTotal - totalRetentions));

    const journal =
      moveType === 'out_invoice'
        ? { id: 1, code: 'INV', name: 'Facturas de Clientes' }
        : moveType === 'in_invoice'
        ? { id: 2, code: 'BILL', name: 'Facturas de Proveedores' }
        : { id: 5, code: 'EXJ', name: 'Operaciones Varias / Gastos' };

    const journalItems =
      moveType === 'out_invoice'
        ? [
            { account_code: '130505', account_name: 'Clientes Nacionales (Cuentas por Cobrar)', label: partnerName, debit: totalRetentions > 0 ? amountNet : amountTotal, credit: 0 },
            ...(retSourceAmount > 0 ? [{ account_code: '135515', account_name: 'Anticipo Impuestos - Retención en la Fuente', label: `Retefuente ${retSourceRate}%`, debit: retSourceAmount, credit: 0 }] : []),
            ...(retIcaAmount > 0 ? [{ account_code: '135518', account_name: 'Anticipo Impuestos - ReteICA', label: `ReteICA ${retIcaRate}%`, debit: retIcaAmount, credit: 0 }] : []),
            { account_code: '413501', account_name: 'Ingresos por Servicios de Software y Consultoría', label: 'Ingresos por facturación', debit: 0, credit: amountUntaxed },
            ...(amountFinancing > 0 ? [{ account_code: '421005', account_name: `Ingresos Financieros / Financiación Crédito (${financingRate}%)`, label: `Financiación Crédito ${financingRate}%`, debit: 0, credit: amountFinancing }] : []),
            ...(amountTax > 0 ? [{ account_code: '240801', account_name: 'IVA Generado en Ventas (19%)', label: 'IVA Generado', debit: 0, credit: amountTax }] : [])
          ]
        : [
            { account_code: '519530', account_name: 'Gastos de Tecnología, Licencias y Suministros', label: 'Compras / Gastos', debit: amountUntaxed, credit: 0 },
            ...(amountTax > 0 ? [{ account_code: '240802', account_name: 'IVA Descontable en Compras y Gastos (19%)', label: 'IVA Descontable', debit: amountTax, credit: 0 }] : []),
            ...(retSourceAmount > 0 ? [{ account_code: '236540', account_name: 'Retención en la Fuente por Pagar', label: `Retefuente ${retSourceRate}%`, debit: 0, credit: retSourceAmount }] : []),
            ...(retIcaAmount > 0 ? [{ account_code: '236801', account_name: 'ReteICA por Pagar', label: `ReteICA ${retIcaRate}%`, debit: 0, credit: retIcaAmount }] : []),
            { account_code: '220505', account_name: 'Proveedores Nacionales (Cuentas por Pagar)', label: partnerName, debit: 0, credit: totalRetentions > 0 ? amountNet : amountTotal }
          ];

    const invDate = payload.invoice_date || (existing && existing.invoice_date) || todayStr();
    const dueDate = payload.invoice_date_due || (existing && existing.invoice_date_due) || addDays(invDate, 30);

    if (existing) {
      const updatedMove = {
        ...existing,
        move_type: moveType,
        journal_id: journal.id,
        journal_code: journal.code,
        journal_name: journal.name,
        partner_id: partner ? partner.id : existing.partner_id,
        partner_name: partnerName,
        payment_term: paymentTerm,
        financing_rate: financingRate,
        amount_financing: amountFinancing,
        installments_count: installmentsCount,
        installment_amount: installmentAmount,
        invoice_date: invDate,
        invoice_date_due: dueDate,
        ref: payload.ref !== undefined ? String(payload.ref).trim() : existing.ref,
        lines,
        journal_items: journalItems,
        amount_untaxed: amountUntaxed,
        amount_tax: amountTax,
        amount_total: amountTotal,
        retention_source_rate: retSourceRate,
        retention_source_amount: retSourceAmount,
        retention_ica_rate: retIcaRate,
        retention_ica_amount: retIcaAmount,
        amount_net: amountNet,
        amount_residual: totalRetentions > 0 ? amountNet : amountTotal,
        chatter: [...(existing.chatter || [])]
      };
      const isMoveLinesChanged = !areMoveLinesSemanticEqual(lines, existing.lines);
      const isMoveChanged =
        (partner && Number(partner.id) !== Number(existing.partner_id)) ||
        (invDate && invDate !== existing.invoice_date) ||
        (dueDate && dueDate !== existing.invoice_date_due) ||
        (payload.ref !== undefined && String(payload.ref).trim() !== String(existing.ref || '').trim()) ||
        paymentTerm !== String(existing.payment_term || '') ||
        Number(financingRate) !== Number(existing.financing_rate || 0) ||
        Math.abs(amountTotal - Number(existing.amount_total || 0)) > 0.01;

      if (!isMoveLinesChanged && !isMoveChanged && !payload.auto_post) {
        return existing;
      }

      if (isMoveLinesChanged || isMoveChanged) {
        updatedMove.chatter.push({
          id: this.nextChatterId(),
          author: this.getActiveAuthor(),
          date: this.formatNowShort(),
          text: `Borrador actualizado ($ ${amountTotal.toLocaleString('es-CO')}).`
        });
      }
      const oldMove = { ...existing };
      this.data.accounting.moves[existingIdx] = updatedMove;
      if (payload.auto_post) {
        return this.transitionAccountMove(updatedMove.id, 'post');
      }
      this.save();
      if (this.supabase) {
        try {
          await this.supabase.saveAccountMove(updatedMove);
        } catch (err) {
          this.data.accounting.moves[existingIdx] = oldMove;
          this.save();
          throw err;
        }
      }
      return updatedMove;
    }

    const moveId = this.data.accounting.moves.reduce((m, x) => Math.max(m, Number(x.id)), 0) + 1;

    const newMove = {
      id: moveId,
      name: 'Borrador',
      move_type: moveType,
      journal_id: journal.id,
      journal_code: journal.code,
      journal_name: journal.name,
      partner_id: partner ? partner.id : null,
      partner_name: partnerName,
      payment_term: paymentTerm,
      financing_rate: financingRate,
      amount_financing: amountFinancing,
      installments_count: installmentsCount,
      installment_amount: installmentAmount,
      invoice_date: invDate,
      invoice_date_due: dueDate,
      ref: String(payload.ref || '').trim(),
      origin: String(payload.origin || 'Manual').trim(),
      state: 'draft',
      payment_state: 'not_paid',
      lines,
      journal_items: journalItems,
      amount_untaxed: amountUntaxed,
      amount_tax: amountTax,
      amount_total: amountTotal,
      retention_source_rate: retSourceRate,
      retention_source_amount: retSourceAmount,
      retention_ica_rate: retIcaRate,
      retention_ica_amount: retIcaAmount,
      amount_net: amountNet,
      amount_residual: totalRetentions > 0 ? amountNet : amountTotal,
      chatter: [
        { id: this.nextChatterId(), author: this.getActiveAuthor(), date: this.formatNowShort(), text: 'Documento contable creado en estado Borrador.' }
      ]
    };

    this.data.accounting.moves.unshift(newMove);
    if (payload.auto_post) {
      return this.transitionAccountMove(newMove.id, 'post');
    }
    this.save();
    if (this.supabase) {
      try {
        await this.supabase.saveAccountMove(newMove);
      } catch (err) {
        this.data.accounting.moves.shift();
        this.save();
        throw err;
      }
    }
    return newMove;
  }

  createResidualInstallmentInvoice(move, priorPaymentAmount, paymentDate) {
    const residualAmount = round2(move.amount_residual);
    if (residualAmount <= 0) return null;

    const nextSeq = this.nextSeq('move_inv');
    const nextId = this.data.accounting.moves.reduce((m, x) => Math.max(m, Number(x.id)), 0) + 1;
    const nextInvName = `INV/${yearOf(paymentDate || todayStr())}/${this.padSeq(nextSeq, 4)}`;
    const nextDate = paymentDate || todayStr();
    const nextDueDate = addDays(nextDate, 30);

    const taxRatio = (move.amount_total > 0 && move.amount_tax > 0) ? (move.amount_tax / move.amount_total) : (0.19 / 1.19);
    const nextTax = round2(residualAmount * taxRatio);
    const nextUntaxed = round2(residualAmount - nextTax);

    const nextInstallmentNum = (move.installment_number || 1) + 1;

    const nextInvoice = {
      id: nextId,
      name: nextInvName,
      move_type: move.move_type || 'out_invoice',
      journal_id: move.journal_id || 1,
      journal_code: move.journal_code || 'INV',
      journal_name: move.journal_name || 'Facturas de Clientes',
      partner_id: move.partner_id,
      partner_name: move.partner_name,
      invoice_date: nextDate,
      invoice_date_due: nextDueDate,
      ref: move.name,
      origin: move.origin || move.ref || move.name,
      state: 'posted',
      payment_state: 'not_paid',
      lines: [
        {
          id: 1,
          product_id: (move.lines && move.lines[0] && move.lines[0].product_id) || 1,
          name: `Saldo Restante Cuota #${nextInstallmentNum} (tras Abono de $ ${Number(priorPaymentAmount || 0).toLocaleString('es-CO')} el ${nextDate} a ${move.name})`,
          account_code: '413501',
          account_name: 'Ingresos por Servicios de Software y Consultoría',
          quantity: 1,
          price_unit: nextUntaxed,
          tax_rate: nextUntaxed > 0 ? round2((nextTax / nextUntaxed) * 100) : 0,
          subtotal: nextUntaxed,
          tax_amount: nextTax,
          total: residualAmount
        }
      ],
      journal_items: [
        {
          account_code: '130505',
          account_name: 'Clientes Nacionales (Cuentas por Cobrar)',
          label: `${nextInvName} - ${move.partner_name} (Saldo Cuota #${nextInstallmentNum})`,
          debit: residualAmount,
          credit: 0
        },
        {
          account_code: '413501',
          account_name: 'Ingresos por Servicios de Software y Consultoría',
          label: `Saldo Restante tras Abono ${move.name}`,
          debit: 0,
          credit: nextUntaxed
        }
      ],
      amount_untaxed: nextUntaxed,
      amount_tax: nextTax,
      amount_total: residualAmount,
      amount_residual: residualAmount,
      order_total: move.order_total || move.amount_total,
      order_residual: residualAmount,
      installment_number: nextInstallmentNum,
      is_installment: true,
      prior_invoice_id: move.id,
      prior_invoice_name: move.name,
      prior_payment_amount: priorPaymentAmount,
      prior_payment_date: nextDate,
      payments_history: [],
      chatter: [
        {
          id: this.nextChatterId(),
          author: this.getActiveAuthor(),
          date: this.formatNowShort(),
          text: `Factura ${nextInvName} generada automáticamente por saldo restante de $ ${residualAmount.toLocaleString('es-CO')} tras abono de $ ${Number(priorPaymentAmount || 0).toLocaleString('es-CO')} el ${nextDate} a la factura ${move.name}.`
        }
      ]
    };

    if (nextTax > 0) {
      nextInvoice.journal_items.push({
        account_code: '240801',
        account_name: 'IVA Generado en Ventas (19%)',
        label: `IVA Generado ${nextInvName}`,
        debit: 0,
        credit: nextTax
      });
    }

    this.data.accounting.moves.unshift(nextInvoice);

    const linkedSale = this.data.sales.find((s) => (s.invoice_ids || []).includes(move.id) || s.name === move.origin || s.name === move.ref);
    if (linkedSale) {
      if (!(linkedSale.invoice_ids || []).includes(nextInvoice.id)) {
        linkedSale.invoice_ids = [...(linkedSale.invoice_ids || []), nextInvoice.id];
      }
      this.recomputeSaleOrderInvoiceStatus(linkedSale);
    }

    move.chatter.push({
      id: this.nextChatterId(),
      author: this.getActiveAuthor(),
      date: this.formatNowShort(),
      text: `Siguiente factura por saldo restante emitida: ${nextInvName} ($ ${residualAmount.toLocaleString('es-CO')}).`
    });

    return nextInvoice;
  }

  async transitionAccountMove(id, action, extra = {}) {
    const move = this.data.accounting.moves.find((m) => Number(m.id) === Number(id));
    if (!move) throw new Error('Documento contable no encontrado.');

    let payment = null;
    let nextInvoice = null;

    const reverseLinkedPayments = () => {
      const linked = this.data.accounting.payments.filter((p) => Number(p.move_id) === Number(move.id));
      linked.forEach((p) => {
        const reversalDelta = p.payment_type === 'inbound' ? -p.amount : p.amount;
        this.adjustJournalBalance(p.journal_code, reversalDelta);
      });
      this.data.accounting.payments = this.data.accounting.payments.filter((p) => Number(p.move_id) !== Number(move.id));
      move.payments_history = [];
      move.last_payment_date = null;
      move.last_payment_amount = 0;
    };

    if (action === 'post') {
      if (move.state === 'posted') return move;
      if (move.name === 'Borrador' || !move.name) {
        const moveYear = yearOf(move.invoice_date || todayStr());
        if (move.move_type === 'out_invoice') {
          move.name = `INV/${moveYear}/${this.padSeq(this.nextSeq('move_inv'), 4)}`;
        } else if (move.move_type === 'in_invoice') {
          move.name = `BILL/${moveYear}/${this.padSeq(this.nextSeq('move_bill'), 4)}`;
        } else {
          move.name = `MISC/${moveYear}/${this.padSeq(this.nextSeq('move_misc'), 4)}`;
        }
      }
      move.state = 'posted';
      move.amount_residual = move.amount_total;
      move.payment_state = 'not_paid';
      move.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: `Asiento confirmado y publicado con consecutivo ${move.name}.`
      });
    } else if (action === 'register_payment') {
      if (move.state !== 'posted') {
        throw new Error('El documento debe estar Publicado antes de registrar un pago.');
      }
      const payAmount = round2(extra.amount ?? move.amount_residual);
      if (payAmount <= 0) throw new Error('El monto del pago debe ser mayor a 0.');
      if (round2(payAmount - move.amount_residual) > 0.001) {
        throw new Error('El monto del pago no puede superar el saldo pendiente.');
      }

      const paySeq = this.nextSeq('payment');
      const payId = this.data.accounting.payments.reduce((m, p) => Math.max(m, Number(p.id)), 0) + 1;
      const payName = `PAY/${yearOf(extra.date || todayStr())}/${this.padSeq(paySeq, 4)}`;
      const journalCode = extra.journal_code || 'BNK1';
      const jObj = (this.data.accounting.journals || []).find((j) => j.code === journalCode);
      const journalName = jObj ? jObj.name : (journalCode === 'CSH1' ? 'Caja General Efectivo' : (journalCode === 'NEQ' ? 'Nequi' : (journalCode === 'DVP' ? 'Daviplata' : 'Banco Bancolombia Cta Cte')));
      const paymentType = move.move_type === 'out_invoice' ? 'inbound' : 'outbound';

      payment = {
        id: payId,
        name: payName,
        payment_type: paymentType,
        partner_id: move.partner_id,
        partner_name: move.partner_name,
        amount: payAmount,
        date: extra.date || todayStr(),
        journal_code: journalCode,
        journal_name: journalName,
        ref: extra.ref || move.name,
        move_id: move.id,
        state: 'posted'
      };
      this.data.accounting.payments.unshift(payment);
      this.adjustJournalBalance(journalCode, paymentType === 'inbound' ? payAmount : -payAmount);

      move.payments_history = move.payments_history || [];
      const paymentItem = {
        id: payId,
        payment_id: payId,
        name: payName,
        amount: payAmount,
        date: extra.date || todayStr(),
        journal_code: journalCode,
        journal_name: journalName,
        residual_after: Math.max(0, round2(move.amount_residual - payAmount))
      };
      move.payments_history.push(paymentItem);
      move.last_payment_date = extra.date || todayStr();
      move.last_payment_amount = payAmount;

      move.amount_residual = Math.max(0, round2(move.amount_residual - payAmount));
      move.payment_state = move.amount_residual <= 0.001 ? 'paid' : 'partial';
      if (move.payment_state === 'paid') move.amount_residual = 0;
      move.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: `Pago ${payName} registrado por $ ${payAmount.toLocaleString('es-CO')} en ${journalName}. Saldo pendiente: $ ${move.amount_residual.toLocaleString('es-CO')}.`
      });

      if (extra.generate_residual_invoice && move.amount_residual > 0 && move.move_type === 'out_invoice') {
        nextInvoice = this.createResidualInstallmentInvoice(move, payAmount, extra.date || todayStr());
      }
    } else if (action === 'generate_residual_invoice') {
      if (move.amount_residual <= 0) {
        throw new Error('Esta factura no tiene saldo pendiente por facturar en una nueva cuota.');
      }
      nextInvoice = this.createResidualInstallmentInvoice(move, move.last_payment_amount || 0, todayStr());
    } else if (action === 'cancel') {
      reverseLinkedPayments();
      move.state = 'cancel';
      move.payment_state = 'not_paid';
      move.amount_residual = 0;
      move.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Documento contable cancelado.'
      });
    } else if (action === 'draft') {
      reverseLinkedPayments();
      move.state = 'draft';
      move.payment_state = 'not_paid';
      move.amount_residual = move.amount_total;
      move.chatter.push({
        id: this.nextChatterId(),
        author: this.getActiveAuthor(),
        date: this.formatNowShort(),
        text: 'Restablecido a Borrador.'
      });
    } else {
      throw new Error(`Acción contable no soportada: ${action}`);
    }

    // Recompute linked sale order invoice status if applicable
    const linkedSale = this.data.sales.find((s) => (s.invoice_ids || []).includes(move.id) || s.name === move.origin || s.name === move.ref);
    if (linkedSale) {
      if (!(linkedSale.invoice_ids || []).includes(move.id)) {
        linkedSale.invoice_ids = [...(linkedSale.invoice_ids || []), move.id];
      }
      this.recomputeSaleOrderInvoiceStatus(linkedSale);
    }

    let touchedBillProducts = [];
    if (move.move_type === 'in_invoice' && (action === 'post' || action === 'cancel' || action === 'draft')) {
      touchedBillProducts = this.syncBillToInventory(move) || [];
    }

    this.save();
    if (this.supabase) {
      for (const prod of touchedBillProducts) {
        try {
          await this.supabase.saveProduct(prod);
        } catch (_) {}
      }
      await this.supabase.saveAccountMove(move);
      if (nextInvoice) {
        await this.supabase.saveAccountMove(nextInvoice);
      }
      if (action === 'register_payment' && payment) {
        await this.supabase.savePayment(payment);
      } else if (action === 'cancel' || action === 'draft') {
        await this.supabase.deletePaymentsByMoveId(move.id);
      }
      if (linkedSale) {
        await this.supabase.saveSaleOrder(linkedSale);
      }
    }
    if (nextInvoice) {
      move.next_invoice = nextInvoice;
    }
    return move;
  }

  saveAccount(payload) {
    const code = String(payload.code || '').trim();
    const name = String(payload.name || '').trim();
    if (!code || !name) throw new Error('Código y nombre de la cuenta contable son obligatorios.');
    if (this.data.accounting.accounts.some((a) => a.code === code && Number(a.id) !== Number(payload.id))) {
      throw new Error(`Ya existe una cuenta con el código ${code}.`);
    }
    const id = this.nextSeq('account');
    const acc = {
      id,
      code,
      name,
      type: String(payload.type || 'Activo Corriente').trim(),
      reconcile: Boolean(payload.reconcile)
    };
    this.data.accounting.accounts.push(acc);
    this.data.accounting.accounts.sort((a, b) => a.code.localeCompare(b.code));
    this.save();
    return acc;
  }

  deleteAccount(code) {
    const idx = this.data.accounting.accounts.findIndex((a) => String(a.code) === String(code));
    if (idx === -1) throw new Error('Cuenta contable no encontrada.');
    const removed = this.data.accounting.accounts.splice(idx, 1)[0];
    this.save();
    return removed;
  }

  async deleteAccountMove(id) {
    const idx = this.data.accounting.moves.findIndex((m) => Number(m.id) === Number(id));
    if (idx === -1) throw new Error('Documento contable no encontrado.');
    const move = this.data.accounting.moves[idx];

    const oldMoves = [...this.data.accounting.moves];
    const oldPayments = [...this.data.accounting.payments];
    const linkedPayments = this.data.accounting.payments.filter((p) => Number(p.move_id) === Number(id));
    linkedPayments.forEach((p) => {
      const reversalDelta = p.payment_type === 'inbound' ? -Number(p.amount || 0) : Number(p.amount || 0);
      this.adjustJournalBalance(p.journal_code, reversalDelta);
    });
    this.data.accounting.payments = this.data.accounting.payments.filter((p) => Number(p.move_id) !== Number(id));

    const removed = this.data.accounting.moves.splice(idx, 1)[0];
    const linkedSale = this.data.sales.find(
      (s) => (s.invoice_ids || []).includes(Number(move.id)) || s.name === move.origin || s.name === move.ref
    );
    const oldSaleSnapshot = linkedSale ? JSON.parse(JSON.stringify(linkedSale)) : null;
    if (linkedSale) {
      linkedSale.invoice_ids = (linkedSale.invoice_ids || []).filter((mid) => Number(mid) !== Number(move.id));
      this.recomputeSaleOrderInvoiceStatus(linkedSale);
    }

    if (move.move_type === 'in_invoice' && Array.isArray(this.data.inventory_moves)) {
      this.data.inventory_moves = this.data.inventory_moves.filter(
        (m) => !(m.origin_type === 'bill' && Number(m.origin_id) === Number(id))
      );
      this.recomputeInventoryStock();
    }

    this.save();
    if (this.supabase) {
      try {
        await this.supabase.deleteAccountMove(id);
        if (linkedSale) {
          await this.supabase.saveSaleOrder(linkedSale);
        }
      } catch (err) {
        linkedPayments.forEach((p) => {
          const restoreDelta = p.payment_type === 'inbound' ? Number(p.amount || 0) : -Number(p.amount || 0);
          this.adjustJournalBalance(p.journal_code, restoreDelta);
        });
        this.data.accounting.moves = oldMoves;
        this.data.accounting.payments = oldPayments;
        if (linkedSale && oldSaleSnapshot) Object.assign(linkedSale, oldSaleSnapshot);
        this.save();
        throw err;
      }
    }
    return removed;
  }

  async deletePayment(id) {
    const idx = this.data.accounting.payments.findIndex((p) => Number(p.id) === Number(id));
    if (idx === -1) throw new Error('Pago no encontrado.');
    const payment = this.data.accounting.payments[idx];
    const reversalDelta = payment.payment_type === 'inbound' ? -Number(payment.amount || 0) : Number(payment.amount || 0);
    this.adjustJournalBalance(payment.journal_code, reversalDelta);

    const removed = this.data.accounting.payments.splice(idx, 1)[0];
    const move = payment.move_id
      ? this.data.accounting.moves.find((m) => Number(m.id) === Number(payment.move_id))
      : null;
    const oldMoveSnapshot = move ? JSON.parse(JSON.stringify(move)) : null;
    let linkedSale = null;
    let oldSaleSnapshot = null;

    if (move) {
      const remainingPayments = this.data.accounting.payments.filter((p) => Number(p.move_id) === Number(move.id));
      const paidTotal = round2(remainingPayments.reduce((s, p) => s + Number(p.amount || 0), 0));
      move.payments_history = Array.isArray(move.payments_history)
        ? move.payments_history.filter((ph) => ph.payment_name !== payment.name)
        : [];
      move.amount_residual = Math.max(0, round2(Number(move.amount_total || 0) - paidTotal));
      move.payment_state = move.amount_residual <= 0.001
        ? 'paid'
        : (paidTotal > 0 ? 'partial' : 'not_paid');
      if (move.payment_state === 'paid') move.amount_residual = 0;

      linkedSale = this.data.sales.find(
        (s) => (s.invoice_ids || []).includes(Number(move.id)) || s.name === move.origin || s.name === move.ref
      );
      if (linkedSale) {
        oldSaleSnapshot = JSON.parse(JSON.stringify(linkedSale));
        this.recomputeSaleOrderInvoiceStatus(linkedSale);
      }
    }

    this.save();
    if (this.supabase) {
      try {
        await this.supabase.deletePayment(id);
        if (move) await this.supabase.saveAccountMove(move);
        if (linkedSale) await this.supabase.saveSaleOrder(linkedSale);
      } catch (err) {
        const restoreDelta = payment.payment_type === 'inbound' ? Number(payment.amount || 0) : -Number(payment.amount || 0);
        this.adjustJournalBalance(payment.journal_code, restoreDelta);
        this.data.accounting.payments.splice(idx, 0, removed);
        if (move && oldMoveSnapshot) Object.assign(move, oldMoveSnapshot);
        if (linkedSale && oldSaleSnapshot) Object.assign(linkedSale, oldSaleSnapshot);
        this.save();
        throw err;
      }
    }
    return removed;
  }

  // ==================== AJUSTES (res.config.settings) ====================
  async saveSettings(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Parámetros de configuración inválidos.');
    const currencySymbols = { COP: '$', USD: 'US$', EUR: '€' };
    const nextCurrency = payload.currency || this.data.settings.currency;
    let activeUser = this.data.settings.active_user;
    if (payload.active_user_id) {
      const foundUser = (this.data.settings.users || []).find((u) => Number(u.id) === Number(payload.active_user_id));
      if (foundUser) {
        activeUser = { id: foundUser.id, name: foundUser.name, email: foundUser.email, role: foundUser.role };
      }
    }
    const oldSettings = { ...this.data.settings };
    const nextFinancingRate = payload.default_financing_rate !== undefined
      ? Math.max(0, Number(payload.default_financing_rate) || 0)
      : Math.max(0, Number(this.data.settings.default_financing_rate) || 0);
    this.data.settings = {
      ...this.data.settings,
      ...payload,
      default_financing_rate: nextFinancingRate,
      active_user: activeUser,
      currency: nextCurrency,
      currency_symbol: currencySymbols[nextCurrency] || '$'
    };
    this.save();
    if (this.supabase) {
      try {
        await this.supabase.saveSettings(this.data.settings);
      } catch (err) {
        this.data.settings = oldSettings;
        this.save();
        throw err;
      }
    }
    return this.data.settings;
  }

  saveJournal(payload) {
    if (!payload || typeof payload !== 'object') throw new Error('Datos de cuenta inválidos.');
    const name = String(payload.name || '').trim();
    if (!name) throw new Error('El nombre de la cuenta o diario es obligatorio.');
    const code = String(payload.code || '').trim().toUpperCase();
    if (!code) throw new Error('El código de la cuenta es obligatorio.');
    const type = payload.type || 'bank';
    const balance = round2(payload.balance ?? 0);
    const default_account = String(payload.default_account || (type === 'cash' ? '110505' : '111005')).trim();

    this.data.accounting = this.data.accounting || {};
    this.data.accounting.journals = this.data.accounting.journals || [];

    const existingIdx = this.data.accounting.journals.findIndex((j) => (payload.id && Number(j.id) === Number(payload.id)) || j.code === code);
    if (existingIdx !== -1) {
      this.data.accounting.journals[existingIdx] = {
        ...this.data.accounting.journals[existingIdx],
        name,
        code,
        type,
        default_account,
        balance: payload.balance !== undefined ? balance : this.data.accounting.journals[existingIdx].balance,
        active: payload.active !== false
      };
      this.save();
      return this.data.accounting.journals[existingIdx];
    }

    const nextId = this.data.accounting.journals.reduce((max, j) => Math.max(max, Number(j.id) || 0), 0) + 1;
    const newJournal = {
      id: nextId,
      code,
      name,
      type,
      default_account,
      balance,
      active: true
    };
    this.data.accounting.journals.push(newJournal);
    this.save();
    return newJournal;
  }

  addChatterNote(model, id, text) {
    const clean = String(text || '').trim();
    if (!clean) throw new Error('El comentario no puede estar vacío.');
    let collection = null;
    if (model === 'contacts') collection = this.data.contacts;
    else if (model === 'expenses') collection = this.data.expenses;
    else if (model === 'sales') collection = this.data.sales;
    else if (model === 'moves' || model === 'account_move') collection = this.data.accounting ? this.data.accounting.moves : null;
    else if (model === 'products') collection = this.data.products;
    if (!collection) throw new Error('Modelo no válido para notas.');

    const record = collection.find((r) => Number(r.id) === Number(id));
    if (!record) throw new Error('Registro no encontrado.');
    record.chatter = Array.isArray(record.chatter) ? record.chatter : [];
    const lastNote = record.chatter[record.chatter.length - 1];
    if (lastNote && lastNote.text === clean && lastNote.author === this.getActiveAuthor()) {
      return record; // Ignore rapid duplicate consecutive note
    }

    const note = {
      id: this.nextChatterId(),
      author: this.getActiveAuthor(),
      date: this.formatNowShort(),
      text: clean
    };
    record.chatter.push(note);
    this.save();
    return record;
  }
}

module.exports = { ERPStore, createInitialData, splitInstallmentAmounts };
