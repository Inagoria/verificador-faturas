const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const readXlsx = require('../xlsx.js');

const load = (name) => {
  const b = fs.readFileSync(path.join(__dirname, 'fixtures', name));
  return readXlsx(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};

test('lê a primeira folha, com datas e decimais à portuguesa', async () => {
  const rows = await load('faturas.xlsx');
  assert.strictEqual(rows.length, 5);
  assert.deepStrictEqual(rows[1], [
    'PT50000201231234567890154',
    '184,50',
    '02/12/2026',
    'Papelaria & <Filhos>',
    'FT 2026/45',
    '500000000'
  ]);
});
test('uma linha vazia não desloca as seguintes', async () => {
  const rows = await load('linha-vazia.xlsx');
  assert.strictEqual(rows.length, 6);
  assert.deepStrictEqual(rows[1], []);
  assert.strictEqual(rows[2][3], 'Papelaria & <Filhos>');
});
test('um ficheiro que não é .xlsx é recusado', async () => {
  await assert.rejects(readXlsx(new TextEncoder().encode('isto não é um zip, é só texto').buffer), /xlsx/);
});
