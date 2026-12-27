'use strict';
/* O que acontece quando se carrega, escreve ou larga um ficheiro. */

/* ---- Ações ---- */
function go(step, sub) {
  Object.assign(ui, {
    step,
    sub,
    q: '',
    field: 'all',
    sort: 'alert',
    only: 'all',
    at: 0,
    map: {},
    note: null,
    copyText: '',
    editing: null,
    confirmWipe: false,
    report: null
  });
  ui.open[step] = true;
  if (narrow()) ui.open = { [step]: true };
  window.scrollTo(0, 0);
  ui.jump = narrow();
}
async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    ui.note = { text: done };
    ui.copyText = '';
  } catch (e) {
    ui.copyText = text;
    ui.note = { text: 'Seleciona o texto abaixo e copia.' };
  }
  render();
}
/* Uma célula que comece por = + - @ seria lida pelo Excel como fórmula. */
const safe = (s) => (/^[=+\-@\t]/.test(s) && C.parseAmount(s) === null ? "'" + s : s);
const tsv = (list) =>
  [['Fornecedor', 'NIF', 'Fatura', 'Data', 'Valor', 'IBAN'].join('\t')]
    .concat(
      list.map((x) => F.map((k) => safe(k === 'c' ? C.euros(x.c) : String(val(x, k) || '').replace(/[\t\r\n]/g, ' '))).join('\t'))
    )
    .join('\n');
const backup = () => JSON.stringify(store);

const ACTIONS = {
  toggle: (id) => {
    ui.open[id] = !ui.open[id];
  },
  go: (arg) => go(...arg.split(':')),
  see: (id) => {
    const x = item(+id);
    go('check', 'one');
    ui.at = Math.max(
      0,
      by('new').findIndex((o) => o.id === x.id)
    );
  },
  prev: () => {
    ui.at--;
    ui.editing = null;
    ui.note = null;
  },
  next: () => {
    ui.at++;
    ui.editing = null;
    ui.note = null;
  },
  ok: (id) => setStatus([+id], 'ready', who(item(+id)) + ' passou para pronto a pagar.'),
  hold: (id) => setStatus([+id], 'held', who(item(+id)) + ' ficou retida.'),
  back: (id) => setStatus([+id], 'new', who(item(+id)) + ' voltou para verificar.'),
  pay: (id) => setStatus([+id], 'paid', who(item(+id)) + ' ficou registada como paga.'),
  'pay-all': () => {
    const ids = filtered(by('ready')).map((x) => x.id);
    setStatus(ids, 'paid', many(ids.length, 'fatura registada como paga.', 'faturas registadas como pagas.'));
  },
  'ok-clean': () => {
    const ids = filtered(by('new'))
      .filter((x) => !level(x))
      .map((x) => x.id);
    setStatus(ids, 'ready', many(ids.length, 'fatura passou', 'faturas passaram') + ' para pronto a pagar.');
  },
  remove: (id) =>
    change(
      store.items.filter((x) => x.id !== +id),
      who(item(+id)) + ' foi apagada.'
    ),
  edit: (id) => {
    const x = item(+id);
    ui.editing = x.id;
    ui.edit = {};
    F.forEach((k) => {
      ui.edit[k] = val(x, k) || '';
    });
  },
  'cancel-edit': () => {
    ui.editing = null;
  },
  'save-edit': (id) => {
    const j = C.judge(ui.edit);
    if (j.bad.length) {
      ui.note = { text: 'Não guardei: ' + j.bad.join(', ') + '.', bad: true };
      return;
    }
    ui.editing = null;
    change(
      store.items.map((x) => (x.id === +id ? Object.assign({}, x, j.rec) : x)),
      'Correção guardada.'
    );
  },
  'add-one': () => {
    const j = C.judge(ui.one);
    if (j.bad.length) {
      ui.note = { text: 'Não adicionei: ' + j.bad.join(', ') + '.', bad: true };
      return;
    }
    const [x] = append([j.rec]);
    ui.recent = [x.id].concat(ui.recent).slice(0, 5);
    ui.one = {};
  },
  'add-rows': () => {
    const p = parsed();
    const report = { sub: ui.sub, data: makeReport(p, true) };
    append(p.rows.filter(takes).map((r) => r.judged.rec));
    Object.assign(ui, { paste: '', file: null, fileName: '', map: {}, report });
  },
  'example-file': () => {
    Object.assign(ui, { file: C.splitText(EXAMPLE_FILE), fileName: 'exemplo.csv', map: {}, report: null, note: null });
  },
  'example-data': () => {
    change(exampleStore().items, 'Exemplo carregado: faturas inventadas.');
  },
  'copy-list': () => {
    copy(tsv(filtered(by(ui.sub))), 'Lista copiada. Cola no Excel.');
  },
  'copy-backup': () => {
    copy(backup(), 'Cópia copiada. Guarda-a num ficheiro de texto.');
  },
  download: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([backup()], { type: 'application/json' }));
    a.download = 'faturas-' + today() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  wipe: () => {
    ui.confirmWipe = true;
  },
  'wipe-no': () => {
    ui.confirmWipe = false;
  },
  'file-create': () => {
    window.DataFile.connect(true);
  },
  'file-open': () => {
    window.DataFile.connect(false);
  },
  'file-authorize': () => {
    window.DataFile.authorize();
  },
  'file-off': () => {
    window.DataFile.disconnect();
  },
  'file-retry': () => {
    window.DataFile.sync();
  },
  'file-use-file': () => {
    window.DataFile.sync('file');
  },
  'file-use-browser': () => {
    window.DataFile.sync('browser');
  },
  'wipe-yes': () => {
    /* Primeiro desliga, para o ficheiro ficar como estava. */
    window.DataFile.disconnect();
    ui.confirmWipe = false;
    ui.recent = [];
    ui.report = null;
    change([], 'Apagado.');
  },
  undo: () => {
    if (!undo) return;
    store = { v: 1, items: undo };
    undo = null;
    save();
    ui.note = { text: 'Anulado.' };
  }
};

async function readFile(file) {
  if (!file) return;
  ui.note = null;
  ui.report = null;
  ui.map = {};
  ui.file = null;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('O ficheiro tem mais de 10 MB.');
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf.slice(0, 4));
    if (head[0] === 0x50 && head[1] === 0x4b) ui.file = await window.readXlsx(buf);
    else if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error('É um Excel antigo (.xls). Guarda-o como .xlsx.');
    else {
      let text;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
      } catch (e) {
        text = new TextDecoder('windows-1252').decode(buf);
      }
      ui.file = C.splitText(text);
    }
    ui.fileName = file.name;
    if (!C.readTable(ui.file).rows.length) {
      ui.file = null;
      throw new Error('O ficheiro não tem linhas de faturas.');
    }
  } catch (e) {
    ui.note = { text: 'Não consegui ler o ficheiro. ' + ((e && e.message) || ''), bad: true };
  }
  render();
}
async function restore(file) {
  if (!file) return;
  let data = null;
  try {
    data = C.cleanStore(JSON.parse(await file.text()));
  } catch (e) {
    /* tratado em baixo */
  }
  if (data) change(data.items, 'Cópia reposta: ' + many(data.items.length, 'fatura', 'faturas') + '.');
  else ui.note = { text: 'Esse ficheiro não é uma cópia desta aplicação. Não mudei nada.', bad: true };
  render();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  ACTIONS[b.dataset.act](b.dataset.arg);
  render();
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.form) {
    (t.dataset.form === 'one-' ? ui.one : ui.edit)[t.dataset.k] = t.value;
    return;
  }
  if (t.id === 'q') {
    ui.q = t.value;
    ui.at = 0;
  } else if (t.id === 'paste') {
    ui.paste = t.value;
    ui.map = {};
    ui.report = null;
    ui.note = null;
  } else return;
  render();
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'file') {
    readFile(t.files[0]);
    return;
  }
  if (t.id === 'restore') {
    restore(t.files[0]);
    return;
  }
  if (t.dataset.map) ui.map[t.dataset.map] = Number(t.value);
  else if (t.id === 'sort' || t.id === 'only' || t.id === 'field') {
    ui[t.id] = t.value;
    ui.at = 0;
  } else return;
  render();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.dataset.form === 'one-') {
    ACTIONS['add-one']();
    render();
    $('one-f').focus();
  } else if (e.target.dataset.form === 'edit-') {
    ACTIONS['save-edit'](ui.editing);
    render();
  }
});
for (const type of ['dragover', 'dragleave', 'drop']) {
  document.addEventListener(type, (e) => {
    /* Só para ficheiros: arrastar texto para as caixas continua a funcionar. */
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
    const drop = e.target.closest && e.target.closest('#drop');
    if (type !== 'dragleave') e.preventDefault();
    if (!drop) return;
    drop.classList.toggle('over', type === 'dragover');
    if (type === 'drop') readFile(e.dataTransfer.files[0]);
  });
}
/* Outra janela aberta na mesma aplicação mudou os dados. */
window.addEventListener('storage', (e) => {
  if (e.key === KEY) {
    store = { v: 1, items: [] };
    undo = null;
    load();
    render();
  }
});

function start(saved) {
  if (saved && saved.sub && TITLES[saved.sub]) ui = Object.assign(ui, saved);
  load();
  render();
  window.DataFile.start(dataFileHost);
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ui);
if (hot && hot.ready) hot.ready(start);
else start(hot && hot.data);
