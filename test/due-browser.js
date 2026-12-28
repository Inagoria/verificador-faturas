/* Teste dos vencimentos no browser. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'venc-'));

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(8000);
    await page.clock.setSystemTime(new Date('2026-12-28T12:00:00'));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const act = (a, arg) =>
      page
        .locator(`[data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
        .first()
        .click();
    const main = () => page.locator('#main').innerText();
    const has = async (...all) => {
      const t = await main();
      for (const x of all) assert(t.includes(x), 'falta «' + x + '» em:\n' + t);
    };
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('verificador.v1')).items);
    await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await act('example-data');
    assert((await page.locator('#side').innerText()).includes('Em atraso: 1 fatura'));
    await act('go', 'pay:due');
    await has('há 7 dias', 'daqui a 2 dias', 'sem vencimento');
    await page.screenshot({ path: E + '/1-venc.png', fullPage: true });
    await act('due', 'late');
    assert.strictEqual(await page.locator('#main tbody tr').count(), 1);
    await act('due', 'late');

    /* um prazo vale para o fornecedor todo; um disparate não entra */
    const term = page.getByLabel('Café Inventado');
    await term.fill('10');
    await term.press('Enter');
    await page.waitForSelector('text=19/12/2026');
    assert((await page.locator('#side').innerText()).includes('Em atraso: 2 faturas'));
    await term.fill('trinta');
    await term.press('Enter');
    await page.waitForSelector('text=de 0 a 365');
    assert.strictEqual(await term.inputValue(), '10');
    /* escrever dois seguidos não perde nada */
    await page.getByLabel('Gráfica Ensaio').fill('45');
    await page.getByLabel('Limpezas Modelo').pressSequentially('0', { delay: 400 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    let items = await saved();
    assert.deepStrictEqual([items.find((x) => x.id === 6).p, items.find((x) => x.id === 7).p], [45, 10]);

    /* fatura nova herda o prazo; a data própria manda; corrigir permite tirá-la */
    await act('go', 'add:single');
    for (const [k, v] of Object.entries({ f: 'Café Inventado', t: 'C-1', d: '20/12/2026', c: '10,00', v: '15/01/2027' }))
      await page.fill('#one-' + k, v);
    await act('add-one');
    items = await saved();
    const x = items[items.length - 1];
    assert.deepStrictEqual([x.p, x.v], [10, '2027-01-15']);
    await act('go', 'pay:due');
    await has('15/01/2027');
    await act('see', String(x.id));
    await act('edit');
    assert.strictEqual(await page.locator('#edit-v').inputValue(), '15/01/2027');
    await page.fill('#edit-v', '');
    await act('save-edit');
    assert(!('v' in (await saved()).pop()));

    /* a lista a pagar vem por vencimento */
    await act('go', 'check:table');
    await act('ok-clean');
    await act('go', 'pay:ready');
    assert.strictEqual(await page.locator('#sort').inputValue(), 'due');
    await has('Vence', '09/01/2027');
    /* importar com coluna de vencimento */
    fs.writeFileSync(E + '/f.csv', 'Fornecedor;Data;Fatura;Total;Vencimento\nNovo, Lda;01/12/2026;N 1;5,00;31/12/2026\n');
    await act('go', 'add:file');
    await page.setInputFiles('#file', E + '/f.csv');
    await page.waitForSelector('text=Confirma as colunas');
    await act('add-rows');
    assert.strictEqual((await saved()).pop().v, '2026-12-31');
    await act('go', 'pay:due');
    await page.setViewportSize({ width: 390, height: 800 });
    assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepStrictEqual(errors, []);
    console.log('PASSOU (vencimentos)');
  } finally {
    if (process.env.VER) console.log(E);
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
