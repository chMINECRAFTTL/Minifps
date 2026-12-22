// 联机传输层：真实的 WebSocket 客户端（浏览器原生 WebSocket），
// 上层（src/net/match.js）只订阅快照与事件，不关心连接细节。

import { MSG, PROTOCOL_VERSION, defaultEndpoint } from './protocol.js';

export const NET_STATUS = {
  OFFLINE: 'offline',
  CONNECTING: 'connecting',
  ONLINE: 'online',
  ERROR: 'error',
};

export function createNetSession(options = {}) {
  const statusListeners = new Set();
  const snapshotListeners = new Set();
  const eventListeners = new Set();
  const welcomeListeners = new Set();

  let socket = null;
  let connectTimer = null;
  let pingTimer = null;
  let attempt = 0;

  const session = {
    status: NET_STATUS.OFFLINE,
    reason: '',
    endpoint: options.endpoint ?? defaultEndpoint(),
    protocol: PROTOCOL_VERSION,
    selfId: null,
    name: options.name ?? 'PLAYER',
    latency: 0,
    room: null,
    players: 0,
    welcome: null,

    connect(name = session.name) {
      if (socket) session.disconnect();
      session.name = String(name || 'PLAYER').slice(0, 16);
      session.status = NET_STATUS.CONNECTING;
      session.reason = '';
      attempt += 1;
      emitStatus();

      return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          resolve(result);
        };

        try {
          socket = new WebSocket(session.endpoint);
        } catch (error) {
          session.status = NET_STATUS.ERROR;
          session.reason = `无法创建连接：${error?.message ?? error}`;
          emitStatus();
          finish({ ok: false, reason: session.reason });
          return;
        }

        connectTimer = setTimeout(() => {
          if (session.status === NET_STATUS.CONNECTING) {
            session.status = NET_STATUS.ERROR;
            session.reason = '连接超时：服务器未响应';
            emitStatus();
            try {
              socket?.close();
            } catch {
              /* 忽略 */
            }
            finish({ ok: false, reason: session.reason });
          }
        }, 8000);

        socket.onopen = () => {
          socket.send(JSON.stringify({ t: MSG.JOIN, name: session.name, v: PROTOCOL_VERSION }));
          startPing();
        };

        socket.onmessage = (event) => {
          let msg;
          try {
            msg = JSON.parse(event.data);
          } catch {
            return;
          }
          if (!msg || typeof msg !== 'object') return;

          if (msg.t === MSG.WELCOME) {
            clearTimeout(connectTimer);
            session.status = NET_STATUS.ONLINE;
            session.selfId = msg.id;
            session.room = msg.room;
            session.welcome = msg;
            emitStatus();
            for (const listener of welcomeListeners) listener(msg);
            finish({ ok: true, id: msg.id });
          } else if (msg.t === MSG.SNAPSHOT) {
            session.players = msg.players?.length ?? 0;
            for (const listener of snapshotListeners) listener(msg);
          } else if (msg.t === MSG.PONG) {
            session.latency = Math.max(0, Math.round(performance.now() - Number(msg.ts ?? 0)));
          } else if (msg.t === MSG.ERROR) {
            session.status = NET_STATUS.ERROR;
            session.reason = msg.message ?? msg.code ?? '服务器拒绝连接';
            emitStatus();
            clearTimeout(connectTimer);
            finish({ ok: false, reason: session.reason });
            try {
              socket?.close();
            } catch {
              /* 忽略 */
            }
          }
        };

        socket.onerror = () => {
          if (session.status !== NET_STATUS.ONLINE) {
            session.status = NET_STATUS.ERROR;
            session.reason = '无法连接到服务器（网络或地址不可达）';
            emitStatus();
            clearTimeout(connectTimer);
            finish({ ok: false, reason: session.reason });
          }
        };

        socket.onclose = () => {
          clearTimeout(connectTimer);
          stopPing();
          const wasOnline = session.status === NET_STATUS.ONLINE;
          session.status = wasOnline ? NET_STATUS.ERROR : session.status;
          if (wasOnline) {
            session.reason = '与服务器的连接已断开';
            emitStatus();
          }
          finish({ ok: false, reason: session.reason || '连接已关闭' });
          socket = null;
        };
      });
    },

    disconnect() {
      clearTimeout(connectTimer);
      stopPing();
      const current = socket;
      socket = null;
      if (current) {
        try {
          current.close();
        } catch {
          /* 忽略 */
        }
      }
      session.status = NET_STATUS.OFFLINE;
      session.reason = '已断开';
      session.selfId = null;
      session.players = 0;
      emitStatus();
    },

    // 上行输入帧（绝对朝向 + 移动意图 + 开火），由服务端权威模拟
    sendInput(frame) {
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;
      try {
        socket.send(JSON.stringify({ t: MSG.INPUT, ...frame }));
        return true;
      } catch {
        return false;
      }
    },

    onSnapshot(listener) {
      snapshotListeners.add(listener);
      return () => snapshotListeners.delete(listener);
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    onWelcome(listener) {
      welcomeListeners.add(listener);
      return () => welcomeListeners.delete(listener);
    },
    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    get attempt() {
      return attempt;
    },
  };

  function emitStatus() {
    for (const listener of statusListeners) listener(session.status, session.reason);
  }

  function startPing() {
    stopPing();
    const tick = () => {
      if (!socket || socket.readyState !== WebSocket.OPEN) return;
      try {
        socket.send(JSON.stringify({ t: MSG.PING, ts: performance.now() }));
      } catch {
        /* 忽略 */
      }
    };
    tick();
    pingTimer = setInterval(tick, 2000);
  }

  function stopPing() {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
  }

  return session;
}
