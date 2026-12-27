/* Teste da palavra-passe no browser: nada pode ficar legível. */
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const PASS = 'frase inventada 1',
  NEW_PASS = 'outra frase inventada';
/* Um nome que aparece no exemplo: não pode surgir em nada do que fica guardado. */
const SECRET = require('vm').runInNewContext(
  fs.readFileSync(path.join(ROOT, 'example.js'), 'utf8') + ';exampleStore().items[0].f'
);

(async () => {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, path.normalize(req.url === '/' ? 'index.html' : req.url.split('?')[0]));
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/plain' }).end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ acceptDownloads: true });
    await context.addInitScript(() => {
      if (!window.FileSystemHandle) return; /* página em branco */
      const get = async () => (await navigator.storage.getDirectory()).getFileHandle('faturas.json', { create: true });
      window.showSaveFilePicker = get;
      window.showOpenFilePicker = async () => [await get()];
      const P = FileSystemHandle.prototype;
      P.queryPermission = P.requestPermission = async () => 'granted';
    });
    const errors = [];
    context.on('weberror', (e) => errors.push(e.error().message));
    const page = await context.newPage();
    const url = `http://localhost:${server.address().port}/`;
    const act = (a, arg, p = page) =>
      p
        .locator(`[data-act="${a}"]${arg ? `[data-arg="${arg}"]` : ''}`)
        .first()
        .click();
    const sees = (t, p = page) => p.waitForSelector('text=' + t);
    const data = async (p = page) => {
      if (!(await p.locator('[data-arg="data:backup"]').count())) await act('toggle', 'data', p);
      await act('go', 'data:backup', p);
    };
    const file = () =>
      page.evaluate(async () => {
        const h = await (await navigator.storage.getDirectory()).getFileHandle('faturas.json');
        return (await h.getFile()).text();
      });
    /* Tudo o que a aplicação deixa guardado. */
    const stored = () =>
      page.evaluate(async () => {
        const link = await new Promise((resolve) => {
          const open = indexedDB.open('verificador', 1);
          open.onupgradeneeded = () => open.result.createObjectStore('link');
          open.onsuccess = () => {
            const r = open.result.transaction('link').objectStore('link').get('data');
            r.onsuccess = () => resolve((open.result.close(), r.result));
          };
        });
        return JSON.stringify(localStorage) + JSON.stringify(link && { name: link.name, synced: link.synced });
      });
    const unreadable = async (where) => {
      const all = (await stored()) + (await file());
      assert(!all.includes(SECRET), where + ': ficou legível');
    };
    const attempt = async (password, p = page) => {
      await p.fill('#pw-unlock', password);
      await p.press('#pw-unlock', 'Enter');
    };
    const unlock = async (password, p = page) => {
      await attempt(password, p);
      await p.waitForSelector('#side [data-act="lock"]');
    };

    await page.goto(url);
    await act('example-data');
    await data();
    await act('file-create');
    await sees('A gravar em');
    assert((await file()).includes(SECRET));
    assert(!(await stored()).includes(SECRET + '","n"'), 'a ligação não guarda as faturas');

    /* palavra-passe curta ou diferente não cifra */
    await page.fill('#pw-new', 'curta');
    await page.fill('#pw-again', 'curta');
    await act('protect');
    await sees('pelo menos 8');
    await page.fill('#pw-new', PASS);
    await page.fill('#pw-again', PASS + 'x');
    await act('protect');
    await sees('não são iguais');
    await page.fill('#pw-again', PASS);
    await act('protect');
    await sees('Os dados estão cifrados');
    await page.waitForTimeout(500);
    await unreadable('depois de cifrar');

    /* ao recarregar pede a palavra-passe e não mostra nada */
    await page.reload();
    await sees('Faturas protegidas');
    assert(!(await page.content()).includes(SECRET));
    await attempt('errada de todo');
    await sees('Palavra-passe errada');
    await unlock(PASS);
    await data();
    await sees('8 faturas guardadas');

    /* alterações continuam cifradas, no browser e no ficheiro */
    const before = await file();
    await act('go', 'check:table');
    await act('ok-clean');
    await page.waitForTimeout(500);
    assert.notStrictEqual(await file(), before);
    await unreadable('depois de mudar');

    /* bloquear tira tudo do ecrã */
    await act('lock');
    await sees('Faturas protegidas');
    assert(!(await page.content()).includes(SECRET));
    await unlock(PASS);

    /* cópia cifrada: com a mesma chave repõe logo */
    await data();
    const [download] = await Promise.all([page.waitForEvent('download'), act('download')]);
    const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cifra-')), 'copia.json');
    await download.saveAs(copy);
    assert(!fs.readFileSync(copy, 'utf8').includes(SECRET));
    await page.setInputFiles('#restore', copy);
    await sees('Cópia reposta');

    /* ficheiro adulterado é recusado e não é tocado */
    const good = await file();
    const broken = JSON.parse(good);
    broken.data = broken.data.slice(0, -8) + 'AAAAAAA=';
    const put = (text) =>
      page.evaluate(async (t) => {
        const h = await (await navigator.storage.getDirectory()).getFileHandle('faturas.json');
        const w = await h.createWritable();
        await w.write(t);
        await w.close();
      }, text);
    await put(JSON.stringify(broken));
    await page.reload();
    await unlock(PASS);
    await sees('ou foi alterado');
    assert.strictEqual(await file(), JSON.stringify(broken));
    await put(good);

    /* apagar tudo e abrir o ficheiro cifrado: pede a palavra-passe e não deixa cópia legível */
    await data();
    await act('wipe');
    await act('wipe-yes');
    await sees('0 faturas guardadas');
    assert.strictEqual(await file(), good);
    await act('file-open');
    await sees('está cifrado');
    await page.fill('#pw-file', 'errada de todo');
    await act('file-unlock');
    await sees('Palavra-passe errada');
    assert.strictEqual(await file(), good);
    await page.fill('#pw-file', PASS);
    await act('file-unlock');
    await sees('8 faturas guardadas');
    await unreadable('depois de abrir o ficheiro');

    /* cópia cifrada num browser sem palavra-passe: pede-a e fica cifrado */
    const other = await (await browser.newContext()).newPage();
    await other.goto(url);
    await data(other);
    await other.setInputFiles('#restore', copy);
    await sees('A cópia está cifrada', other);
    await other.fill('#pw-restore', PASS);
    await act('restore-unlock', null, other);
    await sees('Cópia reposta', other);
    assert(!(await other.evaluate(() => JSON.stringify(localStorage))).includes(SECRET));

    /* duas janelas: a segunda fecha-se quando a primeira muda a palavra-passe */
    const second = await context.newPage();
    await second.goto(url);
    await unlock(PASS, second);
    await data();
    await page.fill('#pw-off', 'errada de todo');
    await act('unprotect');
    await sees('Não mudei nada');
    await page.fill('#pw-off', PASS);
    await act('unprotect');
    await sees('Palavra-passe retirada');
    await page.waitForTimeout(500);
    assert((await file()).includes(SECRET), 'ficheiro volta a ser legível');
    assert((await stored()).includes(SECRET));
    await page.fill('#pw-new', NEW_PASS);
    await page.fill('#pw-again', NEW_PASS);
    await act('protect');
    await sees('Os dados estão cifrados');
    await sees('Faturas protegidas', second);
    await page.waitForTimeout(500);
    await unreadable('palavra-passe nova');
    await unlock(NEW_PASS, second);
    await second.waitForSelector('[data-act="lock"]');

    /* esquecida: apagar e começar de novo, sem tocar no ficheiro */
    await page.reload();
    const kept = await file();
    await act('wipe');
    await act('wipe-yes');
    await sees('Importar ficheiro');
    assert.strictEqual(await file(), kept);
    assert(!(await stored()).includes('cifrado'));

    assert.deepStrictEqual(errors, []);
    console.log('PASSOU (cifra)');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
