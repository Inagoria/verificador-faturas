/* Ficheiro de dados no computador (Chrome e Edge).
   O browser continua a guardar tudo; o ficheiro é uma cópia que se atualiza sozinha. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const Cifra = root.Cifra || require('./cifra.js');

  const canon = (items) => JSON.stringify(C.cleanStore({ v: 1, items }).items);

  /* O que fazer, dado o texto do ficheiro, o que ficou igual da última vez e o que está no browser. */
  function decide(fileText, synced, items) {
    if (!fileText.trim()) return { action: 'write' };
    let data = null;
    try {
      data = C.cleanStore(JSON.parse(fileText));
    } catch (e) {
      /* não é JSON */
    }
    if (!data) return { action: 'invalid' };
    const mine = canon(items);
    const theirs = JSON.stringify(data.items);
    if (mine === theirs) return { action: 'same', data };
    if (synced === null) {
      /* Acabado de ligar: só decide sozinho se um dos lados estiver vazio. */
      if (!items.length) return { action: 'load', data };
      return { action: data.items.length ? 'conflict' : 'write', data };
    }
    if (theirs === synced) {
      /* O browser ficou vazio de repente: não apaga o ficheiro sem perguntar. */
      if (!items.length && data.items.length > 1) return { action: 'conflict', data };
      return { action: 'write', data };
    }
    return { action: mine === synced ? 'load' : 'conflict', data };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { decide, canon };
    return;
  }

  const supported = typeof root.showSaveFilePicker === 'function' && root.self === root.top;
  const TYPES = [{ description: 'Dados do verificador', accept: { 'application/json': ['.json'] } }];
  /* off, ok, locked (falta autorizar), password (cifrado com outra chave), conflict, invalid, error */
  const state = { supported, status: 'off', name: '', at: '' };
  let link = null;
  let host = null;
  let queue = Promise.resolve();

  /* O browser só guarda a ligação a um ficheiro no IndexedDB. «data» é este; «excel» é o de excelfile.js. */
  function db(mode, run) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('verificador', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('link');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('link', mode);
        const request = run(tx.objectStore('link'));
        tx.oncomplete = () => {
          open.result.close();
          resolve(request.result);
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  }
  const links = {
    get: async (key) => {
      try {
        return await db('readonly', (s) => s.get(key));
      } catch (e) {
        return null; /* fica a que está em memória */
      }
    },
    put: async (key, value) => {
      try {
        await db('readwrite', (s) => (value ? s.put(value, key) : s.delete(key)));
      } catch (e) {
        /* a ligação dura só até fechar a página */
      }
    }
  };
  const remember = () => links.put('data', link);
  const recall = async () => {
    link = (await links.get('data')) || link;
  };

  function set(status) {
    state.status = status;
    state.name = link ? link.name : '';
    if (status === 'ok') state.at = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    host.changed();
  }

  /* Do último acerto guarda-se só a impressão digital, nunca as faturas. Devolve o lado que não mudou. */
  async function unchanged(text, items) {
    if (link.synced === null) return null;
    let theirs = '';
    try {
      theirs = canon(JSON.parse(text).items);
    } catch (e) {
      /* não é um ficheiro nosso: decide() trata disso */
    }
    for (const side of [theirs, canon(items)]) if (side && (await Cifra.digest(side)) === link.synced) return side;
    return '';
  }
  async function write(items) {
    const key = host.vault();
    const text = JSON.stringify({ v: 1, items });
    const sealed = key ? await Cifra.seal(key, text) : text;
    const out = await link.handle.createWritable();
    await out.write(sealed);
    await out.close();
  }

  /* prefer: 'file' ou 'browser', para resolver um conflito. */
  async function run(prefer) {
    await recall();
    if (!link || host.locked()) return;
    try {
      if ((await link.handle.queryPermission({ mode: 'readwrite' })) !== 'granted') return set('locked');
      let text = await (await link.handle.getFile()).text();
      /* stale: o ficheiro não está cifrado como devia (ou está e já não devia). */
      let stale = false;
      if (Cifra.isSealed(text)) {
        const opened = await host.open(text);
        if (!opened) return set(Cifra.sameKey(host.vault(), text) ? 'invalid' : 'password');
        text = opened.text;
        stale = !opened.current;
      } else stale = !!host.vault() && !!text.trim();
      const known = await unchanged(text, host.items());
      if (host.locked()) return;
      const items = host.items();
      const result = decide(text, known, items);
      let action = result.action;
      if (action === 'conflict' && prefer) action = prefer === 'file' ? 'load' : 'write';
      if (action === 'invalid' || action === 'conflict') return set(action);
      const next = action === 'write' ? items : result.data.items;
      if (action === 'load') host.load(next);
      if (action === 'write' || stale) await write(next);
      link.synced = await Cifra.digest(canon(next));
      await remember();
      set('ok');
    } catch (e) {
      set('error');
    }
  }
  /* A palavra-passe do ficheiro passa a ser a da aplicação. Falha se estiver errada. */
  async function unlockFile(password) {
    const text = await (await link.handle.getFile()).text();
    const opened = await Cifra.unlock(password, text);
    await host.adopt(opened.vault);
    return sync();
  }
  /* Uma leitura ou escrita de cada vez, também entre janelas abertas. */
  function sync(prefer) {
    if (!supported || !host) return queue;
    const job = () => (navigator.locks ? navigator.locks.request('verificador-ficheiro', () => run(prefer)) : run(prefer));
    queue = queue.then(job, job);
    return queue;
  }

  async function connect(create) {
    let handle;
    try {
      handle = create
        ? await root.showSaveFilePicker({ suggestedName: 'faturas.json', types: TYPES })
        : (await root.showOpenFilePicker({ types: TYPES }))[0];
      if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
    } catch (e) {
      return; /* cancelado */
    }
    link = { handle, name: handle.name, synced: null };
    await remember();
    return sync();
  }
  async function authorize() {
    try {
      await link.handle.requestPermission({ mode: 'readwrite' });
    } catch (e) {
      /* recusado: continua por autorizar */
    }
    return sync();
  }
  async function disconnect() {
    link = null;
    state.status = 'off';
    state.name = '';
    /* Sem redesenhar aqui: quem chama já o faz, e um segundo desenho atrasado engolia um ficheiro acabado de escolher. */
    await remember();
  }
  function start(callbacks) {
    host = callbacks;
    return sync();
  }

  root.DataFile = { supported, links, state, start, sync, connect, authorize, disconnect, unlockFile };
})(this);
