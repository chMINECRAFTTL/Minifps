// 核心逻辑单测（不依赖浏览器）：node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import { LEVEL } from '../src/core/world.js';
import {
  castRay,
  circleHitsWall,
  createRng,
  moveCircle,
  rayCircle,
} from '../src/core/math.js';
import {
  GAME_MODES,
  accuracy,
  createGame,
  shoot,
  startGame,
  updateGame,
} from '../src/core/game.js';
import { ENEMY_TYPES, spawnEnemy } from '../src/core/enemies.js';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/core/settings.js';
import { sanitizeLoadout } from '../src/core/loadout.js';

test('关卡：所有空地连通且出生点可达', () => {
  const { width, height, cells } = LEVEL;
  const start = [Math.floor(LEVEL.playerStart.x), Math.floor(LEVEL.playerStart.y)];
  const seen = new Uint8Array(width * height);
  seen[start[1] * width + start[0]] = 1;
  const stack = [start];
  let reached = 0;
  while (stack.length) {
    const [x, y] = stack.pop();
    reached += 1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const index = ny * width + nx;
      if (seen[index] || cells[index] > 0) continue;
      seen[index] = 1;
      stack.push([nx, ny]);
    }
  }
  const floor = cells.reduce((sum, cell) => sum + (cell === 0 ? 1 : 0), 0);
  assert.equal(reached, floor);

  for (const spot of [...LEVEL.spawns, ...LEVEL.supplySpots]) {
    assert.equal(seen[Math.floor(spot.y) * width + Math.floor(spot.x)], 1);
  }
});

test('物理：高速位移不会穿墙', () => {
  const { x, y } = LEVEL.playerStart;
  const moved = moveCircle(LEVEL, x, y, 0.3, -50, 0);
  assert.ok(moved.hitX, '应当撞到西侧的金属柱');
  assert.ok(moved.x > 4.5, `应停在墙外，实际 x=${moved.x}`);
  assert.equal(circleHitsWall(LEVEL, moved.x, moved.y, 0.3), false);
});

test('射线：圆求交与墙体距离', () => {
  assert.ok(Math.abs(rayCircle(0, 0, 1, 0, 5, 0, 1) - 4) < 1e-6);
  assert.equal(rayCircle(0, 0, 1, 0, 5, 3, 1), -1);
  const wallDist = castRay(LEVEL, 11.5, 12.5, 1, 0, 40);
  assert.ok(wallDist > 7 && wallDist < 8, `东侧墙距离应约 7.5，实际 ${wallDist}`);
});

test('战斗：命中最近的敌人，墙后的目标不受影响', () => {
  const game = createGame(LEVEL, createRng(12345));
  startGame(game, { mode: GAME_MODES.DUEL });
  game.spawnQueue.length = 0;
  game.enemies.length = 0;
  game.player.x = 11.5;
  game.player.y = 12.5;
  game.player.angle = 0;

  const near = spawnEnemy('grunt', 14.5, 12.5, createRng(1));
  const hidden = spawnEnemy('grunt', 21.5, 12.5, createRng(2));
  near.state = 'chase';
  hidden.state = 'chase';
  game.enemies.push(hidden, near);

  game.arsenal.current = 'pistol';
  game.arsenal.cooldown = 0;
  const shot = shoot(game);

  assert.ok(shot, '应当成功开火');
  assert.ok(near.hp < ENEMY_TYPES.grunt.hp, '最近的敌人应被命中');
  assert.equal(hidden.hp, ENEMY_TYPES.grunt.hp, '墙后敌人不应被命中');
  assert.equal(game.hits, 1);
});

test('武器：霰弹枪消耗备弹并进入冷却', () => {
  const game = createGame(LEVEL, createRng(77));
  startGame(game, { mode: GAME_MODES.DUEL });
  game.spawnQueue.length = 0;
  game.enemies.length = 0;
  game.arsenal.current = 'shotgun';
  game.arsenal.ammo.shells = 3;
  game.arsenal.cooldown = 0;

  assert.ok(shoot(game));
  assert.equal(game.arsenal.ammo.shells, 2);
  assert.ok(game.arsenal.cooldown > 0);
  assert.equal(shoot(game), null, '冷却期间不能连续开火');
});

test('AI：无视野的敌人会绕过墙体接近玩家', () => {
  const game = createGame(LEVEL, createRng(4242));
  startGame(game, { mode: GAME_MODES.DUEL });
  game.spawnQueue.length = 0;
  game.enemies.length = 0;
  game.player.x = 11.5;
  game.player.y = 12.5;

  const enemy = spawnEnemy('grunt', 3.5, 2.5, createRng(9)); // 左上房间，与玩家不通视
  enemy.state = 'chase';
  game.enemies.push(enemy);

  const startDist = Math.hypot(enemy.x - game.player.x, enemy.y - game.player.y);
  for (let i = 0; i < 60 * 14 && game.mode === 'playing'; i++) {
    updateGame(game, 1 / 60, {});
  }
  const endDist = Math.hypot(enemy.x - game.player.x, enemy.y - game.player.y);
  assert.ok(endDist < startDist - 6, `敌人应明显接近玩家：${startDist.toFixed(1)} → ${endDist.toFixed(1)}`);
});

test('流程：清空三波后进入胜利结算', () => {
  const game = createGame(LEVEL, createRng(99));
  startGame(game, { mode: GAME_MODES.DUEL });

  const wavesSeen = new Set();
  let frames = 0;
  while (game.mode === 'playing' && frames < 60 * 240) {
    for (const enemy of game.enemies) {
      if (enemy.state !== 'dead') {
        enemy.hp = 0;
        enemy.state = 'dead';
        enemy.deadTime = 0;
      }
    }
    game.spawnQueue.length = 0;
    updateGame(game, 1 / 60, {});
    wavesSeen.add(game.waveIndex);
    frames += 1;
  }

  assert.equal(game.mode, 'victory');
  assert.equal(wavesSeen.size, 3);
  assert.ok(game.score > 0);
});

test('训练场：无限弹药且靶子会复位', () => {
  const game = createGame(LEVEL, createRng(5));
  startGame(game, { mode: GAME_MODES.TRAINING });

  assert.equal(game.arsenal.ammo.shells, Infinity);
  assert.ok(game.enemies.length >= 5);
  assert.ok(game.enemies.every((enemy) => enemy.type === 'dummy'));

  const target = game.enemies[0];
  game.enemies = [target];
  game.player.x = target.x - 2;
  game.player.y = target.y;
  game.player.angle = 0;
  game.arsenal.current = 'shotgun';

  for (let i = 0; i < 4 && target.state !== 'dead'; i++) {
    game.arsenal.cooldown = 0;
    shoot(game);
  }
  assert.equal(target.state, 'dead', '靶子应被击倒');
  assert.equal(game.arsenal.ammo.shells, Infinity, '训练场不消耗备弹');

  for (let i = 0; i < 60 * 3; i++) updateGame(game, 1 / 60, {});
  assert.notEqual(target.state, 'dead', '靶子应自动复位');
  assert.equal(target.hp, target.maxHp);
});

test('设置与配装：非法输入被收敛', () => {
  const settings = sanitizeSettings({
    sensitivity: 99,
    fov: -10,
    crosshair: 'red',
    masterVolume: 3,
    screenShake: -1,
  });
  assert.equal(settings.sensitivity, 3);
  assert.equal(settings.fov, 60);
  assert.equal(settings.crosshair, DEFAULT_SETTINGS.crosshair);
  assert.equal(settings.masterVolume, 1);
  assert.equal(settings.screenShake, 0);

  const loadout = sanitizeLoadout({
    weapons: { pistol: { name: '<script>', paint: 'nope', charm: 'skull' } },
    startWeapon: 'railgun',
    shells: 999,
  });
  assert.equal(loadout.weapons.pistol.name, 'script');
  assert.equal(loadout.weapons.pistol.paint, 'gunmetal');
  assert.equal(loadout.weapons.pistol.charm, 'skull');
  assert.equal(loadout.startWeapon, 'pistol');
  assert.equal(loadout.shells, 32);
});

test('统计：命中率计算', () => {
  const game = createGame(LEVEL, createRng(1));
  startGame(game, { mode: GAME_MODES.DUEL });
  game.shots = 4;
  game.hits = 1;
  assert.equal(accuracy(game), 25);
  game.shots = 0;
  assert.equal(accuracy(game), 0);
});
