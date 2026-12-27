# BLACKSITE: Operation Iron Dusk

A photorealistic-style tactical FPS that runs entirely in the browser — no downloads, no installs. Built with **Three.js**, **React**, **TypeScript**, and **Vite**.

🎮 **Play it live:** https://black-site-alpha.vercel.app

## About the game

Deploy into 3 vast combat zones — the Al-Rashid district at sunset, a storm-battered harbor, and a windswept highlands plateau. Drop into 4 tactical game modes and fight through escalating enemy types: insurgents, shock troopers, marksmen, armored juggernauts, and enemy vehicles. Chain kills, call in precision airstrikes, and customize your operator and loadout.

### Features
- **8 weapons** — M4A1, MP7, M870, AX-50, AK-47, P90, MK14, and RPG, each with full ADS, recoil, spread, and damage-falloff modeling
- **3 maps** — Al-Rashid, Harbor, Highlands, each with its own skyline, lighting, and cover layout
- **4 game modes** — Survival, Team Deathmatch, Domination, and Extraction
- **4 difficulties** — Recruit, Regular, Hardened, Veteran with score multipliers
- **8 operator gadgets** — frag, semtex, flashbang, smoke, claymore, stim, UAV, and airstrike
- **Perks & loadout** — operator perks, weapon/operator skins, in-field weapon switching, field upgrades between levels
- **3D PBR HD engine** — photogrammetry-style 2K materials, dynamic shadows, Unreal-style bloom, particle effects (smoke, sparks, blood, debris)
- **Vehicles** — enemy and friendly vehicles in select modes
- **Procedural audio engine** — Web Audio synthesized gunfire, impacts, explosions, and UI sounds (no audio files needed)
- **Full HUD** — sector radar, compass, kill feed, hitmarkers, medals, health/armor bars, gadget quick-bar, airstrike streaks
- **Touch controls** — floating joystick, look-drag, hold FIRE to aim-drag while shooting, a second ADS/fire trigger, jump/reload/crouch/grenade/melee/airstrike buttons, weapon pills for mobile play
- **Dynamic crosshair** — reticle grows while you move (and at high recoil), settles when stationary, tightens when crouched, with a slow-rotating tactical outer ring
- **Adaptive performance** — auto resolution scaling (frame-rate protection) plus tighter pixel-ratio caps, half-res depth-of-field/ray-marched AO pipeline
- **Mobile landscape mode** — fullscreen + landscape lock on deploy, rotate-device prompt, safe-area insets for notched phones
- **Fullscreen mode** — toggle button in the menu/pause screen
- **Settings** — sensitivity, FOV, quality presets, volume, invert Y, touch-mode, landscape lock

### Controls
- **WASD** move · **Mouse** look · **Click / LMB** fire · **R** reload · **F** melee
- **Right-click / RMB** aim down sights · **C** crouch · **Space** jump
- **1–8** switch weapon · **G** frag · **H** semtex · **J** flash · **K** smoke · **L** claymore · **B** stim · **U** UAV · **X** airstrike
- **T** toggle laser · **ESC** pause

## Development

```bash
npm install
npm run dev      # local dev server
npm run build    # production build -> dist/ (single-file HTML)
```

The production build inlines everything (JS, CSS, textures) into a single `dist/index.html` via `vite-plugin-singlefile`, making deployment trivial.

## Deployment

Deployed on **Vercel** from this GitHub repository (Vite framework preset, `npm run build`, output `dist/`).
