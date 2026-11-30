// Tiny WebAudio synth for UI feedback — no audio files needed.
let ctx = null;
let enabled = localStorageGet('scribble.sound', 'on') === 'on';

function localStorageGet(k, d) {
  try { return localStorage.getItem(k) ?? d; } catch { return d; }
}
function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, { at = 0, dur = 0.12, type = 'sine', vol = 0.15, slide = 0 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + at;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

const SOUNDS = {
  click: () => tone(660, { dur: 0.05, type: 'triangle', vol: 0.08 }),
  join: () => { tone(523, { dur: 0.1 }); tone(784, { at: 0.08, dur: 0.14 }); },
  leave: () => { tone(523, { dur: 0.1 }); tone(330, { at: 0.08, dur: 0.16 }); },
  correct: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.07, dur: 0.16, type: 'triangle', vol: 0.14 })),
  close: () => tone(440, { dur: 0.15, type: 'square', vol: 0.05, slide: 1.3 }),
  tick: () => tone(1200, { dur: 0.04, type: 'square', vol: 0.04 }),
  turn: () => { tone(392, { dur: 0.12, type: 'triangle' }); tone(587, { at: 0.12, dur: 0.2, type: 'triangle' }); },
  end: () => [784, 659, 523].forEach((f, i) => tone(f, { at: i * 0.1, dur: 0.18, type: 'triangle' })),
  win: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.11, dur: 0.2, type: 'triangle', vol: 0.15 })),
  pop: () => tone(900, { dur: 0.08, slide: 0.5, vol: 0.08 }),
};

export function play(name) {
  if (enabled && SOUNDS[name]) {
    try { SOUNDS[name](); } catch { /* ignore */ }
  }
}
export function isSoundOn() { return enabled; }
export function toggleSound() {
  enabled = !enabled;
  try { localStorage.setItem('scribble.sound', enabled ? 'on' : 'off'); } catch { /* ignore */ }
  return enabled;
}
