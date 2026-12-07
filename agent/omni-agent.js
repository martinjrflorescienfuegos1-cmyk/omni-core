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

async function readLinuxKernelDetails() {
  const [cpuModelR, tempR, intrR, disksR, mountsR, gpuR, procVerR, unameAR, ifaceR, addrR] = await Promise.all([
    runCmd('grep -m1 -E "model name|Hardware|Processor" /proc/cpuinfo 2>/dev/null | cut -d: -f2'),
    runCmd('for f in /sys/class/thermal/thermal_zone*/temp /sys/class/hwmon/hwmon*/temp*_input; do [ -r "$f" ] && v=$(cat "$f" 2>/dev/null) && [ -n "$v" ] && echo "$f:$v"; done'),
    runCmd('grep -E "i8042|kbd|keyboard" /proc/interrupts 2>/dev/null'),
    runCmd('lsblk -d -o NAME,MODEL,SIZE 2>/dev/null | awk "NR>1 && \\$1!~/loop|sr/ {print \\$0}" | head -n 4'),
    runCmd('df -h -x tmpfs -x devtmpfs -x proc -x sysfs -x cgroup2 2>/dev/null | awk "NR>1 {print \\$6\\" (\\"\\$3\\"/\\"\\$2\\" - \\"\\$5\\")\\"}" | head -n 6'),
    runCmd('lspci 2>/dev/null | grep -iE "vga|3d|display" | head -n 2'),
    runCmd('cat /proc/version 2>/dev/null'),
    runCmd('uname -a 2>/dev/null'),
    runCmd("ip -4 route show default 2>/dev/null | awk '{print $5}' | head -n 1"),
    runCmd("ip -4 -o addr show scope global 2>/dev/null | awk '{print $2\"|\"$4}' | head -n 1")
  ]);

  const temps = [];
  if (tempR.ok && tempR.stdout) {
    tempR.stdout.split('\n').forEach((line) => {
      const idx = line.lastIndexOf(':');
      if (idx === -1) return;
      const path = line.slice(0, idx).trim();
      const raw = Number(line.slice(idx + 1).trim());
      if (Number.isNaN(raw) || raw <= 0) return;
      const c = raw > 1000 ? Number((raw / 1000).toFixed(1)) : raw;
      if (c > 0 && c < 130) temps.push({ path, c });
    });
  }
  const tempC = temps.length > 0 ? temps[0].c : null;
  const thermalZones = temps.map((t) => `${t.path.split('/').slice(-2).join('/')}: ${t.c}°C`).slice(0, 6);

  let keyboardInterrupts = 0;
  if (intrR.ok && intrR.stdout) {
    intrR.stdout.split('\n').forEach((line) => {
      const nums = line.trim().split(/\s+/).slice(1).filter((t) => /^\d+$/.test(t));
      nums.forEach((n) => {
        keyboardInterrupts += Number(n);
      });
    });
  }

  let iface = ifaceR.stdout || 'No reportado';
  let ipv4 = 'No reportado';
  let cidr = '';
  if (addrR.ok && addrR.stdout) {
    const parts = addrR.stdout.split('|');
    if (parts[0] && iface === 'No reportado') iface = parts[0];
    if (parts[1]) {
      cidr = parts[1];
      ipv4 = parts[1].split('/')[0] || 'No reportado';
    }
  }

  let mac = 'No reportada';
  let speed = 'No reportada';
  if (iface && iface !== 'No reportado') {
    const [macR, speedR, linkR] = await Promise.all([
      runCmd(`cat /sys/class/net/${iface}/address 2>/dev/null`),
      runCmd(`cat /sys/class/net/${iface}/speed 2>/dev/null`),
      runCmd(`iw dev ${iface} link 2>/dev/null | grep -i "tx bitrate" | head -n 1`)
    ]);
    if (macR.stdout) mac = macR.stdout.trim().toUpperCase();
    const spNum = Number((speedR.stdout || '').trim());
    if (!Number.isNaN(spNum) && spNum > 0) {
      speed = `${spNum} Mbps`;
    } else if (linkR.stdout) {
      speed = linkR.stdout.replace(/tx bitrate:\s*/i, '').trim();
    } else if (iface.startsWith('wl')) {
      speed = 'Wi-Fi activo (ver iw)';
    }
  }

  const subnet = ipv4.includes('.') ? `${ipv4.split('.').slice(0, 3).join('.')}.0/24` : 'No reportado';

  return {
    cpuBrand: cpuModelR.ok && cpuModelR.stdout ? cpuModelR.stdout.trim() : null,
    tempC,
    thermalZones,
    keyboardInterrupts,
    disks: disksR.stdout ? disksR.stdout.split('\n').filter(Boolean) : [],
    partitions: mountsR.stdout ? mountsR.stdout.split('\n').filter(Boolean) : [],
    gpu: gpuR.stdout || 'Integrada / No reportada',
    procVersion: procVerR.stdout || 'No reportado',
    unameAll: unameAR.stdout || 'No reportado',
    network: { iface, ipv4, mac, speed, subnet, cidr }
  };
}

async function readWindowsSummary() {
  const psCmd = `powershell -NoProfile -Command "$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1 Name,NumberOfLogicalProcessors,LoadPercentage; $os = Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,TotalVisibleMemorySize,FreePhysicalMemory; $bat = Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus; $dsk = Get-CimInstance Win32_DiskDrive | Select-Object Model,Size; @{ cpu=$cpu; os=$os; bat=$bat; dsk=$dsk } | ConvertTo-Json -Compress"`;
  const res = await runCmd(psCmd, 6000);
  if (!res.ok || !res.stdout) return null;
  try {
    return JSON.parse(res.stdout);
  } catch (_) {
    return null;
  }
}

async function getPcSummary() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  let usedGB = Number((usedMem / 1024 ** 3).toFixed(2));
  let totalGB = Number((totalMem / 1024 ** 3).toFixed(2));
  let usedPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : null;

  const cpus = os.cpus() || [];
  let brand = cpus[0]?.model || 'No reportado';
  let cores = cpus.length || null;
  let tempC = null;
  let loadPercent = await getCpuLoadPercent();
  let battery = { hasBattery: false, percent: null, isCharging: false, cycleCount: 'No reportado', cycleNote: 'No reportado' };
  let network = { iface: 'No reportado', ipv4: 'No reportado', mac: 'No reportada', speed: 'No reportada', subnet: 'No reportado' };
  let hardware = { gpu: 'No reportado', mainDisk: 'No reportado', partitions: [], thermalZones: [], keyboardInterrupts: 0 };
  let systemExtra = { procVersion: os.release(), unameAll: `${process.platform} ${os.release()} ${os.arch}` };

  if (process.platform === 'linux') {
    const [bat, lx] = await Promise.all([readLinuxBattery(), readLinuxKernelDetails()]);
    battery = bat;
    if (lx.cpuBrand) brand = lx.cpuBrand;
    if (lx.tempC !== null) tempC = lx.tempC;
    network = lx.network;
    systemExtra = { procVersion: lx.procVersion, unameAll: lx.unameAll };
    hardware = {
      gpu: lx.gpu,
      mainDisk: lx.disks[0] || 'No reportado',
      disks: lx.disks,
      partitions: lx.partitions,
      thermalZones: lx.thermalZones,
      keyboardInterrupts: lx.keyboardInterrupts
    };
  } else if (process.platform === 'win32') {
    const win = await readWindowsSummary();
    if (win) {
      if (win.cpu?.Name) brand = String(win.cpu.Name).trim();
      if (win.cpu?.NumberOfLogicalProcessors) cores = Number(win.cpu.NumberOfLogicalProcessors);
      if (typeof win.cpu?.LoadPercentage === 'number') loadPercent = win.cpu.LoadPercentage;
      if (win.os?.TotalVisibleMemorySize && win.os?.FreePhysicalMemory) {
        const totKb = Number(win.os.TotalVisibleMemorySize);
        const freeKb = Number(win.os.FreePhysicalMemory);
        totalGB = Number((totKb / 1024 / 1024).toFixed(2));
        usedGB = Number(((totKb - freeKb) / 1024 / 1024).toFixed(2));
        usedPercent = Math.round(((totKb - freeKb) / totKb) * 100);
      }
      if (win.bat && typeof win.bat.EstimatedChargeRemaining === 'number') {
        battery = {
          hasBattery: true,
          percent: Number(win.bat.EstimatedChargeRemaining),
          isCharging: Number(win.bat.BatteryStatus) === 2,
          cycleCount: 'No reportado',
          cycleNote: `Estado Windows código ${win.bat.BatteryStatus ?? 'N/A'}`
        };
      }
      hardware.disks = Array.isArray(win.dsk)
        ? win.dsk.map((d) => `${d.Model || 'Disco'} (${Math.round((Number(d.Size || 0) / 1024 ** 3))} GB)`)
        : [];
      hardware.mainDisk = hardware.disks[0] || 'No reportado';
      systemExtra.unameAll = `${win.os?.Caption || 'Windows'} ${win.os?.Version || ''} (Build ${win.os?.BuildNumber || ''})`.trim();
    }
  }

  return {
    name: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpu: { brand, cores, tempC, loadPercent },
    memory: { usedGB, totalGB, usedPercent },
    battery,
    network,
    hardware,
    os: {
      distro: process.platform === 'linux' ? 'Linux / Arch' : process.platform,
      release: os.release(),
      kernel: os.release(),
      procVersion: systemExtra.procVersion,
      unameAll: systemExtra.unameAll
    }
  };
}

function classifyControllerBrand(name, vid = '', pid = '') {
  const lower = `${name || ''} ${vid} ${pid}`.toLowerCase();
  const v = (vid || '').toLowerCase();
  if (v === '045e' || /xbox|x-box|microsoft.*controller/i.test(lower)) return 'Xbox';
  if (v === '054c' || /playstation|dualshock|dualsense|ps4|ps5|sony.*controller|wireless controller/i.test(lower)) return 'PlayStation';
  if (v === '057e' || /joy-?con|pro controller|nintendo/i.test(lower)) return 'Nintendo Switch';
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
        bluetoothDevices.push({ mac: m[1], name, connected: false, brand: classifyControllerBrand(name) });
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
      const matchedUsb = usb.find((u) => ['045e', '054c', '057e'].includes(u.vid));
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

async function scanLocalNetworkAndPorts() {
  const lx = await readLinuxKernelDetails();
  const net = lx.network || {};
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
        roleLabel: ip === net.ipv4 ? 'Esta PC' : 'Equipo en LAN',
        openPorts: [],
        canAdbConnect: true
      });
    });
  }

  const portsRes = await runCmd('ss -tuln 2>/dev/null | awk "NR>1 {print \\$5}" | head -n 25');
  const localPorts = portsRes.ok && portsRes.stdout ? portsRes.stdout.split('\n').filter(Boolean) : [];
  if (hosts.length > 0 && localPorts.length > 0) {
    const selfHost = hosts.find((h) => h.ip === net.ipv4) || hosts[0];
    selfHost.openPorts = localPorts.slice(0, 8);
  }

  return {
    ok: true,
    iface: net.iface || 'No reportado',
    mac: net.mac || 'No reportada',
    speed: net.speed || 'No reportada',
    localIp: net.ipv4 || 'No reportado',
    subnet: net.subnet || 'No reportado',
    hosts
  };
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

  const [
    modelR,
    brandR,
    verR,
    sdkR,
    secPatchR,
    buildDispR,
    kernelR,
    procVerR,
    memR,
    batR,
    dispR,
    camSvcR,
    camDumpsysR,
    camPropR,
    cpuInfoR
  ] = await Promise.all([
    runCmd(`adb -s ${firstSerial} shell getprop ro.product.model`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.product.brand`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.build.version.release`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.build.version.sdk`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.build.version.security_patch`),
    runCmd(`adb -s ${firstSerial} shell getprop ro.build.display.id`),
    runCmd(`adb -s ${firstSerial} shell uname -a`),
    runCmd(`adb -s ${firstSerial} shell cat /proc/version`),
    runCmd(`adb -s ${firstSerial} shell cat /proc/meminfo | head -n 3`),
    runCmd(`adb -s ${firstSerial} shell dumpsys battery`),
    runCmd(`adb -s ${firstSerial} shell wm size`),
    runCmd(`adb -s ${firstSerial} shell dumpsys camera.service 2>/dev/null | grep -iE "camera|facing|sensor|id|device" | head -n 14`),
    runCmd(`adb -s ${firstSerial} shell dumpsys media.camera 2>/dev/null | grep -iE "camera id|facing|lens|sensor|characteristic|number of cameras" | head -n 16`),
    runCmd(`adb -s ${firstSerial} shell getprop | grep -iE "camera|cam|sensor|miui.*cam|hyperos.*cam" | head -n 12`),
    runCmd(`adb -s ${firstSerial} shell grep -m1 -E "Hardware|model name|Processor" /proc/cpuinfo | cut -d: -f2`)
  ]);

  const memTotalKb = Number((memR.stdout || '').match(/MemTotal:\s*(\d+)/i)?.[1] || 0);
  const memFreeKb = Number((memR.stdout || '').match(/MemAvailable:\s*(\d+)/i)?.[1] || (memR.stdout || '').match(/MemFree:\s*(\d+)/i)?.[1] || 0);
  const totalGB = memTotalKb > 0 ? Number((memTotalKb / 1024 / 1024).toFixed(2)) : null;
  const usedGB = memTotalKb > 0 && memFreeKb > 0 ? Number(((memTotalKb - memFreeKb) / 1024 / 1024).toFixed(2)) : null;
  const usedPercent = totalGB && usedGB !== null ? Math.round((usedGB / totalGB) * 100) : null;

  const batOut = batR.stdout || '';
  const lvlMatch = batOut.match(/level:\s*(\d+)/i);
  const tempMatch = batOut.match(/temperature:\s*(\d+)/i);
  const statusMatch = batOut.match(/status:\s*(\d+)/i);
  const voltMatch = batOut.match(/voltage:\s*(\d+)/i);
  const healthMatch = batOut.match(/health:\s*(\d+)/i);
  const techMatch = batOut.match(/technology:\s*([^\n]+)/i);
  const presentMatch = batOut.match(/present:\s*(true|false)/i);

  const voltRaw = voltMatch ? Number(voltMatch[1]) : null;
  const voltage = voltRaw !== null ? (voltRaw > 100 ? `${(voltRaw / 1000).toFixed(2)} V` : `${voltRaw} V`) : 'No reportado';

  const camLines = [
    ...(camSvcR.stdout || '').split('\n'),
    ...(camDumpsysR.stdout || '').split('\n'),
    ...(camPropR.stdout || '').split('\n')
  ]
    .map((l) => l.trim())
    .filter(Boolean);

  const uniqueCams = [...new Set(camLines)].slice(0, 12);

  return {
    connected: true,
    serial: firstSerial,
    model: [brandR.stdout, modelR.stdout].filter(Boolean).join(' ') || firstSerial,
    androidVersion: verR.stdout || 'No reportado',
    sdk: sdkR.stdout || 'No reportado',
    securityPatch: secPatchR.stdout || 'No reportado',
    buildId: buildDispR.stdout || 'No reportado',
    kernel: kernelR.stdout || 'No reportado',
    procVersion: procVerR.stdout || kernelR.stdout || 'No reportado',
    unameAll: kernelR.stdout || 'No reportado',
    cpu: { brand: (cpuInfoR.stdout || '').trim() || 'ARM SoC (Android)' },
    display: (dispR.stdout || '').replace(/Physical size:\s*/i, '').trim() || 'No reportado',
    memory: { usedGB, totalGB, usedPercent },
    battery: {
      present: presentMatch ? presentMatch[1].toLowerCase() === 'true' : true,
      level: lvlMatch ? Number(lvlMatch[1]) : null,
      tempC: tempMatch ? Number((Number(tempMatch[1]) / 10).toFixed(1)) : null,
      statusCode: statusMatch ? Number(statusMatch[1]) : null,
      voltage,
      technology: techMatch ? techMatch[1].trim() : 'Li-ion / Li-po',
      healthCode: healthMatch ? Number(healthMatch[1]) : null
    },
    cameras: uniqueCams.length > 0 ? uniqueCams : ['Cámara detectada en HAL Android']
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
