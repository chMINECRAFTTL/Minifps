// 纯数学与几何工具：不依赖 DOM / 渲染 API，可直接迁移到其它引擎或服务端逻辑。

export const TAU = Math.PI * 2;

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// 归一化到 (-PI, PI]
export function normalizeAngle(a) {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
}

export function angleDiff(from, to) {
  return normalizeAngle(to - from);
}

export function distance(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

// 射线与圆求交：dir 需为单位向量，返回最近命中距离；未命中返回 -1
export function rayCircle(ox, oy, dx, dy, cx, cy, r) {
  const mx = ox - cx;
  const my = oy - cy;
  const b = mx * dx + my * dy;
  const c = mx * mx + my * my - r * r;
  if (c > 0 && b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t < 0 ? 0 : t;
}

export function cellAt(level, cx, cy) {
  if (cx < 0 || cy < 0 || cx >= level.width || cy >= level.height) return 1;
  return level.cells[cy * level.width + cx];
}

export function isSolidCell(level, cx, cy) {
  return cellAt(level, cx, cy) > 0;
}

// 圆形碰撞体是否与任一实心格子相交
export function circleHitsWall(level, x, y, r) {
  const minX = Math.floor(x - r);
  const maxX = Math.floor(x + r);
  const minY = Math.floor(y - r);
  const maxY = Math.floor(y + r);
  for (let cy = minY; cy <= maxY; cy++) {
    for (let cx = minX; cx <= maxX; cx++) {
      if (!isSolidCell(level, cx, cy)) continue;
      const nx = clamp(x, cx, cx + 1);
      const ny = clamp(y, cy, cy + 1);
      const dx = x - nx;
      const dy = y - ny;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

// 轴分离 + 子步进移动，避免高速穿墙；返回新位置与碰撞标记
export function moveCircle(level, x, y, r, dx, dy) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (r * 0.6)));
  const stepX = dx / steps;
  const stepY = dy / steps;
  let hitX = false;
  let hitY = false;
  for (let i = 0; i < steps; i++) {
    if (stepX !== 0) {
      const nx = x + stepX;
      if (!circleHitsWall(level, nx, y, r)) x = nx;
      else hitX = true;
    }
    if (stepY !== 0) {
      const ny = y + stepY;
      if (!circleHitsWall(level, x, ny, r)) y = ny;
      else hitY = true;
    }
  }
  return { x, y, hitX, hitY };
}

// 网格 DDA：从 (ox,oy) 沿单位方向前进，返回到第一面墙的距离
export function castRay(level, ox, oy, dx, dy, maxDist = 64) {
  let mapX = Math.floor(ox);
  let mapY = Math.floor(oy);
  const deltaX = Math.abs(1 / (Math.abs(dx) < 1e-9 ? 1e-9 : dx));
  const deltaY = Math.abs(1 / (Math.abs(dy) < 1e-9 ? 1e-9 : dy));
  const stepX = dx < 0 ? -1 : 1;
  const stepY = dy < 0 ? -1 : 1;
  let sideX = dx < 0 ? (ox - mapX) * deltaX : (mapX + 1 - ox) * deltaX;
  let sideY = dy < 0 ? (oy - mapY) * deltaY : (mapY + 1 - oy) * deltaY;
  let dist = 0;
  for (let guard = 0; guard < 1024; guard++) {
    if (sideX < sideY) {
      dist = sideX;
      sideX += deltaX;
      mapX += stepX;
    } else {
      dist = sideY;
      sideY += deltaY;
      mapY += stepY;
    }
    if (dist > maxDist) return maxDist;
    if (isSolidCell(level, mapX, mapY)) return dist;
  }
  return maxDist;
}

// 两点之间是否通视（用于敌人 AI 的开火/索敌判定）
export function hasLineOfSight(level, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return true;
  const wallDist = castRay(level, ax, ay, dx / dist, dy / dist, dist);
  return wallDist >= dist - 0.02;
}

// 可复现的伪随机数（xorshift32），便于测试与回放
export function createRng(seed = 0x9e3779b9) {
  let s = seed >>> 0 || 0x9e3779b9;
  return function rng() {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0xffffffff;
  };
}
