// Buildings: what each one is, how it is drawn, how much room it takes and
// what it gives. What can be built on which planet, and what it needs, is in
// engine/planetTrees.js; where it goes, in engine/sitePlan.js.
//
// Building type:
//   id, name
//   kind       'ground'  stands on its own tiles (default)
//              'module'  a base module: stands on a tile, has a roof slot on
//                        top (roofHeight), modules are joined by tunnels
//              'roof'    goes on the roof of a built module (takes no tile)
//              'pad'     a landing pad: a vehicle can stand on it (padHeight)
//              'vehicle' stands on a built pad of type `pad`
//   footprint  [tiles along x, tiles along z] before turning (default [1, 1])
//   turns      the quarter turns it may be placed with (default all four):
//              buildings with a front (door, dish, rotor, cockpit, panel) only
//              get the turns that show it to the viewer (the camera looks from
//              +x +z; a turn of 1 = 90 degrees, +z goes to +x). Checked on renders
//              of each model at the four turns.
//   joins      joined to the other buildings of the network by tunnels (modules, farm)
//   roof       false: a module with no roof slot (its top is not flat: the lab's dome)
//   provides   what it adds to the base: { power, storage, water, food, materials,
//              research } (RESOURCES), before the planet's traits (planetTrees.js)
//   upgrades   [{ tier, name, provides, parts?, pending? }]: the building can be
//              upgraded in place, tier after tier (same tile, no new spot): each
//              tier has its own name and gives more. `parts`: its look (none:
//              the look of the tier before it); `pending`: what its look will be
//              (the model is to come: said in the build menu)
//   pending    the same for a building whose own model is to come (a stand-in is drawn)
//   beacons    small lights added to the model: [{ at: [x, y, z], color, blink }]
//              (model units, like part positions; color: 'light' (the planet's
//              light colour), 'warn' (red) or 'ok' (green); blink: blinks).
//              An upgrade can have its own (`beacons` in the upgrade).
//   lamp       a soft light at the building, lighting the ground around it
//              (modules): { at: [x, y, z] }
//   parts or variants (see below), icon (short text for the build menu)
//
// A building is drawn from one or more parts: models placed together.
//   part: { model, position: [x, y, z], scale, rotation, trim }
//     model     path relative to assets/models/ (only used by the renderer)
//     proc      instead of a model: a model built in code, in the KayKit style
//               (render/procModels.js: generator, geothermal, pit, hoppers,
//               crystals, the rockets, the dropship kit), with its options
//               (`lift`: raised by that much, `size`: scaled, for rockets)
//     position  model units, from the centre of its footprint on the ground
//     scale     number or [x, y, z] (default 1)
//     rotation  turn around the vertical axis, degrees (default 0)
//     trim      optional: pieces of the model to remove (see render/modelTrim.js)
// `variants` ({ name: parts }): one is picked at random when it is built.
//   scale      the whole building (model units -> world), 1 by default (see SIZES).

// What a base can have, in the order the build menu shows them.
export const RESOURCES = ['power', 'storage', 'water', 'food', 'materials', 'research'];

const K = (name) => `kaykit-space-base/${name}.gltf`;
const N = (name) => `kenney-space-kit/${name}.glb`;

// Sizes. KayKit modules are 2 x 2 units: exactly one tile (cellSize 2). So:
// - what joins the network (modules, tunnels, the domed farm) and the pads
//   keep their own size (scale 1): they fill their tiles and meet exactly,
//   nothing pokes into its neighbour;
// - the smaller things get their own scale, by their role (SIZES), to fill
//   a share of their footprint: the solar panel about 70% of its 2 tiles,
//   the cargo stack about 60% of its tile, the dish, turbine and lander a bit
//   bigger than their models, so they read well next to the modules.
// Checked by tests/environment.test.js (every building within its footprint,
// each role within its share).
export const SIZES = {
  lander: 1.15,
  dish: 1.15,
  turbine: 1.25,
};

// A ring of small lights (pads' rims): n lights at radius r, height y.
const ring = (r, y, n, color = 'light') => Array.from({ length: n }, (_, i) => ({
  at: [r * Math.cos((i / n) * Math.PI * 2 + Math.PI / n), y, r * Math.sin((i / n) * Math.PI * 2 + Math.PI / n)], color,
}));
// A soft light at a module, lighting the ground around it.
const MODULE_LAMP = { at: [0, 0.7, 0] };

// The scale of a whole building type (1 unless set).
export const scaleOf = (type) => (typeof type === 'string' ? getBuildingType(type) : type).scale ?? 1;

// Roof pieces (1.4 wide) scaled to cover the flat top of a module (1.88 wide).
const ROOF_SCALE = 1.34;
// The large farm (2 units) scaled to fill 2 x 2 tiles, under the glass dome (1.9 wide).
const FARM_SCALE = 1.8;
const DOME_SCALE = (2 * FARM_SCALE) / 1.9;

// KayKit landers stand on a separate landing platform, 0.5 high, with legs:
// the lander's own legs are removed (the separate pieces under 0.55, off the
// centre on the diagonals), it sits on the platform with its body and ladder.
export const LANDER_LEGS = { below: 0.55, offCentre: 0.2 };
const onPlatform = (model) => [{ model: K('lander_base') }, { model: K(model), position: [0, 0.5, 0], trim: LANDER_LEGS }];

// Kenney models are not centred on their origin: `centre` is the middle of the
// model (x, z) at scale 1, moved back to the origin.
const kenney = (name, centre, scale, y = 0, rotation = 0) => ({
  model: N(name), position: [-centre[0] * scale, y, -centre[1] * scale], scale, rotation,
});

// The rocket: Kenney parts stacked (engine with fins, fuel ring, body with
// windows, nose cone), on the small landing pad (0.5 high).
const ROCKET = { scale: 1.2, lift: 0.5 };
const rocketPart = (name, y) => kenney(name, [2, 1.5], ROCKET.scale, ROCKET.lift + y * ROCKET.scale);

// The large pad and its dropship, scaled to fill 2 x 2 tiles.
const LARGE_PAD = { scale: 1.52, height: 0.5 * 1.52 };

export const BUILDINGS = [
  // --- Starting buildings -------------------------------------------------------
  { id: 'base-module', name: 'Base Module', kind: 'module', joins: true, roofHeight: 1, turns: [0, 1], icon: 'Home', lamp: MODULE_LAMP, parts: [{ model: K('basemodule_B') }] },
  { id: 'lander', name: 'Lander', turns: [0, 1], icon: 'Arrival', scale: SIZES.lander, variants: { A: onPlatform('lander_A'), B: onPlatform('lander_B') } },

  // --- Modules (joined by tunnels) --------------------------------------------------
  { id: 'habitat', name: 'Habitat', kind: 'module', joins: true, roofHeight: 1, turns: [1, 2], icon: 'Crew', lamp: MODULE_LAMP, parts: [{ model: K('basemodule_A') }] },
  { id: 'workshop', name: 'Workshop', kind: 'module', joins: true, roofHeight: 1, turns: [0, 1], icon: 'Repairs', lamp: MODULE_LAMP, provides: { materials: 1 }, parts: [{ model: K('basemodule_C') }] },
  // The orange-domed module: no roof slot (its dome).
  { id: 'research-lab', name: 'Research Lab', kind: 'module', joins: true, roof: false, turns: [0, 1], icon: 'Science', lamp: MODULE_LAMP, provides: { research: 2 }, parts: [{ model: K('basemodule_E') }] },
  { id: 'command-center', name: 'Command Center', kind: 'module', joins: true, roofHeight: 1, icon: 'Command', lamp: MODULE_LAMP, provides: { research: 1 }, parts: [{ model: K('basemodule_D') }] },

  // --- Roofs (on a built module, no tile) ----------------------------------------------
  // Roofs turn on their own (the panels face the viewer whatever the module's turn).
  { id: 'roof-solar', name: 'Roof Solar', kind: 'roof', turns: [0, 1], provides: { power: 1 }, parts: [{ model: K('roofmodule_solarpanels'), scale: ROOF_SCALE }] },
  {
    id: 'roof-cargo', name: 'Roof Cargo', kind: 'roof', provides: { storage: 1 },
    variants: { A: [{ model: K('roofmodule_cargo_A'), scale: ROOF_SCALE }], B: [{ model: K('roofmodule_cargo_B'), scale: ROOF_SCALE }] },
  },

  // --- Power ------------------------------------------------------------------------------
  // One big solar panel on 2 tiles (its long side along x at turn 0, facing +z).
  {
    id: 'solar-array', name: 'Solar Panel', footprint: [2, 1], turns: [0, 1], provides: { power: 2 },
    parts: [{ model: K('solarpanel'), scale: 3.1 }],
  },
  {
    id: 'wind-turbine', name: 'Wind Turbine', turns: [0, 1], provides: { power: 2 }, scale: SIZES.turbine, parts: [{ model: K('windturbine_low') }],
    // On top of the nacelle (its rotor turns at 0.89 high; the tall one's at 2.05, scaled 0.85).
    beacons: [{ at: [0, 1.12, -0.05], color: 'warn', blink: true }],
    upgrades: [{ tier: 2, name: 'Tall Wind Turbine', provides: { power: 4 }, parts: [{ model: K('windturbine_tall'), scale: 0.85 }], beacons: [{ at: [0, 1.98, -0.05], color: 'warn', blink: true }] }],
  },
  // Built in code, in the KayKit style (render/procModels.js).
  { id: 'generator', name: 'Generator', provides: { power: 3 }, parts: [{ proc: 'generator', scale: 1.15 }], beacons: [{ at: [0.48, 0.92, 0.48], color: 'ok', blink: true }] },
  { id: 'geothermal', name: 'Geothermal Plant', provides: { power: 6 }, parts: [{ proc: 'geothermal' }], beacons: [{ at: [0.6, 0.7, 0.6], color: 'warn', blink: true }] },

  // --- Storage, comms, water, food ---------------------------------------------------------
  // One stack of cargo, scaled to fill its tile.
  { id: 'containers', name: 'Cargo Stack', provides: { storage: 1 }, parts: [{ model: K('cargo_A_stacked'), scale: 1.15 }] },
  {
    id: 'dish', name: 'Satellite Dish', turns: [2, 3], icon: 'Comms', scale: SIZES.dish, provides: { research: 1 }, parts: [kenney('satelliteDish', [2, 1.465], 2)],
    beacons: [{ at: [0, 1.28, 0], color: 'warn', blink: true }],
    upgrades: [{ tier: 2, name: 'Large Dish', provides: { research: 2 }, parts: [kenney('satelliteDish_large', [2, 1.4], 1.9)] }],
  },
  // A depot: storage that grows in place, A, B then C.
  {
    id: 'cargo-depot', name: 'Cargo Depot', turns: [0], provides: { storage: 2 }, parts: [{ model: K('cargodepot_A') }],
    beacons: [{ at: [0.95, 0.35, 0.95], color: 'ok' }],
    upgrades: [
      { tier: 2, name: 'Cargo Depot B', provides: { storage: 3 }, parts: [{ model: K('cargodepot_B') }] },
      { tier: 3, name: 'Cargo Depot C', provides: { storage: 5 }, parts: [{ model: K('cargodepot_C') }] },
    ],
  },
  { id: 'water-tank', name: 'Water Tank', turns: [0, 1], icon: 'Water', provides: { water: 2 }, parts: [{ model: K('water_storage') }], beacons: [{ at: [0, 1.1, 0], color: 'light' }] },
  // Materials: the drill over its pit; the Heavy Drill braced, a bigger pit,
  // ore hoppers; the Crystal Drill cutting glowing crystals.
  {
    id: 'drill', name: 'Drill', provides: { materials: 2 }, parts: [{ proc: 'pit', size: 0.62 }, { model: K('drill_structure') }],
    beacons: [{ at: [0, 2.05, 0], color: 'warn', blink: true }],
    upgrades: [
      { tier: 2, name: 'Heavy Drill', provides: { materials: 4 }, parts: [{ proc: 'pit', size: 0.78 }, { model: K('drill_structure') }, { proc: 'hoppers' }] },
      { tier: 3, name: 'Crystal Drill', provides: { materials: 6 }, parts: [{ proc: 'pit', size: 0.78 }, { proc: 'crystals', size: 0.55 }, { model: K('drill_structure') }, { proc: 'hoppers', crystal: true }] },
    ],
  },
  // Food: a small greenhouse (1 tile), the domed farm (2 x 2), the eco module
  // (food and recycled water).
  { id: 'greenhouse', name: 'Greenhouse', provides: { food: 1 }, parts: [{ model: K('space_farm_small'), scale: 1.1, position: [0, 0.11, 0] }] },
  { id: 'eco-module', name: 'Eco Module', provides: { food: 2, water: 1 }, parts: [{ model: K('eco_module') }] },
  // A 2 x 2 field under a glass dome, joined to the habitat by a tunnel.
  {
    // The dome stands back from its tiles' edge: tunnels go in `entry` (world units).
    id: 'farm', name: 'Farm', footprint: [2, 2], joins: true, icon: 'Food', provides: { food: 2 }, entry: 2 - 0.95 * DOME_SCALE + 0.15,
    parts: [{ model: K('space_farm_large'), scale: FARM_SCALE }, { model: K('dome'), scale: DOME_SCALE }],
  },

  // --- Launch -------------------------------------------------------------------------------
  { id: 'landing-pad', name: 'Landing Pad', kind: 'pad', padHeight: 0.5, icon: 'Launch site', parts: [{ model: K('landingpad_small') }], beacons: ring(0.86, 0.5, 8) },
  {
    // Turned like the dropship that lands on it (cockpit to the viewer).
    id: 'landing-pad-large', name: 'Large Landing Pad', kind: 'pad', footprint: [2, 2], turns: [0, 1], padHeight: LARGE_PAD.height, icon: 'Launch site',
    parts: [{ model: K('landingpad_large'), scale: LARGE_PAD.scale }],
    beacons: ring(1.78, LARGE_PAD.height, 12),
  },
  {
    id: 'rocket', name: 'Rocket', kind: 'vehicle', pad: 'landing-pad', icon: 'Travel', beacons: [{ at: [0, 4.5, 0], color: 'warn', blink: true }],
    parts: [rocketPart('rocket_baseA', 0), rocketPart('rocket_fuelA', 1.0), rocketPart('rocket_sidesA', 1.5), rocketPart('rocket_topA', 2.5)],
  },
  {
    // (Dropships fly away, their back to us; rockets go up: engine/flight.js.)
    id: 'dropship', name: 'Dropship', kind: 'vehicle', pad: 'landing-pad-large', icon: 'Travel', launch: 'away',
    parts: [{ model: K('dropship'), position: [0, LARGE_PAD.height, 0], scale: 1.2 }],
  },
  // Each planet its own vehicle: the others are built in code
  // (render/procModels.js), standing on their pad (`lift`: its height).
  {
    id: 'moon-rocket', name: 'Moon Rocket', kind: 'vehicle', pad: 'landing-pad', icon: 'Travel',
    parts: [{ proc: 'moonRocket', lift: 0.5, size: 1.5 }], beacons: [{ at: [0, 4.47, 0], color: 'warn', blink: true }],
  },
  {
    // The dropship with nacelles, canards and a sensor fin.
    id: 'night-dropship', name: 'Night Dropship', kind: 'vehicle', pad: 'landing-pad-large', icon: 'Travel', launch: 'away',
    parts: [{ model: K('dropship'), position: [0, LARGE_PAD.height, 0], scale: 1.2 }, { proc: 'dropshipKit', position: [0, LARGE_PAD.height, 0], scale: 1.2 }],
    beacons: [-1, 1].map((s) => ({ at: [s * 1.02 * 1.2, LARGE_PAD.height + 0.38 * 1.2, 0.1 * 1.2], color: 'light' })),
  },
  {
    id: 'heavy-rocket', name: 'Heavy Rocket', kind: 'vehicle', pad: 'landing-pad', icon: 'Travel',
    parts: [{ proc: 'heavyRocket', lift: 0.5 }], beacons: [{ at: [0, 4.92, 0], color: 'warn', blink: true }],
  },
  {
    id: 'crystal-rocket', name: 'Crystal Rocket', kind: 'vehicle', pad: 'landing-pad', icon: 'Travel',
    parts: [{ proc: 'crystalRocket', lift: 0.5 }],
  },
  {
    id: 'ember-rocket', name: 'Ember Rocket', kind: 'vehicle', pad: 'landing-pad', icon: 'Travel',
    parts: [{ proc: 'emberRocket', lift: 0.5 }], beacons: [{ at: [0, 4.5, 0], color: 'warn', blink: true }],
  },
  // The last ship, built stage by stage on its pad: each stage an upgrade
  // (built in code, render/procModels.js).
  {
    id: 'starship', name: 'Starship', kind: 'vehicle', pad: 'landing-pad-large', icon: 'Travel',
    parts: [{ proc: 'starship', stage: 1, lift: LARGE_PAD.height }],
    upgrades: [
      { tier: 2, name: 'Starship: fuel tanks', parts: [{ proc: 'starship', stage: 2, lift: LARGE_PAD.height }] },
      { tier: 3, name: 'Starship: boosters', parts: [{ proc: 'starship', stage: 3, lift: LARGE_PAD.height }] },
      { tier: 4, name: 'Starship: crew capsule', parts: [{ proc: 'starship', stage: 4, lift: LARGE_PAD.height }], beacons: [{ at: [0, LARGE_PAD.height + 4.19, 0], color: 'warn', blink: true }] },
    ],
  },
];

// Tunnels between the buildings of the network (they appear when both ends
// stand): one straight piece per tile, 2 units long (one tile) along x.
// Each piece is exactly one tile long (at its own size), so the tunnel meets
// the modules' walls at both ends, without overlapping them; the last piece
// is stretched to reach into a building that stands back from its tiles'
// edge (`entry` of the building type: the domed farm).
export const TUNNEL = {
  straight: { model: K('tunnel_straight_A') },
};

// Thin cables on the ground from some buildings to the heart of the base
// (plan.wires): power, comms and water, shown once both ends stand.
export const WIRED = ['solar-array', 'wind-turbine', 'dish', 'water-tank', 'generator', 'geothermal', 'drill'];

export function getBuildingType(id) {
  const type = BUILDINGS.find((b) => b.id === id);
  if (!type) throw new Error(`Unknown building type: ${id}`);
  return type;
}

// A tier of a building type (1 = as built, then its upgrades):
// { tier, name, provides, parts, pending }. `parts`: its own look, or the look
// of the tier before it; `pending`: its look is to come.
export function tierOf(typeOrId, tier = 1) {
  const type = typeof typeOrId === 'string' ? getBuildingType(typeOrId) : typeOrId;
  const base = { tier: 1, name: type.name, provides: type.provides ?? {}, parts: type.parts, pending: type.pending, beacons: type.beacons ?? [] };
  if (tier <= 1) return base;
  const up = (type.upgrades ?? []).find((u) => u.tier === tier);
  if (!up) throw new Error(`No tier ${tier} of ${type.id}`);
  const before = tierOf(type, tier - 1);
  return {
    tier, name: up.name, provides: up.provides ?? before.provides, parts: up.parts ?? before.parts,
    pending: up.parts ? up.pending : up.pending ?? before.pending, beacons: up.beacons ?? before.beacons,
  };
}

// The highest tier of a building type (1 if it has no upgrades).
export const maxTier = (typeOrId) => {
  const type = typeof typeOrId === 'string' ? getBuildingType(typeOrId) : typeOrId;
  return 1 + (type.upgrades?.length ?? 0);
};

// The parts to draw for a building (its tier, its variant if the type has some).
export function buildingParts(building) {
  const type = getBuildingType(building.type);
  if ((building.tier ?? 1) > 1) return tierOf(type, building.tier).parts;
  if (!type.variants) return type.parts;
  const parts = type.variants[building.variant];
  if (!parts) throw new Error(`Unknown variant ${building.variant} of ${type.id}`);
  return parts;
}

// Every look a building type can have (variants and tiers): lists of parts.
export function buildingLooks(type) {
  const lists = type.variants ? Object.values(type.variants) : [type.parts];
  for (const up of type.upgrades ?? []) if (up.parts) lists.push(up.parts);
  return lists;
}

// Every model a building type can use (all variants and tiers).
export function buildingModels(type) {
  return [...new Set(buildingLooks(type).flat().filter((p) => p.model).map((p) => p.model))];
}

// Footprint in tiles along x and z, after `rotation` quarter turns.
export function footprintOf(type, rotation = 0) {
  const [w, d] = getBuildingType(type).footprint ?? [1, 1];
  return rotation % 2 === 0 ? [w, d] : [d, w];
}
