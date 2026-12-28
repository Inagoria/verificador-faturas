/* Os dados no disco: um ficheiro, uma cópia por dia e um só sítio a escrever. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const C = require('../core.js');
const Cifra = require('../cifra.js');

const KEEP = 30; /* cópias diárias */
const COPY = /^faturas-\d{4}-\d\d-\d\d\.json$/;
const fail = (code, message) => Object.assign(new Error(message), { code });
const localDay = (d = new Date()) =>
  d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

async function openData(folder) {
  const file = path.join(folder, 'faturas.json');
  const copies = path.join(folder, 'copias');
  await fs.mkdir(copies, { recursive: true, mode: 0o700 });

  /* A revisão muda também entre arranques, para uma página antiga nunca parecer atual. */
  const boot = Date.now().toString(36);
  let count = 0;
  let items = [];
  let vault = null; /* chave em uso */
  let locked = false;
  let queue = Promise.resolve();
  const rev = () => boot + '-' + count;

  const readFile = async (name) => {
    try {
      return await fs.readFile(name, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return '';
      throw e;
    }
  };
  /* Escreve à parte e troca no fim: um corte de luz não deixa um ficheiro a meio. */
  async function replace(name, text) {
    const temp = name + '.novo';
    const out = await fs.open(temp, 'w', 0o600);
    try {
      await out.writeFile(text);
      await out.sync();
    } finally {
      await out.close();
    }
    await fs.rename(temp, name);
  }
  function parse(text) {
    let data = null;
    try {
      data = C.cleanStore(JSON.parse(text));
    } catch (e) {
      /* tratado em baixo */
    }
    if (!data)
      throw fail(
        'ESTRAGADO',
        'O ficheiro ' + file + ' está estragado. Não lhe mexi. Troca-o por uma cópia da pasta ' + copies + '.'
      );
    return data.items;
  }
  const copyNames = async () => (await fs.readdir(copies)).filter((n) => COPY.test(n)).sort();
  /* Antes da primeira alteração do dia, guarda como estava. */
  async function dailyCopy() {
    const name = 'faturas-' + localDay() + '.json';
    const names = await copyNames();
    if (names.includes(name)) return;
    const now = await readFile(file);
    if (!now) return;
    await replace(path.join(copies, name), now);
    for (const old of names.concat(name).slice(0, -KEEP)) await fs.unlink(path.join(copies, old));
  }
  async function write(next, key) {
    await dailyCopy();
    const text = JSON.stringify({ v: 1, items: next });
    await replace(file, key ? await Cifra.seal(key, text) : text);
    items = next;
    vault = key;
    locked = false;
    count++;
  }
  const oneAtATime = (job) => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };
  const needOpen = () => {
    if (locked) throw fail('TRANCADO', 'As faturas estão protegidas com palavra-passe.');
  };

  const first = await readFile(file);
  if (Cifra.isSealed(first)) locked = true;
  else if (first.trim()) items = parse(first);

  return {
    folder,
    copies,
    state: () => ({ rev: rev(), locked, sealed: locked || !!vault, items: locked ? [] : items }),
    /* Só aceita se quem escreve partiu da versão atual. */
    put: (from, next) =>
      oneAtATime(async () => {
        needOpen();
        if (from !== rev()) throw fail('ANTIGO', 'Os dados mudaram entretanto.');
        const data = C.cleanStore({ v: 1, items: next });
        if (!data) throw fail('INVALIDO', 'Dados inválidos.');
        await write(data.items, vault);
      }),
    /* make(faturas) devolve { items } se houver alterações a guardar. */
    use: (make) =>
      oneAtATime(async () => {
        needOpen();
        const out = make(items);
        if (out.items) await write(C.cleanStore({ v: 1, items: out.items }).items, vault);
        return out;
      }),
    unlock: (password) =>
      oneAtATime(async () => {
        if (!locked) return;
        let opened;
        try {
          opened = await Cifra.unlock(password, await readFile(file));
        } catch (e) {
          throw fail('ERRADA', 'Palavra-passe errada.');
        }
        items = parse(opened.text);
        vault = opened.vault;
        locked = false;
        count++;
      }),
    lock: () =>
      oneAtATime(async () => {
        if (!vault) return;
        items = [];
        vault = null;
        locked = true;
        count++;
      }),
    protect: (password) =>
      oneAtATime(async () => {
        needOpen();
        if (vault || password.length < 8) throw fail('INVALIDO', 'Não dá para proteger com esta palavra-passe.');
        const key = await Cifra.create(password);
        await write(items, key);
        /* As cópias diárias também deixam de ser legíveis. */
        for (const n of await copyNames()) {
          const name = path.join(copies, n);
          const text = await readFile(name);
          if (!Cifra.isSealed(text)) await replace(name, await Cifra.seal(key, text));
        }
      }),
    unprotect: (password) =>
      oneAtATime(async () => {
        needOpen();
        try {
          await Cifra.unlock(password, await readFile(file));
        } catch (e) {
          throw fail('ERRADA', 'Palavra-passe errada.');
        }
        await write(items, null);
      }),
    /* Recomeça sem palavra-passe. As cópias diárias ficam. */
    wipe: () => oneAtATime(() => write([], null)),
    text: () => readFile(file)
  };
}

module.exports = { openData, localDay };
