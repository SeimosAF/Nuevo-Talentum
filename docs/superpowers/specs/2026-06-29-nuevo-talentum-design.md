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
| `/` | Mobile | Any | Landing page — nickname + team selection |
| `/field-agent` | Mobile | Field Agent | Cipher puzzle gameplay loop |
| `/captain` | Mobile | Captain | Fragment collection + brute-force simulator + scoreboard (tabbed) |
| `/admin` | Mobile | Facilitator | Full game control panel (tabbed) |

All views are **mobile-first**. The landing page, field-agent, captain, and admin views are all fully usable on a standard smartphone screen. No desktop-only layouts exist.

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

The Captain view is **mobile-first** and organised into three tabs, accessible via a fixed bottom tab bar. A persistent header above the tab bar always shows the current level and cipher type (`CRACKING SERVER 1/3 — CAESAR`).

### Tab 1: FEED (default active tab)
The primary action screen — where the Captain spends most of their time.
- Live scrolling list of incoming fragments, newest at top
- Each entry: decoded word styled as a monospace credential token, agent nickname, relative timestamp
- Tapping an entry pre-fills the submit input
- Submit input + large Submit button pinned above the keyboard
- On submit: fires `captain:submit_fragment`, entry greys out with a ✓ mark
- Submitting an already-used fragment is blocked client-side with a visual error state

### Tab 2: ATTACK
The brute-force simulation screen.
- Large animated progress bar (0–100%) with bold percentage counter
- Below it: compact scrolling ASCII terminal log cycling fake lines:
  - `[+] testing combination 4,821,773... MATCH PARTIAL`
  - `[*] hash collision detected at offset 0x3FA2`
  - `[>] injecting fragment "payload" into dictionary chain...`
- Terminal area is fixed height (~40% of screen) to leave room for the bar
- Log scroll speed increases as progress approaches 100%
- At 100%: full-screen overlay — `■■ SERVER BREACHED ■■` animation with team colour, then automatic transition to next level (bar resets, tab switches back to FEED)
- A badge on this tab icon updates live with the current % so the Captain can monitor progress without switching tabs

### Tab 3: STATUS
The scoreboard and context screen.
- Both teams' progress bars displayed vertically, one per card
- Each card shows: team name, current level (Server 1/2/3), brute-force %, fragments submitted count
- Time elapsed since game start
- Read-only — no actions on this tab

---

## 10. Admin Panel

The Admin panel is **mobile-first** and organised into three tabs via a fixed bottom tab bar. A persistent header shows the current game status (`LOBBY` / `ACTIVE` / `PAUSED`) and a colour indicator.

### Tab 1: PLAYERS (default active tab)
- Scrollable list of all connected players: nickname, team badge, role badge, online/offline dot
- Per-player actions (inline buttons): **Assign Captain**, **Kick**
- Per-team section header with a **Random Assign Captain** button
- Captain swap is available at any game state — new captain receives full state sync immediately

### Tab 2: CONTROLS
- **Game controls row:** Start / Pause / Resume / Reset — large touch-friendly buttons
  - Start: only enabled in LOBBY with at least one captain per team
  - Reset: requires tap-to-confirm (button turns red, tap again to confirm)
- **Force actions (ACTIVE/PAUSED only):**
  - Force Level Advance — per team — advances to next level immediately
  - Manual Progress Override — range slider per team to set brute-force % directly
- **Session configuration (LOBBY only):**
  - Editable numeric inputs for solve thresholds per level (default: 15 / 20 / 25)
  - Inputs are disabled and greyed out once game is active

### Tab 3: LOG
- **QR code** at top: large scannable QR pointing to `http://<LAN_IP>:3000`, raw URL printed below in large text as fallback
- **Live event log** below: timestamped stream of game events — solves, level-ups, connections, disconnections, admin actions
- Log auto-scrolls to newest entry; user can scroll up to review history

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
- No mobile support exclusion — all views (field agent, captain, admin, landing) are mobile-first
