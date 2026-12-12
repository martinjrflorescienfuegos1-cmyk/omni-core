const http = require('http');
const os = require('os');
const net = require('net');
const { exec } = require('child_process');

const AGENT_VERSION = '2.8.0';
const PORT = process.env.PORT || 3000;
const HOST = '127.0.0.1';

let lastRemoteAdbTarget = null;

function runCmd(cmd, timeoutMs = 6000) {
  return new Promise((resolve) => {
    exec(cmd, { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 6 }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: (stdout || '').trim(),
        stderr: (stderr || '').trim(),
        error: err ? err.message : null
      });
    });
  });
}

function runPs(psCommand, timeoutMs = 9000) {
  const encoded = Buffer.from(psCommand, 'utf16le').toString('base64');
  return runCmd(`powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`, timeoutMs);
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

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk.toString();
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        const params = new URLSearchParams(raw);
        resolve(Object.fromEntries(params.entries()));
      }
    });
    req.on('error', () => resolve({}));
  });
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
      if (totalDiff <= 0) {
        const load1 = (os.loadavg && os.loadavg()[0]) || 0;
        const cores = (os.cpus() || []).length || 1;
        return resolve(Math.max(1, Math.min(100, Math.round((load1 / cores) * 100))));
      }
      const pct = Math.round(((totalDiff - idleDiff) / totalDiff) * 100);
      resolve(Math.max(1, Math.min(100, pct)));
    }, 250);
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
    echo "VNOW=$(cat "$d/voltage_now" 2>/dev/null)"
  fi
done
`;
  const res = await runCmd(script);
  if (!res.ok || !res.stdout) {
    return {
      hasBattery: false,
      percent: null,
      voltage: 'Sin batería',
      status: 'Sin batería detectada',
      isCharging: false,
      cycleCount: 0,
      cycleNote: 'Sin batería en este equipo'
    };
  }
  const capM = res.stdout.match(/CAP=(\d+)/);
  const statM = res.stdout.match(/STAT=([^\n]+)/);
  const cycM = res.stdout.match(/CYC=(\d+)/);
  const techM = res.stdout.match(/TECH=([^\n]+)/);
  const vNowM = res.stdout.match(/VNOW=(\d+)/);
  const percent = capM ? Number(capM[1]) : null;
  const status = statM ? statM[1].trim() : '';
  const vRaw = vNowM ? Number(vNowM[1]) : null;
  const voltage = vRaw !== null ? (vRaw > 100000 ? `${(vRaw / 1000000).toFixed(2)} V` : `${(vRaw / 1000).toFixed(2)} V`) : 'No reportado';
  return {
    hasBattery: percent !== null,
    percent,
    voltage,
    status: status || 'Desconocido',
    technology: techM ? techM[1].trim() : null,
    isCharging: /charging/i.test(status) && !/discharging/i.test(status),
    cycleCount: cycM ? Number(cycM[1]) : 0,
    cycleNote: cycM ? `Ciclos reportados: ${cycM[1]}` : 'Ciclos reportados: 0'
  };
}

async function readLinuxKernelDetails() {
  const [
    cpuInfoAllR,
    tempR,
    intrR,
    disksR,
    mountsR,
    gpuR,
    procVerR,
    unameAR,
    allAddrsR
  ] = await Promise.all([
    runCmd('awk -F: "/vendor_id|model name|cpu cores/ {gsub(/^[ \\t]+/,\\\"\\\",\\$2); print \\$1\\\"=\\\"\\$2}" /proc/cpuinfo 2>/dev/null | head -n 12'),
    runCmd('for f in /sys/class/thermal/thermal_zone*/temp /sys/class/hwmon/hwmon*/temp*_input; do [ -r "$f" ] && v=$(cat "$f" 2>/dev/null) && [ -n "$v" ] && echo "$f:$v"; done'),
    runCmd('grep -E "i8042|kbd|keyboard" /proc/interrupts 2>/dev/null'),
    runCmd('lsblk -d -o NAME,MODEL,SIZE 2>/dev/null | awk "NR>1 && \\$1!~/loop|sr/ {print \\$1, \\$2, \\$3}" | head -n 4'),
    runCmd('df -h -x tmpfs -x devtmpfs -x proc -x sysfs -x cgroup2 2>/dev/null | awk "NR>1 {print \\$6 \\" (\\" \\$3 \\"/\\" \\$2 \\" - \\" \\$5 \\")\\"}" | head -n 6'),
    runCmd('lspci 2>/dev/null | grep -iE "vga|3d|display" | sed "s/^[0-9a-f:.]* //" | head -n 2'),
    runCmd('cat /proc/version 2>/dev/null'),
    runCmd('uname -a 2>/dev/null'),
    runCmd("ip -4 -o addr show scope global 2>/dev/null | awk '{print $2\"|\"$4}'")
  ]);

  let vendor = 'Intel';
  let cpuBrand = null;
  let physicalCores = null;
  if (cpuInfoAllR.ok && cpuInfoAllR.stdout) {
    cpuInfoAllR.stdout.split('\n').forEach((line) => {
      if (line.startsWith('vendor_id=')) vendor = line.replace('vendor_id=', '').trim();
      if (line.startsWith('model name=') && !cpuBrand) cpuBrand = line.replace('model name=', '').trim();
      if (line.startsWith('cpu cores=') && !physicalCores) physicalCores = Number(line.replace('cpu cores=', '').trim()) || null;
    });
  }
  if (/genuineintel/i.test(vendor)) vendor = 'Intel';
  else if (/authenticamd/i.test(vendor)) vendor = 'AMD';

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

  let iface = 'No reportado';
  let ipv4 = 'No reportado';
  let cidr = '';
  const addrLines = (allAddrsR.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const parsedAddrs = addrLines.map((l) => {
    const [ifName, c] = l.split('|');
    return { ifName, cidr: c || '', ip: (c || '').split('/')[0] || '' };
  }).filter((x) => x.ip);

  const preferred = parsedAddrs.find((x) => /^(enp|eth|wl|wlan)/i.test(x.ifName)) || parsedAddrs[0];
  if (preferred) {
    iface = preferred.ifName;
    ipv4 = preferred.ip;
    cidr = preferred.cidr;
  } else {
    const anyIfR = await runCmd("ls /sys/class/net 2>/dev/null | grep -v '^lo$' | head -n 1");
    if (anyIfR.stdout) iface = anyIfR.stdout.trim();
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
      speed = 'Wi-Fi activo';
    } else if (ipv4 !== 'No reportado') {
      speed = 'Enlace activo';
    }
  }

  const subnet = ipv4.includes('.') ? `${ipv4.split('.').slice(0, 3).join('.')}.0/24` : 'No reportado';
  const disks = disksR.stdout ? disksR.stdout.split('\n').map((s) => s.trim()).filter(Boolean) : [];
  const partitions = mountsR.stdout ? mountsR.stdout.split('\n').map((s) => s.trim()).filter(Boolean) : [];

  return {
    vendor,
    cpuBrand,
    physicalCores: physicalCores || (os.cpus() || []).length || null,
    tempC,
    thermalZones: thermalZones.length > 0 ? thermalZones : (tempC !== null ? [`CPU / Kernel: ${tempC}°C`] : []),
    keyboardInterrupts,
    disks,
    partitions,
    gpu: gpuR.stdout || 'GPU Integrada',
    procVersion: procVerR.stdout || 'No reportado',
    unameAll: unameAR.stdout || 'No reportado',
    network: { iface, ipv4, mac, speed, subnet, cidr }
  };
}

async function readWindowsDetails() {
  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1 Name, Manufacturer, NumberOfCores, NumberOfLogicalProcessors, LoadPercentage
$osInfo = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1 Caption, Version, BuildNumber
$cs = Get-CimInstance Win32_ComputerSystem | Select-Object -First 1 Manufacturer, Model, PCSystemType
$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name } | Where-Object { $_ })
$disks = @(Get-CimInstance Win32_DiskDrive | ForEach-Object { "$($_.Model) ($([math]::Round($_.Size/1GB,1)) GB)" })
$parts = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object { "$($_.DeviceID) $([math]::Round(($_.Size-$_.FreeSpace)/1GB,1))GB/$([math]::Round($_.Size/1GB,1))GB" })

$bats = @(Get-CimInstance Win32_Battery)
if ($bats.Count -eq 0) {
  $bats = @(Get-WmiObject Win32_Battery)
}
$wmiBatStatusAll = @(Get-CimInstance -Namespace root\\wmi -ClassName BatteryStatus)
$wmiBatStatus = if ($wmiBatStatusAll.Count -gt 0) { $wmiBatStatusAll[0] } else { $null }
$wmiBatFullAll = @(Get-CimInstance -Namespace root\\wmi -ClassName BatteryFullChargedCapacity)
$wmiBatFull = if ($wmiBatFullAll.Count -gt 0) { $wmiBatFullAll[0] } else { $null }
$pnpBat = @(Get-CimInstance Win32_PnPEntity | Where-Object {
  ($_.Name -match 'Battery|Bater[ií]a' -and $_.Name -notmatch 'AC Adapter|Adaptador de CA') -or
  ($_.PNPClass -eq 'Battery')
})

$hasBatDevice = ($bats.Count -gt 0) -or ($wmiBatStatusAll.Count -gt 0) -or ($pnpBat.Count -gt 0) -or ($cs -and ([int]$cs.PCSystemType -eq 2 -or [int]$cs.PCSystemType -eq 8))

$batObj = if ($hasBatDevice) {
  $b = if ($bats.Count -gt 0) { $bats[0] } else { $null }
  $pct = $null
  if ($b -and $null -ne $b.EstimatedChargeRemaining -and [int]$b.EstimatedChargeRemaining -ge 0 -and [int]$b.EstimatedChargeRemaining -le 100) {
    $pct = [int]$b.EstimatedChargeRemaining
  } elseif ($wmiBatStatus -and $wmiBatFull -and [double]$wmiBatFull.FullChargedCapacity -gt 0) {
    $pct = [Math]::Min(100, [Math]::Max(0, [Math]::Round(([double]$wmiBatStatus.RemainingCapacity / [double]$wmiBatFull.FullChargedCapacity) * 100)))
  } elseif ($wmiBatStatus -and $null -ne $wmiBatStatus.RemainingCapacity -and [double]$wmiBatStatus.RemainingCapacity -gt 0) {
    $pct = 100
  }

  $volt = "ACPI Windows"
  if ($b -and $b.DesignVoltage -and [double]$b.DesignVoltage -gt 0) {
    $vVal = [double]$b.DesignVoltage
    $volt = if ($vVal -gt 100) { "$([math]::Round($vVal/1000,2)) V" } else { "$([math]::Round($vVal,2)) V" }
  } elseif ($wmiBatStatus -and $wmiBatStatus.Voltage -and [double]$wmiBatStatus.Voltage -gt 0) {
    $vVal = [double]$wmiBatStatus.Voltage
    $volt = if ($vVal -gt 100) { "$([math]::Round($vVal/1000,2)) V" } else { "$([math]::Round($vVal,2)) V" }
  }

  $chg = ($b -and [int]$b.BatteryStatus -eq 2) -or ($wmiBatStatus -and [bool]$wmiBatStatus.Charging)
  $statusTxt = if ($chg) { "Cargando" } elseif ($b -and [int]$b.BatteryStatus -eq 1) { "Descargando" } else { "Batería presente" }

  @{
    hasBattery = $true
    percent = $pct
    voltage = $volt
    status = $statusTxt
    isCharging = [bool]$chg
    cycleCount = 0
    cycleNote = "Batería detectada en Windows"
  }
} else {
  @{
    hasBattery = $false
    percent = $null
    voltage = "Sin batería"
    status = "Sin batería"
    isCharging = $false
    cycleCount = 0
    cycleNote = "Sin batería en este equipo"
  }
}

$tz = Get-CimInstance -Namespace root\\wmi -ClassName MSAcpi_ThermalZoneTemperature | Select-Object -First 1
$tempC = if ($tz -and $tz.CurrentTemperature) { [math]::Round(([double]$tz.CurrentTemperature / 10) - 273.15, 1) } else { $null }

$netAdap = Get-CimInstance Win32_NetworkAdapterConfiguration | Where-Object { $_.IPEnabled -eq $true } | Select-Object -First 1
$ip = if ($netAdap -and $netAdap.IPAddress) { ($netAdap.IPAddress | Where-Object { $_ -match '^\\d+\\.\\d+\\.\\d+\\.\\d+$' } | Select-Object -First 1) } else { "No reportado" }
$mac = if ($netAdap -and $netAdap.MACAddress) { $netAdap.MACAddress.ToUpper() } else { "No reportada" }
$iface = if ($netAdap -and $netAdap.Description) { $netAdap.Description } else { "No reportado" }

$out = @{
  cpuName = if ($cpu -and $cpu.Name) { $cpu.Name.Trim() } else { $null }
  vendor = if ($cpu -and $cpu.Manufacturer) { $cpu.Manufacturer.Trim() } else { "Windows" }
  cores = if ($cpu -and $cpu.NumberOfLogicalProcessors) { [int]$cpu.NumberOfLogicalProcessors } else { $null }
  physicalCores = if ($cpu -and $cpu.NumberOfCores) { [int]$cpu.NumberOfCores } else { $null }
  loadPercent = if ($cpu -and $null -ne $cpu.LoadPercentage) { [int]$cpu.LoadPercentage } else { $null }
  tempC = $tempC
  osCaption = if ($osInfo -and $osInfo.Caption) { "$($osInfo.Caption) ($($osInfo.Version))" } else { "Windows" }
  gpu = if ($gpus.Count -gt 0) { ($gpus -join " | ") } else { "No reportado" }
  disks = $disks
  partitions = $parts
  battery = $batObj
  network = @{
    iface = $iface
    ipv4 = if ($ip) { $ip } else { "No reportado" }
    mac = $mac
    speed = "Adaptador Windows"
    subnet = if ($ip -match '^(\\d+\\.\\d+\\.\\d+)\\.') { "$($matches[1]).0/24" } else { "No reportado" }
  }
}
$out | ConvertTo-Json -Compress -Depth 4
`;
  const res = await runPs(psScript, 9500);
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
  const usedGB = Number((usedMem / 1024 ** 3).toFixed(2));
  const totalGB = Number((totalMem / 1024 ** 3).toFixed(2));
  const usedPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : null;

  const cpus = os.cpus() || [];
  let brand = cpus[0]?.model || 'Procesador x86/ARM';
  let cores = cpus.length || null;
  let physicalCores = cores;
  let vendor = process.platform === 'win32' ? 'Windows' : 'Intel';
  let tempC = null;
  const loadPercent = await getCpuLoadPercent();

  let battery = { hasBattery: false, percent: null, voltage: 'Sin batería', isCharging: false, cycleCount: 0, cycleNote: 'Sin batería' };
  let network = { iface: 'No reportado', ipv4: 'No reportado', mac: 'No reportada', speed: 'No reportada', subnet: 'No reportado' };
  let hardware = { gpu: 'No reportado', mainDisk: 'No reportado', disks: [], partitions: [], thermalZones: [], keyboardInterrupts: 0 };
  let systemExtra = {
    distro: process.platform === 'win32' ? 'Windows' : 'Linux / Arch',
    procVersion: os.release(),
    unameAll: `${process.platform} ${os.release()} ${os.arch}`
  };

  if (process.platform === 'linux') {
    const [bat, lx] = await Promise.all([readLinuxBattery(), readLinuxKernelDetails()]);
    battery = bat;
    if (lx.cpuBrand) brand = lx.cpuBrand;
    if (lx.vendor) vendor = lx.vendor;
    if (lx.physicalCores) physicalCores = lx.physicalCores;
    if (lx.tempC !== null) tempC = lx.tempC;
    network = lx.network;
    systemExtra = { distro: 'Linux / Arch', procVersion: lx.procVersion, unameAll: lx.unameAll };
    hardware = {
      gpu: lx.gpu,
      mainDisk: lx.disks[0] || 'No reportado',
      disks: lx.disks,
      partitions: lx.partitions,
      thermalZones: lx.thermalZones,
      keyboardInterrupts: lx.keyboardInterrupts
    };
  } else if (process.platform === 'win32') {
    const win = await readWindowsDetails();
    if (win) {
      if (win.cpuName) brand = win.cpuName;
      if (win.vendor) vendor = win.vendor;
      if (win.cores) cores = win.cores;
      if (win.physicalCores) physicalCores = win.physicalCores;
      if (typeof win.loadPercent === 'number' && win.loadPercent >= 0) loadPercent = win.loadPercent;
      if (typeof win.tempC === 'number' && win.tempC > 0 && win.tempC < 125) tempC = win.tempC;
      if (win.battery) battery = win.battery;
      if (win.network) network = win.network;
      systemExtra = {
        distro: win.osCaption || 'Windows',
        procVersion: `Windows NT ${os.release()}`,
        unameAll: `${win.osCaption || 'Windows'} (${os.arch})`
      };
      hardware = {
        gpu: win.gpu || 'No reportado',
        mainDisk: (win.disks && win.disks[0]) || 'No reportado',
        disks: win.disks || [],
        partitions: win.partitions || [],
        thermalZones: tempC !== null ? [`ACPI Thermal: ${tempC}°C`] : [],
        keyboardInterrupts: 0
      };
    }
  }

  return {
    agentVersion: AGENT_VERSION,
    name: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpu: { brand, vendor, cores, physicalCores, tempC, loadPercent },
    memory: { usedGB, totalGB, usedPercent },
    battery,
    network,
    hardware,
    os: {
      distro: systemExtra.distro,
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
  if (v === '045e' || /xbox|x-box|microsoft.*controller|xinput/i.test(lower)) return 'Xbox';
  if (v === '054c' || /playstation|dualshock|dualsense|ps4|ps5|sony.*controller|wireless controller/i.test(lower)) return 'PlayStation';
  if (v === '057e' || /joy-?con|pro controller|nintendo/i.test(lower)) return 'Nintendo Switch';
  return 'Mando Externo';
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
  return /js\d+/i.test(handlers || '') || /joy-?con|pro controller|gamepad|controller|xbox|dualshock|dualsense|playstation|wireless controller|xinput/i.test(lower);
}

async function scanLinuxInputs() {
  if (process.platform === 'win32') {
    const psUsb = await runPs(`
$ErrorActionPreference = 'SilentlyContinue'
$devs = @(Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match 'VID_[0-9A-F]{4}' -or $_.Class -in @('HIDClass','XboxComposite','Bluetooth') })
$list = @()
foreach ($d in $devs) {
  $vid = ''
  $pid = ''
  if ($d.InstanceId -match 'VID_([0-9A-F]{4})') { $vid = $matches[1].ToLower() }
  if ($d.InstanceId -match 'PID_([0-9A-F]{4})') { $pid = $matches[1].ToLower() }
  if ($vid -or ($d.FriendlyName -match 'Xbox|PlayStation|DualSense|DualShock|Wireless Controller|Joy-Con|Pro Controller|Gamepad|Controller')) {
    $list += @{ vid = $vid; pid = $pid; label = ($d.FriendlyName -or $d.Name); cls = $d.Class; id = $d.InstanceId }
  }
}
$list | ConvertTo-Json -Compress
`, 6500);
    const usb = [];
    const bluetoothDevices = [];
    const controllers = [];
    if (psUsb.ok && psUsb.stdout) {
      try {
        const parsed = JSON.parse(psUsb.stdout);
        const arr = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
        const seen = new Set();
        arr.forEach((u) => {
          const label = String(u.label || '').trim();
          if (!label) return;
          const key = `${u.vid}:${u.pid}:${label}`;
          if (seen.has(key)) return;
          seen.add(key);

          const brand = classifyControllerBrand(label, u.vid, u.pid);
          const isSwitchConsoleUsb = u.vid === '057e' && !/joy-?con|pro controller/i.test(label);
          const category = isSwitchConsoleUsb ? 'switch' : (brand === 'Xbox' || brand === 'PlayStation' ? 'console-controller' : 'usb');

          if (u.vid) {
            usb.push({ vid: u.vid, pid: u.pid || '', label, category, brand });
          }
          if (/BTHENUM|BLUETOOTH/i.test(u.id || '') || u.cls === 'Bluetooth') {
            bluetoothDevices.push({ mac: u.id || 'BT', name: label, connected: true, brand });
          }
          if (isRealGameController(label, '', u.vid)) {
            controllers.push({ name: label, handlers: u.cls || 'Windows HID', transport: 'Windows PnP', brand });
          }
        });
      } catch (_) {}
    }
    const switchDetected = usb.some((u) => u.category === 'switch');
    const consoleControllers = [
      ...usb
        .filter((u) => u.brand === 'Xbox' || u.brand === 'PlayStation' || u.category === 'console-controller')
        .map((u) => ({ name: u.label, brand: u.brand, vid: u.vid, pid: u.pid, source: 'USB / HID Windows' })),
      ...controllers
        .filter((c) => c.brand === 'Xbox' || c.brand === 'PlayStation' || c.brand === 'Nintendo Switch')
        .map((c) => ({ name: c.name, brand: c.brand, source: c.transport }))
    ];
    return { agentVersion: AGENT_VERSION, usb, adbDevices: [], bluetoothDevices, controllers, consoleControllers, switchDetected };
  }

  if (process.platform !== 'linux') {
    return { agentVersion: AGENT_VERSION, usb: [], adbDevices: [], bluetoothDevices: [], controllers: [], consoleControllers: [], switchDetected: false };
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
      const isSwitchConsoleUsb = vid === '057e' && !/joy-?con|pro controller/i.test(label);
      const category = isSwitchConsoleUsb ? 'switch' : (brand === 'Xbox' || brand === 'PlayStation' ? 'console-controller' : 'usb');
      usb.push({ vid, pid, label, category, brand });
    });
  }

  const switchDetected = usb.some((u) => u.category === 'switch');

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
      .filter((u) => u.brand === 'Xbox' || u.brand === 'PlayStation' || u.category === 'console-controller')
      .map((u) => ({ name: u.label, brand: u.brand, vid: u.vid, pid: u.pid, source: 'USB' })),
    ...controllers
      .filter((c) => c.brand === 'Xbox' || c.brand === 'PlayStation' || /js\d+/i.test(c.handlers || ''))
      .map((c) => ({ name: c.name, brand: c.brand, handlers: c.handlers, source: 'Linux Input' }))
  ];

  return { agentVersion: AGENT_VERSION, usb, adbDevices, bluetoothDevices, controllers, consoleControllers, switchDetected };
}

function parseValidPorts(rawTokens = []) {
  const ports = new Set();
  rawTokens.forEach((tok) => {
    const str = String(tok || '').trim();
    const m = str.match(/:(\d{1,5})$/);
    if (!m) return;
    const p = Number(m[1]);
    if (Number.isInteger(p) && p >= 1 && p <= 65535) {
      ports.add(p);
    }
  });
  return Array.from(ports).sort((a, b) => a - b);
}

function probeTcpPort(ip, port, timeoutMs = 250) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let done = false;
    const finish = (open) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch (_) {}
      resolve(open ? port : null);
    };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
    sock.connect(port, ip);
  });
}

async function scanLocalNetworkAndPorts() {
  const pc = await getPcSummary();
  const netInfo = pc.network || {};
  const arpRes = await runCmd(process.platform === 'win32' ? 'arp -a' : 'ip neigh show || arp -an');
  const hosts = [];
  const seen = new Set();

  if (arpRes.ok && arpRes.stdout) {
    arpRes.stdout.split('\n').forEach((line) => {
      const ipMatch = line.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
      if (!ipMatch) return;
      const ip = ipMatch[1];
      const octets = ip.split('.').map(Number);
      if (octets.some((o) => o < 0 || o > 255)) return;
      if (seen.has(ip)) return;
      seen.add(ip);
      const macMatch = line.match(/([0-9a-f]{2}(?:[:-][0-9a-f]{2}){5})/i);
      const stateMatch = line.match(/\b(REACHABLE|STALE|DELAY|PROBE|PERMANENT)\b/i);
      hosts.push({
        ip,
        mac: macMatch ? macMatch[1].toUpperCase().replace(/-/g, ':') : 'No reportada',
        hostname: stateMatch ? stateMatch[1] : 'Host local',
        roleLabel: ip === netInfo.ipv4 ? 'Esta PC' : 'Equipo en LAN',
        openPorts: [],
        canAdbConnect: true
      });
    });
  }

  if (netInfo.ipv4 && netInfo.ipv4 !== 'No reportado' && !seen.has(netInfo.ipv4)) {
    hosts.unshift({
      ip: netInfo.ipv4,
      mac: netInfo.mac || 'No reportada',
      hostname: os.hostname(),
      roleLabel: 'Esta PC',
      openPorts: [],
      canAdbConnect: true
    });
  }

  const ssRes = await runCmd(process.platform === 'win32' ? 'netstat -ano -p TCP' : 'ss -tlnH 2>/dev/null');
  const tokens = [];
  if (ssRes.ok && ssRes.stdout) {
    ssRes.stdout.split('\n').forEach((line) => {
      line.trim().split(/\s+/).forEach((part) => {
        if (/:\d{1,5}$/.test(part)) tokens.push(part);
      });
    });
  }
  const listeningPorts = parseValidPorts(tokens);

  const commonPorts = [22, 80, 443, 3000, 5555, 8080];
  for (const h of hosts.slice(0, 8)) {
    if (h.roleLabel === 'Esta PC' && listeningPorts.length > 0) {
      h.openPorts = listeningPorts.slice(0, 12);
    } else {
      const checked = await Promise.all(commonPorts.map((p) => probeTcpPort(h.ip, p, 220)));
      h.openPorts = checked.filter((p) => typeof p === 'number');
    }
  }

  return {
    ok: true,
    agentVersion: AGENT_VERSION,
    iface: netInfo.iface || 'No reportado',
    mac: netInfo.mac || 'No reportada',
    speed: netInfo.speed || 'No reportada',
    localIp: netInfo.ipv4 || 'No reportado',
    subnet: netInfo.subnet || 'No reportado',
    hosts
  };
}

async function connectAndInspectTvOrAdb(rawIp, rawPort = 5555) {
  const ip = String(rawIp || '').trim();
  const port = Number(rawPort || 5555) || 5555;
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) {
    return { ok: false, connected: false, error: 'Dirección IP inválida' };
  }
  const target = `${ip}:${port}`;
  lastRemoteAdbTarget = target;

  const connRes = await runCmd(`adb connect ${target}`, 5500);
  const devListRes = await runCmd('adb devices', 4000);
  const isOnline = (devListRes.stdout || '').includes(`${target}\tdevice`) || /connected to/i.test(`${connRes.stdout} ${connRes.stderr}`);

  if (!isOnline) {
    return {
      ok: false,
      connected: false,
      target,
      ip,
      port,
      message: connRes.stdout || connRes.stderr || 'No se pudo conectar por ADB (verifica que Depuración ADB esté activa en el equipo y autorices la llave en pantalla)'
    };
  }

  const [
    modelR,
    brandR,
    manufR,
    verR,
    sdkR,
    charR,
    sizeR,
    memR,
    propR
  ] = await Promise.all([
    runCmd(`adb -s ${target} shell getprop ro.product.model`),
    runCmd(`adb -s ${target} shell getprop ro.product.brand`),
    runCmd(`adb -s ${target} shell getprop ro.product.manufacturer`),
    runCmd(`adb -s ${target} shell getprop ro.build.version.release`),
    runCmd(`adb -s ${target} shell getprop ro.build.version.sdk`),
    runCmd(`adb -s ${target} shell getprop ro.build.characteristics`),
    runCmd(`adb -s ${target} shell wm size`),
    runCmd(`adb -s ${target} shell cat /proc/meminfo | head -n 2`),
    runCmd(`adb -s ${target} shell getprop ro.product.name`)
  ]);

  const brand = (brandR.stdout || '').trim();
  const manuf = (manufR.stdout || '').trim();
  const model = (modelR.stdout || '').trim();
  const chars = (charR.stdout || '').trim();
  const isFireTv = /amazon|fire|aft/i.test(`${brand} ${manuf} ${model} ${propR.stdout}`);
  const deviceType = isFireTv ? 'Amazon Fire TV / Fire TV Stick' : (/tv|leanback/i.test(`${chars} ${model}`) ? 'Smart TV / Android TV' : 'Dispositivo ADB en Red');

  const memTotalKb = Number((memR.stdout || '').match(/MemTotal:\s*(\d+)/i)?.[1] || 0);
  const totalRamGB = memTotalKb > 0 ? `${(memTotalKb / 1024 / 1024).toFixed(2)} GB` : 'No reportada';
  const resolution = (sizeR.stdout || '').replace(/Physical size:\s*/i, '').trim() || 'No reportada';

  return {
    ok: true,
    connected: true,
    target,
    ip,
    port,
    deviceType,
    isFireTv,
    brand: brand || manuf || 'Desconocida',
    manufacturer: manuf || brand || 'Desconocido',
    model: model || target,
    osVersion: isFireTv ? `Fire OS / Android ${verR.stdout || ''}`.trim() : `Android ${verR.stdout || 'No reportado'}`,
    sdk: sdkR.stdout || 'No reportado',
    resolution,
    totalRam: totalRamGB,
    characteristics: chars || (isFireTv ? 'Fire TV / Streaming' : 'TV / Media')
  };
}

async function inspectAdbDevice() {
  const devRes = await runCmd('adb devices');
  const lines = (devRes.stdout || '').split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2 && p[1] === 'device');
  const usbOrFirst = lines.find((p) => !/^\d+\.\d+\.\d+\.\d+:\d+$/.test(p[0]))?.[0] || lines[0]?.[0];

  if (!usbOrFirst) {
    return { connected: false, error: 'Sin dispositivo ADB conectado' };
  }

  const [
    modelR,
    brandR,
    verR,
    sdkR,
    secPatchR,
    buildDispR,
    kernelRelR,
    kernelFullR,
    procVerR,
    memR,
    batR,
    dispR,
    camProxyR,
    camSvcR,
    camDumpsysR,
    camPropR,
    cpuInfoR
  ] = await Promise.all([
    runCmd(`adb -s ${usbOrFirst} shell getprop ro.product.model`),
    runCmd(`adb -s ${usbOrFirst} shell getprop ro.product.brand`),
    runCmd(`adb -s ${usbOrFirst} shell getprop ro.build.version.release`),
    runCmd(`adb -s ${usbOrFirst} shell getprop ro.build.version.sdk`),
    runCmd(`adb -s ${usbOrFirst} shell getprop ro.build.version.security_patch`),
    runCmd(`adb -s ${usbOrFirst} shell getprop ro.build.display.id`),
    runCmd(`adb -s ${usbOrFirst} shell uname -r`),
    runCmd(`adb -s ${usbOrFirst} shell uname -a`),
    runCmd(`adb -s ${usbOrFirst} shell cat /proc/version`),
    runCmd(`adb -s ${usbOrFirst} shell cat /proc/meminfo | head -n 3`),
    runCmd(`adb -s ${usbOrFirst} shell dumpsys battery`),
    runCmd(`adb -s ${usbOrFirst} shell wm size`),
    runCmd(`adb -s ${usbOrFirst} shell dumpsys media.camera.proxy 2>/dev/null | grep -iE "camera|facing|package|id|device" | head -n 14`),
    runCmd(`adb -s ${usbOrFirst} shell dumpsys camera.service 2>/dev/null | grep -iE "camera|facing|sensor|id|device|size|mp|megapixel" | head -n 16`),
    runCmd(`adb -s ${usbOrFirst} shell dumpsys media.camera 2>/dev/null | grep -iE "camera id|facing|lens|sensor|characteristic|number of cameras|size|fps" | head -n 18`),
    runCmd(`adb -s ${usbOrFirst} shell getprop | grep -iE "camera|cam|sensor|miui.*cam|hyperos.*cam|qti.*cam|vendor.camera" | head -n 16`),
    runCmd(`adb -s ${usbOrFirst} shell grep -m1 -E "Hardware|model name|Processor" /proc/cpuinfo | cut -d: -f2`)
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
    ...(camProxyR.stdout || '').split('\n'),
    ...(camSvcR.stdout || '').split('\n'),
    ...(camDumpsysR.stdout || '').split('\n'),
    ...(camPropR.stdout || '').split('\n')
  ]
    .map((l) => l.trim())
    .filter(Boolean);

  const uniqueCams = [...new Set(camLines)].slice(0, 14);
  const kernelStr = kernelFullR.stdout || procVerR.stdout || kernelRelR.stdout || 'No reportado';

  return {
    connected: true,
    serial: usbOrFirst,
    model: [brandR.stdout, modelR.stdout].filter(Boolean).join(' ') || usbOrFirst,
    androidVersion: verR.stdout || 'No reportado',
    sdk: sdkR.stdout || 'No reportado',
    securityPatch: secPatchR.stdout || 'No reportado',
    buildId: buildDispR.stdout || 'No reportado',
    kernel: kernelStr,
    kernelRelease: kernelRelR.stdout || 'No reportado',
    procVersion: procVerR.stdout || kernelStr,
    unameAll: kernelFullR.stdout || kernelStr,
    cpu: { brand: (cpuInfoR.stdout || '').trim() || 'ARM SoC (Android)' },
    display: (dispR.stdout || '').replace(/Physical size:\s*/i, '').trim() || 'No reportado',
    memory: { usedGB, totalGB, usedPercent },
    battery: {
      present: presentMatch ? presentMatch[1].toLowerCase() === 'true' : true,
      level: lvlMatch ? Number(lvlMatch[1]) : null,
      tempC: tempMatch ? Number((Number(tempMatch[1]) / 10).toFixed(1)) : null,
      statusCode: statusMatch ? Number(statusMatch[1]) : null,
      voltage,
      voltageMv: voltRaw,
      technology: techMatch ? techMatch[1].trim() : 'Li-ion / Li-po',
      healthCode: healthMatch ? Number(healthMatch[1]) : null
    },
    cameras: uniqueCams.length > 0 ? uniqueCams : ['Cámara detectada en HAL Android']
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  const parsedUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const urlPath = parsedUrl.pathname;

  if (urlPath === '/api/health') {
    return sendJson(res, 200, {
      online: true,
      agentVersion: AGENT_VERSION,
      hostname: os.hostname(),
      platform: process.platform,
      arch: process.arch,
      port: PORT
    });
  }
  if (urlPath === '/api/pc') {
    const data = await getPcSummary();
    return sendJson(res, 200, { ok: true, agentVersion: AGENT_VERSION, data });
  }
  if (urlPath === '/api/scan' || urlPath === '/api/controllers/live') {
    const scanned = await scanLinuxInputs();
    return sendJson(res, 200, { ok: true, ...scanned });
  }
  if (urlPath === '/api/network/scan') {
    const netData = await scanLocalNetworkAndPorts();
    return sendJson(res, 200, netData);
  }
  if (urlPath === '/api/adb/connect' || urlPath === '/api/tv/connect' || urlPath === '/api/network/adb-connect') {
    const body = await readJsonBody(req);
    const ip = body.ip || parsedUrl.searchParams.get('ip') || '';
    const port = body.port || parsedUrl.searchParams.get('port') || 5555;
    const result = await connectAndInspectTvOrAdb(ip, port);
    return sendJson(res, result.ok ? 200 : 400, result);
  }
  if (urlPath === '/api/tv/info' || urlPath === '/api/adb/tv') {
    const target = lastRemoteAdbTarget;
    if (!target) return sendJson(res, 200, { ok: true, connected: false });
    const [ip, port] = target.split(':');
    const result = await connectAndInspectTvOrAdb(ip, port || 5555);
    return sendJson(res, 200, result);
  }
  if (urlPath === '/api/adb/inspect') {
    const device = await inspectAdbDevice();
    return sendJson(res, 200, { ok: true, device });
  }

  return sendJson(res, 404, { ok: false, error: 'Endpoint no encontrado en el agente' });
});

server.listen(PORT, HOST, () => {
  console.log(`OMNI-CORE Agente v${AGENT_VERSION} corriendo en http://${HOST}:${PORT}`);
});
