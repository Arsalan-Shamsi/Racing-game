"use strict";

/* ============================================================
   Cops & Robbers — top-down chase game
   - Player chooses Cop (catch the robber) or Robber (survive 5 min)
   - The other character is controlled by a simple chase/flee AI
   ============================================================ */

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const W = canvas.width;
const H = canvas.height;

// ---- Tunable constants -------------------------------------------------
const SURVIVE_TIME = 5 * 60; // seconds the robber must survive
const CATCH_DISTANCE = 22;   // how close the cop must get to catch
const PLAYER_SPEED = 200;    // px / second
const TILE = 30;

// AI speed factors relative to the player, per difficulty.
const DIFFICULTY = {
  easy:   { copSpeed: 0.82, robberSpeed: 0.88, vision: 220 },
  normal: { copSpeed: 0.94, robberSpeed: 0.96, vision: 320 },
  hard:   { copSpeed: 1.04, robberSpeed: 1.02, vision: 9999 },
};

// ---- Game state --------------------------------------------------------
let state = {
  running: false,
  role: "cop",          // the role the human plays
  difficulty: "normal",
  timeLeft: SURVIVE_TIME,
  cop: null,
  robber: null,
  walls: [],
  keys: {},
  lastTime: 0,
  spawnProtect: 1.0,    // seconds before catching counts (fairer start)
};

// ---- Level: walls as rectangles ---------------------------------------
// A simple arena with interior obstacles to make chasing interesting.
function buildWalls() {
  const t = 16; // wall thickness for borders
  const walls = [
    // outer borders
    { x: 0, y: 0, w: W, h: t },
    { x: 0, y: H - t, w: W, h: t },
    { x: 0, y: 0, w: t, h: H },
    { x: W - t, y: 0, w: t, h: H },
    // interior obstacles
    { x: 150, y: 110, w: 200, h: 22 },
    { x: 150, y: 110, w: 22, h: 150 },
    { x: 560, y: 90, w: 22, h: 200 },
    { x: 560, y: 90, w: 190, h: 22 },
    { x: 330, y: 320, w: 240, h: 22 },
    { x: 120, y: 420, w: 22, h: 120 },
    { x: 120, y: 420, w: 180, h: 22 },
    { x: 700, y: 380, w: 22, h: 170 },
    { x: 580, y: 528, w: 142, h: 22 },
    { x: 410, y: 150, w: 22, h: 110 },
  ];
  return walls;
}

// ---- Geometry helpers --------------------------------------------------
function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function collidesWalls(x, y, r) {
  for (const wall of state.walls) {
    if (rectsOverlap(x - r, y - r, r * 2, r * 2, wall.x, wall.y, wall.w, wall.h)) {
      return true;
    }
  }
  return false;
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Move an entity by (dx, dy), sliding along walls instead of stopping dead.
function moveEntity(e, dx, dy) {
  if (!collidesWalls(e.x + dx, e.y, e.r)) e.x += dx;
  if (!collidesWalls(e.x, e.y + dy, e.r)) e.y += dy;
  // clamp inside canvas as a safety net
  e.x = Math.max(e.r, Math.min(W - e.r, e.x));
  e.y = Math.max(e.r, Math.min(H - e.r, e.y));
}

// Pick a spawn point that isn't inside a wall.
function findSpawn(preferX, preferY) {
  for (let i = 0; i < 400; i++) {
    const x = i === 0 ? preferX : 40 + Math.random() * (W - 80);
    const y = i === 0 ? preferY : 40 + Math.random() * (H - 80);
    if (!collidesWalls(x, y, 14)) return { x, y };
  }
  return { x: preferX, y: preferY };
}

// ---- Setup a new round -------------------------------------------------
function startGame(role, difficulty) {
  state.walls = buildWalls();
  state.role = role;
  state.difficulty = difficulty;
  state.timeLeft = SURVIVE_TIME;
  state.spawnProtect = 1.0;

  const copSpawn = findSpawn(60, 60);
  const robberSpawn = findSpawn(W - 60, H - 60);

  state.cop = { x: copSpawn.x, y: copSpawn.y, r: 12, color: "#4f9dff", emoji: "👮" };
  state.robber = { x: robberSpawn.x, y: robberSpawn.y, r: 12, color: "#ff5d5d", emoji: "🦹" };

  state.keys = {};
  state.running = true;
  state.lastTime = performance.now();

  hide("menu");
  hide("result");
  requestAnimationFrame(loop);
}

// ---- Input -------------------------------------------------------------
window.addEventListener("keydown", (e) => {
  state.keys[e.key.toLowerCase()] = true;
  if (["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(e.key.toLowerCase())) {
    e.preventDefault();
  }
});
window.addEventListener("keyup", (e) => {
  state.keys[e.key.toLowerCase()] = false;
});

function playerInput() {
  let dx = 0, dy = 0;
  const k = state.keys;
  if (k["w"] || k["arrowup"]) dy -= 1;
  if (k["s"] || k["arrowdown"]) dy += 1;
  if (k["a"] || k["arrowleft"]) dx -= 1;
  if (k["d"] || k["arrowright"]) dx += 1;
  // normalize diagonal movement
  if (dx !== 0 && dy !== 0) {
    const inv = 1 / Math.sqrt(2);
    dx *= inv; dy *= inv;
  }
  return { dx, dy };
}

// ---- AI ----------------------------------------------------------------
// The AI either chases (cop) or flees (robber). It uses a steering vector
// toward/away from the player, with small obstacle avoidance by sampling
// alternative directions when blocked.
function aiMove(ai, target, dt, mode, cfg) {
  const speed = PLAYER_SPEED * (mode === "chase" ? cfg.copSpeed : cfg.robberSpeed) * dt;
  const seeing = dist(ai, target) <= cfg.vision;

  let dirX, dirY;
  if (mode === "chase") {
    dirX = target.x - ai.x;
    dirY = target.y - ai.y;
  } else {
    dirX = ai.x - target.x;
    dirY = ai.y - target.y;
  }

  // If fleeing and far away, add some wandering so it doesn't hug a corner.
  const len = Math.hypot(dirX, dirY) || 1;
  dirX /= len; dirY /= len;

  if (!seeing || (mode === "flee" && len > cfg.vision)) {
    // wander: drift current heading
    ai._wander = (ai._wander || 0) + (Math.random() - 0.5) * 0.6;
    dirX = Math.cos(ai._wander);
    dirY = Math.sin(ai._wander);
  }

  // Try the preferred direction; if blocked, sample rotations to slide around walls.
  const candidates = [0, 0.4, -0.4, 0.9, -0.9, 1.6, -1.6, 2.4, -2.4, Math.PI];
  const baseAngle = Math.atan2(dirY, dirX);
  for (const off of candidates) {
    const a = baseAngle + off;
    const nx = Math.cos(a) * speed;
    const ny = Math.sin(a) * speed;
    if (!collidesWalls(ai.x + nx, ai.y + ny, ai.r)) {
      moveEntity(ai, nx, ny);
      return;
    }
  }
}

// ---- Main loop ---------------------------------------------------------
function loop(now) {
  if (!state.running) return;
  const dt = Math.min(0.05, (now - state.lastTime) / 1000);
  state.lastTime = now;

  update(dt);
  render();

  if (state.running) requestAnimationFrame(loop);
}

function update(dt) {
  const cfg = DIFFICULTY[state.difficulty];
  state.spawnProtect = Math.max(0, state.spawnProtect - dt);

  const player = state.role === "cop" ? state.cop : state.robber;
  const ai = state.role === "cop" ? state.robber : state.cop;

  // Player movement
  const { dx, dy } = playerInput();
  if (dx !== 0 || dy !== 0) {
    moveEntity(player, dx * PLAYER_SPEED * dt, dy * PLAYER_SPEED * dt);
  }

  // AI movement: cop chases, robber flees
  if (state.role === "cop") {
    aiMove(state.robber, state.cop, dt, "flee", cfg);
  } else {
    aiMove(state.cop, state.robber, dt, "chase", cfg);
  }

  // Timer
  state.timeLeft -= dt;

  // Win / lose checks
  const caught = dist(state.cop, state.robber) <= CATCH_DISTANCE && state.spawnProtect <= 0;
  if (caught) {
    endGame(state.role === "cop" ? "win" : "lose", "caught");
    return;
  }
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    endGame(state.role === "robber" ? "win" : "lose", "time");
  }
}

// ---- Rendering ---------------------------------------------------------
function render() {
  ctx.clearRect(0, 0, W, H);

  // floor grid
  ctx.fillStyle = "#1b2230";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(255,255,255,0.03)";
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += TILE) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  }
  for (let y = 0; y < H; y += TILE) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // walls
  ctx.fillStyle = "#39424f";
  for (const wall of state.walls) {
    ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
  }

  drawEntity(state.cop);
  drawEntity(state.robber);

  drawHUD();
}

function drawEntity(e) {
  // glow
  ctx.beginPath();
  ctx.arc(e.x, e.y, e.r + 6, 0, Math.PI * 2);
  ctx.fillStyle = e.color + "33";
  ctx.fill();
  // body
  ctx.beginPath();
  ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
  ctx.fillStyle = e.color;
  ctx.fill();
  // emoji
  ctx.font = "18px serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(e.emoji, e.x, e.y + 1);
}

function drawHUD() {
  const mins = Math.floor(state.timeLeft / 60);
  const secs = Math.floor(state.timeLeft % 60);
  const timeStr = `${mins}:${secs.toString().padStart(2, "0")}`;

  // timer pill
  ctx.fillStyle = "rgba(8,11,16,0.7)";
  roundRect(W / 2 - 70, 14, 140, 40, 10);
  ctx.fill();
  ctx.fillStyle = state.timeLeft < 30 ? "#ff5d5d" : "#e6edf3";
  ctx.font = "bold 24px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(timeStr, W / 2, 36);

  // role label
  ctx.fillStyle = "rgba(8,11,16,0.7)";
  roundRect(14, 14, 190, 40, 10);
  ctx.fill();
  ctx.textAlign = "left";
  ctx.font = "14px sans-serif";
  const youAre = state.role === "cop" ? "👮 You: COP — catch them!" : "🦹 You: ROBBER — survive!";
  ctx.fillStyle = state.role === "cop" ? "#4f9dff" : "#ff5d5d";
  ctx.fillText(youAre, 26, 36);

  // distance bar (tension indicator)
  const d = dist(state.cop, state.robber);
  const proximity = Math.max(0, 1 - d / 300);
  if (proximity > 0.05) {
    ctx.fillStyle = `rgba(255,93,93,${proximity * 0.5})`;
    ctx.fillRect(0, 0, W, 6);
    ctx.fillRect(0, H - 6, W, 6);
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---- End game ----------------------------------------------------------
function endGame(outcome, reason) {
  state.running = false;
  const title = document.getElementById("result-title");
  const text = document.getElementById("result-text");

  if (outcome === "win") {
    title.textContent = "You Win! 🎉";
    title.className = "result-title win";
  } else {
    title.textContent = "You Lose 💀";
    title.className = "result-title lose";
  }

  let msg;
  if (reason === "caught" && state.role === "cop") {
    msg = "Nice work, officer — you caught the robber!";
  } else if (reason === "caught" && state.role === "robber") {
    msg = "The cop caught you. Better luck on the next getaway!";
  } else if (reason === "time" && state.role === "robber") {
    msg = "You stayed free for the full five minutes. Clean escape!";
  } else {
    msg = "Time ran out and the robber got away. They live to steal another day.";
  }
  text.textContent = msg;

  show("result");
}

// ---- UI wiring ---------------------------------------------------------
function show(id) { document.getElementById(id).classList.remove("hidden"); }
function hide(id) { document.getElementById(id).classList.add("hidden"); }

let chosenDifficulty = "normal";

document.querySelectorAll(".diff-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".diff-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    chosenDifficulty = btn.dataset.diff;
  });
});

document.querySelectorAll(".card").forEach((card) => {
  card.addEventListener("click", () => {
    startGame(card.dataset.role, chosenDifficulty);
  });
});

document.getElementById("play-again").addEventListener("click", () => {
  hide("result");
  show("menu");
});
