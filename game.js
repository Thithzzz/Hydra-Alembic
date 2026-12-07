(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const audioStatus = document.getElementById("audio-status");
  const W = 1000;
  const H = 600;
  const TAU = Math.PI * 2;
  const keys = new Set();
  const pointer = { x: 0, y: 0 };
  const audio = { context: null, enabled: true };

  const state = {
    screen: "menu",
    level: 1,
    elapsed: 0,
    pulseTimer: 6,
    pulseFlash: 0,
    lastBell: -1,
    lockBell: -1,
    lockTimer: 0,
    sequenceIndex: 0,
    message: "",
    messageTimer: 0,
    gateOpen: false,
    transition: 0
  };

  const player = {
    x: 118, y: 476, w: 26, h: 34,
    vx: 0, vy: 0, grounded: false,
    health: 3, invulnerable: 0, facing: 1
  };

  let platforms = [];
  let bells = [];
  let shards = [];
  let particles = [];
  let waves = [];
  let stars = [];
  let currentSequence = [];
  let hitZones = [];
  let previousTime = 0;
  let animationId = 0;

  const levels = {
    1: {
      name: "Crystal Resonance",
      subtitle: "A gentle introduction to the carillon",
      notes: ["C5", "G5"],
      frequencies: [523.25, 783.99],
      sequence: [0, 1],
      spawn: [100, 476],
      gateX: 914,
      layout: [
        { x: 0, y: 520, w: 1000, h: 80 },
        { x: 286, y: 432, w: 150, h: 16 },
        { x: 560, y: 370, w: 154, h: 16 }
      ],
      bellPositions: [[360, 396], [636, 334]],
      hazards: false
    },
    2: {
      name: "Resonant Danger",
      subtitle: "The deep geode is alive with unstable resonance",
      notes: ["D5", "A5", "F#5"],
      frequencies: [587.33, 880, 739.99],
      sequence: [1, 0, 2, 1],
      spawn: [76, 476],
      gateX: 914,
      layout: [
        { x: 0, y: 520, w: 1000, h: 80 },
        { x: 190, y: 430, w: 142, h: 16 },
        { x: 422, y: 366, w: 156, h: 16 },
        { x: 676, y: 430, w: 140, h: 16 },
        { x: 710, y: 290, w: 126, h: 16 }
      ],
      bellPositions: [[260, 394], [500, 330], [744, 394]],
      hazards: true
    }
  };

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
  }

  function config() { return levels[state.level]; }

  function loadLevel(level) {
    state.level = level;
    state.screen = "playing";
    state.elapsed = 0;
    state.pulseTimer = 6.5;
    state.pulseFlash = 0;
    state.lastBell = -1;
    state.lockBell = -1;
    state.lockTimer = 0;
    state.sequenceIndex = 0;
    state.message = "";
    state.messageTimer = 0;
    state.gateOpen = false;
    state.transition = 0;
    currentSequence = config().sequence.slice();
    player.x = config().spawn[0];
    player.y = config().spawn[1];
    player.vx = 0;
    player.vy = 0;
    player.health = 3;
    player.invulnerable = 0;
    player.grounded = false;
    platforms = config().layout.map(p => ({ ...p }));
    bells = config().bellPositions.map((pos, i) => ({
      x: pos[0], y: pos[1], r: 23, index: i,
      active: false, pulse: 0, locked: 0
    }));
    shards = state.level === 2 ? [
      { x: 356, y: 473, baseY: 470, amp: 67, speed: 1.25, phase: 0.4, r: 13, axis: "x", dir: 1 },
      { x: 613, y: 400, baseY: 399, amp: 44, speed: 1.7, phase: 2.4, r: 12, axis: "y", dir: 1 },
      { x: 838, y: 472, baseY: 470, amp: 58, speed: 1.45, phase: 4.1, r: 15, axis: "x", dir: -1 }
    ] : [];
    particles = [];
    waves = [];
    state.message = level === 1 ? "Strike C5, then G5 — click a bell or press E nearby." : "Phrase: A5 → D5 → F#5 → A5. Keep moving!";
    state.messageTimer = 4.8;
  }

  function initAudio() {
    if (audio.context || !audio.enabled) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) audio.context = new AudioContext();
  }

  function tone(frequency, duration = 0.46, type = "sine", volume = 0.12, delay = 0) {
    if (!audio.enabled) return;
    initAudio();
    if (!audio.context) return;
    const ac = audio.context;
    if (ac.state === "suspended") ac.resume();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    const now = ac.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  function playBellSound(index) {
    const frequency = config().frequencies[index];
    tone(frequency, 0.62, "sine", 0.16);
    tone(frequency * 2.01, 0.42, "triangle", 0.045, 0.01);
    tone(frequency * 3, 0.3, "sine", 0.018, 0.025);
  }

  function playChord() {
    currentSequence.forEach((index, i) => tone(config().frequencies[index], 1, "sine", 0.105, i * 0.045));
    tone(config().frequencies[0] * 0.5, 1.2, "triangle", 0.055, 0.08);
  }

  function playEmp() {
    tone(116, 0.8, "sawtooth", 0.065);
    tone(174, 0.7, "sine", 0.06, 0.04);
  }

  function playImpact() {
    tone(92, 0.24, "triangle", 0.1);
    tone(68, 0.35, "sawtooth", 0.045, 0.02);
  }

  function strikeBell(index) {
    const bell = bells[index];
    if (!bell || state.screen !== "playing") return;
    if (bell.locked > 0) {
      state.message = `Switch locked · ${bell.locked.toFixed(1)}s`;
      state.messageTimer = 1.1;
      tone(175, 0.12, "square", 0.025);
      return;
    }
    playBellSound(index);
    bell.pulse = 1;
    bell.active = true;
    waves.push({ x: bell.x, y: bell.y, r: 12, life: 0.9, max: 0.9, hue: index % 2 ? 276 : 184 });
    burst(bell.x, bell.y, index % 2 ? "#c39cff" : "#7cf5ed", 19);
    state.lastBell = index;

    if (index === currentSequence[state.sequenceIndex]) {
      state.sequenceIndex++;
      state.message = `Harmonic phrase · ${state.sequenceIndex}/${currentSequence.length}`;
      state.messageTimer = 1.6;
      if (state.sequenceIndex === currentSequence.length) {
        state.gateOpen = true;
        state.message = "HARMONY FOUND · THE ACOUSTIC GATE IS OPEN";
        state.messageTimer = 3;
        state.transition = 1.6;
        playChord();
        tone(1046.5, 1.15, "sine", 0.085, 0.12);
        for (let i = 0; i < 36; i++) {
          burst(866 + Math.random() * 80, 320 + Math.random() * 180, "#8afaf2", 1);
        }
      }
    } else {
      state.sequenceIndex = index === currentSequence[0] ? 1 : 0;
      state.message = state.sequenceIndex ? "Good start — keep the phrase going." : "Dissonance. The phrase has reset.";
      state.messageTimer = 1.5;
      if (state.sequenceIndex) state.sequenceIndex = 1;
    }
  }

  function toggleSound() {
    audio.enabled = !audio.enabled;
    audioStatus.textContent = audio.enabled ? "SOUND ON" : "SOUND OFF";
    audioStatus.style.color = audio.enabled ? "#76f5f1" : "#8988a9";
    if (audio.enabled) initAudio();
  }

  function burst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU;
      const speed = 20 + Math.random() * 130;
      particles.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 25,
        life: 0.45 + Math.random() * 0.65, max: 1.1,
        size: 1.3 + Math.random() * 3, color
      });
    }
  }

  function startFromMenu(level) {
    initAudio();
    loadLevel(level);
  }

  function handleCanvasClick(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = (event.clientX - rect.left) * W / rect.width;
    pointer.y = (event.clientY - rect.top) * H / rect.height;

    if (state.screen === "playing") {
      for (let i = 0; i < bells.length; i++) {
        const bell = bells[i];
        if (Math.hypot(pointer.x - bell.x, pointer.y - (bell.y - 5)) < 34) {
          initAudio();
          strikeBell(i);
          return;
        }
      }
    }

    for (const zone of hitZones) {
      if (pointer.x >= zone.x && pointer.x <= zone.x + zone.w &&
          pointer.y >= zone.y && pointer.y <= zone.y + zone.h) {
        zone.action();
        return;
      }
    }
  }

  canvas.addEventListener("click", handleCanvasClick);
  canvas.addEventListener("pointermove", event => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = (event.clientX - rect.left) * W / rect.width;
    pointer.y = (event.clientY - rect.top) * H / rect.height;
  });

  window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    if ([" ", "arrowup", "arrowleft", "arrowright"].includes(key)) event.preventDefault();
    keys.add(key);
    if (key === "escape") {
      if (state.screen === "playing") state.screen = "paused";
      else if (state.screen === "paused") state.screen = "playing";
    }
    if (key === "r" && ["playing", "paused", "gameover", "complete"].includes(state.screen)) loadLevel(state.level);
    if (key === "e" && state.screen === "playing") {
      const nearest = bells.reduce((best, bell) => {
        const d = Math.hypot(player.x + player.w / 2 - bell.x, player.y + player.h / 2 - bell.y);
        return d < best.d ? { d, index: bell.index } : best;
      }, { d: Infinity, index: -1 });
      if (nearest.d < 94) strikeBell(nearest.index);
    }
    if (key === "enter" && state.screen === "menu") startFromMenu(1);
  });
  window.addEventListener("keyup", event => keys.delete(event.key.toLowerCase()));
  window.addEventListener("blur", () => keys.clear());

  function update(dt) {
    const step = Math.min(dt, 0.033);
    for (const p of particles) {
      p.life -= step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.vx *= Math.pow(0.2, step);
      p.vy += 120 * step;
    }
    particles = particles.filter(p => p.life > 0);
    waves.forEach(w => { w.life -= step; w.r += 110 * step; });
    waves = waves.filter(w => w.life > 0);
    bells.forEach(b => {
      b.pulse = Math.max(0, b.pulse - step * 1.5);
      b.locked = Math.max(0, b.locked - step);
    });
    if (state.messageTimer > 0) state.messageTimer -= step;
    if (state.transition > 0) state.transition -= step;
    state.pulseFlash = Math.max(0, state.pulseFlash - step);
    if (state.screen !== "playing") return;

    state.elapsed += step;
    if (player.invulnerable > 0) player.invulnerable -= step;
    const left = keys.has("a") || keys.has("arrowleft");
    const right = keys.has("d") || keys.has("arrowright");
    const jump = keys.has("w") || keys.has("arrowup") || keys.has(" ");
    const accel = 890;
    if (left) { player.vx -= accel * step; player.facing = -1; }
    if (right) { player.vx += accel * step; player.facing = 1; }
    if (!left && !right) player.vx *= Math.pow(0.0015, step);
    player.vx = Math.max(-255, Math.min(255, player.vx));
    if (jump && player.grounded) {
      player.vy = -425;
      player.grounded = false;
      tone(260, 0.12, "sine", 0.024);
    }
    player.vy = Math.min(620, player.vy + 1050 * step);
    const oldX = player.x;
    const oldY = player.y;
    player.x += player.vx * step;
    player.x = Math.max(10, Math.min(W - player.w - 8, player.x));
    player.y += player.vy * step;
    player.grounded = false;
    for (const p of platforms) {
      const horizontal = player.x + player.w > p.x && player.x < p.x + p.w;
      if (horizontal && player.vy >= 0 && oldY + player.h <= p.y + 3 && player.y + player.h >= p.y) {
        player.y = p.y - player.h;
        player.vy = 0;
        player.grounded = true;
      } else if (horizontal && player.vy < 0 && oldY >= p.y + p.h && player.y < p.y + p.h) {
        player.y = p.y + p.h;
        player.vy = 0;
      }
    }
    if (!state.gateOpen && player.y + player.h > 394 && player.y < 520) {
      const gateX = config().gateX;
      if (oldX + player.w <= gateX && player.x + player.w > gateX) {
        player.x = gateX - player.w;
        player.vx = 0;
      } else if (oldX >= gateX + 50 && player.x < gateX + 50) {
        player.x = gateX + 50;
        player.vx = 0;
      }
    }
    if (player.y > H + 40) damagePlayer();

    if (config().hazards) {
      state.pulseTimer -= step;
      if (state.pulseTimer <= 0) {
        state.pulseTimer = 8.5;
        state.pulseFlash = 0.8;
        playEmp();
        if (state.lastBell >= 0) {
          state.lockBell = state.lastBell;
          state.lockTimer = 3.5;
          bells[state.lockBell].locked = 3.5;
        }
        state.message = state.lastBell >= 0 ? `EMP PULSE · ${config().notes[state.lockBell]} switch locked` : "EMP PULSE · no switch was active";
        state.messageTimer = 2.2;
      }
      state.lockTimer = state.lockBell >= 0 ? bells[state.lockBell].locked : 0;
      shards.forEach((shard, i) => {
        const t = state.elapsed * shard.speed + shard.phase;
        if (i === 0) { shard.x = 356 + Math.sin(t) * shard.amp; }
        else if (i === 1) { shard.y = 399 + Math.sin(t) * shard.amp; }
        else { shard.x = 838 + Math.sin(t) * shard.amp; }
        if (player.invulnerable <= 0 && circleRect(shard.x, shard.y, shard.r + 4, player.x, player.y, player.w, player.h)) damagePlayer();
      });
    }

    if (state.gateOpen && state.level === 2 && player.x + player.w > config().gateX && player.y + player.h > 350) {
      state.screen = "victory";
    }
  }

  function circleRect(cx, cy, radius, x, y, w, h) {
    const nx = Math.max(x, Math.min(cx, x + w));
    const ny = Math.max(y, Math.min(cy, y + h));
    return (cx - nx) ** 2 + (cy - ny) ** 2 < radius ** 2;
  }

  function damagePlayer() {
    if (player.invulnerable > 0 || state.screen !== "playing") return;
    player.health--;
    player.invulnerable = 1.65;
    player.vx = -player.facing * 150;
    player.vy = -230;
    playImpact();
    burst(player.x + player.w / 2, player.y + player.h / 2, "#ff6dcb", 20);
    if (player.health <= 0) state.screen = "gameover";
    else {
      state.message = `Resonance hit · ${player.health} ${player.health === 1 ? "heart" : "hearts"} remain`;
      state.messageTimer = 1.8;
    }
  }

  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, state.level === 2 ? "#15112d" : "#17122e");
    grad.addColorStop(.58, "#11152d");
    grad.addColorStop(1, "#0b1425");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(510, 270, 15, 510, 270, 520);
    glow.addColorStop(0, "rgba(79,78,151,.21)");
    glow.addColorStop(1, "rgba(17,17,42,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Layered cave silhouettes
    ctx.fillStyle = "#14102a";
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(0, 145); ctx.lineTo(48, 168); ctx.lineTo(72, 112);
    ctx.lineTo(112, 190); ctx.lineTo(153, 143); ctx.lineTo(200, 202); ctx.lineTo(238, 120);
    ctx.lineTo(285, 178); ctx.lineTo(330, 102); ctx.lineTo(382, 167); ctx.lineTo(426, 116);
    ctx.lineTo(480, 194); ctx.lineTo(530, 114); ctx.lineTo(582, 178); ctx.lineTo(635, 120);
    ctx.lineTo(696, 185); ctx.lineTo(746, 113); ctx.lineTo(792, 172); ctx.lineTo(842, 104);
    ctx.lineTo(895, 190); ctx.lineTo(946, 130); ctx.lineTo(1000, 168); ctx.lineTo(1000, 0); ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(8,12,29,.68)";
    ctx.beginPath();
    ctx.moveTo(0, H); ctx.lineTo(0, 497); ctx.lineTo(72, 470); ctx.lineTo(135, 501);
    ctx.lineTo(208, 467); ctx.lineTo(275, 505); ctx.lineTo(355, 474); ctx.lineTo(432, 513);
    ctx.lineTo(515, 475); ctx.lineTo(580, 510); ctx.lineTo(656, 466); ctx.lineTo(728, 504);
    ctx.lineTo(806, 473); ctx.lineTo(872, 505); ctx.lineTo(946, 469); ctx.lineTo(1000, 494);
    ctx.lineTo(1000, H); ctx.closePath(); ctx.fill();

    drawCrystalCluster(70, 422, 1.15, "#6659c5");
    drawCrystalCluster(850, 424, 1.3, "#4279b6");
    drawCrystalCluster(480, 154, .7, "#6557a9");
    drawCrystalCluster(740, 152, .55, "#387e9a");

    for (let i = 0; i < 42; i++) {
      const x = (i * 193 + 31) % W;
      const y = (i * 97 + 24) % 450;
      const twinkle = .2 + .3 * (0.5 + 0.5 * Math.sin(state.elapsed * .9 + i * 2));
      ctx.fillStyle = `rgba(158,220,255,${twinkle})`;
      ctx.beginPath(); ctx.arc(x, y, i % 5 === 0 ? 1.5 : .8, 0, TAU); ctx.fill();
    }

    if (state.pulseFlash > 0) {
      ctx.fillStyle = `rgba(153,111,255,${state.pulseFlash * .12})`;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = `rgba(183,139,255,${state.pulseFlash * .65})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(500, 335, 150 + (1 - state.pulseFlash) * 700, 75 + (1 - state.pulseFlash) * 380, 0, 0, TAU);
      ctx.stroke();
    }
  }

  function drawCrystalCluster(x, y, scale, color) {
    const shapes = [[0, 0, 18, 83], [22, 14, 14, 64], [-19, 24, 13, 57], [41, 31, 11, 48]];
    shapes.forEach(([dx, dy, width, height], i) => {
      ctx.save();
      ctx.translate(x + dx * scale, y + dy * scale);
      ctx.scale(scale, scale);
      const c = i % 2 ? "#7edfe1" : color;
      ctx.shadowColor = c;
      ctx.shadowBlur = 17;
      ctx.fillStyle = i % 2 ? "rgba(100,209,221,.3)" : `${color}55`;
      ctx.strokeStyle = `${c}aa`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(-width / 2, -height * .62);
      ctx.lineTo(-width * .24, -height); ctx.lineTo(width * .32, -height * .72);
      ctx.lineTo(width / 2, 0); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    });
  }

  function drawPlatforms() {
    platforms.forEach((p, index) => {
      const gradient = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h + 12);
      gradient.addColorStop(0, index ? "#333b68" : "#263454");
      gradient.addColorStop(1, "#111a33");
      ctx.fillStyle = gradient;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.fillStyle = "#70e8ee";
      ctx.shadowColor = "#48d8ed";
      ctx.shadowBlur = 12;
      ctx.fillRect(p.x, p.y, p.w, 2);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(151,168,241,.25)";
      ctx.strokeRect(p.x + .5, p.y + .5, p.w - 1, p.h - 1);
      for (let i = 0; i < Math.floor(p.w / 32); i++) {
        ctx.fillStyle = "rgba(160,172,226,.14)";
        ctx.fillRect(p.x + 8 + i * 32, p.y + 6, 12, 1);
      }
    });
  }

  function drawCarillon() {
    if (bells.length < 2) return;
    ctx.save();
    ctx.setLineDash([5, 7]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(119,242,235,.35)";
    ctx.shadowColor = "#67e6ec";
    ctx.shadowBlur = 7;
    ctx.beginPath();
    bells.forEach((b, i) => i ? ctx.lineTo(b.x, b.y + 4) : ctx.moveTo(b.x, b.y + 4));
    ctx.stroke();
    ctx.restore();
    bells.forEach((bell, i) => drawBell(bell, i));
  }

  function drawBell(bell, index) {
    const locked = bell.locked > 0;
    const hue = index === 1 ? "#c49aff" : index === 2 ? "#ff8fc8" : "#75f2ea";
    const glow = bell.pulse > 0 ? 19 + bell.pulse * 22 : 12;
    ctx.save();
    ctx.translate(bell.x, bell.y + 3);
    ctx.shadowColor = locked ? "#ff9d72" : hue;
    ctx.shadowBlur = glow;
    ctx.lineWidth = 2;
    ctx.strokeStyle = locked ? "#ffb06e" : hue;
    ctx.fillStyle = locked ? "rgba(111,55,49,.86)" : "rgba(29,37,69,.92)";
    ctx.beginPath();
    ctx.moveTo(-17, -15); ctx.quadraticCurveTo(-15, -23, 0, -23);
    ctx.quadraticCurveTo(15, -23, 17, -15); ctx.lineTo(20, 2);
    ctx.quadraticCurveTo(21, 10, 11, 13); ctx.lineTo(-11, 13);
    ctx.quadraticCurveTo(-21, 10, -20, 2); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = locked ? "#ffbd83" : hue;
    ctx.beginPath(); ctx.ellipse(0, 13, 7, 3.5, 0, 0, TAU); ctx.fill();
    ctx.fillRect(-2, -29, 4, 8);
    ctx.beginPath(); ctx.arc(0, -30, 4, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#f3f2ff";
    ctx.font = "700 11px Manrope, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(config().notes[index], 0, -39);
    ctx.font = "9px 'DM Mono', monospace";
    ctx.fillStyle = locked ? "#ffbd83" : "rgba(238,237,255,.82)";
    ctx.fillText(locked ? `${bell.locked.toFixed(1)}s` : `NODE ${index + 1}`, 0, 31);
    ctx.restore();

    if (bell.pulse > 0) {
      ctx.strokeStyle = `rgba(126,245,237,${bell.pulse * .55})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bell.x, bell.y - 4, 24 + (1 - bell.pulse) * 28, 0, TAU);
      ctx.stroke();
    }
  }

  function drawGate() {
    const gx = config().gateX;
    const open = state.gateOpen;
    const gateGlow = ctx.createRadialGradient(gx + 25, 422, 3, gx + 25, 422, 90);
    gateGlow.addColorStop(0, open ? "rgba(103,255,233,.28)" : "rgba(160,103,255,.2)");
    gateGlow.addColorStop(1, "rgba(61,67,133,0)");
    ctx.fillStyle = gateGlow;
    ctx.fillRect(gx - 55, 320, 150, 200);
    ctx.save();
    ctx.shadowColor = open ? "#76fff0" : "#ad80ff";
    ctx.shadowBlur = open ? 28 : 18;
    ctx.lineWidth = 4;
    ctx.strokeStyle = open ? "#8affed" : "#a886f2";
    ctx.beginPath();
    ctx.moveTo(gx, 520); ctx.lineTo(gx, 406);
    ctx.arc(gx + 25, 406, 25, Math.PI, 0);
    ctx.lineTo(gx + 50, 520);
    ctx.stroke();
    if (!open) {
      ctx.fillStyle = "rgba(112,82,186,.14)";
      ctx.beginPath(); ctx.arc(gx + 25, 425, 22, Math.PI, 0); ctx.lineTo(gx + 47, 520); ctx.lineTo(gx + 3, 520); ctx.closePath(); ctx.fill();
      for (let y = 436; y < 520; y += 18) {
        ctx.strokeStyle = "rgba(190,163,255,.4)";
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(gx + 4, y); ctx.lineTo(gx + 46, y); ctx.stroke();
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const t = state.elapsed * 2 + i * TAU / 5;
        ctx.fillStyle = `rgba(135,255,234,${.35 + .3 * Math.sin(t)})`;
        ctx.beginPath(); ctx.arc(gx + 25 + Math.cos(t) * 27, 445 + Math.sin(t) * 49, 2.4, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();
    ctx.fillStyle = "#c8c0ed";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(open ? "EXIT" : "ACOUSTIC GATE", gx + 25, 546);
  }

  function drawShards() {
    shards.forEach(shard => {
      ctx.save();
      ctx.translate(shard.x, shard.y);
      ctx.rotate(state.elapsed * 1.4);
      ctx.shadowColor = "#ff69c7";
      ctx.shadowBlur = 19;
      ctx.fillStyle = "rgba(246,102,207,.23)";
      ctx.strokeStyle = "#ff91dc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -shard.r * 1.8);
      ctx.lineTo(shard.r * .6, -shard.r * .3);
      ctx.lineTo(shard.r * 1.45, 0);
      ctx.lineTo(shard.r * .5, shard.r * .48);
      ctx.lineTo(0, shard.r * 1.65);
      ctx.lineTo(-shard.r * .7, shard.r * .35);
      ctx.lineTo(-shard.r * 1.35, 0);
      ctx.lineTo(-shard.r * .5, -shard.r * .65);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(255,220,248,.65)";
      ctx.beginPath(); ctx.moveTo(0, -shard.r); ctx.lineTo(0, shard.r); ctx.stroke();
      ctx.restore();
    });
  }

  function drawPlayer() {
    if (player.invulnerable > 0 && Math.floor(state.elapsed * 13) % 2 === 0) return;
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.shadowColor = "#73f3ed";
    ctx.shadowBlur = 22;
    const orb = ctx.createRadialGradient(-4, -7, 1, 0, 0, 20);
    orb.addColorStop(0, "#f7ffff");
    orb.addColorStop(.3, "#91fff3");
    orb.addColorStop(1, "#38a9c1");
    ctx.fillStyle = orb;
    ctx.beginPath(); ctx.ellipse(0, 0, 12, 16, 0, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(209,255,251,.9)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, 17 + Math.sin(state.elapsed * 7) * 1.5, 0, TAU); ctx.stroke();
    ctx.fillStyle = "#273157";
    ctx.beginPath(); ctx.arc(player.facing * 4, -2, 2, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function drawParticles() {
    particles.forEach(p => {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    waves.forEach(w => {
      ctx.globalAlpha = Math.max(0, w.life / w.max) * .75;
      ctx.strokeStyle = `hsl(${w.hue}, 95%, 73%)`;
      ctx.lineWidth = 2.2;
      ctx.shadowColor = `hsl(${w.hue}, 95%, 73%)`;
      ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, TAU); ctx.stroke();
    });
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  function roundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function drawTopHUD() {
    ctx.fillStyle = "rgba(12,13,34,.72)";
    roundedRect(24, 18, 952, 48, 11); ctx.fill();
    ctx.strokeStyle = "rgba(175,166,244,.17)"; ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = "left";
    ctx.fillStyle = "#f1efff"; ctx.font = "800 14px Manrope, sans-serif";
    ctx.fillText(`0${state.level}  /  ${config().name.toUpperCase()}`, 43, 47);
    ctx.fillStyle = "#8b89a9"; ctx.font = "10px 'DM Mono', monospace";
    ctx.fillText(config().subtitle.toUpperCase(), 330, 46);
    ctx.textAlign = "right";
    if (state.level === 2) {
      ctx.fillStyle = "#cfc8ef"; ctx.font = "10px 'DM Mono', monospace";
      ctx.fillText(`EMP ${Math.max(0, state.pulseTimer).toFixed(1)}s`, 838, 47);
    }
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < player.health ? "#ff81d3" : "rgba(178,165,204,.24)";
      ctx.shadowColor = i < player.health ? "#ff61c8" : "transparent";
      ctx.shadowBlur = i < player.health ? 10 : 0;
      drawHeart(878 + i * 22, 42, 7);
    }
    ctx.shadowBlur = 0;

    ctx.fillStyle = "rgba(12,13,34,.78)";
    roundedRect(24, 78, 260, 39, 9); ctx.fill();
    ctx.strokeStyle = "rgba(175,166,244,.14)"; ctx.stroke();
    ctx.textAlign = "left";
    ctx.fillStyle = "#82809f"; ctx.font = "9px 'DM Mono', monospace";
    ctx.fillText("HARMONIC PHRASE", 38, 94);
    ctx.fillStyle = "#eeeaff"; ctx.font = "600 12px 'DM Mono', monospace";
    const phrase = currentSequence.map((noteIndex, i) => {
      const done = i < state.sequenceIndex;
      return `${done ? "●" : "○"} ${config().notes[noteIndex]}`;
    }).join("   ");
    ctx.fillText(phrase, 38, 108);

    if (state.level === 2 && state.lockBell >= 0 && state.lockTimer > 0) {
      ctx.fillStyle = "rgba(39,23,49,.8)";
      roundedRect(722, 78, 254, 39, 9); ctx.fill();
      ctx.strokeStyle = "rgba(255,158,121,.38)"; ctx.stroke();
      ctx.fillStyle = "#ffba93"; ctx.font = "10px 'DM Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText(`${config().notes[state.lockBell]} SWITCH LOCKED · ${state.lockTimer.toFixed(1)}s`, 849, 102);
    }
  }

  function drawHeart(x, y, size) {
    ctx.beginPath();
    ctx.moveTo(x, y + size * .85);
    ctx.bezierCurveTo(x - size * 1.8, y - size * .2, x - size * .8, y - size * 1.25, x, y - size * .55);
    ctx.bezierCurveTo(x + size * .8, y - size * 1.25, x + size * 1.8, y - size * .2, x, y + size * .85);
    ctx.fill();
  }

  function drawHint() {
    const text = state.messageTimer > 0 ? state.message :
      state.level === 1 ? "Click a quartz bell to strike it · stand close + press E also works" :
        "Strike the glowing notes in order · avoid the moving shards";
    ctx.textAlign = "center";
    ctx.font = "11px 'DM Mono', monospace";
    const width = Math.min(750, Math.max(340, ctx.measureText(text).width + 42));
    ctx.fillStyle = state.messageTimer > 0 && state.message.includes("EMP") ? "rgba(69,35,74,.86)" : "rgba(10,13,30,.78)";
    roundedRect((W - width) / 2, 562, width, 25, 8); ctx.fill();
    ctx.strokeStyle = "rgba(148,207,222,.18)"; ctx.stroke();
    ctx.fillStyle = state.messageTimer > 0 && state.message.includes("EMP") ? "#ffb4db" : "#c5c6e4";
    ctx.fillText(text, W / 2, 579);
  }

  function button(x, y, w, h, label, action, primary = false, hint = "") {
    const hover = pointer.x >= x && pointer.x <= x + w && pointer.y >= y && pointer.y <= y + h;
    ctx.save();
    ctx.fillStyle = primary
      ? (hover ? "rgba(128,255,239,.28)" : "rgba(104,239,226,.18)")
      : (hover ? "rgba(163,137,255,.2)" : "rgba(119,106,180,.12)");
    roundedRect(x, y, w, h, 9); ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = primary ? (hover ? "#b3fff5" : "rgba(122,250,238,.7)") : (hover ? "#c2aaff" : "rgba(181,166,238,.35)");
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = primary ? "#eafffd" : "#e4e0fa";
    ctx.font = "700 13px Manrope, sans-serif";
    ctx.fillText(label, x + w / 2, y + h / 2 + (hint ? -3 : 4));
    if (hint) {
      ctx.fillStyle = "#a29dbb"; ctx.font = "9px 'DM Mono', monospace";
      ctx.fillText(hint, x + w / 2, y + h / 2 + 13);
    }
    ctx.restore();
    hitZones.push({ x, y, w, h, action });
  }

  function panel(title, subtitle) {
    ctx.fillStyle = "rgba(7,8,24,.75)";
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(500, 263, 15, 500, 300, 410);
    g.addColorStop(0, "rgba(76,67,139,.42)");
    g.addColorStop(1, "rgba(13,13,36,.12)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f2f0ff";
    ctx.font = "800 40px Manrope, sans-serif";
    ctx.shadowColor = "#8f7cf4"; ctx.shadowBlur = 24;
    ctx.fillText(title, 500, 238);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#aaa6c7";
    ctx.font = "13px 'DM Mono', monospace";
    ctx.fillText(subtitle, 500, 269);
  }

  function drawMenu() {
    drawBackground();
    // Floating ornamental facets
    for (let i = 0; i < 6; i++) {
      const x = 170 + i * 132;
      const y = 222 + Math.sin(state.elapsed + i * .8) * 9;
      ctx.strokeStyle = `rgba(129,245,238,${.19 + .08 * Math.sin(state.elapsed * 2 + i)})`;
      ctx.beginPath(); ctx.moveTo(x, y - 10); ctx.lineTo(x + 7, y); ctx.lineTo(x, y + 10); ctx.lineTo(x - 7, y); ctx.closePath(); ctx.stroke();
    }
    hitZones = [];
    panel("Quartz Harmonics", "A physics puzzle of tuned bells, deep caves, and one perfect phrase.");
    button(350, 311, 300, 52, "PLAY GAME", () => startFromMenu(1), true, "BEGIN AT THE FIRST GEODE");
    button(350, 376, 144, 44, "LEVEL SELECT", () => { state.screen = "select"; }, false);
    button(506, 376, 144, 44, "CONTROLS", () => { state.screen = "controls"; }, false);
    button(350, 432, 300, 40, audio.enabled ? "SOUND  ·  ON" : "SOUND  ·  OFF", toggleSound, false, "WEB AUDIO TONES");
    ctx.fillStyle = "#777692"; ctx.font = "10px 'DM Mono', monospace"; ctx.textAlign = "center";
    ctx.fillText("MOVE · JUMP · STRIKE · LISTEN", 500, 501);
  }

  function drawSelect() {
    drawBackground();
    hitZones = [];
    panel("Choose a Geode", "Every cave has its own harmonic phrase.");
    button(272, 310, 210, 92, "01  ·  CRYSTAL RESONANCE", () => startFromMenu(1), true, "TWO NOTES · NO HAZARDS");
    button(518, 310, 210, 92, "02  ·  RESONANT DANGER", () => startFromMenu(2), false, "THREE BELLS · EMP · SHARDS");
    button(410, 432, 180, 42, "BACK", () => { state.screen = "menu"; });
  }

  function drawControls() {
    drawBackground();
    hitZones = [];
    panel("How to Play", "A small orb. A living cave. A phrase waiting to be found.");
    ctx.textAlign = "left";
    ctx.font = "13px 'DM Mono', monospace";
    const lines = [
      ["A / D  or  ← / →", "Move through the cave"],
      ["W / ↑ / SPACE", "Jump across platforms"],
      ["CLICK A BELL", "Strike a note from anywhere"],
      ["E", "Strike the nearest bell when close"],
      ["R", "Restart the current level"],
      ["ESC", "Pause or resume"]
    ];
    lines.forEach((line, i) => {
      const y = 315 + i * 31;
      ctx.fillStyle = "#8df5ea"; ctx.fillText(line[0], 350, y);
      ctx.fillStyle = "#cecae4"; ctx.fillText(line[1], 535, y);
    });
    button(410, 510, 180, 42, "BACK", () => { state.screen = "menu"; });
  }

  function drawPaused() {
    hitZones = [];
    panel("Paused", "Take a breath. The bells will wait.");
    button(390, 320, 220, 48, "RESUME", () => { state.screen = "playing"; }, true);
    button(390, 380, 220, 42, "RESTART LEVEL", () => loadLevel(state.level));
    button(390, 434, 220, 42, "MAIN MENU", () => { state.screen = "menu"; });
  }

  function drawCompleteScreen(victory = false) {
    hitZones = [];
    panel(victory ? "The Geode Sings" : "Harmonic Unlocked", victory
      ? "You crossed the resonant cave and found the final chord."
      : "The gate is open. The cave answers your melody.");
    button(365, 330, 270, 48, state.level === 1 && !victory ? "ENTER THE NEXT GEODE" : "PLAY AGAIN", () => {
      if (state.level === 1 && !victory) loadLevel(2);
      else loadLevel(1);
    }, true);
    button(410, 392, 180, 42, "MAIN MENU", () => { state.screen = "menu"; });
    if (!victory && state.level === 1) button(410, 446, 180, 38, "REPLAY LEVEL", () => loadLevel(1));
  }

  function drawGameOver() {
    hitZones = [];
    panel("The Resonance Fades", "The shards overwhelmed your energy. The cave is still waiting.");
    button(390, 330, 220, 48, "TRY AGAIN", () => loadLevel(state.level), true);
    button(390, 390, 220, 42, "MAIN MENU", () => { state.screen = "menu"; });
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    if (state.screen === "menu") { drawMenu(); return; }
    if (state.screen === "select") { drawSelect(); return; }
    if (state.screen === "controls") { drawControls(); return; }
    drawBackground();
    drawPlatforms();
    drawGate();
    drawCarillon();
    if (state.level === 2) drawShards();
    drawPlayer();
    drawParticles();
    drawTopHUD();
    drawHint();
    hitZones = [];
    if (state.screen === "paused") drawPaused();
    else if (state.screen === "complete") drawCompleteScreen(false);
    else if (state.screen === "victory") drawCompleteScreen(true);
    else if (state.screen === "gameover") drawGameOver();
  }

  function frame(time) {
    const dt = previousTime ? (time - previousTime) / 1000 : 0;
    previousTime = time;
    update(dt);
    if (state.screen === "playing" && state.level === 1 && state.gateOpen && state.transition <= 0) {
      state.screen = "complete";
    }
    render();
    animationId = requestAnimationFrame(frame);
  }

  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();
  animationId = requestAnimationFrame(frame);
})();
