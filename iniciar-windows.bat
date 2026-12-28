@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Falta o Node.js. Instala a versao LTS de https://nodejs.org e volta a abrir.
  pause
  exit /b 1
)
node servidor\iniciar.js
pause
