/* Teste do Excel sempre atualizado. A janela de escolher ficheiro é substituída por ficheiros privados do browser (OPFS). */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const read = require('../xlsx.js');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-'));
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

(async () => {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, path.normalize(req.url === '/' ? 'index.html' : req.url.split('?')[0]));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/plain' }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      if (!window.FileSystemHandle) return;
      window.showSaveFilePicker = async (o) =>
        (await navigator.storage.getDirectory()).getFileHandle(o.suggestedName, { create: true });
      const P = FileSystemHandle.prototype;
      P.queryPermission = async () => (sessionStorage.getItem('sem-autorizacao') ? 'prompt' : 'granted');
      P.requestPermission = async () => (sessionStorage.removeItem('sem-autorizacao'), 'granted');
      const create = FileSystemFileHandle.prototype.createWritable;
      window.writes = 0;
      FileSystemFileHandle.prototype.createWritable = function (...a) {
        if (sessionStorage.getItem('aberto-no-excel')) throw new DOMException('x', 'NoModificationAllowedError');
        window.writes++;
        return create.apply(this, a);
      };
    });
    const act = (a, arg) =>
      page
        .locator(`[data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
        .first()
        .click();
    const sees = (t) => page.waitForSelector('text=' + t);
    const rows = async () => {
      const bytes = await page.evaluate(async () => {
        const h = await (await navigator.storage.getDirectory()).getFileHandle('custos-powerbi.xlsx');
        return Array.from(new Uint8Array(await (await h.getFile()).arrayBuffer()));
      });
      return read(new Uint8Array(bytes).buffer);
    };
    const settle = () => page.evaluate(() => new Promise((r) => setTimeout(r, 200)).then(() => ExcelFile.sync()));
    const costs = async () => {
      if (!(await page.locator('#side [data-arg="costs:summary"].plain:not(.red)').count())) await act('toggle', 'costs');
      await page.locator('#side .sub [data-arg="costs:summary"]').click();
    };

    await page.goto(`http://localhost:${server.address().port}/`);
    await act('example-data');
    await costs();
    await act('excel-create');
    await sees('está atualizado');
    assert.strictEqual((await rows()).length, 10);
    await page.screenshot({ path: E + '/1-excel.png', fullPage: true });

    /* cada alteração chega lá; recarregar sem mudar nada não regrava */
    await act('go', 'check:table');
    await act('ok-clean');
    await settle();
    assert((await rows()).some((r) => r[6] === 'Pronta a pagar'));
    await page.reload();
    await settle();
    assert.strictEqual(await page.evaluate(() => window.writes), 0);

    /* aberto no Excel: diz, e recupera */
    await page.evaluate(() => sessionStorage.setItem('aberto-no-excel', '1'));
    await act('go', 'check:table');
    await act('hold');
    await sees('Excel por atualizar');
    await costs();
    await sees('fecha-o e tenta outra vez');
    await page.evaluate(() => sessionStorage.removeItem('aberto-no-excel'));
    await act('excel-retry');
    await sees('está atualizado');
    assert((await rows()).some((r) => r[6] === 'Retida'));

    /* autorização perdida ao reabrir o browser */
    await page.evaluate(() => sessionStorage.setItem('sem-autorizacao', '1'));
    await page.reload();
    await costs();
    await sees('falta autorizares');
    await act('excel-authorize');
    await sees('está atualizado');

    /* com palavra-passe: avisa, e bloquear não esvazia o Excel */
    await act('toggle', 'data');
    await act('go', 'data:backup');
    await page.fill('#pw-new', 'frase inventada 1');
    await page.fill('#pw-again', 'frase inventada 1');
    await act('protect');
    await sees('Power BI continua sem cifra');
    await page.locator('#side [data-act="lock"]').click();
    await sees('Faturas protegidas');
    await settle();
    await page.reload();
    await sees('Faturas protegidas');
    await settle();
    assert.strictEqual((await rows()).length, 10);

    /* apagar tudo (sem saber a palavra-passe) não toca no Excel e desliga-o */
    await act('wipe');
    await act('wipe-yes');
    await sees('Importar ficheiro');
    await act('example-data');
    await settle();
    await page.reload();
    await costs();
    await sees('Criar o Excel');
    assert(
      (await rows()).some((r) => r[6] === 'Retida'),
      'o ficheiro ficou como estava'
    );
    assert.deepStrictEqual(errors, []);
    console.log('PASSOU (excel)');
  } finally {
    if (process.env.VER) console.log(E);
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
