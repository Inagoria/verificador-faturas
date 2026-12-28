'use strict';
/* Estado da aplicação: o que se guarda no browser e como muda. */

const C = window.Core;
const KEY = 'verificador.v1';
const F = C.FIELDS,
  N = C.NAMES;
const inClaude = !!window.claude;
/* Com o programa em servidor/, os dados ficam nele e nada das faturas fica no browser. */
const Remote = window.Remote;
const HERE = Remote ? 'neste computador' : 'neste browser';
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
  sub: 'qr',
  open: { add: true, check: true, pay: false, bank: false, costs: false, data: false },
  unit: 'month',
  period: '',
  drill: '',
  payDate: '',
  due: '',
  bank: null,
  qr: null,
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
  restoring: null,
  busy: false,
  copyText: '',
  note: null
};
let undo = null;

/* Com o programa, a chave fica nele e vault só diz se há palavra-passe.
   Cifra: vault é a chave em uso; oldVault serve só para reescrever o que ficou com a anterior. */
const Cifra = window.Cifra;
let vault = null;
let oldVault = null;
let locked = false;
let writing = Promise.resolve();

const stored = () => {
  try {
    return localStorage.getItem(KEY);
  } catch (e) {
    return null;
  }
};
/* Lê o texto (já decifrado) para a memória. Se estiver estragado, guarda o original à parte. */
function take(text, raw) {
  let data = null;
  try {
    data = C.cleanStore(JSON.parse(text));
  } catch (e) {
    /* tratado em baixo */
  }
  if (data) store = data;
  else {
    localStorage.setItem(KEY + '.estragado', raw);
    storageProblem =
      'Os dados guardados neste browser estavam estragados. Guardei-os à parte e comecei vazio: repõe uma cópia de segurança.';
  }
}
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    if (Cifra.isSealed(raw)) locked = true;
    else take(raw, raw);
  } catch (e) {
    storageProblem = 'Este browser não me deixa guardar dados. O que fizeres perde-se ao fechar a página.';
  }
}
/* ---- Cópias de segurança: só datas, nada das faturas ---- */
const COPY_KEY = KEY + '.copia';
function copyMeta() {
  try {
    const m = JSON.parse(localStorage.getItem(COPY_KEY)) || {};
    return { at: Number(m.at) || 0, since: Number(m.since) || 0, later: Number(m.later) || 0 };
  } catch (e) {
    return { at: 0, since: 0, later: 0 };
  }
}
function setCopyMeta(change) {
  try {
    localStorage.setItem(COPY_KEY, JSON.stringify(Object.assign(copyMeta(), change)));
  } catch (e) {
    /* sem onde guardar já há outro aviso */
  }
}
const copied = () => setCopyMeta({ at: Date.now(), since: 0, later: 0 });
const uncopied = () => copyMeta().since || setCopyMeta({ since: Date.now() });
const copyDue = () => !locked && window.DataFile.state.status === 'off' && C.copyDue(copyMeta(), store.items.length, Date.now());

function syncFiles() {
  window.DataFile.sync();
  window.ExcelFile.sync();
}
function save() {
  uncopied();
  keepLocal().then(syncFiles);
}
/* removing: só quando se retira a palavra-passe é que texto legível pode substituir texto cifrado. */
function keepLocal(removing) {
  if (Remote) return (writing = Remote.push());
  const text = JSON.stringify(store);
  const key = vault;
  const put = (out) => {
    try {
      localStorage.setItem(KEY, out);
    } catch (e) {
      failed();
    }
  };
  const failed = () => {
    storageProblem = 'Não consegui guardar neste browser. Faz já uma cópia de segurança.';
  };
  if (!key) {
    /* Sem cifra grava logo. Outra janela pode ter acabado de cifrar: aí não escreve por cima. */
    if (removing || !Cifra.isSealed(stored())) put(text);
    return writing;
  }
  writing = writing.then(() => Cifra.seal(key, text)).then(put, failed);
  return writing;
}

/* ---- Palavra-passe ---- */
/* As imagens das páginas de um PDF por completar ficam só em memória. */
const releaseDoc = (doc) => doc.urls.forEach((u) => URL.revokeObjectURL(u));
/* Esquece tudo o que está em memória. */
function forget() {
  if (ui.qr) ui.qr.docs.forEach(releaseDoc);
  store = { v: 1, items: [] };
  undo = null;
  vault = oldVault = null;
  Object.assign(ui, { paste: '', file: null, fileName: '', map: {}, report: null, one: {}, recent: [], edit: {} });
  Object.assign(ui, { editing: null, copyText: '', note: null, q: '', restoring: null, drill: '', bank: null, qr: null });
}
function lock() {
  forget();
  checked = new Map();
  checkedFor = null;
  ui.confirmWipe = false;
  locked = true;
}
/* O que veio do programa passa para a memória. */
function takeRemote(data) {
  locked = data.locked;
  vault = data.sealed;
  store = { v: 1, items: data.items };
  undo = null;
}
const remoteHost = {
  items: () => store.items,
  busy: () => ui.busy,
  changed: () => render(),
  failed: (why) => {
    storageProblem = 'Ainda não está guardado: ' + why;
    render();
  },
  saved: () => {
    if (!storageProblem) return;
    storageProblem = '';
    render();
  },
  lockedOutside: () => {
    lock();
    render();
  },
  /* O Claude ou outra janela mudaram os dados e aqui não havia nada por guardar. */
  outside: (data, before) => {
    const opened = locked;
    takeRemote(data);
    const old = new Set(before.map((x) => x.id));
    const fresh = opened ? [] : store.items.filter((x) => x.a && x.status === 'new' && !old.has(x.id));
    if (fresh.length)
      ui.note = {
        text: many(fresh.length, 'fatura nova lida', 'faturas novas lidas') + ' pela IA. Falta verificar.',
        next: VERIFY
      };
    else if (ui.note) ui.note = Object.assign({}, ui.note, { undo: false });
    window.ExcelFile.sync();
    render();
  },
  /* Mudou dos dois lados ao mesmo tempo. */
  joined: ({ items, moved, clash }) => {
    store = { v: 1, items };
    undo = null;
    ui.recent = ui.recent.map((id) => moved.get(id) || id);
    if (clash)
      ui.note = {
        text:
          many(clash, 'fatura foi mudada', 'faturas foram mudadas') +
          ' noutra janela ao mesmo tempo. Ficou a versão de lá: confirma.',
        bad: true
      };
    render();
  }
};
async function unlock(password) {
  if (Remote) {
    takeRemote(await Remote.order('abrir', { password }));
    return syncFiles();
  }
  const raw = stored();
  const opened = await Cifra.unlock(password, raw);
  vault = opened.vault;
  locked = false;
  take(opened.text, raw);
  syncFiles();
}
/* A partir daqui é esta chave que cifra o browser, o ficheiro e as cópias. */
function adopt(next) {
  oldVault = vault;
  vault = next;
  try {
    /* Os dados estragados que ficaram de parte também não podem continuar legíveis. */
    const broken = localStorage.getItem(KEY + '.estragado');
    if (broken && !Cifra.isSealed(broken)) Cifra.seal(next, broken).then((out) => localStorage.setItem(KEY + '.estragado', out));
  } catch (e) {
    /* keepLocal avisa que não consegue guardar */
  }
  return keepLocal();
}
/* Antes de fechar os dados à chave, tem de estar tudo guardado. */
async function saved() {
  await writing;
  if (Remote.unsaved()) throw new Error('há alterações por guardar');
}
async function protect(password) {
  if (Remote) {
    await saved();
    takeRemote(await Remote.order('proteger', { password }));
    return setCopyMeta({ at: 0, since: Date.now(), later: 0 });
  }
  await adopt(await Cifra.create(password));
  /* As cópias antigas são para apagar: falta uma nova, já cifrada. */
  setCopyMeta({ at: 0, since: Date.now(), later: 0 });
  window.DataFile.sync();
}
async function unprotect(password) {
  if (Remote) {
    await saved();
    return takeRemote(await Remote.order('retirar', { password }));
  }
  /* Confirma a palavra-passe antes de deixar tudo legível. */
  await Cifra.unlock(password, stored());
  await writing;
  oldVault = vault;
  vault = null;
  keepLocal(true);
  window.DataFile.sync();
}
/* Outra janela mudou o que está guardado. */
async function reread() {
  const raw = stored();
  if (locked) {
    if (!Cifra.isSealed(raw)) {
      locked = false;
      load();
    }
    return;
  }
  if (Cifra.isSealed(raw)) {
    try {
      take(await Cifra.open(vault, raw), raw);
      undo = null;
    } catch (e) {
      lock();
    }
    return;
  }
  if (vault) vault = oldVault = null; /* retiraram a palavra-passe */
  store = { v: 1, items: [] };
  undo = null;
  load();
}
const backup = async () => {
  if (Remote) {
    await saved();
    return Remote.copy();
  }
  const text = JSON.stringify(store);
  return vault ? Cifra.seal(vault, text) : text;
};
/* Toda a alteração passa por aqui: guarda e permite anular a última. */
/* next: [ecrã, texto] do passo seguinte, para um botão ao lado do aviso. */
function change(items, message, next) {
  undo = store.items;
  store = { v: 1, items };
  storageProblem = '';
  save();
  ui.note = message ? { text: message, undo: true, next } : null;
  ui.copyText = '';
}

const excelHost = { items: () => store.items, locked: () => locked, changed: () => render() };
/* Como o ficheiro no computador lê e muda os dados. */
const dataFileHost = {
  items: () => store.items,
  load: (items) => {
    undo = store.items;
    store = { v: 1, items };
    storageProblem = '';
    keepLocal();
    ui.note = { text: 'Atualizei a partir do ficheiro no computador.', undo: true };
    window.ExcelFile.sync();
  },
  changed: () => {
    /* O ficheiro no computador também é uma cópia. */
    if (window.DataFile.state.status === 'ok') copied();
    render();
  },
  locked: () => locked,
  vault: () => vault,
  adopt,
  /* Abre o ficheiro cifrado com a chave atual ou com a anterior. */
  open: async (text) => {
    for (const key of [vault, oldVault]) {
      if (!key) continue;
      try {
        return { text: await Cifra.open(key, text), current: key === vault };
      } catch (e) {
        /* não é desta chave */
      }
    }
    return null;
  }
};

const by = (s) => store.items.filter((x) => x.status === s);
const nextId = () => store.items.reduce((m, x) => Math.max(m, x.id), 0) + 1;

const setStatus = (ids, status, message, paidOn, next) => {
  const set = new Set(ids);
  let stamp = Date.now();
  change(
    store.items.map((x) =>
      !set.has(x.id)
        ? x
        : Object.assign({}, x, {
            status,
            okAt: status === 'ready' ? stamp++ : status === 'paid' ? x.okAt || stamp++ : 0,
            paidOn: status === 'paid' ? paidOn || today() : ''
          })
    ),
    message,
    next
  );
};
const VERIFY = ['check:one', 'Verificar agora'];
/* ---- Categorias: uma por fornecedor, copiada para cada fatura dele ---- */
const CATEGORIES = [
  'Água e energia',
  'Comunicações',
  'Informática',
  'Limpeza',
  'Material de escritório',
  'Publicidade',
  'Rendas',
  'Serviços',
  'Transportes'
];
const categories = () =>
  [...new Set(CATEGORIES.concat(store.items.map((x) => x.g || '')))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt'));
const inherit = (records) => C.inherit(records, store.items);
/* Prazo de pagamento em dias; vazio tira-o. Devolve falso se não for um número de 0 a 365. */
function setTerm(id, text) {
  const x = item(id);
  const t = text.trim();
  const p = t === '' ? undefined : Number(t);
  if (!x || (p !== undefined && !(Number.isInteger(p) && p >= 0 && p <= 365))) return false;
  if (p !== x.p)
    change(
      store.items.map((o) => {
        if (o !== x && !C.sameSupplier(o, x)) return o;
        const next = Object.assign({}, o, { p });
        if (p === undefined) delete next.p;
        return next;
      })
    );
  return true;
}
function setCategory(id, text) {
  const x = item(id);
  const typed = text.trim().replace(/\s+/g, ' ').slice(0, 60);
  /* «limpeza» e «Limpeza» são a mesma. */
  const g = categories().find((k) => C.key(k) === C.key(typed)) || typed;
  if (!x || g === (x.g || '')) return;
  change(
    store.items.map((o) => {
      if (o !== x && !C.sameSupplier(o, x)) return o;
      const next = Object.assign({}, o, { g });
      if (!g) delete next.g;
      return next;
    })
  );
}
/* Data de pagamento: existe, não é futura nem um ano a meio de ser escrito. */
const payable = (s) => !!C.parseDate(s) && s >= '2000-01-01' && s <= today();

function append(records) {
  records = inherit(records);
  let id = nextId();
  const fresh = records.map((r) => Object.assign({}, r, { id: id++, status: 'new', okAt: 0, paidOn: '' }));
  change(
    store.items.concat(fresh),
    many(fresh.length, 'fatura adicionada. Falta verificar.', 'faturas adicionadas. Falta verificar.'),
    VERIFY
  );
  return fresh;
}
/* Faturas pagas antes de usares a aplicação: ensinam os IBAN conhecidos. A data da fatura faz de ordem,
   para valer o IBAN mais recente e nunca passar à frente do que confirmaste aqui. */
function appendHistory(records) {
  records = inherit(records);
  let id = nextId();
  const old = records.map((r) =>
    Object.assign({}, r, { id: id++, status: 'paid', okAt: Math.min(Date.parse(r.d) || 1, Date.now() - 1), paidOn: '' })
  );
  change(
    store.items.concat(old),
    many(old.length, 'fatura antiga registada como paga.', 'faturas antigas registadas como pagas.') +
      ' Os IBAN delas passam a ser os conhecidos.'
  );
}
const item = (id) => store.items.find((x) => x.id === id);
