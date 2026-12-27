const test = require('node:test');
const assert = require('node:assert');
const K = require('../costs.js');
const C = require('../core.js');
const write = require('../xlsxwrite.js');
const read = require('../xlsx.js');

let id = 0;
const inv = (o) =>
  Object.assign(
    {
      id: ++id,
      f: 'Papelaria',
      n: '',
      t: 'A' + id,
      d: '2026-12-01',
      c: 1000,
      i: '',
      status: 'paid',
      okAt: 1,
      paidOn: '2026-12-04'
    },
    o
  );

test('semanas começam à segunda, também na passagem de ano', () => {
  assert.equal(K.period('2026-12-27', 'week'), '2026-12-21');
  assert.equal(K.period('2026-12-28', 'week'), '2026-12-28');
  assert.equal(K.period('2027-01-03', 'week'), '2026-12-28');
  assert.equal(K.period('2024-02-29', 'month'), '2024-02-01');
  assert.equal(K.shift('2026-12-01', 'month', 1), '2027-01-01');
  assert.equal(K.shift('2027-01-01', 'month', -1), '2026-12-01');
  assert.equal(K.shift('2026-12-28', 'week', 1), '2027-01-04');
  assert.equal(K.label('2026-12-28', 'week'), 'semana de 28/12/2026 a 03/01/2027');
});
test('paga conta no pagamento; por pagar e antiga contam na fatura', () => {
  assert.equal(K.when(inv({ d: '2026-11-30' })), '2026-12-04');
  assert.equal(K.when(inv({ status: 'ready', paidOn: '' })), '2026-12-01');
  const old = inv({ paidOn: '' });
  assert.equal(K.when(old), '2026-12-01');
  assert.ok(K.guessed(old));
  assert.equal(K.when(inv({ d: '31/02/2026', paidOn: '' })), '');
});
test('os totais por grupo somam o total, com notas de crédito e sem valor', () => {
  const list = [
    inv({ c: 5000, g: 'Limpeza' }),
    inv({ c: -500, g: 'Limpeza' }),
    inv({ f: 'Outro', c: 700 }),
    inv({ f: 'Outro', c: 300, status: 'new', paidOn: '' }),
    inv({ f: 'Outro', c: null, status: 'held', paidOn: '' })
  ];
  for (const by of ['supplier', 'category']) {
    const g = K.groups(list, by);
    assert.equal(
      g.reduce((s, x) => s + x.paid, 0),
      5200
    );
    assert.equal(
      g.reduce((s, x) => s + x.open, 0),
      300
    );
    assert.ok(Math.abs(g.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
    assert.equal(g[0].paid, 4500);
  }
  assert.equal(K.groups(list, 'category')[1].name, 'Sem categoria');
  assert.deepEqual(
    K.series(list, 'month', '2026-12-01', 2).map((x) => x.paid),
    [0, 5200]
  );
});
test('o mesmo NIF com outro nome é o mesmo fornecedor', () => {
  assert.equal(K.groups([inv({ f: 'A', n: '500000000' }), inv({ f: 'B', n: '500000000' })], 'supplier').length, 1);
});
test('a categoria sobrevive à cópia e dados antigos ficam iguais', () => {
  const a = inv({}),
    b = inv({ g: 'Rendas' });
  assert.deepEqual(C.cleanStore({ v: 1, items: [a, b] }).items, [a, b]);
});
test('o .xlsx exportado volta a ler-se com os mesmos dados', async () => {
  const rows = K.rows([
    inv({ f: '=1+1 & <Filhos> "çã"', n: '012345678', c: 123456, g: 'Rendas' }),
    inv({ f: 'Sem dados', d: '', c: null, status: 'new', paidOn: '' })
  ]);
  const out = await read(write('Faturas', K.COLUMNS, rows).buffer);
  assert.deepEqual(
    out[0],
    K.COLUMNS.map((c) => c[0])
  );
  assert.equal(out[1][0], '=1+1 & <Filhos> "çã"');
  assert.equal(out[1][1], '012345678');
  assert.equal(C.parseAmount(out[1][5]), 123456);
  assert.equal(out[1][7], '04/12/2026');
  assert.equal(out[1][11], '30/11/2026');
  assert.equal(out[2][9], 'Sem data');
});
