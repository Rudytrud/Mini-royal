# Environment enrichment update — rules for every builder agent

Repo: /home/claude/mini-royal (Vite + TypeScript + three.js; git branch `env-enrichment` — do NOT commit or push, the orchestrator does).
Read first: docs/ENV_BRIEF.md (the owner's brief for this update — follow it), docs/AGENTS.md (general tools/rules from the first build; its paths for ownership are superseded below), README.md.
Visual targets: refs/env-1.png, refs/env-2.png, refs/env-3.png (warm, stylized-semi-real miniature: parked cars on streets, crates/barrels/benches/lamps, hay bales and fences in fields, a forklift + box truck + stacked containers + pallets at the harbor, small boats, logs/stumps/rock clusters in woods). Also refs/5-island-map.png and refs/2-mobile-gameplay.png.

## Hard constraints (owner)
Do NOT change: island layout, existing major buildings/landmarks, roads, rivers, bridges, camera, character models/customization, menu, branding, HUD, combat, match duration, zone, AI personalities, control modes, spectator, net architecture. This is refinement, not redesign. No driving, no destructibles, no swimming.

## Prop classes (src/shared/props.ts is the contract)
- decor: render-only, no collider (grass, flowers, pebbles, small debris, leaves, graffiti, wall/roof details, interior furniture).
- solid / cover: placed in src/shared/map.ts (DRESSING section) as Obstacles of a PropKind; footprint (w,d,h) and LOS flag come from PROP_SPECS. The renderer MUST draw each to fill exactly its footprint (rot 0 or PI/2 swaps w/d). Never a collider bigger than the visible object.

## Ownership (edit ONLY your area)
- Layout agent: src/shared/map.ts between `DRESSING START`/`DRESSING END` markers (and nothing else in map.ts), tools/validate-layout.ts, tests/**.
- Prop-kit agent: src/render/world/kit/** (new), src/render/world/props.ts, src/render/world/clutter.ts, src/render/world/decor.ts, public/assets/props/**, previews/kit.html.
- Nature agent: src/render/world/{vegetation,lawn,scenery,terrain,water,islets}.ts.
- Buildings/lighting agent: src/render/world/{buildings,crates,sky,post,blobs}.ts, src/render/core.ts.
- Shared, touch minimally: src/render/world/index.ts (only add/adjust the call that builds your module), src/render/world/geom.ts, noise.ts, uber.ts (add helpers; don't change existing behaviour others rely on).
- Read-only for everyone: src/shared/{types,balance,rng,props}.ts, src/sim/**, src/render/actors/**, src/ui/**, src/main.ts.
If you need something outside your area, write it under "Requests" in your report.

## Tools
- Dev server: http://127.0.0.1:5173 (already running from this repo; if down: `cd /home/claude/mini-royal && (npx vite --port 5173 --strictPort > /tmp/vite.log 2>&1 &)`). Never start a second one on 5173.
- World preview: /previews/world.html?view=<region>&x=&z=&h=&pitch=&yaw=&q=low|medium|high (logs `renderer.info … calls= triangles=`).
- Fixed before/after camera set: `node tools/envshots.mjs <tag> [q]` (env `ONLY=name1,name2` to limit) → shots/env/<tag>/*.png + perf json. Baseline is shots/env/before/ (+ before-medium, before-low). Use your own tag (e.g. kit-r1) — never overwrite `before*`.
- Single shot: `node tools/shot.mjs <url> <out.png> [w] [h] [waitMs]`. Read PNGs to look at them.
- `npx tsc -p .` must stay clean. Sim regression: `npx tsx tests/sim.test.ts`.
- The machine has 2 CPU cores shared by 4 agents and renders with software WebGL: keep screenshots ≤1280x720 and few at a time.
- Assets: CC0 only. CC0 KayKit City Builder Bits (cars: car_sedan, car_taxi, car_hatchback, car_stationwagon; plus dumpster, bench, streetlight, trash, firehydrant, trafficlight, watertower, box_A/B, bush…) are at /home/claude/vendor/KayKit-City-Builder-Bits-1.0/addons/kaykit_city_builder_bits/Assets/gltf/ ; Prototype Bits at /home/claude/vendor/KayKit-Prototype-Bits-1.0/. Copy what you use into public/assets/props/ (.gltf + .bin + textures) and list each in your report for ASSETS.md. Network: npm + GitHub only.

## Performance
Instancing / merged static meshes / shared materials; selective shadow casting (small props: no castShadow); distance culling for decor; 'low' must drop decor but keep every collider-backed prop visible. Report draw calls + triangles for your views vs the baseline numbers in shots/env/before*/perf-*.json.

## Honesty
Run it before claiming it. Real numbers only. Name placeholders as placeholders.

## Final report (under 300 words)
What changed (files), screenshots, measured numbers vs baseline, known gaps, Requests, new assets + licenses.
