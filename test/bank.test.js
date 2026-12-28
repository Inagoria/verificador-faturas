const test = require('node:test');
const assert = require('node:assert');
const B = require('../bank.js');
const C = require('../core.js');

let id = 0;
const inv = (o) =>
  Object.assign(
    {
      id: ++id,
      f: 'Limpezas Modelo, Lda',
      n: '',
      t: 'A-' + (100 + id),
      d: '2026-12-01',
      c: 10000,
      i: '',
      status: 'ready',
      okAt: 1,
      paidOn: ''
    },
    o
  );
const paid = (o) => inv(Object.assign({ status: 'paid', paidOn: '2026-12-05' }, o));
const read = (text) => B.readStatement(C.splitText(text, B.separator(text)));
const st = (...moves) => ({
  from: '2026-12-01',
  to: '2026-12-31',
  moves: moves.map(([date, desc, c], k) => ({ line: k + 1, date, desc, c }))
});
const kinds = (r) => r.rows.map((x) => x.kind + (x.sure ? '!' : ''));

test('extrato com linhas de título, débito e crédito', () => {
  const s = read(
    'Conta à ordem\nTitular;X\n\nData mov.;Data valor;Descrição;Débito;Crédito;Saldo\n05/12/2026;06/12/2026;TRF X;1.230,00;;1\n06/12/2026;06/12/2026;REC;;50,00;2\nTotal;;;1.230,00;;'
  );
  assert.deepEqual(s.moves, [{ line: 5, date: '2026-12-05', desc: 'TRF X', c: 123000 }]);
  assert.equal(s.to, '2026-12-06');
});
test('extrato com um só valor: sinal, menos no fim, ou D/C', () => {
  assert.deepEqual(
    read(
      'Data;Descrição;Montante\n05/12/2026;A;-12,50\n06/12/2026;B;20,00\n07/12/2026;C;3,00-\n08/12/2026;D;\u22124,00'
    ).moves.map((m) => m.c),
    [1250, 300, 400]
  );
  assert.deepEqual(
    read('Data,Descrição,Valor,D/C\n05/12/2026,A,12.50,D\n06/12/2026,B,20.00,C').moves.map((m) => m.c),
    [1250]
  );
  assert.deepEqual(
    read('Data;Descrição;Débito/Crédito\n05/12/2026;A;-12,50\n06/12/2026;B;9,00').moves.map((m) => m.c),
    [1250]
  );
  const s = read('Data;Descrição;Valor\n05/12/2026;A;12,50\n06/12/2026;B;20,00');
  assert.ok(s.unsure);
  assert.equal(read('nada;disto;serve\n1;2;3').moves.length, 0);
});
test('valor e nome cortado: certo; só o valor: por confirmar', () => {
  assert.deepEqual(kinds(B.reconcile(st(['2026-12-05', 'TRF SEPA LIMPEZAS MOD', 10000]), [inv({})])), ['pay!']);
  assert.deepEqual(kinds(B.reconcile(st(['2026-12-05', 'PAG SERVICOS 123', 10000]), [inv({})])), ['pay']);
  assert.deepEqual(kinds(B.reconcile(st(['2026-12-05', 'LIMPEZAS MODELO', 10001]), [inv({})])), ['none']);
});
test('duas faturas iguais: não adivinha, a não ser pelo número', () => {
  const a = inv({ t: 'FT 2026/0051' }),
    b = inv({ t: 'FT 2026/0052' });
  assert.deepEqual(kinds(B.reconcile(st(['2026-12-05', 'LIMPEZAS MODELO', 10000]), [a, b])), ['pay']);
  const r = B.reconcile(st(['2026-12-05', 'LIMPEZAS MODELO FT 2026/0052', 10000]), [a, b]);
  assert.deepEqual([kinds(r), r.rows[0].items[0].id], [['pay!'], b.id]);
  assert.equal(B.reconcile(st(['2026-12-05', 'LIMPEZAS MODELO', 10000]), [a, b], { 1: b.id }).rows[0].items[0].id, b.id);
  assert.deepEqual(kinds(B.reconcile(st(['2026-12-05', 'LIMPEZAS MODELO', 10000]), [a], { 1: 0 })), ['none']);
});
test('por validar ou retida nunca é proposta como paga', () => {
  for (const status of ['new', 'held'])
    assert.equal(B.reconcile(st(['2026-12-05', 'LIMPEZAS MODELO', 10000]), [inv({ status })]).rows[0].kind, 'unchecked');
});
test('já pagas: batem certo, ou acerta-se a data', () => {
  const m = ['2026-12-05', 'LIMPEZAS MODELO', 10000];
  assert.equal(B.reconcile(st(m), [paid({})]).rows[0].kind, 'done');
  assert.equal(B.reconcile(st(m), [paid({ paidOn: '2026-12-08' })]).rows[0].kind, 'date');
  assert.equal(B.reconcile(st(m), [paid({ paidOn: '' })]).rows[0].kind, 'date');
});
test('renda mensal: cada mês fica com a sua', () => {
  const nov = paid({ d: '2026-11-01', paidOn: '2026-11-05' }),
    dez = inv({ d: '2026-12-01' });
  const r = B.reconcile(st(['2026-12-05', 'LIMPEZAS MODELO', 10000]), [nov, dez]);
  assert.equal(r.rows[0].items[0].id, dez.id);
});
test('pagamento em duplicado', () => {
  const r = B.reconcile(st(['2026-12-05', 'TRF LIMPEZAS MODELO 001', 10000], ['2026-12-07', 'TRF LIMPEZAS MODELO 002', 10000]), [
    paid({})
  ]);
  assert.deepEqual(
    r.rows.map((x) => x.kind),
    ['done', 'twin']
  );
});
test('uma transferência para várias faturas, antes e depois de acertar', () => {
  const a = inv({ c: 3000 }),
    b = inv({ c: 4500 }),
    c = inv({ c: 9900 });
  const m = st(['2026-12-05', 'LIMPEZAS MODELO', 7500]);
  const r = B.reconcile(m, [a, b, c]);
  assert.deepEqual([kinds(r), r.rows[0].items.map((x) => x.id)], [['pay!'], [a.id, b.id]]);
  const done = [a, b].map((x) => Object.assign({}, x, { status: 'paid', paidOn: '2026-12-05' })).concat(c);
  const again = B.reconcile(m, done);
  assert.deepEqual([again.rows[0].kind, again.missing.length], ['done', 0]);
  /* duas combinações possíveis: não escolhe */
  assert.equal(B.reconcile(m, [a, b, inv({ c: 4500 })]).rows[0].kind, 'none');
});
test('marcada como paga e ausente do extrato; conta diferente', () => {
  const x = paid({});
  assert.deepEqual(
    B.reconcile(st(['2026-12-05', 'OUTRA COISA', 1]), [x, paid({ paidOn: '2027-01-02' }), paid({ paidOn: '' })]).missing,
    [x]
  );
  const y = inv({ i: 'PT50000201231234567890154' });
  const r = B.reconcile(st(['2026-12-05', 'LIMPEZAS MODELO PT50 0033 0000 0000 0000 0010 5', 10000]), [y]);
  assert.ok(r.rows[0].wrongAccount);
});
test('extrato e registo grandes: rápido', () => {
  const items = Array.from({ length: 3000 }, (_, k) => inv({ f: 'Fornecedor ' + (k % 150), c: 1000 + (k % 400) }));
  const moves = Array.from({ length: 500 }, (_, k) => ['2026-12-05', 'TRF FORNECEDOR ' + (k % 150), 1000 + k]);
  const start = Date.now();
  B.reconcile(st(...moves), items);
  assert.ok(Date.now() - start < 3000, Date.now() - start + ' ms');
});
