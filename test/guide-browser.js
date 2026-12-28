/* O caminho de uma pessoa nova: antigas já pagas, faturas do mês, passo seguinte, e no telemóvel. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'guia-'));
const ROOT = path.join(__dirname, '..');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(10000);
    await page.clock.setSystemTime(new Date('2026-12-28T12:00:00'));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const act = (a, arg) =>
      page
        .locator(`#main [data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
        .first()
        .click();
    const has = async (...all) => {
      const t = await page.locator('#main').innerText();
      for (const x of all) assert(t.includes(x), 'falta «' + x + '» em:\n' + t);
    };
    const items = () => page.evaluate(() => JSON.parse(localStorage.getItem('verificador.v1')).items);
    await page.goto(require('url').pathToFileURL(path.join(ROOT, 'index.html')).href);
    /* começa nos PDF, com a explicação */
    await has('PDF ou fotografia', 'Primeira vez?');
    await page.screenshot({ path: E + '/1-inicio.png', fullPage: true });

    /* um Excel largado aqui vai para o sítio certo */
    const row = (t, d, c, f = 'Água Exemplo', n = '502222220', i = 'PT50003500000000000000126') => [f, n, t, d, c, i].join(';');
    const head = 'Fornecedor;NIF;Fatura;Data;Total;IBAN\n';
    fs.writeFileSync(E + '/antigas.csv', head + [row('A1', '01/09/2026', '50,00'), row('A2', '01/10/2026', '52,00')].join('\n'));
    await page.setInputFiles('#qrfile', E + '/antigas.csv');
    await page.waitForSelector('text=Confirma as colunas');
    await act('add-history');

    /* o mês: a normal e a do zero a mais; a grave aparece primeiro */
    fs.writeFileSync(
      E + '/mes.csv',
      head +
        [
          row('A3', '01/12/2026', '51,00'),
          row('A4', '02/12/2026', '510,00'),
          row('A5', '03/12/2026', '49,00', undefined, undefined, 'PT50003300000000000000105')
        ].join('\n')
    );
    await page.setInputFiles('#file', E + '/mes.csv');
    await act('add-rows');
    await act('go', 'check:one');
    await has('Fatura 1 de 3', 'A5', 'mudou de IBAN');
    await act('hold');
    await has('A4', 'Costuma andar pelos 50,00 €');
    await page.screenshot({ path: E + '/2-valor.png', fullPage: true });
    /* corrigir muda a ordem, mas não a fatura que se está a ver */
    await act('edit');
    await page.fill('#edit-c', '51,50');
    await act('save-edit');
    await has('A4', '51,50', 'Sem alertas');
    await act('ok');
    await act('ok');
    await has('Não há faturas por verificar');
    await act('go', 'pay:ready');
    await act('pay-all');
    await has('Está tudo pago');

    /* código QR: guarda o NIF do cliente; antigas entram já pagas */
    await page.locator('#side [data-arg="add:qr"]').click();
    await page.setInputFiles('#qrfile', ROOT + '/exemplo-fatura.pdf');
    await page.waitForSelector('[data-act="qr-paid"]');
    await page.locator('[data-qr$=":f"]').fill('Café Inventado');
    await act('qr-paid');
    const paid = (await items()).pop();
    assert.strictEqual(paid.status, 'paid');
    assert(/^\d{9}$/.test(paid.b), 'NIF do cliente guardado');

    /* telemóvel: menu fechado, IBAN inteiro */
    await page.setViewportSize({ width: 390, height: 800 });
    await page.reload();
    assert.strictEqual(await page.locator('#menu').isVisible(), false);
    await page.locator('.menu-btn').click();
    await page.locator('#menu [data-act="toggle"][data-arg="add"]').click();
    if (!(await page.locator('#menu [data-arg="add:single"]').count()))
      await page.locator('#menu [data-act="toggle"][data-arg="add"]').click();
    await page.locator('#menu [data-arg="add:single"]').click();
    assert.strictEqual(await page.locator('#menu').isVisible(), false, 'fecha-se depois de escolher');
    for (const [k, v] of Object.entries({
      f: 'Água Exemplo',
      n: '502222220',
      t: 'A9',
      d: '20/12/2026',
      c: '50,00',
      i: 'PT50003300000000000000105'
    }))
      await page.fill('#one-' + k, v);
    await act('add-one');
    await act('go', 'check:one');
    await has('mudou de IBAN');
    const wide = () =>
      page.evaluate(() => {
        const box = document.querySelector('.tablebox');
        return [document.documentElement.scrollWidth, box.scrollWidth - box.clientWidth];
      });
    assert.deepStrictEqual(await wide(), [390, 0]);
    await page.screenshot({ path: E + '/3-telemovel.png', fullPage: true });
    await act('ok');
    await act('go', 'pay:ready');
    assert.deepStrictEqual(await wide(), [390, 0]);
    await page.screenshot({ path: E + '/4-pagar-telemovel.png', fullPage: true });
    assert.deepStrictEqual(errors, []);
    console.log('PASSOU (guia)');
  } finally {
    if (process.env.VER) console.log(E);
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
