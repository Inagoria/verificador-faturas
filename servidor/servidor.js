/* O programa que serve a aplicação e guarda os dados. Só responde a este computador (127.0.0.1). */
'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { openData, localDay } = require('./dados.js');
const IA = require('./ia.js');

const ROOT = path.join(__dirname, '..');
const HOST = '127.0.0.1';
const PORT = 4820;
const LIMIT = 30 * 1024 * 1024;
const settings = (env = process.env) => ({
  port: Number(env.VERIFICADOR_PORTA) || PORT,
  folder: path.resolve(env.VERIFICADOR_PASTA || path.join(os.homedir(), 'Verificador de Faturas'))
});
const address = (port) => 'http://' + HOST + ':' + port;

/* Só estes ficheiros saem daqui: nada de servidor/, testes ou ficheiros escondidos. */
const PUBLIC = /^\/(?:[\w-]+\.(?:js|css|csv|pdf)|(?:lib|fonts)\/[\w.-]+)$/;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf'
};
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  /* A página só fala com este programa e não pode ser metida dentro de outra. */
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
};
const CODES = { TRANCADO: 423, ANTIGO: 409, INVALIDO: 400, ERRADA: 403 };

async function body(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > LIMIT) throw Object.assign(new Error('Demasiado grande.'), { code: 'INVALIDO' });
    parts.push(part);
  }
  try {
    const data = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    if (data && typeof data === 'object') return data;
  } catch (e) {
    /* tratado em baixo */
  }
  throw Object.assign(new Error('Pedido inválido.'), { code: 'INVALIDO' });
}

/* Falha com EADDRINUSE se a porta já estiver ocupada. */
async function startServer({ port, folder }) {
  const server = http.createServer();
  /* Primeiro fica com a porta: assim nunca há dois programas a escrever na mesma pasta. */
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, resolve);
  });
  const here = HOST + ':' + server.address().port;
  let data;
  try {
    data = await openData(folder);
  } catch (e) {
    server.close();
    throw e;
  }
  let usedByAi = '';

  const state = () => data.state();
  const password = (b) => (typeof b.password === 'string' ? b.password : '');
  const then = (job) => async (b) => {
    await job(b);
    return state();
  };
  const API = {
    'GET /api/estado': (b, url) =>
      Object.assign({ usedByAi }, url.searchParams.get('rev') === state().rev ? { rev: state().rev, same: true } : state()),
    'GET /api/info': () => ({
      app: 'verificador',
      folder: data.folder,
      copies: data.copies,
      usedByAi,
      node: process.execPath,
      mcp: path.join(__dirname, 'mcp.js')
    }),
    'GET /api/copia': async () => ({ text: await data.text() }),
    'PUT /api/faturas': async (b) => {
      try {
        await data.put(b.rev, b.items);
      } catch (e) {
        if (e.code === 'ANTIGO') e.extra = state();
        throw e;
      }
      return { rev: state().rev };
    },
    'POST /api/abrir': then((b) => data.unlock(password(b))),
    'POST /api/trancar': then(() => data.lock()),
    'POST /api/proteger': then((b) => data.protect(password(b))),
    'POST /api/retirar': then((b) => data.unprotect(password(b))),
    'POST /api/apagar': then(() => data.wipe()),
    'POST /api/ia': async (b) => {
      if (!IA.has(b.name)) throw Object.assign(new Error('Ferramenta desconhecida.'), { code: 'INVALIDO' });
      const out = await data.use((items) => IA.run(b.name, b.args, items, localDay()));
      usedByAi = new Date().toISOString();
      return { text: out.text };
    }
  };

  const send = (res, status, type, content) => {
    res.writeHead(status, Object.assign({ 'Content-Type': type }, HEADERS));
    res.end(content);
  };
  const json = (res, status, value) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(value));

  async function answer(req, res) {
    const url = new URL(req.url, 'http://' + here);
    /* Um site aberto no browser pode tentar chegar aqui, até com um nome que aponte para 127.0.0.1. */
    if (req.headers.host === here.replace(HOST, 'localhost') && req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      res.writeHead(302, { Location: 'http://' + here + '/' });
      return res.end();
    }
    if (req.headers.host !== here || (req.headers.origin && req.headers.origin !== 'http://' + here))
      return json(res, 403, { error: 'Origem recusada.' });
    if (url.pathname.startsWith('/api/')) {
      /* Outro site não consegue juntar este cabeçalho sem autorização, que nunca é dada. */
      if (req.headers['x-verificador'] !== '1') return json(res, 403, { error: 'Origem recusada.' });
      const name = req.method + ' ' + url.pathname;
      if (!Object.prototype.hasOwnProperty.call(API, name)) return json(res, 404, { error: 'Não existe.' });
      return json(res, 200, await API[name](req.method === 'GET' ? {} : await body(req), url));
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Não existe.' });
    if (url.pathname === '/' || url.pathname === '/index.html') {
      const page = await fs.readFile(path.join(ROOT, 'index.html'), 'utf8');
      return send(res, 200, TYPES['.html'], page.replace('</title>', '</title>\n<meta name="verificador-servidor" content="1">'));
    }
    if (!PUBLIC.test(url.pathname)) return json(res, 404, { error: 'Não existe.' });
    try {
      const file = await fs.readFile(path.join(ROOT, url.pathname));
      send(res, 200, TYPES[path.extname(url.pathname)] || 'text/plain; charset=utf-8', file);
    } catch (e) {
      json(res, 404, { error: 'Não existe.' });
    }
  }
  server.on('request', (req, res) => {
    answer(req, res).catch((e) => {
      if (res.headersSent) return res.destroy();
      if (!CODES[e.code]) console.error(e);
      json(
        res,
        CODES[e.code] || 500,
        Object.assign({ error: CODES[e.code] ? e.message : 'Não consegui guardar: ' + e.message }, e.extra)
      );
    });
  });
  return {
    url: 'http://' + here,
    data,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      })
  };
}

/* Pedido a um programa que já esteja aberto (de mcp.js e iniciar.js). */
function ask(port, method, where, value) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: HOST,
        port,
        method,
        path: where,
        headers: { 'X-Verificador': '1', 'Content-Type': 'application/json' },
        timeout: 30000
      },
      (res) => {
        const parts = [];
        res.on('data', (p) => parts.push(p));
        res.on('error', reject);
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(parts).toString('utf8')) });
          } catch (e) {
            resolve({ status: res.statusCode, data: {} });
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('O programa não respondeu.')));
    req.on('error', reject);
    req.end(value ? JSON.stringify(value) : undefined);
  });
}
/* Fica com a porta, ou confirma que quem lá está é este programa com a mesma pasta. Devolve o servidor, ou null. */
async function startOrFind(options) {
  let data = null;
  /* O outro pode estar a fechar neste instante: tenta mais do que uma vez. */
  for (let k = 0; k < 4 && !data; k++) {
    try {
      return await startServer(options);
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
    }
    data = await ask(options.port, 'GET', '/api/info').then(
      (r) => r.data,
      () => null
    );
    if (!data) await new Promise((r) => setTimeout(r, 200));
  }
  if (!data || data.app !== 'verificador')
    throw new Error('A porta ' + options.port + ' está ocupada por outro programa. Escolhe outra em VERIFICADOR_PORTA.');
  if (data.folder !== options.folder) throw new Error('Já está aberto com outra pasta: ' + data.folder + '.');
  return null;
}

module.exports = { settings, address, startServer, startOrFind, ask };
