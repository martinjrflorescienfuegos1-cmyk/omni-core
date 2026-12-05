const AGENT_URL = 'http://127.0.0.1:3000';

const state = {
  agentOnline: false,
  agentInfo: null,
  device: 'pc',
  tab: 'panel',
  knownSerials: new Set(),
  pendingPrompt: null,
  devices: {
    pc: { connected: false, data: null },
    android: { connected: false, serial: null, data: null },
    switch: { connected: false, vid: null, pid: null, data: null },
    tv: { connected: false, serial: null, data: null },
    ios: { connected: false, phase: 'Fase 2', data: null }
  }
};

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

function ensureDetectBanner() {
  let banner = document.getElementById('autoDetectBanner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'autoDetectBanner';
    banner.className = 'connect-bar hidden';
    banner.style.borderColor = '#22c55e';
    const main = document.querySelector('.main-content');
    main.insertBefore(banner, document.getElementById('heroCard'));
  }
  return banner;
}

function showDetectedPrompt(item) {
  state.pendingPrompt = item;
  const banner = ensureDetectBanner();
  banner.classList.remove('hidden');
  banner.innerHTML = `
    <strong style="color:#86efac;">Dispositivo detectado: ${item.label}</strong>
    <span class="subtitle">¿Quieres analizarlo ahora?</span>
    <button class="btn btn-primary btn-sm" id="acceptAnalyzeDetectedBtn">Sí, analizar</button>
    <button class="btn btn-ghost btn-sm" id="dismissDetectedBtn">Ignorar</button>
  `;

  document.getElementById('acceptAnalyzeDetectedBtn').onclick = async () => {
    const target = state.pendingPrompt;
    banner.classList.add('hidden');
    state.pendingPrompt = null;
    if (!target) return;
    state.device = target.deviceKey;
    syncNav();
    if (target.deviceKey === 'android' || target.deviceKey === 'tv') {
      await inspectAdbDevice(target.serial, target.deviceKey);
    } else if (target.deviceKey === 'switch') {
      state.devices.switch = { connected: true, vid: target.vid, pid: target.pid, data: target };
      renderAll();
    } else {
      await analyzePc();
    }
  };

  document.getElementById('dismissDetectedBtn').onclick = () => {
    banner.classList.add('hidden');
    state.pendingPrompt = null;
  };
}

async function pollAgentAndDevices() {
  try {
    const hRes = await fetch(`${AGENT_URL}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (!hRes.ok) throw new Error('Offline');
    const hData = await hRes.json();
    state.agentOnline = Boolean(hData.online);
    state.agentInfo = hData;
  } catch (_) {
    state.agentOnline = false;
    state.agentInfo = null;
    state.devices.android.connected = false;
    state.devices.switch.connected = false;
    state.devices.tv.connected = false;
    renderModeStatus();
    renderHero();
    renderTab();
    return;
  }

  renderModeStatus();

  try {
    const sRes = await fetch(`${AGENT_URL}/api/scan`, { signal: AbortSignal.timeout(2500) });
    const sJson = await sRes.json();
    if (!sJson.ok) return;

    const currentIds = new Set();
    const detectedList = [];

    const sw = (sJson.usb || []).find((u) => u.category === 'switch');
    if (sw) {
      const id = `usb:${sw.vid}:${sw.pid}`;
      currentIds.add(id);
      state.devices.switch = { connected: true, vid: sw.vid, pid: sw.pid, data: sw };
      detectedList.push({ id, deviceKey: 'switch', label: sw.label, vid: sw.vid, pid: sw.pid });
    } else {
      state.devices.switch = { connected: false, vid: null, pid: null, data: null };
    }

    const adbList = sJson.adbDevices || [];
    const activeAdb = adbList[0] || null;
    if (activeAdb) {
      const isTv = String(activeAdb.serial).includes(':5555');
      const key = isTv ? 'tv' : 'android';
      const id = `adb:${activeAdb.serial}`;
      currentIds.add(id);
      if (!state.devices[key].connected || state.devices[key].serial !== activeAdb.serial) {
        state.devices[key] = { connected: true, serial: activeAdb.serial, data: state.devices[key].data };
      }
      detectedList.push({
        id,
        deviceKey: key,
        label: `${isTv ? 'Smart TV ADB' : 'Android ADB'} (${activeAdb.serial})`,
        serial: activeAdb.serial
      });
    } else {
      state.devices.android = { connected: false, serial: null, data: null };
      state.devices.tv = { connected: false, serial: null, data: null };
    }

    for (const item of detectedList) {
      if (!state.knownSerials.has(item.id)) {
        state.knownSerials.add(item.id);
        showDetectedPrompt(item);
        break;
      }
    }

    for (const oldId of Array.from(state.knownSerials)) {
      if (!currentIds.has(oldId)) {
        state.knownSerials.delete(oldId);
      }
    }

    renderHero();
    renderTab();
  } catch (_) {}
}

async function analyzePc() {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local no conectado en 127.0.0.1:3000. Inicia el agente para leer tu PC.';
    await pollAgentAndDevices();
    return;
  }
  if (msg) msg.textContent = 'Leyendo hardware real de esta computadora...';
  try {
    const res = await fetch(`${AGENT_URL}/api/pc`);
    const json = await res.json();
    if (json.ok && json.data) {
      state.devices.pc = { connected: true, data: json.data };
      if (msg) msg.textContent = `Lectura completada: ${json.data.name}`;
    }
  } catch (e) {
    if (msg) msg.textContent = `Error al leer PC: ${e.message}`;
  }
  renderAll();
}

async function inspectAdbDevice(serial, deviceKey = 'android') {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local inactivo.';
    return;
  }
  const q = serial ? `?serial=${encodeURIComponent(serial)}` : '';
  try {
    const res = await fetch(`${AGENT_URL}/api/adb/inspect${q}`);
    const json = await res.json();
    if (json.ok && json.device?.connected) {
      const key = json.device.deviceType === 'tv' ? 'tv' : deviceKey;
      state.devices[key] = { connected: true, serial: json.device.serial, data: json.device };
      if (msg) msg.textContent = `Dispositivo conectado: ${json.device.model}`;
    } else {
      state.devices[deviceKey] = { connected: false, serial: null, data: null };
      if (msg) msg.textContent = 'No hay dispositivo ADB autorizado/conectado.';
    }
  } catch (e) {
    if (msg) msg.textContent = `Error ADB: ${e.message}`;
  }
  renderAll();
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
    desc.textContent = 'Sin conexión a 127.0.0.1:3000. Inicia el agente para detectar hardware real.';
  }
}

function renderHero() {
  const hero = document.getElementById('heroCard');
  const meta = {
    pc: ['Esta Computadora', 'Lectura real de CPU, RAM, discos, batería y red vía agente local'],
    android: ['Android (ADB)', 'Solo muestra datos si hay un teléfono Android conectado y autorizado por ADB'],
    switch: ['Nintendo Switch (USB)', 'Solo detecta si hay consola conectada por USB (VID 057e)'],
    tv: ['Smart TV (ADB IP)', 'Conexión por red IP:5555 a un equipo Android TV / Smart TV real'],
    ios: ['iPhone (Fase 2)', 'Módulo no habilitado en esta versión']
  };
  const [title, sub] = meta[state.device] || meta.pc;
  document.getElementById('deviceHeading').textContent = title;
  document.getElementById('deviceSubheading').textContent = sub;

  const cur = state.devices[state.device];
  const statusBadge = cur.connected
    ? `<span class="badge ok">Conectado</span>`
    : `<span class="badge warn">No conectado</span>`;

  const displayName = cur.connected
    ? (cur.data?.name || cur.data?.model || cur.data?.label || title)
    : `Sin ${title} conectado`;

  hero.innerHTML = `
    <div class="hero-visual">${getSvgArt(state.device)}</div>
    <div class="hero-meta">
      <h3>${displayName}</h3>
      <p>${sub}</p>
      <div class="badges">
        ${statusBadge}
        <span class="badge">${state.agentOnline ? 'Agente OK' : 'Agente OFF'}</span>
      </div>
    </div>
    <div>
      <button class="btn btn-accent" id="heroActionBtn">${state.device === 'pc' ? 'Analizar PC' : 'Actualizar'}</button>
    </div>
  `;

  document.getElementById('heroActionBtn').onclick = () => {
    if (state.device === 'pc') analyzePc();
    else pollAgentAndDevices();
  };
}

function kvRows(pairs) {
  return `<div class="kv-list">${pairs
    .map(([k, v]) => `<div class="kv-row"><span class="kv-key">${k}</span><span class="kv-val">${v ?? 'N/D'}</span></div>`)
    .join('')}</div>`;
}

function renderTab() {
  const container = document.getElementById('tabView');
  const cur = state.devices[state.device];

  if (!cur.connected || !cur.data) {
    container.innerHTML = `
      <div class="card">
        <div class="card-title">Sin dispositivo conectado</div>
        <p class="subtitle">
          ${
            state.agentOnline
              ? 'No se detecta ningún dispositivo activo en este módulo. Conecta el equipo y espera la detección automática o pulsa analizar.'
              : 'El agente local no está respondiendo en http://127.0.0.1:3000. Ejecuta iniciar-linux.sh dentro de agent/ y pulsa Reintentar.'
          }
        </p>
      </div>
    `;
    return;
  }

  if (state.device === 'pc') {
    const d = cur.data;
    if (state.tab === 'panel') {
      container.innerHTML = `
        <div class="grid-3">
          <div class="card">
            <div class="card-title">CPU (${d.cpu?.brand || 'CPU'})</div>
            <div class="stat-big">${d.cpu?.loadPercent ?? 'N/D'}%</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, d.cpu?.loadPercent || 0)}%"></div></div>
            <p class="subtitle">Núcleos: ${d.cpu?.cores ?? 'N/D'} | Temp: ${d.cpu?.tempC != null ? d.cpu.tempC + '°C' : 'N/D'}</p>
          </div>
          <div class="card">
            <div class="card-title">Memoria RAM</div>
            <div class="stat-big">${d.memory?.usedPercent ?? 'N/D'}%</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, d.memory?.usedPercent || 0)}%"></div></div>
            <p class="subtitle">${d.memory?.usedGB ?? 'N/D'} GB / ${d.memory?.totalGB ?? 'N/D'} GB</p>
          </div>
          <div class="card">
            <div class="card-title">Batería</div>
            <div class="stat-big">${d.battery?.hasBattery ? (d.battery?.percent ?? 'N/D') + '%' : 'Sin batería'}</div>
            <p class="subtitle">Cargando: ${d.battery?.isCharging ? 'Sí' : 'No'}</p>
          </div>
        </div>
      `;
    } else if (state.tab === 'hardware') {
      container.innerHTML = `<div class="card"><div class="card-title">Hardware</div>${kvRows([
        ['Modelo CPU', d.cpu?.brand],
        ['Núcleos', d.cpu?.cores],
        ['GPU', d.gpu?.[0]?.model],
        ['Disco', d.storage?.[0]?.device ? `${d.storage[0].device} (${d.storage[0].sizeGB} GB)` : 'N/D']
      ])}</div>`;
    } else if (state.tab === 'system') {
      container.innerHTML = `<div class="card"><div class="card-title">Sistema</div>${kvRows([
        ['Hostname', d.name],
        ['Plataforma', d.platform],
        ['Arquitectura', d.arch],
        ['SO', `${d.os?.distro || ''} ${d.os?.release || ''}`],
        ['Kernel', d.os?.kernel]
      ])}</div>`;
    } else if (state.tab === 'battery') {
      container.innerHTML = `<div class="card"><div class="card-title">Batería</div>${kvRows([
        ['Tiene batería', d.battery?.hasBattery ? 'Sí' : 'No'],
        ['Porcentaje', d.battery?.percent != null ? `${d.battery.percent}%` : 'N/D'],
        ['Cargando', d.battery?.isCharging ? 'Sí' : 'No'],
        ['Ciclos', d.battery?.cycleCount ?? 'N/D']
      ])}</div>`;
    } else if (state.tab === 'network') {
      container.innerHTML = `<div class="card"><div class="card-title">Red</div>${kvRows([
        ['Interfaz', d.network?.iface],
        ['IPv4', d.network?.ip4],
        ['MAC', d.network?.mac]
      ])}</div>`;
    } else {
      const warnings = [];
      if (d.cpu?.tempC && d.cpu.tempC >= 85) warnings.push(`Temperatura CPU alta (${d.cpu.tempC}°C).`);
      if (d.memory?.usedPercent && d.memory.usedPercent >= 90) warnings.push(`Uso de RAM elevado (${d.memory.usedPercent}%).`);
      container.innerHTML = `<div class="card"><div class="card-title">Diagnóstico</div><p>${warnings.length ? warnings.join(' ') : 'Sin alertas críticas reportadas en esta lectura.'}</p></div>`;
    }
    return;
  }

  if (state.device === 'android' || state.device === 'tv') {
    const d = cur.data;
    container.innerHTML = `<div class="card"><div class="card-title">${d.model}</div>${kvRows([
      ['Fabricante', d.manufacturer],
      ['Android', d.androidVersion],
      ['SDK', d.sdk],
      ['Resolución', d.displaySize],
      ['Batería', d.battery?.level != null ? `${d.battery.level}%` : 'N/A'],
      ['Temperatura', d.battery?.tempC != null ? `${d.battery.tempC}°C` : 'N/D']
    ])}</div>`;
    return;
  }

  if (state.device === 'switch') {
    const d = cur.data;
    container.innerHTML = `<div class="card"><div class="card-title">${d.label}</div>${kvRows([
      ['VID', d.vid],
      ['PID', d.pid],
      ['Descripción USB', d.description]
    ])}</div>`;
    return;
  }

  container.innerHTML = `<div class="card"><div class="card-title">Fase 2</div><p class="subtitle">No disponible en esta versión.</p></div>`;
}

function renderConnectBar() {
  const bar = document.getElementById('connectBar');
  bar.innerHTML = `
    <input type="text" class="input" id="adbIpInput" placeholder="IP Smart TV / Android (ej. 192.168.1.120)" />
    <button class="btn btn-accent" id="connectAdbIpBtn">Conectar ADB IP (:5555)</button>
    <span class="subtitle" id="connectStatusMsg">Listo.</span>
  `;

  document.getElementById('connectAdbIpBtn').onclick = async () => {
    const ip = document.getElementById('adbIpInput').value.trim();
    const msg = document.getElementById('connectStatusMsg');
    if (!ip) {
      msg.textContent = 'Escribe una IP.';
      return;
    }
    if (!state.agentOnline) {
      msg.textContent = 'Inicia el agente local primero.';
      return;
    }
    msg.textContent = `Conectando a ${ip}:5555...`;
    try {
      const res = await fetch(`${AGENT_URL}/api/adb/connect-ip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip, port: 5555 })
      });
      const json = await res.json();
      if (json.ok && json.device?.connected) {
        state.devices.tv = { connected: true, serial: json.device.serial, data: json.device };
        state.device = 'tv';
        syncNav();
        renderAll();
        msg.textContent = `Conectado a ${json.device.model}`;
      } else {
        msg.textContent = json.error || 'No se pudo conectar.';
      }
    } catch (e) {
      msg.textContent = `Error: ${e.message}`;
    }
  };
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
}

document.querySelectorAll('.nav-item[data-device]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.device = btn.dataset.device;
    state.tab = 'panel';
    syncNav();
    syncTabs();
    renderAll();
    document.getElementById('sidebar').classList.remove('open');
  });
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab;
    syncTabs();
    renderTab();
  });
});

document.getElementById('analyzeBtn').addEventListener('click', analyzePc);
document.querySelector('.nav-item[data-action="scan-all"]').addEventListener('click', pollAgentAndDevices);
document.getElementById('recheckAgentBtn').addEventListener('click', pollAgentAndDevices);

document.getElementById('menuToggleBtn').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
});

document.getElementById('openAgentModalBtn').addEventListener('click', () => {
  document.getElementById('agentModal').classList.remove('hidden');
});
document.getElementById('closeAgentModalBtn').addEventListener('click', () => {
  document.getElementById('agentModal').classList.add('hidden');
});
document.getElementById('continueSimBtn').addEventListener('click', () => {
  document.getElementById('agentModal').classList.add('hidden');
});
document.getElementById('closeReportModalBtn').addEventListener('click', () => {
  document.getElementById('reportModal').classList.add('hidden');
});

renderConnectBar();
renderAll();
pollAgentAndDevices();
setInterval(pollAgentAndDevices, 3500);
