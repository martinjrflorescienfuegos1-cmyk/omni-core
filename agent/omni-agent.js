const http = require('http');
const os = require('os');
const { exec } = require('child_process');

const PORT = process.env.PORT || 3000;
const HOST = '127.0.0.1';

function runCmd(cmd, timeoutMs = 4500) {
  return new Promise((resolve) => {
    exec(cmd, { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 4 }, (err, stdout, stderr) => {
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
    }, 200);
  });
}

async function readLinuxBattery() {
  const script = `
for d in /sys/class/power_supply/*; do
  [ -d "$d" ] || continue
  t=$(cat "$d/type" 2>/dev/null)
  if [ "$t" = "Battery" ]; then
    echo "NAME=$(basename "$d")"
    echo "CAP=$(cat "$d/capacity" 2>/dev/null)"
    echo "STAT=$(cat "$d/status" 2>/dev/null)"
    echo "CYC=$(cat "$d/cycle_count" 2>/dev/null)"
    echo "TECH=$(cat "$d/technology" 2>/dev/null)"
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
  const techM = res.stdout.match(/TECH=([^\n]+)/);
  const percent = capM ? Number(capM[1]) : null;
  const status = statM ? statM[1].trim() : '';
  return {
    hasBattery: percent !== null,
    percent,
    status: status || 'Desconocido',
    technology: techM ? techM[1].trim() : null,
    isCharging: /charging/i.test(status) && !/discharging/i.test(status),
    cycleCount: cycM ? Number(cycM[1]) : 0,
    cycleNote: cycM ? `Ciclos reportados: ${cycM[1]}` : 'Ciclos reportados: 0'
  };
}

async function readLinuxNetworkInfo() {
  const [ifaceR, macR, speedR, procVerR, unameAR, gpuR, diskMainR, mountsR, thermR] = await Promise.all([
    runCmd("ip -4 route show default 2>/dev/null | awk '{print $5}' | head -n 1"),
    runCmd("ip -4 -o addr show scope global 2>/dev/null | awk '{print $2\"|\"$4}' | head -n 1"),
    runCmd("cat /proc/version 2>/dev/null"),
    runCmd("uname -a 2>/dev/null"),
    runCmd("lspci 2>/dev/null | grep -iE 'vga|3d|display' | head -n 2"),
    runCmd("lsblk -d -o NAME,MODEL,SIZE 2>/dev/null | awk 'NR>1 && $1!~/loop|sr/ {print $0}' | head -n 3"),
    runCmd("df -h -x tmpfs -x devtmpfs -x proc -x sysfs 2>/dev/null | awk 'NR>1 {print $6\" (\"$3\"/\"$2\" - \"$5\")\"}' | head -n 6"),
    runCmd("for z in /sys/class/thermal/thermal_zone*; do [ -d \"$z\" ] || continue; tp=$(cat \"$z/type\" 2>/dev/null); tm=$(cat \"$z/temp\" 2>/dev/null); [ -n \"$tm\" ] && echo \"$tp: $tm\"; done 2>/dev/null | head -n 6")
  ]);

  let iface = ifaceR.stdout || 'No reportado';
  let ipv4 = 'No reportado';
  let cidr = '';
  if (macR.ok && macR.stdout) {
    const parts = macR.stdout.split('|');
    if (parts[0] && iface === 'No reportado') iface = parts[0];
    if (parts[1]) {
      cidr = parts[1];
      ipv4 = parts[1].split('/')[0] || 'No reportado';
    }
  }

  const macRes = iface !== 'No reportado' ? await runCmd(`cat /sys/class/net/${iface}/address 2>/dev/null`) : { stdout: '' };
  const speedRes = iface !== 'No reportado' ? await runCmd(`cat /sys/class/net/${iface}/speed 2>/dev/null`) : { stdout: '' };
  const mac = (macRes.stdout || '').trim().toUpperCase() || 'No reportada';
  const speedNum = Number((speedRes.stdout || '').trim());
  const speed = !Number.isNaN(speedNum) && speedNum > 0 ? `${speedNum} Mbps` : 'No reportada';
  const subnet = ipv4.includes('.') ? `${ipv4.split('.').slice(0, 3).join('.')}.0/24` : 'No reportado';

  const thermalZones = (thermR.stdout || '')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const idx = line.lastIndexOf(':');
      if (idx === -1) return line;
      const name = line.slice(0, idx).trim();
      const raw = Number(line.slice(idx + 1).trim());
      const c = !Number.isNaN(raw) ? (raw > 1000 ? (raw / 1000).toFixed(1) : raw) : '?';
      return `${name}: ${c}°C`;
    });

  return {
    network: { iface, ipv4, mac, speed, subnet, cidr },
    system: {
      procVersion: procVerR.stdout || 'No reportado',
      unameAll: unameAR.stdout || 'No reportado'
    },
    hardware: {
      gpu: gpuR.stdout || 'No reportado',
      mainDisk: diskMainR.stdout || 'No reportado',
      partitions: mountsR.stdout ? mountsR.stdout.split('\n').filter(Boolean) : [],
      thermalZones
    }
  };
}

async function readLinuxCpuInfo() {
  const cpus = os.cpus() || [];
  let brand = cpus[0]?.model || 'No reportado';
  let cores = cpus.length || null;
  let tempC = null;
  const loadPercent = await getCpuLoadPercent();

  if (process.platform === 'linux') {
    const cpuFile = await runCmd('grep -m1 -E "model name|Hardware|Processor" /proc/cpuinfo | cut -d: -f2');
    if (cpuFile.ok && cpuFile.stdout) brand = cpuFile.stdout.trim();
    const tRes = await runCmd('cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null | head -n 1');
    if (tRes.ok && tRes.stdout) {
      const raw = Number(tRes.stdout.trim());
      if (!Number.isNaN(raw)) tempC = raw > 1000 ? Number((raw / 1000).toFixed(1)) : raw;
    }
  }
  return { brand, cores, tempC, loadPercent };
}

function classifyControllerBrand(name, vid = '', pid = '') {
  const lower = `${name || ''} ${vid} ${pid}`.toLowerCase();
  const v = (vid || '').toLowerCase();
  if (v === '045e' || /xbox|x-box|microsoft.*controller/i.test(lower)) {
    return 'Xbox';
  }
  if (v === '054c' || /playstation|dualshock|dualsense|ps4|ps5|sony.*controller|wireless controller/i.test(lower)) {
    return 'PlayStation';
  }
  if (v === '057e' || /joy-?con|pro controller|nintendo/i.test(lower)) {
    return 'Nintendo Switch';
  }
  return 'Genérico / PC';
}

function isRealGameController(name, handlers, vid = '') {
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
  if (['045e', '054c', '057e'].includes((vid || '').toLowerCase())) return true;
  return /js\d+/i.test(handlers || '') || /joy-?con|pro controller|gamepad|controller|xbox|dualshock|dualsense|playstation/i.test(lower);
}

async function scanLinuxInputs() {
  if (process.platform !== 'linux') {
    return { usb: [], adbDevices: [], bluetoothDevices: [], controllers: [], consoleControllers: [] };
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
      const brand = classifyControllerBrand(label, vid, pid);
      const category = vid === '057e' ? 'switch' : (brand === 'Xbox' || brand === 'PlayStation' ? 'console-controller' : 'usb');
      usb.push({ vid, pid, label, category, brand });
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
      if (m) {
        const name = m[2].trim();
        bluetoothDevices.push({
          mac: m[1],
          name,
          connected: false,
          brand: classifyControllerBrand(name)
        });
      }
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
      const matchedUsb = usb.find((u) => name.toLowerCase().includes(u.label.toLowerCase().slice(0, 10)) || ['045e', '054c', '057e'].includes(u.vid));
      if (isRealGameController(name, handlers, matchedUsb?.vid || '')) {
        controllers.push({
          name,
          handlers,
          transport: 'Linux Input',
          brand: classifyControllerBrand(name, matchedUsb?.vid || '', matchedUsb?.pid || '')
        });
      }
    });
  }

  const consoleControllers = [
    ...usb
      .filter((u) => u.brand === 'Xbox' || u.brand === 'PlayStation')
      .map((u) => ({ name: u.label, brand: u.brand, vid: u.vid, pid: u.pid, source: 'USB' })),
    ...controllers
      .filter((c) => c.brand === 'Xbox' || c.brand === 'PlayStation')
      .map((c) => ({ name: c.name, brand: c.brand, handlers: c.handlers, source: 'Linux Input' }))
  ];

  return { usb, adbDevices, bluetoothDevices, controllers, consoleControllers };
}

async function getPcSummary() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const usedGB = Number((usedMem / 1024 ** 3).toFixed(2));
  const totalGB = Number((totalMem / 1024 ** 3).toFixed(2));
  const usedPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : null;

  const [cpu, battery, lxNet] = await Promise.all([
    readLinuxCpuInfo(),
    readLinuxBattery(),
    process.platform === 'linux' ? readLinuxNetworkInfo() : Promise.resolve({ network: {}, system: {}, hardware: {} })
  ]);

  return {
    name: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpu,
    memory: { usedGB, totalGB, usedPercent },
    battery,
    network: lxNet.network,
    hardware: lxNet.hardware,
    os: {
      distro: process.platform === 'linux' ? 'Linux / Arch' : process.platform,
      release: os.release(),
      kernel: os.release(),
      procVersion: lxNet.system?.procVersion || os.release(),
      unameAll: lxNet.system?.unameAll || `${process.platform} ${os.release()} ${os.arch}`
    }
  };
}

async function scanLocalNetworkAndPorts() {
  const ipRes = await runCmd("ip -4 -o addr show scope global | awk '{print $2\"|\"$4}' | head -n 1");
  const raw = ipRes.ok && ipRes.stdout ? ipRes.stdout : '';
  const [ifacePart, cidrPart] = raw.split('|');
  const iface = ifacePart || 'No reportado';
  const localIp = (cidrPart || '').split('/')[0] || 'No reportado';
  const subnet = localIp.includes('.') ? `${localIp.split('.').slice(0, 3).join('.')}.0/24` : 'No reportado';
  const macRes = iface !== 'No reportado' ? await runCmd(`cat /sys/class/net/${iface}/address 2>/dev/null`) : { stdout: '' };
  const speedRes = iface !== 'No reportado' ? await runCmd(`cat /sys/class/net/${iface}/speed 2>/dev/null`) : { stdout: '' };
  const mac = (macRes.stdout || '').trim().toUpperCase() || 'No reportada';
  const speedNum = Number((speedRes.stdout || '').trim());
  const speed = !Number.isNaN(speedNum) && speedNum > 0 ? `${speedNum} Mbps` : 'No reportada';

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

  return { ok: true, iface, mac, speed, localIp, subnet, hosts };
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

  const [modelR, brandR, verR, sdkR, kernelR, memR, batR, dispR, camDumpsysR, camPropR, cpuInfoR] = await Promise.all([
    runCmd(`adb -s ${firstSerial} shell getprop ro.product.model`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.product.brand`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.build.version.release`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.build.version.sdk`),
    runCmd(`adb -s ${firstSerial} shell uname -a`),
    runCmd(`adb -s ${firstSerial} shell cat /proc/meminfo | head -n 3`),
    runCmd(`adb -s ${firstSerial} shell dumpsys battery`),
    runCmd(`adb -s ${firstSerial} shell wm size`),
    runCmd(`adb -s ${firstSerial} shell dumpsys media.camera 2>/dev/null | grep -iE "camera id|facing|lens|sensor|characteristic|number of cameras" | head -n 16`),
    runCmd(`adb -s ${firstSerial} shell getprop | grep -iE "camera|cam|sensor" | head -n 10`),
    runCmd(`adb -s ${firstSerial} shell grep -m1 -E "Hardware|model name|Processor" /proc/cpuinfo | cut -d: -f2`)
  ]);

  const memTotalKb = Number((memR.stdout || '').match(/MemTotal:\s*(\d+)/i)?.[1] || 0);
  const memFreeKb = Number((memR.stdout || '').match(/MemAvailable:\s*(\d+)/i)?.[1] || (memR.stdout || '').match(/MemFree:\s*(\d+)/i)?.[1] || 0);
  const totalGB = memTotalKb > 0 ? Number((memTotalKb / 1024 / 1024).toFixed(2)) : null;
  const usedGB = memTotalKb > 0 && memFreeKb > 0 ? Number(((memTotalKb - memFreeKb) / 1024 / 1024).toFixed(2)) : null;
  const usedPercent = totalGB && usedGB !== null ? Math.round((usedGB / totalGB) * 100) : null;

  const lvlMatch = (batR.stdout || '').match(/level:\s*(\d+)/i);
  const tempMatch = (batR.stdout || '').match(/temperature:\s*(\d+)/i);
  const statusMatch = (batR.stdout || '').match(/status:\s*(\d+)/i);

  const camLines = [
    ...(camDumpsysR.stdout || '').split('\n'),
    ...(camPropR.stdout || '').split('\n')
  ]
    .map((l) => l.trim())
    .filter(Boolean);

  return {
    connected: true,
    serial: firstSerial,
    model: [brandR.stdout, modelR.stdout].filter(Boolean).join(' ') || firstSerial,
    androidVersion: verR.stdout || 'No reportado',
    sdk: sdkR.stdout || 'No reportado',
    kernel: kernelR.stdout || 'No reportado',
    cpu: { brand: (cpuInfoR.stdout || '').trim() || 'ARM SoC (Android)' },
    display: (dispR.stdout || '').replace(/Physical size:\s*/i, '').trim() || 'No reportado',
    memory: { usedGB, totalGB, usedPercent },
    battery: {
      level: lvlMatch ? Number(lvlMatch[1]) : null,
      tempC: tempMatch ? Number((Number(tempMatch[1]) / 10).toFixed(1)) : null,
      statusCode: statusMatch ? Number(statusMatch[1]) : null
    },
    cameras: camLines.length > 0 ? camLines.slice(0, 12) : ['Cámara detectada en HAL Android']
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
