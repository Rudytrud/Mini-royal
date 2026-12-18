# Zero Sum multiplayer

The Worker routes public matchmaking and private invites to one SQLite-backed
`ArenaRoom` Durable Object per room ID. The object accepts standard WebSockets
and runs the shared simulation at 20 Hz while any socket is attached. The
first private connection sets the map. The first player to send hello owns
the room and can change its map in the lobby. SQLite storage retains the map.
Live matches, owner identity and reconnect tokens stay in memory and can be
lost on eviction or redeployment.

## Build and test

From the repository root with Node 24 and the existing dependencies installed, run

```sh
npx tsc --noEmit -p server
npm run test:mp
npm run build:server
```

The tests step the actual simulation with fake sockets and verify shared
compressed frames, reconnects, admission, input routing, locked modes and
Worker routing. The build writes a minified ES module and initial upload
metadata to `server/dist/`. The upload metadata declares the first SQLite
migration. For updates to an existing deployment, use Wrangler to track
migration history.

## Run and deploy

Use an installed Wrangler CLI with a Cloudflare account that supports SQLite
Durable Objects. No Cloudflare credentials belong in the browser.

```sh
wrangler dev --config server/wrangler.toml --port 8787
# In another terminal
VITE_MP_URL=ws://127.0.0.1:8787 npx vite
node tools/mp-live-test.mjs http://127.0.0.1:8787
```

Open `http://127.0.0.1:5173/play.html`. Create a private room and copy its
invite to another browser session. Both players press Play during the
15-second lobby. A late player watches until the next match.

To deploy, authenticate Wrangler and run

```sh
wrangler deploy --config server/wrangler.toml
node tools/mp-live-test.mjs https://zerosum-mp.rudytrud-hive.workers.dev
```

Substitute the actual Worker URL if it differs. Set `VITE_MP_URL` to the
corresponding `wss://` origin before building the frontend. Browser origins
are limited to overrun.live, www.overrun.live, zerosum.fun, www.zerosum.fun, Vercel preview subdomains and
loopback development hosts. The live check opens a new room with two clients,
checks the jump in matching snapshots, disconnects one client until AI takes
over and verifies token recovery. Its JSON report measures deployment frames
and round-trip ping. A failed check exits with code 1.
