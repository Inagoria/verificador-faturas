/* Teste do ficheiro de dados. A janela de escolher ficheiro não se pode automatizar,
   por isso é substituída por um ficheiro privado do browser (OPFS), que se comporta como os outros. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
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
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      const get = async () => (await navigator.storage.getDirectory()).getFileHandle('faturas.json', { create: true });
      window.showSaveFilePicker = get;
      window.showOpenFilePicker = async () => [await get()];
      const P = FileSystemHandle.prototype;
      P.queryPermission = async () => (sessionStorage.getItem('sem-autorizacao') ? 'prompt' : 'granted');
      P.requestPermission = async () => (sessionStorage.removeItem('sem-autorizacao'), 'granted');
    });
    const act = (a, arg) =>
      page
        .locator(`[data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
        .first()
        .click();
    const read = () =>
      page.evaluate(async () => {
        const h = await (await navigator.storage.getDirectory()).getFileHandle('faturas.json');
        return JSON.parse(await (await h.getFile()).text()).items;
      });
    const write = (text) =>
      page.evaluate(async (t) => {
        const h = await (await navigator.storage.getDirectory()).getFileHandle('faturas.json');
        const w = await h.createWritable();
        await w.write(t);
        await w.close();
      }, text);
    const sees = (t) => page.waitForSelector('text=' + t);
    const data = async () => {
      if (!(await page.locator('[data-arg="data:backup"]').count())) await act('toggle', 'data');
      await act('go', 'data:backup');
    };

    await page.goto(`http://localhost:${server.address().port}/`);
    await act('example-data');
    await data();
    await act('file-create');
    await sees('A gravar em');
    assert.strictEqual((await read()).length, 9);

    /* o ficheiro conta como cópia de segurança: sem lembrete */
    const meta = await page.evaluate(() => JSON.parse(localStorage.getItem('verificador.v1.copia')));
    assert(meta.at && !meta.since);

    /* cada alteração chega ao ficheiro */
    await act('go', 'check:table');
    await act('ok-clean');
    await page.waitForTimeout(300);
    assert((await read()).some((x) => x.status === 'ready'));

    /* a ligação sobrevive a recarregar */
    await page.reload();
    await sees('Gravado em faturas.json');

    /* alterado noutro sítio: a aplicação atualiza-se */
    const items = await read();
    await write(JSON.stringify({ v: 1, items: items.slice(0, 5) }));
    await page.reload();
    await sees('Atualizei a partir do ficheiro');

    /* mudado nos dois lados: pergunta, não escreve por cima */
    await page.evaluate(() => sessionStorage.setItem('sem-autorizacao', '1'));
    await page.reload();
    await sees('falta autorizares');
    await act('go', 'check:table');
    await act('hold');
    await write(JSON.stringify({ v: 1, items: items.slice(0, 3) }));
    await act('file-authorize');
    await sees('têm faturas diferentes');
    assert.strictEqual((await read()).length, 3);
    await act('file-use-browser');
    await sees('Gravado em');
    assert.strictEqual((await read()).length, 5);

    /* um ficheiro que deixou de ser nosso não é tocado */
    await write('outra coisa');
    await page.reload();
    await sees('não é um ficheiro desta aplicação');

    /* apagar tudo não apaga o ficheiro */
    await write(JSON.stringify({ v: 1, items }));
    await data();
    await act('wipe');
    await act('wipe-yes');
    await sees('0 faturas guardadas');
    assert.strictEqual((await read()).length, 9);

    /* browser vazio a abrir o ficheiro: recupera tudo */
    await act('file-open');
    await sees('9 faturas guardadas');

    assert.deepStrictEqual(errors, []);
    console.log('PASSOU (ficheiro)');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
