// HUD：只做「状态 → DOM」的投影，不参与任何游戏逻辑。

import { accuracy, ammoDisplay, waveProgress, GAME_MODES } from '../core/game.js';
import { loadoutSummary } from '../core/loadout.js';

export function createHud() {
  const hud = document.getElementById('hud');
  const hpValue = document.getElementById('hp-value');
  const hpBar = document.getElementById('hp-bar');
  const weaponName = document.getElementById('weapon-name');
  const ammoValue = document.getElementById('ammo-value');
  const ammoReserve = document.getElementById('ammo-reserve');
  const modeLabel = document.getElementById('mode-label');
  const hostiles = document.getElementById('hostiles');
  const scoreValue = document.getElementById('score-value');
  const banner = document.getElementById('banner');
  const damageFlash = document.getElementById('damage-flash');
  const hitmarker = document.getElementById('hitmarker');
  const crosshair = document.getElementById('crosshair');
  const hintBar = document.getElementById('hint-bar');
  const scoreboard = document.getElementById('scoreboard');
  const boardRows = document.getElementById('scoreboard-rows');
  const boardRoom = document.getElementById('board-room');
  const killfeed = document.getElementById('killfeed');

  const CHIP_COLORS = ['#6fd0ff', '#ff8a5c', '#9be86b', '#ffd166', '#c89bff', '#ff6b9d'];

  let lastBanner = null;
  let lastWeapon = '';
  let lastBoardKey = '';
  let lastFeedKey = '';

  function renderBoard(state) {
    const list = state.scoreboard ?? [];
    const key = list.map((p) => `${p.id}:${p.kills}:${p.deaths}:${p.name}`).join('|');
    if (key === lastBoardKey) return;
    lastBoardKey = key;
    boardRoom.textContent = state.room ?? 'dm-1';
    boardRows.textContent = '';
    for (const entry of list) {
      const row = document.createElement('div');
      row.className = `board-row${entry.self ? ' is-self' : ''}`;
      const dot = document.createElement('span');
      dot.className = 'chip-dot';
      dot.style.background = CHIP_COLORS[(entry.color ?? 0) % CHIP_COLORS.length];
      const name = document.createElement('span');
      name.textContent = `${entry.name}${entry.self ? '（你）' : ''}`;
      const kd = document.createElement('span');
      kd.className = 'kd';
      kd.textContent = `${entry.kills} / ${entry.deaths}`;
      row.append(dot, name, kd);
      boardRows.append(row);
    }
  }

  function renderFeed(state) {
    const entries = (state.killFeed ?? []).filter((entry) => state.time - entry.at < 5);
    const key = entries.map((entry) => `${entry.text}@${Math.round(entry.at * 2)}`).join('|');
    if (key === lastFeedKey) return;
    lastFeedKey = key;
    killfeed.textContent = '';
    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'kill-row';
      row.textContent = entry.text;
      killfeed.append(row);
    }
  }

  return {
    show(visible) {
      hud.hidden = !visible;
    },
    setHint(visible) {
      hintBar.classList.toggle('on', visible);
    },
    setCrosshairColor(color) {
      hud.style.setProperty('--crosshair', color);
    },
    update(state) {
      const player = state.player;
      hpValue.textContent = String(Math.round(player.health));
      const ratio = Math.max(0, player.health / player.maxHealth);
      hpBar.style.width = `${Math.round(ratio * 100)}%`;
      hpValue.classList.toggle('low', ratio <= 0.35);
      hpBar.classList.toggle('low', ratio <= 0.35);

      const { weapon, ammo } = ammoDisplay(state);
      const summary = state.loadout ? loadoutSummary(state.loadout, weapon.id) : null;
      const displayName = summary?.name || weapon.name;
      if (displayName !== lastWeapon) {
        weaponName.textContent = displayName;
        lastWeapon = displayName;
      }
      const infinite = ammo === Infinity;
      ammoValue.textContent = infinite ? '∞' : String(ammo);
      ammoValue.classList.toggle('empty', !infinite && ammo <= 0);
      ammoReserve.textContent = infinite ? '' : 'SHELLS';

      if (state.gameMode === GAME_MODES.ONLINE) {
        modeLabel.textContent = `死亡竞赛 · ${state.room ?? 'dm-1'}`;
        hostiles.textContent = `玩家 ${state.onlinePlayers ?? 1}/${state.maxPlayers ?? 8} · PING ${state.ping ?? 0}ms`;
        renderBoard(state);
        renderFeed(state);
        scoreboard.classList.remove('hidden');
      } else if (state.gameMode === GAME_MODES.TRAINING) {
        modeLabel.textContent = '训练场 · 无限弹药';
        hostiles.textContent = `命中率 ${accuracy(state)}% · 击倒 ${state.kills}`;
        scoreboard.classList.add('hidden');
      } else {
        const progress = waveProgress(state);
        modeLabel.textContent = `AI 决斗 · WAVE ${progress.index + 1} / ${progress.total}`;
        hostiles.textContent = `HOSTILES ${progress.remaining}`;
        scoreboard.classList.add('hidden');
      }

      scoreValue.textContent = String(state.score);

      if (state.message.text !== lastBanner) {
        lastBanner = state.message.text;
        banner.textContent = lastBanner ?? '';
        banner.classList.toggle('on', Boolean(lastBanner));
      }

      hitmarker.classList.toggle('on', state.fx.hitMarker > 0);
      crosshair.classList.toggle('kick', state.fx.kick > 0.45);
      damageFlash.style.opacity = String(Math.min(1, state.fx.damageFlash) * 0.9);
    },
  };
}
