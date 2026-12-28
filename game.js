const {
  MAP,
  clamp,
  castRay,
  collides,
  hasLineOfSight,
  moveWithCollision,
  rayCircleIntersection,
} = globalThis.BAEngine;

const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d', { alpha: false });
const ui = {
  health: document.querySelector('#health'),
  healthBar: document.querySelector('#health-bar'),
  ammo: document.querySelector('#ammo'),
  wave: document.querySelector('#wave'),
  score: document.querySelector('#score'),
  combo: document.querySelector('#combo'),
  dash: document.querySelector('#dash'),
  announce: document.querySelector('#announce'),
  damageFlash: document.querySelector('#damage-flash'),
  hud: document.querySelector('#hud'),
  finalScore: document.querySelector('#final-score'),
  finalWave: document.querySelector('#final-wave'),
  finalKills: document.querySelector('#final-kills'),
  start: document.querySelector('#start'),
  resume: document.querySelector('#resume'),
  restart: document.querySelector('#restart'),
};
const overlays = {
  menu: document.querySelector('#menu'),
  pause: document.querySelector('#pause'),
  gameover: document.querySelector('#gameover'),
};
const keys = new Set();
const spriteCache = new Map();
const SPAWNS = [
  [13.5, 1.5],
  [13.5, 14.5],
  [1.5, 13.5],
  [7.5, 3.5],
  [7.5, 8.5],
  [12.5, 7.5],
  [3.5, 13.5],
  [12.5, 12.5],
];
const FOV_PLANE = 0.72;
const RELOAD_TIME = 1.1;
const MAX_PARTICLES = 420;
let width = 960;
let height = 540;
let zBuffer = new Float32Array(width);
let game;
let state = 'menu';
let lastTime = 0;
let audioContext = null;
let dragging = false;

function random(min, max) {
  return min + Math.random() * (max - min);
}

function initAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    return;
  }
  if (!audioContext) {
    audioContext = new AudioContextClass();
  }
  if (audioContext.state === 'suspended') {
    audioContext.resume();
  }
}

function tone(freq, endFreq, duration, type, volume, delay = 0) {
  if (!audioContext) {
    return;
  }
  const start = audioContext.currentTime + delay;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(Math.max(1, freq), start);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), start + duration);
  gain.gain.setValueAtTime(Math.max(0.0001, volume), start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

function noise(duration, volume, filterFreq) {
  if (!audioContext) {
    return;
  }
  const length = Math.floor(audioContext.sampleRate * duration);
  const buffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
  const data = buffer.getChannelData(0);
  for (let index = 0; index < length; index += 1) {
    data[index] = Math.random() * 2 - 1;
  }
  const source = audioContext.createBufferSource();
  const filter = audioContext.createBiquadFilter();
  const gain = audioContext.createGain();
  source.buffer = buffer;
  filter.type = 'lowpass';
  filter.frequency.value = filterFreq;
  gain.gain.setValueAtTime(volume, audioContext.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + duration);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(audioContext.destination);
  source.start();
}

function playShoot() {
  noise(0.08, 0.08, 1800);
  tone(140, 60, 0.09, 'sawtooth', 0.05);
}

function playHit() {
  tone(900, 1200, 0.05, 'sine', 0.03);
}

function playExplosion() {
  noise(0.3, 0.12, 500);
  tone(80, 30, 0.25, 'sawtooth', 0.06);
}

function playHurt() {
  tone(120, 70, 0.18, 'square', 0.05);
}

function playReload() {
  tone(300, 200, 0.05, 'square', 0.03);
  tone(500, 300, 0.05, 'square', 0.03, 0.25);
}

function playDash() {
  noise(0.18, 0.05, 900);
}

function playWave() {
  tone(220, 440, 0.15, 'square', 0.04);
  tone(440, 880, 0.2, 'square', 0.04, 0.15);
}

function playEnemyShoot() {
  tone(300, 120, 0.12, 'sawtooth', 0.025);
}

function playPickup() {
  tone(600, 900, 0.1, 'sine', 0.04);
}

function playEmpty() {
  tone(150, 100, 0.05, 'square', 0.02);
}

function freshGame() {
  return {
    player: {
      x: 1.5,
      y: 1.5,
      angle: 0,
      pitch: 0,
      health: 100,
      ammo: 24,
      magSize: 24,
      reload: 0,
      fireCooldown: 0,
      recoil: 0,
      bob: 0,
      dashTime: 0,
      dashCooldown: 0,
      dashX: 1,
      dashY: 0,
    },
    enemies: [],
    projectiles: [],
    particles: [],
    pickups: [],
    wave: 1,
    score: 0,
    kills: 0,
    combo: 1,
    comboTimer: 0,
    spawnRemaining: 0,
    spawnTimer: 0,
    waveDelay: 0,
    shooting: false,
    muzzle: 0,
    hitMarker: 0,
    damageFlash: 0,
    shake: 0,
    shakeX: 0,
    shakeY: 0,
    message: '',
    messageTimer: 0,
    glitch: 0,
    hitStop: 0,
    elapsed: 0,
  };
}

function announce(text, duration = 1.4) {
  game.message = text;
  game.messageTimer = duration;
  ui.announce.textContent = text;
  ui.announce.style.opacity = '1';
}

function beginWave(wave) {
  game.wave = wave;
  game.spawnRemaining = 4 + wave * 2;
  game.spawnTimer = 0;
  game.waveDelay = 0;
  announce(`WAVE ${String(wave).padStart(2, '0')}`, 1.8);
  playWave();
}

function resetGame() {
  game = freshGame();
  beginWave(1);
  updateHUD();
}

function updateHUD() {
  ui.health.textContent = String(Math.ceil(game.player.health));
  ui.healthBar.style.width = `${game.player.health}%`;
  ui.ammo.textContent = game.player.reload > 0 ? 'RELOAD' : `${game.player.ammo} / ∞`;
  ui.wave.textContent = String(game.wave).padStart(2, '0');
  ui.score.textContent = String(game.score).padStart(6, '0');
  ui.combo.textContent = `x${game.combo}`;
  ui.combo.style.opacity = game.combo > 1 ? '1' : '0';
  ui.dash.textContent = game.player.dashCooldown <= 0
    ? 'DASH PRÊT'
    : `DASH ${game.player.dashCooldown.toFixed(1)}s`;
  ui.damageFlash.style.opacity = String(clamp(game.damageFlash, 0, 1));
}

function setOverlay(name) {
  for (const [key, element] of Object.entries(overlays)) {
    element.classList.toggle('hidden', key !== name);
  }
  ui.hud.classList.toggle('hidden', name === 'menu');
}

function startGame() {
  initAudio();
  resetGame();
  state = 'playing';
  setOverlay(null);
  canvas.requestPointerLock?.();
}

function resumeGame() {
  initAudio();
  state = 'playing';
  setOverlay(null);
  canvas.requestPointerLock?.();
}

function pauseGame() {
  if (state !== 'playing') {
    return;
  }
  state = 'paused';
  game.shooting = false;
  dragging = false;
  keys.clear();
  setOverlay('pause');
  if (document.pointerLockElement) {
    document.exitPointerLock();
  }
}

function endGame() {
  state = 'gameover';
  game.shooting = false;
  dragging = false;
  keys.clear();
  ui.finalScore.textContent = String(game.score);
  ui.finalWave.textContent = String(game.wave);
  ui.finalKills.textContent = String(game.kills);
  setOverlay('gameover');
  playExplosion();
  if (document.pointerLockElement) {
    document.exitPointerLock();
  }
}

function damagePlayer(amount) {
  if (state !== 'playing') {
    return;
  }
  game.player.health = clamp(game.player.health - amount, 0, 100);
  game.damageFlash = 0.75;
  game.shake = Math.max(game.shake, 12);
  playHurt();
  if (game.player.health <= 0) {
    endGame();
  }
}

function spawnParticles(x, y, z, color, count, speed = 2) {
  for (let index = 0; index < count && game.particles.length < MAX_PARTICLES; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const velocity = random(0.2, speed);
    const life = random(0.25, 0.7);
    game.particles.push({
      x,
      y,
      z,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity,
      vz: random(0.5, 2.5),
      life,
      maxLife: life,
      color,
      size: random(0.04, 0.12),
    });
  }
}

function spawnEnemy() {
  const candidates = SPAWNS.filter(([x, y]) => (
    Math.hypot(x - game.player.x, y - game.player.y) > 4 && !collides(MAP, x, y, 0.3)
  ));
  const pool = candidates.length > 0 ? candidates : SPAWNS;
  const [x, y] = pool[Math.floor(Math.random() * pool.length)];
  const type = game.wave >= 2 && Math.random() < 0.35 ? 'turret' : 'drone';
  const maxHealth = (type === 'drone' ? 60 : 110) + (game.wave - 1) * 15;
  game.enemies.push({
    x,
    y,
    type,
    health: maxHealth,
    maxHealth,
    speed: (type === 'drone' ? 1.65 : 1.05) + (game.wave - 1) * 0.06,
    damage: type === 'drone' ? 12 : 10,
    attackCooldown: random(0.4, 1.2),
    hitFlash: 0,
    dead: false,
  });
  game.spawnRemaining = Math.max(0, game.spawnRemaining - 1);
  game.spawnTimer = 0.65;
  spawnParticles(x, y, 0.5, type === 'drone' ? '#ff2d55' : '#ff9f1c', 18, 2.5);
}

function killEnemy(enemy) {
  if (enemy.dead) {
    return;
  }
  enemy.dead = true;
  game.kills += 1;
  game.combo = game.comboTimer > 0 ? Math.min(5, game.combo + 1) : 1;
  game.comboTimer = 3;
  game.score += 100 * game.combo * game.wave;
  game.hitStop = 0.045;
  game.shake = Math.max(game.shake, 10);
  game.glitch = 0.18;
  spawnParticles(enemy.x, enemy.y, 0.5, enemy.type === 'drone' ? '#ff2d55' : '#ff9f1c', 34, 4);
  playExplosion();
  if (game.kills % 4 === 0) {
    game.pickups.push({ x: enemy.x, y: enemy.y, life: 20, dead: false });
  }
}

function startReload() {
  const player = game.player;
  if (player.reload <= 0 && player.ammo < player.magSize) {
    player.reload = RELOAD_TIME;
    playReload();
  }
}

function shoot() {
  const player = game.player;
  if (player.ammo <= 0) {
    startReload();
    playEmpty();
    return;
  }

  player.ammo -= 1;
  player.fireCooldown = 0.11;
  player.recoil = 1;
  game.muzzle = 0.06;
  game.shake = Math.max(game.shake, 3);
  playShoot();

  const angle = player.angle + random(-0.012, 0.012);
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  const wallHit = castRay(MAP, player.x, player.y, dirX, dirY, 30);
  const wallDistance = wallHit ? wallHit.distance : 30;
  let target = null;
  let targetDistance = wallDistance;

  for (const enemy of game.enemies) {
    if (enemy.dead) {
      continue;
    }
    const distance = rayCircleIntersection(
      player.x,
      player.y,
      dirX,
      dirY,
      enemy.x,
      enemy.y,
      0.38,
      targetDistance,
    );
    if (distance !== null && distance < targetDistance) {
      target = enemy;
      targetDistance = distance;
    }
  }

  if (target) {
    target.health -= 34;
    target.hitFlash = 0.12;
    game.hitMarker = 0.12;
    spawnParticles(target.x, target.y, 0.5, '#ff4d6d', 8, 2.2);
    playHit();
    if (target.health <= 0) {
      killEnemy(target);
    }
  } else if (wallHit) {
    const hitX = player.x + dirX * wallHit.distance;
    const hitY = player.y + dirY * wallHit.distance;
    spawnParticles(hitX, hitY, random(0.2, 0.8), '#70f6ff', 6, 1.8);
  }
}

function tryDash() {
  const player = game.player;
  if (player.dashCooldown > 0) {
    return;
  }
  let forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  let strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  if (forward === 0 && strafe === 0) {
    forward = 1;
  }
  const length = Math.hypot(forward, strafe);
  forward /= length;
  strafe /= length;
  const cos = Math.cos(player.angle);
  const sin = Math.sin(player.angle);
  player.dashX = cos * forward - sin * strafe;
  player.dashY = sin * forward + cos * strafe;
  player.dashTime = 0.18;
  player.dashCooldown = 1.1;
  game.shake = Math.max(game.shake, 5);
  spawnParticles(player.x, player.y, 0.3, '#b388ff', 16, 2);
  playDash();
}

function updatePlayer(dt) {
  const player = game.player;
  player.fireCooldown = Math.max(0, player.fireCooldown - dt);
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);
  if (player.reload > 0) {
    player.reload -= dt;
    if (player.reload <= 0) {
      player.reload = 0;
      player.ammo = player.magSize;
      playReload();
    }
  }

  let forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  let strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  const inputLength = Math.hypot(forward, strafe);
  if (inputLength > 0) {
    forward /= inputLength;
    strafe /= inputLength;
  }
  const cos = Math.cos(player.angle);
  const sin = Math.sin(player.angle);
  let moveX = cos * forward - sin * strafe;
  let moveY = sin * forward + cos * strafe;
  let speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4.6 : 3;

  if (player.dashTime > 0) {
    player.dashTime = Math.max(0, player.dashTime - dt);
    moveX = player.dashX;
    moveY = player.dashY;
    speed = 12;
    spawnParticles(player.x, player.y, 0.25, '#b388ff', 2, 1);
  }

  if (inputLength > 0 || player.dashTime > 0) {
    player.bob += dt * speed * 3;
  }
  moveWithCollision(MAP, player, moveX * speed * dt, moveY * speed * dt, 0.22);

  if (game.shooting && player.fireCooldown <= 0 && player.reload <= 0) {
    shoot();
  }
  if (player.ammo === 0 && player.reload <= 0) {
    startReload();
  }
}

function spawnProjectile(enemy, deltaX, deltaY, distance) {
  const speed = 4.2;
  game.projectiles.push({
    x: enemy.x,
    y: enemy.y,
    vx: deltaX / distance * speed,
    vy: deltaY / distance * speed,
    life: 4,
    damage: 12,
    dead: false,
  });
  playEnemyShoot();
}

function updateEnemies(dt) {
  for (const enemy of game.enemies) {
    if (enemy.dead) {
      continue;
    }
    enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    enemy.attackCooldown -= dt;
    const deltaX = game.player.x - enemy.x;
    const deltaY = game.player.y - enemy.y;
    const distance = Math.max(0.001, Math.hypot(deltaX, deltaY));

    if (distance > 0.75) {
      const direction = enemy.type === 'turret' && distance < 3.5 ? -0.6 : 1;
      const speed = enemy.speed * direction;
      moveWithCollision(
        MAP,
        enemy,
        deltaX / distance * speed * dt,
        deltaY / distance * speed * dt,
        0.25,
      );
    }
    if (distance < 0.9 && enemy.attackCooldown <= 0) {
      damagePlayer(enemy.damage);
      enemy.attackCooldown = 1;
      if (state !== 'playing') {
        break;
      }
      continue;
    }
    if (
      enemy.type === 'turret'
      && distance < 9
      && enemy.attackCooldown <= 0
      && hasLineOfSight(MAP, enemy.x, enemy.y, game.player.x, game.player.y)
    ) {
      spawnProjectile(enemy, deltaX, deltaY, distance);
      enemy.attackCooldown = random(1.4, 2.2);
    }
  }
  game.enemies = game.enemies.filter((enemy) => !enemy.dead);
}

function updateProjectiles(dt) {
  for (const projectile of game.projectiles) {
    projectile.life -= dt;
    projectile.x += projectile.vx * dt;
    projectile.y += projectile.vy * dt;
    if (Math.random() < 0.5) {
      spawnParticles(projectile.x, projectile.y, 0.5, '#ff9f1c', 1, 0.4);
    }
    if (projectile.life <= 0 || collides(MAP, projectile.x, projectile.y, 0.05)) {
      projectile.dead = true;
      spawnParticles(projectile.x, projectile.y, 0.5, '#ff9f1c', 10, 2);
      continue;
    }
    if (Math.hypot(projectile.x - game.player.x, projectile.y - game.player.y) < 0.35) {
      projectile.dead = true;
      spawnParticles(projectile.x, projectile.y, 0.5, '#ff2d55', 12, 2.5);
      damagePlayer(projectile.damage);
    }
  }
  game.projectiles = game.projectiles.filter((projectile) => !projectile.dead);
}

function updateParticles(dt) {
  for (const particle of game.particles) {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.z += particle.vz * dt;
    particle.vz -= 3 * dt;
    if (particle.z < 0.05) {
      particle.z = 0.05;
      particle.vz = Math.abs(particle.vz) * 0.25;
    }
  }
  game.particles = game.particles.filter((particle) => particle.life > 0);
}

function updatePickups(dt) {
  for (const pickup of game.pickups) {
    pickup.life -= dt;
    if (pickup.life <= 0) {
      pickup.dead = true;
      continue;
    }
    if (Math.hypot(pickup.x - game.player.x, pickup.y - game.player.y) < 0.5) {
      if (game.player.health < 100) {
        game.player.health = clamp(game.player.health + 25, 0, 100);
        announce('+25 PV', 0.8);
        playPickup();
        pickup.dead = true;
      }
    }
  }
  game.pickups = game.pickups.filter((pickup) => !pickup.dead);
}

function updateWaves(dt) {
  if (game.spawnRemaining > 0) {
    game.spawnTimer -= dt;
    if (game.spawnTimer <= 0 && game.enemies.length < 8) {
      spawnEnemy();
    }
    return;
  }
  if (game.enemies.length === 0) {
    game.waveDelay += dt;
    if (game.waveDelay >= 2.5) {
      beginWave(game.wave + 1);
    }
  } else {
    game.waveDelay = 0;
  }
}

function updateEffects(dt) {
  game.muzzle = Math.max(0, game.muzzle - dt);
  game.hitMarker = Math.max(0, game.hitMarker - dt);
  game.damageFlash = Math.max(0, game.damageFlash - dt * 1.4);
  game.shake = Math.max(0, game.shake - dt * 28);
  game.glitch = Math.max(0, game.glitch - dt);
  game.player.recoil = Math.max(0, game.player.recoil - dt * 7);
  game.comboTimer = Math.max(0, game.comboTimer - dt);
  if (game.comboTimer <= 0) {
    game.combo = 1;
  }
  game.messageTimer = Math.max(0, game.messageTimer - dt);
  if (game.messageTimer <= 0) {
    ui.announce.style.opacity = '0';
  }
  game.shakeX = random(-game.shake, game.shake);
  game.shakeY = random(-game.shake, game.shake);
}

function update(dt) {
  if (game.hitStop > 0) {
    game.hitStop -= dt;
    dt *= 0.2;
  }
  game.elapsed += dt;
  updatePlayer(dt);
  if (state !== 'playing') {
    return;
  }
  updateEnemies(dt);
  if (state !== 'playing') {
    return;
  }
  updateProjectiles(dt);
  updateParticles(dt);
  updatePickups(dt);
  updateWaves(dt);
  updateEffects(dt);
  updateHUD();
}

function resize() {
  const scale = Math.min(1, 960 / Math.max(1, window.innerWidth));
  width = Math.max(320, Math.floor(window.innerWidth * scale));
  height = Math.max(180, Math.floor(window.innerHeight * scale));
  canvas.width = width;
  canvas.height = height;
  zBuffer = new Float32Array(width);
  ctx.imageSmoothingEnabled = false;
}

function wallColor(hit, distance) {
  if (!hit) {
    return '#05060a';
  }
  const hue = hit.tile === '=' ? 315 : hit.side === 0 ? 190 : 265;
  const shade = clamp(1 - distance / 32, 0.15, 1);
  const lightness = clamp((hit.side === 0 ? 30 : 20) * shade + hit.wallX * 8, 4, 55);
  return `hsl(${hue}, 100%, ${lightness}%)`;
}

function getSprite(kind, color) {
  const key = `${kind}:${color || ''}`;
  if (spriteCache.has(key)) {
    return spriteCache.get(key);
  }
  const sprite = document.createElement('canvas');
  sprite.width = 128;
  sprite.height = 128;
  const graphics = sprite.getContext('2d');
  const mainColor = color || (kind === 'drone'
    ? '#ff2d55'
    : kind === 'turret'
      ? '#ff9f1c'
      : kind === 'health'
        ? '#4dff88'
        : '#70f6ff');
  graphics.translate(64, 64);
  graphics.globalCompositeOperation = 'lighter';

  if (kind === 'particle' || kind === 'bolt') {
    const gradient = graphics.createRadialGradient(0, 0, 0, 0, 0, 54);
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(0.25, mainColor);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    graphics.fillStyle = gradient;
    graphics.beginPath();
    graphics.arc(0, 0, 54, 0, Math.PI * 2);
    graphics.fill();
  } else if (kind === 'health') {
    graphics.fillStyle = mainColor;
    graphics.shadowColor = mainColor;
    graphics.shadowBlur = 20;
    graphics.fillRect(-10, -38, 20, 76);
    graphics.fillRect(-38, -10, 76, 20);
  } else {
    graphics.fillStyle = mainColor;
    graphics.strokeStyle = mainColor;
    graphics.shadowColor = mainColor;
    graphics.shadowBlur = 24;
    if (kind === 'drone') {
      graphics.beginPath();
      graphics.moveTo(0, -46);
      graphics.lineTo(42, 30);
      graphics.lineTo(0, 14);
      graphics.lineTo(-42, 30);
      graphics.closePath();
      graphics.fill();
      graphics.fillStyle = '#ffffff';
      graphics.beginPath();
      graphics.arc(0, 0, 10, 0, Math.PI * 2);
      graphics.fill();
    } else {
      graphics.lineWidth = 8;
      graphics.strokeRect(-34, -34, 68, 68);
      graphics.fillStyle = mainColor;
      graphics.beginPath();
      graphics.arc(0, 0, 16, 0, Math.PI * 2);
      graphics.fill();
      graphics.fillStyle = '#ffffff';
      graphics.beginPath();
      graphics.arc(0, 0, 6, 0, Math.PI * 2);
      graphics.fill();
    }
  }
  spriteCache.set(key, sprite);
  return sprite;
}

function drawBackground(horizon) {
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#080a18');
  sky.addColorStop(0.55, '#120b26');
  sky.addColorStop(1, '#05060a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const floorTop = Math.max(0, horizon);
  const floor = ctx.createLinearGradient(0, horizon, 0, height);
  floor.addColorStop(0, 'rgba(20,10,40,0.2)');
  floor.addColorStop(1, '#02040a');
  ctx.fillStyle = floor;
  ctx.fillRect(0, floorTop, width, Math.max(0, height - floorTop));

  ctx.strokeStyle = 'rgba(112,246,255,0.07)';
  ctx.lineWidth = 1;
  for (let index = 1; index <= 14; index += 1) {
    const t = index / 14;
    const y = horizon + (height - horizon) * t * t;
    if (y >= 0 && y <= height) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }
  for (let index = -8; index <= 8; index += 1) {
    ctx.beginPath();
    ctx.moveTo(width / 2, horizon);
    ctx.lineTo(width / 2 + index * width / 5, height);
    ctx.stroke();
  }
}

function renderWalls(dirX, dirY, planeX, planeY, horizon) {
  const step = 2;
  for (let x = 0; x < width; x += step) {
    const cameraX = 2 * x / width - 1;
    const rayDirX = dirX + planeX * cameraX;
    const rayDirY = dirY + planeY * cameraX;
    const hit = castRay(MAP, game.player.x, game.player.y, rayDirX, rayDirY, 35);
    const distance = hit ? hit.distance : 35;
    zBuffer[x] = distance;
    if (x + 1 < width) {
      zBuffer[x + 1] = distance;
    }
    const lineHeight = height / distance;
    const top = horizon - lineHeight / 2;
    ctx.fillStyle = wallColor(hit, distance);
    ctx.fillRect(x, top, step + 1, lineHeight);
    if (hit && (hit.wallX < 0.035 || hit.wallX > 0.965)) {
      ctx.fillStyle = 'rgba(112,246,255,0.28)';
      ctx.fillRect(x, top, step + 1, lineHeight);
    }
  }
}

function projectSprite(object, dirX, dirY, planeX, planeY) {
  const spriteX = object.x - game.player.x;
  const spriteY = object.y - game.player.y;
  const inverseDeterminant = 1 / (planeX * dirY - dirX * planeY);
  const transformX = inverseDeterminant * (dirY * spriteX - dirX * spriteY);
  const depth = inverseDeterminant * (-planeY * spriteX + planeX * spriteY);
  if (depth <= 0.12) {
    return null;
  }
  return {
    ...object,
    depth,
    screenX: width / 2 * (1 + transformX / depth),
    scale: height / depth,
  };
}

function drawSpriteClipped(object, left, top, spriteWidth, spriteHeight) {
  const right = left + spriteWidth;
  const startX = Math.max(0, Math.ceil(left));
  const endX = Math.min(width - 1, Math.ceil(right) - 1);
  const sliceWidth = 4;
  ctx.save();
  ctx.globalAlpha = object.alpha ?? 1;
  if (object.hitFlash > 0) {
    ctx.filter = 'brightness(2.5)';
  }
  for (let x = startX; x <= endX; x += sliceWidth) {
    if (object.depth >= zBuffer[x]) {
      continue;
    }
    const drawEnd = Math.min(x + sliceWidth, right, endX + 1);
    const drawWidth = drawEnd - x;
    if (drawWidth <= 0) {
      continue;
    }
    const sourceX = (x - left) / spriteWidth * object.sprite.width;
    const sourceWidth = drawWidth / spriteWidth * object.sprite.width;
    ctx.drawImage(
      object.sprite,
      sourceX,
      0,
      sourceWidth,
      object.sprite.height,
      x,
      top,
      drawWidth,
      spriteHeight,
    );
  }
  ctx.restore();
}

function renderSprites(dirX, dirY, planeX, planeY, horizon) {
  const objects = [];
  for (const enemy of game.enemies) {
    if (!enemy.dead) {
      objects.push({
        x: enemy.x,
        y: enemy.y,
        z: 0.5,
        worldWidth: 0.8,
        worldHeight: 1.05,
        sprite: getSprite(enemy.type),
        enemy,
        hitFlash: enemy.hitFlash,
        alpha: 1,
      });
    }
  }
  for (const projectile of game.projectiles) {
    objects.push({
      x: projectile.x,
      y: projectile.y,
      z: 0.5,
      worldWidth: 0.3,
      worldHeight: 0.3,
      sprite: getSprite('bolt'),
      alpha: 1,
    });
  }
  for (const particle of game.particles) {
    objects.push({
      x: particle.x,
      y: particle.y,
      z: particle.z,
      worldWidth: particle.size,
      worldHeight: particle.size,
      sprite: getSprite('particle', particle.color),
      alpha: clamp(particle.life / particle.maxLife, 0, 1),
    });
  }
  for (const pickup of game.pickups) {
    objects.push({
      x: pickup.x,
      y: pickup.y,
      z: 0.25,
      worldWidth: 0.45,
      worldHeight: 0.45,
      sprite: getSprite('health'),
      alpha: clamp(pickup.life / 3, 0, 1),
    });
  }

  const projected = objects
    .map((object) => projectSprite(object, dirX, dirY, planeX, planeY))
    .filter(Boolean)
    .sort((a, b) => b.depth - a.depth);

  for (const object of projected) {
    const spriteWidth = Math.max(2, object.worldWidth * object.scale);
    const spriteHeight = Math.max(2, object.worldHeight * object.scale);
    const centerY = horizon + (0.5 - object.z) * object.scale;
    const left = object.screenX - spriteWidth / 2;
    const top = centerY - spriteHeight / 2;
    drawSpriteClipped(object, left, top, spriteWidth, spriteHeight);

    if (object.enemy && object.enemy.health < object.enemy.maxHealth) {
      const barWidth = clamp(spriteWidth * 0.8, 20, 80);
      const barX = object.screenX - barWidth / 2;
      const barY = top - 10;
      const centerIndex = Math.floor(clamp(object.screenX, 0, width - 1));
      if (barY > 0 && object.depth < zBuffer[centerIndex]) {
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(barX, barY, barWidth, 4);
        ctx.fillStyle = '#ff4d6d';
        ctx.fillRect(barX, barY, barWidth * object.enemy.health / object.enemy.maxHealth, 4);
      }
    }
  }
}

function drawWeapon() {
  const player = game.player;
  const scale = height / 720;
  const reloadProgress = player.reload > 0 ? 1 - player.reload / RELOAD_TIME : 0;
  const reloadArc = player.reload > 0 ? Math.sin(reloadProgress * Math.PI) : 0;
  const bobX = Math.sin(player.bob) * 7;
  const bobY = Math.abs(Math.cos(player.bob)) * 5;

  ctx.save();
  ctx.translate(
    width / 2 + bobX + game.shakeX,
    height + 34 * scale + bobY * scale + player.recoil * 38 * scale + reloadArc * 100 * scale + game.shakeY,
  );
  ctx.rotate(reloadArc * 0.5 + game.shakeX * 0.002);
  ctx.scale(scale, scale);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#70f6ff';

  ctx.fillStyle = '#0b1020';
  ctx.beginPath();
  ctx.moveTo(-52, 10);
  ctx.lineTo(-30, -90);
  ctx.lineTo(-12, -90);
  ctx.lineTo(-20, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(52, 10);
  ctx.lineTo(30, -90);
  ctx.lineTo(12, -90);
  ctx.lineTo(20, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const body = ctx.createLinearGradient(-40, -180, 40, 0);
  body.addColorStop(0, '#263457');
  body.addColorStop(1, '#080b16');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-38, 0);
  ctx.lineTo(-26, -128);
  ctx.lineTo(26, -128);
  ctx.lineTo(38, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#111a30';
  ctx.fillRect(-13, -196, 26, 82);
  ctx.strokeRect(-13, -196, 26, 82);
  ctx.fillStyle = '#ff2d55';
  ctx.fillRect(-20, -70, 40, 8);
  ctx.fillStyle = '#70f6ff';
  ctx.fillRect(-6, -150, 12, 28);

  if (game.muzzle > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(0, -205);
    const flash = ctx.createRadialGradient(0, 0, 0, 0, 0, 70);
    flash.addColorStop(0, 'rgba(255,255,255,1)');
    flash.addColorStop(0.25, 'rgba(112,246,255,0.9)');
    flash.addColorStop(1, 'rgba(112,246,255,0)');
    ctx.fillStyle = flash;
    ctx.beginPath();
    ctx.arc(0, 0, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (let index = 0; index < 16; index += 1) {
      const angle = index * Math.PI / 8;
      const radius = index % 2 === 0 ? 58 : 18;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (index === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawEffects() {
  if (game.damageFlash > 0) {
    ctx.fillStyle = `rgba(255,0,64,${game.damageFlash * 0.16})`;
    ctx.fillRect(0, 0, width, height);
  }
  if (game.player.health < 30) {
    const pulse = Math.max(0, 0.06 + Math.sin(game.elapsed * 8) * 0.03);
    const gradient = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.2,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.7,
    );
    gradient.addColorStop(0, 'rgba(255,0,64,0)');
    gradient.addColorStop(1, `rgba(255,0,64,${pulse})`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
  if (game.glitch > 0) {
    for (let index = 0; index < 10; index += 1) {
      const y = Math.random() * height;
      const barHeight = random(1, 8);
      const color = Math.random() > 0.5 ? '255,0,128' : '112,246,255';
      ctx.fillStyle = `rgba(${color},${game.glitch * 0.35})`;
      ctx.fillRect(0, y, width, barHeight);
    }
  }
}

function drawCrosshair() {
  const x = width / 2;
  const y = height / 2;
  const gap = 6 + game.player.recoil * 10;
  ctx.save();
  ctx.strokeStyle = game.hitMarker > 0 ? '#ff4d6d' : '#70f6ff';
  ctx.lineWidth = 2;
  ctx.shadowColor = ctx.strokeStyle;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.moveTo(x - gap - 8, y);
  ctx.lineTo(x - gap, y);
  ctx.moveTo(x + gap, y);
  ctx.lineTo(x + gap + 8, y);
  ctx.moveTo(x, y - gap - 8);
  ctx.lineTo(x, y - gap);
  ctx.moveTo(x, y + gap);
  ctx.lineTo(x, y + gap + 8);
  ctx.stroke();

  if (game.hitMarker > 0) {
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.globalAlpha = game.hitMarker / 0.12;
    ctx.beginPath();
    ctx.moveTo(-12, -12);
    ctx.lineTo(-5, -5);
    ctx.moveTo(12, -12);
    ctx.lineTo(5, -5);
    ctx.moveTo(-12, 12);
    ctx.lineTo(-5, 5);
    ctx.moveTo(12, 12);
    ctx.lineTo(5, 5);
    ctx.stroke();
  }
  ctx.restore();

  if (game.player.reload > 0) {
    const progress = 1 - game.player.reload / RELOAD_TIME;
    ctx.save();
    ctx.strokeStyle = '#b388ff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();
    ctx.restore();
  }
}

function render() {
  if (!game) {
    return;
  }
  const player = game.player;
  const horizon = height / 2 + player.pitch * height + game.shakeY;
  const dirX = Math.cos(player.angle);
  const dirY = Math.sin(player.angle);
  const planeX = -dirY * FOV_PLANE;
  const planeY = dirX * FOV_PLANE;
  drawBackground(horizon);
  renderWalls(dirX, dirY, planeX, planeY, horizon);
  renderSprites(dirX, dirY, planeX, planeY, horizon);
  drawWeapon();
  drawEffects();
  drawCrosshair();
}

ui.start.addEventListener('click', startGame);
ui.resume.addEventListener('click', resumeGame);
ui.restart.addEventListener('click', startGame);

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && state === 'playing') {
    pauseGame();
  }
});

document.addEventListener('mousemove', (event) => {
  if (state !== 'playing') {
    return;
  }
  if (document.pointerLockElement === canvas || dragging) {
    const player = game.player;
    player.angle += event.movementX * 0.0022;
    player.pitch = clamp(player.pitch - event.movementY * 0.0015, -0.35, 0.35);
  }
});

document.addEventListener('mousedown', (event) => {
  if (event.button === 0 && state === 'playing') {
    dragging = true;
    game.shooting = true;
    if (document.pointerLockElement !== canvas) {
      canvas.requestPointerLock?.();
    }
  }
});

document.addEventListener('mouseup', (event) => {
  if (event.button === 0) {
    dragging = false;
    game.shooting = false;
  }
});

document.addEventListener('contextmenu', (event) => event.preventDefault());

document.addEventListener('keydown', (event) => {
  if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
    event.preventDefault();
  }
  keys.add(event.code);
  if (state === 'menu' && event.code === 'Enter') {
    startGame();
    return;
  }
  if (state !== 'playing') {
    return;
  }
  if (event.code === 'KeyR') {
    startReload();
  }
  if (event.code === 'Space' && !event.repeat) {
    tryDash();
  }
  if (event.code === 'KeyP') {
    pauseGame();
  }
});

document.addEventListener('keyup', (event) => {
  keys.delete(event.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  dragging = false;
  if (game) {
    game.shooting = false;
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pauseGame();
  }
});

window.addEventListener('resize', resize);

function loop(time) {
  const delta = lastTime ? Math.min(0.05, (time - lastTime) / 1000) : 0;
  lastTime = time;
  if (state === 'playing') {
    update(delta);
  }
  render();
  requestAnimationFrame(loop);
}

resize();
resetGame();
setOverlay('menu');
requestAnimationFrame(loop);
