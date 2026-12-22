// 第一人称武器视图模型：调用共享的侧面造型，做镜像 + 倾斜 + 呼吸摆动，
// 因此仓库里改涂装 / 挂饰后，进游戏立刻能看到同样外观。

import { PAINTS, paintOf } from '../core/loadout.js';
import { drawWeaponProfile } from './weaponArt.js';

export function drawViewmodel(ctx, width, height, state) {
  const player = state.player;
  const fx = state.fx ?? { kick: 0, muzzle: 0 };
  const weaponId = state.arsenal?.current ?? 'pistol';
  const loadout = state.loadout;
  const paint = loadout ? paintOf(loadout, weaponId) : PAINTS[0];
  const charm = loadout?.weapons?.[weaponId]?.charm ?? 'none';

  const base = height / 540;
  const shotgun = weaponId === 'shotgun';
  const factor = (shotgun ? 1.12 : 1.5) * base;
  const originX = width * 0.5 + (shotgun ? 132 : 148) * base;
  const originY = height - (shotgun ? 96 : 153) * base;

  const kick = Math.min(1.4, fx.kick ?? 0);
  const bobX = Math.sin(player.bobPhase) * 10 * base;
  const bobY = Math.abs(Math.cos(player.bobPhase)) * 8 * base;
  const sway = Math.sin(state.time * 2.4 + player.bobPhase * 0.6) * 0.22;
  const flashPower = Math.min(1, (fx.muzzle ?? 0) / 0.07);

  ctx.save();
  ctx.translate(originX + bobX, originY + bobY + kick * 34 * base);
  ctx.rotate((shotgun ? 0.38 : 0.42) + kick * 0.1);
  ctx.scale(-factor, factor); // 水平镜像：枪口指向左上
  drawWeaponProfile(ctx, weaponId, paint, charm, sway, flashPower);
  ctx.restore();
}
