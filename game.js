'use strict';

// =============================================================================
// CONSTANTS
// =============================================================================
const BOARD_W        = 10;
const BOARD_H        = 20;
const CELL           = 30;          // px per cell
const BASE_INTERVAL  = 800;         // ms between auto-drops
const MIN_INTERVAL   = 120;         // fastest possible
const MAX_INTERVAL   = 2000;        // slowest possible
const FOCUS_DURATION = 5000;        // ms Focus Mode lasts
const FOCUS_FACTOR   = 3;           // Focus Mode slows fall by this factor
const BLITZ_DURATION = 120;         // seconds for Blitz mode
const MAX_COMBO      = 8.0;

const SCORE_BASE    = 10;
const SCORE_PERFECT = 20;
const SCORE_EDGE    = 15;

const MODES = { NORMAL: 'normal', ZEN: 'zen', BLITZ: 'blitz' };

// =============================================================================
// PIECE DEFINITIONS  (shapes are row-major 2-D arrays)
// =============================================================================
const PIECE_DEFS = [
  { id: 'I',  shape: [[1,1,1,1]],           color: '#00FFFF' },
  { id: 'O',  shape: [[1,1],[1,1]],          color: '#FFD700' },
  { id: 'T',  shape: [[0,1,0],[1,1,1]],      color: '#9B59B6' },
  { id: 'S',  shape: [[0,1,1],[1,1,0]],      color: '#2ECC71' },
  { id: 'Z',  shape: [[1,1,0],[0,1,1]],      color: '#E74C3C' },
  { id: 'L',  shape: [[1,0],[1,0],[1,1]],    color: '#E67E22' },
  { id: 'J',  shape: [[0,1],[0,1],[1,1]],    color: '#3498DB' },
  { id: '1',  shape: [[1]],                  color: '#ECF0F1' },
  { id: 'DH', shape: [[1,1]],                color: '#FF69B4' },
  { id: 'TH', shape: [[1,1,1]],              color: '#F0E68C' },
];

// =============================================================================
// GAME STATE
// =============================================================================
let board            = [];
let currentPiece     = null;
let nextPieceDef     = null;
let score            = 0;
let combo            = 1.0;
let totalPlacements  = 0;
let perfectTotal     = 0;
let consecutivePerfs = 0;
let fallInterval     = BASE_INTERVAL;
let lastFallTime     = 0;
let lastTimestamp    = 0;
let gameState        = 'menu';   // 'menu' | 'playing' | 'paused' | 'gameover'
let gameMode         = MODES.NORMAL;
let focusActive      = false;
let focusEndTime     = 0;
let blitzEndTime     = 0;
let blitzLeft        = BLITZ_DURATION;
let feedbackTimer    = null;
let rafId            = null;

// =============================================================================
// CANVAS
// =============================================================================
const boardCanvas = document.getElementById('board-canvas');
const boardCtx    = boardCanvas.getContext('2d');
const nextCanvas  = document.getElementById('next-canvas');
const nextCtx     = nextCanvas.getContext('2d');

// =============================================================================
// BOARD
// =============================================================================
function createBoard() {
  board = Array.from({ length: BOARD_H }, () => Array(BOARD_W).fill(null));
}

function isValid(shape, x, y) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const bx = x + c, by = y + r;
      if (bx < 0 || bx >= BOARD_W)   return false;
      if (by >= BOARD_H)             return false;
      if (by >= 0 && board[by][bx])  return false;
    }
  }
  return true;
}

// =============================================================================
// PIECE HELPERS
// =============================================================================
function makePiece(def) {
  const shape = def.shape.map(r => [...r]);
  const x = Math.floor((BOARD_W - shape[0].length) / 2);
  return { shape, x, y: 0, color: def.color, id: def.id };
}

function randomDef() {
  return PIECE_DEFS[Math.floor(Math.random() * PIECE_DEFS.length)];
}

function spawnPiece() {
  const def    = nextPieceDef || randomDef();
  nextPieceDef = randomDef();
  currentPiece = makePiece(def);

  if (!isValid(currentPiece.shape, currentPiece.x, currentPiece.y)) {
    endGame();
    return;
  }
  renderNextPiece();
}

function rotateMatrix(m) {
  const rows = m.length, cols = m[0].length;
  const out = Array.from({ length: cols }, () => Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      out[c][rows - 1 - r] = m[r][c];
  return out;
}

function rotatePiece() {
  if (!currentPiece) return;
  const rotated = rotateMatrix(currentPiece.shape);
  for (const kick of [0, 1, -1, 2, -2]) {
    if (isValid(rotated, currentPiece.x + kick, currentPiece.y)) {
      currentPiece.shape = rotated;
      currentPiece.x    += kick;
      return;
    }
  }
}

function movePiece(dx) {
  if (!currentPiece) return;
  if (isValid(currentPiece.shape, currentPiece.x + dx, currentPiece.y))
    currentPiece.x += dx;
}

function softDrop() {
  if (!currentPiece) return;
  if (isValid(currentPiece.shape, currentPiece.x, currentPiece.y + 1))
    currentPiece.y++;
  else
    lockPiece();
}

function hardDrop() {
  if (!currentPiece) return;
  while (isValid(currentPiece.shape, currentPiece.x, currentPiece.y + 1))
    currentPiece.y++;
  lockPiece();
}

function ghostY() {
  if (!currentPiece) return 0;
  let gy = currentPiece.y;
  while (isValid(currentPiece.shape, currentPiece.x, gy + 1)) gy++;
  return gy;
}

// =============================================================================
// PLACEMENT EVALUATION
// =============================================================================

/** Perfect placement: every bottommost cell of the piece is directly supported. */
function checkPerfect() {
  const { shape, x, y } = currentPiece;
  const colBottom = {};           // boardX -> bottommost boardY in piece

  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const bx = x + c, by = y + r;
      if (!(bx in colBottom) || by > colBottom[bx]) colBottom[bx] = by;
    }
  }

  for (const [bxStr, by] of Object.entries(colBottom)) {
    const below = by + 1;
    if (below < BOARD_H && !board[below][+bxStr]) return false;
    // below >= BOARD_H  →  resting on the floor – counts as perfect
  }
  return true;
}

/** Edge bonus: piece occupies column 0 or column BOARD_W-1. */
function checkEdge() {
  const { shape, x } = currentPiece;
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      if (shape[r][c] && (x + c === 0 || x + c === BOARD_W - 1))
        return true;
  return false;
}

function evaluatePlacement() {
  const perfect = checkPerfect();
  const edge    = checkEdge();

  let pts      = SCORE_BASE;
  let feedback = '';

  if (perfect) {
    pts += SCORE_PERFECT;
    consecutivePerfs++;
    perfectTotal++;
    combo = Math.min(combo + 0.5, MAX_COMBO);
    feedback += 'PERFECT';

    if (gameMode !== MODES.ZEN)
      fallInterval = Math.min(fallInterval * 1.05, MAX_INTERVAL);

    if (consecutivePerfs >= 5 && !focusActive) {
      activateFocus();
      consecutivePerfs = 0;
    }
  } else {
    consecutivePerfs = 0;
    combo = 1.0;

    if (gameMode !== MODES.ZEN)
      fallInterval = Math.max(fallInterval * 0.95, MIN_INTERVAL);
  }

  if (edge) {
    pts += SCORE_EDGE;
    feedback += (feedback ? ' + EDGE' : 'EDGE');
  }

  const earned = Math.round(pts * combo);
  score += earned;
  totalPlacements++;

  if (feedback) showFeedback(`${feedback}  +${earned}`, perfect ? '#00FF88' : '#FFD700');
  updateUI();
}

// =============================================================================
// LOCK PIECE  (evaluate → write to board → spawn next)
// =============================================================================
function lockPiece() {
  if (!currentPiece) return;
  evaluatePlacement();          // check against board BEFORE writing

  const { shape, x, y, color } = currentPiece;
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      if (shape[r][c]) {
        const by = y + r;
        if (by >= 0 && by < BOARD_H) board[by][x + c] = color;
      }

  spawnPiece();
}

// =============================================================================
// FOCUS MODE
// =============================================================================
function activateFocus() {
  focusActive  = true;
  focusEndTime = performance.now() + FOCUS_DURATION;
  document.getElementById('focus-section').style.display = 'block';
}

function tickFocus(now) {
  if (focusActive && now >= focusEndTime) {
    focusActive = false;
    document.getElementById('focus-section').style.display = 'none';
  }
}

function effectiveInterval() {
  return focusActive ? fallInterval * FOCUS_FACTOR : fallInterval;
}

// =============================================================================
// GAME FLOW
// =============================================================================
function startGame(mode) {
  gameMode         = mode;
  score            = 0;
  combo            = 1.0;
  totalPlacements  = 0;
  perfectTotal     = 0;
  consecutivePerfs = 0;
  fallInterval     = BASE_INTERVAL;
  focusActive      = false;

  createBoard();

  document.getElementById('focus-section').style.display = 'none';
  document.getElementById('mode-display').textContent = mode.toUpperCase();

  if (mode === MODES.BLITZ) {
    blitzLeft    = BLITZ_DURATION;
    blitzEndTime = performance.now() + BLITZ_DURATION * 1000;
    document.getElementById('blitz-section').style.display = 'block';
  } else {
    document.getElementById('blitz-section').style.display = 'none';
  }

  nextPieceDef = randomDef();
  spawnPiece();

  hideOverlay();
  gameState    = 'playing';
  lastFallTime = performance.now();
  lastTimestamp = performance.now();

  if (rafId) cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(gameLoop);
  updateUI();
}

function endGame() {
  gameState = 'gameover';
  document.getElementById('focus-section').style.display = 'none';

  const pct = totalPlacements > 0
    ? Math.round((perfectTotal / totalPlacements) * 100)
    : 0;

  document.getElementById('final-stats').innerHTML =
    `Score: <strong>${score.toLocaleString()}</strong><br>` +
    `Perfect: ${perfectTotal} / ${totalPlacements} (${pct}%)<br>` +
    `Max Combo: ×${combo.toFixed(1)}`;

  showScreen('gameover-screen');
  showOverlay();
}

function togglePause() {
  if (gameState === 'playing') {
    gameState = 'paused';
    showScreen('pause-screen');
    showOverlay();
  } else if (gameState === 'paused') {
    gameState = 'playing';
    hideOverlay();
    const now    = performance.now();
    lastFallTime  = now;
    lastTimestamp = now;
    if (gameMode === MODES.BLITZ) blitzEndTime = now + blitzLeft * 1000;
    rafId = requestAnimationFrame(gameLoop);
  }
}

// =============================================================================
// GAME LOOP
// =============================================================================
function gameLoop(ts) {
  if (gameState !== 'playing') return;

  lastTimestamp = ts;
  tickFocus(ts);

  if (gameMode === MODES.BLITZ) {
    blitzLeft = Math.max(0, (blitzEndTime - ts) / 1000);
    renderBlitzTimer();
    if (blitzLeft <= 0) { endGame(); return; }
  }

  if (ts - lastFallTime >= effectiveInterval()) {
    lastFallTime = ts;
    if (currentPiece) {
      if (isValid(currentPiece.shape, currentPiece.x, currentPiece.y + 1))
        currentPiece.y++;
      else
        lockPiece();
    }
  }

  renderBoard();
  rafId = requestAnimationFrame(gameLoop);
}

// =============================================================================
// RENDERING
// =============================================================================
function renderBoard() {
  // Background
  boardCtx.fillStyle = '#070714';
  boardCtx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);

  // Subtle grid
  boardCtx.strokeStyle = '#111128';
  boardCtx.lineWidth   = 0.5;
  for (let x = 0; x <= BOARD_W; x++) {
    boardCtx.beginPath();
    boardCtx.moveTo(x * CELL, 0);
    boardCtx.lineTo(x * CELL, BOARD_H * CELL);
    boardCtx.stroke();
  }
  for (let y = 0; y <= BOARD_H; y++) {
    boardCtx.beginPath();
    boardCtx.moveTo(0, y * CELL);
    boardCtx.lineTo(BOARD_W * CELL, y * CELL);
    boardCtx.stroke();
  }

  // Danger zone tint (top 4 rows)
  boardCtx.fillStyle = 'rgba(255, 60, 60, 0.06)';
  boardCtx.fillRect(0, 0, boardCanvas.width, 4 * CELL);

  // Locked cells
  for (let r = 0; r < BOARD_H; r++)
    for (let c = 0; c < BOARD_W; c++)
      if (board[r][c]) drawCell(boardCtx, c, r, board[r][c], 1);

  // Ghost piece
  if (currentPiece) {
    const gy = ghostY();
    drawShape(currentPiece.shape, currentPiece.x, gy, currentPiece.color, 0.2);
    drawShape(currentPiece.shape, currentPiece.x, currentPiece.y, currentPiece.color, 1);
  }

  // Focus Mode border
  if (focusActive) {
    boardCtx.strokeStyle = 'rgba(255, 215, 0, 0.5)';
    boardCtx.lineWidth   = 3;
    boardCtx.strokeRect(1, 1, boardCanvas.width - 2, boardCanvas.height - 2);
  }
}

function drawShape(shape, ox, oy, color, alpha) {
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      if (shape[r][c]) {
        const by = oy + r;
        if (by >= 0 && by < BOARD_H) drawCell(boardCtx, ox + c, by, color, alpha);
      }
}

function drawCell(ctx, col, row, color, alpha) {
  const x = col * CELL, y = row * CELL;
  const p = 1;

  ctx.globalAlpha = alpha;

  // Fill
  ctx.fillStyle = color;
  ctx.fillRect(x + p, y + p, CELL - p * 2, CELL - p * 2);

  // Inner highlight (top / left edge)
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(x + p, y + p, CELL - p * 2, 3);
  ctx.fillRect(x + p, y + p, 3, CELL - p * 2);

  // Inner shadow (bottom / right edge)
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x + p, y + CELL - p - 3, CELL - p * 2, 3);
  ctx.fillRect(x + CELL - p - 3, y + p, 3, CELL - p * 2);

  ctx.globalAlpha = 1;
}

function renderNextPiece() {
  nextCtx.fillStyle = '#070714';
  nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);

  if (!nextPieceDef) return;
  const { shape, color } = nextPieceDef;
  const cs = 24;
  const ox = Math.floor((nextCanvas.width  - shape[0].length * cs) / 2);
  const oy = Math.floor((nextCanvas.height - shape.length    * cs) / 2);

  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      if (shape[r][c]) {
        const x = ox + c * cs, y = oy + r * cs;
        nextCtx.fillStyle = color;
        nextCtx.fillRect(x + 1, y + 1, cs - 2, cs - 2);
        nextCtx.fillStyle = 'rgba(255,255,255,0.28)';
        nextCtx.fillRect(x + 1, y + 1, cs - 2, 3);
        nextCtx.fillRect(x + 1, y + 1, 3, cs - 2);
      }
}

// =============================================================================
// UI HELPERS
// =============================================================================
function updateUI() {
  document.getElementById('score-display').textContent   = score.toLocaleString();
  document.getElementById('combo-display').textContent   = `×${combo.toFixed(1)}`;
  document.getElementById('perfect-display').textContent = perfectTotal;
  const speedMult = (BASE_INTERVAL / fallInterval).toFixed(1);
  document.getElementById('speed-display').textContent   = `${speedMult}×`;
}

function renderBlitzTimer() {
  const m = Math.floor(blitzLeft / 60);
  const s = Math.floor(blitzLeft % 60);
  document.getElementById('timer-display').textContent =
    `${m}:${String(s).padStart(2, '0')}`;
}

function showFeedback(msg, color) {
  const el = document.getElementById('feedback-popup');
  el.textContent    = msg;
  el.style.color    = color || '#FFD700';
  el.style.opacity  = '1';
  if (feedbackTimer) clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { el.style.opacity = '0'; }, 900);
}

function showOverlay() {
  document.getElementById('overlay').classList.add('active');
}

function hideOverlay() {
  document.getElementById('overlay').classList.remove('active');
}

function showScreen(id) {
  ['menu-screen', 'pause-screen', 'gameover-screen'].forEach(s => {
    document.getElementById(s).style.display = 'none';
  });
  document.getElementById(id).style.display = 'flex';
}

// =============================================================================
// INPUT
// =============================================================================
document.addEventListener('keydown', e => {
  if (e.key === 'p' || e.key === 'P') {
    if (gameState === 'playing' || gameState === 'paused') togglePause();
    return;
  }
  if (gameState !== 'playing') return;

  switch (e.key) {
    case 'ArrowLeft':  e.preventDefault(); movePiece(-1); break;
    case 'ArrowRight': e.preventDefault(); movePiece(1);  break;
    case 'ArrowUp':    e.preventDefault(); rotatePiece(); break;
    case 'ArrowDown':  e.preventDefault(); softDrop();    break;
    case ' ':          e.preventDefault(); hardDrop();    break;
  }
});

// =============================================================================
// BUTTON HANDLERS
// =============================================================================
document.querySelectorAll('.mode-btn').forEach(btn =>
  btn.addEventListener('click', () => startGame(btn.dataset.mode))
);

document.getElementById('restart-btn').addEventListener('click', () => startGame(gameMode));

document.getElementById('menu-btn').addEventListener('click', () => {
  gameState = 'menu';
  if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  showScreen('menu-screen');
  showOverlay();
});

// =============================================================================
// INIT
// =============================================================================
boardCtx.fillStyle = '#070714';
boardCtx.fillRect(0, 0, boardCanvas.width, boardCanvas.height);
nextCtx.fillStyle  = '#070714';
nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);

showScreen('menu-screen');
showOverlay();
