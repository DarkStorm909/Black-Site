# BLACKSITE: Operation Iron Dusk

A photorealistic-style tactical FPS that runs entirely in the browser — no downloads, no installs. Built with **Three.js**, **React**, **TypeScript**, and **Vite**.

🎮 **Play it live:** https://black-site-alpha.vercel.app

## About the game

Deploy into the war-torn Al-Rashid district at sunset. Survive escalating waves of insurgents, shock troopers, marksmen, and armored juggernauts. Chain kills, call in precision airstrikes, and upgrade your arsenal as you climb the levels.

### Features
- **4 weapons** — M4A1 SOPMOD II (auto rifle), MP7A2 (SMG), M870 Breach Tactical (shotgun), AX-50 Intervention (sniper) with full ADS, recoil, spread, and damage falloff modeling
- **4 difficulties** — Recruit, Regular, Hardened, Veteran with score multipliers
- **8-level campaign** with escalating enemy types and objectives
- **Procedural audio engine** — Web Audio synthesized gunfire, impacts, explosions, and UI sounds (no audio files needed)
- **AAA-style rendering** — PBR textures, dynamic shadows, Unreal bloom post-processing, particle effects (smoke, sparks, blood, debris)
- **Full HUD** — sector radar, compass, kill feed, hitmarkers, medals, health/armor bars, airstrike streaks
- **Upgrades & credits** — damage, mag size, reload speed, armor, movement, grenades
- **Touch controls** — virtual joysticks, look-drag, aim assist for mobile play
- **Mobile landscape mode** — rotate-device prompt, automatic landscape lock, safe-area insets for notched phones
- **Fullscreen mode** — toggle button in the menu/pause screen, plus an optional "fullscreen on deploy" setting
- **Settings** — sensitivity, FOV, quality presets, volume, invert Y

### Controls
- **WASD** move · **Mouse** look · **Click** fire · **R** reload
- **Right-click / Shift** aim down sights · **C** crouch · **G** grenade
- **1–4 / wheel** switch weapon · **X** airstrike (5-kill streak) · **ESC** pause

## Development

```bash
npm install
npm run dev      # local dev server
npm run build    # production build -> dist/ (single-file HTML)
```

The production build inlines everything (JS, CSS, textures) into a single `dist/index.html` via `vite-plugin-singlefile`, making deployment trivial.

## Deployment

Deployed on **Vercel** from this GitHub repository (Vite framework preset, `npm run build`, output `dist/`).
