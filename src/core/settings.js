// 设置模型：纯数据 + 序列化，不含任何 DOM 逻辑，便于其它运行时复用。

export const SETTINGS_KEY = 'minifps.settings.v1';

export const DEFAULT_SETTINGS = {
  sensitivity: 1,
  fov: 75,
  masterVolume: 0.7,
  musicVolume: 0.45,
  sfxVolume: 0.8,
  screenShake: 1,
  crosshair: '#fff5e1',
  invertY: false,
};

const RANGES = {
  sensitivity: [0.3, 3],
  fov: [60, 105],
  masterVolume: [0, 1],
  musicVolume: [0, 1],
  sfxVolume: [0, 1],
  screenShake: [0, 1.4],
};

export function sanitizeSettings(raw) {
  const out = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(RANGES)) {
    const value = Number(raw[key]);
    if (Number.isFinite(value)) {
      const [min, max] = RANGES[key];
      out[key] = Math.min(max, Math.max(min, value));
    }
  }
  if (typeof raw.crosshair === 'string' && /^#[0-9a-f]{6}$/i.test(raw.crosshair)) {
    out.crosshair = raw.crosshair;
  }
  out.invertY = Boolean(raw.invertY);
  return out;
}

export function loadSettings(storage = safeStorage()) {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    return raw ? sanitizeSettings(JSON.parse(raw)) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings, storage = safeStorage()) {
  if (!storage) return;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* 隐私模式下写入失败时静默降级 */
  }
}

export function safeStorage() {
  try {
    const probe = '__minifps_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}
