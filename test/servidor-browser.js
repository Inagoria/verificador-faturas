/* A aplicação aberta pelo programa no computador, com o Claude a acrescentar faturas ao mesmo tempo. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer, ask } = require('../servidor/servidor.js');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'servidor-'));
const folder = E + '/dados';

(async () => {
  let server = await startServer({ port: 0, folder });
  const port = Number(new URL(server.url).port);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    const outside = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on(
      'console',
      (m) => m.type() === 'error' && !/ERR_CONNECTION_REFUSED|403|409|423/.test(m.text()) && errors.push(m.text())
    );
    page.on('request', (r) => /^http/.test(r.url()) && !r.url().startsWith(server.url) && outside.push(r.url()));
    const act = (a, arg) =>
      page
        .locator(`[data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
        .first()
        .click();
    const go = async (arg) => {
      if (!(await page.locator(`#side [data-arg="${arg}"]`).count())) await act('toggle', arg.split(':')[0]);
      await page.locator(`#side [data-arg="${arg}"]`).click();
    };
    const sees = (t) => page.waitForSelector('text=' + t);
    const disk = () => JSON.parse(fs.readFileSync(folder + '/faturas.json', 'utf8'));
    const until = async (ok, what) => {
      for (let k = 0; k < 100; k++) {
        if (ok()) return;
        await page.waitForTimeout(50);
      }
      assert.fail(what);
    };
    const claude = (...faturas) => ask(port, 'POST', '/api/ia', { name: 'adicionar_faturas', args: { faturas } });
    const water = (numero, more) =>
      Object.assign(
        {
          fornecedor: 'Água Exemplo',
          nif: '502222220',
          numero,
          data: '2026-12-10',
          valor: '50,00',
          iban: 'PT50003500000000000000126'
        },
        more
      );
    const one = async (f, t, c) => {
      await go('add:single');
      await page.fill('#one-f', f);
      await page.fill('#one-t', t);
      await page.fill('#one-c', c);
      await act('add-one');
    };

    await page.goto(server.url);
    await sees('Os dados ficam neste computador');
    /* um PDF continua a ser lido com as restrições da página */
    await page.setInputFiles('#qrfile', path.join(__dirname, '..', 'exemplo-fatura.pdf'));
    await page.waitForSelector('[data-act="qr-add"]');
    await page.setInputFiles('#qrfile', path.join(__dirname, '..', 'exemplo-sem-qr.pdf'));
    await page.waitForSelector('[data-act="doc-add"]');
    await page.waitForFunction(() => document.querySelector('#shot img').naturalWidth > 0);

    await one('Papelaria Inventada', 'P1', '12,30');
    await until(() => fs.existsSync(folder + '/faturas.json') && disk().items.length === 1, 'gravou no disco');
    assert.strictEqual(await page.evaluate(() => localStorage.getItem('verificador.v1')), null, 'nada no browser');

    /* o Claude acrescenta: aparece sozinho e não pode ser validada em conjunto */
    await claude(water('A1'));
    await sees('1 fatura nova lida pela IA');
    await page.locator('#main [data-act="go"][data-arg="check:one"]').click();
    await sees('Lida por IA');
    await page.screenshot({ path: E + '/1-lida-por-ia.png', fullPage: true });
    await go('check:table');
    const all = page.locator('[data-act="ok-clean"]');
    if (await all.count()) await all.click();
    assert.strictEqual(disk().items.find((x) => x.t === 'A1').status, 'new');

    /* os dois ao mesmo tempo: a página ainda não sabe da A2 quando grava a P2 */
    await page.route('**/api/estado*', (r) => r.abort());
    await claude(water('A2', { data: '2026-12-11' }));
    await one('Papelaria Inventada', 'P2', '15,00');
    await until(() => disk().items.length === 4, 'ficaram as quatro');
    assert.strictEqual(new Set(disk().items.map((x) => x.id)).size, 4);
    await page.unroute('**/api/estado*');

    /* o programa fecha a meio e volta */
    await server.close();
    await sees('O programa fechou');
    await one('Papelaria Inventada', 'P3', '16,00');
    assert.strictEqual(disk().items.length, 4);
    server = await startServer({ port, folder });
    await until(() => disk().items.length === 5, 'gravou quando o programa voltou');
    await page.waitForSelector('text=O programa fechou', { state: 'detached' });

    /* palavra-passe: tranca a página e a IA */
    await go('data:backup');
    await sees('Onde estão os dados');
    await page.screenshot({ path: E + '/2-dados.png', fullPage: true });
    await page.fill('#pw-new', 'uma frase comprida');
    await page.fill('#pw-again', 'uma frase comprida');
    await act('protect');
    await sees('Os dados estão cifrados');
    assert.strictEqual(disk().cifrado, 1);
    await one('Papelaria Inventada', 'P4', '17,00');
    await page.waitForFunction(() => !window.Remote.unsaved());
    assert.strictEqual(disk().cifrado, 1);
    const [download] = await Promise.all([page.waitForEvent('download'), go('data:backup').then(() => act('download'))]);
    await download.saveAs(E + '/copia.json');
    assert.strictEqual(JSON.parse(fs.readFileSync(E + '/copia.json', 'utf8')).cifrado, 1);
    await page.locator('#side [data-act="lock"]').click();
    await sees('Faturas protegidas');
    assert.strictEqual((await claude(water('A3'))).status, 423);
    await page.fill('#pw-unlock', 'não é esta');
    await act('unlock');
    await sees('Palavra-passe errada');
    await page.fill('#pw-unlock', 'uma frase comprida');
    await act('unlock');
    await sees('6 faturas guardadas');

    /* trancado noutro lado: a página também se fecha */
    await ask(port, 'POST', '/api/trancar', {});
    await sees('Faturas protegidas');
    await page.fill('#pw-unlock', 'uma frase comprida');
    await act('unlock');
    await sees('6 faturas guardadas');
    await page.fill('#pw-off', 'uma frase comprida');
    await act('unprotect');
    await sees('Palavra-passe retirada');
    assert.strictEqual(disk().items.length, 6);

    /* repor uma cópia cifrada não a deixa legível */
    await page.setInputFiles('#restore', E + '/copia.json');
    await page.fill('#pw-restore', 'uma frase comprida');
    await act('restore-unlock');
    await sees('Cópia reposta');
    await page.waitForFunction(() => !window.Remote.unsaved());
    assert.strictEqual(disk().cifrado, 1);

    await go('data:claude');
    await sees('Ainda sem pedidos do Claude');
    assert.strictEqual((await ask(port, 'POST', '/api/ia', { name: 'ver_alertas' })).status, 200);
    await sees('✓ Ligado');
    const config = JSON.parse(await page.locator('.config').innerText());
    assert(config.mcpServers['verificador-faturas'].args[0].endsWith('mcp.js'));
    await page.screenshot({ path: E + '/3-claude.png', fullPage: true });

    await go('data:backup');
    await act('wipe');
    await act('wipe-yes');
    await sees('Apagado.');
    await sees('Primeira vez?');
    assert.deepStrictEqual(disk(), { v: 1, items: [] });
    assert(fs.readdirSync(folder + '/copias').length === 1, 'as cópias diárias ficam');

    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(outside, []);
    console.log('PASSOU (servidor)');
    if (process.env.VER) console.log(E);
  } finally {
    await browser.close();
    await server.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
