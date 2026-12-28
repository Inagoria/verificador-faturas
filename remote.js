/* Quando a aplicação é aberta pelo programa em servidor/, os dados ficam lá e não no browser.
   Aqui: a conversa com esse programa e a junção do que mudou dos dois lados. */
(function (root) {
  'use strict';
  const C = root.Core || require('./core.js');
  const clean = (items) => C.cleanStore({ v: 1, items }).items;
  const mapOf = (items) => new Map(clean(items).map((x) => [x.id, x]));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /* base: o último ponto em comum. Se a mesma fatura mudou nos dois lados, vale a que já está guardada (theirs).
     Devolve { items, moved, clash }: moved diz que faturas minhas mudaram de número por já estar ocupado. */
  function merge(base, mine, theirs) {
    const b = mapOf(base),
      m = mapOf(mine),
      t = mapOf(theirs);
    const items = [];
    const moved = new Map();
    let clash = 0;
    for (const [id, x] of t) {
      const was = b.get(id),
        my = m.get(id);
      if (!was || same(x, was)) {
        /* Nova do outro lado, ou só eu lhe posso ter mexido (ou apagado). */
        if (!was) items.push(x);
        else if (my) items.push(my);
      } else {
        if (!same(my, was) && !same(my, x)) clash++;
        items.push(x);
      }
    }
    let next = Math.max(0, ...b.keys(), ...m.keys(), ...t.keys()) + 1;
    for (const [id, x] of m) {
      const was = b.get(id);
      if (was) {
        /* Apagada do outro lado. */
        if (!t.has(id) && !same(x, was)) clash++;
      } else if (!t.has(id)) items.push(x);
      else if (!same(t.get(id), x)) {
        moved.set(id, next);
        items.push(Object.assign({}, x, { id: next++ }));
      }
    }
    return { items, moved, clash };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { merge };
    return;
  }
  root.Remote = null;
  if (!document.querySelector('meta[name="verificador-servidor"]')) return;

  let host = null;
  let rev = '';
  let base = [];
  let dirty = false; /* há alterações por guardar */
  let running = null;
  /* off: o programa não responde. */
  const state = { off: false, info: null };

  async function call(method, where, value) {
    const answer = await fetch('/api/' + where, {
      method,
      headers: { 'X-Verificador': '1', 'Content-Type': 'application/json' },
      body: value ? JSON.stringify(value) : undefined
    });
    return { status: answer.status, data: await answer.json() };
  }
  const reach = (off) => {
    if (state.off === off) return;
    state.off = off;
    host.changed();
  };
  /* O estado que o programa tem passa a ser o ponto em comum. */
  function agree(data) {
    rev = data.rev;
    base = data.items;
    return data;
  }

  async function send() {
    while (dirty) {
      dirty = false;
      const items = host.items();
      let r;
      try {
        r = await call('PUT', 'faturas', { rev, items });
      } catch (e) {
        dirty = true;
        return reach(true);
      }
      reach(false);
      if (r.status === 200) {
        rev = r.data.rev;
        base = items;
        host.saved();
      } else if (r.status === 409) {
        const joined = merge(base, host.items(), r.data.items);
        agree(r.data);
        host.joined(joined);
        dirty = true;
      } else if (r.status === 423) return host.lockedOutside();
      else {
        /* Disco cheio, por exemplo: tenta outra vez daqui a pouco. */
        dirty = true;
        return host.failed(r.data.error || '');
      }
    }
  }
  function push() {
    dirty = true;
    running = running || send().finally(() => (running = null));
    return running;
  }
  /* Vê se o Claude, ou outra janela, mudou alguma coisa. */
  async function look() {
    if (running || host.busy()) return;
    if (dirty) return push();
    let r;
    try {
      r = await call('GET', 'estado?rev=' + encodeURIComponent(rev));
    } catch (e) {
      return reach(true);
    }
    reach(false);
    if (state.info && r.data.usedByAi !== undefined && r.data.usedByAi !== state.info.usedByAi) {
      state.info.usedByAi = r.data.usedByAi;
      host.changed();
    }
    if (r.status !== 200 || r.data.same || running || dirty || host.busy()) return;
    const before = base;
    agree(r.data);
    if (r.data.locked) host.lockedOutside();
    else host.outside(r.data, before);
  }

  async function start(callbacks) {
    host = callbacks;
    const data = agree((await call('GET', 'estado')).data);
    call('GET', 'info').then(
      (r) => {
        state.info = r.data;
        host.changed();
      },
      () => {}
    );
    setInterval(() => document.hidden || look(), 3000);
    document.addEventListener('visibilitychange', () => document.hidden || look());
    root.addEventListener('beforeunload', (e) => dirty && e.preventDefault());
    return data;
  }
  /* Palavra-passe e apagar: devolve o estado novo, ou falha. */
  async function order(where, value) {
    const r = await call('POST', where, value || {});
    if (r.status !== 200) throw new Error(r.data.error);
    return agree(r.data);
  }
  const copy = async () => (await call('GET', 'copia')).data.text;
  root.Remote = { state, start, push, order, copy, unsaved: () => dirty || !!running };
})(this);
