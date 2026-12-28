/* Contas dos custos: por semana ou mês, fornecedor e categoria. Sem ecrã. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const MONTHS = 'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
  const STATUS = { paid: 'Paga', ready: 'Pronta a pagar', held: 'Retida', new: 'Por verificar' };
  const NONE = 'Sem categoria';

  const utc = (iso) => new Date(iso + 'T00:00:00Z');
  const iso = (d) => d.toISOString().slice(0, 10);

  /* Paga conta na data do pagamento; por pagar, na data da fatura. */
  const when = (x) => (x.status === 'paid' && C.parseDate(x.paidOn)) || C.parseDate(x.d) || '';
  /* Paga sem data de pagamento (faturas antigas): usa-se a da fatura. */
  const guessed = (x) => x.status === 'paid' && !C.parseDate(x.paidOn);

  /* O período é sempre identificado pelo primeiro dia: dia 1, ou segunda-feira. */
  function period(date, unit) {
    if (!date) return '';
    if (unit === 'month') return date.slice(0, 8) + '01';
    const d = utc(date);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return iso(d);
  }
  function shift(start, unit, n) {
    const d = utc(start);
    if (unit === 'month') d.setUTCMonth(d.getUTCMonth() + n);
    else d.setUTCDate(d.getUTCDate() + 7 * n);
    return iso(d);
  }
  const month = (start) => MONTHS[Number(start.slice(5, 7)) - 1];
  function label(start, unit) {
    if (unit === 'month') return month(start) + ' de ' + start.slice(0, 4);
    const end = utc(start);
    end.setUTCDate(end.getUTCDate() + 6);
    return 'semana de ' + C.showDate(start) + ' a ' + C.showDate(iso(end));
  }
  const short = (start, unit) =>
    unit === 'month' ? month(start).slice(0, 3) + ' ' + start.slice(2, 4) : start.slice(8) + '/' + start.slice(5, 7);

  const total = (list) => list.reduce((s, x) => s + (x.c || 0), 0);
  const within = (items, unit, start) => items.filter((x) => period(when(x), unit) === start);
  const split = (list) => ({
    paid: list.filter((x) => x.status === 'paid'),
    open: list.filter((x) => x.status === 'ready' || x.status === 'new'),
    held: list.filter((x) => x.status === 'held')
  });

  /* Quanto se pagou em cada um dos últimos n períodos, até end. */
  function series(items, unit, end, n) {
    const sums = new Map();
    for (const x of items) {
      if (x.status !== 'paid') continue;
      const k = period(when(x), unit);
      sums.set(k, (sums.get(k) || 0) + (x.c || 0));
    }
    return Array.from({ length: n }, (_, k) => {
      const start = shift(end, unit, k - n + 1);
      return { start, paid: sums.get(start) || 0 };
    });
  }

  /* Do maior para o menor. Um fornecedor é o mesmo pelo nome ou pelo NIF, como nas regras. */
  function groups(list, by) {
    const out = [];
    for (const x of list) {
      const name = by === 'category' ? x.g || NONE : x.f || 'Sem fornecedor';
      let g = out.find((y) => (by === 'category' ? y.name === name : C.sameSupplier(y.items[0], x) || (!x.f && y.name === name)));
      if (!g) out.push((g = { name, items: [] }));
      g.items.push(x);
    }
    const all = total(split(list).paid);
    for (const g of out) {
      const s = split(g.items);
      Object.assign(g, { paid: total(s.paid), open: total(s.open), held: total(s.held) });
      g.share = all > 0 ? g.paid / all : 0;
    }
    return out.sort((a, b) => b.paid - a.paid || b.open - a.open || a.name.localeCompare(b.name, 'pt'));
  }

  /* Uma linha por fatura, com tipos certos, para o Excel e o Power BI. Sem IBAN: não faz falta às contas. */
  const COLUMNS = [
    ['Fornecedor', 'text', 28],
    ['NIF', 'text', 12],
    ['Categoria', 'text', 22],
    ['Fatura', 'text', 18],
    ['Data da fatura', 'date', 14],
    ['Valor', 'money', 13],
    ['Estado', 'text', 16],
    ['Data de pagamento', 'date', 18],
    ['Data usada', 'date', 13],
    ['Origem da data', 'text', 18],
    ['Mês', 'date', 12],
    ['Semana', 'date', 12],
    ['Vencimento', 'date', 13]
  ];
  const rows = (items) =>
    items.map((x) => {
      const w = when(x);
      const origin = !w ? 'Sem data' : x.status === 'paid' && !guessed(x) ? 'Pagamento' : 'Fatura';
      return [
        x.f,
        x.n,
        x.g || NONE,
        x.t,
        C.parseDate(x.d),
        x.c === null ? null : x.c / 100,
        STATUS[x.status],
        x.status === 'paid' ? C.parseDate(x.paidOn) : null,
        w,
        origin,
        period(w, 'month'),
        period(w, 'week'),
        C.dueDate(x)
      ];
    });

  const Costs = { STATUS, NONE, when, guessed, period, shift, label, short, total, within, split, series, groups, COLUMNS, rows };
  if (typeof module !== 'undefined' && module.exports) module.exports = Costs;
  else root.Costs = Costs;
})(this);
