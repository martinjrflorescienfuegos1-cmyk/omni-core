const AGENT_URL = 'http://127.0.0.1:3000';

const state = {
  agentOnline: false,
  agentInfo: null,
  device: 'pc',
  tab: 'panel',
  knownIds: new Set(),
  pendingPrompt: null,
  vibrateResult: null,
  stressResult: null,
  controllers: [],
  networkScan: null,
  switchCheckNote: null,
  devices: {
    pc: { connected: false, data: null },
    android: { connected: false, serial: null, data: null },
    switch: { connected: false, vid: null, pid: null, data: null },
    tv: { connected: false, serial: null, data: null },
    ios: { connected: false, phase: 'Fase 2', data: null }
  }
};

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
    state.tab = 'panel';
    syncNav();
    syncTabs();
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
    renderAll();
    return;
  }

  try {
    const sRes = await fetch(`${AGENT_URL}/api/scan`, { signal: AbortSignal.timeout(3500) });
    const sJson = await sRes.json();
    if (!sJson.ok) return;

    state.controllers = sJson.controllers || [];
    const currentIds = new Set();
    const detectedList = [];

    const sw = (sJson.usb || []).find((u) => u.category === 'switch');
    if (sw) {
      const id = `usb:${sw.vid}:${sw.pid}`;
      currentIds.add(id);
      state.devices.switch = { connected: true, vid: sw.vid, pid: sw.pid, data: sw };
      detectedList.push({
        id,
        deviceKey: 'switch',
        label: sw.label,
        vid: sw.vid,
        pid: sw.pid,
        description: sw.description,
        switchModeInfo: sw.switchModeInfo
      });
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
      if (!state.knownIds.has(item.id)) {
        state.knownIds.add(item.id);
        showDetectedPrompt(item);
        break;
      }
    }

    for (const oldId of Array.from(state.knownIds)) {
      if (!currentIds.has(oldId)) state.knownIds.delete(oldId);
    }

    renderAll();
  } catch (_) {}
}

async function analyzePc() {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado. Inicia el agente en tu PC y pulsa Reintentar.';
    await pollAgentAndDevices();
    return;
  }
  if (msg) msg.textContent = 'Leyendo hardware, kernel, particiones y sensores de la PC...';
  try {
    const res = await fetch(`${AGENT_URL}/api/pc`);
    const json = await res.json();
    if (json.ok && json.data) {
      state.devices.pc = { connected: true, data: json.data };
      if (msg) msg.textContent = `PC analizada: ${json.data.name}`;
    }
  } catch (e) {
    if (msg) msg.textContent = `Error al leer PC: ${e.message}`;
  }
  renderAll();
}

async function runPcStressTest(seconds = 3) {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado.';
    return;
  }
  if (msg) msg.textContent = `Ejecutando prueba de estrés CPU (${seconds}s)...`;
  try {
    const res = await fetch(`${AGENT_URL}/api/pc/stress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seconds })
    });
    const json = await res.json();
    state.stressResult = json;
    if (msg) msg.textContent = json.summary || 'Prueba completada.';
  } catch (e) {
    state.stressResult = { ok: false, summary: `Error: ${e.message}` };
  }
  renderTab();
}

async function inspectAdbDevice(serial, deviceKey = 'android') {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado.';
    return;
  }
  if (msg) msg.textContent = 'Inspeccionando kernel, pantalla, cámaras y sensores vía ADB...';
  const q = serial ? `?serial=${encodeURIComponent(serial)}` : '';
  try {
    const res = await fetch(`${AGENT_URL}/api/adb/inspect${q}`);
    const json = await res.json();
    if (json.ok && json.device?.connected) {
      const key = json.device.deviceType === 'tv' ? 'tv' : deviceKey;
      state.devices[key] = { connected: true, serial: json.device.serial, data: json.device };
      if (msg) msg.textContent = `Inspección completa: ${valOrMissing(json.device.model)}`;
    } else {
      state.devices[deviceKey] = { connected: false, serial: null, data: null };
      if (msg) msg.textContent = json.device?.error || 'No se pudo inspeccionar el dispositivo ADB.';
    }
  } catch (e) {
    if (msg) msg.textContent = `Error ADB: ${e.message}`;
  }
  renderAll();
}

async function runVibratorTest(serial, durationMs = 350) {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado.';
    return;
  }
  if (msg) msg.textContent = `Ejecutando prueba de vibración (${durationMs} ms)...`;
  try {
    const res = await fetch(`${AGENT_URL}/api/adb/test-vibrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serial, durationMs })
    });
    const json = await res.json();
    state.vibrateResult = json;
    if (msg) msg.textContent = json.diagnosticNote || 'Prueba completada.';
  } catch (e) {
    state.vibrateResult = { ok: false, error: e.message };
    if (msg) msg.textContent = `Error en vibración: ${e.message}`;
  }
  renderTab();
}

async function scanNetworkHosts() {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado para escanear la red.';
    return;
  }
  if (msg) msg.textContent = 'Buscando equipos en la red local y puerto ADB 5555...';
  try {
    const res = await fetch(`${AGENT_URL}/api/network/scan`);
    const json = await res.json();
    if (json.ok) {
      state.networkScan = json;
      if (msg) msg.textContent = `Subred ${json.subnet}: ${json.hosts.length} equipo(s) revisados.`;
    }
  } catch (e) {
    if (msg) msg.textContent = `Error al escanear red: ${e.message}`;
  }
  renderTab();
}

async function connectAdbByIp(ip) {
  const msg = document.getElementById('connectStatusMsg');
  if (!ip) {
    if (msg) msg.textContent = 'Escribe o selecciona una IP válida.';
    return;
  }
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Inicia el agente local primero.';
    return;
  }
  if (msg) msg.textContent = `Conectando por ADB a ${ip}:5555...`;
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
      state.tab = 'panel';
      syncNav();
      syncTabs();
      renderAll();
      if (msg) msg.textContent = `Conectado por ADB a ${valOrMissing(json.device.model)}`;
    } else {
      if (msg) msg.textContent = json.error || `No se pudo conectar a ${ip}:5555 (verifica que tenga ADB por red activo).`;
    }
  } catch (e) {
    if (msg) msg.textContent = `Error: ${e.message}`;
  }
}

function readBrowserGamepads() {
  const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
  const active = [];
  for (let i = 0; i < pads.length; i++) {
    const gp = pads[i];
    if (!gp) continue;
    const axes = (gp.axes || []).map((a, idx) => `Eje${idx}: ${a.toFixed(2)}`);
    const maxDrift = (gp.axes || []).reduce((acc, a) => Math.max(acc, Math.abs(a)), 0);
    const pressedButtons = (gp.buttons || [])
      .map((b, idx) => (b.pressed ? `B${idx}` : null))
      .filter(Boolean);
    const wearEstimate =
      maxDrift > 0.18
        ? 'Desgaste/drift notable en reposo (potenciómetros de carbono sensibles a uso)'
        : maxDrift > 0.06
          ? 'Ligera desviación en reposo (vigilar potenciómetros de carbono)'
          : 'Centrado estable en reposo (sin drift apreciable en esta muestra; vida útil restante depende de horas de uso en carbono)';

    active.push({
      index: gp.index,
      id: gp.id,
      axesText: axes.length ? axes.join(' | ') : 'Sin ejes',
      buttonsText: pressedButtons.length ? pressedButtons.join(', ') : 'Ninguno presionado',
      wearEstimate
    });
  }
  return active;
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
    desc.textContent = 'Sin conexión a 127.0.0.1:3000. El análisis real requiere el agente corriendo en la PC.';
  }
}

function renderHero() {
  const hero = document.getElementById('heroCard');
  const meta = {
    pc: ['Esta Computadora', 'Hardware, kernel, particiones, red, batería y prueba de estrés CPU'],
    android: ['Android (ADB)', 'Kernel, pantalla, cámaras, sensores y prueba de vibración vía ADB'],
    switch: ['Nintendo Switch y Controles', 'Modo Switch, consulta de kernel/USB y calibración de controles/Joy-Con'],
    tv: ['Smart TV / Fire TV (ADB IP)', 'Escaneo de red local y conexión ADB por IP:5555'],
    ios: ['iPhone (Fase 2)', 'Módulo no habilitado en esta versión']
  };
  const [title, sub] = meta[state.device] || meta.pc;
  document.getElementById('deviceHeading').textContent = title;
  document.getElementById('deviceSubheading').textContent = sub;

  const cur = state.devices[state.device];
  const hasActive = state.device === 'switch' ? (cur.connected || state.controllers.length > 0) : cur.connected;

  const statusBadge = hasActive
    ? `<span class="badge ok">Detectado</span>`
    : `<span class="badge warn">Sin conexión activa</span>`;

  const displayName = cur.connected
    ? (cur.data?.model || cur.data?.name || cur.data?.label || title)
    : (state.device === 'switch' && state.controllers.length > 0
        ? `Control(es) detectado(s) (${state.controllers.length})`
        : `Sin ${title} conectado`);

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
    <div>
      <button class="btn btn-accent" id="heroActionBtn">Analizar a Fondo</button>
    </div>
  `;

  document.getElementById('heroActionBtn').onclick = () => {
    if (state.device === 'pc') analyzePc();
    else if (state.device === 'android' || state.device === 'tv') {
      inspectAdbDevice(cur.serial, state.device);
    } else if (state.device === 'switch') {
      state.switchCheckNote =
        'Consulta realizada: por USB sin homebrew/CFW activo, la Switch no expone su kernel directamente; el agente muestra su estado USB/RCM y controles.';
      pollAgentAndDevices();
    } else {
      scanNetworkHosts();
    }
  };
}

function kvRows(pairs) {
  return `<div class="kv-list">${pairs
    .map(([k, v]) => `<div class="kv-row"><span class="kv-key">${k}</span><span class="kv-val">${v}</span></div>`)
    .join('')}</div>`;
}

function renderAndroidTab(d) {
  const mem = d.memory || {};
  const bat = d.battery || {};
  const disp = d.display || {};
  const cams = d.cameras || { lines: [], props: [] };
  const sensors = d.sensors || [];

  if (state.tab === 'panel') {
    return `
      <div class="grid-3">
        <div class="card">
          <div class="card-title">Modelo y Sistema</div>
          <div class="stat-big">${valOrMissing(d.model)}</div>
          <p class="subtitle">Fabricante: ${valOrMissing(d.manufacturer)} | Android ${valOrMissing(d.androidVersion)} (SDK ${valOrMissing(d.sdk)})</p>
        </div>
        <div class="card">
          <div class="card-title">Memoria RAM</div>
          <div class="stat-big">${mem.usedPercent != null ? mem.usedPercent + '%' : 'No reportado'}</div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, mem.usedPercent || 0)}%"></div></div>
          <p class="subtitle">${mem.usedMB != null ? mem.usedMB + ' MB' : 'No reportado'} / ${mem.totalMB != null ? mem.totalMB + ' MB' : 'No reportado'}</p>
        </div>
        <div class="card">
          <div class="card-title">Batería y Térmica</div>
          <div class="stat-big">${bat.level != null ? bat.level + '%' : 'No reportado'}</div>
          <p class="subtitle">Temp: ${bat.tempC != null ? bat.tempC + '°C' : 'No reportado'} | Voltaje: ${bat.voltageMv != null ? bat.voltageMv + ' mV' : 'No reportado'}</p>
        </div>
      </div>
    `;
  }

  if (state.tab === 'hardware') {
    const camSummary = cams.lines.length
      ? cams.lines.join(' // ')
      : (cams.props.length ? cams.props.join(' // ') : 'No reportado por servicio de cámara');
    const sensorSummary = sensors.length ? sensors.join(' // ') : 'No reportado por sensorservice';

    return `
      <div class="card">
        <div class="card-title">Hardware, Pantalla, Cámaras y Sensores</div>
        ${kvRows([
          ['Modelo / Codename', `${valOrMissing(d.model)} (${valOrMissing(d.deviceCodename)})`],
          ['Fabricante / Marca', `${valOrMissing(d.manufacturer)} / ${valOrMissing(d.brand)}`],
          ['Plataforma / Hardware', valOrMissing(d.hardwarePlatform)],
          ['Arquitectura ABI', valOrMissing(d.abi)],
          ['CPU / /proc/cpuinfo', valOrMissing(d.cpuInfo)],
          ['Pantalla (resolución / densidad)', `${valOrMissing(disp.size)} | ${valOrMissing(disp.density)}`],
          ['Refresco / Pista de panel', `${valOrMissing(disp.refreshRate)} | ${valOrMissing(disp.panelHint)}`],
          ['Cámaras reportadas', camSummary],
          ['Sensores reportados', sensorSummary],
          ['Almacenamiento (/data)', valOrMissing(d.storageSummary)]
        ])}
      </div>
    `;
  }

  if (state.tab === 'system') {
    return `
      <div class="card">
        <div class="card-title">Desglose de Kernel y Sistema Operativo</div>
        ${kvRows([
          ['Versión Android', valOrMissing(d.androidVersion)],
          ['Nivel de API (SDK)', valOrMissing(d.sdk)],
          ['Parche de seguridad', valOrMissing(d.securityPatch)],
          ['Compilación (Build)', valOrMissing(d.buildId)],
          ['Kernel (/proc/version)', valOrMissing(d.kernelVersion)],
          ['Uname (uname -a)', valOrMissing(d.unameInfo)],
          ['Serial / Target ADB', valOrMissing(d.serial)]
        ])}
      </div>
    `;
  }

  if (state.tab === 'battery') {
    return `
      <div class="card">
        <div class="card-title">Diagnóstico de Batería (dumpsys battery)</div>
        ${kvRows([
          ['Batería presente', bat.present === null ? 'No reportado' : (bat.present ? 'Sí' : 'No')],
          ['Nivel de carga', bat.level != null ? `${bat.level}%` : 'No reportado'],
          ['Temperatura', bat.tempC != null ? `${bat.tempC} °C` : 'No reportado'],
          ['Voltaje', bat.voltageMv != null ? `${bat.voltageMv} mV` : 'No reportado'],
          ['Tecnología', valOrMissing(bat.technology)],
          ['Código de estado', valOrMissing(bat.statusCode)],
          ['Código de salud', valOrMissing(bat.healthCode)]
        ])}
      </div>
    `;
  }

  if (state.tab === 'network') {
    return `
      <div class="card">
        <div class="card-title">Red del Dispositivo</div>
        ${kvRows([
          ['Direcciones IPv4 reportadas', (d.networkIps || ['No reportado']).join(' | ')],
          ['Conexión ADB', valOrMissing(d.serial)]
        ])}
      </div>
    `;
  }

  const vibHtml = state.vibrateResult
    ? `
      <div class="diag-item" style="margin-top:12px;">
        <h4>Resultado de prueba de vibración</h4>
        <p>${valOrMissing(state.vibrateResult.diagnosticNote || state.vibrateResult.error)}</p>
        <p class="subtitle" style="margin-top:4px;">Estado vibrador: ${valOrMissing(state.vibrateResult.vibratorState)}</p>
      </div>
    `
    : '';

  return `
    <div class="card">
      <div class="card-title">Diagnóstico Activo y Pruebas de Hardware</div>
      <p class="subtitle" style="margin-bottom:10px;">
        Ejecuta una prueba real de vibración sobre el teléfono conectado por ADB para comprobar su actuador háptico:
      </p>
      <button class="btn btn-primary btn-sm" id="runVibrateTestBtn">Probar Vibración (350 ms)</button>
      ${vibHtml}
    </div>
  `;
}

function renderSwitchAndControllersTab() {
  const sw = state.devices.switch;
  const info = sw?.data?.switchModeInfo;
  const ctrlList = state.controllers || [];
  const pads = readBrowserGamepads();

  const ctrlRows = ctrlList.length
    ? ctrlList.map((c, idx) => [
        `Control #${idx + 1} (${c.transport})`,
        `${c.name} ${c.id ? `[${c.id}]` : ''} ${c.handlers ? `(${c.handlers})` : ''}`
      ])
    : [['Controles / Joy-Con en SO', 'Ningún mando detectado por USB/Bluetooth/input en el agente']];

  const padRows = pads.length
    ? pads.map((p) => [
        `Gamepad #${p.index}: ${p.id}`,
        `Ejes: ${p.axesText} | Botones: ${p.buttonsText} | Estimación: ${p.wearEstimate}`
      ])
    : [[
        'Calibración / Drift en navegador',
        'Vincula el control por Bluetooth/USB y mueve un stick o pulsa un botón para leer ejes en vivo; luego haz clic en "Leer Ejes / Drift".'
      ]];

  if (state.tab === 'system') {
    return `
      <div class="card">
        <div class="card-title">Consulta de Kernel y Modo Switch</div>
        ${kvRows([
          ['Estado USB Switch', sw.connected ? 'Conectada' : 'No conectada por USB'],
          ['Modo detectado', info ? info.mode : 'Sin consola Switch conectada'],
          ['Acceso a kernel de la Switch', info ? info.kernelAccess : 'Sin consola conectada'],
          ['Nota de consulta', state.switchCheckNote || (info ? info.detail : 'Conecta la Switch para inspeccionar su modo USB.')]
        ])}
      </div>
    `;
  }

  if (state.tab === 'hardware') {
    return `
      <div class="card">
        <div class="card-title">Hardware Switch, Controles y Diagnóstico de Joysticks</div>
        ${kvRows([
          ['ID USB Switch', sw.connected ? `${sw.vid}:${sw.pid}` : 'No conectada'],
          ['Certeza de modo', info ? info.confidence : 'No aplica'],
          ...ctrlRows,
          ...padRows
        ])}
        <div style="margin-top:12px;">
          <button class="btn btn-primary btn-sm" id="refreshGamepadBtn">Leer Ejes / Drift / Botones</button>
        </div>
      </div>
    `;
  }

  if (state.tab === 'diagnostics') {
    return `
      <div class="card">
        <div class="card-title">Pruebas Guiadas de Switch y Controles (Calibración, Drift, Pantalla y Sonido)</div>
        ${kvRows([
          ['Potenciómetros de carbono (Joy-Con / Mandos)', 'No tienen contador exacto de ciclos en fábrica; se evalúa desviación del centro (drift) y estabilidad de ejes al moverlos.'],
          ['Prueba de pantalla Switch', 'Verifica en la consola (Configuración -> Pantalla / Colores) o en modo portátil que no haya píxeles muertos, líneas o manchas térmicas.'],
          ['Prueba de sonido / audio', 'Comprueba altavoces integrados y salida de auriculares/dock con audio de prueba.'],
          ...padRows
        ])}
        <div style="margin-top:12px;">
          <button class="btn btn-primary btn-sm" id="refreshGamepadBtn">Actualizar Lectura de Control</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="card">
      <div class="card-title">Panel Switch y Controles / Joy-Con</div>
      ${kvRows([
        ['Estado USB Switch', sw.connected ? 'Conectada' : 'No conectada por USB'],
        ['Modo / Diagnóstico Switch', info ? info.mode : 'Sin consola Switch conectada'],
        ['Detalle técnico', info ? info.detail : 'Conecta una Switch por USB (o vincula un control/Joy-Con) para revisar su estado.'],
        ...ctrlRows,
        ...padRows
      ])}
      <div style="margin-top:12px;">
        <button class="btn btn-primary btn-sm" id="refreshGamepadBtn">Leer Ejes / Drift / Botones</button>
      </div>
    </div>
  `;
}

function renderNetworkScanCard() {
  const scan = state.networkScan;
  const hosts = scan?.hosts || [];

  const htmlRows = hosts.length
    ? hosts
        .map(
          (h, i) => `
          <div class="kv-row">
            <span class="kv-key">${h.ip} — ${h.roleLabel}</span>
            <span class="kv-val">
              ${
                h.canAdbConnect
                  ? `<button class="btn btn-primary btn-sm net-connect-btn" data-ip="${h.ip}">Conectar ADB :5555</button>`
                  : 'Sin ADB :5555'
              }
            </span>
          </div>
        `
        )
        .join('')
    : `<div class="kv-row"><span class="kv-key">Escaneo de red</span><span class="kv-val">Pulsa "Escanear Red Local" para buscar equipos y puerto ADB 5555.</span></div>`;

  return `
    <div class="card" style="margin-top:12px;">
      <div class="card-title">Descubrimiento en Red Local (Smart TV / Fire TV Stick / ADB)</div>
      <p class="subtitle" style="margin-bottom:10px;">
        Subred: <strong>${valOrMissing(scan?.subnet)}</strong> | IP local: <strong>${valOrMissing(scan?.localIp)}</strong>
      </p>
      <button class="btn btn-primary btn-sm" id="scanNetBtn" style="margin-bottom:10px;">Escanear Red Local</button>
      <div class="kv-list">${htmlRows}</div>
    </div>
  `;
}

function renderTab() {
  const container = document.getElementById('tabView');
  const cur = state.devices[state.device];

  if (state.device === 'switch') {
    container.innerHTML = renderSwitchAndControllersTab();
    const gpBtn = document.getElementById('refreshGamepadBtn');
    if (gpBtn) gpBtn.onclick = () => renderTab();
    return;
  }

  if (state.device === 'tv' && state.tab === 'network') {
    container.innerHTML = `
      <div class="card">
        <div class="card-title">Conexión ADB por Red y Escaneo de Subred</div>
        <p class="subtitle">
          Para equipos como Fire TV Stick o Android TV con depuración ADB por red activada, escanea la red o conecta directo por IP.
        </p>
      </div>
      ${renderNetworkScanCard()}
    `;
    const btn = document.getElementById('scanNetBtn');
    if (btn) btn.onclick = scanNetworkHosts;
    document.querySelectorAll('.net-connect-btn').forEach((b) => {
      b.onclick = () => connectAdbByIp(b.dataset.ip);
    });
    return;
  }

  if (!cur.connected || !cur.data) {
    const mobileHint = /Android|iPhone|iPad/i.test(navigator.userAgent)
      ? ' Nota: un navegador en teléfono no lee su propio hardware ni ejecuta ADB por sí solo; el agente debe correr en la PC donde se conecta el dispositivo.'
      : '';

    container.innerHTML = `
      <div class="card">
        <div class="card-title">Sin dispositivo conectado en este módulo</div>
        <p class="subtitle">
          ${
            state.agentOnline
              ? 'Conecta el dispositivo por USB o por IP ADB, o pulsa Analizar a Fondo.'
              : 'El agente local no responde en http://127.0.0.1:3000. Inícialo en tu PC y pulsa Reintentar.'
          }${mobileHint}
        </p>
      </div>
      ${state.device === 'tv' ? renderNetworkScanCard() : ''}
    `;
    const btn = document.getElementById('scanNetBtn');
    if (btn) btn.onclick = scanNetworkHosts;
    document.querySelectorAll('.net-connect-btn').forEach((b) => {
      b.onclick = () => connectAdbByIp(b.dataset.ip);
    });
    return;
  }

  if (state.device === 'android' || state.device === 'tv') {
    container.innerHTML = renderAndroidTab(cur.data) + (state.device === 'tv' ? renderNetworkScanCard() : '');
    const vibBtn = document.getElementById('runVibrateTestBtn');
    if (vibBtn) vibBtn.onclick = () => runVibratorTest(cur.serial, 350);
    const btn = document.getElementById('scanNetBtn');
    if (btn) btn.onclick = scanNetworkHosts;
    document.querySelectorAll('.net-connect-btn').forEach((b) => {
      b.onclick = () => connectAdbByIp(b.dataset.ip);
    });
    return;
  }

  if (state.device === 'pc') {
    const d = cur.data;
    if (state.tab === 'panel') {
      container.innerHTML = `
        <div class="grid-3">
          <div class="card">
            <div class="card-title">CPU (${valOrMissing(d.cpu?.brand)})</div>
            <div class="stat-big">${d.cpu?.loadPercent != null ? d.cpu.loadPercent + '%' : 'No reportado'}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, d.cpu?.loadPercent || 0)}%"></div></div>
            <p class="subtitle">Núcleos: ${valOrMissing(d.cpu?.cores)} | Temp: ${d.cpu?.tempC != null ? d.cpu.tempC + '°C' : 'No reportado'}</p>
          </div>
          <div class="card">
            <div class="card-title">Memoria RAM</div>
            <div class="stat-big">${d.memory?.usedPercent != null ? d.memory.usedPercent + '%' : 'No reportado'}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, d.memory?.usedPercent || 0)}%"></div></div>
            <p class="subtitle">${d.memory?.usedGB != null ? d.memory.usedGB + ' GB' : 'No reportado'} / ${d.memory?.totalGB != null ? d.memory.totalGB + ' GB' : 'No reportado'}</p>
          </div>
          <div class="card">
            <div class="card-title">Batería</div>
            <div class="stat-big">${d.battery?.hasBattery ? (d.battery?.percent != null ? d.battery.percent + '%' : 'No reportado') : 'Sin batería'}</div>
            <p class="subtitle">Cargando: ${d.battery?.isCharging ? 'Sí' : 'No'} | Ciclos: ${valOrMissing(d.battery?.cycleCount)}</p>
          </div>
        </div>
      `;
    } else if (state.tab === 'hardware') {
      const fsText = (d.filesystems || []).map((f) => `${f.mount} (${valOrMissing(f.usePercent, '%')} de ${valOrMissing(f.sizeGB, ' GB')})`).join(' | ');
      const thermText = (d.cpu?.thermalZones || []).length ? d.cpu.thermalZones.join(' | ') : 'No reportado por thermal_zone';
      container.innerHTML = `<div class="card"><div class="card-title">Hardware, Almacenamiento y Térmica</div>${kvRows([
        ['Fabricante / CPU', `${valOrMissing(d.cpu?.manufacturer)} - ${valOrMissing(d.cpu?.brand)}`],
        ['Núcleos lógicos / físicos', `${valOrMissing(d.cpu?.cores)} / ${valOrMissing(d.cpu?.physicalCores)}`],
        ['GPU', valOrMissing(d.gpu?.[0]?.model)],
        ['Disco principal', d.storage?.[0]?.device ? `${d.storage[0].device} (${valOrMissing(d.storage[0].sizeGB, ' GB')} | SMART: ${valOrMissing(d.storage[0].smartStatus)})` : 'No reportado'],
        ['Particiones / Montajes', fsText || 'No reportado'],
        ['Zonas térmicas', thermText]
      ])}</div>`;
    } else if (state.tab === 'system') {
      container.innerHTML = `<div class="card"><div class="card-title">Kernel y Sistema Operativo</div>${kvRows([
        ['Hostname', valOrMissing(d.name)],
        ['Plataforma / Arch', `${valOrMissing(d.platform)} / ${valOrMissing(d.arch)}`],
        ['Distribución y Versión', `${valOrMissing(d.os?.distro)} ${valOrMissing(d.os?.release)}`],
        ['Kernel corto', valOrMissing(d.os?.kernel)],
        ['Kernel (/proc/version)', valOrMissing(d.os?.kernelFull)],
        ['Uname (uname -a)', valOrMissing(d.os?.uname)]
      ])}</div>`;
    } else if (state.tab === 'battery') {
      container.innerHTML = `<div class="card"><div class="card-title">Energía / Batería</div>${kvRows([
        ['Tiene batería', d.battery?.hasBattery ? 'Sí' : 'No'],
        ['Porcentaje', d.battery?.percent != null ? `${d.battery.percent}%` : 'No reportado'],
        ['Cargando', d.battery?.isCharging ? 'Sí' : 'No'],
        ['Ciclos reportados', valOrMissing(d.battery?.cycleCount)],
        ['Diagnóstico del contador de ciclos', valOrMissing(d.battery?.cycleNote)]
      ])}</div>`;
    } else if (state.tab === 'network') {
      container.innerHTML = `<div class="card"><div class="card-title">Red Local</div>${kvRows([
        ['Interfaz', valOrMissing(d.network?.iface)],
        ['IPv4', valOrMissing(d.network?.ip4)],
        ['MAC', valOrMissing(d.network?.mac)],
        ['Velocidad', d.network?.speedMbps ? `${d.network.speedMbps} Mbps` : 'No reportado']
      ])}</div>` + renderNetworkScanCard();
      const btn = document.getElementById('scanNetBtn');
      if (btn) btn.onclick = scanNetworkHosts;
      document.querySelectorAll('.net-connect-btn').forEach((b) => {
        b.onclick = () => connectAdbByIp(b.dataset.ip);
      });
    } else {
      const stressHtml = state.stressResult
        ? `<div class="diag-item" style="margin-top:12px;"><h4>Resultado de prueba de estrés CPU</h4><p>${valOrMissing(state.stressResult.summary)}</p></div>`
        : '';
      container.innerHTML = `
        <div class="card">
          <div class="card-title">Diagnóstico y Prueba de Estrés / Calentamiento de PC</div>
          ${kvRows([
            ['Temperatura CPU actual', d.cpu?.tempC != null ? `${d.cpu.tempC}°C` : 'No reportada por sensores del SO'],
            ['Uso RAM actual', d.memory?.usedPercent != null ? `${d.memory.usedPercent}%` : 'No reportado'],
            ['Batería / Ciclos', valOrMissing(d.battery?.cycleNote)]
          ])}
          <div style="margin-top:12px;">
            <button class="btn btn-primary btn-sm" id="runPcStressBtn">Ejecutar Prueba Estrés CPU (3s)</button>
          </div>
          ${stressHtml}
        </div>
      `;
      const stressBtn = document.getElementById('runPcStressBtn');
      if (stressBtn) stressBtn.onclick = () => runPcStressTest(3);
    }
    return;
  }

  container.innerHTML = `<div class="card"><div class="card-title">Fase 2</div><p class="subtitle">No disponible en esta versión.</p></div>`;
}

function renderConnectBar() {
  const bar = document.getElementById('connectBar');
  bar.innerHTML = `
    <input type="text" class="input" id="adbIpInput" placeholder="IP Smart TV / Fire TV / Android (ej. 192.168.1.120)" />
    <button class="btn btn-accent" id="connectAdbIpBtn">Conectar ADB IP (:5555)</button>
    <span class="subtitle" id="connectStatusMsg">Listo.</span>
  `;

  document.getElementById('connectAdbIpBtn').onclick = () => {
    const ip = document.getElementById('adbIpInput').value.trim();
    connectAdbByIp(ip);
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

document.getElementById('analyzeBtn').addEventListener('click', async () => {
  if (state.device === 'android' || state.device === 'tv') {
    const cur = state.devices[state.device];
    await inspectAdbDevice(cur.serial, state.device);
  } else if (state.device === 'switch') {
    state.switchCheckNote =
      'Consulta realizada: por USB sin homebrew/CFW activo, la Switch no expone su kernel directamente; el agente muestra su estado USB/RCM y controles.';
    await pollAgentAndDevices();
  } else {
    await analyzePc();
  }
});

document.querySelector('.nav-item[data-action="scan-all"]').addEventListener('click', async () => {
  state.device = 'tv';
  state.tab = 'network';
  syncNav();
  syncTabs();
  renderAll();
  await pollAgentAndDevices();
  await scanNetworkHosts();
});

document.querySelectorAll('.nav-item[data-action]').forEach((btn) => {
  const act = btn.dataset.action;
  if (act === 'scan-all') return;
  if (act === 'open-report') {
    btn.addEventListener('click', () => {
      document.getElementById('reportModal').classList.remove('hidden');
    });
  } else {
    btn.addEventListener('click', async () => {
      await pollAgentAndDevices();
      await scanNetworkHosts();
      const msg = document.getElementById('connectStatusMsg');
      if (msg) msg.textContent = `Herramienta "${btn.textContent.trim()}" ejecutada sobre el agente local.`;
    });
  }
});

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
