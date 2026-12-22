// Canvas 光线投射渲染器（Doom 风格伪 3D）。
// 只负责画：读取 core 暴露的只读状态，不修改任何游戏数据。

import { clamp } from '../core/math.js';
import { ENEMY_TYPES } from '../core/enemies.js';
import { PLAYER } from '../core/player.js';
import { SHADE_LEVELS, TEXTURE_SIZE, createSpriteSet, createTextureSet } from './textures.js';
import { drawViewmodel } from './viewmodel.js';

// 水平视场角对应的投影平面长度由设置里的 FOV 动态计算，见 render(state, view)

function spriteFrame(enemy) {
  return Math.floor(enemy.walkPhase) % 3;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const textures = createTextureSet();
  const sprites = createSpriteSet();

  let width = canvas.width;
  let height = canvas.height;
  let zBuffer = new Float32Array(width);
  let ceilGrad = null;
  let floorGrad = null;

  function rebuildGradients() {
    ceilGrad = ctx.createLinearGradient(0, 0, 0, height * 0.5);
    ceilGrad.addColorStop(0, '#080a0f');
    ceilGrad.addColorStop(0.8, '#151a24');
    ceilGrad.addColorStop(1, '#0a0c11');

    floorGrad = ctx.createLinearGradient(0, height * 0.5, 0, height);
    floorGrad.addColorStop(0, '#0b0d12');
    floorGrad.addColorStop(0.3, '#191c23');
    floorGrad.addColorStop(1, '#33343a');
  }

  function resize() {
    width = canvas.width;
    height = canvas.height;
    zBuffer = new Float32Array(width);
    ctx.imageSmoothingEnabled = false;
    rebuildGradients();
  }

  function drawWalls(state, dirX, dirY, planeX, planeY, focal) {
    const level = state.level;
    const player = state.player;
    const originX = player.x;
    const originY = player.y;

    for (let x = 0; x < width; x++) {
      const cameraX = (2 * x) / width - 1;
      const rayX = dirX + planeX * cameraX;
      const rayY = dirY + planeY * cameraX;

      let mapX = Math.floor(originX);
      let mapY = Math.floor(originY);
      const deltaX = Math.abs(1 / (Math.abs(rayX) < 1e-9 ? 1e-9 : rayX));
      const deltaY = Math.abs(1 / (Math.abs(rayY) < 1e-9 ? 1e-9 : rayY));
      const stepX = rayX < 0 ? -1 : 1;
      const stepY = rayY < 0 ? -1 : 1;
      let sideX = rayX < 0 ? (originX - mapX) * deltaX : (mapX + 1 - originX) * deltaX;
      let sideY = rayY < 0 ? (originY - mapY) * deltaY : (mapY + 1 - originY) * deltaY;

      let side = 0;
      let tile = 0;
      for (let guard = 0; guard < 160; guard++) {
        if (sideX < sideY) {
          sideX += deltaX;
          mapX += stepX;
          side = 0;
        } else {
          sideY += deltaY;
          mapY += stepY;
          side = 1;
        }
        tile =
          mapX < 0 || mapY < 0 || mapX >= level.width || mapY >= level.height
            ? 1
            : level.cells[mapY * level.width + mapX];
        if (tile > 0) break;
      }

      const perpDist =
        side === 0
          ? (mapX - originX + (1 - stepX) / 2) / (Math.abs(rayX) < 1e-9 ? 1e-9 : rayX)
          : (mapY - originY + (1 - stepY) / 2) / (Math.abs(rayY) < 1e-9 ? 1e-9 : rayY);
      const dist = Math.max(0.03, perpDist);
      zBuffer[x] = dist;

      const lineH = focal / dist;
      const top = height * 0.5 - lineH * 0.5;

      let wallX = side === 0 ? originY + dist * rayY : originX + dist * rayX;
      wallX -= Math.floor(wallX);
      let texX = Math.floor(wallX * TEXTURE_SIZE);
      if ((side === 0 && rayX > 0) || (side === 1 && rayY < 0)) {
        texX = TEXTURE_SIZE - texX - 1;
      }
      texX = clamp(texX, 0, TEXTURE_SIZE - 1);

      // 距离雾 + 侧面变暗
      const shadeIndex = clamp(
        Math.floor(dist * 0.5) + (side === 1 ? 1 : 0),
        0,
        SHADE_LEVELS - 1,
      );
      const set = textures.wall[tile] ?? textures.wall[1];
      const tex = set.shades[shadeIndex];
      ctx.drawImage(tex, texX, 0, 1, TEXTURE_SIZE, x, top, 1, lineH + 1);
    }
  }

  function collectSprites(state) {
    const list = [];
    for (const enemy of state.enemies) {
      const type = ENEMY_TYPES[enemy.type];
      const frames =
        enemy.type === 'avatar'
          ? sprites.avatars[(enemy.variant ?? 0) % sprites.avatars.length]
          : sprites.enemies[enemy.type];
      const frame = spriteFrame(enemy);
      const dead = enemy.state === 'dead';
      const img = (enemy.flash > 0.3 ? frames.hurt : frames.normal)[frame];
      list.push({
        x: enemy.x,
        y: enemy.y,
        z: 0,
        worldH: dead ? type.height * 0.4 : type.height,
        img,
        name: enemy.name,
        alpha: dead ? clamp(1 - Math.max(0, enemy.deadTime - 5) / 3, 0, 1) : 1,
      });
    }
    for (const p of state.projectiles) {
      list.push({ x: p.x, y: p.y, z: 0.36, worldH: 0.26, img: sprites.projectile, alpha: 1 });
    }
    for (const item of state.pickups) {
      list.push({
        x: item.x,
        y: item.y,
        z: 0.04 + Math.sin(item.bob * 2.2) * 0.035,
        worldH: 0.32,
        img: item.kind === 'shells' ? sprites.shells : sprites.health,
        alpha: 1,
      });
    }
    for (const p of state.particles) {
      list.push({
        x: p.x,
        y: p.y,
        z: p.z,
        worldH: p.size * 2,
        color: p.color,
        life: p.life / p.maxLife,
        particle: true,
        alpha: 1,
      });
    }
    return list;
  }

  function drawSprites(state, dirX, dirY, focal, planeLen) {
    const player = state.player;
    const list = collectSprites(state);
    for (const item of list) {
      const relX = item.x - player.x;
      const relY = item.y - player.y;
      item.depth = dirX * relX + dirY * relY;
      item.lateral = (dirX * relY - dirY * relX) / planeLen;
    }
    list.sort((a, b) => b.depth - a.depth);

    for (const item of list) {
      const depth = item.depth;
      if (depth < 0.2) continue;
      const screenX = (width * 0.5) * (1 + item.lateral / depth);
      const scale = focal / depth;

      if (item.particle) {
        const sy = height * 0.5 + (PLAYER.eyeHeight - item.z) * scale;
        const size = Math.max(1, item.worldH * scale);
        const col = Math.floor(screenX);
        if (col < 0 || col >= width) continue;
        if (zBuffer[col] < depth) continue;
        ctx.globalAlpha = clamp(item.life, 0, 1);
        ctx.fillStyle = item.color;
        ctx.fillRect(screenX - size * 0.5, sy - size * 0.5, size, size);
        ctx.globalAlpha = 1;
        continue;
      }

      const spriteH = item.worldH * scale;
      const spriteW = spriteH * (item.img.width / item.img.height);
      const bottom = height * 0.5 + (PLAYER.eyeHeight - item.z) * scale;
      const top = bottom - spriteH;
      const left = screenX - spriteW * 0.5;
      const right = left + spriteW;
      const x0 = Math.max(0, Math.floor(left));
      const x1 = Math.min(width - 1, Math.ceil(right));
      if (x1 < x0) continue;

      let occluded = false;
      for (let x = x0; x <= x1; x++) {
        if (zBuffer[x] < depth) {
          occluded = true;
          break;
        }
      }

      ctx.globalAlpha = item.alpha;
      if (!occluded) {
        ctx.drawImage(item.img, left, top, spriteW, spriteH);
      } else {
        const srcW = item.img.width;
        for (let x = x0; x <= x1; x++) {
          if (zBuffer[x] < depth) continue;
          const sx = clamp(Math.floor(((x - left) / spriteW) * srcW), 0, srcW - 1);
          ctx.drawImage(item.img, sx, 0, 1, item.img.height, x, top, 1, spriteH);
        }
      }
      ctx.globalAlpha = 1;

      // 联机对手的名字标签
      if (item.name && spriteH > 26) {
        const fontSize = clamp(Math.round(spriteH * 0.11), 9, 16);
        ctx.font = `${fontSize}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.fillText(item.name, screenX + 1, top - 7 + 1);
        ctx.fillStyle = 'rgba(235, 240, 250, 0.92)';
        ctx.fillText(item.name, screenX, top - 7);
        ctx.textAlign = 'left';
      }
    }
  }

  function render(state, view = {}) {
    const player = state.player;
    const fov = clamp(view.fov ?? 75, 55, 115);
    const planeLen = Math.tan((fov * Math.PI) / 360);
    const dirX = Math.cos(player.angle);
    const dirY = Math.sin(player.angle);
    const planeX = -dirY * planeLen;
    const planeY = dirX * planeLen;
    const focal = width / (2 * planeLen);

    const shake = (state.fx?.shake ?? 0) * (view.shake ?? 1);
    const shakeX = shake > 0 ? (Math.random() - 0.5) * shake * 10 : 0;
    const shakeY = shake > 0 ? (Math.random() - 0.5) * shake * 10 : 0;

    ctx.globalAlpha = 1;
    ctx.fillStyle = ceilGrad;
    ctx.fillRect(0, 0, width, height * 0.5 + 1);
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, height * 0.5, width, height * 0.5);

    ctx.save();
    ctx.translate(shakeX, shakeY);
    drawWalls(state, dirX, dirY, planeX, planeY, focal);
    drawSprites(state, dirX, dirY, focal, planeLen);
    ctx.restore();

    if (state.showViewmodel !== false) drawViewmodel(ctx, width, height, state);
  }

  resize();

  return { render, resize, textures, sprites };
}
