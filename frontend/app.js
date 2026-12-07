const AGENT_URL = 'http://127.0.0.1:3000';
const STORAGE_KEY = 'omni_core_joycon_logic_v1';
const AGENT_RAW_URL = 'https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js';

const PORTABLE_AGENT_CODE = `const http = require('http');
const os = require('os');
const { exec } = require('child_process');

const PORT = process.env.PORT || 3000;
const HOST = '127.0.0.1';

function runCmd(cmd, timeoutMs = 2500) {
  return new Promise((resolve) => {
    exec(cmd, { timeout: timeoutMs }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: (stdout || '').trim(),
        stderr: (stderr || '').trim(),
        error: err ? err.message : null
      });
    });
  });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(payload, null, 2));
}

async function scanLinuxInputs() {
  if (process.platform !== 'linux') {
    return { usb: [], adbDevices: [], bluetoothDevices: [], controllers: [] };
  }

  const [lsusbRes, adbRes, btRes, inputRes] = await Promise.all([
    runCmd('lsusb'),
    runCmd('adb devices'),
    runCmd('bluetoothctl devices'),
    runCmd('grep -E "N: Name=|H: Handlers=" /proc/bus/input/devices')
  ]);

  const usb = [];
  if (lsusbRes.ok && lsusbRes.stdout) {
    lsusbRes.stdout.split('\\n').forEach((line) => {
      const match = line.match(/ID\\s+([0-9a-f]{4}):([0-9a-f]{4})\\s+(.*)$/i);
      if (!match) return;
      const vid = match[1].toLowerCase();
      const pid = match[2].toLowerCase();
      const label = match[3].trim();
      const category = vid === '057e' ? 'switch' : 'usb';
      usb.push({ vid, pid, label, category });
    });
  }

  const adbDevices = [];
  if (adbRes.ok && adbRes.stdout) {
    adbRes.stdout.split('\\n').slice(1).forEach((line) => {
      const parts = line.trim().split(/\\s+/);
      if (parts.length >= 2 && parts[1] === 'device') {
        adbDevices.push({ serial: parts[0], state: parts[1] });
      }
    });
  }

  const bluetoothDevices = [];
  if (btRes.ok && btRes.stdout) {
    btRes.stdout.split('\\n').forEach((line) => {
      const m = line.match(/^Device\\s+([0-9A-F:]{17})\\s+(.*)$/i);
      if (m) {
        bluetoothDevices.push({ mac: m[1], name: m[2].trim(), connected: false });
      }
    });
  }

  const controllers = [];
  if (inputRes.ok && inputRes.stdout) {
    const blocks = inputRes.stdout.split(/\\n(?=N: Name=)/);
    blocks.forEach((b) => {
      const nameMatch = b.match(/N: Name="([^"]+)"/);
      const handlerMatch = b.match(/H: Handlers=(.+)/);
      if (nameMatch && handlerMatch && /js\\d+|event\\d+/i.test(handlerMatch[1])) {
        controllers.push({
          name: nameMatch[1],
          handlers: handlerMatch[1].trim(),
          transport: 'Linux Input'
        });
      }
    });
  }

  return { usb, adbDevices, bluetoothDevices, controllers };
}

async function getPcSummary() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const usedGB = Number((usedMem / 1024 ** 3).toFixed(2));
  const totalGB = Number((totalMem / 1024 ** 3).toFixed(2));
  const usedPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : null;

  const cpus = os.cpus() || [];
  let tempC = null;

  if (process.platform === 'linux') {
    const tRes = await runCmd('cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null | head -n 1');
    if (tRes.ok && tRes.stdout) {
      const raw = Number(tRes.stdout.trim());
      if (!Number.isNaN(raw)) tempC = raw > 1000 ? Number((raw / 1000).toFixed(1)) : raw;
    }
  }

  return {
    name: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpu: {
      brand: cpus[0]?.model || 'No reportado',
      cores: cpus.length,
      tempC
    },
    memory: {
      usedGB,
      totalGB,
      usedPercent
    },
    os: {
      distro: process.platform,
      release: os.release(),
      kernel: os.release()
    }
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }

  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health') {
    return sendJson(res, 200, {
      online: true,
      hostname: os.hostname(),
      platform: process.platform,
      arch: process.arch,
      port: PORT
    });
  }

  if (urlPath === '/api/pc') {
    const data = await getPcSummary();
    return sendJson(res, 200, { ok: true, data });
  }

  if (urlPath === '/api/scan') {
    const scanned = await scanLinuxInputs();
    return sendJson(res, 200, { ok: true, ...scanned });
  }

  return sendJson(res, 404, { ok: false, error: 'Endpoint no encontrado en el agente' });
});

server.listen(PORT, HOST, () => {
  console.log(\`OMNI-CORE Agente corriendo en http://\${HOST}:\${PORT}\`);
});
`;

function downloadAgentFile() {
  const blob = new Blob([PORTABLE_AGENT_CODE], { type: 'application/javascript;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'omni-agent.js';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function openQuickGuideModal() {
  let modal = document.getElementById('agentQuickGuideModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'agentQuickGuideModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:760px;width:94%;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3>Guía Rápida — Descargar y Ejecutar Agente Local</h3>
          <button class="btn btn-ghost btn-sm" id="closeQuickGuideBtn">Cerrar</button>
        </div>
        <p class="subtitle" style="margin-bottom:10px;">
          El agente corre en tu propia computadora (<strong>http://127.0.0.1:3000</strong>) para leer hardware, USB, ADB, red y controles.
        </p>
        <div class="card" style="padding:12px;margin-bottom:10px;">
          <div class="card-title">1. Linux (Arch, Ubuntu, Debian, Mint, Fedora)</div>
          <pre style="white-space:pre-wrap;font-size:12px;margin-top:6px;"># 1) Instalar Node.js si no lo tienes:
# Arch: sudo pacman -S nodejs
# Ubuntu/Debian/Mint: sudo apt install -y nodejs
# Fedora: sudo dnf install -y nodejs

# 2) Ejecutar el agente descargado:
node ~/Descargas/omni-agent.js</pre>
        </div>
        <div class="card" style="padding:12px;margin-bottom:12px;">
          <div class="card-title">2. Windows (PowerShell)</div>
          <pre style="white-space:pre-wrap;font-size:12px;margin-top:6px;"># 1) Instalar Node.js LTS desde nodejs.org o con:
winget install OpenJS.NodeJS.LTS

# 2) Abrir PowerShell en la carpeta de Descargas y ejecutar:
node .\\omni-agent.js</pre>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <button class="btn btn-primary btn-sm" id="modalDownloadAgentBtn">Descargar omni-agent.js</button>
          <a class="btn btn-ghost btn-sm" href="${AGENT_RAW_URL}" target="_blank" rel="noopener">Ver en GitHub</a>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('closeQuickGuideBtn').onclick = () => modal.classList.add('hidden');
    document.getElementById('modalDownloadAgentBtn').onclick = downloadAgentFile;
  }
  modal.classList.remove('hidden');
}

function injectAgentActionButtons() {
  const host = document.getElementById('connectBar') || document.querySelector('.main-content');
  if (!host || document.getElementById('downloadAgentBtn')) return;

  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px;';
  wrap.innerHTML = `
    <button class="btn btn-primary btn-sm" id="downloadAgentBtn">Descargar Agente</button>
    <button class="btn btn-accent btn-sm" id="howToRunAgentBtn">Cómo ejecutarlo</button>
  `;
  host.appendChild(wrap);

  document.getElementById('downloadAgentBtn').onclick = downloadAgentFile;
  document.getElementById('howToRunAgentBtn').onclick = openQuickGuideModal;
}

const LEFT_SLOTS = [
  'btn-l',
  'btn-zl',
  'btn-minus',
  'btn-l3',
  'btn-up',
  'btn-down',
  'btn-left',
  'btn-right',
  'btn-cap',
  'btn-sl-l',
  'btn-sr-l'
];

const RIGHT_SLOTS = [
  'btn-b',
  'btn-a',
  'btn-y',
  'btn-x',
  'btn-r',
  'btn-zr',
  'btn-plus',
  'btn-r3',
  'btn-home',
  'btn-sl-r',
  'btn-sr-r'
];

const ALL_SLOTS = [...LEFT_SLOTS, ...RIGHT_SLOTS];

const BASE_MAPS = {
  nintendo_standard: {
    0: 'btn-b',
    1: 'btn-a',
    2: 'btn-y',
    3: 'btn-x',
    4: 'btn-l',
    5: 'btn-r',
    6: 'btn-zl',
    7: 'btn-zr',
    8: 'btn-minus',
    9: 'btn-plus',
    10: 'btn-l3',
    11: 'btn-r3',
    12: 'btn-up',
    13: 'btn-down',
    14: 'btn-left',
    15: 'btn-right',
    16: 'btn-home',
    17: 'btn-cap'
  },
  linux_bt_alt: {
    0: 'btn-a',
    1: 'btn-b',
    2: 'btn-x',
    3: 'btn-y',
    4: 'btn-sl-l',
    5: 'btn-sr-l',
    6: 'btn-minus',
    7: 'btn-plus',
    8: 'btn-cap',
    9: 'btn-home',
    10: 'btn-l3',
    11: 'btn-r3',
    12: 'btn-l',
    13: 'btn-zl',
    14: 'btn-up',
    15: 'btn-down',
    16: 'btn-left',
    17: 'btn-right'
  }
};

function loadSavedLogic() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

const saved = loadSavedLogic();

const state = {
  agentOnline: false,
  agentInfo: null,
  device: 'pc',
  tab: 'panel',
  knownIds: new Set(),
  pendingPrompt: null,
  vibrateResult: null,
  stressResult: null,
  pcAudit: null,
  controllers: [],
  bluetoothDevices: [],
  btTestResult: null,
  networkScan: null,
  switchCheckNote: null,
  gamepadAnimId: null,
  mappingProfile: saved?.mappingProfile || 'nintendo_standard',
  leftMap: saved?.leftMap ? { ...saved.leftMap } : { ...BASE_MAPS.nintendo_standard },
  rightMap: saved?.rightMap ? { ...saved.rightMap } : { ...BASE_MAPS.nintendo_standard },
  selectedLeftPadIndex: saved?.selectedLeftPadIndex ?? 'auto',
  selectedRightPadIndex: saved?.selectedRightPadIndex ?? 'auto',
  leftAxisIdx: saved?.leftAxisIdx || { x: 0, y: 1, invertY: false },
  rightAxisIdx: saved?.rightAxisIdx || { x: 2, y: 3, invertY: false },
  learningTarget: null,
  carbonStats: {
    L: { maxRadius: 0, restDrift: 0, jitterCount: 0, prevX: 0, prevY: 0 },
    R: { maxRadius: 0, restDrift: 0, jitterCount: 0, prevX: 0, prevY: 0 }
  },
  devices: {
    pc: { connected: false, data: null },
    android: { connected: false, serial: null, data: null },
    switch: { connected: false, vid: null, pid: null, data: null },
    tv: { connected: false, serial: null, data: null },
    ios: { connected: false, phase: 'Fase 2', data: null }
  }
};

function saveJoyconLogic() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        mappingProfile: state.mappingProfile,
        leftMap: state.leftMap,
        rightMap: state.rightMap,
        selectedLeftPadIndex: state.selectedLeftPadIndex,
        selectedRightPadIndex: state.selectedRightPadIndex,
        leftAxisIdx: state.leftAxisIdx,
        rightAxisIdx: state.rightAxisIdx
      })
    );
  } catch (_) {}
}

function valOrMissing(v, suffix = '') {
  if (v === null || v === undefined || v === '') return 'No reportado';
  return `${v}${suffix}`;
}

function getSvgArt(type) {
  const map = {
    pc: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="8" y="6" width="52" height="32" rx="4" stroke="#38bdf8" stroke-width="2.5"/><path d="M24 44H44M34 38V44" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round"/></svg>`,
    android: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="20" y="5" width="28" height="42" rx="5" stroke="#22c55e" stroke-width="2.5"/><circle cx="34" cy="41" r="2" fill="#22c55e"/></svg>`,
    switch: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="18" y="10" width="32" height="32" rx="3" stroke="#38bdf8" stroke-width="2.5"/><rect x="7" y="10" width="9" height="32" rx="4.5" stroke="#ef4444" stroke-width="2.5"/><rect x="52" y="10" width="9" height="32" rx="4.5" stroke="#ef4444" stroke-width="2.5"/></svg>`,
    tv: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="7" y="8" width="54" height="31" rx="3" stroke="#22c55e" stroke-width="2.5"/><path d="M22 45L34 39L46 45" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round"/></svg>`,
    ios: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="21" y="5" width="26" height="42" rx="6" stroke="#94a3b8" stroke-width="2.5" stroke-dasharray="4 3"/></svg>`
  };
  return map[type] || map.pc;
}

function playStereoSpeakerTest(channel = 'both') {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const osc = ctx.createOscillator();
  const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(channel === 'left' ? 440 : channel === 'right' ? 587.33 : 523.25, ctx.currentTime);
  gain.gain.setValueAtTime(0.18, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.9);

  if (panner) {
    panner.pan.setValueAtTime(channel === 'left' ? -1 : channel === 'right' ? 1 : 0, ctx.currentTime);
    osc.connect(panner);
    panner.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.92);
}

function openScreenTestOverlay() {
  let overlay = document.getElementById('screenTestOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'screenTestOverlay';
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;flex-direction:column;cursor:pointer;font-family:sans-serif;';
    document.body.appendChild(overlay);
  }
  const colors = [
    { bg: '#ef4444', fg: '#fff', name: 'ROJO PURO' },
    { bg: '#22c55e', fg: '#000', name: 'VERDE PURO' },
    { bg: '#3b82f6', fg: '#fff', name: 'AZUL PURO' },
    { bg: '#ffffff', fg: '#000', name: 'BLANCO PURO' },
    { bg: '#000000', fg: '#fff', name: 'NEGRO PURO' }
  ];
  let idx = 0;
  const paint = () => {
    const c = colors[idx];
    overlay.style.background = c.bg;
    overlay.style.color = c.fg;
    overlay.innerHTML = `<div style="padding:12px 20px;border-radius:10px;background:rgba(0,0,0,0.5);color:#fff;text-align:center;">
      <strong>${c.name}</strong><br/><small>Clic para cambiar (${idx + 1}/${colors.length}) • ESC para salir</small>
    </div>`;
  };
  paint();
  overlay.style.display = 'flex';
  overlay.onclick = () => {
    idx++;
    if (idx >= colors.length) overlay.style.display = 'none';
    else paint();
  };
  const escHandler = (e) => {
    if (e.key === 'Escape') {
      overlay.style.display = 'none';
      window.removeEventListener('keydown', escHandler);
    }
  };
  window.addEventListener('keydown', escHandler);
}

function renderConnectBar() {
  const bar = document.getElementById('connectBar');
  bar.innerHTML = `
    <input type="text" class="input" id="adbIpInput" placeholder="IP Smart TV / Fire TV / Android (ej. 192.168.0.122)" />
    <button class="btn btn-accent" id="connectAdbIpBtn">Conectar ADB IP (:5555)</button>
    <span class="subtitle" id="connectStatusMsg">Listo.</span>
  `;

  document.getElementById('connectAdbIpBtn').onclick = () => {
    const ip = document.getElementById('adbIpInput').value.trim();
    if (!ip) return;
    const msg = document.getElementById('connectStatusMsg');
    if (msg) msg.textContent = `Conectando por ADB a ${ip}:5555...`;
    fetch(`${AGENT_URL}/api/adb/connect-ip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip, port: 5555 })
    })
      .then((r) => r.json())
      .then((json) => {
        if (json.ok && json.device?.connected) {
          state.devices.tv = { connected: true, serial: json.device.serial, data: json.device };
          state.device = 'tv';
          state.tab = 'panel';
          syncNav();
          syncTabs();
          renderAll();
          if (msg) msg.textContent = `Conectado por ADB a ${valOrMissing(json.device.model)}`;
        } else if (msg) {
          msg.textContent = json.error || `No se pudo conectar a ${ip}:5555.`;
        }
      })
      .catch((e) => {
        if (msg) msg.textContent = `Error: ${e.message}`;
      });
  };

  injectAgentActionButtons();
}

function renderModeStatus() {
  const dot = document.getElementById('modeDot');
  const title = document.getElementById('modeTitle');
  const desc = document.getElementById('modeDesc');

  if (state.agentOnline) {
    dot.classList.add('live');
    title.textContent = 'Agente Local Activo';
    desc.textContent = `${state.agentInfo?.hostname || 'PC local'} (${state.agentInfo?.platform || ''}) conectado.`;
  } else {
    dot.classList.remove('live');
    title.textContent = 'Agente Local Desconectado';
    desc.textContent = 'Sin conexión a 127.0.0.1:3000. Descarga el agente o revisa cómo ejecutarlo.';
  }
}

function renderHero() {
  const hero = document.getElementById('heroCard');
  const meta = {
    pc: ['Esta Computadora', 'Hardware, kernel, auditoría interna, audio/pantalla y prueba de estrés CPU'],
    android: ['Android (ADB)', 'Kernel, pantalla, cámaras, sensores y prueba de vibración vía ADB'],
    switch: ['Nintendo Switch, Controles y Bluetooth', 'Estado USB Switch y dispositivos conectados'],
    tv: ['Smart TV / Fire TV (ADB IP)', 'Escaneo de red local (ARP/DNS/puertos) y conexión ADB por IP:5555'],
    ios: ['iPhone (Fase 2)', 'Módulo no habilitado en esta versión']
  };
  const [title, sub] = meta[state.device] || meta.pc;
  document.getElementById('deviceHeading').textContent = title;
  document.getElementById('deviceSubheading').textContent = sub;

  const cur = state.devices[state.device];
  const hasActive = state.device === 'switch' ? (cur.connected || state.controllers.length > 0 || state.bluetoothDevices.length > 0) : cur.connected;

  const statusBadge = hasActive
    ? `<span class="badge ok">Detectado</span>`
    : `<span class="badge warn">Sin conexión activa</span>`;

  const displayName = cur.connected
    ? (cur.data?.model || cur.data?.name || cur.data?.label || title)
    : `Sin ${title} conectado`;

  hero.innerHTML = `
    <div class="hero-visual">${getSvgArt(state.device)}</div>
    <div class="hero-meta">
      <h3>${displayName}</h3>
      <p>${sub}</p>
      <div class="badges">
        ${statusBadge}
        <span class="badge">Pestaña: ${state.tab.toUpperCase()}</span>
      </div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn btn-accent" id="heroActionBtn">Analizar a Fondo</button>
      <button class="btn btn-primary" id="heroDownloadAgentBtn">Descargar Agente</button>
      <button class="btn btn-ghost" id="heroGuideAgentBtn">Cómo ejecutarlo</button>
    </div>
  `;

  document.getElementById('heroActionBtn').onclick = () => pollAgentAndDevices();
  document.getElementById('heroDownloadAgentBtn').onclick = downloadAgentFile;
  document.getElementById('heroGuideAgentBtn').onclick = openQuickGuideModal;
}

function kvRows(pairs) {
  return `<div class="kv-list">${pairs
    .map(([k, v]) => `<div class="kv-row"><span class="kv-key">${k}</span><span class="kv-val">${v}</span></div>`)
    .join('')}</div>`;
}

function renderTab() {
  const container = document.getElementById('tabView');
  const cur = state.devices[state.device];

  if (!cur.connected || !cur.data) {
    container.innerHTML = `
      <div class="card">
        <div class="card-title">Agente Local y Guía Rápida</div>
        <p class="subtitle" style="margin-bottom:10px;">
          ${
            state.agentOnline
              ? 'Agente conectado en http://127.0.0.1:3000. Conecta un dispositivo o pulsa Analizar a Fondo.'
              : 'Descarga omni-agent.js y ejecútalo en tu PC (Linux o Windows) para conectar este panel con tu hardware.'
          }
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="tabDownloadAgentBtn">Descargar Agente</button>
          <button class="btn btn-accent btn-sm" id="tabGuideAgentBtn">Cómo ejecutarlo</button>
        </div>
      </div>
    `;
    document.getElementById('tabDownloadAgentBtn').onclick = downloadAgentFile;
    document.getElementById('tabGuideAgentBtn').onclick = openQuickGuideModal;
    return;
  }

  const d = cur.data;
  container.innerHTML = `<div class="card"><div class="card-title">Resumen del Dispositivo</div>${kvRows([
    ['Nombre / Modelo', valOrMissing(d.name || d.model)],
    ['Plataforma', valOrMissing(d.platform)],
    ['Arquitectura', valOrMissing(d.arch)],
    ['CPU', valOrMissing(d.cpu?.brand)],
    ['RAM usada', d.memory?.usedGB != null ? `${d.memory.usedGB} GB / ${d.memory.totalGB} GB (${d.memory.usedPercent}%)` : 'No reportado']
  ])}</div>`;
}

async function pollAgentAndDevices() {
  try {
    const hRes = await fetch(`${AGENT_URL}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (!hRes.ok) throw new Error('Offline');
    const hData = await hRes.json();
    state.agentOnline = Boolean(hData.online);
    state.agentInfo = hData;

    const pcRes = await fetch(`${AGENT_URL}/api/pc`, { signal: AbortSignal.timeout(2000) });
    const pcJson = await pcRes.json();
    if (pcJson.ok && pcJson.data) {
      state.devices.pc = { connected: true, data: pcJson.data };
    }
  } catch (_) {
    state.agentOnline = false;
    state.agentInfo = null;
    state.devices.pc.connected = false;
  }
  renderAll();
}

function syncNav() {
  document.querySelectorAll('.nav-item[data-device]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.device === state.device);
  });
}

function syncTabs() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.tab);
  });
}

function renderAll() {
  renderModeStatus();
  renderHero();
  renderTab();
  injectAgentActionButtons();
}

document.querySelectorAll('.nav-item[data-device]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.device = btn.dataset.device;
    state.tab = 'panel';
    syncNav();
    syncTabs();
    renderAll();
  });
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab;
    syncTabs();
    renderTab();
  });
});

document.getElementById('analyzeBtn')?.addEventListener('click', pollAgentAndDevices);
document.getElementById('recheckAgentBtn')?.addEventListener('click', pollAgentAndDevices);

renderConnectBar();
renderAll();
pollAgentAndDevices();
setInterval(pollAgentAndDevices, 4000);
