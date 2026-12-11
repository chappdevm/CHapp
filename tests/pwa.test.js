process.env.NODE_ENV = 'test';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAppServer } = require('../index');

describe('PWA instalable (RNF-UX-10)', () => {
  let server;
  let baseUrl;
  let tempDbPath;

  before(async () => {
    tempDbPath = path.join(os.tmpdir(), `chapp_erp_test_pwa_${Date.now()}.json`);
    server = createAppServer(tempDbPath);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
  });

  it('sirve el manifest con tipo correcto, modo standalone e íconos 192/512 existentes', async () => {
    const res = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /application\/manifest\+json/);
    const manifest = await res.json();
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, '/');
    const sizes = manifest.icons.map((i) => i.sizes);
    assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
    for (const icon of manifest.icons) {
      const iconRes = await fetch(`${baseUrl}${icon.src}`);
      assert.equal(iconRes.status, 200, `Ícono ${icon.src} debe existir`);
      assert.equal(iconRes.headers.get('content-type'), 'image/png');
    }
  });

  it('index.html enlaza manifest, theme-color y registra el service worker', async () => {
    const html = await (await fetch(`${baseUrl}/`)).text();
    assert.ok(html.includes('rel="manifest"'));
    assert.ok(html.includes('name="theme-color"'));
    assert.ok(html.includes('/assets/js/pwa.js'));
    const pwa = await (await fetch(`${baseUrl}/assets/js/pwa.js`)).text();
    assert.ok(pwa.includes("serviceWorker.register('/sw.js')"));
  });

  it('el service worker se sirve en la raíz y nunca intercepta /api/', async () => {
    const res = await fetch(`${baseUrl}/sw.js`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /javascript/);
    const sw = await res.text();
    assert.ok(sw.includes("url.pathname.startsWith('/api/')"), 'Debe excluir /api/ del caché');
    assert.ok(sw.includes("req.method !== 'GET'"), 'Solo cachea GET');
  });
});
