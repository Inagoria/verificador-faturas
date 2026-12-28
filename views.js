'use strict';
/* O que aparece no ecrã. Só lê o estado. */

const SECTIONS = [
  [
    'add',
    'Adicionar',
    [
      ['qr', 'PDF ou fotografia'],
      ['file', 'Excel ou CSV'],
      ['paste', 'Colar do Excel'],
      ['single', 'Uma fatura à mão']
    ]
  ],
  [
    'check',
    'Verificar',
    [
      ['one', 'Um de cada vez'],
      ['table', 'Tabela'],
      ['supplier', 'Por fornecedor']
    ]
  ],
  [
    'pay',
    'Pronto a pagar',
    [
      ['ready', 'Lista a pagar'],
      ['due', 'Vencimentos'],
      ['held', 'Retidas'],
      ['paid', 'Registo de pagas']
    ]
  ],
  ['bank', 'Conciliar', [['bank', 'Com o extrato do banco']]],
  [
    'costs',
    'Custos',
    [
      ['summary', 'Resumo'],
      ['bysup', 'Por fornecedor'],
      ['bycat', 'Por categoria']
    ]
  ],
  ['data', 'Os meus dados', [['backup', 'Palavra-passe e cópias']].concat(Remote ? [['claude', 'Ligar ao Claude']] : [])]
];
const TITLES = {
  claude: ['Ligar ao Claude', 'O Claude lê as faturas e põe-nas aqui por verificar. Quem valida és tu.'],
  file: ['Excel ou CSV', 'As colunas são reconhecidas e tu confirmas antes de adicionar.'],
  qr: [
    'PDF ou fotografia',
    'Lê o código QR das faturas portuguesas. Se o PDF não o tiver, procura os dados no texto e tu confirmas.'
  ],
  paste: ['Colar do Excel', 'Copia as linhas e cola aqui, por qualquer ordem de colunas.'],
  single: ['Uma fatura à mão', 'Para a fatura que chegou agora.'],
  one: ['Verificar, um de cada vez', 'Vê cada fatura ao lado da que levantou o alerta e decide.'],
  table: ['Verificar em tabela', 'As que têm alertas aparecem primeiro. As restantes podes validar de uma vez.'],
  supplier: ['Verificar por fornecedor', 'Tudo o que há de cada fornecedor, com a conta que já conhecias.'],
  ready: ['Pronto a pagar', 'Só chega aqui o que validaste. Depois de pagares, marca como paga.'],
  due: ['Vencimentos', 'O que falta pagar, por data limite, incluindo o que ainda está por verificar.'],
  held: ['Retidas', 'Não pagar até esclareceres. Podes voltar a verificá-las.'],
  paid: ['Registo de pagas', 'O que já pagaste. É com isto que as faturas novas são comparadas.'],
  bank: ['Conciliar com o banco', 'Junta os pagamentos do extrato às faturas. Nada muda sem tu confirmares.'],
  summary: ['Custos', 'O que foi pago e o que falta pagar, por mês ou por semana.'],
  bysup: [
    'Custos por fornecedor',
    'Para quem foi o dinheiro. Dá uma categoria a cada fornecedor: vale para todas as faturas dele.'
  ],
  bycat: ['Custos por categoria', 'Em que foi gasto o dinheiro.'],
  backup: ['Palavra-passe e cópias', 'Onde ficam as faturas e como não as perder.']
};

let checked = new Map();
let checkedFor = null;
const level = (x) => {
  const i = checked.get(x.id);
  return i.length ? i[0].level : 0;
};
const tone = (x) => ['ok', 'amb', 'red'][level(x)];
const alertText = (x) => {
  const i = checked.get(x.id);
  return i.length ? (i[0].level === 2 ? '■ ' : '▲ ') + i.map((y) => y.short).join(', ') : '✓ Sem alertas';
};
const who = (x) => x.f || 'Sem fornecedor';
const val = (x, k) => (k === 'c' ? C.euros(x.c) : k === 'd' || k === 'v' ? C.showDate(x[k]) : k === 'i' ? C.showIban(x.i) : x[k]);
const cell = (x, k) => (val(x, k) ? esc(val(x, k)) : '<span class="amb">falta</span>');

const words = (s) => C.plain(s).replace(/\s/g, '');
function hit(x) {
  const q = words(ui.q);
  if (!q) return true;
  return (ui.field === 'all' ? F : [ui.field]).some((k) => words(val(x, k)).includes(q) || words(x[k]).includes(q));
}
const SORTS = {
  due: (a, b) => (C.dueDate(a) || '9999').localeCompare(C.dueDate(b) || '9999') || a.id - b.id,
  alert: (a, b) => level(b) - level(a) || a.id - b.id,
  new: (a, b) => b.d.localeCompare(a.d),
  old: (a, b) => a.d.localeCompare(b.d),
  high: (a, b) => (b.c || 0) - (a.c || 0),
  low: (a, b) => (a.c || 0) - (b.c || 0),
  name: (a, b) => a.f.localeCompare(b.f, 'pt')
};
const filtered = (list) =>
  list.filter((x) => hit(x) && (ui.only === 'all' || (ui.only === 'alerts') === level(x) > 0)).sort(SORTS[ui.sort]);
/* As mais graves primeiro. */
const oneList = () => by('new').filter(hit).sort(SORTS.alert);

const btn = (act, label, cls, arg) =>
  '<button type="button" class="' +
  (cls || '') +
  '" data-act="' +
  act +
  '"' +
  (arg === undefined ? '' : ' data-arg="' + esc(arg) + '"') +
  '>' +
  label +
  '</button>';
const options = (list, value) =>
  list
    .map(([v, l]) => '<option value="' + v + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + esc(l) + '</option>')
    .join('');
const empty = (text) => '<div class="card mut">' + text + '</div>';

/* Retidas ficam de fora: não se pagam enquanto não se esclarecerem. */
const unpaid = () => store.items.filter((x) => x.status === 'new' || x.status === 'ready');
function dueText(x) {
  const day = C.dueDate(x);
  if (!day) return '<span class="mut">sem vencimento</span>';
  const n = C.daysTo(day, today());
  const dist = Math.abs(n) === 1 ? '1 dia' : Math.abs(n) + ' dias';
  const cls = { late: 'red', week: 'amb', later: 'mut', none: 'mut' }[C.dueBucket(x, today())];
  return (
    C.showDate(day) +
    '<br><span class="small ' +
    cls +
    '">' +
    (n < 0 ? (cls === 'red' ? '■ ' : '') + 'há ' + dist : n === 0 ? '▲ hoje' : (cls === 'amb' ? '▲ ' : '') + 'daqui a ' + dist) +
    '</span>'
  );
}

function side() {
  const pending = by('new'),
    ready = by('ready');
  const counts = { add: '', check: pending.length || '', pay: ready.length || '', bank: '', costs: '', data: '' };
  const flagged = pending.filter((x) => level(x)).sort(SORTS.alert);
  let h =
    '<div class="brand"><strong>Verificador de faturas</strong><span class="mut small">' +
    (vault || locked ? 'Dados cifrados ' : 'Os dados ficam ') +
    HERE +
    '</span></div>';
  if (locked) {
    $('side').innerHTML = h;
    return;
  }
  h +=
    '<button type="button" class="menu-btn" data-act="menu" aria-expanded="' +
    !!ui.menu +
    '" aria-controls="menu"><span>' +
    (ui.menu ? 'Fechar menu' : 'Menu') +
    '</span><span class="mut">' +
    [pending.length ? pending.length + ' por verificar' : '', ready.length ? ready.length + ' a pagar' : '']
      .filter(Boolean)
      .join(' · ') +
    '</span></button><div id="menu" class="' +
    (ui.menu ? 'open' : '') +
    '">';
  for (const [id, label, subs] of SECTIONS) {
    const open = ui.open[id];
    h +=
      '<button type="button" class="sec' +
      (ui.step === id ? ' on' : '') +
      '" data-act="toggle" data-arg="' +
      id +
      '" aria-expanded="' +
      !!open +
      '"><span>' +
      label +
      '</span><span class="mut small">' +
      counts[id] +
      '</span><span class="mut" aria-hidden="true">' +
      (open ? '▾' : '▸') +
      '</span></button>';
    if (open)
      h +=
        '<div class="sub">' +
        subs
          .map(
            ([s, name]) =>
              '<button type="button" class="plain' +
              (ui.sub === s ? ' on" aria-current="page' : '') +
              '" data-act="go" data-arg="' +
              id +
              ':' +
              s +
              '">' +
              name +
              (s === 'held' ? ' (' + by('held').length + ')' : '') +
              '</button>'
          )
          .join('') +
        '</div>';
  }
  h += '<div class="queue"><div class="head mut small">Para verificar</div>';
  h += flagged
    .slice(0, 4)
    .map(
      (x) =>
        '<button type="button" class="plain q" data-act="see" data-arg="' +
        x.id +
        '"><span><strong>' +
        esc(who(x)) +
        '</strong></span><span class="small ' +
        tone(x) +
        '">' +
        esc(alertText(x)) +
        '</span></button>'
    )
    .join('');
  h +=
    '<div class="mut small" style="padding:0 8px">' +
    (flagged.length > 4 ? 'e mais ' + (flagged.length - 4) : flagged.length ? '' : 'Sem alertas por ver.') +
    '</div>';
  h +=
    '<div class="topay"><span class="mut">A pagar</span><strong>' +
    C.euros(ready.reduce((s, x) => s + (x.c || 0), 0)) +
    '</strong></div>';
  const late = unpaid().filter((x) => C.dueBucket(x, today()) === 'late');
  if (late.length)
    h +=
      '<button type="button" class="plain red" data-act="go" data-arg="pay:due">■ Em atraso: ' +
      many(late.length, 'fatura', 'faturas') +
      '</button>';
  h += '</div>';
  const file = window.DataFile.state;
  if (file.status !== 'off')
    h +=
      '<div class="mut small" style="padding:8px 8px 0">' +
      (file.status === 'ok'
        ? 'Gravado em ' + esc(file.name) + ' às ' + file.at
        : '<span class="red">Ficheiro por resolver</span>') +
      '</div>';
  const excel = window.ExcelFile.state.status;
  if (excel === 'locked' || excel === 'error')
    h += '<button type="button" class="plain red small" data-act="go" data-arg="costs:summary">■ Excel por atualizar</button>';
  h += '</div>';
  if (vault) h += '<div style="padding:8px 8px 0">' + btn('lock', 'Bloquear', 'sm') + '</div>';
  $('side').innerHTML = h;
}

/* ---- Palavra-passe ---- */
const secretField = (id, label, enter, fresh) =>
  '<div><label for="' +
  id +
  '">' +
  label +
  '</label><input type="password" id="' +
  id +
  '" data-enter="' +
  enter +
  '" autocomplete="' +
  (fresh ? 'new-password' : 'current-password') +
  '"></div>';
const busyBtn = (act, label) =>
  ui.busy ? '<button type="button" class="primary" disabled>Um momento…</button>' : btn(act, label, 'primary');
const askSecret = (title, text, id, act, label, extra) =>
  '<div class="card secret"><h2>' +
  title +
  '</h2><p class="mut">' +
  text +
  '</p>' +
  secretField(id, 'Palavra-passe', act) +
  '<p class="bar">' +
  busyBtn(act, label) +
  (extra || '') +
  '</p></div>';

function lockedView() {
  let h = '<div><h1>Faturas protegidas</h1><p class="mut">Escreve a palavra-passe para as abrir.</p></div>';
  if (ui.note) h += '<div class="note bad" role="alert"><span>' + esc(ui.note.text) + '</span></div>';
  h += askSecret('Desbloquear', 'Sem a palavra-passe não há forma de as recuperar.', 'pw-unlock', 'unlock', 'Desbloquear');
  h +=
    '<div class="card"><h2>Esqueci-me da palavra-passe</h2><p class="mut">Só podes apagar o que está ' +
    HERE +
    ' e começar de novo. ' +
    (Remote
      ? 'As cópias diárias não são apagadas, mas pedem a mesma palavra-passe.'
      : 'O ficheiro no computador não é apagado.') +
    '</p><p class="bar">' +
    (ui.confirmWipe ? btn('wipe-yes', 'Sim, apagar tudo') + btn('wipe-no', 'Não') : btn('wipe', 'Apagar tudo…')) +
    '</p></div>';
  return h;
}
function passwordCard() {
  if (!vault)
    return (
      '<div class="card secret"><h2>Proteger com palavra-passe</h2><p class="mut">' +
      (Remote
        ? 'Cifra os dados e as cópias diárias. Sempre que o programa abrir tens de a escrever, e até lá o Claude também não vê nada. '
        : 'Cifra o que fica neste browser, o ficheiro no computador e as cópias que fizeres a partir de agora. ') +
      '<strong>Se a esqueceres, não há recuperação.</strong> Cópias ' +
      (Remote ? 'que já descarregaste' : 'antigas') +
      ' continuam legíveis: apaga-as.</p>' +
      secretField('pw-new', 'Palavra-passe (pelo menos 8 caracteres)', 'protect', true) +
      secretField('pw-again', 'Repete a palavra-passe', 'protect', true) +
      '<p class="bar">' +
      busyBtn('protect', 'Cifrar os meus dados') +
      '</p></div>'
    );
  return (
    '<div class="card secret"><h2>Dados cifrados</h2><p class="mut">A palavra-passe é pedida cada vez que abres a aplicação. Para a mudar, retira-a e cria outra.</p>' +
    secretField('pw-off', 'Palavra-passe atual', 'unprotect') +
    '<p class="bar">' +
    busyBtn('unprotect', 'Retirar a palavra-passe') +
    btn('lock', 'Bloquear agora') +
    '</p></div>'
  );
}

function toolbar() {
  const one = ui.sub === 'one';
  const field = (id, label, inner, cls) =>
    '<div class="' + cls + '"><label class="cap" for="' + id + '">' + label + '</label>' + inner + '</div>';
  let h =
    '<div class="bar">' +
    field(
      'q',
      'Pesquisar',
      '<input id="q" type="search" value="' +
        esc(ui.q) +
        '" placeholder="' +
        (one ? 'Ex.: A-131 ou 184,50' : 'Fornecedor, número, valor…') +
        '">',
      'grow'
    );
  if (one)
    h += field(
      'field',
      'Procurar em',
      '<select id="field">' +
        options(
          [
            ['all', 'Tudo'],
            ['t', 'Número da fatura'],
            ['f', 'Fornecedor'],
            ['c', 'Valor'],
            ['n', 'NIF'],
            ['i', 'IBAN']
          ],
          ui.field
        ) +
        '</select>',
      'pick'
    );
  else
    h += field(
      'sort',
      'Ordenar por',
      '<select id="sort">' +
        options(
          [
            ['alert', 'Alertas primeiro'],
            ['due', 'Vencimento'],
            ['new', 'Data, mais recente'],
            ['old', 'Data, mais antiga'],
            ['high', 'Valor, maior'],
            ['low', 'Valor, menor'],
            ['name', 'Fornecedor, A a Z']
          ],
          ui.sort
        ) +
        '</select>',
      'pick'
    );
  if (!one && ui.step === 'check')
    h += field(
      'only',
      'Mostrar',
      '<select id="only">' +
        options(
          [
            ['all', 'Todas'],
            ['alerts', 'Só com alertas'],
            ['clean', 'Só sem alertas']
          ],
          ui.only
        ) +
        '</select>',
      'pick'
    );
  return h + '</div>';
}

/* ---- Adicionar ---- */
function parsed() {
  const raw = ui.sub === 'file' ? ui.file : ui.sub === 'paste' && ui.paste.trim() ? C.splitText(ui.paste) : null;
  if (!raw) return null;
  const table = C.readTable(raw);
  const map = Object.assign({}, table.map, ui.map);
  const have = by('new').concat(by('ready'), by('held'), by('paid'));
  const rows = table.rows.map((r) => {
    const text = {};
    F.concat('v').forEach((k) => {
      text[k] = map[k] >= 0 ? r.cells[map[k]] || '' : '';
    });
    const j = C.judge(text);
    if (!j.bad.length && have.some((o) => C.sameRecord(o, j.rec))) j.known = true;
    return { line: r.line, text, judged: j };
  });
  return { rows, map, width: table.width };
}
const takes = (r) => !r.judged.bad.length && !r.judged.known;

function makeReport(p, done) {
  const problems = [];
  for (const r of p.rows) {
    const j = r.judged;
    if (j.bad.length)
      problems.push({
        line: r.line,
        who: r.text.f,
        cls: 'red',
        text: '■ ' + (done ? 'Não entrou: ' : 'Não entra: ') + j.bad.join(', ')
      });
    else if (j.known) problems.push({ line: r.line, who: r.text.f, cls: 'mut', text: '• Já estava registada, não se repete' });
    else if (j.warn.length)
      problems.push({
        line: r.line,
        who: r.text.f,
        cls: 'amb',
        text: '▲ ' + (done ? 'Entrou com aviso: ' : 'Entra com aviso: ') + j.warn.join(', ')
      });
  }
  const good = p.rows.filter(takes),
    warned = good.filter((r) => r.judged.warn.length).length;
  return {
    title: done ? 'Relatório da importação' : 'Relatório da leitura',
    problems,
    found: F.map((k) => N[k] + ' ' + p.rows.filter((r) => r.text[k]).length + '/' + p.rows.length).join(' · '),
    stats: [
      [p.rows.length, 'linhas lidas', ''],
      [good.length - warned, 'sem problemas', 'ok'],
      [warned, 'com avisos', 'amb'],
      [p.rows.filter((r) => r.judged.known).length, 'já registadas', 'mut'],
      [p.rows.filter((r) => r.judged.bad.length).length, done ? 'não entraram' : 'não entram', 'red']
    ]
  };
}
const reportHtml = (r) =>
  '<section class="card"><h2>' +
  r.title +
  '</h2><div class="stats">' +
  r.stats.map(([n, l, c]) => '<div><b class="' + c + '">' + n + '</b><span class="mut small">' + l + '</span></div>').join('') +
  '</div><div class="mut small">Informação apanhada: ' +
  esc(r.found) +
  '</div>' +
  r.problems
    .slice(0, 200)
    .map(
      (m) =>
        '<div class="line"><strong>Linha ' +
        m.line +
        '</strong><span>' +
        esc(m.who || 'sem fornecedor') +
        '</span><span class="' +
        m.cls +
        '">' +
        esc(m.text) +
        '</span></div>'
    )
    .join('') +
  (r.problems.length > 200 ? '<p class="mut">e mais ' + (r.problems.length - 200) + ' linhas.</p>' : '') +
  '</section>';

function previewHtml(p) {
  const columns = [[-1, 'não há']];
  for (let k = 0; k < p.width; k++) columns.push([k, 'coluna ' + (k + 1)]);
  const good = p.rows.filter(takes).length;
  let h =
    '<div><strong>Confirma as colunas</strong> <span class="mut">' +
    esc(ui.sub === 'file' ? ui.fileName + ' · ' : '') +
    many(p.rows.length, 'linha', 'linhas') +
    (p.rows.length > 50 ? ', a mostrar as primeiras 50' : '') +
    '</span></div>';
  h +=
    '<div class="tablebox"><table class="wide"><thead><tr>' +
    F.concat('v')
      .map(
        (k) =>
          '<th><label for="map-' +
          k +
          '">' +
          N[k] +
          '</label><select id="map-' +
          k +
          '" data-map="' +
          k +
          '">' +
          options(columns, p.map[k] === undefined ? -1 : p.map[k]) +
          '</select></th>'
      )
      .join('') +
    '</tr></thead><tbody>';
  h += p.rows
    .slice(0, 50)
    .map(
      (r) =>
        '<tr>' +
        F.concat('v')
          .map(
            (k) =>
              '<td' +
              (k === 'n' || k === 'd' || k === 'v' || k === 'c' ? ' class="nw"' : '') +
              '>' +
              (r.text[k] ? esc(r.text[k]) : k === 'v' ? '<span class="mut">—</span>' : '<span class="amb">falta</span>') +
              '</td>'
          )
          .join('') +
        '</tr>'
    )
    .join('');
  h +=
    '</tbody></table></div><div>' +
    (good
      ? '<p class="bar">' +
        btn('add-rows', 'Adicionar ' + many(good, 'fatura', 'faturas') + ' para verificar', 'primary') +
        btn('add-history', 'São antigas, já pagas') +
        '</p><p class="mut">Se já as pagaste, vão direto para o registo de pagas e não são verificadas. O IBAN mais recente de cada fornecedor passa a ser o conhecido.</p>'
      : '<span class="mut">Não há nada novo para adicionar.</span>') +
    '</div>';
  return h;
}

function formHtml(values, prefix) {
  return (
    '<div class="form">' +
    F.concat('v')
      .map(
        (k) =>
          '<div><label for="' +
          prefix +
          k +
          '">' +
          N[k] +
          (k === 'v' ? ' (opcional)' : '') +
          '</label><input id="' +
          prefix +
          k +
          '" data-form="' +
          prefix +
          '" data-k="' +
          k +
          '" value="' +
          esc(values[k] || '') +
          '"' +
          (k === 'd' || k === 'v' ? ' placeholder="dd/mm/aaaa"' : '') +
          ' autocomplete="off"></div>'
      )
      .join('') +
    '</div>'
  );
}

/* ---- Faturas em PDF sem código QR: campos de um lado, a página do outro ---- */
const Capture = window.Capture;
function docHint(doc, k) {
  const from = doc.from[k];
  if (from) return '<span class="mut">' + esc(from.how) + '</span>';
  if (doc.text[k]) return '<span class="mut">escrito por ti</span>';
  if (k === 'v') return '<span class="mut">não encontrei (opcional)</span>';
  return (
    '<span class="amb">▲ ' +
    (Capture.choices(doc, k).length ? 'Não sei qual é: escolhe na fatura' : 'Não encontrei: escreve aqui') +
    '</span>'
  );
}
function shotHtml(doc) {
  const page = doc.pages[doc.page],
    k = doc.active,
    from = doc.from[k];
  const pct = (n, of) => ((n / of) * 100).toFixed(2) + '%';
  const list = Capture.choices(doc, k);
  const many = doc.urls.length > 1;
  return (
    '<div class="bar between"><span>' +
    (list.length ? 'Carrega na fatura para escolher: ' : 'Nada para escolher em: ') +
    '<strong>' +
    N[k] +
    '</strong></span>' +
    (many
      ? '<span class="bar">' +
        btn('doc-page', 'Anterior', 'sm', '-1') +
        '<span>Página ' +
        (doc.page + 1) +
        ' de ' +
        doc.urls.length +
        '</span>' +
        btn('doc-page', 'Seguinte', 'sm', '1') +
        '</span>'
      : '') +
    '</div><div class="shot"><img src="' +
    doc.urls[doc.page] +
    '" alt="Página ' +
    (doc.page + 1) +
    ' da fatura">' +
    list
      .map((c, at) =>
        c.box.page !== doc.page
          ? ''
          : '<button type="button" class="spot" data-act="doc-pick" data-arg="' +
            at +
            '" aria-pressed="' +
            !!(from && from.cand === c) +
            '" aria-label="' +
            esc(N[k] + ': ' + c.value) +
            '" title="' +
            esc(c.value) +
            '" style="left:' +
            pct(c.box.x, page.w) +
            ';top:' +
            pct(c.box.y - c.box.h * 0.95, page.h) +
            ';width:' +
            pct(c.box.w, page.w) +
            ';height:' +
            pct(c.box.h * 1.3, page.h) +
            '"></button>'
      )
      .join('') +
    '</div>'
  );
}
function docHtml(doc, count, busy) {
  return (
    '<section class="card doc"><div class="bar between"><h2>' +
    esc(doc.file) +
    '</h2><span class="mut">Sem código QR' +
    (count > 1 ? ' · faltam ' + count : '') +
    '</span></div><div class="doc-cols"><div class="doc-fields">' +
    Capture.KEYS.map(
      (k) =>
        '<div class="doc-field' +
        (doc.active === k ? ' on' : '') +
        '"><label for="doc-' +
        k +
        '">' +
        N[k] +
        '</label><input id="doc-' +
        k +
        '" data-doc="' +
        k +
        '" value="' +
        esc(doc.text[k]) +
        '" autocomplete="off" aria-describedby="doc-how-' +
        k +
        '"><div class="small" id="doc-how-' +
        k +
        '">' +
        docHint(doc, k) +
        '</div></div>'
    ).join('') +
    doc.notes.map((n) => '<div class="amb">▲ ' + esc(n) + '</div>').join('') +
    '<p class="mut small">Confirma sobretudo o valor e a data. Ao adicionar, fica guardado onde este fornecedor põe cada campo, para a próxima.</p>' +
    (busy
      ? ''
      : '<div class="bar">' +
        btn('doc-add', 'Adicionar para verificar', 'primary') +
        btn('doc-paid', 'Já está paga') +
        btn('doc-remove', 'Tirar') +
        '</div>') +
    '</div><div id="shot">' +
    shotHtml(doc) +
    '</div></div></section>'
  );
}
const firstTime = () =>
  '<div class="card"><h2>Primeira vez?</h2><ol class="steps"><li><strong>Adiciona</strong> as faturas que tens para pagar.</li><li><strong>Verifica:</strong> vês o que há de estranho em cada uma e decides.</li><li><strong>Paga</strong> só o que passou, e regista.</li></ol><p class="mut">Se tiveres, começa pelas antigas que já pagaste e escolhe «Já estão pagas»: a aplicação fica a conhecer os teus fornecedores e avisa melhor.</p><p class="bar">' +
  btn('example-data', 'Ver com faturas inventadas') +
  '</p></div>';
function qrView() {
  const q = ui.qr;
  let h =
    '<div class="drop" id="drop"><label for="qrfile">Escolhe as faturas, ou larga-as aqui</label><span class="mut">PDF com ou sem código QR; fotografias só com ele. Várias de uma vez. São lidas aqui e não são enviadas nem guardadas.</span><input id="qrfile" type="file" multiple accept=".pdf,image/*,.xlsx,.csv"><span class="mut">Para experimentar: <a href="exemplo-fatura.pdf" download>fatura com QR</a> e <a href="exemplo-sem-qr.pdf" download>fatura sem QR</a>, inventadas.</span></div>';
  if (!q || (!q.busy && !q.errors.length && !q.docs.length && !q.rows.length)) return h + (store.items.length ? '' : firstTime());
  if (q.busy) h += '<div class="note" role="status">' + esc(q.busy) + '</div>';
  if (q.errors.length)
    h +=
      '<section class="card"><h2>Não entraram</h2>' +
      q.errors
        .map((e) => '<div class="line"><strong>' + esc(e.file) + '</strong><span class="red">■ ' + esc(e.text) + '</span></div>')
        .join('') +
      '</section>';
  if (q.docs.length) h += docHtml(q.docs[0], q.docs.length, q.busy);
  if (!q.rows.length) return h;
  const input = (r, k, label, list) =>
    '<input id="qr-' +
    r.id +
    k +
    '" data-qr="' +
    r.id +
    ':' +
    k +
    '" value="' +
    esc(r.text[k]) +
    '" autocomplete="off" aria-label="' +
    esc(label + ' de ' + r.text.t) +
    '"' +
    (list ? ' list="qr-ibans-' + r.id + '"' : '') +
    '>';
  h +=
    '<div><strong>Completa o que o código não traz</strong> <span class="mut">O QR não tem o nome do fornecedor e quase nunca o IBAN.</span></div><div class="tablebox"><table class="wide"><thead><tr><th>Fornecedor</th><th>NIF</th><th>Fatura</th><th>Data</th><th class="num">Valor</th><th>Ação</th></tr></thead><tbody>' +
    q.rows
      .map(
        (r) =>
          '<tr><td>' +
          input(r, 'f', 'Fornecedor') +
          '</td><td class="nw">' +
          esc(r.text.n) +
          '</td><td class="nw">' +
          esc(r.text.t) +
          '</td><td class="nw">' +
          esc(r.text.d) +
          '</td><td class="num">' +
          C.euros(C.parseAmount(r.text.c)) +
          '</td><td>' +
          btn('qr-remove', 'Tirar', 'sm', r.id) +
          '</td></tr><tr class="sub-row"><td colspan="6"><div class="qr-iban"><label for="qr-' +
          r.id +
          'i">IBAN</label>' +
          input(r, 'i', 'IBAN', r.ibans.length > 1) +
          (r.ibans.length > 1
            ? '<datalist id="qr-ibans-' +
              r.id +
              '">' +
              r.ibans.map((i) => '<option value="' + i + '"></option>').join('') +
              '</datalist>'
            : '') +
          '</div><div class="small mut">' +
          esc(r.file) +
          r.notes.map((n) => ' · <span class="amb">▲ ' + esc(n) + '</span>').join('') +
          '</div></td></tr>'
      )
      .join('') +
    '</tbody></table></div>';
  return (
    h +
    (q.busy
      ? ''
      : '<div>' + btn('qr-add', 'Adicionar para verificar', 'primary') + ' ' + btn('qr-paid', 'Já estão pagas') + '</div>')
  );
}
function addView() {
  if (ui.sub === 'qr') return qrView();
  let h = '';
  if (ui.sub === 'single') {
    h +=
      '<div class="card">' + formHtml(ui.one, 'one-') + '</div><div>' + btn('add-one', 'Adicionar fatura', 'primary') + '</div>';
    const recent = ui.recent.map((id) => store.items.find((x) => x.id === id)).filter(Boolean);
    if (recent.length)
      h +=
        '<div><strong>Adicionadas há pouco</strong></div><div class="card">' +
        recent
          .map(
            (x) =>
              '<div class="line"><strong>' +
              esc(who(x)) +
              '</strong><span>' +
              [x.t, val(x, 'c')].map(esc).join(' · ') +
              '</span><span class="' +
              tone(x) +
              '">' +
              esc(alertText(x)) +
              '</span></div>'
          )
          .join('') +
        '</div>';
    return h;
  }
  if (ui.sub === 'file')
    h +=
      '<div class="drop" id="drop"><label for="file">Escolhe o ficheiro, ou larga-o aqui</label><span class="mut">Excel (.xlsx), CSV ou texto. O ficheiro é lido aqui e não é enviado.</span><input id="file" type="file" accept=".xlsx,.csv,.tsv,.txt">' +
      btn('example-file', 'Experimentar com um ficheiro de exemplo') +
      '</div>';
  else
    h +=
      '<div><label for="paste">Linhas copiadas do Excel</label><textarea id="paste" rows="6" spellcheck="false" placeholder="Cola aqui (Ctrl+V)">' +
      esc(ui.paste) +
      '</textarea></div>';
  const p = parsed();
  if (p && p.rows.length) h += previewHtml(p) + reportHtml(makeReport(p, false));
  else if (ui.report && ui.report.sub === ui.sub) h += reportHtml(ui.report.data);
  if (!store.items.length && !p) h += firstTime();
  return h;
}

/* ---- Verificar ---- */
/* No primeiro mês tudo é novo: avisos em todas acabam por não ser lidos. */
const allNew = () =>
  !by('paid').length && by('new').filter((x) => (checked.get(x.id) || []).some((y) => y.short === 'Fornecedor novo')).length >= 3
    ? '<div class="note"><span><strong>Tudo dá «Fornecedor novo»?</strong> Adiciona faturas antigas que já pagaste e escolhe «Já estão pagas». A aplicação fica a conhecer o IBAN e o valor habitual de cada fornecedor.</span>' +
      btn('go', 'Adicionar antigas', 'sm', 'add:qr') +
      '</div>'
    : '';
const nothingToCheck = () =>
  empty(
    by('new').length
      ? 'Nada corresponde à pesquisa.'
      : '<p>Não há faturas por verificar.</p><p class="bar">' +
          (by('ready').length ? btn('go', 'Ver a lista a pagar', 'primary', 'pay:ready') : '') +
          btn('go', 'Adicionar faturas', '', 'add:qr') +
          '</p>'
  );
function oneView() {
  const list = oneList();
  if (!list.length) return (by('new').length ? toolbar() : '') + nothingToCheck();
  if (ui.stay) ui.at = list.findIndex((x) => x.id === ui.stay);
  ui.stay = 0;
  ui.at = Math.max(0, Math.min(ui.at, list.length - 1));
  const x = list[ui.at],
    issues = checked.get(x.id);
  const first = issues.find((y) => y.ref !== null);
  const ref = first ? store.items.find((o) => o.id === first.ref) : null;
  const hot = new Set(issues.flatMap((y) => y.hot));
  let h =
    allNew() +
    toolbar() +
    '<div class="bar between"><strong class="mut">Fatura ' +
    (ui.at + 1) +
    ' de ' +
    list.length +
    (ui.q.trim() ? ' encontradas' : ' por verificar') +
    '</strong><span class="actions">' +
    btn('prev', 'Anterior') +
    btn('next', 'Seguinte') +
    '</span></div>';
  h +=
    '<div class="card head-card ' +
    tone(x) +
    '"><h2>' +
    esc(who(x)) +
    '</h2>' +
    (issues.length
      ? issues
          .map(
            (y) =>
              '<div class="issue ' +
              (y.level === 2 ? 'red' : 'amb') +
              '"><strong>' +
              (y.level === 2 ? '■ ' : '▲ ') +
              esc(y.title) +
              '.</strong> ' +
              esc(y.why) +
              '</div>'
          )
          .join('')
      : '<div class="issue ok"><strong>✓ Sem alertas.</strong> Nada de estranho nas regras atuais.</div>') +
    '</div>';
  if (ui.editing === x.id)
    return (
      h +
      '<div class="card">' +
      formHtml(ui.edit, 'edit-') +
      '</div><div class="actions">' +
      btn('save-edit', 'Guardar correção', 'primary', x.id) +
      btn('cancel-edit', 'Cancelar') +
      '</div>'
    );
  const row = (k, label, mine, theirs) =>
    '<tr><th scope="row">' +
    label +
    '</th>' +
    (ref ? '<td data-l="Comparada com">' + theirs + '</td>' : '') +
    '<td' +
    (ref ? ' data-l="Esta fatura"' : '') +
    '>' +
    (hot.has(k) ? '<mark class="' + (level(x) === 2 ? '' : 'amb') + '">' + mine + '</mark>' : mine) +
    '</td></tr>';
  h +=
    '<div class="tablebox"><table class="cmp"><thead><tr><th>Campo</th>' +
    (ref ? '<th>Fatura com que comparei</th>' : '') +
    '<th>Esta fatura</th></tr></thead><tbody>' +
    F.slice(1)
      .map((k) => row(k, N[k], cell(x, k), ref && cell(ref, k)))
      .join('') +
    (x.b ? row('b', 'Passada ao NIF', esc(x.b), ref && ref.b ? esc(ref.b) : '—') : '');
  h +=
    '</tbody></table></div><div class="bar">' +
    btn('ok', issues.length ? 'Confirmei, pronta a pagar' : 'Está certa, pronta a pagar', 'primary', x.id) +
    btn('hold', 'Reter, não pagar ainda', '', x.id) +
    btn('edit', 'Corrigir dados', '', x.id) +
    btn('remove', 'Apagar', '', x.id) +
    '</div>';
  return h;
}

const listTable = (list) =>
  '<div class="tablebox"><table class="wide"><thead><tr><th>Fornecedor</th><th>Fatura</th><th>Data</th><th>Valor</th><th>Alerta</th><th>Ação</th></tr></thead><tbody>' +
  list
    .map(
      (x) =>
        '<tr><th scope="row">' +
        esc(who(x)) +
        '</th><td>' +
        cell(x, 't') +
        '</td><td class="nw">' +
        cell(x, 'd') +
        '</td><td class="nw">' +
        cell(x, 'c') +
        '</td><td><strong class="' +
        tone(x) +
        '">' +
        esc(alertText(x)) +
        '</strong></td><td><div class="actions">' +
        (level(x) ? '' : btn('ok', 'Validar', 'sm', x.id)) +
        btn('see', 'Ver', 'sm', x.id) +
        btn('hold', 'Reter', 'sm', x.id) +
        '</div></td></tr>'
    )
    .join('') +
  '</tbody></table></div>';

function listView() {
  const pending = by('new'),
    list = filtered(pending);
  if (!pending.length) return empty('Não há faturas por verificar.');
  let h = toolbar();
  if (!list.length) return h + empty('Nada corresponde à pesquisa.');
  const clean = list.filter((x) => !level(x));
  if (clean.length)
    h +=
      '<div>' +
      btn('ok-clean', 'Validar ' + (clean.length === 1 ? 'a 1' : 'as ' + clean.length) + ' sem alertas', 'primary') +
      '</div>';
  if (ui.sub === 'table') return h + listTable(list);
  const groups = [];
  for (const x of list) {
    let g = groups.find((y) => C.sameSupplier(y[0], x));
    if (!g) groups.push((g = []));
    g.push(x);
  }
  for (const g of groups) {
    const known = store.items
      .filter((o) => (o.status === 'paid' || o.status === 'ready') && o.i && C.sameSupplier(g[0], o))
      .sort((a, b) => b.okAt - a.okAt)[0];
    h +=
      '<div><h2>' +
      esc(who(g[0])) +
      '</h2><span class="mut">' +
      (known ? 'IBAN conhecido: ' + esc(C.showIban(known.i)) : 'Ainda sem IBAN confirmado') +
      '</span></div>' +
      listTable(g);
  }
  return h;
}

/* ---- Pagar ---- */
function payView() {
  if (ui.sub === 'due') return dueView();
  const ready = ui.sub === 'ready';
  const base = by(ui.sub);
  const list = filtered(base);
  const none = {
    ready: by('new').length
      ? '<p>Ainda não há nada pronto a pagar.</p><p class="bar">' +
        btn('go', 'Verificar ' + many(by('new').length, 'fatura', 'faturas'), 'primary', 'check:one') +
        '</p>'
      : by('paid').length
        ? 'Está tudo pago.'
        : 'Ainda não há nada pronto a pagar.',
    held: 'Não há faturas retidas.',
    paid: 'Ainda não há pagamentos registados.'
  };
  if (!base.length) return empty(none[ui.sub]);
  let h = toolbar();
  if (!list.length) return h + empty('Nada corresponde à pesquisa.');
  const extra = { ready: 'IBAN', held: 'Porquê', paid: 'Paga em' }[ui.sub];
  h +=
    '<div class="tablebox"><table class="wide stack"><thead><tr><th>Fornecedor</th><th>Fatura</th><th>Valor</th>' +
    (ready ? '<th>Vence</th>' : '') +
    '<th>' +
    extra +
    '</th><th>Ação</th></tr></thead><tbody>';
  h += list
    .map(
      (x) =>
        '<tr><th scope="row">' +
        esc(who(x)) +
        '</th><td class="keep" data-l="Fatura">' +
        cell(x, 't') +
        '</td><td class="nw" data-l="Valor">' +
        cell(x, 'c') +
        '</td>' +
        (ready ? '<td class="nw" data-l="Vence">' + dueText(x) + '</td>' : '') +
        '<td data-l="' +
        extra +
        '">' +
        (ui.sub === 'ready'
          ? cell(x, 'i')
          : ui.sub === 'held'
            ? '<span class="' + tone(x) + '">' + esc(alertText(x)) + '</span>'
            : '<input type="date" id="paid-' +
              x.id +
              '" data-paid="' +
              x.id +
              '" value="' +
              esc(x.paidOn) +
              '" max="' +
              today() +
              '" aria-label="Data de pagamento de ' +
              esc(who(x) + ' ' + x.t) +
              '">' +
              (x.paidOn ? '' : '<span class="mut small">Sem data: conta a da fatura</span>')) +
        '</td><td><div class="actions">' +
        (ui.sub === 'ready' ? btn('pay', 'Marcar como paga', 'sm', x.id) : '') +
        btn('back', ui.sub === 'paid' ? 'Desfazer pagamento' : 'Voltar a verificar', 'sm', x.id) +
        '</div></td></tr>'
    )
    .join('');
  h +=
    '</tbody></table></div><div class="bar between"><strong>' +
    many(list.length, 'fatura', 'faturas') +
    ' · ' +
    C.euros(list.reduce((s, x) => s + (x.c || 0), 0)) +
    '</strong><span class="bar">' +
    (ui.sub === 'ready'
      ? '<label class="payday">Data de pagamento <input type="date" id="paydate" value="' +
        esc(ui.payDate || today()) +
        '" max="' +
        today() +
        '"></label>'
      : '') +
    btn('copy-list', 'Copiar para o Excel') +
    (ui.sub === 'ready'
      ? btn('pay-all', 'Marcar ' + (list.length === 1 ? '1 como paga' : 'as ' + list.length + ' como pagas'), 'primary')
      : '') +
    '</span></div>';
  return h + copyBox();
}
const copyBox = () =>
  ui.copyText
    ? '<textarea id="copybox" rows="6" readonly aria-label="Texto para copiar">' + esc(ui.copyText) + '</textarea>'
    : '';

/* ---- Vencimentos ---- */
function dueView() {
  const all = unpaid();
  if (!store.items.length) return empty('Ainda não há faturas.');
  const names = { late: 'Em atraso', week: 'Próximos 7 dias', later: 'Mais tarde', none: 'Sem vencimento' };
  const groups = { late: [], week: [], later: [], none: [] };
  all.forEach((x) => groups[C.dueBucket(x, today())].push(x));
  let h =
    '<div class="tiles">' +
    Object.keys(names)
      .map(
        (k) =>
          '<button type="button" class="tile" data-act="due" data-arg="' +
          k +
          '" aria-pressed="' +
          (ui.due === k) +
          '"' +
          (groups[k].length ? '' : ' disabled') +
          '><span' +
          (k === 'late' && groups[k].length ? ' class="red">■ ' : '>') +
          names[k] +
          '</span><b>' +
          C.euros(Costs.total(groups[k])) +
          '</b><span class="mut small">' +
          many(groups[k].length, 'fatura', 'faturas') +
          '</span></button>'
      )
      .join('') +
    '</div>';
  const list = (groups[ui.due] || all).slice().sort(SORTS.due);
  h += list.length
    ? '<div class="tablebox"><table class="wide"><thead><tr><th>Vence</th><th>Fornecedor</th><th>Fatura</th><th class="num">Valor</th><th>Estado</th><th>Ação</th></tr></thead><tbody>' +
      list
        .map(
          (x) =>
            '<tr><td class="nw">' +
            dueText(x) +
            '</td><th scope="row">' +
            esc(who(x)) +
            '</th><td>' +
            cell(x, 't') +
            '</td><td class="num">' +
            cell(x, 'c') +
            '</td><td>' +
            Costs.STATUS[x.status] +
            (x.status === 'new' && level(x) ? '<br><span class="small ' + tone(x) + '">' + esc(alertText(x)) + '</span>' : '') +
            '</td><td>' +
            (x.status === 'new' ? btn('see', 'Verificar', 'sm', x.id) : btn('pay', 'Marcar como paga hoje', 'sm', x.id)) +
            '</td></tr>'
        )
        .join('') +
      '</tbody></table></div>'
    : empty('Não há nada por pagar.');
  const held = by('held').length;
  if (held) h += '<p class="mut">' + many(held, 'fatura retida não entra', 'faturas retidas não entram') + ' nestas contas.</p>';
  h +=
    '<section class="card"><h2>Prazo de cada fornecedor</h2><p class="mut">Em dias, a contar da data da fatura. Se a fatura trouxer a sua própria data de vencimento, é essa que vale.</p><div class="terms">' +
    Costs.groups(store.items, 'supplier')
      .sort((a, b) => a.name.localeCompare(b.name, 'pt'))
      .map((g) => {
        const id = g.items[0].id;
        const x = g.items.find((o) => o.p !== undefined);
        return (
          '<label for="term-' +
          id +
          '"><span>' +
          esc(g.name) +
          '</span><input id="term-' +
          id +
          '" data-term="' +
          id +
          '" inputmode="numeric" value="' +
          (x ? x.p : '') +
          '" placeholder="sem prazo" autocomplete="off"></label>'
        );
      })
      .join('') +
    '</div></section>';
  return h;
}

/* ---- Conciliação com o banco ---- */
const Bank = window.Bank;
const statement = () => Bank.readStatement(ui.bank.rows, ui.bank.map);
const bankResult = () => Bank.reconcile(statement(), store.items, ui.bank.picks);
/* Só se acerta o que já tinhas validado; o resto tem de passar primeiro pela verificação. */
const canTick = (r) => (r.kind === 'pay' || r.kind === 'date') && !r.wrongAccount && payable(r.move.date);
const ticked = (r) => {
  const t = ui.bank.ticks[r.move.line];
  return t === undefined ? r.sure : t;
};
const names = (r) => who(r.items[0]) + ' · ' + r.items.map((x) => x.t || 'sem número').join(' + ');

function bankReason(r) {
  if (r.wrongAccount) return ['red', '■ A conta no extrato não é a da fatura. Confirma para onde foi o dinheiro.'];
  if (r.kind === 'unchecked')
    return [
      'red',
      '■ Saiu do banco, mas a fatura ' +
        (r.items[0].status === 'held' ? 'está retida' : 'ainda não foi validada') +
        (level(r.items[0]) ? ': ' + alertText(r.items[0]).slice(2) : '') +
        '.'
    ];
  if (r.kind === 'twin') return ['red', '■ Igual a outro pagamento já encontrado. Pode ter sido pago duas vezes.'];
  if (r.kind === 'none') return ['mut', 'Sem fatura com este valor'];
  if (!payable(r.move.date)) return ['amb', '▲ A data do extrato é futura.'];
  if (!r.sure && r.kind === 'done') return ['amb', '▲ Só o valor e a data coincidem.'];
  if (!r.sure) return ['amb', '▲ Só o valor coincide. Confirma antes de marcar.'];
  if (r.items.length > 1) return ['ok', '✓ ' + r.items.length + ' faturas somam este valor'];
  if (r.kind === 'date')
    return [
      'ok',
      r.items[0].paidOn
        ? '✓ Já paga. Corrige a data, que era ' + C.showDate(r.items[0].paidOn)
        : '✓ Já paga. Fica com a data do banco'
    ];
  return ['ok', r.picked ? '✓ Escolhida por ti' : '✓ Valor e descrição coincidem'];
}
function bankTable(rows, caption) {
  const tick = rows.some(canTick);
  return (
    '<div class="tablebox"><table class="wide" aria-label="' +
    caption +
    '"><thead><tr>' +
    (tick ? '<th class="nw">Acertar</th>' : '') +
    '<th>Data</th><th>No extrato</th><th class="num">Valor</th><th>Fatura</th><th>Resultado</th></tr></thead><tbody>' +
    rows
      .map((r) => {
        const m = r.move;
        const [cls, text] = bankReason(r);
        const now = r.items.length === 1 ? r.items[0].id : 0;
        const choose = r.options.length > 1 || (r.options.length && !r.sure) || r.picked;
        return (
          '<tr>' +
          (tick
            ? '<td>' +
              (canTick(r)
                ? '<input type="checkbox" id="tick-' +
                  m.line +
                  '" data-tick="' +
                  m.line +
                  '"' +
                  (ticked(r) ? ' checked' : '') +
                  ' aria-label="Acertar ' +
                  esc(names(r)) +
                  '">'
                : '') +
              '</td>'
            : '') +
          '<td class="nw">' +
          C.showDate(m.date) +
          '</td><td>' +
          esc(m.desc) +
          '</td><td class="num">' +
          C.euros(m.c) +
          '</td><td>' +
          (choose && r.items.length < 2
            ? '<select id="pick-' +
              m.line +
              '" data-pick="' +
              m.line +
              '" aria-label="Fatura do pagamento da linha ' +
              m.line +
              '">' +
              options(
                [[0, 'Nenhuma']].concat(
                  r.options.map((o) => [o.x.id, names({ items: [o.x] }) + ' (' + Costs.STATUS[o.x.status] + ')'])
                ),
                now
              ) +
              '</select>'
            : r.items.length
              ? esc(names(r))
              : '—') +
          '</td><td class="' +
          cls +
          '">' +
          esc(text) +
          (r.kind === 'unchecked' && r.items[0].status === 'new' ? ' ' + btn('see', 'Ver', 'sm', r.items[0].id) : '') +
          '</td></tr>'
        );
      })
      .join('') +
    '</tbody></table></div>'
  );
}
function bankView() {
  if (!ui.bank)
    return (
      '<div class="drop" id="drop"><label for="bankfile">Escolhe o extrato do banco, ou larga-o aqui</label><span class="mut">Excel (.xlsx) ou CSV, tirado do site do banco. É lido aqui, não é enviado nem fica guardado.</span><input id="bankfile" type="file" accept=".xlsx,.csv,.tsv,.txt">' +
      btn('bank-example', 'Experimentar com um extrato de exemplo') +
      '</div>' +
      (store.items.length
        ? ''
        : empty('Ainda não há faturas para comparar. Adiciona-as primeiro, ou carrega o exemplo em «Adicionar».'))
    );
  const s = statement();
  const cols = [[-1, 'não há']];
  for (let k = 0; k < s.width; k++) {
    const head = ui.bank.rows.find((r) => /^dat[ae]\b/.test(C.plain(r[s.map.date] || '').trim()));
    cols.push([k, 'coluna ' + (k + 1) + (head && head[k] ? ': ' + head[k] : '')]);
  }
  let h =
    '<div class="bar between"><strong>' +
    esc(ui.bank.name) +
    (s.lines ? ' <span class="mut">' + C.showDate(s.from) + ' a ' + C.showDate(s.to) + '</span>' : '') +
    '</strong>' +
    btn('bank-close', 'Fechar extrato', 'sm') +
    '</div><details class="card"' +
    (s.moves.length && !s.unsure ? '' : ' open') +
    '><summary>Colunas do extrato</summary><div class="form">' +
    Object.keys(Bank.COLS)
      .map(
        (k) =>
          '<div><label for="bank-' +
          k +
          '">' +
          Bank.COLS[k] +
          '</label><select id="bank-' +
          k +
          '" data-bankmap="' +
          k +
          '">' +
          options(cols, s.map[k]) +
          '</select></div>'
      )
      .join('') +
    '</div></details>';
  if (!s.moves.length)
    return (
      h +
      '<div class="note bad" role="alert">Não encontrei pagamentos. Indica acima a coluna da data e a do débito ou do valor.</div>'
    );
  if (s.unsure)
    h +=
      '<div class="note warn" role="status">Não consigo distinguir o que entrou do que saiu: contei tudo como pagamento. Indica acima a coluna do débito, se houver.</div>';
  const { rows, missing } = Bank.reconcile(s, store.items, ui.bank.picks);
  const problem = (r) => r.wrongAccount || r.kind === 'unchecked' || r.kind === 'twin';
  const review = rows.filter(problem);
  const todo = rows.filter((r) => !problem(r) && (r.kind === 'pay' || r.kind === 'date'));
  const done = rows.filter((r) => !problem(r) && r.kind === 'done');
  const none = rows.filter((r) => r.kind === 'none');
  const ready = todo.filter((r) => canTick(r) && ticked(r)).reduce((n, r) => n + r.items.length, 0);
  h +=
    '<div class="card"><div class="stats">' +
    [
      [rows.length, 'pagamentos no extrato', ''],
      [todo.length, 'por acertar', 'amb'],
      [done.length, 'já batem certo', 'ok'],
      [review.length + missing.length, 'a rever', 'red'],
      [none.length, 'sem fatura', 'mut']
    ]
      .map(([n, l, c]) => '<div><b class="' + c + '">' + n + '</b><span class="mut small">' + l + '</span></div>')
      .join('') +
    '</div></div>';
  if (review.length) h += '<h2>A rever</h2>' + bankTable(review, 'A rever');
  if (missing.length)
    h +=
      '<h2>Marcadas como pagas, mas não estão no extrato</h2><p class="mut">Podem ter saído de outra conta, noutra data, ou não ter sido pagas.</p><div class="tablebox"><table class="wide"><thead><tr><th>Fornecedor</th><th>Fatura</th><th class="num">Valor</th><th>Marcada como paga em</th></tr></thead><tbody>' +
      missing
        .map(
          (x) =>
            '<tr><th scope="row">' +
            esc(who(x)) +
            '</th><td>' +
            cell(x, 't') +
            '</td><td class="num">' +
            cell(x, 'c') +
            '</td><td>' +
            C.showDate(x.paidOn) +
            '</td></tr>'
        )
        .join('') +
      '</tbody></table></div>';
  if (todo.length)
    h +=
      '<h2>Por acertar</h2>' +
      bankTable(todo, 'Por acertar') +
      '<div>' +
      (ready
        ? btn('bank-apply', 'Acertar ' + many(ready, 'fatura', 'faturas') + ' com o banco', 'primary')
        : '<span class="mut">Marca as que confirmas.</span>') +
      '</div>';
  if (done.length) h += '<h2>Já batem certo</h2>' + bankTable(done, 'Já batem certo');
  if (none.length)
    h +=
      '<h2>Pagamentos sem fatura</h2><p class="mut">Comissões, impostos ou ordenados são normais aqui. Os outros pedem uma fatura.</p>' +
      bankTable(none, 'Pagamentos sem fatura');
  return h;
}

/* ---- Custos ---- */
const Costs = window.Costs;
/* O período escolhido; se ainda não há escolha, o atual ou o último com faturas. */
function latestPeriod() {
  const now = Costs.period(today(), ui.unit);
  const all = store.items.map((x) => Costs.period(Costs.when(x), ui.unit)).filter(Boolean);
  return !all.length || all.includes(now) ? now : all.sort().pop();
}
const costPeriod = () => ui.period || latestPeriod();
const categoryOptions = () =>
  categories()
    .map((g) => '<option value="' + esc(g) + '"></option>')
    .join('');
const percent = (r) => (r * 100).toFixed(r && r < 0.1 ? 1 : 0).replace('.', ',') + '%';
const upper = (s) => s[0].toUpperCase() + s.slice(1);

function periodBar(at) {
  const unit = (id, label) =>
    '<button type="button" data-act="unit" data-arg="' + id + '" aria-pressed="' + (ui.unit === id) + '">' + label + '</button>';
  return (
    '<div class="bar between"><span class="actions unit">' +
    unit('month', 'Mês') +
    unit('week', 'Semana') +
    '</span><strong>' +
    upper(Costs.label(at, ui.unit)) +
    '</strong><span class="actions">' +
    btn('period', 'Anterior', '', Costs.shift(at, ui.unit, -1)) +
    btn('period', 'Seguinte', '', Costs.shift(at, ui.unit, 1)) +
    '</span></div>'
  );
}
function chart(at) {
  const n = 6,
    last = latestPeriod();
  const end = at > last || at < Costs.shift(last, ui.unit, 1 - n) ? at : last;
  const bars = Costs.series(store.items, ui.unit, end, n);
  const top = Math.max(1, ...bars.map((b) => b.paid));
  return (
    '<section class="card"><h2>Pago por ' +
    (ui.unit === 'month' ? 'mês' : 'semana') +
    '</h2><div class="chart">' +
    bars
      .map((b) => {
        const text = upper(Costs.label(b.start, ui.unit)) + ': ' + C.euros(b.paid);
        return (
          '<button type="button" data-act="period" data-arg="' +
          b.start +
          '" class="col' +
          (b.start === at ? ' on" aria-current="true' : '') +
          '" title="' +
          text +
          '" aria-label="' +
          text +
          '"><span class="small">' +
          (b.paid ? C.euros(b.paid).replace(/,\d\d/, '') : '–') +
          '</span><i style="height:' +
          Math.round((Math.max(0, b.paid) / top) * 110) +
          'px"></i><span class="small mut">' +
          Costs.short(b.start, ui.unit) +
          '</span></button>'
        );
      })
      .join('') +
    '</div></section>'
  );
}
/* Contra o período anterior; se este ainda decorre, di-lo, porque a comparação engana. */
function compared(at, paid) {
  const before = Costs.total(Costs.split(Costs.within(store.items, ui.unit, Costs.shift(at, ui.unit, -1))).paid);
  const running = Costs.period(today(), ui.unit) === at ? ' Período ainda a decorrer.' : '';
  if (!before) return 'Sem pagamentos no período anterior.' + running;
  const diff = paid - before;
  return (
    (diff === 0 ? 'Igual ao' : C.euros(Math.abs(diff)) + (diff > 0 ? ' a mais' : ' a menos') + ' do que no') +
    ' período anterior (' +
    C.euros(before) +
    ').' +
    running
  );
}
function drillView(list) {
  if (!ui.drill) return '';
  const [kind, value] = [ui.drill.slice(0, 2), ui.drill.slice(3)];
  const first = kind === 'fo' ? item(+value) : null;
  const picked =
    kind === 'es'
      ? Costs.split(list)[value]
      : kind === 'ca'
        ? list.filter((x) => (x.g || Costs.NONE) === value)
        : first
          ? (Costs.groups(list, 'supplier').find((g) => g.items.includes(first)) || { items: [] }).items
          : [];
  if (!picked.length) return '';
  const title = kind === 'es' ? { paid: 'Pago', open: 'Por pagar', held: 'Retido' }[value] : first ? who(first) : value;
  return (
    '<section id="drill"><h2>' +
    esc(title) +
    ': ' +
    many(picked.length, 'fatura', 'faturas') +
    '</h2><div class="tablebox"><table class="wide"><thead><tr><th>Fornecedor</th><th>Fatura</th><th>Data da fatura</th><th class="num">Valor</th><th>Estado</th><th>Paga em</th></tr></thead><tbody>' +
    picked
      .slice()
      .sort((a, b) => (b.c || 0) - (a.c || 0))
      .map(
        (x) =>
          '<tr><th scope="row">' +
          esc(who(x)) +
          '</th><td>' +
          cell(x, 't') +
          '</td><td class="nw">' +
          cell(x, 'd') +
          '</td><td class="num">' +
          cell(x, 'c') +
          '</td><td>' +
          Costs.STATUS[x.status] +
          '</td><td class="nw">' +
          (x.status !== 'paid' ? '—' : Costs.guessed(x) ? 'Sem data: usei a da fatura' : esc(C.showDate(x.paidOn))) +
          '</td></tr>'
      )
      .join('') +
    '</tbody></table></div></section>'
  );
}
/* O Excel que se atualiza sozinho. */
function excelCard() {
  const x = window.ExcelFile.state;
  const name = '<strong>' + esc(x.name) + '</strong>';
  let h = '<div class="card"><h2>Excel sempre atualizado</h2>';
  if (!x.supported)
    return (
      h + '<p class="mut">Só funciona no Chrome e no Edge, com a aplicação aberta fora do Claude. Aqui usa «Exportar».</p></div>'
    );
  const off = btn('excel-off', 'Deixar de atualizar');
  if (x.status === 'off')
    h +=
      '<p class="mut">Escolhes um ficheiro uma vez e cada alteração passa a ser gravada nele. Fica <strong>sem cifra</strong> no computador' +
      (vault ? ', mesmo com a tua palavra-passe' : '') +
      '. É só de saída: o que mudares no Excel não volta para aqui e é substituído.</p><p class="bar">' +
      btn('excel-create', 'Criar o Excel') +
      '</p>';
  else if (x.status === 'locked')
    h +=
      '<p class="red">■ ' +
      name +
      ' está desatualizado: falta autorizares o browser a gravar nele.</p><p class="bar">' +
      btn('excel-authorize', 'Voltar a ligar', 'primary') +
      off +
      '</p>';
  else if (x.status === 'error')
    h +=
      '<p class="red">■ Não consegui gravar em ' +
      name +
      '. Se está aberto no Excel, fecha-o e tenta outra vez. Também pode ter sido movido ou apagado.</p><p class="bar">' +
      btn('excel-retry', 'Tentar outra vez', 'primary') +
      off +
      '</p>';
  else h += '<p class="mut">' + name + ' está atualizado (às ' + x.at + '), sem cifra.</p><p class="bar">' + off + '</p>';
  return (
    h +
    '<details><summary>Como ligar ao Power BI</summary><ol><li>No Power BI Desktop: Obter dados → Livro do Excel, e escolhe este ficheiro.</li><li>Marca a folha «Faturas» e carrega em Carregar.</li><li>Faz o teu painel. Daí em diante, basta carregar em Atualizar.</li></ol></details></div>'
  );
}
function summaryView(at, list) {
  const s = Costs.split(list);
  const tile = (id, name, note) =>
    '<button type="button" class="tile" data-act="drill" data-arg="es:' +
    id +
    '" aria-expanded="' +
    (ui.drill === 'es:' + id) +
    '"' +
    (s[id].length ? '' : ' disabled') +
    '><span>' +
    name +
    '</span><b>' +
    C.euros(Costs.total(s[id])) +
    '</b><span class="mut small">' +
    note +
    '</span></button>';
  const waiting = s.open.filter((x) => x.status === 'new').length;
  const owed = store.items.filter((x) => x.status === 'ready' || x.status === 'new');
  const undated = store.items.filter((x) => !Costs.when(x)).length;
  const worthless = list.filter((x) => x.c === null).length;
  let h =
    '<div class="tiles">' +
    tile('paid', 'Pago', many(s.paid.length, 'fatura', 'faturas')) +
    tile('open', 'Por pagar', many(s.open.length, 'fatura', 'faturas') + (waiting ? ', ' + waiting + ' por verificar' : '')) +
    tile('held', 'Retido', many(s.held.length, 'fatura', 'faturas')) +
    '</div><p class="mut">' +
    compared(at, Costs.total(s.paid)) +
    '</p>' +
    drillView(list) +
    chart(at);
  h +=
    '<div class="card"><h2>Exportar para Excel ou Power BI</h2><p class="mut">Todas as faturas, de todos os períodos: uma linha por fatura, com categoria, estado, mês, semana e vencimento. Vai sem IBAN e <strong>sem cifra</strong>.</p>' +
    (inClaude
      ? '<p class="mut">Só funciona com a aplicação aberta fora do Claude.</p>'
      : '<p class="bar">' + btn('export-xlsx', 'Exportar ' + many(store.items.length, 'fatura', 'faturas'), 'primary') + '</p>') +
    '</div>' +
    excelCard();
  h +=
    '<p class="mut small">O que foi pago conta na data de pagamento; o que falta pagar, na data da fatura. Ao todo, em todos os períodos, faltam pagar ' +
    C.euros(Costs.total(owed)) +
    '.' +
    (undated ? ' ' + many(undated, 'fatura sem data não entra', 'faturas sem data não entram') + ' em nenhum período.' : '') +
    (worthless ? ' ' + many(worthless, 'fatura sem valor conta', 'faturas sem valor contam') + ' como zero.' : '') +
    '</p>';
  return h;
}
function groupsView(list) {
  const bySup = ui.sub === 'bysup';
  const groups = Costs.groups(list, bySup ? 'supplier' : 'category');
  return (
    '<datalist id="cats">' +
    categoryOptions() +
    '</datalist><div class="tablebox"><table class="wide"><thead><tr><th>' +
    (bySup ? 'Fornecedor</th><th>Categoria' : 'Categoria') +
    '</th><th class="num">Pago</th><th>Parte do que foi pago</th><th class="num">Por pagar</th><th class="num">Retido</th><th>Ação</th></tr></thead><tbody>' +
    groups
      .map((g) => {
        const id = g.items[0].id;
        const arg = bySup ? 'fo:' + id : 'ca:' + g.name;
        const cat = (g.items.find((x) => x.g) || { g: '' }).g;
        return (
          '<tr><th scope="row">' +
          esc(g.name) +
          '</th>' +
          (bySup
            ? '<td><input id="cat-' +
              id +
              '" data-cat="' +
              id +
              '" list="cats" value="' +
              esc(cat) +
              '" placeholder="Escolhe ou escreve" autocomplete="off" aria-label="Categoria de ' +
              esc(g.name) +
              '"></td>'
            : '') +
          '<td class="num">' +
          C.euros(g.paid) +
          '</td><td><span class="share"><i style="width:' +
          Math.round(Math.max(0, Math.min(1, g.share)) * 80) +
          'px"></i>' +
          percent(g.share) +
          '</span></td><td class="num">' +
          C.euros(g.open) +
          '</td><td class="num">' +
          C.euros(g.held) +
          '</td><td>' +
          btn('drill', ui.drill === arg ? 'Fechar' : 'Ver faturas', 'sm', arg) +
          '</td></tr>'
        );
      })
      .join('') +
    '</tbody></table></div>' +
    drillView(list)
  );
}
function costsView() {
  if (!store.items.length) return empty('Ainda não há faturas. Os custos aparecem aqui à medida que as registas e pagas.');
  const at = costPeriod();
  const list = Costs.within(store.items, ui.unit, at);
  if (ui.sub === 'summary') return periodBar(at) + summaryView(at, list);
  return periodBar(at) + (list.length ? groupsView(list) : empty('Não há faturas neste período.'));
}

/* ---- Dados ---- */
/* O que dizer sobre o ficheiro no computador e que botões mostrar. */
function dataFileNotice() {
  const f = window.DataFile.state;
  const name = esc(f.name);
  if (f.status === 'locked')
    return [name + ': falta autorizares para eu continuar a gravar.', btn('file-authorize', 'Voltar a ligar', 'sm')];
  if (f.status === 'conflict')
    return [
      name + ' e este browser têm faturas diferentes. Não mudei nada: escolhe qual vale.',
      btn('file-use-file', 'Usar o ficheiro', 'sm') + btn('file-use-browser', 'Usar o que está aqui', 'sm')
    ];
  if (f.status === 'invalid')
    return [name + ' não é um ficheiro desta aplicação, ou foi alterado. Não lhe toquei.', btn('file-off', 'Desligar', 'sm')];
  if (f.status === 'error')
    return [
      'Não consegui ler ou gravar ' + name + '. Foi movido ou apagado?',
      btn('file-retry', 'Tentar outra vez', 'sm') + btn('file-off', 'Desligar', 'sm')
    ];
  return null;
}
function folderCard() {
  const at = Remote.state.info;
  return (
    '<div class="card"><h2>Onde estão os dados</h2><p class="mut">' +
    (at ? 'Na pasta <strong class="path">' + esc(at.folder) + '</strong>. ' : '') +
    'Há uma cópia por cada dia em que mudas alguma coisa (as últimas 30), em «copias». Estão no mesmo computador: guarda também uma fora dele, de vez em quando.</p></div>'
  );
}
/* O que se junta às definições do Claude, se não se usar a extensão. */
function claudeConfig() {
  const at = Remote.state.info;
  const entry = { command: at.node, args: [at.mcp], env: { VERIFICADOR_PASTA: at.folder, VERIFICADOR_PORTA: location.port } };
  return JSON.stringify({ mcpServers: { 'verificador-faturas': entry } }, null, 2);
}
function claudeView() {
  const at = Remote.state.info;
  const last = at && at.usedByAi ? new Date(at.usedByAi).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : '';
  return (
    '<div class="card"><h2>' +
    (last ? '✓ Ligado' : 'Ainda sem pedidos do Claude') +
    '</h2><p class="mut">' +
    (last ? 'Último pedido: ' + esc(last) + '.' : 'Desde que o programa abriu, o Claude ainda não pediu nada.') +
    '</p></div>' +
    '<div class="card"><h2>O que lhe podes pedir</h2><ul class="steps"><li>«Lê estas faturas e põe-nas no Verificador.»</li><li>«Que alertas tenho por resolver?»</li><li>«Quanto tenho a pagar esta semana?»</li></ul>' +
    '<p class="mut"><strong>Não pode</strong> validar, marcar como paga, corrigir nem apagar.</p></div>' +
    '<div class="card"><h2>O que sai do computador</h2><p class="mut">As faturas que lhe deres para ler e as respostas daqui (fornecedor, NIF nos alertas, número, valor e datas; nunca IBAN) vão para o serviço da IA que usares. Não uses faturas de uma empresa sem autorização dela.</p></div>' +
    '<div class="card"><h2>Ligar</h2><p class="mut">O mais simples é instalar a extensão <strong>verificador-faturas.mcpb</strong> na aplicação do Claude para computador. Em alternativa, junta isto ao ficheiro <strong>claude_desktop_config.json</strong> do Claude e volta a abri-lo:</p>' +
    (at ? '<pre class="config">' + esc(claudeConfig()) + '</pre><p class="bar">' + btn('copy-config', 'Copiar') + '</p>' : '') +
    copyBox() +
    '</div>'
  );
}
function dataFileCard() {
  if (Remote) return folderCard();
  const f = window.DataFile.state;
  let h = '<div class="card"><h2>Ficheiro no computador</h2>';
  if (!f.supported)
    return (
      h +
      '<p class="mut">A gravação automática num ficheiro só funciona no Chrome e no Edge, com a aplicação aberta fora do Claude. Aqui usa a cópia de segurança.</p></div>'
    );
  if (f.status === 'off')
    return (
      h +
      '<p class="mut">Escolhe um ficheiro e cada alteração passa a ser gravada nele. Já tens um? Usa «Abrir o meu ficheiro».</p><p class="bar">' +
      btn('file-create', 'Criar ficheiro novo', 'primary') +
      btn('file-open', 'Abrir o meu ficheiro') +
      '</p></div>'
    );
  h +=
    '<p class="mut">' +
    (f.status === 'ok' ? 'A gravar em <strong>' + esc(f.name) + '</strong>. Última vez às ' + f.at + '.' : esc(f.name)) +
    (vault || f.status === 'password' ? ' O ficheiro é cifrado.' : ' O ficheiro não é cifrado.') +
    '</p>';
  return h + '<p class="bar">' + btn('file-off', 'Deixar de gravar neste ficheiro') + '</p></div>';
}

function copyStatus() {
  const m = copyMeta();
  if (!m.at) return 'Ainda não tens nenhuma cópia de segurança.';
  const day = new Date(m.at).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return 'Última cópia: ' + day + (m.since ? '. Já mudaste faturas depois disso.' : '. Está atualizada.');
}
function dataView() {
  let h =
    passwordCard() +
    dataFileCard() +
    '<div class="card"><h2>Guardar</h2><p class="mut">' +
    many(store.items.length, 'fatura guardada', 'faturas guardadas') +
    ' ' +
    HERE +
    '. ' +
    (store.items.length ? copyStatus() : '') +
    '</p><p class="bar">' +
    (inClaude ? '' : btn('download', 'Guardar num ficheiro', 'primary')) +
    btn('copy-backup', 'Copiar como texto') +
    '</p>' +
    copyBox() +
    '</div>';
  h +=
    '<div class="card"><h2><label for="restore">Repor uma cópia</label></h2><p class="mut">Substitui tudo o que está agora na aplicação.</p><input id="restore" type="file" accept=".json,.txt"></div>';
  h +=
    '<div class="card"><h2>Apagar tudo</h2><p class="mut">Apaga as faturas e a memória dos fornecedores. ' +
    (Remote
      ? 'As cópias diárias e o Excel não são apagados.'
      : 'Os ficheiros no computador (o de dados e o Excel) não são apagados: deixam só de estar ligados.') +
    '</p><p class="bar">' +
    (ui.confirmWipe ? btn('wipe-yes', 'Sim, apagar tudo', 'primary') + btn('wipe-no', 'Não') : btn('wipe', 'Apagar tudo…')) +
    '</p></div>';
  return h;
}

/* Verdadeiro enquanto se troca o conteúdo: sair de uma caixa por isso não é tê-la acabado de preencher. */
let drawing = false;
function render() {
  /* O que se está a escrever numa caixa de palavra-passe sobrevive a um redesenho (e só aí fica). */
  const typed = Array.from(document.querySelectorAll('input[type="password"]'), (i) => [i.id, i.value]);
  const restoreTyped = () => typed.forEach(([id, value]) => $(id) && ($(id).value = value));
  if (locked) {
    side();
    $('main').innerHTML = lockedView();
    restoreTyped();
    if (!ui.busy && $('pw-unlock')) $('pw-unlock').focus({ preventScroll: true });
    return;
  }
  /* Só volta a verificar quando os dados mudam, não a cada letra da pesquisa. */
  if (checkedFor !== store.items) {
    checked = C.checkAll(store.items, today());
    checkedFor = store.items;
  }
  const active = document.activeElement;
  const keep = active && active.id ? { id: active.id, a: active.selectionStart, b: active.selectionEnd } : null;
  /* Uma categoria ou data a meio não se perde com um redesenho (por exemplo, o ficheiro acabou de gravar). */
  if (keep && (active.dataset.cat || active.dataset.paid || active.dataset.term)) keep.value = active.value;
  side();
  let h = '<div><h1>' + TITLES[ui.sub][0] + '</h1><p class="mut">' + TITLES[ui.sub][1] + '</p></div>';
  if (Remote && Remote.state.off)
    h +=
      '<div class="note bad" role="alert"><span><strong>O programa fechou.</strong> Volta a abri-lo (ou ao Claude) e deixa esta página aberta: ' +
      (Remote.unsaved()
        ? 'o que mudaste entretanto só fica guardado nessa altura.'
        : 'até lá, nada do que mudares fica guardado.') +
      '</span></div>';
  if (storageProblem) h += '<div class="note bad" role="alert">' + esc(storageProblem) + '</div>';
  if (window.DataFile.state.status === 'password')
    h += askSecret(
      esc(window.DataFile.state.name) + ' está cifrado',
      'Escreve a palavra-passe do ficheiro. Passa a proteger também o que está neste browser.',
      'pw-file',
      'file-unlock',
      'Abrir o ficheiro',
      btn('file-off', 'Desligar')
    );
  if (ui.restoring)
    h += askSecret(
      'A cópia está cifrada',
      'Escreve a palavra-passe com que foi feita.',
      'pw-restore',
      'restore-unlock',
      'Repor a cópia',
      btn('restore-cancel', 'Cancelar')
    );
  if (copyDue())
    h +=
      '<div class="note warn" role="status"><span>' +
      copyStatus() +
      (Remote ? ' Se o computador avariar' : ' Se limpares o browser') +
      ', perdes estas faturas.</span><span class="actions">' +
      (inClaude ? btn('go', 'Fazer uma cópia', 'sm', 'data:backup') : btn('download', 'Guardar cópia agora', 'sm')) +
      btn('copy-later', 'Lembrar daqui a uma semana', 'sm') +
      '</span></div>';
  const notice = dataFileNotice();
  if (notice) h += '<div class="note bad" role="alert"><span>' + notice[0] + '</span>' + notice[1] + '</div>';
  if (ui.note)
    h +=
      '<div class="note' +
      (ui.note.bad ? ' bad' : '') +
      '" role="status"><span>' +
      esc(ui.note.text) +
      '</span>' +
      (ui.note.next ? btn('go', ui.note.next[1], 'sm primary', ui.note.next[0]) : '') +
      (ui.note.undo && undo ? btn('undo', 'Anular', 'sm') : '') +
      '</div>';
  h +=
    ui.step === 'add'
      ? addView()
      : ui.sub === 'one'
        ? oneView()
        : ui.step === 'check'
          ? listView()
          : ui.sub === 'bank'
            ? bankView()
            : ui.step === 'pay'
              ? payView()
              : ui.step === 'costs'
                ? costsView()
                : ui.sub === 'claude'
                  ? claudeView()
                  : dataView();
  drawing = true;
  $('main').innerHTML = h;
  drawing = false;
  restoreTyped();
  if (ui.jumpDrill) {
    ui.jumpDrill = false;
    if ($('drill')) $('drill').scrollIntoView({ block: 'nearest' });
  }
  if (ui.jump) {
    ui.jump = false;
    $('main').scrollIntoView();
  }
  if (keep && $(keep.id)) {
    if (keep.value !== undefined) $(keep.id).value = keep.value;
    $(keep.id).focus({ preventScroll: true });
    try {
      if (keep.a != null) $(keep.id).setSelectionRange(keep.a, keep.b);
    } catch (e) {
      /* campos sem cursor */
    }
  }
}
