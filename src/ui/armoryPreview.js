// 仓库预览画布：把「涂装 + 挂饰 + 喷漆」实时画出来，改配置立即反馈。

import { SPRAYS, paintOf } from '../core/loadout.js';
import { drawWeaponProfile } from '../render/weaponArt.js';


function drawSpray(g, id, color, x, y, size) {
  g.save();
  g.translate(x, y);
  g.globalAlpha = 0.82;
  g.fillStyle = color;
  if (id === 'stripe') {
    g.save();
    g.rotate(-0.35);
    for (let i = 0; i < 4; i++) g.fillRect(-size * 0.5 + i * size * 0.26, -size * 0.5, size * 0.13, size);
    g.restore();
  } else if (id === 'skull') {
    g.beginPath();
    g.arc(0, -size * 0.12, size * 0.26, 0, Math.PI * 2);
    g.fill();
    g.fillRect(-size * 0.14, size * 0.08, size * 0.28, size * 0.14);
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(-size * 0.1, -size * 0.16, size * 0.07, 0, Math.PI * 2);
    g.arc(size * 0.1, -size * 0.16, size * 0.07, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  } else if (id === 'flame') {
    for (let i = 0; i < 3; i++) {
      const ox = (i - 1) * size * 0.22;
      g.beginPath();
      g.moveTo(ox, size * 0.3);
      g.quadraticCurveTo(ox + size * 0.14, 0, ox, -size * 0.34);
      g.quadraticCurveTo(ox - size * 0.14, 0, ox, size * 0.3);
      g.fill();
    }
  }
  g.restore();
}

export function createArmoryPreview(canvas) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;

  function drawBackdrop(paint, sprayId) {
    const bg = ctx.createRadialGradient(width * 0.55, height * 0.35, 20, width * 0.5, height * 0.6, width * 0.85);
    bg.addColorStop(0, '#1d2431');
    bg.addColorStop(0.6, '#0d1118');
    bg.addColorStop(1, '#05070b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // 网格地面
    ctx.strokeStyle = 'rgba(255, 159, 69, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      const y = height * 0.62 + i * i * 2.4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    for (let i = 0; i <= 12; i++) {
      const x = (i / 12) * width;
      ctx.beginPath();
      ctx.moveTo(x, height * 0.62);
      ctx.lineTo(x + (x - width / 2) * 0.4, height);
      ctx.stroke();
    }

    // 喷漆预览墙板
    const panelW = 132;
    const panelH = 132;
    const px = 26;
    const py = 54;
    ctx.fillStyle = 'rgba(40, 46, 58, 0.9)';
    ctx.fillRect(px, py, panelW, panelH);
    ctx.strokeStyle = 'rgba(255, 159, 69, 0.25)';
    ctx.strokeRect(px + 0.5, py + 0.5, panelW - 1, panelH - 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    for (let i = 0; i < panelH; i += 18) ctx.fillRect(px, py + i, panelW, 1);
    drawSpray(ctx, sprayId, paint.accent, px + panelW / 2, py + panelH / 2, 78);
    if (sprayId === 'none') {
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 228, 220, 0.22)';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(px + 30, py + 34, panelW - 60, panelH - 68);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(232, 228, 220, 0.38)';
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('无喷漆', px + panelW / 2, py + panelH / 2 + 4);
      ctx.textAlign = 'left';
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(232, 228, 220, 0.45)';
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillText('SPRAY', px + 8, py - 8);
  }

  function drawName(loadout, weaponId) {
    const cfg = loadout.weapons[weaponId];
    ctx.fillStyle = 'rgba(232, 228, 220, 0.9)';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(cfg.name.toUpperCase(), width - 24 - ctx.measureText(cfg.name.toUpperCase()).width, height - 26);
    ctx.fillStyle = 'rgba(255, 159, 69, 0.6)';
    ctx.font = '9px ui-monospace, monospace';
    const tag = weaponId === 'shotgun' ? 'PUMP SHOTGUN · 12G' : 'SERVICE PISTOL · 9MM';
    ctx.fillText(tag, width - 24 - ctx.measureText(tag).width, height - 12);
  }

  function render(loadout, weaponId, time = 0) {
    const cfg = loadout.weapons[weaponId];
    const paint = paintOf(loadout, weaponId);
    const spray = SPRAYS.find((s) => s.id === cfg.spray) ?? SPRAYS[0];
    const sway = Math.sin(time * 1.6) * 0.14;

    ctx.clearRect(0, 0, width, height);
    drawBackdrop(paint, spray.id);

    ctx.save();
    ctx.translate(width * 0.6, height * 0.55 + Math.sin(time * 1.2) * 4);
    ctx.rotate(-0.06 + Math.sin(time * 0.9) * 0.015);
    const scale = weaponId === 'shotgun' ? 0.82 : 1.15;
    ctx.scale(scale, scale);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 12;
    drawWeaponProfile(ctx, weaponId, paint, cfg.charm, sway);
    ctx.restore();

    drawName(loadout, weaponId);
  }

  return { render };
}
