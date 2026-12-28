const test = require('node:test');
const assert = require('node:assert');
const C = require('../core.js');

const IBAN = 'PT50000201231234567890154';
const IBAN2 = 'PT50003300000000000000105';
let id = 0;
const inv = (o) =>
  Object.assign(
    {
      id: ++id,
      f: 'Papelaria Exemplo',
      n: '500000000',
      t: 'A-' + id,
      d: '2026-12-0' + ((id % 9) + 1),
      c: 1000 + id,
      i: IBAN,
      status: 'new',
      okAt: 0,
      paidOn: ''
    },
    o
  );
const names = (x, all) => C.check(x, all).map((y) => y.short);

test('valores em vários formatos', () => {
  for (const [s, c] of [
    ['1 230,00 €', 123000],
    ['1.230,00', 123000],
    ['1,230.00', 123000],
    ['96.2', 9620],
    ['-5,00', -500],
    ['1.230', 123000]
  ])
    assert.equal(C.parseAmount(s), c, s);
  assert.equal(C.parseAmount('a confirmar'), null);
});
test('datas: só as que existem', () => {
  assert.equal(C.parseDate('2/12/2026'), '2026-12-02');
  assert.equal(C.parseDate('2026-12-02'), '2026-12-02');
  assert.equal(C.parseDate('31/02/2026'), null);
});
test('IBAN e NIF', () => {
  assert.ok(C.ibanOk('PT50 0002 0123 1234 5678 9015 4'));
  assert.ok(!C.ibanOk('PT50 0002 0123 1234 5678 9015 5'));
  assert.ok(C.nifOk('500000000'));
  assert.ok(!C.nifOk('500000001'));
});
test('IBAN diferente do último confirmado', () => {
  const old = inv({ status: 'paid', okAt: 1 });
  const now = inv({ i: IBAN2 });
  assert.ok(names(now, [old, now]).includes('IBAN diferente'));
  assert.ok(!names(inv({}), [old]).includes('IBAN diferente'));
});
test('depois de confirmares o IBAN novo, o antigo passa a alerta', () => {
  const a = inv({ status: 'paid', okAt: 1 }),
    b = inv({ status: 'ready', i: IBAN2, okAt: 2 }),
    c = inv({});
  assert.ok(names(c, [a, b, c]).includes('IBAN diferente'));
});
test('uma fatura retida não serve de referência para o IBAN', () => {
  const a = inv({ status: 'held', i: IBAN2 }),
    b = inv({});
  assert.ok(!names(b, [a, b]).includes('IBAN diferente'));
});
test('fatura repetida com o número escrito de outra forma', () => {
  const a = inv({ t: 'FT 2026/0045' }),
    b = inv({ t: 'FT2026/45' });
  assert.ok(names(b, [a, b]).includes('Fatura repetida'));
  assert.deepEqual(names(a, [a, b]), ['Fornecedor novo']);
});
test('número parecido em datas diferentes', () => {
  const a = inv({ t: 'FT 45', d: '2026-11-01' }),
    b = inv({ t: '2026/45', d: '2026-12-01' });
  assert.ok(names(b, [a, b]).includes('Número parecido'));
});
test('mesmo valor e data', () => {
  const a = inv({ c: 500, d: '2026-12-01' }),
    b = inv({ c: 500, d: '2026-12-01' });
  assert.ok(names(b, [a, b]).includes('Mesmo valor e data'));
});
test('campos em falta e linha de total', () => {
  assert.ok(names(inv({ i: '', d: '' }), []).includes('Faltam dados'));
  assert.equal(C.judge({ f: 'Total', c: '407,30' }).bad.length, 1);
  assert.equal(C.judge({ f: 'X Lda', c: 'a confirmar' }).bad.length, 1);
});
test('colunas sem ordem fixa, com e sem cabeçalho', () => {
  const a = C.readTable(C.splitText('02/12/2026\tPapelaria\tFT 45\t184,50 €\t500000000\t' + IBAN));
  assert.deepEqual(a.map, { f: 1, n: 4, t: 2, d: 0, c: 3, i: 5 });
  const b = C.readTable(C.splitText('Total;IBAN;Fornecedor;N.º fatura;Data;NIF\n10;' + IBAN + ';X;1;1/1/2026;500000000'));
  assert.deepEqual(b.map, { f: 2, n: 5, t: 3, d: 4, c: 0, i: 1 });
  assert.equal(b.rows[0].line, 2);
});
test('cópia estragada é recusada', () => {
  assert.equal(C.cleanStore({ v: 1, items: [{ id: 'x' }] }), null);
  assert.equal(C.cleanStore({ nada: 1 }), null);
  assert.equal(C.cleanStore({ v: 1, items: [inv({})] }).items.length, 1);
});

test('a primeira fatura não é tomada por cabeçalho', () => {
  const t = C.readTable(C.splitText('Padaria\t1230\tFT 1\nMercearia\t45,00\tFT 2'));
  assert.equal(t.header, false);
  assert.equal(t.rows.length, 2);
});
test('muitas faturas: verificar tudo é rápido', () => {
  const all = Array.from({ length: 3000 }, (_, k) => inv({ f: 'Fornecedor ' + (k % 150), n: '', t: 'FT ' + k }));
  const start = Date.now();
  C.checkAll(all);
  assert.ok(Date.now() - start < 1500, Date.now() - start + ' ms');
});
test('verificar tudo dá o mesmo que verificar uma a uma', () => {
  const all = [
    inv({ status: 'paid', okAt: 1 }),
    inv({ i: IBAN2 }),
    inv({ t: 'X 1' }),
    inv({ t: 'X1' }),
    inv({ f: 'Outro', n: '' }),
    inv({ f: 'Nome novo', n: '500000000' }),
    inv({ status: 'held' })
  ];
  const map = C.checkAll(all);
  for (const x of all) assert.deepEqual(map.get(x.id), C.check(x, all));
});

test('no exemplo, cada fornecedor tem o seu NIF o café é novo e a papelaria não tem alertas', () => {
  const vm = require('node:vm');
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../example.js'), 'utf8');
  const items = vm.runInNewContext(src + ';JSON.stringify(exampleStore().items)');
  const all = JSON.parse(items);
  const nifs = new Map(all.map((x) => [x.f, x.n]));
  assert.equal(new Set(nifs.values()).size, nifs.size);
  assert.deepEqual(names(all[6], all), ['Fornecedor novo']);
  assert.deepEqual(names(all[7], all), []);
});
test('lembrete da cópia de segurança', () => {
  const now = 1e12,
    ago = (days) => now - days * C.DAY;
  const due = (meta, count = 3) => C.copyDue(Object.assign({ at: 0, since: 0, later: 0 }, meta), count, now);
  assert.ok(!due({}), 'sem alterações');
  assert.ok(!due({ since: ago(2) }, 0), 'sem faturas');
  assert.ok(!due({ since: ago(0.5) }), 'acabou de começar');
  assert.ok(due({ since: ago(1) }), 'nunca copiou, passou um dia');
  assert.ok(due({ since: now }, 10), 'nunca copiou, já são muitas');
  assert.ok(!due({ at: ago(20), since: ago(6) }, 50));
  assert.ok(due({ at: ago(20), since: ago(7) }));
  assert.ok(!due({ since: ago(9), later: now + 1 }), 'adiado');
});
test('fornecedor novo: avisa até confirmares uma conta', () => {
  const a = inv({}),
    b = inv({});
  assert.deepEqual(names(a, [a, b]), ['Fornecedor novo']);
  assert.deepEqual(names(b, [a, b]), ['Fornecedor novo']);
  const ok = Object.assign({}, a, { status: 'ready', okAt: 1 });
  assert.deepEqual(names(ok, [ok, b]), []);
  assert.deepEqual(names(b, [ok, b]), []);
  /* retida, ou paga sem IBAN, não confirma conta nenhuma */
  assert.ok(names(b, [inv({ status: 'held' }), b]).includes('Fornecedor novo'));
  assert.ok(names(b, [inv({ status: 'paid', okAt: 1, i: '' }), b]).includes('Fornecedor novo'));
  /* conta diferente ou inválida já tem o seu alerta, mais grave */
  assert.ok(!names(inv({ i: IBAN2 }), [ok]).includes('Fornecedor novo'));
  assert.ok(!names(inv({ i: 'PT50000201231234567890155' }), []).includes('Fornecedor novo'));
});
test('vencimento: o da fatura manda, senão o prazo do fornecedor', () => {
  assert.equal(C.dueDate(inv({ d: '2026-12-15', p: 30 })), '2027-01-14');
  assert.equal(C.dueDate(inv({ d: '2026-12-15', p: 0 })), '2026-12-15');
  assert.equal(C.dueDate(inv({ d: '2026-12-15', p: 30, v: '2026-12-20' })), '2026-12-20');
  assert.equal(C.dueDate(inv({ d: '2026-12-15' })), '');
  assert.equal(C.dueDate(inv({ d: '31/02/2026', p: 30 })), '');
  const at = (v, o) => C.dueBucket(inv(Object.assign({ v }, o)), '2026-12-28');
  assert.deepEqual(
    [at('2026-12-27'), at('2026-12-28'), at('2027-01-04'), at('2027-01-05'), at(''), at('2026-01-01', { c: -500 })],
    ['late', 'week', 'week', 'later', 'none', 'none']
  );
});
test('coluna do vencimento: só pelo nome, e nunca trocada pela data', () => {
  const t = C.readTable(C.splitText('Fornecedor;Data de vencimento;Data;Total\nX;31/12/2026;01/12/2026;10,00'));
  assert.deepEqual([t.map.v, t.map.d], [1, 2]);
  const only = C.readTable(C.splitText('Fornecedor;Vencimento;Total\nX;31/12/2026;10,00'));
  assert.deepEqual([only.map.v, only.map.d], [1, -1]);
  assert.equal(C.judge({ f: 'X', c: '10', v: '31/12/2026' }).rec.v, '2026-12-31');
  assert.ok(C.judge({ f: 'X', c: '10', v: 'logo' }).warn.some((w) => w.includes('vencimento')));
  assert.ok(C.judge({ f: 'X', c: '10', d: '2/12/2026', v: '1/12/2026' }).warn.some((w) => w.includes('anterior')));
  assert.ok(!('v' in C.judge({ f: 'X', c: '10' }).rec));
});
test('vencimento e prazo sobrevivem à cópia; valores estranhos não entram', () => {
  const a = inv({ v: '2026-12-31', p: 30 });
  assert.deepEqual(C.cleanStore({ v: 1, items: [a] }).items, [a]);
  const [b] = C.cleanStore({ v: 1, items: [inv({ v: '<b>', p: 9999 })] }).items;
  assert.ok(!('v' in b) && !('p' in b));
});
test('o que se aprendeu do fornecedor sobrevive à cópia; lixo não entra', () => {
  const l = { c: ['total a pagar', 0.9, 0.5], t: ['', 0.2, 0.1] };
  const a = inv({ l });
  assert.deepEqual(C.cleanStore({ v: 1, items: [a] }).items, [a]);
  const bad = inv({ l: { c: ['x', 'y', 2], z: ['x', 0.1, 0.1], t: 'x' } });
  assert.ok(!('l' in C.cleanStore({ v: 1, items: [bad] }).items[0]));
});
test('fora do costume: valor, NIF, datas e nota de crédito', () => {
  const past = [5000, 5200, 4900].map((c, k) =>
    inv({ t: 'P' + k, c, d: '2026-0' + (k + 1) + '-01', status: 'paid', okAt: k + 1 })
  );
  const kinds = (o, today = '2026-12-28') => {
    const x = inv(Object.assign({ t: 'X', d: '2026-12-01', c: 5100 }, o));
    return C.check(x, past.concat(x), today).map((a) => a.short);
  };
  assert.deepEqual(kinds({}), []);
  assert.deepEqual(kinds({ c: 50000 }), ['Valor fora do habitual']);
  assert.deepEqual(kinds({ c: 14000 }), [], 'subir quase para o triplo ainda não é engano');
  assert.deepEqual(kinds({ c: -5000 }), ['Nota de crédito']);
  assert.deepEqual(kinds({ n: '501111115' }), ['NIF diferente']);
  assert.deepEqual(kinds({ d: '2028-12-01' }), ['Data no futuro']);
  assert.deepEqual(kinds({ d: '2026-12-29' }), [], 'amanhã ainda passa');
  assert.deepEqual(kinds({ d: '2025-01-01' }), ['Fatura antiga']);
  assert.deepEqual(kinds({ d: '2025-01-01' }, undefined).length, 1);
  assert.deepEqual(kinds({ c: 50000, n: '501111115', status: 'ready', okAt: 9 }), [], 'o que validaste não volta a avisar');
});
test('NIF do cliente: aprende o teu com o que validas', () => {
  const mine = inv({ t: 'A', b: '501234560', status: 'paid', okAt: 1 });
  const kinds = (b, ...rest) => {
    const x = inv({ t: 'X', c: 1, b });
    return C.check(x, rest.concat(x)).map((a) => a.level + a.short);
  };
  assert.deepEqual(kinds('501234560', mine), []);
  assert.deepEqual(kinds('509999999', mine), ['2Outro NIF de cliente']);
  assert.deepEqual(kinds('999999990', mine), ['1Sem o teu NIF']);
  assert.deepEqual(kinds(undefined, mine), []);
  assert.ok(!kinds('501234560').some((k) => k.includes('cliente')), 'a primeira não tem com que comparar');
  assert.ok(kinds('501234560', inv({ t: 'B', b: '509999999' })).includes('1NIF de cliente a confirmar'));
  const generic = inv({ t: 'C', b: '999999990', status: 'paid', okAt: 1 });
  assert.ok(!kinds('501234560', generic).some((k) => k.includes('cliente')), 'consumidor final nunca é o teu NIF');
  assert.deepEqual(C.cleanStore({ v: 1, items: [mine] }).items, [mine]);
  assert.ok(!('b' in C.cleanStore({ v: 1, items: [inv({ b: '<b>' })] }).items[0]));
});
