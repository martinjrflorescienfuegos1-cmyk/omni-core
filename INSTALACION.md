# Guía de Instalación y Uso — Agente Local OMNI-CORE

## En cualquier distribución de Linux (Arch, Ubuntu, Debian, Mint, Fedora)
1. Instala Node.js si aún no lo tienes:
   - Arch / derivados: `sudo pacman -S nodejs`
   - Ubuntu / Debian / Mint: `sudo apt install -y nodejs`
   - Fedora: `sudo dnf install -y nodejs`
2. Verifica con `node -v`.
3. Descarga o copia `agent/omni-agent.js` desde el repositorio y ejecútalo:
   `node agent/omni-agent.js`
4. Déjalo abierto escuchando en `http://127.0.0.1:3000` y abre la web de OMNI-CORE.

## En Windows (PowerShell)
1. Instala Node.js LTS desde `nodejs.org` o con `winget install OpenJS.NodeJS.LTS`.
2. Abre una nueva ventana de PowerShell en la carpeta del agente y ejecuta:
   `node .\omni-agent.js`
3. Mantén la ventana abierta en `http://127.0.0.1:3000` y abre la web de OMNI-CORE.
