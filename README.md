<div align="center">

# ✏️ Scribble

**A real-time multiplayer draw-and-guess game with a live room lobby, synced canvas, hints, scoring and a polished, responsive UI.**

Built with **Node.js** and a **from-scratch WebSocket (RFC 6455) server**. Zero runtime dependencies.

![Node](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)
[![CI](https://github.com/Midhun-Das-L/scribble/actions/workflows/ci.yml/badge.svg)](https://github.com/Midhun-Das-L/scribble/actions/workflows/ci.yml)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Midhun-Das-L/scribble)

<img src="docs/screenshots/drawing.png" alt="Drawing in a Scribble room" width="820" />

</div>

---

## ✨ Features

### 🌐 Multiplayer room selection
- **Live room browser** — public rooms update in real time (player count, status, round, category, host)
- **Search & filters** — by name/host/code, category, hide full rooms, show only rooms waiting to start
- **Create rooms** — public or 🔒 private, with name, category, max players, rounds and draw time
- **Join by code or invite link** — `/?room=AB3CD` drops friends straight into your room
- **⚡ Quick Play** — joins the busiest open public room, or creates one
- **Host controls** — live-editable settings, kick players, automatic host hand-off when the host leaves

### 🎨 Gameplay
- Drawer picks from **1–5 word choices** (auto-picks on timeout)
- **Brush, eraser, flood fill, undo, clear**, 22-colour palette + custom colour picker, 5 brush sizes
- Strokes stream in ~40 ms chunks using **normalised coordinates**, so every screen size renders identically
- Late joiners get the **full drawing history replayed**
- **Progressive letter hints**, "**is close!**" detection (Levenshtein distance 1), accent/punctuation-insensitive matching
- **Time-based scoring** for guessers + a share for the drawer; turn ends early when everyone guesses
- **Secret chat** between the drawer and players who already guessed (with anti-spoiler filter)
- **7 word categories** (~230 words) plus **custom word lists** ("custom words only" mode)

### 💅 UI / UX
- Procedural **SVG avatar builder** (18 colours × 10 eyes × 10 mouths × 10 accessories)
- **Dark / light themes**, glassmorphism cards, animated logo, micro-interactions
- **Animated timer ring** with warning states, word-choice cards, turn summaries, **podium + confetti** at game end
- **Emoji reactions** floating over the canvas, 👍/👎 drawing ratings, chat bubbles over player avatars
- **WebAudio sound effects** (no audio files), mute toggle saved locally
- Custom **brush cursor preview**, keyboard shortcuts, auto-reconnect banner
- **Fully responsive** — works on phones and tablets (touch drawing supported); respects `prefers-reduced-motion`

## 📸 Screenshots

| Home & avatar builder | Room browser |
|---|---|
| ![Home](docs/screenshots/home.png) | ![Room browser](docs/screenshots/room-browser.png) |
| **Lobby & host settings** | **Choosing a word** |
| ![Lobby](docs/screenshots/lobby.png) | ![Word choice](docs/screenshots/word-choice.png) |
| **Turn summary** | **Mobile** |
| ![Turn end](docs/screenshots/turn-end.png) | <img src="docs/screenshots/mobile.png" width="260" /> |

## 🚀 Getting started

```bash
git clone https://github.com/Midhun-Das-L/scribble.git
cd scribble
npm start            # → http://localhost:3000
```

No `npm install` needed — there are no dependencies. Open the URL in two browser windows (or share it on your LAN) to play.

| Script | What it does |
|---|---|
| `npm start` | Start the server (`PORT` env var, default `3000`) |
| `npm run dev` | Start with auto-restart on file changes (`node --watch`) |
| `npm test` | Run the integration test suite (`node:test` + real WebSocket clients; needs Node 22+ for the built-in `WebSocket`) |

### One-click deploy (Render)

Click **Deploy to Render** at the top of this page. `render.yaml` sets up a free Node web service (WebSockets supported) with `/healthz` as its health check. Render then gives you a public `https://scribble-xxxx.onrender.com` URL you can share.

### Docker

```bash
docker build -t scribble .
docker run -p 3000:3000 scribble
```

## ⌨️ Shortcuts (while drawing)

| Key | Action |
|---|---|
| `B` / `E` / `F` | Brush / Eraser / Fill |
| `[` / `]` | Smaller / bigger brush |
| `Ctrl/Cmd + Z` | Undo |

## 🏗️ Architecture

```
scribble/
├── server/
│   ├── index.js     # HTTP static server, /healthz, /api/rooms, WebSocket upgrade
│   ├── ws.js        # Dependency-free RFC 6455 WebSocket implementation (framing, masking, ping/pong)
│   ├── game.js      # GameManager (lobby, rooms, routing) + Room state machine
│   └── words.js     # Word categories and picker
├── public/
│   ├── index.html   # Screens: home, room browser, room (lobby + game), create-room dialog
│   ├── css/style.css
│   └── js/
│       ├── main.js     # UI state, rendering, network event handlers
│       ├── canvas.js   # Drawing board: op history, replay, flood fill
│       ├── net.js      # WebSocket client with exponential-backoff reconnect
│       ├── avatar.js   # Procedural SVG avatars
│       └── sound.js    # WebAudio synth effects
└── test/game.test.js   # End-to-end protocol tests
```

**Room state machine**

```
lobby ──start──▶ choosing ──word picked / 15s──▶ drawing ──all guessed / time up──▶ turnEnd ──6s──┐
  ▲                 ▲                                                                            │
  │                 └──────────────────────── next drawer ◀──────────────────────────────────────┘
  └──── backToLobby ◀── gameOver ◀── last turn of last round
```

**Design notes**
- The server is **authoritative**: it owns timers, word selection, guess checking and scoring; the word is only ever sent to the drawer and to players who guessed it.
- All client input is **validated and clamped** (settings ranges, colours, stroke sizes, point counts, chat length) and chat is **rate-limited**.
- Drawing ops are stored per turn so `undo` is a server-side history edit broadcast as an op — every client stays in sync by replaying.
- One 250 ms game loop drives all rooms; room list updates are batched and pushed only to players viewing the browser.

### WebSocket protocol (excerpt)

| Client → Server | Server → Client |
|---|---|
| `hello {name, avatar}` | `welcome {id}` · `categories` |
| `listRooms` · `createRoom` · `joinRoom {code}` · `quickPlay` | `rooms {rooms}` · `roomJoined {room, history}` |
| `updateSettings` · `startGame` · `kick` | `players` · `settings` · `gameStarted` · `round` |
| `chooseWord {index}` · `draw {op}` | `chooseWord` · `choosing` · `turnStart` · `yourWord` · `hint` · `draw` |
| `chat {text}` · `reaction` · `rate` | `chat` · `guessed` · `reaction` · `rated` · `turnEnd` · `gameOver` |

## 🗺️ Roadmap ideas
- Persistent accounts & global leaderboard
- Spectator mode and vote-kick
- Horizontal scaling with Redis pub/sub
- AI drawing assistant / AI guesser bot

## 📄 License

[MIT](LICENSE) © Midhun Das L
