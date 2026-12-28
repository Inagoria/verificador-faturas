/* Descobre os dados de uma fatura no texto de um PDF. Sem ecrã.
   Página: { w, h, items: [{ s, x, y, w, h }] }, com a origem no canto de cima e y na linha de base. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const KEYS = ['f', 'n', 't', 'd', 'v', 'c', 'i'];

  /* ---- Do PDF para linhas e pedaços ---- */
  /* Cada pedaço guarda onde começa e acaba cada letra, para se poder marcar só o valor. */
  function piece(items, page) {
    let s = '';
    const at = [];
    let end = 0;
    for (const it of items) {
      if (s && it.x - end > it.h * 0.15 && !/\s$/.test(s) && !/^\s/.test(it.s)) {
        s += ' ';
        at.push([end, it.x]);
      }
      const step = it.w / it.s.length;
      for (let k = 0; k < it.s.length; k++) at.push([it.x + k * step, it.x + (k + 1) * step]);
      s += it.s;
      end = it.x + it.w;
    }
    const h = Math.max(...items.map((i) => i.h));
    return { s, at, page, x: items[0].x, end, y: items[0].y, h };
  }
  function layout(pages) {
    const lines = [],
      pieces = [];
    pages.forEach((p, page) => {
      const rows = [];
      for (const it of p.items.filter((i) => i.s.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
        const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.min(r.h, it.h) * 0.4);
        if (row) row.items.push(it);
        else rows.push({ y: it.y, h: it.h, items: [it] });
      }
      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        let run = [];
        for (const it of row.items) {
          const last = run[run.length - 1];
          if (last && it.x - (last.x + last.w) > Math.max(last.h, it.h) * 1.1) {
            pieces.push(piece(run, page));
            run = [];
          }
          run.push(it);
        }
        pieces.push(piece(run, page));
        lines.push(piece(row.items, page));
      }
    });
    return { lines, pieces };
  }

  /* ---- O que pode ser cada campo ---- */
  const MONTHS = [
    ['janeiro', 'january', 'enero', 'janvier', 'januar', 'jan', 'ene'],
    ['fevereiro', 'february', 'febrero', 'fevrier', 'februar', 'feb', 'fev'],
    ['marco', 'march', 'marzo', 'mars', 'marz', 'mar'],
    ['abril', 'april', 'avril', 'abr', 'apr', 'avr'],
    ['maio', 'may', 'mayo', 'mai'],
    ['junho', 'june', 'junio', 'juin', 'juni', 'jun'],
    ['julho', 'july', 'julio', 'juillet', 'juli', 'jul'],
    ['agosto', 'august', 'aout', 'ago', 'aug'],
    ['setembro', 'september', 'septiembre', 'septembre', 'set', 'sep', 'sept'],
    ['outubro', 'october', 'octubre', 'octobre', 'oktober', 'out', 'oct', 'okt'],
    ['novembro', 'november', 'noviembre', 'novembre', 'nov'],
    ['dezembro', 'december', 'diciembre', 'decembre', 'dezember', 'dez', 'dec', 'dic']
  ];
  const month = (s) => MONTHS.findIndex((names) => names.includes(C.plain(s))) + 1;
  const two = (n) => String(n).padStart(2, '0');
  const DATES = [
    /(?<![\d.\/\-])\d{4}[\/.\-]\d{1,2}[\/.\-]\d{1,2}(?![\d\/\-])/g,
    /(?<![\d.\/\-])\d{1,2}[\/.\-]\d{1,2}[\/.\-](?:\d{4}|\d{2})(?![\d\/\-])/g,
    /(?<!\d)\d{1,2}(?:st|nd|rd|th|\.|º)?[ \-](?:de )?\p{L}{3,10}\.?,?[ \-](?:de )?\d{4}(?!\d)/giu,
    /(?<!\p{L})\p{L}{3,10}\.? \d{1,2}(?:st|nd|rd|th)? ?,? \d{4}(?!\d)/giu
  ];
  /* Devolve { value: dd/mm/aaaa, unsure } ou null. american: o documento escreve o mês primeiro? */
  function readDate(raw, american) {
    let x, y, m, d;
    let unsure = false;
    const s = raw.trim();
    if ((x = s.match(/^(\d{4})\D(\d{1,2})\D(\d{1,2})$/))) [, y, m, d] = x.map(Number);
    else if ((x = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/))) {
      [, d, m, y] = x.map(Number);
      if (y < 100) y += 2000;
      if (american && s.includes('/') && d <= 12 && m <= 12 && d !== m) unsure = true;
      if (m > 12 && d <= 12) [d, m] = [m, d];
    } else if ((x = s.match(/^(\d{1,2})[^\d\p{L}]*(?:(?:st|nd|rd|th)\W+)?(?:de )?(\p{L}+)\D*(\d{4})$/iu)))
      [d, m, y] = [Number(x[1]), month(x[2]), Number(x[3])];
    else if ((x = s.match(/^(\p{L}+)\D*(\d{1,2})\D+(\d{4})$/u))) [d, m, y] = [Number(x[2]), month(x[1]), Number(x[3])];
    else return null;
    const value = two(d) + '/' + two(m) + '/' + y;
    return y > 1999 && y < 2100 && C.parseDate(value) ? { value, unsure } : null;
  }

  const AMOUNT = /(?<![\d.,\/\-A-Za-z])-?\s?(?:\d{1,3}(?:[ \u00a0\u202f.,']\d{3})+|\d+)[.,]\d{2}(?![\d%\/\-]|[.,]\d|\s?%)/g;
  /* Sem cêntimos («$600», «51.6 EUR») só conta se tiver a moeda encostada. */
  const ROUND =
    /(?<=(?:[€$£₹]|\bEUR|\bRs\.?)\s?)-?\d{1,7}(?:[.,]\d)?(?![\d%]|[.,]\d)|(?<![\d.,\/\-A-Za-z])-?\d{1,7}(?:[.,]\d)?(?=\s?(?:[€$£₹]|EUR\b))/g;
  const SIGN = 'US\\$|R\\$|[€$£₹]|\\b(?:EUR|USD|GBP|BRL|CHF|CAD|AUD|SEK|NOK|DKK|PLN|INR)\\b|\\bRs\\b\\.?';
  const CURRENCY = new RegExp(SIGN, 'g'),
    SIGN_BEFORE = new RegExp('(' + SIGN + ')\\s*-?\\s*$'),
    SIGN_AFTER = new RegExp('^\\s*(' + SIGN + ')');
  const isEuro = (s) => s === '€' || s === 'EUR';
  /* Comprimento do IBAN por país: sem ele, uma palavra a seguir podia passar por parte da conta. */
  const IBAN = {};
  'NO15 BE16 DK18 FI18 NL18 SI19 AT20 EE20 LT20 LU20 CH21 HR21 LI21 LV21 BG22 DE22 GB22 IE22 CZ24 ES24 RO24 SE24 SK24 PT25 IS26 FR27 GR27 IT27 MC27 SM27 CY28 HU28 PL28 MT31'
    .split(' ')
    .forEach((x) => (IBAN[x.slice(0, 2)] = Number(x.slice(2))));
  const VAT =
    /(?<![A-Z0-9])(?:(?:AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|RO|SE|SI|SK|GB|XI|EU|CHE)[ \-]?[A-Z0-9]{0,2}(?:[ .]?\d){6,12}(?:[A-Z]\d{2}|[A-Z]{1,2})?|(?:PT[ \-]?)?[1-9]\d{2}[ .]?\d{3}[ .]?\d{3})(?![A-Za-z0-9])/g;
  const NUMBER =
    /(?<![\p{L}\d])(?:(?:FT|FS|FR|FA|ND|NC|FAC|INV|VD)\.? )?(?=[A-Z0-9\/._\-]*\d)[A-Z0-9][A-Z0-9\/._\-]*[A-Z0-9](?!\p{L})|(?<![\p{L}\d.,\/])\d(?![\p{L}\d.,\/])/giu;

  const box = (p, from, to) => ({
    page: p.page,
    x: p.at[from][0],
    w: p.at[to - 1][1] - p.at[from][0],
    y: p.y,
    h: p.h
  });
  function matches(p, re, make) {
    return [...p.s.matchAll(re)].flatMap((m) => {
      const lead = m[0].length - m[0].trimStart().length;
      const got = make(m[0].trim(), m.index + lead);
      return got
        ? [Object.assign({ from: p, start: m.index + lead, box: box(p, m.index + lead, m.index + m[0].length) }, got)]
        : [];
    });
  }
  const SELLER =
    'verkaufer|vendeur|vendedor|fornecedor|emitente|emissor|prestador|seller|from|bill from|sold by|vendido por|supplier|vendor|issued by';
  const SELLER_IN =
    /^\s*(?:vendido por|vendedor|fornecedor|emitente|sold by|bill(?:ed)? from|from|seller|supplier|vendor|verkäufer|vendeur)\s*:\s*/i;
  const HOLDER = /(titulaire du compte|titular( da conta)?|account holder|kontoinhaber|beneficiari[oa]|beneficiary)$/;
  const COMPANY =
    /(?:\b(?:lda|ltda|unipessoal|sgps|ltd|limited|inc|llc|gmbh|sarl|sas|ag|oy|ab|plc|corp|corporation|company)(?![\p{L}\d])|\bS\.? ?[AL]\.?(?: ?U\.?)?(?=\s*(?:$|[-–•·|,]))|\bb\.? ?v\.?$|\bs\.r\.l)\.?/iu;
  const letters = (s) => (s.match(/\p{L}/gu) || []).length;

  function candidates({ lines, pieces }) {
    const all = pieces.map((p) => p.s).join('\n');
    const words = C.plain(all);
    const english = /\binvoice\b|\breceipt\b/.test(words) && !/\bfatura\b|\bfactura\b/.test(words);
    const signs = all.match(CURRENCY) || [];
    /* Sem símbolo junto ao valor, vale a moeda do documento. */
    const foreign = signs.length && !signs.some(isEuro) ? signs[0] : '';
    const out = { currency: foreign };
    const each = (list, re, make) => list.flatMap((p) => matches(p, re, (s, at) => make(s, at, p)));
    out.d = out.v = DATES.flatMap((re) => each(pieces, re, (s) => readDate(s, english)));
    const amount = (s, at, p) => {
      const c = C.parseAmount(s.replace(/['\u202f]/g, ''));
      if (c === null) return null;
      const before = (p.s.slice(0, at).match(SIGN_BEFORE) || [])[1];
      const after = (p.s.slice(at + s.length).match(SIGN_AFTER) || [])[1];
      const sign = after || before;
      const minus = /-\s*(?:[€$£]|EUR)\s*$/.test(p.s.slice(0, at));
      const cents = minus ? -Math.abs(c) : c;
      return {
        value: (cents / 100).toFixed(2).replace('.', ','),
        cents,
        currency: sign ? (isEuro(sign) ? '' : sign) : foreign
      };
    };
    out.c = each(pieces, AMOUNT, amount).concat(each(pieces, ROUND, amount));
    out.signs = signs.length;
    out.n = each(pieces, VAT, (s) => {
      const v = C.squash(s);
      return v.length >= 9 && C.nifOk(v) ? { value: v.replace(/^PT/, ''), coded: /^[A-Z]/.test(v) } : null;
    });
    out.i = lines.flatMap((p) => {
      const found = [];
      for (const m of p.s.matchAll(/(?<![A-Z0-9])[A-Z]{2}\s?\d{2}/g)) {
        const size = IBAN[m[0].slice(0, 2)];
        let v = '',
          k = m.index;
        for (; size && k < p.s.length && v.length < size; k++) {
          if (/[A-Z0-9]/.test(p.s[k])) v += p.s[k];
          else if (!/[\s.\-]/.test(p.s[k])) break;
        }
        if (v.length === size && C.ibanOk(v) && !/[A-Z0-9]/.test(p.s[k] || ''))
          found.push({ from: p, start: m.index, box: box(p, m.index, k), value: C.showIban(v) });
      }
      return found;
    });
    const inside = (a, b) => a.page === b.page && Math.abs(a.y - b.y) < 1 && a.x >= b.x - 1 && a.x + a.w <= b.x + b.w + 1;
    out.n = out.n.filter((n) => !out.i.some((o) => inside(n.box, o.box)));
    out.t = each(pieces, NUMBER, (s) => (s.length > 40 ? null : { value: s })).filter(
      (t) => ![out.d, out.c, out.i].some((list) => list.some((o) => inside(t.box, o.box)))
    );
    out.f = pieces.flatMap((p) => {
      /* «Vendido por: X» e «X, Lda - Rua...»: fica só o X. */
      const lead = (p.s.match(SELLER_IN) || [''])[0].length;
      const rest = p.s.slice(lead);
      const legal = rest.match(COMPANY);
      const name = (
        legal && legal.index < 60 && letters(rest.slice(0, legal.index)) >= 3
          ? rest.slice(0, legal.index + legal[0].length)
          : rest
      ).trimEnd();
      if (letters(name) < 3 || name.length > 70) return [];
      const start = lead + name.length - name.trimStart().length;
      return [
        {
          from: p,
          start,
          box: box(p, start, lead + name.length),
          value: name.trim(),
          legal: !!legal && name.length < rest.length + 1,
          sold: lead > 0
        }
      ];
    });
    return out;
  }

  /* ---- A etiqueta de cada valor ---- */
  const tidy = (s) =>
    C.plain(s)
      .replace(/[^a-z]+/g, ' ')
      .replace(/ (mon|tue|wed|thu|fri|sat|sun)[a-z]*\s*$/, '')
      .trim();
  /* O que está escrito antes dele no mesmo pedaço, à esquerda na linha, ou por cima. */
  function labelsOf(cand, pieces) {
    const p = cand.from,
      b = cand.box,
      out = [];
    const add = (s, how, far, table) => {
      const t = tidy(s);
      if (t.length >= 2) out.push({ label: t.slice(-60), raw: s.trim().replace(/[:\s]+$/, ''), how, far, table });
    };
    add(p.s.slice(0, cand.start), 'in', 0);
    const near = pieces.filter((o) => o !== p && o.page === b.page && letters(o.s) >= 2);
    near
      .filter((o) => Math.abs(o.y - b.y) <= Math.max(o.h, b.h) * 0.6 && o.end <= b.x + 1)
      .sort((a, z) => z.end - a.end)
      .slice(0, 2)
      .forEach((o) => add(o.s, 'left', b.x - o.end));
    near
      .filter((o) => o.y < b.y - 1 && b.y - o.y <= b.h * 3.2 && o.x < b.x + b.w && o.end > b.x)
      .sort((a, z) => z.y - a.y)
      .slice(0, 1)
      .forEach((o) => {
        const table = pieces.filter((z) => z.page === o.page && Math.abs(z.y - o.y) < 2).length >= 4;
        /* Numa tabela com várias linhas, o cabeçalho não diz qual delas é. */
        const more = pieces.some(
          (z) => z.page === b.page && z.y > b.y + 1 && z.y - b.y < b.h * 4 && z.x < b.x + b.w && z.end > b.x && /\d/.test(z.s)
        );
        if (!table || !more) add(o.s, 'above', b.y - o.y, table);
      });
    return out;
  }
  /* Por ordem: quanto mais acima, mais certo. */
  const LABELS = {
    c: [
      /total a pagar|valor a pagar|montante a pagar|a pagar$|amount due|total due|balance due|amount payable|total a transferir|importe a pagar|(net|somme|montant|total) a payer|zahlbetrag|due payable|total payable/,
      /grand total|total (da )?fatura|total (do )?documento|invoice total|total (com|c) iva|total (incl|ttc)|total amount|total geral|total factura|gesamtbetrag|total to pay|total (paid )?with vat|total for this invoice|total facture|gesamt brutto|bruttosumme|total brutto/,
      /^(total|valor total|total eur|total euros?|total in eur|balance|summe|gesamt)$/
    ],
    v: [
      /vencimento|data limite|due date|date due|due on|payment due|pagar ate|pagamento ate|pay by|remit until|echeance|date limite|limite de paiement|zahlbar bis|fallig|vence( em| a)?$/,
      /^due$|^limite$/
    ],
    d: [
      /data (de )?emissao|data (da )?(fatura|factura)|invoice date|date of issue|issue date|data (do )?documento|fecha (de )?(emision|factura)|rechnungsdatum|(rechnung|facture|fatura|factura|invoice)\b.*\b(vom|du|de|of)$|date (de )?(facture|facturation)|billing date/,
      /emitid[ao]|^(data|date|issued|created|fecha|datum|vom)$|issued( on| at)?$|created( on)?$/,
      /\b(data|date)$/
    ],
    t: [
      /(fatura|factura) (n|no|nr|num|numero|n o)$|(n|no|nr|num|numero)( o)? (da |de )?(fatura|factura)$|invoice (number|no|nr|id)$|rechnungsnummer|rechnungsnr|rechnung nr$|numero de facture|facture n$/,
      /^(fatura|factura|invoice|facture|rechnung)( recibo)?$/,
      /(documento|document|receipt) (n|no|nr|number|numero|n o)$|(n|no|numero)( o)? (do )?documento$/
    ],
    n: [/\b(nif|nipc|contribuinte|vat|tax id|cif|ust|ustid|ustidnr|tva|iva)\b/]
  };
  const REJECT = {
    c: /sub ?total|iliquido|(^| )sem iva|without|excluding|excl|before tax|total (do |de )?(iva|vat|tax|imposto|desconto)|desconto|discount|pago$|paid$|^net |netto|ohne|( |^)ht$/,
    d: /vencimento|limite|due|periodo|period|pagamento|entrega|delivery|impress|carga|leistung|liefer|bestellung|order|^de$|^a$/,
    t: /encomenda|order|cliente|customer|account|conta|contribuinte|nif|vat|iva|tel|fax|phone|postal|referencia|entidade|atcud|certificado|page|pagina|seite|kunden|commande|dossier|bestell/
  };
  function byLabel(k, list, pieces) {
    let best = null;
    for (const cand of list)
      for (const l of labelsOf(cand, pieces)) {
        if (REJECT[k] && REJECT[k].test(l.label)) {
          /* A etiqueta mais próxima manda: não se salta por cima dela. */
          if (l.how !== 'above') break;
          continue;
        }
        const rank = LABELS[k].findIndex((re) => re.test(l.label));
        /* «Total» por cima de uma só linha de artigos é o total da linha, talvez sem IVA. */
        if (rank < 0 || (k === 'c' && l.table && rank === 2)) continue;
        const cost = rank * 10 + { in: 0, left: 1, above: 3 }[l.how];
        const better =
          !best ||
          cost < best.cost ||
          (cost === best.cost && (k === 'c' ? cand.cents > best.cand.cents : l.how !== 'in' && l.far < best.far));
        if (better) best = { cand, cost, far: l.far, how: 'junto a «' + l.raw.slice(-40) + '»' };
        if (l.how === 'in') break;
      }
    return best;
  }

  /* ---- Fornecedor ---- */
  const CLIENT =
    /^(bill(ed)? to|invoice to|sold to|ship to|billing address|shipping address|kaufer|acheteur|destinataire|kunde|comprador|adquirente|guest|customer|client|cliente|exmos?|faturar a|faturado a|dados do cliente|destinatario)\b/;
  const HEADING =
    /fatura|factura|invoice|receipt|recibo|original|duplicado|pagina|page|total|data|date|payment|description|descricao|rechnung|facture|adresse|address|account|sold by|^from$/;
  /* O que está por baixo de «Cliente» ou «Bill to» é meu, não do fornecedor. */
  function isClient(b, pieces) {
    return pieces.some(
      (o) =>
        o.page === b.page &&
        CLIENT.test(tidy(o.s)) &&
        b.y >= o.y - 1 &&
        b.y - o.y < o.h * 11 &&
        b.x < Math.max(o.end, o.x + 120) &&
        b.x >= o.x - o.h * 2
    );
  }
  const nif = (s) => C.squash(s).replace(/^PT/, '');
  function supplier(cands, pieces, known) {
    const mine = (c) => isClient(c.box, pieces);
    const old = cands.n.find((c) => known.some((x) => x.f && x.n && nif(x.n) === c.value));
    if (old) return { cand: old, item: known.filter((x) => x.f && x.n && nif(x.n) === old.value).pop() };
    const text = ' ' + tidy(pieces.map((p) => p.s).join(' ')) + ' ';
    const named = known.filter((x) => tidy(x.f).length >= 4 && text.includes(' ' + tidy(x.f) + ' ')).pop();
    if (named) {
      const cand = cands.f.find((c) => (' ' + tidy(c.value) + ' ').includes(' ' + tidy(named.f) + ' ') && !mine(c));
      if (cand) return { cand, item: named };
    }
    const names = cands.f.filter((c) => c.box.page === 0 && !/:$/.test(c.value) && !mine(c) && !CLIENT.test(tidy(c.value)));
    /* Primeiro o que a fatura diz ser o vendedor; depois uma firma, de preferência a que aparece mais vezes. */
    const seller =
      names.find((c) => c.sold) ||
      names.find((c) => labelsOf(c, pieces).some((l) => new RegExp('^(' + SELLER + ')$').test(l.label)));
    const times = (c) => text.split(' ' + tidy(c.value) + ' ').length;
    const company = names.filter((c) => c.legal).sort((a, b) => times(b) - times(a))[0];
    const holder = names.find((c) => labelsOf(c, pieces).some((l) => HOLDER.test(l.label)));
    const inText = pieces
      .map((p) => p.s.match(/(?:titulaire du compte|account holder|kontoinhaber|titular da conta)\s*:\s*(.{3,60})$/i))
      .find(Boolean);
    const big = names
      .filter((c) => !HEADING.test(tidy(c.value)) && letters(c.value) > c.value.length / 2 && !/[:@]/.test(c.value))
      .sort((a, b) => b.box.h - a.box.h || a.box.y - b.box.y)[0];
    if (!seller && !company && !holder && inText) {
      const p = pieces.find((x) => x.s === inText.input);
      const start = p.s.length - inText[1].length;
      return { cand: { from: p, start, box: box(p, start, p.s.length), value: inText[1].trim() }, item: null };
    }
    return { cand: seller || company || holder || big || null, item: null, weak: !(seller || company || holder) };
  }

  /* ---- Aprender ---- */
  /* De cada campo confirmado fica a etiqueta e o sítio na página (0 a 1), nunca o valor. */
  const place = (cand, pages) => {
    const p = pages[cand.box.page];
    return [Math.round(((cand.box.x + cand.box.w) / p.w) * 1000) / 1000, Math.round((cand.box.y / p.h) * 1000) / 1000];
  };
  const same = (k, a, b) =>
    k === 'c'
      ? C.parseAmount(a) === C.parseAmount(b)
      : k === 'd' || k === 'v'
        ? C.parseDate(a) === C.parseDate(b)
        : k === 'n'
          ? nif(a) === nif(b)
          : C.squash(a) === C.squash(b);
  function learn(doc, text) {
    const l = {};
    for (const k of KEYS) {
      if (k === 'f' || !text[k]) continue;
      const picked = doc.from[k] && doc.from[k].cand;
      const cand = picked && same(k, picked.value, text[k]) ? picked : doc.cands[k].find((c) => same(k, c.value, text[k]));
      if (!cand) continue;
      const near = labelsOf(cand, doc.pieces)[0];
      l[k] = [near ? near.label.slice(-40) : '', ...place(cand, doc.pages)];
    }
    return Object.keys(l).length ? l : null;
  }
  function asLearned(rule, list, doc) {
    const [label, x, y] = rule;
    const far = (c) => {
      const [a, b] = place(c, doc.pages);
      return Math.hypot(a - x, b - y);
    };
    const tagged = label ? list.filter((c) => labelsOf(c, doc.pieces).some((l) => l.label.slice(-40) === label)) : [];
    /* Sem a etiqueta, só vale se estiver mesmo no mesmo sítio. */
    const pool = tagged.length ? tagged : label ? [] : list.filter((c) => far(c) < 0.025);
    return pool.sort((a, b) => far(a) - far(b))[0] || null;
  }

  /* known: faturas já registadas, da mais antiga para a mais recente. */
  function read(pages, known) {
    const { lines, pieces } = layout(pages);
    const cands = candidates({ lines, pieces });
    const doc = { pages, pieces, cands, text: {}, from: {}, notes: [], currency: cands.currency };
    const set = (k, cand, how) => {
      doc.text[k] = cand.value;
      doc.from[k] = { cand, how };
    };
    KEYS.forEach((k) => (doc.text[k] = ''));

    /* O teu NIF, se já validaste faturas com ele: nunca é o do fornecedor. */
    const mine = new Set(known.filter((x) => x.b && C.confirmed(x)).map((x) => x.b));
    const clients = [...new Set(cands.n.filter((c) => mine.has(c.value) || isClient(c.box, pieces)).map((c) => c.value))];
    doc.buyer = clients.find((v) => mine.has(v)) || (clients.length === 1 ? clients[0] : '');
    cands.n = cands.n.filter((c) => !mine.has(c.value));
    const who = supplier(cands, pieces, known);
    if (who.item) {
      set('f', who.cand, 'fornecedor já conhecido');
      doc.text.f = who.item.f;
      if (!who.cand.from.s.includes(who.item.f) && cands.n.includes(who.cand)) doc.from.f.how = 'conhecido pelo NIF';
    } else if (who.cand) set('f', who.cand, who.weak ? 'é só um palpite: confirma' : 'parece o nome: confirma');

    const taught = who.item && known.filter((x) => x.l && C.sameSupplier(x, who.item)).pop();
    const rules = (taught && taught.l) || {};
    const euros = cands.c.filter((c) => !c.currency);
    const usable = { t: cands.t, d: cands.d, v: cands.v, c: euros, n: cands.n, i: cands.i };
    for (const k of ['v', 'd', 'c', 't', 'n', 'i']) {
      if (!rules[k]) continue;
      const cand = asLearned(rules[k], usable[k], doc);
      if (cand) set(k, cand, 'como da última vez');
    }
    for (const k of ['v', 'd', 'c', 't']) {
      if (doc.from[k]) continue;
      const hit = byLabel(k, usable[k], pieces);
      if (hit) set(k, hit.cand, hit.how);
    }
    if (doc.from.c && !cands.signs) doc.notes.push('Não vi a moeda: confirma que é em euros');
    const PAID = /^(paid|pago|paga|liquidad[oa]|acquittee?|bezahlt)$/;
    if (pieces.some((p) => PAID.test(tidy(p.s)))) doc.notes.push('A fatura diz que já foi paga');
    /* «Amount due: 0,00» num recibo: a fatura já foi paga e o valor é o total. */
    if (doc.from.c && doc.from.c.cand.cents === 0) {
      const hit = byLabel(
        'c',
        euros.filter((c) => c.cents !== 0),
        pieces
      );
      if (hit) {
        set('c', hit.cand, hit.how);
        doc.notes.push('Diz que falta pagar 0,00 €: pode já estar paga');
      }
    }
    if (!doc.from.d) {
      const left = [...new Set(cands.d.map((c) => c.value))].filter((x) => x !== doc.text.v);
      if (left.length === 1)
        set(
          'd',
          cands.d.find((c) => c.value === left[0]),
          'única data na fatura'
        );
    }
    if (!doc.from.n) {
      if (who.item && cands.n.includes(who.cand)) set('n', who.cand, 'NIF já conhecido');
      else {
        const list = cands.n.filter((c) => !isClient(c.box, pieces));
        const tagged = list.filter((c) => labelsOf(c, pieces).some((l) => LABELS.n[0].test(l.label)));
        const values = [...new Set((tagged.length ? tagged : list.filter((c) => c.coded)).map((c) => c.value))];
        if (values.length === 1)
          set(
            'n',
            (tagged.length ? tagged : list).find((c) => c.value === values[0]),
            tagged.length ? 'NIF na fatura' : 'parece um NIF: confirma'
          );
        else if (values.length > 1) doc.notes.push('Há mais do que um NIF: escolhe o do fornecedor, não o teu');
      }
    }
    if (!doc.from.i) {
      const values = [...new Set(cands.i.map((c) => c.value))];
      if (values.length === 1) set('i', cands.i[0], 'único IBAN na fatura');
      else if (values.length > 1) doc.notes.push('Há ' + values.length + ' IBAN: escolhe um');
    }
    if (['d', 'v'].some((k) => doc.from[k] && doc.from[k].cand.unsure))
      doc.notes.push('A data pode ter o mês antes do dia: confirma');
    if (!euros.length && cands.c.length) {
      doc.currency = cands.c[cands.c.length - 1].currency;
      doc.notes.push('Está em ' + doc.currency + ': escreve o valor em euros');
    }
    return doc;
  }

  /* O que se pode escolher na fatura para um campo. */
  const choices = (doc, k) => (k === 'c' ? doc.cands.c.filter((c) => !c.currency) : doc.cands[k]);

  const Capture = { KEYS, read, learn, choices, readDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = Capture;
  else root.Capture = Capture;
})(this);
