// 敌人类型、状态机 AI 与敌方弹丸。所有逻辑只依赖关卡网格与玩家状态，不含任何渲染代码。

import { hasLineOfSight, castRay, circleHitsWall, moveCircle, rayCircle } from './math.js';
import { flowDirection } from './pathfinding.js';

export const ENEMY_TYPES = {
  grunt: {
    id: 'grunt',
    name: 'HUSK',
    hp: 55,
    speed: 2.05,
    radius: 0.34,
    damage: 8,
    sightRange: 15,
    attackRange: 1.35,
    windup: 0.3,
    cooldown: 1.0,
    score: 100,
    height: 0.8,
    sprite: 'grunt',
  },
  spitter: {
    id: 'spitter',
    name: 'SPITTER',
    hp: 42,
    speed: 1.5,
    radius: 0.32,
    damage: 8,
    sightRange: 17,
    attackRange: 8.5,
    windup: 0.45,
    cooldown: 2.1,
    score: 150,
    height: 0.86,
    sprite: 'spitter',
    ranged: true,
    preferredRange: 4.5,
    projectileSpeed: 6.5,
  },
  // 训练场靶子：不移动、不攻击，被击倒后由训练模式逻辑复活
  dummy: {
    id: 'dummy',
    name: 'TARGET',
    hp: 120,
    speed: 0,
    radius: 0.34,
    damage: 0,
    sightRange: 0,
    attackRange: 0,
    windup: 1,
    cooldown: 99,
    score: 25,
    height: 0.82,
    sprite: 'dummy',
  },
  // 联机对手：仅用于渲染与尺寸查询，行为完全由服务器快照驱动
  avatar: {
    id: 'avatar',
    name: 'PLAYER',
    hp: 100,
    speed: 0,
    radius: 0.3,
    damage: 0,
    sightRange: 0,
    attackRange: 0,
    windup: 1,
    cooldown: 99,
    score: 0,
    height: 0.82,
    sprite: 'avatar',
  },
};

let nextId = 1;

export function spawnEnemy(typeId, x, y, rng = Math.random) {
  const type = ENEMY_TYPES[typeId];
  if (!type) throw new Error(`未知敌人类型: ${typeId}`);
  return {
    id: nextId++,
    type: typeId,
    x,
    y,
    hp: type.hp,
    maxHp: type.hp,
    radius: type.radius,
    state: 'idle',
    stateTime: 0,
    attackCd: 0,
    hurt: 0,
    flash: 0,
    stuck: 0,
    walkPhase: rng() * Math.PI * 2,
    turnSign: rng() < 0.5 ? -1 : 1,
    deadTime: 0,
    alerted: false,
    lastSeenX: x,
    lastSeenY: y,
  };
}

export function aliveCount(enemies) {
  let n = 0;
  for (const e of enemies) if (e.state !== 'dead') n++;
  return n;
}

function moveEnemy(e, level, dirX, dirY, step, dt) {
  const moved = moveCircle(level, e.x, e.y, e.radius, dirX * step, dirY * step);
  const blocked = moved.hitX || moved.hitY;
  e.x = moved.x;
  e.y = moved.y;
  if (blocked) {
    e.stuck += dt;
    if (e.stuck > 0.12) {
      // 被墙角卡住时改为沿切线绕行
      const tx = -dirY * e.turnSign;
      const ty = dirX * e.turnSign;
      const slide = moveCircle(level, e.x, e.y, e.radius, tx * step, ty * step);
      e.x = slide.x;
      e.y = slide.y;
    }
  } else {
    e.stuck = 0;
  }
}

// ctx: { level, player, rng, spawnProjectile(payload), damagePlayer(amount) }
export function updateEnemies(enemies, ctx, dt, events) {
  const { level, player } = ctx;
  for (const e of enemies) {
    const type = ENEMY_TYPES[e.type];
    if (e.flash > 0) e.flash = Math.max(0, e.flash - dt * 5);
    if (e.state === 'dead') {
      e.deadTime += dt;
      continue;
    }
    if (e.hurt > 0) e.hurt = Math.max(0, e.hurt - dt);
    if (e.attackCd > 0) e.attackCd = Math.max(0, e.attackCd - dt);

    const dx = player.x - e.x;
    const dy = player.y - e.y;
    const dist = Math.max(1e-4, Math.hypot(dx, dy));
    const los = player.alive && hasLineOfSight(level, e.x, e.y, player.x, player.y);
    if (los) {
      e.lastSeenX = player.x;
      e.lastSeenY = player.y;
    }

    if (e.state === 'idle') {
      if (player.alive && dist < type.sightRange && (los || e.alerted)) {
        e.state = 'chase';
        e.alerted = true;
        events.push({ type: 'alert', enemy: e });
      }
      continue;
    }

    if (e.state === 'attack') {
      e.stateTime += dt;
      if (e.stateTime < type.windup) continue;
      if (type.ranged) {
        if (los && dist <= type.attackRange + 1.5) {
          ctx.spawnProjectile({
            x: e.x + (dx / dist) * 0.45,
            y: e.y + (dy / dist) * 0.45,
            dirX: dx / dist,
            dirY: dy / dist,
            speed: type.projectileSpeed,
            damage: type.damage,
            owner: e.id,
          });
          events.push({ type: 'enemyShoot', enemy: e });
        }
      } else if (los && dist <= type.attackRange + 0.4) {
        const res = ctx.damagePlayer(type.damage);
        events.push({ type: 'enemyAttack', enemy: e, damage: type.damage, died: res.died });
      }
      e.state = 'chase';
      e.stateTime = 0;
      e.attackCd = type.cooldown;
      continue;
    }

    // chase：进入攻击距离且通视就先起手
    if (los && e.attackCd <= 0 && dist <= type.attackRange) {
      e.state = 'attack';
      e.stateTime = 0;
      continue;
    }

    let dirX;
    let dirY;
    if (los) {
      dirX = dx / dist;
      dirY = dy / dist;
      if (type.preferredRange && dist < type.preferredRange * 0.7) {
        dirX = -dirX;
        dirY = -dirY;
      }
    } else {
      // 失去视野：沿 BFS 距离场绕过墙角接近玩家
      const step = ctx.nav ? flowDirection(ctx.nav, e.x, e.y) : null;
      if (!step) {
        // 当前格不可达（例如出生点被堵）：原地等待下一帧重算
        continue;
      }
      dirX = step.x;
      dirY = step.y;
    }
    moveEnemy(e, level, dirX, dirY, type.speed * dt, dt);
    e.walkPhase += dt * 7;
  }
}

// 敌人之间做简单的分离推挤，避免叠成一团
export function separateEnemies(enemies, level) {
  for (let i = 0; i < enemies.length; i++) {
    const a = enemies[i];
    if (a.state === 'dead') continue;
    for (let j = i + 1; j < enemies.length; j++) {
      const b = enemies[j];
      if (b.state === 'dead') continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius;
      if (dist >= minDist || dist < 1e-5) continue;
      const push = (minDist - dist) * 0.5;
      const nx = (dx / dist) * push;
      const ny = (dy / dist) * push;
      // 只接受不会把敌人推进墙体的推挤
      if (!circleHitsWall(level, a.x - nx, a.y - ny, a.radius)) {
        a.x -= nx;
        a.y -= ny;
      }
      if (!circleHitsWall(level, b.x + nx, b.y + ny, b.radius)) {
        b.x += nx;
        b.y += ny;
      }
    }
  }
}

export function createProjectile(payload) {
  return {
    x: payload.x,
    y: payload.y,
    vx: payload.dirX * payload.speed,
    vy: payload.dirY * payload.speed,
    speed: payload.speed,
    damage: payload.damage,
    owner: payload.owner,
    life: 4,
    z: 0.55,
  };
}

// ctx: { level, player, damagePlayer(amount) }
export function updateProjectiles(projectiles, ctx, dt, events) {
  const { level, player } = ctx;
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    const dirX = p.vx / p.speed;
    const dirY = p.vy / p.speed;
    const step = p.speed * dt;
    const wallDist = castRay(level, p.x, p.y, dirX, dirY, step + 0.2);
    const hitDist = player.alive
      ? rayCircle(p.x, p.y, dirX, dirY, player.x, player.y, player.radius)
      : -1;

    if (hitDist >= 0 && hitDist <= Math.min(wallDist, step + 0.2)) {
      const res = ctx.damagePlayer(p.damage);
      events.push({ type: 'playerHitByProjectile', x: p.x + dirX * hitDist, y: p.y + dirY * hitDist, died: res.died });
      projectiles.splice(i, 1);
      continue;
    }
    if (wallDist <= step) {
      events.push({ type: 'projectileWall', x: p.x + dirX * wallDist, y: p.y + dirY * wallDist });
      projectiles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) projectiles.splice(i, 1);
  }
}
