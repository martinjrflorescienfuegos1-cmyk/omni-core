const AGENT_URL = 'http://127.0.0.1:3000';

const state = {
  agentOnline: false,
  agentInfo: null,
  device: 'pc',
  tab: 'panel',
  scanResult: null,
  profiles: {
    pc: {
      deviceType: 'pc',
      name: 'Workstation-Node-01',
      platform: 'linux',
      arch: 'x64',
      uptimeSec: 18420,
      os: { distro: 'Linux / Multiplataforma', release: 'LTS', kernel: '6.x-generic', build: 'SIM-WEB' },
      cpu: { manufacturer: 'AMD', brand: 'Ryzen 5 / Equivale a PC de prueba', cores: 8, physicalCores: 4, speedGHz: 3.4, loadPercent: 34.2, tempC: 54.0 },
      memory: { totalGB: 8.0, usedGB: 5.1, freeGB: 2.9, usedPercent: 63.8 },
      battery: { hasBattery: true, percent: 82, isCharging: false, voltage: 11.4, cycleCount: 215, maxCapacity: 41200, designedCapacity: 46000 },
      storage: [{ device: '/dev/nvme0n1', type: 'SSD / NVMe', interfaceType: 'PCIe', sizeGB: 256.0, smartStatus: 'OK', temperatureC: 39 }],
      filesystems: [{ mount: '/', fs: 'ext4', usePercent: 61.5, sizeGB: 250.0 }],
      gpu: [{ model: 'Integrated / Discrete Graphics', vendor: 'GPU', vramMB: 2048 }],
      network: { iface: 'wlan0 / eth0', ip4: '192.168.1.42', mac: '00:1A:2B:3C:4D:5E', speedMbps: 433 }
    },
    android: {
      connected: true,
      serial: 'ADB-USB-001',
      deviceType: 'android',
      model: 'POCO M5s / Android Target',
      manufacturer: 'Xiaomi',
      brand: 'POCO',
      androidVersion: '13',
      sdk: '33',
      kernel: '4.19.191-perf',
      displaySize: '1080x2400',
      battery: { level: 74, healthCode: 2, voltageMv: 3980, tempC: 33.4, statusCode: 3 },
      meminfoRaw: 'MemTotal: 6144000 kB\nMemFree: 1420000 kB'
    },
    switch: {
      connected: true,
      vid: '057e',
      pid: '2000',
      label: 'Nintendo Switch (VID 057e:2000)',
      mode: 'Modo Consola / USB-C',
      batteryHealth: 'Estable (88%)',
      railStatus: 'USB PD 5V/15V nominal',
      storageHint: 'microSD / eMMC verificable vía agente'
    },
    tv: {
      connected: true,
      serial: '192.168.1.120:5555',
      deviceType: 'tv',
      model: 'Smart TV / Android TV 4K',
      manufacturer: 'Generic TV OEM',
      brand: 'SmartDisplay',
      androidVersion: '11',
      sdk: '30',
      kernel: '4.19.x-tv',
      displaySize: '3840x2160',
      battery: { level: null, tempC: 46.0 },
      meminfoRaw: 'MemTotal: 2048000 kB\nMemFree: 512000 kB'
    },
    ios: {
      connected: false,
      phase: 'Fase 2 (Planificada)',
      notes: 'Requiere puente libimobiledevice / usbmuxd y perfiles dedicados en iteración posterior.'
    }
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

function buildDiagnostics(deviceKey, payload) {
  const issues = [];

  if (deviceKey === 'pc') {
    const cpuTemp = payload.cpu?.tempC;
    const ramPct = payload.memory?.usedPercent;
    const bat = payload.battery || {};
    if (cpuTemp && cpuTemp >= 82) {
      issues.push({
        severity: 'Alta',
        title: 'Temperatura de CPU elevada',
        detail: `Lectura actual de ${cpuTemp}°C. Revisar disipación, pasta/pad térmico o obstrucción de flujo de aire.`,
        part: 'Pasta térmica / Pad térmico / Limpieza de disipador'
      });
    }
    if (ramPct && ramPct >= 85) {
      issues.push({
        severity: 'Media',
        title: 'Alta presión de memoria RAM',
        detail: `Uso de RAM al ${ramPct}%. Puede provocar lentitud en multitarea o compilación.`,
        part: 'Módulo RAM SO-DIMM / DIMM o ajuste de carga activa'
      });
    }
    if (bat.hasBattery && bat.cycleCount && bat.cycleCount >= 500) {
      issues.push({
        severity: 'Media',
        title: 'Desgaste por ciclos de batería',
        detail: `Se reportan ${bat.cycleCount} ciclos aproximados.`,
        part: 'Batería interna de reemplazo compatible con el modelo'
      });
    }
  } else if (deviceKey === 'android' || deviceKey === 'tv') {
    const temp = payload.battery?.tempC;
    const level = payload.battery?.level;
    if (temp && temp >= 42) {
      issues.push({
        severity: 'Alta',
        title: 'Temperatura térmica por encima del rango óptimo',
        detail: `Sensor térmico en ${temp}°C.`,
        part: 'Revisión de módulo térmico / carga / disipación'
      });
    }
    if (typeof level === 'number' && level <= 15) {
      issues.push({
        severity: 'Media',
        title: 'Nivel de carga bajo',
        detail: `Batería al ${level}%. Conectar cargador estable para pruebas completas.`,
        part: 'Cable USB de datos/carga o puerto de carga'
      });
    }
  } else if (deviceKey === 'switch') {
    issues.push({
      severity: 'Preventiva',
      title: 'Verificación de puerto USB-C y circuito de carga',
      detail: `Dispositivo identificado como ${payload.label || 'Nintendo Switch'}.`,
      part: 'Puerto USB-C / Controlador de carga M92T36 / Batería (si aplica)'
    });
  } else if (deviceKey === 'ios') {
    issues.push({
      severity: 'Planificada',
      title: 'Módulo iOS en Fase 2',
      detail: 'La arquitectura contempla detección iOS en una etapa posterior.',
      part: 'Sin diagnóstico activo en Fase 1'
    });
  }

  if (!issues.length) {
    issues.push({
      severity: 'Óptima',
      title: 'Sin fallas críticas detectadas en esta muestra',
      detail: 'Los parámetros consultados se mantienen dentro de rangos operativos normales.',
      part: 'No se requiere reemplazo inmediato'
    });
  }

  return issues;
}

async function checkAgent() {
  try {
    const res = await fetch(`${AGENT_URL}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) throw new Error('Offline');
    const data = await res.json();
    state.agentOnline = Boolean(data.online);
    state.agentInfo = data;
  } catch (_) {
    state.agentOnline = false;
    state.agentInfo = null;
  }
  renderModeStatus();
}

function renderModeStatus() {
  const dot = document.getElementById('modeDot');
  const title = document.getElementById('modeTitle');
  const desc = document.getElementById('modeDesc');

  if (state.agentOnline) {
    dot.classList.add('live');
    title.textContent = 'Agente Local Activo';
    desc.textContent = `${state.agentInfo?.hostname || 'Equipo local'} (${state.agentInfo?.platform || ''}) en vivo.`;
  } else {
    dot.classList.remove('live');
    title.textContent = 'Modo Simulación / Web';
    desc.textContent = 'Activo sin agente local. Puedes probar todo o activar lectura real.';
  }
}

async function analyzeCurrentDevice() {
  if (state.device === 'pc' && state.agentOnline) {
    try {
      const res = await fetch(`${AGENT_URL}/api/pc`);
      const json = await res.json();
      if (json.ok && json.data) {
        state.profiles.pc = json.data;
      }
    } catch (_) {}
  } else if ((state.device === 'android' || state.device === 'tv') && state.agentOnline) {
    try {
      const res = await fetch(`${AGENT_URL}/api/adb/inspect`);
      const json = await res.json();
      if (json.ok && json.device?.connected) {
        if (json.device.deviceType === 'tv') state.profiles.tv = json.device;
        else state.profiles.android = json.device;
      }
    } catch (_) {}
  } else if (state.agentOnline) {
    try {
      const res = await fetch(`${AGENT_URL}/api/scan`);
      const json = await res.json();
      if (json.ok) state.scanResult = json;
    } catch (_) {}
  }

  renderAll();
}

function renderHero() {
  const hero = document.getElementById('heroCard');
  const headings = {
    pc: ['Esta Computadora', 'Autodiagnóstico de CPU, RAM, almacenamiento, energía y red'],
    android: ['Android (ADB)', 'Inspección de propiedades, batería, pantalla y memoria vía ADB'],
    switch: ['Nintendo Switch (USB)', 'Detección USB VID/PID y revisión de energía/almacenamiento'],
    tv: ['Smart TV (ADB IP)', 'Conexión por red IP:5555 para equipos Android TV / Smart TV'],
    ios: ['iPhone (Fase 2)', 'Módulo reservado para expansión posterior']
  };

  const [title, sub] = headings[state.device] || headings.pc;
  document.getElementById('deviceHeading').textContent = title;
  document.getElementById('deviceSubheading').textContent = sub;

  const data = state.profiles[state.device];
  const sourceBadge = state.agentOnline && state.device !== 'ios'
    ? `<span class="badge ok">Fuente: Agente Local (Real)</span>`
    : `<span class="badge warn">Fuente: Perfil Web / Simulación</span>`;

  hero.innerHTML = `
    <div class="hero-visual">${getSvgArt(state.device)}</div>
    <div class="hero-meta">
      <h3>${data.name || data.model || data.label || title}</h3>
      <p>${sub}</p>
      <div class="badges">
        ${sourceBadge}
        <span class="badge">Pestaña: ${state.tab.toUpperCase()}</span>
      </div>
    </div>
    <div>
      <button class="btn btn-accent" id="heroDiagBtn">Ver Diagnóstico</button>
    </div>
  `;

  document.getElementById('heroDiagBtn').onclick = () => {
    state.tab = 'diagnostics';
    syncTabs();
    renderTab();
  };
}

function kvRows(pairs) {
  return `<div class="kv-list">${pairs
    .map(([k, v]) => `<div class="kv-row"><span class="kv-key">${k}</span><span class="kv-val">${v ?? 'N/D'}</span></div>`)
    .join('')}</div>`;
}

function renderTab() {
  const container = document.getElementById('tabView');
  const d = state.profiles[state.device];

  if (state.tab === 'diagnostics') {
    const items = buildDiagnostics(state.device, d);
    container.innerHTML = `
      <div class="card">
        <div class="card-title">Motor de Diagnóstico y Recomendación de Piezas</div>
        ${items
          .map(
            (it) => `
          <div class="diag-item">
            <h4>[${it.severity}] ${it.title}</h4>
            <p>${it.detail}</p>
            <p style="margin-top:6px;color:#86efac;"><strong>Revisión / Pieza sugerida:</strong> ${it.part}</p>
          </div>`
          )
          .join('')}
      </div>
    `;
    return;
  }

  if (state.device === 'pc') {
    const cpuLoad = d.cpu?.loadPercent ?? 0;
    const ramPct = d.memory?.usedPercent ?? 0;
    const batPct = d.battery?.percent ?? 0;

    if (state.tab === 'panel') {
      container.innerHTML = `
        <div class="grid-3">
          <div class="card">
            <div class="card-title">CPU (${d.cpu?.brand || 'Procesador'})</div>
            <div class="stat-big">${cpuLoad}%</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, cpuLoad)}%"></div></div>
            <p class="subtitle">Núcleos: ${d.cpu?.cores ?? 'N/D'} | Temp: ${d.cpu?.tempC ? d.cpu.tempC + '°C' : 'N/D'}</p>
          </div>
          <div class="card">
            <div class="card-title">Memoria RAM</div>
            <div class="stat-big">${ramPct}%</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, ramPct)}%"></div></div>
            <p class="subtitle">${d.memory?.usedGB ?? 'N/D'} GB usados de ${d.memory?.totalGB ?? 'N/D'} GB</p>
          </div>
          <div class="card">
            <div class="card-title">Batería / Energía</div>
            <div class="stat-big">${d.battery?.hasBattery ? batPct + '%' : 'AC / Sin batería'}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, batPct)}%"></div></div>
            <p class="subtitle">Ciclos: ${d.battery?.cycleCount ?? 'N/D'} | Cargando: ${d.battery?.isCharging ? 'Sí' : 'No'}</p>
          </div>
        </div>
      `;
    } else if (state.tab === 'hardware') {
      container.innerHTML = `
        <div class="grid-2">
          <div class="card">
            <div class="card-title">Procesador y Gráficos</div>
            ${kvRows([
              ['Fabricante', d.cpu?.manufacturer],
              ['Modelo CPU', d.cpu?.brand],
              ['Núcleos lógicos', d.cpu?.cores],
              ['Núcleos físicos', d.cpu?.physicalCores],
              ['Frecuencia base (GHz)', d.cpu?.speedGHz],
              ['GPU principal', d.gpu?.[0]?.model]
            ])}
          </div>
          <div class="card">
            <div class="card-title">Almacenamiento</div>
            ${kvRows(
              (d.storage || []).length
                ? d.storage.map((s) => [s.device || s.type, `${s.sizeGB ?? '?'} GB | SMART: ${s.smartStatus}`])
                : [['Disco', 'Sin información detallada']]
            )}
          </div>
        </div>
      `;
    } else if (state.tab === 'system') {
      container.innerHTML = `
        <div class="card">
          <div class="card-title">Sistema Operativo</div>
          ${kvRows([
            ['Hostname', d.name],
            ['Plataforma', d.platform],
            ['Arquitectura', d.arch],
            ['Distribución / SO', d.os?.distro],
            ['Versión', d.os?.release],
            ['Kernel', d.os?.kernel],
            ['Uptime (seg)', d.uptimeSec]
          ])}
        </div>
      `;
    } else if (state.tab === 'battery') {
      container.innerHTML = `
        <div class="card">
          <div class="card-title">Detalle de Batería</div>
          ${kvRows([
            ['Tiene batería', d.battery?.hasBattery ? 'Sí' : 'No'],
            ['Porcentaje', d.battery?.percent != null ? `${d.battery.percent}%` : 'N/D'],
            ['Cargando', d.battery?.isCharging ? 'Sí' : 'No'],
            ['Voltaje', d.battery?.voltage ? `${d.battery.voltage} V` : 'N/D'],
            ['Ciclos', d.battery?.cycleCount ?? 'N/D'],
            ['Capacidad máxima', d.battery?.maxCapacity ?? 'N/D'],
            ['Capacidad de diseño', d.battery?.designedCapacity ?? 'N/D']
          ])}
        </div>
      `;
    } else if (state.tab === 'network') {
      container.innerHTML = `
        <div class="card">
          <div class="card-title">Red y Conectividad</div>
          ${kvRows([
            ['Interfaz', d.network?.iface],
            ['Dirección IPv4', d.network?.ip4],
            ['MAC', d.network?.mac],
            ['Velocidad enlace', d.network?.speedMbps ? `${d.network.speedMbps} Mbps` : 'N/D']
          ])}
        </div>
      `;
    }
    return;
  }

  if (state.device === 'android' || state.device === 'tv') {
    container.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-title">Identidad y Sistema</div>
          ${kvRows([
            ['Modelo', d.model],
            ['Fabricante', d.manufacturer],
            ['Versión Android', d.androidVersion],
            ['SDK', d.sdk],
            ['Resolución', d.displaySize],
            ['Serial / Target', d.serial]
          ])}
        </div>
        <div class="card">
          <div class="card-title">Energía y Memoria</div>
          ${kvRows([
            ['Nivel batería', d.battery?.level != null ? `${d.battery.level}%` : 'N/A (TV/AC)'],
            ['Temperatura', d.battery?.tempC != null ? `${d.battery.tempC}°C` : 'N/D'],
            ['Voltaje (mV)', d.battery?.voltageMv ?? 'N/D'],
            ['Meminfo', d.meminfoRaw || 'N/D']
          ])}
        </div>
      </div>
    `;
    return;
  }

  if (state.device === 'switch') {
    container.innerHTML = `
      <div class="card">
        <div class="card-title">Consola / USB Target</div>
        ${kvRows([
          ['Identificación', d.label],
          ['Vendor ID (VID)', d.vid],
          ['Product ID (PID)', d.pid],
          ['Estado', d.mode],
          ['Energía / USB-C', d.railStatus],
          ['Almacenamiento', d.storageHint]
        ])}
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="card">
      <div class="card-title">iPhone / iOS — Fase 2</div>
      <p>${d.notes}</p>
    </div>
  `;
}

function renderConnectBar() {
  const bar = document.getElementById('connectBar');
  bar.innerHTML = `
    <input type="text" class="input" id="adbIpInput" placeholder="IP Smart TV o Android ADB (ej. 192.168.1.120)" />
    <button class="btn btn-accent" id="connectAdbIpBtn">Conectar ADB por IP (:5555)</button>
    <span class="subtitle" id="connectStatusMsg">Listo para conectar por red o USB mediante agente local.</span>
  `;

  document.getElementById('connectAdbIpBtn').onclick = async () => {
    const ip = document.getElementById('adbIpInput').value.trim();
    const msg = document.getElementById('connectStatusMsg');
    if (!ip) {
      msg.textContent = 'Escribe una dirección IP válida.';
      return;
    }
    if (!state.agentOnline) {
      msg.textContent = 'Agente local inactivo: activando perfil de prueba en interfaz web.';
      state.profiles.tv.serial = `${ip}:5555`;
      state.device = 'tv';
      syncNav();
      renderAll();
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
      if (json.ok && json.device) {
        state.profiles.tv = json.device;
        state.device = 'tv';
        syncNav();
        renderAll();
        msg.textContent = `Conectado a ${ip}:5555`;
      } else {
        msg.textContent = json.error || 'No se pudo conectar por ADB.';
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

function openReportModal() {
  const d = state.profiles[state.device];
  const diags = buildDiagnostics(state.device, d);
  const folio = `OC-${Date.now().toString().slice(-6)}`;
  const qrPayload = encodeURIComponent(`OMNI-CORE|${folio}|${state.device}|${d.name || d.model || d.label || 'DEV'}`);
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${qrPayload}`;

  document.getElementById('reportContent').innerHTML = `
    <div class="qr-box">
      <img src="${qrUrl}" alt="QR del reporte" width="110" height="110" />
      <div>
        <div><strong>Folio:</strong> ${folio}</div>
        <div><strong>Módulo:</strong> ${state.device.toUpperCase()}</div>
        <div><strong>Equipo:</strong> ${d.name || d.model || d.label || 'Dispositivo'}</div>
        <div><strong>Diagnóstico principal:</strong> ${diags[0].title}</div>
      </div>
    </div>
  `;
  document.getElementById('reportModal').classList.remove('hidden');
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

document.getElementById('analyzeBtn').addEventListener('click', analyzeCurrentDevice);
document.querySelector('.nav-item[data-action="scan-all"]').addEventListener('click', analyzeCurrentDevice);
document.querySelector('.nav-item[data-action="report"]').addEventListener('click', openReportModal);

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
document.getElementById('recheckAgentBtn').addEventListener('click', checkAgent);

document.getElementById('downloadAgentGuideBtn').addEventListener('click', () => {
  const txt = [
    'OMNI-CORE - GUIA DE AGENTE LOCAL Y DESINSTALACION',
    '1. Ejecuta iniciar-linux.sh o iniciar-windows.bat dentro de la carpeta agent/.',
    '2. El agente escucha en http://127.0.0.1:3000 para lectura real de PC, USB y ADB.',
    '3. Para desinstalarlo: cierra la terminal (Ctrl + C) y borra la carpeta agent/.'
  ].join('\n');
  const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'OMNI-CORE-AGENTE-INSTRUCCIONES.txt';
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('closeReportModalBtn').addEventListener('click', () => {
  document.getElementById('reportModal').classList.add('hidden');
});

renderConnectBar();
renderAll();
checkAgent();
