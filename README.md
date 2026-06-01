# 1v1 SHOOTER — Online Multiplayer

## HOW TO RUN

### Step 1 — Install Node.js
Download from https://nodejs.org (LTS version)

### Step 2 — Install dependencies
Open terminal in this folder and run:
```
npm install
```

### Step 3 — Start the server
```
node server.js
```

You'll see:
```
🎮  1v1 SHOOTER Multiplayer Server
    http://localhost:3000
    Share your IP so the other player can connect
```

### Step 4 — Find your local IP
- **Windows**: Run `ipconfig` in CMD → look for IPv4 Address
- **Mac/Linux**: Run `ifconfig` → look for `inet`
  Example: `192.168.1.42`

### Step 5 — Both players open the game
- **Player 1**: Open `http://localhost:3000` (or `http://192.168.1.42:3000`)
- **Player 2**: Open `http://192.168.1.42:3000` (use Player 1's IP)

> Both devices must be on the **same WiFi network** for local play.
> For internet play, expose port 3000 using a tool like **ngrok** (`ngrok http 3000`).

---

## HOW TO PLAY

### Creating a Room
1. Player 1 clicks **CREATE ROOM**
2. A 6-character Room Code appears (e.g. `XK7P2Q`)
3. Player 1 waits on the screen

### Joining a Room
1. Player 2 clicks **JOIN ROOM**
2. Enters the Room Code shown on Player 1's screen
3. Click **JOIN** — game begins automatically

---

## CONTROLS (BOTH PLAYERS — on their own device)

| Action       | Key          |
|-------------|--------------|
| Move         | W A S D      |
| Aim          | Mouse        |
| Fire         | Left Click   |
| Reload       | R            |
| Grenade (×3) | G            |
| Smoke (×3)   | F            |

> Player 1 = GREEN · Player 2 = RED
> Each player controls ONLY their own character from their own device.

---

## GAME RULES

- **5 Rounds** · First to 3 round wins takes the match
- **Round 1**: Pistols only
- **Round 2–3**: Assault rifles unlocked
- **Round 4–5**: Snipers unlocked
- **Dark battlefield**: Enemy is INVISIBLE until your flashlight cone hits them
- **Bullets only damage** when enemy is inside your light cone
- **Footsteps** (white marks) appear showing where players walked
- **Smoke** blocks your flashlight vision
- **Grenades** deal area damage (80px radius)

---

## INTERNET PLAY (across different locations)

Use **ngrok** for free internet tunneling:
1. Download ngrok from https://ngrok.com
2. Run: `ngrok http 3000`
3. Share the `https://xxxx.ngrok.io` URL with your opponent
4. Both open that URL in browser

---

## TROUBLESHOOTING

- **Can't connect?** Make sure firewall allows port 3000
- **Game laggy?** Both players on same network is best
- **Room not found?** Double-check the 6-letter code (no zeros, no I/O)
