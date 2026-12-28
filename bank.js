/* Conciliação: junta os pagamentos do extrato do banco às faturas. Sem ecrã; só sugere, quem decide és tu. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const DAY = 86400000;
  const COLS = { date: 'Data', desc: 'Descrição', out: 'Débito (saiu)', amount: 'Valor com sinal', type: 'Débito ou crédito' };

  /* Os extratos trazem linhas de título por cima: o separador é o das linhas com colunas. */
  function separator(text) {
    const lines = text.split('\n').slice(0, 60);
    for (const sep of ['\t', ';']) if (lines.some((l) => l.split(sep).length > 2)) return sep;
    return ',';
  }

  /* Como parseAmount, e aceita também «12,00-» e o sinal menos tipográfico. */
  function money(s) {
    const t = String(s == null ? '' : s)
      .trim()
      .replace(/[\u2212\u2013]/g, '-')
      .replace(/^\+\s*/, '');
    return C.parseAmount(/-$/.test(t) ? '-' + t.slice(0, -1) : t);
  }

  function columns(rows) {
    for (let at = 0; at < Math.min(rows.length, 40); at++) {
      const head = rows[at].map((c) => C.plain(c).trim());
      const find = (test) => head.findIndex((h) => h && test(h));
      const isDate = (h) => /^(data|date)\b/.test(h);
      let date = find((h) => isDate(h) && /mov|oper|lanc/.test(h));
      if (date < 0) date = find(isDate);
      const both = find((h) => /debito/.test(h) && /credito/.test(h));
      const out = find((h) => /debito|saida/.test(h) && !/credito/.test(h));
      let amount = find((h) => !isDate(h) && /montante|importancia|valor|quantia|amount/.test(h));
      let type = find((h) => /^(d ?\/ ?c|c ?\/ ?d|dc|tipo|natureza)\b/.test(h));
      if (both >= 0) {
        const numeric = rows.slice(at + 1).some((r) => money(r[both]) !== null);
        if (numeric && amount < 0) amount = both;
        else if (!numeric) type = both;
      }
      if (date < 0 || (out < 0 && amount < 0)) continue;
      const desc = find((h) => !isDate(h) && /descri|historico|detalhe|conceito|designa|movimento|description/.test(h));
      return { start: at + 1, map: { date, desc, out, amount: out >= 0 ? -1 : amount, type: out >= 0 ? -1 : type } };
    }
    return { start: 0, map: { date: -1, desc: -1, out: -1, amount: -1, type: -1 } };
  }

  /* Só o que saiu da conta, em cêntimos positivos. */
  function readStatement(rows, chosen) {
    const found = columns(rows);
    const map = Object.assign({}, found.map, chosen);
    const at = (r, k) => (map[k] >= 0 ? String(r[map[k]] == null ? '' : r[map[k]]).trim() : '');
    const all = [];
    rows.forEach((r, k) => {
      if (k < found.start) return;
      const date = C.parseDate(at(r, 'date'));
      const c = money(at(r, map.out >= 0 ? 'out' : 'amount'));
      if (date) all.push({ line: k + 1, date, desc: at(r, 'desc'), c, type: C.plain(at(r, 'type')) });
    });
    const typed = all.some((m) => /^d/.test(m.type));
    const signed = all.some((m) => m.c < 0);
    const isOut = (m) => m.c && (map.out >= 0 || (typed ? /^d/.test(m.type) : signed ? m.c < 0 : true));
    const dates = all.map((m) => m.date).sort();
    return {
      map,
      width: rows.reduce((n, r) => Math.max(n, r.length), 0),
      lines: all.length,
      from: dates[0] || '',
      to: dates[dates.length - 1] || '',
      /* Sem débitos, sem sinal e sem tipo não há como distinguir o que entrou do que saiu. */
      unsure: all.length > 0 && map.out < 0 && !typed && !signed,
      moves: all.filter(isOut).map((m) => ({ line: m.line, date: m.date, desc: m.desc, c: Math.abs(m.c) }))
    };
  }

  const COMMON = /^(lda|limitada|unipessoal|sociedade|empresa|companhia|comercio|servicos|portugal|grupo|para|associados)$/;
  const days = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);

  /* O que na descrição aponta para esta fatura, além do valor. */
  function evidence(m, x) {
    const text = C.plain(m.desc);
    const tokens = text.match(/[a-z0-9]+/g) || [];
    const words = (C.plain(x.f).match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 4 && !COMMON.test(w));
    /* Os bancos cortam os nomes: «LIMPEZAS MOD» vale por «Limpezas Modelo». */
    const hits = words.filter((w) => tokens.some((t) => t === w || (t.length >= 3 && w.startsWith(t) && tokens.length > 1)));
    const name =
      words.length && hits.length * 2 >= words.length && hits.some((w) => w.length >= 4) ? hits.length / words.length : 0;
    const number = C.key(x.t).length >= 4 && C.key(m.desc).includes(C.key(x.t)) ? 2 : 0;
    const account = x.i && C.squash(m.desc).includes(x.i) ? 2 : 0;
    return name + number + account;
  }
  const accountIn = (desc) => (C.squash(desc).match(/PT50\d{21}/) || [''])[0];

  /* Pode este pagamento ser desta fatura, pelas datas? */
  function plausible(m, x) {
    if (x.status === 'paid' && C.parseDate(x.paidOn)) return Math.abs(days(m.date, x.paidOn)) <= 10;
    if (!C.parseDate(x.d)) return true;
    const n = days(m.date, x.d);
    return n >= -10 && n <= 180;
  }
  const RANK = { paid: 3, ready: 2, new: 1, held: 1 };

  /* Os conjuntos de faturas que somam certo; só serve quando há exatamente um. */
  function sums(list, target) {
    const found = [];
    const go = (k, left, picked) => {
      if (found.length > 1) return;
      if (left === 0 && picked.length > 1) return void found.push(picked);
      if (k === list.length || left <= 0) return;
      go(k + 1, left - list[k].c, picked.concat(list[k]));
      go(k + 1, left, picked);
    };
    go(0, target, []);
    return found.length === 1 ? found[0] : null;
  }

  /* picks: { linha do extrato: id da fatura, ou 0 para nenhuma }, escolhido à mão. */
  function reconcile(statement, items, picks) {
    const chosen = picks || {};
    const byAmount = new Map();
    for (const x of items) {
      if (!byAmount.has(x.c)) byAmount.set(x.c, []);
      byAmount.get(x.c).push(x);
    }
    const used = new Set();
    const rows = statement.moves.map((m) => ({
      move: m,
      items: [],
      sure: false,
      picked: chosen[m.line] !== undefined,
      options: (byAmount.get(m.c) || [])
        .filter((x) => plausible(m, x))
        .map((x) => {
          const proof = evidence(m, x);
          const ref = (x.status === 'paid' && C.parseDate(x.paidOn)) || C.parseDate(x.d) || m.date;
          return { x, proof, score: proof * 10 + RANK[x.status] - Math.min(999, Math.abs(days(m.date, ref))) / 1000 };
        })
        .sort((a, b) => b.score - a.score)
    }));
    for (const r of rows) {
      const o = r.picked && r.options.find((y) => y.x.id === chosen[r.move.line]);
      if (!o || used.has(o.x.id)) continue;
      used.add(o.x.id);
      Object.assign(r, { items: [o.x], sure: true });
    }
    /* Primeiro os pares mais certos; cada fatura só serve para um pagamento. */
    const pairs = rows.flatMap((r) => (r.picked ? [] : r.options.map((o) => ({ r, o })))).sort((a, b) => b.o.score - a.o.score);
    for (const { r, o } of pairs) {
      if (r.items.length || used.has(o.x.id)) continue;
      used.add(o.x.id);
      r.items = [o.x];
      r.proof = o.proof;
    }
    for (const r of rows) {
      if (r.picked || !r.items.length) continue;
      const rival = r.options.some((o) => !used.has(o.x.id) && o.proof >= r.proof && RANK[o.x.status] >= RANK[r.items[0].status]);
      r.sure = r.proof > 0 && !rival;
    }
    /* Uma transferência para várias faturas do mesmo fornecedor. */
    for (const r of rows) {
      if (r.items.length || r.picked) continue;
      const near = items.filter(
        (x) => !used.has(x.id) && x.c > 0 && x.c < r.move.c && plausible(r.move, x) && evidence(r.move, x) > 0
      );
      for (const status of ['paid', 'ready']) {
        const pool = near.filter((x) => x.status === status);
        if (r.items.length || pool.length < 2 || pool.length > 14) continue;
        if (!pool.every((x) => C.sameSupplier(x, pool[0]))) continue;
        const set = sums(pool, r.move.c);
        if (!set) continue;
        set.forEach((x) => used.add(x.id));
        Object.assign(r, { items: set, sure: true });
      }
    }
    const text = (m) => C.key(m.desc.replace(/\d+/g, ''));
    for (const r of rows) {
      const m = r.move;
      const status = r.items.length ? r.items[0].status : '';
      /* Mesmo valor e mesma descrição, ou o fornecedor de uma fatura que outro pagamento já cobriu. */
      const twin =
        !status &&
        rows.find(
          (o) =>
            o !== r &&
            o.items.length &&
            o.move.c === m.c &&
            Math.abs(days(m.date, o.move.date)) <= 20 &&
            ((text(m) && text(m) === text(o.move)) || o.items.some((x) => evidence(m, x) > 0))
        );
      const account = accountIn(m.desc);
      r.wrongAccount = !!account && r.items.some((x) => x.i && x.i !== account);
      r.kind = twin
        ? 'twin'
        : !status
          ? 'none'
          : status === 'ready'
            ? 'pay'
            : status !== 'paid'
              ? 'unchecked'
              : r.items.every((x) => x.paidOn === m.date)
                ? 'done'
                : 'date';
    }
    /* Marcadas como pagas dentro das datas do extrato, sem pagamento correspondente. */
    const missing = items.filter(
      (x) =>
        x.status === 'paid' && !used.has(x.id) && x.paidOn >= statement.from && x.paidOn <= statement.to && x.paidOn && x.c > 0
    );
    return { rows, missing };
  }

  const Bank = { COLS, separator, money, readStatement, evidence, reconcile };
  if (typeof module !== 'undefined' && module.exports) module.exports = Bank;
  else root.Bank = Bank;
})(this);
