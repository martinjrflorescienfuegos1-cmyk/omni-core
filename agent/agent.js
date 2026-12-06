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

async function runCmd(cmd, timeoutMs = 6000) {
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
  const [
    cpu,
    cpuLoad,
    cpuTemp,
    mem,
    battery,
    graphics,
    diskLayout,
    fsSize,
    osInfo,
    netInterfaces,
    procVersionRes,
    unameRes,
    thermalRes
  ] = await Promise.all([
    si.cpu().catch(() => ({})),
    si.currentLoad().catch(() => ({})),
    si.cpuTemperature().catch(() => ({})),
    si.mem().catch(() => ({})),
    si.battery().catch(() => ({})),
    si.graphics().catch(() => ({ controllers: [], displays: [] })),
    si.diskLayout().catch(() => []),
    si.fsSize().catch(() => []),
    si.osInfo().catch(() => ({})),
    si.networkInterfaces().catch(() => []),
    os.platform() === 'linux' ? runCmd('cat /proc/version') : Promise.resolve({ ok: false }),
    os.platform() === 'linux' ? runCmd('uname -a') : Promise.resolve({ ok: false }),
    os.platform() === 'linux'
      ? runCmd('paste <(cat /sys/class/thermal/thermal_zone*/type 2>/dev/null) <(cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null) 2>/dev/null | head -n 10')
      : Promise.resolve({ ok: false })
  ]);

  const activeNet = Array.isArray(netInterfaces)
    ? netInterfaces.find((n) => !n.internal && n.ip4) || netInterfaces[0] || {}
    : {};

  const rawCycles = typeof battery.cycleCount === 'number' ? battery.cycleCount : null;
  const reliableCycles = rawCycles !== null && rawCycles > 5 ? rawCycles : null;

  const thermalZones = thermalRes.ok && thermalRes.stdout
    ? thermalRes.stdout.split('\n').filter(Boolean).map((line) => {
        const parts = line.trim().split(/\s+/);
        const tempRaw = Number(parts[parts.length - 1]);
        const label = parts.slice(0, -1).join(' ') || 'zona';
        const tempC = !Number.isNaN(tempRaw) ? (tempRaw > 1000 ? (tempRaw / 1000).toFixed(1) : tempRaw) : 'N/D';
        return `${label}: ${tempC}°C`;
      })
    : [];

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
      kernelFull: procVersionRes.ok && procVersionRes.stdout ? procVersionRes.stdout : (osInfo.kernel || 'No reportado'),
      uname: unameRes.ok && unameRes.stdout ? unameRes.stdout : 'No reportado',
      build: osInfo.build || 'No reportado'
    },
    cpu: {
      manufacturer: cpu.manufacturer || 'No reportado',
      brand: cpu.brand || 'No reportado',
      cores: cpu.cores || os.cpus().length || null,
      physicalCores: cpu.physicalCores || cpu.cores || os.cpus().length || null,
      speedGHz: cpu.speed || null,
      loadPercent: typeof cpuLoad.currentLoad === 'number' ? Number(cpuLoad.currentLoad.toFixed(1)) : null,
      tempC: typeof cpuTemp.main === 'number' && cpuTemp.main > 0 ? Number(cpuTemp.main.toFixed(1)) : null,
      thermalZones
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
      cycleCount: reliableCycles,
      cycleNote:
        rawCycles !== null && rawCycles <= 5
          ? `Valor bruto ${rawCycles} descartado por no ser fiable en el firmware/ACPI`
          : reliableCycles === null
            ? 'Firmware/SO no expone contador fiable de ciclos'
            : 'Reportado por controlador'
    },
    storage: diskLayout.map((d) => ({
      device: d.device || d.name || 'No reportado',
      type: d.type || 'No reportado',
      interfaceType: d.interfaceType || 'No reportado',
      sizeGB: d.size ? Number((d.size / 1073741824).toFixed(1)) : null,
      smartStatus: d.smartStatus || 'No reportado',
      temperatureC: typeof d.temperature === 'number' && d.temperature > 0 ? d.temperature : null
    })),
    filesystems: fsSize.slice(0, 8).map((f) => ({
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

function classifySwitchUsb(vid, pid, description) {
  const descLower = String(description || '').toLowerCase();
  const isRcm = vid === '0955' && pid === '7321';
  const isNintendo = vid === '057e';

  if (isRcm) {
    return {
      detected: true,
      mode: 'Modo Modificado / RCM (NVIDIA APX 0955:7321)',
      confidence: 'Alta (ID USB de recuperación Tegra X1)',
      kernelAccess: 'Consola en modo RCM antes de arrancar Horizon OS; lista para payload Hekate / Atmosphere.',
      detail: 'Este ID USB confirma que la consola entró en modo RCM.'
    };
  }

  if (isNintendo) {
    const isController = /pro controller|joy-con|controller/i.test(descLower);
    const isHomebrewBridge = pid === '3000' || /libnx|dbi|tinfoil|hekate|usb/i.test(descLower);
    return {
      detected: true,
      mode: isController
        ? `Control / Joy-Con Nintendo (${vid}:${pid})`
        : isHomebrewBridge
          ? `Nintendo Switch en modo Homebrew / Bridge (${vid}:${pid})`
          : `Nintendo Switch conectada por USB (${vid}:${pid})`,
      confidence: isHomebrewBridge ? 'Alta (interfaz homebrew detectada)' : 'Estándar USB (057e:2000)',
      kernelAccess: isHomebrewBridge
        ? 'Interfaz de datos homebrew activa; requiere cliente específico (DBI/nxlink) para transferir o consultar.'
        : 'En Horizon OS estándar (057e:2000), Nintendo bloquea la lectura directa del kernel, batería interna y Wi-Fi por USB.',
      detail:
        'Si estás en modo con magia (Atmosphere/Hekate), abre una herramienta USB como DBI (Run MTP/USB) o conecta la consola por red/FTP/nxlink para ver cambios en el descriptor.'
    };
  }

  return null;
}

async function detectBluetoothDevices() {
  if (os.platform() !== 'linux') return [];
  const btRes = await runCmd('bluetoothctl devices 2>/dev/null || true');
  if (!btRes.ok || !btRes.stdout) return [];

  const list = [];
  for (const line of btRes.stdout.split('\n')) {
    const m = line.match(/^Device\s+([0-9A-F:]{17})\s+(.*)/i);
    if (!m) continue;
    const mac = m[1].toUpperCase();
    const name = m[2].trim();
    const infoRes = await runCmd(`bluetoothctl info ${mac} 2>/dev/null || true`, 2500);
    const infoTxt = infoRes.stdout || '';
    const connected = /Connected:\s+yes/i.test(infoTxt);
    const paired = /Paired:\s+yes/i.test(infoTxt);
    const iconMatch = infoTxt.match(/Icon:\s+([^\n]+)/i);
    const batMatch = infoTxt.match(/Battery Percentage:\s+0x[0-9a-f]+\s+\((\d+)\)/i);

    list.push({
      mac,
      name,
      connected,
      paired,
      icon: iconMatch ? iconMatch[1].trim() : 'bluetooth',
      batteryPercent: batMatch ? Number(batMatch[1]) : null
    });
  }
  return list;
}

async function detectUsbAndControllers() {
  const platform = os.platform();
  const usbDevices = [];
  const controllers = [];

  if (platform === 'linux') {
    const [lsusbRes, inputRes, btDevices] = await Promise.all([
      runCmd('lsusb'),
      runCmd('cat /proc/bus/input/devices 2>/dev/null | grep -E "^N: Name=|^H: Handlers=|^S: Sysfs=" | head -n 60'),
      detectBluetoothDevices()
    ]);

    if (lsusbRes.ok && lsusbRes.stdout) {
      for (const line of lsusbRes.stdout.split('\n')) {
        const match = line.match(/ID\s+([0-9a-fA-F]{4}):([0-9a-fA-F]{4})\s+(.*)/);
        if (match) {
          const vid = match[1].toLowerCase();
          const pid = match[2].toLowerCase();
          const rawDesc = match[3];
          const swInfo = classifySwitchUsb(vid, pid, rawDesc);
          const isControllerUsb = /joy-con|pro controller|gamepad|controller|xbox|playstation|dualshock|dualsense|8bitdo|nintendo/i.test(rawDesc);

          usbDevices.push({
            vid,
            pid,
            description: rawDesc,
            category: swInfo ? 'switch' : (isControllerUsb ? 'controller' : 'usb'),
            label: swInfo ? swInfo.mode : rawDesc,
            switchModeInfo: swInfo
          });

          if (isControllerUsb) {
            controllers.push({
              transport: 'USB',
              name: rawDesc,
              id: `${vid}:${pid}`
            });
          }
        }
      }
    }

    if (inputRes.ok && inputRes.stdout) {
      const lines = inputRes.stdout.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const nameMatch = lines[i].match(/^N: Name="([^"]+)"/);
        if (nameMatch) {
          const devName = nameMatch[1];
          const handlers = lines[i + 1] || '';
          if (/joy-con|pro controller|gamepad|controller|xbox|wireless controller|nintendo/i.test(devName) || /js\d+/.test(handlers)) {
            const isBt = /bluetooth/i.test(devName) || /bluetooth/i.test(lines[i + 2] || '');
            controllers.push({
              transport: isBt ? 'Bluetooth / Input' : 'Input Subsystem',
              name: devName,
              handlers: handlers.replace(/^H: Handlers=/, '').trim()
            });
          }
        }
      }
    }

    for (const bt of btDevices) {
      if (/joy-con|pro controller|controller|gamepad|xbox|dualshock|dualsense|nintendo/i.test(bt.name)) {
        controllers.push({
          transport: bt.connected ? 'Bluetooth (Conectado)' : 'Bluetooth (Vinculado)',
          name: bt.name,
          id: bt.mac,
          batteryPercent: bt.batteryPercent
        });
      }
    }

    return { usbDevices, controllers, bluetoothDevices: btDevices };
  }

  const res = await runCmd(
    'powershell -NoProfile -Command "Get-PnpDevice -PresentOnly | Select-Object -First 70 Status,Class,FriendlyName,InstanceId | ConvertTo-Json"'
  );
  if (res.ok && res.stdout) {
    try {
      const parsed = JSON.parse(res.stdout);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        const idStr = String(item.InstanceId || '');
        const friendly = String(item.FriendlyName || 'Dispositivo USB');
        const vidMatch = idStr.match(/VID_([0-9A-Fa-f]{4})/i);
        const pidMatch = idStr.match(/PID_([0-9A-Fa-f]{4})/i);
        if (vidMatch) {
          const vid = vidMatch[1].toLowerCase();
          const pid = pidMatch ? pidMatch[1].toLowerCase() : '0000';
          const swInfo = classifySwitchUsb(vid, pid, friendly);
          const isCtrl = /joy-con|pro controller|gamepad|controller|xbox|wireless controller|nintendo/i.test(friendly);

          usbDevices.push({
            vid,
            pid,
            description: friendly,
            category: swInfo ? 'switch' : (isCtrl ? 'controller' : 'usb'),
            label: swInfo ? swInfo.mode : friendly,
            switchModeInfo: swInfo
          });

          if (isCtrl) {
            controllers.push({
              transport: 'Windows PnP',
              name: friendly,
              id: `${vid}:${pid}`
            });
          }
        }
      }
    } catch (_) {}
  }

  return { usbDevices, controllers, bluetoothDevices: [] };
}

async function scanLocalNetworkDevices() {
  const ifaces = os.networkInterfaces();
  let localIp = null;
  let subnetPrefix = null;

  for (const name of Object.keys(ifaces)) {
    for (const cfg of ifaces[name] || []) {
      if (cfg.family === 'IPv4' && !cfg.internal && cfg.address) {
        localIp = cfg.address;
        const octets = cfg.address.split('.');
        if (octets.length === 4) {
          subnetPrefix = `${octets[0]}.${octets[1]}.${octets[2]}`;
        }
        break;
      }
    }
    if (localIp) break;
  }

  if (!subnetPrefix) {
    return { localIp: null, subnet: null, hosts: [] };
  }

  const neighRes = await runCmd('ip neigh show 2>/dev/null || arp -a 2>/dev/null');
  const arpMap = new Map();
  arpMap.set(`${subnetPrefix}.1`, { mac: 'Router / Gateway', state: 'GATEWAY' });

  if (neighRes.ok && neighRes.stdout) {
    for (const line of neighRes.stdout.split('\n')) {
      const ipM = line.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/);
      if (!ipM) continue;
      const ip = ipM[0];
      if (!ip.startsWith(`${subnetPrefix}.`) || ip === localIp) continue;
      const macM = line.match(/\b([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}\b/);
      const stateM = line.match(/\b(REACHABLE|STALE|DELAY|PROBE|PERMANENT)\b/);
      arpMap.set(ip, {
        mac: macM ? macM[0].toUpperCase() : 'No reportada',
        state: stateM ? stateM[1] : 'ARP'
      });
    }
  }

  const hostList = Array.from(arpMap.entries()).slice(0, 20);
  const portsToCheck = [22, 80, 443, 5555, 8008, 8060, 9000];

  const checked = await Promise.all(
    hostList.map(async ([ip, meta]) => {
      const [hostNameRes, ...portResults] = await Promise.all([
        runCmd(`getent hosts ${ip} 2>/dev/null | awk '{print $2}' | head -n 1`, 1500),
        ...portsToCheck.map((p) =>
          runCmd(`timeout 1 bash -c "</dev/tcp/${ip}/${p}" 2>/dev/null && echo ${p} || true`, 1800)
        )
      ]);

      const openPorts = portResults
        .map((r) => Number((r.stdout || '').trim()))
        .filter((n) => Number.isFinite(n) && n > 0);

      const adbOpen = openPorts.includes(5555);
      let guessedType = 'Equipo genérico en red local';
      if (ip === `${subnetPrefix}.1`) guessedType = 'Router / Puerta de enlace';
      else if (adbOpen) guessedType = 'Android TV / Fire TV Stick / Equipo ADB (:5555)';
      else if (openPorts.includes(8008)) guessedType = 'Chromecast / Google TV (:8008)';
      else if (openPorts.includes(8060)) guessedType = 'Roku TV / Stick (:8060)';
      else if (openPorts.includes(22)) guessedType = 'Servidor / PC Linux / SSH (:22)';
      else if (openPorts.includes(80) || openPorts.includes(443)) guessedType = 'Dispositivo con panel Web (:80/:443)';

      return {
        ip,
        hostname: hostNameRes.ok && hostNameRes.stdout ? hostNameRes.stdout : 'Sin nombre DNS',
        mac: meta.mac,
        arpState: meta.state,
        openPorts,
        adbPort5555: adbOpen,
        canAdbConnect: adbOpen,
        roleLabel: guessedType
      };
    })
  );

  return {
    localIp,
    subnet: `${subnetPrefix}.0/24`,
    hosts: checked
  };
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
    version: '1.5.0',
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

app.get('/api/pc/audit', async (req, res) => {
  if (os.platform() !== 'linux') {
    return res.json({ ok: true, topProcs: 'Auditoría detallada disponible en Linux', listeningPorts: 'No reportado' });
  }
  const [psRes, ssRes, lsmodRes] = await Promise.all([
    runCmd('ps -eo pid,comm,%cpu,%mem --sort=-%cpu | head -n 8'),
    runCmd('ss -tuln 2>/dev/null | head -n 12 || netstat -tuln 2>/dev/null | head -n 12'),
    runCmd('lsmod | head -n 12')
  ]);
  res.json({
    ok: true,
    topProcs: psRes.stdout || 'No reportado',
    listeningPorts: ssRes.stdout || 'No reportado',
    kernelModules: lsmodRes.stdout || 'No reportado'
  });
});

app.post('/api/pc/stress', async (req, res) => {
  const sec = Math.max(1, Math.min(8, Number(req.body?.seconds) || 3));
  const before = await getPcTelemetry();
  const endAt = Date.now() + sec * 1000;
  let ops = 0;
  while (Date.now() < endAt) {
    ops += Math.sqrt(123456.789) * Math.sin(ops);
  }
  const after = await getPcTelemetry();
  res.json({
    ok: true,
    seconds: sec,
    loadBefore: before.cpu?.loadPercent,
    loadAfter: after.cpu?.loadPercent,
    tempBefore: before.cpu?.tempC,
    tempAfter: after.cpu?.tempC,
    summary: `Prueba de carga CPU de ${sec}s completada. Carga: ${before.cpu?.loadPercent ?? 'N/D'}% -> ${after.cpu?.loadPercent ?? 'N/D'}% | Temp: ${before.cpu?.tempC ?? 'N/D'}°C -> ${after.cpu?.tempC ?? 'N/D'}°C.`
  });
});

app.post('/api/bluetooth/ping', async (req, res) => {
  const { mac } = req.body || {};
  if (!mac) return res.status(400).json({ ok: false, error: 'Falta dirección MAC Bluetooth' });
  const pingRes = await runCmd(`l2ping -c 3 -t 2 ${mac} 2>&1 || bluetoothctl info ${mac}`, 6000);
  res.json({
    ok: pingRes.ok,
    mac,
    output: pingRes.stdout || pingRes.stderr || 'Sin respuesta del dispositivo Bluetooth'
  });
});

app.get('/api/network/scan', async (req, res) => {
  try {
    const netScan = await scanLocalNetworkDevices();
    res.json({ ok: true, ...netScan });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/scan', async (req, res) => {
  try {
    const [pc, usbBundle, adbListRes] = await Promise.all([
      getPcTelemetry(),
      detectUsbAndControllers(),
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
      usb: usbBundle.usbDevices,
      controllers: usbBundle.controllers,
      bluetoothDevices: usbBundle.bluetoothDevices,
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
