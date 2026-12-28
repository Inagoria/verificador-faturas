/* Um Excel no computador, regravado a cada alteração, para o Power BI ir buscar (Chrome e Edge).
   Só se escreve: nunca se leem faturas de lá. Vai sem cifra. */
(function (root) {
  'use strict';
  const { supported, links } = root.DataFile;
  const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  /* off, ok, locked (falta autorizar), error */
  const state = { supported, status: 'off', name: '', at: '' };
  let link = null;
  let host = null;
  let queue = Promise.resolve();
  let waiting = false;

  function set(status) {
    state.status = status;
    state.name = link ? link.name : '';
    if (status === 'ok') state.at = new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
    host.changed();
  }
  async function run() {
    waiting = false;
    link = (await links.get('excel')) || link;
    /* Com a aplicação bloqueada não há faturas em memória: gravar agora esvaziava o ficheiro. */
    if (!link || host.locked()) return;
    try {
      if ((await link.handle.queryPermission({ mode: 'readwrite' })) !== 'granted') return set('locked');
      if (host.locked()) return;
      const rows = root.Costs.rows(host.items());
      const mark = await root.Cifra.digest(JSON.stringify([root.Costs.COLUMNS, rows]));
      if (mark !== link.synced) {
        /* O browser escreve à parte e só troca no fim: o Power BI nunca apanha um ficheiro a meio. */
        const out = await link.handle.createWritable();
        await out.write(root.writeXlsx('Faturas', root.Costs.COLUMNS, rows));
        await out.close();
        link.synced = mark;
        await links.put('excel', link);
      }
      set('ok');
    } catch (e) {
      set('error');
    }
  }
  /* Várias alterações seguidas dão uma só gravação. */
  function sync() {
    if (!supported || !host || waiting) return queue;
    waiting = true;
    const job = () => (navigator.locks ? navigator.locks.request('verificador-excel', run) : run());
    queue = queue.then(job, job);
    return queue;
  }
  async function connect() {
    let handle;
    try {
      handle = await root.showSaveFilePicker({
        id: 'custos',
        suggestedName: 'custos-powerbi.xlsx',
        types: [{ description: 'Excel', accept: { [TYPE]: ['.xlsx'] } }]
      });
    } catch (e) {
      return; /* cancelado */
    }
    link = { handle, name: handle.name, synced: '' };
    await links.put('excel', link);
    return sync();
  }
  async function authorize() {
    try {
      await link.handle.requestPermission({ mode: 'readwrite' });
    } catch (e) {
      /* recusado: continua por autorizar */
    }
    return sync();
  }
  async function disconnect() {
    link = null;
    state.status = 'off';
    state.name = '';
    await links.put('excel', null);
  }
  function start(callbacks) {
    host = callbacks;
    return sync();
  }

  root.ExcelFile = { state, start, sync, connect, authorize, disconnect };
})(this);
