// 武器数据与开火规则：纯数据 + 纯函数，渲染层只读取这里的数值绘制视图模型。

export const WEAPONS = {
  pistol: {
    id: 'pistol',
    name: 'M9 SERVICE PISTOL',
    short: 'PISTOL',
    damage: 23,
    cooldown: 0.16,
    spread: 0.014,
    pellets: 1,
    range: 30,
    ammoType: 'bullets',
    recoil: 0.5,
    sound: 'pistol',
  },
  shotgun: {
    id: 'shotgun',
    name: 'REAVER PUMP 12G',
    short: 'SHOTGUN',
    damage: 11,
    cooldown: 0.8,
    spread: 0.08,
    pellets: 9,
    range: 18,
    ammoType: 'shells',
    recoil: 1.1,
    sound: 'shotgun',
  },
};

export const WEAPON_ORDER = ['pistol', 'shotgun'];

export function createArsenal(loadout = null) {
  const startWeapon = loadout?.startWeapon === 'shotgun' ? 'shotgun' : 'pistol';
  return {
    current: startWeapon,
    ammo: { bullets: Infinity, shells: loadout?.shells ?? 8 },
    maxAmmo: { bullets: Infinity, shells: 40 },
    cooldown: 0,
  };
}

export function currentWeapon(arsenal) {
  return WEAPONS[arsenal.current];
}

export function ammoOf(arsenal, weapon) {
  return arsenal.ammo[weapon.ammoType];
}

export function switchWeapon(arsenal, id) {
  if (!WEAPONS[id] || id === arsenal.current) return false;
  arsenal.current = id;
  arsenal.cooldown = Math.max(arsenal.cooldown, 0.22);
  return true;
}

export function canFire(arsenal) {
  return arsenal.cooldown <= 0 && ammoOf(arsenal, currentWeapon(arsenal)) > 0;
}

// 扣弹 + 进冷却，返回本次射击的弹丸散射角度与伤害
export function fire(arsenal, rng = Math.random) {
  const weapon = currentWeapon(arsenal);
  if (!canFire(arsenal)) return null;
  if (arsenal.ammo[weapon.ammoType] !== Infinity) {
    arsenal.ammo[weapon.ammoType] -= 1;
  }
  arsenal.cooldown = weapon.cooldown;

  const pellets = [];
  for (let i = 0; i < weapon.pellets; i++) {
    const offset = (rng() * 2 - 1) * weapon.spread;
    pellets.push({ offset, damage: weapon.damage });
  }
  return { weapon, pellets };
}

export function addAmmo(arsenal, type, amount) {
  const max = arsenal.maxAmmo[type] ?? 0;
  if (arsenal.ammo[type] === Infinity) return 0;
  const before = arsenal.ammo[type];
  arsenal.ammo[type] = Math.min(max, before + amount);
  return arsenal.ammo[type] - before;
}
