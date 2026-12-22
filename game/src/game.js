'use strict';
/* Lantern Drift GP — an original dusk-harbor kart racer.
   Everything is drawn with canvas paths and every sound is synthesized
   with WebAudio. No images, no fonts, no network requests. */

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function fitCanvas() {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.style.width = Math.floor(W * s) + 'px';
  canvas.style.height = Math.floor(H * s) + 'px';
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

/* ---------------- helpers ---------------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeIn = (a, b, t) => a + (b - a) * t * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
const overlap = (x1, w1, x2, w2, p) => {
  const half = (p || 1) / 2;
  return !((x1 + w1 * half) < (x2 - w2 * half) || (x1 - w1 * half) > (x2 + w2 * half));
};
function fmtTime(t) {
  if (!isFinite(t) || t == null) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

/* deterministic rng so the harbor looks the same every visit */
let seed = 20261223;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }

/* ---------------- track ---------------- */
const SEG_LEN = 200;
const RUMBLE = 3;
const ROAD_W = 2100;               // half-width of the road, world units
const CAM_H = 1150;
const CAM_DEPTH = 0.84;
const PLAYER_Z = CAM_H * CAM_DEPTH;
const DRAW_DIST = 115;
const MAX_SPEED = SEG_LEN * 62;    // 12400 units/s
const TOTAL_LAPS = 3;

const segments = [];
let trackLength = 0;

function lastY() { return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y; }
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve: curve,
    p1: { world: { y: lastY(), z: n * SEG_LEN }, camera: {}, screen: {} },
    p2: { world: { y: y, z: (n + 1) * SEG_LEN }, camera: {}, screen: {} },
    sprites: [], boxes: [], fog: 0, clip: 0, looped: false
  });
}
function addRoad(enter, hold, leave, curve, y) {
  const startY = lastY(), endY = startY + (y || 0) * SEG_LEN, total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
  for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
}
function addStraight(n) { addRoad(n, n, n, 0, 0); }

function buildTrack() {
  addStraight(14);                 // start / finish straight
  addRoad(22, 26, 22, 2.2, 6);     // gentle right, climbing past the stalls
  addRoad(18, 20, 18, -3.4, 4);    // left sweeper by the lighthouse hill
  addStraight(10);
  addRoad(16, 22, 16, 4.6, -8);    // tight right, dropping to the quay
  addRoad(20, 24, 20, -2.0, -4);   // long left along the water
  addRoad(14, 16, 14, 5.2, 10);    // hairpin-ish right up the market steps
  addRoad(18, 18, 18, -4.2, 6);    // left over the crest
  addStraight(12);
  addRoad(20, 26, 20, 3.0, -12);   // downhill right
  addRoad(16, 18, 16, -5.0, -6);   // sharp left between the houses
  addRoad(22, 24, 22, 1.8, 4);     // easy right, lantern avenue
  addRoad(18, 20, 18, -2.8, 0);    // final left onto the straight
  addStraight(16);                 // run to the line (grid sits here)
  trackLength = segments.length * SEG_LEN;

  /* roadside scenery, seeded so it never changes between loads */
  const kinds = ['lantern', 'stall', 'tree', 'lantern', 'house', 'crowd', 'sign', 'crates', 'tree', 'stall'];
  for (let i = 6; i < segments.length; i++) {
    const seg = segments[i];
    if (i % 2 === 0) seg.sprites.push({ kind: 'lantern', offset: -1.55 - rnd() * 0.5, v: rnd() });
    if (i % 2 === 1) seg.sprites.push({ kind: 'lantern', offset: 1.55 + rnd() * 0.5, v: rnd() });
    if (i % 5 === 2) seg.sprites.push({ kind: pick(kinds), offset: (rnd() < 0.5 ? -1 : 1) * (2.3 + rnd() * 1.6), v: rnd() });
    if (i % 9 === 4) seg.sprites.push({ kind: pick(kinds), offset: (rnd() < 0.5 ? -1 : 1) * (3.4 + rnd() * 2.2), v: rnd() });
    if (i % 131 === 70 && i < segments.length - 90) seg.sprites.push({ kind: 'arch', offset: 0, v: rnd() });
  }
  /* item-box rows across the road */
  for (let i = 40; i < segments.length - 80; i += 52) {
    for (const off of [-0.55, 0, 0.55]) segments[i].boxes.push({ offset: off, taken: 0 });
  }
}
buildTrack();

function findSegment(z) {
  const n = segments.length;
  return segments[((Math.floor(z / SEG_LEN) % n) + n) % n];
}
function segYAt(z) {
  const seg = findSegment(z);
  const pct = (z % SEG_LEN) / SEG_LEN;
  return lerp(seg.p1.world.y, seg.p2.world.y, pct);
}
/* minimap outline: a harbor-loop shape; dots ride it by race progress */
const mapLoop = (() => {
  const ctrl = [
    [84, 112], [30, 104], [14, 72], [34, 44], [70, 52], [96, 26],
    [138, 14], [162, 40], [140, 66], [154, 96], [122, 114]
  ];
  const pts = [];
  for (let i = 0; i < ctrl.length; i++) {
    const p0 = ctrl[(i + ctrl.length - 1) % ctrl.length], p1 = ctrl[i];
    const p2 = ctrl[(i + 1) % ctrl.length], p3 = ctrl[(i + 2) % ctrl.length];
    for (let t = 0; t < 1; t += 0.08) {
      const t2 = t * t, t3 = t2 * t;
      pts.push({
        x: 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        y: 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
      });
    }
  }
  return pts;
})();
function mapPoint(dist) {
  const frac = (((dist / trackLength) % 1) + 1) % 1;
  return mapLoop[Math.floor(frac * mapLoop.length) % mapLoop.length];
}

/* ---------------- racers ---------------- */
const RIVALS = [
  { name: 'Momo',  color: '#ff5d73', dark: '#c22e47', skill: 0.985 },
  { name: 'Pesto', color: '#37c978', dark: '#1e8a4c', skill: 0.965 },
  { name: 'Yuki',  color: '#4db2ff', dark: '#2273b8', skill: 0.955 },
  { name: 'Bram',  color: '#ffb02e', dark: '#c97e0d', skill: 0.94 },
  { name: 'Suki',  color: '#b678ff', dark: '#7d43c9', skill: 0.93 },
  { name: 'Toro',  color: '#ff7a3c', dark: '#c24e17', skill: 0.915 },
  { name: 'Nami',  color: '#2fd4c4', dark: '#149184', skill: 0.90 }
];
const PLAYER = { name: 'You', color: '#ffd93c', dark: '#d9a80f' };
const ITEMS = [
  { id: 'boost',  label: 'LANTERN BOOST!',  short: 'Boost',  color: '#ffb02e' },
  { id: 'shield', label: 'WIND-BELL SHIELD!', short: 'Shield', color: '#4db2ff' },
  { id: 'bubble', label: 'SOAP BUBBLE!',    short: 'Bubble', color: '#9be7ff' },
  { id: 'cracker', label: 'FIRECRACKER!',   short: 'Cracker', color: '#ff5d5d' }
];

const G = {
  state: 'title',            // title | countdown | race | paused | podium
  time: 0, raceTime: 0, countT: 0, lastCount: 4,
  position: 0,               // camera z (wraps around the track)
  playerX: 0, speed: 0, playerDist: 0,
  lap: 1, lapStart: 0, lastLap: null, bestLap: null, prevLap: 1,
  item: null, boostT: 0, shield: false, spinT: 0, driftT: 0, driftDir: 0, steerVis: 0,
  banner: '', bannerT: 0, bannerColor: '#fff',
  skyOff: 0, hillOff: 0, shake: 0, finished: false, finishTime: null,
  rivals: [], bubbles: [], crackers: [], particles: [],
  standings: [], muted: false, shot: null, hintT: 0
};

function resetRace() {
  G.state = 'countdown'; G.countT = 0; G.lastCount = 4;
  G.raceTime = 0; G.lap = 1; G.prevLap = 1; G.lapStart = 0;
  G.lastLap = null; G.bestLap = null;
  G.speed = 0; G.playerX = -0.45; G.playerDist = -3950;
  G.item = null; G.boostT = 0; G.shield = false; G.spinT = 0; G.driftT = 0;
  G.banner = ''; G.bannerT = 0; G.finished = false; G.finishTime = null;
  G.bubbles = []; G.crackers = []; G.particles = []; G.standings = [];
  G.hintT = 9;
  for (const seg of segments) for (const b of seg.boxes) b.taken = 0;
  /* grid: two-wide rows behind the line, player last on the left */
  G.rivals = RIVALS.map((r, i) => {
    const row = Math.floor(i / 2), col = i % 2;
    return {
      name: r.name, color: r.color, dark: r.dark, skill: r.skill,
      dist: -950 - row * 950, offset: col === 0 ? -0.45 : 0.45,
      speed: 0, spinT: 0, boostT: 0, itemT: 6 + i * 3.7, wob: i * 1.37,
      finishTime: null, bumpT: 0
    };
  });
  syncCamera();
}
function syncCamera() {
  G.position = ((G.playerDist - PLAYER_Z) % trackLength + trackLength) % trackLength;
}
function racePosition() {
  let pos = 1;
  for (const r of G.rivals) if (r.dist > G.playerDist) pos++;
  return pos;
}
function showBanner(text, color, dur) {
  G.banner = text; G.bannerColor = color || '#ffffff'; G.bannerT = dur || 2.2;
}

/* ---------------- audio (all synthesized) ---------------- */
const AudioSys = {
  ac: null, master: null, engineOsc: null, engineGain: null,
  init() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    try {
      this.ac = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ac.createGain(); this.master.gain.value = G.muted ? 0 : 0.5;
      this.master.connect(this.ac.destination);
      this.engineOsc = this.ac.createOscillator(); this.engineOsc.type = 'sawtooth';
      const filt = this.ac.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 700;
      this.engineGain = this.ac.createGain(); this.engineGain.gain.value = 0;
      this.engineOsc.connect(filt); filt.connect(this.engineGain); this.engineGain.connect(this.master);
      this.engineOsc.start();
    } catch (e) { /* silent is fine */ }
  },
  tone(freq, dur, type, vol, slideTo) {
    if (!this.ac || G.muted) return;
    const t = this.ac.currentTime;
    const o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  noise(dur, vol, freq) {
    if (!this.ac || G.muted) return;
    const t = this.ac.currentTime, len = Math.floor(this.ac.sampleRate * dur);
    const buf = this.ac.createBuffer(1, len, this.ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ac.createBufferSource(); src.buffer = buf;
    const f = this.ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 900;
    const g = this.ac.createGain(); g.gain.value = vol || 0.2;
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t);
  },
  engine(speedPct, on) {
    if (!this.ac) return;
    const t = this.ac.currentTime;
    this.engineOsc.frequency.setTargetAtTime(55 + speedPct * 210 + (G.boostT > 0 ? 40 : 0), t, 0.06);
    this.engineGain.gain.setTargetAtTime(on && !G.muted ? 0.045 + speedPct * 0.05 : 0, t, 0.09);
  },
  setMuted(m) { if (this.master) this.master.gain.value = m ? 0 : 0.5; }
};

/* ---------------- input ---------------- */
const keys = {};
let mouseSteer = 0, mouseDown = false;
const PLAY_AGAIN = { x: W / 2 - 150, y: 600, w: 300, h: 62 };
const START_BTN = { x: W / 2 - 170, y: 548, w: 340, h: 68 };

window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys[k] = true;
  AudioSys.init();
  if (k === 'm') { G.muted = !G.muted; AudioSys.setMuted(G.muted); }
  if (G.shot) return;
  if (G.state === 'title' && (k === 'enter' || k === ' ')) startCountdown();
  else if (G.state === 'race' && k === ' ') useItem();
  else if ((k === 'p' || k === 'escape') && (G.state === 'race' || G.state === 'paused'))
    G.state = G.state === 'race' ? 'paused' : 'race';
  else if (k === 'r' && (G.state === 'race' || G.state === 'paused' || G.state === 'podium')) startCountdown();
  else if (G.state === 'podium' && k === 'enter') startCountdown();
});
window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
canvas.addEventListener('mousedown', e => {
  AudioSys.init();
  const p = canvasPos(e); mouseDown = true;
  mouseSteer = p.x < W / 2 ? -1 : 1;
  if (G.shot) return;
  if (G.state === 'title') startCountdown();
  else if (G.state === 'podium') {
    if (p.x >= PLAY_AGAIN.x && p.x <= PLAY_AGAIN.x + PLAY_AGAIN.w &&
        p.y >= PLAY_AGAIN.y && p.y <= PLAY_AGAIN.y + PLAY_AGAIN.h) startCountdown();
  } else if (G.state === 'race') useItem();
});
window.addEventListener('mouseup', () => { mouseDown = false; mouseSteer = 0; });
canvas.addEventListener('mousemove', e => {
  if (!mouseDown) return;
  const p = canvasPos(e);
  mouseSteer = p.x < W / 2 ? -1 : 1;
});

function startCountdown() { resetRace(); }

/* ---------------- gameplay ---------------- */
function grantItem() {
  const pos = racePosition();
  /* kinder odds when trailing, like a good party racer */
  let pool = ITEMS;
  if (pos <= 2) pool = [ITEMS[1], ITEMS[2], ITEMS[0]];
  if (pos >= 6) pool = [ITEMS[0], ITEMS[3], ITEMS[0], ITEMS[1]];
  G.item = pool[Math.floor(Math.random() * pool.length)];
  showBanner(G.item.label, G.item.color, 2.0);
  AudioSys.tone(880, 0.12, 'sine', 0.2);
  AudioSys.tone(1318, 0.18, 'sine', 0.2);
  setTimeout(() => AudioSys.tone(1760, 0.22, 'sine', 0.18), 90);
}
function useItem() {
  if (!G.item || G.state !== 'race') return;
  const it = G.item; G.item = null;
  if (it.id === 'boost') {
    G.boostT = 2.4; AudioSys.noise(0.7, 0.25, 1400);
    showBanner('BOOST!', '#ffb02e', 1.0);
  } else if (it.id === 'shield') {
    G.shield = true; AudioSys.tone(1046, 0.3, 'triangle', 0.2, 1568);
    showBanner('SHIELD UP!', '#4db2ff', 1.0);
  } else if (it.id === 'bubble') {
    G.bubbles.push({ dist: G.playerDist - 900, offset: G.playerX, life: 14 });
    AudioSys.tone(520, 0.25, 'sine', 0.18, 240);
    showBanner('BUBBLE DROPPED!', '#9be7ff', 1.0);
  } else if (it.id === 'cracker') {
    G.crackers.push({ dist: G.playerDist + 600, offset: G.playerX, life: 3.2, fromPlayer: true });
    AudioSys.noise(0.4, 0.22, 2400);
    showBanner('FIRECRACKER AWAY!', '#ff5d5d', 1.0);
  }
}
function spinOut(isPlayer, rival) {
  if (isPlayer) {
    if (G.shield) {
      G.shield = false; showBanner('SHIELD SAVED YOU!', '#4db2ff', 1.6);
      AudioSys.tone(784, 0.25, 'triangle', 0.2, 1175);
      return;
    }
    G.spinT = 1.4; G.boostT = 0;
    showBanner('SPUN OUT!', '#ff5d5d', 1.4);
    AudioSys.tone(900, 0.7, 'sine', 0.2, 180);
  } else if (rival) {
    rival.spinT = 1.6; rival.boostT = 0;
    AudioSys.tone(700, 0.4, 'sine', 0.08, 220);
  }
}
function spawnParticles(x, y, n, colors, spread, up) {
  for (let i = 0; i < n; i++) {
    G.particles.push({
      x, y, vx: (Math.random() - 0.5) * (spread || 300),
      vy: -(Math.random() * (up || 260)) - 40,
      life: 0.7 + Math.random() * 0.9, t: 0,
      color: colors[Math.floor(Math.random() * colors.length)],
      size: 4 + Math.random() * 7, rot: Math.random() * 6.28
    });
  }
}

function update(dt) {
  G.time += dt;
  if (G.bannerT > 0) G.bannerT -= dt;
  for (const p of G.particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; p.rot += dt * 7; }
  G.particles = G.particles.filter(p => p.t < p.life);

  if (G.state === 'countdown') {
    G.countT += dt;
    const c = 3 - Math.floor(G.countT);
    if (c !== G.lastCount && c >= 0) {
      G.lastCount = c;
      AudioSys.tone(c === 0 ? 1046 : 440, c === 0 ? 0.5 : 0.18, 'square', 0.14);
      if (c === 0) { G.state = 'race'; showBanner('GO!', '#7dff8a', 1.1); }
    }
    AudioSys.engine(0.12 + (keys['arrowup'] || keys['w'] ? 0.25 : 0), true);
    return;
  }
  if (G.state !== 'race') { AudioSys.engine(0, false); return; }

  G.raceTime += dt;
  if (G.hintT > 0) G.hintT -= dt;
  const playerSeg = findSegment(G.playerDist);
  const speedPct = G.speed / MAX_SPEED;
  const startPct = Math.min(1, G.speed / (MAX_SPEED * 0.25));

  /* steering */
  let steer = 0;
  if (keys['arrowleft'] || keys['a']) steer -= 1;
  if (keys['arrowright'] || keys['d']) steer += 1;
  if (mouseDown && Math.abs(mouseSteer) > 0) steer = mouseSteer;
  const dx = dt * 2.35 * startPct;
  const drifting = (keys['shift']) && steer !== 0 && G.speed > MAX_SPEED * 0.42 && G.spinT <= 0;
  if (G.spinT > 0) {
    G.spinT -= dt;
    G.speed = Math.max(MAX_SPEED * 0.12, G.speed - MAX_SPEED * 1.6 * dt);
  } else {
    if (drifting) {
      if (G.driftT === 0) G.driftDir = steer;
      G.driftT += dt;
      G.playerX += dx * 1.55 * steer;
      if (Math.random() < 0.75) spawnParticles(W / 2 + (Math.random() - 0.5) * 220, H - 88, 2,
        G.driftT > 0.75 ? ['#4db2ff', '#bfe9ff'] : ['#ffd93c', '#ff9a3c'], 260, 120);
    } else {
      if (G.driftT > 0.75) {
        G.boostT = Math.max(G.boostT, 0.85);
        showBanner('DRIFT BOOST!', '#4db2ff', 0.9);
        AudioSys.noise(0.45, 0.2, 1600);
      }
      G.driftT = 0;
      G.playerX += dx * steer;
    }
    /* centrifugal push on curves */
    G.playerX -= dx * speedPct * playerSeg.curve * 0.30;
  }
  G.steerVis = lerp(G.steerVis, steer * (drifting ? 1.7 : 1), Math.min(1, dt * 9));

  /* throttle */
  const topSpeed = MAX_SPEED * (G.boostT > 0 ? 1.34 : 1);
  if (G.boostT > 0) G.boostT -= dt;
  if (keys['arrowup'] || keys['w']) G.speed += MAX_SPEED * 0.42 * dt * (G.boostT > 0 ? 1.8 : 1);
  else if (keys['arrowdown'] || keys['s']) {
    if (G.speed > 400) G.speed -= MAX_SPEED * 1.15 * dt;
    else G.speed -= MAX_SPEED * 0.30 * dt;            // reverse
  } else G.speed -= MAX_SPEED * 0.16 * dt;
  if (G.boostT > 0 && G.speed < topSpeed) G.speed += MAX_SPEED * 0.85 * dt;

  const offRoad = Math.abs(G.playerX) > 1.02;
  if (offRoad && G.speed > MAX_SPEED * 0.34) {
    G.speed -= MAX_SPEED * 0.85 * dt;
    G.shake = Math.min(7, G.shake + dt * 26);
  } else G.shake = Math.max(0, G.shake - dt * 30);
  G.speed = clamp(G.speed, -MAX_SPEED * 0.22, topSpeed);
  G.playerX = clamp(G.playerX, -2.35, 2.35);
  G.playerDist += G.speed * dt;
  syncCamera();
  G.skyOff += playerSeg.curve * speedPct * dt * 14;
  G.hillOff += playerSeg.curve * speedPct * dt * 34;

  /* lap bookkeeping */
  const lapNow = clamp(Math.floor(G.playerDist / trackLength) + 1, 1, TOTAL_LAPS);
  if (lapNow > G.prevLap) {
    const lapTime = G.raceTime - G.lapStart;
    G.lastLap = lapTime;
    if (!G.bestLap || lapTime < G.bestLap) G.bestLap = lapTime;
    G.lapStart = G.raceTime;
    if (lapNow === TOTAL_LAPS) { showBanner('FINAL LAP!', '#ffd93c', 2.4); AudioSys.tone(988, 0.3, 'triangle', 0.2); }
    else showBanner('LAP ' + lapNow + '!', '#ffffff', 1.6);
  }
  G.prevLap = lapNow; G.lap = lapNow;

  /* item boxes */
  const segIdx = findSegment(G.playerDist).index;
  for (let k = -1; k <= 1; k++) {
    const seg = segments[(segIdx + k + segments.length) % segments.length];
    for (const b of seg.boxes) {
      if (b.taken > 0) { b.taken -= dt; continue; }
      const boxDist = Math.floor(G.playerDist / trackLength) * trackLength + seg.index * SEG_LEN;
      if (Math.abs(G.playerDist - boxDist) < 420 && Math.abs(G.playerX - b.offset) < 0.38) {
        b.taken = 6;
        if (!G.item) grantItem();
        else { G.boostT = Math.max(G.boostT, 0.6); showBanner('MINI BOOST!', '#ffb02e', 0.9); }
        spawnParticles(W / 2, H - 210, 16, ['#ffd93c', '#ff9ecb', '#9be7ff'], 420, 320);
      }
    }
  }

  /* rivals */
  for (const r of G.rivals) {
    const rSeg = findSegment(r.dist);
    const ahead = segments[(rSeg.index + 14) % segments.length];
    let target = clamp(-ahead.curve * 0.11, -0.72, 0.72) + Math.sin(G.raceTime * 0.55 + r.wob) * 0.16;
    /* dodge bubbles a little, not perfectly */
    for (const b of G.bubbles) {
      const dz = b.dist - r.dist;
      if (dz > 0 && dz < 2600 && Math.abs(b.offset - r.offset) < 0.5)
        target = clamp(b.offset + (r.offset >= b.offset ? 0.85 : -0.85), -0.85, 0.85);
    }
    r.offset += clamp(target - r.offset, -dt * 0.85, dt * 0.85);
    let top = MAX_SPEED * r.skill;
    top *= 1 - Math.min(0.34, Math.abs(ahead.curve) * 0.045);
    const gap = r.dist - G.playerDist;
    if (gap < -26000) top *= 1.045; else if (gap > 26000) top *= 0.965;   // gentle rubber-band
    if (r.boostT > 0) { r.boostT -= dt; top *= 1.3; }
    if (r.spinT > 0) { r.spinT -= dt; top = MAX_SPEED * 0.14; }
    if (r.bumpT > 0) r.bumpT -= dt;
    r.speed += clamp(top - r.speed, -MAX_SPEED * 1.4 * dt, MAX_SPEED * 0.40 * dt);
    r.dist += r.speed * dt;
    if (r.finishTime == null && r.dist >= TOTAL_LAPS * trackLength) r.finishTime = G.raceTime;
    /* rival item use: mostly boosts, now and then a bubble or cracker */
    r.itemT -= dt;
    if (r.itemT <= 0) {
      r.itemT = 9 + Math.random() * 9;
      const roll = Math.random();
      if (roll < 0.55) r.boostT = 1.8;
      else if (roll < 0.8) G.bubbles.push({ dist: r.dist - 900, offset: r.offset, life: 12 });
      else if (gap < 0 && gap > -22000) G.crackers.push({ dist: r.dist + 600, offset: r.offset, life: 3.2, fromPlayer: false });
    }
    /* kart-to-kart bump */
    const dz = r.dist - G.playerDist;
    if (Math.abs(dz) < 620 && Math.abs(r.offset - G.playerX) < 0.34 && r.bumpT <= 0 && G.spinT <= 0) {
      r.bumpT = 0.8;
      const push = G.playerX >= r.offset ? 1 : -1;
      G.playerX = clamp(G.playerX + push * 0.16, -2.35, 2.35);
      r.offset = clamp(r.offset - push * 0.14, -0.95, 0.95);
      if (dz > 0) G.speed = Math.min(G.speed, r.speed * 0.94);
      G.shake = Math.min(8, G.shake + 4);
      AudioSys.noise(0.16, 0.2, 320);
    }
  }

  /* dropped bubbles */
  for (const b of G.bubbles) {
    b.life -= dt;
    if (Math.abs(b.dist - G.playerDist) < 480 && Math.abs(b.offset - G.playerX) < 0.36 && G.speed > 1500) {
      b.life = 0; spinOut(true);
      spawnParticles(W / 2, H - 160, 22, ['#9be7ff', '#ffffff'], 480, 340);
    }
    for (const r of G.rivals) {
      if (b.life > 0 && Math.abs(b.dist - r.dist) < 480 && Math.abs(b.offset - r.offset) < 0.36 && r.spinT <= 0) {
        b.life = 0; spinOut(false, r);
      }
    }
  }
  G.bubbles = G.bubbles.filter(b => b.life > 0);

  /* firecrackers fly forward and home a little */
  for (const c of G.crackers) {
    c.life -= dt;
    c.dist += (MAX_SPEED * 1.55) * dt;
    let target = null, best = 1e12;
    if (c.fromPlayer) {
      for (const r of G.rivals) { const dz = r.dist - c.dist; if (dz > -300 && dz < best) { best = dz; target = r; } }
      if (target) c.offset += clamp(target.offset - c.offset, -dt * 1.6, dt * 1.6);
      if (target && Math.abs(target.dist - c.dist) < 520 && Math.abs(target.offset - c.offset) < 0.42) {
        c.life = 0; spinOut(false, target);
        showBanner(target.name.toUpperCase() + ' SPUN!', '#ff9a3c', 1.5);
        AudioSys.noise(0.35, 0.25, 700);
      }
    } else {
      c.offset += clamp(G.playerX - c.offset, -dt * 1.1, dt * 1.1);
      if (Math.abs(G.playerDist - c.dist) < 520 && Math.abs(G.playerX - c.offset) < 0.42) {
        c.life = 0; spinOut(true); AudioSys.noise(0.35, 0.25, 700);
      }
    }
  }
  G.crackers = G.crackers.filter(c => c.life > 0);

  AudioSys.engine(Math.abs(speedPct), true);

  /* finish */
  if (!G.finished && G.playerDist >= TOTAL_LAPS * trackLength) {
    G.finished = true; G.finishTime = G.raceTime;
    const lapTime = G.raceTime - G.lapStart;
    G.lastLap = lapTime;
    if (!G.bestLap || lapTime < G.bestLap) G.bestLap = lapTime;
    buildStandings();
    G.state = 'podium';
    const pos = racePosition();
    showBanner('FINISH! ' + ORD[pos - 1], '#ffd93c', 3);
    spawnParticles(W / 2, 240, 130, ['#ffd93c', '#ff5d73', '#4db2ff', '#7dff8a', '#ff9ecb'], 900, 520);
    [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => AudioSys.tone(f, 0.42, 'triangle', 0.2), i * 150));
    AudioSys.engine(0, false);
  }
}
function buildStandings() {
  const rows = [{ name: PLAYER.name, color: PLAYER.color, dark: PLAYER.dark, dist: G.playerDist, time: G.finishTime, isPlayer: true }];
  for (const r of G.rivals) {
    let t = r.finishTime;
    if (t == null) t = G.finishTime + Math.max(0.4, (TOTAL_LAPS * trackLength - r.dist) / (MAX_SPEED * 0.82));
    rows.push({ name: r.name, color: r.color, dark: r.dark, dist: r.dist, time: t, isPlayer: false });
  }
  rows.sort((a, b) => a.time - b.time);
  G.standings = rows;
}

/* ---------------- drawing primitives ---------------- */
function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function circle(x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.284); ctx.fill(); }
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || 800) + ' ' + size + 'px "Trebuchet MS", "Segoe UI", Verdana, sans-serif';
  ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function outlinedText(str, x, y, size, color, align) {
  ctx.font = '900 ' + size + 'px "Trebuchet MS", "Segoe UI", Verdana, sans-serif';
  ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(4, size / 7); ctx.strokeStyle = 'rgba(24,12,48,0.88)';
  ctx.strokeText(str, x, y); ctx.fillStyle = color; ctx.fillText(str, x, y);
}

/* ---------------- background: dusk harbor ---------------- */
function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#241448'); sky.addColorStop(0.42, '#5b2a72');
  sky.addColorStop(0.72, '#c94f6d'); sky.addColorStop(1, '#ffb26b');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  /* stars up top */
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 90; i++) {
    const sx = ((i * 173.3 + G.skyOff * 0.4) % (W + 40) + W + 40) % (W + 40) - 20;
    const sy = (i * 61.7) % 210;
    ctx.globalAlpha = 0.25 + ((i * 37) % 10) / 14;
    ctx.fillRect(sx, sy, 2.2, 2.2);
  }
  ctx.globalAlpha = 1;
  /* low sun + moon */
  const sunX = W * 0.72 - (G.skyOff % 60), sunY = 300;
  const glow = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 190);
  glow.addColorStop(0, 'rgba(255,214,140,0.95)'); glow.addColorStop(0.35, 'rgba(255,150,90,0.45)');
  glow.addColorStop(1, 'rgba(255,120,90,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  circle(sunX, sunY, 52, '#ffd98c');
  circle(362 - (G.skyOff % 30), 64, 25, '#f4ecd8');
  circle(352 - (G.skyOff % 30), 58, 21, '#3a2064');
  /* far hills */
  ctx.fillStyle = '#4a2a63';
  ctx.beginPath(); ctx.moveTo(0, 392);
  for (let x = 0; x <= W; x += 64) {
    const hgt = 300 + Math.sin((x + G.hillOff * 0.5) * 0.006) * 46 + Math.sin((x + G.hillOff * 0.5) * 0.017) * 18;
    ctx.lineTo(x, hgt);
  }
  ctx.lineTo(W, 392); ctx.closePath(); ctx.fill();
  /* harbor silhouette: rooftops, lighthouse, masts, water glints */
  ctx.fillStyle = '#2c1a4a';
  const base = 404;
  for (let i = 0; i < 16; i++) {
    const bx = ((i * 151 - G.hillOff * 1.4) % (W + 220) + W + 220) % (W + 220) - 110;
    const bw = 74 + (i % 4) * 22, bh = 34 + (i % 5) * 13;
    ctx.fillRect(bx, base - bh, bw, bh);
    ctx.beginPath(); ctx.moveTo(bx - 6, base - bh); ctx.lineTo(bx + bw / 2, base - bh - 22); ctx.lineTo(bx + bw + 6, base - bh); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd98c';
    for (let wn = 0; wn < 4; wn++) if ((i + wn) % 2 === 0) ctx.fillRect(bx + 10 + wn * (bw / 4.4), base - bh + 12 + (wn % 2) * 16, 7, 9);
    ctx.fillStyle = '#2c1a4a';
  }
  /* lighthouse, left */
  const lhX = 96 - (G.hillOff % 24);
  ctx.fillStyle = '#f2e7d5';
  ctx.beginPath(); ctx.moveTo(lhX - 17, base); ctx.lineTo(lhX - 11, base - 128); ctx.lineTo(lhX + 11, base - 128); ctx.lineTo(lhX + 17, base); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e14b5a';
  ctx.fillRect(lhX - 14.5, base - 96, 29, 20); ctx.fillRect(lhX - 16, base - 52, 32, 20);
  ctx.fillStyle = '#2c1a4a'; ctx.fillRect(lhX - 13, base - 146, 26, 18);
  circle(lhX, base - 137, 7, '#ffe9a8');
  const beam = ctx.createLinearGradient(lhX, base - 137, lhX + 330, base - 190);
  beam.addColorStop(0, 'rgba(255,233,168,0.5)'); beam.addColorStop(1, 'rgba(255,233,168,0)');
  ctx.fillStyle = beam;
  ctx.beginPath(); ctx.moveTo(lhX, base - 137); ctx.lineTo(lhX + 330, base - 205); ctx.lineTo(lhX + 330, base - 120); ctx.closePath(); ctx.fill();
  /* sailboats on the water band */
  for (let i = 0; i < 5; i++) {
    const bx = ((i * 331 + 120 - G.hillOff * 2.1) % (W + 260) + W + 260) % (W + 260) - 130;
    const by = 396 + (i % 3) * 7;
    ctx.fillStyle = '#241440';
    ctx.beginPath(); ctx.moveTo(bx - 34, by); ctx.lineTo(bx + 34, by); ctx.lineTo(bx + 22, by + 11); ctx.lineTo(bx - 22, by + 11); ctx.closePath(); ctx.fill();
    ctx.fillRect(bx - 1.5, by - 52, 3, 52);
    ctx.fillStyle = i % 2 ? '#f6e3c2' : '#f2b8c6';
    ctx.beginPath(); ctx.moveTo(bx + 3, by - 50); ctx.lineTo(bx + 3, by - 4); ctx.lineTo(bx + 30, by - 4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(bx - 3, by - 44); ctx.lineTo(bx - 3, by - 4); ctx.lineTo(bx - 24, by - 4); ctx.closePath(); ctx.fill();
  }
}

/* ---------------- scenery sprites ---------------- */
const SPRITE_W = { lantern: 620, stall: 2050, tree: 1700, house: 2750, crowd: 2200, sign: 1100, crates: 1150, arch: 5600 };
function drawSprite(kind, x, y, w, v, flip) {
  /* x = center, y = ground line, w = projected width */
  if (w < 4) return;
  const u = w / 100; // unit
  if (kind === 'lantern') {
    ctx.fillStyle = '#3a2456'; ctx.fillRect(x - 2.2 * u, y - 118 * u, 4.4 * u, 118 * u);
    const dir = flip ? -1 : 1;
    ctx.fillRect(dir > 0 ? x - 2.2 * u : x - 24 * u, y - 118 * u, 26 * u, 4 * u);
    const lx = x + dir * 22 * u, ly = y - 100 * u;
    const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, 34 * u);
    g.addColorStop(0, 'rgba(255,196,96,0.85)'); g.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, 34 * u, 0, 6.284); ctx.fill();
    ctx.fillStyle = v < 0.5 ? '#ff9a3c' : '#ff5d73';
    ctx.beginPath(); ctx.ellipse(lx, ly, 11 * u, 14 * u, 0, 0, 6.284); ctx.fill();
    ctx.strokeStyle = 'rgba(120,40,20,0.65)'; ctx.lineWidth = Math.max(1, 1.4 * u);
    for (const k of [-0.55, 0, 0.55]) {
      ctx.beginPath(); ctx.ellipse(lx, ly, Math.max(1, 11 * u * Math.abs(k) + 1), 14 * u, 0, 0, 6.284); ctx.stroke();
    }
    ctx.fillStyle = '#ffd93c'; ctx.fillRect(lx - 4 * u, ly + 14 * u, 8 * u, 9 * u);
  } else if (kind === 'stall') {
    ctx.fillStyle = '#6b4226'; ctx.fillRect(x - 42 * u, y - 34 * u, 84 * u, 34 * u);
    ctx.fillStyle = '#8a5a33'; ctx.fillRect(x - 46 * u, y - 42 * u, 92 * u, 10 * u);
    for (const px of [-44, 40]) { ctx.fillStyle = '#4a2c17'; ctx.fillRect(x + px * u, y - 86 * u, 5 * u, 86 * u); }
    const awn = v < 0.5 ? '#e14b5a' : '#1f9e8f';
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#fff3dd' : awn;
      ctx.beginPath();
      ctx.moveTo(x + (-52 + i * 17.4) * u, y - 82 * u); ctx.lineTo(x + (-34.6 + i * 17.4) * u, y - 82 * u);
      ctx.lineTo(x + (-38 + i * 17.4) * u, y - 60 * u); ctx.lineTo(x + (-55 + i * 17.4) * u, y - 60 * u);
      ctx.closePath(); ctx.fill();
    }
    const goods = ['#ffb02e', '#ff5d73', '#7dff8a', '#4db2ff', '#ff9ecb'];
    for (let i = 0; i < 7; i++) circle(x + (-34 + i * 11) * u, y - 47 * u, 5.4 * u, goods[(i + Math.floor(v * 9)) % 5]);
    for (let i = 0; i < 3; i++) {
      const lx = x + (-30 + i * 30) * u, ly = y - 54 * u;
      const g = ctx.createRadialGradient(lx, ly, 1, lx, ly, 15 * u);
      g.addColorStop(0, 'rgba(255,205,110,0.9)'); g.addColorStop(1, 'rgba(255,160,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, 15 * u, 0, 6.284); ctx.fill();
      circle(lx, ly, 4.6 * u, '#ffcf7d');
    }
  } else if (kind === 'tree') {
    ctx.fillStyle = '#4a2c17';
    ctx.beginPath(); ctx.moveTo(x - 5 * u, y); ctx.lineTo(x - 2 * u, y - 52 * u); ctx.lineTo(x + 3 * u, y - 52 * u); ctx.lineTo(x + 6 * u, y); ctx.closePath(); ctx.fill();
    const cols = v < 0.45 ? ['#ff9ecb', '#ff7fb0', '#ffc2da'] : ['#1f7a5c', '#27a06e', '#35c184'];
    circle(x, y - 82 * u, 34 * u, cols[0]);
    circle(x - 28 * u, y - 62 * u, 25 * u, cols[1]);
    circle(x + 28 * u, y - 64 * u, 26 * u, cols[1]);
    circle(x - 8 * u, y - 96 * u, 22 * u, cols[2]);
    circle(x + 16 * u, y - 88 * u, 18 * u, cols[2]);
    for (let i = 0; i < 5; i++) circle(x + Math.sin(v * 40 + i * 2.2) * 30 * u, y - (58 + (i * 13) % 44) * u, 3 * u, '#ffe9a8');
  } else if (kind === 'house') {
    const wall = ['#f2dfc4', '#f6cdb4', '#cfe3f2', '#e8d8f2'][Math.floor(v * 4) % 4];
    ctx.fillStyle = wall; ctx.fillRect(x - 44 * u, y - 62 * u, 88 * u, 62 * u);
    ctx.fillStyle = '#8a3b4d';
    ctx.beginPath(); ctx.moveTo(x - 52 * u, y - 60 * u); ctx.lineTo(x, y - 96 * u); ctx.lineTo(x + 52 * u, y - 60 * u); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd98c';
    ctx.fillRect(x - 32 * u, y - 48 * u, 16 * u, 18 * u); ctx.fillRect(x + 16 * u, y - 48 * u, 16 * u, 18 * u);
    ctx.fillStyle = '#5a3a22'; ctx.fillRect(x - 9 * u, y - 38 * u, 18 * u, 38 * u);
    ctx.strokeStyle = 'rgba(90,58,34,0.8)'; ctx.lineWidth = Math.max(1, 1.8 * u);
    for (const wx of [-32, 16]) {
      ctx.strokeRect(x + wx * u, y - 48 * u, 16 * u, 18 * u);
      ctx.beginPath();
      ctx.moveTo(x + (wx + 8) * u, y - 48 * u); ctx.lineTo(x + (wx + 8) * u, y - 30 * u);
      ctx.moveTo(x + wx * u, y - 39 * u); ctx.lineTo(x + (wx + 16) * u, y - 39 * u);
      ctx.stroke();
    }
    ctx.fillStyle = '#1f9e8f';
    ctx.beginPath();
    ctx.moveTo(x - 16 * u, y - 40 * u); ctx.lineTo(x + 16 * u, y - 40 * u);
    ctx.lineTo(x + 12 * u, y - 31 * u); ctx.lineTo(x - 12 * u, y - 31 * u);
    ctx.closePath(); ctx.fill();
    const hg2 = ctx.createRadialGradient(x + 34 * u, y - 66 * u, 1, x + 34 * u, y - 66 * u, 16 * u);
    hg2.addColorStop(0, 'rgba(255,205,110,0.9)'); hg2.addColorStop(1, 'rgba(255,160,60,0)');
    ctx.fillStyle = hg2; ctx.beginPath(); ctx.arc(x + 34 * u, y - 66 * u, 16 * u, 0, 6.284); ctx.fill();
    ctx.fillStyle = '#ff5d73';
    ctx.beginPath(); ctx.ellipse(x + 34 * u, y - 66 * u, 6 * u, 8 * u, 0, 0, 6.284); ctx.fill();
  } else if (kind === 'crowd') {
    ctx.fillStyle = '#54406e'; ctx.fillRect(x - 50 * u, y - 16 * u, 100 * u, 16 * u);
    ctx.fillStyle = '#6a5288'; ctx.fillRect(x - 50 * u, y - 34 * u, 100 * u, 18 * u);
    const cols = ['#ff5d73', '#ffd93c', '#4db2ff', '#7dff8a', '#ff9ecb', '#ffb02e', '#b678ff'];
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 8; i++) {
        const cx = x + (-42 + i * 12 + row * 5) * u, cy = y - (24 + row * 17) * u;
        const bob = Math.sin(G.time * 6 + i * 1.7 + v * 20) * 2.2 * u;
        ctx.fillStyle = cols[(i + row * 3 + Math.floor(v * 7)) % 7];
        rr(cx - 5 * u, cy - 4 * u + bob, 10 * u, 13 * u, 4 * u); ctx.fill();
        circle(cx, cy - 9 * u + bob, 4.6 * u, '#f2c49b');
      }
    }
    ctx.fillStyle = '#fff3dd'; ctx.fillRect(x - 34 * u, y - 66 * u, 68 * u, 13 * u);
    if (w > 90) text('GO! GO!', x, y - 59 * u, Math.max(9, 10 * u), '#c22e47');
  } else if (kind === 'sign') {
    ctx.fillStyle = '#3a2456'; ctx.fillRect(x - 2.4 * u, y - 62 * u, 4.8 * u, 62 * u);
    ctx.fillStyle = '#1f9e8f';
    rr(x - 30 * u, y - 92 * u, 60 * u, 34 * u, 6 * u); ctx.fill();
    ctx.strokeStyle = '#fff3dd'; ctx.lineWidth = Math.max(1, 2.4 * u); rr(x - 30 * u, y - 92 * u, 60 * u, 34 * u, 6 * u); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    const dir = v < 0.5 ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(x - 16 * dir * u, y - 82 * u); ctx.lineTo(x + 6 * dir * u, y - 82 * u);
    ctx.lineTo(x + 6 * dir * u, y - 88 * u); ctx.lineTo(x + 20 * dir * u, y - 75 * u);
    ctx.lineTo(x + 6 * dir * u, y - 62 * u); ctx.lineTo(x + 6 * dir * u, y - 68 * u);
    ctx.lineTo(x - 16 * dir * u, y - 68 * u); ctx.closePath(); ctx.fill();
  } else if (kind === 'crates') {
    const cols = ['#8a5a33', '#a06a3a', '#6b4226'];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = cols[i];
      const cx = x + (-30 + i * 28) * u, cy = y - (i === 1 ? 52 : 26) * u;
      ctx.fillRect(cx, cy, 26 * u, 26 * u);
      ctx.strokeStyle = 'rgba(40,20,8,0.7)'; ctx.lineWidth = Math.max(1, 2 * u);
      ctx.strokeRect(cx, cy, 26 * u, 26 * u);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 26 * u, cy + 26 * u);
      ctx.moveTo(cx + 26 * u, cy); ctx.lineTo(cx, cy + 26 * u); ctx.stroke();
    }
    ctx.fillStyle = '#7a4a8c';
    ctx.beginPath(); ctx.ellipse(x + 38 * u, y - 17 * u, 12 * u, 17 * u, 0, 0, 6.284); ctx.fill();
    ctx.fillStyle = '#ffd93c'; ctx.fillRect(x + 26 * u, y - 26 * u, 24 * u, 5 * u);
  }
}
function drawArch(x, y, w, label) {
  /* banner arch spanning the road: x=center of road, y=ground, w=road half width px */
  const postH = w * 0.52;
  ctx.fillStyle = '#3a2456';
  ctx.fillRect(x - w - w * 0.045, y - postH, w * 0.09, postH);
  ctx.fillRect(x + w - w * 0.045, y - postH, w * 0.09, postH);
  const bannerH = w * 0.19;
  const grad = ctx.createLinearGradient(x - w, 0, x + w, 0);
  grad.addColorStop(0, '#e14b5a'); grad.addColorStop(0.5, '#ff8a5c'); grad.addColorStop(1, '#e14b5a');
  ctx.fillStyle = grad;
  rr(x - w - w * 0.06, y - postH - bannerH * 0.4, (w + w * 0.06) * 2, bannerH, bannerH * 0.22); ctx.fill();
  ctx.strokeStyle = '#fff3dd'; ctx.lineWidth = Math.max(1.5, w * 0.012);
  rr(x - w - w * 0.06, y - postH - bannerH * 0.4, (w + w * 0.06) * 2, bannerH, bannerH * 0.22); ctx.stroke();
  if (w > 60) outlinedText(label, x, y - postH + bannerH * 0.12, Math.min(46, w * 0.185), '#fff7e0');
  /* hanging lanterns under the banner */
  const n = 7;
  for (let i = 0; i < n; i++) {
    const lx = x - w * 0.85 + (i / (n - 1)) * w * 1.7;
    const ly = y - postH + bannerH * 0.75;
    const r = Math.max(2, w * 0.045);
    const g = ctx.createRadialGradient(lx, ly, 1, lx, ly, r * 3);
    g.addColorStop(0, 'rgba(255,200,100,0.9)'); g.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, r * 3, 0, 6.284); ctx.fill();
    ctx.fillStyle = i % 2 ? '#ff5d73' : '#ffb02e';
    ctx.beginPath(); ctx.ellipse(lx, ly, r * 0.8, r, 0, 0, 6.284); ctx.fill();
  }
}

/* ---------------- kart drawing (rear view) ---------------- */
function drawKart(x, y, w, color, dark, opts) {
  opts = opts || {};
  const u = w / 100;
  const lean = (opts.lean || 0) * 0.10;
  const spin = opts.spin || 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(lean + spin);
  /* shadow */
  ctx.fillStyle = 'rgba(10,6,26,0.35)';
  ctx.beginPath(); ctx.ellipse(0, -2 * u, 52 * u, 9 * u, 0, 0, 6.284); ctx.fill();
  /* boost flames */
  if (opts.boost) {
    for (const fx of [-17, 17]) {
      const fl = (26 + Math.sin(G.time * 42 + fx) * 9) * u;
      const g = ctx.createLinearGradient(0, -14 * u, 0, -14 * u + fl + 22 * u);
      g.addColorStop(0, '#bfe9ff'); g.addColorStop(0.4, '#4db2ff'); g.addColorStop(1, 'rgba(255,122,60,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo((fx - 8) * u, -14 * u); ctx.lineTo((fx + 8) * u, -14 * u);
      ctx.lineTo(fx * u, -14 * u + fl + 24 * u); ctx.closePath(); ctx.fill();
    }
  }
  /* rear wheels */
  for (const wx of [-40, 40]) {
    ctx.fillStyle = '#1b1626';
    rr((wx - 11) * u, -34 * u, 22 * u, 34 * u, 7 * u); ctx.fill();
    ctx.fillStyle = '#3d3550'; rr((wx - 11) * u, -34 * u, 22 * u, 9 * u, 5 * u); ctx.fill();
    circle(wx * u, -15 * u, 6.5 * u, '#cfd6e4');
    circle(wx * u, -15 * u, 3 * u, dark);
  }
  /* front wheels peeking out */
  for (const wx of [-34, 34]) {
    ctx.fillStyle = '#241c33';
    rr((wx - 7) * u, -46 * u, 14 * u, 22 * u, 5 * u); ctx.fill();
  }
  /* body */
  const bodyGrad = ctx.createLinearGradient(0, -58 * u, 0, -8 * u);
  bodyGrad.addColorStop(0, color); bodyGrad.addColorStop(1, dark);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-42 * u, -10 * u);
  ctx.quadraticCurveTo(-46 * u, -40 * u, -30 * u, -48 * u);
  ctx.lineTo(-16 * u, -54 * u); ctx.lineTo(16 * u, -54 * u); ctx.lineTo(30 * u, -48 * u);
  ctx.quadraticCurveTo(46 * u, -40 * u, 42 * u, -10 * u);
  ctx.quadraticCurveTo(0, -2 * u, -42 * u, -10 * u);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(20,10,40,0.45)'; ctx.lineWidth = Math.max(1, 1.6 * u); ctx.stroke();
  /* nose stripe + number roundel */
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.moveTo(-7 * u, -54 * u); ctx.lineTo(7 * u, -54 * u); ctx.lineTo(10 * u, -12 * u); ctx.lineTo(-10 * u, -12 * u);
  ctx.closePath(); ctx.fill();
  circle(0, -30 * u, 11.5 * u, '#ffffff');
  ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1, 2 * u);
  ctx.beginPath(); ctx.arc(0, -30 * u, 11.5 * u, 0, 6.284); ctx.stroke();
  if (w > 55) text(String(opts.num || 7), 0, -29 * u, 15 * u, '#241440');
  /* exhausts */
  for (const ex of [-17, 17]) {
    ctx.fillStyle = '#8f9bb3'; rr((ex - 6) * u, -20 * u, 12 * u, 11 * u, 3 * u); ctx.fill();
    circle(ex * u, -14.5 * u, 3.6 * u, '#241c33');
  }
  /* seat + driver */
  ctx.fillStyle = '#2c2145';
  rr(-19 * u, -72 * u, 38 * u, 30 * u, 9 * u); ctx.fill();
  ctx.fillStyle = dark;
  rr(-15 * u, -78 * u, 30 * u, 26 * u, 10 * u); ctx.fill();       // jacket
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(-15 * u, -66 * u, 30 * u, 5 * u);                  // jacket stripe
  /* arms to the wheel */
  ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1.5, 8 * u); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-13 * u, -70 * u); ctx.lineTo(-24 * u, -52 * u); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(13 * u, -70 * u); ctx.lineTo(24 * u, -52 * u); ctx.stroke();
  circle(-24 * u, -52 * u, 5 * u, '#f2c49b');
  circle(24 * u, -52 * u, 5 * u, '#f2c49b');
  /* helmet */
  const hg = ctx.createRadialGradient(-6 * u, -96 * u, 4 * u, 0, -88 * u, 24 * u);
  hg.addColorStop(0, '#fff6e0'); hg.addColorStop(0.22, color); hg.addColorStop(1, dark);
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.arc(0, -88 * u, 19 * u, 0, 6.284); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath(); ctx.ellipse(0, -103 * u, 5 * u, 6 * u, 0, 0, 6.284); ctx.fill();  // helmet stripe
  ctx.fillStyle = 'rgba(36,20,64,0.85)';
  rr(-15 * u, -86 * u, 30 * u, 6 * u, 3 * u); ctx.fill();          // visor shadow band (rear)
  circle(-19 * u, -88 * u, 4.5 * u, dark);
  circle(19 * u, -88 * u, 4.5 * u, dark);
  /* spoiler */
  ctx.fillStyle = dark;
  ctx.fillRect(-30 * u, -66 * u, 5 * u, 18 * u);
  ctx.fillRect(25 * u, -66 * u, 5 * u, 18 * u);
  const spGrad = ctx.createLinearGradient(0, -76 * u, 0, -62 * u);
  spGrad.addColorStop(0, color); spGrad.addColorStop(1, dark);
  ctx.fillStyle = spGrad;
  rr(-46 * u, -76 * u, 92 * u, 13 * u, 6 * u); ctx.fill();
  ctx.strokeStyle = 'rgba(20,10,40,0.4)'; ctx.lineWidth = Math.max(1, 1.4 * u);
  rr(-46 * u, -76 * u, 92 * u, 13 * u, 6 * u); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 5; i++) ctx.fillRect((-36 + i * 16) * u, -72.5 * u, 9 * u, 6 * u);
  /* shield bubble */
  if (opts.shield) {
    const g = ctx.createRadialGradient(-18 * u, -96 * u, 6 * u, 0, -56 * u, 78 * u);
    g.addColorStop(0, 'rgba(190,235,255,0.10)');
    g.addColorStop(0.8, 'rgba(110,200,255,0.16)');
    g.addColorStop(1, 'rgba(110,200,255,0.5)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, -54 * u, 58 * u, 64 * u, 0, 0, 6.284); ctx.fill();
    ctx.strokeStyle = 'rgba(170,225,255,0.85)'; ctx.lineWidth = Math.max(1.5, 2.6 * u);
    ctx.beginPath(); ctx.ellipse(0, -54 * u, 58 * u, 64 * u, 0, 0, 6.284); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.ellipse(-26 * u, -98 * u, 16 * u, 9 * u, -0.6, 0, 6.284); ctx.stroke();
    /* little wind bells on the bubble */
    for (const bx of [-52, 52]) {
      circle(bx * u, -84 * u, 6 * u, '#ffd93c');
      ctx.fillStyle = '#c22e47'; ctx.fillRect((bx - 1) * u, -78 * u, 2 * u, 9 * u);
    }
  }
  ctx.restore();
  /* name tag */
  if (opts.name && w > 62) {
    const label = opts.name;
    ctx.font = '800 ' + Math.max(13, w * 0.115) + 'px "Trebuchet MS", Verdana, sans-serif';
    const tw = ctx.measureText(label).width + 18;
    ctx.fillStyle = 'rgba(24,14,48,0.72)';
    rr(x - tw / 2, y - w * 1.32 - 16, tw, Math.max(22, w * 0.17), 9); ctx.fill();
    ctx.fillStyle = color; circle(x - tw / 2 + 13, y - w * 1.32 - 16 + Math.max(22, w * 0.17) / 2, 5.5, color);
    text(label, x + 7, y - w * 1.32 - 16 + Math.max(22, w * 0.17) / 2 + 1, Math.max(13, w * 0.115), '#ffffff');
  }
}

/* item icons, drawn the same in the HUD slot and on the track */
function drawItemIcon(id, x, y, s) {
  const u = s / 100;
  ctx.save(); ctx.translate(x, y);
  if (id === 'boost') {
    const g = ctx.createRadialGradient(0, 0, 4 * u, 0, 0, 52 * u);
    g.addColorStop(0, 'rgba(255,205,110,0.95)'); g.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 52 * u, 0, 6.284); ctx.fill();
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath(); ctx.ellipse(0, 2 * u, 27 * u, 34 * u, 0, 0, 6.284); ctx.fill();
    ctx.strokeStyle = 'rgba(140,50,10,0.7)'; ctx.lineWidth = 3 * u;
    for (const k of [-0.6, -0.3, 0, 0.3, 0.6]) {
      ctx.beginPath(); ctx.ellipse(0, 2 * u, Math.max(2 * u, 27 * u * Math.abs(k)), 34 * u, 0, 0, 6.284); ctx.stroke();
    }
    ctx.fillStyle = '#8a4a12'; ctx.fillRect(-11 * u, -40 * u, 22 * u, 8 * u);
    ctx.fillStyle = '#ffd93c'; ctx.fillRect(-8 * u, 36 * u, 16 * u, 15 * u);
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath(); ctx.ellipse(-8 * u, -8 * u, 8 * u, 16 * u, 0.2, 0, 6.284); ctx.fill();
  } else if (id === 'shield') {
    const g = ctx.createRadialGradient(-14 * u, -18 * u, 6 * u, 0, 0, 50 * u);
    g.addColorStop(0, 'rgba(220,245,255,0.95)'); g.addColorStop(0.7, 'rgba(110,200,255,0.55)');
    g.addColorStop(1, 'rgba(70,150,255,0.85)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 42 * u, 0, 6.284); ctx.fill();
    ctx.strokeStyle = '#dff4ff'; ctx.lineWidth = 4 * u;
    ctx.beginPath(); ctx.arc(0, 0, 42 * u, 0, 6.284); ctx.stroke();
    /* wind bell in the middle */
    ctx.fillStyle = '#ffd93c';
    ctx.beginPath(); ctx.arc(0, -8 * u, 17 * u, Math.PI, 0); ctx.fill();
    ctx.fillRect(-19 * u, -10 * u, 38 * u, 7 * u);
    ctx.fillStyle = '#c98a0d'; ctx.fillRect(-19 * u, -4 * u, 38 * u, 4 * u);
    ctx.strokeStyle = '#c22e47'; ctx.lineWidth = 4 * u;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 20 * u); ctx.stroke();
    ctx.fillStyle = '#ff5d73'; rr(-8 * u, 18 * u, 16 * u, 20 * u, 3 * u); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 5 * u; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 31 * u, Math.PI * 1.08, Math.PI * 1.42); ctx.stroke();
  } else if (id === 'bubble') {
    const g = ctx.createRadialGradient(-15 * u, -18 * u, 5 * u, 0, 0, 48 * u);
    g.addColorStop(0, 'rgba(255,255,255,0.25)'); g.addColorStop(0.75, 'rgba(155,231,255,0.28)');
    g.addColorStop(1, 'rgba(155,231,255,0.75)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 40 * u, 0, 6.284); ctx.fill();
    ctx.strokeStyle = 'rgba(220,250,255,0.95)'; ctx.lineWidth = 3.5 * u;
    ctx.beginPath(); ctx.arc(0, 0, 40 * u, 0, 6.284); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,158,203,0.8)';
    ctx.beginPath(); ctx.arc(0, 0, 33 * u, Math.PI * 0.15, Math.PI * 0.55); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 6 * u; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 28 * u, Math.PI * 1.05, Math.PI * 1.38); ctx.stroke();
    circle(18 * u, 20 * u, 5 * u, 'rgba(255,255,255,0.75)');
  } else if (id === 'cracker') {
    ctx.rotate(0.5);
    ctx.fillStyle = '#e14b5a'; rr(-17 * u, -38 * u, 34 * u, 76 * u, 8 * u); ctx.fill();
    ctx.fillStyle = '#ffd93c'; ctx.fillRect(-17 * u, -38 * u, 34 * u, 11 * u);
    ctx.fillRect(-17 * u, 27 * u, 34 * u, 11 * u);
    ctx.fillStyle = '#fff3dd'; circle(0, 0, 14 * u, '#fff3dd');
    text('!', 0, 1 * u, 26 * u, '#c22e47');
    ctx.strokeStyle = '#8a5a33'; ctx.lineWidth = 4 * u;
    ctx.beginPath(); ctx.moveTo(0, -38 * u); ctx.quadraticCurveTo(12 * u, -52 * u, 24 * u, -50 * u); ctx.stroke();
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * 6.28;
      circle(24 * u + Math.cos(a) * 11 * u, -50 * u + Math.sin(a) * 11 * u, 3.4 * u, i % 2 ? '#ffd93c' : '#ff9a3c');
    }
  }
  ctx.restore();
}
function drawItemBox(x, y, w) {
  const bob = Math.sin(G.time * 3.2 + x * 0.01) * w * 0.06;
  const s = w;
  const g = ctx.createRadialGradient(x, y + bob, 2, x, y + bob, s * 0.95);
  g.addColorStop(0, 'rgba(255,220,130,0.75)'); g.addColorStop(1, 'rgba(255,170,60,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y + bob, s * 0.95, 0, 6.284); ctx.fill();
  ctx.save(); ctx.translate(x, y + bob); ctx.rotate(Math.sin(G.time * 2.4 + x * 0.02) * 0.16);
  const grad = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
  grad.addColorStop(0, '#ffe9a8'); grad.addColorStop(0.5, '#ffb02e'); grad.addColorStop(1, '#ff7a3c');
  ctx.fillStyle = grad; rr(-s / 2, -s / 2, s, s, s * 0.2); ctx.fill();
  ctx.strokeStyle = '#fff7e0'; ctx.lineWidth = Math.max(1.5, s * 0.05);
  rr(-s / 2, -s / 2, s, s, s * 0.2); ctx.stroke();
  ctx.strokeStyle = 'rgba(160,70,10,0.55)'; ctx.lineWidth = Math.max(1, s * 0.035);
  ctx.beginPath();
  ctx.moveTo(-s / 2, 0); ctx.lineTo(s / 2, 0); ctx.moveTo(0, -s / 2); ctx.lineTo(0, s / 2);
  ctx.stroke();
  /* star in the middle */
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? s * 0.13 : s * 0.30;
    const px = Math.cos(a) * r, py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

/* ---------------- road rendering ---------------- */
function project(p, camX, camY, camZ) {
  p.camera.x = (p.world.x || 0) - camX;
  p.camera.y = p.world.y - camY;
  p.camera.z = p.world.z - camZ;
  p.screen.scale = CAM_DEPTH / p.camera.z;
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
const COL = {
  grassA: '#14524e', grassB: '#175c54',
  rumbleA: '#e14b5a', rumbleB: '#fff3dd',
  roadA: '#4a4460', roadB: '#514a68',
  lane: '#ffe9a8', edge: '#f6e3c2'
};
function renderSegment(seg) {
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  const alt = Math.floor(seg.index / RUMBLE) % 2 === 0;
  ctx.fillStyle = alt ? COL.grassA : COL.grassB;
  ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  const r1 = p1.w / 7, r2 = p2.w / 7;
  poly(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, alt ? COL.rumbleA : COL.rumbleB);
  poly(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, alt ? COL.rumbleA : COL.rumbleB);
  poly(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, alt ? COL.roadA : COL.roadB);
  /* glowing edge lines */
  const e1 = Math.max(1, p1.w / 90), e2 = Math.max(1, p2.w / 90);
  poly(p1.x - p1.w, p1.y, p1.x - p1.w + e1 * 2, p1.y, p2.x - p2.w + e2 * 2, p2.y, p2.x - p2.w, p2.y, COL.edge);
  poly(p1.x + p1.w - e1 * 2, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w - e2 * 2, p2.y, COL.edge);
  /* lane dashes */
  if (alt) {
    for (const laneX of [-1 / 3, 1 / 3]) {
      const lx1 = p1.x + laneX * p1.w * 2 * 0.5, lx2 = p2.x + laneX * p2.w;
      const lw1 = Math.max(1, p1.w / 70), lw2 = Math.max(1, p2.w / 70);
      poly(lx1 - lw1, p1.y, lx1 + lw1, p1.y, lx2 + lw2, p2.y, lx2 - lw2, p2.y, COL.lane);
    }
  }
  /* start / finish checkerboard on segments 0 and 1 */
  if (seg.index < 2) {
    const cols = 10;
    for (let i = 0; i < cols; i++) {
      const t0 = i / cols, t1 = (i + 1) / cols;
      const ax1 = lerp(p1.x - p1.w, p1.x + p1.w, t0), ax2 = lerp(p1.x - p1.w, p1.x + p1.w, t1);
      const bx1 = lerp(p2.x - p2.w, p2.x + p2.w, t0), bx2 = lerp(p2.x - p2.w, p2.x + p2.w, t1);
      poly(ax1, p1.y, ax2, p1.y, bx2, p2.y, bx1, p2.y, (i + seg.index) % 2 ? '#241c33' : '#ffffff');
    }
  }
  /* fog wash on far segments */
  if (seg.fog > 0.02) {
    ctx.fillStyle = 'rgba(88,48,96,' + (seg.fog * 0.82).toFixed(3) + ')';
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  }
}
function renderScene() {
  drawBackground();
  const baseSeg = findSegment(G.position);
  const basePct = (G.position % SEG_LEN) / SEG_LEN;
  const playerSeg = findSegment(G.playerDist);
  const playerPct = ((G.playerDist % SEG_LEN) + SEG_LEN) % SEG_LEN / SEG_LEN;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  let maxy = H;
  let x = 0, dx = -(baseSeg.curve * basePct);
  const shakeX = G.shake ? (Math.random() - 0.5) * G.shake : 0;
  const shakeY = G.shake ? (Math.random() - 0.5) * G.shake * 0.7 : 0;
  ctx.save();
  ctx.translate(shakeX, shakeY);

  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2.4);
    seg.clip = maxy;
    const camZ = G.position - (seg.looped ? trackLength : 0);
    project(seg.p1, G.playerX * ROAD_W - x, CAM_H + playerY, camZ);
    project(seg.p2, G.playerX * ROAD_W - x - dx, CAM_H + playerY, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxy) continue;
    renderSegment(seg);
    maxy = seg.p1.screen.y;
  }

  /* paint far-to-near: scenery, boxes, dropped items, rivals, arches */
  for (let n = DRAW_DIST - 1; n >= 0; n--) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    const scale = seg.p1.screen.scale;
    if (!scale || seg.p1.camera.z <= CAM_DEPTH) continue;
    const destX = seg.p1.screen.x, destY = seg.p1.screen.y;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, seg.clip); ctx.clip();
    for (const spr of seg.sprites) {
      if (spr.kind === 'arch') { drawArch(destX, destY, seg.p1.screen.w, 'LANTERN AVENUE'); continue; }
      const sw = scale * SPRITE_W[spr.kind] * W / 2;
      const sx = destX + scale * spr.offset * ROAD_W * W / 2;
      if (sw < 640 && sx > -sw && sx < W + sw) drawSprite(spr.kind, sx, destY, sw, spr.v, spr.offset > 0);
    }
    /* start gantry just past the line */
    if (seg.index === 3) drawArch(destX, destY, seg.p1.screen.w * 1.04, 'LANTERN DRIFT GP');
    /* item boxes hovering over the road */
    for (const b of seg.boxes) {
      if (b.taken > 0) continue;
      const bw = scale * 470 * W / 2;
      if (bw < 5 || bw > 170) continue;
      const bx = destX + scale * b.offset * ROAD_W * W / 2;
      drawItemBox(bx, destY - bw * 0.85, bw);
    }
    /* soap bubbles dropped on the road */
    for (const b of G.bubbles) {
      if (findSegment(b.dist).index !== seg.index) continue;
      const bw = scale * 620 * W / 2;
      const bx = destX + scale * b.offset * ROAD_W * W / 2;
      drawItemIcon('bubble', bx, destY - bw * 0.42, bw);
    }
    /* firecrackers in flight */
    for (const c of G.crackers) {
      if (findSegment(c.dist).index !== seg.index) continue;
      const cw = scale * 520 * W / 2;
      const cx = destX + scale * c.offset * ROAD_W * W / 2;
      drawItemIcon('cracker', cx, destY - cw * 0.9, cw);
      for (let i = 0; i < 5; i++)
        circle(cx - i * cw * 0.16, destY - cw * 0.9 + Math.sin(G.time * 30 + i) * cw * 0.08, Math.max(1.5, cw * 0.05), '#ffd93c');
    }
    /* rival karts standing on this segment */
    for (const r of G.rivals) {
      const rSeg = findSegment(r.dist);
      if (rSeg.index !== seg.index) continue;
      const pct = ((r.dist % SEG_LEN) + SEG_LEN) % SEG_LEN / SEG_LEN;
      const rScale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct);
      const rX = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + rScale * r.offset * ROAD_W * W / 2;
      const rY = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      const rW = rScale * 400 * W / 2;
      if (rW < 6) continue;
      drawKart(rX, rY, rW, r.color, r.dark, {
        name: r.name, num: G.rivals.indexOf(r) + 1,
        boost: r.boostT > 0, spin: r.spinT > 0 ? Math.sin(G.time * 14) * 0.55 : 0,
        lean: clamp(seg.curve * 0.14, -0.7, 0.7)
      });
    }
    ctx.restore();
  }
  ctx.restore();

  /* the player's own kart, big in the foreground */
  const bounce = G.speed > 300 ? Math.sin(G.time * 26) * Math.min(3, Math.abs(G.speed) / MAX_SPEED * 3.2) : 0;
  const kartW = 282;
  const kartX = W / 2 - G.steerVis * 26;
  const kartY = H - 26 + bounce;
  if (G.state !== 'title' && G.state !== 'podium') drawKart(kartX, kartY, kartW, PLAYER.color, PLAYER.dark, {
    num: 8, lean: -G.steerVis * 0.85,
    boost: G.boostT > 0, shield: G.shield,
    spin: G.spinT > 0 ? Math.sin(G.time * 15) * 0.6 : 0
  });
  /* speed lines while boosting */
  if (G.boostT > 0 && G.state === 'race') {
    ctx.strokeStyle = 'rgba(255,255,255,0.20)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 6.283 + Math.sin(G.time * 3 + i) * 0.1;
      const r0 = 400 + (i % 3) * 55, r1 = r0 + 64;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0 * 0.62);
      ctx.lineTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1 * 0.62);
      ctx.stroke();
    }
  }
  /* particles (sparks / confetti) */
  for (const p of G.particles) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1);
    ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

/* ---------------- HUD ---------------- */
function panel(x, y, w, h, alpha) {
  ctx.fillStyle = 'rgba(22,13,44,' + (alpha || 0.72) + ')';
  rr(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(255,233,168,0.55)'; ctx.lineWidth = 2;
  rr(x, y, w, h, 16); ctx.stroke();
}
function drawMinimap(x, y) {
  panel(x, y, 204, 158, 0.66);
  text('HARBOR CIRCUIT', x + 102, y + 20, 15, '#ffe9a8');
  const ox = x + 18, oy = y + 32;
  const trace = () => {
    ctx.beginPath();
    mapLoop.forEach((pt, i) => { if (i === 0) ctx.moveTo(ox + pt.x, oy + pt.y); else ctx.lineTo(ox + pt.x, oy + pt.y); });
    ctx.closePath();
  };
  ctx.strokeStyle = 'rgba(255,243,221,0.95)'; ctx.lineWidth = 6; ctx.lineJoin = 'round'; trace(); ctx.stroke();
  ctx.strokeStyle = 'rgba(90,70,140,0.95)'; ctx.lineWidth = 2.4; trace(); ctx.stroke();
  const s0 = mapLoop[0];
  ctx.fillStyle = '#ffffff'; ctx.fillRect(ox + s0.x - 6, oy + s0.y - 2.5, 12, 5);
  const dot = (dist, color, r, ring) => {
    const pt = mapPoint(dist);
    if (ring) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.arc(ox + pt.x, oy + pt.y, r + 2.6, 0, 6.284); ctx.stroke(); }
    circle(ox + pt.x, oy + pt.y, r, color);
  };
  for (const r of G.rivals) dot(r.dist, r.color, 4.6, false);
  dot(G.playerDist, '#ffd93c', 6.4, true);
}

function drawMirror() {
  const mx = W / 2 - 164, my = 14, mw = 328, mh = 98;
  ctx.save();
  rr(mx, my, mw, mh, 18); ctx.clip();
  const sky = ctx.createLinearGradient(0, my, 0, my + mh);
  sky.addColorStop(0, '#5b2a72'); sky.addColorStop(0.55, '#c94f6d'); sky.addColorStop(0.56, '#175c54'); sky.addColorStop(1, '#14524e');
  ctx.fillStyle = sky; ctx.fillRect(mx, my, mw, mh);
  poly(mx + mw * 0.34, my + mh * 0.56, mx + mw * 0.66, my + mh * 0.56,
       mx + mw * 0.98, my + mh, mx + mw * 0.02, my + mh, '#4a4460');
  ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 2; ctx.setLineDash([7, 7]);
  ctx.beginPath(); ctx.moveTo(mx + mw / 2, my + mh * 0.58); ctx.lineTo(mx + mw / 2, my + mh); ctx.stroke();
  ctx.setLineDash([]);
  /* rivals behind you, nearer = bigger and lower */
  const behind = G.rivals
    .map(r => ({ r, gap: G.playerDist - r.dist }))
    .filter(o => o.gap > 250 && o.gap < 9500)
    .sort((a, b) => b.gap - a.gap);
  for (const o of behind) {
    const t = o.gap / 9500;
    const kw = lerp(86, 20, t);
    const kx = mx + mw / 2 + o.r.offset * lerp(96, 34, t);
    const ky = my + mh - 4 - t * 40;
    drawKart(kx, ky, kw, o.r.color, o.r.dark, { num: G.rivals.indexOf(o.r) + 1 });
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,233,168,0.75)'; ctx.lineWidth = 3;
  rr(mx, my, mw, mh, 18); ctx.stroke();
  text('REAR VIEW', W / 2, my + mh + 13, 14, 'rgba(255,233,168,0.9)');
}

function drawHUD() {
  drawMirror();
  /* lap + times, top left */
  panel(18, 16, 308, 104);
  outlinedText('LAP ' + G.lap + '/' + TOTAL_LAPS, 42, 52, 46, '#ffffff', 'left');
  text('TIME ' + fmtTime(G.raceTime), 42, 92, 21, '#ffe9a8', 'left');
  text('BEST ' + fmtTime(G.bestLap), 196, 92, 21, '#9be7ff', 'left');
  /* position, top right */
  panel(W - 270, 16, 252, 104);
  const pos = racePosition();
  outlinedText(ORD[pos - 1] + ' / 8', W - 246, 54, 50, pos === 1 ? '#ffd93c' : '#ffffff', 'left');
  text(pos === 1 ? 'IN THE LEAD!' : 'POSITION', W - 246, 94, 19, '#ffe9a8', 'left');
  /* minimap bottom left */
  drawMinimap(18, H - 178);
  /* item slot + speed, bottom right */
  panel(W - 238, H - 178, 220, 158);
  text('ITEM', W - 128, H - 152, 17, '#ffe9a8');
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  rr(W - 182, H - 140, 108, 88, 14); ctx.fill();
  ctx.strokeStyle = G.item ? G.item.color : 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3; rr(W - 182, H - 140, 108, 88, 14); ctx.stroke();
  if (G.item) {
    drawItemIcon(G.item.id, W - 128, H - 96, 78);
    text(G.item.short.toUpperCase() + '  [SPACE]', W - 128, H - 38, 17, G.item.color);
  } else {
    text('?', W - 128, H - 96, 52, 'rgba(255,255,255,0.4)');
    text('grab a glowing box', W - 128, H - 38, 16, '#cfc4ee');
  }
  const kmh = Math.round(Math.abs(G.speed) / MAX_SPEED * 148);
  outlinedText(String(kmh), W - 258, H - 74, 58, '#ffffff', 'right');
  text('km/h', W - 258, H - 36, 19, '#ffe9a8', 'right');
  if (G.shield) text('SHIELD ON', W - 258, H - 120, 19, '#4db2ff', 'right');
  /* banner */
  if (G.bannerT > 0 && G.banner) {
    const scaleIn = clamp((2.2 - G.bannerT) * 5, 0, 1);
    const size = 58 * (0.7 + 0.3 * scaleIn);
    ctx.globalAlpha = clamp(G.bannerT * 1.6, 0, 1);
    outlinedText(G.banner, W / 2, 154, size, G.bannerColor);
    ctx.globalAlpha = 1;
  }
  /* controls hint early in the race */
  if (G.state === 'race' && G.hintT > 0) {
    ctx.globalAlpha = clamp(G.hintT, 0, 1) * 0.95;
    panel(W / 2 - 312, H - 56, 624, 40, 0.6);
    text('W/↑ drive · A D steer · SHIFT drift · SPACE item · P pause · M mute',
      W / 2, H - 36, 18, '#fff3dd');
    ctx.globalAlpha = 1;
  }
  if (G.muted) text('MUTED (M)', W / 2, 34, 17, '#ff9ecb');
}
function drawCountdown() {
  const c = 3 - Math.floor(G.countT);
  /* gantry lights */
  panel(W / 2 - 150, 132, 300, 82, 0.8);
  for (let i = 0; i < 3; i++) {
    const lit = G.countT >= i + 0.15 && G.state === 'countdown';
    circle(W / 2 - 84 + i * 84, 173, 29, lit ? '#ff4040' : '#4a3550');
    if (lit) {
      const g = ctx.createRadialGradient(W / 2 - 84 + i * 84, 173, 4, W / 2 - 84 + i * 84, 173, 52);
      g.addColorStop(0, 'rgba(255,80,80,0.65)'); g.addColorStop(1, 'rgba(255,80,80,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(W / 2 - 84 + i * 84, 173, 52, 0, 6.284); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(W / 2 - 84 + i * 84, 173, 29, 0, 6.284); ctx.stroke();
  }
  if (c >= 1) outlinedText(String(c), W / 2, 292, 104, '#ffffff');
}

/* ---------------- title & podium screens ---------------- */
function drawTitle() {
  ctx.fillStyle = 'rgba(18,10,40,0.42)'; ctx.fillRect(0, 0, W, H);
  /* title lanterns */
  for (let i = 0; i < 9; i++) {
    const lx = 90 + i * 137, ly = 54 + Math.sin(i * 1.4) * 12;
    ctx.strokeStyle = 'rgba(255,233,168,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(lx - 68, ly - 34); ctx.quadraticCurveTo(lx, ly - 12, lx + 68, ly - 34); ctx.stroke();
    const g = ctx.createRadialGradient(lx, ly + 16, 3, lx, ly + 16, 46);
    g.addColorStop(0, 'rgba(255,200,100,0.8)'); g.addColorStop(1, 'rgba(255,150,60,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly + 16, 46, 0, 6.284); ctx.fill();
    ctx.fillStyle = i % 2 ? '#ff5d73' : '#ffb02e';
    ctx.beginPath(); ctx.ellipse(lx, ly + 16, 17, 21, 0, 0, 6.284); ctx.fill();
  }
  outlinedText('LANTERN DRIFT GP', W / 2, 168, 92, '#ffd93c');
  outlinedText('a dusk-harbor kart race · 8 karts · 3 laps · items & drifting', W / 2, 232, 27, '#fff3dd');
  panel(W / 2 - 356, 272, 712, 238, 0.88);
  text('HOW TO RACE', W / 2, 306, 26, '#ffe9a8');
  const lines = [
    'W / ↑  accelerate        S / ↓  brake & reverse',
    'A D / ← →  steer         SHIFT  drift (release for a boost)',
    'SPACE / click  use item   P pause · R restart · M mute',
    'Drive through glowing boxes for a Lantern Boost,',
    'Wind-Bell Shield, Soap Bubble or Firecracker.'
  ];
  lines.forEach((ln, i) => text(ln, W / 2, 344 + i * 33, 23, '#ffffff'));
  /* start button */
  const pulse = 1 + Math.sin(G.time * 4) * 0.02;
  ctx.save(); ctx.translate(W / 2, START_BTN.y + START_BTN.h / 2); ctx.scale(pulse, pulse);
  const bg = ctx.createLinearGradient(0, -34, 0, 34);
  bg.addColorStop(0, '#ffb02e'); bg.addColorStop(1, '#e14b5a');
  ctx.fillStyle = bg; rr(-170, -34, 340, 68, 34); ctx.fill();
  ctx.strokeStyle = '#fff3dd'; ctx.lineWidth = 3; rr(-170, -34, 340, 68, 34); ctx.stroke();
  outlinedText('START RACE', 0, 2, 36, '#ffffff');
  ctx.restore();
  panel(W / 2 - 130, 632, 260, 34, 0.72);
  text('click or press Enter', W / 2, 650, 19, '#fff3dd');
}
function drawPodium() {
  ctx.fillStyle = 'rgba(18,10,40,0.54)'; ctx.fillRect(0, 0, W, H);
  const pos = G.standings.findIndex(r => r.isPlayer) + 1;
  outlinedText(pos === 1 ? 'YOU WIN THE LANTERN CUP!' : 'FINISH! ' + ORD[pos - 1] + ' PLACE',
    W / 2, 62, 54, '#ffd93c');
  /* trophy */
  const tx = W / 2 - 40, ty = 104;
  const tg = ctx.createLinearGradient(tx - 34, ty, tx + 34, ty + 70);
  tg.addColorStop(0, '#ffe9a8'); tg.addColorStop(0.5, '#ffd93c'); tg.addColorStop(1, '#d9a80f');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(tx - 34, ty); ctx.lineTo(tx + 34, ty);
  ctx.quadraticCurveTo(tx + 32, ty + 44, tx + 10, ty + 52);
  ctx.lineTo(tx + 10, ty + 64); ctx.lineTo(tx - 10, ty + 64); ctx.lineTo(tx - 10, ty + 52);
  ctx.quadraticCurveTo(tx - 32, ty + 44, tx - 34, ty);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#d9a80f'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(tx - 40, ty + 16, 15, Math.PI * 0.4, Math.PI * 1.45); ctx.stroke();
  ctx.beginPath(); ctx.arc(tx + 40, ty + 16, 15, -Math.PI * 0.45, Math.PI * 0.6); ctx.stroke();
  ctx.fillStyle = '#b97f08'; ctx.fillRect(tx - 26, ty + 64, 52, 10);
  /* podium blocks with the top three karts */
  const blocks = [
    { x: 335, h: 72, place: 1 },   // 2nd
    { x: 515, h: 110, place: 0 },  // 1st
    { x: 695, h: 50, place: 2 }    // 3rd
  ];
  const baseY = 512;
  for (const b of blocks) {
    const row = G.standings[b.place];
    if (!row) continue;
    drawKart(b.x + 85, baseY - b.h, 152, row.color, row.dark, { num: b.place + 1 });
    ctx.fillStyle = ['#ffd93c', '#cfd6e4', '#e09a5c'][b.place];
    rr(b.x, baseY - b.h, 170, b.h, 8); ctx.fill();
    ctx.fillStyle = 'rgba(36,20,64,0.85)';
    outlinedText(String(b.place + 1), b.x + 85, baseY - b.h / 2, 44, '#ffffff');
    text(row.name, b.x + 85, baseY + 24, 25, '#ffffff');
  }
  /* standings table, right side */
  panel(W - 392, 128, 356, 356, 0.84);
  text('FINAL STANDINGS', W - 214, 158, 24, '#ffe9a8');
  G.standings.forEach((row, i) => {
    const y = 196 + i * 35;
    if (row.isPlayer) { ctx.fillStyle = 'rgba(255,217,60,0.22)'; rr(W - 378, y - 16, 328, 32, 8); ctx.fill(); }
    text(ORD[i], W - 356, y, 21, i === 0 ? '#ffd93c' : '#cfc4ee', 'left');
    circle(W - 292, y, 9, row.color);
    text(row.name, W - 274, y, 22, row.isPlayer ? '#ffd93c' : '#ffffff', 'left');
    text(fmtTime(row.time), W - 66, y, 21, '#ffe9a8', 'right');
  });
  /* your race summary, left */
  panel(30, 128, 282, 190, 0.84);
  text('YOUR RACE', 171, 158, 24, '#ffe9a8');
  text('Position   ' + ORD[pos - 1] + ' / 8', 54, 202, 24, '#ffffff', 'left');
  text('Race time  ' + fmtTime(G.finishTime), 54, 242, 24, '#ffffff', 'left');
  text('Best lap   ' + fmtTime(G.bestLap), 54, 282, 24, '#9be7ff', 'left');
  /* play again */
  const bg = ctx.createLinearGradient(0, PLAY_AGAIN.y, 0, PLAY_AGAIN.y + PLAY_AGAIN.h);
  bg.addColorStop(0, '#ffb02e'); bg.addColorStop(1, '#e14b5a');
  ctx.fillStyle = bg; rr(PLAY_AGAIN.x, PLAY_AGAIN.y, PLAY_AGAIN.w, PLAY_AGAIN.h, 31); ctx.fill();
  ctx.strokeStyle = '#fff3dd'; ctx.lineWidth = 3;
  rr(PLAY_AGAIN.x, PLAY_AGAIN.y, PLAY_AGAIN.w, PLAY_AGAIN.h, 31); ctx.stroke();
  outlinedText('PLAY AGAIN', W / 2, PLAY_AGAIN.y + PLAY_AGAIN.h / 2 + 1, 32, '#ffffff');
  text('or press R', W / 2, PLAY_AGAIN.y + PLAY_AGAIN.h + 24, 18, '#cfc4ee');
}

/* ---------------- deterministic screenshot states ---------------- */
function setupShot(name) {
  G.shot = name;
  resetRace();
  G.time = 12.4; G.hintT = 0;
  if (name === 'grid') {
    G.state = 'countdown'; G.countT = 1.6; G.raceTime = 0; G.playerX = -0.18; syncCamera();
  } else if (name === 'item') {
    /* lap 2, a box row just ahead, two rivals in front, shield freshly won */
    let boxSeg = 40;
    for (let i = 90; i < segments.length; i++) if (segments[i].boxes.length) { boxSeg = i; break; }
    G.state = 'race';
    G.playerDist = trackLength + boxSeg * SEG_LEN - 2650;
    G.playerX = 0.18; G.speed = MAX_SPEED * 0.94; G.steerVis = 0.35;
    G.lap = 2; G.prevLap = 2; G.raceTime = 41.6; G.lapStart = 21.2;
    G.bestLap = 20.4; G.item = ITEMS[1]; G.shield = true; G.boostT = 1.2;
    showBanner('WIND-BELL SHIELD!', '#4db2ff', 2.2);
    const ahead = [1250, 2700], behind = [-1500, -3200, -5600, -8200, -11500];
    G.rivals.forEach((r, i) => {
      if (i < 2) { r.dist = G.playerDist + ahead[i]; r.offset = i === 0 ? -0.55 : 0.28; }
      else { r.dist = G.playerDist + behind[i - 2]; r.offset = [-0.5, 0.4, -0.2, 0.55, -0.45][i - 2]; }
      r.speed = MAX_SPEED * 0.9;
    });
    G.bubbles = [{ dist: G.playerDist + 6800, offset: -0.45, life: 9 }];
    syncCamera();
  } else if (name === 'finish') {
    G.state = 'race';
    G.playerDist = TOTAL_LAPS * trackLength - 1750;
    G.playerX = -0.08; G.speed = MAX_SPEED * 1.02; G.boostT = 1.4; G.steerVis = -0.15;
    G.lap = 3; G.prevLap = 3; G.raceTime = 63.8; G.lapStart = 43.1; G.bestLap = 20.4;
    G.item = ITEMS[0];
    showBanner('FINISH! 1st', '#ffd93c', 2.2);
    const behind = [-1750, -3100, -4600, -6400, -8600, -11200, -14200];
    G.rivals.forEach((r, i) => {
      r.dist = G.playerDist + behind[i];
      r.offset = [0.42, -0.45, 0.3, -0.4, 0.55, -0.3, 0.1][i];
      r.speed = MAX_SPEED * 0.9;
    });
    for (let i = 0; i < 90; i++) {
      G.particles.push({
        x: 120 + (i * 137) % 1040, y: 60 + (i * 89) % 330,
        vx: Math.sin(i * 2.7) * 60, vy: 40 + (i % 5) * 26,
        life: 4, t: 0.4, rot: i * 1.3, size: 7 + (i % 4) * 3,
        color: ['#ffd93c', '#ff5d73', '#4db2ff', '#7dff8a', '#ff9ecb'][i % 5]
      });
    }
    syncCamera();
  } else if (name === 'podium') {
    G.state = 'podium';
    G.playerDist = TOTAL_LAPS * trackLength + 2600;
    G.playerX = 0; G.speed = 0; G.lap = 3; G.raceTime = 64.2; G.finishTime = 64.2; G.bestLap = 20.4;
    G.rivals.forEach((r, i) => { r.dist = G.playerDist - 1800 - i * 2600; r.offset = (i % 2 ? 0.5 : -0.5); });
    buildStandings();
    /* make the player the winner in this staged result */
    G.standings = [
      { name: 'You', color: PLAYER.color, dark: PLAYER.dark, time: 64.2, isPlayer: true },
      { name: 'Momo', color: RIVALS[0].color, dark: RIVALS[0].dark, time: 65.8, isPlayer: false },
      { name: 'Pesto', color: RIVALS[1].color, dark: RIVALS[1].dark, time: 67.1, isPlayer: false },
      { name: 'Yuki', color: RIVALS[2].color, dark: RIVALS[2].dark, time: 68.9, isPlayer: false },
      { name: 'Bram', color: RIVALS[3].color, dark: RIVALS[3].dark, time: 70.4, isPlayer: false },
      { name: 'Suki', color: RIVALS[4].color, dark: RIVALS[4].dark, time: 72.0, isPlayer: false },
      { name: 'Toro', color: RIVALS[5].color, dark: RIVALS[5].dark, time: 74.3, isPlayer: false },
      { name: 'Nami', color: RIVALS[6].color, dark: RIVALS[6].dark, time: 77.6, isPlayer: false }
    ];
    for (let i = 0; i < 70; i++) {
      G.particles.push({
        x: 80 + (i * 149) % 1120, y: 40 + (i * 71) % 260,
        vx: Math.sin(i * 3.1) * 50, vy: 36 + (i % 4) * 22,
        life: 4, t: 0.4, rot: i * 1.7, size: 7 + (i % 4) * 3,
        color: ['#ffd93c', '#ff5d73', '#4db2ff', '#7dff8a', '#ff9ecb'][i % 5]
      });
    }
    syncCamera();
  }
}

/* ---------------- main loop ---------------- */
function render() {
  renderScene();
  if (G.state === 'title') drawTitle();
  else if (G.state === 'podium') { drawPodium(); }
  else {
    drawHUD();
    if (G.state === 'countdown') drawCountdown();
    if (G.state === 'paused') {
      ctx.fillStyle = 'rgba(18,10,40,0.55)'; ctx.fillRect(0, 0, W, H);
      outlinedText('PAUSED', W / 2, H / 2 - 30, 76, '#ffffff');
      text('P resume · R restart · M mute', W / 2, H / 2 + 34, 26, '#ffe9a8');
    }
  }
}
resetRace();
G.state = 'title';
const shotParam = new URLSearchParams(window.location.search).get('shot');
if (shotParam) setupShot(shotParam);

let lastTs = performance.now();
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (!G.shot) update(dt);
  else if (G.bannerT > 0) { /* frozen staged moment for screenshots */ }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
