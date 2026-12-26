# Pulse Grid — Neon Arena Survivors

A fast-paced top-down neon sci-fi arena roguelite built from scratch with **Vite**, **TypeScript (strict mode)**, **HTML5 Canvas 2D**, procedural **WebAudio API** synthesis, and **Vitest** — with **zero external assets**.

Auto-fire plasma bolts and stack synergistic orbital/directional weapons as geometric swarm waves escalate across a beat-reactive grid arena, culminating in a **3-minute multi-phase Boss encounter**.

## Controls

| Input | Action |
| :--- | :--- |
| `WASD` / `Arrow Keys` | Move across the arena |
| `Space` | Phase Dash (burst speed + brief invulnerability) |
| `Left Mouse Button` (hold) | Manual pointer aim (auto-aims nearest enemy when released) |
| `1` / `2` / `3` or Click | Select level-up module |
| `P` / `Esc` | Pause / Resume |
| `M` | Toggle WebAudio sound effects & bass pulse |
| `R` | Quick restart (from Pause, Game Over, or Victory) |
| `Enter` | Launch sortie from Title screen |

## Stackable Weapons & Modules (Max LV 5)

- **Arc Conduit (Chain Lightning):** Auto-zaps nearby enemies and jumps across targets; deals `+25%` bonus damage against chilled targets.
- **Aegis Glaives (Orbiting Blades):** Summons `1 + level` rotating plasma blades with knockback and per-enemy hit cooldowns.
- **Cryo Pulse (Frost Nova):** Periodic expanding freezing ring that damages, knocks back, and chills enemies (`48%` slow).
- **Singularity Wake (Dash Bomb):** Drops an explosive plasma mine on Phase Dash (drops both origin & arrival mines at LV 3+) and trims dash cooldown.
- **Prism Beam (Ricochet Laser):** High-speed laser bouncing across enemies and arena walls with `+15%` damage per bounce.
- **Pulse Overclock:** Increases primary fire rate, bolt damage, and adds multi-shot burst spread (2x at LV 2–3, 3x at LV 4–5).
- **Flux Magnet:** Expands XP shard pickup radius, XP multiplier, and movement speed.
- **Nano-Aegis Hull:** Grants `+25` Max HP, instant `+30` heal, and passive hull regeneration.

## Enemies & 3-Minute Boss Progression

- **Drifter / Mini-Drifter:** Relentless geometric swarm units.
- **Charger:** Telegraphs a lock-on sightline before lunging at high speed.
- **Orbiter Shooter:** Strafes at mid-range, charges, and fires amber plasma orbs.
- **Splitter:** Octagonal tank that fractures into two agile Mini-Drifters on defeat.
- **AEGIS WARDEN (Mini-Boss at `01:30`):** Fires radial 6-orb bursts and drops XP caches plus hull repairs.
- **NEXUS CORE // OMEGA (Final Boss at `03:00`):** 3-phase boss fight featuring spiral orb volleys & telegraphed ground slams (**P1**), high-speed lunges & rotating 4-way laser cross (**P2**), and overdrive radial volleys, drone summons & bombardments (**P3**).

## Architecture

- `src/game/` — **Pure deterministic simulation** (`types.ts`, `constants.ts`, `rng.ts`, `math.ts`, `upgrades.ts`, `spawner.ts`, `simulation.ts`, `loop.ts`). Fixed `1/60s` timestep with clamped `dt` (`0.1s` max), seeded Mulberry32 PRNG, and zero `window`/`document`/`localStorage`/`AudioContext` dependencies (enforced by unit test).
- `src/render/` — High-DPI procedural Canvas 2D renderer (`renderer.ts`), smooth exponential-lerp camera with quadratic trauma shake (`camera.ts`), and pooled particles, shockwaves, lightning bolts, beam trails, hitstop, and floating numbers (`effects.ts`).
- `src/audio/` — Procedural WebAudio synthesizer (`synth.ts`) with master compressor, mute gain, rate-limited SFX, pentatonic XP chimes, and a subtle 120 BPM bass pulse driving the arena grid glow.
- `src/ui/` — Keyboard/mouse `AbortController` input (`input.ts`), safe `localStorage` persistence (`storage.ts`), and `GameApp` lifecycle orchestrator (`app.ts`).

## Local Development

```bash
npm install
npm run dev       # Start Vite dev server
npm run typecheck # Run strict TypeScript check (tsc --noEmit)
npm test          # Run Vitest unit test suite
npm run build     # Typecheck + build static bundle into dist/
npm run preview   # Preview production build locally
```

## GitHub Pages Deployment

`vite.config.ts` sets `base: './'` so built assets resolve cleanly under any GitHub Pages subpath. Pushing to `main` (or triggering manually via `workflow_dispatch`) runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which installs dependencies, runs `typecheck`, `test`, and `build`, and publishes `./dist` to GitHub Pages. Enable **Settings → Pages → Source: GitHub Actions** in your repository once to activate deployments.
