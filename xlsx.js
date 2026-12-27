/* Lê a primeira folha de um .xlsx, no browser e sem bibliotecas. */
(function (root) {
  'use strict';
  const LIMIT = 30 * 1024 * 1024;

  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader(),
      parts = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > LIMIT) {
        reader.cancel();
        throw new Error('O ficheiro é grande demais.');
      }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  function entries(buf) {
    const v = new DataView(buf);
    let end = buf.byteLength - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('Não é um ficheiro .xlsx válido.');
    const out = new Map();
    let p = v.getUint32(end + 16, true);
    for (let k = v.getUint16(end + 10, true); k > 0; k--) {
      const method = v.getUint16(p + 10, true),
        size = v.getUint32(p + 20, true);
      const nameLen = v.getUint16(p + 28, true),
        skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nameLen));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      out.set(name, { method, data: new Uint8Array(buf, start, size) });
      p += 46 + nameLen + skip;
    }
    return out;
  }

  const unescape = (s) =>
    s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) =>
      e[0] === '#'
        ? String.fromCodePoint(parseInt(e.slice(e[1] === 'x' ? 2 : 1), e[1] === 'x' ? 16 : 10))
        : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()]
    );
  const attr = (tag, name) => {
    const m = tag.match(new RegExp('(?:^|\\s)' + name + '="([^"]*)"'));
    return m ? unescape(m[1]) : '';
  };
  const texts = (xml) =>
    (xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || [])
      .map((t) => unescape(t.replace(/^<t[^>]*>|<\/t>$/g, '')))
      .join('');
  const column = (ref) => [...ref.replace(/\d+$/, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

  async function read(buf) {
    const zip = entries(buf);
    const open = async (name) => {
      const e = zip.get(name);
      if (!e) return '';
      return new TextDecoder().decode(e.method === 0 ? e.data : await inflate(e.data));
    };
    const book = await open('xl/workbook.xml');
    const first = (book.match(/<sheet\s[^>]*>/) || [''])[0];
    const rels = (await open('xl/_rels/workbook.xml.rels')).match(/<Relationship\s[^>]*>/g) || [];
    const rel = rels.find((r) => attr(r, 'Id') === attr(first, 'r:id'));
    let path = rel ? attr(rel, 'Target') : 'worksheets/sheet1.xml';
    path = path.startsWith('/') ? path.slice(1) : 'xl/' + path;
    const sheet = await open(path);
    if (!sheet) throw new Error('Não encontrei a folha de cálculo.');
    const shared = ((await open('xl/sharedStrings.xml')).match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).map(texts);
    const styles = await open('xl/styles.xml');
    const custom = new Map((styles.match(/<numFmt\s[^>]*>/g) || []).map((f) => [attr(f, 'numFmtId'), attr(f, 'formatCode')]));
    const xfs = ((styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/) || [''])[0].match(/<xf\s[^>]*>/g) || []).map((x) => {
      const id = Number(attr(x, 'numFmtId')),
        code = (custom.get(String(id)) || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      return (id >= 14 && id <= 17) || id === 22 || /[dy]/i.test(code);
    });
    const epoch = /date1904="(1|true)"/.test(book) ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);

    const rows = [];
    for (const row of sheet.match(/<row(?:\s[^>]*)?\/>|<row(?:\s[^>]*)?>[\s\S]*?<\/row>/g) || []) {
      const n = Number(attr(row.slice(0, row.indexOf('>') + 1), 'r')) || rows.length + 1;
      if (n > 20000) throw new Error('A folha tem demasiadas linhas.');
      while (rows.length < n - 1) rows.push([]);
      const cells = [];
      for (const m of row.matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = m[1] || '',
          body = m[2] || '',
          type = attr(tag, 't');
        const at = attr(tag, 'r') ? column(attr(tag, 'r')) : cells.length;
        if (at < 0 || at > 200) continue;
        const v = unescape((body.match(/<v>([\s\S]*?)<\/v>/) || ['', ''])[1]);
        let out = v;
        if (type === 's') out = shared[Number(v)] || '';
        else if (type === 'inlineStr') out = texts(body);
        else if (type === 'e') out = '';
        else if (v !== '' && type !== 'str' && type !== 'b') {
          if (xfs[Number(attr(tag, 's'))])
            out = new Date(epoch + Math.floor(Number(v)) * 864e5).toISOString().slice(0, 10).split('-').reverse().join('/');
          else if (/[.eE]/.test(v)) out = Number(v).toFixed(2).replace('.', ',');
        }
        while (cells.length < at) cells.push('');
        cells[at] = out;
      }
      rows.push(cells);
    }
    return rows;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = read;
  else root.readXlsx = read;
})(this);
