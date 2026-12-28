/* Regras e leitura de dados. Sem ecrã e sem dependências, para se poder testar. */
(function (root) {
  'use strict';
  const FIELDS = ['f', 'n', 't', 'd', 'c', 'i'];
  const NAMES = { f: 'Fornecedor', n: 'NIF', t: 'Fatura', d: 'Data', c: 'Valor', i: 'IBAN', v: 'Vencimento' };
  const STATUS = ['new', 'ready', 'held', 'paid'];

  const plain = (s) =>
    String(s == null ? '' : s)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const key = (s) => plain(s).replace(/[^a-z0-9]/g, '');
  const squash = (s) =>
    String(s || '')
      .replace(/[\s.\-]/g, '')
      .toUpperCase();

  function parseAmount(s) {
    let t = String(s == null ? '' : s).replace(/[€$£\s\u00a0]|EUR/gi, '');
    if (!/^-?\d[\d.,]*$/.test(t)) return null;
    const c = t.lastIndexOf(','),
      p = t.lastIndexOf('.');
    if (c >= 0 && p >= 0) t = c > p ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    else if (c >= 0) t = t.indexOf(',') === c ? t.replace(',', '.') : t.replace(/,/g, '');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    const n = Number(t);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  }
  const euros = (c) =>
    c == null
      ? ''
      : (c < 0 ? '-' : '') +
        (Math.abs(c) / 100)
          .toFixed(2)
          .replace('.', ',')
          .replace(/\B(?=(\d{3})+,)/g, ' ') +
        ' €';

  /* Devolve AAAA-MM-DD, ou null se não for uma data que exista. */
  function parseDate(s) {
    const t = String(s || '').trim();
    let y, m, d, x;
    if ((x = t.match(/^(\d{4})-(\d\d?)-(\d\d?)(?:[ T].*)?$/))) [, y, m, d] = x.map(Number);
    else if ((x = t.match(/^(\d\d?)[\/.\-](\d\d?)[\/.\-](\d{4}|\d\d)$/))) {
      [, d, m, y] = x.map(Number);
      if (y < 100) y += 2000;
    } else return null;
    const day = new Date(Date.UTC(y, m - 1, d));
    if (day.getUTCFullYear() !== y || day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d) return null;
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  const showDate = (s) => (/^\d{4}-\d\d-\d\d$/.test(s || '') ? s.split('-').reverse().join('/') : s || '');

  function nifOk(s) {
    const v = squash(s).replace(/^PT/, '');
    if (/^[A-Z]{2}/.test(v)) return true; /* NIF estrangeiro: não há regra aqui */
    if (!/^\d{9}$/.test(v)) return false;
    let sum = 0;
    for (let k = 0; k < 8; k++) sum += Number(v[k]) * (9 - k);
    const c = 11 - (sum % 11);
    return Number(v[8]) === (c > 9 ? 0 : c);
  }
  function ibanOk(s) {
    const v = squash(s);
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(v)) return false;
    if (v.startsWith('PT') && v.length !== 25) return false;
    let r = 0;
    for (const ch of v.slice(4) + v.slice(0, 4)) for (const d of String(parseInt(ch, 36))) r = (r * 10 + Number(d)) % 97;
    return r === 1;
  }
  const showIban = (s) => squash(s).replace(/(.{4})(?=.)/g, '$1 ');

  /* "FT 2026/0045" e "FT2026/45" são o mesmo número. */
  const invoiceKey = (s) => (plain(s).match(/[a-z]+|\d+/g) || []).map((g) => g.replace(/^0+(?=\d)/, '')).join('|');
  /* Parecido: os mesmos algarismos, sem letras nem o ano. */
  function looseKey(s) {
    const g = (String(s || '').match(/\d+/g) || []).map((x) => x.replace(/^0+(?=\d)/, ''));
    const rest = g.length > 1 ? g.filter((x) => !/^20\d\d$/.test(x)) : g;
    return (rest.length ? rest : g).join('|');
  }

  function splitText(text, separator) {
    const src = String(text).replace(/^\uFEFF/, '');
    const head = src.split('\n').find((l) => l.trim()) || '';
    const sep = separator ? separator : head.includes('\t') ? '\t' : head.includes(';') ? ';' : ',';
    const rows = [];
    let row = [],
      cell = '',
      q = false;
    for (let k = 0; k < src.length; k++) {
      const ch = src[k];
      if (q) {
        if (ch === '"') {
          if (src[k + 1] === '"') {
            cell += '"';
            k++;
          } else q = false;
        } else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === sep) {
        row.push(cell);
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (ch !== '\r') cell += ch;
    }
    row.push(cell);
    rows.push(row);
    return rows;
  }

  const HEADERS = {
    f: ['fornecedor', 'supplier', 'vendor', 'nome', 'entidade', 'nomefornecedor'],
    n: ['nif', 'vat', 'contribuinte', 'nipc', 'niffornecedor'],
    t: [
      'fatura',
      'factura',
      'numero',
      'nfatura',
      'nfactura',
      'nfaturafornecedor',
      'numerofatura',
      'numerodefatura',
      'invoice',
      'invoiceno',
      'invoicenumber',
      'documento',
      'ndocumento',
      'ndoc'
    ],
    d: ['data', 'date', 'datafatura', 'datadafatura', 'datadocumento', 'invoicedate', 'dataemissao'],
    c: ['valor', 'total', 'amount', 'montante', 'valortotal', 'totalcomiva', 'valorapagar'],
    i: ['iban', 'conta', 'contabancaria'],
    v: [
      'vencimento',
      'datavencimento',
      'datadevencimento',
      'datalimite',
      'datalimitepagamento',
      'datalimitedepagamento',
      'duedate'
    ]
  };
  const TESTS = [
    ['i', (c) => /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/i.test(c.replace(/\s/g, ''))],
    ['d', (c) => /^(\d{1,2}[\/.\-]\d{1,2}[\/.\-](\d{4}|\d\d)|\d{4}-\d\d?-\d\d?)$/.test(c)],
    ['c', (c) => /€|EUR|[.,]\d{1,2}\s*$/i.test(c) && parseAmount(c) !== null],
    ['n', (c) => /^(PT)?\s?\d{9}$/i.test(c)],
    ['t', (c) => /\d/.test(c)],
    ['f', (c) => /[A-Za-zÀ-ÿ]{3}/.test(c)]
  ];

  /* Linhas em bruto -> { rows, lines, map, width }. Primeiro os nomes do cabeçalho, depois o conteúdo. */
  function readTable(raw) {
    let rows = raw
      .map((r, k) => ({ line: k + 1, cells: r.map((c) => String(c == null ? '' : c).trim()) }))
      .filter((r) => r.cells.some(Boolean));
    const map = { f: -1, n: -1, t: -1, d: -1, c: -1, i: -1 };
    let header = false;
    if (rows.length) {
      const names = rows[0].cells.map(key);
      const named = FIELDS.filter((k) => names.some((x) => HEADERS[k].includes(x)));
      const looksData = rows[0].cells.some((c) => TESTS.slice(0, 3).some((t) => t[1](c)));
      /* Sem nomes conhecidos, só é cabeçalho se não tiver algarismos: uma fatura tem sempre algum. */
      header = !looksData && (named.length >= 2 || (rows.length > 1 && !rows[0].cells.some((c) => /\d/.test(c))));
      if (header) {
        FIELDS.forEach((k) => {
          for (const alias of HEADERS[k]) {
            const at = names.indexOf(alias);
            if (at >= 0 && !Object.values(map).includes(at)) {
              map[k] = at;
              break;
            }
          }
        });
        /* Opcional: só pelo nome, para nunca ser confundida com a data da fatura. */
        const due = names.findIndex((x) => HEADERS.v.includes(x));
        if (due >= 0) map.v = due;
        rows = rows.slice(1);
      }
    }
    const width = rows.reduce((w, r) => Math.max(w, r.cells.length), 0);
    const used = new Set(Object.values(map).filter((x) => x >= 0));
    TESTS.forEach(([field, ok]) => {
      if (map[field] >= 0) return;
      let best = -1,
        score = 0;
      for (let k = 0; k < width; k++) {
        const hits = used.has(k) ? 0 : rows.filter((r) => r.cells[k] && ok(r.cells[k])).length;
        if (hits > score) {
          best = k;
          score = hits;
        }
      }
      map[field] = best;
      if (best >= 0) used.add(best);
    });
    return { rows, map, width, header };
  }

  /* Texto de cada campo -> registo normalizado e problemas da linha. */
  function judge(text) {
    const v = {};
    FIELDS.forEach((k) => {
      v[k] = String(text[k] || '').trim();
    });
    const c = parseAmount(v.c),
      bad = [],
      warn = [];
    if (/^(sub)?total( geral)?:?$/.test(plain(v.f)) || (!v.f && !v.t && /total/.test(plain(Object.values(v).join(' ')))))
      bad.push('parece uma linha de total, não uma fatura');
    else {
      if (!v.f) bad.push('não tem fornecedor');
      if (!v.c) bad.push('não tem valor');
      else if (c === null) bad.push('não percebi o valor "' + v.c + '"');
    }
    if (!v.t) warn.push('sem número de fatura');
    if (!v.d) warn.push('sem data');
    else if (!parseDate(v.d)) warn.push('a data "' + v.d + '" não existe ou não a percebi');
    if (!v.n) warn.push('sem NIF');
    else if (!nifOk(v.n)) warn.push('o NIF "' + v.n + '" não é válido');
    if (!v.i) warn.push('sem IBAN');
    else if (!ibanOk(v.i)) warn.push('o IBAN "' + v.i + '" não passa o dígito de controlo');
    const rec = { f: v.f, n: squash(v.n), t: v.t, d: parseDate(v.d) || v.d, c, i: squash(v.i) };
    const due = String(text.v || '').trim();
    if (due) {
      const day = parseDate(due);
      if (day) rec.v = day;
      else warn.push('não percebi o vencimento "' + due + '"');
      if (day && parseDate(v.d) && day < rec.d) warn.push('o vencimento é anterior à data da fatura');
    }
    return { rec, bad, warn };
  }

  const nifKey = (x) => {
    const v = squash(x.n).replace(/^PT/, '');
    return v && nifOk(v) ? v : '';
  };
  const sameSupplier = (a, b) => (!!key(a.f) && key(a.f) === key(b.f)) || (!!nifKey(a) && nifKey(a) === nifKey(b));
  const confirmed = (x) => x.status === 'ready' || x.status === 'paid';
  /* A mesma linha importada outra vez. */
  const sameRecord = (a, b) =>
    sameSupplier(a, b) && invoiceKey(a.t) === invoiceKey(b.t) && a.d === b.d && a.c === b.c && a.i === b.i;

  /* Arruma as faturas por fornecedor e por IBAN, para não comparar cada uma com todas. */
  function indexItems(items) {
    const index = { name: new Map(), nif: new Map(), iban: new Map(), buyers: new Set(), pending: new Set() };
    const put = (map, k, x) => {
      if (k) {
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(x);
      }
    };
    for (const x of items) {
      put(index.name, key(x.f), x);
      put(index.nif, nifKey(x), x);
      put(index.iban, x.i, x);
    }
    /* A quem as faturas vêm passadas: o que já validaste é o teu NIF (ou os teus). */
    for (const x of items) if (x.b && x.b !== NOBODY) (confirmed(x) ? index.buyers : index.pending).add(x.b);
    return index;
  }

  /* O NIF que as faturas levam quando não se dá nenhum: consumidor final. */
  const NOBODY = '999999990';
  /* O que não bate certo com o costume. Só interessa antes de validar. */
  function checkUsual(x, mine, index, today, add) {
    const before = mine.filter(confirmed);
    if (x.b === NOBODY)
      add(
        1,
        'Sem o teu NIF',
        'A fatura não tem o teu NIF',
        'Foi passada a consumidor final. Pede uma nova com o NIF da empresa.',
        ['b']
      );
    else if (x.b && index.buyers.size && !index.buyers.has(x.b))
      add(
        2,
        'Outro NIF de cliente',
        'A fatura não está passada ao teu NIF',
        'Está em nome do NIF ' + x.b + ' e as que validaste estão no ' + [...index.buyers].join(' ou ') + '. Pode não ser tua.',
        ['b']
      );
    else if (x.b && !index.buyers.size && index.pending.size > 1)
      add(
        1,
        'NIF de cliente a confirmar',
        'Tens faturas passadas a NIF diferentes',
        'Esta está no ' + x.b + '. Confirma que é o teu: o que validares passa a ser o conhecido.',
        ['b']
      );
    const own = nifKey(x);
    if (own && !mine.some((o) => confirmed(o) && nifKey(o) === own)) {
      const other = before.find((o) => nifKey(o) && nifKey(o) !== own) || mine.find((o) => nifKey(o) && nifKey(o) !== own);
      if (other)
        add(
          1,
          'NIF diferente',
          'O NIF não é o do costume',
          'O nome é o mesmo, mas pode ser outra empresa. Confirma quem te está a faturar.',
          ['n'],
          other
        );
    }
    if (x.c < 0)
      add(1, 'Nota de crédito', 'É uma nota de crédito', 'Não se paga: desconta-se no próximo pagamento a este fornecedor.', [
        'c'
      ]);
    const sums = before
      .filter((o) => o.c > 0)
      .map((o) => o.c)
      .sort((a, b) => a - b);
    if (sums.length >= 2) {
      const usual = sums[Math.floor((sums.length - 1) / 2)];
      if (x.c > usual * 3 && x.c > sums[sums.length - 1] * 1.5)
        add(
          1,
          'Valor fora do habitual',
          'O valor é muito mais alto do que o costume',
          'Costuma andar pelos ' + euros(usual) + '. Confirma que não há um algarismo a mais.',
          ['c'],
          before.find((o) => o.c > 0)
        );
    }
    if (today && parseDate(x.d)) {
      const age = daysTo(today, x.d);
      if (age < -1) add(1, 'Data no futuro', 'A data da fatura ainda não chegou', 'Confirma o dia, o mês e o ano.', ['d']);
      else if (age > 365) add(1, 'Fatura antiga', 'A fatura tem mais de um ano', 'Confirma que ainda não a pagaste.', ['d']);
    }
  }

  /* Fica sempre como alerta: assim nunca é validada em conjunto com as que não têm nenhum. */
  const READ_BY_AI = 'Lida por IA';
  function checkOne(x, index, today) {
    const out = [];
    const add = (level, short, title, why, hot, ref) => out.push({ level, short, title, why, hot, ref: ref ? ref.id : null });
    /* Compara-se com o que já confirmaste e com o que chegou antes desta. */
    const isPast = (o) => o.id !== x.id && (confirmed(o) || o.id < x.id);
    const supplier = new Set((index.name.get(key(x.f)) || []).concat(index.nif.get(nifKey(x)) || []));
    const mine = [...supplier].filter(isPast).sort((a, b) => b.id - a.id);
    const name = x.f || 'Este fornecedor';
    let firstTime = false;

    if (x.i) {
      const known = mine.filter((o) => confirmed(o) && o.i).sort((a, b) => (b.okAt || 0) - (a.okAt || 0) || b.id - a.id);
      const ref = known[0] || mine.find((o) => o.status === 'new' && o.i);
      if (ref && ref.i !== x.i)
        add(
          2,
          'IBAN diferente',
          name + ' mudou de IBAN',
          (known.some((o) => o.i === x.i) ? 'Esta conta já foi usada, mas não é a última que confirmaste. ' : '') +
            'Confirma a conta por um contacto que já tinhas, não pelo que vem na fatura.',
          ['i'],
          ref
        );
      else firstTime = !known.length && !confirmed(x) && ibanOk(x.i);
      const other = (index.iban.get(x.i) || []).find((o) => isPast(o) && !sameSupplier(x, o));
      if (other)
        add(
          1,
          'IBAN de outro fornecedor',
          'O IBAN também aparece noutro fornecedor',
          'É a conta que está em ' + (other.f || 'outra fatura') + '. Confirma a quem vais pagar.',
          ['i'],
          other
        );
    }

    const dup = x.t && mine.find((o) => o.t && invoiceKey(o.t) === invoiceKey(x.t));
    if (dup)
      add(
        2,
        'Fatura repetida',
        'Esta fatura parece já ter chegado',
        (dup.c === x.c ? 'Mesmo número e mesmo valor. ' : 'Mesmo número, com valor diferente. ') +
          (dup.status === 'paid' ? 'A outra já está registada como paga.' : 'Pagar as duas pode ser pagar duas vezes.'),
        ['t', 'c'],
        dup
      );
    if (!dup && x.t && looseKey(x.t)) {
      const near = mine.find((o) => o.t && looseKey(o.t) === looseKey(x.t) && o.d !== x.d);
      if (near)
        add(
          1,
          'Número parecido',
          'Número parecido com o de outra fatura',
          'Os algarismos são os mesmos e a data é diferente. Confirma que não é a mesma.',
          ['t', 'd'],
          near
        );
    }
    if (!dup && x.c !== null && x.d) {
      const twin = mine.find((o) => o.c === x.c && o.d === x.d);
      if (twin)
        add(
          1,
          'Mesmo valor e data',
          'Duas faturas iguais no valor e no dia',
          'Pode ser legítimo. Confirma que são dois serviços diferentes.',
          ['c', 'd'],
          twin
        );
    }

    if (!confirmed(x)) checkUsual(x, mine, index, today, add);
    if (firstTime)
      add(
        1,
        'Fornecedor novo',
        'Ainda não confirmaste nenhuma conta deste fornecedor',
        'Confirma o IBAN por um contacto que não venha na fatura. Depois de a validares, este IBAN passa a ser o conhecido.',
        ['i']
      );

    if (x.i && !ibanOk(x.i))
      add(2, 'IBAN inválido', 'O IBAN não é válido', 'Não passa o dígito de controlo. Pede o IBAN correto.', ['i']);
    if (x.n && !nifOk(x.n)) add(1, 'NIF inválido', 'O NIF não é válido', 'O dígito de controlo não bate certo.', ['n']);
    if (x.d && !parseDate(x.d))
      add(1, 'Data estranha', 'Não percebi a data', '"' + x.d + '" não existe ou está num formato que não conheço.', ['d']);
    const missing = FIELDS.filter((k) => x[k] === null || x[k] === '');
    if (missing.length) add(1, 'Faltam dados', 'Faltam dados', 'Sem ' + missing.map((k) => NAMES[k]).join(', ') + '.', missing);
    if (x.a && !confirmed(x))
      add(1, READ_BY_AI, 'Lida por IA', 'Compara cada campo com a fatura antes de validares: a IA pode ter lido mal.', []);
    return out.sort((a, b) => b.level - a.level);
  }

  const check = (x, items, today) => checkOne(x, indexItems(items), today);
  /* today (AAAA-MM-DD) é opcional: sem ela não se avaliam as datas. */
  function checkAll(items, today) {
    const index = indexItems(items);
    return new Map(items.map((x) => [x.id, checkOne(x, index, today)]));
  }

  /* Só aceita o que tem a forma certa: serve para o que vem do browser ou de uma cópia. */
  /* Onde o fornecedor põe cada campo na fatura (capture.js): [etiqueta, x, y], nunca valores. */
  function cleanLayout(l) {
    const out = {};
    const part = (n) => typeof n === 'number' && n >= 0 && n <= 1.1;
    for (const k of FIELDS.concat('v')) {
      const r = l && typeof l === 'object' && Object.prototype.hasOwnProperty.call(l, k) ? l[k] : null;
      if (Array.isArray(r) && typeof r[0] === 'string' && part(r[1]) && part(r[2])) out[k] = [r[0].slice(0, 40), r[1], r[2]];
    }
    return Object.keys(out).length ? out : null;
  }
  function cleanStore(data) {
    if (!data || data.v !== 1 || !Array.isArray(data.items)) return null;
    const str = (s) => (typeof s === 'string' ? s : '');
    const seen = new Set();
    const items = [];
    for (const x of data.items) {
      if (!x || !Number.isSafeInteger(x.id) || seen.has(x.id) || !STATUS.includes(x.status)) return null;
      seen.add(x.id);
      items.push({
        id: x.id,
        f: str(x.f),
        n: str(x.n),
        t: str(x.t),
        d: str(x.d),
        c: Number.isSafeInteger(x.c) ? x.c : null,
        i: str(x.i),
        status: x.status,
        okAt: Number(x.okAt) || 0,
        paidOn: str(x.paidOn)
      });
      /* Categoria: só existe quando foi dada, para os dados antigos ficarem iguais. */
      if (str(x.g)) items[items.length - 1].g = x.g.slice(0, 60);
      if (parseDate(x.v)) items[items.length - 1].v = x.v;
      if (Number.isInteger(x.p) && x.p >= 0 && x.p <= 365) items[items.length - 1].p = x.p;
      /* NIF do cliente que vem na fatura. */
      if (/^[A-Z0-9]{5,15}$/.test(str(x.b))) items[items.length - 1].b = x.b;
      if (x.a === 1) items[items.length - 1].a = 1; /* lida por uma IA */
      const l = cleanLayout(x.l);
      if (l) items[items.length - 1].l = l;
    }
    return { v: 1, items };
  }

  /* Categoria e prazo passam do fornecedor para as faturas novas dele. */
  function inherit(records, items) {
    const having = (k) => {
      const known = [];
      for (const x of items) if (x[k] !== undefined && !known.some((o) => sameSupplier(o, x))) known.push(x);
      return known;
    };
    const known = { g: having('g'), p: having('p') };
    return records.map((r) => {
      const next = Object.assign({}, r);
      for (const k of ['g', 'p']) {
        const o = known[k].find((y) => sameSupplier(y, r));
        if (o) next[k] = o[k];
      }
      return next;
    });
  }

  /* Quando se tem de pagar: a data da própria fatura (v) ou, sem ela, o prazo do fornecedor em dias (p). */
  function dueDate(x) {
    if (parseDate(x.v)) return x.v;
    if (!Number.isInteger(x.p) || !parseDate(x.d)) return '';
    return new Date(Date.parse(x.d) + x.p * DAY).toISOString().slice(0, 10);
  }
  const daysTo = (day, from) => Math.round((Date.parse(day) - Date.parse(from)) / DAY);
  /* late: já passou; week: hoje e os 7 dias seguintes. Uma nota de crédito não se atrasa. */
  function dueBucket(x, today) {
    const day = dueDate(x);
    if (!day || x.c < 0) return 'none';
    const n = daysTo(day, today);
    return n < 0 ? 'late' : n <= 7 ? 'week' : 'later';
  }

  /* Lembrar a cópia de segurança? since: primeira alteração sem cópia; at: última cópia; later: adiado até. */
  const DAY = 86400000;
  function copyDue(meta, count, now) {
    if (!count || !meta.since || now < (meta.later || 0)) return false;
    const waited = now - meta.since;
    return meta.at ? waited >= 7 * DAY : count >= 10 || waited >= DAY;
  }

  const Core = {
    DAY,
    copyDue,
    dueDate,
    dueBucket,
    daysTo,
    FIELDS,
    NAMES,
    plain,
    key,
    squash,
    parseAmount,
    euros,
    parseDate,
    showDate,
    nifOk,
    ibanOk,
    showIban,
    invoiceKey,
    looseKey,
    splitText,
    readTable,
    judge,
    sameSupplier,
    confirmed,
    sameRecord,
    check,
    checkAll,
    READ_BY_AI,
    inherit,
    cleanStore
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  else root.Core = Core;
})(this);
