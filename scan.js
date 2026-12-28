/* Encontra códigos QR em fotografias e PDF, e o texto dos PDF, no browser. As bibliotecas só são carregadas quando são precisas. */
(function (root) {
  'use strict';
  const loaded = new Map();
  function script(src) {
    if (!loaded.has(src))
      loaded.set(
        src,
        new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = src;
          s.onload = resolve;
          s.onerror = () => {
            loaded.delete(src);
            reject(new Error('Falta o ficheiro ' + src + ' da aplicação.'));
          };
          document.head.append(s);
        })
      );
    return loaded.get(src);
  }
  function sheet(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    return { canvas, g };
  }

  /* Uma fatura pode ter mais códigos (pagamento, publicidade): tapa o que já leu e procura outra vez. */
  function codes({ canvas, g }) {
    const out = [];
    for (let k = 0; k < 5; k++) {
      const image = g.getImageData(0, 0, canvas.width, canvas.height);
      const hit = root.jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
      if (!hit) break;
      if (hit.data) out.push(hit.data);
      const p = hit.location;
      g.fillStyle = '#fff';
      g.beginPath();
      for (const c of [p.topLeftCorner, p.topRightCorner, p.bottomRightCorner, p.bottomLeftCorner]) g.lineTo(c.x, c.y);
      g.fill();
    }
    return out;
  }
  /* Deixa o ecrã atualizar-se entre leituras. */
  const breathe = () => new Promise((r) => setTimeout(r, 0));

  /* draw(tamanho) desenha a página; tenta vários tamanhos até um dar um QR de fatura. */
  async function attempt(sizes, draw) {
    const seen = new Set();
    for (const size of sizes) {
      await breathe();
      codes(await draw(size)).forEach((t) => seen.add(t));
      if ([...seen].some(root.Qr.parse)) break;
    }
    return [...seen];
  }

  async function fromImage(file) {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (e) {
      throw new Error('Não consigo abrir esta imagem. Usa JPG, PNG ou PDF.');
    }
    const longest = Math.max(bitmap.width, bitmap.height);
    const sizes = [...new Set([1600, 2600, 1000].map((s) => Math.min(s, longest)))];
    const found = await attempt(sizes, async (size) => {
      const page = sheet((bitmap.width * size) / longest, (bitmap.height * size) / longest);
      page.g.drawImage(bitmap, 0, 0, page.canvas.width, page.canvas.height);
      return page;
    });
    bitmap.close();
    return [{ codes: found, text: '' }];
  }

  /* O texto com o sítio de cada pedaço, já com a página direita. Fica de fora o que está escrito de lado. */
  function placed(items, m) {
    return items.flatMap((it) => {
      if (!it.str || !it.str.trim()) return [];
      const t = it.transform;
      const dx = m[0] * t[0] + m[2] * t[1],
        dy = m[1] * t[0] + m[3] * t[1];
      if (dx <= 0 || Math.abs(dy) > dx * 0.05) return [];
      const h = it.height || Math.hypot(t[2], t[3]);
      return [{ s: it.str, x: m[0] * t[4] + m[2] * t[5] + m[4], y: m[1] * t[4] + m[3] * t[5] + m[5], w: it.width, h }];
    });
  }
  const picture = (canvas) => new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));

  async function fromPdf(buf) {
    await script('lib/pdf.js');
    const task = root.PdfJs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, enableXfa: false, verbosity: 0 });
    const pages = [];
    try {
      const doc = await task.promise;
      for (let n = 1; n <= Math.min(doc.numPages, 30); n++) {
        const page = await doc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const longest = Math.max(base.width, base.height);
        let image = null;
        const found = await attempt([1700, 2700], async (size) => {
          const viewport = page.getViewport({ scale: size / longest });
          const s = sheet(viewport.width, viewport.height);
          await page.render({ canvas: s.canvas, canvasContext: s.g, viewport }).promise;
          image = image || (await picture(s.canvas));
          return s;
        });
        const items = (await page.getTextContent()).items;
        const text = items.map((x) => x.str || '').join(' ');
        pages.push({ codes: found, text, image, w: base.width, h: base.height, items: placed(items, base.transform) });
      }
    } catch (e) {
      throw new Error(
        e && e.name === 'PasswordException' ? 'O PDF tem palavra-passe.' : 'O PDF está estragado ou não se consegue ler.'
      );
    } finally {
      task.destroy();
    }
    return pages;
  }

  /* [{ codes: [texto dos QR], text: texto da página }]; de um PDF também { image, w, h, items } */
  async function scan(file) {
    if (file.size > 25 * 1024 * 1024) throw new Error('O ficheiro tem mais de 25 MB.');
    await script('lib/jsqr.js');
    const buf = await file.slice(0, 1024).arrayBuffer();
    const pdf = new TextDecoder('latin1').decode(buf).includes('%PDF-');
    return pdf ? fromPdf(await file.arrayBuffer()) : fromImage(file);
  }

  root.scanFile = scan;
})(this);
