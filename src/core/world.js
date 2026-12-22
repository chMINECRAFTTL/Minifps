// 关卡数据。用字符画描述网格，方便快速迭代关卡设计；
// 与渲染实现解耦：任何渲染后端（Canvas 光栅 / WebGL / 引擎）都只读取同一份 level 数据。

// '#' 砖墙  'M' 金属墙  '.' 空地  'P' 玩家出生点  'E' 敌人出生点  'A' 补给点
export const MAP_LAYOUT = [
  '########################',
  '#......#########.......#',
  '#..E...#########...E...#',
  '#......#########.......#',
  '#......A.......#.......#',
  '#......#.......#.......#',
  '####.###.......####.####',
  '#......................#',
  '#...MMMM.......MMMM....#',
  '#...M..........M.......#',
  '#...M..........M...E...#',
  '#...M..............A...#',
  '#...M......P.......#...#',
  '#...M..........M.......#',
  '#...MMMM.......MMMM....#',
  '#......................#',
  '####.###.......####.####',
  '#......#.......#.......#',
  '#......#.......#.......#',
  '#..E...#########...E...#',
  '#......#########.......#',
  '#......#########.......#',
  '#......A.......#.......#',
  '########################',
];

const TILE_OF = { '.': 0, '#': 1, M: 2, P: 0, E: 0, A: 0 };

export function buildLevel(layout = MAP_LAYOUT) {
  const height = layout.length;
  const width = layout[0].length;
  const cells = new Uint8Array(width * height);
  const spawns = [];
  const supplySpots = [];
  let playerStart = { x: width / 2, y: height / 2, angle: 0 };

  for (let y = 0; y < height; y++) {
    const row = layout[y];
    if (row.length !== width) {
      throw new Error(`关卡第 ${y} 行宽度为 ${row.length}，应为 ${width}`);
    }
    for (let x = 0; x < width; x++) {
      const ch = row[x];
      cells[y * width + x] = TILE_OF[ch] ?? 0;
      const cx = x + 0.5;
      const cy = y + 0.5;
      if (ch === 'P') playerStart = { x: cx, y: cy, angle: 0 };
      else if (ch === 'E') spawns.push({ x: cx, y: cy });
      else if (ch === 'A') supplySpots.push({ x: cx, y: cy });
    }
  }

  return {
    name: 'RELAY OUTPOST 07',
    width,
    height,
    cells,
    spawns,
    supplySpots,
    playerStart,
  };
}

export const LEVEL = buildLevel();
