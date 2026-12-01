# MINI ROYALE — Complete Game Development Brief

Act as a senior multiplayer game developer, experienced Three.js engineer, technical game designer, 3D environment artist, character designer, UI/UX designer, Solana developer and creative director.

Your objective is to develop a fully functional, visually impressive, browser-based multiplayer battle royale game called **Mini Royale**.

The game combines accessible battle royale gameplay, original Fortnite-inspired characters, cinematic miniature environments, autonomous fighter intelligence and continuous livestream entertainment.

This must be a real playable game, not a promotional landing page, animated mockup or simulated demonstration.

## 1. Product identity

**Working name:** Mini Royale

**Tagline:** Play it. Watch it. Survive it.

**Primary selling point:** A battle royale that never stops.

Mini Royale is a continuous battle royale game where human players and autonomous AI-controlled fighters compete on the same island.

Unlike traditional multiplayer games, Mini Royale never requires a full human lobby to begin a match.

Autonomous fighters automatically occupy available positions, allowing matches to continue around the clock, even when no human players are connected.

Players can manually control their fighters, allow AI to control them or switch between both modes during a match.

The experience must be equally entertaining to play and watch.

Mini Royale will eventually be associated with a Solana ecosystem token, but the game must provide genuine entertainment independently of token ownership.

## 2. Supplied visual references

Six custom visual reference images accompany this development brief:

1. Original six-character roster.
2. Main menu and character selection.
3. Mobile gameplay interface.
4. Complete island map concept.
5. Branding and visual identity.
6. Overall game design presentation.

Study every supplied image before beginning implementation.

These images establish the intended visual quality, character direction, environmental composition, branding and interface design.

Do not treat them as generic inspiration that can be ignored.

However, the written requirements in this brief take precedence over any conflicting details illustrated in the images.

Specifically:

- Actual gameplay must use an angled top-down camera, not an over-the-shoulder camera.
- Do not implement parachute deployment.
- Do not implement vehicles in the MVP.
- Do not implement construction mechanics.
- Do not implement battle passes.
- Do not implement premium currency balances.
- Do not implement paid combat advantages.
- Do not display fabricated live activity or player statistics.
- Simplify the HUD compared with the illustrated mobile reference.

The supplied images are concept artwork, not functional 3D assets.

Do not simply display these images and pretend the game has been implemented.

## 3. Creative direction

The visual identity should combine:

- Fortnite-inspired original character design.
- Cinematic, semi-realistic miniature environments.
- Premium tactical game presentation.
- Accessible arcade-style gameplay.
- Professional mobile game interfaces.

The environment should resemble a beautifully constructed miniature battlefield diorama.

Characters should have slightly exaggerated proportions, distinctive outfits, expressive faces and recognizable silhouettes.

Maintain a consistent visual style throughout the game.

Use original or appropriately licensed assets. Do not extract or copy Fortnite character models, maps, weapons, animations, logos or other proprietary game assets.

The game must have its own recognizable identity.

### Visual quality requirements

Prioritize:

- Detailed environmental geometry.
- High-quality textures.
- Realistic terrain materials.
- Natural vegetation.
- Detailed miniature buildings.
- Physically believable lighting.
- Dynamic shadows where performance permits.
- Atmospheric depth.
- Smooth character animations.
- Readable combat effects.
- Consistent world scale.
- Cinematic camera movement.

Avoid:

- Primitive cubes representing buildings.
- Capsule-shaped characters.
- Floating geometric objects.
- Flat empty terrain.
- Low-effort procedural environments.
- Generic AI-generated dashboard interfaces.
- Excessive neon effects.
- Cartoonish environments.
- Unnecessary glassmorphism.
- Cluttered notifications.
- Oversized mobile controls.
- Generic SaaS-style landing pages.

The game should look like an actual commercial game, not a technical prototype.

## 4. Core MVP specifications

- Game type: Free-for-all battle royale.
- Match size: 32 fighters.
- Target match duration: Approximately five minutes.
- Deployment: Randomized balanced ground spawning.
- Camera: Angled top-down 3D.
- Environment: Cinematic semi-realistic miniature island.
- Characters: Original stylized fighters.
- Combat: Fast-paced tactical hybrid.
- Multiplayer: Human players and autonomous AI fighters.
- Control modes: Manual, autonomous and hybrid.
- Vehicles: Excluded from MVP.
- Construction: Excluded.
- Respawning: Next match only.
- Platforms: Mobile and desktop browsers.
- Availability: Continuous 24/7 matches.
- Livestream: Dedicated spectator and broadcast mode.
- Progression: Persistent fighter statistics.
- Token utility: Optional cosmetic customization.

Keep the MVP focused.

Do not add unrelated features that delay the launch.

## 5. Game architecture

Develop the game using a production-oriented browser game architecture.

Recommended technologies:

- Next.js and TypeScript for the website and application shell.
- Three.js or React Three Fiber for 3D rendering.
- A dedicated game simulation layer.
- Rapier or another suitable lightweight physics solution.
- Colyseus or an equivalent authoritative multiplayer framework.
- WebSocket-based real-time communication.
- Node.js for the persistent game server.
- PostgreSQL or Supabase for persistent data.
- Redis only if required for matchmaking, coordination or scaling.
- GLB/glTF for optimized 3D assets.
- Solana wallet adapter for optional wallet functionality.
- Docker for persistent server deployment.
- Vercel-compatible frontend deployment.

Evaluate the technical suitability of these tools before committing to them.

Do not force React to manage every per-frame game state update.

Keep rendering, simulation, networking and interface state appropriately separated.

### Architectural separation

Create independent modules for:

- Game rendering.
- World generation and loading.
- Character controllers.
- Combat simulation.
- Weapon management.
- Inventory.
- Autonomous fighter AI.
- Physics and collision.
- Navigation and pathfinding.
- Match management.
- Multiplayer synchronization.
- Spectator camera.
- Player profiles.
- Statistics and leaderboards.
- Cosmetic customization.
- Wallet integration.
- Broadcast mode.
- Audio management.
- Performance monitoring.

Use clear interfaces and typed data structures.

Avoid creating one enormous monolithic game component.

## 6. Authoritative multiplayer server

The game must be designed for genuine online multiplayer from the beginning.

Use a persistent authoritative server to manage:

- Fighter positions.
- Movement validation.
- Combat outcomes.
- Health and armor.
- Ammunition.
- Loot availability.
- Inventory changes.
- Survival zone.
- Eliminations.
- AI decisions.
- Match timers.
- Winner determination.
- Match results.

Clients submit player inputs rather than authoritative combat outcomes.

Never trust the browser to determine damage, ammunition balances, player health or victory.

Implement:

- Server-side simulation.
- Client-side movement prediction where appropriate.
- Server reconciliation.
- Remote player interpolation.
- Input sequencing.
- Latency compensation appropriate to the combat model.
- Network bandwidth management.
- Reconnection handling.
- Input validation.
- Basic anti-cheat protections.

Use an initial configurable server simulation rate, such as 20 ticks per second, and benchmark it before finalizing.

Rendering should remain independent of the server tick rate.

Do not run the persistent multiplayer server exclusively through short-lived serverless functions.

## 7. Continuous matchmaking system

Create a continuous match scheduler.

Every match contains 32 fighters.

Example:

- 0 humans and 32 AI fighters.
- 5 humans and 27 AI fighters.
- 16 humans and 16 AI fighters.
- 32 humans and 0 AI fighters.

Human-controlled and autonomous player-owned fighters both occupy match positions.

Unoccupied positions are filled by server-controlled AI fighters.

Clearly identify human-controlled fighters and autonomous fighters where appropriate.

Do not fabricate human player counts.

### Match lifecycle

Implement the following state machine:

1. Waiting lobby.
2. Match preparation.
3. Ground deployment.
4. Active battle.
5. Final survival zone.
6. Match completion.
7. Results presentation.
8. Next lobby.

Use a short initial lobby period of approximately 15 seconds.

Matches should target approximately five minutes, although they may end earlier if only one fighter remains.

Implement a deterministic end-of-match resolution rule to prevent matches from running indefinitely.

### Joining matches

Players arriving during an active match can:

- Watch the current match.
- Create or customize their fighter.
- Configure their preferred AI behavior.
- Queue for the next match.

Do not spawn new human players into an ongoing match in a way that creates unfair advantages.

### Continuous operation

The primary public arena should continue operating when no human players are connected.

The server must automatically start subsequent matches.

Implement recovery after server restarts.

Do not make the continuous arena dependent on an open browser tab.

## 8. Island environment

Build one cohesive, seamless miniature island.

The island should be large enough to support 32 fighters but compact enough to produce frequent encounters within a five-minute match.

Use the supplied island map as the primary environmental reference.

### Core locations

**Coastal Town**

A detailed coastal settlement featuring:

- Small residential buildings.
- Narrow streets.
- Stone walls.
- Courtyards.
- Alleys.
- Accessible interiors.
- Environmental cover.

**Military Base**

A compact military installation featuring:

- Barracks.
- Storage structures.
- Watchtowers.
- Equipment crates.
- Open compounds.
- Higher-value loot opportunities.

**Woodlands**

A forested area featuring:

- Trees.
- Rocks.
- Natural paths.
- Uneven terrain.
- Concealment and cover.

**Industrial District**

An industrial area featuring:

- Warehouses.
- Storage containers.
- Industrial equipment.
- Loading areas.
- Metal structures.

**Farmland**

An open rural area featuring:

- Barns.
- Fields.
- Fences.
- Farm buildings.
- Natural terrain variation.

**Central Bridge**

A crossing connecting major island regions.

Create alternate traversable routes where necessary to prevent a single location from completely blocking movement.

**Harbor**

A coastal industrial area featuring:

- Shipping containers.
- Dock structures.
- Cranes.
- Storage buildings.
- Maritime scenery.

Optional environmental landmarks may include Radar Peak, a quarry and a small river settlement if they fit the performance and development budget.

### Environmental requirements

Include:

- Connected roads.
- Rivers and coastlines.
- Bridges.
- Grass and dirt terrain.
- Trees and vegetation.
- Rocky areas.
- Elevation variation.
- Natural environmental boundaries.
- Detailed environmental props.
- Appropriate collision geometry.

The island must feel designed rather than randomly populated.

Create a clear visual distinction between each region.

### Building interiors

Selected buildings must be genuinely accessible.

Implement appropriate entrances, collision and loot placement.

Use roof fading, roof removal or camera occlusion handling when players enter buildings.

Avoid situations where the angled camera prevents players from seeing their own fighter.

Not every decorative building needs a fully modeled interior.

Prioritize a smaller number of polished accessible buildings over hundreds of inaccessible structures.

### Performance

Use:

- Instanced vegetation and repeated props.
- Mesh batching.
- Level-of-detail systems.
- Frustum culling.
- Simplified collision meshes.
- Compressed textures.
- Optimized materials.
- Shared texture atlases where practical.
- Baked lighting where appropriate.

Do not sacrifice gameplay responsiveness for unnecessary environmental detail.

## 9. Camera system

The gameplay camera is a critical design requirement.

Use a fixed angled top-down perspective.

The camera should provide enough elevation to clearly display:

- The player's fighter.
- Nearby opponents.
- Environmental cover.
- Accessible paths.
- Loot.
- The survival zone.

The camera should resemble a premium miniature tactical battle royale game.

Do not implement a traditional first-person or over-the-shoulder shooter camera.

Use an initial downward camera angle of approximately 45–60 degrees as a configurable development starting point.

Implement:

- Smooth player tracking.
- Limited zoom adjustment.
- Camera collision or occlusion handling.
- Smooth transitions between manual and autonomous modes.
- Cinematic spectator transitions.
- Responsive camera framing for different screen sizes.

The camera must remain stable during combat.

Avoid excessive screen shake, sudden rotations or disorienting camera movements.

## 10. Character design

Create six original playable fighters based on the supplied character reference sheet.

### Ranger

A confident tactical adventurer.

Visual identity:

- Olive and neutral tactical clothing.
- Utility equipment.
- Athletic stylized proportions.
- Distinctive hair and facial features.

### Rogue

A modern urban streetwear fighter.

Visual identity:

- Purple and black accents.
- Distinctive streetwear.
- Expressive appearance.
- Lightweight tactical accessories.

### Cluck

A humorous fighter wearing an exaggerated chicken-themed costume.

Visual identity:

- Yellow feather-inspired outfit.
- Distinctive chicken hood.
- Tactical accessories integrated into the costume.
- Playful personality.

### Phantom

A futuristic armored mercenary.

Visual identity:

- Black and orange armor.
- Distinctive helmet.
- Clean futuristic design.
- Strong silhouette.

### Boss

A sharply dressed businessman turned battle royale fighter.

Visual identity:

- Dark business suit.
- Sunglasses.
- Distinctive tie.
- Confident posture.

### Hopper

A playful frog-themed fighter.

Visual identity:

- Green hoodie or mascot-inspired outfit.
- Distinctive frog-themed headwear.
- Modern sneakers.
- Humorous personality.

### Character consistency

All six fighters must:

- Use compatible character rigs where practical.
- Share consistent world scale.
- Use compatible collision capsules.
- Have equivalent base combat statistics.
- Support the same core animation system.
- Remain recognizable from the angled gameplay camera.

Character selection must not provide inherent combat advantages.

The character's appearance and autonomous combat personality are independent systems.

### Character animations

Implement:

- Idle.
- Walking.
- Running.
- Strafing.
- Turning.
- Aiming.
- Shooting.
- Reloading.
- Dodging.
- Collecting equipment.
- Taking damage.
- Healing.
- Elimination.
- Victory.

Use animation blending and appropriate state transitions.

Avoid sliding characters, rigid movement, broken weapon attachments and unrealistic animation snapping.

Use professionally created original or licensed rigged character assets.

If the required models are unavailable, identify the exact asset requirements and licensing considerations.

Do not pretend that concept images are rigged 3D character models.

## 11. Character customization

Allow players to select and customize their fighter before entering a match.

Initial customization options may include:

- Character model.
- Outfit color variations.
- Headwear.
- Backpack.
- Cosmetic weapon appearance.
- Player display name.
- Autonomous combat personality.

Keep the customization interface simple and visually polished.

Provide a real-time rotating character preview where practical.

Save selected configurations to the player's profile.

Cosmetic changes must not alter:

- Movement speed.
- Damage.
- Health.
- Hitbox size.
- Armor.
- Accuracy.
- Winning probability through hidden statistical advantages.

## 12. Manual control mode

Allow human players to directly control their fighters.

### Desktop controls

Recommended initial bindings:

- WASD: Movement.
- Mouse: Aim.
- Left mouse button: Shoot.
- R: Reload.
- Space: Dodge.
- E: Interact.
- Number keys: Weapon switching.
- Q: Use selected healing item.
- Tab: Map.
- Escape: Settings or pause interface.

Opening a menu must not pause the shared multiplayer match.

Allow players to configure important control bindings where practical.

### Mobile controls

Design the mobile experience as a primary platform, not an afterthought.

Implement:

- Transparent virtual movement joystick.
- Assisted manual aiming.
- Shoot button.
- Dodge button.
- Contextual reload button.
- Weapon selection.
- Healing item selection.
- AI takeover toggle.
- Automatic collection of basic compatible supplies.

Use a minimal control layout.

Avoid filling the screen with unnecessary buttons.

Controls must respond immediately to touch.

Support landscape gameplay and safe-area insets.

Prevent unwanted browser scrolling, selection and zooming during active gameplay.

Provide adjustable control sensitivity and aim-assistance settings.

Aim assistance must remain within reasonable competitive limits.

## 13. Autonomous control mode

Every fighter must be capable of competing independently without continuous human input.

Implement genuine behavioral AI.

Do not use random movement as a substitute for intelligent gameplay.

Use a combination of:

- Finite state machines.
- Behavior trees.
- Utility-based decision-making.
- Navigation meshes or appropriate pathfinding.
- Local obstacle avoidance.
- Threat evaluation.
- Environmental awareness.

Do not use continuous LLM API calls to control individual fighters.

The autonomous system must operate efficiently enough to support all 32 fighters.

### AI capabilities

Autonomous fighters must be able to:

- Explore the island.
- Navigate roads and buildings.
- Avoid environmental obstacles.
- Locate available loot.
- Evaluate equipment.
- Collect weapons and supplies.
- Detect opponents.
- Select appropriate engagements.
- Aim and shoot.
- Reload.
- Seek environmental cover.
- Retreat when appropriate.
- Heal when appropriate.
- Move toward the safe zone.
- Avoid remaining outside the survival zone.
- Adapt to nearby threats.
- Participate in final-circle combat.

AI fighters must follow the same movement, combat, inventory and survival rules as human players.

They must not have unlimited ammunition, perfect accuracy, hidden health bonuses or access to information unavailable under their configured perception rules.

## 14. Autonomous personalities

Allow players to select one of six behavioral profiles.

### Aggressive

Prioritizes combat opportunities and actively seeks opponents.

### Tactical

Prioritizes positioning, environmental cover and favorable engagements.

### Survivor

Prioritizes remaining alive, avoiding unnecessary fights and reaching the safe zone.

### Opportunist

Prioritizes favorable encounters and nearby weakened opponents.

### Scavenger

Prioritizes collecting weapons, armor and useful supplies.

### Balanced

Adapts between combat, exploration, survival and equipment collection.

Implement these personalities through configurable decision weights.

Personalities should create observable differences in behavior without granting unfair statistical bonuses.

Add controlled reaction delays, imperfect accuracy and varied decisions to prevent robotic behavior.

Use deterministic seeded randomness where appropriate for debugging and match replay analysis.

## 15. Hybrid control mode

Hybrid control is a central feature of Mini Royale.

Players must be able to switch between manual and autonomous control during an active match.

Provide a clearly visible but unobtrusive AI takeover toggle.

### Manual to autonomous

When enabled:

- The server stops accepting ordinary manual movement commands for that fighter.
- AI assumes control of the existing fighter.
- Position, health, inventory and ammunition remain unchanged.
- The fighter continues participating normally.

### Autonomous to manual

When disabled:

- AI relinquishes control.
- The authenticated player resumes control of the same fighter.
- No equipment, health or positional reset occurs.

### Disconnect handling

If a player disconnects:

- AI automatically assumes control after a short configurable timeout.
- The fighter remains in the match.
- The player may reconnect and reclaim control if the fighter is still alive.

If the fighter has been eliminated, the player enters spectator mode.

Implement server-side ownership validation and rate limits for control-mode switching.

Prevent simultaneous manual and AI control.

## 16. Ground deployment

Do not implement parachutes, aircraft or aerial deployment.

At the beginning of each match, distribute fighters across balanced ground spawn locations.

Create more valid spawn locations than the maximum number of fighters.

Validate:

- Minimum separation between fighters.
- Navigable terrain.
- No overlapping collision.
- No spawning inside inaccessible structures.
- Reasonable access to initial equipment.
- Appropriate distribution across the island.

Randomize spawn assignments between matches.

All fighters should begin with equivalent basic equipment.

A basic pistol and limited ammunition are reasonable initial development defaults.

Keep spawn protection minimal and configurable.

Prevent players from exploiting spawn protection to attack others unfairly.

## 17. Combat system

Implement the agreed hybrid combat model.

Combat should be fast and accessible while rewarding positioning, equipment selection and timing.

Avoid excessively realistic or complicated military simulation mechanics.

### Core combat

Implement:

- Health.
- Armor.
- Weapon damage.
- Weapon range.
- Fire rate.
- Ammunition.
- Reloading.
- Accuracy.
- Weapon switching.
- Environmental cover.
- Dodging.
- Healing.
- Elimination.

Use server-authoritative combat resolution.

Maintain clear visual feedback for:

- Shots.
- Successful hits.
- Armor damage.
- Health damage.
- Reloading.
- Empty ammunition.
- Eliminations.

Keep violence stylized and non-graphic.

Do not include gore.

### Weapon categories

Initial weapons:

- Pistol.
- SMG.
- Shotgun.
- Assault rifle.

Each category should have a distinct gameplay role.

Keep all combat parameters configurable through centralized game balance data.

Do not hardcode balance values throughout unrelated components.

### Combat balancing

Use moderate health and armor values.

Initial suggested defaults:

- Maximum health: 100.
- Maximum armor: 50.

Tune weapon damage, accuracy, fire rate and reload duration through actual gameplay testing.

The objective is to avoid both instant unavoidable eliminations and excessively long engagements.

## 18. Loot and rarity system

Implement five equipment rarity tiers.

- Common: Gray.
- Uncommon: Green.
- Rare: Blue.
- Epic: Purple.
- Legendary: Gold.

Weapons of higher rarity may offer balanced improvements to selected attributes.

Do not make Legendary weapons overwhelmingly powerful.

Every player must retain a reasonable opportunity to win through gameplay.

### Loot categories

- Weapons.
- Ammunition.
- Armor.
- Health kits.
- Shield items.

### Loot placement

Place loot throughout:

- Accessible buildings.
- Warehouses.
- Military compounds.
- Harbor storage areas.
- Outdoor locations.
- Loot crates.

Use randomized but balanced loot generation.

Ensure reasonable equipment availability across spawn regions.

Prevent all valuable equipment from consistently appearing in one location.

### Loot presentation

Use:

- Recognizable item models.
- Restrained rarity-colored outlines or glows.
- Contextual item labels.
- Clear pickup feedback.
- Compact inventory indicators.

Do not create oversized floating labels that clutter the battlefield.

## 19. Inventory system

Keep inventory simple.

Suggested initial inventory:

- Two weapon slots.
- One healing item slot.
- One shield item slot.
- Shared ammunition tracking by supported weapon category.

Allow players to switch weapons quickly.

Automatically collect compatible ammunition and basic supplies when appropriate.

Require clear confirmation when replacing an equipped weapon with another weapon.

AI fighters must evaluate available weapons and equipment using the same inventory restrictions.

Avoid complex inventory grids, weight systems, crafting and equipment management.

## 20. Survival zone

Implement a progressively shrinking survival zone.

The zone forces fighters into increasingly concentrated areas.

### Visual presentation

Use a clearly visible atmospheric boundary.

The boundary should be recognizable from the angled gameplay camera and minimap.

Use orange or red energy effects consistent with the cinematic environmental style.

Avoid excessively bright effects that obscure combat.

### Mechanics

Implement:

- Initial safe zone.
- Scheduled shrink phases.
- Safe-zone warnings.
- Visible next-zone indicators.
- Damage outside the active safe zone.
- Increasing pressure toward the end of the match.

Generate valid safe-zone centers within playable terrain.

Prevent final circles from consistently ending in inaccessible areas or open water.

AI fighters must understand the current and upcoming safe zones.

### Proposed match pacing

- First minute: Exploration and equipment collection.
- Minutes one through three: Increasing combat and zone pressure.
- Minutes three through five: Final survival engagements.

These are development targets and should be adjusted through testing.

## 21. Main menu

Use the supplied main menu image as the visual direction.

The main menu should immediately communicate that Mini Royale is a premium playable game.

Create a cinematic island backdrop with a prominently displayed selected fighter.

Include:

- Mini Royale logo.
- Play.
- My Fighter.
- Watch Live.
- Leaderboard.
- Settings.
- Optional wallet connection.
- Genuine match availability.

The Play button should be the most prominent interface element.

Do not require users to connect a wallet before trying the game.

Allow guest gameplay.

Use account or wallet authentication for persistent profile features where appropriate.

Do not create a long marketing page that users must navigate before playing.

### Game information

Display concise information:

- 32 fighters.
- Approximately five-minute matches.
- Human and AI opponents.
- Continuous battles.

Use actual server status and match information when displaying live indicators.

## 22. Lobby interface

Create a polished pre-match lobby.

Allow players to:

- Select their fighter.
- Choose manual or autonomous control.
- Select an AI personality.
- Review their cosmetic configuration.
- Enter the next match.

Display:

- Countdown until the next match.
- Confirmed human participant count.
- AI-filled positions.
- Selected fighter.
- Selected control mode.

Keep the lobby simple.

Do not create unnecessary matchmaking menus or game mode selections.

The initial release contains one free-for-all battle royale mode.

## 23. Gameplay HUD

Create a professional, minimal interface.

Include:

- Remaining fighter count.
- Player elimination count.
- Health bar.
- Armor bar.
- Current weapon.
- Ammunition.
- Compact inventory.
- Survival zone countdown.
- Minimap.
- Compact elimination feed.
- Manual/AI control indicator.
- Settings access.

### Visual design

Use:

- Dark translucent interface surfaces.
- White typography.
- Gold brand accents.
- Recognizable item rarity colors.
- Clear health and armor indicators.
- Compact icons.
- Consistent spacing.

Avoid large decorative panels.

The game environment must occupy most of the screen.

Keep elimination notifications brief and unobtrusive.

Do not allow notifications to stack across the entire interface.

### Minimap

Display:

- Player position.
- Current survival zone.
- Upcoming survival zone.
- Major environmental landmarks.
- Appropriate navigation information.

Do not reveal hidden opponents to active players.

Spectator mode may display additional information.

## 24. Spectator mode

Eliminated players and visitors must be able to watch ongoing matches.

Implement:

- Automatic camera tracking.
- Manual fighter selection.
- Smooth camera transitions.
- Remaining fighter count.
- Match timer.
- Fighter health and armor where appropriate.
- Live elimination feed.
- Current survival zone.
- Winner announcement.

Allow spectators to switch between fighters.

Prevent spectators from submitting combat inputs.

Keep spectator information separate from active-player information to reduce unfair advantages.

## 25. Automated broadcast mode

Create a dedicated livestream interface designed for continuous broadcasting.

Suggested route:

/broadcast

The broadcast mode must operate without requiring someone to manually control the camera.

Implement an automated spectator director that identifies interesting gameplay events.

Prioritize:

- Active engagements.
- Nearby competing fighters.
- Significant eliminations.
- High-action areas.
- Final-circle encounters.
- Match winners.

Use smooth cinematic transitions.

Avoid switching cameras every few seconds without reason.

Implement a configurable minimum camera hold duration and event-priority system.

### Broadcast overlay

Display:

- Mini Royale branding.
- Genuine live status.
- Match number.
- Remaining fighters.
- Match timer.
- Compact elimination feed.
- Featured fighter.
- Winner announcement.

The broadcast view must exclude mobile touch controls and unnecessary menus.

Design it for 16:9 capture.

Provide a fullscreen mode.

### Livestream integration

Make the broadcast page compatible with browser capture or OBS-based streaming workflows.

Investigate current authorized Pump.fun livestream capabilities before attempting direct integration.

Do not claim automatic Pump.fun streaming is functional unless it has been verified.

Do not expose stream credentials in client-side code.

The game server should continue running independently of the broadcast browser.

## 26. Match results

At the end of each match, present a cinematic winner announcement.

Display:

- Winning fighter.
- Fighter appearance.
- Player display name.
- Human or autonomous control designation.
- Eliminations.
- Survival duration.
- Match placement.

Allow players to view their individual results.

Automatically transition toward the next match.

Provide an optional shareable match-result image.

Do not fabricate match results.

## 27. Persistent player profiles

Implement persistent fighter profiles.

Store:

- Unique player identifier.
- Display name.
- Selected fighter.
- Cosmetic configuration.
- Preferred AI personality.
- Preferred control mode.
- Total matches.
- Wins.
- Eliminations.
- Total survival time.
- Average placement.
- Recent match history.

Where appropriate, separately track manual and autonomous performance.

Do not count generic server-controlled filler bots as real registered players.

Use validated server-generated match results as the authoritative source of statistics.

Allow guests to play without authentication.

Explain that persistent cross-device profiles require an appropriate account or wallet connection.

## 28. Leaderboards

Implement a global leaderboard.

Potential ranking categories:

- Total wins.
- Total eliminations.
- Average placement.
- Win rate.
- Longest survival.
- Autonomous fighter performance.

Apply minimum participation requirements where appropriate.

Separate human-controlled and autonomous statistics when necessary for fair comparison.

Prevent duplicate result submissions.

Do not populate the production leaderboard with fictional players.

Use clear empty states before genuine results exist.

## 29. Solana integration

Mini Royale will eventually have its own Solana ecosystem token.

The game must remain playable without purchasing or holding the token.

Implement optional wallet connectivity.

Support compatible Solana wallets such as Phantom and Solflare where available.

Prepare modular token-gated cosmetic functionality.

Potential token utility:

- Exclusive fighter skins.
- Outfit variations.
- Backpack cosmetics.
- Weapon appearance variations.
- Elimination effects.
- Victory animations.
- Additional saved fighter profiles.

Token ownership must never provide:

- Additional damage.
- Increased health.
- Faster movement.
- Improved accuracy.
- Superior starting weapons.
- Better loot probability.
- Preferential combat outcomes.

Do not implement wagering, paid random loot boxes, gambling or financial rewards in the MVP.

### Token verification

Implement a configurable ecosystem token mint address.

Do not hardcode a fictional production contract address.

Verify token ownership through supported Solana RPC or indexed blockchain providers.

Cache verification results appropriately.

Use wallet-signature authentication with nonce and replay protection for protected account actions.

Never request private keys or seed phrases.

Never custody user funds.

Do not automatically initiate financial transactions.

### Website token information

Provide a compact optional token information section containing:

- Verified contract address.
- Copy contract address.
- Supported chart link.
- Official social links.

Only display these fields when configured.

Do not allow cryptocurrency information to dominate the actual gameplay experience.

## 30. Branding

Use the supplied Mini Royale branding reference as the starting point.

### Logo

Create a distinctive original Mini Royale wordmark with a simple crown-inspired emblem.

The logo should work across:

- Main menu.
- Website navigation.
- Game loading screen.
- Broadcast overlay.
- X profile.
- X banner.
- Token image.
- Favicon.

Use a clean scalable vector recreation of the approved logo direction.

Avoid excessive gradients and complicated decorative outlines in small-scale applications.

### Color palette

Suggested starting palette:

- Primary gold: #FFC107.
- Deep navy: #0F172A.
- Secondary blue: #1E3A8A.
- Highlight cyan: #22D3EE.
- Success green: #10B981.
- Alert red: #EF4444.
- Epic purple: #A855F7.
- Neutral text: #E2E8F0.

Use gold as the primary brand accent.

Keep the interface restrained and professional.

### Typography

Use a bold condensed display typeface for game titles and major headings.

Use a clean contemporary sans-serif for interface text.

Prioritize readability on mobile devices.

Do not overuse uppercase text or decorative typography.

## 31. Motion design

The entire experience should feel polished and responsive.

Implement:

- Cinematic loading transitions.
- Smooth main menu camera movement.
- Character selection transitions.
- Natural character idle animations.
- Responsive button feedback.
- Smooth match deployment.
- Weapon pickup effects.
- Subtle combat feedback.
- Survival zone transitions.
- Cinematic winner announcements.
- Smooth spectator camera movement.

Avoid excessive animations that delay access to gameplay.

Do not force users to repeatedly watch long cinematic sequences between matches.

## 32. Audio design

Implement a coherent game audio system.

Include:

- Subtle main menu music.
- Environmental ambience.
- Footsteps.
- Weapon firing.
- Reloading.
- Equipment pickups.
- Damage feedback.
- Survival zone warnings.
- Elimination feedback.
- Victory sound.
- Interface interactions.

Use original or appropriately licensed audio assets.

Implement spatial audio where appropriate.

Allow independent volume adjustment for:

- Master volume.
- Music.
- Sound effects.
- Interface sounds.

Respect browser audio autoplay restrictions.

Do not use copyrighted Fortnite audio or music.

## 33. Mobile optimization

Mobile performance is a major priority.

The game must be usable on modern iPhone and Android devices through their browsers.

Test Safari and Chrome where available.

Implement adaptive graphics settings.

### Graphics presets

**Low**

- Reduced shadow quality.
- Reduced vegetation density.
- Lower render resolution.
- Simplified effects.
- Reduced texture requirements.

**Medium**

- Balanced visual quality and performance.

**High**

- Improved shadows.
- Higher-quality textures.
- Increased environmental detail.
- Enhanced atmospheric effects.

Target stable, responsive gameplay rather than unrealistic universal performance guarantees.

Aim for approximately 30 FPS or better on supported mobile hardware and 60 FPS on capable desktop devices, subject to actual testing.

Use adaptive resolution scaling when necessary.

Avoid:

- Excessive draw calls.
- Uncompressed large textures.
- Unnecessary post-processing.
- Rendering hidden objects.
- Excessive physics calculations.
- Updating every UI component every frame.
- Unbounded particle effects.

Pause or reduce nonessential client rendering when the browser is backgrounded.

The authoritative game server must continue running.

## 34. Asset production pipeline

The supplied artwork defines the visual target but does not provide production-ready game assets.

Create a documented asset pipeline.

Required asset categories:

- Terrain meshes.
- Building kits.
- Accessible building interiors.
- Roads and bridges.
- Trees and vegetation.
- Rocks and environmental props.
- Harbor equipment.
- Military structures.
- Six rigged fighter models.
- Character animations.
- Weapon models.
- Loot models.
- Visual effects.
- Audio assets.
- Interface icons.

Use original or appropriately licensed assets.

Maintain an asset manifest recording:

- Asset name.
- Source.
- License.
- File format.
- Intended usage.
- Optimization status.

Use modular environmental kits to accelerate development.

Prefer a smaller polished environment over a massive unfinished map.

If a high-quality asset requires purchase, external generation or specialist modeling, report the requirement clearly.

Do not silently replace important artwork with low-quality primitives.

Temporary development placeholders may be used to validate systems, but they must be clearly identified and must not be represented as final visual quality.

## 35. Security and reliability

Implement:

- Server-side input validation.
- Rate limiting.
- Authentication.
- Session expiration.
- Wallet ownership verification.
- Replay protection.
- Secure environment variables.
- Restricted administrative endpoints.
- Database access controls.
- Match-result validation.
- Error recovery.
- Structured logging.
- Server health checks.

Protect against:

- Movement speed manipulation.
- Teleportation.
- Impossible firing rates.
- Unauthorized inventory changes.
- Invalid damage submissions.
- Duplicate match results.
- Unauthorized fighter control.
- Malicious player names.
- Excessive connection attempts.

Never expose privileged credentials to the frontend.

Sanitize user-generated display names and profile content.

## 36. Deployment architecture

Use separate frontend and persistent backend deployments.

Suggested infrastructure:

**Frontend**

Vercel-hosted Next.js application.

**Game server**

Persistent Node.js multiplayer server deployed through Docker on a suitable VPS or managed container platform.

**Database**

PostgreSQL or Supabase.

**Asset delivery**

Optimized static hosting or object storage with CDN support.

The backend must remain active around the clock.

Implement:

- Automatic server restart.
- Graceful shutdown.
- Health checks.
- Environment configuration.
- Database migrations.
- Deployment documentation.
- Basic monitoring.

Begin with one continuous public arena.

Design the architecture to support additional arenas later without prematurely introducing complex distributed infrastructure.

Do not deploy to production or incur paid infrastructure costs without the project owner's authorization.

## 37. Development phases

Build in the following order.

### Phase 1 — Technical gameplay foundation

Implement:

- Basic 3D rendering.
- Angled top-down camera.
- Character movement.
- Collision.
- One small playable test environment.
- Weapon firing.
- Damage.
- Health and armor.
- Basic loot.
- One autonomous fighter.

Validate the fundamental gameplay before expanding the project.

### Phase 2 — Complete battle royale simulation

Implement:

- 32 fighters.
- Navigation and pathfinding.
- Autonomous combat.
- AI personalities.
- Loot distribution.
- Ground spawning.
- Survival zone.
- Eliminations.
- Winner determination.
- Continuous match lifecycle.

Verify that complete matches can run without human participation.

### Phase 3 — Online multiplayer and hybrid control

Implement:

- Authoritative multiplayer server.
- Human player connections.
- AI-filled lobbies.
- Manual control.
- Autonomous control.
- Hybrid switching.
- Reconnection.
- Server-side validation.

Verify that multiple real clients can participate in the same match.

### Phase 4 — Production visual environment

Implement:

- Complete island.
- Environmental art.
- Optimized buildings.
- Original fighter models.
- Character animations.
- Weapon assets.
- Cinematic lighting.
- Visual effects.

Visual development and asset acquisition should begin alongside the earlier phases rather than being postponed until the entire simulation is finished.

### Phase 5 — User experience

Implement:

- Main menu.
- Character selection.
- Lobby.
- Mobile controls.
- Gameplay HUD.
- Minimap.
- Settings.
- Audio.
- Match results.

### Phase 6 — Persistent systems and livestream

Implement:

- Player profiles.
- Match history.
- Leaderboards.
- Spectator mode.
- Automated broadcast director.
- Continuous broadcast page.
- Optional wallet integration.
- Configurable token-gated cosmetics.

### Phase 7 — Optimization and quality assurance

Complete:

- Mobile performance testing.
- Multiplayer testing.
- AI behavior testing.
- Match balance.
- Security validation.
- Deployment readiness.
- Documentation.

Do not skip foundational systems to produce attractive screenshots.

Each phase must have verifiable acceptance criteria.

## 38. Required testing

### Gameplay testing

Verify:

- Character movement.
- Collision.
- Weapon firing.
- Damage.
- Armor.
- Reloading.
- Loot collection.
- Inventory.
- Healing.
- Eliminations.
- Ground spawning.
- Survival zone.
- Match completion.

### AI testing

Verify:

- Navigation around obstacles.
- Building entry and exit.
- Equipment collection.
- Combat engagement.
- Reloading.
- Healing.
- Cover behavior.
- Safe-zone movement.
- Distinct personality behavior.
- Final-circle participation.
- Recovery from stuck states.

### Multiplayer testing

Test matches containing:

- 32 AI fighters.
- One human and 31 AI fighters.
- Multiple simultaneous human clients.
- Mixed manual and autonomous fighters.
- Disconnected players.
- Reconnected players.
- Control-mode switching.

Test the full 32-human configuration through appropriate load-testing methods before claiming support.

### Persistence testing

Verify:

- Profile creation.
- Saved customization.
- Match-result persistence.
- Duplicate prevention.
- Leaderboard accuracy.
- Server restart recovery.

### Continuous operation testing

Run repeated automated matches.

Perform an extended server soak test before public launch.

Monitor:

- Memory usage.
- CPU usage.
- Simulation tick stability.
- Network bandwidth.
- AI pathfinding cost.
- Match completion rates.
- Server errors.

Investigate crashes, memory leaks, stalled matches and accumulating state.

### Mobile testing

Verify:

- Touch responsiveness.
- Transparent joystick.
- Aiming.
- Shooting.
- Weapon switching.
- AI takeover.
- Landscape layout.
- Safe-area handling.
- Frame rate.
- Loading times.
- Browser compatibility.

Report the actual devices and browsers tested.

Do not claim universal compatibility based solely on desktop browser emulation.

## 39. MVP exclusions

Do not implement the following in the initial release:

- Drivable vehicles.
- Tanks.
- Helicopters.
- Aircraft.
- Parachute deployment.
- Building construction.
- Crafting.
- Squad battles.
- Duos.
- Multiple maps.
- Pokémon mechanics.
- Creature evolution.
- Battle passes.
- NFT marketplaces.
- Staking.
- Gambling.
- Wagering.
- Cash prizes.
- Paid combat advantages.
- Complex tokenomics.
- Large open-world social systems.

These exclusions are intentional.

Keep the initial release focused on delivering an exceptionally polished core battle royale experience.

## 40. Future expansion

Prepare modular architecture for future improvements without implementing them prematurely.

### Update 1 — Motorized Warfare

Introduce drivable jeeps and pickup trucks.

### Update 2 — Squads

Introduce duo and team-based matches.

### Update 3 — New Territories

Introduce additional playable islands and environments.

### Update 4 — Seasons

Introduce seasonal environments, character cosmetics and limited-time gameplay variations.

The initial architecture should accommodate these features without requiring a complete rewrite.

## 41. Implementation instructions

Before beginning development:

1. Inspect the existing repository if one exists.
2. Study all six supplied visual references.
3. Identify the existing technology stack.
4. Establish the game architecture.
5. Identify production asset requirements.
6. Identify external credentials and infrastructure requirements.
7. Define the implementation phases and acceptance criteria.
8. Identify any genuine technical blockers.

Then begin implementation.

Do not respond with only a proposed architecture or development plan.

Produce working code and progressively validate each subsystem.

Do not repeatedly ask for confirmation about decisions already established in this brief.

Ask for clarification only when a missing decision, credential, asset, authorization or infrastructure requirement genuinely blocks progress.

Do not fabricate successful test results.

Do not claim features are operational when they are only mocked.

Do not replace actual multiplayer with frontend-only simulations and describe them as multiplayer.

Do not display static concept artwork as though it represents real rendered gameplay.

If the full scope cannot be completed within one development session, preserve the working implementation and document the exact next steps.

## 42. Final acceptance criteria

Mini Royale is ready for initial public release only when:

- Players can open the website and enter a genuine playable match.
- Mobile and desktop controls function.
- Matches support 32 total fighter positions.
- AI fills unoccupied positions.
- Autonomous fighters behave intelligently.
- Human players can manually control their fighters.
- Players can switch between manual and autonomous control.
- Disconnected fighters receive AI takeover.
- Combat, loot and inventory function.
- The survival zone functions.
- Winners are determined by the authoritative server.
- New matches begin automatically.
- The island is visually polished.
- The character models are consistent and recognizable.
- The interface is responsive and uncluttered.
- Persistent statistics are accurate.
- Spectator mode works.
- Automated broadcast mode works.
- Security boundaries are implemented.
- Performance has been tested.
- Remaining limitations are documented.

## 43. Final delivery

Provide:

- Complete working source code.
- Repository structure.
- Frontend deployment instructions.
- Persistent game server deployment instructions.
- Docker configuration.
- Database schema and migrations.
- Environment variable template.
- Asset manifest.
- Technical architecture documentation.
- Game balance configuration.
- Test results.
- Actual gameplay screenshots.
- Mobile screenshots.
- Known limitations.
- Remaining external asset requirements.
- Remaining integration requirements.

Clearly distinguish between completed, tested, partially implemented and unavailable functionality.

The final product should feel like a real commercial browser-based battle royale game.

A game that players can enjoy manually.

A game where autonomous fighters compete independently.

A game that remains entertaining to watch around the clock.

A game that never needs to wait for a full human lobby.

**MINI ROYALE**

**Play it. Watch it. Survive it.**