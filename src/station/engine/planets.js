// The planets a base can be built on, in the order of the journey (see
// engine/progression.js). A planet changes the terrain features
// (mountain style, lakes, decorations on the mountains) but not the shape of
// the island: the same seed gives the same island on every planet.
// terrain:
//   mountains    style, see engine/islandMountains.js
//   lakes        [min, max] lakes on the flat ground (frozen or water: a look)
//   lagoon       the lake lies near the front edge, with a stream to the edge
//                (a waterfall pours off the island there), see islandLakes.js
//   rocksOnTops  a few decorations on the flat mountain tops (mesas, sea stacks)
//   forest       trees on the lower slopes of the main range
//   rocks        what the small decorations are (drawn in render/islandMesh.js)
//   rimRocks     [min, max] decorations on the flat rim (10 to 16 by default)
//   craters      [min, max] old flat craters marked on the ground (they do not
//                block anything: buildings stand on them), see islandCraters.js
//   crystals     big crystal spires in clusters on the mountains (islandCrystals.js)
//   lava         lava rivers from the volcano's crater down to its foot, and
//                glowing cracks on the rim (islandLava.js)
// air            the crew can breathe outside: no helmet (Terra, Thalassa, Aurora)
// gravity        how strongly things fall, in g (Terra 1, the Moon 0.17): how
//                high and long the crew's jumps are, hops instead of steps
//                below 0.45 (engine/life.js)
// day            the time of day (engine/clock.js): { cycle: the light follows
//                the hours (night, dawn, day, dusk), start: the hour a base
//                starts at, light: without a cycle, the light kept (1 day,
//                0 night) }. Every planet counts its hours.
// Colours and lights are in render/planetLooks.js (the engine has no colours).
//
// The journey (ROUTE in engine/progression.js) does not visit every planet yet:
// the others can be opened from the "Planet (jump to)" list to look at them.

export const PLANETS = [
  {
    id: 'terra',
    name: 'Terra',
    description: 'Green Earth-like world, forests, a pond and snowy peaks',
    day: { cycle: true, start: 9 },
    gravity: 1,
    air: true,
    terrain: { mountains: 'alpine', lakes: [1, 1], rocksOnTops: false, forest: true, rocks: 'tree' },
  },
  {
    id: 'luna',
    name: 'Luna',
    description: 'The Moon: grey dust, craters, Earth in the sky',
    day: { cycle: false, start: 9, light: 1 },
    gravity: 0.17,
    terrain: { mountains: 'crater', lakes: [0, 0], rocksOnTops: false, rocks: 'moonrock', craters: [7, 11] },
  },
  {
    id: 'ares',
    name: 'Ares Prime',
    description: 'Red dust desert, rounded mountains',
    day: { cycle: true, start: 9 },
    gravity: 0.38,
    terrain: { mountains: 'round', lakes: [0, 0], rocksOnTops: false, rocks: 'rock' },
  },
  {
    id: 'thalassa',
    name: 'Thalassa',
    description: 'Tropical beach: golden sand, a lagoon pouring off the edge, palms and flowers',
    day: { cycle: false, start: 10, light: 1 },
    gravity: 0.9,
    air: true,
    terrain: { mountains: 'stack', lakes: [1, 1], lagoon: true, rocksOnTops: true, rocks: 'palm', rimRocks: [15, 21] },
  },
  {
    id: 'nyxara',
    name: 'Nyxara',
    description: 'Violet plains, moss and mushrooms, canyon mesas',
    day: { cycle: true, start: 9 },
    gravity: 0.6,
    terrain: { mountains: 'mesa', lakes: [0, 0], rocksOnTops: true, rocks: 'mushroom' },
  },
  {
    id: 'glacius',
    name: 'Glacius',
    description: 'Blue ice world, frozen lakes and snowy peaks',
    day: { cycle: true, start: 9 },
    gravity: 0.75,
    terrain: { mountains: 'spiky', lakes: [1, 2], rocksOnTops: false, rocks: 'shard' },
  },
  {
    id: 'quartzia',
    name: 'Quartzia',
    description: 'Rose-quartz world: pearl-pink ground, giant crystal spires, geodes',
    day: { cycle: true, start: 9 },
    gravity: 0.5,
    terrain: { mountains: 'crystal', lakes: [0, 1], rocksOnTops: false, rocks: 'geode', crystals: true },
  },
  {
    id: 'pyros',
    name: 'Pyros',
    description: 'Volcanic world: black basalt, a smoking volcano, lava rivers and a lava pool',
    day: { cycle: false, start: 9, light: 1 },
    gravity: 1,
    terrain: { mountains: 'volcano', lakes: [1, 1], rocksOnTops: false, rocks: 'basalt', lava: true },
  },
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Night tundra under the northern lights: dark needle peaks, snowy pines, a mirror lake',
    day: { cycle: false, start: 22, light: 0 },
    gravity: 0.95,
    air: true,
    terrain: { mountains: 'needle', lakes: [1, 1], rocksOnTops: false, forest: true, rocks: 'frostpine' },
  },
];

export const DEFAULT_PLANET = 'terra';

export function getPlanet(id) {
  const planet = PLANETS.find((p) => p.id === id);
  if (!planet) throw new Error(`Unknown planet: ${id}`);
  return planet;
}
