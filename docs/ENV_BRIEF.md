# MINI ROYALE — Environmental Detail and World Enrichment Update

Act as a senior 3D environment artist, level designer, Three.js game developer and game performance optimization specialist.

The current implementation of Mini Royale is a strong foundation. I am satisfied with the overall design, branding, main menu, island layout, camera perspective, character selection and general gameplay presentation.

I do not want a redesign.

For this update, focus exclusively on improving the environmental graphics, filling relatively empty areas of the existing island and making the world feel more detailed, immersive, believable and professionally developed.

## 1. Preserve the existing implementation

Before making changes, inspect the current repository, map geometry, environmental assets, collision system, navigation system, rendering pipeline and autonomous fighter behavior.

Preserve all existing working functionality.

Do not change:

- Existing island layout.
- Existing major buildings and landmarks.
- Road network.
- Rivers and bridges.
- Camera perspective.
- Character models.
- Character customization.
- Main menu.
- Logo and branding.
- Gameplay HUD.
- Combat mechanics.
- Match duration.
- Survival zone mechanics.
- Autonomous fighter personalities.
- Manual and autonomous control systems.
- Spectator functionality.
- Existing multiplayer architecture.

This is an environmental refinement update, not a game redesign.

## 2. Overall environmental direction

The island should feel like a detailed, abandoned battlefield presented as a cinematic miniature 3D world.

Maintain the existing semi-realistic visual direction.

The current environment has a good foundation, but some areas between buildings, roads and major landmarks appear relatively empty.

Introduce carefully placed environmental assets that make these spaces feel intentional.

The environment should resemble a professionally designed battle royale map, with recognizable locations, believable environmental storytelling and meaningful tactical cover.

Avoid randomly scattering objects across the map.

Every object should have a believable reason for being in its location.

## 3. Urban environment improvements

Enhance existing towns, streets, residential areas and courtyards.

Add appropriate combinations of:

- Abandoned parked cars.
- Damaged civilian vehicles.
- Pickup trucks as static scenery.
- Streetlights.
- Traffic signs.
- Road markings.
- Sidewalk details.
- Dumpsters.
- Trash bins.
- Wooden benches.
- Utility poles.
- Electrical boxes.
- Wooden crates.
- Concrete barriers.
- Small garden walls.
- Fences.
- Planters.
- Outdoor furniture.
- Building awnings.
- Air-conditioning units.
- Rooftop vents.
- Water tanks.
- Subtle graffiti.
- Small debris piles.

Improve the areas between existing buildings.

Create believable alleyways, courtyards and roadside spaces.

Use parked vehicles, walls and selected props as functional combat cover where appropriate.

Do not make streets so cluttered that fighters cannot navigate them.

## 4. Military environment improvements

Enhance existing military compounds and tactical locations.

Add:

- Sandbag barricades.
- Static military trucks.
- Static military jeeps.
- Military tents.
- Supply crates.
- Equipment storage containers.
- Watchtowers.
- Concrete defensive barriers.
- Communication antennas.
- Fuel barrels.
- Camouflage netting.
- Fenced storage compounds.
- Abandoned equipment.
- Guard posts.

Arrange these assets into believable military positions and supply areas.

Create additional tactical cover without introducing excessively narrow navigation routes.

Vehicles must remain static environmental props.

Do not implement vehicle driving or vehicle combat.

## 5. Industrial and harbor improvements

Enhance warehouses, industrial compounds, storage areas and waterfront locations.

Add:

- Stacked shipping containers.
- Wooden pallets.
- Cargo crates.
- Industrial barrels.
- Static forklifts.
- Loading platforms.
- Industrial machinery.
- Storage racks.
- Pipes.
- Ventilation equipment.
- Utility sheds.
- Cargo netting.
- Metal fencing.
- Static delivery trucks.
- Dockside equipment.
- Small abandoned boats where appropriate.

Create realistic storage arrangements rather than placing containers randomly.

Use selected container arrangements and industrial equipment to create interesting cover and combat spaces.

Maintain navigable routes through warehouses and industrial yards.

## 6. Woodland improvements

Make forested areas feel more natural and less repetitive.

Introduce multiple variations of:

- Pine trees.
- Deciduous trees.
- Small trees.
- Bushes.
- Ferns.
- Ground vegetation.
- Tall grass.
- Fallen logs.
- Tree stumps.
- Rock formations.
- Small stones.
- Dirt trails.
- Exposed roots.
- Patches of wildflowers where appropriate.

Vary vegetation size, rotation, spacing and coloration.

Create natural clusters rather than evenly spaced trees.

Add small clearings and believable pathways through wooded areas.

Maintain a clear distinction between decorative vegetation and solid physical cover.

Do not make vegetation so dense that fighters become impossible to see from the angled top-down camera.

## 7. Open fields and empty terrain

Identify the largest relatively empty areas of the existing map.

Improve them through a combination of environmental storytelling, terrain variation and tactical cover.

Depending on the location, introduce:

- Hay bales.
- Small agricultural sheds.
- Wooden fences.
- Crop rows.
- Abandoned tractors.
- Static agricultural equipment.
- Small campsites.
- Supply crates.
- Rock clusters.
- Dirt tracks.
- Gravel patches.
- Small storage structures.
- Natural vegetation.
- Low stone walls.
- Abandoned roadside vehicles.

Avoid filling every open space.

Some open fields are necessary for long-range combat, visibility and map variety.

The objective is to eliminate visually unfinished areas without eliminating strategically useful open terrain.

Do not add large new buildings or major landmarks that fundamentally change the existing map.

## 8. Terrain quality

Improve the existing terrain materials and visual transitions.

Introduce greater variation between:

- Grass.
- Dirt.
- Gravel.
- Mud.
- Asphalt.
- Sand.
- Rocky terrain.
- Agricultural soil.

Avoid obvious repetitive texture patterns.

Add subtle natural color variation and worn areas around buildings, roads and frequently traveled paths.

Where practical, use terrain blending to create believable transitions between different surfaces.

Add subtle details such as tire tracks, worn grass and roadside dirt.

Preserve existing terrain elevations and navigation unless a small adjustment is necessary to correct an environmental issue.

## 9. Water and shoreline improvements

Improve the appearance of existing rivers, coastlines and waterfront areas.

Implement performance-conscious water materials featuring:

- Subtle animated ripples.
- Natural color variation.
- Appropriate reflections.
- Shallow-water coloration near shorelines.
- Gentle shoreline foam where appropriate.

Add environmental details such as:

- Shoreline rocks.
- Reeds.
- Small vegetation clusters.
- Wooden docks.
- Abandoned boats.
- Dockside crates.
- Natural sandy or muddy banks.

Maintain existing bridge locations and traversable routes.

Do not introduce new swimming mechanics or water vehicles.

## 10. Building refinement

Retain the existing buildings and architectural style.

Improve selected building exteriors through:

- More detailed wall materials.
- Subtle weathering.
- Roof texture variation.
- Window frames.
- Doors.
- Gutters.
- Drainpipes.
- Exterior lights.
- Air-conditioning units.
- Rooftop equipment.
- Small architectural details.

Where accessible building interiors currently feel empty, add selected props such as:

- Tables.
- Chairs.
- Shelving.
- Cabinets.
- Storage boxes.
- Workbenches.
- Furniture appropriate to the building's purpose.

Preserve the existing roof removal or fading functionality.

Ensure interior props do not obstruct entrances or trap fighters.

Do not fully furnish every building if doing so creates unnecessary performance costs.

## 11. Lighting and atmospheric quality

Refine the existing lighting without completely changing the game's visual identity.

Improve:

- Natural sunlight.
- Contact shadows.
- Environmental depth.
- Material response.
- Ambient occlusion where performance permits.
- Subtle atmospheric haze.
- Shadow consistency between characters and environmental objects.

Environmental assets should feel physically grounded rather than floating above the terrain.

Use subtle weathering and realistic material variation.

Maintain good visibility during combat.

Avoid excessive bloom, heavy fog, oversaturated colors and unnecessary cinematic effects that interfere with gameplay.

## 12. Environmental storytelling

Make the island feel like a believable place that existed before the battle began.

Examples:

- A delivery truck parked beside a warehouse.
- Supply crates arranged near military tents.
- Abandoned vehicles near residential buildings.
- Agricultural equipment beside crop fields.
- Cargo pallets near harbor loading areas.
- Sandbags positioned around military compounds.
- Fallen logs and rocks clustered naturally in woodland areas.

Use these small compositions to give different areas their own identity.

Do not rely on random procedural placement alone.

Use curated prop arrangements and seeded variation where appropriate.

## 13. Collision and tactical cover

New environmental assets must integrate properly with the existing gameplay systems.

Classify assets into three categories:

**Decorative props**

Small vegetation, minor debris and surface details that do not require physical collision.

**Solid environmental props**

Vehicles, containers, large crates, walls, rocks and other substantial objects that require appropriate collision.

**Functional combat cover**

Selected solid objects that also block weapon line-of-sight according to the existing combat rules.

Use simplified collision geometry.

Ensure that human players and autonomous fighters interact consistently with new solid objects.

Do not create invisible walls or collision volumes that extend significantly beyond visible objects.

Avoid introducing destructible environments during this update.

## 14. Autonomous fighter compatibility

Environmental improvements must not break autonomous gameplay.

Update existing navigation data and pathfinding where required.

Verify that autonomous fighters can:

- Navigate around new obstacles.
- Enter and exit existing buildings.
- Travel through alleys.
- Cross bridges.
- Reach available loot.
- Navigate around static vehicles.
- Move through industrial areas.
- Use appropriate environmental cover.
- Reach the survival zone.
- Complete matches without becoming trapped.

Implement or preserve stuck-state recovery.

Do not redesign the autonomous intelligence system unless a compatibility correction is necessary.

## 15. Asset quality

Use detailed, consistent, optimized 3D assets.

Avoid low-quality primitive geometry.

Vehicles should resemble actual vehicles rather than rectangular boxes with wheels.

Trees should have believable trunks, branches and foliage.

Shipping containers should have recognizable structural details.

Buildings and props should use consistent scale and materials.

Use original or appropriately licensed assets.

Prefer optimized GLB/glTF assets and reusable modular environmental kits.

Maintain an asset manifest documenting any newly introduced external assets and their licenses.

If a required high-quality asset is unavailable, report the limitation instead of silently introducing a visually inappropriate replacement.

## 16. Performance optimization

Mini Royale must remain playable through mobile and desktop browsers.

Environmental enrichment must not significantly degrade gameplay responsiveness.

Use appropriate optimization techniques:

- Instanced meshes.
- Shared materials.
- Texture atlases.
- Mesh batching.
- Level-of-detail models.
- Frustum culling.
- Simplified collision meshes.
- Compressed textures.
- Baked lighting where appropriate.
- Selective shadow casting.
- Distance-based vegetation rendering.
- Adaptive graphics quality.

Avoid creating individual high-cost render objects for every small decorative detail.

Do not give every grass blade, stone or piece of debris a separate physics body.

Capture baseline performance measurements before implementing the environmental changes.

Compare performance after implementation using equivalent match conditions, camera positions and graphics settings.

Prioritize stable frame rates over unnecessary decorative complexity.

Low graphics settings should reduce decorative detail while preserving functional cover and collision.

## 17. Implementation sequence

Perform the update in this order:

1. Inspect the existing map and identify relatively empty areas.
2. Capture baseline screenshots and performance measurements.
3. Define environmental prop categories and reusable asset kits.
4. Enrich urban areas.
5. Enrich military and industrial areas.
6. Improve woodland and open terrain.
7. Improve water and shoreline details.
8. Refine building materials and lighting.
9. Update collision and navigation data.
10. Test autonomous and manual gameplay.
11. Optimize rendering performance.
12. Capture final comparison screenshots.

Implement the changes rather than simply providing recommendations.

## 18. Acceptance criteria

The update is successful when:

- The existing island remains recognizable.
- Previously empty areas feel intentionally designed.
- Towns, forests, military areas and industrial areas have distinct visual identities.
- Environmental props look believable and consistent.
- The map contains more meaningful tactical cover.
- Open combat areas remain available.
- Human players can navigate correctly.
- Autonomous fighters do not become trapped.
- Existing gameplay remains functional.
- Existing branding and interfaces remain unchanged.
- Mobile performance remains acceptable.
- The island looks noticeably more detailed and professionally developed.

## 19. Final delivery

Provide:

- Before-and-after screenshots from identical camera positions.
- Screenshots of each improved environmental region.
- A summary of newly introduced assets.
- A summary of collision and navigation changes.
- Before-and-after performance measurements.
- Autonomous gameplay test results.
- Manual gameplay test results.
- Any remaining asset or performance limitations.

Do not fabricate test results.

Do not claim mobile performance has been verified unless appropriate testing has been performed.

The goal is to take the existing Mini Royale environment and elevate it from a promising browser game into a visually rich, believable miniature battle royale world.

Preserve what already works.

Improve the details.

Make the island feel alive without making it cluttered.