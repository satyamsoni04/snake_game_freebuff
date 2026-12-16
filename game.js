import {
  SnakeGame,
  COLS,
  ROWS,
  DIRECTIONS,
  POINTS_PER_BERRY,
  MAX_LEVEL,
} from './engine.js';

const STORAGE_KEYS = {
  best: 'snake.best.v1',
  sound: 'snake.sound.v1',
};

const TOTAL_CELLS = COLS * ROWS;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const byId = (id) => document.getElementById(id);

const dom = {
  canvas: byId('gameCanvas'),
  stage: byId('stage'),
  overlay: byId('overlay'),
  overlayKicker: byId('overlayKicker'),
  overlayTitle: byId('overlayTitle'),
  overlayCopy: byId('overlayCopy'),
  overlayBtn: byId('overlayBtn'),
  overlayHint: byId('overlayHint'),
  scoreValue: byId('scoreValue'),
  bestValue: byId('bestValue'),
  lengthValue: byId('lengthValue'),
  levelValue: byId('levelValue'),
  paceTrack: byId('paceTrack'),
  statusPill: byId('statusPill'),
  statusValue: byId('statusValue'),
  newBtn: byId('newBtn'),
  pauseBtn: byId('pauseBtn'),
  pauseLabel: byId('pauseLabel'),
  soundBtn: byId('soundBtn'),
  soundLabel: byId('soundLabel'),
  liveRegion: byId('liveRegion'),
};

/* ---------- Small helpers ---------- */

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Storage can be unavailable in private or locked-down contexts.
  }
}

function loadBest() {
  const stored = Number.parseInt(readStorage(STORAGE_KEYS.best) ?? '', 10);
  return Number.isFinite(stored) && stored > 0 ? stored : 0;
}

function loadSound() {
  return readStorage(STORAGE_KEYS.sound) !== 'off';
}

function cloneSnake(snake) {
  return snake.map((segment) => ({ x: segment.x, y: segment.y }));
}

function formatScore(value) {
  return String(Math.max(0, value)).padStart(3, '0');
}

function formatLength(value) {
  return String(value).padStart(2, '0');
}

const reduceMotion = window.matchMedia(REDUCED_MOTION_QUERY);

/* ---------- State ---------- */

const game = new SnakeGame();
let best = loadBest();
let soundOn = loadSound();
let newBestThisRun = false;

let prevSnake = cloneSnake(game.snake);
let tickElapsed = 0;
let lastFrameTime = performance.now();
let visualTime = 0;
let particles = [];
let popups = [];
let swipe = null;
let stageEffectTimer = 0;

const paceSegments = [];
for (let i = 0; i < MAX_LEVEL; i += 1) {
  const segment = document.createElement('span');
  segment.className = 'pace-seg';
  segment.setAttribute('aria-hidden', 'true');
  dom.paceTrack.append(segment);
  paceSegments.push(segment);
}

/* ---------- Sound ---------- */

let audioCtx = null;
let masterGain = null;

function getAudio() {
  if (!soundOn) return null;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;

  try {
    if (!audioCtx) {
      audioCtx = new AudioCtor();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.6;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      const resuming = audioCtx.resume();
      if (resuming && typeof resuming.catch === 'function') resuming.catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function tone(freq, duration, { type = 'sine', volume = 0.07, slideTo = null, delay = 0 } = {}) {
  const audio = getAudio();
  if (!audio) return;

  try {
    const start = audio.currentTime + Math.max(0, delay);
    const osc = audio.createOscillator();
    const gain = audio.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(start);
    osc.stop(start + duration + 0.04);
  } catch {
    // Audio is a nice-to-have; never let it interrupt the game.
  }
}

const sfx = {
  start() {
    tone(392, 0.09, { type: 'triangle', volume: 0.07 });
    tone(523.25, 0.13, { type: 'triangle', volume: 0.07, delay: 0.075 });
  },
  eat(level) {
    const base = 500 + (level - 1) * 34;
    tone(base, 0.085, { type: 'triangle', volume: 0.075, slideTo: base * 1.45 });
    tone(base * 2, 0.055, { type: 'sine', volume: 0.028, delay: 0.035 });
  },
  levelUp() {
    tone(659.25, 0.1, { type: 'sine', volume: 0.045, delay: 0.08 });
    tone(880, 0.14, { type: 'sine', volume: 0.045, delay: 0.16 });
  },
  pause() {
    tone(330, 0.07, { type: 'sine', volume: 0.045, slideTo: 220 });
  },
  resume() {
    tone(300, 0.075, { type: 'sine', volume: 0.045, slideTo: 440 });
  },
  over() {
    tone(293.66, 0.16, { type: 'triangle', volume: 0.07, slideTo: 196 });
    tone(196, 0.3, { type: 'triangle', volume: 0.065, slideTo: 82, delay: 0.14 });
  },
  win() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, index) => {
      tone(freq, 0.18, { type: 'triangle', volume: 0.06, delay: index * 0.095 });
    });
  },
  blip() {
    tone(620, 0.06, { type: 'sine', volume: 0.045 });
  },
};

function updateSoundUI() {
  dom.soundBtn.setAttribute('aria-pressed', String(soundOn));
  dom.soundLabel.textContent = soundOn ? 'Sound on' : 'Sound off';
}

function toggleSound() {
  soundOn = !soundOn;
  writeStorage(STORAGE_KEYS.sound, soundOn ? 'on' : 'off');
  updateSoundUI();

  if (soundOn) {
    sfx.blip();
  } else if (audioCtx) {
    const suspending = audioCtx.suspend();
    if (suspending && typeof suspending.catch === 'function') suspending.catch(() => {});
  }
}

/* ---------- HUD and overlay ---------- */

const STATUS_LABELS = {
  ready: 'Ready',
  playing: 'In motion',
  paused: 'Paused',
  over: 'Game over',
  won: 'Cleared',
};

function overlayContentFor(status) {
  if (status === 'paused') {
    return {
      kicker: 'Take five',
      title: 'Paused.',
      copy: "The berries aren't going anywhere. Take your time.",
      button: 'Resume',
      hint: 'resume',
      newBest: false,
    };
  }

  if (status === 'over') {
    const isRecord = newBestThisRun && game.score > 0;
    let copy;
    if (isRecord) {
      copy = `You scored ${game.score} points and set a new best. Nicely slalomed.`;
    } else if (game.score === 0) {
      copy = 'You scored 0 points. The first berry is always the hardest.';
    } else {
      copy = `You scored ${game.score} points. Best so far is ${best}. One more go?`;
    }
    return {
      kicker: isRecord ? 'New personal best' : 'Run over',
      title: 'Game over.',
      copy,
      button: 'Play again',
      hint: 'restart',
      newBest: isRecord,
    };
  }

  if (status === 'won') {
    return {
      kicker: 'Board cleared',
      title: 'Legendary.',
      copy: `You filled all ${TOTAL_CELLS} squares with snake. That might be a record for snack enthusiasm.`,
      button: 'Play again',
      hint: 'restart',
      newBest: false,
    };
  }

  return {
    kicker: 'Ready when you are',
    title: 'Feed the snake.',
    copy: 'Steer with the arrow keys or a swipe. Every berry makes you longer — and a little quicker.',
    button: 'Start game',
    hint: 'start',
    newBest: false,
  };
}

function restartAnimation(element, className) {
  if (reduceMotion.matches) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

function updateStats({ bumpScore = false, bumpBest = false } = {}) {
  dom.scoreValue.textContent = formatScore(game.score);
  dom.bestValue.textContent = formatScore(best);
  dom.lengthValue.textContent = formatLength(game.snake.length);
  dom.levelValue.textContent = `LV. ${String(game.level).padStart(2, '0')} / ${String(MAX_LEVEL).padStart(2, '0')}`;

  dom.paceTrack.setAttribute('aria-valuenow', String(game.level));
  dom.paceTrack.setAttribute('aria-valuetext', `Level ${game.level} of ${MAX_LEVEL}`);
  paceSegments.forEach((segment, index) => {
    segment.classList.toggle('is-on', index < game.level);
    segment.classList.toggle('is-current', index === game.level - 1);
  });

  if (bumpScore) restartAnimation(dom.scoreValue, 'is-bumped');
  if (bumpBest) restartAnimation(dom.bestValue, 'is-bumped');
}

function syncUI() {
  const { status } = game;

  dom.statusPill.dataset.status = status;
  dom.statusValue.textContent = STATUS_LABELS[status] ?? status;
  dom.stage.dataset.playing = status === 'playing' ? 'true' : 'false';

  const canPause = status === 'playing' || status === 'paused';
  const isPaused = status === 'paused';
  dom.pauseBtn.disabled = !canPause;
  dom.pauseBtn.dataset.paused = isPaused ? 'true' : 'false';
  dom.pauseBtn.setAttribute('aria-pressed', String(isPaused));
  dom.pauseLabel.textContent = isPaused ? 'Resume' : 'Pause';
  dom.pauseBtn.title = isPaused ? 'Resume game (Space)' : 'Pause game (Space)';

  if (status === 'playing') {
    dom.overlay.hidden = true;
  } else {
    const content = overlayContentFor(status);
    dom.overlay.dataset.state = status;
    dom.overlay.dataset.newBest = content.newBest ? 'true' : 'false';
    dom.overlayKicker.textContent = content.kicker;
    dom.overlayTitle.textContent = content.title;
    dom.overlayCopy.textContent = content.copy;
    dom.overlayBtn.textContent = content.button;
    dom.overlayHint.textContent = content.hint;
    dom.overlay.hidden = false;
  }

  updateStats();
}

function announce(message) {
  dom.liveRegion.textContent = message;
}

function focusStage() {
  dom.stage.focus({ preventScroll: true });
}

/* ---------- Game flow ---------- */

function resetVisualEffects() {
  particles = [];
  popups = [];
  swipe = null;
  window.clearTimeout(stageEffectTimer);
  dom.stage.classList.remove('is-shaking', 'is-crashed', 'is-won');
}

function beginNewGame() {
  game.reset();
  prevSnake = cloneSnake(game.snake);
  tickElapsed = 0;
  newBestThisRun = false;
  resetVisualEffects();
  game.start();
  syncUI();
  focusStage();
  sfx.start();
  announce('New game started. Good luck.');
}

function startFromReady() {
  tickElapsed = 0;
  newBestThisRun = false;
  game.start();
  syncUI();
  focusStage();
  sfx.start();
  announce('Game started. Good luck.');
}

function resumeFromPause() {
  game.start();
  tickElapsed = Math.min(tickElapsed, game.tickMs);
  syncUI();
  focusStage();
  sfx.resume();
  announce('Game resumed.');
}

function resumeGame() {
  if (game.status === 'ready') startFromReady();
  else if (game.status === 'paused') resumeFromPause();
}

function pauseGame() {
  if (game.status !== 'playing') return;
  game.pause();
  syncUI();
  focusStage();
  sfx.pause();
  announce('Game paused.');
}

function autoPause() {
  if (game.status !== 'playing') return;
  game.pause();
  syncUI();
  announce('Game paused because the page lost focus.');
}

function handlePrimaryAction() {
  switch (game.status) {
    case 'ready':
    case 'paused':
      resumeGame();
      break;
    case 'playing':
      pauseGame();
      break;
    case 'over':
    case 'won':
      beginNewGame();
      break;
    default:
      break;
  }
}

function handleOverlayAction() {
  if (game.status === 'ready' || game.status === 'paused') resumeGame();
  else beginNewGame();
}

function handleDirection(directionName) {
  if (!(directionName in DIRECTIONS)) return;

  if (game.status === 'ready') {
    const accepted = game.setDirection(directionName);
    const sameAsStart = DIRECTIONS[game.direction].name === directionName;
    if (!accepted && !sameAsStart) return;
    startFromReady();
    return;
  }

  if (game.status !== 'playing') return;
  game.setDirection(directionName);
}

/* ---------- Canvas ---------- */

const ctx = dom.canvas.getContext('2d');
const boardBg = document.createElement('canvas');
const view = { size: 0, cell: 0, dpr: 1 };

const HEAD_RGB = [231, 255, 99];
const TAIL_RGB = [47, 181, 141];
const SNAKE_PALETTE = Array.from({ length: 32 }, (_, index) => {
  const t = index / 31;
  const r = Math.round(HEAD_RGB[0] + (TAIL_RGB[0] - HEAD_RGB[0]) * t);
  const g = Math.round(HEAD_RGB[1] + (TAIL_RGB[1] - HEAD_RGB[1]) * t);
  const b = Math.round(HEAD_RGB[2] + (TAIL_RGB[2] - HEAD_RGB[2]) * t);
  return `rgb(${r}, ${g}, ${b})`;
});
const PARTICLE_COLORS = ['#FF6B57', '#FFC857', '#E7FF63', '#FFF4E0'];

function paintBackground() {
  const { size, cell, dpr } = view;
  if (!size) return;

  boardBg.width = Math.round(size * dpr);
  boardBg.height = Math.round(size * dpr);
  const bg = boardBg.getContext('2d');
  if (!bg) return;

  bg.setTransform(dpr, 0, 0, dpr, 0, 0);

  const base = bg.createRadialGradient(
    size * 0.5,
    size * 0.4,
    size * 0.04,
    size * 0.5,
    size * 0.55,
    size * 0.8,
  );
  base.addColorStop(0, '#1d513c');
  base.addColorStop(0.42, '#123729');
  base.addColorStop(1, '#091f16');
  bg.fillStyle = base;
  bg.fillRect(0, 0, size, size);

  // Faint checkerboard so every cell reads as part of a field.
  bg.fillStyle = 'rgba(236, 255, 202, 0.022)';
  for (let y = 0; y < ROWS; y += 1) {
    for (let x = y % 2; x < COLS; x += 2) {
      bg.fillRect(x * cell, y * cell, cell + 0.35, cell + 0.35);
    }
  }

  // Fine grid lines.
  bg.strokeStyle = 'rgba(226, 250, 196, 0.052)';
  bg.lineWidth = 1;
  bg.beginPath();
  for (let i = 1; i < COLS; i += 1) {
    const p = i * cell;
    bg.moveTo(p, 0);
    bg.lineTo(p, size);
    bg.moveTo(0, p);
    bg.lineTo(size, p);
  }
  bg.stroke();

  // Gentle top sheen and edge vignette keep the action centre stage.
  const sheen = bg.createLinearGradient(0, 0, 0, size * 0.36);
  sheen.addColorStop(0, 'rgba(230, 255, 200, 0.055)');
  sheen.addColorStop(1, 'rgba(230, 255, 200, 0)');
  bg.fillStyle = sheen;
  bg.fillRect(0, 0, size, size * 0.36);

  const vignette = bg.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.34,
    size / 2,
    size / 2,
    size * 0.78,
  );
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(2, 12, 8, 0.42)');
  bg.fillStyle = vignette;
  bg.fillRect(0, 0, size, size);
}

function resizeCanvas() {
  const cssSize = Math.round(dom.stage.clientWidth);
  if (cssSize < 8) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  if (view.size === cssSize && view.dpr === dpr) return;

  view.size = cssSize;
  view.cell = cssSize / COLS;
  view.dpr = dpr;
  dom.canvas.width = Math.round(cssSize * dpr);
  dom.canvas.height = Math.round(cssSize * dpr);
  paintBackground();
}

function getInterpolation() {
  if (game.status === 'playing' || game.status === 'paused') {
    return Math.max(0, Math.min(1, tickElapsed / game.tickMs));
  }
  if (game.status === 'over' || game.status === 'won') return 1;
  return 0;
}

function snakeRenderPositions(t) {
  const { cell } = view;
  return game.snake.map((segment, index) => {
    const previous = prevSnake[Math.min(index, prevSnake.length - 1)] ?? segment;
    const x = previous.x + (segment.x - previous.x) * t;
    const y = previous.y + (segment.y - previous.y) * t;
    return { x: (x + 0.5) * cell, y: (y + 0.5) * cell };
  });
}

function drawSnake(t) {
  const { cell } = view;
  const positions = snakeRenderPositions(t);
  const count = positions.length;
  if (count === 0) return;

  // Soft glow beneath the body.
  if (count > 1) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(positions[count - 1].x, positions[count - 1].y);
    for (let i = count - 2; i >= 0; i -= 1) {
      ctx.lineTo(positions[i].x, positions[i].y);
    }
    ctx.strokeStyle = 'rgba(190, 245, 110, 0.3)';
    ctx.lineWidth = cell * 0.78;
    ctx.shadowColor = 'rgba(217, 244, 92, 0.58)';
    ctx.shadowBlur = cell * 0.92;
    ctx.stroke();
    ctx.restore();
  }

  // Body segments, tapered from neck to tail and drawn tail-first.
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const divisor = Math.max(1, count - 1);
  for (let i = count - 1; i >= 1; i -= 1) {
    const progress = i / divisor;
    const colorIndex = Math.min(
      SNAKE_PALETTE.length - 1,
      Math.round(progress * (SNAKE_PALETTE.length - 1)),
    );
    ctx.strokeStyle = SNAKE_PALETTE[colorIndex];
    ctx.lineWidth = cell * (0.8 - 0.27 * progress);
    ctx.beginPath();
    ctx.moveTo(positions[i].x, positions[i].y);
    ctx.lineTo(positions[i - 1].x, positions[i - 1].y);
    ctx.stroke();
  }
  ctx.restore();

  // Head.
  const head = positions[0];
  let dirX = 0;
  let dirY = 0;
  if (count > 1) {
    dirX = positions[0].x - positions[1].x;
    dirY = positions[0].y - positions[1].y;
  }
  const dirLength = Math.hypot(dirX, dirY);
  if (dirLength > 0.001) {
    dirX /= dirLength;
    dirY /= dirLength;
  } else {
    const heading = DIRECTIONS[game.direction];
    dirX = heading.x;
    dirY = heading.y;
  }
  const angle = Math.atan2(dirY, dirX);
  const size = cell * 0.92;
  const half = size / 2;
  const radius = cell * 0.31;

  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(angle);

  ctx.shadowColor = 'rgba(217, 244, 92, 0.46)';
  ctx.shadowBlur = cell * 0.55;
  ctx.shadowOffsetY = cell * 0.1;
  const headGradient = ctx.createLinearGradient(-half, -half, half, half);
  headGradient.addColorStop(0, '#F5FF9F');
  headGradient.addColorStop(0.5, '#E3FE62');
  headGradient.addColorStop(1, '#C5EB46');
  ctx.fillStyle = headGradient;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(-half, -half, size, size, radius);
  } else {
    ctx.rect(-half, -half, size, size);
  }
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  const eyeX = size * 0.19;
  const eyeY = size * 0.215;
  const eyeR = cell * 0.112;

  if (game.status === 'over') {
    ctx.strokeStyle = '#14241C';
    ctx.lineWidth = Math.max(1.5, cell * 0.07);
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const cx = eyeX;
      const cy = side * eyeY;
      const r = eyeR * 0.86;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r);
      ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r);
      ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
    }
  } else {
    for (const side of [-1, 1]) {
      const cy = side * eyeY;
      ctx.fillStyle = '#FFFDF3';
      ctx.beginPath();
      ctx.arc(eyeX, cy, eyeR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#14241C';
      ctx.beginPath();
      ctx.arc(eyeX + eyeR * 0.34, cy, eyeR * 0.53, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.beginPath();
      ctx.arc(
        eyeX + eyeR * 0.52,
        cy - eyeR * 0.24,
        Math.max(0.7, eyeR * 0.2),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawFood() {
  if (!game.food) return;
  const { cell } = view;
  const calm = reduceMotion.matches;
  const pulse = calm ? 1 : 1 + Math.sin(visualTime / 185) * 0.045;
  const x = (game.food.x + 0.5) * cell;
  const y = (game.food.y + 0.5) * cell;
  const r = cell * 0.3 * pulse;

  ctx.save();
  ctx.shadowColor = 'rgba(255, 107, 87, 0.6)';
  ctx.shadowBlur = cell * 0.85;
  const gradient = ctx.createRadialGradient(
    x - r * 0.36,
    y - r * 0.38,
    r * 0.05,
    x,
    y,
    r * 1.03,
  );
  gradient.addColorStop(0, '#FFC3A9');
  gradient.addColorStop(0.42, '#FF7C5E');
  gradient.addColorStop(1, '#E8403D');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y + cell * 0.035, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = '#3F7C4B';
  ctx.lineWidth = Math.max(1.5, cell * 0.065);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.72 + cell * 0.035);
  ctx.quadraticCurveTo(x + r * 0.02, y - r * 1.04, x + r * 0.22, y - r * 1.08);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(x + r * 0.32, y - r * 0.74 + cell * 0.035);
  ctx.rotate(-0.5 + (calm ? 0 : Math.sin(visualTime / 380) * 0.12));
  ctx.fillStyle = '#9BE26A';
  ctx.beginPath();
  ctx.ellipse(r * 0.16, 0, r * 0.46, r * 0.21, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.beginPath();
  ctx.ellipse(
    x - r * 0.34,
    y - r * 0.18 + cell * 0.035,
    r * 0.19,
    r * 0.1,
    -0.65,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.restore();
}

function spawnBurst(cellX, cellY, { count = 12, power = 1 } = {}) {
  const { cell, size } = view;
  if (!size) return;

  const x = (cellX + 0.5) * cell;
  const y = (cellY + 0.5) * cell;
  const total = reduceMotion.matches ? Math.max(3, Math.round(count * 0.35)) : count;

  for (let i = 0; i < total; i += 1) {
    const angle = (Math.PI * 2 * i) / total + (Math.random() - 0.5) * 0.9;
    const speed = cell * (4.2 + Math.random() * 4.6) * power;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - cell * 1.6 * power,
      radius: cell * (0.065 + Math.random() * 0.075),
      color: PARTICLE_COLORS[i % PARTICLE_COLORS.length],
      life: 0,
      maxLife: 0.42 + Math.random() * 0.3,
    });
  }
}

function spawnPopup(cellX, cellY, text) {
  const { cell, size } = view;
  if (!size) return;
  popups.push({
    x: (cellX + 0.5) * cell,
    y: (cellY + 0.28) * cell,
    text,
    life: 0,
    maxLife: 0.8,
  });
}

function updateEffects(dt) {
  if (!dt) return;

  if (particles.length > 0) {
    const drag = Math.exp(-2.7 * dt);
    for (const particle of particles) {
      particle.vx *= drag;
      particle.vy *= drag;
      particle.vy += 160 * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.life += dt;
    }
    particles = particles.filter((particle) => particle.life < particle.maxLife);
  }

  if (popups.length > 0) {
    for (const popup of popups) popup.life += dt;
    popups = popups.filter((popup) => popup.life < popup.maxLife);
  }
}

function drawParticles() {
  for (const particle of particles) {
    const remaining = 1 - particle.life / particle.maxLife;
    if (remaining <= 0) continue;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, remaining));
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(
      particle.x,
      particle.y,
      particle.radius * (0.55 + remaining * 0.45),
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();
  }
}

function drawPopups() {
  const { cell } = view;
  for (const popup of popups) {
    const progress = popup.life / popup.maxLife;
    const alpha = progress < 0.55 ? 1 : Math.max(0, 1 - (progress - 0.55) / 0.45);
    const rise = (1 - (1 - progress) * (1 - progress)) * cell * 1.25;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `500 ${Math.max(12, Math.round(cell * 0.72))}px "DM Mono", ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, cell * 0.22);
    ctx.strokeStyle = 'rgba(5, 22, 15, 0.82)';
    ctx.strokeText(popup.text, popup.x, popup.y - rise);
    ctx.fillStyle = '#E7FF63';
    ctx.fillText(popup.text, popup.x, popup.y - rise);
    ctx.restore();
  }
}

function render() {
  const { size, dpr } = view;
  if (!size) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(boardBg, 0, 0, size, size);
  drawFood();
  drawSnake(getInterpolation());
  drawParticles();
  drawPopups();
}

/* ---------- Game loop ---------- */

function flashStage(kind) {
  window.clearTimeout(stageEffectTimer);
  dom.stage.classList.remove('is-shaking', 'is-crashed', 'is-won');
  if (reduceMotion.matches) return;

  void dom.stage.offsetWidth;
  dom.stage.classList.add(kind === 'won' ? 'is-won' : 'is-crashed');
  if (kind === 'crashed') dom.stage.classList.add('is-shaking');
  stageEffectTimer = window.setTimeout(() => {
    dom.stage.classList.remove('is-shaking', 'is-crashed', 'is-won');
  }, 680);
}

function finishRun(won) {
  tickElapsed = 0;
  const head = game.snake[0];

  if (won) {
    sfx.win();
    flashStage('won');
    if (!reduceMotion.matches) {
      for (let i = 0; i < 5; i += 1) {
        const offsetX = ((i % 3) - 1) * 4;
        const offsetY = (Math.floor(i / 3) - 0.5) * 4;
        spawnBurst(
          Math.max(0, Math.min(COLS - 1, head.x + offsetX)),
          Math.max(0, Math.min(ROWS - 1, head.y + offsetY)),
          { count: 14, power: 1.35 },
        );
      }
    }
    announce(`Board cleared! Perfect game with ${game.score} points.`);
  } else {
    sfx.over();
    flashStage('crashed');
    const recordNote = newBestThisRun && game.score > 0 ? ' That is a new best!' : '';
    announce(`Game over. You scored ${game.score} points.${recordNote}`);
  }

  syncUI();
  focusStage();
}

function performStep() {
  prevSnake = cloneSnake(game.snake);
  const previousLevel = game.level;
  const result = game.step();

  if (result.event === 'eat' || result.event === 'won') {
    const target = result.eatenFood;
    spawnBurst(target.x, target.y, {
      count: result.event === 'won' ? 22 : 12,
      power: result.event === 'won' ? 1.2 : 1,
    });
    spawnPopup(target.x, target.y, `+${POINTS_PER_BERRY}`);

    let bestBumped = false;
    if (game.score > best) {
      best = game.score;
      writeStorage(STORAGE_KEYS.best, best);
      newBestThisRun = true;
      bestBumped = true;
    }

    updateStats({ bumpScore: true, bumpBest: bestBumped });
    sfx.eat(game.level);
    if (game.level > previousLevel) sfx.levelUp();
  }

  if (result.event === 'over') {
    finishRun(false);
  } else if (result.event === 'won') {
    finishRun(true);
  }
}

function frame(now) {
  const elapsed = now - lastFrameTime;
  const deltaMs = Math.min(Math.max(elapsed, 0), 100);
  lastFrameTime = now;
  visualTime += deltaMs;

  if (game.status === 'playing') {
    tickElapsed += deltaMs;
    while (game.status === 'playing' && tickElapsed >= game.tickMs) {
      const interval = game.tickMs;
      tickElapsed -= interval;
      performStep();
    }
    if (game.status !== 'playing') tickElapsed = 0;
  }

  updateEffects(deltaMs / 1000);
  render();
  window.requestAnimationFrame(frame);
}

/* ---------- Input ---------- */

const KEY_TO_DIRECTION = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
};

window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;

  const target = event.target;
  if (
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable="true"]')
  ) {
    return;
  }

  const key = event.key.toLowerCase();
  const interactive =
    target instanceof Element &&
    Boolean(target.closest('button, a, summary, [role="button"]'));

  const direction = KEY_TO_DIRECTION[key];
  if (direction) {
    event.preventDefault();
    if (!event.repeat) {
      handleDirection(direction);
      if (game.status === 'playing' && document.activeElement !== dom.stage) {
        focusStage();
      }
    }
    return;
  }

  if (key === ' ' || key === 'spacebar' || event.code === 'Space') {
    if (interactive) return;
    event.preventDefault();
    if (!event.repeat) handlePrimaryAction();
    return;
  }

  if (key === 'enter') {
    if (interactive) return;
    if (game.status !== 'playing') {
      event.preventDefault();
      if (!event.repeat) handlePrimaryAction();
    }
    return;
  }

  if (key === 'p') {
    event.preventDefault();
    if (event.repeat) return;
    if (game.status === 'playing') pauseGame();
    else if (game.status === 'paused') resumeGame();
    return;
  }

  if (key === 'n') {
    event.preventDefault();
    if (!event.repeat) beginNewGame();
    return;
  }

  if (key === 'm') {
    event.preventDefault();
    if (!event.repeat) toggleSound();
  }
});

dom.overlayBtn.addEventListener('click', handleOverlayAction);
dom.newBtn.addEventListener('click', beginNewGame);

dom.pauseBtn.addEventListener('click', () => {
  if (game.status === 'playing') pauseGame();
  else if (game.status === 'paused') resumeGame();
});

dom.soundBtn.addEventListener('click', (event) => {
  toggleSound();
  if (event.detail > 0) focusStage();
});

const padButtons = Array.from(document.querySelectorAll('.pad-btn'));
padButtons.forEach((button) => {
  const direction = button.dataset.dir;

  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    button.classList.add('is-pressed');
    window.setTimeout(() => button.classList.remove('is-pressed'), 120);
    handleDirection(direction);
  });

  // Keyboard activation (Enter/Space on a focused pad button) has detail 0.
  button.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    button.classList.add('is-pressed');
    window.setTimeout(() => button.classList.remove('is-pressed'), 120);
    handleDirection(direction);
  });
});

dom.stage.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse') return;
  if (game.status !== 'playing') return;
  if (event.target instanceof Element && event.target.closest('button')) return;

  swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
  try {
    dom.stage.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is a convenience, not a requirement.
  }
});

dom.stage.addEventListener('pointermove', (event) => {
  if (!swipe || event.pointerId !== swipe.id) return;

  const dx = event.clientX - swipe.x;
  const dy = event.clientY - swipe.y;
  const threshold = Math.max(14, view.cell * 0.55);
  if (Math.hypot(dx, dy) < threshold) return;

  if (Math.abs(dx) > Math.abs(dy)) handleDirection(dx > 0 ? 'right' : 'left');
  else handleDirection(dy > 0 ? 'down' : 'up');

  swipe = { id: swipe.id, x: event.clientX, y: event.clientY };
});

function endSwipe(event) {
  if (swipe && event.pointerId === swipe.id) swipe = null;
}
dom.stage.addEventListener('pointerup', endSwipe);
dom.stage.addEventListener('pointercancel', endSwipe);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) autoPause();
});
window.addEventListener('blur', autoPause);

/* ---------- Boot ---------- */

if ('ResizeObserver' in window) {
  const resizeObserver = new ResizeObserver(resizeCanvas);
  resizeObserver.observe(dom.stage);
}
window.addEventListener('resize', resizeCanvas);

updateSoundUI();
resizeCanvas();
syncUI();
lastFrameTime = performance.now();
window.requestAnimationFrame(frame);

// A tiny read-only handle for poking at the game from the console when debugging.
if (new URLSearchParams(window.location.search).has('debug')) {
  window.__snake = game;
}
