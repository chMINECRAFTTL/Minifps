// 多人联机会话接口（占位实现）
//
// 现实约束：真正的多人联机需要独立的权威服务器进程（WebSocket / ENet / 专用游戏服务器），
// 纯静态 HTML 无法提供。因此这一层只落地「客户端接口 + 状态机 + 协议约定」，
// 主界面保留了联机模式入口，服务器就绪后把 connect() 换成真实传输即可，上层无需改动。

export const NET_STATUS = {
  OFFLINE: 'offline',
  CONNECTING: 'connecting',
  ONLINE: 'online',
  ERROR: 'error',
};

export const NET_PROTOCOL = {
  version: 1,
  tickRate: 30,
  clientMessages: ['join', 'input', 'fire', 'switchWeapon', 'respawn', 'leave'],
  serverMessages: ['welcome', 'snapshot', 'hitFeedback', 'killFeed', 'roundEnd', 'error'],
};

export function createNetSession(options = {}) {
  const endpoint = options.endpoint ?? '';
  const statusListeners = new Set();
  const snapshotListeners = new Set();

  const session = {
    status: NET_STATUS.OFFLINE,
    reason: '尚未配置联机服务器',
    endpoint,
    protocol: NET_PROTOCOL,
    players: 0,
    tick: 0,

    // 真实实现示例：建立 WebSocket → 发送 join → 接收 snapshot 并驱动同一套 core 逻辑。
    // 当前没有服务器可连，直接返回失败原因，供 UI 展示。
    async connect() {
      session.status = NET_STATUS.CONNECTING;
      emitStatus();
      await new Promise((resolve) => setTimeout(resolve, 120));
      session.status = NET_STATUS.ERROR;
      session.reason = endpoint
        ? `无法连接 ${endpoint}：服务器尚未部署`
        : '当前构建未包含联机服务器';
      emitStatus();
      return { ok: false, reason: session.reason };
    },

    disconnect() {
      session.status = NET_STATUS.OFFLINE;
      session.reason = '已断开';
      emitStatus();
    },

    // 上行：输入帧（服务器权威模式下只发送意图，不发送位置）
    sendInput() {
      return false;
    },

    // 下行：订阅服务器快照
    onSnapshot(listener) {
      snapshotListeners.add(listener);
      return () => snapshotListeners.delete(listener);
    },

    onStatus(listener) {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
  };

  function emitStatus() {
    for (const listener of statusListeners) listener(session.status, session.reason);
  }

  return session;
}
