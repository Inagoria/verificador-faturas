/* O código QR das faturas portuguesas (Portaria 195/2020). Sem ecrã. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const INVOICES = { FT: 'Fatura', FS: 'Fatura simplificada', FR: 'Fatura-recibo', ND: 'Nota de débito', NC: 'Nota de crédito' };

  const ibansIn = (text) => [
    ...new Set((String(text).match(/P\s?T\s?5\s?0(?:[\s.\-]*\d){21}/gi) || []).map(C.squash).filter(C.ibanOk))
  ];

  /* Devolve null se não for um QR de fatura. bad: não é para pagar; notes: a confirmar. */
  function parse(raw) {
    const v = {};
    for (const part of String(raw).trim().split('*')) {
      const at = part.indexOf(':');
      if (at > 0) v[part.slice(0, at)] = part.slice(at + 1).trim();
    }
    if (!/^\d{9}$/.test(v.A || '') || !/^\d{8}$/.test(v.F || '') || !v.D || !v.G || !/^-?\d+(\.\d+)?$/.test(v.O || ''))
      return null;
    const notes = [],
      cents = (s) => (/^\d+(\.\d+)?$/.test(s || '') ? Math.round(Number(s) * 100) : 0);
    let c = Math.round(Number(v.O) * 100);
    const held = cents(v.P);
    if (held) {
      c -= held;
      notes.push('Descontei a retenção de ' + C.euros(held) + ' ao total de ' + C.euros(c + held));
    }
    if (v.D === 'NC') {
      c = -Math.abs(c);
      notes.push('Nota de crédito: entra com valor negativo');
    }
    if (v.D === 'FR' || v.D === 'FS') notes.push(INVOICES[v.D] + ': normalmente já está paga');
    const bad = !INVOICES[v.D]
      ? 'Não é uma fatura (documento do tipo ' + v.D + ')'
      : v.E === 'A'
        ? 'O documento está anulado'
        : '';
    return {
      text: {
        f: '',
        n: v.A,
        t: v.G,
        d: [v.F.slice(6), v.F.slice(4, 6), v.F.slice(0, 4)].join('/'),
        c: (c / 100).toFixed(2).replace('.', ','),
        i: ''
      },
      buyer: v.B || '',
      /* Alguns emissores põem o IBAN no campo livre. */
      ibans: ibansIn(v.S || ''),
      notes,
      bad
    };
  }

  const Qr = { parse, ibansIn };
  if (typeof module !== 'undefined' && module.exports) module.exports = Qr;
  else root.Qr = Qr;
})(this);
