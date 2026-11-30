// Drawing board: fixed internal resolution, normalised coordinates over the wire,
// replayable op history (for undo + late joiners) and scanline flood fill.
export const BOARD_W = 800;
export const BOARD_H = 600;
const BG = '#ffffff';
const uid = () => Math.random().toString(36).slice(2, 10);

export class Board {
  constructor(canvas, { onOp, cursorEl } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    canvas.width = BOARD_W;
    canvas.height = BOARD_H;
    this.onOp = onOp || (() => {});
    this.cursorEl = cursorEl;
    this.history = [];
    this.enabled = false;
    this.tool = 'brush';
    this.color = '#1b1b2f';
    this.size = 8;
    this.stroke = null;
    this.clear(false);
    this._bind();
  }

  setEnabled(on) {
    this.enabled = on;
    this.canvas.classList.toggle('can-draw', on);
    if (!on && this.cursorEl) this.cursorEl.hidden = true;
  }

  _pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  }

  _updateCursor(e) {
    if (!this.cursorEl) return;
    const r = this.canvas.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    this.cursorEl.hidden = !this.enabled || !inside || this.tool === 'fill';
    if (this.cursorEl.hidden) return;
    const d = Math.max(4, (this.size * r.width) / BOARD_W);
    Object.assign(this.cursorEl.style, {
      width: d + 'px',
      height: d + 'px',
      transform: `translate(${e.clientX - d / 2}px, ${e.clientY - d / 2}px)`,
      borderColor: this.tool === 'eraser' ? '#888' : this.color,
    });
  }

  _bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (!this.enabled || e.button > 0) return;
      e.preventDefault();
      c.setPointerCapture(e.pointerId);
      const p = this._pos(e);
      if (this.tool === 'fill') {
        const op = { t: 'fill', id: uid(), c: this.color, x: p[0], y: p[1] };
        this.apply(op);
        this.onOp(op);
        return;
      }
      const color = this.tool === 'eraser' ? BG : this.color;
      this.stroke = { id: uid(), c: color, w: this.size, last: p, pending: [p], timer: null };
      this._drawLine({ c: color, w: this.size, pts: [p] });
      this._scheduleFlush();
    });
    c.addEventListener('pointermove', (e) => {
      this._updateCursor(e);
      if (!this.stroke) return;
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of events) {
        const p = this._pos(ev);
        const prev = this.stroke.pending[this.stroke.pending.length - 1] || this.stroke.last;
        if (Math.hypot((p[0] - prev[0]) * BOARD_W, (p[1] - prev[1]) * BOARD_H) < 1.5) continue;
        this._drawLine({ c: this.stroke.c, w: this.stroke.w, pts: [prev, p] });
        this.stroke.pending.push(p);
      }
    });
    const end = () => {
      if (!this.stroke) return;
      this._flush();
      this.stroke = null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', (e) => {
      if (this.cursorEl) this.cursorEl.hidden = true;
      if (e.buttons === 0) end();
    });
  }

  _scheduleFlush() {
    if (!this.stroke) return;
    this.stroke.timer = setTimeout(() => {
      this._flush();
      this._scheduleFlush();
    }, 40);
  }

  _flush() {
    const s = this.stroke;
    if (!s) return;
    clearTimeout(s.timer);
    if (!s.pending.length) return;
    // include previous point so chunks connect seamlessly on the remote side
    const pts = s.sent ? [s.last, ...s.pending] : s.pending;
    for (let i = 0; i < pts.length; i += 250) {
      const op = { t: 'line', id: s.id, c: s.c, w: s.w, pts: pts.slice(Math.max(0, i - 1), i + 250) };
      this.history.push(op);
      this.onOp(op);
    }
    s.last = s.pending[s.pending.length - 1];
    s.pending = [];
    s.sent = true;
  }

  _drawLine({ c, w, pts }) {
    const ctx = this.ctx;
    ctx.strokeStyle = c;
    ctx.fillStyle = c;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0][0] * BOARD_W, pts[0][1] * BOARD_H, w / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0][0] * BOARD_W, pts[0][1] * BOARD_H);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * BOARD_W, pts[i][1] * BOARD_H);
    ctx.stroke();
  }

  _fill(nx, ny, hex) {
    const x0 = Math.floor(nx * (BOARD_W - 1));
    const y0 = Math.floor(ny * (BOARD_H - 1));
    const img = this.ctx.getImageData(0, 0, BOARD_W, BOARD_H);
    const d = img.data;
    const fr = parseInt(hex.slice(1, 3), 16);
    const fg = parseInt(hex.slice(3, 5), 16);
    const fb = parseInt(hex.slice(5, 7), 16);
    const start = (y0 * BOARD_W + x0) * 4;
    const tr = d[start], tg = d[start + 1], tb = d[start + 2];
    if (Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb) < 6) return;
    const TOL = 90;
    const match = (i) => Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) <= TOL;
    const seen = new Uint8Array(BOARD_W * BOARD_H);
    const stack = [[x0, y0]];
    while (stack.length) {
      let [x, y] = stack.pop();
      let idx = y * BOARD_W + x;
      while (x >= 0 && !seen[idx] && match(idx * 4)) { x--; idx--; }
      x++; idx++;
      let up = false, down = false;
      while (x < BOARD_W && !seen[idx] && match(idx * 4)) {
        seen[idx] = 1;
        const p = idx * 4;
        d[p] = fr; d[p + 1] = fg; d[p + 2] = fb; d[p + 3] = 255;
        if (y > 0) {
          const u = idx - BOARD_W;
          if (!seen[u] && match(u * 4)) { if (!up) { stack.push([x, y - 1]); up = true; } } else up = false;
        }
        if (y < BOARD_H - 1) {
          const dn = idx + BOARD_W;
          if (!seen[dn] && match(dn * 4)) { if (!down) { stack.push([x, y + 1]); down = true; } } else down = false;
        }
        x++; idx++;
      }
    }
    // Grow the fill by one pixel to cover anti-aliased stroke edges
    this.ctx.putImageData(img, 0, 0);
  }

  _render(op) {
    if (op.t === 'line') this._drawLine(op);
    else if (op.t === 'fill') this._fill(op.x, op.y, op.c);
    else if (op.t === 'clear') {
      this.ctx.fillStyle = BG;
      this.ctx.fillRect(0, 0, BOARD_W, BOARD_H);
    }
  }

  /** Apply an op coming from the network (or a local fill/clear). */
  apply(op) {
    if (op.t === 'undo') {
      this.history = this.history.filter((o) => o.id !== op.id);
      this.replay();
      return;
    }
    this.history.push(op);
    this._render(op);
  }

  replay(history = this.history) {
    this.history = history.slice();
    this.ctx.fillStyle = BG;
    this.ctx.fillRect(0, 0, BOARD_W, BOARD_H);
    for (const op of this.history) this._render(op);
  }

  undo() {
    if (!this.enabled || !this.history.length) return;
    const id = this.history[this.history.length - 1].id;
    this.history = this.history.filter((o) => o.id !== id);
    this.replay();
    this.onOp({ t: 'undo' });
  }

  clearBoard() {
    if (!this.enabled) return;
    const op = { t: 'clear', id: uid() };
    this.apply(op);
    this.onOp(op);
  }

  clear(resetHistory = true) {
    if (resetHistory) this.history = [];
    this.ctx.fillStyle = BG;
    this.ctx.fillRect(0, 0, BOARD_W, BOARD_H);
  }

  toDataURL() {
    return this.canvas.toDataURL('image/png');
  }
}
