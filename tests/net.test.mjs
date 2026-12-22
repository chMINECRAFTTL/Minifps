// 联机房间单测：不依赖网络，直接驱动权威模拟（node --test tests/*.test.mjs）
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_PLAYERS,
  addPlayer,
  applyInput,
  buildSnapshot,
  createRoom,
  removePlayer,
  sanitizeName,
  stepRoom,
} from '../server/room.mjs';

function join(room, id, name) {
  const result = addPlayer(room, { id, name });
  assert.ok(result.player, result.error);
  return result.player;
}

test('房间：加入、离开与快照玩家列表', () => {
  const room = createRoom('t-room');
  const a = join(room, 'p1', 'Alice');
  const b = join(room, 'p2', 'Bob');
  assert.equal(room.players.size, 2);
  assert.notEqual(a.colorIndex, b.colorIndex, '两名玩家应有不同配色');

  stepRoom(room, Date.now());
  const snapshot = buildSnapshot(room, 'p1', Date.now());
  assert.equal(snapshot.players.length, 2);
  assert.ok(snapshot.you, '应返回自己的权威状态');
  assert.equal(snapshot.you.hp, 100);

  removePlayer(room, 'p2');
  assert.equal(room.players.size, 1);
});

test('房间：容量上限与名字清洗', () => {
  const room = createRoom();
  for (let i = 0; i < MAX_PLAYERS; i++) join(room, `p${i}`, `P${i}`);
  const overflow = addPlayer(room, { id: 'px', name: 'extra' });
  assert.equal(overflow.error, 'ROOM_FULL');
  assert.equal(sanitizeName('<b>hack</b>'), 'bhack/b');
  assert.equal(sanitizeName('   '), 'PLAYER');
  assert.equal(sanitizeName('a'.repeat(40)).length, 16);
});

test('移动：输入驱动服务端位移，并被墙体限制', () => {
  const room = createRoom();
  const player = join(room, 'p1', 'Mover');
  player.x = 11.5;
  player.y = 12.5;
  applyInput(room, 'p1', { seq: 1, a: 0, f: 1, s: 0 });
  const before = { x: player.x, y: player.y };
  for (let i = 0; i < 30; i++) stepRoom(room, Date.now());
  assert.ok(player.x > before.x + 1, `应向东移动，实际 ${player.x}`);
  assert.ok(player.y === before.y || Math.abs(player.y - before.y) < 0.01);
  // 继续推进直到撞到东侧墙体后停下
  for (let i = 0; i < 120; i++) stepRoom(room, Date.now());
  assert.ok(player.x < 19, '不应穿墙');
});

test('命中：射击扣血、击杀计数与死亡后不再受击', () => {
  const room = createRoom();
  const shooter = join(room, 'p1', 'Shooter');
  const victim = join(room, 'p2', 'Victim');
  room.players.forEach((player) => {
    player.x = 11.5;
    player.y = 12.5;
  });
  shooter.x = 11.5;
  shooter.y = 12.5;
  victim.x = 15.5;
  victim.y = 12.5;

  applyInput(room, 'p1', { seq: 1, a: 0, f: 0, s: 0, fire: true });
  const now = Date.now();
  let events = [];
  for (let i = 0; i < 30; i++) {
    events = stepRoom(room, now);
    if (victim.health < 100) break;
  }
  assert.ok(victim.health < 100, '目标应被命中');
  assert.ok(events.some((event) => event.t === 'shot'));
  assert.ok(events.some((event) => event.t === 'hit' && event.by === 'p1' && event.to === 'p2'));

  // 持续开火直至击杀
  let killEvent = null;
  for (let i = 0; i < 300 && !killEvent; i++) {
    killEvent = stepRoom(room, now).find((event) => event.t === 'kill') ?? null;
  }
  assert.ok(killEvent, '应产生击杀事件');
  assert.equal(shooter.kills, 1);
  assert.equal(victim.deaths, 1);
  assert.equal(victim.alive, false);

  const hpBefore = victim.health;
  for (let i = 0; i < 30; i++) stepRoom(room, now);
  assert.equal(victim.health, hpBefore, '死亡玩家不应继续掉血');
});

test('重生：等待后满血回到出生点并广播事件', () => {
  const room = createRoom();
  const player = join(room, 'p1', 'Solo');
  player.health = 1;
  player.alive = false;
  player.respawnAt = Date.now() - 1;
  const events = stepRoom(room, Date.now());
  assert.equal(player.alive, true);
  assert.equal(player.health, player.maxHealth);
  assert.ok(events.some((event) => event.t === 'respawn'));
});

test('墙体：隔着墙不会命中', () => {
  const room = createRoom();
  const shooter = join(room, 'p1', 'A');
  const victim = join(room, 'p2', 'B');
  // 地图 (12,12) 与 (21,12) 之间隔着 x=19 的墙
  shooter.x = 11.5;
  shooter.y = 12.5;
  victim.x = 21.5;
  victim.y = 12.5;
  applyInput(room, 'p1', { seq: 1, a: 0, f: 0, s: 0, fire: true });
  const now = Date.now();
  for (let i = 0; i < 30; i++) stepRoom(room, now);
  assert.equal(victim.health, 100, '墙后目标不应被命中');
});

test('快照：无限弹药以 -1 表示，JSON 可安全序列化', () => {
  const room = createRoom();
  join(room, 'p1', 'Ammo');
  stepRoom(room, Date.now());
  const snapshot = buildSnapshot(room, 'p1', Date.now());
  assert.equal(snapshot.you.ammo, -1);
  const roundTrip = JSON.parse(JSON.stringify(snapshot));
  assert.equal(roundTrip.you.ammo, -1);
  assert.ok(roundTrip.players.length === 1);
});
