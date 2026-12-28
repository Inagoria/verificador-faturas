const { test } = require('node:test');
const assert = require('node:assert/strict');
const Capture = require('../capture.js');
/* linhas: [texto, x, y, tamanho]; cada letra tem meia altura de largura */
const page = (...rows) => ({ w: 600, h: 840, items: rows.map(([s, x, y, h = 10]) => ({ s, x, y, h, w: s.length * h * 0.5 })) });
const read = (rows, known = []) => Capture.read([page(...rows)], known);
const pick = (doc, ks) => [...ks].map((k) => doc.text[k]);

const ENGLISH = [
  ['Invoice', 40, 50, 24],
  ['Invoice number', 40, 90],
  ['A1B2-0007', 200, 90],
  ['Date of issue', 40, 105],
  ['December 3, 2026', 200, 105],
  ['Date due', 40, 120],
  ['December 17, 2026', 200, 120],
  ['Nuvem Fictícia Ltd', 40, 160],
  ['VAT IE1234567FA', 40, 175],
  ['Bill to', 320, 160],
  ['Cliente Imaginado Lda', 320, 175],
  ['PT 501234560', 320, 190],
  ['Subtotal', 350, 400],
  ['€1,000.00', 500, 400],
  ['VAT (23%)', 350, 415],
  ['€230.00', 500, 415],
  ['Total', 350, 430],
  ['€1,230.00', 500, 430],
  ['Amount due', 350, 445],
  ['€1,230.00', 500, 445]
];
test('fatura em inglês: cada campo no seu sítio, e o cliente não é o fornecedor', () => {
  const doc = read(ENGLISH);
  assert.deepEqual(pick(doc, 'fntdvci'), [
    'Nuvem Fictícia Ltd',
    'IE1234567FA',
    'A1B2-0007',
    '03/12/2026',
    '17/12/2026',
    '1230,00',
    ''
  ]);
  assert.match(doc.from.c.how, /Amount due/);
});
test('fatura portuguesa: etiqueta e valor juntos, por cima, e IBAN partido', () => {
  const doc = read([
    ['Oficina Imaginária, Lda', 40, 50, 14],
    ['NIF: 502222220', 40, 65],
    ['Fatura n.º FT 2026/88', 40, 100],
    ['Data de emissão', 40, 130],
    ['Data de vencimento', 200, 130],
    ['5 de dezembro de 2026', 40, 145],
    ['04-01-2027', 200, 145],
    ['Total ilíquido 100,00 €', 350, 300],
    ['Total a pagar: 1 123,00 €', 350, 315],
    ['IBAN', 40, 400],
    ['PT50', 80, 400],
    ['0035 0000 0000', 130, 400],
    ['0000 0012 6', 230, 400]
  ]);
  assert.deepEqual(pick(doc, 'fntdvci'), [
    'Oficina Imaginária, Lda',
    '502222220',
    'FT 2026/88',
    '05/12/2026',
    '04/01/2027',
    '1123,00',
    'PT50 0035 0000 0000 0000 0012 6'
  ]);
});
test('outra moeda: não entra como se fossem euros', () => {
  const doc = read(ENGLISH.map(([s, ...r]) => [s.replace('€', '$'), ...r]));
  assert.equal(doc.text.c, '');
  assert.equal(Capture.choices(doc, 'c').length, 0);
  assert.ok(doc.notes.some((n) => n.includes('em $')));
});
test('recibo com zero por pagar usa o total e avisa', () => {
  const rows = ENGLISH.slice();
  rows[rows.length - 1] = ['€0.00', 500, 445];
  const doc = read(rows);
  assert.equal(doc.text.c, '1230,00');
  assert.ok(doc.notes.some((n) => n.includes('já estar paga')));
});
test('o que não se percebe fica vazio, em vez de inventado', () => {
  const doc = read([
    ['Coisas Várias', 40, 50],
    ['12,00', 100, 300],
    ['15,00', 100, 330],
    ['01/12/2026', 300, 100],
    ['09/12/2026', 300, 200]
  ]);
  assert.deepEqual(pick(doc, 'tdvcni'), ['', '', '', '', '', '']);
  assert.equal(Capture.choices(doc, 'c').length, 2);
});
test('aprende onde está cada campo, sem guardar valores', () => {
  const bill = (ref, day, sum, dy) => [
    ['Rede Inventada', 40, 50, 14],
    ['Contribuinte 509999999', 40, 65],
    ['Referência', 40, 100],
    [ref, 200, 100],
    ['Período', 40, 115],
    [day, 200, 115],
    ['Encargo do ciclo', 300, 300 + dy],
    [sum, 500, 300 + dy],
    ['Caução', 300, 315 + dy],
    ['999,00', 500, 315 + dy]
  ];
  const first = read(bill('X-100', '01/12/2026', '45,10', 0));
  assert.deepEqual(pick(first, 'tc'), ['', '']);
  const text = Object.assign({}, first.text, { f: 'Rede Inventada', t: 'X-100', c: '45,1', d: '1/12/2026' });
  const l = Capture.learn(first, text);
  assert.ok(!JSON.stringify(l).match(/45|X-100|2026/));
  const known = [{ f: 'Rede Inventada', n: '509999999', l }];
  /* mais linhas na fatura empurraram o total para baixo */
  const next = read(bill('X-207', '01/01/2027', '61,75', 120), known);
  assert.deepEqual(pick(next, 'fntdc'), ['Rede Inventada', '509999999', 'X-207', '01/01/2027', '61,75']);
  assert.equal(next.from.c.how, 'como da última vez');
});
test('o IBAN vem sempre desta fatura: mudou, traz o novo', () => {
  const bill = (iban) => [
    ['Café Inventado', 40, 50],
    ['NIF 502222220', 40, 65],
    ['IBAN ' + iban, 40, 500]
  ];
  const first = read(bill('PT50003500000000000000126'));
  const known = [{ f: 'Café Inventado', n: '502222220', i: 'PT50003500000000000000126', l: Capture.learn(first, first.text) }];
  assert.equal(read(bill('PT50 0033 0000 0000 0000 0010 5'), known).text.i, 'PT50 0033 0000 0000 0000 0010 5');
  assert.equal(read(bill('a pedido'), known).text.i, '');
});
test('datas escritas de muitas maneiras', () => {
  const d = (s, us) => (Capture.readDate(s, us) || {}).value;
  assert.deepEqual(
    ['2026-12-03', '3.12.26', '3 Dec 2026', '3rd December, 2026', 'Dec 3, 2026', '3 de março de 2026', '12/25/2026'].map((s) =>
      d(s)
    ),
    ['03/12/2026', '03/12/2026', '03/12/2026', '03/12/2026', '03/12/2026', '03/03/2026', '25/12/2026']
  );
  assert.equal(d('31/02/2026'), undefined);
  assert.equal(d('Page 3, 2026'), undefined);
  assert.equal(Capture.readDate('03/12/2026', true).unsure, true);
});
test('percentagens, telefones e datas não passam por valores', () => {
  const doc = read([['IVA 23,00% em 12.12.2026 tel. 210.123.456 total 5,00', 40, 50]]);
  assert.deepEqual(
    doc.cands.c.map((c) => c.value),
    ['5,00']
  );
});

/* Casos encontrados em faturas públicas de vários países, refeitos com dados inventados. */
test('«Total» no cabeçalho de uma tabela não é o total da fatura', () => {
  const head = ['Qtd', 'Artigo', 'Preço', 'Total'].map((s, k) => [s, 40 + k * 130, 300]);
  const line = (y, ...v) => v.map((s, k) => [s, 40 + k * 130, y]);
  const rows = [['Fornecedor Exemplo Lda', 40, 50], ...head, ...line(315, '1', 'Horas', '160,00 €', '160,00 €')];
  assert.equal(read(rows).text.c, '', 'uma só linha também não');
  rows.push(...line(330, '4', 'Balões', '79,00 €', '316,00 €'));
  assert.equal(read(rows).text.c, '');
  assert.equal(read([...rows, ['Due payable: 571.04 €', 40, 400]]).text.c, '571,04');
});
test('cabeçalho com uma só linha de valores por baixo', () => {
  const cols = (y, ...v) => v.map((s, k) => [s, 40 + k * 130, y]);
  const doc = read([
    ['Oficina Imaginária, Lda', 40, 50],
    ...cols(100, 'Fatura n.º', 'Data', 'Vencimento', 'Total a pagar'),
    ...cols(114, 'FT 7/31', '01/12/2026', '31/12/2026', '88,00 €')
  ]);
  assert.deepEqual(pick(doc, 'tdvc'), ['FT 7/31', '01/12/2026', '31/12/2026', '88,00']);
});
test('o vendedor, e não o cliente nem a morada toda', () => {
  const f = (...rows) => read(rows).text.f;
  assert.equal(f(['Sold By : Loja Inventada Pvt. Ltd.,', 40, 50]), 'Loja Inventada Pvt. Ltd.');
  assert.equal(
    f(['Alojamento Fictício AG - Rua 1 - D-63571 Cidade', 40, 50, 6], ['Cliente Qualquer', 40, 90, 14]),
    'Alojamento Fictício AG'
  );
  assert.equal(f(['Senhor Cliente', 300, 50, 12], ['Banco X – Titulaire du compte : IMPRENSA', 40, 500]), 'IMPRENSA');
  assert.equal(f(['From', 40, 50], ['nInventado', 40, 65], ['Client', 300, 50], ['Outro Lda', 300, 65]), 'nInventado');
});
test('datas e números no meio de uma frase', () => {
  const doc = read([
    ['Facture n°562044387 du 02 Juillet 2026', 40, 50, 14],
    ['Date limite de paiement le 05 Juillet 2026', 40, 80],
    ['Somme à payer', 40, 200],
    ['29.99 € TTC', 400, 200],
    ['N° de TVA intra communautaire: FR 604 219 388 61', 40, 500]
  ]);
  assert.deepEqual(pick(doc, 'tdvcn'), ['562044387', '02/07/2026', '05/07/2026', '29,99', 'FR60421938861']);
  assert.equal(
    read([
      ['Rechnung', 40, 50, 14],
      ['Seite 1', 300, 50],
      ['Rechnungsnr.', 40, 70],
      ['30064443', 150, 70]
    ]).text.t,
    '30064443'
  );
  assert.equal(read([['Due: Wed Oct 10, 2026', 40, 50]]).text.v, '10/10/2026');
});
test('valores sem cêntimos só com a moeda; rupias e libras não são euros', () => {
  assert.equal(
    read([
      ['Total', 40, 50],
      ['51.6 EUR', 200, 50]
    ]).text.c,
    '51,60'
  );
  assert.equal(read([['Total: € 600', 40, 50]]).text.c, '600,00');
  assert.equal(
    read([
      ['Total', 40, 50],
      ['600', 200, 50]
    ]).text.c,
    ''
  );
  for (const s of ['Rs 1939', '₹ 319.00', '£10', '$ 600'])
    assert.equal(
      read([
        ['Total', 40, 50],
        [s, 200, 50]
      ]).text.c,
      '',
      s
    );
  assert.ok(
    read([
      ['Total', 40, 50],
      ['319.00', 200, 50]
    ]).notes.some((n) => n.includes('Não vi a moeda'))
  );
});
test('um número solto ou parte do IBAN não passa por NIF', () => {
  assert.equal(
    read([
      ['Inscrição', 40, 50],
      ['502222220', 40, 65]
    ]).text.n,
    ''
  );
  assert.equal(read([['IBAN : FR76 10107 00245 00617052317 39', 40, 50]]).text.n, '');
  assert.equal(read([['Contribuinte: 502222220', 40, 50]]).text.n, '502222220');
});
test('o NIF do cliente é lido, e o que já é teu nunca passa por fornecedor', () => {
  assert.equal(read(ENGLISH).buyer, '501234560');
  const loose = [
    ['Contribuinte 501234560', 40, 50],
    ['Contribuinte 502222220', 40, 65]
  ];
  assert.equal(read(loose).text.n, '', 'dois NIF: não adivinha');
  const doc = read(loose, [{ f: 'Outra', n: '509999999', b: '501234560', status: 'paid' }]);
  assert.deepEqual([doc.text.n, doc.buyer], ['502222220', '501234560']);
});
