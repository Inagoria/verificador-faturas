'use strict';
/* Estado da aplicação: o que se guarda no browser e como muda. */

const C = window.Core;
const KEY = 'verificador.v1';
const F = C.FIELDS,
  N = C.NAMES;
const inClaude = !!window.claude;
/* No telemóvel o menu fica por cima: só abre a secção atual e salta para o conteúdo. */
const narrow = () => window.matchMedia('(max-width: 760px)').matches;
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s == null ? '' : s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const today = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
const many = (n, one, more) => n + ' ' + (n === 1 ? one : more);

let store = { v: 1, items: [] };
let storageProblem = '';
let ui = {
  step: 'add',
  sub: 'file',
  open: { add: true, check: true, pay: false, data: false },
  q: '',
  field: 'all',
  sort: 'alert',
  only: 'all',
  at: 0,
  paste: '',
  file: null,
  fileName: '',
  map: {},
  report: null,
  one: {},
  recent: [],
  editing: null,
  edit: {},
  confirmWipe: false,
  copyText: '',
  note: null
};
let undo = null;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    let data = null;
    try {
      data = C.cleanStore(JSON.parse(raw));
    } catch (e) {
      /* tratado em baixo */
    }
    if (data) store = data;
    else {
      localStorage.setItem(KEY + '.estragado', raw);
      storageProblem =
        'Os dados guardados neste browser estavam estragados. Guardei-os à parte e comecei vazio: repõe uma cópia de segurança.';
    }
  } catch (e) {
    storageProblem = 'Este browser não me deixa guardar dados. O que fizeres perde-se ao fechar a página.';
  }
}
function save() {
  keepLocal();
  window.DataFile.sync();
}
function keepLocal() {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch (e) {
    storageProblem = 'Não consegui guardar neste browser. Faz já uma cópia de segurança.';
  }
}
/* Toda a alteração passa por aqui: guarda e permite anular a última. */
function change(items, message) {
  undo = store.items;
  store = { v: 1, items };
  storageProblem = '';
  save();
  ui.note = message ? { text: message, undo: true } : null;
  ui.copyText = '';
}

/* Como o ficheiro no computador lê e muda os dados. */
const dataFileHost = {
  items: () => store.items,
  load: (items) => {
    undo = store.items;
    store = { v: 1, items };
    storageProblem = '';
    keepLocal();
    ui.note = { text: 'Atualizei a partir do ficheiro no computador.', undo: true };
  },
  changed: () => render()
};

const by = (s) => store.items.filter((x) => x.status === s);
const nextId = () => store.items.reduce((m, x) => Math.max(m, x.id), 0) + 1;

const setStatus = (ids, status, message) => {
  const set = new Set(ids);
  let stamp = Date.now();
  change(
    store.items.map((x) =>
      !set.has(x.id)
        ? x
        : Object.assign({}, x, {
            status,
            okAt: status === 'ready' ? stamp++ : status === 'paid' ? x.okAt || stamp++ : 0,
            paidOn: status === 'paid' ? today() : ''
          })
    ),
    message
  );
};
function append(records) {
  let id = nextId();
  const fresh = records.map((r) => Object.assign({}, r, { id: id++, status: 'new', okAt: 0, paidOn: '' }));
  change(
    store.items.concat(fresh),
    many(fresh.length, 'fatura adicionada. Falta verificar.', 'faturas adicionadas. Falta verificar.')
  );
  return fresh;
}
const item = (id) => store.items.find((x) => x.id === id);
