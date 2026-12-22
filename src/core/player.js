// 玩家状态与移动：与渲染无关，cmd 只描述意图（前进/平移/转向），便于替换输入源。

import { clamp, moveCircle, normalizeAngle } from './math.js';

export const PLAYER = {
  radius: 0.3,
  walkSpeed: 3.4,
  sprintScalar: 1.3,
  maxHealth: 100,
  eyeHeight: 0.5,
};

export function createPlayer(start) {
  return {
    x: start.x,
    y: start.y,
    angle: start.angle ?? 0,
    health: PLAYER.maxHealth,
    maxHealth: PLAYER.maxHealth,
    radius: PLAYER.radius,
    alive: true,
    bobPhase: 0,
    speedNow: 0,
  };
}

// cmd: { forward, strafe, turn, sprint }，forward/strafe ∈ [-1, 1]，turn 为弧度
export function updatePlayer(player, level, cmd, dt) {
  if (!player.alive) return { x: player.x, y: player.y };

  player.angle = normalizeAngle(player.angle + (cmd.turn ?? 0));

  let forward = clamp(cmd.forward ?? 0, -1, 1);
  let strafe = clamp(cmd.strafe ?? 0, -1, 1);
  const len = Math.hypot(forward, strafe);
  if (len > 1) {
    forward /= len;
    strafe /= len;
  }

  const dirX = Math.cos(player.angle);
  const dirY = Math.sin(player.angle);
  const rightX = -dirY;
  const rightY = dirX;
  const speed = PLAYER.walkSpeed * (cmd.sprint ? PLAYER.sprintScalar : 1);

  const moved = moveCircle(
    level,
    player.x,
    player.y,
    player.radius,
    (dirX * forward + rightX * strafe) * speed * dt,
    (dirY * forward + rightY * strafe) * speed * dt,
  );

  const travelled = Math.hypot(moved.x - player.x, moved.y - player.y);
  player.x = moved.x;
  player.y = moved.y;
  player.speedNow = travelled / Math.max(dt, 1e-6);
  player.bobPhase += player.speedNow * dt * 2.6;
  return moved;
}

export function damagePlayer(player, amount) {
  if (!player.alive) return { died: false, applied: 0 };
  player.health = Math.max(0, player.health - amount);
  if (player.health <= 0) player.alive = false;
  return { died: !player.alive, applied: amount };
}

export function healPlayer(player, amount) {
  const before = player.health;
  player.health = Math.min(player.maxHealth, player.health + amount);
  return player.health - before;
}
