# Nuevo Talentum

A LAN-only, mobile-first educational cybersecurity game where players on mobile phones join teams (Alpha/Omega) as field agents or captains, receive encrypted packets, solve challenges, and accumulate brute-force progress through team coordination.

## Quick Start

### Prerequisites
- **Node.js 18+** (v18.x LTS or later)
- **npm** (bundled with Node.js)
- Players' phones on the same LAN as the host machine

### Installation and Running

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the server:**
   ```bash
   npm start
   ```
   - The server runs on `http://localhost:3000` by default
   - Admin page available at `http://localhost:3000/admin` (no authentication required)

### Quick Diagnostics

After starting, verify the server is running:
```bash
curl http://localhost:3000/health
# Expected: {"status":"ok"}
```

3. **Run tests:**
   ```bash
   npm test
   ```
   - All 82 tests pass. Run this before deploying to verify integrity.

4. **Access the game:**
   - **Admin:** Open `/admin` on the host machine to control game flow
   - **Players:** Use their phones to scan QR code or visit the join URL (shown in admin LOG tab)

### Environment Variables

- `PORT` — Server port (default: 3000)
- `HOST` — Server bind address (default: `127.0.0.1`; set to `0.0.0.0` to bind to all interfaces for LAN access)
- `ADMIN_KEY` — Admin authentication key for `/api/runtime` (default: `dev-admin`)

## LAN Setup + Static IP

### Why Static IP?
Players' phones connect to the host machine via QR code containing the LAN IP address. If the IP changes, the QR code becomes invalid and players cannot rejoin.

### Configuration Steps

1. **Identify Your Host Machine's MAC Address:**
   - Linux/macOS: `ip link show` or `ifconfig`
   - Windows: `getmac` or check `ipconfig /all`
   - Raspberry Pi: `cat /sys/class/net/eth0/address`

2. **Configure Static IP via Router:**
   - Access your router's admin panel (usually `192.168.1.1` or `192.168.0.1`)
   - Navigate to **DHCP** or **Device Management** settings
   - Create a **DHCP Reservation** for your host machine's MAC address
   - Assign a static IP in your LAN's IP range (e.g., `192.168.1.100`)
   - Save and reboot the host

3. **Verify the Static IP:**
   ```bash
   # Linux/macOS
   ifconfig | grep "inet "

   # Windows
   ipconfig

   # Raspberry Pi
   hostname -I
   ```
   - Confirm the IP matches your DHCP reservation

4. **Test Connectivity:**
   - Ensure your phone is on the **same WiFi network** as the host
   - The server detects the LAN IP automatically at startup
   - Check admin LOG tab for the detected LAN IP and QR code join URL

### Troubleshooting LAN Connectivity

- **"QR code shows wrong IP":** Verify static IP is configured correctly in router
- **"Phone can't reach server":** Confirm both are on same WiFi; check firewall rules
- **"Server shows 127.0.0.1 instead of LAN IP":** Reboot or check network interface is up

## Mobile Join Flow

### Player Joining via QR Code

1. **Admin opens the game:**
   - Navigate to `/admin` on the host machine
   - Wait for the LOG tab to populate (shows server startup logs, LAN IP, and join URL)

2. **Players scan QR code:**
   - Go to the admin LOG tab
   - Scan the QR code displayed in the logs
   - QR encodes the join URL: `http://<LAN_IP>:3000`

3. **Player lands on join screen:**
   - Prompted to enter their name
   - Choose role: **Field Agent** or **Captain**
   - Choose team: **Alpha** or **Omega**

4. **Join confirmation:**
   - Server assigns a unique token stored in LocalStorage
   - Player sees their assigned team and role
   - Admin PLAYERS tab updates in real-time

### Reconnection

- If a player's connection drops, they can revisit the join URL
- Server recognizes their stored token and reconnects them to their session
- No need to re-enter name or role—automatic recovery

### Multiple Players
- Each phone gets a unique join token
- Multiple players can join the same team with different roles
- Captain assignment can be done by admin or randomized

## Admin Controls and Recovery Actions

### Accessing Admin Page
- Navigate to `http://<host_ip>:3000/admin`
- Admin page auto-fetches runtime data (LAN IP, join URL, logs)
- No explicit login required (admin panel is local to the LAN)

### Admin Dashboard Tabs

#### 1. LOG Tab
- **Purpose:** Monitor server startup, LAN IP detection, and player activity
- **Shows:** Timestamped logs of all connections, disconnections, and game events
- **QR Code:** Displays the join URL as a QR code for players to scan
- **Use Case:** Verify server is running and visible on LAN before game starts

#### 2. PLAYERS Tab
- **Purpose:** Manage active player sessions
- **Shows:** 
  - Player name, role (Field Agent/Captain), team (Alpha/Omega)
  - Connection status (connected/disconnected)
  - Token ID for reconnection
- **Actions:**
  - **Assign Captain:** Click on a Field Agent to promote them to Captain
  - **Random Assign:** Auto-assign captains randomly (one per team)
  - **Kick Player:** Remove a player (use if stuck in bad state)

#### 3. GAME Tab
- **Purpose:** Control overall game lifecycle
- **Shows:**
  - Current game state (lobby, running, ended)
  - Team scores and progress
- **Actions:**
  - **Start Game:** Move all players from lobby to active gameplay
  - **End Game:** Conclude game; archive final scores
  - **Reset:** Clear all players and reset to lobby state

### Recovery Actions

#### Scenario: Captain Disconnects
1. Go to PLAYERS tab
2. Identify the disconnected captain
3. Click "Assign Captain" on a Field Agent from the same team
4. New captain inherits the team's progress and fragment submissions

#### Scenario: Player Stuck in Bad State
1. Go to PLAYERS tab
2. Find the affected player
3. Click "Kick Player" to remove them
4. Player can rejoin by scanning QR code again

#### Scenario: Wrong Game State
1. Go to GAME tab
2. Click "Reset" to clear all players and restart
3. Use LOG tab to verify server is still responsive
4. Restart and have players rejoin

#### Scenario: LAN IP Changed
1. Check admin LOG tab for newly detected LAN IP
2. If different, QR code is stale
3. Manually share new join URL with players
4. Players can rejoin using the new URL with their stored token

### Admin Authentication
- The admin page at `/admin` is served **without authentication** (no password required to view the page)
- The `/api/runtime` API endpoint requires the `x-admin-key` header, which the web UI populates from the "Admin key" input field
- Default key is `dev-admin` (when `ADMIN_KEY` env var is not set)
- For shared networks, set `ADMIN_KEY` to a strong value for security

## Raspberry Pi Setup Notes

### Hardware Requirements
- **Raspberry Pi 4** or later (minimum 2GB RAM recommended; 4GB+ for 20+ players)
- **Micro SD Card** (32GB or larger, UHS-II for better performance)
- **Power Supply:** 5V/3A USB-C (official Pi power supply recommended)
- **Network:** Wired Ethernet or WiFi (5GHz if available for stability)

### OS Installation

1. **Download Raspberry Pi OS:**
   - Use [Raspberry Pi Imager](https://www.raspberrypi.com/software/)
   - Choose **Raspberry Pi OS (64-bit)** — Lite version sufficient

2. **Flash SD Card:**
   - Insert SD card into host machine
   - Open Raspberry Pi Imager
   - Select OS, storage, and write image
   - Eject safely when complete

3. **First Boot:**
   - Insert flashed SD card into Pi
   - Connect Ethernet and power
   - Wait 2 minutes for first-boot setup

### Node.js Installation

1. **SSH into Pi:**
   ```bash
   ssh pi@raspberrypi.local
   # Or use IP: ssh pi@192.168.1.<pi_ip>
   # Default password: raspberry (change immediately!)
   ```

2. **Update system:**
   ```bash
   sudo apt update && sudo apt upgrade -y
   ```

3. **Install Node.js 18 LTS:**
   ```bash
   # NodeSource repository for latest Node.js
   curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
   sudo apt install -y nodejs
   
   # Verify installation
   node --version   # Should show v18.x or later
   npm --version
   ```

4. **Install build tools (for native modules):**
   ```bash
   sudo apt install -y build-essential python3
   ```

### Deploy Nuevo Talentum

1. **Clone or upload project:**
   ```bash
   # Option A: Clone from Git
   git clone https://github.com/<your-org>/nuevo-talentum.git
   cd nuevo-talentum

   # Option B: Upload via SCP
   scp -r ./nuevo-talentum pi@raspberrypi.local:~/
   ssh pi@raspberrypi.local
   cd nuevo-talentum
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```
   - First install may take 5-10 minutes (compiles native SQLite module)

3. **Test before deployment:**
   ```bash
   npm test
   ```
   - Confirms all 59 tests pass on Pi hardware

4. **Start the server:**
   ```bash
   npm start
   ```
   - Server runs on port 3000
   - Output shows LAN IP and join URL

### Static IP Configuration on Pi

1. **Set static IP via dhcpcd (Recommended):**
   ```bash
   sudo nano /etc/dhcpcd.conf
   ```
   - Find or add this block (replace `eth0` with your interface; use `wlan0` for WiFi):
   ```
   interface eth0
   static ip_address=192.168.1.100/24
   static routers=192.168.1.1
   static domain_name_servers=8.8.8.8 8.8.4.4
   ```
   - Save (`Ctrl+O`, `Enter`, `Ctrl+X`)
   - Reboot: `sudo reboot`

2. **Verify static IP:**
   ```bash
   hostname -I
   ```

### Production Run (Optional: Systemd Service)

To run Nuevo Talentum as a systemd service (auto-restart on reboot):

1. **Create service file:**
   ```bash
   sudo nano /etc/systemd/system/nuevo-talentum.service
   ```

2. **Add content:**
   ```ini
   [Unit]
   Description=Nuevo Talentum Game Server
   After=network.target

   [Service]
   Type=simple
   User=pi
   WorkingDirectory=/home/pi/nuevo-talentum
   ExecStart=/usr/bin/env node server.js
   Restart=on-failure
   RestartSec=10

   [Install]
   WantedBy=multi-user.target
   ```
   **Note:** Update `WorkingDirectory` to your actual deployment path. If Node.js is installed via nvm or in a non-standard location, the `/usr/bin/env node` shebang will find it correctly.

3. **Enable and start:**
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable nuevo-talentum
   sudo systemctl start nuevo-talentum
   
   # Check status
   sudo systemctl status nuevo-talentum
   
   # View logs
   sudo journalctl -u nuevo-talentum -f
   ```

### Performance Tuning (Optional)

For workshops with 15+ players:

1. **Increase GPU memory (free up RAM):**
   ```bash
   sudo raspi-config
   # Navigate to: Advanced Options > GPU Memory
   # Set to 16MB (minimum for desktop, or 0 for headless)
   ```

2. **Use Pi 4 with 4GB RAM or higher**

3. **Monitor server:**
   ```bash
   free -h          # Check RAM usage
   top               # Monitor CPU and processes
   ```

### Troubleshooting on Pi

| Issue | Solution |
|-------|----------|
| **npm install fails** | Run `sudo apt install python3 build-essential` first |
| **Port already in use** | Change `PORT` env var: `PORT=4000 npm start` |
| **Players can't connect** | Verify static IP via `hostname -I`; check WiFi same network |
| **Server crashes after 10 min** | May need more RAM; use Pi 4 with 4GB+ or reduce max players |
| **npm start hangs** | Reboot Pi: `sudo reboot` |

---

## Support and Debugging

### Common Issues

1. **"Cannot find module" errors:**
   - Run `npm install` to ensure all dependencies are present

2. **"Port 3000 already in use":**
   - Use different port: `PORT=4000 npm start`
   - Or kill existing process: `lsof -i :3000` and `kill -9 <PID>`

3. **Admin page not responsive:**
   - Check `/health` endpoint: `curl http://localhost:3000/health`
   - Review browser console for JS errors

4. **Tests fail:**
   - Ensure SQLite database is writable: `ls -la db/`
   - Try removing and recreating: `rm -rf db/ && npm test`

### Getting Help

- Check server logs in admin LOG tab for detailed error messages
- Review Node.js console output for stack traces
- Ensure all players and server are on the same LAN

---

## Game Overview

- **Teams:** Alpha and Omega (equal size)
- **Roles:** Field Agent (solves) or Captain (manages submissions)
- **Win Condition:** First team to defeat all 3 servers wins
- **Session:** Automatic reconnection via LocalStorage token
- **Admin:** Full control over game lifecycle, player management, and recovery

---

## How to Play

### Objective

Two teams — **Alpha** and **Omega** — race to defeat 3 progressively harder servers. Each server is protected by a cipher. Field agents decode encrypted words and submit the answers; their captain routes the submissions. The first team to crack enough words on a server breaks through and advances to the next, harder cipher. First to clear all three wins.

---

### Roles

#### Field Agent
- Receives one encrypted word packet at a time
- Decodes it using the cipher puzzle UI on their phone
- Types the decoded word and taps **Submit** to send it to their captain
- Once a packet is resolved (accepted or wrong), the next one arrives automatically

#### Captain
- Receives the field agents' decoded submissions in a queue
- Reviews each one and taps **Accept** or **Reject**
- Accepted answers count as brute-force progress against the current server
- The captain does not receive their own packets — their job is to manage the team's queue

---

### Pre-Game Setup

1. **Host** starts the server (`npm start`) on a machine connected to the LAN
2. **Admin** opens `/admin` on the host machine
3. **Players** scan the QR code from the admin LOG tab or visit the displayed join URL on their phones
4. Each player enters their **name**, chooses their **role** (Field Agent / Captain), and picks their **team** (Alpha / Omega)
5. Admin optionally uses the PLAYERS tab to assign or randomize captains
6. Admin clicks **Start Game** from the GAME tab — all field agents immediately receive their first packet

---

### Game Flow

```
Admin starts game
       │
       ▼
Field agents receive encrypted packet
       │
       ▼
Field agent decodes the word using the cipher UI
       │
       ▼
Field agent submits decoded answer → Captain's queue
       │
       ▼
Captain accepts or rejects
       │
    ┌──┴──────────────────────────┐
  Accept                       Reject
    │                              │
    ▼                              ▼
Brute-force bar fills        Field agent is notified;
                             packet discarded, next assigned
    │
    ▼
Threshold reached → Server defeated → Level up
    │
    ▼
New cipher unlocked (harder)
    │
    ▼
First team to defeat all 3 servers → WINS
```

---

### The Three Ciphers

#### Level 1 — Caesar Cipher
Each letter is shifted forward by a fixed number of positions in the alphabet (e.g., A→D, B→E with shift 3). The shift is different for each packet.

**How to decode:**
- A rotary dial appears on screen showing the shifted alphabet
- Rotate the dial until the letters line up so the ciphertext maps back to real words
- The decoded word fills in automatically as you turn the dial
- Submit when the word looks correct

#### Level 2 — Atbash Cipher
The alphabet is mirrored: A↔Z, B↔Y, C↔X, and so on. Every letter maps to its opposite.

**How to decode:**
- A full A–Z alphabet grid appears on screen
- Tap each letter that appears in the encrypted word (in order)
- Wrong letters are silently ignored — only valid letters for the current position are accepted
- Once all letters of the encrypted word are selected, the **Voltear alfabeto** (Flip Alphabet) button activates
- Tap it to mirror the selection and reveal the decoded word
- Submit the result

#### Level 3 — Vigenère Cipher
A repeating keyword shifts each letter by a different amount depending on its position. Much harder than Caesar because the shift changes with every letter.

**How to decode:**
1. Tap **Escanear periodo** (Scan Period) — the game analyzes the ciphertext and shows candidate key lengths (2–6)
2. Pick the key length that seems most likely (look for repeating patterns)
3. Slot buttons appear — one per key position (e.g., 4 slots for a 4-letter key)
4. Select a slot; an A–Z alphabet grid appears
5. Guess the key letter for that slot — if correct, all ciphertext positions encrypted by that key letter are instantly revealed (chunk reveal)
6. Wrong guesses show feedback but do not reset your progress
7. Work slot by slot until the full word is decoded
8. Submit the decoded word

---

### Scoring and Level Progression

| Level | Cipher    | Solves required to advance |
|-------|-----------|----------------------------|
| 1     | Caesar    | 15                         |
| 2     | Atbash    | 20                         |
| 3     | Vigenère  | 25                         |

The brute-force progress bar on the captain's screen shows how close the team is to defeating the current server. When the bar fills, the team levels up and the cipher changes for all field agents immediately.

---

### Tips

- **Field agents:** Don't guess randomly on Vigenère — use the period scan and chunk reveal system to narrow down the key logically
- **Captains:** Reject quickly if you see gibberish; field agents get the next packet faster
- **Admins:** If a captain disconnects mid-game, use the PLAYERS tab to promote another field agent to captain immediately
- **Speed matters:** Both teams work in parallel — every correct solve counts

---

*Last Updated: July 2026 — Nuevo Talentum v1.0*
