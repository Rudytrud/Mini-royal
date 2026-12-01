# Mini Royale — playable vertical slice

**Play it. Watch it. Survive it.** A browser battle royale in three.js: one island, six original fighters, 32 fighters per match (you + 31 AI, or 32 AI when nobody plays), loot, 4 weapons, shrinking zone, HUD, desktop + touch controls, spectator mode and an auto-directed `/broadcast` page.

> Status: vertical slice (brief phases 1–2 plus most of 5 and parts of 6). The authoritative simulation currently runs **locally in a Web Worker** ("Offline arena" in the UI). It is not online multiplayer yet.

## Run
```bash
npm install
npx vite            # http://127.0.0.1:5173  (game)  /broadcast.html (16:9 capture view)
npx vite build      # static output in dist/
npx tsx tests/sim.test.ts   # 20 headless 32-AI matches + 31 checks
```
URL options: `?q=low|medium|high` graphics preset (also in Settings).
Previews used during development: `/previews/world.html`, `/previews/fighters.html`, `/previews/ui.html` (see each file's header for params).

## Deploy (static, Vercel)
Framework preset **Vite**, build command `npx vite build`, output `dist`. No env vars or server needed for the slice.

## Architecture
| Layer | Path | Notes |
|---|---|---|
| Shared contracts | `src/shared/` | `types.ts`, `balance.ts` (all tuning), `map.ts` (island layout = single source of truth for sim + render), `rng.ts` |
| Simulation | `src/sim/` | Pure TS, no DOM/three. 20 Hz authoritative tick, input validation, combat, loot, zone, match lifecycle, A* nav, utility/FSM AI (6 personalities) that emits the same `FighterInput` a human does |
| Arena link | `src/net/` | `LocalArena` runs the sim in a Worker (main-thread fallback). Implements `ArenaLink` so a Colyseus/WebSocket client can replace it |
| Rendering | `src/render/` | `world/` island, `actors/` fighters/weapons/loot, `fx/` tracers/zone, `camera.ts`, `director.ts` (broadcast) |
| UI / input / audio | `src/ui/`, `src/audio/`, `src/styles/` | DOM over canvas, keyboard/mouse/touch, procedural WebAudio |
| Entry | `src/main.ts`, `index.html`, `broadcast.html` | wires everything |

## Verified (actually run)
- `tests/sim.test.ts`: 31/31 checks; 20/20 matches complete, avg ~4.6 min, 0 hard-limit endings, 0 fighters in water, ~0.35 ms avg tick (p99 ~2 ms).
- Real game in headless Chrome (SwiftShader): Play → queued → joined next match as the only human, keyboard movement moved the fighter, HUD live, no console errors. Broadcast page auto-directs a live 32-AI match.
- Not verified: real phones, real GPU frame rates, multiple human clients.

## Quality review (separate critic agents, screenshots only, 8/10 = passes publisher art review)
| Area | Round scores | Final |
|---|---|---|
| UI | 4.5 → 5.5 → 6.4 → 6.3 | 6.3 |
| Fighters/FX | 4 → 5 → 4.5 → 5 | 5 |
| Island | 4.5 → 4.5 → 5 → 6 | 6 |

## Known limitations
- **Not online multiplayer yet**: no Colyseus server, prediction/reconciliation, accounts, persistence (profiles/leaderboard are local/empty states), wallet (UI stub only).
- Fighters are procedural costume parts on a CC0 chibi rig — far from sculpted commercial characters; long guns aren't truly two-hand gripped.
- Island: some decorative props (vehicles, sheds, grove trees) have no colliders; relief is gentler than the concept art; no SSAO.
- Performance only measured in software rendering (draw calls: low ~70, medium ~155, high ~270 at gameplay view).
- Character GLBs are unoptimized (~3.6 MB each, animations duplicated in all five).

See `ASSETS.md` for asset sources/licenses and `docs/BRIEF.md` for the full product brief.
