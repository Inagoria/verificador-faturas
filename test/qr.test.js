const test = require('node:test');
const assert = require('node:assert');
const Q = require('../qr.js');
const C = require('../core.js');

/* No formato da especificação da AT, com dados inventados. */
const make = (o) =>
  Object.entries(
    Object.assign(
      {
        A: '501111115',
        B: '999999990',
        C: 'PT',
        D: 'FT',
        E: 'N',
        F: '20261231',
        G: 'FT AB2026/0035',
        H: 'CSDF7T5H-0035',
        N: '23.00',
        O: '1230.00'
      },
      o
    )
  )
    .map(([k, v]) => k + ':' + v)
    .join('*');

test('lê uma fatura', () => {
  const d = Q.parse(make({}));
  assert.deepEqual(d.text, { f: '', n: '501111115', t: 'FT AB2026/0035', d: '31/12/2026', c: '1230,00', i: '' });
  assert.deepEqual([d.bad, d.notes], ['', []]);
  const { rec } = C.judge(Object.assign({}, d.text, { f: 'X' }));
  assert.deepEqual([rec.c, rec.d], [123000, '2026-12-31']);
});
test('retenção, nota de crédito e fatura-recibo', () => {
  assert.equal(Q.parse(make({ P: '250.00' })).text.c, '980,00');
  assert.equal(Q.parse(make({ P: '0.00' })).notes.length, 0);
  assert.equal(C.parseAmount(Q.parse(make({ D: 'NC', O: '12.30' })).text.c), -1230);
  assert.match(Q.parse(make({ D: 'FR' })).notes[0], /já está paga/);
});
test('o que não é para pagar, e o que não é uma fatura', () => {
  assert.match(Q.parse(make({ D: 'GT' })).bad, /tipo GT/);
  assert.match(Q.parse(make({ E: 'A' })).bad, /anulado/);
  for (const t of ['', 'https://example.com', 'A:1*B:2', make({ F: '2026' }), make({ O: 'x' })]) assert.equal(Q.parse(t), null);
});
test('IBAN no campo livre ou no texto: só os válidos, sem repetir', () => {
  assert.deepEqual(Q.parse(make({ S: 'TB;PT50000201231234567890154;12.30' })).ibans, ['PT50000201231234567890154']);
  assert.deepEqual(
    Q.ibansIn('IBAN: PT50 0002 0123 1234 5678 9015 4 ou PT50000201231234567890154. Errado: PT50 0002 0123 1234 5678 9015 5'),
    ['PT50000201231234567890154']
  );
});
