// 武器外观与配装数据：仓库（命名/挂饰/涂装）与武器配置界面共用同一份模型。

export const LOADOUT_KEY = 'minifps.loadout.v1';

export const PAINTS = [
  { id: 'gunmetal', name: '枪铁灰', main: '#3c434f', dark: '#20252d', accent: '#9aa5b4', glow: 'rgba(150, 190, 255, 0.35)' },
  { id: 'desert', name: '荒漠棕', main: '#a8834e', dark: '#6b5232', accent: '#f0d9a8', glow: 'rgba(255, 220, 160, 0.35)' },
  { id: 'ember', name: '余烬红', main: '#b5452c', dark: '#6b2617', accent: '#ffb27a', glow: 'rgba(255, 140, 90, 0.45)' },
  { id: 'venom', name: '毒液绿', main: '#4f7a3a', dark: '#2b4520', accent: '#c8ff8a', glow: 'rgba(180, 255, 120, 0.4)' },
  { id: 'neon', name: '霓虹青', main: '#3f5570', dark: '#20293a', accent: '#7ef0ff', glow: 'rgba(120, 240, 255, 0.5)' },
  { id: 'void', name: '深空紫', main: '#3b3350', dark: '#1d1829', accent: '#c0a6ff', glow: 'rgba(170, 130, 255, 0.5)' },
];

export const CHARMS = [
  { id: 'none', name: '无挂饰' },
  { id: 'pendant', name: '三角吊坠' },
  { id: 'skull', name: '骷髅挂件' },
  { id: 'star', name: '四芒星' },
];

export const SPRAYS = [
  { id: 'none', name: '无喷漆' },
  { id: 'stripe', name: '警示条' },
  { id: 'skull', name: '骷髅涂鸦' },
  { id: 'flame', name: '火焰涂鸦' },
];

export const MAX_NAME_LENGTH = 18;

export function defaultLoadout() {
  return {
    weapons: {
      pistol: { name: 'M9 SERVICE PISTOL', paint: 'gunmetal', charm: 'none', spray: 'none' },
      shotgun: { name: 'REAVER PUMP 12G', paint: 'desert', charm: 'pendant', spray: 'stripe' },
    },
    startWeapon: 'pistol',
    shells: 16,
  };
}

export function sanitizeLoadout(raw) {
  const base = defaultLoadout();
  if (!raw || typeof raw !== 'object') return base;
  for (const id of Object.keys(base.weapons)) {
    const src = raw.weapons?.[id];
    if (!src) continue;
    const name =
      typeof src.name === 'string'
        ? src.name.replace(/[<>&"]/g, '').trim().slice(0, MAX_NAME_LENGTH)
        : '';
    if (name) base.weapons[id].name = name;
    if (PAINTS.some((p) => p.id === src.paint)) base.weapons[id].paint = src.paint;
    if (CHARMS.some((c) => c.id === src.charm)) base.weapons[id].charm = src.charm;
    if (SPRAYS.some((s) => s.id === src.spray)) base.weapons[id].spray = src.spray;
  }
  if (raw.startWeapon === 'shotgun' || raw.startWeapon === 'pistol') {
    base.startWeapon = raw.startWeapon;
  }
  const shells = Number(raw.shells);
  if (Number.isFinite(shells)) base.shells = Math.min(32, Math.max(4, Math.round(shells)));
  return base;
}

export function loadLoadout(storage = null) {
  const store = storage ?? safeStore();
  if (!store) return defaultLoadout();
  try {
    const raw = store.getItem(LOADOUT_KEY);
    return raw ? sanitizeLoadout(JSON.parse(raw)) : defaultLoadout();
  } catch {
    return defaultLoadout();
  }
}

export function saveLoadout(loadout, storage = null) {
  const store = storage ?? safeStore();
  if (!store) return;
  try {
    store.setItem(LOADOUT_KEY, JSON.stringify(loadout));
  } catch {
    /* 写入失败时忽略 */
  }
}

function safeStore() {
  try {
    const probe = '__minifps_loadout_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

export function paintOf(loadout, weaponId) {
  const cfg = loadout.weapons[weaponId];
  return PAINTS.find((p) => p.id === cfg?.paint) ?? PAINTS[0];
}

export function loadoutSummary(loadout, weaponId) {
  const cfg = loadout.weapons[weaponId];
  const paint = paintOf(loadout, weaponId);
  const charm = CHARMS.find((c) => c.id === cfg.charm)?.name ?? '无挂饰';
  const spray = SPRAYS.find((s) => s.id === cfg.spray)?.name ?? '无喷漆';
  return { name: cfg?.name ?? weaponId, paint, charm, spray };
}
