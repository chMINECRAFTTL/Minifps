// 网格寻路：以玩家所在格子为源做 BFS，生成全局距离场（flow field）。
// 敌人只需读取相邻格子的距离即可沿最短路径绕过墙角，代价极低且完全与渲染无关。

export function createNavGrid(level) {
  return {
    width: level.width,
    height: level.height,
    dist: new Int32Array(level.width * level.height).fill(-1),
    queue: new Int32Array(level.width * level.height),
    targetCell: -1,
  };
}

export function buildFlowField(nav, level, targetX, targetY) {
  const width = nav.width;
  const height = nav.height;
  const cells = level.cells;
  const tx = Math.floor(targetX);
  const ty = Math.floor(targetY);
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return;
  const start = ty * width + tx;
  if (cells[start] > 0) return;

  nav.dist.fill(-1);
  nav.targetCell = start;
  const queue = nav.queue;
  let head = 0;
  let tail = 0;
  nav.dist[start] = 0;
  queue[tail++] = start;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % width;
    const cy = (cur - cx) / width;
    const nextDist = nav.dist[cur] + 1;
    // 上、下、左、右
    const neighbours = [
      cx > 0 ? cur - 1 : -1,
      cx < width - 1 ? cur + 1 : -1,
      cy > 0 ? cur - width : -1,
      cy < height - 1 ? cur + width : -1,
    ];
    for (const idx of neighbours) {
      if (idx < 0 || nav.dist[idx] >= 0 || cells[idx] > 0) continue;
      nav.dist[idx] = nextDist;
      queue[tail++] = idx;
    }
  }
}

// 返回指向下一格中心的方向（单位向量），不可达时返回 null
export function flowDirection(nav, x, y) {
  const width = nav.width;
  const height = nav.height;
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  if (cx < 0 || cy < 0 || cx >= width || cy >= height) return null;
  const idx = cy * width + cx;
  const here = nav.dist[idx];
  if (here < 0) return null;
  if (here === 0) return null;

  let best = here;
  let bestX = -1;
  let bestY = -1;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      if (ox === 0 && oy === 0) continue;
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const nidx = ny * width + nx;
      const nd = nav.dist[nidx];
      if (nd < 0 || nd >= best) continue;
      // 斜向移动不允许穿墙角
      if (ox !== 0 && oy !== 0) {
        if (nav.dist[cy * width + nx] < 0 || nav.dist[ny * width + cx] < 0) continue;
      }
      best = nd;
      bestX = nx;
      bestY = ny;
    }
  }
  if (bestX < 0) return null;

  const targetX = bestX + 0.5;
  const targetY = bestY + 0.5;
  const dx = targetX - x;
  const dy = targetY - y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}
