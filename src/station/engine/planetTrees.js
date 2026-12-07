// What can be built on each planet, and what it needs: the tech tree of the
// planet, in levels. Everything is available again on every planet (no
// knowledge to keep): only the requirements decide what can be built now.
//
// tree:
//   start    the building the base starts with (on its planned spot)
//   network  { hub, links }: the heart of the base (a module) and the buildings
//            joined to it by tunnels, each on its own side of the hub (the
//            first two at a right angle). A tunnel appears once both of its
//            ends stand. Some buildings are wired to the hub (catalog WIRED).
//   vehicle  what has to stand on the base to be ready for travel (at tier
//            `vehicleTier`, 1 by default: the starship is built in stages)
//   traits   what is special on this planet, in a few words (shown in the
//            build menu), and `bonus`: { type: { resource: change } } what a
//            building gives more (or less) here (wind on Thalassa...)
//   levels   [{ name, unlock, offers }]: the tree, level by level. Level 1 is
//            open from the start; a level opens when the one before is open
//            and its `unlock` is met:
//              builds      that many builds (or upgrades) in the level before
//              buildings   those stand on the base ("type" or "type@tier")
//              power, storage... (RESOURCES) at least that much on the base
//   offers   [{ type, tier, count, requires }] in a level
//     type      a building type (catalog.js); with `tier`: the upgrade of the
//               buildings of that type to that tier (in place, no new spot)
//     count     how many can be built (spots planned for each), 1 by default.
//               Roofs have no count: one per built module with a roof.
//     requires  { buildings: [types or "type@tier"], crew, power, storage, ... }
//               crew: that many crew members awake (engine/crew.js: the
//               buildings bring room for them, the player wakes them up).
//               Never more than the least crew a base can have room for
//               when the building can otherwise be built (solver.js
//               crewNeeds, checked by the tests): the player is never stuck
//
// Rules kept by the tests (tests/progression.test.js): from any state the
// player can reach, the vehicle can still be built (never stuck), each planet
// takes a little longer than the one before, and there are planned spots for
// everything (never more than about half of the island).
//
// The journey: Terra, Luna, Ares Prime, Thalassa, Nyxara, Glacius, Quartzia,
// Pyros, Aurora. Each planet brings one new thing, kept on the next ones:
//   Terra     the basics: power, storage, comms, a rocket
//   Luna      the habitat and its first tunnel, research (lab), the cargo
//             depot and its first upgrade; no wind (no air); the moon rocket
//   Ares      water, food and materials: the drill, the domed farm, the
//             workshop, the tall wind turbine; the dropship
//   Thalassa  strong sea winds (turbines give more), the greenhouse, the
//             heavy drill and the depot's upgrades
//   Nyxara    dim light (no solar power): the generator, research; the
//             night dropship
//   Glacius   cold (the farm gives less, no solar): the eco module, the
//             command center, the heavy rocket; the drill gives water
//   Quartzia  crystals: the crystal drill, the large dish, much research;
//             the crystal rocket
//   Pyros     heat (no farm): the geothermal plant, eco modules; the ember
//             rocket
//   Aurora    the end: the starship, built in four stages
// (Each planet has its own vehicle, except the dropship of Ares and Thalassa.)
// Never more than about 10 spots on the ground per planet (the bases grow
// with upgrades in place, not by covering the island).

const L = (name, unlock, offers) => ({ name, unlock, offers });

export const PLANET_TREES = {
  terra: {
    start: 'base-module',
    network: { hub: 'base-module', links: [] },
    vehicle: 'rocket',
    traits: ['Home: a first, simple base'],
    levels: [
      L('Power and storage', null, [
        { type: 'solar-array' },
        { type: 'roof-solar' },
        { type: 'containers' },
        { type: 'roof-cargo' },
      ]),
      L('Communications', { builds: 2 }, [
        { type: 'dish', requires: { power: 1 } },
      ]),
      L('Launch', { buildings: ['dish'] }, [
        { type: 'landing-pad', requires: { crew: 4, power: 2, storage: 1 } },
        { type: 'rocket', requires: { crew: 5, buildings: ['landing-pad'] } },
      ]),
    ],
  },

  luna: {
    start: 'lander',
    network: { hub: 'habitat', links: ['research-lab'] },
    vehicle: 'moon-rocket',
    traits: ['No air: no wind turbines', 'Long days: solar power'],
    levels: [
      L('Shelter', null, [{ type: 'habitat' }]),
      L('Supplies', { buildings: ['habitat'] }, [
        { type: 'solar-array', count: 2, requires: { crew: 3 } },
        { type: 'roof-solar', requires: { crew: 3 } },
        { type: 'cargo-depot', requires: { crew: 3 } },
        { type: 'roof-cargo', requires: { crew: 3 } },
      ]),
      L('Science', { builds: 2 }, [
        { type: 'research-lab', requires: { crew: 3, power: 2 } },
        { type: 'dish', requires: { crew: 3, power: 2 } },
        { type: 'cargo-depot', tier: 2, requires: { crew: 5, research: 1 } },
      ]),
      L('Launch', { research: 2 }, [
        { type: 'landing-pad', requires: { crew: 6, power: 4, storage: 3 } },
        { type: 'moon-rocket', requires: { crew: 7, buildings: ['landing-pad'] } },
      ]),
    ],
  },

  ares: {
    start: 'lander',
    network: { hub: 'habitat', links: ['workshop', 'farm'] },
    vehicle: 'dropship',
    traits: ['Dust storms: wind power (solar roofs only)', 'Ice underground: water'],
    levels: [
      L('Shelter', null, [{ type: 'habitat' }]),
      L('Power and water', { buildings: ['habitat'] }, [
        { type: 'wind-turbine', requires: { crew: 3 } },
        { type: 'roof-solar', requires: { crew: 3 } },
        { type: 'roof-cargo', requires: { crew: 3 } },
        { type: 'water-tank', requires: { crew: 3, power: 2 } },
      ]),
      L('Industry', { builds: 2 }, [
        { type: 'drill', requires: { crew: 3, power: 2 } },
        { type: 'workshop', requires: { crew: 3, power: 2 } },
        { type: 'farm', requires: { crew: 4, water: 2 } },
        { type: 'cargo-depot', requires: { crew: 3, materials: 1 } },
        { type: 'wind-turbine', tier: 2, requires: { crew: 4, materials: 2 } },
      ]),
      L('Launch', { food: 2, materials: 3 }, [
        { type: 'landing-pad-large', requires: { crew: 6, power: 4, storage: 2 } },
        { type: 'dropship', requires: { crew: 7, buildings: ['landing-pad-large'] } },
      ]),
    ],
  },

  thalassa: {
    start: 'lander',
    network: { hub: 'habitat', links: ['workshop', 'research-lab'] },
    vehicle: 'dropship',
    traits: ['Strong sea winds: wind turbines +1 power', 'Fresh water everywhere: water tanks +1'],
    bonus: { 'wind-turbine': { power: 1 }, 'water-tank': { water: 1 } },
    levels: [
      L('Shelter', null, [{ type: 'habitat' }]),
      L('Sea breeze', { buildings: ['habitat'] }, [
        { type: 'wind-turbine', requires: { crew: 3 } },
        { type: 'roof-solar', requires: { crew: 3 } },
        { type: 'roof-cargo', requires: { crew: 3 } },
        { type: 'water-tank', requires: { crew: 3, power: 2 } },
        { type: 'greenhouse', requires: { crew: 4, water: 2 } },
      ]),
      L('Workshop and lab', { builds: 2 }, [
        { type: 'workshop', requires: { crew: 3, power: 3 } },
        { type: 'drill', requires: { crew: 3, power: 3 } },
        { type: 'wind-turbine', tier: 2, requires: { crew: 4, materials: 2 } },
        { type: 'research-lab', requires: { crew: 3, power: 4 } },
        { type: 'cargo-depot', requires: { crew: 4, materials: 2 } },
      ]),
      L('Upgrades', { research: 2 }, [
        { type: 'cargo-depot', tier: 2, requires: { crew: 6, research: 2 } },
        { type: 'drill', tier: 2, requires: { crew: 5, research: 2 } },
      ]),
      L('Launch', { storage: 3, materials: 4 }, [
        { type: 'landing-pad-large', requires: { crew: 7, power: 5, food: 1 } },
        { type: 'dropship', requires: { crew: 8, buildings: ['landing-pad-large'] } },
      ]),
    ],
  },

  nyxara: {
    start: 'lander',
    network: { hub: 'habitat', links: ['farm', 'research-lab'] },
    vehicle: 'night-dropship',
    traits: ['Dim light: no solar power', 'Spores to study: research'],
    levels: [
      L('Shelter', null, [{ type: 'habitat' }]),
      L('Light in the dark', { buildings: ['habitat'] }, [
        { type: 'generator', requires: { crew: 3 } },
        { type: 'wind-turbine', requires: { crew: 3 } },
        { type: 'roof-cargo', requires: { crew: 3 } },
        { type: 'water-tank', requires: { crew: 3, power: 3 } },
      ]),
      L('Grow and dig', { builds: 2 }, [
        { type: 'farm', requires: { crew: 4, water: 2 } },
        { type: 'drill', requires: { crew: 3, power: 3 } },
        { type: 'wind-turbine', tier: 2, requires: { crew: 4, materials: 2 } },
        { type: 'cargo-depot', requires: { crew: 4, materials: 2 } },
      ]),
      L('Study the spores', { food: 2, materials: 2 }, [
        { type: 'research-lab', requires: { crew: 5, power: 6 } },
        { type: 'drill', tier: 2, requires: { crew: 7, research: 2 } },
        { type: 'cargo-depot', tier: 2, requires: { crew: 8, research: 2 } },
      ]),
      L('Launch', { research: 2, materials: 4 }, [
        { type: 'landing-pad-large', requires: { crew: 8, power: 7, storage: 3 } },
        { type: 'night-dropship', requires: { crew: 9, buildings: ['landing-pad-large'] } },
      ]),
    ],
  },

  glacius: {
    start: 'lander',
    network: { hub: 'habitat', links: ['farm', 'command-center'] },
    vehicle: 'heavy-rocket',
    traits: ['Frozen: the farm gives 1 food only, no solar power', 'Ice everywhere: the drill gives 2 water'],
    bonus: { farm: { food: -1 }, drill: { water: 2 } },
    levels: [
      L('Shelter', null, [{ type: 'habitat' }]),
      L('Keep warm', { buildings: ['habitat'] }, [
        { type: 'generator', requires: { crew: 3 } },
        { type: 'wind-turbine', requires: { crew: 3 } },
        { type: 'roof-cargo', requires: { crew: 3 } },
      ]),
      L('Ice and food', { builds: 2 }, [
        { type: 'drill', requires: { crew: 3, power: 4 } },
        { type: 'farm', requires: { crew: 4, water: 2 } },
        { type: 'wind-turbine', tier: 2, requires: { crew: 4, materials: 2 } },
        { type: 'cargo-depot', requires: { crew: 4, materials: 2 } },
      ]),
      L('Survive the cold', { food: 1, power: 7 }, [
        { type: 'eco-module', requires: { crew: 5, materials: 2, water: 2 } },
        { type: 'command-center', requires: { crew: 5, power: 7 } },
        { type: 'drill', tier: 2, requires: { crew: 6, research: 1 } },
        { type: 'cargo-depot', tier: 2, requires: { crew: 7, research: 1 } },
      ]),
      L('Launch', { food: 3, buildings: ['command-center'] }, [
        { type: 'landing-pad', requires: { crew: 7, power: 7, storage: 4, materials: 4 } },
        { type: 'heavy-rocket', requires: { crew: 8, buildings: ['landing-pad'] } },
      ]),
    ],
  },

  quartzia: {
    start: 'lander',
    network: { hub: 'habitat', links: ['research-lab'] },
    vehicle: 'crystal-rocket',
    traits: ['Crystals bend the light: solar +1 power', 'Crystals to cut: the crystal drill'],
    bonus: { 'solar-array': { power: 1 }, 'roof-solar': { power: 1 } },
    levels: [
      L('Shelter', null, [{ type: 'habitat' }]),
      L('Prism power', { buildings: ['habitat'] }, [
        { type: 'solar-array', requires: { crew: 3 } },
        { type: 'roof-solar', requires: { crew: 3 } },
        { type: 'roof-cargo', requires: { crew: 3 } },
        { type: 'water-tank', requires: { crew: 3, power: 2 } },
        { type: 'greenhouse', requires: { crew: 4, water: 2 } },
      ]),
      L('Labs and drills', { builds: 2 }, [
        { type: 'research-lab', requires: { crew: 3, power: 3 } },
        { type: 'drill', requires: { crew: 3, power: 3 } },
        { type: 'cargo-depot', requires: { crew: 4, materials: 2 } },
        { type: 'dish', requires: { crew: 3, power: 3 } },
        { type: 'generator', requires: { crew: 4, materials: 2 } },
      ]),
      L('Crystal science', { research: 3 }, [
        { type: 'drill', tier: 2, requires: { crew: 6, research: 3 } },
        { type: 'dish', tier: 2, requires: { crew: 6, research: 3, materials: 2 } },
        { type: 'cargo-depot', tier: 2, requires: { crew: 7, research: 3 } },
      ]),
      L('Cut the crystals', { materials: 4, research: 3 }, [
        { type: 'drill', tier: 3, requires: { crew: 6, research: 3, power: 5 } },
        { type: 'cargo-depot', tier: 3, requires: { crew: 7, materials: 6 } },
      ]),
      L('Launch', { materials: 6 }, [
        { type: 'landing-pad', requires: { crew: 8, power: 6, storage: 4, food: 1 } },
        { type: 'crystal-rocket', requires: { crew: 9, buildings: ['landing-pad'] } },
      ]),
    ],
  },

  pyros: {
    start: 'lander',
    network: { hub: 'habitat', links: ['command-center'] },
    vehicle: 'ember-rocket',
    traits: ['Scorching heat: no farm, no solar roofs; food from eco modules', 'Lava underground: geothermal power, steam gives 2 water'],
    bonus: { geothermal: { water: 2 } },
    levels: [
      L('Shelter', null, [{ type: 'habitat' }]),
      L('Heat shield', { buildings: ['habitat'] }, [
        { type: 'generator', requires: { crew: 3 } },
        { type: 'solar-array', requires: { crew: 3 } },
        { type: 'roof-cargo', requires: { crew: 3 } },
      ]),
      L('Tap the lava', { builds: 2 }, [
        { type: 'geothermal', requires: { crew: 3, power: 4 } },
        { type: 'drill', requires: { crew: 3, power: 4 } },
        { type: 'cargo-depot', requires: { crew: 4, materials: 2 } },
      ]),
      L('Live on fire', { power: 8, materials: 2 }, [
        { type: 'eco-module', requires: { crew: 4, water: 2, materials: 2 } },
        { type: 'command-center', requires: { crew: 4, power: 9 } },
        { type: 'dish', requires: { crew: 4, power: 9 } },
        { type: 'drill', tier: 2, requires: { crew: 5, research: 1 } },
        { type: 'cargo-depot', tier: 2, requires: { crew: 6, research: 1 } },
      ]),
      L('Harden', { food: 2, research: 2 }, [
        { type: 'drill', tier: 3, requires: { crew: 7, materials: 4 } },
        { type: 'cargo-depot', tier: 3, requires: { crew: 8, materials: 4 } },
      ]),
      L('Launch', { materials: 6, storage: 5 }, [
        { type: 'landing-pad', requires: { crew: 8, power: 9, research: 2, storage: 6 } },
        { type: 'ember-rocket', requires: { crew: 9, buildings: ['landing-pad'] } },
      ]),
    ],
  },

  aurora: {
    start: 'lander',
    network: { hub: 'habitat', links: ['research-lab', 'command-center'] },
    vehicle: 'starship',
    vehicleTier: 4,
    traits: ['Polar night: no solar power', 'The aurora charges the air: generators +1 power', 'Polar ice: the drill gives 2 water'],
    bonus: { generator: { power: 1 }, drill: { water: 2 } },
    levels: [
      L('Shelter', null, [{ type: 'habitat' }]),
      L('Through the night', { buildings: ['habitat'] }, [
        { type: 'generator', requires: { crew: 3 } },
        { type: 'wind-turbine', requires: { crew: 3 } },
        { type: 'roof-cargo', requires: { crew: 3 } },
      ]),
      L('The last base', { builds: 2 }, [
        { type: 'drill', requires: { crew: 3, power: 4 } },
        { type: 'research-lab', requires: { crew: 3, power: 6 } },
        { type: 'wind-turbine', tier: 2, requires: { crew: 4, materials: 2 } },
        { type: 'cargo-depot', requires: { crew: 4, materials: 2 } },
        { type: 'eco-module', requires: { crew: 4, materials: 2, water: 2 } },
      ]),
      L('Command', { research: 2, materials: 2 }, [
        { type: 'command-center', requires: { crew: 6, power: 8 } },
        { type: 'drill', tier: 2, requires: { crew: 7, research: 3 } },
        { type: 'cargo-depot', tier: 2, requires: { crew: 8, research: 3 } },
        { type: 'landing-pad-large', requires: { crew: 6, power: 8 } },
      ]),
      L('The starship', { buildings: ['command-center', 'landing-pad-large'] }, [
        { type: 'starship', requires: { crew: 8, materials: 4 } },
        { type: 'starship', tier: 2, requires: { crew: 9, storage: 4 } },
        { type: 'starship', tier: 3, requires: { crew: 9, materials: 4, power: 8 } },
        { type: 'starship', tier: 4, requires: { crew: 10, food: 2, research: 3, buildings: ['cargo-depot@2'] } },
      ]),
    ],
  },
};

export function getTree(planetId) {
  const tree = PLANET_TREES[planetId];
  if (!tree) throw new Error(`No tree for planet: ${planetId}`);
  return tree;
}

// Every offer of a tree, with the index of its level: [{ ...offer, level }].
export function offersOf(tree) {
  return tree.levels.flatMap((level, index) => level.offers.map((o) => ({ ...o, level: index })));
}

// The key of an offer: its type, or "type@tier" for an upgrade.
export const offerKey = (offer) => (offer.tier ? `${offer.type}@${offer.tier}` : offer.type);
