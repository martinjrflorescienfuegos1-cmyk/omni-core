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

async function runCmd(cmd, timeoutMs = 5000) {
  try {
    const { stdout, stderr } = await execAsync(cmd, { timeout: timeoutMs });
    return { ok: true, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() };
  } catch (err) {
    return {
      ok: false,
      error: err.message,
      stdout: (err.stdout || '').trim(),
      stderr: (err.stderr || '').trim()
    };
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
    name: os.hostname() || 'No reportado',
    platform: os.platform() || 'No reportado',
    arch: os.arch() || 'No reportado',
    uptimeSec: os.uptime(),
    os: {
      distro: osInfo.distro || os.type() || 'No reportado',
      release: osInfo.release || os.release() || 'No reportado',
      kernel: osInfo.kernel || os.release() || 'No reportado',
      build: osInfo.build || 'No reportado'
    },
    cpu: {
      manufacturer: cpu.manufacturer || 'No reportado',
      brand: cpu.brand || 'No reportado',
      cores: cpu.cores || os.cpus().length || null,
      physicalCores: cpu.physicalCores || cpu.cores || os.cpus().length || null,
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
      device: d.device || d.name || 'No reportado',
      type: d.type || 'No reportado',
      interfaceType: d.interfaceType || 'No reportado',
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
      model: g.model || 'No reportado',
      vendor: g.vendor || 'No reportado',
      vramMB: g.vram || null
    })),
    network: {
      iface: activeNet.iface || 'No reportado',
      ip4: activeNet.ip4 || 'No reportado',
      mac: activeNet.mac || 'No reportado',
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
      'powershell -NoProfile -Command "Get-PnpDevice -PresentOnly | Select-Object -First 40 Status,Class,FriendlyName,InstanceId | ConvertTo-Json"'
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

function parseMemKb(memText) {
  const map = {};
  for (const line of String(memText || '').split('\n')) {
    const m = line.match(/^([A-Za-z0-9_()]+):\s+(\d+)\s*kB/i);
    if (m) map[m[1]] = Number(m[2]);
  }
  const totalMB = map.MemTotal ? Number((map.MemTotal / 1024).toFixed(0)) : null;
  const availMB = map.MemAvailable ? Number((map.MemAvailable / 1024).toFixed(0)) : null;
  const usedMB = totalMB != null && availMB != null ? Math.max(0, totalMB - availMB) : null;
  const usedPercent = totalMB && usedMB != null ? Number(((usedMB / totalMB) * 100).toFixed(1)) : null;
  return { totalMB, availMB, usedMB, usedPercent };
}

function parseSensors(sensorText) {
  const items = [];
  for (const line of String(sensorText || '').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (/^\d+\)\s+/.test(t) || /Accelerometer|Gyroscope|Magnetometer|Proximity|Light|Barometer|Step|Gravity|Linear/i.test(t)) {
      items.push(t.slice(0, 120));
    }
  }
  return items.slice(0, 18);
}

function parseCameras(camText, props) {
  const cams = [];
  for (const line of String(camText || '').split('\n')) {
    const t = line.trim();
    if (/Camera\s+\d+|Facing|Sensor|Lens|Characteristics|Device\s+\d+/i.test(t)) {
      cams.push(t.slice(0, 130));
    }
  }
  const camProps = Object.entries(props)
    .filter(([k]) => /camera/i.test(k))
    .slice(0, 8)
    .map(([k, v]) => `${k}=${v}`);

  return {
    lines: cams.slice(0, 14),
    props: camProps
  };
}

function parseDisplayInfo(wmSizeRes, wmDensityRes, dispDumpRes) {
  const size = wmSizeRes.ok && wmSizeRes.stdout ? wmSizeRes.stdout.replace('Physical size:', '').trim() : 'No reportado';
  const density =
    wmDensityRes.ok && wmDensityRes.stdout
      ? wmDensityRes.stdout.replace('Physical density:', '').trim() + ' dpi'
      : 'No reportado';

  let refreshRate = 'No reportado';
  let panelHint = 'No reportado por servicio de pantalla';
  if (dispDumpRes.ok && dispDumpRes.stdout) {
    const fpsMatch = dispDumpRes.stdout.match(/fps[=:\s]+([0-9.]+)/i) || dispDumpRes.stdout.match(/([0-9]{2,3}\.[0-9]+)\s*fps/i);
    if (fpsMatch) refreshRate = `${fpsMatch[1]} Hz`;
    const panelMatch = dispDumpRes.stdout.match(/(oled|amoled|lcd|ips|dsi|panel)[^\n]{0,60}/i);
    if (panelMatch) panelHint = panelMatch[0].trim();
  }

  return { size, density, refreshRate, panelHint };
}

async function inspectAdbTarget(serial = null) {
  const flag = serial ? `-s ${serial}` : '';
  const check = await runCmd(`adb ${flag} get-state`);
  if (!check.ok || check.stdout !== 'device') {
    return {
      connected: false,
      serial: serial || null,
      error: check.error || 'Dispositivo ADB no conectado o depuración USB no autorizada'
    };
  }

  const [
    propsRes,
    batRes,
    wmSizeRes,
    wmDensityRes,
    dispDumpRes,
    memRes,
    verRes,
    unameRes,
    dfRes,
    ipRes,
    cpuRes,
    camRes,
    sensorRes
  ] = await Promise.all([
    runCmd(`adb ${flag} shell getprop`),
    runCmd(`adb ${flag} shell dumpsys battery`),
    runCmd(`adb ${flag} shell wm size`),
    runCmd(`adb ${flag} shell wm density`),
    runCmd(`adb ${flag} shell dumpsys display | head -n 60`),
    runCmd(`adb ${flag} shell cat /proc/meminfo`),
    runCmd(`adb ${flag} shell cat /proc/version`),
    runCmd(`adb ${flag} shell uname -a`),
    runCmd(`adb ${flag} shell "df -h /data 2>/dev/null || df -h"`),
    runCmd(`adb ${flag} shell "ip -4 addr show 2>/dev/null | grep -E 'inet ' | head -n 5"`),
    runCmd(`adb ${flag} shell "grep -E 'Hardware|model name|Processor|Features' /proc/cpuinfo 2>/dev/null | head -n 6"`),
    runCmd(`adb ${flag} shell dumpsys media.camera | head -n 65`),
    runCmd(`adb ${flag} shell dumpsys sensorservice | head -n 75`)
  ]);

  const props = {};
  if (propsRes.ok) {
    for (const line of propsRes.stdout.split('\n')) {
      const m = line.match(/^\[([^\]]+)\]:\s*\[(.*)\]$/);
      if (m) props[m[1]] = m[2];
    }
  }

  const batteryRaw = {};
  if (batRes.ok) {
    for (const line of batRes.stdout.split('\n')) {
      const idx = line.indexOf(':');
      if (idx > -1) {
        batteryRaw[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
  }

  const isTv =
    String(props['ro.build.characteristics'] || '').includes('tv') ||
    Boolean(props['ro.product.tv.model']) ||
    String(serial || '').includes(':5555');

  const mem = parseMemKb(memRes.ok ? memRes.stdout : '');
  const display = parseDisplayInfo(wmSizeRes, wmDensityRes, dispDumpRes);
  const cameras = parseCameras(camRes.ok ? camRes.stdout : '', props);
  const sensors = parseSensors(sensorRes.ok ? sensorRes.stdout : '');
  const storageLines = dfRes.ok ? dfRes.stdout.split('\n').slice(1).filter(Boolean) : [];
  const primaryStorage = storageLines.find((l) => l.includes('/data')) || storageLines[0] || 'No reportado';
  const ipLines = ipRes.ok ? ipRes.stdout.split('\n').map((l) => l.trim()).filter(Boolean) : [];

  return {
    connected: true,
    serial: serial || 'usb-default',
    deviceType: isTv ? 'tv' : 'android',
    model: props['ro.product.model'] || props['ro.product.vendor.model'] || 'No reportado',
    deviceCodename: props['ro.product.device'] || 'No reportado',
    manufacturer: props['ro.product.manufacturer'] || 'No reportado',
    brand: props['ro.product.brand'] || 'No reportado',
    hardwarePlatform: props['ro.hardware'] || props['ro.board.platform'] || 'No reportado',
    abi: props['ro.product.cpu.abi'] || 'No reportado',
    cpuInfo: cpuRes.ok && cpuRes.stdout ? cpuRes.stdout.replace(/\n+/g, ' | ') : 'No reportado por /proc/cpuinfo',
    androidVersion: props['ro.build.version.release'] || 'No reportado',
    sdk: props['ro.build.version.sdk'] || 'No reportado',
    securityPatch: props['ro.build.version.security_patch'] || 'No reportado',
    buildId: props['ro.build.display.id'] || props['ro.build.id'] || 'No reportado',
    kernelVersion: verRes.ok && verRes.stdout ? verRes.stdout : 'No reportado',
    unameInfo: unameRes.ok && unameRes.stdout ? unameRes.stdout : 'No reportado',
    display,
    cameras,
    sensors,
    memory: mem,
    storageSummary: primaryStorage,
    networkIps: ipLines.length ? ipLines : ['No reportado'],
    battery: {
      present: batteryRaw.present != null ? batteryRaw.present === 'true' : null,
      level: batteryRaw.level != null ? Number(batteryRaw.level) : null,
      statusCode: batteryRaw.status != null ? Number(batteryRaw.status) : null,
      healthCode: batteryRaw.health != null ? Number(batteryRaw.health) : null,
      voltageMv: batteryRaw.voltage != null ? Number(batteryRaw.voltage) : null,
      tempC: batteryRaw.temperature != null ? Number((Number(batteryRaw.temperature) / 10).toFixed(1)) : null,
      technology: batteryRaw.technology || 'No reportado'
    }
  };
}

app.get('/api/health', async (req, res) => {
  const adbCheck = await runCmd('adb version');
  res.json({
    online: true,
    agent: 'OMNI-CORE Local Agent',
    version: '1.2.0',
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
  res.json({ ok: info.connected, target, output: conn.stdout, device: info });
});

app.get('/api/adb/inspect', async (req, res) => {
  const serial = req.query.serial || null;
  const info = await inspectAdbTarget(serial);
  res.json({ ok: info.connected, device: info });
});

app.post('/api/adb/test-vibrate', async (req, res) => {
  const { serial = null, durationMs = 350 } = req.body || {};
  const ms = Math.max(100, Math.min(2000, Number(durationMs) || 350));
  const flag = serial ? `-s ${serial}` : '';

  const check = await runCmd(`adb ${flag} get-state`);
  if (!check.ok || check.stdout !== 'device') {
    return res.status(400).json({
      ok: false,
      error: 'Dispositivo ADB no conectado o depuración USB no autorizada'
    });
  }

  const vibCmd = await runCmd(`adb ${flag} shell "cmd vibrator vibrate ${ms} 2>/dev/null || dumpsys vibrator 2>/dev/null | head -n 10"`);
  const vibStatus = await runCmd(`adb ${flag} shell "dumpsys vibrator 2>/dev/null | grep -E 'Vibrating|mCurrentVibration|mIsVibrating|state' | head -n 8"`);

  res.json({
    ok: vibCmd.ok,
    durationMs: ms,
    commandOutput: vibCmd.stdout || vibCmd.stderr || 'Sin salida del comando',
    vibratorState: vibStatus.stdout || 'No reportado por dumpsys vibrator',
    diagnosticNote: vibCmd.ok
      ? `Se envió pulso de prueba de ${ms} ms. Verifica si sentiste vibración física en el equipo.`
      : 'El dispositivo o ROM rechazó o no expuso el comando de vibración por ADB.'
  });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`OMNI-CORE Agente Local escuchando en http://127.0.0.1:${PORT}`);
});
