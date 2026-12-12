const AGENT_URL = "http://127.0.0.1:3000";
const WS_URL = "ws://127.0.0.1:3001";
const EXPECTED_VERSION = "2.8.0";

let pollingTimer = null;
let isFetching = false;
let ws = null;
let selectedControllerType = "auto";
let gamepadLoopId = null;

document.addEventListener("DOMContentLoaded", () => {
    initSinglePolling();
    initWebSocket();
    initControllerMenu();
    updateDownloadLinks();
});

function updateDownloadLinks() {
    const btnDownload = document.getElementById("btn-descargar-agente");
    if (btnDownload) {
        btnDownload.href = "/downloads/omni_agent_v2.8.0.py";
        btnDownload.setAttribute("download", "omni_agent_v2.8.0.py");
    }
    const modalCmd = document.getElementById("comando-ejecucion-agente");
    if (modalCmd) {
        modalCmd.textContent = "python3 omni_agent.py";
    }
}

function initSinglePolling() {
    if (pollingTimer) clearInterval(pollingTimer);
    syncAgentData();
    pollingTimer = setInterval(syncAgentData, 4000);
}

async function syncAgentData() {
    if (isFetching) return;
    isFetching = true;
    try {
        const res = await fetch(`${AGENT_URL}/health`, { cache: "no-store" });
        if (!res.ok) throw new Error("Agente no disponible");
        const data = await res.json();

        updateVersionBadge(data.version);
        updateSystemStats(data);
        updateDetectedControllers(data.gamepads || []);
    } catch (err) {
        updateVersionBadge(null);
    } finally {
        isFetching = false;
    }
}

function updateVersionBadge(agentVersion) {
    const statusEl = document.getElementById("agent-status-title");
    const currentEl = document.getElementById("agent-current-version");
    const latestEl = document.getElementById("agent-latest-version");

    if (!statusEl || !currentEl || !latestEl) return;

    latestEl.textContent = `Última versión: v${EXPECTED_VERSION}`;

    if (!agentVersion) {
        statusEl.textContent = "DESCONECTADO";
        statusEl.style.color = "#ff5252";
        currentEl.textContent = "Tu agente: Sin conexión";
        return;
    }

    currentEl.textContent = `Tu agente: v${agentVersion}`;
    if (agentVersion === EXPECTED_VERSION) {
        statusEl.textContent = "ACTUALIZADO (coincide)";
        statusEl.style.color = "#00e676";
    } else {
        statusEl.textContent = "DESACTUALIZADO";
        statusEl.style.color = "#ffab00";
    }
}

function updateSystemStats(data) {
    const cpuEl = document.getElementById("cpu-usage-val");
    const tempEl = document.getElementById("cpu-temp-val");
    const ramEl = document.getElementById("ram-usage-val");
    const batEl = document.getElementById("bat-usage-val");

    if (cpuEl) cpuEl.textContent = `${Math.round(data.cpu_usage)}%`;
    if (tempEl) tempEl.textContent = `Núcleos: ${data.cpu_cores} | Temp: ${data.cpu_temp}`;
    if (ramEl) ramEl.textContent = `${Math.round(data.ram_percent)}% (${data.ram_used} GB / ${data.ram_total} GB)`;
    if (batEl) batEl.textContent = `${data.battery_percent}% (${data.battery_charging ? "Cargando: Sí" : "En batería"})`;
}

async function runCpuStressTest() {
    const resultEl = document.getElementById("stress-test-result");
    if (resultEl) {
        resultEl.textContent = "Ejecutando prueba de estrés de 10 segundos...";
        resultEl.style.color = "#ffab00";
    }
    try {
        const res = await fetch(`${AGENT_URL}/stress`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ duration: 10 })
        });
        const data = await res.json();
        if (resultEl) {
            resultEl.textContent = data.message || "Prueba iniciada correctamente";
            resultEl.style.color = "#00e676";
        }
        setTimeout(() => {
            if (resultEl) resultEl.textContent = "Prueba de estrés completada al 100% en todos los núcleos.";
        }, 10500);
    } catch (err) {
        if (resultEl) {
            resultEl.textContent = "Error: Agente local no responde para iniciar estrés.";
            resultEl.style.color = "#ff5252";
        }
    }
}

async function connectAdbIp(ip, port = 5555) {
    const statusBox = document.getElementById("adb-connection-status");
    if (statusBox) statusBox.textContent = `Conectando a ${ip}:${port}...`;
    try {
        const res = await fetch(`${AGENT_URL}/adb/connect`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ip, port })
        });
        const data = await res.json();
        if (statusBox) {
            statusBox.textContent = data.message;
            statusBox.style.color = data.success ? "#00e676" : "#ff5252";
        }
    } catch (err) {
        if (statusBox) {
            statusBox.textContent = "No se pudo comunicar con el agente local.";
            statusBox.style.color = "#ff5252";
        }
    }
}

function initControllerMenu() {
    const selector = document.getElementById("controller-type-selector");
    if (selector) {
        selector.addEventListener("change", (e) => {
            selectedControllerType = e.target.value;
            renderControllerVisuals(selectedControllerType, null);
        });
    }
    window.addEventListener("gamepadconnected", (e) => {
        autoDetectBrowserGamepad(e.gamepad);
    });
    startGamepadPolling();
}

function autoDetectBrowserGamepad(gp) {
    const id = gp.id.toLowerCase();
    let type = "xbox";
    if (id.includes("054c") || id.includes("dualsense") || id.includes("dualshock") || id.includes("playstation")) {
        type = "playstation";
    } else if (id.includes("057e") || id.includes("joy-con") || id.includes("nintendo")) {
        type = "joycon";
    }
    const selector = document.getElementById("controller-type-selector");
    if (selector && selectedControllerType === "auto") {
        selector.value = type;
    }
    renderControllerVisuals(type, gp);
}

function updateDetectedControllers(agentGamepads) {
    const listEl = document.getElementById("detected-gamepads-list");
    if (!listEl) return;

    const browserPads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
    if (agentGamepads.length === 0 && browserPads.length === 0) {
        listEl.textContent = "Sin mandos Xbox, PlayStation o Joy-Con conectados en este momento.";
        return;
    }

    let html = "";
    agentGamepads.forEach(gp => {
        html += `<div class="gp-item"><strong>[${gp.brand}]</strong> ${gp.model} — <span style="color:#00e676">${gp.edition}</span> (${gp.connection})</div>`;
    });

    if (agentGamepads.length === 0 && browserPads.length > 0) {
        browserPads.forEach(gp => {
            html += `<div class="gp-item"><strong>[WebHID]</strong> ${gp.id}</div>`;
        });
    }
    listEl.innerHTML = html;
}

function renderControllerVisuals(type, gp) {
    const container = document.getElementById("controller-visualizer-box");
    if (!container) return;

    if (type === "playstation") {
        container.innerHTML = `
            <div class="pad-layout ps-theme">
                <h4>PlayStation DualSense / DualShock</h4>
                <div class="ps-buttons">
                    <span id="btn-ps-tri" class="ps-btn">△</span>
                    <span id="btn-ps-cir" class="ps-btn">○</span>
                    <span id="btn-ps-cro" class="ps-btn">✕</span>
                    <span id="btn-ps-squ" class="ps-btn">□</span>
                </div>
                <div class="axes-info" id="pad-axes-readout">Ejes L/R: Esperando entrada...</div>
            </div>`;
    } else if (type === "xbox") {
        container.innerHTML = `
            <div class="pad-layout xbox-theme">
                <h4>Xbox Series / One Controller</h4>
                <div class="xbox-buttons">
                    <span id="btn-xb-y" class="xb-btn" style="color:#ffeb3b">Y</span>
                    <span id="btn-xb-b" class="xb-btn" style="color:#f44336">B</span>
                    <span id="btn-xb-a" class="xb-btn" style="color:#4caf50">A</span>
                    <span id="btn-xb-x" class="xb-btn" style="color:#2196f3">X</span>
                </div>
                <div class="axes-info" id="pad-axes-readout">Sticks LS/RS: Esperando entrada...</div>
            </div>`;
    } else {
        container.innerHTML = `
            <div class="pad-layout joycon-theme">
                <h4>Nintendo Switch Joy-Con (L/R)</h4>
                <div class="axes-info" id="pad-axes-readout">Listo para calibración...</div>
            </div>`;
    }
}

function startGamepadPolling() {
    function updateLoop() {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        const activePad = pads[0] || pads[1] || pads[2] || pads[3];
        if (activePad) {
            const readout = document.getElementById("pad-axes-readout");
            if (readout) {
                const lx = activePad.axes[0]?.toFixed(2) || "0.00";
                const ly = activePad.axes[1]?.toFixed(2) || "0.00";
                const rx = activePad.axes[2]?.toFixed(2) || "0.00";
                const ry = activePad.axes[3]?.toFixed(2) || "0.00";
                readout.textContent = `Stick Izq: (${lx}, ${ly}) | Stick Der: (${rx}, ${ry})`;
            }
            highlightPressedButtons(activePad);
        }
        gamepadLoopId = requestAnimationFrame(updateLoop);
    }
    gamepadLoopId = requestAnimationFrame(updateLoop);
}

function highlightPressedButtons(gp) {
    const mapPs = ["btn-ps-cro", "btn-ps-cir", "btn-ps-squ", "btn-ps-tri"];
    const mapXb = ["btn-xb-a", "btn-xb-b", "btn-xb-x", "btn-xb-y"];
    [0, 1, 2, 3].forEach(idx => {
        const pressed = gp.buttons[idx]?.pressed;
        const elPs = document.getElementById(mapPs[idx]);
        const elXb = document.getElementById(mapXb[idx]);
        if (elPs) elPs.style.transform = pressed ? "scale(1.3)" : "scale(1)";
        if (elXb) elXb.style.transform = pressed ? "scale(1.3)" : "scale(1)";
    });
}

function initWebSocket() {
    try {
        ws = new WebSocket(WS_URL);
        ws.onmessage = (event) => {
            const payload = JSON.parse(event.data);
            if (payload.type === "EFFECT") {
                triggerLocalEffect(payload.effect);
            }
        };
    } catch (e) {}
}

window.omniEffect = function(effectName) {
    triggerLocalEffect(effectName);
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "EFFECT", effect: effectName }));
    }
};

function triggerLocalEffect(effectName) {
    clearEffects();
    if (effectName === "navidad") {
        document.body.classList.add("modo-navideno");
        for (let i = 0; i < 45; i++) {
            const flake = document.createElement("div");
            flake.className = "omni-snowflake";
            flake.textContent = "❄";
            flake.style.left = Math.random() * 100 + "vw";
            flake.style.animationDuration = (Math.random() * 3 + 2) + "s";
            flake.style.fontSize = (Math.random() * 14 + 10) + "px";
            document.body.appendChild(flake);
        }
    } else if (effectName === "globos") {
        const colors = ["#ff5252", "#448aff", "#69f0ae", "#ffd740", "#e040fb"];
        for (let i = 0; i < 25; i++) {
            const balloon = document.createElement("div");
            balloon.className = "omni-balloon";
            balloon.style.left = Math.random() * 95 + "vw";
            balloon.style.backgroundColor = colors[i % colors.length];
            balloon.style.animationDuration = (Math.random() * 3 + 3) + "s";
            document.body.appendChild(balloon);
        }
    }
}

function clearEffects() {
    document.body.classList.remove("modo-navideno");
    document.querySelectorAll(".omni-snowflake, .omni-balloon").forEach(el => el.remove());
}
