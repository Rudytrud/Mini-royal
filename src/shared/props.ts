// Footprint + collision contract for SOLID environmental props (environment enrichment update).
// map.ts places them as Obstacles (kind = key below); the renderer must draw each one to fill
// exactly this footprint (w along local X, d along local Z, before `rot`), and the sim collides
// with the footprint box. Three classes (brief §13):
//   'decor'  – NOT listed here: render-only, no collider (grass, pebbles, small debris, flowers…)
//   'solid'  – blocks movement only (los:false): low fences, thin poles, tents
//   'cover'  – blocks movement AND bullets/LOS (los:true, h >= 1.0): vehicles, containers, walls, big rocks
// rot must be 0 or PI/2 (axis-aligned colliders). Heights in meters.

export type PropKind =
  // urban
  | 'car' | 'pickup' | 'van' | 'dumpster' | 'barrier' | 'planter' | 'bin' | 'elecbox' | 'gardenwall'
  // military
  | 'mil_truck' | 'jeep' | 'tent' | 'guardpost' | 'camo_net' | 'ammo_stack' | 'fuel_drums'
  // industrial / harbor
  | 'forklift' | 'delivery_truck' | 'pallet_stack' | 'rack' | 'shed_small' | 'generator' | 'boat_beached' | 'cargo_net'
  // fields / woods
  | 'tractor' | 'log' | 'stump' | 'rock_cluster' | 'woodpile' | 'campfire_site';

export interface PropSpec { w: number; d: number; h: number; los: boolean; label: string }

export const PROP_SPECS: Record<PropKind, PropSpec> = {
  car:            { w: 4.3, d: 1.9, h: 1.5, los: true,  label: 'Parked car (sedan/hatch/wagon/taxi)' },
  pickup:         { w: 5.2, d: 2.1, h: 1.9, los: true,  label: 'Pickup truck' },
  van:            { w: 5.0, d: 2.1, h: 2.3, los: true,  label: 'Delivery van' },
  dumpster:       { w: 2.0, d: 1.2, h: 1.4, los: true,  label: 'Dumpster' },
  barrier:        { w: 2.0, d: 0.6, h: 1.0, los: true,  label: 'Concrete jersey barrier' },
  planter:        { w: 1.6, d: 0.8, h: 0.8, los: false, label: 'Street planter (low, no LOS block)' },
  bin:            { w: 0.7, d: 0.7, h: 1.1, los: false, label: 'Trash bin' },
  elecbox:        { w: 1.0, d: 0.6, h: 1.4, los: true,  label: 'Electrical cabinet' },
  gardenwall:     { w: 4.0, d: 0.5, h: 1.1, los: true,  label: 'Low garden/stone wall' },
  mil_truck:      { w: 7.0, d: 2.5, h: 3.0, los: true,  label: 'Static military cargo truck' },
  jeep:           { w: 4.0, d: 2.0, h: 1.8, los: true,  label: 'Static military jeep' },
  tent:           { w: 5.0, d: 4.0, h: 2.6, los: true,  label: 'Military tent (closed sides)' },
  guardpost:      { w: 2.2, d: 2.2, h: 2.8, los: true,  label: 'Sandbagged guard post' },
  camo_net:       { w: 0.4, d: 0.4, h: 3.0, los: false, label: 'Camo-net support pole (net itself is decor overhead)' },
  ammo_stack:     { w: 2.4, d: 1.4, h: 1.3, los: true,  label: 'Stacked supply/ammo crates' },
  fuel_drums:     { w: 1.8, d: 1.8, h: 1.2, los: true,  label: 'Cluster of fuel drums' },
  forklift:       { w: 2.6, d: 1.3, h: 2.2, los: true,  label: 'Static forklift' },
  delivery_truck: { w: 7.5, d: 2.5, h: 3.2, los: true,  label: 'Box delivery truck' },
  pallet_stack:   { w: 1.4, d: 1.2, h: 1.2, los: true,  label: 'Stack of pallets / cargo' },
  rack:           { w: 3.0, d: 0.9, h: 2.4, los: true,  label: 'Storage rack (indoor/yard)' },
  shed_small:     { w: 3.2, d: 2.6, h: 2.6, los: true,  label: 'Small utility/farm shed (closed)' },
  generator:      { w: 2.0, d: 1.2, h: 1.5, los: true,  label: 'Industrial generator/compressor' },
  boat_beached:   { w: 5.0, d: 1.8, h: 1.2, los: true,  label: 'Abandoned rowboat on shore' },
  cargo_net:      { w: 2.2, d: 2.2, h: 1.6, los: true,  label: 'Netted cargo pile' },
  tractor:        { w: 3.8, d: 2.0, h: 2.6, los: true,  label: 'Abandoned tractor' },
  log:            { w: 4.0, d: 0.7, h: 0.7, los: false, label: 'Fallen log (low cover, no LOS block)' },
  stump:          { w: 0.8, d: 0.8, h: 0.5, los: false, label: 'Tree stump' },
  rock_cluster:   { w: 3.0, d: 2.4, h: 1.4, los: true,  label: 'Rock formation' },
  woodpile:       { w: 2.4, d: 1.2, h: 1.1, los: true,  label: 'Stacked firewood' },
  campfire_site:  { w: 1.2, d: 1.2, h: 0.4, los: false, label: 'Ring of stones (campsite centre)' },
};
