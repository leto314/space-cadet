// Shared settings for the engine and the renderer.
// Tests rely on these values, so change them here rather than in the code.

export const CONFIG = {
  // Size of the square scene view, in CSS pixels. 600 for working on the
  // desktop; 390 is the width of a phone screen (the final target).
  frame: { width: 600, height: 600, marginPx: 30 }, // margin: empty border around the island

  // Island generation (see engine/island.js), in cells (1 = one tile).
  // The shape, mountains, cliff lobes and small rocks all come from the seed.
  island: {
    tileRadius: 3.8, // mean radius of the tile area (about 40-50 tiles)
    rimMin: 0.35, // minimum flat ground between a tile and the edge
    rimExtra: 0.9, // extra rim thickness, varying around the island
    mountainLand: [2.8, 3.6], // extra land (min, max) added where big rocks stand
    depth: 4.2, // how far the underside hangs below the top
    outlinePoints: 64, // vertices of the top edge
    rockTileRatio: 0.07, // share of tiles covered by small rocks
    headroom: 2.5, // height kept in view above the tiles for buildings (the rockets are the tallest)
  },

  // World size of one cell (one tile). KayKit base modules are 2 x 2 units.
  cellSize: 2,

  // Seed, planet (engine/planets.js) and lighting preset (render/lighting.js)
  // used when the page opens.
  defaultSeed: 1,
  defaultPlanet: 'terra', // the first planet of the journey
  defaultLighting: 'glow',

  // Orthographic view from 45 degrees around, looking down by elevationDeg
  // (35.26 would be true isometric). The "Camera angle" slider changes the
  // elevation live, between minDeg and maxDeg; the choice is remembered.
  // sway: the slow camera sway (option), degrees around and up/down, and
  // its period (seconds); drag: how far dragging the view pulls the camera
  // (degrees, at most) and how many pixels of drag pull it most of the way.
  // Carrying a building with a finger (main.js): where it lands is taken
  // `offset` frame pixels above the finger (up the screen), so the finger
  // hides neither the building nor its green or red tiles; and it floats
  // `lift` tiles above them while carried (it rises smoothly).
  touch: { offset: 40, lift: 0.35 },

  camera: {
    azimuthDeg: 45, elevationDeg: 25, minDeg: 10, maxDeg: 50, distance: 60,
    sway: { azimuthDeg: 3, elevationDeg: 1.2, period: 24 },
    drag: { azimuthDeg: 8, elevationDeg: 5, pixels: 240 },
  },
};
