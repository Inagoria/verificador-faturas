/* Teste da leitura de códigos QR, a abrir a aplicação do disco. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-'));
const ROOT = path.join(__dirname, '..'),
  FIX = path.join(__dirname, 'fixtures');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(20000);
    const errors = [],
      net = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => /^https?:/.test(r.url()) && net.push(r.url()));
    const act = (a, arg) =>
      page
        .locator(`[data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
        .first()
        .click();
    const has = async (...all) => {
      const t = await page.locator('#main').innerText();
      for (const x of all) assert(t.includes(x), 'falta «' + x + '» em:\n' + t);
    };
    const items = () => page.evaluate(() => JSON.parse(localStorage.getItem('verificador.v1')).items);
    await page.goto(require('url').pathToFileURL(path.join(ROOT, 'index.html')).href);
    await act('example-data');
    await act('go', 'add:qr');
    await page.setInputFiles('#qrfile', [
      ROOT + '/exemplo-fatura.pdf',
      FIX + '/qr-duas.pdf',
      FIX + '/qr-foto.jpg',
      FIX + '/qr-outro.png',
      ROOT + '/teste.csv'
    ]);
    await page.waitForSelector('[data-act="qr-add"]');
    await has('FT 2026/2310', '47,35', '22/12/2026', 'FT 2026/2311', 'FT B/7', 'FR 2026/9', '98,00', 'retenção de 25,00');
    await has('não é o de uma fatura portuguesa', 'Não consigo abrir esta imagem');
    /* o nome vem do NIF já conhecido, o IBAN só da fatura */
    assert.strictEqual(await page.getByLabel('Fornecedor de FT 2026/2310').inputValue(), 'Café Inventado');
    assert.strictEqual(await page.getByLabel('IBAN de FT 2026/2310').inputValue(), 'PT50 0035 0000 0000 0000 0012 6');
    assert.strictEqual(
      await page.getByLabel('IBAN de FT B/7').inputValue(),
      'PT50 0033 0000 0000 0000 0010 5',
      'cada página com o seu IBAN'
    );
    assert.strictEqual(await page.getByLabel('IBAN de FR 2026/9').inputValue(), '');
    await page.screenshot({ path: E + '/1-qr.png', fullPage: true });

    /* sem nome não entra; o nome de uma vale para a outra do mesmo NIF */
    await act('qr-add');
    await has('2 faturas adicionadas', 'Falta o nome do fornecedor em 2');
    await page.getByLabel('Fornecedor de FT B/7').fill('Oficina Imaginária');
    await act('qr-add');
    await has('2 faturas adicionadas');
    const all = await items();
    assert.deepStrictEqual(
      all.slice(-4).map((x) => [x.f, x.t, x.c, x.d, x.status]),
      [
        ['Café Inventado', 'FT 2026/2310', 4735, '2026-12-22', 'new'],
        ['Café Inventado', 'FT 2026/2311', 1200, '2026-12-23', 'new'],
        ['Oficina Imaginária', 'FT B/7', 25040, '2026-12-24', 'new'],
        ['Oficina Imaginária', 'FR 2026/9', 9800, '2026-12-20', 'new']
      ]
    );
    /* a mesma outra vez */
    await page.setInputFiles('#qrfile', ROOT + '/exemplo-fatura.pdf');
    await page.waitForSelector('[data-act="qr-add"]');
    await act('qr-add');
    await has('já estava registada');
    assert.strictEqual((await items()).length, all.length);
    await page.setViewportSize({ width: 390, height: 800 });
    assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(net, [], 'nada sai para a internet');
    console.log('PASSOU (qr)');
  } finally {
    if (process.env.VER) console.log(E);
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
