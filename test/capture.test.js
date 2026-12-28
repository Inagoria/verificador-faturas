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
