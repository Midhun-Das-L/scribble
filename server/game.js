'use strict';
const crypto = require('crypto');
const { pickWords, CATEGORIES } = require('./words');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CHOOSE_TIME = 15;
const TURN_END_TIME = 6;
const MAX_HISTORY = 20000;

const DEFAULT_SETTINGS = Object.freeze({
  maxPlayers: 8,
  rounds: 3,
  drawTime: 80,
  wordChoices: 3,
  hints: 2,
  category: 'general',
  customWords: [],
  customOnly: false,
});

const clamp = (n, lo, hi, d) => {
  n = Number(n);
  if (!Number.isFinite(n)) return d;
  return Math.min(hi, Math.max(lo, Math.round(n)));
};

function sanitizeSettings(input = {}, prev = DEFAULT_SETTINGS) {
  const s = { ...prev };
  if ('maxPlayers' in input) s.maxPlayers = clamp(input.maxPlayers, 2, 12, prev.maxPlayers);
  if ('rounds' in input) s.rounds = clamp(input.rounds, 1, 10, prev.rounds);
  if ('drawTime' in input) s.drawTime = clamp(input.drawTime, 30, 180, prev.drawTime);
  if ('wordChoices' in input) s.wordChoices = clamp(input.wordChoices, 1, 5, prev.wordChoices);
  if ('hints' in input) s.hints = clamp(input.hints, 0, 5, prev.hints);
  if ('category' in input && CATEGORIES[input.category]) s.category = input.category;
  if ('customOnly' in input) s.customOnly = !!input.customOnly;
  if ('customWords' in input) {
    const raw = Array.isArray(input.customWords) ? input.customWords : String(input.customWords || '').split(',');
    s.customWords = Array.from(
      new Set(
        raw
          .map((w) => String(w).trim().toLowerCase().replace(/\s+/g, ' '))
          .filter((w) => w.length >= 2 && w.length <= 30)
      )
    ).slice(0, 200);
  }
  return s;
}

function cleanText(str, max) {
  return String(str || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

function normalizeGuess(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

const HEX = /^#[0-9a-f]{6}$/i;
function sanitizeDrawOp(op) {
  if (!op || typeof op !== 'object') return null;
  const id = String(op.id || '').slice(0, 24);
  if (op.t === 'line') {
    if (!Array.isArray(op.pts) || op.pts.length === 0 || op.pts.length > 300) return null;
    const pts = [];
    for (const p of op.pts) {
      if (!Array.isArray(p)) return null;
      const x = Number(p[0]);
      const y = Number(p[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      pts.push([Math.min(1, Math.max(0, +x.toFixed(4))), Math.min(1, Math.max(0, +y.toFixed(4)))]);
    }
    if (!HEX.test(op.c)) return null;
    return { t: 'line', id, c: op.c, w: clamp(op.w, 1, 80, 6), pts };
  }
  if (op.t === 'fill') {
    if (!HEX.test(op.c)) return null;
    const x = Number(op.x);
    const y = Number(op.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { t: 'fill', id, c: op.c, x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
  }
  if (op.t === 'clear') return { t: 'clear', id };
  if (op.t === 'undo') return { t: 'undo' };
  return null;
}

function sanitizeAvatar(a = {}) {
  return {
    color: clamp(a.color, 0, 17, 0),
    eyes: clamp(a.eyes, 0, 9, 0),
    mouth: clamp(a.mouth, 0, 9, 0),
    acc: clamp(a.acc, 0, 9, 0),
  };
}

class Player {
  constructor(id, ws) {
    this.id = id;
    this.ws = ws;
    this.name = 'Player';
    this.avatar = sanitizeAvatar();
    this.room = null;
    this.score = 0;
    this.guessed = false;
    this.lastGain = 0;
    this.chatTimes = [];
  }
  send(type, data = {}) {
    if (this.ws && this.ws.isOpen) this.ws.send(JSON.stringify({ type, ...data }));
  }
  publicInfo() {
    return {
      id: this.id,
      name: this.name,
      avatar: this.avatar,
      score: this.score,
      guessed: this.guessed,
    };
  }
}

class Room {
  constructor(manager, { name, isPrivate, settings, hostId }) {
    this.manager = manager;
    this.id = manager.generateCode();
    this.name = cleanText(name, 32) || 'Scribble Room';
    this.isPrivate = !!isPrivate;
    this.settings = sanitizeSettings(settings);
    this.hostId = hostId;
    this.players = new Map();
    this.state = 'lobby'; // lobby | choosing | drawing | turnEnd | gameOver
    this.createdAt = Date.now();
    this._resetGame();
  }

  _resetGame() {
    this.round = 0;
    this.queue = [];
    this.drawerId = null;
    this.word = null;
    this.wordChoices = [];
    this.revealed = new Set();
    this.hintTimes = [];
    this.history = [];
    this.usedWords = new Set();
    this.phaseEndsAt = 0;
    this.turnStartedAt = 0;
    this.guessOrder = 0;
    this.ratings = new Map();
    for (const p of this.players.values()) {
      p.score = 0;
      p.guessed = false;
      p.lastGain = 0;
    }
  }

  get isFull() {
    return this.players.size >= this.settings.maxPlayers;
  }

  summary() {
    const players = [...this.players.values()];
    return {
      id: this.id,
      name: this.name,
      players: players.length,
      maxPlayers: this.settings.maxPlayers,
      state: this.state,
      round: this.round,
      rounds: this.settings.rounds,
      drawTime: this.settings.drawTime,
      category: this.settings.category,
      categoryLabel: CATEGORIES[this.settings.category].label,
      avatars: players.slice(0, 5).map((p) => p.avatar),
      host: this.players.get(this.hostId)?.name || '',
    };
  }

  hintPattern() {
    if (!this.word) return [];
    return [...this.word].map((ch, i) => (ch === ' ' || ch === '-' ? ch : this.revealed.has(i) ? ch : '_'));
  }

  snapshotFor(player) {
    const isDrawer = player.id === this.drawerId;
    const showWord = isDrawer || this.state === 'turnEnd' || player.guessed;
    return {
      room: {
        id: this.id,
        name: this.name,
        isPrivate: this.isPrivate,
        hostId: this.hostId,
        settings: this.settings,
        state: this.state,
        round: this.round,
        drawerId: this.drawerId,
        hint: this.hintPattern(),
        word: showWord ? this.word : null,
        phaseEndsAt: this.phaseEndsAt,
        serverNow: Date.now(),
        players: [...this.players.values()].map((p) => p.publicInfo()),
      },
      history: this.history,
    };
  }

  broadcast(type, data = {}, exceptId = null) {
    const msg = JSON.stringify({ type, ...data });
    for (const p of this.players.values()) {
      if (p.id !== exceptId && p.ws && p.ws.isOpen) p.ws.send(msg);
    }
  }

  system(text, kind = 'system') {
    this.broadcast('chat', { kind, text });
  }

  sendPlayers() {
    this.broadcast('players', {
      players: [...this.players.values()].map((p) => p.publicInfo()),
      hostId: this.hostId,
      drawerId: this.drawerId,
    });
  }

  addPlayer(player) {
    player.room = this;
    player.score = 0;
    player.guessed = false;
    this.players.set(player.id, player);
    if (!this.players.has(this.hostId)) this.hostId = player.id;
    player.send('roomJoined', this.snapshotFor(player));
    this.broadcast('chat', { kind: 'join', text: `${player.name} joined the room` }, player.id);
    this.sendPlayers();
    this.manager.roomsChanged();
  }

  removePlayer(player, reason = 'left') {
    if (!this.players.has(player.id)) return;
    this.players.delete(player.id);
    player.room = null;
    this.queue = this.queue.filter((id) => id !== player.id);
    this.ratings.delete(player.id);

    if (this.players.size === 0) {
      this.manager.deleteRoom(this);
      return;
    }
    this.system(`${player.name} ${reason === 'kicked' ? 'was kicked' : 'left the room'}`, 'leave');
    if (this.hostId === player.id) {
      this.hostId = this.players.keys().next().value;
      const host = this.players.get(this.hostId);
      this.system(`${host.name} is now the host 👑`);
    }

    if (this.state !== 'lobby' && this.state !== 'gameOver') {
      if (this.players.size < 2) {
        this.system('Not enough players — game stopped.');
        this.toLobby();
      } else if (this.drawerId === player.id) {
        this.endTurn('drawerLeft');
      } else if (this.state === 'drawing') {
        this.checkAllGuessed();
      }
    }
    this.sendPlayers();
    this.manager.roomsChanged();
  }

  toLobby() {
    this.state = 'lobby';
    this._resetGame();
    for (const p of this.players.values()) p.send('roomJoined', this.snapshotFor(p));
    this.manager.roomsChanged();
  }

  updateSettings(player, settings) {
    if (player.id !== this.hostId || this.state !== 'lobby') return;
    this.settings = sanitizeSettings(settings, this.settings);
    if (typeof settings.name === 'string') this.name = cleanText(settings.name, 32) || this.name;
    if ('isPrivate' in settings) this.isPrivate = !!settings.isPrivate;
    this.broadcast('settings', { settings: this.settings, name: this.name, isPrivate: this.isPrivate });
    this.manager.roomsChanged();
  }

  start(player) {
    if (player.id !== this.hostId) return player.send('error', { message: 'Only the host can start the game.' });
    if (this.state !== 'lobby' && this.state !== 'gameOver')
      return player.send('error', { message: 'Game already running.' });
    if (this.players.size < 2) return player.send('error', { message: 'You need at least 2 players to start.' });
    this._resetGame();
    this.broadcast('gameStarted', {});
    this.sendPlayers();
    this.nextTurn();
  }

  nextTurn() {
    this.queue = this.queue.filter((id) => this.players.has(id));
    if (this.queue.length === 0) {
      if (this.round >= this.settings.rounds) return this.gameOver();
      this.round += 1;
      this.queue = [...this.players.keys()];
      this.broadcast('round', { round: this.round, rounds: this.settings.rounds });
    }
    this.drawerId = this.queue.shift();
    this.word = null;
    this.revealed = new Set();
    this.history = [];
    this.ratings = new Map();
    this.guessOrder = 0;
    for (const p of this.players.values()) {
      p.guessed = false;
      p.lastGain = 0;
    }
    const drawer = this.players.get(this.drawerId);
    this.wordChoices = pickWords({
      category: this.settings.category,
      customWords: this.settings.customWords,
      customOnly: this.settings.customOnly,
      count: this.settings.wordChoices,
      used: this.usedWords,
    });
    this.state = 'choosing';
    this.phaseEndsAt = Date.now() + CHOOSE_TIME * 1000;
    this.broadcast(
      'choosing',
      { drawerId: this.drawerId, name: drawer.name, round: this.round, phaseEndsAt: this.phaseEndsAt, serverNow: Date.now() },
      this.drawerId
    );
    drawer.send('chooseWord', { choices: this.wordChoices, phaseEndsAt: this.phaseEndsAt, serverNow: Date.now(), round: this.round });
    this.sendPlayers();
    this.manager.roomsChanged();
  }

  chooseWord(player, index) {
    if (this.state !== 'choosing' || player.id !== this.drawerId) return;
    const i = clamp(index, 0, this.wordChoices.length - 1, 0);
    this.beginDrawing(this.wordChoices[i]);
  }

  beginDrawing(word) {
    this.word = word;
    this.usedWords.add(word);
    this.state = 'drawing';
    const now = Date.now();
    this.turnStartedAt = now;
    this.phaseEndsAt = now + this.settings.drawTime * 1000;
    const letters = [...word].filter((c) => c !== ' ' && c !== '-').length;
    const hintCount = Math.min(this.settings.hints, Math.max(0, Math.floor(letters / 2)));
    this.hintTimes = [];
    for (let i = 1; i <= hintCount; i++) {
      // reveal hints through the second half of the turn
      const frac = 0.4 + (0.5 * i) / (hintCount + 1);
      this.hintTimes.push(now + this.settings.drawTime * 1000 * frac);
    }
    const drawer = this.players.get(this.drawerId);
    this.broadcast('turnStart', {
      drawerId: this.drawerId,
      name: drawer.name,
      hint: this.hintPattern(),
      phaseEndsAt: this.phaseEndsAt,
      serverNow: now,
    });
    drawer.send('yourWord', { word });
  }

  revealHint() {
    const hidden = [...this.word]
      .map((ch, i) => (ch !== ' ' && ch !== '-' && !this.revealed.has(i) ? i : -1))
      .filter((i) => i >= 0);
    if (hidden.length <= 1) return;
    this.revealed.add(hidden[Math.floor(Math.random() * hidden.length)]);
    const hint = this.hintPattern();
    for (const p of this.players.values()) {
      if (p.id !== this.drawerId && !p.guessed) p.send('hint', { hint });
    }
  }

  handleDraw(player, rawOp) {
    if (this.state !== 'drawing' || player.id !== this.drawerId) return;
    const op = sanitizeDrawOp(rawOp);
    if (!op) return;
    if (op.t === 'undo') {
      const last = this.history[this.history.length - 1];
      if (!last) return;
      const id = last.id;
      this.history = this.history.filter((o) => o.id !== id);
      this.broadcast('draw', { op: { t: 'undo', id } }, player.id);
      return;
    }
    if (this.history.length >= MAX_HISTORY) return;
    // 'clear' is kept as an op (not a reset) so it can be undone by replaying history
    this.history.push(op);
    this.broadcast('draw', { op }, player.id);
  }

  handleChat(player, rawText) {
    const text = cleanText(rawText, 100);
    if (!text) return;
    const now = Date.now();
    player.chatTimes = player.chatTimes.filter((t) => now - t < 4000);
    if (player.chatTimes.length >= 6) return player.send('chat', { kind: 'system', text: 'Slow down! 🐢' });
    player.chatTimes.push(now);

    const msg = { kind: 'normal', from: player.id, name: player.name, text };
    if (this.state !== 'drawing') return this.broadcast('chat', msg);

    // Drawer or already-guessed players: secret chat among those who know the word
    if (player.id === this.drawerId || player.guessed) {
      if (this.word && normalizeGuess(text).includes(normalizeGuess(this.word))) {
        return player.send('chat', { kind: 'system', text: "Don't reveal the word! 🤫" });
      }
      for (const p of this.players.values()) {
        if (p.id === this.drawerId || p.guessed) p.send('chat', { ...msg, kind: 'secret' });
      }
      return;
    }

    const guess = normalizeGuess(text);
    const answer = normalizeGuess(this.word);
    if (guess === answer) return this.correctGuess(player);
    if (answer.length > 3 && levenshtein(guess, answer) === 1) {
      player.send('chat', { kind: 'close', text: `'${text}' is close!` });
    }
    this.broadcast('chat', msg);
  }

  correctGuess(player) {
    const now = Date.now();
    const total = this.settings.drawTime * 1000;
    const timeLeft = Math.max(0, this.phaseEndsAt - now);
    const order = this.guessOrder++;
    const gain = Math.max(50, Math.round(100 + 400 * (timeLeft / total) - order * 20));
    player.guessed = true;
    player.score += gain;
    player.lastGain = gain;

    const drawer = this.players.get(this.drawerId);
    const guessers = this.players.size - 1;
    const drawerGain = Math.round(gain / Math.max(1, guessers) / 1.5) + 10;
    if (drawer) {
      drawer.score += drawerGain;
      drawer.lastGain += drawerGain;
    }

    this.broadcast('guessed', { playerId: player.id, name: player.name, gain, first: order === 0 });
    player.send('yourWord', { word: this.word });
    this.sendPlayers();
    this.checkAllGuessed();
  }

  checkAllGuessed() {
    if (this.state !== 'drawing') return;
    const guessers = [...this.players.values()].filter((p) => p.id !== this.drawerId);
    if (guessers.length > 0 && guessers.every((p) => p.guessed)) this.endTurn('allGuessed');
  }

  rate(player, value) {
    if (this.state !== 'drawing' || player.id === this.drawerId) return;
    const v = value > 0 ? 1 : -1;
    if (this.ratings.get(player.id) === v) return;
    this.ratings.set(player.id, v);
    this.broadcast('rated', { playerId: player.id, name: player.name, value: v });
  }

  endTurn(reason) {
    if (this.state !== 'drawing' && this.state !== 'choosing') return;
    const word = this.word || this.wordChoices[0] || '';
    this.state = 'turnEnd';
    this.phaseEndsAt = Date.now() + TURN_END_TIME * 1000;
    const gains = [...this.players.values()]
      .map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, gain: p.lastGain }))
      .sort((a, b) => b.gain - a.gain);
    let likes = 0;
    let dislikes = 0;
    for (const v of this.ratings.values()) v > 0 ? likes++ : dislikes++;
    this.broadcast('turnEnd', { word, reason, gains, likes, dislikes, phaseEndsAt: this.phaseEndsAt, serverNow: Date.now() });
    this.sendPlayers();
  }

  gameOver() {
    this.state = 'gameOver';
    this.drawerId = null;
    this.word = null;
    const ranking = [...this.players.values()]
      .map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, score: p.score }))
      .sort((a, b) => b.score - a.score);
    this.broadcast('gameOver', { ranking });
    this.sendPlayers();
    this.manager.roomsChanged();
  }

  kick(player, targetId) {
    if (player.id !== this.hostId || targetId === player.id) return;
    const target = this.players.get(targetId);
    if (!target) return;
    target.send('kicked', { message: 'You were kicked by the host.' });
    this.removePlayer(target, 'kicked');
  }

  reaction(player, emoji) {
    const allowed = ['👍', '😂', '😮', '🔥', '❤️', '👏', '🤔', '💀'];
    if (!allowed.includes(emoji)) return;
    const now = Date.now();
    if (player._lastReaction && now - player._lastReaction < 700) return;
    player._lastReaction = now;
    this.broadcast('reaction', { playerId: player.id, emoji });
  }

  tick(now) {
    if (this.state === 'choosing' && now >= this.phaseEndsAt) {
      const words = this.wordChoices;
      this.beginDrawing(words[Math.floor(Math.random() * words.length)]);
    } else if (this.state === 'drawing') {
      while (this.hintTimes.length && now >= this.hintTimes[0]) {
        this.hintTimes.shift();
        this.revealHint();
      }
      if (now >= this.phaseEndsAt) this.endTurn('timeUp');
    } else if (this.state === 'turnEnd' && now >= this.phaseEndsAt) {
      this.nextTurn();
    }
  }
}

class GameManager {
  constructor() {
    this.rooms = new Map();
    this.players = new Map();
    this.browsers = new Set(); // players watching the room list
    this._roomsDirty = false;
    this.loop = setInterval(() => this._tick(), 250);
    this.loop.unref();
  }

  stop() {
    clearInterval(this.loop);
  }

  generateCode() {
    let code;
    do {
      code = Array.from(crypto.randomBytes(5), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    } while (this.rooms.has(code));
    return code;
  }

  _tick() {
    const now = Date.now();
    for (const room of this.rooms.values()) room.tick(now);
    if (this._roomsDirty) {
      this._roomsDirty = false;
      const list = this.publicRooms();
      for (const p of this.browsers) p.send('rooms', { rooms: list });
    }
  }

  roomsChanged() {
    this._roomsDirty = true;
  }

  publicRooms() {
    return [...this.rooms.values()]
      .filter((r) => !r.isPrivate)
      .map((r) => r.summary())
      .sort((a, b) => b.players - a.players);
  }

  deleteRoom(room) {
    this.rooms.delete(room.id);
    this.roomsChanged();
  }

  connect(ws) {
    const id = crypto.randomBytes(6).toString('hex');
    const player = new Player(id, ws);
    this.players.set(id, player);
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      try {
        this.handle(player, msg);
      } catch (err) {
        console.error('Error handling message', msg.type, err);
      }
    });
    ws.on('close', () => {
      this.browsers.delete(player);
      if (player.room) player.room.removePlayer(player);
      this.players.delete(id);
    });
    player.send('welcome', { id });
    return player;
  }

  createRoom(player, { name, isPrivate, settings } = {}) {
    if (player.room) player.room.removePlayer(player);
    const room = new Room(this, {
      name: name || `${player.name}'s room`,
      isPrivate,
      settings,
      hostId: player.id,
    });
    this.rooms.set(room.id, room);
    this.browsers.delete(player);
    room.addPlayer(player);
    return room;
  }

  joinRoom(player, code) {
    const room = this.rooms.get(String(code || '').trim().toUpperCase());
    if (!room) return player.send('error', { message: 'Room not found. Check the code and try again.', code: 'NOT_FOUND' });
    if (room.players.has(player.id)) return;
    if (room.isFull) return player.send('error', { message: 'That room is full.', code: 'FULL' });
    if (player.room) player.room.removePlayer(player);
    this.browsers.delete(player);
    room.addPlayer(player);
  }

  quickPlay(player) {
    const candidates = [...this.rooms.values()]
      .filter((r) => !r.isPrivate && !r.isFull && r.state !== 'gameOver')
      .sort((a, b) => b.players.size - a.players.size);
    if (candidates.length) return this.joinRoom(player, candidates[0].id);
    this.createRoom(player, { name: 'Quick Play', isPrivate: false });
  }

  handle(player, msg) {
    const room = player.room;
    switch (msg.type) {
      case 'hello':
        player.name = cleanText(msg.name, 16) || `Player${Math.floor(Math.random() * 900 + 100)}`;
        player.avatar = sanitizeAvatar(msg.avatar);
        player.send('categories', { categories: Object.entries(CATEGORIES).map(([id, c]) => ({ id, label: c.label })) });
        break;
      case 'listRooms':
        this.browsers.add(player);
        player.send('rooms', { rooms: this.publicRooms() });
        break;
      case 'stopListing':
        this.browsers.delete(player);
        break;
      case 'createRoom':
        this.createRoom(player, msg);
        break;
      case 'joinRoom':
        this.joinRoom(player, msg.code);
        break;
      case 'quickPlay':
        this.quickPlay(player);
        break;
      case 'leaveRoom':
        if (room) room.removePlayer(player);
        player.send('leftRoom', {});
        break;
      default:
        if (!room) return;
        switch (msg.type) {
          case 'updateSettings':
            return room.updateSettings(player, msg.settings || {});
          case 'startGame':
            return room.start(player);
          case 'chooseWord':
            return room.chooseWord(player, msg.index);
          case 'draw':
            return room.handleDraw(player, msg.op);
          case 'chat':
            return room.handleChat(player, msg.text);
          case 'rate':
            return room.rate(player, msg.value);
          case 'kick':
            return room.kick(player, msg.playerId);
          case 'reaction':
            return room.reaction(player, msg.emoji);
          case 'backToLobby':
            if (player.id === room.hostId && room.state === 'gameOver') room.toLobby();
            return;
        }
    }
  }
}

module.exports = { GameManager, Room, sanitizeSettings, sanitizeDrawOp, normalizeGuess, levenshtein, DEFAULT_SETTINGS };
