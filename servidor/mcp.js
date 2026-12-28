/* Liga uma IA (o Claude, por exemplo) ao Verificador, pelo protocolo MCP: uma mensagem JSON por linha.
   Aceita a versão de 2026, em que cada pedido diz a sua versão, e as anteriores, que começam por «initialize». */
'use strict';
const readline = require('node:readline');
const { settings, address, startOrFind, ask } = require('./servidor.js');
const IA = require('./ia.js');

const MODERN = '2026-07-28';
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const META = 'io.modelcontextprotocol/';
const options = settings();
const url = address(options.port);
const INFO = { name: 'verificador-faturas', title: 'Verificador de Faturas', version: require('../manifest.json').version };
const ABOUT = {
  capabilities: { tools: {} },
  instructions:
    'Verificador de Faturas: confere faturas de fornecedores antes do pagamento. Podes adicionar faturas por verificar e ver alertas e totais. ' +
    'Validar, pagar, corrigir e apagar só a pessoa faz, na aplicação, em ' +
    url +
    ' (abre no browser deste computador).'
};
/* A saída normal é só para o protocolo. */
console.log = console.error;
const send = (message) => process.stdout.write(JSON.stringify(Object.assign({ jsonrpc: '2.0' }, message)) + '\n');
const problem = (code, message, data) => Object.assign(new Error(message), { rpc: { code, message, data } });

/* Quem tem os dados é um só programa: o que já estiver aberto, ou este. */
let server = null;
let starting = null;
const ready = () => {
  if (server) return Promise.resolve();
  starting =
    starting ||
    startOrFind(options)
      .then((s) => (server = s))
      .finally(() => (starting = null));
  return starting;
};

async function call(params) {
  const { name, arguments: args } = params || {};
  if (typeof name !== 'string' || !IA.has(name)) throw problem(-32602, 'Ferramenta desconhecida: ' + name);
  let text;
  let isError = true;
  try {
    await ready();
    const { status, data } = await ask(options.port, 'POST', '/api/ia', { name, args: args || {} });
    isError = status !== 200;
    text =
      status === 423
        ? 'As faturas estão protegidas. Pede à pessoa para abrir ' +
          url +
          ' e escrever lá a palavra-passe (nunca aqui na conversa).'
        : isError
          ? data.error || 'O Verificador deu erro.'
          : data.text + (name === 'adicionar_faturas' ? '\nAplicação: ' + url : '');
  } catch (e) {
    text = 'Não consegui falar com o Verificador: ' + e.message;
  }
  return Object.assign({ content: [{ type: 'text', text }] }, isError ? { isError } : {});
}

async function answer(method, params) {
  const meta = (params && params._meta) || {};
  const modern = meta[META + 'protocolVersion'] !== undefined;
  const done = (result, cache) =>
    modern
      ? Object.assign(result, { resultType: 'complete' }, cache ? { ttlMs: 0, cacheScope: 'private' } : {}, {
          _meta: { [META + 'serverInfo']: INFO }
        })
      : result;
  if (modern) {
    const requested = meta[META + 'protocolVersion'];
    if (requested !== MODERN)
      throw problem(-32022, 'Unsupported protocol version: ' + requested, { supported: [MODERN], requested });
    const caps = meta[META + 'clientCapabilities'];
    if (!caps || typeof caps !== 'object') throw problem(-32602, 'Invalid _meta envelope: missing clientCapabilities');
    if (method === 'server/discover') return done(Object.assign({ supportedVersions: [MODERN] }, ABOUT), true);
  } else if (method === 'initialize') {
    const wanted = params && params.protocolVersion;
    return Object.assign({ protocolVersion: LEGACY.includes(wanted) ? wanted : LEGACY[0], serverInfo: INFO }, ABOUT);
  } else if (method === 'ping') return {};
  if (method === 'tools/list') return done({ tools: IA.TOOLS }, true);
  if (method === 'tools/call') return done(await call(params));
  throw problem(-32601, 'Method not found');
}

async function receive(line) {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch (e) {
    return send({ id: null, error: { code: -32700, message: 'Parse error' } });
  }
  /* Notificações e respostas não levam resposta. */
  if (!message || typeof message.method !== 'string' || message.id === undefined || message.id === null) return;
  try {
    send({ id: message.id, result: await answer(message.method, message.params) });
  } catch (e) {
    send({ id: message.id, error: e.rpc || { code: -32603, message: 'Internal error' } });
    if (!e.rpc) console.error(e);
  }
}

/* A IA fechou: acaba os pedidos a meio e sai. */
const open = new Set();
readline
  .createInterface({ input: process.stdin })
  .on('line', (line) => {
    const job = receive(line).finally(() => open.delete(job));
    open.add(job);
  })
  .on('close', async () => {
    await Promise.allSettled([...open]);
    process.exit(0);
  });
/* Abre já, para a aplicação estar disponível enquanto o Claude estiver aberto. */
ready().catch((e) => console.error(e.message));
