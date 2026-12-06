@echo off
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js no esta instalado o no esta en el PATH.
  echo Descarga Node.js LTS desde https://nodejs.org e intentalo de nuevo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [OMNI-CORE] Instalando dependencias del agente...
  call npm install
  if %errorlevel% neq 0 (
    echo [ERROR] Fallo npm install.
    pause
    exit /b 1
  )
)

set PORT=3000
node agent.js
pause
