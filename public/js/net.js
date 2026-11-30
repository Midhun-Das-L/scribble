// WebSocket client with auto-reconnect and a tiny event emitter.
export class Net {
  constructor() {
    this.handlers = new Map();
    this.queue = [];
    this.retry = 0;
    this.connect();
  }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws.onopen = () => {
      this.retry = 0;
      this.emit('_open');
      for (const m of this.queue.splice(0)) this.ws.send(m);
    };
    this.ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this.emit(msg.type, msg);
    };
    this.ws.onclose = () => {
      this.emit('_close');
      const delay = Math.min(8000, 500 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
  }

  send(type, data = {}) {
    const m = JSON.stringify({ type, ...data });
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(m);
    else if (type !== 'draw') this.queue.push(m);
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
    return this;
  }

  emit(type, msg) {
    for (const fn of this.handlers.get(type) || []) fn(msg);
  }
}
