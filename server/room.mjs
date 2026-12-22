// 权威服务器房间：负责玩家状态、移动、命中判定与快照生成。
// 复用 src/core 的纯逻辑（与渲染无关），所以单机与联机共享同一套移动 / 武器数值。

import { LEVEL } from '../src/core/world.js';
import { createPlayer, damagePlayer, updatePlayer } from '../src/core/player.js';
import { canFire, createArsenal, fire, switchWeapon } from '../src/core/weapons.js';
import { castRay, normalizeAngle, rayCircle } from '../src/core/math.js';
import { MAX_PLAYERS, TICK_RATE } from '../src/net/protocol.js';

export const TICK_DT = 1 / TICK_RATE;
export const RESPAWN_MS = 2500;
export const COLORS = ['#6fd0ff', '#ff8a5c', '#9be86b', '#ffd166', '#c89bff', '#ff6b9d'];
export { MAX_PLAYERS };

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const round2 = (value) => Math.round(value * 100) / 100;
const round3 = (value) => Math.round(value * 1000) / 1000;

export function sanitizeName(raw) {
  const text = String(raw ?? '')
    .replace(/[<>&"']/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return text || 'PLAYER';
}

export function createRoom(id = 'dm-1') {
  return { id, tick: 0, players: new Map(), events: [], lastEvents: [], createdAt: Date.now() };
}

// 选离其他玩家最远的出生点
export function pickSpawn(room) {
  const spawns = LEVEL.spawns;
  let best = spawns[0];
  let bestScore = -1;
  for (const spot of spawns) {
    let nearest = Infinity;
    for (const player of room.players.values()) {
      if (!player.alive) continue;
      nearest = Math.min(nearest, Math.hypot(player.x - spot.x, player.y - spot.y));
    }
    const score = nearest === Infinity ? 999 : nearest;
    if (score > bestScore) {
      bestScore = score;
      best = spot;
    }
  }
  return best;
}

function faceCenter(spot) {
  return Math.atan2(11.5 - spot.y, 12.5 - spot.x);
}

export function addPlayer(room, { id, name }) {
  if (room.players.size >= MAX_PLAYERS) return { error: 'ROOM_FULL' };
  const used = new Set([...room.players.values()].map((player) => player.colorIndex));
  let colorIndex = 0;
  // 配色数量少于人数上限时允许重复，避免死循环
  while (used.has(colorIndex) && used.size < COLORS.length) colorIndex += 1;
  if (colorIndex >= COLORS.length) colorIndex = 0;

  const spot = pickSpawn(room);
  const player = createPlayer({ x: spot.x, y: spot.y, angle: faceCenter(spot) });
  Object.assign(player, {
    id,
    name: sanitizeName(name),
    colorIndex,
    kills: 0,
    deaths: 0,
    respawnAt: 0,
    arsenal: createArsenal({ startWeapon: 'pistol', shells: Infinity }),
    input: { forward: 0, strafe: 0, angle: player.angle, fire: false, switchTo: null },
    lastSeq: -1,
    lastSeenAt: Date.now(),
  });
  room.players.set(id, player);
  room.events.push({ t: 'join', id, name: player.name });
  return { player };
}

export function removePlayer(room, id) {
  const player = room.players.get(id);
  if (!player) return;
  room.players.delete(id);
  room.events.push({ t: 'leave', id, name: player.name });
}

function respawn(room, player, now) {
  const spot = pickSpawn(room);
  player.x = spot.x;
  player.y = spot.y;
  player.angle = faceCenter(spot);
  player.health = player.maxHealth;
  player.alive = true;
  player.respawnAt = 0;
  room.events.push({ t: 'respawn', id: player.id, x: round2(spot.x), y: round2(spot.y) });
}

export function applyInput(room, id, msg) {
  const player = room.players.get(id);
  if (!player) return;
  const seq = Number(msg.seq ?? 0);
  if (Number.isFinite(seq)) {
    if (seq <= player.lastSeq) return;
    player.lastSeq = seq;
  }
  player.input.forward = clamp(num(msg.f), -1, 1);
  player.input.strafe = clamp(num(msg.s), -1, 1);
  const angle = Number(msg.a);
  if (Number.isFinite(angle)) player.input.angle = angle;
  player.input.fire = Boolean(msg.fire);
  if (msg.sw === 'pistol' || msg.sw === 'shotgun') player.input.switchTo = msg.sw;
  player.lastSeenAt = Date.now();
}

function resolveShot(room, shooter, shot, now) {
  room.events.push({ t: 'shot', id: shooter.id, w: shot.weapon.id });
  for (const pellet of shot.pellets) {
    const angle = shooter.angle + pellet.offset;
    const dirX = Math.cos(angle);
    const dirY = Math.sin(angle);
    const wallDist = castRay(LEVEL, shooter.x, shooter.y, dirX, dirY, shot.weapon.range);

    let target = null;
    let nearest = wallDist;
    for (const other of room.players.values()) {
      if (other.id === shooter.id || !other.alive) continue;
      const dist = rayCircle(shooter.x, shooter.y, dirX, dirY, other.x, other.y, other.radius);
      if (dist >= 0 && dist < nearest) {
        target = other;
        nearest = dist;
      }
    }
    if (!target) continue;

    const result = damagePlayer(target, pellet.damage);
    room.events.push({
      t: 'hit',
      by: shooter.id,
      to: target.id,
      x: round2(shooter.x + dirX * nearest),
      y: round2(shooter.y + dirY * nearest),
    });
    if (result.died) {
      shooter.kills += 1;
      target.deaths += 1;
      target.respawnAt = now + RESPAWN_MS;
      room.events.push({
        t: 'kill',
        by: shooter.id,
        byName: shooter.name,
        to: target.id,
        toName: target.name,
        w: shot.weapon.id,
      });
      break;
    }
  }
}

export function stepRoom(room, now = Date.now()) {
  room.tick += 1;
  // 注意：room.events 保留上一帧之间产生的 join/leave，与本次 tick 的事件一起广播

  for (const player of room.players.values()) {
    if (!player.alive) {
      if (now >= player.respawnAt) respawn(room, player, now);
      continue;
    }
    if (now - player.lastSeenAt > 1500) {
      player.input.forward = 0;
      player.input.strafe = 0;
      player.input.fire = false;
    }
    player.angle = normalizeAngle(player.input.angle);
    if (player.input.switchTo) {
      switchWeapon(player.arsenal, player.input.switchTo);
      player.input.switchTo = null;
    }
    player.arsenal.cooldown = Math.max(0, player.arsenal.cooldown - TICK_DT);
    updatePlayer(player, LEVEL, { forward: player.input.forward, strafe: player.input.strafe, turn: 0 }, TICK_DT);
    if (player.input.fire && canFire(player.arsenal)) {
      const shot = fire(player.arsenal);
      if (shot) resolveShot(room, player, shot, now);
    }
  }
  room.lastEvents = room.events.slice(0, 64);
  room.events = [];
  return room.lastEvents;
}

export function buildSnapshot(room, viewerId, now = Date.now()) {
  const players = [];
  for (const player of room.players.values()) {
    players.push({
      id: player.id,
      n: player.name,
      c: player.colorIndex,
      x: round2(player.x),
      y: round2(player.y),
      a: round3(player.angle),
      hp: Math.round(player.health),
      al: player.alive ? 1 : 0,
      k: player.kills,
      d: player.deaths,
      w: player.arsenal.current,
    });
  }
  const me = room.players.get(viewerId);
  return {
    t: 'snapshot',
    tick: room.tick,
    serverNow: now,
    players,
    you: me
      ? {
          hp: Math.round(me.health),
          al: me.alive ? 1 : 0,
          k: me.kills,
          d: me.deaths,
          x: round2(me.x),
          y: round2(me.y),
          rs: me.alive ? 0 : Math.max(0, Math.ceil((me.respawnAt - now) / 100) / 10),
          ammo: me.arsenal.ammo.shells === Infinity ? -1 : me.arsenal.ammo.shells,
          w: me.arsenal.current,
        }
      : null,
    ev: room.lastEvents ?? [],
  };
}
