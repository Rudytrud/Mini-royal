export const C = {
  ink: '#171717',
  cream: '#F3EFE6',
  lime: '#D5E88B',
  olive: '#85936C',
};

export const FPS = 30;
export const DURATION = 30 * FPS;

/** Real captures from promo.html and /play.html. Paths are under video/public. */
export const SHOTS = {
  wide: 'captures/reveal.webp',
  drop: 'captures/match-a.jpg',
  ground: 'captures/fly-02.jpg',
  fight: 'captures/combat.webp',
  ring: 'captures/survivor.webp',
  map: 'captures/zone-map.webp',
  menu: 'captures/menu.jpg',
  fly: 'captures/fly-00.jpg',
} as const;
