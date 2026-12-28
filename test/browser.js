/* Teste no browser: npm install && npm run test:browser */
const { chromium } = require('playwright');
const fs = require('fs');
const assert = require('assert');
const path = require('path'),
  os = require('os');
const E = fs.mkdtempSync(path.join(os.tmpdir(), 'faturas-')),
  FIXTURES = path.join(__dirname, 'fixtures');
const url = require('url').pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({
    viewport: { width: 1200, height: 760 },
    acceptDownloads: true,
    permissions: ['clipboard-read', 'clipboard-write']
  });
  const p = await ctx.newPage();
  const errors = [],
    net = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('dialog', (d) => {
    errors.push('dialog');
    d.dismiss();
  });
  p.on('request', (r) => /^https?:/.test(r.url()) && net.push(r.url()));
  const main = () => p.locator('#main').innerText();
  const act = (a, arg) =>
    p
      .locator(`[data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
      .first()
      .click();
  await p.goto(url);
  await p.locator('#side [data-arg="add:file"]').click();
  await p.setInputFiles('#file', FIXTURES + '/faturas.xlsx');
  await p.waitForSelector('text=Relatório da leitura');
  let t = await main();
  assert(t.includes('02/12/2026'), 'data do excel');
  assert(t.includes('184,50'), 'valor');
  assert(t.includes('<img src=x'), 'texto escapado');
  assert(t.includes('linha de total'));
  await p.screenshot({ path: E + '/1-import.png', fullPage: true });
  await act('add-rows');
  t = await main();
  assert(t.includes('Relatório da importação'));
  await p.reload();
  assert((await p.locator('#side').innerText()).includes('Verificar'));
  await act('go', 'check:table');
  t = await main();
  assert(t.includes('Limpezas Modelo') && t.includes('Papelaria & <Filhos>'), 'persistiu');
  /* mesmo ficheiro outra vez: nada de novo */
  await act('go', 'add:file');
  await p.setInputFiles('#file', FIXTURES + '/faturas.xlsx');
  await p.waitForSelector('text=Não há nada novo');
  /* validar, pagar, recarregar */
  await act('go', 'check:table');
  /* fornecedores novos não entram na validação em bloco: um a um */
  assert.strictEqual(await p.locator('[data-act="ok-clean"]').count(), 0);
  for (let k = 0; k < 2; k++) {
    await act('go', 'check:table');
    await p
      .locator('tbody tr')
      .filter({ has: p.locator('strong', { hasText: /^▲ Fornecedor novo$/ }) })
      .first()
      .locator('[data-act="see"]')
      .click();
    await act('ok');
  }
  await act('toggle', 'pay');
  await act('go', 'pay:ready');
  await act('pay-all');
  await p.reload();
  await act('toggle', 'pay');
  await act('go', 'pay:paid');
  t = await main();
  assert(/2 faturas/.test(t), 'pagas persistidas: ' + t);
  /* IBAN novo de um fornecedor pago */
  await act('go', 'add:single');
  for (const [k, v] of [
    ['f', 'Limpezas Modelo'],
    ['n', '501234560'],
    ['t', 'A-131'],
    ['d', '15/12/2026'],
    ['c', '1 230,00'],
    ['i', 'PT50 0018 0000 0000 0000 0019 0']
  ])
    await p.fill('#one-' + k, v);
  await p.press('#one-i', 'Enter');
  assert((await main()).includes('IBAN diferente'));
  await act('go', 'check:one');
  await p.locator('#q').pressSequentially('A-131');
  t = await main();
  assert(t.includes('mudou de IBAN') && t.includes('1 encontradas'), 'pesquisa mantém o foco');
  await p.screenshot({ path: E + '/2-one.png', fullPage: true });
  await act('edit');
  await p.fill('#edit-t', 'A-132');
  await act('save-edit');
  assert((await main()).includes('A-132') || (await main()).includes('Nada corresponde'));
  await p.fill('#q', '');
  await act('hold');
  await act('undo');
  assert((await main()).includes('de 2 por verificar'), 'anular: ' + (await main()));
  /* copiar e cópia de segurança */
  await act('go', 'pay:paid');
  await act('copy-list');
  assert((await p.evaluate(() => navigator.clipboard.readText())).split('\n').length === 3);
  await act('toggle', 'data');
  await act('go', 'data:backup');
  const [dl] = await Promise.all([p.waitForEvent('download'), act('download')]);
  await dl.saveAs(E + '/copia.json');
  await act('wipe');
  await act('wipe-yes');
  assert((await main()).includes('0 faturas guardadas'));
  await p.setInputFiles('#restore', E + '/copia.json');
  await p.waitForSelector('text=Cópia reposta');
  assert((await main()).includes('4 faturas guardadas'));
  fs.writeFileSync(E + '/mau.json', '{"v":1,"items":[{"id":"x"}]}');
  await p.setInputFiles('#restore', E + '/mau.json');
  await p.waitForSelector('text=Não mudei nada');
  /* dados estragados no browser */
  await p.evaluate(() => localStorage.setItem('verificador.v1', '{partido'));
  await p.reload();
  assert((await main()).includes('estragados'));
  assert(await p.evaluate(() => localStorage.getItem('verificador.v1.estragado') === '{partido'));
  /* lembrete da cópia: aparece, adia-se, e descarregar resolve */
  const aged = (m) =>
    p.evaluate((x) => {
      const day = 86400000,
        now = Date.now();
      localStorage.setItem('verificador.v1.copia', JSON.stringify({ at: x.at && now - x.at * day, since: now - x.since * day }));
    }, m);
  const reminder = () => p.locator('.note.warn').count();
  await act('go', 'add:file');
  await act('example-data');
  assert.strictEqual(await reminder(), 0, 'não incomoda logo no início');
  await aged({ at: 0, since: 2 });
  await p.reload();
  assert((await p.locator('.note.warn').innerText()).includes('Ainda não tens nenhuma cópia'));
  await p.screenshot({ path: E + '/6-copia.png' });
  await act('copy-later');
  await p.reload();
  assert.strictEqual(await reminder(), 0, 'adiado');
  await aged({ at: 20, since: 8 });
  await p.reload();
  assert((await p.locator('.note.warn').innerText()).includes('Última cópia'));
  await Promise.all([p.waitForEvent('download'), act('download')]);
  await p.waitForSelector('text=Cópia descarregada');
  assert.strictEqual(await reminder(), 0, 'resolvido');
  await act('toggle', 'data');
  await act('go', 'data:backup');
  assert((await main()).includes('Está atualizada'));
  await p.screenshot({ path: E + '/7-dados.png' });
  await act('wipe');
  await act('wipe-yes');

  /* faturas antigas: ensinam os IBAN, e valem os mais recentes */
  await act('go', 'add:paste');
  const row = (n, d, i) => ['Oficina Antiga', '500000174', n, d, '10,00', i].join('\t');
  await p.fill(
    '#paste',
    row('X 2', '02/11/2026', 'PT50000201231234567890154') + '\n' + row('X 1', '02/10/2026', 'PT50003300000000000000105')
  );
  await act('add-history');
  assert((await main()).includes('2 faturas antigas'));
  await p.fill(
    '#paste',
    row('X 3', '02/12/2026', 'PT50000201231234567890154') + '\n' + row('X 4', '03/12/2026', 'PT50003300000000000000105')
  );
  await act('add-rows');
  await act('go', 'check:table');
  t = await main();
  assert(t.includes('✓ Sem alertas') && t.includes('IBAN diferente') && !t.includes('Fornecedor novo'), t);
  if (!(await p.locator('[data-arg="pay:paid"]').count())) await act('toggle', 'pay');
  await act('go', 'pay:paid');
  assert((await main()).includes('conta a da fatura'));
  if (!(await p.locator('[data-arg="data:backup"]').count())) await act('toggle', 'data');
  await act('go', 'data:backup');
  await act('wipe');
  await act('wipe-yes');
  await act('go', 'add:file');
  /* exemplo e telemóvel */
  await act('example-data');
  await act('go', 'check:supplier');
  await p.screenshot({ path: E + '/3-supplier.png', fullPage: true });
  await act('go', 'add:file');
  await act('example-file');
  await p.screenshot({ path: E + '/4-example.png', fullPage: true });
  await p.setViewportSize({ width: 390, height: 800 });
  for (const g of ['check:table', 'check:one', 'add:single']) {
    const s = g.split(':')[0];
    await p.locator('.menu-btn').click();
    if (!(await p.locator(`[data-arg="${g}"]`).count())) await act('toggle', s);
    await act('go', g);
    assert.strictEqual(await p.evaluate(() => document.documentElement.scrollWidth), 390, g);
  }
  await p.locator('.menu-btn').click();
  await act('toggle', 'check');
  await act('go', 'check:one');
  await p.screenshot({ path: E + '/5-phone.png' });
  assert.deepStrictEqual(errors, []);
  assert.deepStrictEqual(net, []);
  console.log('PASSOU');
  if (process.env.VER) console.log(E);
  await b.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
