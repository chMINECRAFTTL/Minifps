// 联机对局状态：本地预测 + 服务器快照校正 + 远端玩家插值渲染。
// 与单机模式共享 core 的移动/武器数值，但状态由服务器权威快照驱动。

import { LEVEL } from '../core/world.js';
import { createPlayer, updatePlayer } from '../core/player.js';
import { createArsenal, currentWeapon } from '../core/weapons.js';
import { ENEMY_TYPES } from '../core/enemies.js';
import { distance, normalizeAngle } from '../core/math.js';
import { INPUT_RATE } from './protocol.js';

const SNAP_DISTANCE = 1.1;

export function createOnlineMatch(session, loadout = null) {
  const player = createPlayer(LEVEL.playerStart);
  const arsenal = loadout ? createArsenal(loadout) : createArsenal();

  const state = {
    mode: 'playing',
    gameMode: 'online',
    level: LEVEL,
    time: 0,
    player,
    arsenal,
    enemies: [],
    projectiles: [],
    pickups: [],
    particles: [],
    particlesSeed: 0,
    fx: { shake: 0, muzzle: 0, kick: 0, hitMarker: 0, damageFlash: 0 },
    message: { text: '已连接 · 等待其他玩家', timer: 3 },
    loadout,
    scoreboard: [],
    killFeed: [],
    selfId: session.selfId,
    ping: 0,
    online: true,
    onlinePlayers: 1,
    maxPlayers: session.welcome?.maxPlayers ?? 8,
    room: session.room ?? session.welcome?.room ?? 'dm-1',
    kills: 0,
    deaths: 0,
    score: 0,
    shots: 0,
    hits: 0,
    respawnIn: 0,
    sendAccum: 0,
    seq: 0,
    localCooldown: 0,
    lastHealth: player.health,
    overrideCmd: null,
    events: [],
  };

  const unsubscribeSnapshot = session.onSnapshot((snapshot) => applySnapshot(state, snapshot));

  return {
    state,
    update(dt, cmd) {
      update(state, session, dt, cmd);
    },
    dispose() {
      unsubscribeSnapshot();
    },
  };
}

function pushEvent(state, event) {
  state.events.push(event);
}

function applySnapshot(state, snapshot) {
  if (!snapshot || !Array.isArray(snapshot.players)) return;
  state.selfId = snapshot.players.find((entry) => entry.id === state.selfId)?.id ?? state.selfId;
  state.onlinePlayers = snapshot.players.length;
  state.scoreboard = snapshot.players
    .map((entry) => ({
      id: entry.id,
      name: entry.n,
      color: entry.c,
      kills: entry.k,
      deaths: entry.d,
      self: entry.id === state.selfId,
    }))
    .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);

  const me = snapshot.players.find((entry) => entry.id === state.selfId);
  if (me) {
    state.kills = me.k;
    state.deaths = me.d;
    state.score = me.k;
  }

  const you = snapshot.you;
  if (you) {
    if (you.hp < state.lastHealth) {
      const loss = state.lastHealth - you.hp;
      state.fx.damageFlash = Math.min(1, state.fx.damageFlash + loss / 40);
      state.fx.shake = Math.min(1.2, state.fx.shake + 0.35);
      pushEvent(state, { type: 'hurt', amount: loss });
    }
    state.lastHealth = you.hp;
    state.player.health = you.hp;
    state.arsenal.ammo.shells = you.ammo === -1 ? Infinity : you.ammo;
    state.arsenal.current = you.w;
    state.respawnIn = you.rs ?? 0;

    if (!you.al && state.player.alive) {
      state.player.alive = false;
      state.message.text = '已阵亡 · 等待重生';
      state.message.timer = 2.2;
      pushEvent(state, { type: 'selfDead' });
    } else if (you.al && !state.player.alive) {
      state.player.alive = true;
      state.player.health = you.hp;
      state.player.x = you.x;
      state.player.y = you.y;
      state.lastHealth = you.hp;
      state.message.text = '重生';
      state.message.timer = 1.4;
      pushEvent(state, { type: 'selfRespawn' });
    } else if (you.al) {
      // 服务器校正：偏差过大时拉回，避免预测漂移
      if (distance(state.player.x, state.player.y, you.x, you.y) > SNAP_DISTANCE) {
        state.player.x = you.x;
        state.player.y = you.y;
      }
    }
  }

  const seen = new Set();
  for (const entry of snapshot.players) {
    if (entry.id === state.selfId) continue;
    seen.add(entry.id);
    let sprite = state.enemies.find((enemy) => enemy.id === entry.id);
    if (!sprite) {
      sprite = {
        id: entry.id,
        type: 'avatar',
        variant: entry.c ?? 0,
        name: entry.n ?? 'PLAYER',
        x: entry.x,
        y: entry.y,
        tx: entry.x,
        ty: entry.y,
        targetAngle: entry.a,
        angle: entry.a,
        radius: ENEMY_TYPES.avatar.radius,
        hp: entry.hp,
        state: entry.al ? 'chase' : 'dead',
        deadTime: entry.al ? 0 : 1,
        flash: 0,
        walkPhase: 0,
        hurt: 0,
      };
      state.enemies.push(sprite);
    }
    sprite.tx = entry.x;
    sprite.ty = entry.y;
    sprite.targetAngle = entry.a;
    sprite.hp = entry.hp;
    sprite.name = entry.n ?? sprite.name;
    sprite.variant = entry.c ?? sprite.variant;
    if (!entry.al && sprite.state !== 'dead') {
      sprite.state = 'dead';
      sprite.deadTime = 0;
    } else if (entry.al && sprite.state === 'dead') {
      sprite.state = 'chase';
      sprite.deadTime = 0;
      sprite.x = entry.x;
      sprite.y = entry.y;
    }
  }
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    if (!seen.has(state.enemies[i].id)) state.enemies.splice(i, 1);
  }

  for (const event of snapshot.ev ?? []) {
    if (event.t === 'kill') {
      const text = `${event.byName} 击杀了 ${event.toName}`;
      state.killFeed.push({ text, at: state.time });
      if (state.killFeed.length > 4) state.killFeed.shift();
      if (event.by === state.selfId) {
        state.fx.hitMarker = 0.2;
        state.hits += 1;
        pushEvent(state, { type: 'kill', name: event.toName, weapon: event.w });
      } else if (event.to === state.selfId) {
        pushEvent(state, { type: 'died', name: event.byName, weapon: event.w });
      }
    } else if (event.t === 'hit' && event.by === state.selfId) {
      state.fx.hitMarker = 0.14;
      pushEvent(state, { type: 'hit', x: event.x, y: event.y });
    } else if (event.t === 'shot' && event.id !== state.selfId) {
      pushEvent(state, { type: 'remoteShot', weapon: event.w, id: event.id });
    } else if (event.t === 'join') {
      state.message.text = `${event.name} 加入了对局`;
      state.message.timer = 2;
      pushEvent(state, { type: 'join', name: event.name });
    } else if (event.t === 'leave') {
      state.message.text = `${event.name} 离开了对局`;
      state.message.timer = 2;
    }
  }
}

function update(state, session, dt, cmd) {
  state.time += dt;
  const command = state.overrideCmd ?? cmd ?? {};
  const player = state.player;

  state.fx.shake = Math.max(0, state.fx.shake - dt * 3.2);
  state.fx.muzzle = Math.max(0, state.fx.muzzle - dt);
  state.fx.kick = Math.max(0, state.fx.kick - dt * 3.6);
  state.fx.hitMarker = Math.max(0, state.fx.hitMarker - dt);
  state.fx.damageFlash = Math.max(0, state.fx.damageFlash - dt * 2.2);
  if (state.message.timer > 0) {
    state.message.timer -= dt;
    if (state.message.timer <= 0) state.message.text = '';
  }
  state.localCooldown = Math.max(0, state.localCooldown - dt);
  state.ping = session.latency;

  if (command.switchTo && command.switchTo !== state.arsenal.current) {
    state.arsenal.current = command.switchTo;
    state.localCooldown = Math.max(state.localCooldown, 0.2);
    pushEvent(state, { type: 'switchWeapon', weapon: command.switchTo });
  }

  if (player.alive) {
    // 朝向本地即时响应；位置用同一套 core 移动做预测（turn 已在上方消费）
    player.angle = normalizeAngle(player.angle + (command.turn ?? 0));
    updatePlayer(player, state.level, { ...command, turn: 0 }, dt);

    if (command.fire && state.localCooldown <= 0) {
      const weapon = currentWeapon(state.arsenal);
      state.localCooldown = weapon.cooldown;
      state.shots += 1;
      state.fx.muzzle = 0.07;
      state.fx.kick = Math.min(1.4, state.fx.kick + weapon.recoil);
      state.fx.shake = Math.min(1.2, state.fx.shake + weapon.recoil * 0.2);
      pushEvent(state, { type: 'shot', weapon: weapon.id });
    }
  } else {
    state.fx.kick = Math.max(0, state.fx.kick - dt);
  }

  // 远端插值
  const smooth = Math.min(1, dt * 14);
  for (const sprite of state.enemies) {
    sprite.x += (sprite.tx - sprite.x) * smooth;
    sprite.y += (sprite.ty - sprite.y) * smooth;
    sprite.angle += normalizeAngle(sprite.targetAngle - sprite.angle) * Math.min(1, dt * 12);
    if (sprite.state === 'dead') sprite.deadTime += dt;
    else sprite.walkPhase += dt * 6;
  }

  // 以固定频率上行输入
  state.sendAccum += dt;
  if (state.sendAccum >= 1 / INPUT_RATE) {
    state.sendAccum = 0;
    state.seq += 1;
    session.sendInput({
      seq: state.seq,
      a: Number(player.angle.toFixed(3)),
      f: command.forward ?? 0,
      s: command.strafe ?? 0,
      fire: Boolean(command.fire),
      sw: command.switchTo ?? undefined,
    });
  }
}
