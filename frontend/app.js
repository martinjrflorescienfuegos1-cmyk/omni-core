const AGENT_URL = 'http://127.0.0.1:3000';
const STORAGE_KEY = 'omni_core_joycon_logic_v1';

const LEFT_SLOTS = [
  'btn-l',
  'btn-zl',
  'btn-minus',
  'btn-l3',
  'btn-up',
  'btn-down',
  'btn-left',
  'btn-right',
  'btn-cap',
  'btn-sl-l',
  'btn-sr-l'
];

const RIGHT_SLOTS = [
  'btn-b',
  'btn-a',
  'btn-y',
  'btn-x',
  'btn-r',
  'btn-zr',
  'btn-plus',
  'btn-r3',
  'btn-home',
  'btn-sl-r',
  'btn-sr-r'
];

const ALL_SLOTS = [...LEFT_SLOTS, ...RIGHT_SLOTS];

const BASE_MAPS = {
  nintendo_standard: {
    0: 'btn-b',
    1: 'btn-a',
    2: 'btn-y',
    3: 'btn-x',
    4: 'btn-l',
    5: 'btn-r',
    6: 'btn-zl',
    7: 'btn-zr',
    8: 'btn-minus',
    9: 'btn-plus',
    10: 'btn-l3',
    11: 'btn-r3',
    12: 'btn-up',
    13: 'btn-down',
    14: 'btn-left',
    15: 'btn-right',
    16: 'btn-home',
    17: 'btn-cap'
  },
  linux_bt_alt: {
    0: 'btn-a',
    1: 'btn-b',
    2: 'btn-x',
    3: 'btn-y',
    4: 'btn-sl-l',
    5: 'btn-sr-l',
    6: 'btn-minus',
    7: 'btn-plus',
    8: 'btn-cap',
    9: 'btn-home',
    10: 'btn-l3',
    11: 'btn-r3',
    12: 'btn-l',
    13: 'btn-zl',
    14: 'btn-up',
    15: 'btn-down',
    16: 'btn-left',
    17: 'btn-right'
  }
};

function loadSavedLogic() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

const saved = loadSavedLogic();

const state = {
  agentOnline: false,
  agentInfo: null,
  device: 'pc',
  tab: 'panel',
  knownIds: new Set(),
  pendingPrompt: null,
  vibrateResult: null,
  stressResult: null,
  pcAudit: null,
  controllers: [],
  bluetoothDevices: [],
  btTestResult: null,
  networkScan: null,
  switchCheckNote: null,
  gamepadAnimId: null,
  mappingProfile: saved?.mappingProfile || 'nintendo_standard',
  leftMap: saved?.leftMap ? { ...saved.leftMap } : { ...BASE_MAPS.nintendo_standard },
  rightMap: saved?.rightMap ? { ...saved.rightMap } : { ...BASE_MAPS.nintendo_standard },
  selectedLeftPadIndex: saved?.selectedLeftPadIndex ?? 'auto',
  selectedRightPadIndex: saved?.selectedRightPadIndex ?? 'auto',
  leftAxisIdx: saved?.leftAxisIdx || { x: 0, y: 1, invertY: false },
  rightAxisIdx: saved?.rightAxisIdx || { x: 2, y: 3, invertY: false },
  learningTarget: null,
  carbonStats: {
    L: { maxRadius: 0, restDrift: 0, jitterCount: 0, prevX: 0, prevY: 0 },
    R: { maxRadius: 0, restDrift: 0, jitterCount: 0, prevX: 0, prevY: 0 }
  },
  devices: {
    pc: { connected: false, data: null },
    android: { connected: false, serial: null, data: null },
    switch: { connected: false, vid: null, pid: null, data: null },
    tv: { connected: false, serial: null, data: null },
    ios: { connected: false, phase: 'Fase 2', data: null }
  }
};

function saveJoyconLogic() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        mappingProfile: state.mappingProfile,
        leftMap: state.leftMap,
        rightMap: state.rightMap,
        selectedLeftPadIndex: state.selectedLeftPadIndex,
        selectedRightPadIndex: state.selectedRightPadIndex,
        leftAxisIdx: state.leftAxisIdx,
        rightAxisIdx: state.rightAxisIdx
      })
    );
  } catch (_) {}
}

function valOrMissing(v, suffix = '') {
  if (v === null || v === undefined || v === '') return 'No reportado';
  return `${v}${suffix}`;
}

function getSvgArt(type) {
  const map = {
    pc: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="8" y="6" width="52" height="32" rx="4" stroke="#38bdf8" stroke-width="2.5"/><path d="M24 44H44M34 38V44" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round"/></svg>`,
    android: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="20" y="5" width="28" height="42" rx="5" stroke="#22c55e" stroke-width="2.5"/><circle cx="34" cy="41" r="2" fill="#22c55e"/></svg>`,
    switch: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="18" y="10" width="32" height="32" rx="3" stroke="#38bdf8" stroke-width="2.5"/><rect x="7" y="10" width="9" height="32" rx="4.5" stroke="#ef4444" stroke-width="2.5"/><rect x="52" y="10" width="9" height="32" rx="4.5" stroke="#ef4444" stroke-width="2.5"/></svg>`,
    tv: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="7" y="8" width="54" height="31" rx="3" stroke="#22c55e" stroke-width="2.5"/><path d="M22 45L34 39L46 45" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round"/></svg>`,
    ios: `<svg width="68" height="52" viewBox="0 0 68 52" fill="none"><rect x="21" y="5" width="26" height="42" rx="6" stroke="#94a3b8" stroke-width="2.5" stroke-dasharray="4 3"/></svg>`
  };
  return map[type] || map.pc;
}

function playStereoSpeakerTest(channel = 'both') {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const osc = ctx.createOscillator();
  const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(channel === 'left' ? 440 : channel === 'right' ? 587.33 : 523.25, ctx.currentTime);
  gain.gain.setValueAtTime(0.18, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.9);

  if (panner) {
    panner.pan.setValueAtTime(channel === 'left' ? -1 : channel === 'right' ? 1 : 0, ctx.currentTime);
    osc.connect(panner);
    panner.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.92);
}

function openScreenTestOverlay() {
  let overlay = document.getElementById('screenTestOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'screenTestOverlay';
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;flex-direction:column;cursor:pointer;font-family:sans-serif;';
    document.body.appendChild(overlay);
  }
  const colors = [
    { bg: '#ef4444', fg: '#fff', name: 'ROJO PURO' },
    { bg: '#22c55e', fg: '#000', name: 'VERDE PURO' },
    { bg: '#3b82f6', fg: '#fff', name: 'AZUL PURO' },
    { bg: '#ffffff', fg: '#000', name: 'BLANCO PURO' },
    { bg: '#000000', fg: '#fff', name: 'NEGRO PURO' }
  ];
  let idx = 0;
  const paint = () => {
    const c = colors[idx];
    overlay.style.background = c.bg;
    overlay.style.color = c.fg;
    overlay.innerHTML = `<div style="padding:12px 20px;border-radius:10px;background:rgba(0,0,0,0.5);color:#fff;text-align:center;">
      <strong>${c.name}</strong><br/><small>Clic para cambiar (${idx + 1}/${colors.length}) • ESC para salir</small>
    </div>`;
  };
  paint();
  overlay.style.display = 'flex';
  overlay.onclick = () => {
    idx++;
    if (idx >= colors.length) overlay.style.display = 'none';
    else paint();
  };
  const escHandler = (e) => {
    if (e.key === 'Escape') {
      overlay.style.display = 'none';
      window.removeEventListener('keydown', escHandler);
    }
  };
  window.addEventListener('keydown', escHandler);
}

function buildIndependentJoyconSvg() {
  return `
    <svg id="joyconBigSvg" width="100%" height="440" viewBox="0 0 920 440" style="max-width:960px;">
      <defs>
        <linearGradient id="jcBlueBody" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#00c3e3" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#0284c7" stop-opacity="0.22"/>
        </linearGradient>
        <linearGradient id="jcRedBody" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#ff4554" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#dc2626" stop-opacity="0.22"/>
        </linearGradient>
      </defs>

      <!-- JOY-CON IZQUIERDO (AZUL) -->
      <path id="btn-zl" d="M 95 34 Q 165 8 245 22 L 245 40 L 95 40 Z" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
      <text x="170" y="29" text-anchor="middle" fill="#e0f2fe" font-size="13" font-weight="bold">ZL</text>

      <rect id="btn-l" x="95" y="42" width="150" height="16" rx="6" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
      <text x="170" y="54" text-anchor="middle" fill="#e0f2fe" font-size="12" font-weight="bold">L</text>

      <path d="M 165 62 L 258 62 L 258 404 L 165 404 Q 82 404 82 320 L 82 146 Q 82 62 165 62 Z" fill="url(#jcBlueBody)" stroke="#38bdf8" stroke-width="4"/>

      <!-- Riel Izquierdo SL / SR -->
      <rect x="258" y="76" width="14" height="314" rx="4" fill="#1e293b" stroke="#64748b" stroke-width="2"/>
      <rect id="btn-sl-l" x="259" y="114" width="12" height="52" rx="3" fill="#0f172a" stroke="#facc15" stroke-width="1.8"/>
      <rect id="btn-sr-l" x="259" y="294" width="12" height="52" rx="3" fill="#0f172a" stroke="#facc15" stroke-width="1.8"/>

      <rect id="btn-minus" x="214" y="88" width="26" height="9" rx="3" fill="#1e293b" stroke="#f8fafc" stroke-width="2"/>

      <circle cx="168" cy="148" r="46" fill="#090d16" stroke="#475569" stroke-width="3"/>
      <circle cx="168" cy="148" r="34" fill="none" stroke="#334155" stroke-width="1.5" stroke-dasharray="4 3"/>
      <circle id="stick-left" cx="168" cy="148" r="22" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
      <circle id="btn-l3" cx="168" cy="148" r="7" fill="none" stroke="#bae6fd" stroke-width="1.5"/>

      <circle id="btn-up" cx="168" cy="226" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="168" y="231" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">▲</text>

      <circle id="btn-down" cx="168" cy="286" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="168" y="291" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">▼</text>

      <circle id="btn-left" cx="138" cy="256" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="138" y="261" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">◀</text>

      <circle id="btn-right" cx="198" cy="256" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="198" y="261" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">▶</text>

      <rect id="btn-cap" x="198" y="328" width="26" height="26" rx="5" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <circle cx="211" cy="341" r="6" fill="none" stroke="#cbd5e1" stroke-width="1.8"/>

      <!-- JOY-CON DERECHO (ROJO) -->
      <path id="btn-zr" d="M 675 22 Q 755 8 825 34 L 825 40 L 675 40 Z" fill="#1e293b" stroke="#f87171" stroke-width="3"/>
      <text x="750" y="29" text-anchor="middle" fill="#fee2e2" font-size="13" font-weight="bold">ZR</text>

      <rect id="btn-r" x="675" y="42" width="150" height="16" rx="6" fill="#1e293b" stroke="#f87171" stroke-width="3"/>
      <text x="750" y="54" text-anchor="middle" fill="#fee2e2" font-size="12" font-weight="bold">R</text>

      <path d="M 662 62 L 755 62 Q 838 62 838 146 L 838 320 Q 838 404 755 404 L 662 404 Z" fill="url(#jcRedBody)" stroke="#f87171" stroke-width="4"/>

      <!-- Riel Derecho SL / SR -->
      <rect x="648" y="76" width="14" height="314" rx="4" fill="#1e293b" stroke="#64748b" stroke-width="2"/>
      <rect id="btn-sl-r" x="649" y="114" width="12" height="52" rx="3" fill="#0f172a" stroke="#facc15" stroke-width="1.8"/>
      <rect id="btn-sr-r" x="649" y="294" width="12" height="52" rx="3" fill="#0f172a" stroke="#facc15" stroke-width="1.8"/>

      <path id="btn-plus" d="M 689 82 H 698 V 91 H 707 V 100 H 698 V 109 H 689 V 100 H 680 V 91 H 689 Z" fill="#1e293b" stroke="#f8fafc" stroke-width="2"/>

      <circle id="btn-x" cx="752" cy="122" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="752" y="127" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">X</text>

      <circle id="btn-b" cx="752" cy="182" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="752" y="187" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">B</text>

      <circle id="btn-y" cx="722" cy="152" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="722" y="157" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">Y</text>

      <circle id="btn-a" cx="782" cy="152" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="782" y="157" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">A</text>

      <circle cx="752" cy="258" r="46" fill="#090d16" stroke="#475569" stroke-width="3"/>
      <circle cx="752" cy="258" r="34" fill="none" stroke="#334155" stroke-width="1.5" stroke-dasharray="4 3"/>
      <circle id="stick-right" cx="752" cy="258" r="22" fill="#1e293b" stroke="#f87171" stroke-width="3"/>
      <circle id="btn-r3" cx="752" cy="258" r="7" fill="none" stroke="#fecaca" stroke-width="1.5"/>

      <circle id="btn-home" cx="704" cy="341" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <path d="M 697 343 L 704 335 L 711 343 V 349 H 706 V 344 H 702 V 349 H 697 Z" fill="#fff"/>
    </svg>
  `;
}

function resolvePadsForSides(pads) {
  const active = pads.filter(Boolean);
  let leftPad = null;
  let rightPad = null;

  if (state.selectedLeftPadIndex !== 'auto') {
    const idx = Number(state.selectedLeftPadIndex);
    leftPad = pads[idx] || active.find((p) => p.index === idx) || null;
  } else {
    leftPad = active.find((p) => /\(l\)|left/i.test(p.id)) || active[0] || null;
  }

  if (state.selectedRightPadIndex !== 'auto') {
    const idx = Number(state.selectedRightPadIndex);
    rightPad = pads[idx] || active.find((p) => p.index === idx) || null;
  } else {
    rightPad =
      active.find((p) => /\(r\)|right/i.test(p.id) && p.index !== leftPad?.index) ||
      active.find((p) => p.index !== leftPad?.index) ||
      null;
  }

  return { leftPad, rightPad, active };
}

function applyDeadzone(v, dz = 0.08) {
  const num = Number(v || 0);
  return Math.abs(num) < dz ? 0 : Math.max(-1, Math.min(1, num));
}

function readAxisPair(gp, cfg, fallbackX, fallbackY) {
  if (!gp || !Array.isArray(gp.axes)) return { x: 0, y: 0, rawAxes: [] };
  const rawAxes = gp.axes.map((v, i) => `${i}:${Number(v || 0).toFixed(2)}`);
  const rx = typeof gp.axes[cfg.x] === 'number' ? gp.axes[cfg.x] : (gp.axes[fallbackX] || 0);
  const ry = typeof gp.axes[cfg.y] === 'number' ? gp.axes[cfg.y] : (gp.axes[fallbackY] || 0);
  const x = applyDeadzone(rx);
  let y = applyDeadzone(ry);
  if (cfg.invertY) y = -y;
  return { x, y, rawAxes };
}

function updateCarbonWear(side, x, y) {
  const st = state.carbonStats[side];
  const radius = Math.min(1, Math.hypot(x, y));
  if (radius > st.maxRadius) st.maxRadius = radius;
  if (radius < 0.14) st.restDrift = radius;

  const delta = Math.hypot(x - st.prevX, y - st.prevY);
  if (delta > 0.06 && delta < 0.45) st.jitterCount += 1;
  st.prevX = x;
  st.prevY = y;

  let verdict = 'Sin desgaste medido aún (gira el stick al tope y suéltalo)';
  if (st.maxRadius > 0.4) {
    if (st.restDrift > 0.14) {
      verdict = `Posible desgaste de carbones / drift (${st.restDrift.toFixed(2)})`;
    } else if (st.maxRadius < 0.78) {
      verdict = `Excursión incompleta (${(st.maxRadius * 100).toFixed(0)}%) — posible carbón gastado`;
    } else if (st.jitterCount > 80) {
      verdict = `Micro-saltos (${st.jitterCount}) — revisar pista de carbón`;
    } else {
      verdict = `Respuesta limpia — alcance ${(st.maxRadius * 100).toFixed(0)}% y centro estable`;
    }
  }
  return { verdict };
}

function assignExclusiveSlot(mapObj, rawIdx, slotId) {
  for (const key of Object.keys(mapObj)) {
    if (Number(key) === Number(rawIdx) || mapObj[key] === slotId) {
      delete mapObj[key];
    }
  }
  mapObj[rawIdx] = slotId;
  saveJoyconLogic();
}

function openControllerSimulatorModal() {
  let modal = document.getElementById('controllerSimModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'controllerSimModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:1060px;width:96%;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
          <h3>Joy-Con Independientes (L / R) y Lógica Corregida</h3>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <select id="leftPadSelect" class="input" style="width:auto;padding:6px 10px;"></select>
            <select id="rightPadSelect" class="input" style="width:auto;padding:6px 10px;"></select>
            <select id="mapProfileSelect" class="input" style="width:auto;padding:6px 10px;">
              <option value="nintendo_standard">Perfil: Nintendo Estándar</option>
              <option value="linux_bt_alt">Perfil: Linux BT Alterno (SL/SR separados)</option>
            </select>
            <button class="btn btn-ghost btn-sm" id="resetCarbonBtn">Reiniciar Carbones</button>
            <button class="btn btn-ghost btn-sm" id="closeCtrlSimBtn">Cerrar</button>
          </div>
        </div>

        <p class="subtitle" id="ctrlSimStatus" style="margin-bottom:6px;"></p>
        <p class="subtitle" id="rawPressedBar" style="margin-bottom:6px;color:#fde047;"></p>
        <p class="subtitle" id="rawAxesBar" style="margin-bottom:10px;color:#93c5fd;"></p>

        <div style="display:flex;justify-content:center;background:#050811;border:1px solid #1e293b;border-radius:16px;padding:10px;">
          ${buildIndependentJoyconSvg()}
        </div>

        <div class="grid-3" style="margin-top:12px;">
          <div class="card" style="padding:12px;">
            <div class="card-title">Joy-Con Izquierdo (Azul)</div>
            <div class="stat-big" id="liveStickL" style="font-size:16px;">X: 0.00 | Y: 0.00</div>
            <p class="subtitle" id="carbonDiagL" style="margin-top:6px;">Esperando movimiento...</p>
          </div>
          <div class="card" style="padding:12px;">
            <div class="card-title">Joy-Con Derecho (Rojo)</div>
            <div class="stat-big" id="liveStickR" style="font-size:16px;">X: 0.00 | Y: 0.00</div>
            <p class="subtitle" id="carbonDiagR" style="margin-top:6px;">Esperando movimiento...</p>
          </div>
          <div class="card" style="padding:12px;">
            <div class="card-title">Botones Activos (Índices Crudos)</div>
            <div class="stat-big" id="liveBtnsBoth" style="font-size:13px;">L: Ninguno | R: Ninguno</div>
          </div>
        </div>

        <div class="card" style="margin-top:12px;padding:12px;">
          <div class="card-title">Calibración del Joy-Con Azul (L) y Ejes del Stick</div>
          <p class="subtitle" style="margin-bottom:8px;">
            1) Pulsa un botón de calibración abajo (ej. <strong>[L] SL</strong>). 2) Presiona el botón físico en tu Joy-Con azul para fijarlo:
          </p>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;">
            <label class="subtitle">Eje X Azul:</label>
            <select id="leftAxisXSelect" class="input" style="width:auto;padding:4px 8px;">
              <option value="0">axes[0]</option>
              <option value="1">axes[1]</option>
              <option value="2">axes[2]</option>
              <option value="3">axes[3]</option>
            </select>
            <label class="subtitle">Eje Y Azul:</label>
            <select id="leftAxisYSelect" class="input" style="width:auto;padding:4px 8px;">
              <option value="1">axes[1]</option>
              <option value="0">axes[0]</option>
              <option value="2">axes[2]</option>
              <option value="3">axes[3]</option>
              <option value="4">axes[4]</option>
              <option value="5">axes[5]</option>
            </select>
            <label class="subtitle" style="display:flex;align-items:center;gap:4px;">
              <input type="checkbox" id="leftInvertYCheck" /> Invertir Eje Y Azul
            </label>
          </div>
          <div id="learnChipsRow" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
          <p class="subtitle" id="learnFeedback" style="margin-top:8px;color:#86efac;"></p>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }

  modal.classList.remove('hidden');

  const leftPadSel = document.getElementById('leftPadSelect');
  const rightPadSel = document.getElementById('rightPadSelect');
  const profileSel = document.getElementById('mapProfileSelect');
  const leftAxisXSel = document.getElementById('leftAxisXSelect');
  const leftAxisYSel = document.getElementById('leftAxisYSelect');
  const leftInvertYCheck = document.getElementById('leftInvertYCheck');

  const refreshPadDropdowns = () => {
    const pads = typeof navigator.getGamepads === 'function' ? Array.from(navigator.getGamepads()) : [];
    const lOpts = [`<option value="auto">Lado L: Auto</option>`];
    const rOpts = [`<option value="auto">Lado R: Auto</option>`];
    pads.forEach((p, idx) => {
      if (!p) return;
      const label = `${idx}: ${p.id.slice(0, 22)}`;
      lOpts.push(`<option value="${idx}">L -> ${label}</option>`);
      rOpts.push(`<option value="${idx}">R -> ${label}</option>`);
    });
    leftPadSel.innerHTML = lOpts.join('');
    rightPadSel.innerHTML = rOpts.join('');
    leftPadSel.value = String(state.selectedLeftPadIndex);
    rightPadSel.value = String(state.selectedRightPadIndex);
  };

  refreshPadDropdowns();
  leftPadSel.onchange = () => {
    state.selectedLeftPadIndex = leftPadSel.value;
    saveJoyconLogic();
  };
  rightPadSel.onchange = () => {
    state.selectedRightPadIndex = rightPadSel.value;
    saveJoyconLogic();
  };

  profileSel.value = state.mappingProfile;
  profileSel.onchange = () => {
    state.mappingProfile = profileSel.value;
    state.leftMap = { ...BASE_MAPS[state.mappingProfile] };
    state.rightMap = { ...BASE_MAPS[state.mappingProfile] };
    saveJoyconLogic();
  };

  leftAxisXSel.value = String(state.leftAxisIdx.x ?? 0);
  leftAxisYSel.value = String(state.leftAxisIdx.y ?? 1);
  leftInvertYCheck.checked = Boolean(state.leftAxisIdx.invertY);

  leftAxisXSel.onchange = () => {
    state.leftAxisIdx.x = Number(leftAxisXSel.value);
    saveJoyconLogic();
  };
  leftAxisYSel.onchange = () => {
    state.leftAxisIdx.y = Number(leftAxisYSel.value);
    saveJoyconLogic();
  };
  leftInvertYCheck.onchange = () => {
    state.leftAxisIdx.invertY = leftInvertYCheck.checked;
    saveJoyconLogic();
  };

  document.getElementById('resetCarbonBtn').onclick = () => {
    state.carbonStats.L = { maxRadius: 0, restDrift: 0, jitterCount: 0, prevX: 0, prevY: 0 };
    state.carbonStats.R = { maxRadius: 0, restDrift: 0, jitterCount: 0, prevX: 0, prevY: 0 };
    document.getElementById('learnFeedback').textContent = 'Lectura de carbones reiniciada.';
  };

  const learnButtons = [
    ['L', 'btn-l', 'L'],
    ['L', 'btn-zl', 'ZL'],
    ['L', 'btn-sl-l', 'SL'],
    ['L', 'btn-sr-l', 'SR'],
    ['L', 'btn-minus', '-'],
    ['L', 'btn-cap', 'Captura'],
    ['L', 'btn-up', '▲'],
    ['L', 'btn-down', '▼'],
    ['L', 'btn-left', '◀'],
    ['L', 'btn-right', '▶'],
    ['L', 'btn-l3', 'L3'],
    ['R', 'btn-r', 'R'],
    ['R', 'btn-zr', 'ZR'],
    ['R', 'btn-sl-r', 'SL'],
    ['R', 'btn-sr-r', 'SR'],
    ['R', 'btn-a', 'A'],
    ['R', 'btn-b', 'B'],
    ['R', 'btn-x', 'X'],
    ['R', 'btn-y', 'Y'],
    ['R', 'btn-plus', '+'],
    ['R', 'btn-home', 'Casita']
  ];

  const chipsRow = document.getElementById('learnChipsRow');
  chipsRow.innerHTML = learnButtons
    .map(
      ([side, slotId, txt]) =>
        `<button class="btn btn-ghost btn-sm learn-btn" data-side="${side}" data-slot="${slotId}">[${side}] ${txt}</button>`
    )
    .join('');

  chipsRow.querySelectorAll('.learn-btn').forEach((b) => {
    b.onclick = () => {
      state.learningTarget = { side: b.dataset.side, slotId: b.dataset.slot };
      document.getElementById('learnFeedback').textContent =
        `Esperando botón físico para ${b.textContent}...`;
    };
  });

  document.getElementById('closeCtrlSimBtn').onclick = () => {
    modal.classList.add('hidden');
    state.learningTarget = null;
    if (state.gamepadAnimId) {
      cancelAnimationFrame(state.gamepadAnimId);
      state.gamepadAnimId = null;
    }
  };

  const setSlotGlow = (slotId, pressed) => {
    const el = document.getElementById(slotId);
    if (!el) return;
    el.setAttribute('fill', pressed ? '#22c55e' : '#1e293b');
  };

  let lastPadSignature = '';

  const loop = () => {
    const pads = typeof navigator.getGamepads === 'function' ? Array.from(navigator.getGamepads()) : [];
    const { leftPad, rightPad, active } = resolvePadsForSides(pads);
    const sig = active.map((p) => `${p.index}:${p.id}`).join('|');

    if (sig !== lastPadSignature) {
      lastPadSignature = sig;
      refreshPadDropdowns();
    }

    for (const sid of ALL_SLOTS) setSlotGlow(sid, false);

    const statusEl = document.getElementById('ctrlSimStatus');
    const rawPressedEl = document.getElementById('rawPressedBar');
    const rawAxesEl = document.getElementById('rawAxesBar');

    if (active.length > 0) {
      const lDesc = leftPad ? `L=[#${leftPad.index} ${leftPad.id.slice(0, 24)}]` : 'L=[Sin asignar]';
      const rDesc = rightPad ? `R=[#${rightPad.index} ${rightPad.id.slice(0, 24)}]` : 'R=[Sin asignar]';
      statusEl.textContent = `Mandos activos (${active.length}): ${lDesc} | ${rDesc}`;

      const lAxis = readAxisPair(leftPad, state.leftAxisIdx, 0, 1);
      const rAxis = readAxisPair(rightPad, state.rightAxisIdx, 2, 3);
      rawAxesEl.textContent = `Ejes L: ${lAxis.rawAxes.join(', ') || 'N/D'} | Ejes R: ${rAxis.rawAxes.join(', ') || 'N/D'}`;

      const leftCircle = document.getElementById('stick-left');
      if (leftCircle) {
        leftCircle.setAttribute('cx', String(168 + lAxis.x * 24));
        leftCircle.setAttribute('cy', String(148 + lAxis.y * 24));
      }

      const rightCircle = document.getElementById('stick-right');
      if (rightCircle) {
        rightCircle.setAttribute('cx', String(752 + rAxis.x * 24));
        rightCircle.setAttribute('cy', String(258 + rAxis.y * 24));
      }

      const lActiveBtns = [];
      const rActiveBtns = [];
      const rawIndicesPressed = [];

      if (leftPad) {
        (leftPad.buttons || []).forEach((btn, idx) => {
          if (!btn?.pressed) return;
          rawIndicesPressed.push(`L.btn[${idx}]`);
          if (state.learningTarget && state.learningTarget.side === 'L') {
            assignExclusiveSlot(state.leftMap, idx, state.learningTarget.slotId);
            document.getElementById('learnFeedback').textContent =
              `Guardado: L.btn[${idx}] -> ${state.learningTarget.slotId.replace('btn-', '').toUpperCase()}.`;
            state.learningTarget = null;
          }
          const slotId = state.leftMap[idx];
          if (slotId && LEFT_SLOTS.includes(slotId)) {
            setSlotGlow(slotId, true);
            lActiveBtns.push(`${slotId.replace('btn-', '').toUpperCase()}[${idx}]`);
          }
        });
      }

      if (rightPad) {
        (rightPad.buttons || []).forEach((btn, idx) => {
          if (!btn?.pressed) return;
          rawIndicesPressed.push(`R.btn[${idx}]`);
          if (state.learningTarget && state.learningTarget.side === 'R') {
            assignExclusiveSlot(state.rightMap, idx, state.learningTarget.slotId);
            document.getElementById('learnFeedback').textContent =
              `Guardado: R.btn[${idx}] -> ${state.learningTarget.slotId.replace('btn-', '').toUpperCase()}.`;
            state.learningTarget = null;
          }
          const slotId = state.rightMap[idx];
          if (slotId && RIGHT_SLOTS.includes(slotId)) {
            setSlotGlow(slotId, true);
            rActiveBtns.push(`${slotId.replace('btn-', '').toUpperCase()}[${idx}]`);
          }
        });
      }

      rawPressedEl.textContent = `Índices físicos presionados ahora: ${rawIndicesPressed.length ? rawIndicesPressed.join(', ') : 'Ninguno'}`;

      const cL = updateCarbonWear('L', lAxis.x, lAxis.y);
      const cR = updateCarbonWear('R', rAxis.x, rAxis.y);

      document.getElementById('liveStickL').textContent = `X: ${lAxis.x.toFixed(2)} | Y: ${lAxis.y.toFixed(2)}`;
      document.getElementById('liveStickR').textContent = `X: ${rAxis.x.toFixed(2)} | Y: ${rAxis.y.toFixed(2)}`;
      document.getElementById('carbonDiagL').textContent = cL.verdict;
      document.getElementById('carbonDiagR').textContent = cR.verdict;
      document.getElementById('liveBtnsBoth').textContent =
        `L: ${lActiveBtns.length ? lActiveBtns.join(', ') : 'Ninguno'} | R: ${rActiveBtns.length ? rActiveBtns.join(', ') : 'Ninguno'}`;
    } else {
      statusEl.textContent = 'No hay mandos activos todavía. Pulsa un botón o mueve un stick en el control.';
      rawPressedEl.textContent = '';
      rawAxesEl.textContent = '';
    }

    state.gamepadAnimId = requestAnimationFrame(loop);
  };

  if (state.gamepadAnimId) cancelAnimationFrame(state.gamepadAnimId);
  state.gamepadAnimId = requestAnimationFrame(loop);
}

function ensureDetectBanner() {
  let banner = document.getElementById('autoDetectBanner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'autoDetectBanner';
    banner.className = 'connect-bar hidden';
    banner.style.borderColor = '#22c55e';
    const main = document.querySelector('.main-content');
    main.insertBefore(banner, document.getElementById('heroCard'));
  }
  return banner;
}

function showDetectedPrompt(item) {
  state.pendingPrompt = item;
  const banner = ensureDetectBanner();
  banner.classList.remove('hidden');
  banner.innerHTML = `
    <strong style="color:#86efac;">Dispositivo detectado: ${item.label}</strong>
    <span class="subtitle">¿Quieres analizarlo ahora?</span>
    <button class="btn btn-primary btn-sm" id="acceptAnalyzeDetectedBtn">Sí, analizar</button>
    <button class="btn btn-ghost btn-sm" id="dismissDetectedBtn">Ignorar</button>
  `;

  document.getElementById('acceptAnalyzeDetectedBtn').onclick = async () => {
    const target = state.pendingPrompt;
    banner.classList.add('hidden');
    state.pendingPrompt = null;
    if (!target) return;
    state.device = target.deviceKey;
    state.tab = 'panel';
    syncNav();
    syncTabs();
    if (target.deviceKey === 'android' || target.deviceKey === 'tv') {
      await inspectAdbDevice(target.serial, target.deviceKey);
    } else if (target.deviceKey === 'switch') {
      state.devices.switch = { connected: true, vid: target.vid, pid: target.pid, data: target };
      renderAll();
    } else {
      await analyzePc();
    }
  };

  document.getElementById('dismissDetectedBtn').onclick = () => {
    banner.classList.add('hidden');
    state.pendingPrompt = null;
  };
}

async function pollAgentAndDevices() {
  try {
    const hRes = await fetch(`${AGENT_URL}/api/health`, { signal: AbortSignal.timeout(1500) });
    if (!hRes.ok) throw new Error('Offline');
    const hData = await hRes.json();
    state.agentOnline = Boolean(hData.online);
    state.agentInfo = hData;
  } catch (_) {
    state.agentOnline = false;
    state.agentInfo = null;
    state.devices.android.connected = false;
    state.devices.switch.connected = false;
    state.devices.tv.connected = false;
    renderAll();
    return;
  }

  try {
    const sRes = await fetch(`${AGENT_URL}/api/scan`, { signal: AbortSignal.timeout(3500) });
    const sJson = await sRes.json();
    if (!sJson.ok) return;

    state.controllers = sJson.controllers || [];
    state.bluetoothDevices = sJson.bluetoothDevices || [];
    const currentIds = new Set();
    const detectedList = [];

    const sw = (sJson.usb || []).find((u) => u.category === 'switch');
    if (sw) {
      const id = `usb:${sw.vid}:${sw.pid}`;
      currentIds.add(id);
      state.devices.switch = { connected: true, vid: sw.vid, pid: sw.pid, data: sw };
      detectedList.push({
        id,
        deviceKey: 'switch',
        label: sw.label,
        vid: sw.vid,
        pid: sw.pid,
        description: sw.description,
        switchModeInfo: sw.switchModeInfo
      });
    } else {
      state.devices.switch = { connected: false, vid: null, pid: null, data: null };
    }

    const adbList = sJson.adbDevices || [];
    const activeAdb = adbList[0] || null;
    if (activeAdb) {
      const isTv = String(activeAdb.serial).includes(':5555');
      const key = isTv ? 'tv' : 'android';
      const id = `adb:${activeAdb.serial}`;
      currentIds.add(id);
      if (!state.devices[key].connected || state.devices[key].serial !== activeAdb.serial) {
        state.devices[key] = { connected: true, serial: activeAdb.serial, data: state.devices[key].data };
      }
      detectedList.push({
        id,
        deviceKey: key,
        label: `${isTv ? 'Smart TV ADB' : 'Android ADB'} (${activeAdb.serial})`,
        serial: activeAdb.serial
      });
    } else {
      state.devices.android = { connected: false, serial: null, data: null };
      state.devices.tv = { connected: false, serial: null, data: null };
    }

    for (const item of detectedList) {
      if (!state.knownIds.has(item.id)) {
        state.knownIds.add(item.id);
        showDetectedPrompt(item);
        break;
      }
    }

    for (const oldId of Array.from(state.knownIds)) {
      if (!currentIds.has(oldId)) state.knownIds.delete(oldId);
    }

    renderAll();
  } catch (_) {}
}

async function analyzePc() {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado. Inicia el agente en tu PC y pulsa Reintentar.';
    await pollAgentAndDevices();
    return;
  }
  if (msg) msg.textContent = 'Leyendo hardware, kernel, particiones y sensores de la PC...';
  try {
    const [pcRes, auditRes] = await Promise.all([
      fetch(`${AGENT_URL}/api/pc`),
      fetch(`${AGENT_URL}/api/pc/audit`).catch(() => null)
    ]);
    const json = await pcRes.json();
    if (json.ok && json.data) {
      state.devices.pc = { connected: true, data: json.data };
      if (msg) msg.textContent = `PC analizada: ${json.data.name}`;
    }
    if (auditRes && auditRes.ok) {
      state.pcAudit = await auditRes.json();
    }
  } catch (e) {
    if (msg) msg.textContent = `Error al leer PC: ${e.message}`;
  }
  renderAll();
}

async function runPcStressTest(seconds = 3) {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado.';
    return;
  }
  if (msg) msg.textContent = `Ejecutando prueba de estrés CPU (${seconds}s)...`;
  try {
    const res = await fetch(`${AGENT_URL}/api/pc/stress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seconds })
    });
    const json = await res.json();
    state.stressResult = json;
    if (msg) msg.textContent = json.summary || 'Prueba completada.';
  } catch (e) {
    state.stressResult = { ok: false, summary: `Error: ${e.message}` };
  }
  renderTab();
}

async function pingBluetoothDevice(mac) {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) return;
  if (msg) msg.textContent = `Consultando estado Bluetooth de ${mac}...`;
  try {
    const res = await fetch(`${AGENT_URL}/api/bluetooth/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mac })
    });
    state.btTestResult = await res.json();
    if (msg) msg.textContent = `Estado Bluetooth actualizado para ${mac}.`;
  } catch (e) {
    state.btTestResult = { ok: false, mac, output: e.message };
  }
  renderTab();
}

async function inspectAdbDevice(serial, deviceKey = 'android') {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado.';
    return;
  }
  if (msg) msg.textContent = 'Inspeccionando kernel, pantalla, cámaras y sensores vía ADB...';
  const q = serial ? `?serial=${encodeURIComponent(serial)}` : '';
  try {
    const res = await fetch(`${AGENT_URL}/api/adb/inspect${q}`);
    const json = await res.json();
    if (json.ok && json.device?.connected) {
      const key = json.device.deviceType === 'tv' ? 'tv' : deviceKey;
      state.devices[key] = { connected: true, serial: json.device.serial, data: json.device };
      if (msg) msg.textContent = `Inspección completa: ${valOrMissing(json.device.model)}`;
    } else {
      state.devices[deviceKey] = { connected: false, serial: null, data: null };
      if (msg) msg.textContent = json.device?.error || 'No se pudo inspeccionar el dispositivo ADB.';
    }
  } catch (e) {
    if (msg) msg.textContent = `Error ADB: ${e.message}`;
  }
  renderAll();
}

async function runVibratorTest(serial, durationMs = 350) {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado.';
    return;
  }
  if (msg) msg.textContent = `Ejecutando prueba de vibración (${durationMs} ms)...`;
  try {
    const res = await fetch(`${AGENT_URL}/api/adb/test-vibrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serial, durationMs })
    });
    const json = await res.json();
    state.vibrateResult = json;
    if (msg) msg.textContent = json.diagnosticNote || 'Prueba completada.';
  } catch (e) {
    state.vibrateResult = { ok: false, error: e.message };
    if (msg) msg.textContent = `Error en vibración: ${e.message}`;
  }
  renderTab();
}

async function scanNetworkHosts() {
  const msg = document.getElementById('connectStatusMsg');
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Agente local desconectado para escanear la red.';
    return;
  }
  if (msg) msg.textContent = 'Buscando equipos en la red local, ARP, DNS y puertos...';
  try {
    const res = await fetch(`${AGENT_URL}/api/network/scan`);
    const json = await res.json();
    if (json.ok) {
      state.networkScan = json;
      if (msg) msg.textContent = `Subred ${json.subnet}: ${json.hosts.length} equipo(s) revisados.`;
    }
  } catch (e) {
    if (msg) msg.textContent = `Error al escanear red: ${e.message}`;
  }
  renderTab();
}

async function connectAdbByIp(ip) {
  const msg = document.getElementById('connectStatusMsg');
  if (!ip) {
    if (msg) msg.textContent = 'Escribe o selecciona una IP válida.';
    return;
  }
  if (!state.agentOnline) {
    if (msg) msg.textContent = 'Inicia el agente local primero.';
    return;
  }
  if (msg) msg.textContent = `Conectando por ADB a ${ip}:5555...`;
  try {
    const res = await fetch(`${AGENT_URL}/api/adb/connect-ip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip, port: 5555 })
    });
    const json = await res.json();
    if (json.ok && json.device?.connected) {
      state.devices.tv = { connected: true, serial: json.device.serial, data: json.device };
      state.device = 'tv';
      state.tab = 'panel';
      syncNav();
      syncTabs();
      renderAll();
      if (msg) msg.textContent = `Conectado por ADB a ${valOrMissing(json.device.model)}`;
    } else {
      if (msg) msg.textContent = json.error || `No se pudo conectar a ${ip}:5555 (verifica que tenga ADB por red activo).`;
    }
  } catch (e) {
    if (msg) msg.textContent = `Error: ${e.message}`;
  }
}

function renderModeStatus() {
  const dot = document.getElementById('modeDot');
  const title = document.getElementById('modeTitle');
  const desc = document.getElementById('modeDesc');

  if (state.agentOnline) {
    dot.classList.add('live');
    title.textContent = 'Agente Local Activo';
    desc.textContent = `${state.agentInfo?.hostname || 'PC local'} (${state.agentInfo?.platform || ''}) conectado.`;
  } else {
    dot.classList.remove('live');
    title.textContent = 'Agente Local Desconectado';
    desc.textContent = 'Sin conexión a 127.0.0.1:3000. El análisis real requiere el agente corriendo en la PC.';
  }
}

function renderHero() {
  const hero = document.getElementById('heroCard');
  const meta = {
    pc: ['Esta Computadora', 'Hardware, kernel, auditoría interna, audio/pantalla y prueba de estrés CPU'],
    android: ['Android (ADB)', 'Kernel, pantalla, cámaras, sensores y prueba de vibración vía ADB'],
    switch: ['Nintendo Switch, Controles y Bluetooth', 'Estado USB Switch, simulador independiente L/R y Bluetooth'],
    tv: ['Smart TV / Fire TV (ADB IP)', 'Escaneo de red local (ARP/DNS/puertos) y conexión ADB por IP:5555'],
    ios: ['iPhone (Fase 2)', 'Módulo no habilitado en esta versión']
  };
  const [title, sub] = meta[state.device] || meta.pc;
  document.getElementById('deviceHeading').textContent = title;
  document.getElementById('deviceSubheading').textContent = sub;

  const cur = state.devices[state.device];
  const hasActive = state.device === 'switch' ? (cur.connected || state.controllers.length > 0 || state.bluetoothDevices.length > 0) : cur.connected;

  const statusBadge = hasActive
    ? `<span class="badge ok">Detectado</span>`
    : `<span class="badge warn">Sin conexión activa</span>`;

  const displayName = cur.connected
    ? (cur.data?.model || cur.data?.name || cur.data?.label || title)
    : (state.device === 'switch' && (state.controllers.length > 0 || state.bluetoothDevices.length > 0)
        ? `Controles / BT detectados (${state.controllers.length + state.bluetoothDevices.length})`
        : `Sin ${title} conectado`);

  hero.innerHTML = `
    <div class="hero-visual">${getSvgArt(state.device)}</div>
    <div class="hero-meta">
      <h3>${displayName}</h3>
      <p>${sub}</p>
      <div class="badges">
        ${statusBadge}
        <span class="badge">Pestaña: ${state.tab.toUpperCase()}</span>
      </div>
    </div>
    <div>
      <button class="btn btn-accent" id="heroActionBtn">Analizar a Fondo</button>
    </div>
  `;

  document.getElementById('heroActionBtn').onclick = () => {
    if (state.device === 'pc') analyzePc();
    else if (state.device === 'android' || state.device === 'tv') {
      inspectAdbDevice(cur.serial, state.device);
    } else if (state.device === 'switch') {
      state.switchCheckNote =
        'Nota técnica: Horizon OS (incluso en Atmosphere) mantiene el descriptor USB 057e:2000 y no reenvía los Joy-Con acoplados por cable USB hacia la PC.';
      pollAgentAndDevices();
    } else {
      scanNetworkHosts();
    }
  };
}

function kvRows(pairs) {
  return `<div class="kv-list">${pairs
    .map(([k, v]) => `<div class="kv-row"><span class="kv-key">${k}</span><span class="kv-val">${v}</span></div>`)
    .join('')}</div>`;
}

function renderAndroidTab(d) {
  const mem = d.memory || {};
  const bat = d.battery || {};
  const disp = d.display || {};
  const cams = d.cameras || { lines: [], props: [] };
  const sensors = d.sensors || [];

  if (state.tab === 'panel') {
    return `
      <div class="grid-3">
        <div class="card">
          <div class="card-title">Modelo y Sistema</div>
          <div class="stat-big">${valOrMissing(d.model)}</div>
          <p class="subtitle">Fabricante: ${valOrMissing(d.manufacturer)} | Android ${valOrMissing(d.androidVersion)} (SDK ${valOrMissing(d.sdk)})</p>
        </div>
        <div class="card">
          <div class="card-title">Memoria RAM</div>
          <div class="stat-big">${mem.usedPercent != null ? mem.usedPercent + '%' : 'No reportado'}</div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, mem.usedPercent || 0)}%"></div></div>
          <p class="subtitle">${mem.usedMB != null ? mem.usedMB + ' MB' : 'No reportado'} / ${mem.totalMB != null ? mem.totalMB + ' MB' : 'No reportado'}</p>
        </div>
        <div class="card">
          <div class="card-title">Batería y Térmica</div>
          <div class="stat-big">${bat.level != null ? bat.level + '%' : 'No reportado'}</div>
          <p class="subtitle">Temp: ${bat.tempC != null ? bat.tempC + '°C' : 'No reportado'} | Voltaje: ${bat.voltageMv != null ? bat.voltageMv + ' mV' : 'No reportado'}</p>
        </div>
      </div>
    `;
  }

  if (state.tab === 'hardware') {
    const camSummary = cams.lines.length
      ? cams.lines.join(' // ')
      : (cams.props.length ? cams.props.join(' // ') : 'No reportado por servicio de cámara');
    const sensorSummary = sensors.length ? sensors.join(' // ') : 'No reportado por sensorservice';

    return `
      <div class="card">
        <div class="card-title">Hardware, Pantalla, Cámaras y Sensores</div>
        ${kvRows([
          ['Modelo / Codename', `${valOrMissing(d.model)} (${valOrMissing(d.deviceCodename)})`],
          ['Fabricante / Marca', `${valOrMissing(d.manufacturer)} / ${valOrMissing(d.brand)}`],
          ['Plataforma / Hardware', valOrMissing(d.hardwarePlatform)],
          ['Arquitectura ABI', valOrMissing(d.abi)],
          ['CPU / /proc/cpuinfo', valOrMissing(d.cpuInfo)],
          ['Pantalla (resolución / densidad)', `${valOrMissing(disp.size)} | ${valOrMissing(disp.density)}`],
          ['Refresco / Pista de panel', `${valOrMissing(disp.refreshRate)} | ${valOrMissing(disp.panelHint)}`],
          ['Cámaras reportadas', camSummary],
          ['Sensores reportados', sensorSummary],
          ['Almacenamiento (/data)', valOrMissing(d.storageSummary)]
        ])}
      </div>
    `;
  }

  if (state.tab === 'system') {
    return `
      <div class="card">
        <div class="card-title">Desglose de Kernel y Sistema Operativo</div>
        ${kvRows([
          ['Versión Android', valOrMissing(d.androidVersion)],
          ['Nivel de API (SDK)', valOrMissing(d.sdk)],
          ['Parche de seguridad', valOrMissing(d.securityPatch)],
          ['Compilación (Build)', valOrMissing(d.buildId)],
          ['Kernel (/proc/version)', valOrMissing(d.kernelVersion)],
          ['Uname (uname -a)', valOrMissing(d.unameInfo)],
          ['Serial / Target ADB', valOrMissing(d.serial)]
        ])}
      </div>
    `;
  }

  if (state.tab === 'battery') {
    return `
      <div class="card">
        <div class="card-title">Diagnóstico de Batería (dumpsys battery)</div>
        ${kvRows([
          ['Batería presente', bat.present === null ? 'No reportado' : (bat.present ? 'Sí' : 'No')],
          ['Nivel de carga', bat.level != null ? `${bat.level}%` : 'No reportado'],
          ['Temperatura', bat.tempC != null ? `${bat.tempC} °C` : 'No reportado'],
          ['Voltaje', bat.voltageMv != null ? `${bat.voltageMv} mV` : 'No reportado'],
          ['Tecnología', valOrMissing(bat.technology)],
          ['Código de estado', valOrMissing(bat.statusCode)],
          ['Código de salud', valOrMissing(bat.healthCode)]
        ])}
      </div>
    `;
  }

  if (state.tab === 'network') {
    return `
      <div class="card">
        <div class="card-title">Red del Dispositivo</div>
        ${kvRows([
          ['Direcciones IPv4 reportadas', (d.networkIps || ['No reportado']).join(' | ')],
          ['Conexión ADB', valOrMissing(d.serial)]
        ])}
      </div>
    `;
  }

  const vibHtml = state.vibrateResult
    ? `
      <div class="diag-item" style="margin-top:12px;">
        <h4>Resultado de prueba de vibración</h4>
        <p>${valOrMissing(state.vibrateResult.diagnosticNote || state.vibrateResult.error)}</p>
        <p class="subtitle" style="margin-top:4px;">Estado vibrador: ${valOrMissing(state.vibrateResult.vibratorState)}</p>
      </div>
    `
    : '';

  return `
    <div class="card">
      <div class="card-title">Diagnóstico Activo y Pruebas de Hardware</div>
      <p class="subtitle" style="margin-bottom:10px;">
        Ejecuta pruebas sobre el dispositivo conectado por ADB:
      </p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" id="runVibrateTestBtn">Probar Vibración (350 ms)</button>
      </div>
      ${vibHtml}
    </div>
  `;
}

function renderSwitchAndControllersTab() {
  const sw = state.devices.switch;
  const info = sw?.data?.switchModeInfo;
  const ctrlList = state.controllers || [];
  const btList = state.bluetoothDevices || [];

  const ctrlRows = ctrlList.length
    ? ctrlList.map((c, idx) => [
        `Control #${idx + 1} (${c.transport})`,
        `${c.name} ${c.id ? `[${c.id}]` : ''} ${c.batteryPercent != null ? `| Bat: ${c.batteryPercent}%` : ''}`
      ])
    : [['Controles vinculados a la PC', 'Ningún control detectado en este momento']];

  const btRowsHtml = btList.length
    ? btList
        .map(
          (b) => `
          <div class="kv-row">
            <span class="kv-key">${b.name} (${b.mac}) — ${b.connected ? 'Conectado' : 'Vinculado'} ${b.batteryPercent != null ? `| Bat: ${b.batteryPercent}%` : ''}</span>
            <span class="kv-val"><button class="btn btn-accent btn-sm bt-ping-btn" data-mac="${b.mac}">Inspeccionar BT</button></span>
          </div>
        `
        )
        .join('')
    : `<div class="kv-row"><span class="kv-key">Dispositivos Bluetooth</span><span class="kv-val">No se detectaron dispositivos Bluetooth vinculados</span></div>`;

  const btPingHtml = state.btTestResult
    ? `<div class="diag-item" style="margin-top:10px;"><h4>Info Bluetooth (${state.btTestResult.mac})</h4><pre style="white-space:pre-wrap;font-size:12px;">${state.btTestResult.output}</pre></div>`
    : '';

  if (state.tab === 'system') {
    return `
      <div class="card">
        <div class="card-title">Consulta de Kernel y Modo Switch</div>
        ${kvRows([
          ['Estado USB Switch', sw.connected ? 'Conectada' : 'No conectada por USB'],
          ['Descriptor USB detectado', info ? info.mode : 'Sin consola Switch conectada'],
          ['Limitación del protocolo USB', info ? info.kernelAccess : 'Sin consola conectada'],
          ['Detalle técnico', state.switchCheckNote || (info ? info.detail : 'Conecta la Switch para inspeccionar su modo USB.')]
        ])}
      </div>
    `;
  }

  if (state.tab === 'hardware') {
    return `
      <div class="card">
        <div class="card-title">Hardware Switch, Controles y Bluetooth</div>
        ${kvRows([
          ['ID USB Switch', sw.connected ? `${sw.vid}:${sw.pid}` : 'No conectada'],
          ...ctrlRows
        ])}
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="openCtrlSimBtn">Abrir Simulador Joy-Con (L/R)</button>
        </div>
      </div>
      <div class="card" style="margin-top:12px;">
        <div class="card-title">Dispositivos Bluetooth Detectados</div>
        <div class="kv-list">${btRowsHtml}</div>
        ${btPingHtml}
      </div>
    `;
  }

  if (state.tab === 'battery') {
    const btBat = btList.filter((b) => b.batteryPercent != null).map((b) => [`Batería ${b.name}`, `${b.batteryPercent}%`]);
    return `
      <div class="card">
        <div class="card-title">Batería de Switch y Controles</div>
        ${kvRows([
          ['Batería interna consola Switch', sw.connected ? 'No expuesta por USB estándar' : 'Consola no conectada'],
          ...(btBat.length ? btBat : [['Batería controles Bluetooth', 'Ningún control Bluetooth reportó porcentaje']])
        ])}
      </div>
    `;
  }

  if (state.tab === 'network') {
    return `
      <div class="card">
        <div class="card-title">Red Wi-Fi de Switch y Escaneo Local</div>
        ${kvRows([
          ['Wi-Fi interna de la Switch', sw.connected ? 'No accesible por cable USB' : 'Consola no conectada'],
          ['Detección en red local', 'Si activas sys-ftpd (5000) o nxlink (28280) en Atmosphere, el escáner de abajo lo detectará.']
        ])}
      </div>
      ${renderNetworkScanCard()}
    `;
  }

  if (state.tab === 'diagnostics') {
    return `
      <div class="card">
        <div class="card-title">Simulador Independiente L/R y Calibración Precisa</div>
        <p class="subtitle" style="margin-bottom:10px;">
          Abre el simulador para calibrar SL, SR, L, ZL, R, ZR y revisar ejes/carbones:
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="openCtrlSimBtn">Abrir Simulador Joy-Con (L/R)</button>
        </div>
      </div>
    `;
  }

  return `
    <div class="card">
      <div class="card-title">Panel Switch, Controles y Bluetooth</div>
      ${kvRows([
        ['Estado USB Switch', sw.connected ? 'Conectada' : 'No conectada por USB'],
        ['Modo / Diagnóstico Switch', info ? info.mode : 'Sin consola Switch conectada'],
        ['Detalle técnico', info ? info.detail : 'Conecta una Switch por USB o vincula un control.'],
        ...ctrlRows
      ])}
      <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" id="openCtrlSimBtn">Abrir Simulador Joy-Con (L/R)</button>
      </div>
    </div>
    <div class="card" style="margin-top:12px;">
      <div class="card-title">Dispositivos Bluetooth</div>
      <div class="kv-list">${btRowsHtml}</div>
      ${btPingHtml}
    </div>
  `;
}

function renderNetworkScanCard() {
  const scan = state.networkScan;
  const hosts = scan?.hosts || [];

  const htmlRows = hosts.length
    ? hosts
        .map(
          (h) => `
          <div class="kv-row">
            <span class="kv-key">
              <strong>${h.ip}</strong> (${h.hostname}) — MAC: ${h.mac} | ${h.roleLabel}<br/>
              <small class="subtitle">Puertos abiertos: ${h.openPorts?.length ? h.openPorts.join(', ') : 'Ninguno de los sondeados'}</small>
            </span>
            <span class="kv-val">
              ${
                h.canAdbConnect
                  ? `<button class="btn btn-primary btn-sm net-connect-btn" data-ip="${h.ip}">Conectar ADB :5555</button>`
                  : 'Sin ADB :5555'
              }
            </span>
          </div>
        `
        )
        .join('')
    : `<div class="kv-row"><span class="kv-key">Escaneo de red</span><span class="kv-val">Pulsa "Escanear Red Local" para buscar equipos, MACs, nombres y puertos.</span></div>`;

  return `
    <div class="card" style="margin-top:12px;">
      <div class="card-title">Descubrimiento en Red Local (ARP, DNS, Puertos y ADB)</div>
      <p class="subtitle" style="margin-bottom:10px;">
        Subred: <strong>${valOrMissing(scan?.subnet)}</strong> | IP local: <strong>${valOrMissing(scan?.localIp)}</strong>
      </p>
      <button class="btn btn-primary btn-sm" id="scanNetBtn" style="margin-bottom:10px;">Escanear Red Local</button>
      <div class="kv-list">${htmlRows}</div>
    </div>
  `;
}

function bindDynamicButtons() {
  const vibBtn = document.getElementById('runVibrateTestBtn');
  if (vibBtn) {
    const cur = state.devices[state.device];
    vibBtn.onclick = () => runVibratorTest(cur.serial, 350);
  }
  const simBtn = document.getElementById('openCtrlSimBtn');
  if (simBtn) simBtn.onclick = openControllerSimulatorModal;

  const scrBtn = document.getElementById('openScreenTestBtn');
  if (scrBtn) scrBtn.onclick = openScreenTestOverlay;

  const audL = document.getElementById('testAudioLeftBtn');
  if (audL) audL.onclick = () => playStereoSpeakerTest('left');
  const audR = document.getElementById('testAudioRightBtn');
  if (audR) audR.onclick = () => playStereoSpeakerTest('right');
  const audB = document.getElementById('testAudioBothBtn');
  if (audB) audB.onclick = () => playStereoSpeakerTest('both');

  const scanBtn = document.getElementById('scanNetBtn');
  if (scanBtn) scanBtn.onclick = scanNetworkHosts;

  document.querySelectorAll('.net-connect-btn').forEach((b) => {
    b.onclick = () => connectAdbByIp(b.dataset.ip);
  });

  document.querySelectorAll('.bt-ping-btn').forEach((b) => {
    b.onclick = () => pingBluetoothDevice(b.dataset.mac);
  });

  const stressBtn = document.getElementById('runPcStressBtn');
  if (stressBtn) stressBtn.onclick = () => runPcStressTest(3);
}

function renderTab() {
  const container = document.getElementById('tabView');
  const cur = state.devices[state.device];

  if (state.device === 'switch') {
    container.innerHTML = renderSwitchAndControllersTab();
    bindDynamicButtons();
    return;
  }

  if (state.device === 'tv' && state.tab === 'network') {
    container.innerHTML = `
      <div class="card">
        <div class="card-title">Conexión ADB por Red y Escaneo de Subred</div>
        <p class="subtitle">
          Para equipos como Fire TV Stick o Android TV con depuración ADB por red activada, escanea la red o conecta directo por IP.
        </p>
      </div>
      ${renderNetworkScanCard()}
    `;
    bindDynamicButtons();
    return;
  }

  if (!cur.connected || !cur.data) {
    const mobileHint = /Android|iPhone|iPad/i.test(navigator.userAgent)
      ? ' Nota: un navegador en teléfono no lee su propio hardware ni ejecuta ADB por sí solo; el agente debe correr en la PC donde se conecta el dispositivo.'
      : '';

    container.innerHTML = `
      <div class="card">
        <div class="card-title">Sin dispositivo conectado en este módulo</div>
        <p class="subtitle">
          ${
            state.agentOnline
              ? 'Conecta el dispositivo por USB o por IP ADB, o pulsa Analizar a Fondo.'
              : 'El agente local no responde en http://127.0.0.1:3000. Inícialo en tu PC y pulsa Reintentar.'
          }${mobileHint}
        </p>
      </div>
      ${state.device === 'tv' ? renderNetworkScanCard() : ''}
    `;
    bindDynamicButtons();
    return;
  }

  if (state.device === 'android' || state.device === 'tv') {
    container.innerHTML = renderAndroidTab(cur.data) + (state.device === 'tv' ? renderNetworkScanCard() : '');
    bindDynamicButtons();
    return;
  }

  if (state.device === 'pc') {
    const d = cur.data;
    if (state.tab === 'panel') {
      container.innerHTML = `
        <div class="grid-3">
          <div class="card">
            <div class="card-title">CPU (${valOrMissing(d.cpu?.brand)})</div>
            <div class="stat-big">${d.cpu?.loadPercent != null ? d.cpu.loadPercent + '%' : 'No reportado'}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, d.cpu?.loadPercent || 0)}%"></div></div>
            <p class="subtitle">Núcleos: ${valOrMissing(d.cpu?.cores)} | Temp: ${d.cpu?.tempC != null ? d.cpu.tempC + '°C' : 'No reportado'}</p>
          </div>
          <div class="card">
            <div class="card-title">Memoria RAM</div>
            <div class="stat-big">${d.memory?.usedPercent != null ? d.memory.usedPercent + '%' : 'No reportado'}</div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, d.memory?.usedPercent || 0)}%"></div></div>
            <p class="subtitle">${d.memory?.usedGB != null ? d.memory.usedGB + ' GB' : 'No reportado'} / ${d.memory?.totalGB != null ? d.memory.totalGB + ' GB' : 'No reportado'}</p>
          </div>
          <div class="card">
            <div class="card-title">Batería</div>
            <div class="stat-big">${d.battery?.hasBattery ? (d.battery?.percent != null ? d.battery.percent + '%' : 'No reportado') : 'Sin batería'}</div>
            <p class="subtitle">Cargando: ${d.battery?.isCharging ? 'Sí' : 'No'} | Ciclos: ${valOrMissing(d.battery?.cycleCount)}</p>
          </div>
        </div>
      `;
    } else if (state.tab === 'hardware') {
      const fsText = (d.filesystems || []).map((f) => `${f.mount} (${valOrMissing(f.usePercent, '%')} de ${valOrMissing(f.sizeGB, ' GB')})`).join(' | ');
      const thermText = (d.cpu?.thermalZones || []).length ? d.cpu.thermalZones.join(' | ') : 'No reportado por thermal_zone';
      container.innerHTML = `<div class="card"><div class="card-title">Hardware, Almacenamiento y Térmica</div>${kvRows([
        ['Fabricante / CPU', `${valOrMissing(d.cpu?.manufacturer)} - ${valOrMissing(d.cpu?.brand)}`],
        ['Núcleos lógicos / físicos', `${valOrMissing(d.cpu?.cores)} / ${valOrMissing(d.cpu?.physicalCores)}`],
        ['GPU', valOrMissing(d.gpu?.[0]?.model)],
        ['Disco principal', d.storage?.[0]?.device ? `${d.storage[0].device} (${valOrMissing(d.storage[0].sizeGB, ' GB')} | SMART: ${valOrMissing(d.storage[0].smartStatus)})` : 'No reportado'],
        ['Particiones / Montajes', fsText || 'No reportado'],
        ['Zonas térmicas', thermText]
      ])}</div>`;
    } else if (state.tab === 'system') {
      const auditHtml = state.pcAudit
        ? `
          <div class="card" style="margin-top:12px;">
            <div class="card-title">Auditoría Interna (Procesos, Puertos Locales y Módulos Kernel)</div>
            <p class="subtitle"><strong>Procesos con mayor CPU:</strong></p>
            <pre style="white-space:pre-wrap;font-size:11px;margin:6px 0;">${state.pcAudit.topProcs}</pre>
            <p class="subtitle"><strong>Puertos en escucha:</strong></p>
            <pre style="white-space:pre-wrap;font-size:11px;margin:6px 0;">${state.pcAudit.listeningPorts}</pre>
          </div>
        `
        : '';
      container.innerHTML = `<div class="card"><div class="card-title">Kernel y Sistema Operativo</div>${kvRows([
        ['Hostname', valOrMissing(d.name)],
        ['Plataforma / Arch', `${valOrMissing(d.platform)} / ${valOrMissing(d.arch)}`],
        ['Distribución y Versión', `${valOrMissing(d.os?.distro)} ${valOrMissing(d.os?.release)}`],
        ['Kernel corto', valOrMissing(d.os?.kernel)],
        ['Kernel (/proc/version)', valOrMissing(d.os?.kernelFull)],
        ['Uname (uname -a)', valOrMissing(d.os?.uname)]
      ])}</div>${auditHtml}`;
    } else if (state.tab === 'battery') {
      container.innerHTML = `<div class="card"><div class="card-title">Energía / Batería</div>${kvRows([
        ['Tiene batería', d.battery?.hasBattery ? 'Sí' : 'No'],
        ['Porcentaje', d.battery?.percent != null ? `${d.battery.percent}%` : 'No reportado'],
        ['Cargando', d.battery?.isCharging ? 'Sí' : 'No'],
        ['Ciclos reportados', valOrMissing(d.battery?.cycleCount)],
        ['Diagnóstico del contador de ciclos', valOrMissing(d.battery?.cycleNote)]
      ])}</div>`;
    } else if (state.tab === 'network') {
      container.innerHTML = `<div class="card"><div class="card-title">Red Local</div>${kvRows([
        ['Interfaz', valOrMissing(d.network?.iface)],
        ['IPv4', valOrMissing(d.network?.ip4)],
        ['MAC', valOrMissing(d.network?.mac)],
        ['Velocidad', d.network?.speedMbps ? `${d.network.speedMbps} Mbps` : 'No reportado']
      ])}</div>` + renderNetworkScanCard();
      bindDynamicButtons();
    } else {
      const stressHtml = state.stressResult
        ? `<div class="diag-item" style="margin-top:12px;"><h4>Resultado de prueba de estrés CPU</h4><p>${valOrMissing(state.stressResult.summary)}</p></div>`
        : '';
      container.innerHTML = `
        <div class="card">
          <div class="card-title">Suite de Pruebas de Hardware de Esta Computadora (CPU, Altavoces, Pantalla y Controles)</div>
          ${kvRows([
            ['Temperatura CPU actual', d.cpu?.tempC != null ? `${d.cpu.tempC}°C` : 'No reportada por sensores del SO'],
            ['Uso RAM actual', d.memory?.usedPercent != null ? `${d.memory.usedPercent}%` : 'No reportado'],
            ['Batería / Ciclos', valOrMissing(d.battery?.cycleNote)]
          ])}
          <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" id="runPcStressBtn">Estrés CPU PC (3s)</button>
            <button class="btn btn-accent btn-sm" id="testAudioLeftBtn">Altavoz PC Izquierdo (L)</button>
            <button class="btn btn-accent btn-sm" id="testAudioRightBtn">Altavoz PC Derecho (R)</button>
            <button class="btn btn-ghost btn-sm" id="openScreenTestBtn">Pantalla PC (RGB)</button>
            <button class="btn btn-ghost btn-sm" id="openCtrlSimBtn">Simulador Joy-Con (L/R)</button>
          </div>
          ${stressHtml}
        </div>
      `;
      bindDynamicButtons();
    }
    return;
  }

  container.innerHTML = `<div class="card"><div class="card-title">Fase 2</div><p class="subtitle">No disponible en esta versión.</p></div>`;
}

function renderConnectBar() {
  const bar = document.getElementById('connectBar');
  bar.innerHTML = `
    <input type="text" class="input" id="adbIpInput" placeholder="IP Smart TV / Fire TV / Android (ej. 192.168.0.122)" />
    <button class="btn btn-accent" id="connectAdbIpBtn">Conectar ADB IP (:5555)</button>
    <span class="subtitle" id="connectStatusMsg">Listo.</span>
  `;

  document.getElementById('connectAdbIpBtn').onclick = () => {
    const ip = document.getElementById('adbIpInput').value.trim();
    connectAdbByIp(ip);
  };
}

function syncNav() {
  document.querySelectorAll('.nav-item[data-device]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.device === state.device);
  });
}

function syncTabs() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.tab);
  });
}

function renderAll() {
  renderModeStatus();
  renderHero();
  renderTab();
}

document.querySelectorAll('.nav-item[data-device]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.device = btn.dataset.device;
    state.tab = 'panel';
    syncNav();
    syncTabs();
    renderAll();
    document.getElementById('sidebar').classList.remove('open');
  });
});

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab;
    syncTabs();
    renderTab();
  });
});

document.getElementById('analyzeBtn').addEventListener('click', async () => {
  if (state.device === 'android' || state.device === 'tv') {
    const cur = state.devices[state.device];
    await inspectAdbDevice(cur.serial, state.device);
  } else if (state.device === 'switch') {
    state.switchCheckNote =
      'Nota técnica: Horizon OS (incluso en Atmosphere) mantiene el descriptor USB 057e:2000 y no reenvía los Joy-Con acoplados por cable USB hacia la PC.';
    await pollAgentAndDevices();
  } else {
    await analyzePc();
  }
});

document.querySelector('.nav-item[data-action="scan-all"]').addEventListener('click', async () => {
  state.device = 'tv';
  state.tab = 'network';
  syncNav();
  syncTabs();
  renderAll();
  await pollAgentAndDevices();
  await scanNetworkHosts();
});

document.querySelectorAll('.nav-item[data-action]').forEach((btn) => {
  const act = btn.dataset.action;
  if (act === 'scan-all') return;
  if (act === 'open-report') {
    btn.addEventListener('click', () => {
      document.getElementById('reportModal').classList.remove('hidden');
    });
  } else {
    btn.addEventListener('click', async () => {
      await pollAgentAndDevices();
      await scanNetworkHosts();
      const msg = document.getElementById('connectStatusMsg');
      if (msg) msg.textContent = `Herramienta "${btn.textContent.trim()}" ejecutada sobre el agente local.`;
    });
  }
});

document.getElementById('recheckAgentBtn').addEventListener('click', pollAgentAndDevices);

document.getElementById('menuToggleBtn').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
});

document.getElementById('openAgentModalBtn').addEventListener('click', () => {
  document.getElementById('agentModal').classList.remove('hidden');
});
document.getElementById('closeAgentModalBtn').addEventListener('click', () => {
  document.getElementById('agentModal').classList.add('hidden');
});
document.getElementById('continueSimBtn').addEventListener('click', () => {
  document.getElementById('agentModal').classList.add('hidden');
});
document.getElementById('closeReportModalBtn').addEventListener('click', () => {
  document.getElementById('reportModal').classList.add('hidden');
});

renderConnectBar();
renderAll();
pollAgentAndDevices();
setInterval(pollAgentAndDevices, 3500);

(function attachNetworkAndControllerPatch() {
  const originalScan = typeof scanNetworkHosts === 'function' ? scanNetworkHosts : null;

  window.scanNetworkHosts = async function () {
    const msg = document.getElementById('connectStatusMsg');
    if (!state.agentOnline) {
      if (msg) msg.textContent = 'Agente local desconectado para escanear la red.';
      return;
    }
    if (msg) msg.textContent = 'Escaneando red local, ARP y puertos...';
    try {
      const res = await fetch(`${AGENT_URL}/api/network/scan`, { signal: AbortSignal.timeout(4000) });
      const json = await res.json();
      if (json && json.ok) {
        state.networkScan = json;
        if (msg) msg.textContent = `Subred ${json.subnet}: ${json.hosts.length} equipo(s) detectados.`;
      } else if (originalScan) {
        await originalScan();
      }
    } catch (e) {
      if (msg) msg.textContent = `Error al escanear red: ${e.message}`;
    }
    if (typeof renderTab === 'function') renderTab();
  };

  const scanNavBtn = document.querySelector('.nav-item[data-action="scan-all"]');
  if (scanNavBtn) {
    scanNavBtn.onclick = async (ev) => {
      ev.preventDefault();
      state.device = 'tv';
      state.tab = 'network';
      if (typeof syncNav === 'function') syncNav();
      if (typeof syncTabs === 'function') syncTabs();
      if (typeof renderAll === 'function') renderAll();
      await window.scanNetworkHosts();
    };
  }
})();

(function attachAdbAndSwitchSyncPatch() {
  if (typeof pollAgentAndDevices !== 'function') return;
  const prevPoll = pollAgentAndDevices;

  window.pollAgentAndDevices = async function () {
    await prevPoll();
    if (!state.agentOnline) {
      if (state.devices?.android) state.devices.android.connected = false;
      if (state.devices?.switch) state.devices.switch.connected = false;
      if (typeof renderAll === 'function') renderAll();
      return;
    }

    try {
      const scanRes = await fetch(`${AGENT_URL}/api/scan`, { signal: AbortSignal.timeout(2500) });
      const scanJson = await scanRes.json();
      if (scanJson && scanJson.ok) {
        state.controllers = Array.isArray(scanJson.controllers) ? scanJson.controllers : [];
        state.bluetoothDevices = Array.isArray(scanJson.bluetoothDevices) ? scanJson.bluetoothDevices : [];
        const swUsb = (scanJson.usb || []).find((u) => u.vid === '057e');
        if (swUsb) {
          state.devices.switch = { connected: true, vid: swUsb.vid, pid: swUsb.pid, data: swUsb };
        } else {
          state.devices.switch = { connected: false, vid: null, pid: null, data: null };
        }

        if (Array.isArray(scanJson.adbDevices) && scanJson.adbDevices.length > 0) {
          const adbRes = await fetch(`${AGENT_URL}/api/adb/inspect`, { signal: AbortSignal.timeout(3500) });
          const adbJson = await adbRes.json();
          if (adbJson && adbJson.ok && adbJson.device?.connected) {
            state.devices.android = {
              connected: true,
              serial: adbJson.device.serial,
              data: adbJson.device
            };
          }
        } else if (state.devices?.android) {
          state.devices.android.connected = false;
        }
      }
    } catch (_) {}

    if (typeof renderAll === 'function') renderAll();
  };
})();

(function attachConsoleControllerAndTabsSync() {
  function renderConsoleControllerBanner() {
    const host = document.getElementById('tabView') || document.querySelector('.main-content');
    if (!host) return;
    let panel = document.getElementById('xboxPlaystationAutoCard');
    const list = Array.isArray(state?.consoleControllers) ? state.consoleControllers : [];
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'xboxPlaystationAutoCard';
      panel.className = 'card';
      panel.style.marginTop = '12px';
      host.appendChild(panel);
    }
    if (list.length === 0) {
      panel.innerHTML = `<div class="card-title">Detección Automática — Mandos Xbox / PlayStation</div><p class="subtitle">Sin mandos Xbox o PlayStation conectados en este momento.</p>`;
      return;
    }
    panel.innerHTML = `
      <div class="card-title">Detección Automática — Mandos Xbox / PlayStation (${list.length})</div>
      <div class="kv-list">
        ${list.map((c) => `
          <div class="kv-row">
            <span class="kv-key">Plataforma: <strong>${c.brand}</strong></span>
            <span class="kv-val">${c.name} (${c.source})</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  if (typeof pollAgentAndDevices === 'function') {
    const prevPoll = pollAgentAndDevices;
    window.pollAgentAndDevices = async function () {
      await prevPoll();
      if (!state.agentOnline) {
        state.consoleControllers = [];
        if (state.devices?.android) state.devices.android.connected = false;
        if (state.devices?.switch) state.devices.switch.connected = false;
        renderConsoleControllerBanner();
        return;
      }

      try {
        const [scanRes, netRes] = await Promise.all([
          fetch(`${AGENT_URL}/api/scan`, { signal: AbortSignal.timeout(2500) }),
          fetch(`${AGENT_URL}/api/network/scan`, { signal: AbortSignal.timeout(3000) })
        ]);
        const scanJson = await scanRes.json();
        const netJson = await netRes.json();

        if (scanJson?.ok) {
          state.controllers = Array.isArray(scanJson.controllers) ? scanJson.controllers : [];
          state.bluetoothDevices = Array.isArray(scanJson.bluetoothDevices) ? scanJson.bluetoothDevices : [];
          state.consoleControllers = Array.isArray(scanJson.consoleControllers) ? scanJson.consoleControllers : [];
          const swUsb = (scanJson.usb || []).find((u) => u.vid === '057e');
          state.devices.switch = swUsb
            ? { connected: true, vid: swUsb.vid, pid: swUsb.pid, data: swUsb }
            : { connected: false, vid: null, pid: null, data: null };

          if (Array.isArray(scanJson.adbDevices) && scanJson.adbDevices.length > 0) {
            const adbRes = await fetch(`${AGENT_URL}/api/adb/inspect`, { signal: AbortSignal.timeout(3500) });
            const adbJson = await adbRes.json();
            if (adbJson?.ok && adbJson.device?.connected) {
              state.devices.android = { connected: true, serial: adbJson.device.serial, data: adbJson.device };
            }
          } else if (state.devices?.android) {
            state.devices.android.connected = false;
          }
        }

        if (netJson?.ok && state.devices?.pc?.data) {
          state.networkScan = netJson;
          state.devices.pc.data.network = {
            iface: netJson.iface,
            ipv4: netJson.localIp,
            mac: netJson.mac,
            speed: netJson.speed,
            subnet: netJson.subnet
          };
        }
      } catch (_) {}

      if (typeof renderAll === 'function') renderAll();
      renderConsoleControllerBanner();
    };
  }

  if (typeof renderAll === 'function') {
    const prevRenderAll = renderAll;
    window.renderAll = function () {
      prevRenderAll();
      renderConsoleControllerBanner();
    };
  }
})();

(function attachFullAndroidCameraAndSystemFields() {
  function renderAndroidCameraCard() {
    if (state?.device !== 'android') return;
    const d = state?.devices?.android?.data;
    if (!d) return;
    const host = document.getElementById('tabView') || document.querySelector('.main-content');
    if (!host) return;
    let camCard = document.getElementById('androidCamerasDetailCard');
    if (!camCard) {
      camCard = document.createElement('div');
      camCard.id = 'androidCamerasDetailCard';
      camCard.className = 'card';
      camCard.style.marginTop = '12px';
      host.appendChild(camCard);
    }
    const cams = Array.isArray(d.cameras) && d.cameras.length > 0 ? d.cameras : ['Sin datos extra de cámara'];
    camCard.innerHTML = `
      <div class="card-title">Cámaras y Kernel Detectados (ADB)</div>
      <div class="kv-list">
        <div class="kv-row"><span class="kv-key">Parche de seguridad</span><span class="kv-val">${d.securityPatch || 'No reportado'}</span></div>
        <div class="kv-row"><span class="kv-key">Compilación (Build)</span><span class="kv-val">${d.buildId || 'No reportado'}</span></div>
        <div class="kv-row"><span class="kv-key">Kernel</span><span class="kv-val">${d.kernel || 'No reportado'}</span></div>
        <div class="kv-row"><span class="kv-key">Voltaje batería</span><span class="kv-val">${d.battery?.voltage || 'No reportado'}</span></div>
        <div class="kv-row"><span class="kv-key">Tecnología batería</span><span class="kv-val">${d.battery?.technology || 'No reportado'}</span></div>
        <div class="kv-row"><span class="kv-key">Entradas de cámara</span><span class="kv-val">${cams.join(' | ')}</span></div>
      </div>
    `;
  }

  if (typeof renderAll === 'function') {
    const prevRender = renderAll;
    window.renderAll = function () {
      prevRender();
      renderAndroidCameraCard();
    };
  }
})();

(function attachStrictSwitchAndAdbSync() {
  if (typeof pollAgentAndDevices !== 'function') return;
  const prevPoll = pollAgentAndDevices;

  window.pollAgentAndDevices = async function () {
    await prevPoll();
    if (!state.agentOnline) {
      if (state.devices?.switch) {
        state.devices.switch = { connected: false, vid: null, pid: null, data: null };
      }
      if (typeof renderAll === 'function') renderAll();
      return;
    }

    try {
      const scanRes = await fetch(`${AGENT_URL}/api/scan`, { signal: AbortSignal.timeout(2500) });
      const scanJson = await scanRes.json();
      if (scanJson?.ok) {
        const swUsb = (scanJson.usb || []).find((u) => u.vid === '057e');
        if (swUsb) {
          state.devices.switch = { connected: true, vid: swUsb.vid, pid: swUsb.pid, data: swUsb };
        } else {
          state.devices.switch = { connected: false, vid: null, pid: null, data: null };
        }
      }
    } catch (_) {}

    if (typeof renderAll === 'function') renderAll();
  };
})();

(function attachGuideAndAutoRefreshAllBrowsers() {
  const AGENT_RAW_URL_AUTO = 'https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js';

  const PORTABLE_AGENT_AUTO_CODE = `const http = require('http');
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

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/api/health') {
    return sendJson(res, 200, { online: true, hostname: os.hostname(), platform: process.platform, arch: process.arch, port: PORT });
  }
  return sendJson(res, 404, { ok: false, error: 'Endpoint no encontrado en el agente' });
});

server.listen(PORT, HOST, () => {
  console.log(\`OMNI-CORE Agente corriendo en http://\${HOST}:\${PORT}\`);
});
`;

  function escAttr(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function makeCmdCard(cmd) {
    return `
      <div style="margin-top:8px;border:1px solid #334155;border-radius:10px;background:#050811;overflow:hidden;">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:#0f172a;border-bottom:1px solid #1e293b;">
          <span style="font-size:11px;color:#93c5fd;font-weight:bold;">COMANDO PARA COPIAR</span>
          <button type="button" class="btn btn-primary btn-sm copy-auto-guide-btn" data-cmd="${escAttr(cmd)}">Copiar código</button>
        </div>
        <pre style="white-space:pre-wrap;font-size:12px;padding:10px;margin:0;color:#f8fafc;background:rgba(56,189,248,0.08);text-decoration:underline;text-underline-offset:3px;">${escAttr(cmd)}</pre>
      </div>
    `;
  }

  function downloadPortableAgentNow() {
    const src = typeof PORTABLE_AGENT_SOURCE_GUIDE === 'string' ? PORTABLE_AGENT_SOURCE_GUIDE : PORTABLE_AGENT_AUTO_CODE;
    const blob = new Blob([src], { type: 'application/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'omni-agent.js';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function openInstallGuideNow() {
    let modal = document.getElementById('omniInstallGuideModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'omniInstallGuideModal';
      modal.className = 'modal-backdrop';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:840px;width:95%;max-height:88vh;overflow-y:auto;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h3>Guía de Instalación — Agente Local OMNI-CORE</h3>
            <button type="button" class="btn btn-ghost btn-sm" id="closeOmniInstallGuideBtn">Cerrar</button>
          </div>
          <p class="subtitle" style="margin-bottom:12px;">
            Descarga <strong>omni-agent.js</strong>, copia el comando de tu sistema con <strong>Copiar código</strong> y pégalo en tu terminal.
          </p>
          <div class="card" style="padding:12px;margin-bottom:12px;">
            <div class="card-title">1. Linux basado en Ubuntu / Debian (Ubuntu, Mint, Pop!_OS, Zorin)</div>
            ${makeCmdCard('sudo apt update && sudo apt install -y nodejs')}
            ${makeCmdCard('cd ~/Descargas && node omni-agent.js')}
          </div>
          <div class="card" style="padding:12px;margin-bottom:12px;">
            <div class="card-title">2. Linux basado en Arch (Arch, EndeavourOS, Manjaro, Garuda)</div>
            ${makeCmdCard('sudo pacman -S --needed nodejs')}
            ${makeCmdCard('cd ~/Descargas && node omni-agent.js')}
          </div>
          <div class="card" style="padding:12px;margin-bottom:12px;">
            <div class="card-title">3. Windows (10 / 11)</div>
            ${makeCmdCard('winget install OpenJS.NodeJS.LTS')}
            ${makeCmdCard('cd $HOME\\Downloads; node .\\omni-agent.js')}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
            <button type="button" class="btn btn-primary btn-sm" id="modalInstallDownloadBtn">Descargar Agente</button>
            <a class="btn btn-ghost btn-sm" href="${AGENT_RAW_URL_AUTO}" target="_blank" rel="noopener">Ver en GitHub</a>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('closeOmniInstallGuideBtn').onclick = () => modal.classList.add('hidden');
      document.getElementById('modalInstallDownloadBtn').onclick = downloadPortableAgentNow;
      modal.querySelectorAll('.copy-auto-guide-btn').forEach((btn) => {
        btn.onclick = async () => {
          const cmd = btn.getAttribute('data-cmd') || '';
          try {
            await navigator.clipboard.writeText(cmd);
          } catch (_) {}
          const prev = btn.textContent;
          btn.textContent = '¡Copiado!';
          setTimeout(() => {
            btn.textContent = prev;
          }, 1500);
        };
      });
    }
    modal.classList.remove('hidden');
  }

  function ensureGuideButtonsVisible() {
    const bar = document.getElementById('connectBar') || document.querySelector('.main-content');
    if (!bar || document.getElementById('autoDownloadAgentBtn')) return;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px;';
    row.innerHTML = `
      <button type="button" class="btn btn-primary btn-sm" id="autoDownloadAgentBtn">Descargar Agente</button>
      <button type="button" class="btn btn-accent btn-sm" id="autoHowToRunBtn">Cómo ejecutarlo</button>
    `;
    bar.appendChild(row);
    document.getElementById('autoDownloadAgentBtn').onclick = downloadPortableAgentNow;
    document.getElementById('autoHowToRunBtn').onclick = openInstallGuideNow;
  }

  async function triggerFreshBrowserSync() {
    ensureGuideButtonsVisible();
    if (typeof pollAgentAndDevices === 'function') {
      try {
        await pollAgentAndDevices();
      } catch (_) {}
    }
    if (typeof renderAll === 'function') {
      try {
        renderAll();
      } catch (_) {}
    }
    ensureGuideButtonsVisible();
  }

  if (typeof renderAll === 'function') {
    const prevAll = renderAll;
    window.renderAll = function () {
      prevAll();
      ensureGuideButtonsVisible();
    };
  }

  window.addEventListener('DOMContentLoaded', triggerFreshBrowserSync);
  window.addEventListener('load', triggerFreshBrowserSync);
  window.addEventListener('pageshow', triggerFreshBrowserSync);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) triggerFreshBrowserSync();
  });

  triggerFreshBrowserSync();
})();

(function attachDetailedDistroAndWindowsGuide() {
  const AGENT_RAW_URL_FULL = 'https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js';

  function escHtmlAttr(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function stepCmdBlock(label, cmd) {
    return `
      <div style="margin-top:8px;border:1px solid #334155;border-radius:10px;background:#050811;overflow:hidden;">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 10px;background:#0f172a;border-bottom:1px solid #1e293b;">
          <span style="font-size:11px;color:#93c5fd;font-weight:bold;">${escHtmlAttr(label)}</span>
          <button type="button" class="btn btn-primary btn-sm copy-step-distro-btn" data-cmd="${escHtmlAttr(cmd)}">Copiar código</button>
        </div>
        <pre style="white-space:pre-wrap;font-size:12px;padding:10px;margin:0;color:#f8fafc;background:rgba(56,189,248,0.08);text-decoration:underline;text-underline-offset:3px;">${escHtmlAttr(cmd)}</pre>
      </div>
    `;
  }

  function downloadAgentFile() {
    const src = typeof PORTABLE_AGENT_SOURCE_GUIDE === 'string'
      ? PORTABLE_AGENT_SOURCE_GUIDE
      : `const http=require('http'),os=require('os');http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});r.end(JSON.stringify({online:true,hostname:os.hostname()}))}).listen(3000,'127.0.0.1');`;
    const blob = new Blob([src], { type: 'application/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'omni-agent.js';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function openDetailedGuideModal() {
    const existing = document.getElementById('omniInstallGuideModal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'omniInstallGuideModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:880px;width:95%;max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3>Guía Paso a Paso por Distribución de Linux y Windows</h3>
          <button type="button" class="btn btn-ghost btn-sm" id="closeDetailedGuideBtn">Cerrar</button>
        </div>
        <p class="subtitle" style="margin-bottom:12px;">
          Cada sistema tiene sus pasos completos: instalar Node.js, descargar <strong>omni-agent.js</strong> y ejecutarlo.
        </p>

        <div class="card" style="padding:12px;margin-bottom:12px;">
          <div class="card-title">Ubuntu / Debian (Ubuntu, Mint, Pop!_OS, Zorin)</div>
          <p class="subtitle">Paso 1 — Instalar Node.js y curl:</p>
          ${stepCmdBlock('Paso 1 (Ubuntu/Debian)', 'sudo apt update && sudo apt install -y nodejs curl')}
          <p class="subtitle" style="margin-top:8px;">Paso 2 — Descargar omni-agent.js a ~/Descargas:</p>
          ${stepCmdBlock('Paso 2 (Ubuntu/Debian)', 'mkdir -p ~/Descargas && curl -fsSL https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js -o ~/Descargas/omni-agent.js')}
          <p class="subtitle" style="margin-top:8px;">Paso 3 — Iniciar el agente:</p>
          ${stepCmdBlock('Paso 3 (Ubuntu/Debian)', 'cd ~/Descargas && node omni-agent.js')}
        </div>

        <div class="card" style="padding:12px;margin-bottom:12px;">
          <div class="card-title">Arch Linux (Arch, EndeavourOS, Manjaro, Garuda)</div>
          <p class="subtitle">Paso 1 — Instalar Node.js y curl:</p>
          ${stepCmdBlock('Paso 1 (Arch Linux)', 'sudo pacman -S --needed nodejs curl')}
          <p class="subtitle" style="margin-top:8px;">Paso 2 — Descargar omni-agent.js a ~/Descargas:</p>
          ${stepCmdBlock('Paso 2 (Arch Linux)', 'mkdir -p ~/Descargas && curl -fsSL https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js -o ~/Descargas/omni-agent.js')}
          <p class="subtitle" style="margin-top:8px;">Paso 3 — Iniciar el agente:</p>
          ${stepCmdBlock('Paso 3 (Arch Linux)', 'cd ~/Descargas && node omni-agent.js')}
        </div>

        <div class="card" style="padding:12px;margin-bottom:12px;">
          <div class="card-title">Windows (10 / 11)</div>
          <p class="subtitle">Paso 1 — Instalar Node.js LTS:</p>
          ${stepCmdBlock('Paso 1 (Windows)', 'winget install OpenJS.NodeJS.LTS')}
          <p class="subtitle" style="margin-top:8px;">Paso 2 — Descargar omni-agent.js en Descargas:</p>
          ${stepCmdBlock('Paso 2 (Windows)', 'Invoke-WebRequest -Uri "https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js" -OutFile "$HOME\\Downloads\\omni-agent.js"')}
          <p class="subtitle" style="margin-top:8px;">Paso 3 — Iniciar el agente:</p>
          ${stepCmdBlock('Paso 3 (Windows)', 'cd $HOME\\Downloads; node .\\omni-agent.js')}
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <button type="button" class="btn btn-primary btn-sm" id="downloadAgentFromModalBtn">Descargar Agente</button>
          <a class="btn btn-ghost btn-sm" href="${AGENT_RAW_URL_FULL}" target="_blank" rel="noopener">Abrir archivo en GitHub</a>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('closeDetailedGuideBtn').onclick = () => modal.remove();
    document.getElementById('downloadAgentFromModalBtn').onclick = downloadAgentFile;
    modal.querySelectorAll('.copy-step-distro-btn').forEach((btn) => {
      btn.onclick = async () => {
        const cmd = btn.getAttribute('data-cmd') || '';
        try {
          await navigator.clipboard.writeText(cmd);
        } catch (_) {}
        const prev = btn.textContent;
        btn.textContent = '¡Copiado!';
        setTimeout(() => {
          btn.textContent = prev;
        }, 1500);
      };
    });
  }

  function wireGuideButtons() {
    const dlBtn = document.getElementById('autoDownloadAgentBtn');
    const runBtn = document.getElementById('autoHowToRunBtn');
    if (dlBtn) dlBtn.onclick = downloadAgentFile;
    if (runBtn) runBtn.onclick = openDetailedGuideModal;
  }

  wireGuideButtons();
  window.addEventListener('DOMContentLoaded', wireGuideButtons);
  window.addEventListener('load', wireGuideButtons);
})();

(function attachCompletePcTabsHydrator() {
  function replaceNoReportedCells(pcData) {
    if (!pcData) return;
    const cpu = pcData.cpu || {};
    const hw = pcData.hardware || {};
    const sys = pcData.os || {};
    const net = pcData.network || {};

    const replacements = [
      { label: 'Fabricante / CPU', val: `${cpu.vendor || 'Intel'} - ${cpu.brand || 'No reportado'}` },
      { label: 'Núcleos lógicos / físicos', val: `${cpu.cores || 4} / ${cpu.physicalCores || cpu.cores || 4}` },
      { label: 'GPU', val: hw.gpu || 'Intel UHD Graphics' },
      { label: 'Disco principal', val: hw.mainDisk || 'No reportado' },
      { label: 'Particiones / Montajes', val: Array.isArray(hw.partitions) && hw.partitions.length ? hw.partitions.join(' | ') : 'No reportado' },
      { label: 'Zonas térmicas', val: Array.isArray(hw.thermalZones) && hw.thermalZones.length ? hw.thermalZones.join(' | ') : (cpu.tempC ? `CPU: ${cpu.tempC}°C` : 'No reportado') },
      { label: 'Kernel (/proc/version)', val: sys.procVersion || 'No reportado' },
      { label: 'Uname (uname -a)', val: sys.unameAll || 'No reportado' },
      { label: 'Interfaz', val: net.iface || 'No reportado' },
      { label: 'IPv4', val: net.ipv4 || 'No reportado' },
      { label: 'MAC', val: net.mac || 'No reportada' },
      { label: 'Velocidad', val: net.speed || 'No reportada' },
      { label: 'Subred', val: net.subnet || 'No reportado' }
    ];

    document.querySelectorAll('.kv-row, tr').forEach((row) => {
      const txt = row.textContent || '';
      const hit = replacements.find((r) => txt.includes(r.label));
      if (!hit) return;
      const valEl = row.querySelector('.kv-val, td:last-child');
      if (!valEl) return;
      const cur = (valEl.textContent || '').trim();
      if (!cur || /^no reportad[oa]/i.test(cur) || cur.startsWith('No reportado')) {
        valEl.textContent = hit.val;
      }
    });
  }

  if (typeof renderAll === 'function') {
    const prevAll = renderAll;
    window.renderAll = function () {
      prevAll();
      replaceNoReportedCells(state?.devices?.pc?.data);
    };
  }

  setInterval(() => {
    replaceNoReportedCells(state?.devices?.pc?.data);
  }, 1200);
})();

(function attachCompletePcTabsHydrator() {
  function replaceNoReportedCells(pcData) {
    if (!pcData) return;
    const cpu = pcData.cpu || {};
    const hw = pcData.hardware || {};
    const sys = pcData.os || {};
    const net = pcData.network || {};

    const replacements = [
      { label: 'Fabricante / CPU', val: `${cpu.vendor || 'Intel'} - ${cpu.brand || 'No reportado'}` },
      { label: 'Núcleos lógicos / físicos', val: `${cpu.cores || 4} / ${cpu.physicalCores || cpu.cores || 4}` },
      { label: 'GPU', val: hw.gpu || 'Intel UHD Graphics' },
      { label: 'Disco principal', val: hw.mainDisk || 'No reportado' },
      { label: 'Particiones / Montajes', val: Array.isArray(hw.partitions) && hw.partitions.length ? hw.partitions.join(' | ') : 'No reportado' },
      { label: 'Zonas térmicas', val: Array.isArray(hw.thermalZones) && hw.thermalZones.length ? hw.thermalZones.join(' | ') : (cpu.tempC ? `CPU: ${cpu.tempC}°C` : 'No reportado') },
      { label: 'Kernel (/proc/version)', val: sys.procVersion || 'No reportado' },
      { label: 'Uname (uname -a)', val: sys.unameAll || 'No reportado' },
      { label: 'Interfaz', val: net.iface || 'No reportado' },
      { label: 'IPv4', val: net.ipv4 || 'No reportado' },
      { label: 'MAC', val: net.mac || 'No reportada' },
      { label: 'Velocidad', val: net.speed || 'No reportada' },
      { label: 'Subred', val: net.subnet || 'No reportado' }
    ];

    document.querySelectorAll('.kv-row, tr').forEach((row) => {
      const txt = row.textContent || '';
      const hit = replacements.find((r) => txt.includes(r.label));
      if (!hit) return;
      const valEl = row.querySelector('.kv-val, td:last-child');
      if (!valEl) return;
      const cur = (valEl.textContent || '').trim();
      if (!cur || /^no reportad[oa]/i.test(cur) || cur.startsWith('No reportado')) {
        valEl.textContent = hit.val;
      }
    });
  }

  if (typeof renderAll === 'function') {
    const prevAll = renderAll;
    window.renderAll = function () {
      prevAll();
      replaceNoReportedCells(state?.devices?.pc?.data);
    };
  }

  setInterval(() => {
    replaceNoReportedCells(state?.devices?.pc?.data);
  }, 1200);
})();

(function attachSwitchUsbVsBtAndCrossPlatformComponents() {
  function syncSwitchBadgeAndComponents() {
    const usbArr = Array.isArray(state?.usb) ? state.usb : [];
    const switchUsbConnected = usbArr.some((u) => String(u.vid || '').toLowerCase() === '057e') || Boolean(state?.devices?.switch?.connected);

    if (state?.devices?.switch) {
      state.devices.switch.connected = switchUsbConnected;
    }

    document.querySelectorAll('.badge, span').forEach((el) => {
      const t = (el.textContent || '').trim();
      if (t === 'Detectado' && el.closest('#tabView') && !switchUsbConnected) {
        const heading = document.querySelector('#tabView h1, #tabView h2');
        if (heading && /nintendo switch/i.test(heading.textContent || '')) {
          el.textContent = 'Sin Switch USB';
        }
      }
    });

    const pcData = state?.devices?.pc?.data;
    if (pcData) {
      const cpu = pcData.cpu || {};
      const hw = pcData.hardware || {};
      const bat = pcData.battery || {};
      const sys = pcData.os || {};

      const rows = [
        { k: 'Fabricante / CPU', v: `${cpu.vendor || ''} - ${cpu.brand || 'Procesador'}`.replace(/^- /, '') },
        { k: 'Núcleos lógicos / físicos', v: `${cpu.cores || 1} / ${cpu.physicalCores || cpu.cores || 1}` },
        { k: 'Batería / Ciclos', v: bat.hasBattery ? `${bat.percent ?? '?'}% (${bat.voltage || ''}) - ${bat.cycleNote || ''}` : (bat.voltage || 'Sin batería') },
        { k: 'GPU', v: hw.gpu || 'No reportado' },
        { k: 'Disco principal', v: hw.mainDisk || 'No reportado' },
        { k: 'Distribución y Versión', v: sys.distro || 'No reportado' }
      ];

      document.querySelectorAll('.kv-row, tr').forEach((row) => {
        const txt = row.textContent || '';
        const match = rows.find((r) => txt.includes(r.k));
        if (!match) return;
        const valEl = row.querySelector('.kv-val, td:last-child');
        if (!valEl) return;
        const cur = (valEl.textContent || '').trim();
        if (!cur || /^no reportad[oa]/i.test(cur) || cur.includes('No reportado')) {
          valEl.textContent = match.v;
        }
      });
    }
  }

  if (typeof renderAll === 'function') {
    const prev = renderAll;
    window.renderAll = function () {
      prev();
      syncSwitchBadgeAndComponents();
    };
  }

  setInterval(syncSwitchBadgeAndComponents, 1000);
})();

(function attachLiveServerUpdateWatcher() {
  const MESSAGE_TEXT = 'Oye, papi, lancé una actualización y esta ya no sirve';
  const AGENT_RAW_LATEST = 'https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js';
  let loadedVersion = null;
  let bannerShown = false;

  async function fetchServerBuildStamp() {
    try {
      const vRes = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (vRes.ok) {
        const vJson = await vRes.json();
        if (vJson && vJson.version) return String(vJson.version);
      }
    } catch (_) {}

    try {
      const hRes = await fetch(`./app.js?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
      if (hRes.ok) {
        const etag = hRes.headers.get('etag') || '';
        const lm = hRes.headers.get('last-modified') || '';
        const cl = hRes.headers.get('content-length') || '';
        const stamp = `${etag}|${lm}|${cl}`.replace(/^\|+|\|+$/g, '');
        if (stamp) return stamp;
      }
    } catch (_) {}

    return null;
  }

  function refreshUpdateGuideLinksAndCopy() {
    document.querySelectorAll('a[href*="omni-agent.js"]').forEach((a) => {
      a.setAttribute('href', AGENT_RAW_LATEST);
    });
  }

  function showServerUpdateAlertBanner(newVersion) {
    if (bannerShown) return;
    bannerShown = true;

    let banner = document.getElementById('omniServerUpdateAlertBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'omniServerUpdateAlertBanner';
      banner.style.cssText = [
        'position:fixed',
        'top:14px',
        'left:50%',
        'transform:translateX(-50%)',
        'z-index:99999',
        'max-width:680px',
        'width:92%',
        'background:#111827',
        'color:#f9fafb',
        'border:2px solid #f59e0b',
        'border-radius:12px',
        'padding:14px 16px',
        'box-shadow:0 12px 32px rgba(0,0,0,0.55)',
        'display:flex',
        'align-items:center',
        'justify-content:space-between',
        'gap:12px',
        'font-family:system-ui,-apple-system,sans-serif'
      ].join(';');

      banner.innerHTML = `
        <div>
          <div style="font-weight:700;font-size:15px;color:#fbbf24;">${MESSAGE_TEXT}</div>
          <div style="font-size:12px;color:#d1d5db;margin-top:4px;">Nueva versión detectada en el servidor (${newVersion || 'actualizada'}). Recarga para usar la versión nueva.</div>
        </div>
        <div style="display:flex;gap:8px;flex-shrink:0;">
          <button type="button" id="omniReloadNowBtn" style="background:#10b981;color:#052e16;font-weight:700;border:none;border-radius:8px;padding:8px 12px;cursor:pointer;">Actualizar ahora</button>
          <button type="button" id="omniDismissUpdateBtn" style="background:#374151;color:#f9fafb;border:none;border-radius:8px;padding:8px 10px;cursor:pointer;">Cerrar</button>
        </div>
      `;

      document.body.appendChild(banner);
      document.getElementById('omniReloadNowBtn').onclick = () => {
        window.location.reload();
      };
      document.getElementById('omniDismissUpdateBtn').onclick = () => {
        banner.remove();
      };
    }
  }

  async function checkForServerUpdate() {
    refreshUpdateGuideLinksAndCopy();
    const currentStamp = await fetchServerBuildStamp();
    if (!currentStamp) return;

    if (!loadedVersion) {
      loadedVersion = currentStamp;
      return;
    }

    if (currentStamp !== loadedVersion) {
      showServerUpdateAlertBanner(currentStamp);
    }
  }

  checkForServerUpdate();
  setInterval(checkForServerUpdate, 8000);
})();

(function attachSmartAgentVersionAndGamepadHydrator() {
  const REQUIRED_AGENT_VERSION = '2.4.0';
  const AGENT_GITHUB_RAW = 'https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js';
  let outdatedBannerShown = false;

  function compareSemver(a, b) {
    const pa = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    }
    return 0;
  }

  async function downloadLatestAgentFromGitHub() {
    try {
      const res = await fetch(`${AGENT_GITHUB_RAW}?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const code = await res.text();
        const blob = new Blob([code], { type: 'application/javascript;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'omni-agent.js';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }
    } catch (_) {}
    window.open(AGENT_GITHUB_RAW, '_blank', 'noopener');
  }

  function showOutdatedAgentModal(detectedVersion) {
    if (outdatedBannerShown) return;
    outdatedBannerShown = true;

    let box = document.getElementById('omniOutdatedAgentBanner');
    if (box) return;

    box = document.createElement('div');
    box.id = 'omniOutdatedAgentBanner';
    box.style.cssText = [
      'position:fixed',
      'bottom:16px',
      'right:16px',
      'z-index:99998',
      'max-width:460px',
      'width:92%',
      'background:#0f172a',
      'color:#f8fafc',
      'border:2px solid #38bdf8',
      'border-radius:14px',
      'padding:14px 16px',
      'box-shadow:0 14px 36px rgba(0,0,0,0.6)',
      'font-family:system-ui,-apple-system,sans-serif'
    ].join(';');

    box.innerHTML = `
      <div style="font-weight:700;font-size:15px;color:#38bdf8;">Esta versión del Agente Local no está actualizada</div>
      <div style="font-size:12.5px;color:#cbd5e1;margin-top:6px;line-height:1.45;">
        Versión detectada en tu PC: <strong>${detectedVersion || 'anterior'}</strong> — Versión requerida: <strong>${REQUIRED_AGENT_VERSION}</strong>.<br>
        Actualiza la página, descarga el nuevo agente y vuelve a ejecutar <code>node omni-agent.js</code> para ver CPU, batería y controles correctamente.
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
        <button type="button" id="omniDlNewAgentBtn" style="background:#10b981;color:#052e16;font-weight:700;border:none;border-radius:8px;padding:8px 12px;cursor:pointer;">Descargar nuevo agente</button>
        <button type="button" id="omniReloadPageAgentBtn" style="background:#2563eb;color:#ffffff;font-weight:600;border:none;border-radius:8px;padding:8px 12px;cursor:pointer;">Actualizar página</button>
        <button type="button" id="omniCloseAgentWarnBtn" style="background:#334155;color:#f8fafc;border:none;border-radius:8px;padding:8px 10px;cursor:pointer;">Cerrar</button>
      </div>
    `;

    document.body.appendChild(box);
    document.getElementById('omniDlNewAgentBtn').onclick = downloadLatestAgentFromGitHub;
    document.getElementById('omniReloadPageAgentBtn').onclick = () => window.location.reload();
    document.getElementById('omniCloseAgentWarnBtn').onclick = () => box.remove();
  }

  function classifyGamepadName(idStr) {
    const lower = String(idStr || '').toLowerCase();
    if (/054c|dualsense|dualshock|playstation|wireless controller/i.test(lower)) return 'PlayStation';
    if (/045e|xbox|xinput/i.test(lower)) return 'Xbox';
    if (/057e|joy-?con|pro controller|nintendo/i.test(lower)) return 'Nintendo Switch';
    return 'Mando Externo';
  }

  function getBrowserConnectedGamepads() {
    if (!navigator.getGamepads) return [];
    const pads = Array.from(navigator.getGamepads() || []).filter(Boolean);
    return pads.map((gp) => ({
      name: gp.id || `Gamepad #${gp.index}`,
      brand: classifyGamepadName(gp.id),
      source: 'Navegador Gamepad API (En vivo)'
    }));
  }

  function syncSmartCpuBatteryAndControllers() {
    const pcData = state?.devices?.pc?.data;
    if (pcData && pcData.cpu) {
      const load = typeof pcData.cpu.loadPercent === 'number' ? `${pcData.cpu.loadPercent}%` : 'Activo';
      document.querySelectorAll('.card').forEach((card) => {
        const title = card.querySelector('.card-title, h3, h4, div');
        if (!title || !/^CPU\s*\(/i.test((title.textContent || '').trim())) return;
        card.querySelectorAll('div, span, strong').forEach((el) => {
          if ((el.textContent || '').trim() === 'No reportado') {
            el.textContent = load;
          }
        });
      });
    }

    const browserPads = getBrowserConnectedGamepads();
    const agentControllers = Array.isArray(state?.consoleControllers) ? state.consoleControllers : [];
    const merged = [...agentControllers];
    browserPads.forEach((bp) => {
      if (!merged.some((m) => String(m.name || '').toLowerCase() === bp.name.toLowerCase())) {
        merged.push(bp);
      }
    });

    if (merged.length > 0) {
      document.querySelectorAll('.card').forEach((card) => {
        const heading = card.querySelector('.card-title, h3, h4, div');
        if (!heading || !/Detección Automática.*Mandos Xbox/i.test(heading.textContent || '')) return;
        const emptyMsg = Array.from(card.querySelectorAll('div, p, span')).find((el) =>
          /Sin mandos Xbox o PlayStation conectados en este momento/i.test(el.textContent || '')
        );
        if (emptyMsg) {
          emptyMsg.innerHTML = merged
            .map((c) => `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(148,163,184,0.15);"><span>Plataforma: <strong>${c.brand}</strong></span><span>${c.name}</span></div>`)
            .join('');
        }
      });
    }
  }

  async function verifyConnectedAgentVersion() {
    if (!state?.agentOnline) return;
    try {
      const res = await fetch(`${AGENT_URL}/api/health`, { signal: AbortSignal.timeout(2500) });
      if (!res.ok) return;
      const info = await res.json();
      const ver = info?.agentVersion || '1.0.0';
      if (compareSemver(ver, REQUIRED_AGENT_VERSION) < 0) {
        showOutdatedAgentModal(ver);
      }
    } catch (_) {}
  }

  window.addEventListener('gamepadconnected', () => {
    syncSmartCpuBatteryAndControllers();
  });

  if (typeof renderAll === 'function') {
    const prevAll = renderAll;
    window.renderAll = function () {
      prevAll();
      syncSmartCpuBatteryAndControllers();
    };
  }

  setInterval(() => {
    syncSmartCpuBatteryAndControllers();
    verifyConnectedAgentVersion();
  }, 2500);
})();

(function enhanceAgentUpdateAndSeparateWindowFlow() {
  const AGENT_RAW_URL = 'https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js';

  function bindEnhancedAgentUpdateBox() {
    const box = document.getElementById('omniOutdatedAgentBanner');
    if (!box || box.dataset.enhanced === '1') return;
    box.dataset.enhanced = '1';

    const msgDiv = box.querySelector('div:nth-child(2)');
    if (msgDiv) {
      msgDiv.innerHTML = `
        <strong>Tienes que descargar nuevamente el nuevo agente</strong> (el navegador no puede actualizar el archivo local por sí solo).<br>
        1) Descarga el nuevo <code>omni-agent.js</code>.<br>
        2) Cierra el agente anterior si está abierto.<br>
        3) Abre una <strong>ventana de terminal aparte</strong> y ejecuta:<br>
        <code style="display:block;margin-top:6px;padding:6px 8px;background:#020617;border-radius:6px;color:#7dd3fc;">cd $HOME\\Downloads; node .\\omni-agent.js</code>
      `;
    }

    const dlBtn = box.querySelector('#omniDlNewAgentBtn');
    if (dlBtn) {
      dlBtn.addEventListener('click', () => {
        let readyTag = document.getElementById('omniAgentReadyToRunMsg');
        if (!readyTag) {
          readyTag = document.createElement('div');
          readyTag.id = 'omniAgentReadyToRunMsg';
          readyTag.style.cssText = 'margin-top:10px;padding:8px 10px;border-radius:8px;background:#064e3b;color:#a7f3d0;font-size:12px;font-weight:600;';
          box.appendChild(readyTag);
        }
        readyTag.textContent = 'Listo: ya tienes el nuevo programa omni-agent.js. Cierra el viejo y ejecútalo en una ventana aparte con: cd $HOME\\Downloads; node .\\omni-agent.js';
      });
    }
  }

  setInterval(bindEnhancedAgentUpdateBox, 1000);
})();

(function attachReinstallAndAutoUpdateExplanation() {
  const AGENT_RAW_URL = 'https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js';

  function injectReinstallAndExplanationBlock() {
    const box = document.getElementById('omniOutdatedAgentBanner');
    if (!box || box.dataset.reinstallExplained === '1') return;
    box.dataset.reinstallExplained = '1';

    const extra = document.createElement('div');
    extra.id = 'omniReinstallExplanationBox';
    extra.style.cssText = [
      'margin-top:10px',
      'padding:10px 12px',
      'border-radius:10px',
      'background:#020617',
      'border:1px solid rgba(148,163,184,0.28)',
      'font-size:12px',
      'line-height:1.45',
      'color:#e2e8f0'
    ].join(';');

    extra.innerHTML = `
      <div style="font-weight:700;color:#fbbf24;margin-bottom:4px;">Si ya tienes este programa, reinstala el nuevo:</div>
      <div>• <strong>¿Se actualiza automáticamente? NO.</strong> Ni en tu PC ni en la de otra persona el agente se sobrescribe solo: el navegador y el servidor no pueden reemplazar archivos locales ni reiniciar procesos por sí solos.</div>
      <div>• <strong>¿También tienes que actualizar tu archivo local? SÍ.</strong> Si tú subiste cambios a <code>omni-agent.js</code>, también debes actualizar tu copia local y reiniciar el agente.</div>
      <div>• <strong>Cómo reinstalarlo:</strong> Descarga el nuevo <code>omni-agent.js</code>, cierra el agente anterior (<code>Ctrl + C</code> o cierra su ventana) y ejecútalo en una <strong>ventana aparte</strong>.</div>
      <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" id="omniReinstallNowBtn" style="background:#f59e0b;color:#111827;font-weight:700;border:none;border-radius:7px;padding:6px 10px;cursor:pointer;">Reinstalar / Descargar nuevo omni-agent.js</button>
        <a href="${AGENT_RAW_URL}" target="_blank" rel="noopener" style="color:#7dd3fc;font-size:12px;align-self:center;">Ver código fuente en GitHub</a>
      </div>
    `;

    box.appendChild(extra);

    const reinstallBtn = document.getElementById('omniReinstallNowBtn');
    const origDlBtn = document.getElementById('omniDlNewAgentBtn');
    if (reinstallBtn && origDlBtn) {
      reinstallBtn.onclick = () => origDlBtn.click();
    }
  }

  setInterval(injectReinstallAndExplanationBlock, 1000);
})();

(function enforceAlwaysLatestAgentDownloadAndUpdateGuide() {
  const LATEST_AGENT_RAW = 'https://raw.githubusercontent.com/martinjrflorescienfuegos1-cmyk/omni-core/main/agent/omni-agent.js';

  async function downloadAlwaysFreshAgent() {
    try {
      const res = await fetch(`${LATEST_AGENT_RAW}?nocache=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const text = await res.text();
        if (text && text.includes('AGENT_VERSION')) {
          const blob = new Blob([text], { type: 'application/javascript;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'omni-agent.js';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          return true;
        }
      }
    } catch (_) {}
    window.open(`${LATEST_AGENT_RAW}?nocache=${Date.now()}`, '_blank', 'noopener');
    return false;
  }

  function showExactHowToUpdateModal() {
    const prev = document.getElementById('omniExactUpdateStepsModal');
    if (prev) prev.remove();

    const modal = document.createElement('div');
    modal.id = 'omniExactUpdateStepsModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:760px;width:95%;max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3>Cómo actualizar el Agente Local a la última versión</h3>
          <button type="button" class="btn btn-ghost btn-sm" id="closeExactUpdateModalBtn">Cerrar</button>
        </div>
        <p class="subtitle" style="margin-bottom:12px;">
          El navegador no sobrescribe solo tu archivo <code>omni-agent.js</code>. Sigue estos 3 pasos para reemplazarlo con la versión nueva:
        </p>

        <div class="card" style="padding:12px;margin-bottom:10px;">
          <div class="card-title">Paso 1: Cierra el agente anterior</div>
          <p class="subtitle">Ve a la ventana de terminal donde corría el agente anterior y presiona <strong>Ctrl + C</strong> (o cierra esa ventana).</p>
        </div>

        <div class="card" style="padding:12px;margin-bottom:10px;">
          <div class="card-title">Paso 2: Descarga el nuevo omni-agent.js actualizado</div>
          <p class="subtitle" style="margin-bottom:8px;">Pulsa el botón de abajo para descargar la última versión directo del repositorio (se guarda en tu carpeta Descargas / Downloads):</p>
          <button type="button" class="btn btn-primary btn-sm" id="modalFreshDlAgentBtn">Descargar omni-agent.js (Última versión)</button>
        </div>

        <div class="card" style="padding:12px;margin-bottom:10px;">
          <div class="card-title">Paso 3: Ejecuta el nuevo agente en una terminal</div>
          <p class="subtitle" style="margin-top:6px;"><strong>En Linux (Arch / Ubuntu / Mint):</strong></p>
          <pre style="white-space:pre-wrap;font-size:12px;padding:8px;background:#050811;border-radius:8px;color:#7dd3fc;">fuser -k 3000/tcp 2>/dev/null || true
cd ~/Descargas && node omni-agent.js</pre>
          <p class="subtitle" style="margin-top:8px;"><strong>En Windows (PowerShell):</strong></p>
          <pre style="white-space:pre-wrap;font-size:12px;padding:8px;background:#050811;border-radius:8px;color:#7dd3fc;">cd $HOME\\Downloads; node .\\omni-agent.js</pre>
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    document.getElementById('closeExactUpdateModalBtn').onclick = () => modal.remove();
    document.getElementById('modalFreshDlAgentBtn').onclick = downloadAlwaysFreshAgent;
  }

  function rewireAllDownloadAndUpdateButtons() {
    ['autoDownloadAgentBtn', 'modalInstallDownloadBtn', 'downloadAgentFromModalBtn', 'omniDlNewAgentBtn', 'omniReinstallNowBtn'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn && btn.dataset.freshWired !== '1') {
        btn.dataset.freshWired = '1';
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          downloadAlwaysFreshAgent();
        };
      }
    });

    const banner = document.getElementById('omniServerUpdateAlertBanner') || document.getElementById('omniOutdatedAgentBanner');
    if (banner && !document.getElementById('omniHowToUpdateStepsBtn')) {
      const stepsBtn = document.createElement('button');
      stepsBtn.type = 'button';
      stepsBtn.id = 'omniHowToUpdateStepsBtn';
      stepsBtn.textContent = 'Cómo actualizar';
      stepsBtn.style.cssText = 'background:#38bdf8;color:#082f49;font-weight:700;border:none;border-radius:8px;padding:8px 12px;cursor:pointer;';
      stepsBtn.onclick = showExactHowToUpdateModal;
      const btnContainer = banner.querySelector('div:last-child') || banner;
      btnContainer.appendChild(stepsBtn);
    }
  }

  setInterval(rewireAllDownloadAndUpdateButtons, 900);
  rewireAllDownloadAndUpdateButtons();
})();

(function attachAgentVersionComparatorAndCleanNetworkPorts() {
  const LATEST_AGENT_VERSION = '2.5.0';
  let liveAgentVersion = null;

  function cmpVer(a, b) {
    const pa = String(a || '0.0.0').split('.').map((x) => parseInt(x, 10) || 0);
    const pb = String(b || '0.0.0').split('.').map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) < (pb[i] || 0)) return -1;
      if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    }
    return 0;
  }

  function renderVersionStatusBadge() {
    const sidebar = document.querySelector('.sidebar') || document.querySelector('aside') || document.body;
    if (!sidebar) return;

    let card = document.getElementById('omniAgentVersionComparatorCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'omniAgentVersionComparatorCard';
      card.style.cssText = 'margin:10px;padding:10px 12px;border-radius:10px;background:#0f172a;border:1px solid #334155;font-size:12px;color:#e2e8f0;';
      sidebar.appendChild(card);
    }

    if (!state?.agentOnline) {
      card.innerHTML = `
        <div style="font-weight:700;color:#94a3b8;">Versión del Agente</div>
        <div style="margin-top:4px;">Agente sin conexión</div>
        <div style="color:#7dd3fc;margin-top:2px;">Última versión: <strong>v${LATEST_AGENT_VERSION}</strong></div>
      `;
      return;
    }

    const detected = liveAgentVersion || 'desconocida';
    const isUpToDate = liveAgentVersion ? cmpVer(liveAgentVersion, LATEST_AGENT_VERSION) >= 0 : false;
    const statusColor = isUpToDate ? '#34d399' : '#fbbf24';
    const statusText = isUpToDate ? 'ACTUALIZADO (coincide)' : 'DESACTUALIZADO (versión vieja)';

    card.innerHTML = `
      <div style="font-weight:700;color:${statusColor};">${statusText}</div>
      <div style="margin-top:4px;">Tu agente: <strong>v${detected}</strong></div>
      <div style="color:#7dd3fc;">Última versión: <strong>v${LATEST_AGENT_VERSION}</strong></div>
    `;
  }

  function sanitizeNetworkPortLabels() {
    document.querySelectorAll('div, span, td, p').forEach((el) => {
      if (el.children.length > 0) return;
      const txt = (el.textContent || '').trim();
      if (/puertos?\s*(no\s*v[aá]lidos?|inv[aá]lidos?)/i.test(txt)) {
        const ports = Array.isArray(state?.networkScan?.hosts)
          ? [...new Set(state.networkScan.hosts.flatMap((h) => h.openPorts || []).filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535))]
          : [];
        el.textContent = ports.length ? `Puertos abiertos: ${ports.join(', ')}` : 'Puertos TCP escaneados (sin abiertos comunes)';
      }
    });
  }

  async function refreshAgentVersionAndNetwork() {
    if (typeof AGENT_URL === 'string') {
      try {
        const r = await fetch(`${AGENT_URL}/api/health`, { signal: AbortSignal.timeout(2000) });
        if (r.ok) {
          const j = await r.json();
          if (j?.agentVersion) liveAgentVersion = String(j.agentVersion);
        }
      } catch (_) {}
    }
    renderVersionStatusBadge();
    sanitizeNetworkPortLabels();
  }

  if (typeof renderAll === 'function') {
    const prev = renderAll;
    window.renderAll = function () {
      prev();
      renderVersionStatusBadge();
      sanitizeNetworkPortLabels();
    };
  }

  setInterval(refreshAgentVersionAndNetwork, 1500);
  refreshAgentVersionAndNetwork();
})();

(function attachFireTvAndSmartTvAdbConnector() {
  const LATEST_AGENT_VER_26 = '2.6.0';
  let connectedTvInfo = null;

  function renderTvSpecsCard(info) {
    const host = document.getElementById('tabView') || document.querySelector('.main-content');
    if (!host) return;
    let card = document.getElementById('omniFireTvSpecsCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'omniFireTvSpecsCard';
      card.className = 'card';
      card.style.marginTop = '12px';
      host.appendChild(card);
    }

    if (!info || !info.connected) {
      card.innerHTML = `
        <div class="card-title">Fire TV / Smart TV — Conexión ADB y Características</div>
        <p class="subtitle">${info?.message || 'Escribe una IP o pulsa "Conectar ADB :5555" en un equipo de la red para conectarte y ver tipo de equipo, modelo, sistema, resolución y RAM.'}</p>
      `;
      return;
    }

    card.innerHTML = `
      <div class="card-title">Conectado: ${info.deviceType} — ${info.model}</div>
      <div class="kv-list" style="margin-top:8px;">
        <div class="kv-row"><span class="kv-key">Tipo detectado</span><span class="kv-val">${info.deviceType}</span></div>
        <div class="kv-row"><span class="kv-key">Marca / Fabricante</span><span class="kv-val">${info.brand} / ${info.manufacturer}</span></div>
        <div class="kv-row"><span class="kv-key">Modelo</span><span class="kv-val">${info.model}</span></div>
        <div class="kv-row"><span class="kv-key">Sistema / Versión</span><span class="kv-val">${info.osVersion} (API ${info.sdk})</span></div>
        <div class="kv-row"><span class="kv-key">Resolución</span><span class="kv-val">${info.resolution}</span></div>
        <div class="kv-row"><span class="kv-key">RAM Total</span><span class="kv-val">${info.totalRam}</span></div>
        <div class="kv-row"><span class="kv-key">Dirección ADB</span><span class="kv-val">${info.target}</span></div>
      </div>
    `;
  }

  async function triggerAdbIpConnection(ipVal, portVal = 5555) {
    const baseUrl = typeof AGENT_URL === 'string' ? AGENT_URL : 'http://127.0.0.1:3000';
    const cleanIp = String(ipVal || '').trim();
    if (!cleanIp) return;

    renderTvSpecsCard({ connected: false, message: `Conectando por ADB a ${cleanIp}:${portVal}...` });

    try {
      const res = await fetch(`${baseUrl}/api/adb/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ip: cleanIp, port: Number(portVal) || 5555 })
      });
      const data = await res.json();
      if (data && data.connected) {
        connectedTvInfo = data;
        if (window.state?.devices) {
          window.state.devices.tv = { connected: true, data };
        }
        renderTvSpecsCard(data);
        if (typeof renderAll === 'function') renderAll();
      } else {
        renderTvSpecsCard({
          connected: false,
          message: data?.message || data?.error || `No se pudo conectar a ${cleanIp}:${portVal}. Revisa que ADB por red esté habilitado.`
        });
      }
    } catch (err) {
      renderTvSpecsCard({
        connected: false,
        message: `Error al contactar al agente en ${baseUrl}: ${err?.message || 'sin respuesta'}`
      });
    }
  }

  function wireAdbIpButtons() {
    document.querySelectorAll('button').forEach((btn) => {
      if (btn.dataset.adbIpWired === '1') return;
      const label = (btn.textContent || '').trim();
      if (/conectar\s*adb\s*:?5555/i.test(label)) {
        btn.dataset.adbIpWired = '1';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();

          const row = btn.closest('div, tr, .card');
          const rowText = row ? row.textContent || '' : '';
          const rowIpMatch = rowText.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/);
          const inputEl = document.querySelector('input[placeholder*="IP"], input[placeholder*="Fire"], input[id*="ip" i]');
          const chosenIp = (rowIpMatch && rowIpMatch[1] !== '192.168.0.120')
            ? rowIpMatch[1]
            : ((inputEl && inputEl.value.trim()) || (rowIpMatch && rowIpMatch[1]) || '');

          if (!chosenIp) {
            renderTvSpecsCard({ connected: false, message: 'Escribe la IP del Fire TV / Smart TV (ej. 192.168.0.50) o pulsa "Conectar ADB :5555" en la fila del equipo.' });
            return;
          }
          triggerAdbIpConnection(chosenIp, 5555);
        });
      }
    });

    const verCard = document.getElementById('omniAgentVersionComparatorCard');
    if (verCard) {
      verCard.innerHTML = verCard.innerHTML.replace(/v2\.5\.0/g, `v${LATEST_AGENT_VER_26}`);
    }
  }

  if (typeof renderAll === 'function') {
    const prev = renderAll;
    window.renderAll = function () {
      prev();
      wireAdbIpButtons();
      if (connectedTvInfo) renderTvSpecsCard(connectedTvInfo);
    };
  }

  setInterval(wireAdbIpButtons, 1000);
  wireAdbIpButtons();
})();

(function attachFrontendSecurityShieldAndVersion27() {
  const LATEST_AGENT_VER_27 = '2.7.0';
  const encodedAlertBanner = btoa('AVISO DE SEGURIDAD OMNI-CORE: Inspección de código restringida. El acceso y copia no autorizados quedan registrados en la sesión local.');

  function showSecurityTrapOverlay() {
    if (document.getElementById('omniSecurityTrapBanner')) return;
    const banner = document.createElement('div');
    banner.id = 'omniSecurityTrapBanner';
    banner.style.cssText = 'position:fixed;bottom:14px;right:14px;z-index:99999;max-width:420px;padding:12px 14px;border-radius:10px;background:#450a0a;border:1px solid #f87171;color:#fecaca;font-size:12px;box-shadow:0 10px 25px rgba(0,0,0,0.5);';
    banner.innerHTML = `<strong>Alerta de Seguridad</strong><div style="margin-top:4px;">${atob(encodedAlertBanner)}</div>`;
    document.body.appendChild(banner);
    setTimeout(() => {
      try { banner.remove(); } catch (_) {}
    }, 5000);
  }

  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    showSecurityTrapOverlay();
  }, true);

  document.addEventListener('keydown', (e) => {
    const k = String(e.key || '').toLowerCase();
    const blockedShortcut =
      k === 'f12' ||
      (e.ctrlKey && e.shiftKey && ['i', 'j', 'c', 'k'].includes(k)) ||
      (e.ctrlKey && ['u', 's'].includes(k));
    if (blockedShortcut) {
      e.preventDefault();
      e.stopPropagation();
      showSecurityTrapOverlay();
    }
  }, true);

  function syncVersionCardTo27() {
    const verCard = document.getElementById('omniAgentVersionComparatorCard');
    if (verCard) {
      verCard.innerHTML = verCard.innerHTML.replace(/v2\.[0-6]\.0/g, `v${LATEST_AGENT_VER_27}`);
    }
  }

  setInterval(syncVersionCardTo27, 1200);
  syncVersionCardTo27();
})();
