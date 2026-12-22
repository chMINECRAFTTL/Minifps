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

  let lastBanner = null;
  let lastWeapon = '';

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

      const progress = waveProgress(state);
      if (state.gameMode === GAME_MODES.TRAINING) {
        modeLabel.textContent = '训练场 · 无限弹药';
        hostiles.textContent = `命中率 ${accuracy(state)}% · 击倒 ${state.kills}`;
      } else {
        modeLabel.textContent = `AI 决斗 · WAVE ${progress.index + 1} / ${progress.total}`;
        hostiles.textContent = `HOSTILES ${progress.remaining}`;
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
