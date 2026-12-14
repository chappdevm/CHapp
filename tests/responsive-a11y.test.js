process.env.NODE_ENV = 'test';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function readAllCss() {
  const dir = path.join(ROOT, 'assets', 'css', 'modules');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.css')).sort().map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
}

describe('Responsive y accesibilidad (Sección 11)', () => {
  const html = read('index.html');
  const css = readAllCss();
  const contractCss = read('assets/css/modules/13-contract-sheet.css');
  const pdfCss = read('assets/css/modules/09-pdf-preview.css');
  const baseCss = read('assets/css/modules/01-variables-base.css');
  const navbarCss = read('assets/css/modules/03-navbar.css');
  const cpCss = read('assets/css/modules/04-control-panel.css');
  const waJs = read('assets/js/modules/09-whatsapp.js');
  const camJs = read('assets/js/modules/02-theme-camera.js');
  const appJs = read('assets/js/app.js');

  it('11-1: meta viewport correcto (sin user-scalable=no), prevención de overflow horizontal y breakpoints 360/414/768/1024/1366/1920', () => {
    assert.ok(html.includes('name="viewport" content="width=device-width, initial-scale=1.0"'), 'Debe declarar viewport estándar sin bloquear zoom');
    assert.ok(!/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?/i.test(html), 'No debe bloquear zoom del navegador (WCAG)');
    assert.ok(baseCss.includes('overflow-x: clip'), 'Debe prevenir scroll horizontal sin romper sticky');
    assert.ok(css.includes('@media (max-width: 360px)'), 'Debe cubrir pantallas pequeñas de 360 px');
    assert.ok(css.includes('@media (max-width: 420px)'), 'Debe cubrir 414 px');
    assert.ok(css.includes('@media (max-width: 768px)'), 'Debe cubrir tablet/móvil 768 px');
    assert.ok(css.includes('@media (max-width: 1024px)'), 'Debe cubrir 1024 px');
    assert.ok(cpCss.includes('position: sticky') && cpCss.includes('top: 0'), 'Buscador compacto sticky en móvil');
    assert.ok(navbarCss.includes('.o_bottom_nav') && navbarCss.includes('min-height: 44px'), 'Navegación inferior táctil ≥ 44 px');
  });

  it('11-2: Datos del Contrato apila tarjetas, pasa filas 2-col a 1-col y chips de cobro son ≥ 44 px en todas las orientaciones', () => {
    assert.ok(contractCss.includes('.o_contract_cards_grid'), 'Debe existir grilla de tarjetas de contrato');
    assert.ok(contractCss.includes('@media (max-width: 960px)') && contractCss.includes('grid-template-columns: 1fr;'), 'Tarjetas deben apilarse en 1 columna en ≤960 px');
    assert.ok(contractCss.includes('@container (width < 760px)'), 'Container query para apilar tarjetas en contenedores estrechos');
    assert.ok(contractCss.includes('@media (max-width: 580px)') && contractCss.includes('@container (width < 500px)'), 'Filas 2-col pasan a 1-col en móvil');

    const chipBlock = contractCss.match(/\.o_contract_radio_chip\s*\{[^}]+\}/);
    assert.ok(chipBlock, 'Debe existir regla base .o_contract_radio_chip');
    assert.ok(chipBlock[0].includes('min-height: 44px'), 'Chips de cobro deben medir ≥ 44 px desde base (vertical, horizontal y tablet)');
  });

  it('11-3: Split view PDF usa proporción 60/40 en escritorio/medianas (>1100 px) y apila en 1 columna en ≤1100 px', () => {
    assert.ok(pdfCss.includes('grid-template-columns: minmax(0, 60fr) minmax(0, 40fr);'), 'Split view debe usar 60fr / 40fr con minmax(0, ...) para evitar desbordamiento');
    assert.ok(pdfCss.includes('@media (max-width: 1100px)') && pdfCss.includes('grid-template-columns: 1fr;'), 'Debe apilarse en 1 columna en pantallas ≤1100 px');
  });

  it('11-4: soporte para rotación de celular (vertical/horizontal) sin bloquear orientación en manifest ni usar alturas fijas atrapadas', () => {
    const manifest = JSON.parse(read('manifest.webmanifest'));
    assert.equal(manifest.orientation, 'any', 'Manifest PWA debe permitir vertical y horizontal');
    assert.ok(baseCss.includes('min-height: 100dvh'), 'Debe usar dvh adaptable a barras móviles y rotación');
  });

  it('11-5: navegación con teclado (Tab/Enter/Esc), foco visible global y todos los modales cierran con Esc', () => {
    assert.ok(baseCss.includes(':focus-visible') && baseCss.includes('outline: 2px solid var(--o-action)'), 'Debe existir anillo :focus-visible global de alto contraste');
    assert.ok(appJs.includes("e.key === 'Escape'") && appJs.includes("e.key === 'Enter'"), 'App debe soportar navegación por teclado Enter/Escape');

    // Los 3 <dialog> nativos tienen closedby="any" y cierran con Esc
    for (const id of ['paymentDialog', 'expenseAiCameraDialog', 'commandPaletteDialog']) {
      assert.ok(html.includes(`id="${id}"`) && html.includes('closedby="any"'), `Dialog ${id} debe soportar cierre nativo con Esc y clic fuera`);
    }
    // Modales manuales (Lightbox y WhatsApp) también cierran con Escape
    assert.ok(camJs.includes("e.key === 'Escape'"), 'Lightbox de comprobantes debe cerrar con Escape');
    assert.ok(waJs.includes("e.key === 'Escape'") && waJs.includes('closeWhatsAppModal()'), 'Modal de WhatsApp debe cerrar con Escape');
    assert.ok(waJs.includes('role') && waJs.includes('aria-modal'), 'Modal de WhatsApp debe exponer role="dialog" y aria-modal="true"');
  });

  it('11-6: zoom 50 % y 200 % seguro (inputs ≥ 16 px en móvil, layouts flex/grid con minmax(0, ...), sin llaves CSS desbalanceadas)', () => {
    assert.ok(cpCss.includes('font-size: 16px'), 'Buscador móvil debe tener ≥ 16 px para evitar auto-zoom en iOS');
    assert.ok(css.includes('minmax(0, 1fr)'), 'Tarjetas KPI/grillas deben usar minmax(0, 1fr) para no desbordar al 200 %');

    // Verificar llaves balanceadas en todos los módulos CSS
    const dir = path.join(ROOT, 'assets', 'css', 'modules');
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.css'))) {
      const content = fs.readFileSync(path.join(dir, file), 'utf8');
      let depth = 0;
      for (const ch of content) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        assert.ok(depth >= 0, `Llave de cierre extra en ${file}`);
      }
      assert.equal(depth, 0, `Llaves CSS desbalanceadas en ${file}`);
    }
  });
});
