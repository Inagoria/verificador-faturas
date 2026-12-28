Bibliotecas de terceiros, só usadas para ler PDF e códigos QR (carregadas quando é preciso, nunca da internet):

- `jsqr.js`: jsQR 1.4.0, Apache-2.0
- `pdf.js`: pdfjs-dist 6.5.438, Apache-2.0, junto num só script

Refazer: `npm i jsqr@1.4.0 pdfjs-dist@6.5.438 esbuild`, depois
`npx esbuild lib/pdf-entry.mjs --bundle --minify --format=iife --platform=browser --target=es2022 --outfile=lib/pdf.js` e
`npx esbuild node_modules/jsqr/dist/jsQR.js --minify --outfile=lib/jsqr.js`.
