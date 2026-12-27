/* Escreve um .xlsx com uma folha, sem bibliotecas. columns: [nome, 'text'|'date'|'money', largura]. */
(function (root) {
  'use strict';
  const utf8 = (s) => new TextEncoder().encode(s);
  const xml = (s) =>
    String(s)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
      .slice(0, 32000)
      .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  const TABLE = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const crc32 = (bytes) => {
    let c = 0xffffffff;
    for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  /* Um .xlsx é um zip; aqui vai sem comprimir. */
  function zip(files) {
    const parts = [],
      index = [];
    let at = 0;
    for (const [name, text] of files) {
      const n = utf8(name),
        data = utf8(text);
      const common = (v, p) => {
        v.setUint16(p, 20, true);
        v.setUint16(p + 2, 0x0800, true);
        v.setUint16(p + 8, 0x21, true); /* data fixa: 1980-01-01 */
        v.setUint32(p + 10, crc32(data), true);
        v.setUint32(p + 14, data.length, true);
        v.setUint32(p + 18, data.length, true);
        v.setUint16(p + 22, n.length, true);
      };
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      common(local, 4);
      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      common(entry, 6);
      entry.setUint32(42, at, true);
      parts.push(new Uint8Array(local.buffer), n, data);
      index.push(new Uint8Array(entry.buffer), n);
      at += 30 + n.length + data.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(
      12,
      index.reduce((s, x) => s + x.length, 0),
      true
    );
    end.setUint32(16, at, true);
    const all = parts.concat(index, new Uint8Array(end.buffer));
    const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
    let p = 0;
    for (const x of all) {
      out.set(x, p);
      p += x.length;
    }
    return out;
  }

  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG = 'http://schemas.openxmlformats.org/package/2006/';
  const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const STYLE = { text: 0, date: 1, money: 2 };
  const letter = (k) => (k >= 26 ? letter(Math.floor(k / 26) - 1) : '') + String.fromCharCode(65 + (k % 26));

  function write(sheetName, columns, rows) {
    const strings = new Map();
    let uses = 0;
    const text = (s) => {
      uses++;
      if (!strings.has(s)) strings.set(s, strings.size);
      return strings.get(s);
    };
    /* O texto vai sempre como texto: uma célula que comece por = nunca é lida como fórmula. */
    const cell = (v, k, r, type, style) => {
      if (v === null || v === undefined || v === '') return '';
      const at = '<c r="' + letter(k) + r + '" s="' + style + '"';
      if (type === 'text') return at + ' t="s"><v>' + text(String(v)) + '</v></c>';
      return at + '><v>' + (type === 'date' ? Date.parse(v + 'T00:00:00Z') / 864e5 + 25569 : v) + '</v></c>';
    };
    const lines = [columns.map((c, k) => cell(c[0], k, 1, 'text', 3)).join('')].concat(
      rows.map((row, n) => row.map((v, k) => cell(v, k, n + 2, columns[k][1], STYLE[columns[k][1]])).join(''))
    );
    const area = 'A1:' + letter(columns.length - 1) + lines.length;
    const sheet =
      '<worksheet xmlns="' +
      MAIN +
      '"><dimension ref="' +
      area +
      '"/>' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' +
      columns.map((c, k) => '<col min="' + (k + 1) + '" max="' + (k + 1) + '" width="' + c[2] + '" customWidth="1"/>').join('') +
      '</cols>' +
      '<sheetData>' +
      lines.map((l, n) => '<row r="' + (n + 1) + '">' + l + '</row>').join('') +
      '</sheetData>' +
      '<autoFilter ref="' +
      area +
      '"/></worksheet>';
    const styles =
      '<styleSheet xmlns="' +
      MAIN +
      '"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4">' +
      [
        [0, 0],
        [14, 0],
        [4, 0],
        [0, 1]
      ]
        .map(
          ([f, b]) =>
            '<xf numFmtId="' + f + '" fontId="' + b + '" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>'
        )
        .join('') +
      '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
    const rel = (id, type, target) => '<Relationship Id="' + id + '" Type="' + DOC + '/' + type + '" Target="' + target + '"/>';
    const part = (name, type) => '<Override PartName="/xl/' + name + '" ContentType="' + TYPE + type + '+xml"/>';
    return zip(
      [
        [
          '[Content_Types].xml',
          '<Types xmlns="' +
            PKG +
            'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
            part('workbook.xml', 'sheet.main') +
            part('worksheets/sheet1.xml', 'worksheet') +
            part('styles.xml', 'styles') +
            part('sharedStrings.xml', 'sharedStrings') +
            '</Types>'
        ],
        [
          '_rels/.rels',
          '<Relationships xmlns="' +
            PKG +
            'relationships">' +
            rel('rId1', 'officeDocument', 'xl/workbook.xml') +
            '</Relationships>'
        ],
        [
          'xl/workbook.xml',
          '<workbook xmlns="' +
            MAIN +
            '" xmlns:r="' +
            DOC +
            '"><bookViews><workbookView/></bookViews><sheets><sheet name="' +
            xml(sheetName) +
            '" sheetId="1" r:id="rId1"/></sheets></workbook>'
        ],
        [
          'xl/_rels/workbook.xml.rels',
          '<Relationships xmlns="' +
            PKG +
            'relationships">' +
            rel('rId1', 'worksheet', 'worksheets/sheet1.xml') +
            rel('rId2', 'styles', 'styles.xml') +
            rel('rId3', 'sharedStrings', 'sharedStrings.xml') +
            '</Relationships>'
        ],
        ['xl/worksheets/sheet1.xml', sheet],
        ['xl/styles.xml', styles],
        [
          'xl/sharedStrings.xml',
          '<sst xmlns="' +
            MAIN +
            '" count="' +
            uses +
            '" uniqueCount="' +
            strings.size +
            '">' +
            [...strings.keys()].map((s) => '<si><t xml:space="preserve">' + xml(s) + '</t></si>').join('') +
            '</sst>'
        ]
      ].map(([name, body]) => [name, HEAD + body])
    );
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = write;
  else root.writeXlsx = write;
})(this);
