// 武器侧面造型（仓库预览与第一人称共用，保证两处外观一致）。
// 坐标系：枪身水平，枪口朝 +x，原点大致在握把上方。

import { paintOf } from '../core/loadout.js';

export function poly(g, points, fill) {
  g.beginPath();
  g.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) g.lineTo(points[i][0], points[i][1]);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
  g.fill();
}

// 挂饰：仓库预览与第一人称共用同一套造型
export function drawCharm(g, x, y, kind, sway, accent) {
  if (!kind || kind === 'none') return;
  g.save();
  g.translate(x, y);
  g.rotate(sway);
  g.strokeStyle = 'rgba(210, 214, 220, 0.85)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(0, 24);
  g.stroke();
  g.translate(0, 24);

  if (kind === 'pendant') {
    poly(g, [[0, 0], [11, 22], [-11, 22]], accent);
    poly(g, [[0, 5], [6, 19], [-6, 19]], 'rgba(0, 0, 0, 0.35)');
  } else if (kind === 'skull') {
    g.fillStyle = '#e8e4dc';
    g.beginPath();
    g.arc(0, 10, 11, 0, Math.PI * 2);
    g.fill();
    g.fillRect(-7, 17, 14, 8);
    g.fillStyle = '#14161c';
    g.beginPath();
    g.arc(-4, 9, 3, 0, Math.PI * 2);
    g.arc(4, 9, 3, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'star') {
    poly(g, [[0, -4], [4, 12], [18, 16], [4, 20], [0, 36], [-4, 20], [-18, 16], [-4, 12]], accent);
  }
  g.restore();
}

function muzzleFlash(g, x, y, power) {
  const radius = 68 + power * 58;
  const grad = g.createRadialGradient(x, y, 2, x, y, radius);
  grad.addColorStop(0, `rgba(255, 255, 235, ${0.95 * power})`);
  grad.addColorStop(0.3, `rgba(255, 196, 92, ${0.75 * power})`);
  grad.addColorStop(0.7, `rgba(255, 122, 40, ${0.26 * power})`);
  grad.addColorStop(1, 'rgba(255, 90, 20, 0)');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = `rgba(255, 245, 210, ${0.85 * power})`;
  g.beginPath();
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + 0.3;
    const len = radius * (i % 2 ? 0.38 : 0.95);
    const px = x + Math.cos(angle) * len;
    const py = y + Math.sin(angle) * len;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
}

function drawPistolProfile(g, paint, charm, sway, flashPower) {
  // 枪管
  g.fillStyle = paint.dark;
  roundRect(g, 54, -26, 32, 20, 4);
  g.fillStyle = '#0b0e12';
  g.beginPath();
  g.ellipse(86, -16, 4, 7, 0, 0, Math.PI * 2);
  g.fill();
  // 套筒
  g.fillStyle = paint.main;
  roundRect(g, -108, -34, 166, 44, 5);
  g.fillStyle = 'rgba(255, 255, 255, 0.16)';
  g.fillRect(-104, -30, 158, 6);
  g.fillStyle = paint.accent;
  g.fillRect(-108, -38, 166, 6);
  // 后部防滑纹
  g.fillStyle = paint.dark;
  for (let i = 0; i < 5; i++) g.fillRect(-98 + i * 8, -24, 3, 28);
  // 准星
  g.fillStyle = paint.accent;
  g.fillRect(-100, -46, 9, 10);
  g.fillRect(38, -44, 7, 8);
  // 下机匣
  g.fillStyle = paint.dark;
  roundRect(g, -102, 10, 110, 16, 4);
  // 扳机护圈与扳机
  g.strokeStyle = paint.dark;
  g.lineWidth = 6;
  g.beginPath();
  g.arc(6, 30, 17, -0.15, Math.PI * 1.02);
  g.stroke();
  g.fillStyle = paint.accent;
  g.fillRect(-2, 18, 5, 16);
  // 握把（向后倾斜）
  poly(g, [[-74, 22], [-16, 22], [-34, 96], [-90, 92]], paint.dark);
  poly(g, [[-68, 27], [-22, 27], [-38, 89], [-84, 86]], paint.main);
  g.fillStyle = 'rgba(0, 0, 0, 0.22)';
  for (let i = 0; i < 4; i++) g.fillRect(-70 + i * 2, 36 + i * 13, 42, 4);
  // 涂装发光条
  g.fillStyle = paint.glow;
  g.fillRect(-98, 0, 142, 5);
  drawCharm(g, -74, 92, charm, sway, paint.accent);
  if (flashPower > 0) muzzleFlash(g, 86, -16, flashPower);
}

function drawShotgunProfile(g, paint, charm, sway, flashPower) {
  // 木质枪托
  poly(g, [[-186, 4], [-118, -20], [-62, -20], [-62, 18], [-172, 42]], '#5c3d24');
  poly(g, [[-178, 8], [-120, -14], [-70, -14], [-70, 14], [-166, 36]], '#744d2c');
  // 机匣
  g.fillStyle = paint.main;
  roundRect(g, -66, -30, 104, 54, 6);
  g.fillStyle = 'rgba(255, 255, 255, 0.14)';
  g.fillRect(-60, -26, 92, 6);
  g.fillStyle = paint.accent;
  g.fillRect(-66, -36, 104, 7);
  // 双管
  g.fillStyle = paint.dark;
  roundRect(g, 30, -30, 168, 16, 4);
  roundRect(g, 30, -11, 168, 16, 4);
  g.fillStyle = '#0b0e12';
  g.beginPath();
  g.ellipse(196, -22, 5, 6, 0, 0, Math.PI * 2);
  g.ellipse(196, -3, 5, 6, 0, 0, Math.PI * 2);
  g.fill();
  // 前准星
  g.fillStyle = paint.accent;
  g.fillRect(184, -36, 4, 7);
  // 泵动护木
  g.fillStyle = '#59381f';
  roundRect(g, 44, 11, 74, 28, 8);
  g.fillStyle = 'rgba(0, 0, 0, 0.3)';
  for (let i = 0; i < 5; i++) g.fillRect(50 + i * 14, 15, 5, 20);
  // 扳机护圈
  g.strokeStyle = paint.dark;
  g.lineWidth = 6;
  g.beginPath();
  g.arc(-18, 32, 16, -0.1, Math.PI * 1.02);
  g.stroke();
  // 涂装发光条
  g.fillStyle = paint.glow;
  g.fillRect(-58, -6, 86, 5);
  drawCharm(g, -56, 24, charm, sway, paint.accent);
  if (flashPower > 0) muzzleFlash(g, 196, -13, flashPower);
}

export function drawWeaponProfile(g, weaponId, paint, charm, sway, flashPower = 0) {
  if (weaponId === 'shotgun') drawShotgunProfile(g, paint, charm, sway, flashPower);
  else drawPistolProfile(g, paint, charm, sway, flashPower);
}

export function paintFor(loadout, weaponId) {
  return loadout ? paintOf(loadout, weaponId) : null;
}
