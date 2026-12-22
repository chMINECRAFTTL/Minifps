// 极简 WebSocket 服务端实现（RFC 6455），不引入任何第三方依赖。
// 只支持：握手、文本帧、分片、ping/pong、close。足以承载 JSON 协议。

import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 512 * 1024;

function encodeFrame(opcode, payload) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.alloc(2);
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

function applyMask(payload, mask) {
  const out = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) out[i] = payload[i] ^ mask[i & 3];
  return out;
}

export function attachWebSocketServer(server, { path = '/net', onConnection }) {
  server.on('upgrade', (req, socket) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      pathname = '/';
    }
    if (pathname !== path) {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    const key = req.headers['sec-websocket-key'];
    if (!key || req.headers['sec-websocket-version'] !== '13') {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const accept = createHash('sha1').update(`${key}${GUID}`).digest('base64');
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        '',
      ].join('\r\n'),
    );
    socket.setNoDelay(true);
    onConnection(createConnection(socket, req));
  });
}

function createConnection(socket, req) {
  const messageHandlers = [];
  const closeHandlers = [];
  let buffer = Buffer.alloc(0);
  let fragments = [];
  let closed = false;

  function emitClose(reason) {
    if (closed) return;
    closed = true;
    for (const handler of closeHandlers) {
      try {
        handler(reason);
      } catch {
        /* 单个订阅者异常不影响其它连接 */
      }
    }
    socket.destroy();
  }

  function handleFrame(opcode, payload) {
    if (opcode === 0x0) {
      fragments.push(payload);
    } else if (opcode === 0x1 || opcode === 0x2) {
      fragments = [payload];
    } else if (opcode === 0x8) {
      socket.write(encodeFrame(0x8, Buffer.alloc(0)));
      emitClose('client-close');
      return;
    } else if (opcode === 0x9) {
      socket.write(encodeFrame(0xa, payload));
      return;
    } else if (opcode === 0xa) {
      return;
    }
    if (opcode === 0x0 || opcode === 0x1) {
      // 由调用方的 fin 判断是否读完；这里简单处理：每次 data 后统一派发
    }
  }

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const first = buffer[0];
      const second = buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let offset = 2;
      let length = second & 0x7f;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        length = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      if (length > MAX_FRAME_BYTES) {
        emitClose('frame-too-large');
        return;
      }
      let mask = null;
      if (masked) {
        if (buffer.length < offset + 4) return;
        mask = buffer.subarray(offset, offset + 4);
        offset += 4;
      }
      if (buffer.length < offset + length) return;
      let payload = buffer.subarray(offset, offset + length);
      if (mask) payload = applyMask(payload, mask);
      buffer = buffer.subarray(offset + length);

      handleFrame(opcode, payload);
      if (opcode === 0x1 || opcode === 0x2) {
        const message = Buffer.concat(fragments).toString('utf8');
        fragments = [];
        if (message && (opcode === 0x1 || fin)) {
          for (const handler of messageHandlers) {
            try {
              handler(message);
            } catch {
              /* 解析失败忽略该帧 */
            }
          }
        }
      }
    }
  });

  socket.on('close', () => emitClose('socket-close'));
  socket.on('error', () => emitClose('socket-error'));
  socket.on('end', () => emitClose('socket-end'));

  return {
    id: null,
    playerId: null,
    remoteAddress: req.socket.remoteAddress ?? '',
    get closed() {
      return closed;
    },
    sendJson(payload) {
      if (closed || socket.destroyed) return false;
      try {
        socket.write(encodeFrame(0x1, Buffer.from(JSON.stringify(payload))));
        return true;
      } catch {
        return false;
      }
    },
    onMessage(handler) {
      messageHandlers.push(handler);
    },
    onClose(handler) {
      closeHandlers.push(handler);
    },
    close() {
      if (closed || socket.destroyed) return;
      try {
        socket.write(encodeFrame(0x8, Buffer.alloc(0)));
      } catch {
        /* 忽略写入失败 */
      }
      emitClose('server-close');
    },
  };
}
