const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { openData, localDay } = require('../servidor/dados.js');
const { startServer, ask } = require('../servidor/servidor.js');
const IA = require('../servidor/ia.js');
const { merge } = require('../remote.js');
const Cifra = require('../cifra.js');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'servidor-'));
const inv = (id, more) =>
  Object.assign(
    {
      id,
      f: 'Água Exemplo',
      n: '502222220',
      t: 'A' + id,
      d: '2026-12-01',
      c: 5000,
      i: 'PT50003500000000000000126',
      status: 'new',
      okAt: 0,
      paidOn: ''
    },
    more
  );
const TODAY = '2026-12-28';

test('dados: grava, recusa quem vem atrasado e volta a abrir', async () => {
  const folder = temp();
  const data = await openData(folder);
  const first = data.state().rev;
  await data.put(first, [inv(1)]);
  await assert.rejects(data.put(first, []), { code: 'ANTIGO' });
  await assert.rejects(data.put(data.state().rev, [{ id: 'x' }]), { code: 'INVALIDO' });
  assert.strictEqual((await openData(folder)).state().items[0].t, 'A1');
  assert.deepStrictEqual(fs.readdirSync(folder).sort(), ['copias', 'faturas.json']);
});

test('dados: uma cópia por dia, de antes da primeira alteração, e só as últimas 30', async () => {
  const folder = temp();
  fs.mkdirSync(folder + '/copias');
  for (let d = 1; d <= 30; d++) fs.writeFileSync(`${folder}/copias/faturas-2020-01-${String(d).padStart(2, '0')}.json`, '{}');
  fs.writeFileSync(folder + '/copias/minha.txt', 'não é nossa');
  fs.writeFileSync(folder + '/faturas.json', JSON.stringify({ v: 1, items: [inv(1)] }));
  const data = await openData(folder);
  await data.put(data.state().rev, [inv(1), inv(2)]);
  await data.put(data.state().rev, []);
  const names = fs.readdirSync(folder + '/copias');
  assert(names.includes('minha.txt') && !names.includes('faturas-2020-01-01.json') && names.includes('faturas-2020-01-02.json'));
  const copy = JSON.parse(fs.readFileSync(`${folder}/copias/faturas-${localDay()}.json`, 'utf8'));
  assert.strictEqual(copy.items.length, 1);
});

test('dados: um ficheiro estragado não é tocado', async () => {
  const folder = temp();
  fs.writeFileSync(folder + '/faturas.json', '{"v":1,"items":[{');
  await assert.rejects(openData(folder), { code: 'ESTRAGADO' });
  assert.strictEqual(fs.readFileSync(folder + '/faturas.json', 'utf8'), '{"v":1,"items":[{');
});

test('dados: com palavra-passe, ficheiro e cópias ficam cifrados', async () => {
  const folder = temp();
  let data = await openData(folder);
  await data.put(data.state().rev, [inv(1)]);
  await data.put(data.state().rev, [inv(1), inv(2)]);
  await data.protect('uma frase comprida');
  for (const f of ['faturas.json', `copias/faturas-${localDay()}.json`])
    assert(Cifra.isSealed(fs.readFileSync(path.join(folder, f), 'utf8')), f);
  data = await openData(folder);
  assert.deepStrictEqual([data.state().locked, data.state().items], [true, []]);
  await assert.rejects(data.put(data.state().rev, []), { code: 'TRANCADO' });
  await assert.rejects(
    data.use(() => ({})),
    { code: 'TRANCADO' }
  );
  await assert.rejects(data.unlock('errada errada'), { code: 'ERRADA' });
  await data.unlock('uma frase comprida');
  await data.put(data.state().rev, [inv(3)]);
  assert(Cifra.isSealed(fs.readFileSync(folder + '/faturas.json', 'utf8')));
  await assert.rejects(data.unprotect('errada errada'), { code: 'ERRADA' });
  await data.unprotect('uma frase comprida');
  assert(!Cifra.isSealed(fs.readFileSync(folder + '/faturas.json', 'utf8')));
});

test('servidor: só responde à própria página', async () => {
  const server = await startServer({ port: 0, folder: temp() });
  const port = Number(new URL(server.url).port);
  const get = (where, headers = {}, method = 'GET') =>
    new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port, path: where, method, headers }, (res) => {
        let text = '';
        res.on('data', (d) => (text += d)).on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
      });
      req.end();
    });
  const ours = { 'X-Verificador': '1' };
  try {
    const home = await get('/');
    assert(home.text.includes('name="verificador-servidor"'));
    assert(home.headers['content-security-policy'].includes("frame-ancestors 'none'"));
    assert.strictEqual((await get('/api/estado', ours)).status, 200);
    assert.strictEqual((await get('/api/estado')).status, 403, 'sem o cabeçalho');
    assert.strictEqual((await get('/api/estado', { ...ours, Origin: 'https://mau.example' })).status, 403, 'outro site');
    assert.strictEqual(
      (await get('/api/estado', { ...ours, Host: 'mau.example:' + port })).status,
      403,
      'nome que aponta para cá'
    );
    const preflight = await get('/api/faturas', { Origin: 'https://mau.example' }, 'OPTIONS');
    assert(preflight.status === 403 && !preflight.headers['access-control-allow-origin']);
    assert.strictEqual((await get('/core.js')).status, 200);
    for (const bad of [
      '/servidor/dados.js',
      '/package.json',
      '/.git/config',
      '/lib/../package.json',
      '/lib/..%2fpackage.json',
      '/../../etc/passwd'
    ])
      assert.strictEqual((await get(bad)).status, 404, bad);
    for (const name of ['validar', 'constructor', '__proto__'])
      assert.strictEqual((await ask(port, 'POST', '/api/ia', { name })).status, 400, name);
  } finally {
    await server.close();
  }
});

test('IA: só acrescenta por verificar, com marca e alertas', () => {
  const past = [inv(1, { status: 'paid', okAt: 1, g: 'Água e energia', p: 30, b: '501111115' })];
  const one = { fornecedor: 'Água Exemplo', nif: '502222220', numero: 'A9', data: '2026-12-20', valor: '50,00' };
  const { items, text } = IA.run(
    'adicionar_faturas',
    {
      faturas: [
        { ...one, iban: 'PT50 0033 0000 0000 0000 0010 5', status: 'paid', okAt: 5 },
        { ...one, numero: 'A1', data: '2026-12-01', iban: 'PT50003500000000000000126' },
        { ...one, valor: '$50.00' },
        { ...one, valor: '' },
        { ...one, numero: 'A10', valor: 1234.5 },
        null
      ]
    },
    past,
    TODAY
  );
  assert.strictEqual(items.length, 3);
  assert.deepStrictEqual(items[0], past[0]);
  const [a, b] = items.slice(1);
  assert.deepStrictEqual([a.status, a.okAt, a.a, a.g, a.p, a.id], ['new', 0, 1, 'Água e energia', 30, 2]);
  assert.strictEqual(b.c, 123450);
  assert(text.includes('[GRAVE] Água Exemplo mudou de IBAN'));
  assert(text.includes('2. ') && text.includes('já estava registada'));
  assert(text.includes('3. NÃO entrou: não está em euros') && text.includes('4. NÃO entrou') && text.includes('6. NÃO entrou'));
  assert(!/PT50/.test(text), 'nunca devolve IBAN');
  assert.throws(() => IA.run('adicionar_faturas', { faturas: [] }, past, TODAY), { code: 'INVALIDO' });
  assert.throws(() => IA.run('adicionar_faturas', {}, past, TODAY), { code: 'INVALIDO' });
  assert.deepStrictEqual(IA.TOOLS.map((t) => t.name).sort(), ['adicionar_faturas', 'resumo_a_pagar', 'ver_alertas']);
});

test('IA: alertas e resumo não mudam nada', () => {
  const items = [
    inv(1, { status: 'ready', okAt: 1, v: '2026-12-20' }),
    inv(2, { status: 'ready', okAt: 2, v: '2026-12-30', c: 7000 }),
    inv(3, { status: 'held' }),
    inv(4, { a: 1, i: 'PT50003300000000000000105' })
  ];
  const pay = IA.run('resumo_a_pagar', {}, items, TODAY);
  assert(pay.text.includes('2 faturas, 120,00 €') && pay.text.includes('Em atraso: 50,00 €'));
  assert(pay.text.includes('próximos 7 dias: 70,00 €') && pay.text.includes('Retidas (não pagar): 1 fatura'));
  const alerts = IA.run('ver_alertas', {}, items, TODAY);
  assert(alerts.text.includes('[GRAVE]') && !alerts.text.includes('Lida por IA'));
  assert(!pay.items && !alerts.items);
});

test('juntar o que mudou dos dois lados', () => {
  const base = [inv(1), inv(2), inv(3)];
  const ready = inv(1, { status: 'ready', okAt: 9 });
  /* validei a 1, apaguei a 2 e criei a 4; o Claude criou outra 4 */
  const r = merge(base, [ready, inv(3), inv(4, { t: 'minha' })], base.concat(inv(4, { t: 'do Claude', a: 1 })));
  assert.deepStrictEqual(
    r.items.map((x) => [x.id, x.status, x.t]),
    [
      [1, 'ready', 'A1'],
      [3, 'new', 'A3'],
      [4, 'new', 'do Claude'],
      [5, 'new', 'minha']
    ]
  );
  assert.deepStrictEqual([[...r.moved], r.clash], [[[4, 5]], 0]);
  /* a mesma fatura nos dois lados: fica a que já está guardada, e avisa */
  const both = merge(base, [ready, inv(2), inv(3)], [inv(1, { status: 'held' }), inv(2), inv(3)]);
  assert.deepStrictEqual([both.items[0].status, both.clash], ['held', 1]);
  assert.deepStrictEqual(merge(base, base, [inv(1)]).items, [inv(1)]);
});

test('MCP: versão nova, versões antigas e continuar quando o outro programa fecha', async () => {
  const folder = temp();
  const server = await startServer({ port: 0, folder });
  const port = new URL(server.url).port;
  const child = spawn(process.execPath, [path.join(__dirname, '../servidor/mcp.js')], {
    env: Object.assign({}, process.env, { VERIFICADOR_PASTA: folder, VERIFICADOR_PORTA: port })
  });
  const waiting = new Map();
  const lines = require('readline').createInterface({ input: child.stdout });
  lines.on('line', (l) => {
    const m = JSON.parse(l);
    waiting.get(m.id)(m);
  });
  let id = 0;
  const rpc = (method, params) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  const k = 'io.modelcontextprotocol/';
  const meta = (v) => ({ _meta: { [k + 'protocolVersion']: v, [k + 'clientCapabilities']: {} } });
  try {
    const old = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'x', version: '1' }
    });
    assert.strictEqual(old.result.protocolVersion, '2025-06-18');
    assert.strictEqual((await rpc('tools/list')).result.tools.length, 3);
    const found = await rpc('server/discover', meta('2026-07-28'));
    assert.deepStrictEqual([found.result.supportedVersions, found.result.resultType], [['2026-07-28'], 'complete']);
    assert.strictEqual((await rpc('server/discover', meta('2031-01-01'))).error.code, -32022);
    assert.strictEqual((await rpc('tools/call', { name: 'pagar', arguments: {} })).error.code, -32602);
    const add = (numero) =>
      rpc('tools/call', {
        name: 'adicionar_faturas',
        arguments: { faturas: [{ fornecedor: 'Água Exemplo', valor: '10,00', numero }] }
      });
    assert(!(await add('1')).result.isError);
    assert.strictEqual(server.data.state().items.length, 1);
    await server.close();
    assert(!(await add('2')).result.isError, 'fica ele com os dados');
    assert.strictEqual(JSON.parse(fs.readFileSync(folder + '/faturas.json', 'utf8')).items.length, 2);
    assert.strictEqual((await rpc('tools/call', { name: 'adicionar_faturas', arguments: {} })).result.isError, true);
  } finally {
    child.stdin.end();
    await new Promise((r) => child.on('exit', r));
  }
});
