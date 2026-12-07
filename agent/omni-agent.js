const http = require('http');
const os = require('os');
const { exec } = require('child_process');

const PORT = process.env.PORT || 3000;
const HOST = '127.0.0.1';

function runCmd(cmd, timeoutMs = 3500) {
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

function sampleCpuTimes() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    const t = c.times || {};
    idle += t.idle || 0;
    total += (t.user || 0) + (t.nice || 0) + (t.sys || 0) + (t.idle || 0) + (t.irq || 0);
  }
  return { idle, total };
}

function getCpuLoadPercent() {
  return new Promise((resolve) => {
    const a = sampleCpuTimes();
    setTimeout(() => {
      const b = sampleCpuTimes();
      const idleDiff = b.idle - a.idle;
      const totalDiff = b.total - a.total;
      if (totalDiff <= 0) return resolve(null);
      const pct = Math.round(((totalDiff - idleDiff) / totalDiff) * 100);
      resolve(Math.max(0, Math.min(100, pct)));
    }, 180);
  });
}

async function readLinuxBattery() {
  if (process.platform !== 'linux') {
    return { hasBattery: false, percent: null, isCharging: false, cycleCount: 'No aplica', cycleNote: 'No aplica en este SO' };
  }
  const script = `
for d in /sys/class/power_supply/*; do
  [ -d "$d" ] || continue
  t=$(cat "$d/type" 2>/dev/null)
  if [ "$t" = "Battery" ]; then
    echo "CAP=$(cat "$d/capacity" 2>/dev/null)"
    echo "STAT=$(cat "$d/status" 2>/dev/null)"
    echo "CYC=$(cat "$d/cycle_count" 2>/dev/null)"
  fi
done
`;
  const res = await runCmd(script);
  if (!res.ok || !res.stdout) {
    return {
      hasBattery: false,
      percent: null,
      isCharging: false,
      cycleCount: 'No reportado',
      cycleNote: 'Sin batería detectada en /sys/class/power_supply'
    };
  }
  const capM = res.stdout.match(/CAP=(\d+)/);
  const statM = res.stdout.match(/STAT=([^\n]+)/);
  const cycM = res.stdout.match(/CYC=(\d+)/);
  const percent = capM ? Number(capM[1]) : null;
  const status = statM ? statM[1].trim() : '';
  return {
    hasBattery: percent !== null,
    percent,
    isCharging: /charging/i.test(status) && !/discharging/i.test(status),
    cycleCount: cycM ? Number(cycM[1]) : 'No reportado',
    cycleNote: cycM ? `Ciclos reportados: ${cycM[1]}` : 'Ciclos no reportados por el kernel'
  };
}

async function readLinuxCpuInfo() {
  const cpus = os.cpus() || [];
  let brand = cpus[0]?.model || 'No reportado';
  let cores = cpus.length || null;
  let tempC = null;
  const loadPercent = await getCpuLoadPercent();

  if (process.platform === 'linux') {
    const cpuFile = await runCmd('grep -m1 "model name" /proc/cpuinfo | cut -d: -f2');
    if (cpuFile.ok && cpuFile.stdout) brand = cpuFile.stdout.trim();
    const tRes = await runCmd('cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null | head -n 1');
    if (tRes.ok && tRes.stdout) {
      const raw = Number(tRes.stdout.trim());
      if (!Number.isNaN(raw)) tempC = raw > 1000 ? Number((raw / 1000).toFixed(1)) : raw;
    }
  }
  return { brand, cores, tempC, loadPercent };
}

function isRealGameController(name, handlers) {
  const lower = (name || '').toLowerCase();
  const excluded = [
    'keyboard',
    'power button',
    'sleep button',
    'lid switch',
    'video bus',
    'pc speaker',
    'headset',
    'hdmi',
    'sof-essx',
    'hda intel',
    'usb audio',
    'camera',
    'microphone'
  ];
  if (excluded.some((k) => lower.includes(k))) return false;
  return /js\d+/i.test(handlers || '') || /joy-?con|pro controller|gamepad|controller|xbox|dualshock|dualsense/i.test(lower);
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
    lsusbRes.stdout.split('\n').forEach((line) => {
      const match = line.match(/ID\s+([0-9a-f]{4}):([0-9a-f]{4})\s+(.*)$/i);
      if (!match) return;
      const vid = match[1].toLowerCase();
      const pid = match[2].toLowerCase();
      const label = match[3].trim();
      usb.push({ vid, pid, label, category: vid === '057e' ? 'switch' : 'usb' });
    });
  }

  const adbDevices = [];
  if (adbRes.ok && adbRes.stdout) {
    adbRes.stdout.split('\n').slice(1).forEach((line) => {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2 && parts[1] === 'device') {
        adbDevices.push({ serial: parts[0], state: parts[1] });
      }
    });
  }

  const bluetoothDevices = [];
  if (btRes.ok && btRes.stdout) {
    btRes.stdout.split('\n').forEach((line) => {
      const m = line.match(/^Device\s+([0-9A-F:]{17})\s+(.*)$/i);
      if (m) bluetoothDevices.push({ mac: m[1], name: m[2].trim(), connected: false });
    });
  }

  const controllers = [];
  if (inputRes.ok && inputRes.stdout) {
    const blocks = inputRes.stdout.split(/\n(?=N: Name=)/);
    blocks.forEach((b) => {
      const nameMatch = b.match(/N: Name="([^"]+)"/);
      const handlerMatch = b.match(/H: Handlers=(.+)/);
      if (!nameMatch || !handlerMatch) return;
      const name = nameMatch[1];
      const handlers = handlerMatch[1].trim();
      if (isRealGameController(name, handlers)) {
        controllers.push({ name, handlers, transport: 'Linux Input' });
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

  const [cpu, battery] = await Promise.all([readLinuxCpuInfo(), readLinuxBattery()]);

  return {
    name: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpu,
    memory: { usedGB, totalGB, usedPercent },
    battery,
    os: { distro: process.platform, release: os.release(), kernel: os.release() }
  };
}

async function scanLocalNetworkAndPorts() {
  const ipRes = await runCmd("ip -4 -o addr show scope global | awk '{print $4}' | head -n 1");
  const cidr = ipRes.ok && ipRes.stdout ? ipRes.stdout : '';
  const localIp = cidr.split('/')[0] || 'No reportado';
  const subnet = localIp.includes('.') ? localIp.split('.').slice(0, 3).join('.') + '.0/24' : 'No reportado';

  const arpRes = await runCmd('ip neigh show || arp -an');
  const hosts = [];
  const seen = new Set();

  if (arpRes.ok && arpRes.stdout) {
    arpRes.stdout.split('\n').forEach((line) => {
      const ipMatch = line.match(/(\d+\.\d+\.\d+\.\d+)/);
      if (!ipMatch) return;
      const ip = ipMatch[1];
      if (seen.has(ip)) return;
      seen.add(ip);
      const macMatch = line.match(/([0-9a-f]{2}(?::[0-9a-f]{2}){5})/i);
      const stateMatch = line.match(/\b(REACHABLE|STALE|DELAY|PROBE|PERMANENT)\b/i);
      hosts.push({
        ip,
        mac: macMatch ? macMatch[1].toUpperCase() : 'No reportada',
        hostname: stateMatch ? stateMatch[1] : 'Host local',
        roleLabel: ip === localIp ? 'Esta PC' : 'Equipo en LAN',
        openPorts: [],
        canAdbConnect: true
      });
    });
  }

  const portsRes = await runCmd('ss -tuln 2>/dev/null | awk "NR>1 {print \\$5}" | head -n 25');
  const localPorts = portsRes.ok && portsRes.stdout ? portsRes.stdout.split('\n').filter(Boolean) : [];
  if (hosts.length > 0 && localPorts.length > 0) {
    const selfHost = hosts.find((h) => h.ip === localIp) || hosts[0];
    selfHost.openPorts = localPorts.slice(0, 8);
  }

  return { ok: true, localIp, subnet, hosts };
}

async function inspectAdbDevice() {
  const devRes = await runCmd('adb devices');
  const firstSerial = (devRes.stdout || '')
    .split('\n')
    .slice(1)
    .map((l) => l.trim().split(/\s+/))
    .find((p) => p.length >= 2 && p[1] === 'device')?.[0];

  if (!firstSerial) {
    return { connected: false, error: 'Sin dispositivo ADB conectado' };
  }

  const [modelR, brandR, verR, sdkR, kernelR, memR, batR, camR] = await Promise.all([
    runCmd(`adb -s ${firstSerial} shell getprop ro.product.model`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.product.brand`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.build.version.release`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.build.version.sdk`),
    runCmd(`adb -s ${firstSerial} shell uname -a`),
    runCmd(`adb -s ${firstSerial} shell cat /proc/meminfo | head -n 3`),
    runCmd(`adb -s ${firstSerial} shell dumpsys battery`),
    runCmd(`adb -s ${firstSerial} shell dumpsys media.camera | grep -E "Camera ID|Facing|Sensor" | head -n 12`)
  ]);

  const memTotalKb = Number((memR.stdout || '').match(/MemTotal:\s*(\d+)/i)?.[1] || 0);
  const memFreeKb = Number((memR.stdout || '').match(/MemAvailable:\s*(\d+)/i)?.[1] || (memR.stdout || '').match(/MemFree:\s*(\d+)/i)?.[1] || 0);
  const totalGB = memTotalKb > 0 ? Number((memTotalKb / 1024 / 1024).toFixed(2)) : null;
  const usedGB = memTotalKb > 0 && memFreeKb > 0 ? Number(((memTotalKb - memFreeKb) / 1024 / 1024).toFixed(2)) : null;
  const usedPercent = totalGB && usedGB !== null ? Math.round((usedGB / totalGB) * 100) : null;

  const lvlMatch = (batR.stdout || '').match(/level:\s*(\d+)/i);
  const tempMatch = (batR.stdout || '').match(/temperature:\s*(\d+)/i);

  const cameras = (camR.stdout || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  return {
    connected: true,
    serial: firstSerial,
    model: [brandR.stdout, modelR.stdout].filter(Boolean).join(' ') || firstSerial,
    androidVersion: verR.stdout || 'No reportado',
    sdk: sdkR.stdout || 'No reportado',
    kernel: kernelR.stdout || 'No reportado',
    memory: {
      usedGB,
      totalGB,
      usedPercent
    },
    battery: {
      level: lvlMatch ? Number(lvlMatch[1]) : null,
      tempC: tempMatch ? Number((Number(tempMatch[1]) / 10).toFixed(1)) : null
    },
    cameras: cameras.length > 0 ? cameras : ['Cámara detectada por sistema (sin detalle extra en dumpsys)']
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health') {
    return sendJson(res, 200, { online: true, hostname: os.hostname(), platform: process.platform, arch: process.arch, port: PORT });
  }
  if (urlPath === '/api/pc') {
    const data = await getPcSummary();
    return sendJson(res, 200, { ok: true, data });
  }
  if (urlPath === '/api/scan') {
    const scanned = await scanLinuxInputs();
    return sendJson(res, 200, { ok: true, ...scanned });
  }
  if (urlPath === '/api/network/scan') {
    const net = await scanLocalNetworkAndPorts();
    return sendJson(res, 200, net);
  }
  if (urlPath === '/api/adb/inspect') {
    const device = await inspectAdbDevice();
    return sendJson(res, 200, { ok: true, device });
  }

  return sendJson(res, 404, { ok: false, error: 'Endpoint no encontrado en el agente' });
});

server.listen(PORT, HOST, () => {
  console.log(`OMNI-CORE Agente corriendo en http://${HOST}:${PORT}`);
});
