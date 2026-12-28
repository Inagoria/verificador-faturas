'use strict';
/* O que acontece quando se carrega, escreve ou larga um ficheiro. */

/* ---- Ações ---- */
function go(step, sub) {
  Object.assign(ui, {
    step,
    sub,
    q: '',
    field: 'all',
    sort: sub === 'ready' ? 'due' : 'alert',
    due: '',
    only: 'all',
    at: 0,
    map: {},
    note: null,
    copyText: '',
    editing: null,
    confirmWipe: false,
    report: null,
    drill: '',
    payDate: ''
  });
  ui.open[step] = true;
  ui.menu = false;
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
const secret = (id) => ($(id) ? $(id).value : '');
/* Derivar a chave demora um instante: entretanto o botão fica parado. */
async function slowly(job, ids, wrong) {
  if (ui.busy) return;
  ui.busy = true;
  ui.note = null;
  render();
  try {
    await job();
    ids.forEach((id) => $(id) && ($(id).value = ''));
  } catch (e) {
    ui.note = { text: wrong, bad: true };
  }
  ui.busy = false;
  render();
}
const restored = (items) => {
  change(items, 'Cópia reposta: ' + many(items.length, 'fatura', 'faturas') + '.');
  setCopyMeta({ since: 0 });
};
function parseCopy(text) {
  try {
    return C.cleanStore(JSON.parse(text));
  } catch (e) {
    return null;
  }
}
const notACopy = () => {
  ui.note = { text: 'Esse ficheiro não é uma cópia desta aplicação. Não mudei nada.', bad: true };
};

function addRows(put) {
  const p = parsed();
  const report = { sub: ui.sub, data: makeReport(p, true) };
  put(p.rows.filter(takes).map((r) => r.judged.rec));
  Object.assign(ui, { paste: '', file: null, fileName: '', map: {}, report });
}

/* A data escolhida na lista a pagar, ou null (com aviso) se não servir. */
function payDay() {
  const day = ui.payDate || today();
  if (payable(day)) return day;
  ui.note = { text: 'A data de pagamento não existe ou é futura. Não mudei nada.', bad: true };
  return null;
}
function saveFile(data, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* add: append (por verificar) ou appendHistory (antigas, já pagas). */
function addScanned(add) {
  const rows = ui.qr.rows;
  /* O nome escrito numa vale para as outras do mesmo NIF. */
  for (const r of rows) if (!r.text.f.trim()) r.text.f = (rows.find((o) => o.text.n === r.text.n && o.text.f.trim()) || r).text.f;
  const judged = rows.map((r) => ({ r, j: C.judge(r.text) }));
  const good = judged.filter(({ j }) => !j.bad.length);
  const fresh = good.filter(({ j }) => !store.items.some((o) => C.sameRecord(o, j.rec)));
  if (fresh.length) add(fresh.map(({ r, j }) => (r.buyer ? Object.assign({}, j.rec, { b: r.buyer }) : j.rec)));
  const left = rows.length - good.length,
    known = good.length - fresh.length;
  ui.qr.rows = rows.filter((r) => !good.some((g) => g.r === r));
  ui.qr.errors = [];
  const text = [
    fresh.length ? ui.note.text : '',
    known ? many(known, 'já estava registada.', 'já estavam registadas.') : '',
    left ? 'Falta o nome do fornecedor em ' + left + '.' : ''
  ];
  ui.note = {
    text: text.filter(Boolean).join(' '),
    undo: !!fresh.length,
    next: fresh.length && add === append ? VERIFY : undefined,
    bad: !fresh.length && !!left
  };
}
function addRead(add) {
  const doc = ui.qr.docs[0];
  const j = C.judge(doc.text);
  if (j.bad.length) {
    ui.note = { text: 'Não adicionei: ' + j.bad.join(', ') + '.', bad: true };
    return;
  }
  if (store.items.some((o) => C.sameRecord(o, j.rec))) ui.note = { text: 'Esta fatura já estava registada.' };
  else {
    const l = Capture.learn(doc, doc.text);
    add([Object.assign({}, j.rec, l ? { l } : {}, doc.buyer ? { b: doc.buyer } : {})]);
  }
  dropDoc(doc);
  ui.qr.errors = [];
}
const TO_PAY = ['pay:ready', 'Ver a lista a pagar'];
const ACTIONS = {
  menu: () => {
    ui.menu = !ui.menu;
  },
  toggle: (id) => {
    ui.open[id] = !ui.open[id];
  },
  go: (arg) => go(...arg.split(':')),
  see: (id) => {
    go('check', 'one');
    ui.stay = +id;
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
  ok: (id) =>
    setStatus([+id], 'ready', who(item(+id)) + ' passou para pronto a pagar.', '', by('new').length === 1 ? TO_PAY : undefined),
  hold: (id) => setStatus([+id], 'held', who(item(+id)) + ' ficou retida.'),
  back: (id) => setStatus([+id], 'new', who(item(+id)) + ' voltou para verificar.'),
  pay: (id) => {
    const day = payDay();
    if (day) setStatus([+id], 'paid', who(item(+id)) + ' ficou registada como paga em ' + C.showDate(day) + '.', day);
  },
  'pay-all': () => {
    const day = payDay();
    if (!day) return;
    const ids = filtered(by('ready')).map((x) => x.id);
    setStatus(
      ids,
      'paid',
      many(ids.length, 'fatura registada como paga', 'faturas registadas como pagas') + ' em ' + C.showDate(day) + '.',
      day
    );
  },
  due: (bucket) => {
    ui.due = ui.due === bucket ? '' : bucket;
  },
  unit: (unit) => {
    const at = costPeriod();
    /* Do mês passa-se à semana mais recente dele com faturas; da semana, ao mês em que começa. */
    const inside = store.items.map(Costs.when).filter((d) => d && Costs.period(d, ui.unit) === at);
    ui.period = Costs.period(inside.sort().pop() || at, unit);
    ui.unit = unit;
    ui.drill = '';
  },
  period: (start) => {
    ui.period = start;
    ui.drill = '';
  },
  drill: (what) => {
    ui.drill = ui.drill === what ? '' : what;
    ui.jumpDrill = !!ui.drill;
  },
  'qr-remove': (id) => {
    ui.qr.rows = ui.qr.rows.filter((r) => r.id !== +id);
  },
  'qr-add': () => addScanned(append),
  'qr-paid': () => addScanned(appendHistory),
  'doc-remove': () => {
    dropDoc(ui.qr.docs[0]);
    ui.note = null;
  },
  'doc-page': (step) => {
    const doc = ui.qr.docs[0];
    doc.page = Math.min(doc.urls.length - 1, Math.max(0, doc.page + Number(step)));
  },
  'doc-pick': (at) => {
    const doc = ui.qr.docs[0],
      k = doc.active,
      cand = Capture.choices(doc, k)[+at];
    doc.text[k] = cand.value;
    doc.from[k] = { cand, how: 'escolhido por ti' };
    const next = Capture.KEYS.slice(Capture.KEYS.indexOf(k)).find((x) => x !== 'v' && !doc.text[x]);
    if (next) turnTo(doc, next);
    /* Depois do redesenho. No telemóvel não, para não abrir o teclado por cima da fatura. */
    if (!matchMedia('(pointer: coarse)').matches)
      queueMicrotask(() => $('doc-' + doc.active) && $('doc-' + doc.active).focus({ preventScroll: true }));
  },
  'doc-add': () => addRead(append),
  'doc-paid': () => addRead(appendHistory),
  'bank-example': () => {
    openBank(C.splitText(EXAMPLE_BANK, ';'), 'extrato-exemplo.csv');
  },
  'bank-close': () => {
    ui.bank = null;
  },
  'bank-apply': () => {
    const dates = new Map();
    for (const r of bankResult().rows) if (canTick(r) && ticked(r)) for (const x of r.items) dates.set(x.id, r.move.date);
    if (!dates.size) return;
    let stamp = Date.now();
    change(
      store.items.map((x) =>
        dates.has(x.id) ? Object.assign({}, x, { status: 'paid', okAt: x.okAt || stamp++, paidOn: dates.get(x.id) }) : x
      ),
      many(dates.size, 'fatura acertada', 'faturas acertadas') + ' com a data do banco.'
    );
  },
  'excel-create': () => {
    window.ExcelFile.connect();
  },
  'excel-authorize': () => {
    window.ExcelFile.authorize();
  },
  'excel-retry': () => {
    window.ExcelFile.sync();
  },
  'excel-off': () => {
    window.ExcelFile.disconnect();
    ui.note = { text: 'Deixei de atualizar o Excel. O ficheiro continua no computador, sem cifra: apaga-o se não precisares.' };
  },
  'export-xlsx': () => {
    const name = 'custos-' + today() + '.xlsx';
    saveFile(
      window.writeXlsx('Faturas', Costs.COLUMNS, Costs.rows(store.items)),
      name,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    ui.note = { text: 'Exportado: ' + name + '. Está na pasta das transferências, sem cifra.' };
  },
  'ok-clean': () => {
    const ids = filtered(by('new'))
      .filter((x) => !level(x))
      .map((x) => x.id);
    setStatus(
      ids,
      'ready',
      many(ids.length, 'fatura passou', 'faturas passaram') + ' para pronto a pagar.',
      '',
      ids.length === by('new').length ? TO_PAY : ['check:one', 'Ver as que têm alertas']
    );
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
    F.concat('v').forEach((k) => {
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
    ui.stay = +id; /* os alertas mudam a ordem: continua nesta */
    change(
      store.items.map((x) => (x.id === +id ? Object.assign({}, x, { v: undefined }, j.rec) : x)),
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
  'add-rows': () => addRows(append),
  'add-history': () => addRows(appendHistory),
  'example-file': () => {
    Object.assign(ui, { file: C.splitText(EXAMPLE_FILE), fileName: 'exemplo.csv', map: {}, report: null, note: null });
  },
  'example-data': () => {
    change(exampleStore().items, 'Exemplo carregado: faturas inventadas.');
  },
  'copy-list': () => {
    copy(tsv(filtered(by(ui.sub))), 'Lista copiada. Cola no Excel.');
  },
  'copy-backup': async () => {
    await copy(await backup(), 'Cópia copiada. Guarda-a num ficheiro de texto.');
    /* Dentro do Claude é a única forma de ter uma cópia; nos outros sítios só conta a descarregada. */
    if (inClaude) {
      copied();
      render();
    }
  },
  download: async () => {
    const name = 'faturas-' + today() + '.json';
    saveFile(await backup(), name, 'application/json');
    copied();
    ui.note = { text: 'Cópia descarregada: ' + name + '. Confirma que está na pasta das transferências.' };
    render();
  },
  'copy-config': () => {
    copy(claudeConfig(), 'Copiado.');
  },
  'copy-later': () => {
    setCopyMeta({ later: Date.now() + 7 * C.DAY });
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
    window.ExcelFile.disconnect();
    ui.confirmWipe = false;
    ui.recent = [];
    ui.report = null;
    try {
      localStorage.removeItem(KEY + '.estragado');
      localStorage.removeItem(COPY_KEY);
    } catch (e) {
      /* não havia onde guardar */
    }
    if (!vault && !locked) return change([], 'Apagado.');
    if (Remote)
      return slowly(
        async () => {
          const data = await Remote.order('apagar');
          forget();
          takeRemote(data);
          go('add', 'qr');
          ui.note = { text: 'Apagado.' };
        },
        [],
        'Não consegui apagar.'
      );
    /* Com cifra não há «Anular»: apaga a chave e os dados de vez. */
    const wasLocked = locked;
    forget();
    locked = false;
    keepLocal(true);
    if (wasLocked) go('add', 'file');
    ui.note = { text: 'Apagado.' };
  },
  unlock: () => {
    const password = secret('pw-unlock');
    if (password) slowly(() => unlock(password), ['pw-unlock'], 'Palavra-passe errada, ou os dados foram alterados.');
  },
  lock: async () => {
    if (Remote) {
      try {
        await saved();
        await Remote.order('trancar');
        lock();
      } catch (e) {
        ui.note = { text: 'Não bloqueei: não consigo falar com o programa.', bad: true };
      }
      return render();
    }
    /* Acaba primeiro de gravar o que houver. */
    await writing;
    await window.DataFile.sync();
    await window.ExcelFile.sync();
    lock();
    render();
  },
  protect: () => {
    const password = secret('pw-new');
    if (password.length < 8 || password !== secret('pw-again')) {
      ui.note = {
        text: password.length < 8 ? 'A palavra-passe precisa de pelo menos 8 caracteres.' : 'As duas não são iguais.',
        bad: true
      };
      return;
    }
    slowly(
      async () => {
        await protect(password);
        ui.note = {
          text:
            'Feito. Os dados estão cifrados. Apaga as cópias antigas, que continuam legíveis.' +
            (window.ExcelFile.state.status === 'off' ? '' : ' O Excel para o Power BI continua sem cifra.')
        };
      },
      ['pw-new', 'pw-again'],
      'Não consegui cifrar neste browser.'
    );
  },
  unprotect: () => {
    const password = secret('pw-off');
    if (password)
      slowly(
        async () => {
          await unprotect(password);
          ui.note = { text: 'Palavra-passe retirada. Os dados deixaram de estar cifrados.' };
        },
        ['pw-off'],
        'Palavra-passe errada. Não mudei nada.'
      );
  },
  'file-unlock': () => {
    const password = secret('pw-file');
    if (password)
      slowly(() => window.DataFile.unlockFile(password), ['pw-file'], 'Palavra-passe errada, ou o ficheiro foi alterado.');
  },
  'restore-unlock': () => {
    const password = secret('pw-restore');
    if (!password) return;
    slowly(
      async () => {
        const opened = await window.Cifra.unlock(password, ui.restoring);
        const data = parseCopy(opened.text);
        ui.restoring = null;
        if (!data) return notACopy();
        /* Uma cópia cifrada não passa a ficar legível no browser. */
        if (!vault) await (Remote ? protect(password) : adopt(opened.vault));
        restored(data.items);
      },
      ['pw-restore'],
      'Palavra-passe errada, ou a cópia foi alterada. Não mudei nada.'
    );
  },
  'restore-cancel': () => {
    ui.restoring = null;
  },
  undo: () => {
    if (!undo) return;
    store = { v: 1, items: undo };
    undo = null;
    save();
    ui.note = { text: 'Anulado.' };
  }
};

/* Linhas e colunas de um .xlsx, CSV ou texto. */
async function readRows(file, separator) {
  if (file.size > 10 * 1024 * 1024) throw new Error('O ficheiro tem mais de 10 MB.');
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 4));
  if (head[0] === 0x50 && head[1] === 0x4b) return window.readXlsx(buf);
  if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error('É um Excel antigo (.xls). Guarda-o como .xlsx.');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (e) {
    text = new TextDecoder('windows-1252').decode(buf);
  }
  return C.splitText(text, separator && separator(text));
}
const notRead = (e) => {
  ui.note = { text: 'Não consegui ler o ficheiro. ' + ((e && e.message) || ''), bad: true };
};
async function readFile(file) {
  if (!file) return;
  ui.note = null;
  ui.report = null;
  ui.map = {};
  ui.file = null;
  try {
    const rows = await readRows(file);
    if (!C.readTable(rows).rows.length) throw new Error('O ficheiro não tem linhas de faturas.');
    ui.file = rows;
    ui.fileName = file.name;
  } catch (e) {
    notRead(e);
  }
  render();
}
/* Faturas com código QR: cada ficheiro pode ter várias. */
async function readInvoices(files) {
  const list = Array.from(files);
  if (!list.length) return;
  const old = ui.qr && !ui.qr.busy ? ui.qr : { rows: [], docs: [], next: 1 };
  const q = { rows: old.rows, docs: old.docs, errors: [], next: old.next, busy: '' };
  ui.qr = q;
  ui.note = null;
  for (const [k, file] of list.entries()) {
    q.busy = 'A ler ' + (k + 1) + ' de ' + list.length + ': ' + file.name;
    render();
    const fail = (text) => q.errors.push({ file: file.name, text });
    try {
      const pages = await window.scanFile(file);
      /* Bloqueou, apagou ou começou outra leitura entretanto. */
      if (ui.qr !== q) return;
      const text = pages.map((p) => p.text).join(' ');
      const found = pages.flatMap((p) => p.codes.map((c) => ({ page: p, doc: Qr.parse(c) }))).filter((x) => x.doc);
      if (!found.length) {
        const wrong = noCode(q, file.name, pages, text);
        if (wrong) fail(wrong);
      }
      const docs = new Set(found.map((x) => x.doc.text.n + x.doc.text.t));
      for (const { page, doc } of found) {
        const same = (r) => r.text.n === doc.text.n && r.text.t === doc.text.t;
        if (doc.bad) fail(doc.text.t + ': ' + doc.bad + '.');
        else if (!q.rows.some(same))
          q.rows.push(completed(q.next++, file.name, doc, Qr.ibansIn(docs.size > 1 ? page.text : text)));
      }
    } catch (e) {
      if (ui.qr !== q) return;
      fail((e && e.message) || 'Não consegui ler.');
    }
  }
  q.busy = '';
  render();
}
/* Sem QR de fatura: usa o texto do PDF. Devolve o que correu mal, ou vazio. */
function noCode(q, file, pages, text) {
  const pdf = pages.some((p) => p.items);
  if (!pdf)
    return pages.some((p) => p.codes.length)
      ? 'Tem um código QR, mas não é o de uma fatura portuguesa.'
      : 'Não encontrei o código QR. Tenta uma fotografia mais próxima e direita.';
  if (text.replace(/[^\p{L}\d]/gu, '').length < 20)
    return 'É uma digitalização: não tem texto que se possa ler. Escreve-a em «Uma fatura à mão».';
  if (q.docs.some((d) => d.raw === text)) return 'Esta fatura já está aqui, por completar.';
  const doc = Capture.read(pages, store.items);
  const urls = pages.map((p) => URL.createObjectURL(p.image));
  const active = Capture.KEYS.find((k) => k !== 'v' && !doc.text[k]) || 'c';
  q.docs.push(Object.assign(doc, { id: q.next++, file, raw: text, urls, active, page: 0 }));
  turnTo(doc, active);
  return '';
}
/* Mostra a página onde está o campo. */
function turnTo(doc, k) {
  doc.active = k;
  const at = doc.from[k] ? doc.from[k].cand : Capture.choices(doc, k)[0];
  if (at) doc.page = at.box.page;
}
function dropDoc(doc) {
  releaseDoc(doc);
  ui.qr.docs = ui.qr.docs.filter((d) => d !== doc);
}
/* O nome vem do NIF, se já conheces o fornecedor. O IBAN só da própria fatura: tirá-lo da memória
   escondia precisamente a mudança de conta que a verificação existe para apanhar. */
function completed(id, file, doc, inText) {
  const known = store.items.filter((x) => x.f && C.squash(x.n).replace(/^PT/, '') === doc.text.n).pop();
  const ibans = [...new Set(doc.ibans.concat(inText))];
  const notes = doc.notes.slice();
  if (ibans.length === 1) notes.push('IBAN lido da fatura: confirma');
  if (ibans.length > 1) notes.push('A fatura tem ' + ibans.length + ' IBAN: escolhe um');
  if (!ibans.length) notes.push('Sem IBAN: copia-o da fatura');
  return {
    id,
    file,
    notes,
    ibans,
    buyer: C.squash(doc.buyer).replace(/^PT/, ''),
    text: Object.assign({}, doc.text, { f: known ? known.f : '', i: ibans.length === 1 ? C.showIban(ibans[0]) : '' })
  };
}
/* Um Excel largado no sítio dos PDF, ou o contrário, vai para o sítio certo. */
function receive(files) {
  const list = Array.from(files);
  if (!list.length) return;
  const sheet = (f) => /\.(xlsx|csv|tsv|txt)$/i.test(f.name);
  const want = list.every(sheet) ? 'file' : 'qr';
  if (ui.sub !== want) go('add', want);
  if (want === 'file') readFile(list[0]);
  else readInvoices(list);
}
const dropped = (files) => (ui.sub === 'bank' ? readBank(files[0]) : receive(files));

/* O extrato fica só em memória: não vai para o browser, para o ficheiro nem para as cópias. */
const openBank = (rows, name) => {
  ui.bank = { rows, name, map: {}, picks: {}, ticks: {} };
};
async function readBank(file) {
  if (!file) return;
  ui.note = null;
  try {
    const rows = await readRows(file, Bank.separator);
    if (rows.length < 2) throw new Error('Não tem linhas.');
    openBank(rows, file.name);
  } catch (e) {
    notRead(e);
  }
  render();
}
async function restore(file) {
  if (!file) return;
  ui.note = null;
  ui.restoring = null;
  let text = await file.text();
  if (window.Cifra.isSealed(text)) {
    try {
      text = await window.Cifra.open(vault, text);
    } catch (e) {
      ui.restoring = text;
      render();
      return;
    }
  }
  const data = parseCopy(text);
  if (data) restored(data.items);
  else notACopy();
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
  if (t.dataset.qr) {
    const [id, k] = t.dataset.qr.split(':');
    ui.qr.rows.find((r) => r.id === +id).text[k] = t.value;
    return;
  }
  if (t.dataset.doc) {
    const doc = ui.qr.docs[0];
    doc.text[t.dataset.doc] = t.value;
    delete doc.from[t.dataset.doc];
    $('doc-how-' + t.dataset.doc).innerHTML = docHint(doc, t.dataset.doc);
    $('shot').innerHTML = shotHtml(doc);
    return;
  }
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
    receive(t.files);
    return;
  }
  if (t.id === 'restore') {
    restore(t.files[0]);
    return;
  }
  if (t.id === 'qrfile') {
    receive(t.files);
    return;
  }
  if (t.id === 'bankfile') {
    readBank(t.files[0]);
    return;
  }
  if (t.dataset.bankmap) {
    /* Outras colunas, outras linhas: as escolhas anteriores deixam de valer. */
    ui.bank.map[t.dataset.bankmap] = Number(t.value);
    Object.assign(ui.bank, { picks: {}, ticks: {} });
    render();
    return;
  }
  if (t.dataset.pick) {
    ui.bank.picks[t.dataset.pick] = Number(t.value);
    delete ui.bank.ticks[t.dataset.pick];
    render();
    return;
  }
  if (t.dataset.tick) {
    ui.bank.ticks[t.dataset.tick] = t.checked;
    render();
    return;
  }
  if (t.id === 'paydate') {
    ui.payDate = t.value;
    return;
  }
  if (t.dataset.map) ui.map[t.dataset.map] = Number(t.value);
  else if (t.id === 'sort' || t.id === 'only' || t.id === 'field') {
    ui[t.id] = t.value;
    ui.at = 0;
  } else return;
  render();
});
/* Ao entrar num campo da fatura, mostra na página o que serve para ele. Não redesenha as caixas. */
document.addEventListener('focusin', (e) => {
  const k = e.target.dataset && e.target.dataset.doc;
  if (drawing || !k || ui.qr.docs[0].active === k) return;
  turnTo(ui.qr.docs[0], k);
  $('shot').innerHTML = shotHtml(ui.qr.docs[0]);
  document.querySelectorAll('.doc-field').forEach((x) => x.classList.toggle('on', x.contains(e.target)));
});
/* Categoria e data de pagamento gravam ao sair da caixa. Não redesenha: um clique a seguir perdia-se. */
document.addEventListener('focusout', (e) => {
  const t = e.target;
  if (drawing || !t.dataset) return;
  if (t.dataset.cat) {
    setCategory(+t.dataset.cat, t.value);
    const x = item(+t.dataset.cat);
    if (x) t.value = x.g || '';
    if ($('cats')) $('cats').innerHTML = categoryOptions();
  } else if (t.dataset.term) {
    const x = item(+t.dataset.term);
    const before = x && x.p;
    if (!setTerm(+t.dataset.term, t.value)) {
      t.value = before === undefined ? '' : before;
      ui.note = { text: 'O prazo é um número de dias, de 0 a 365. Não mudei nada.', bad: true };
    } else if (item(+t.dataset.term).p === before) return;
    /* As datas da tabela mudam com o prazo; a pausa deixa acabar um clique que venha a seguir. */
    setTimeout(render, 300);
  } else if (t.dataset.paid) {
    const x = item(+t.dataset.paid);
    if (!x || t.value === x.paidOn) return;
    if (payable(t.value)) change(store.items.map((o) => (o === x ? Object.assign({}, o, { paidOn: t.value }) : o)));
    else {
      t.value = x.paidOn;
      ui.note = { text: 'A data de pagamento não existe ou é futura. Não mudei nada.', bad: true };
      setTimeout(render, 250);
    }
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.dataset.cat || e.target.dataset.paid || e.target.dataset.term) {
    e.target.blur();
    return;
  }
  if (e.target.dataset.enter) {
    ACTIONS[e.target.dataset.enter]();
    return;
  }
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
    if (type === 'drop') dropped(e.dataTransfer.files);
  });
}
/* Outra janela aberta na mesma aplicação mudou os dados. */
window.addEventListener('storage', (e) => {
  if (e.key === KEY && !Remote) reread().then(render);
});

async function start(saved) {
  if (saved && saved.sub && TITLES[saved.sub]) ui = Object.assign(ui, saved, { busy: false });
  if (Remote) takeRemote(await Remote.start(remoteHost));
  else load();
  /* Dados de antes de haver lembrete: conta a partir de hoje. */
  if (store.items.length && !copyMeta().at) uncopied();
  render();
  if (!Remote) window.DataFile.start(dataFileHost);
  window.ExcelFile.start(excelHost);
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ui);
if (hot && hot.ready) hot.ready(start);
else start(hot && hot.data);
