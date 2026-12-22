// 程序化生成的贴图与精灵图：不依赖任何外部美术资源，保证仓库零二进制资产也能直接跑起来。
// 正式美术资源接入后，只需把这里替换成图片加载即可。

export const TEXTURE_SIZE = 64;
export const SHADE_LEVELS = 8;

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function ctxOf(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

// 固定的伪随机，保证每次刷新生成的噪点一致
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0xffffffff;
  };
}

function darken(source, amount) {
  const canvas = makeCanvas(source.width, source.height);
  const ctx = ctxOf(canvas);
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = `rgba(5, 6, 11, ${amount})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function tint(source, color) {
  const canvas = makeCanvas(source.width, source.height);
  const ctx = ctxOf(canvas);
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

// ---------- 墙面贴图 ----------

function drawBrick(g, size) {
  g.fillStyle = '#241d1a';
  g.fillRect(0, 0, size, size);
  const rows = 4;
  const brickH = size / rows;
  const brickW = size / 2;
  for (let row = 0; row < rows; row++) {
    const offset = row % 2 ? -brickW / 2 : 0;
    for (let col = -1; col < 3; col++) {
      const x = col * brickW + offset;
      const y = row * brickH;
      const tone = 0.72 + (((row * 5 + col * 11) % 4) * 0.07);
      g.fillStyle = `rgb(${Math.round(112 * tone)}, ${Math.round(62 * tone)}, ${Math.round(50 * tone)})`;
      g.fillRect(x + 2, y + 2, brickW - 3, brickH - 3);
      g.fillStyle = 'rgba(255, 226, 200, 0.06)';
      g.fillRect(x + 2, y + 2, brickW - 3, 2);
      g.fillStyle = 'rgba(0, 0, 0, 0.18)';
      g.fillRect(x + 2, y + brickH - 4, brickW - 3, 2);
    }
  }
  const rnd = seeded(0x5eed1);
  for (let i = 0; i < 320; i++) {
    const x = Math.floor(rnd() * size);
    const y = Math.floor(rnd() * size);
    g.fillStyle = rnd() > 0.5 ? 'rgba(0, 0, 0, 0.16)' : 'rgba(255, 210, 180, 0.05)';
    g.fillRect(x, y, 1, 1);
  }
}

function drawMetal(g, size) {
  g.fillStyle = '#2b3138';
  g.fillRect(0, 0, size, size);
  const panel = size / 2;
  g.strokeStyle = '#171b21';
  g.lineWidth = 2;
  for (let i = 0; i <= 2; i++) {
    g.beginPath();
    g.moveTo(i * panel, 0);
    g.lineTo(i * panel, size);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i * panel);
    g.lineTo(size, i * panel);
    g.stroke();
  }
  // 斜向警示条
  g.save();
  g.beginPath();
  g.rect(0, panel, size, panel / 2);
  g.clip();
  g.fillStyle = 'rgba(255, 159, 69, 0.14)';
  for (let x = -size; x < size * 2; x += 12) {
    g.beginPath();
    g.moveTo(x, panel);
    g.lineTo(x + 6, panel);
    g.lineTo(x + 6 + panel / 2, panel + panel / 2);
    g.lineTo(x + panel / 2, panel + panel / 2);
    g.closePath();
    g.fill();
  }
  g.restore();

  // 铆钉
  const rivets = [
    [7, 7], [size - 7, 7], [7, size - 7], [size - 7, size - 7],
    [size / 2, 7], [size / 2, size - 7],
  ];
  for (const [x, y] of rivets) {
    g.fillStyle = '#4d5661';
    g.beginPath();
    g.arc(x, y, 2.6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.35)';
    g.beginPath();
    g.arc(x - 0.8, y - 0.8, 1, 0, Math.PI * 2);
    g.fill();
  }

  const rnd = seeded(0xbeef2);
  for (let i = 0; i < 200; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(0, 0, 0, 0.18)' : 'rgba(200, 220, 255, 0.05)';
    g.fillRect(Math.floor(rnd() * size), Math.floor(rnd() * size), 1, 1);
  }
}

function buildWallSet() {
  const base = {
    1: (() => {
      const c = makeCanvas(TEXTURE_SIZE, TEXTURE_SIZE);
      drawBrick(ctxOf(c), TEXTURE_SIZE);
      return c;
    })(),
    2: (() => {
      const c = makeCanvas(TEXTURE_SIZE, TEXTURE_SIZE);
      drawMetal(ctxOf(c), TEXTURE_SIZE);
      return c;
    })(),
  };
  const result = {};
  for (const key of Object.keys(base)) {
    const shades = [];
    for (let i = 0; i < SHADE_LEVELS; i++) {
      const t = i / (SHADE_LEVELS - 1);
      shades.push(darken(base[key], Math.pow(t, 0.9) * 0.94));
    }
    result[key] = { shades };
  }
  return result;
}

// ---------- 角色 / 道具精灵 ----------

function drawGrunt(g, w, h, frame) {
  const cx = w / 2;
  const swing = frame === 1 ? 5 : frame === 2 ? -5 : 0;
  // 腿
  g.fillStyle = '#171c23';
  g.fillRect(cx - 15 + swing * 0.4, h - 34, 11, 30);
  g.fillRect(cx + 4 - swing * 0.4, h - 34, 11, 30);
  // 躯干
  g.fillStyle = '#2d3542';
  g.beginPath();
  g.moveTo(cx - 21, 34);
  g.lineTo(cx + 21, 34);
  g.lineTo(cx + 17, h - 30);
  g.lineTo(cx - 17, h - 30);
  g.closePath();
  g.fill();
  // 胸口裂纹发光
  g.fillStyle = 'rgba(255, 70, 55, 0.55)';
  g.beginPath();
  g.arc(cx, 52, 5, 0, Math.PI * 2);
  g.fill();
  // 手臂
  g.fillStyle = '#242c38';
  g.fillRect(cx - 30, 36 + swing, 10, 32);
  g.fillRect(cx + 20, 36 - swing, 10, 32);
  // 爪
  g.fillStyle = '#3d4655';
  g.fillRect(cx - 32, 66 + swing, 13, 6);
  g.fillRect(cx + 19, 66 - swing, 13, 6);
  // 头
  g.fillStyle = '#3b4553';
  g.beginPath();
  g.ellipse(cx, 24, 14, 15, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#212932';
  g.fillRect(cx - 14, 26, 28, 6);
  // 眼睛
  g.fillStyle = '#ff3b2f';
  g.shadowColor = '#ff5a3c';
  g.shadowBlur = 6;
  g.fillRect(cx - 8, 18, 5, 4);
  g.fillRect(cx + 3, 18, 5, 4);
  g.shadowBlur = 0;
}

function drawSpitter(g, w, h, frame) {
  const cx = w / 2;
  const sway = (frame - 1) * 3;
  // 触须
  g.strokeStyle = 'rgba(140, 235, 120, 0.65)';
  g.lineWidth = 2.4;
  for (let i = 0; i < 5; i++) {
    const x = cx - 18 + i * 9;
    g.beginPath();
    g.moveTo(x, 58);
    g.quadraticCurveTo(x + sway * (i % 2 ? 1 : -1), 74, x + sway * 0.6, h - 8);
    g.stroke();
  }
  // 伞盖
  const grad = g.createRadialGradient(cx, 40, 4, cx, 42, 28);
  grad.addColorStop(0, 'rgba(190, 255, 130, 0.95)');
  grad.addColorStop(0.45, 'rgba(110, 200, 90, 0.85)');
  grad.addColorStop(1, 'rgba(30, 70, 40, 0.9)');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(cx, 40, 25, 22, 0, 0, Math.PI * 2);
  g.fill();
  // 硬壳条纹
  g.strokeStyle = 'rgba(20, 40, 25, 0.55)';
  g.lineWidth = 2;
  for (let i = -1; i <= 1; i++) {
    g.beginPath();
    g.ellipse(cx, 40, 25 - Math.abs(i) * 6, 22, 0, 0, Math.PI * 2);
    g.stroke();
  }
  // 眼
  g.fillStyle = '#0d1a10';
  g.beginPath();
  g.arc(cx - 8, 36, 3.2, 0, Math.PI * 2);
  g.arc(cx + 8, 36, 3.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e9ff9c';
  g.beginPath();
  g.arc(cx - 8, 36, 1.4, 0, Math.PI * 2);
  g.arc(cx + 8, 36, 1.4, 0, Math.PI * 2);
  g.fill();
}

// 训练场靶子：木架 + 环形靶纸
function drawDummy(g, w, h) {
  const cx = w / 2;
  g.fillStyle = '#3a2d22';
  g.fillRect(cx - 4, 60, 8, h - 66);
  g.fillRect(cx - 24, h - 8, 48, 7);

  g.fillStyle = '#6d5334';
  g.beginPath();
  g.arc(cx, 40, 28, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#e6dcc4';
  g.beginPath();
  g.arc(cx, 40, 25, 0, Math.PI * 2);
  g.fill();

  const rings = [
    [22, '#d94a35'],
    [17, '#efe7d3'],
    [12, '#d94a35'],
    [7, '#efe7d3'],
    [3, '#d94a35'],
  ];
  for (const [radius, color] of rings) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(cx, 40, radius, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = 'rgba(60, 44, 26, 0.6)';
  g.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.moveTo(cx - 22 + i * 22, 16);
    g.lineTo(cx - 22 + i * 22, 64);
    g.stroke();
  }
}

// 联机对手：用玩家配色区分，便于在死亡竞赛里辨认
function drawAvatar(g, w, h, frame, color) {
  const cx = w / 2;
  const swing = frame === 1 ? 5 : frame === 2 ? -5 : 0;
  // 腿
  g.fillStyle = '#1a1e25';
  g.fillRect(cx - 15 + swing * 0.4, h - 34, 11, 30);
  g.fillRect(cx + 4 - swing * 0.4, h - 34, 11, 30);
  // 躯干
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(cx - 20, 34);
  g.lineTo(cx + 20, 34);
  g.lineTo(cx + 16, h - 30);
  g.lineTo(cx - 16, h - 30);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(0, 0, 0, 0.3)';
  g.fillRect(cx - 20, 34, 8, h - 64);
  // 手臂
  g.fillStyle = '#242c38';
  g.fillRect(cx - 29, 36 + swing, 9, 30);
  g.fillRect(cx + 20, 36 - swing, 9, 30);
  // 头盔与面罩
  g.fillStyle = '#2f3947';
  g.beginPath();
  g.ellipse(cx, 24, 14, 15, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = color;
  g.fillRect(cx - 11, 22, 22, 7);
  g.fillStyle = 'rgba(255, 255, 255, 0.8)';
  g.fillRect(cx - 9, 24, 6, 3);
  // 手中武器剪影
  g.fillStyle = '#0f1318';
  g.fillRect(cx + 8, 52, 22, 6);
}

function buildEnemyFrames(draw) {
  const normal = [0, 1, 2].map((frame) => {
    const canvas = makeCanvas(72, 96);
    const g = ctxOf(canvas);
    draw(g, canvas.width, canvas.height, frame);
    return canvas;
  });
  const hurt = normal.map((c) => tint(c, 'rgba(255, 236, 220, 0.7)'));
  return { normal, hurt };
}

function buildProjectile() {
  const canvas = makeCanvas(32, 32);
  const g = ctxOf(canvas);
  const grad = g.createRadialGradient(16, 16, 1, 16, 16, 15);
  grad.addColorStop(0, 'rgba(255, 255, 240, 1)');
  grad.addColorStop(0.35, 'rgba(180, 255, 120, 0.95)');
  grad.addColorStop(0.75, 'rgba(90, 220, 90, 0.55)');
  grad.addColorStop(1, 'rgba(60, 160, 60, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return canvas;
}

function buildShellsPickup() {
  const canvas = makeCanvas(32, 32);
  const g = ctxOf(canvas);
  g.fillStyle = '#7a2f22';
  g.fillRect(8, 12, 16, 14);
  g.fillStyle = '#a3402c';
  g.fillRect(8, 12, 16, 3);
  g.fillStyle = '#e0b358';
  for (let i = 0; i < 3; i++) {
    g.fillRect(10 + i * 4, 7, 3, 8);
    g.fillStyle = '#c8953f';
    g.fillRect(10 + i * 4, 7, 3, 2);
    g.fillStyle = '#e0b358';
  }
  g.strokeStyle = 'rgba(255, 200, 120, 0.6)';
  g.lineWidth = 1;
  g.strokeRect(8.5, 12.5, 15, 13);
  return canvas;
}

function buildHealthPickup() {
  const canvas = makeCanvas(32, 32);
  const g = ctxOf(canvas);
  g.fillStyle = '#e8e4dc';
  g.fillRect(7, 11, 18, 14);
  g.fillStyle = '#b9b3a6';
  g.fillRect(7, 11, 18, 3);
  g.fillStyle = '#d8332a';
  g.fillRect(14, 13, 4, 10);
  g.fillRect(11, 16, 10, 4);
  g.strokeStyle = 'rgba(255, 255, 255, 0.6)';
  g.strokeRect(7.5, 11.5, 17, 13);
  return canvas;
}

export function createSpriteSet() {
  const avatarColors = ['#6fd0ff', '#ff8a5c', '#9be86b', '#ffd166', '#c89bff', '#ff6b9d'];
  return {
    enemies: {
      grunt: buildEnemyFrames(drawGrunt),
      spitter: buildEnemyFrames(drawSpitter),
      dummy: buildEnemyFrames(drawDummy),
    },
    avatars: avatarColors.map((color) => buildEnemyFrames((g, w, h, frame) => drawAvatar(g, w, h, frame, color))),
    projectile: buildProjectile(),
    shells: buildShellsPickup(),
    health: buildHealthPickup(),
  };
}

export function createTextureSet() {
  return { wall: buildWallSet() };
}
