const http = require('http');
const os = require('os');
const { exec } = require('child_process');

const PORT = process.env.PORT || 3000;
const HOST = '127.0.0.1';

function runCmd(cmd, timeoutMs = 2500) {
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
      const category = vid === '057e' ? 'switch' : 'usb';
      usb.push({ vid, pid, label, category });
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
        bluetoothDevices.push({ mac: m[1], name: m[2].trim(), connected: false });
      }
    });
  }

  const controllers = [];
  if (inputRes.ok && inputRes.stdout) {
    const blocks = inputRes.stdout.split(/\n(?=N: Name=)/);
    blocks.forEach((b) => {
      const nameMatch = b.match(/N: Name="([^"]+)"/);
      const handlerMatch = b.match(/H: Handlers=(.+)/);
      if (nameMatch && handlerMatch && /js\d+|event\d+/i.test(handlerMatch[1])) {
        controllers.push({
          name: nameMatch[1],
          handlers: handlerMatch[1].trim(),
          transport: 'Linux Input'
        });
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

  const cpus = os.cpus() || [];
  let tempC = null;

  if (process.platform === 'linux') {
    const tRes = await runCmd('cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null | head -n 1');
    if (tRes.ok && tRes.stdout) {
      const raw = Number(tRes.stdout.trim());
      if (!Number.isNaN(raw)) tempC = raw > 1000 ? Number((raw / 1000).toFixed(1)) : raw;
    }
  }

  return {
    name: os.hostname(),
    platform: process.platform,
    arch: process.arch,
    cpu: {
      brand: cpus[0]?.model || 'No reportado',
      cores: cpus.length,
      tempC
    },
    memory: {
      usedGB,
      totalGB,
      usedPercent
    },
    os: {
      distro: process.platform,
      release: os.release(),
      kernel: os.release()
    }
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    return sendJson(res, 200, { ok: true });
  }

  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/health') {
    return sendJson(res, 200, {
      online: true,
      hostname: os.hostname(),
      platform: process.platform,
      arch: process.arch,
      port: PORT
    });
  }

  if (urlPath === '/api/pc') {
    const data = await getPcSummary();
    return sendJson(res, 200, { ok: true, data });
  }

  if (urlPath === '/api/scan') {
    const scanned = await scanLinuxInputs();
    return sendJson(res, 200, { ok: true, ...scanned });
  }

  return sendJson(res, 404, { ok: false, error: 'Endpoint no encontrado en el agente' });
});

server.listen(PORT, HOST, () => {
  console.log(`OMNI-CORE Agente corriendo en http://${HOST}:${PORT}`);
});
