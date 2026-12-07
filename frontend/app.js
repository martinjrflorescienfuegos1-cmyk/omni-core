const AGENT_URL = 'http://127.0.0.1:3000';

const JOYCON_SLOT_IDS = [
  'btn-b',
  'btn-a',
  'btn-y',
  'btn-x',
  'btn-l',
  'btn-r',
  'btn-zl',
  'btn-zr',
  'btn-minus',
  'btn-plus',
  'btn-l3',
  'btn-r3',
  'btn-up',
  'btn-down',
  'btn-left',
  'btn-right',
  'btn-home',
  'btn-cap',
  'btn-sl-l',
  'btn-sr-l',
  'btn-sl-r',
  'btn-sr-r'
];

const DEFAULT_PROFILES = {
  // Mapeo estándar w3c/hid-nintendo para Joy-Con / mandos Nintendo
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
  // Mapeo alternativo cuando BlueZ / evdev en Linux desordena gatillos y frontales
  linux_bt_alt: {
    0: 'btn-a',
    1: 'btn-b',
    2: 'btn-x',
    3: 'btn-y',
    4: 'btn-l',
    5: 'btn-r',
    6: 'btn-minus',
    7: 'btn-plus',
    8: 'btn-cap',
    9: 'btn-home',
    10: 'btn-l3',
    11: 'btn-r3',
    12: 'btn-zl',
    13: 'btn-zr',
    14: 'btn-up',
    15: 'btn-down',
    16: 'btn-left',
    17: 'btn-right'
  }
};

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
  mappingProfile: 'nintendo_standard',
  customIndexMap: { ...DEFAULT_PROFILES.nintendo_standard },
  learningSlotId: null,
  devices: {
    pc: { connected: false, data: null },
    android: { connected: false, serial: null, data: null },
    switch: { connected: false, vid: null, pid: null, data: null },
    tv: { connected: false, serial: null, data: null },
    ios: { connected: false, phase: 'Fase 2', data: null }
  }
};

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

function buildCleanJoyconSvg() {
  return `
    <svg id="joyconBigSvg" width="100%" height="430" viewBox="0 0 920 430" style="max-width:960px;">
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

      <!-- JOY-CON IZQUIERDO (Grande, limpio, sin texto encima) -->
      <path id="btn-zl" d="M 95 34 Q 165 8 245 22 L 245 40 L 95 40 Z" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
      <text x="170" y="29" text-anchor="middle" fill="#e0f2fe" font-size="13" font-weight="bold">ZL</text>

      <rect id="btn-l" x="95" y="42" width="150" height="16" rx="6" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>
      <text x="170" y="54" text-anchor="middle" fill="#e0f2fe" font-size="12" font-weight="bold">L</text>

      <path d="M 165 62 L 258 62 L 258 398 L 165 398 Q 82 398 82 315 L 82 145 Q 82 62 165 62 Z" fill="url(#jcBlueBody)" stroke="#38bdf8" stroke-width="4"/>

      <!-- Riel Lateral Izquierdo (SL / SR) -->
      <rect x="258" y="76" width="12" height="308" rx="4" fill="#1e293b" stroke="#64748b" stroke-width="2"/>
      <rect id="btn-sl-l" x="259" y="120" width="10" height="44" rx="3" fill="#0f172a" stroke="#94a3b8" stroke-width="1.5"/>
      <rect id="btn-sr-l" x="259" y="296" width="10" height="44" rx="3" fill="#0f172a" stroke="#94a3b8" stroke-width="1.5"/>

      <!-- Botón Menos (-) -->
      <rect id="btn-minus" x="214" y="88" width="26" height="9" rx="3" fill="#1e293b" stroke="#f8fafc" stroke-width="2"/>

      <!-- Stick Izquierdo -->
      <circle cx="168" cy="146" r="44" fill="#090d16" stroke="#475569" stroke-width="3"/>
      <circle cx="168" cy="146" r="32" fill="none" stroke="#334155" stroke-width="1.5" stroke-dasharray="4 3"/>
      <circle id="stick-left" cx="168" cy="146" r="22" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/>

      <!-- Cruceta Izquierda (Arriba, Abajo, Izquierda, Derecha) -->
      <circle id="btn-up" cx="168" cy="224" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="168" y="229" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">▲</text>

      <circle id="btn-down" cx="168" cy="284" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="168" y="289" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">▼</text>

      <circle id="btn-left" cx="138" cy="254" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="138" y="259" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">◀</text>

      <circle id="btn-right" cx="198" cy="254" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="198" y="259" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">▶</text>

      <!-- Botón Captura -->
      <rect id="btn-cap" x="198" y="324" width="26" height="26" rx="5" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <circle cx="211" cy="337" r="6" fill="none" stroke="#cbd5e1" stroke-width="1.8"/>

      <!-- JOY-CON DERECHO (Grande, limpio, sin texto encima) -->
      <path id="btn-zr" d="M 675 22 Q 755 8 825 34 L 825 40 L 675 40 Z" fill="#1e293b" stroke="#f87171" stroke-width="3"/>
      <text x="750" y="29" text-anchor="middle" fill="#fee2e2" font-size="13" font-weight="bold">ZR</text>

      <rect id="btn-r" x="675" y="42" width="150" height="16" rx="6" fill="#1e293b" stroke="#f87171" stroke-width="3"/>
      <text x="750" y="54" text-anchor="middle" fill="#fee2e2" font-size="12" font-weight="bold">R</text>

      <path d="M 662 62 L 755 62 Q 838 62 838 145 L 838 315 Q 838 398 755 398 L 662 398 Z" fill="url(#jcRedBody)" stroke="#f87171" stroke-width="4"/>

      <!-- Riel Lateral Derecho (SL / SR) -->
      <rect x="650" y="76" width="12" height="308" rx="4" fill="#1e293b" stroke="#64748b" stroke-width="2"/>
      <rect id="btn-sl-r" x="651" y="120" width="10" height="44" rx="3" fill="#0f172a" stroke="#94a3b8" stroke-width="1.5"/>
      <rect id="btn-sr-r" x="651" y="296" width="10" height="44" rx="3" fill="#0f172a" stroke="#94a3b8" stroke-width="1.5"/>

      <!-- Botón Más (+) -->
      <path id="btn-plus" d="M 689 82 H 698 V 91 H 707 V 100 H 698 V 109 H 689 V 100 H 680 V 91 H 689 Z" fill="#1e293b" stroke="#f8fafc" stroke-width="2"/>

      <!-- Botones X / Y / A / B -->
      <circle id="btn-x" cx="752" cy="122" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="752" y="127" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">X</text>

      <circle id="btn-b" cx="752" cy="182" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="752" y="187" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">B</text>

      <circle id="btn-y" cx="722" cy="152" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="722" y="157" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">Y</text>

      <circle id="btn-a" cx="782" cy="152" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <text x="782" y="157" text-anchor="middle" fill="#fff" font-size="13" font-weight="bold">A</text>

      <!-- Stick Derecho -->
      <circle cx="752" cy="256" r="44" fill="#090d16" stroke="#475569" stroke-width="3"/>
      <circle cx="752" cy="256" r="32" fill="none" stroke="#334155" stroke-width="1.5" stroke-dasharray="4 3"/>
      <circle id="stick-right" cx="752" cy="256" r="22" fill="#1e293b" stroke="#f87171" stroke-width="3"/>

      <!-- Botón Casita (HOME) -->
      <circle id="btn-home" cx="704" cy="337" r="16" fill="#1e293b" stroke="#f8fafc" stroke-width="2.2"/>
      <path d="M 697 339 L 704 331 L 711 339 V 345 H 706 V 340 H 702 V 345 H 697 Z" fill="#fff"/>
    </svg>
  `;
}

function openControllerSimulatorModal() {
  let modal = document.getElementById('controllerSimModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'controllerSimModal';
    modal.className = 'modal-backdrop';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:1020px;width:96%;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
          <h3>Joy-Con Simulador y Mapeo en Tiempo Real</h3>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <select id="mapProfileSelect" class="input" style="width:auto;padding:6px 10px;">
              <option value="nintendo_standard">Mapeo: Nintendo Estándar</option>
              <option value="linux_bt_alt">Mapeo: Linux Bluetooth Alterno</option>
            </select>
            <button class="btn btn-accent btn-sm" id="autoMapBtn">Auto-corregir Mapeo</button>
            <button class="btn btn-ghost btn-sm" id="closeCtrlSimBtn">Cerrar</button>
          </div>
        </div>

        <p class="subtitle" id="ctrlSimStatus" style="margin-bottom:10px;">
          Mueve un stick o presiona cualquier botón en el control para activar la lectura.
        </p>

        <div style="display:flex;justify-content:center;background:#050811;border:1px solid #1e293b;border-radius:16px;padding:10px;">
          ${buildCleanJoyconSvg()}
        </div>

        <div class="grid-3" style="margin-top:12px;">
          <div class="card" style="padding:12px;">
            <div class="card-title">Stick Izquierdo (X / Y)</div>
            <div class="stat-big" id="liveStickL" style="font-size:18px;">0.00 , 0.00</div>
          </div>
          <div class="card" style="padding:12px;">
            <div class="card-title">Stick Derecho (X / Y)</div>
            <div class="stat-big" id="liveStickR" style="font-size:18px;">0.00 , 0.00</div>
          </div>
          <div class="card" style="padding:12px;">
            <div class="card-title">Drift y Botones Activos</div>
            <div class="stat-big" id="liveDriftBtns" style="font-size:15px;">Drift: 0.000 | Ninguno</div>
          </div>
        </div>

        <div class="card" style="margin-top:12px;padding:12px;">
          <div class="card-title">Asignación Rápida de Botones (si algún botón sigue cruzado)</div>
          <p class="subtitle" style="margin-bottom:8px;">
            Haz clic en la etiqueta del botón que quieras calibrar y luego presiona ese botón físico en tu Joy-Con:
          </p>
          <div id="learnChipsRow" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
          <p class="subtitle" id="learnFeedback" style="margin-top:8px;color:#86efac;"></p>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }

  modal.classList.remove('hidden');

  const profileSelect = document.getElementById('mapProfileSelect');
  profileSelect.value = state.mappingProfile;
  profileSelect.onchange = () => {
    state.mappingProfile = profileSelect.value;
    state.customIndexMap = { ...DEFAULT_PROFILES[state.mappingProfile] };
    state.learningSlotId = null;
    document.getElementById('learnFeedback').textContent = `Perfil aplicado: ${profileSelect.options[profileSelect.selectedIndex].text}`;
  };

  document.getElementById('autoMapBtn').onclick = () => {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const gp = Array.from(pads).find(Boolean);
    if (!gp) return;
    // En la mayoría de mandos Linux BT, los gatillos analógicos/digitales quedan en índices 6/7 o 12/13
    const nextMap = { ...DEFAULT_PROFILES.nintendo_standard };
    if (gp.buttons.length >= 14 && gp.buttons[12] && gp.buttons[13]) {
      state.mappingProfile = 'linux_bt_alt';
      profileSelect.value = 'linux_bt_alt';
      state.customIndexMap = { ...DEFAULT_PROFILES.linux_bt_alt };
      document.getElementById('learnFeedback').textContent = 'Se aplicó el perfil Linux Bluetooth Alterno automáticamente.';
    } else {
      state.customIndexMap = nextMap;
      document.getElementById('learnFeedback').textContent = 'Se aplicó el perfil Nintendo Estándar.';
    }
  };

  const labelsForLearn = [
    ['btn-a', 'A'],
    ['btn-b', 'B'],
    ['btn-x', 'X'],
    ['btn-y', 'Y'],
    ['btn-l', 'L'],
    ['btn-r', 'R'],
    ['btn-zl', 'ZL'],
    ['btn-zr', 'ZR'],
    ['btn-minus', '-'],
    ['btn-plus', '+'],
    ['btn-home', 'Casita'],
    ['btn-cap', 'Captura'],
    ['btn-up', 'Arriba ▲'],
    ['btn-down', 'Abajo ▼'],
    ['btn-left', 'Izq ◀'],
    ['btn-right', 'Der ▶']
  ];

  const chipsContainer = document.getElementById('learnChipsRow');
  chipsContainer.innerHTML = labelsForLearn
    .map(([slotId, text]) => `<button class="btn btn-ghost btn-sm learn-slot-btn" data-slot="${slotId}">${text}</button>`)
    .join('');

  chipsContainer.querySelectorAll('.learn-slot-btn').forEach((btn) => {
    btn.onclick = () => {
      state.learningSlotId = btn.dataset.slot;
      document.getElementById('learnFeedback').textContent = `Esperando que presiones el botón físico para: ${btn.textContent}...`;
    };
  });

  document.getElementById('closeCtrlSimBtn').onclick = () => {
    modal.classList.add('hidden');
    state.learningSlotId = null;
    if (state.gamepadAnimId) {
      cancelAnimationFrame(state.gamepadAnimId);
      state.gamepadAnimId = null;
    }
  };

  const setSlotActive = (slotId, isActive) => {
    const el = document.getElementById(slotId);
    if (!el) return;
    el.setAttribute('fill', isActive ? '#22c55e' : '#1e293b');
  };

  const loop = () => {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const gp = Array.from(pads).find(Boolean) || null;
    const statusEl = document.getElementById('ctrlSimStatus');

    for (const sid of JOYCON_SLOT_IDS) setSlotActive(sid, false);

    if (gp) {
      statusEl.textContent = `Control conectado: ${gp.id} (${gp.buttons.length} botones, ${gp.axes.length} ejes)`;

      const lx = gp.axes[0] || 0;
      const ly = gp.axes[1] || 0;
      const rx = gp.axes[2] || 0;
      const ry = gp.axes[3] || 0;

      const leftCircle = document.getElementById('stick-left');
      const rightCircle = document.getElementById('stick-right');
      if (leftCircle) {
        leftCircle.setAttribute('cx', String(168 + lx * 22));
        leftCircle.setAttribute('cy', String(146 + ly * 22));
      }
      if (rightCircle) {
        rightCircle.setAttribute('cx', String(752 + rx * 22));
        rightCircle.setAttribute('cy', String(256 + ry * 22));
      }

      const activeLabels = [];
      (gp.buttons || []).forEach((btn, idx) => {
        const pressed = Boolean(btn?.pressed);
        if (pressed) {
          if (state.learningSlotId) {
            // Quitar asignación previa de este índice y asignar al slot elegido
            for (const k of Object.keys(state.customIndexMap)) {
              if (state.customIndexMap[k] === state.learningSlotId) {
                delete state.customIndexMap[k];
              }
            }
            state.customIndexMap[idx] = state.learningSlotId;
            document.getElementById('learnFeedback').textContent = `Listo: índice de botón [${idx}] asignado a ${state.learningSlotId.replace('btn-', '').toUpperCase()}.`;
            state.learningSlotId = null;
          }
          const mappedSlot = state.customIndexMap[idx];
          if (mappedSlot) {
            setSlotActive(mappedSlot, true);
            activeLabels.push(`${mappedSlot.replace('btn-', '').toUpperCase()} (#${idx})`);
          } else {
            activeLabels.push(`Botón #${idx}`);
          }
        }
      });

      const maxDrift = Math.max(Math.abs(lx), Math.abs(ly), Math.abs(rx), Math.abs(ry));
      document.getElementById('liveStickL').textContent = `${lx.toFixed(2)} , ${ly.toFixed(2)}`;
      document.getElementById('liveStickR').textContent = `${rx.toFixed(2)} , ${ry.toFixed(2)}`;
      document.getElementById('liveDriftBtns').textContent =
        `Drift: ${maxDrift.toFixed(3)} | ${activeLabels.length ? activeLabels.join(', ') : 'Ninguno'}`;
    } else {
      statusEl.textContent =
        'No se lee ningún control en el navegador todavía. Presiona cualquier botón o mueve un stick en tu control para activar la señal.';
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
    switch: ['Nintendo Switch, Controles y Bluetooth', 'Estado USB Switch, simulador de Joy-Con y Bluetooth'],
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
          <button class="btn btn-primary btn-sm" id="openCtrlSimBtn">Abrir Simulador Joy-Con</button>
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
        <div class="card-title">Simulador de Joy-Con y Mapeo de Botones</div>
        <p class="subtitle" style="margin-bottom:10px;">
          Abre el simulador grande para ver brillar cada botón al presionarlo, mover los sticks y ajustar el mapeo si algún botón quedó cruzado:
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="openCtrlSimBtn">Abrir Simulador Joy-Con</button>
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
        <button class="btn btn-primary btn-sm" id="openCtrlSimBtn">Abrir Simulador Joy-Con</button>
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
            <button class="btn btn-ghost btn-sm" id="openCtrlSimBtn">Simulador Joy-Con</button>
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
