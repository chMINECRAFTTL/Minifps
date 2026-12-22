// 应用入口：把输入 / 渲染 / 界面 / 音频串起来，本身不包含玩法规则。

import { LEVEL } from './core/world.js';
import {
  GAME_MODES,
  accuracy,
  createGame,
  resetGame,
  startGame,
  updateGame,
} from './core/game.js';
import { createPlayer } from './core/player.js';
import { WEAPONS } from './core/weapons.js';
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from './core/settings.js';
import {
  CHARMS,
  MAX_NAME_LENGTH,
  PAINTS,
  SPRAYS,
  defaultLoadout,
  loadLoadout,
  loadoutSummary,
  saveLoadout,
} from './core/loadout.js';
import { createRenderer } from './render/raycaster.js';
import { createHud } from './ui/hud.js';
import { createInput } from './ui/input.js';
import { createScreens } from './ui/screens.js';
import { createArmoryPreview } from './ui/armoryPreview.js';
import { createSfx } from './audio/sfx.js';
import { createMusic } from './audio/music.js';
import { resumeAudio } from './audio/context.js';
import { NET_PROTOCOL, defaultEndpoint } from './net/protocol.js';
import { NET_STATUS, createNetSession } from './net/session.js';
import { createOnlineMatch } from './net/match.js';

const $ = (id) => document.getElementById(id);

const canvas = $('view');
const renderer = createRenderer(canvas);
const hud = createHud();
const screens = createScreens();
const preview = createArmoryPreview($('armory-canvas'));

const settings = loadSettings();
let loadout = loadLoadout();
const sfx = createSfx(() => settings);
const music = createMusic(() => settings);

const NICK_KEY = 'minifps.nick.v1';
let nickname = (() => {
  try {
    return localStorage.getItem(NICK_KEY) ?? '';
  } catch {
    return '';
  }
})();
const net = createNetSession({ endpoint: defaultEndpoint(), name: nickname });
let onlineMatch = null;
let onlineActive = false;

const game = createGame(LEVEL);
game.loadout = loadout;

const demo = createDemoState();
let mode = GAME_MODES.DUEL;
let running = false;
let paused = false;
let muted = false;
let endTimer = null;
let settingsReturn = 'screen-menu';
let armoryWeapon = 'pistol';
let elapsed = 0;

const CROSSHAIR_COLORS = ['#fff5e1', '#ff9f45', '#6fe07a', '#7ef0ff', '#ff5b7a'];

// ---------------- 主界面动态背景 ----------------

function createDemoState() {
  const start = LEVEL.playerStart;
  return {
    level: LEVEL,
    player: createPlayer(start),
    enemies: [],
    projectiles: [],
    pickups: [],
    particles: [],
    fx: { shake: 0, muzzle: 0, kick: 0, hitMarker: 0, damageFlash: 0 },
    arsenal: { current: 'pistol', ammo: { bullets: Infinity, shells: 0 } },
    loadout,
    showViewmodel: false,
    time: 0,
  };
}

function updateDemo(dt) {
  demo.time += dt;
  demo.player.angle += dt * 0.075;
  demo.player.bobPhase += dt * 0.6;
}

// ---------------- 输入 ----------------

const input = createInput(canvas, {
  onRestart: () => {
    if (running || screens.current === 'screen-end') launch(mode);
  },
  onMute: toggleMute,
  onEscape: handleEscape,
  onLockChange: (locked) => {
    if (!locked && running && !paused) pauseGame();
  },
});

canvas.addEventListener('click', () => {
  if (running && !paused && !input.state.locked) input.requestLock();
});

// ---------------- 画面尺寸 ----------------

function resizeCanvas() {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const height = 540;
  const width = Math.round(Math.min(1400, Math.max(420, height * aspect)));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    renderer.resize();
  }
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ---------------- 设置 ----------------

const SLIDERS = [
  { id: 'set-sensitivity', out: 'val-sensitivity', key: 'sensitivity', format: (v) => v.toFixed(2) },
  { id: 'set-fov', out: 'val-fov', key: 'fov', format: (v) => `${Math.round(v)}°` },
  { id: 'set-master', out: 'val-master', key: 'masterVolume', format: (v) => `${Math.round(v * 100)}%` },
  { id: 'set-music', out: 'val-music', key: 'musicVolume', format: (v) => `${Math.round(v * 100)}%` },
  { id: 'set-sfx', out: 'val-sfx', key: 'sfxVolume', format: (v) => `${Math.round(v * 100)}%` },
  { id: 'set-shake', out: 'val-shake', key: 'screenShake', format: (v) => `${Math.round(v * 100)}%` },
];

function syncSettingsUI() {
  for (const slider of SLIDERS) {
    const inputEl = $(slider.id);
    const outEl = $(slider.out);
    if (!inputEl) continue;
    inputEl.value = String(settings[slider.key]);
    outEl.textContent = slider.format(settings[slider.key]);
  }
  for (const swatch of $('set-crosshair').children) {
    swatch.classList.toggle('is-active', swatch.dataset.color === settings.crosshair);
  }
}

function applySettings({ persist = true } = {}) {
  hud.setCrosshairColor(settings.crosshair);
  sfx.refreshVolume();
  music.refreshVolume();
  syncSettingsUI();
  if (persist) saveSettings(settings);
}

function buildSettingsControls() {
  for (const slider of SLIDERS) {
    const inputEl = $(slider.id);
    if (!inputEl) continue;
    inputEl.addEventListener('input', () => {
      settings[slider.key] = Number(inputEl.value);
      $(slider.out).textContent = slider.format(settings[slider.key]);
      applySettings();
    });
  }

  const swatches = $('set-crosshair');
  swatches.innerHTML = '';
  for (const color of CROSSHAIR_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.dataset.color = color;
    btn.style.background = color;
    btn.title = color;
    btn.addEventListener('click', () => {
      settings.crosshair = color;
      applySettings();
    });
    swatches.appendChild(btn);
  }
  syncSettingsUI();
}

// ---------------- 仓库 ----------------

function persistLoadout() {
  saveLoadout(loadout);
  game.loadout = loadout;
  demo.loadout = loadout;
}

function refreshArmory() {
  const cfg = loadout.weapons[armoryWeapon];
  $('armory-name').value = cfg.name;
  $('armory-name-count').textContent = `${cfg.name.length}/${MAX_NAME_LENGTH}`;
  $('armory-tabs').querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('is-active', tab.dataset.weapon === armoryWeapon);
  });
  for (const btn of $('armory-paints').children) {
    btn.classList.toggle('is-active', btn.dataset.paint === cfg.paint);
  }
  for (const chip of $('armory-charms').children) {
    chip.classList.toggle('is-active', chip.dataset.charm === cfg.charm);
  }
  for (const chip of $('armory-sprays').children) {
    chip.classList.toggle('is-active', chip.dataset.spray === cfg.spray);
  }
  const summary = loadoutSummary(loadout, armoryWeapon);
  $('armory-summary').innerHTML =
    `<b>${summary.name}</b><br>涂装：${summary.paint.name} · 挂饰：${summary.charm} · 喷漆：${summary.spray}`;
}

function buildArmoryControls() {
  const paintWrap = $('armory-paints');
  paintWrap.innerHTML = '';
  for (const paint of PAINTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch';
    btn.dataset.paint = paint.id;
    btn.title = paint.name;
    btn.style.background = `linear-gradient(140deg, ${paint.main}, ${paint.dark})`;
    btn.addEventListener('click', () => {
      loadout.weapons[armoryWeapon].paint = paint.id;
      persistLoadout();
      refreshArmory();
    });
    paintWrap.appendChild(btn);
  }

  const charmWrap = $('armory-charms');
  charmWrap.innerHTML = '';
  for (const charm of CHARMS) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.dataset.charm = charm.id;
    chip.textContent = charm.name;
    chip.addEventListener('click', () => {
      loadout.weapons[armoryWeapon].charm = charm.id;
      persistLoadout();
      refreshArmory();
    });
    charmWrap.appendChild(chip);
  }

  const sprayWrap = $('armory-sprays');
  sprayWrap.innerHTML = '';
  for (const spray of SPRAYS) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.dataset.spray = spray.id;
    chip.textContent = spray.name;
    chip.addEventListener('click', () => {
      loadout.weapons[armoryWeapon].spray = spray.id;
      persistLoadout();
      refreshArmory();
    });
    sprayWrap.appendChild(chip);
  }

  $('armory-name').addEventListener('input', (event) => {
    const value = event.target.value.replace(/[<>&"]/g, '').slice(0, MAX_NAME_LENGTH);
    event.target.value = value;
    $('armory-name-count').textContent = `${value.length}/${MAX_NAME_LENGTH}`;
    if (!value.trim()) return;
    loadout.weapons[armoryWeapon].name = value;
    persistLoadout();
    refreshArmory();
  });

  $('armory-tabs').addEventListener('click', (event) => {
    const tab = event.target.closest('.tab');
    if (!tab) return;
    armoryWeapon = tab.dataset.weapon;
    refreshArmory();
  });

  $('btn-armory-reset').addEventListener('click', () => {
    const base = defaultLoadout().weapons[armoryWeapon];
    loadout.weapons[armoryWeapon] = { ...base };
    persistLoadout();
    refreshArmory();
  });

  refreshArmory();
}

// ---------------- 武器配置 ----------------

function buildLoadoutScreen() {
  const wrap = $('loadout-weapons');
  wrap.innerHTML = '';
  for (const id of ['pistol', 'shotgun']) {
    const weapon = WEAPONS[id];
    const summary = loadoutSummary(loadout, id);
    const dps = (weapon.damage * weapon.pellets) / weapon.cooldown;
    const card = document.createElement('div');
    card.className = `loadout-card${loadout.startWeapon === id ? ' is-active' : ''}`;
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.innerHTML = `
      <h3>${summary.name}</h3>
      <span class="meta">${summary.paint.name} · ${summary.charm} · ${summary.spray}</span>
      <div class="stat-line"><span>威力</span><div class="mini-bar"><i style="width:${Math.min(100, Math.round((weapon.damage * weapon.pellets) / 1.2))}%"></i></div></div>
      <div class="stat-line"><span>射速</span><div class="mini-bar"><i style="width:${Math.min(100, Math.round(dps / 1.6))}%"></i></div></div>
      <div class="stat-line"><span>弹丸</span><div class="mini-bar"><i style="width:${Math.min(100, weapon.pellets * 11)}%"></i></div></div>
      <span class="meta">${weapon.ammoType === 'bullets' ? '弹药：无限' : `弹药：${loadout.shells} 发霰弹`}</span>
      <span class="meta">${loadout.startWeapon === id ? '▶ 当前出生武器' : '点击设为出生武器'}</span>
    `;
    card.addEventListener('click', () => {
      loadout.startWeapon = id;
      persistLoadout();
      buildLoadoutScreen();
    });
    wrap.appendChild(card);
  }
  $('loadout-shells').value = String(loadout.shells);
  $('val-shells').textContent = `${loadout.shells} 发`;
}

$('loadout-shells').addEventListener('input', (event) => {
  loadout.shells = Number(event.target.value);
  $('val-shells').textContent = `${loadout.shells} 发`;
  persistLoadout();
  buildLoadoutScreen();
});

$('btn-loadout-reset').addEventListener('click', () => {
  loadout = defaultLoadout();
  persistLoadout();
  buildLoadoutScreen();
});

// ---------------- 联机界面 ----------------

function refreshNetStatus(status, reason) {
  const box = $('net-status');
  box.classList.toggle('is-error', status === 'error');
  box.classList.toggle('is-ok', status === 'online');
  const labels = {
    offline: '离线 · 未连接',
    connecting: '连接中…',
    online: '已连接 · 可进入对局',
    error: `连接失败 · ${reason ?? ''}`,
  };
  $('net-status-text').textContent = labels[status] ?? status;
  const btn = $('btn-net-connect');
  btn.textContent = status === NET_STATUS.ONLINE ? '进入对局' : '连接并进入';
}

function refreshLobby(snapshot) {
  const lobby = $('net-lobby');
  if (net.status !== NET_STATUS.ONLINE) {
    lobby.classList.add('hidden');
    return;
  }
  const players = snapshot?.players ?? [];
  lobby.classList.remove('hidden');
  $('net-room').textContent = net.room ?? 'dm-1';
  $('net-count').textContent = String(players.length || net.players || 0);
  const list = $('net-players');
  list.textContent = '';
  if (!players.length) {
    const li = document.createElement('li');
    li.textContent = '等待玩家加入…';
    list.append(li);
    return;
  }
  for (const player of players) {
    const li = document.createElement('li');
    li.textContent = `${player.n}　${player.k} / ${player.d}`;
    if (player.id === net.selfId) li.className = 'is-self';
    list.append(li);
  }
}

function buildNetScreen() {
  const list = $('net-protocol');
  list.innerHTML = `
    <li>协议 v${NET_PROTOCOL.version} · 传输 ${NET_PROTOCOL.transport} · 服务端 ${NET_PROTOCOL.tickRate}Hz 权威快照</li>
    <li>上行：${NET_PROTOCOL.clientMessages.join(' / ')}</li>
    <li>下行：${NET_PROTOCOL.serverMessages.join(' / ')}</li>
    <li>同房间最多 ${NET_PROTOCOL.maxPlayers} 人 · 命中与击杀由服务端判定</li>
  `;
  $('net-endpoint').textContent = net.endpoint.replace(/^wss?:\/\//, '');
  $('net-name').value = nickname;
  refreshNetStatus(net.status, net.reason);
  refreshLobby(null);
}

net.onStatus((status, reason) => {
  refreshNetStatus(status, reason);
  refreshLobby(null);
  if (status !== NET_STATUS.ONLINE && onlineActive) {
    if (onlineMatch) {
      onlineMatch.state.message.text = '与服务器断开连接';
      onlineMatch.state.message.timer = 6;
    }
    if (!paused) pauseGame();
    $('net-detail').textContent = `连接已断开：${reason ?? '未知原因'}。请返回主界面重新连接。`;
  }
});

net.onSnapshot((snapshot) => {
  if (screens.current === 'screen-net') refreshLobby(snapshot);
});

$('btn-net-connect').addEventListener('click', async () => {
  if (net.status === NET_STATUS.ONLINE) {
    launchOnline();
    return;
  }
  const btn = $('btn-net-connect');
  const rawName = $('net-name').value.trim().replace(/[<>&"']/g, '').slice(0, 16);
  nickname = rawName || `PLAYER${Math.floor(Math.random() * 90 + 10)}`;
  $('net-name').value = nickname;
  try {
    localStorage.setItem(NICK_KEY, nickname);
  } catch {
    /* 忽略隐私模式下的写入失败 */
  }
  btn.disabled = true;
  btn.textContent = '连接中…';
  const result = await net.connect(nickname);
  btn.disabled = false;
  refreshNetStatus(net.status, net.reason);
  if (!result.ok) {
    $('net-detail').textContent = `连接失败：${result.reason}`;
    return;
  }
  $('net-detail').textContent = `已加入房间 ${net.room ?? 'dm-1'}，正在进入对局…`;
  await launchOnline();
});

$('btn-net-training').addEventListener('click', () => launch(GAME_MODES.TRAINING));

// ---------------- 加载与开局 ----------------

function singlePlayerLoadingSteps() {
  return [
    { text: '生成程序化贴图与精灵…', percent: 24, action: () => renderer.resize() },
    {
      text: '构建关卡网格与寻路距离场…',
      percent: 52,
      action: () => startGame(game, { mode, loadout }),
    },
    { text: '载入仓库配装与外观…', percent: 76, action: () => { game.loadout = loadout; } },
    { text: '同步设置与音频…', percent: 94, action: () => applySettings({ persist: false }) },
    { text: '就绪', percent: 100, action: () => {} },
  ];
}

function onlineLoadingSteps() {
  return [
    { text: '生成程序化贴图与精灵…', percent: 22, action: () => renderer.resize() },
    {
      text: '同步房间与玩家状态…',
      percent: 56,
      action: () => {
        if (onlineMatch) onlineMatch.dispose();
        onlineMatch = createOnlineMatch(net, loadout);
        onlineActive = true;
      },
    },
    { text: '对齐服务器快照…', percent: 78, action: () => {} },
    { text: '同步设置与音频…', percent: 94, action: () => applySettings({ persist: false }) },
    { text: '就绪', percent: 100, action: () => {} },
  ];
}

function playLoading(steps) {
  return new Promise((resolve) => {
    const fill = $('loading-fill');
    const pct = $('loading-pct');
    const status = $('loading-status');
    $('loading-title').textContent =
      mode === GAME_MODES.ONLINE
        ? '加入联机对局'
        : mode === GAME_MODES.TRAINING
          ? '进入训练场'
          : '部署中';
    fill.style.width = '0%';
    pct.textContent = '0%';
    let index = 0;
    const step = () => {
      if (index >= steps.length) {
        resolve();
        return;
      }
      const current = steps[index++];
      status.textContent = current.text;
      fill.style.width = `${current.percent}%`;
      pct.textContent = `${current.percent}%`;
      current.action();
      setTimeout(step, 170);
    };
    step();
  });
}

async function launch(nextMode) {
  mode = nextMode;
  running = false;
  paused = false;
  endTimer = null;
  if (nextMode !== GAME_MODES.ONLINE) {
    if (onlineMatch) {
      onlineMatch.dispose();
      onlineMatch = null;
    }
    onlineActive = false;
  }
  input.setEnabled(false);
  input.exitLock();
  hud.show(false);
  screens.show('screen-loading');
  await playLoading(nextMode === GAME_MODES.ONLINE ? onlineLoadingSteps() : singlePlayerLoadingSteps());
  beginPlay();
}

async function launchOnline() {
  if (net.status !== NET_STATUS.ONLINE) return;
  await launch(GAME_MODES.ONLINE);
}

function beginPlay() {
  running = true;
  paused = false;
  screens.hideAll();
  hud.show(true);
  hud.setHint(true);
  input.setEnabled(true);
  input.requestLock();
  resumeAudio();
  if (!muted) music.start();
  hud.update(onlineActive && onlineMatch ? onlineMatch.state : game);
}

function pauseGame() {
  if (!running || paused) return;
  paused = true;
  input.setEnabled(false);
  input.exitLock();
  hud.setHint(false);
  screens.show('screen-pause');
}

function resumeGame() {
  if (!running) return;
  paused = false;
  screens.hideAll();
  hud.show(true);
  hud.setHint(true);
  input.setEnabled(true);
  input.requestLock();
}

function quitToMenu() {
  running = false;
  paused = false;
  if (endTimer) clearTimeout(endTimer);
  endTimer = null;
  input.setEnabled(false);
  input.exitLock();
  hud.show(false);
  if (onlineMatch) {
    onlineMatch.dispose();
    onlineMatch = null;
  }
  if (onlineActive) {
    onlineActive = false;
    net.disconnect();
  }
  resetGame(game, { mode: GAME_MODES.DUEL, loadout });
  screens.show('screen-menu');
  if (!muted) music.start();
}

function scheduleEnd(victory) {
  if (endTimer) clearTimeout(endTimer);
  endTimer = setTimeout(() => showEnd(victory), victory ? 1500 : 1100);
}

function showEnd(victory) {
  running = false;
  paused = false;
  input.setEnabled(false);
  input.exitLock();
  hud.show(false);

  const title = $('end-title');
  title.textContent = victory ? '区域已清空' : '你已阵亡';
  title.classList.toggle('dead', !victory);
  $('end-subtitle').textContent = victory
    ? '三波敌人全部清除，中继站守住了。'
    : `倒在第 ${game.waveIndex + 1} 波，再来一次。`;

  const stats = [
    [game.kills, '击倒'],
    [game.score, '得分'],
    [`${accuracy(game)}%`, '命中率'],
    [`${game.waveIndex + 1}`, '到达波次'],
    [Math.round(game.player.health), '剩余生命'],
    [`${Math.round(game.time)}s`, '用时'],
  ];
  $('end-stats').innerHTML = stats
    .map(([value, label]) => `<div><b>${value}</b><span>${label}</span></div>`)
    .join('');

  screens.show('screen-end');
}

function handleEscape() {
  if (running) {
    if (paused) resumeGame();
    else pauseGame();
    return;
  }
  const current = screens.current;
  if (!current || current === 'screen-menu') return;
  if (current === 'screen-settings') {
    screens.show(settingsReturn);
    return;
  }
  screens.show('screen-menu');
}

function toggleMute() {
  muted = !muted;
  sfx.setMuted(muted);
  music.setMuted(muted);
  if (!muted) {
    resumeAudio();
    music.start();
  }
  if (running) {
    const active = onlineMatch ? onlineMatch.state : game;
    active.message.text = muted ? '已静音' : '音效开启';
    active.message.timer = 1.2;
  }
}

// ---------------- 事件 → 表现 ----------------

function handleEvents(events) {
  for (const event of events) {
    switch (event.type) {
      case 'shot':
        sfx.play(event.weapon === 'shotgun' ? 'shotgun' : 'pistol');
        break;
      case 'hit':
        sfx.play('hit');
        break;
      case 'kill':
        sfx.play('kill');
        break;
      case 'hurt':
        sfx.play('hurt');
        break;
      case 'enemyAttack':
        sfx.play('attack');
        break;
      case 'enemyShoot':
        sfx.play('enemyShoot');
        break;
      case 'pickup':
        sfx.play('pickup');
        break;
      case 'waveStart':
        sfx.play('wave');
        break;
      case 'spawn':
        sfx.play('spawn');
        break;
      case 'switchWeapon':
        sfx.play('switch');
        break;
      case 'victory':
        sfx.play('victory');
        scheduleEnd(true);
        break;
      case 'dead':
        sfx.play('dead');
        scheduleEnd(false);
        break;
      case 'remoteShot':
        sfx.play(event.weapon === 'shotgun' ? 'shotgun' : 'pistol');
        break;
      case 'selfDead':
        sfx.play('dead');
        break;
      case 'selfRespawn':
        sfx.play('pickup');
        break;
      case 'died':
        sfx.play('hurt');
        break;
      case 'join':
        sfx.play('spawn');
        break;
      default:
        break;
    }
  }
}

// 联机事件由 src/net/match.js 采集，这里统一消费
function drainOnlineEvents(state) {
  if (!state.events.length) return;
  const events = state.events.splice(0, state.events.length);
  handleEvents(events);
}

// ---------------- 主循环 ----------------

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  elapsed += dt;

  const online = onlineActive && onlineMatch;

  if (running && !paused && (online || game.mode === 'playing')) {
    const cmd = input.consume(settings);
    if (online) {
      onlineMatch.update(dt, cmd);
      drainOnlineEvents(onlineMatch.state);
      hud.update(onlineMatch.state);
      hud.setHint(!input.state.locked);
    } else {
      const events = updateGame(game, dt, cmd);
      handleEvents(events);
      hud.update(game);
      hud.setHint(!input.state.locked);
    }
  } else if (running) {
    if (!online) {
      updateGame(game, dt, {});
      hud.update(game);
    }
  } else {
    updateDemo(dt);
  }

  if (screens.current === 'screen-armory') {
    preview.render(loadout, armoryWeapon, elapsed);
  }

  renderer.render(running ? (onlineActive && onlineMatch ? onlineMatch.state : game) : demo, {
    fov: settings.fov,
    shake: settings.screenShake,
  });

  requestAnimationFrame(frame);
}

let lastFrame = performance.now();
requestAnimationFrame(frame);

// ---------------- 界面按钮 ----------------

$('menu-duel').addEventListener('click', () => launch(GAME_MODES.DUEL));
$('menu-training').addEventListener('click', () => launch(GAME_MODES.TRAINING));
$('menu-net').addEventListener('click', () => {
  screens.show('screen-net');
  buildNetScreen();
});
$('menu-armory').addEventListener('click', () => {
  refreshArmory();
  screens.show('screen-armory');
});
$('menu-loadout').addEventListener('click', () => {
  buildLoadoutScreen();
  screens.show('screen-loadout');
});
$('menu-settings').addEventListener('click', () => {
  settingsReturn = 'screen-menu';
  syncSettingsUI();
  screens.show('screen-settings');
});

$('btn-settings-back').addEventListener('click', () => screens.show(settingsReturn));
$('btn-settings-reset').addEventListener('click', () => {
  Object.assign(settings, DEFAULT_SETTINGS);
  applySettings();
});
$('btn-armory-back').addEventListener('click', () => screens.show('screen-menu'));
$('btn-loadout-back').addEventListener('click', () => screens.show('screen-menu'));
$('btn-net-back').addEventListener('click', () => screens.show('screen-menu'));
$('btn-resume').addEventListener('click', resumeGame);
$('btn-pause-settings').addEventListener('click', () => {
  settingsReturn = 'screen-pause';
  syncSettingsUI();
  screens.show('screen-settings');
});
$('btn-pause-quit').addEventListener('click', quitToMenu);
$('btn-end-retry').addEventListener('click', () => launch(mode));
$('btn-end-menu').addEventListener('click', quitToMenu);

// ---------------- 初始化 ----------------

buildSettingsControls();
buildArmoryControls();
buildLoadoutScreen();
buildNetScreen();
applySettings();
hud.show(false);
screens.show('screen-menu');

// 首次交互时解锁音频（浏览器自动播放策略）
function unlockAudio() {
  resumeAudio();
  if (!muted) music.start();
}
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

// 调试/自动化入口：便于无头浏览器验证与手动调试
window.__MINIFPS__ = {
  game,
  settings,
  loadout,
  screens,
  input,
  sfx,
  music,
  net,
  launch,
  launchOnline,
  beginPlay,
  pauseGame,
  resumeGame,
  quitToMenu,
  setMode(next) {
    mode = next;
  },
  get running() {
    return running;
  },
  get mode() {
    return mode;
  },
  // 联机对局状态（未进入联机时为 null）
  get online() {
    return onlineMatch ? onlineMatch.state : null;
  },
  get onlineActive() {
    return onlineActive;
  },
  // 自动化测试用：直接注入一帧输入，绕过键鼠
  setOverrideCmd(cmd) {
    if (onlineMatch) onlineMatch.state.overrideCmd = cmd;
  },
};
