const test = require('node:test');
const assert = require('assert');
const Cifra = require('../cifra.js');

const text = JSON.stringify({ v: 1, items: [{ f: 'Fornecedor Inventado, Lda', c: 18450 }] });

test('cifra e abre com a palavra-passe certa', async () => {
  const vault = await Cifra.create('uma frase comprida');
  const sealed = await Cifra.seal(vault, text);
  assert(Cifra.isSealed(sealed));
  assert(!sealed.includes('Inventado'));
  assert.strictEqual(await Cifra.open(vault, sealed), text);
  const again = await Cifra.unlock('uma frase comprida', sealed);
  assert.strictEqual(again.text, text);
  assert(Cifra.sameKey(again.vault, sealed));
});

test('IV novo em cada gravação e sal novo em cada palavra-passe', async () => {
  const a = await Cifra.create('palavra-passe'),
    b = await Cifra.create('palavra-passe');
  const one = JSON.parse(await Cifra.seal(a, text)),
    two = JSON.parse(await Cifra.seal(a, text));
  assert.notStrictEqual(one.iv, two.iv);
  assert.notStrictEqual(one.data, two.data);
  assert.notStrictEqual(a.salt, b.salt);
  assert.strictEqual(one.iter, 600000);
});

test('palavra-passe errada ou conteúdo alterado não abrem', async () => {
  const vault = await Cifra.create('palavra-passe');
  const sealed = await Cifra.seal(vault, text);
  await assert.rejects(Cifra.unlock('palavra-passa', sealed));
  const e = JSON.parse(sealed);
  const bytes = Buffer.from(e.data, 'base64');
  bytes[0] ^= 1;
  await assert.rejects(Cifra.open(vault, JSON.stringify({ ...e, data: bytes.toString('base64') })));
  assert(!Cifra.isSealed(JSON.stringify({ ...e, iter: 1 })), 'poucas voltas');
  assert(!Cifra.isSealed(JSON.stringify({ ...e, iter: 1e9 })), 'voltas sem fim');
});

test('texto normal não passa por cifrado', () => {
  for (const t of ['', null, 'olá', '{"v":1,"items":[]}', 'null']) assert(!Cifra.isSealed(t));
});

test('a mesma palavra escrita de duas formas em Unicode abre', async () => {
  const vault = await Cifra.create('café-com-leite');
  const sealed = await Cifra.seal(vault, text);
  assert.strictEqual((await Cifra.unlock('cafe\u0301-com-leite', sealed)).text, text);
});
