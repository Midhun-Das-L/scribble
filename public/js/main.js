import { Net } from './net.js';
import { Board } from './canvas.js';
import { avatarSVG, randomAvatar, COUNTS } from './avatar.js';
import { play, toggleSound, isSoundOn } from './sound.js';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};

const PALETTE = [
  '#1b1b2f', '#ffffff', '#c1c1c1', '#6b6b7b', '#ef130b', '#ff7100', '#ffe400', '#00cc00', '#00b2ff', '#231fd3', '#a300ba',
  '#d37caa', '#a0522d', '#592f2a', '#ff9e9e', '#ffc58a', '#fff59e', '#9ef09e', '#9ee0ff', '#9e9eff', '#e19eff', '#00706e',
];
const SIZES = [4, 8, 16, 28, 48];
const REACTIONS = ['👍', '😂', '😮', '🔥', '❤️', '👏', '🤔', '💀'];
const CHOOSE_TIME = 15;
const TURN_END_TIME = 6;

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */
const state = {
  myId: null,
  name: store.get('scribble.name', ''),
  avatar: store.get('scribble.avatar', null) || randomAvatar(),
  categories: [],
  rooms: [],
  room: null, // snapshot from server
  clockOffset: 0,
  phase: 'lobby',
  phaseTotal: 0,
  lastTick: -1,
  myRating: 0,
  pendingJoin: null,
  wasConnected: false,
};

const net = new Net();
const board = new Board($('#board'), {
  onOp: (op) => net.send('draw', { op }),
  cursorEl: $('#brush-cursor'),
});

/* ------------------------------------------------------------------ */
/* Screens & theme                                                     */
/* ------------------------------------------------------------------ */
function showScreen(name) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${name}`));
  if (name !== 'browse') net.send('stopListing');
  window.scrollTo(0, 0);
}

function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  $('#btn-theme').textContent = t === 'dark' ? '🌙' : '☀️';
  store.set('scribble.theme', t);
}
applyTheme(store.get('scribble.theme', window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
$('#btn-theme').onclick = () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('#btn-sound').textContent = isSoundOn() ? '🔊' : '🔇';
$('#btn-sound').onclick = () => { $('#btn-sound').textContent = toggleSound() ? '🔊' : '🔇'; play('click'); };

function toast(text, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 3100);
}

/* ------------------------------------------------------------------ */
/* Home: avatar builder + identity                                     */
/* ------------------------------------------------------------------ */
const nameInput = $('#name-input');
nameInput.value = state.name;

function renderAvatarPreview(bump = false) {
  const el = $('#avatar-preview');
  el.innerHTML = avatarSVG(state.avatar, 116);
  if (bump) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  store.set('scribble.avatar', state.avatar);
}
renderAvatarPreview();

$$('.av-row').forEach((row) => {
  const part = row.dataset.part;
  $$('.arrow', row).forEach((btn) => {
    btn.onclick = () => {
      const n = COUNTS[part];
      state.avatar[part] = (state.avatar[part] + Number(btn.dataset.dir) + n) % n;
      renderAvatarPreview(true);
      play('click');
    };
  });
});
$('#avatar-random').onclick = () => { state.avatar = randomAvatar(); renderAvatarPreview(true); play('pop'); };

function identify() {
  state.name = nameInput.value.trim().slice(0, 16) || state.name || `Doodler${Math.floor(Math.random() * 900 + 100)}`;
  nameInput.value = state.name;
  store.set('scribble.name', state.name);
  net.send('hello', { name: state.name, avatar: state.avatar });
}

$('#btn-quick').onclick = () => { identify(); net.send('quickPlay'); play('click'); };
$('#btn-browse').onclick = () => { identify(); openBrowser(); };
$$('#btn-create, #btn-create-2, #btn-create-3').forEach((b) => (b.onclick = () => { identify(); openCreateModal(); }));
$$('[data-nav="home"]').forEach((b) => (b.onclick = () => showScreen('home')));
$('#join-form').onsubmit = (e) => {
  e.preventDefault();
  const code = $('#code-input').value.trim().toUpperCase();
  if (code.length < 5) return toast('Room codes have 5 characters', 'error');
  identify();
  net.send('joinRoom', { code });
};
$('#code-input').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

/* ------------------------------------------------------------------ */
/* Room browser                                                        */
/* ------------------------------------------------------------------ */
const ACCENTS = ['#ffd23f', '#ff4d8d', '#3ddcff', '#7cf05a', '#ff7a45', '#7b61ff'];

function openBrowser() {
  showScreen('browse');
  net.send('listRooms');
}

function renderRooms() {
  const q = $('#room-search').value.trim().toLowerCase();
  const cat = $('#room-category').value;
  const hideFull = $('#hide-full').checked;
  const lobbyOnly = $('#lobby-only').checked;
  const list = state.rooms.filter(
    (r) =>
      (!q || r.name.toLowerCase().includes(q) || r.host.toLowerCase().includes(q) || r.id.toLowerCase() === q) &&
      (!cat || r.category === cat) &&
      (!hideFull || r.players < r.maxPlayers) &&
      (!lobbyOnly || r.state === 'lobby')
  );
  const totalPlayers = state.rooms.reduce((n, r) => n + r.players, 0);
  $('#browse-stats').textContent = `${state.rooms.length} public room${state.rooms.length === 1 ? '' : 's'} · ${totalPlayers} player${totalPlayers === 1 ? '' : 's'} online`;
  $('#room-empty').hidden = list.length > 0;
  $('#room-grid').innerHTML = list
    .map((r, i) => {
      const full = r.players >= r.maxPlayers;
      const playing = r.state !== 'lobby';
      const status = playing ? (r.state === 'gameOver' ? 'Finished' : `Round ${r.round}/${r.rounds}`) : 'Waiting';
      const hash = [...r.id].reduce((a, c) => a + c.charCodeAt(0), 0);
      return `<article class="room-card card" style="--accent:${ACCENTS[hash % ACCENTS.length]};animation-delay:${i * 30}ms">
        <div><h3>${esc(r.name)}</h3><div class="host">👑 ${esc(r.host)} · #${r.id}</div></div>
        <div class="room-tags">
          <span class="tag ${playing ? 'status-playing' : 'status-lobby'}">${playing ? '🎮' : '⏳'} ${status}</span>
          <span class="tag">🏷️ ${esc(r.categoryLabel)}</span>
          <span class="tag">⏱ ${r.drawTime}s</span>
        </div>
        <div class="room-foot">
          <div class="avatar-stack">${r.avatars.map((a) => `<span class="mini">${avatarSVG(a, 28)}</span>`).join('')}</div>
          <div class="capacity ${full ? 'full' : ''}"><i style="width:${(r.players / r.maxPlayers) * 100}%"></i></div>
          <span class="room-count">${r.players}/${r.maxPlayers}</span>
        </div>
        <button class="btn ${full ? 'btn-ghost' : 'btn-primary'}" data-join="${r.id}" ${full ? 'disabled' : ''}>${full ? 'Full' : playing ? 'Join game' : 'Join'}</button>
      </article>`;
    })
    .join('');
}
$('#room-grid').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-join]');
  if (btn) { play('click'); net.send('joinRoom', { code: btn.dataset.join }); }
});
['#room-search', '#room-category', '#hide-full', '#lobby-only'].forEach((s) => $(s).addEventListener('input', renderRooms));

/* ------------------------------------------------------------------ */
/* Create room modal                                                   */
/* ------------------------------------------------------------------ */
const createModal = $('#modal-create');
function fmt(name, v) { return name === 'drawTime' ? `${v}s` : v; }
function bindRangeOutputs(form) {
  $$('input[type=range]', form).forEach((r) => {
    const out = $(`output[data-for="${r.name}"]`, form);
    const upd = () => out && (out.textContent = fmt(r.name, r.value));
    r.addEventListener('input', upd);
    upd();
  });
}
bindRangeOutputs($('#create-form'));
bindRangeOutputs($('#settings-form'));

function openCreateModal() {
  const f = $('#create-form');
  f.name.value = `${state.name}'s room`;
  createModal.showModal();
  f.name.select();
}
createModal.addEventListener('close', () => {
  if (createModal.returnValue !== 'create') return;
  const f = $('#create-form');
  net.send('createRoom', {
    name: f.name.value,
    isPrivate: f.visibility.value === 'private',
    settings: { category: f.category.value, maxPlayers: +f.maxPlayers.value, rounds: +f.rounds.value, drawTime: +f.drawTime.value },
  });
  play('click');
});

function fillCategorySelects() {
  const opts = state.categories.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join('');
  $('#create-form').category.innerHTML = opts;
  $('#settings-form').category.innerHTML = opts;
  $('#room-category').innerHTML = `<option value="">All categories</option>${opts}`;
}

/* ------------------------------------------------------------------ */
/* Room: lobby settings                                                */
/* ------------------------------------------------------------------ */
const settingsForm = $('#settings-form');
let settingsTimer = null;
settingsForm.addEventListener('input', () => {
  if (!isHost()) return;
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    const f = settingsForm;
    net.send('updateSettings', {
      settings: {
        name: f.name.value,
        category: f.category.value,
        maxPlayers: +f.maxPlayers.value,
        rounds: +f.rounds.value,
        drawTime: +f.drawTime.value,
        wordChoices: +f.wordChoices.value,
        hints: +f.hints.value,
        isPrivate: f.isPrivate.checked,
        customWords: f.customWords.value,
        customOnly: f.customOnly.checked,
      },
    });
  }, 350);
});

function renderSettings() {
  const r = state.room;
  const f = settingsForm;
  const host = isHost();
  const focused = document.activeElement;
  const setVal = (el, v) => { if (el !== focused) el.value = v; };
  setVal(f.name, r.name);
  setVal(f.category, r.settings.category);
  for (const k of ['maxPlayers', 'rounds', 'drawTime', 'wordChoices', 'hints']) {
    setVal(f[k], r.settings[k]);
    $(`output[data-for="${k}"]`, f).textContent = fmt(k, r.settings[k]);
  }
  f.isPrivate.checked = r.isPrivate;
  f.customOnly.checked = r.settings.customOnly;
  if (f.customWords !== focused) f.customWords.value = r.settings.customWords.join(', ');
  $$('input, select, textarea', f).forEach((el) => (el.disabled = !host));
  const hostName = r.players.find((p) => p.id === r.hostId)?.name || '';
  $('#host-note').textContent = host ? 'You are the host 👑' : `Only ${hostName} can change settings`;
  const enough = r.players.length >= 2;
  $('#btn-start').hidden = !host;
  $('#btn-start').disabled = !enough;
  $('#waiting-note').innerHTML = !enough
    ? 'Waiting for at least one more player to join<span class="dots"></span>'
    : host ? `${r.players.length} players ready — let's go!` : `Waiting for ${esc(hostName)} to start<span class="dots"></span>`;
  $('#invite-url').textContent = inviteUrl();
}

function inviteUrl() { return `${location.origin}/?room=${state.room?.id || ''}`; }
async function copyInvite() {
  try {
    await navigator.clipboard.writeText(inviteUrl());
    toast('Invite link copied! 📋', 'success');
  } catch {
    toast(`Share this code: ${state.room.id}`);
  }
}
$('#btn-copy').onclick = copyInvite;
$('#room-code').onclick = copyInvite;
$('#btn-start').onclick = () => { net.send('startGame'); play('click'); };
$('#btn-leave').onclick = () => {
  if (state.room && state.phase !== 'lobby' && state.phase !== 'gameOver' && !confirm('Leave the game in progress?')) return;
  net.send('leaveRoom');
};

/* ------------------------------------------------------------------ */
/* Room rendering                                                      */
/* ------------------------------------------------------------------ */
const isHost = () => state.room && state.room.hostId === state.myId;
const amDrawer = () => state.room && state.room.drawerId === state.myId;
const me = () => state.room?.players.find((p) => p.id === state.myId);
const serverNow = () => Date.now() + state.clockOffset;

function syncClock(msg) { if (msg.serverNow) state.clockOffset = msg.serverNow - Date.now(); }

function enterRoom(snapshot) {
  state.room = snapshot.room;
  syncClock(snapshot.room);
  state.phase = snapshot.room.state;
  state.myRating = 0;
  history.replaceState(null, '', `/?room=${state.room.id}`);
  showScreen('room');
  $('#chat-log').innerHTML = '';
  addMsg({ kind: 'turn', text: `Welcome to ${state.room.name}! Room code: ${state.room.id}` });
  board.replay(snapshot.history || []);
  state.phaseTotal = phaseTotalFor(state.phase);
  renderRoom();
  if (state.phase === 'choosing') {
    const d = state.room.players.find((p) => p.id === state.room.drawerId);
    if (d && !amDrawer()) showChoosingOverlay(d);
  } else if (state.phase === 'turnEnd') {
    showOverlay(`<p class="sub">The word was</p><div class="big-word">${esc(state.room.word || '')}</div>`);
  }
}

function phaseTotalFor(phase) {
  if (phase === 'drawing') return state.room.settings.drawTime;
  if (phase === 'choosing') return CHOOSE_TIME;
  if (phase === 'turnEnd') return TURN_END_TIME;
  return 0;
}

function renderRoom() {
  const r = state.room;
  if (!r) return;
  $('#room-title').textContent = `${r.isPrivate ? '🔒 ' : ''}${r.name}`;
  $('#room-code').textContent = `#${r.id}`;
  const inLobby = r.state === 'lobby';
  $('#lobby-panel').hidden = !inLobby;
  $('#board-area').hidden = inLobby;
  $('#round-info').textContent = inLobby ? 'Lobby' : r.state === 'gameOver' ? 'Game over' : `Round ${r.round} of ${r.settings.rounds}`;
  if (inLobby) renderSettings();
  renderPlayers();
  renderHint();
  renderTools();
}

function renderPlayers() {
  const r = state.room;
  const sorted = [...r.players].sort((a, b) => b.score - a.score);
  $('#player-count').textContent = `${r.players.length}/${r.settings.maxPlayers}`;
  const list = $('#player-list');
  // preserve transient bubbles by reusing nodes keyed by id
  const existing = new Map($$('.player', list).map((li) => [li.dataset.id, li]));
  list.innerHTML = '';
  sorted.forEach((p, i) => {
    const li = existing.get(p.id) || document.createElement('li');
    li.dataset.id = p.id;
    li.className = `player${p.id === state.myId ? ' me' : ''}${p.guessed ? ' guessed' : ''}${p.id === r.drawerId && r.state !== 'lobby' ? ' drawing' : ''}`;
    const transient = $$('.bubble, .gain', li);
    li.innerHTML = `
      <span class="rank">${r.state === 'lobby' ? '' : `#${i + 1}`}</span>
      <span class="pav">${avatarSVG(p.avatar, 44)}</span>
      <div style="min-width:0"><div class="pname">${esc(p.name)}${p.id === state.myId ? '<span class="you-tag">YOU</span>' : ''}</div><div class="pscore">${p.score} pts</div></div>
      <span class="badges">${p.id === r.hostId ? '<span title="Host">👑</span>' : ''}${p.id === r.drawerId && r.state !== 'lobby' && r.state !== 'gameOver' ? '<span title="Drawing">✏️</span>' : ''}${p.guessed ? '<span title="Guessed">✅</span>' : ''}${isHost() && p.id !== state.myId ? `<button class="kick" data-kick="${p.id}" title="Kick ${esc(p.name)}">✖</button>` : ''}</span>`;
    transient.forEach((t) => li.appendChild(t));
    list.appendChild(li);
  });
}
$('#player-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kick]');
  if (!b) return;
  const p = state.room.players.find((x) => x.id === b.dataset.kick);
  if (p && confirm(`Kick ${p.name} from the room?`)) net.send('kick', { playerId: p.id });
});

function playerBubble(id, text) {
  const li = $(`.player[data-id="${CSS.escape(id)}"]`);
  if (!li) return;
  $$('.bubble', li).forEach((b) => b.remove());
  const b = document.createElement('span');
  b.className = 'bubble';
  b.textContent = text;
  li.appendChild(b);
  setTimeout(() => b.remove(), 2900);
}
function playerGain(id, gain) {
  const li = $(`.player[data-id="${CSS.escape(id)}"]`);
  if (!li) return;
  const g = document.createElement('span');
  g.className = 'gain';
  g.textContent = `+${gain}`;
  li.appendChild(g);
  setTimeout(() => g.remove(), 1700);
}

function renderHint() {
  const r = state.room;
  const el = $('#word-hint');
  const meta = $('#hint-meta');
  el.classList.remove('full');
  if (r.state === 'lobby') { el.innerHTML = '<span class="status">Waiting in the lobby</span>'; meta.textContent = ''; return; }
  if (r.state === 'gameOver') { el.innerHTML = '<span class="status">🏆 Game over!</span>'; meta.textContent = ''; return; }
  if (r.state === 'choosing') {
    const d = r.players.find((p) => p.id === r.drawerId);
    el.innerHTML = `<span class="status">${amDrawer() ? 'Choose a word!' : `${esc(d?.name || '?')} is choosing`}<span class="dots"></span></span>`;
    meta.textContent = '';
    return;
  }
  if (r.word && (amDrawer() || me()?.guessed || r.state === 'turnEnd')) {
    el.classList.add('full');
    el.innerHTML = [...r.word].map((c) => `<span class="ch${c === ' ' ? ' space' : ''}">${esc(c)}</span>`).join('');
    meta.textContent = amDrawer() && r.state === 'drawing' ? 'DRAW THIS!' : r.state === 'turnEnd' ? 'THE WORD WAS' : 'YOU GOT IT!';
    return;
  }
  const hint = r.hint || [];
  const prev = el.dataset.hint || '';
  el.innerHTML = hint
    .map((c, i) => {
      if (c === ' ') return '<span class="ch space"></span>';
      const revealed = c !== '_';
      return `<span class="ch${revealed && prev[i] === '_' ? ' revealed' : ''}">${revealed ? esc(c) : '&nbsp;'}</span>`;
    })
    .join('');
  el.dataset.hint = hint.join('');
  const words = hint.join('').split(' ').map((w) => w.length);
  meta.textContent = words.length ? `${words.join(' ')} LETTERS` : '';
}

function renderTools() {
  const r = state.room;
  const drawing = r.state === 'drawing';
  board.setEnabled(drawing && amDrawer());
  $('#toolbar').hidden = !(drawing && amDrawer());
  $('#guess-bar').hidden = amDrawer() || r.state === 'lobby' || r.state === 'gameOver';
  const badge = $('#drawer-badge');
  const d = r.players.find((p) => p.id === r.drawerId);
  badge.hidden = !(drawing && d && !amDrawer());
  if (d) badge.textContent = `✏️ ${d.name} is drawing`;
  const input = $('#chat-input');
  input.placeholder = drawing && amDrawer() ? 'Guessers can’t see your messages 🤫' : drawing && me()?.guessed ? 'Chat with others who guessed…' : drawing ? 'Type your guess here…' : 'Say something nice…';
  $$('.rate-btn').forEach((b) => b.classList.toggle('voted', +b.dataset.rate === state.myRating));
  $$('.rate-btn').forEach((b) => (b.disabled = !drawing));
}

/* ------------------------------------------------------------------ */
/* Timer loop                                                          */
/* ------------------------------------------------------------------ */
const RING = 2 * Math.PI * 19;
setInterval(() => {
  const r = state.room;
  const timer = $('#timer');
  if (!r || !['choosing', 'drawing', 'turnEnd'].includes(r.state)) { timer.hidden = true; return; }
  timer.hidden = false;
  const left = Math.max(0, (r.phaseEndsAt - serverNow()) / 1000);
  const secs = Math.ceil(left);
  $('#timer-text').textContent = secs;
  const frac = state.phaseTotal ? left / state.phaseTotal : 0;
  $('#timer-ring').style.strokeDashoffset = String(RING * (1 - frac));
  timer.classList.toggle('warn', r.state === 'drawing' && secs <= 20 && secs > 10);
  timer.classList.toggle('danger', r.state === 'drawing' && secs <= 10);
  if (r.state === 'drawing' && secs <= 10 && secs > 0 && secs !== state.lastTick) { state.lastTick = secs; play('tick'); }
}, 200);

/* ------------------------------------------------------------------ */
/* Overlays                                                            */
/* ------------------------------------------------------------------ */
const overlay = $('#overlay');
let overlayTimer = null;
function showOverlay(html, { duration = 0, cls = '' } = {}) {
  clearTimeout(overlayTimer);
  overlay.className = `overlay ${cls}`;
  overlay.innerHTML = html;
  overlay.hidden = false;
  if (duration) overlayTimer = setTimeout(hideOverlay, duration);
}
function hideOverlay() { clearTimeout(overlayTimer); overlay.hidden = true; overlay.innerHTML = ''; }

function showChoosingOverlay(d) {
  showOverlay(`<div class="choosing-avatar">${avatarSVG(d.avatar, 96)}</div><h2>${esc(d.name)} is choosing a word<span class="dots"></span></h2><p class="sub">Get ready to guess!</p>`);
}

/* ------------------------------------------------------------------ */
/* Chat                                                                */
/* ------------------------------------------------------------------ */
function addMsg({ kind = 'normal', name, text }) {
  const log = $('#chat-log');
  const el = document.createElement('div');
  el.className = `msg ${kind}`;
  el.innerHTML = name ? `<b>${esc(name)}:</b> ${esc(text)}` : esc(text);
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  log.appendChild(el);
  while (log.children.length > 200) log.firstChild.remove();
  if (atBottom) log.scrollTop = log.scrollHeight;
}
$('#chat-form').onsubmit = (e) => {
  e.preventDefault();
  const input = $('#chat-input');
  const text = input.value.trim();
  if (!text) return;
  net.send('chat', { text });
  input.value = '';
};

/* ------------------------------------------------------------------ */
/* Toolbar                                                             */
/* ------------------------------------------------------------------ */
$('#palette').innerHTML = PALETTE.map((c) => `<button class="swatch" data-color="${c}" style="background:${c}" title="${c}" aria-label="Color ${c}"></button>`).join('');
$('#sizes').innerHTML = SIZES.map((s) => `<button class="size-btn" data-size="${s}" title="Size ${s}"><i style="width:${Math.min(26, 4 + s / 2)}px;height:${Math.min(26, 4 + s / 2)}px"></i></button>`).join('');

function setColor(c) {
  board.color = c;
  if (board.tool === 'eraser') setTool('brush');
  $$('.swatch').forEach((s) => s.classList.toggle('active', s.dataset.color === c));
  $('#color-picker').value = c;
}
function setSize(s) {
  board.size = s;
  $$('.size-btn').forEach((b) => b.classList.toggle('active', +b.dataset.size === s));
}
function setTool(t) {
  board.tool = t;
  $$('.tool[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
}
$('#palette').onclick = (e) => { const b = e.target.closest('.swatch'); if (b) setColor(b.dataset.color); };
$('#sizes').onclick = (e) => { const b = e.target.closest('.size-btn'); if (b) setSize(+b.dataset.size); };
$$('.tool[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool)));
$('#color-picker').oninput = (e) => setColor(e.target.value);
$('#btn-undo').onclick = () => board.undo();
$('#btn-clear').onclick = () => board.clearBoard();
setColor(PALETTE[0]);
setSize(8);

document.addEventListener('keydown', (e) => {
  if (!board.enabled) return;
  if (e.target.matches('input, textarea, select')) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); board.undo(); }
  else if (k === 'b') setTool('brush');
  else if (k === 'e') setTool('eraser');
  else if (k === 'f') setTool('fill');
  else if (k === '[' || k === ']') {
    const i = SIZES.indexOf(board.size);
    setSize(SIZES[Math.max(0, Math.min(SIZES.length - 1, i + (k === ']' ? 1 : -1)))]);
  }
});

/* Reactions & rating */
$('#reactions').innerHTML = REACTIONS.map((r) => `<button class="react-btn" data-emoji="${r}">${r}</button>`).join('');
$('#reactions').onclick = (e) => { const b = e.target.closest('[data-emoji]'); if (b) net.send('reaction', { emoji: b.dataset.emoji }); };
$$('.rate-btn').forEach((b) => (b.onclick = () => {
  state.myRating = +b.dataset.rate;
  net.send('rate', { value: state.myRating });
  renderTools();
}));

function floatReaction(emoji, name) {
  const el = document.createElement('div');
  el.className = 'reaction-float';
  el.style.left = `${10 + Math.random() * 80}%`;
  el.style.setProperty('--drift', `${(Math.random() - 0.5) * 120}px`);
  el.innerHTML = `${emoji}<small>${esc(name)}</small>`;
  $('#reaction-layer').appendChild(el);
  setTimeout(() => el.remove(), 2500);
}

/* ------------------------------------------------------------------ */
/* Confetti                                                            */
/* ------------------------------------------------------------------ */
function confetti(duration = 3500) {
  const cv = $('#confetti');
  const ctx = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const colors = ['#ffd23f', '#ff4d8d', '#3ddcff', '#7cf05a', '#ff7a45', '#7b61ff'];
  const parts = Array.from({ length: 180 }, () => ({
    x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * 0.5,
    vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 4, r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3, s: 6 + Math.random() * 8, c: colors[Math.floor(Math.random() * colors.length)],
  }));
  const end = performance.now() + duration;
  (function frame(t) {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.05; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (t < end) requestAnimationFrame(frame); else ctx.clearRect(0, 0, cv.width, cv.height);
  })(performance.now());
}

/* ------------------------------------------------------------------ */
/* Network events                                                      */
/* ------------------------------------------------------------------ */
net.on('_open', () => {
  $('#conn-banner').hidden = true;
  if (state.wasConnected && state.room) {
    // reconnect: rejoin the same room as a fresh player
    state.pendingJoin = state.room.id;
    toast('Reconnected — rejoining room…');
  }
  state.wasConnected = true;
});
net.on('_close', () => { $('#conn-banner').hidden = false; });

net.on('welcome', (m) => {
  state.myId = m.id;
  net.send('hello', { name: state.name || 'Doodler', avatar: state.avatar });
  const params = new URLSearchParams(location.search);
  const code = state.pendingJoin || params.get('room');
  state.pendingJoin = null;
  if (code) {
    if (!state.name) {
      $('#code-input').value = code.toUpperCase();
      toast('Pick a nickname, then hit Join!');
      nameInput.focus();
    } else {
      net.send('joinRoom', { code });
    }
  }
});
net.on('categories', (m) => { state.categories = m.categories; fillCategorySelects(); });
net.on('rooms', (m) => { state.rooms = m.rooms; renderRooms(); });
net.on('error', (m) => { toast(m.message, 'error'); if (m.code === 'NOT_FOUND') history.replaceState(null, '', '/'); });

net.on('roomJoined', (m) => { hideOverlay(); enterRoom(m); play('join'); });
net.on('leftRoom', () => leaveToHome());
net.on('kicked', (m) => { toast(m.message, 'error'); leaveToHome(); });

function leaveToHome() {
  state.room = null;
  hideOverlay();
  board.clear();
  history.replaceState(null, '', '/');
  showScreen('home');
}

net.on('players', (m) => {
  if (!state.room) return;
  state.room.players = m.players;
  state.room.hostId = m.hostId;
  state.room.drawerId = m.drawerId;
  renderRoom();
});
net.on('settings', (m) => {
  if (!state.room) return;
  Object.assign(state.room, { settings: m.settings, name: m.name, isPrivate: m.isPrivate });
  renderRoom();
});

net.on('chat', (m) => {
  addMsg(m);
  if (m.kind === 'close') play('close');
  if (m.kind === 'join') play('join');
  if (m.kind === 'leave') play('leave');
  if (m.from && (m.kind === 'normal' || m.kind === 'secret')) playerBubble(m.from, m.text);
});

net.on('gameStarted', () => {
  board.clear();
  addMsg({ kind: 'turn', text: '🎉 The game has started!' });
});

net.on('round', (m) => {
  state.room.round = m.round;
  showOverlay(`<div class="round-banner"><h2>Round ${m.round}</h2></div><p class="sub">of ${m.rounds}</p>`, { duration: 1800 });
  addMsg({ kind: 'turn', text: `— Round ${m.round} of ${m.rounds} —` });
});

function beginPhase(phase, m) {
  syncClock(m);
  Object.assign(state.room, { state: phase, phaseEndsAt: m.phaseEndsAt });
  state.phase = phase;
  state.phaseTotal = phaseTotalFor(phase);
  state.lastTick = -1;
}

net.on('choosing', (m) => {
  beginPhase('choosing', m);
  Object.assign(state.room, { drawerId: m.drawerId, word: null, hint: [], round: m.round });
  state.room.players.forEach((p) => (p.guessed = false));
  board.clear();
  const d = state.room.players.find((p) => p.id === m.drawerId) || { name: m.name, avatar: {} };
  setTimeout(() => state.room?.state === 'choosing' && showChoosingOverlay(d), overlay.hidden ? 0 : 1500);
  renderRoom();
});

net.on('chooseWord', (m) => {
  beginPhase('choosing', m);
  Object.assign(state.room, { drawerId: state.myId, word: null, hint: [], round: m.round });
  board.clear();
  const html = `<h2>Your turn to draw! ✏️</h2><p class="sub">Choose a word</p>
    <div class="word-choices">${m.choices.map((w, i) => `<button class="word-choice" data-i="${i}">${esc(w)}<small>${w.replace(/ /g, '').length} letters</small></button>`).join('')}</div>`;
  setTimeout(() => {
    if (state.room?.state !== 'choosing') return;
    showOverlay(html);
    $$('.word-choice', overlay).forEach((b) => (b.onclick = () => { net.send('chooseWord', { index: +b.dataset.i }); play('click'); hideOverlay(); }));
  }, overlay.hidden ? 0 : 1500);
  play('turn');
  renderRoom();
});

net.on('turnStart', (m) => {
  beginPhase('drawing', m);
  Object.assign(state.room, { drawerId: m.drawerId, hint: m.hint });
  state.myRating = 0;
  hideOverlay();
  board.clear();
  addMsg({ kind: 'turn', text: `✏️ ${m.name} is drawing now!` });
  if (!amDrawer()) play('turn');
  renderRoom();
  if (!amDrawer()) $('#chat-input').focus({ preventScroll: true });
});

net.on('yourWord', (m) => {
  state.room.word = m.word;
  renderHint();
});

net.on('hint', (m) => { state.room.hint = m.hint; renderHint(); play('pop'); });
net.on('draw', (m) => board.apply(m.op));

net.on('guessed', (m) => {
  const p = state.room.players.find((x) => x.id === m.playerId);
  if (p) p.guessed = true;
  const mine = m.playerId === state.myId;
  addMsg({ kind: 'correct', text: mine ? `🎉 You guessed the word! +${m.gain}` : `${m.name} guessed the word!${m.first ? ' 🥇' : ''}` });
  play(mine ? 'correct' : 'pop');
  if (mine) confetti(1500);
  setTimeout(() => playerGain(m.playerId, m.gain), 50);
  renderRoom();
});

net.on('rated', (m) => {
  floatReaction(m.value > 0 ? '👍' : '👎', m.name);
});
net.on('reaction', (m) => {
  const p = state.room?.players.find((x) => x.id === m.playerId);
  floatReaction(m.emoji, p?.name || '');
});

net.on('turnEnd', (m) => {
  beginPhase('turnEnd', m);
  state.room.word = m.word;
  board.setEnabled(false);
  const reason = { timeUp: "⏰ Time's up!", allGuessed: '🎯 Everyone guessed it!', drawerLeft: '🚪 The drawer left' }[m.reason] || 'Turn over';
  showOverlay(`
    <h2>${reason}</h2>
    <p class="sub">The word was</p>
    <div class="big-word">${esc(m.word)}</div>
    <ul class="gains">${m.gains.map((g, i) => `<li style="animation-delay:${i * 60}ms">${avatarSVG(g.avatar, 30)}<span>${esc(g.name)}</span><span class="pts ${g.gain ? '' : 'zero'}">${g.gain ? `+${g.gain}` : '0'}</span></li>`).join('')}</ul>
    ${m.likes || m.dislikes ? `<div class="rating-summary">👍 ${m.likes} · 👎 ${m.dislikes}</div>` : ''}`);
  addMsg({ kind: 'turn', text: `The word was “${m.word}”` });
  play('end');
  renderRoom();
});

net.on('gameOver', (m) => {
  state.room.state = 'gameOver';
  state.phase = 'gameOver';
  state.room.drawerId = null;
  const [a, b, c] = m.ranking;
  const step = (p, cls, medal) => (p ? `<div class="step ${cls}">${avatarSVG(p.avatar, 64)}<div class="name">${esc(p.name)}</div><div class="score">${p.score} pts</div><div class="block">${medal}</div></div>` : '');
  const rest = m.ranking.slice(3);
  showOverlay(`
    <h2>🏆 ${esc(a?.name || '')} wins!</h2>
    <div class="podium">${step(b, 'p2', '2')}${step(a, 'p1', '1')}${step(c, 'p3', '3')}</div>
    ${rest.length ? `<ul class="gains">${rest.map((p, i) => `<li>${avatarSVG(p.avatar, 30)}<span>#${i + 4} ${esc(p.name)}</span><span class="pts">${p.score}</span></li>`).join('')}</ul>` : ''}
    ${isHost() ? '<button class="btn btn-primary" id="btn-again">🔁 Back to lobby</button>' : '<p class="sub">Waiting for the host to start a new game…</p>'}`);
  const again = $('#btn-again');
  if (again) again.onclick = () => net.send('backToLobby');
  if (a?.id === state.myId) play('win'); else play('end');
  confetti();
  renderRoom();
});
