#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "[ERROR] Node.js y npm son necesarios para ejecutar el agente de OMNI-CORE."
  echo "Instala Node.js LTS desde https://nodejs.org o desde el gestor de paquetes de tu distribución."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[OMNI-CORE] Instalando dependencias del agente..."
  npm install
fi

export PORT="${PORT:-3000}"
exec node agent.js
