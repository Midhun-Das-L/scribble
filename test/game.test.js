'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server/index');
const { normalizeGuess, levenshtein, sanitizeDrawOp, sanitizeSettings } = require('../server/game');

let server;
let manager;
let url;

before(async () => {
  ({ server, manager } = createServer());
  await new Promise((r) => server.listen(0, r));
  url = `ws://127.0.0.1:${server.address().port}/ws`;
});

after(() => {
  for (const ws of open) ws.close();
  server.close();
  server.closeAllConnections?.();
});

const open = [];

/** Small test client that queues incoming messages and lets us await a given type. */
function client(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    open.push(ws);
    const inbox = [];
    const waiters = [];
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      const i = waiters.findIndex((w) => w.type === msg.type && w.pred(msg));
      if (i >= 0) waiters.splice(i, 1)[0].resolve(msg);
      else inbox.push(msg);
    };
    ws.onerror = reject;
    const c = {
      ws,
      send: (type, data = {}) => ws.send(JSON.stringify({ type, ...data })),
      next(type, pred = () => true, timeout = 3000) {
        const idx = inbox.findIndex((m) => m.type === type && pred(m));
        if (idx >= 0) return Promise.resolve(inbox.splice(idx, 1)[0]);
        return new Promise((res, rej) => {
          const w = { type, pred, resolve: (m) => { clearTimeout(t); res(m); } };
          const t = setTimeout(() => {
            waiters.splice(waiters.indexOf(w), 1);
            rej(new Error(`Timed out waiting for ${type}`));
          }, timeout);
          waiters.push(w);
        });
      },
    };
    ws.onopen = async () => {
      c.id = (await c.next('welcome')).id;
      c.send('hello', { name, avatar: { color: 3, eyes: 1, mouth: 2, acc: 0 } });
      resolve(c);
    };
  });
}

test('helpers normalise and compare guesses', () => {
  assert.equal(normalizeGuess('  Ice-Cream!! '), 'icecream');
  assert.equal(normalizeGuess('Café'), 'cafe');
  assert.equal(levenshtein('penguin', 'pengiun'), 2);
  assert.equal(levenshtein('penguin', 'penguins'), 1);
  assert.equal(sanitizeDrawOp({ t: 'line', c: 'red', w: 3, pts: [[0, 0]] }), null);
  assert.deepEqual(sanitizeDrawOp({ t: 'line', id: 'a', c: '#ff0000', w: 999, pts: [[2, -1]] }).pts, [[1, 0]]);
  assert.equal(sanitizeSettings({ rounds: 99, drawTime: 5 }).rounds, 10);
  assert.equal(sanitizeSettings({ drawTime: 5 }).drawTime, 30);
});

test('room listing, creation and joining by code', async () => {
  const alice = await client('Alice');
  const bob = await client('Bob');

  bob.send('listRooms');
  assert.deepEqual((await bob.next('rooms')).rooms, []);

  alice.send('createRoom', { name: 'Art Club', isPrivate: false, settings: { rounds: 1, drawTime: 30, hints: 1 } });
  const joined = await alice.next('roomJoined');
  assert.equal(joined.room.name, 'Art Club');
  assert.equal(joined.room.hostId, alice.id);

  const update = await bob.next('rooms', (m) => m.rooms.length === 1);
  assert.equal(update.rooms[0].id, joined.room.id);

  bob.send('joinRoom', { code: joined.room.id.toLowerCase() });
  const bobJoined = await bob.next('roomJoined');
  assert.equal(bobJoined.room.players.length, 2);

  // non-existent room
  bob.send('joinRoom', { code: 'ZZZZZ' });
  assert.match((await bob.next('error')).message, /not found/i);

  // private rooms are hidden from the list
  const carol = await client('Carol');
  carol.send('createRoom', { name: 'Secret', isPrivate: true });
  await carol.next('roomJoined');
  assert.equal(manager.publicRooms().filter((r) => r.name === 'Secret').length, 0);
  carol.send('leaveRoom');
  await carol.next('leftRoom');

  // full game turn: start, choose word, draw, close guess, correct guess
  bob.send('startGame');
  assert.match((await bob.next('error')).message, /host/i);

  alice.send('startGame');
  await alice.next('gameStarted');
  const room = manager.rooms.get(joined.room.id);
  const drawer = room.drawerId === alice.id ? alice : bob;
  const guesser = drawer === alice ? bob : alice;

  const choice = await drawer.next('chooseWord');
  assert.equal(choice.choices.length, 3);
  await guesser.next('choosing');

  drawer.send('chooseWord', { index: 0 });
  const word = choice.choices[0];
  assert.equal((await drawer.next('yourWord')).word, word);
  const turn = await guesser.next('turnStart');
  assert.equal(turn.hint.length, word.length);
  assert.ok(!turn.hint.join('').replace(/[ _-]/g, ''), 'hint should not leak letters at start');

  drawer.send('draw', { op: { t: 'line', id: 's1', c: '#112233', w: 8, pts: [[0.1, 0.1], [0.5, 0.5]] } });
  const drawn = await guesser.next('draw');
  assert.equal(drawn.op.c, '#112233');

  // guesser cannot draw
  guesser.send('draw', { op: { t: 'clear', id: 'x' } });

  if (word.replace(/ /g, '').length > 3) {
    guesser.send('chat', { text: word + 'x' });
    assert.match((await guesser.next('chat', (m) => m.kind === 'close')).text, /close/);
  }

  guesser.send('chat', { text: word.toUpperCase() });
  const g = await drawer.next('guessed');
  assert.equal(g.playerId, guesser.id);
  assert.ok(g.gain >= 50);

  // only 2 players → everyone guessed → turn ends
  const end = await guesser.next('turnEnd');
  assert.equal(end.word, word);
  assert.equal(end.reason, 'allGuessed');
  assert.ok(room.players.get(drawer.id).score > 0);
  assert.equal(room.history.length, 1);
});

test('quick play joins an open public room and kicking works', async () => {
  const host = await client('Host');
  host.send('createRoom', { name: 'Open', isPrivate: false, settings: { maxPlayers: 3 } });
  const { room } = await host.next('roomJoined');

  const p = await client('Quick');
  // Make sure this open room is the fullest candidate
  p.send('joinRoom', { code: room.id });
  await p.next('roomJoined');
  const q = await client('Quick2');
  q.send('quickPlay');
  const qr = await q.next('roomJoined');
  assert.ok(qr.room.id);

  host.send('kick', { playerId: p.id });
  assert.match((await p.next('kicked')).message, /kicked/);
  assert.equal(manager.rooms.get(room.id).players.has(p.id), false);
});
