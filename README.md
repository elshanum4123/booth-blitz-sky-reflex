# Booth Blitz: Sky Reflex

An original 60-second **event-booth reaction & aim mini game** built for the
Cloud9 × JetBrains hackathon, Category 3 (Event Mini Game). Designed for a
booth queue: one tap to start, a full run in a minute, and a local
leaderboard so the next player in line has a score to chase.

![No build step](https://img.shields.io/badge/build-none-blue) ![License: MIT](https://img.shields.io/badge/license-MIT-green)

**Play the demo:** https://elshanum4123.github.io/booth-blitz-sky-reflex/

## How to play

- **Tap / click** the glowing orbs before their lifetime ring runs out.
- **Keyboard:** move the crosshair with **WASD** or **arrow keys**, shoot
  with **Space**. **P** pauses, **M** mutes.
- Target values: Orb **100**, Swift (small, drifting) **150**,
  Gold (rare, brief) **300**, red Decoy **−150** — never touch the decoys.
- Every 5-hit streak raises your score multiplier, up to **×5**. A miss, a
  faded orb, or a decoy resets the streak.
- Targets spawn faster and live shorter as the 60-second clock runs down.
- At the end you get a booth rank (Rookie → Sky Legend), accuracy, best
  streak and average reaction time, and you can save your name to the
  on-device leaderboard (top 10, `localStorage` — no account, no server).

## Run it

No dependencies and no build step. Either open `index.html` directly, or
serve the folder:

```sh
npm start          # python3 -m http.server 8000
# then visit http://localhost:8000
```

Any static host works as the demo link (GitHub Pages, itch.io HTML5, etc.).

## Tests

Scoring, difficulty ramp, target weighting, ranks and leaderboard logic are
pure functions in `game.js`, covered by Node's built-in test runner:

```sh
npm test           # node --test test/game.test.js
```

## JetBrains workflow

The project is set up as a JetBrains web module (`.idea/` is included):
open the folder in **WebStorm** (or IntelliJ IDEA Ultimate) and it is ready
to run/debug, with JavaScript language level and module roots preconfigured.
The intended workflow is the IDE's project structure, integrated terminal
for the Node test runner, and built-in browser preview for playtesting
touch and keyboard input. The hackathon trial licence is still being
provisioned by email; this section will be updated with the actual IDE
session once it arrives.

## Tech notes

- Vanilla HTML/CSS/JS, one `<canvas>` arena with device-pixel-ratio scaling.
- All sound is synthesized with the Web Audio API — zero audio files.
- Particles, floating score text, screen shake, countdown and toasts;
  respects `prefers-reduced-motion`.
- Responsive portrait/landscape layouts; large touch targets for booth
  tablets and phones.
- Original name, art direction and code — no third-party game assets.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page shell, HUD, overlay, leaderboard |
| `style.css` | Sky-arena theme, responsive layout |
| `game.js` | Game engine + pure scoring helpers (Node-exportable) |
| `test/game.test.js` | Unit tests for the pure helpers |
| `package.json` | `npm start` / `npm test` scripts |
| `.idea/` | JetBrains IDE project configuration |
| `LICENSE` | MIT |

## License

MIT © 2026 Ren Production (elshanum4123). See [LICENSE](LICENSE).
