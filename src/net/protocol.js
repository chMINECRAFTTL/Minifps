// 联机协议约定（客户端与服务端共享的常量，纯数据、无副作用）。
// 传输：WebSocket 文本帧 + JSON。服务端 30Hz 权威广播快照。

export const PROTOCOL_VERSION = 2;
export const TICK_RATE = 30;
export const MAX_PLAYERS = 8;
export const INPUT_RATE = 30;

export const MSG = {
  // 客户端 → 服务端
  JOIN: 'join',
  INPUT: 'input',
  PING: 'ping',
  // 服务端 → 客户端
  HELLO: 'hello',
  WELCOME: 'welcome',
  SNAPSHOT: 'snapshot',
  PONG: 'pong',
  ERROR: 'error',
};

export const CLIENT_MESSAGES = [MSG.JOIN, MSG.INPUT, MSG.PING];
export const SERVER_MESSAGES = [MSG.HELLO, MSG.WELCOME, MSG.SNAPSHOT, MSG.PONG, MSG.ERROR];

// 供联机界面展示的协议摘要
export const NET_PROTOCOL = {
  version: PROTOCOL_VERSION,
  tickRate: TICK_RATE,
  transport: 'WebSocket',
  clientMessages: CLIENT_MESSAGES,
  serverMessages: SERVER_MESSAGES,
  maxPlayers: MAX_PLAYERS,
};

// 事件类型（快照 ev 数组）
export const EVENTS = ['join', 'leave', 'respawn', 'shot', 'hit', 'kill'];

// 客户端默认接入地址：与页面同源的 /net
export function defaultEndpoint(loc = typeof location !== 'undefined' ? location : null) {
  if (!loc) return 'ws://127.0.0.1:8000/net';
  const protocol = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${loc.host}/net`;
}
