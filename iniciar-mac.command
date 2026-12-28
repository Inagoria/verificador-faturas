#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "Falta o Node.js. Instala a versão LTS de https://nodejs.org e volta a abrir."
  exit 1
fi
node servidor/iniciar.js
