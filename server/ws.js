'use strict';
/**
 * Minimal, dependency-free WebSocket (RFC 6455) server implementation.
 * Supports text frames, fragmentation, ping/pong and close handshakes.
 */
const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 256 * 1024; // 256 KB per message

class WebSocketConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentSize = 0;
    this.fragmentOp = 0;
    this.isOpen = true;
    this.isAlive = true;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('error', () => this._handleClose());
  }

  _onData(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (this.isOpen) {
      if (this.buffer.length < 2) return;
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let length = b1 & 0x7f;
      let offset = 2;

      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const big = this.buffer.readBigUInt64BE(2);
        if (big > BigInt(MAX_PAYLOAD)) return this.terminate();
        length = Number(big);
        offset = 10;
      }
      if (length > MAX_PAYLOAD) return this.terminate();
      if (!masked) return this.terminate(); // clients MUST mask frames

      const maskOffset = offset;
      offset += 4;
      if (this.buffer.length < offset + length) return;

      const payload = Buffer.from(this.buffer.subarray(offset, offset + length));
      const mask = this.buffer.subarray(maskOffset, maskOffset + 4);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buffer = this.buffer.subarray(offset + length);
      this._onFrame(fin, opcode, payload);
    }
  }

  _onFrame(fin, opcode, payload) {
    switch (opcode) {
      case 0x8: // close
        this._writeFrame(0x8, payload.subarray(0, 2));
        this.socket.end();
        this._handleClose();
        return;
      case 0x9: // ping
        this._writeFrame(0xa, payload);
        return;
      case 0xa: // pong
        this.isAlive = true;
        return;
      case 0x1:
      case 0x2:
        this.fragments = [payload];
        this.fragmentSize = payload.length;
        this.fragmentOp = opcode;
        break;
      case 0x0:
        this.fragments.push(payload);
        this.fragmentSize += payload.length;
        if (this.fragmentSize > MAX_PAYLOAD) return this.terminate();
        break;
      default:
        return this.terminate();
    }
    if (fin) {
      const data = Buffer.concat(this.fragments);
      this.fragments = [];
      this.fragmentSize = 0;
      this.isAlive = true;
      if (this.fragmentOp === 0x1) this.emit('message', data.toString('utf8'));
    }
  }

  _writeFrame(opcode, payload) {
    if (!this.isOpen || this.socket.destroyed) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  send(data) {
    this._writeFrame(0x1, Buffer.from(typeof data === 'string' ? data : JSON.stringify(data), 'utf8'));
  }

  ping() {
    this._writeFrame(0x9, Buffer.alloc(0));
  }

  close(code = 1000) {
    const buf = Buffer.alloc(2);
    buf.writeUInt16BE(code, 0);
    this._writeFrame(0x8, buf);
    this.socket.end();
    this._handleClose();
  }

  terminate() {
    this.socket.destroy();
    this._handleClose();
  }

  _handleClose() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.emit('close');
  }
}

/**
 * Attach a WebSocket endpoint to an existing http.Server.
 * @param {import('http').Server} server
 * @param {{ path?: string, onConnection: (ws: WebSocketConnection, req) => void, heartbeatMs?: number }} opts
 */
function attachWebSocketServer(server, { path = '/ws', onConnection, heartbeatMs = 25000 }) {
  const clients = new Set();

  server.on('upgrade', (req, socket) => {
    const url = (req.url || '').split('?')[0];
    const key = req.headers['sec-websocket-key'];
    const upgrade = (req.headers.upgrade || '').toLowerCase();
    if (url !== path || upgrade !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );
    const ws = new WebSocketConnection(socket);
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
    onConnection(ws, req);
  });

  const heartbeat = setInterval(() => {
    for (const ws of clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatMs);
  heartbeat.unref();
  server.on('close', () => clearInterval(heartbeat));

  return { clients };
}

module.exports = { attachWebSocketServer, WebSocketConnection };
