// 联机原型服务端：静态资源 + WebSocket 权威房间。
// 零第三方依赖，Node.js 20+ 可直接运行：node server/index.mjs

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { attachWebSocketServer } from './websocket.mjs';
import {
  COLORS,
  MAX_PLAYERS,
  addPlayer,
  applyInput,
  buildSnapshot,
  createRoom,
  removePlayer,
  stepRoom,
} from './room.mjs';
import { MSG, PROTOCOL_VERSION, TICK_RATE } from '../src/net/protocol.js';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number(process.env.PORT ?? 8000);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const room = createRoom('dm-1');
let nextPlayerId = 1;
const connections = new Set();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    let pathname = decodeURIComponent(url.pathname);

    if (pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('ok');
      return;
    }
    if (pathname === '/net-info') {
      const info = {
        protocol: PROTOCOL_VERSION,
        tickRate: TICK_RATE,
        room: room.id,
        players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, k: p.kills, d: p.deaths })),
        maxPlayers: MAX_PLAYERS,
        tick: room.tick,
      };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(info));
      return;
    }

    if (pathname === '/') pathname = '/index.html';
    const filePath = join(root, normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!filePath.startsWith(root)) {
      res.writeHead(403).end('403 Forbidden');
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
});

attachWebSocketServer(server, {
  path: '/net',
  onConnection(conn) {
    connections.add(conn);
    conn.sendJson({
      t: MSG.HELLO,
      v: PROTOCOL_VERSION,
      tickRate: TICK_RATE,
      maxPlayers: MAX_PLAYERS,
      room: room.id,
      colors: COLORS,
      level: 'RELAY OUTPOST 07',
      players: room.players.size,
    });

    conn.onMessage((raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.t === MSG.JOIN) {
        if (conn.playerId) return;
        const result = addPlayer(room, { id: `p${nextPlayerId++}`, name: msg.name });
        if (result.error) {
          conn.sendJson({ t: MSG.ERROR, code: result.error, message: '房间已满，请稍后再试' });
          return;
        }
        conn.playerId = result.player.id;
        conn.sendJson({
          t: MSG.WELCOME,
          id: result.player.id,
          name: result.player.name,
          color: result.player.colorIndex,
          room: room.id,
          tickRate: TICK_RATE,
          maxPlayers: MAX_PLAYERS,
          level: 'RELAY OUTPOST 07',
        });
        console.log(`[net] join ${result.player.id} ${result.player.name} (${room.players.size} online)`);
        return;
      }

      if (msg.t === MSG.INPUT && conn.playerId) {
        applyInput(room, conn.playerId, msg);
        return;
      }

      if (msg.t === MSG.PING) {
        conn.sendJson({ t: MSG.PONG, ts: msg.ts });
      }
    });

    conn.onClose(() => {
      connections.delete(conn);
      if (!conn.playerId) return;
      removePlayer(room, conn.playerId);
      console.log(`[net] leave ${conn.playerId} (${room.players.size} online)`);
    });
  },
});

setInterval(() => {
  if (room.players.size === 0) return;
  const now = Date.now();
  stepRoom(room, now);
  for (const conn of connections) {
    if (!conn.playerId || conn.closed) continue;
    conn.sendJson(buildSnapshot(room, conn.playerId, now));
  }
}, Math.round(1000 / TICK_RATE));

server.listen(port, '0.0.0.0', () => {
  console.log(`[minifps] server listening on :${port} (static=${root}, ws=/net)`);
});
