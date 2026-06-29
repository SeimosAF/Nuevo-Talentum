# Nuevo Talentum — Educational Cybersecurity Game: Design Spec

**Date:** 2026-06-29  
**Status:** Approved  
**Stack:** Node.js + Express + Socket.io + SQLite + Vanilla HTML/CSS/JS  
**Deployment:** LAN-only (tower PC, Raspberry Pi 4+ compatible)

---

## 1. Overview

Nuevo Talentum is a LAN-based, real-time multiplayer educational game for gifted young students (~30 players) in a workshop setting. Players connect via QR code on their mobile devices, join one of two teams, and collaboratively crack simulated network servers by intercepting and decrypting cipher-protected password fragments. No internet connection or app installation is required — everything runs inside standard web browsers over a local area network.

**Game objective:** Be the first team to defeat all three server tiers by decoding enough network packets to power a brute-force dictionary attack simulation to 100%.

---

## 2. Architecture

### Stack
- **Backend:** Node.js LTS + Express (HTTP server + static file serving) + Socket.io (WebSocket layer) + better-sqlite3 (synchronous SQLite)
- **Frontend:** Vanilla HTML5, CSS3 (Flexbox, CSS animations, CSS custom properties), vanilla asynchronous JavaScript
- **No build tools, no bundlers, no framework** — `node server.js` is the only command needed to run

### Deployment Requirements
- Static LAN IP assigned to the host machine (e.g., `192.168.1.100`)
- Node.js LTS installed
- All player devices on the same WiFi/LAN
- Minimum hardware: Raspberry Pi 4 (2GB RAM) or better

### Session Persistence
Each player's identity (nickname, team, role) is stored in `localStorage` via a unique token generated at registration. On page refresh or reconnect, the token is sent to the server which restores the full player session without re-registration.

---

## 3. Project Structure

```
/
├── server.js                        # Entry point: Express + Socket.io bootstrap
├── package.json
├── db/
│   ├── schema.sql                   # All table definitions
│   ├── seed.js                      # Word dictionary seeder (~200 cybersecurity terms)
│   └── database.js                  # SQLite connection + query helper functions
├── game/
│   ├── state.js                     # In-memory game state + state machine transitions
│   ├── cipher.js                    # Caesar / Atbash / Vigenère generators + validators
│   ├── packets.js                   # Packet generation, assignment, and lifecycle
│   └── events.js                    # All Socket.io event handlers (single source of truth)
├── public/
│   ├── index.html                   # Landing: nickname entry + team selection
│   ├── field-agent.html             # Field Agent gameplay view (mobile-optimised)
│   ├── captain.html                 # Captain view: fragment feed + brute-force sim + scoreboard
│   ├── admin.html                   # Facilitator control panel
│   ├── css/
│   │   ├── base.css                 # Reset, CSS variables, shared typography
│   │   ├── field-agent.css
│   │   ├── captain.css
│   │   └── admin.css
│   └── js/
│       ├── socket-client.js         # Shared Socket.io connection wrapper + reconnect logic
│       ├── field-agent.js           # Field Agent view controller
│       ├── captain.js               # Captain view controller
│       ├── admin.js                 # Admin panel controller
│       └── components/
│           ├── spectrum-analyzer.js # Frequency tuning slider component
│           ├── packet-display.js    # Raw packet dump renderer
│           ├── caesar-wheel.js      # Interactive concentric alphabet wheel
│           ├── atbash-grid.js       # Static mirror grid with tap-highlight
│           ├── vigenere-rack.js     # Keyword alignment rack + column micro-slider
│           └── brute-force-bar.js   # Animated progress bar + ASCII terminal log
└── utils/
    ├── qr.js                        # LAN IP auto-detection + QR code generation
    └── logger.js                    # Timestamped server-side event logging
```

---

## 4. URLs & Views

| URL | Device | Role | Description |
|---|---|---|---|
| `/` | Any | Any | Landing page — nickname + team selection |
| `/field-agent` | Mobile | Field Agent | Cipher puzzle gameplay loop |
| `/captain` | Desktop | Captain | Fragment collection + brute-force simulator + scoreboard |
| `/admin` | Desktop | Facilitator | Full game control panel |

Players who visit `/field-agent` or `/captain` without a valid `localStorage` token are redirected to `/`.

The Captain is assigned by the admin — navigating to `/captain` without being assigned redirects to `/field-agent`.

---

## 5. Database Schema

### `sessions`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | UUID |
| `created_at` | DATETIME | |
| `status` | TEXT | `lobby` / `active` / `paused` / `ended` |

### `teams`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | UUID |
| `session_id` | TEXT FK | |
| `name` | TEXT | `Alpha` or `Omega` |
| `level` | INTEGER | 1–3 (current server tier) |
| `brute_force_progress` | INTEGER | 0–100 |
| `servers_defeated` | INTEGER | 0–3 |

### `players`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | UUID |
| `session_id` | TEXT FK | |
| `team_id` | TEXT FK | |
| `nickname` | TEXT | |
| `role` | TEXT | `field_agent` / `captain` |
| `socket_id` | TEXT | Updated on every reconnect |
| `local_storage_token` | TEXT | Unique, used for session restore |
| `is_connected` | INTEGER | 0 or 1 |

### `packets`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | UUID |
| `session_id` | TEXT FK | |
| `team_id` | TEXT FK | |
| `player_id` | TEXT FK | Assigned agent |
| `cipher_type` | TEXT | `caesar` / `atbash` / `vigenere` |
| `plaintext` | TEXT | Word from dictionary |
| `ciphertext` | TEXT | Encrypted string |
| `cipher_key` | TEXT | Shift value (Caesar), null (Atbash), keyword (Vigenère) |
| `status` | TEXT | `active` / `solved` |
| `created_at` | DATETIME | |
| `solved_at` | DATETIME | |

### `fragments`
| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | UUID |
| `session_id` | TEXT FK | |
| `team_id` | TEXT FK | |
| `packet_id` | TEXT FK | Origin packet |
| `word` | TEXT | Decoded plaintext |
| `agent_nickname` | TEXT | Who decoded it |
| `received_at` | DATETIME | |
| `used` | INTEGER | 0 or 1 — whether Captain submitted it |

### `word_dictionary`
| Column | Type | Notes |
|---|---|---|
| `id` | INTEGER PK | |
| `word` | TEXT | e.g., `root`, `payload`, `exploit` |
| `category` | TEXT | `credential` / `command` / `network` / `system` |

Seeded with ~200 terms at startup. Words are drawn without replacement **per team** (each team has its own independent draw queue per session), so both teams can receive the same word but no agent on the same team ever sees the same plaintext twice in a session.

---

## 6. Game State Machine

```
LOBBY ──► ACTIVE ◄──► PAUSED
                │
                ▼
             ENDED
```

- **LOBBY:** Players join and see a waiting screen. Admin assigns captains. Admin configures solve thresholds. Admin starts game. No packets are distributed until game starts.
- **ACTIVE:** Puzzle loop running. Packets pumped to all field agents. Captains receive fragments.
- **PAUSED:** All server-side loops frozen. Socket events still accepted for admin commands only.
- **ENDED:** A team completed Level 3 at 100%. Winner broadcast to all clients. Admin can reset.

### Captain Disconnection
If a captain disconnects mid-game, their role assignment is preserved. On reconnect, the server sends a full `game:state_sync` and the captain resumes from current state. Any fragments that arrived during disconnection are included in the sync. The admin can reassign the captain role to another player at any time if reconnection is not possible.

| Level | Cipher | Solves Required | Target Duration |
|---|---|---|---|
| 1 | Caesar | 15 | ~7 min |
| 2 | Atbash | 20 | ~9 min |
| 3 | Vigenère | 25 | ~14 min |

Default total: ~30 minutes for ~15 agents/team at ~90s per solve.  
Solve thresholds are **configurable by admin in LOBBY state**.

On level-up: brute-force bar resets to 0%, new cipher type assigned to all future packets, full-screen level-up event broadcast to all clients.

---

## 7. Socket.io Event Map

### Client → Server

| Event | Payload | Sender |
|---|---|---|
| `player:register` | `{ nickname, team, token }` | Any |
| `player:reconnect` | `{ token }` | Any |
| `packet:submit` | `{ packetId, answer }` | Field Agent |
| `captain:submit_fragment` | `{ fragmentId }` | Captain |
| `admin:assign_captain` | `{ playerId, teamId }` | Admin |
| `admin:random_captain` | `{ teamId }` | Admin |
| `admin:start` | `{}` | Admin |
| `admin:pause` | `{}` | Admin |
| `admin:resume` | `{}` | Admin |
| `admin:reset` | `{}` | Admin |
| `admin:set_progress` | `{ teamId, value }` | Admin |
| `admin:set_solve_threshold` | `{ level, value }` | Admin (LOBBY only) |
| `admin:kick_player` | `{ playerId }` | Admin |
| `admin:force_level` | `{ teamId }` | Admin |

### Server → Client

| Event | Payload | Target |
|---|---|---|
| `game:state_sync` | Full snapshot | On connect / reconnect |
| `packet:assigned` | Full packet data | Specific agent socket |
| `packet:result` | `{ correct, packetId, message }` | Specific agent socket |
| `fragment:new` | `{ word, agentNickname, fragmentId, timestamp }` | Captain of team |
| `team:progress_update` | `{ teamId, progress, level }` | All clients |
| `team:level_up` | `{ teamId, newLevel, cipherType }` | All clients |
| `game:started` | `{ sessionId }` | All clients |
| `game:paused` | `{}` | All clients |
| `game:resumed` | `{}` | All clients |
| `game:ended` | `{ winnerTeam }` | All clients |
| `game:reset` | `{}` | All clients |
| `player:kicked` | `{}` | Specific player socket |
| `admin:state_update` | Full admin state | Admin socket |

---

## 8. Field Agent Gameplay Loop

Each puzzle cycle follows this exact sequence:

### Step 1 — Spectrum Analyzer
- Full-width horizontal slider displaying a simulated frequency spectrum (visual noise pattern)
- Player drags the needle to find the correct frequency band
- Server-assigned target frequency (random per packet, e.g., `2.4GHz band 7`)
- Tolerance: ±5% of slider range counts as a lock
- On lock: Vibration API pulse (mobile haptic), visual lock animation, reveal packet

### Step 2 — Packet Display
- Rendered as a terminal-style monospace block
- Contains:
  - Fake source/destination IP addresses and ports
  - Protocol metadata (TCP, fake flags)
  - Simulated routing hops
  - **Encrypted payload string** (the ciphertext)
  - **Cipher hint** (e.g., `CIPHER: CAESAR | SHIFT: +5` or `CIPHER: VIGENERE | KEY: DELTA`)

### Step 3 — Cipher UI
Rendered based on the packet's cipher type:

**Caesar Wheel**
- Two concentric SVG circles, each displaying the full alphabet around the rim
- Inner ring is touch/mouse draggable (rotate)
- Shift hint displayed above — student physically aligns rings
- Ciphertext displayed letter by letter for cross-reference
- Student types decoded word into input field

**Atbash Grid**
- Static two-row grid: top row A→Z, bottom row Z→A, with vertical arrows
- Ciphertext letters displayed above the grid
- Tapping any ciphertext letter highlights its mirror pair on the grid
- Student types decoded word into input field

**Vigenère Rack**
- Ciphertext characters displayed in individual tiles in a horizontal row
- Empty slots beneath each tile — student types the keyword once, client auto-repeats it to match ciphertext length
- Tapping any column pair opens an inline micro-slider ruler showing the numeric shift for that letter pair
- Student manually subtracts to find plaintext letter, types full word into input field

### Step 4 — Submission & Feedback
- Submit button sends `packet:submit` with packetId + answer (case-insensitive, trimmed)
- **Correct:** Green flash animation, brief success message, fragment fires to Captain, next packet assigned within 500ms
- **Incorrect:** Red shake animation, "Try again" message, same packet stays active. No penalty, no attempt limit.

---

## 9. Captain View

### Fragment Feed
- Live scrolling list, newest at top
- Each entry: decoded word (monospace, styled as a credential token), agent nickname, relative timestamp
- Clicking an entry pre-fills the Dictionary Builder input

### Dictionary Builder
- Single text input + Submit button
- Pre-filled by clicking a fragment; also manually typeable
- On submit: fires `captain:submit_fragment`, entry greys out in feed
- Submitting an already-used fragment is blocked client-side with an error state

### Brute-Force Simulator
- Large animated progress bar (0–100%) with percentage counter
- Below it: a scrolling ASCII terminal log cycling fake lines:
  - `[+] testing combination 4,821,773... MATCH PARTIAL`
  - `[*] hash collision detected at offset 0x3FA2`
  - `[>] injecting fragment "payload" into dictionary chain...`
- Log speed increases as progress approaches 100%
- At 100%: full-screen overlay — `■■ SERVER BREACHED ■■` animation, then automatic transition to next level

### Level & Status Bar
- Top of view: `CRACKING SERVER [1/2/3] — CIPHER: [TYPE]` with team colour
- Both teams' progress bars displayed side by side as a mini scoreboard

---

## 10. Admin Panel

### Player Management
- Table of all connected players: nickname, team, role, connection status
- Per-player: Assign as Captain button, Kick button
- Per-team: Random Assign Captain button (randomly picks a connected field agent and promotes them)
- Captain swap does not interrupt active game — new captain receives full state sync on assign

### Game Controls
- **Start** — only enabled in LOBBY with at least one captain per team
- **Pause / Resume** — toggles ACTIVE ↔ PAUSED
- **Reset** — confirmation dialog required; wipes session, returns to LOBBY
- **Force Level Advance** — immediately completes current level for selected team (for testing/unblocking)
- **Manual Progress Override** — range slider per team to set brute-force % directly

### Configuration (LOBBY only)
- Editable solve thresholds per level (default: 15 / 20 / 25)

### Live Event Log
- Timestamped stream: solves, level-ups, connections, disconnections, admin actions

### QR Code Display
- Large scannable QR pointing to `http://<LAN_IP>:3000`
- Raw URL printed below in large text as fallback

---

## 11. Cipher Mechanics Reference

### Caesar Cipher (Level 1)
- Monoalphabetic substitution with fixed shift
- Server generates shift value between +3 and +7 (avoiding trivial ±1/±2)
- Plaintext drawn from `credential` and `network` word categories
- Word length: 4–8 characters

### Atbash Cipher (Level 2)
- Fixed mirror substitution (A↔Z, B↔Y, etc.)
- No key — cipher type alone is the hint
- Plaintext drawn from `command` and `system` word categories
- Word length: 4–8 characters

### Vigenère Cipher (Level 3)
- Polyalphabetic substitution using a repeating keyword
- Keywords drawn from a fixed set of 3–4 letter cybersecurity terms (e.g., `SYN`, `HEX`, `ACK`, `NET`)
- Keyword provided as part of the cipher hint
- Plaintext drawn from all categories
- Word length: 4–6 characters (shorter to reduce cognitive load)

All validation is case-insensitive and trims whitespace. The backend holds the canonical plaintext and compares directly.

---

## 12. Word Dictionary (Seed Data Categories)

| Category | Example Words |
|---|---|
| `credential` | root, admin, guest, sysop, daemon, sudo, token, passkey |
| `network` | payload, firewall, port_80, gateway, proxy, subnet, packet, icmp |
| `command` | exploit, bypass, inject, sniff, spoof, scan, probe, flood |
| `system` | kernel, buffer, socket, process, thread, cache, binary, hash |

Full seed list: ~200 words across 4 categories. Words are drawn without replacement per session.

---

## 13. Raspberry Pi Compatibility Notes

- `better-sqlite3` is synchronous and CPU-light under read-heavy workloads
- Socket.io with 30 concurrent connections idles at ~15–30MB RAM
- Total estimated idle RAM: ~50–80MB — well within Pi 4 2GB headroom
- **Requirement:** Pi must have a static LAN IP. Recommended: assign via router DHCP reservation.
- Startup script (`start.sh`) auto-detects the active LAN IP using `os.networkInterfaces()` and injects it into the QR code generator

---

## 14. Out of Scope (Explicit Exclusions)

- No internet connectivity, cloud sync, or external APIs
- No user authentication or password protection on any view (LAN trust model)
- No persistent stats between sessions (each reset is a clean slate)
- No sound effects or audio (can be added later)
- No automated cipher solving or hints beyond the UI affordances described
- No mobile support for Captain or Admin views
