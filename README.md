# Zero Sum — browser battle royale

**Play it. Watch it. Survive it.** A browser battle royale in three.js: Winter and Classic island themes, six original fighters, 32 slots per match with AI filling open seats, loot, 4 weapons, shrinking zone, HUD, desktop + touch controls, spectator mode and an auto-directed `/broadcast` page.

Choose **Offline vs AI** to run a local Web Worker or **Online Multiplayer** for an authoritative Cloudflare room. Pick a map and use Quick Match, create a private room or enter an invite code. Press Play to queue. Players joining during a match spectate until the next one.

## Run
```bash
npm install
npx vite            # http://127.0.0.1:5173/play.html  (game)  /broadcast.html (16:9 capture view)
npx vite build      # static output in dist/
npx tsx tests/sim.test.ts   # 20 headless 32-AI matches + 31 checks
npm run test:mp            # multiplayer, compression and Worker bundle
```
URL options: `?q=low|medium|high` graphics preset (also in Settings).
Previews used during development: `/previews/world.html`, `/previews/fighters.html`, `/previews/ui.html` (see each file's header for params).

## Deploy (static, Vercel)
Framework preset **Vite**, build command `npx vite build`, output `dist`. Offline play needs no server. Online play defaults to `wss://zerosum-mp.rudytrud-hive.workers.dev`. Set `VITE_MP_URL` at build time to use another Worker. See the [multiplayer server guide](server/README.md) for deployment and the two-client live test.

## Architecture
| Layer | Path | Notes |
|---|---|---|
| Shared contracts | `src/shared/` | `types.ts`, `balance.ts` (all tuning), `map.ts` (island layout = single source of truth for sim + render), `rng.ts` |
| Simulation | `src/sim/` | Pure TS, no DOM/three. 20 Hz authoritative tick, input validation, combat, loot, zone, match lifecycle, A* nav, utility/FSM AI (6 personalities) that emits the same `FighterInput` a human does |
| Arena link | `src/net/` | `LocalArena` runs the sim in a Worker (main-thread fallback). `SwitchableArena` routes the UI and renderer to that link or `OnlineArena`, which decodes ordered WebSocket snapshots and reconnects with a per-room session token |
| Online server | `server/src/` | Worker matchmaking and one SQLite-backed Durable Object per room. `RoomHost` validates inputs and broadcasts a single deflate-raw frame per tick to all players |
| Rendering | `src/render/` | `world/` island, `actors/` fighters/weapons/loot, `fx/` tracers/zone, `camera.ts`, `director.ts` (broadcast) |
| UI / input / audio | `src/ui/`, `src/audio/`, `src/styles/` | DOM over canvas, keyboard/mouse/touch, procedural WebAudio |
| Entry | `src/main.ts`, `index.html`, `broadcast.html` | wires everything |

## Verified (actually run)
- `tests/sim.test.ts`: 31/31 checks; 20/20 matches complete, avg ~4.6 min, 0 hard-limit endings, 0 fighters in water, ~0.35 ms avg tick (p99 ~2 ms).
- Real game in headless Chrome (SwiftShader): Play → queued → joined next match as the only human, keyboard movement moved the fighter, HUD live, no console errors. Broadcast page auto-directs a live 32-AI match.
- Not verified: real phones, real GPU frame rates, production network latency and Cloudflare load.

## Quality review (separate critic agents, screenshots only, 8/10 = passes publisher art review)
| Area | Round scores | Final |
|---|---|---|
| UI | 4.5 → 5.5 → 6.4 → 6.3 | 6.3 |
| Fighters/FX | 4 → 5 → 4.5 → 5 | 5 |
| Island | 4.5 → 4.5 → 5 → 6 | 6 |

## Known limitations
- Online play uses snapshot interpolation. There is no client-side prediction or lag compensation yet, so latency affects controls.
- Rooms stop ticking when empty. Only private map choices persist across Durable Object restarts. Matches and reconnect tokens are held in memory. Profiles are local, with no accounts or persistent leaderboard.
- Fighters are procedural costume parts on a CC0 chibi rig — far from sculpted commercial characters; long guns aren't truly two-hand gripped.
- Island: some decorative props (vehicles, sheds, grove trees) have no colliders; relief is gentler than the concept art; no SSAO.
- Performance only measured in software rendering (draw calls: low ~70, medium ~155, high ~270 at gameplay view).
- Character GLBs are unoptimized (~3.6 MB each, animations duplicated in all five).

See `ASSETS.md` for asset sources/licenses and `docs/BRIEF.md` for the full product brief.
