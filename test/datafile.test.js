const test = require('node:test');
const assert = require('node:assert');
const { decide, canon } = require('../datafile.js');

const inv = (id, f) => ({ id, f, n: '', t: 'A', d: '', c: 1, i: '', status: 'new', okAt: 0, paidOn: '' });
const file = (items) => JSON.stringify({ v: 1, items });
const A = inv(1, 'A'),
  B = inv(2, 'B');
const action = (text, synced, items) => decide(text, synced, items).action;

test('ficheiro novo recebe o que está no browser', () => assert.equal(action('', null, [A]), 'write'));
test('browser vazio lê o ficheiro', () => assert.equal(action(file([A]), null, []), 'load'));
test('ao ligar, dois conteúdos diferentes dão conflito', () => assert.equal(action(file([A]), null, [B]), 'conflict'));
test('só o browser mudou: grava', () => assert.equal(action(file([A]), canon([A]), [A, B]), 'write'));
test('só o ficheiro mudou: lê', () => assert.equal(action(file([A, B]), canon([A]), [A]), 'load'));
test('mudaram os dois: não escreve por cima', () => assert.equal(action(file([A, B]), canon([A]), []), 'conflict'));
test('browser vazio de repente não apaga o ficheiro', () => assert.equal(action(file([A, B]), canon([A, B]), []), 'conflict'));
test('um ficheiro que não é nosso fica intacto', () => {
  assert.equal(action('{"outra":1}', null, [A]), 'invalid');
  assert.equal(action('texto qualquer', canon([A]), [A]), 'invalid');
});
