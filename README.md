[![make.fun competition](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/StarsN/makefun-kart-20261223/rank.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/StarsN/makefun-kart-20261223/reward.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)

# Lantern Drift GP

An original kart racer for the make.fun bounty
[Make the best kart racer game](https://make.fun/c/best-kart-racer-game-20261222-1600).

Eight karts race three laps around a dusk harbor circuit lined with paper
lanterns, night-market stalls, cherry trees, moored sailboats and a
lighthouse. You start last on the grid — drift the corners, grab glowing
item boxes, and fight your way to the Lantern Cup.

## How to play

Open `game/index.html` in desktop Chrome (or run `node serve.ts` and visit
the printed address). The game is static files only — no network, no build
step, all art drawn and all sound synthesized in code.

- **W / ↑** accelerate, **S / ↓** brake and reverse
- **A D / ← →** steer (or hold the mouse on the left/right half)
- **SHIFT** drift while steering; release after a moment for a mini-boost
- **SPACE / click** use your item
- **P** pause, **R** restart, **M** mute

## Features

- Pseudo-3D chase-camera circuit with curves, hills, rumble strips, a
  checkered start/finish line and a lantern gantry
- 7 named AI rivals with their own pace, racing lines, item use and gentle
  rubber-banding; kart-to-kart bumps and off-road slowdown
- Four items from glowing track boxes: **Lantern Boost**, **Wind-Bell
  Shield** (blocks one hit), **Soap Bubble** (dropped behind you) and
  **Firecracker** (homes in on the kart ahead)
- Full race flow: title screen, countdown lights, 3 laps with lap/position
  HUD, race timer and best lap, harbor minimap, rear-view mirror,
  speedometer, item slot, and a podium with trophy, confetti and final
  standings
- Synthesized WebAudio: engine hum that follows your speed, countdown
  beeps, pickup chimes, boost whoosh, spin-out whistle and a finish fanfare

## Structure

- `game/index.html` + `game/src/game.js` — the whole game
- `screenshots/` — four staged renders (`?shot=grid|item|finish|podium`)
- `main.ts` — packages `game/` and `screenshots/` plus `dossier.json`
  into `MAKEFUN_OUTPUT_DIR` (default `/output`)
- `serve.ts` — tiny local static server for trying the game
- `vendor/makefun-game.ts` — the bounty's dossier builder, unmodified

## License

MIT — see `LICENSE`.
