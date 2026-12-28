/* Teste do separador Custos no browser. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const read = require('../xlsx.js');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'custos-'));

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, acceptDownloads: true });
    await page.clock.setFixedTime(new Date('2026-12-27T12:00:00'));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const act = (a, arg) =>
      page
        .locator(
          `#side [data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}, #main [data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`
        )
        .first()
        .click();
    const main = () => page.locator('#main').innerText();
    const has = async (...all) => {
      const t = (await main()).replace(/\u00a0/g, ' ');
      for (const x of all) assert(t.includes(x), 'falta «' + x + '» em:\n' + t);
    };
    await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await act('example-data');
    await act('toggle', 'costs');

    /* resumo do mês */
    await act('go', 'costs:summary');
    await has('Dezembro de 2026', '2 859,28 €', '3 029,78 €', '5 por verificar', '1 879,28 € a mais', 'ainda a decorrer');
    await page.screenshot({ path: E + '/1-resumo.png', fullPage: true });
    await act('drill', 'es:paid');
    await has('Pago: 3 faturas');
    await page.locator('.chart .col').nth(4).click();
    await has('Novembro de 2026', '980,00 €', 'Sem pagamentos no período anterior');

    /* do mês para a semana que tem faturas */
    await act('unit', 'week');
    await has('Semana de 02/11/2026 a 08/11/2026', '980,00 €');
    await act('unit', 'month');
    await has('Novembro de 2026');
    await page.locator('#main').getByRole('button', { name: 'Seguinte' }).click();

    /* categoria: vale para o fornecedor todo e para as faturas seguintes */
    await act('go', 'costs:bysup');
    await has('Dezembro de 2026');
    const cafe = page.getByLabel('Categoria de Café Inventado');
    await cafe.fill('servicos');
    await cafe.press('Enter');
    assert.strictEqual(await cafe.inputValue(), 'Serviços', 'usa a que já existe');
    const graf = page.getByLabel('Categoria de Gráfica Ensaio');
    await graf.fill('Impressão');
    await page.locator('tr', { hasText: 'Gráfica Ensaio' }).getByRole('button').click();
    await has('Gráfica Ensaio: 2 faturas');
    await page.screenshot({ path: E + '/2-fornecedor.png', fullPage: true });
    await act('go', 'costs:bycat');
    await has('Impressão', 'Serviços', '51%');
    await page.screenshot({ path: E + '/3-categoria.png', fullPage: true });
    await act('go', 'add:single');
    for (const [k, v] of Object.entries({ f: 'Café Inventado', n: '502222220', t: 'C-77', d: '20/12/2026', c: '10,00' }))
      await page.fill('#one-' + k, v);
    await act('add-one');

    /* pagar com outra data; recusar datas futuras */
    await act('go', 'check:one');
    await page.fill('#q', 'C-77');
    await act('ok');
    await act('toggle', 'pay');
    await act('go', 'pay:ready');
    await page.fill('#paydate', '2027-01-05');
    await act('pay');
    await has('é futura');
    await page.fill('#paydate', '2026-11-30');
    await page.screenshot({ path: E + '/4-pagar.png', fullPage: true });
    await act('pay');
    await has('paga em 30/11/2026');
    await act('go', 'pay:paid');
    const date = page.getByLabel('Data de pagamento de Café Inventado C-77');
    assert.strictEqual(await date.inputValue(), '2026-11-30');
    await date.fill('2026-10-15');
    await date.press('Enter');
    await page.reload();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('verificador.v1')).items);
    const x = saved.find((o) => o.t === 'C-77');
    assert.deepStrictEqual([x.paidOn, x.g], ['2026-10-15', 'Serviços']);

    /* exportar */
    await act('toggle', 'costs');
    await act('go', 'costs:summary');
    const [download] = await Promise.all([page.waitForEvent('download'), act('export-xlsx')]);
    await download.saveAs(E + '/custos.xlsx');
    const bytes = fs.readFileSync(E + '/custos.xlsx');
    const rows = await read(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    assert.strictEqual(rows.length, 11);
    assert(!rows.flat().join(' ').includes('PT50'), 'sem IBAN');

    await page.setViewportSize({ width: 390, height: 800 });
    for (const sub of ['summary', 'bysup', 'bycat']) {
      await page.locator('.menu-btn').click();
      if (!(await page.locator(`[data-arg="costs:${sub}"]`).count())) await act('toggle', 'costs');
      await act('go', 'costs:' + sub);
      assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth), 390, sub);
      if (sub === 'summary') await page.locator('#main').screenshot({ path: E + '/5-telemovel.png' });
    }
    assert.deepStrictEqual(errors, []);
    console.log('PASSOU (custos)');
    if (process.env.VER) console.log(E);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
