// 游戏状态机：波次流程、命中判定、掉落、粒子与计分。
// 这一层只依赖 core 内部的纯数据模块，渲染与输入通过参数注入。

import { LEVEL } from './world.js';
import { createPlayer, damagePlayer, healPlayer, updatePlayer } from './player.js';
import { addAmmo, canFire, createArsenal, currentWeapon, fire, switchWeapon } from './weapons.js';
import {
  ENEMY_TYPES,
  aliveCount,
  createProjectile,
  separateEnemies,
  spawnEnemy,
  updateEnemies,
  updateProjectiles,
} from './enemies.js';
import { castRay, circleHitsWall, distance, rayCircle } from './math.js';
import { buildFlowField, createNavGrid } from './pathfinding.js';

export const WAVES = [
  { name: '侦察兵', grunts: 5, spitters: 0, interval: 1.2, delay: 2.4 },
  { name: '突击队', grunts: 6, spitters: 2, interval: 1.0, delay: 3.0 },
  { name: '围攻', grunts: 7, spitters: 4, interval: 0.85, delay: 3.4 },
];

// duel：单人 AI 决斗（三波生存）；training：训练场（无限弹药 + 靶子复活）
// online：联机死亡竞赛（状态由服务器快照驱动，见 src/net/match.js）
export const GAME_MODES = { DUEL: 'duel', TRAINING: 'training', ONLINE: 'online' };

function createFx() {
  return { shake: 0, muzzle: 0, kick: 0, hitMarker: 0, damageFlash: 0 };
}

export function resetGame(state, options = {}) {
  state.gameMode = options.mode ?? state.gameMode ?? GAME_MODES.DUEL;
  state.loadout = options.loadout ?? state.loadout ?? null;
  state.mode = 'menu';
  state.time = 0;
  state.player = createPlayer(state.level.playerStart);
  state.arsenal = createArsenal(state.loadout);
  if (state.gameMode === GAME_MODES.TRAINING) {
    // 训练场不消耗备弹
    state.arsenal.ammo.shells = Infinity;
  }
  state.enemies = [];
  state.projectiles = [];
  state.pickups = [];
  state.particles = [];
  state.waveIndex = 0;
  state.waveState = 'idle';
  state.spawnQueue = [];
  state.spawnTimer = 0;
  state.waveTimer = 0;
  state.score = 0;
  state.kills = 0;
  state.shots = 0;
  state.hits = 0;
  state.message = { text: '', timer: 0 };
  state.fx = createFx();
  state.events = [];
  state.nav = createNavGrid(state.level);
  state.navTimer = 0;
  buildFlowField(state.nav, state.level, state.level.playerStart.x, state.level.playerStart.y);

  // 关卡自带的补给点，交替放置弹药与医疗包
  state.level.supplySpots.forEach((spot, index) => {
    state.pickups.push({
      x: spot.x,
      y: spot.y,
      kind: index % 2 === 0 ? 'shells' : 'health',
      amount: index % 2 === 0 ? 6 : 20,
      bob: index * 1.3,
    });
  });
}

export function createGame(level = LEVEL, rng = Math.random) {
  const state = { level, rng };
  resetGame(state);
  return state;
}

export function startGame(state, options = {}) {
  resetGame(state, options);
  state.mode = 'playing';
  if (state.gameMode === GAME_MODES.TRAINING) {
    startTraining(state);
  } else {
    beginWave(state, 0);
  }
  return state;
}

function setMessage(state, text, seconds = 2.5) {
  state.message.text = text;
  state.message.timer = seconds;
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function beginWave(state, index) {
  const wave = WAVES[index];
  state.waveIndex = index;
  state.waveState = 'spawning';
  state.waveTimer = 0;
  state.spawnTimer = 0.6;
  const queue = [];
  for (let i = 0; i < wave.grunts; i++) queue.push('grunt');
  for (let i = 0; i < wave.spitters; i++) queue.push('spitter');
  state.spawnQueue = shuffle(queue, state.rng);
  setMessage(state, `WAVE ${index + 1} / ${WAVES.length} · ${wave.name}`, 2.6);
  state.events.push({ type: 'waveStart', index });
}

// ---------- 训练场 ----------

function startTraining(state) {
  state.waveState = 'training';
  state.waveIndex = 0;
  const spots = [...state.level.spawns, ...state.level.supplySpots];
  for (const spot of spots) {
    const dummy = spawnEnemy('dummy', spot.x, spot.y, state.rng);
    dummy.state = 'idle';
    state.enemies.push(dummy);
  }
  setMessage(state, '训练场 · 靶子会自行复位', 3.2);
  state.events.push({ type: 'trainingStart' });
}

function updateTraining(state, dt) {
  const player = state.player;
  for (const enemy of state.enemies) {
    if (enemy.state !== 'dead' || enemy.deadTime < 1.4) continue;
    const spot = state.level.spawns[Math.floor(state.rng() * state.level.spawns.length)];
    if (distance(spot.x, spot.y, player.x, player.y) < 2.5) continue;
    enemy.x = spot.x;
    enemy.y = spot.y;
    enemy.hp = enemy.maxHp;
    enemy.state = 'idle';
    enemy.deadTime = 0;
    spawnPuff(state, spot.x, spot.y);
  }
}

function spawnFromQueue(state, typeId) {
  const spot = pickSpawnPoint(state);
  const enemy = spawnEnemy(typeId, spot.x, spot.y, state.rng);
  // 同一出生点连续刷怪时做少量散开，避免完全重叠
  const jitterX = (state.rng() - 0.5) * 0.9;
  const jitterY = (state.rng() - 0.5) * 0.9;
  if (!circleHitsWall(state.level, spot.x + jitterX, spot.y + jitterY, enemy.radius)) {
    enemy.x += jitterX;
    enemy.y += jitterY;
  }
  enemy.state = 'chase';
  enemy.alerted = true;
  state.enemies.push(enemy);
  spawnPuff(state, enemy.x, enemy.y);
  state.events.push({ type: 'spawn', x: enemy.x, y: enemy.y });
}

function pickSpawnPoint(state) {
  const player = state.player;
  const usable = state.level.spawns.filter(
    (s) => distance(s.x, s.y, player.x, player.y) > 4.5,
  );
  const pool = usable.length ? usable : state.level.spawns;
  // 偏好离玩家更远的出生点，避免刚起身就被贴脸
  const scored = pool
    .map((s) => ({ s, d: distance(s.x, s.y, player.x, player.y) * (0.75 + state.rng() * 0.5) }))
    .sort((a, b) => b.d - a.d);
  return scored[0].s;
}

// ---------- 粒子 ----------

function addParticle(state, p) {
  if (state.particles.length > 260) state.particles.shift();
  state.particles.push(p);
}

function spawnBlood(state, x, y, z, dirX, dirY) {
  const rng = state.rng;
  for (let i = 0; i < 8; i++) {
    addParticle(state, {
      x,
      y,
      z,
      vx: dirX * 1.2 + (rng() - 0.5) * 2.4,
      vy: dirY * 1.2 + (rng() - 0.5) * 2.4,
      vz: 0.8 + rng() * 1.8,
      life: 0.45 + rng() * 0.35,
      maxLife: 0.8,
      size: 0.045 + rng() * 0.05,
      color: rng() < 0.5 ? '#b3202a' : '#ff4a3d',
    });
  }
}

function spawnSparks(state, x, y, dirX, dirY) {
  const rng = state.rng;
  for (let i = 0; i < 5; i++) {
    addParticle(state, {
      x,
      y,
      z: 0.5 + rng() * 0.15,
      vx: -dirX * 0.8 + (rng() - 0.5) * 2.2,
      vy: -dirY * 0.8 + (rng() - 0.5) * 2.2,
      vz: 0.4 + rng() * 1.2,
      life: 0.22 + rng() * 0.2,
      maxLife: 0.42,
      size: 0.03 + rng() * 0.03,
      color: '#ffd28a',
    });
  }
}

function spawnPuff(state, x, y) {
  const rng = state.rng;
  for (let i = 0; i < 10; i++) {
    addParticle(state, {
      x,
      y,
      z: rng() * 0.5,
      vx: (rng() - 0.5) * 1.6,
      vy: (rng() - 0.5) * 1.6,
      vz: 0.3 + rng() * 0.9,
      life: 0.5 + rng() * 0.4,
      maxLife: 0.9,
      size: 0.05 + rng() * 0.06,
      color: '#8a4bff',
    });
  }
}

function updateParticles(state, dt) {
  const list = state.particles;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vz -= 7 * dt;
    if (p.life <= 0 || p.z < 0) list.splice(i, 1);
  }
}

// ---------- 战斗 ----------

function hurtPlayer(state, amount) {
  const res = damagePlayer(state.player, amount);
  if (res.applied <= 0) return res;
  state.fx.damageFlash = Math.min(1, state.fx.damageFlash + amount / 40);
  state.fx.shake = Math.min(1.4, state.fx.shake + 0.4);
  state.events.push({ type: 'hurt', amount, died: res.died });
  if (res.died) {
    state.mode = 'dead';
    state.events.push({ type: 'dead' });
  }
  return res;
}

export function shoot(state) {
  const shot = fire(state.arsenal, state.rng);
  if (!shot) return null;
  const player = state.player;
  state.shots += 1;
  state.fx.muzzle = 0.07;
  state.fx.kick = Math.min(1.4, state.fx.kick + shot.weapon.recoil);
  state.fx.shake = Math.min(1.2, state.fx.shake + shot.weapon.recoil * 0.22);
  state.events.push({ type: 'shot', weapon: shot.weapon.id });

  let anyHit = false;
  for (const pellet of shot.pellets) {
    const angle = player.angle + pellet.offset;
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const wallDist = castRay(state.level, player.x, player.y, dirX, dirY, shot.weapon.range);

    let target = null;
    let targetDist = wallDist;
    for (const enemy of state.enemies) {
      if (enemy.state === 'dead') continue;
      const t = rayCircle(player.x, player.y, dirX, dirY, enemy.x, enemy.y, enemy.radius);
      if (t >= 0 && t < targetDist) {
        target = enemy;
        targetDist = t;
      }
    }

    if (target) {
      anyHit = true;
      target.hp -= pellet.damage;
      target.hurt = 0.16;
      target.flash = 1;
      target.alerted = true;
      if (target.state === 'idle') target.state = 'chase';
      spawnBlood(
        state,
        player.x + dirX * targetDist,
        player.y + dirY * targetDist,
        0.55,
        dirX,
        dirY,
      );
      if (target.hp <= 0) {
        target.state = 'dead';
        target.deadTime = 0;
        state.kills += 1;
        state.score += ENEMY_TYPES[target.type].score;
        state.events.push({ type: 'kill', enemy: target });
        dropLoot(state, target);
      }
    } else if (wallDist < shot.weapon.range) {
      spawnSparks(state, player.x + dirX * wallDist, player.y + dirY * wallDist, dirX, dirY);
    }
  }

  if (anyHit) {
    state.hits += 1;
    state.fx.hitMarker = 0.12;
    state.events.push({ type: 'hit' });
  }
  return shot;
}

function dropLoot(state, enemy) {
  const roll = state.rng();
  if (state.gameMode === GAME_MODES.TRAINING) {
    if (roll < 0.25) {
      state.pickups.push({ x: enemy.x, y: enemy.y, kind: 'health', amount: 15, bob: 0 });
    }
  } else if (roll < 0.4) {
    state.pickups.push({ x: enemy.x, y: enemy.y, kind: 'shells', amount: 4, bob: 0 });
  } else if (roll < 0.6) {
    state.pickups.push({ x: enemy.x, y: enemy.y, kind: 'health', amount: 15, bob: 0 });
  }
  if (state.pickups.length > 14) state.pickups.shift();
}

function updatePickups(state, dt) {
  const player = state.player;
  if (!player.alive) return;
  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const item = state.pickups[i];
    item.bob += dt;
    if (distance(item.x, item.y, player.x, player.y) > 0.6) continue;

    if (item.kind === 'shells') {
      const gained = addAmmo(state.arsenal, 'shells', item.amount);
      if (gained <= 0) continue;
      setMessage(state, `+${gained} SHELLS`, 1.4);
      state.events.push({ type: 'pickup', kind: 'shells', amount: gained });
    } else {
      const gained = healPlayer(player, item.amount);
      if (gained <= 0) continue;
      setMessage(state, `+${gained} HEALTH`, 1.4);
      state.events.push({ type: 'pickup', kind: 'health', amount: gained });
    }
    state.pickups.splice(i, 1);
  }
}

function updateWave(state, dt) {
  if (state.gameMode === GAME_MODES.TRAINING) {
    updateTraining(state, dt);
    return;
  }
  const wave = WAVES[state.waveIndex];
  if (!wave) return;

  if (state.waveState === 'spawning') {
    if (state.spawnQueue.length > 0) {
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        spawnFromQueue(state, state.spawnQueue.shift());
        state.spawnTimer = wave.interval;
      }
      return;
    }
    if (aliveCount(state.enemies) === 0) {
      if (state.waveIndex + 1 >= WAVES.length) {
        state.mode = 'victory';
        state.score += 500 + Math.round(state.player.health * 5);
        setMessage(state, 'SECTOR CLEARED', 6);
        state.events.push({ type: 'victory' });
      } else {
        state.waveState = 'break';
        state.waveTimer = WAVES[state.waveIndex + 1].delay;
        setMessage(state, '波段清空 · 准备迎接下一波', 2.4);
      }
    }
    return;
  }

  if (state.waveState === 'break') {
    state.waveTimer -= dt;
    if (state.waveTimer <= 0) beginWave(state, state.waveIndex + 1);
  }
}

// ---------- 主更新 ----------

// cmd: { forward, strafe, turn, sprint, fire, switchTo }
export function updateGame(state, dt, cmd = {}) {
  state.events = [];
  state.time += dt;

  const fx = state.fx;
  fx.shake = Math.max(0, fx.shake - dt * 3.2);
  fx.muzzle = Math.max(0, fx.muzzle - dt);
  fx.kick = Math.max(0, fx.kick - dt * 3.6);
  fx.hitMarker = Math.max(0, fx.hitMarker - dt);
  fx.damageFlash = Math.max(0, fx.damageFlash - dt * 2.2);
  if (state.message.timer > 0) {
    state.message.timer -= dt;
    if (state.message.timer <= 0) state.message.text = '';
  }

  if (state.mode !== 'playing') return state.events;

  if (cmd.switchTo) {
    if (switchWeapon(state.arsenal, cmd.switchTo)) {
      state.events.push({ type: 'switchWeapon', weapon: state.arsenal.current });
    }
  }

  const player = state.player;
  if (player.alive) updatePlayer(player, state.level, cmd, dt);
  state.arsenal.cooldown = Math.max(0, state.arsenal.cooldown - dt);

  if (player.alive && cmd.fire && canFire(state.arsenal)) shoot(state);

  // 距离场每 0.25s 重算一次即可，BFS 开销可以忽略
  state.navTimer -= dt;
  if (state.navTimer <= 0) {
    buildFlowField(state.nav, state.level, player.x, player.y);
    state.navTimer = 0.25;
  }

  const enemyCtx = {
    level: state.level,
    player,
    rng: state.rng,
    nav: state.nav,
    spawnProjectile: (payload) => state.projectiles.push(createProjectile(payload)),
    damagePlayer: (amount) => hurtPlayer(state, amount),
  };
  updateEnemies(state.enemies, enemyCtx, dt, state.events);
  separateEnemies(state.enemies, state.level);
  updateProjectiles(state.projectiles, enemyCtx, dt, state.events);

  updatePickups(state, dt);
  updateParticles(state, dt);
  updateWave(state, dt);

  // 清理长时间停留的尸体，控制实体数量
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    if (state.enemies[i].state === 'dead' && state.enemies[i].deadTime > 8) {
      state.enemies.splice(i, 1);
    }
  }

  return state.events;
}

export function ammoDisplay(state) {
  const weapon = currentWeapon(state.arsenal);
  const ammo = state.arsenal.ammo[weapon.ammoType];
  return { weapon, ammo };
}

export function waveProgress(state) {
  if (state.gameMode === GAME_MODES.ONLINE) {
    return { index: 0, total: 0, remaining: aliveCount(state.enemies ?? []), name: '死亡竞赛' };
  }
  if (state.gameMode === GAME_MODES.TRAINING) {
    return { index: 0, total: 0, remaining: aliveCount(state.enemies), name: '训练场' };
  }
  const remaining = state.spawnQueue.length + aliveCount(state.enemies);
  return {
    index: state.waveIndex,
    total: WAVES.length,
    remaining,
    name: WAVES[state.waveIndex]?.name ?? '',
  };
}

export function accuracy(state) {
  return state.shots > 0 ? Math.round((state.hits / state.shots) * 100) : 0;
}
