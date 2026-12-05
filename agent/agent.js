const express = require('express');
const cors = require('cors');
const os = require('os');
const { exec } = require('child_process');
const util = require('util');
const si = require('systeminformation');

const execAsync = util.promisify(exec);
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

async function runCmd(cmd, timeoutMs = 4000) {
  try {
    const { stdout } = await execAsync(cmd, { timeout: timeoutMs });
    return { ok: true, stdout: stdout.trim() };
  } catch (err) {
    return { ok: false, error: err.message, stdout: (err.stdout || '').trim() };
  }
}

async function getPcTelemetry() {
  const [cpu, cpuLoad, cpuTemp, mem, battery, graphics, diskLayout, fsSize, osInfo, netInterfaces] =
    await Promise.all([
      si.cpu().catch(() => ({})),
      si.currentLoad().catch(() => ({})),
      si.cpuTemperature().catch(() => ({})),
      si.mem().catch(() => ({})),
      si.battery().catch(() => ({})),
      si.graphics().catch(() => ({ controllers: [], displays: [] })),
      si.diskLayout().catch(() => []),
      si.fsSize().catch(() => []),
      si.osInfo().catch(() => ({})),
      si.networkInterfaces().catch(() => [])
    ]);

  const activeNet = Array.isArray(netInterfaces)
    ? netInterfaces.find((n) => !n.internal && n.ip4) || netInterfaces[0] || {}
    : {};

  return {
    deviceType: 'pc',
    name: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    uptimeSec: os.uptime(),
    os: {
      distro: osInfo.distro || os.type(),
      release: osInfo.release || os.release(),
      kernel: osInfo.kernel || os.release(),
      build: osInfo.build || ''
    },
    cpu: {
      manufacturer: cpu.manufacturer || 'Desconocido',
      brand: cpu.brand || 'Procesador',
      cores: cpu.cores || os.cpus().length,
      physicalCores: cpu.physicalCores || cpu.cores || os.cpus().length,
      speedGHz: cpu.speed || null,
      loadPercent: typeof cpuLoad.currentLoad === 'number' ? Number(cpuLoad.currentLoad.toFixed(1)) : null,
      tempC: typeof cpuTemp.main === 'number' && cpuTemp.main > 0 ? Number(cpuTemp.main.toFixed(1)) : null
    },
    memory: {
      totalGB: mem.total ? Number((mem.total / 1073741824).toFixed(2)) : null,
      usedGB: mem.active ? Number((mem.active / 1073741824).toFixed(2)) : null,
      freeGB: mem.available ? Number((mem.available / 1073741824).toFixed(2)) : null,
      usedPercent: mem.total && mem.active ? Number(((mem.active / mem.total) * 100).toFixed(1)) : null
    },
    battery: {
      hasBattery: Boolean(battery.hasBattery),
      percent: typeof battery.percent === 'number' ? battery.percent : null,
      isCharging: Boolean(battery.isCharging),
      voltage: typeof battery.voltage === 'number' ? battery.voltage : null,
      cycleCount: typeof battery.cycleCount === 'number' && battery.cycleCount > 0 ? battery.cycleCount : null,
      maxCapacity: battery.maxCapacity || null,
      designedCapacity: battery.designedCapacity || null
    },
    storage: diskLayout.map((d) => ({
      device: d.device || d.name,
      type: d.type || 'Disco',
      interfaceType: d.interfaceType || '',
      sizeGB: d.size ? Number((d.size / 1073741824).toFixed(1)) : null,
      smartStatus: d.smartStatus || 'No reportado',
      temperatureC: typeof d.temperature === 'number' && d.temperature > 0 ? d.temperature : null
    })),
    filesystems: fsSize.slice(0, 6).map((f) => ({
      mount: f.mount,
      fs: f.fs,
      usePercent: typeof f.use === 'number' ? Number(f.use.toFixed(1)) : null,
      sizeGB: f.size ? Number((f.size / 1073741824).toFixed(1)) : null
    })),
    gpu: (graphics.controllers || []).map((g) => ({
      model: g.model || 'GPU',
      vendor: g.vendor || '',
      vramMB: g.vram || null
    })),
    network: {
      iface: activeNet.iface || 'N/A',
      ip4: activeNet.ip4 || 'N/A',
      mac: activeNet.mac || 'N/A',
      speedMbps: activeNet.speed || null
    }
  };
}

async function detectUsbDevices() {
  const platform = os.platform();
  const usbDevices = [];

  if (platform === 'linux') {
    const res = await runCmd('lsusb');
    if (res.ok && res.stdout) {
      for (const line of res.stdout.split('\n')) {
        const match = line.match(/ID\s+([0-9a-fA-F]{4}):([0-9a-fA-F]{4})\s+(.*)/);
        if (match) {
          const vid = match[1].toLowerCase();
          const pid = match[2].toLowerCase();
          const rawDesc = match[3];
          const isSwitch = vid === '057e';
          usbDevices.push({
            vid,
            pid,
            description: rawDesc,
            category: isSwitch ? 'switch' : 'usb',
            label: isSwitch ? `Nintendo Switch (VID ${vid}:${pid})` : rawDesc
          });
        }
      }
    }
  } else if (platform === 'win32') {
    const res = await runCmd(
      'powershell -NoProfile -Command "Get-PnpDevice -PresentOnly | Select-Object -First 30 Status,Class,FriendlyName,InstanceId | ConvertTo-Json"'
    );
    if (res.ok && res.stdout) {
      try {
        const parsed = JSON.parse(res.stdout);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          const idStr = String(item.InstanceId || '');
          const vidMatch = idStr.match(/VID_([0-9A-Fa-f]{4})/i);
          const pidMatch = idStr.match(/PID_([0-9A-Fa-f]{4})/i);
          if (vidMatch) {
            const vid = vidMatch[1].toLowerCase();
            const pid = pidMatch ? pidMatch[1].toLowerCase() : '0000';
            const isSwitch = vid === '057e';
            usbDevices.push({
              vid,
              pid,
              description: item.FriendlyName || 'Dispositivo USB',
              category: isSwitch ? 'switch' : 'usb',
              label: isSwitch ? `Nintendo Switch (VID ${vid}:${pid})` : (item.FriendlyName || `USB ${vid}:${pid}`)
            });
          }
        }
      } catch (_) {}
    }
  }

  return usbDevices;
}

async function inspectAdbTarget(serial = null) {
  const flag = serial ? `-s ${serial}` : '';
  const check = await runCmd(`adb ${flag} get-state`);
  if (!check.ok || check.stdout !== 'device') {
    return { connected: false, error: check.error || 'Dispositivo ADB no listo o no autorizado' };
  }

  const [propsRes, batRes, wmRes, memRes] = await Promise.all([
    runCmd(`adb ${flag} shell getprop`),
    runCmd(`adb ${flag} shell dumpsys battery`),
    runCmd(`adb ${flag} shell wm size`),
    runCmd(`adb ${flag} shell cat /proc/meminfo | head -n 3`)
  ]);

  const props = {};
  if (propsRes.ok) {
    for (const line of propsRes.stdout.split('\n')) {
      const m = line.match(/^\[([^\]]+)\]:\s*\[(.*)\]$/);
      if (m) props[m[1]] = m[2];
    }
  }

  const battery = {};
  if (batRes.ok) {
    for (const line of batRes.stdout.split('\n')) {
      const idx = line.indexOf(':');
      if (idx > -1) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        battery[k] = v;
      }
    }
  }

  const isTv =
    String(props['ro.build.characteristics'] || '').includes('tv') ||
    Boolean(props['ro.product.tv.model']) ||
    String(serial || '').includes(':5555');

  return {
    connected: true,
    serial: serial || 'default',
    deviceType: isTv ? 'tv' : 'android',
    model: props['ro.product.model'] || props['ro.product.vendor.model'] || 'Android Device',
    manufacturer: props['ro.product.manufacturer'] || 'Desconocido',
    brand: props['ro.product.brand'] || '',
    androidVersion: props['ro.build.version.release'] || 'N/A',
    sdk: props['ro.build.version.sdk'] || 'N/A',
    kernel: props['ro.kernel.version'] || '',
    displaySize: wmRes.ok ? wmRes.stdout.replace('Physical size:', '').trim() : 'N/A',
    battery: {
      level: battery.level ? Number(battery.level) : null,
      healthCode: battery.health ? Number(battery.health) : null,
      voltageMv: battery.voltage ? Number(battery.voltage) : null,
      tempTenthsC: battery.temperature ? Number(battery.temperature) : null,
      tempC: battery.temperature ? Number((Number(battery.temperature) / 10).toFixed(1)) : null,
      statusCode: battery.status ? Number(battery.status) : null
    },
    meminfoRaw: memRes.ok ? memRes.stdout : ''
  };
}

app.get('/api/health', async (req, res) => {
  const adbCheck = await runCmd('adb version');
  res.json({
    online: true,
    agent: 'OMNI-CORE Local Agent',
    version: '1.0.0',
    platform: os.platform(),
    hostname: os.hostname(),
    adbAvailable: adbCheck.ok
  });
});

app.get('/api/pc', async (req, res) => {
  try {
    const data = await getPcTelemetry();
    res.json({ ok: true, data });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/scan', async (req, res) => {
  try {
    const [pc, usb, adbListRes] = await Promise.all([
      getPcTelemetry(),
      detectUsbDevices(),
      runCmd('adb devices')
    ]);

    const adbDevices = [];
    if (adbListRes.ok) {
      for (const line of adbListRes.stdout.split('\n').slice(1)) {
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 2 && parts[1] === 'device') {
          adbDevices.push({ serial: parts[0], state: parts[1] });
        }
      }
    }

    res.json({
      ok: true,
      timestamp: new Date().toISOString(),
      pc,
      usb,
      adbDevices
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/adb/connect-ip', async (req, res) => {
  const { ip, port = 5555 } = req.body || {};
  if (!ip) return res.status(400).json({ ok: false, error: 'Falta la dirección IP del dispositivo' });
  const target = `${ip}:${port}`;
  const conn = await runCmd(`adb connect ${target}`);
  if (!conn.ok) return res.status(400).json({ ok: false, error: conn.error, output: conn.stdout });
  const info = await inspectAdbTarget(target);
  res.json({ ok: true, target, output: conn.stdout, device: info });
});

app.get('/api/adb/inspect', async (req, res) => {
  const serial = req.query.serial || null;
  const info = await inspectAdbTarget(serial);
  res.json({ ok: info.connected, device: info });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`OMNI-CORE Agente Local escuchando en http://127.0.0.1:${PORT}`);
});
