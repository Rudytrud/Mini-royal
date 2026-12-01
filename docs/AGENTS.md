# Mini Royale — rules for every builder agent

Project: /home/claude/mini-royale (Vite + TypeScript + three.js 0.187, no React). Read docs/BRIEF.md (the full product brief) and LOOK at every image in refs/ (concept art = the visual target; the brief wins where they conflict: angled top-down camera ~50°, no parachutes/vehicles/building/battle pass/currency, simpler HUD than the mock).

## Scope of this build
A browser-playable vertical slice: one island, six fighters, 32 fighters per match (1 human + 31 AI, or 32 AI when spectating), loot, 4 weapons, zone, HUD, mobile + desktop controls, spectator + /broadcast page. The simulation is authoritative-style pure TS so it can later move into a Node server; for now it runs locally. Never label the local arena as online multiplayer.

## Module ownership (edit ONLY your area; everything else is read-only to you)
- src/shared/* — FROZEN contracts (types.ts, balance.ts, map.ts, rng.ts). Do not edit. If you truly need a change, write it under "## Requests" in your final report.
- src/render/contracts.ts — FROZEN interfaces between modules.
- Island agent: src/render/world/**, src/render/core.ts, previews/world.html
- Fighters agent: src/render/actors/**, src/render/fx/**, src/render/camera.ts, src/render/director.ts, previews/fighters.html
- Simulation agent: src/sim/**, src/net/**, tests/**
- UI agent: src/ui/**, src/audio/**, src/styles/**, public/brand/**, previews/ui.html
- Orchestrator (not you): src/main.ts, index.html, broadcast.html, vite.config.ts

## Tools
- Dev server is already running at http://127.0.0.1:5173 (serves /previews/*.html and /src). If it is down: `cd /home/claude/mini-royale && (npx vite > /tmp/vite.log 2>&1 &)`. Never start a second one.
- Screenshots: `node tools/shot.mjs <url> <out.png> [w] [h] [waitMs] [evalJs]` — headless Chrome + SwiftShader WebGL (software, slow: the machine has 2 CPU cores shared by 4 agents). Keep to 1600x900 or smaller, wait 4000–15000 ms for loads. Save to shots/<area>/. Then Read the PNG to look at it. Console errors are printed — fix them.
- Typecheck: `npx tsc -p .`
- Assets: public/assets/ (CC0 KayKit — see ASSETS.md). Network is limited to npm and GitHub. Any new asset you add must be CC0/original and added to a line in your final report so it can go in ASSETS.md.

## Quality bar
Look like a premium commercial mobile/browser game, matching the concept art's warm, cinematic, miniature-diorama style. Avoid: primitive boxes as buildings, capsule characters, flat empty terrain, neon overload, generic dashboard UI. Performance matters too: instancing, merged geometry, shared materials, no per-frame allocations in hot loops, quality presets (ctx.quality: low/medium/high).

You will receive critique from a separate, harsh critic agent who never sees your code — only screenshots. Fix what they flag.

## Honesty
Do not claim anything works that you did not run. Report real numbers. Placeholders must be named as placeholders.

## Final report (keep under 350 words)
What you built (files), how to preview it (exact URLs), screenshot paths, what is verified, known gaps, Requests.
