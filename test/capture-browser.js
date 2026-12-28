/* Teste da leitura de PDF sem código QR, a abrir a aplicação do disco. Todas as faturas são inventadas. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-'));
const ROOT = path.join(__dirname, '..');
const FIX = path.join(__dirname, 'fixtures') + '/';

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(15000);
    const errors = [],
      net = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => /^https?:/.test(r.url()) && net.push(r.url()));
    const act = (a) => page.locator(`#main [data-act="${a}"]`).first().click();
    const field = (k) => page.locator('#doc-' + k);
    const values = async (ks) => Promise.all([...ks].map((k) => field(k).inputValue()));
    const has = async (...all) => {
      const t = await page.locator('#main').innerText();
      for (const x of all) assert(t.includes(x), 'falta «' + x + '» em:\n' + t);
    };
    const load = async (...files) => {
      await page.setInputFiles('#qrfile', files);
      await page.waitForSelector('#main .note:text-matches("^A ler [0-9]")', { state: 'detached' });
    };
    const items = () => page.evaluate(() => JSON.parse(localStorage.getItem('verificador.v1')).items);
    await page.goto(require('url').pathToFileURL(path.join(ROOT, 'index.html')).href);
    await page.locator('#side [data-arg="add:qr"]').click();

    /* tudo encontrado sozinho */
    await load(ROOT + '/exemplo-sem-qr.pdf');
    await page.waitForSelector('[data-act="doc-add"]');
    assert.deepStrictEqual(await values('fntdvci'), [
      'Nuvem Fictícia Ltd',
      'IE1234567FA',
      'NF-2026-0418',
      '14/12/2026',
      '13/01/2027',
      '69,50',
      'IE29 AIBK 9311 5212 3456 78'
    ]);
    await field('c').focus();
    await page.waitForSelector('.spot[aria-pressed="true"]');
    /* a marca está mesmo por cima do «69.50» de Amount due */
    const place = await page.evaluate(() => {
      const a = document.querySelector('.spot[aria-pressed="true"]').getBoundingClientRect(),
        b = document.querySelector('.shot').getBoundingClientRect();
      return { x: (a.right - b.left) / b.width, w: a.width / b.width };
    });
    assert(place.x > 0.88 && place.x < 0.94 && place.w < 0.1, JSON.stringify(place));
    await page.screenshot({ path: E + '/1-pdf.png', fullPage: true });
    await act('doc-add');
    await has('1 fatura adicionada');
    assert.strictEqual(await page.locator('.doc').count(), 0);

    /* dólares não entram como euros; uma digitalização diz porquê; repetir não duplica */
    await load(FIX + 'texto-dolares.pdf', FIX + 'texto-dolares.pdf', FIX + 'digitalizada.pdf');
    await has('Está em $', 'É uma digitalização', 'já está aqui');
    assert.strictEqual(await field('c').inputValue(), '');
    await act('doc-add');
    await has('Não adicionei: não tem valor');
    await act('doc-remove');

    /* ensinar: escolher na fatura o número e o valor que não tinham etiqueta conhecida */
    await load(FIX + 'texto-ensina-1.pdf');
    assert.deepStrictEqual(await values('fntdc'), ['Rede Inventada', '509999999', '', '05/12/2026', '']);
    await field('t').focus();
    await page.locator('.spot[title="RI-1001"]').click();
    assert.strictEqual(await field('t').inputValue(), 'RI-1001');
    await has('escolhido por ti');
    /* salta para o que falta; escrever à mão também ensina */
    assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'doc-c');
    await page.keyboard.type('45,1');
    await has('escrito por ti');
    /* o IBAN está na segunda página */
    await field('i').focus();
    await has('Página 2 de 2');
    await act('doc-add');
    let last = (await items()).pop();
    assert.deepStrictEqual([last.t, last.c, last.i], ['RI-1001', 4510, 'PT50003300000000000000105']);
    assert.deepStrictEqual(Object.keys(last.l).sort(), ['c', 'd', 'i', 'n', 't']);
    await page.reload();
    await page.locator('#side [data-arg="add:qr"]').click();
    await load(FIX + 'texto-ensina-2.pdf');
    assert.deepStrictEqual(await values('fntdc'), ['Rede Inventada', '509999999', 'RI-1077', '05/01/2027', '61,75']);
    await has('como da última vez');

    /* telemóvel */
    await page.setViewportSize({ width: 390, height: 800 });
    assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    /* com QR continua pelo caminho do QR */
    await act('doc-remove');
    await load(ROOT + '/exemplo-fatura.pdf');
    assert.strictEqual(await page.locator('.doc').count(), 0);
    await has('FT 2026/2310');
    assert.deepStrictEqual(net, []);
    assert.deepStrictEqual(errors, []);
    console.log('PASSOU (pdf sem qr)');
  } finally {
    if (process.env.VER) console.log(E);
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
