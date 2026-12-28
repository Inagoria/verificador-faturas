/* Teste da conciliação com o banco no browser. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const write = require('../xlsxwrite.js');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'banco-'));

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(8000);
    await page.clock.setFixedTime(new Date('2026-12-28T12:00:00'));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const act = (a, arg) =>
      page
        .locator(`[data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
        .first()
        .click();
    const has = async (...all) => {
      const t = await page.locator('#main').innerText();
      for (const x of all) assert(t.includes(x), 'falta «' + x + '» em:\n' + t);
    };
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('verificador.v1')).items);
    await page.goto(require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href);
    await act('example-data');
    await act('toggle', 'bank');
    await act('go', 'bank:bank');
    await act('bank-example');

    /* por validar: mostra o problema e não deixa marcar como paga */
    await has(
      'Pagamentos sem fatura',
      'COMISSAO',
      'ainda não foi validada: Fatura repetida',
      'não estão no extrato',
      'Gráfica Ensaio'
    );
    await page.screenshot({ path: E + '/1-conciliar.png', fullPage: true });
    await act('see', '8');
    await act('ok', '8');
    await act('go', 'bank:bank');
    await has('Papelaria Exemplo · FT 2026/0049', 'Valor e descrição coincidem', 'Corrige a data, que era 02/12/2026');

    /* desmarcar uma, acertar o resto */
    const tick = page.getByLabel('Acertar Papelaria Exemplo · FT 2026/0045');
    await tick.uncheck();
    await has('Acertar 1 fatura com o banco');
    await tick.check();
    await act('bank-apply');
    await has('2 faturas acertadas');
    let items = await saved();
    assert.deepStrictEqual(
      [2, 8, 5].map((id) => items.find((x) => x.id === id)).map((x) => [x.status, x.paidOn]),
      [
        ['paid', '2026-12-03'],
        ['paid', '2026-12-14'],
        ['new', '']
      ]
    );
    assert(!JSON.stringify(await page.evaluate(() => ({ ...localStorage }))).includes('COMISSAO'), 'o extrato não fica guardado');
    await act('undo');
    items = await saved();
    assert.strictEqual(items.find((x) => x.id === 8).status, 'ready');

    /* o mesmo em Excel, com um só valor com sinal; escolher à mão */
    const cols = [
      ['Data', 'date', 12],
      ['Descrição', 'text', 30],
      ['Montante', 'money', 12]
    ];
    fs.writeFileSync(
      E + '/extrato.xlsx',
      write('Movimentos', cols, [
        ['2026-12-14', '<img src=x onerror=alert(1)>', -74.3],
        ['2026-12-15', 'Entrada', 500]
      ])
    );
    await act('bank-close');
    await page.setInputFiles('#bankfile', E + '/extrato.xlsx');
    await has('Só o valor coincide', '<img src=x', 'Marca as que confirmas');
    await page.locator('#main input[type="checkbox"]').check();
    await has('Acertar 1 fatura');
    await page.locator('[data-pick]').selectOption('0');
    await has('Pagamentos sem fatura');
    await page.locator('[data-pick]').selectOption('8');
    await has('Escolhida por ti');
    await act('bank-apply');
    await has('Já batem certo');

    /* ficheiro que não é um extrato */
    await act('bank-close');
    fs.writeFileSync(E + '/mau.csv', 'a;b;c\n1;2;3\n');
    await page.setInputFiles('#bankfile', E + '/mau.csv');
    await has('Não encontrei pagamentos');
    await act('bank-close');
    await act('bank-example');
    await page.setViewportSize({ width: 390, height: 800 });
    assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    assert.deepStrictEqual(errors, []);
    console.log('PASSOU (banco)');
    if (process.env.VER) console.log(E);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
