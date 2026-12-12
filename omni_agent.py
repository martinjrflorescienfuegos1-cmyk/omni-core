import os
import time
import json
import socket
import asyncio
import threading
import subprocess
import platform
from multiprocessing import Process, cpu_count
from flask import Flask, jsonify, request
from flask_cors import CORS

try:
    import psutil
except ImportError:
    psutil = None

try:
    import websockets
except ImportError:
    websockets = None

VERSION = "2.8.0"
app = Flask(__name__)
CORS(app)

stress_running = False
ws_clients = set()

SPECIAL_EDITIONS = {
    "054c:0ce6": {"name": "DualSense Wireless Controller", "edition": "Estándar / Edición Especial"},
    "054c:0df2": {"name": "DualSense Edge Wireless Controller", "edition": "Edición Pro / Edge"},
    "054c:09cc": {"name": "DualShock 4 (V2)", "edition": "Estándar / Edición Limitada"},
    "054c:05c4": {"name": "DualShock 4 (V1)", "edition": "Primera Generación"},
    "045e:0b12": {"name": "Xbox Series X|S Controller", "edition": "Estándar / Carbon Black / Robot White"},
    "045e:0b13": {"name": "Xbox Series X|S Controller (Bluetooth)", "edition": "Edición Inalámbrica / Especial"},
    "045e:0b00": {"name": "Xbox Elite Wireless Controller Series 2", "edition": "Edición Elite Series 2"},
    "045e:02e3": {"name": "Xbox One Elite Wireless Controller", "edition": "Edición Elite Series 1"},
    "045e:02ea": {"name": "Xbox One S Controller", "edition": "Estándar / Edición Especial"},
    "057e:2006": {"name": "Nintendo Switch Joy-Con (L)", "edition": "Oficial Nintendo"},
    "057e:2007": {"name": "Nintendo Switch Joy-Con (R)", "edition": "Oficial Nintendo"},
    "057e:2009": {"name": "Nintendo Switch Pro Controller", "edition": "Pro Controller Oficial"}
}

def cpu_worker(duration):
    end_time = time.time() + duration
    while time.time() < end_time:
        _ = 987654321 * 987654321

def get_cpu_temp():
    if not psutil or not hasattr(psutil, "sensors_temperatures"):
        return "N/A"
    temps = psutil.sensors_temperatures()
    if not temps:
        return "N/A"
    for name in ["coretemp", "acpitz", "k10temp", "cpu_thermal"]:
        if name in temps and temps[name]:
            return f"{int(temps[name][0].current)}°C"
    for entries in temps.values():
        if entries:
            return f"{int(entries[0].current)}°C"
    return "N/A"

def detect_gamepads():
    detected = []
    system = platform.system()
    if system == "Linux":
        try:
            out = subprocess.check_output(["lsusb"], text=True)
            for line in out.splitlines():
                parts = line.split()
                if len(parts) >= 6:
                    vid_pid = parts[5].lower()
                    if vid_pid in SPECIAL_EDITIONS:
                        info = SPECIAL_EDITIONS[vid_pid]
                        brand = "PlayStation" if vid_pid.startswith("054c") else ("Xbox" if vid_pid.startswith("045e") else "Nintendo")
                        detected.append({
                            "brand": brand,
                            "model": info["name"],
                            "edition": info["edition"],
                            "id": vid_pid,
                            "connection": "USB"
                        })
        except Exception:
            pass
        if os.path.exists("/sys/bus/hid/devices"):
            for dev in os.listdir("/sys/bus/hid/devices"):
                parts = dev.split(":")
                if len(parts) >= 3:
                    vid = parts[1].lower().lstrip("0").zfill(4)
                    pid = parts[2].split(".")[0].lower().lstrip("0").zfill(4)
                    vid_pid = f"{vid}:{pid}"
                    if vid_pid in SPECIAL_EDITIONS and not any(d["id"] == vid_pid for d in detected):
                        info = SPECIAL_EDITIONS[vid_pid]
                        brand = "PlayStation" if vid == "054c" else ("Xbox" if vid == "045e" else "Nintendo")
                        detected.append({
                            "brand": brand,
                            "model": info["name"],
                            "edition": info["edition"],
                            "id": vid_pid,
                            "connection": "Bluetooth / HID"
                        })
    elif system == "Windows":
        try:
            cmd = 'powershell -Command "Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match \'VID_\' } | Select-Object Name, InstanceId | ConvertTo-Json"'
            out = subprocess.check_output(cmd, shell=True, text=True)
            devices = json.loads(out) if out.strip() else []
            if isinstance(devices, dict):
                devices = [devices]
            for d in devices:
                inst = d.get("InstanceId", "").lower()
                for vp, info in SPECIAL_EDITIONS.items():
                    v, p = vp.split(":")
                    if f"vid_{v}" in inst and f"pid_{p}" in inst:
                        brand = "PlayStation" if v == "054c" else ("Xbox" if v == "045e" else "Nintendo")
                        if not any(x["id"] == vp for x in detected):
                            detected.append({
                                "brand": brand,
                                "model": info["name"],
                                "edition": info["edition"],
                                "id": vp,
                                "connection": "USB / Bluetooth"
                            })
        except Exception:
            pass
    return detected

@app.route("/health", methods=["GET"])
def health():
    cpu_pct = psutil.cpu_percent(interval=0.1) if psutil else 0
    ram = psutil.virtual_memory() if psutil else None
    bat = psutil.sensors_battery() if (psutil and hasattr(psutil, "sensors_battery")) else None
    return jsonify({
        "status": "online",
        "version": VERSION,
        "os": f"{platform.system()} {platform.release()}",
        "hostname": socket.gethostname(),
        "cpu_usage": cpu_pct,
        "cpu_cores": cpu_count(),
        "cpu_temp": get_cpu_temp(),
        "ram_percent": ram.percent if ram else 0,
        "ram_used": round(ram.used / (1024**3), 2) if ram else 0,
        "ram_total": round(ram.total / (1024**3), 2) if ram else 0,
        "battery_percent": int(bat.percent) if bat else 100,
        "battery_charging": bat.power_plugged if bat else True,
        "gamepads": detect_gamepads()
    })

@app.route("/version", methods=["GET"])
def version():
    return jsonify({"version": VERSION})

@app.route("/stress", methods=["POST"])
def stress_test():
    global stress_running
    if stress_running:
        return jsonify({"status": "busy", "message": "Prueba ya en ejecución"}), 400
    data = request.get_json(silent=True) or {}
    duration = int(data.get("duration", 10))
    stress_running = True

    def run_stress():
        global stress_running
        cores = cpu_count()
        procs = [Process(target=cpu_worker, args=(duration,)) for _ in range(cores)]
        for p in procs:
            p.start()
        for p in procs:
            p.join()
        stress_running = False

    threading.Thread(target=run_stress, daemon=True).start()
    return jsonify({
        "status": "started",
        "cores": cpu_count(),
        "duration": duration,
        "message": f"Estrés iniciado en {cpu_count()} núcleos por {duration}s"
    })

@app.route("/adb/connect", methods=["POST"])
def adb_connect():
    data = request.get_json(silent=True) or {}
    ip = data.get("ip", "").strip()
    port = str(data.get("port", "5555")).strip()
    if not ip:
        return jsonify({"success": False, "message": "IP no proporcionada"}), 400
    target = f"{ip}:{port}"
    try:
        res = subprocess.check_output(["adb", "connect", target], stderr=subprocess.STDOUT, text=True, timeout=5)
        success = "connected to" in res.lower() or "already connected" in res.lower()
        return jsonify({"success": success, "message": res.strip()})
    except FileNotFoundError:
        return jsonify({"success": False, "message": "ADB no está instalado en el sistema"}), 500
    except Exception as e:
        return jsonify({"success": False, "message": str(e)}), 500

@app.route("/scan", methods=["GET"])
def scan_network():
    local_ip = "127.0.0.1"
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        local_ip = s.getsockname()[0]
        s.close()
    except Exception:
        pass
    prefix = ".".join(local_ip.split(".")[:-1])
    found = []

    def check_host(ip):
        for port in [5555, 80, 443, 3000]:
            sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            sock.settimeout(0.25)
            if sock.connect_ex((ip, port)) == 0:
                found.append({"ip": ip, "port": port, "status": "REACHABLE"})
                sock.close()
                break
            sock.close()

    threads = []
    for i in range(1, 255):
        t = threading.Thread(target=check_host, args=(f"{prefix}.{i}",))
        threads.append(t)
        t.start()
    for t in threads:
        t.join()

    return jsonify({"subnet": f"{prefix}.0/24", "local_ip": local_ip, "devices": found})

async def ws_handler(websocket):
    ws_clients.add(websocket)
    try:
        async for message in websocket:
            for client in list(ws_clients):
                try:
                    await client.send(message)
                except Exception:
                    ws_clients.discard(client)
    finally:
        ws_clients.discard(websocket)

def start_ws():
    if not websockets:
        return
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    start_server = websockets.serve(ws_handler, "0.0.0.0", 3001)
    loop.run_until_complete(start_server)
    loop.run_forever()

if __name__ == "__main__":
    threading.Thread(target=start_ws, daemon=True).start()
    app.run(host="127.0.0.1", port=3000, debug=False)
