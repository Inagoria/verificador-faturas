/* Abre a aplicação no browser, com os dados guardados neste computador. */
'use strict';
const { spawn } = require('node:child_process');
const { settings, address, startOrFind } = require('./servidor.js');

const options = settings();
const url = address(options.port);

function openBrowser() {
  if (process.argv.includes('--sem-browser')) return;
  const [command, args] =
    process.platform === 'win32' ? ['explorer.exe', [url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true })
    .on('error', () => {})
    .unref();
}

(async () => {
  let server = await startOrFind(options);
  console.log('Verificador de Faturas: ' + url);
  console.log('Dados em: ' + options.folder);
  console.log('Deixa esta janela aberta enquanto o usas. Para fechar: Ctrl+C.');
  openBrowser();
  /* Já aberto pelo Claude: fica de reserva, para a aplicação não parar se o Claude fechar. */
  while (!server) {
    await new Promise((r) => setTimeout(r, 2000));
    server = await startOrFind(options);
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
