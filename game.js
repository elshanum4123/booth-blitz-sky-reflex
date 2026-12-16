'use strict';
/*
 * Booth Blitz: Sky Reflex
 * Original 60-second esports-booth reaction / aim mini game.
 * Pure scoring helpers are exported for Node tests; the browser
 * game only boots when a DOM is present.
 */

const GAME_SECONDS = 60;
const TARGET_TYPES = {
  orb:   { points: 100,  weight: 62, life: 1450, radius: 1.00, color: '#38bdf8', core: '#e0f2fe' },
  swift: { points: 150,  weight: 24, life: 950,  radius: 0.72, color: '#22d3ee', core: '#ecfeff' },
  gold:  { points: 300,  weight: 6,  life: 800,  radius: 0.82, color: '#fbbf24', core: '#fffbeb' },
  decoy: { points: -150, weight: 8,  life: 1250, radius: 0.92, color: '#fb7185', core: '#fff1f2' }
};

/** Combo multiplier: +1 for every 5-hit streak, capped at x5. */
function multiplierForStreak(streak) {
  return Math.min(5, 1 + Math.floor(Math.max(0, streak) / 5));
}

/** Points for a hit. Decoys are flat (never multiplied). */
function pointsForHit(type, streakBeforeHit) {
  const base = TARGET_TYPES[type] ? TARGET_TYPES[type].points : 0;
  if (base <= 0) return base;
  return base * multiplierForStreak(streakBeforeHit);
}

/** Spawn cadence tightens as the run progresses (ms between spawns). */
function spawnIntervalMs(elapsedSeconds) {
  const t = Math.min(1, Math.max(0, elapsedSeconds / GAME_SECONDS));
  return Math.round(720 - 360 * t); // 720ms -> 360ms
}

/** Target lifetime also shrinks late in the run. */
function lifeScale(elapsedSeconds) {
  const t = Math.min(1, Math.max(0, elapsedSeconds / GAME_SECONDS));
  return 1 - 0.32 * t; // 1.00 -> 0.68
}

/** Booth rank tiers by final score. */
function rankForScore(score) {
  if (score >= 14000) return { title: '🏆 Sky Legend', blurb: 'Pro-level reflexes. The booth queue is impressed.' };
  if (score >= 10000) return { title: '⚡ Reflex Pro', blurb: 'Seriously fast — one more run for legend status?' };
  if (score >= 6500)  return { title: '🎯 Sharpshooter', blurb: 'Clean aim and a strong combo game.' };
  if (score >= 3500)  return { title: '🔥 Warming Up', blurb: 'Good pace. Chain longer streaks to climb.' };
  return { title: '🌱 Rookie Run', blurb: 'Everyone starts somewhere — run it back!' };
}

/** Weighted random target type; rng injectable for tests. */
function pickTargetType(rng) {
  const rand = typeof rng === 'function' ? rng : Math.random;
  const total = Object.values(TARGET_TYPES).reduce((sum, t) => sum + t.weight, 0);
  let roll = rand() * total;
  for (const [name, def] of Object.entries(TARGET_TYPES)) {
    roll -= def.weight;
    if (roll < 0) return name;
  }
  return 'orb';
}

function accuracyPercent(hits, shots) {
  if (!shots) return null;
  return Math.round((hits / shots) * 100);
}

/** Keep a sorted, capped leaderboard. Pure: returns a new array. */
function addScore(board, entry, cap) {
  const limit = cap || 10;
  return [...board, entry]
    .sort((a, b) => b.score - a.score || a.date - b.date)
    .slice(0, limit);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    GAME_SECONDS, TARGET_TYPES, multiplierForStreak, pointsForHit,
    spawnIntervalMs, lifeScale, rankForScore, pickTargetType,
    accuracyPercent, addScore
  };
}

/* ---------------- Browser game ---------------- */
if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const els = {
    score: $('score'), time: $('time'), combo: $('combo'),
    accuracy: $('accuracy'), best: $('best'), timeBar: $('timeBar'),
    overlay: $('overlay'), startBtn: $('startBtn'), countdown: $('countdown'),
    toast: $('toast'), pauseBtn: $('pauseBtn'), muteBtn: $('muteBtn'),
    results: $('resultsCard'), rankTitle: $('rankTitle'), resultLine: $('resultLine'),
    saveForm: $('saveForm'), playerName: $('playerName'), againBtn: $('againBtn'),
    scoreList: $('scoreList'), emptyScores: $('emptyScores'), clearScores: $('clearScores')
  };

  const BOARD_KEY = 'booth-blitz-sky-reflex-board-v1';
  const MUTE_KEY = 'booth-blitz-sky-reflex-muted';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let W = 0, H = 0, DPR = 1;
  let state = 'idle'; // idle | countdown | playing | paused | over
  let targets = [], particles = [], floaters = [];
  let score = 0, streak = 0, bestStreak = 0, hits = 0, shots = 0;
  let reactionTotal = 0, reactionCount = 0;
  let startedAt = 0, pausedAt = 0, pausedTotal = 0, lastSpawn = 0, raf = 0;
  let shake = 0, savedThisRun = false;
  const crosshair = { x: 0.5, y: 0.5, visible: false };
  const keys = new Set();

  /* ----- audio (synthesized, no files) ----- */
  let audioCtx = null, master = null;
  let muted = localStorage.getItem(MUTE_KEY) === '1';
  function ensureAudio() {
    if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    master = audioCtx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(audioCtx.destination);
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (!audioCtx || muted) return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(vol || 0.25, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain); gain.connect(master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  const sfx = {
    hit(combo) { tone(520 + combo * 60, 0.12, 'sine', 0.3, 880 + combo * 80); },
    gold() { tone(880, 0.14, 'triangle', 0.32, 1320); setTimeout(() => tone(1320, 0.18, 'triangle', 0.28, 1760), 70); },
    decoy() { tone(220, 0.22, 'sawtooth', 0.22, 110); },
    miss() { tone(300, 0.08, 'sine', 0.12, 220); },
    count(final) { tone(final ? 880 : 440, final ? 0.3 : 0.15, 'triangle', 0.3); },
    over() { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.25, 'triangle', 0.28), i * 130)); }
  };
  function renderMute() {
    els.muteBtn.textContent = muted ? '🔇' : '🔊';
    els.muteBtn.setAttribute('aria-pressed', String(muted));
  }
  function toggleMute() {
    muted = !muted;
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    if (master) master.gain.value = muted ? 0 : 0.5;
    renderMute();
  }

  /* ----- leaderboard ----- */
  function loadBoard() {
    try {
      const raw = JSON.parse(localStorage.getItem(BOARD_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((e) => e && typeof e.score === 'number') : [];
    } catch { return []; }
  }
  function storeBoard(board) { localStorage.setItem(BOARD_KEY, JSON.stringify(board)); }
  function renderBoard() {
    const board = loadBoard();
    els.scoreList.innerHTML = '';
    els.emptyScores.hidden = board.length > 0;
    els.best.textContent = board.length ? board[0].score.toLocaleString() : '0';
    for (const entry of board) {
      const li = document.createElement('li');
      const who = document.createElement('span');
      who.className = 'who';
      who.textContent = entry.name || 'Player';
      const meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = `${entry.accuracy == null ? '—' : entry.accuracy + '%'} accuracy · ${new Date(entry.date).toLocaleDateString()}`;
      who.appendChild(meta);
      const pts = document.createElement('span');
      pts.className = 'pts';
      pts.textContent = entry.score.toLocaleString();
      li.append(who, pts);
      els.scoreList.appendChild(li);
    }
  }

  /* ----- sizing ----- */
  function resize() {
    const rect = canvas.getBoundingClientRect();
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(280, rect.width); H = Math.max(280, rect.height);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    draw(performance.now());
  }
  window.addEventListener('resize', resize);

  /* ----- game flow ----- */
  function elapsed(now) {
    if (!startedAt) return 0;
    const end = state === 'paused' ? pausedAt : now;
    return Math.max(0, (end - startedAt - pausedTotal) / 1000);
  }
  function resetRun() {
    targets = []; particles = []; floaters = [];
    score = 0; streak = 0; bestStreak = 0; hits = 0; shots = 0;
    reactionTotal = 0; reactionCount = 0;
    pausedTotal = 0; lastSpawn = 0; shake = 0; savedThisRun = false;
    els.results.hidden = true;
    updateHud(GAME_SECONDS);
  }
  function startGame() {
    ensureAudio();
    resetRun();
    els.overlay.hidden = true;
    state = 'countdown';
    els.pauseBtn.disabled = true;
    let n = 3;
    els.countdown.hidden = false;
    els.countdown.textContent = n;
    sfx.count(false);
    const tick = () => {
      n -= 1;
      if (n > 0) {
        els.countdown.textContent = n;
        sfx.count(false);
        setTimeout(tick, 650);
      } else {
        els.countdown.textContent = 'GO!';
        sfx.count(true);
        setTimeout(() => { els.countdown.hidden = true; }, 450);
        state = 'playing';
        startedAt = performance.now();
        lastSpawn = 0;
        els.pauseBtn.disabled = false;
        els.pauseBtn.textContent = '⏸';
        canvas.focus({ preventScroll: true });
      }
    };
    setTimeout(tick, 650);
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  }
  function endGame() {
    state = 'over';
    targets = [];
    els.pauseBtn.disabled = true;
    sfx.over();
    const acc = accuracyPercent(hits, shots);
    const avg = reactionCount ? Math.round(reactionTotal / reactionCount) : null;
    const rank = rankForScore(score);
    els.rankTitle.textContent = rank.title;
    els.resultLine.textContent =
      `${score.toLocaleString()} pts · ${hits} hits · ${acc == null ? '—' : acc + '%'} accuracy` +
      ` · best streak ${bestStreak}` + (avg ? ` · avg reaction ${avg}ms` : '') + ` — ${rank.blurb}`;
    els.results.hidden = false;
    els.playerName.value = localStorage.getItem('booth-blitz-name') || '';
    els.results.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
    updateHud(0);
  }
  function togglePause() {
    if (state === 'playing') {
      state = 'paused';
      pausedAt = performance.now();
      els.pauseBtn.textContent = '▶';
      showToast('Paused — press P to resume');
    } else if (state === 'paused') {
      pausedTotal += performance.now() - pausedAt;
      state = 'playing';
      els.pauseBtn.textContent = '⏸';
      hideToast();
    }
  }
  let toastTimer = 0;
  function showToast(text) {
    els.toast.textContent = text;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 1800);
  }
  function hideToast() { els.toast.hidden = true; }

  /* ----- spawning & shooting ----- */
  function baseRadius() { return Math.max(26, Math.min(W, H) * 0.062); }
  function spawn(now, elapsedSec) {
    const type = pickTargetType();
    const def = TARGET_TYPES[type];
    const r = baseRadius() * def.radius;
    const margin = r + 10;
    // A few tries to avoid heavy overlap.
    let x = margin, y = margin;
    for (let i = 0; i < 8; i++) {
      x = margin + Math.random() * Math.max(1, W - margin * 2);
      y = margin + Math.random() * Math.max(1, H - margin * 2);
      if (targets.every((t) => Math.hypot(t.x - x, t.y - y) > (t.r + r) * 1.15)) break;
    }
    targets.push({
      type, x, y, r, born: now,
      life: def.life * lifeScale(elapsedSec),
      drift: type === 'swift' && !reducedMotion
        ? { x: (Math.random() - 0.5) * 90, y: (Math.random() - 0.5) * 90 }
        : { x: 0, y: 0 }
    });
  }
  function burst(x, y, color, count) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 220;
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40,
        life: 420 + Math.random() * 320, born: performance.now(), color,
        size: 2 + Math.random() * 3.5
      });
    }
  }
  function floater(x, y, text, color) {
    floaters.push({ x, y, text, color, born: performance.now() });
  }
  function shoot(px, py, now) {
    if (state !== 'playing') return;
    shots += 1;
    // Topmost (most recently spawned) target under the point wins.
    let hitIndex = -1;
    for (let i = targets.length - 1; i >= 0; i--) {
      const t = targets[i];
      if (Math.hypot(px - t.x, py - t.y) <= t.r * 1.08) { hitIndex = i; break; }
    }
    if (hitIndex === -1) {
      streak = 0;
      sfx.miss();
      floater(px, py, 'MISS', '#9db8d8');
      updateHud(GAME_SECONDS - elapsed(now));
      return;
    }
    const [t] = targets.splice(hitIndex, 1);
    const def = TARGET_TYPES[t.type];
    const gained = pointsForHit(t.type, streak);
    score = Math.max(0, score + gained);
    if (t.type === 'decoy') {
      streak = 0;
      shake = reducedMotion ? 0 : 9;
      sfx.decoy();
      burst(t.x, t.y, def.color, 16);
      floater(t.x, t.y - t.r, `${gained}`, def.color);
      showToast('Decoy! Combo reset');
    } else {
      hits += 1;
      streak += 1;
      bestStreak = Math.max(bestStreak, streak);
      reactionTotal += now - t.born;
      reactionCount += 1;
      if (t.type === 'gold') sfx.gold(); else sfx.hit(multiplierForStreak(streak));
      burst(t.x, t.y, def.color, t.type === 'gold' ? 30 : 18);
      floater(t.x, t.y - t.r, `+${gained}`, def.color);
      if (streak > 0 && streak % 5 === 0) {
        showToast(`🔥 ${streak} streak — ×${multiplierForStreak(streak)} multiplier!`);
      }
    }
    updateHud(GAME_SECONDS - elapsed(now));
  }

  /* ----- HUD ----- */
  function updateHud(remaining) {
    els.score.textContent = score.toLocaleString();
    els.time.textContent = Math.max(0, remaining).toFixed(1);
    els.combo.textContent = '×' + multiplierForStreak(streak);
    const acc = accuracyPercent(hits, shots);
    els.accuracy.textContent = acc == null ? '—' : acc + '%';
    const pct = Math.max(0, Math.min(100, (remaining / GAME_SECONDS) * 100));
    els.timeBar.style.width = pct + '%';
    els.timeBar.classList.toggle('low', remaining <= 10);
  }

  /* ----- rendering ----- */
  function draw(now) {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    if (shake > 0.3) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake *= 0.82;
    }
    // Arena grid + glow
    const grad = ctx.createRadialGradient(W / 2, H * 0.38, 40, W / 2, H / 2, Math.max(W, H) * 0.75);
    grad.addColorStop(0, '#0b2447');
    grad.addColorStop(1, '#050f20');
    ctx.fillStyle = grad;
    ctx.fillRect(-12, -12, W + 24, H + 24);
    ctx.strokeStyle = 'rgba(56,189,248,0.09)';
    ctx.lineWidth = 1;
    const step = 44;
    ctx.beginPath();
    for (let x = step; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = step; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    // Center ring decoration
    ctx.strokeStyle = 'rgba(56,189,248,0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.min(W, H) * 0.18, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.min(W, H) * 0.30, 0, Math.PI * 2); ctx.stroke();

    // Targets
    for (const t of targets) {
      const def = TARGET_TYPES[t.type];
      const age = state === 'paused' ? pausedAt - t.born : now - t.born;
      const frac = Math.max(0, 1 - age / t.life);
      const pop = Math.min(1, age / 130);
      const scale = 0.55 + 0.45 * (1 - Math.pow(1 - pop, 3));
      const r = t.r * scale * (0.72 + 0.28 * frac);
      ctx.save();
      ctx.shadowColor = def.color;
      ctx.shadowBlur = 24;
      const body = ctx.createRadialGradient(t.x - r * 0.35, t.y - r * 0.4, r * 0.1, t.x, t.y, r);
      body.addColorStop(0, def.core);
      body.addColorStop(0.45, def.color);
      body.addColorStop(1, def.color);
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.arc(t.x, t.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      // Lifetime ring
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(t.x, t.y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
      // Inner mark: star-ish core, X for decoys
      ctx.strokeStyle = 'rgba(4,16,31,0.75)';
      ctx.fillStyle = 'rgba(4,16,31,0.75)';
      ctx.lineWidth = Math.max(3, r * 0.14);
      ctx.lineCap = 'round';
      if (t.type === 'decoy') {
        const s = r * 0.42;
        ctx.beginPath();
        ctx.moveTo(t.x - s, t.y - s); ctx.lineTo(t.x + s, t.y + s);
        ctx.moveTo(t.x + s, t.y - s); ctx.lineTo(t.x - s, t.y + s);
        ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(t.x, t.y, r * 0.30, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = def.core;
        ctx.beginPath(); ctx.arc(t.x, t.y, r * 0.15, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    // Particles
    particles = particles.filter((p) => now - p.born < p.life);
    for (const p of particles) {
      const age = (now - p.born) / 1000;
      const alpha = 1 - (now - p.born) / p.life;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x + p.vx * age, p.y + p.vy * age + 160 * age * age, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Floating score text
    floaters = floaters.filter((f) => now - f.born < 750);
    ctx.save();
    ctx.font = '800 19px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const f of floaters) {
      const age = now - f.born;
      ctx.globalAlpha = Math.max(0, 1 - age / 750);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - age * 0.055);
    }
    ctx.restore();

    // Keyboard crosshair
    if (crosshair.visible && (state === 'playing' || state === 'paused')) {
      const cx = crosshair.x * W, cy = crosshair.y * H;
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#fbbf24'; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(cx, cy, 17, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 8, cy);
      ctx.moveTo(cx + 8, cy); ctx.lineTo(cx + 26, cy);
      ctx.moveTo(cx, cy - 26); ctx.lineTo(cx, cy - 8);
      ctx.moveTo(cx, cy + 8); ctx.lineTo(cx, cy + 26);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /* ----- main loop ----- */
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (state === 'playing') {
      const el = elapsed(now);
      const remaining = GAME_SECONDS - el;
      if (remaining <= 0) { endGame(); draw(now); return; }
      // Keyboard crosshair movement
      const speed = 0.85 / 60;
      if (keys.has('arrowleft') || keys.has('a')) crosshair.x -= speed;
      if (keys.has('arrowright') || keys.has('d')) crosshair.x += speed;
      if (keys.has('arrowup') || keys.has('w')) crosshair.y -= speed;
      if (keys.has('arrowdown') || keys.has('s')) crosshair.y += speed;
      crosshair.x = Math.min(0.99, Math.max(0.01, crosshair.x));
      crosshair.y = Math.min(0.99, Math.max(0.01, crosshair.y));
      // Expire targets (a fade-out breaks the streak, decoys exempt)
      const before = targets.length;
      targets = targets.filter((t) => {
        const alive = now - t.born < t.life;
        if (!alive && t.type !== 'decoy' && streak > 0) {
          streak = 0;
          floater(t.x, t.y, 'FADED', '#9db8d8');
        }
        return alive;
      });
      void before;
      // Drift swift targets, bounce off walls
      for (const t of targets) {
        t.x += t.drift.x / 60; t.y += t.drift.y / 60;
        if (t.x < t.r || t.x > W - t.r) t.drift.x *= -1;
        if (t.y < t.r || t.y > H - t.r) t.drift.y *= -1;
        t.x = Math.min(W - t.r, Math.max(t.r, t.x));
        t.y = Math.min(H - t.r, Math.max(t.r, t.y));
      }
      if (now - lastSpawn >= spawnIntervalMs(el) && targets.length < 6) {
        spawn(now, el);
        lastSpawn = now;
      }
      updateHud(remaining);
    }
    draw(now);
  }

  /* ----- input ----- */
  function pointerPos(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  canvas.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    ensureAudio();
    crosshair.visible = false;
    const p = pointerPos(event);
    shoot(p.x, p.y, performance.now());
  });
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (key === 'm') { ensureAudio(); toggleMute(); return; }
    if (key === 'p' || key === 'escape') {
      if (state === 'playing' || state === 'paused') { event.preventDefault(); togglePause(); }
      return;
    }
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'w', 'a', 's', 'd'].includes(key)) {
      keys.add(key);
      crosshair.visible = true;
      if (state === 'playing') event.preventDefault();
    }
    if ((key === ' ' || key === 'enter') && state === 'playing' && document.activeElement === canvas) {
      event.preventDefault();
      if (!event.repeat) {
        ensureAudio();
        crosshair.visible = true;
        shoot(crosshair.x * W, crosshair.y * H, performance.now());
      }
    }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => {
    keys.clear();
    if (state === 'playing') togglePause();
  });

  els.startBtn.addEventListener('click', startGame);
  els.againBtn.addEventListener('click', startGame);
  els.pauseBtn.addEventListener('click', togglePause);
  els.muteBtn.addEventListener('click', () => { ensureAudio(); toggleMute(); });
  els.saveForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (savedThisRun) { showToast('Score already saved'); return; }
    const name = (els.playerName.value || 'Player').trim().slice(0, 14) || 'Player';
    localStorage.setItem('booth-blitz-name', name);
    const board = addScore(loadBoard(), {
      name, score, accuracy: accuracyPercent(hits, shots), date: Date.now()
    });
    storeBoard(board);
    savedThisRun = true;
    renderBoard();
    showToast('🏆 Saved to the booth board');
  });
  els.clearScores.addEventListener('click', () => {
    storeBoard([]);
    renderBoard();
    showToast('Leaderboard cleared');
  });

  renderMute();
  renderBoard();
  resize();
  updateHud(GAME_SECONDS);
  raf = requestAnimationFrame(frame);
}
