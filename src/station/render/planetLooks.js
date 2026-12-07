// How each planet looks: colours of the island, lights, the glow behind the
// island (the frame background) and the atmosphere effects. Colours of the
// first three picked from inspiration/planet-themes.png; Terra has an
// Earth-like palette of its own. The terrain features are in engine/planets.js.
//
// night (optional, planets with a day and night, engine/planets.js `day`):
// what their night changes from the default one (render/lighting.js NIGHT).
// palette.theme (optional): the colour the planet is known by, when it is
// not its ground (Aurora: dark tundra, but an aurora-green world). The edge
// glow and the background follow it (tests/generation.test.js [colours]).
// sky (optional): drawn in the background, behind the island: stars, and a
// planet hanging in the sky (render/effects.js).

export const PLANET_LOOKS = {
  ares: {
    palette: {
      ground: [0xd66a3e, 0xc85f38], // two close tones, mixed in soft blobs
      groundEdge: 0xb4532f, // the edge of the ground is a bit darker
      cliff: [0xb9532f, 0xa0462d, 0x8a3c30, 0x753438], // from the top edge down to the tip
      mountain: [0xb0502f, 0x96422d, 0x82382b], // from the foot to the top: darker
      rock: [0xa04a32, 0x86392b],
      tile: 0xf39a6a,
    },
    lights: {
      sky: 0xcbb4ff, ground: 0x4a2238, hemi: 1.25, // ambient: sky / ground colours
      sun: 0xffdcb4, sunIntensity: 2.6, // warm key light
      rim: 0xffb27a, rimIntensity: 1.1, // back light, the orange glow on the edges
      glow: 0xff9a5c, // fresnel glow colour (Glow lighting)
      environment: 0.55, exposure: 1.1, // soft light from the surroundings, brightness (Soft, Glow)
      bounce: 0xff9a6a, bounceIntensity: 0.7, // light bounced from below: lights the underside
    },
    // Night: a soft dusky blue, the red ground muted (no pink glowing edges).
    night: { sky: 0x2c2d42, rim: 0.3, glow: 0x8a8aa8, glowMix: 0.7, edges: 0.45, boost: 0.4 },
    // Frame background: a warm orange and white glow behind the island.
    background: 'radial-gradient(circle at 50% 45%, #7a3a3c 0%, #3d1a33 35%, #160b22 68%, #07040d 100%)',
    // Atmosphere (render/effects.js):
    // - bloom: strength, and radius (0 = tight around what shines, 1 = spread
    //   wide; the total light stays the same, so wider is also softer);
    // - floating particles: colours, number, size in px, drift in world units
    //   per second, opacity, twinkle 0..1, additive = glowing, bloom = feeds
    //   the bloom, above = how far above the highest point (cells) they start;
    //   optional: low (> 1 gathers them near the ground), fadeLow (share of the
    //   box, from the bottom, where they fade in; 0.15 by default);
    // - clouds (optional): see render/clouds.js.
    effects: {
      bloom: { strength: 0.45, radius: 0.4 },
      particles: { colors: [0xffd2a8, 0xff9a66], count: 30, size: 2.4, velocity: [0.25, 0.06, 0.15], opacity: 0.55, twinkle: 0.3, additive: true, bloom: false, above: 2 },
    },
  },
  glacius: {
    palette: {
      // Blue planet: blue and light blue ground with soft white-ish blobs.
      ground: [0x4f86c4, 0x6899d0, 0x95bce3],
      groundEdge: 0x406ea6,
      cliff: [0x5a8fca, 0x3f73b0, 0x2c5690, 0x1d3a66],
      mountain: [0x5f93cc, 0x6fa2d6, 0x86b6e0], // blue rock and ice
      snow: 0xeaf3fb, // snow only on the upper part of the mountains
      rock: [0xbfe9fb, 0x8fd3f2], // ice spikes
      // Frozen lakes, a little below the ground (render/islandMesh.js buildLakes):
      // thin pale ice at the edge, dark deep water seen through it in the middle,
      // a snowy bank on the far side, white cracks. The ice shines a little.
      lake: {
        depth: 0.065, // how far the ice lies below the ground (tiles): a thin bank on the far side
        water: [0xd4f0fb, 0xa4d6f0, 0x6cb0e0, 0x4a8fcc],
        bank: [0xdcebf8, 0x6d98c8],
        shore: 0xe8f5fc,
        cracks: 0xf6fbff,
        glow: [0.12, 0.05],
      },
      tile: 0x9cc4ec,
    },
    lights: {
      sky: 0x8fb8e8, ground: 0x1c2f55, hemi: 1.1,
      sun: 0xeef4ff, sunIntensity: 1.85,
      rim: 0x8ccaff, rimIntensity: 1.3,
      glow: 0x7cc4ff,
      environment: 0.3, exposure: 0.95, // the blue ground stays blue, not white
      bounce: 0x7cb8f0, bounceIntensity: 0.7,
    },
    // Night: a soft cold blue; the icy edges glow less (the snow still catches the moon).
    night: { sky: 0x24324c, moon: 0xc6d4ee, rim: 0.35, glow: 0x8fa4c8, edges: 0.5, environment: 0.35 },
    background: 'radial-gradient(circle at 50% 45%, #2f5f95 0%, #1a3358 35%, #0d1830 68%, #050a16 100%)',
    effects: {
      bloom: { strength: 0.45, radius: 0.4 },
      // Snowflakes, falling slowly from well above the peaks.
      particles: { colors: [0xffffff, 0xd8ecff], count: 60, size: 2.8, velocity: [0.08, -0.5, 0.05], opacity: 0.85, twinkle: 0.1, additive: false, bloom: false, above: 3 },
    },
  },
  nyxara: {
    palette: {
      // Violet leaning slightly to pink, not too saturated (inspiration/planet-themes.png, right).
      ground: [0x7a4a9c, 0x6c428e],
      groundEdge: 0x5c3880,
      cliff: [0x643f8a, 0x523477, 0x402a63, 0x30214d],
      mountain: [0x6d4793, 0x613f86, 0x55387a], // mesa walls
      moss: [0x3ca36f, 0x2f8a66], // bold green moss, on the mesa tops only
      rock: [0x4f4078, 0x685a98],
      mushroom: { stem: [0xbfe8dc, 0x9fd8cc], cap: [0xc06fd8, 0x9a62d6, 0x4fc3a8] },
      tile: 0xc3a0dc,
    },
    lights: {
      sky: 0xd0b8f0, ground: 0x2e1f48, hemi: 1.3,
      sun: 0xf6e4ff, sunIntensity: 2.5,
      rim: 0xb07cf0, rimIntensity: 1.3,
      glow: 0xb070f0,
      environment: 0.55, exposure: 1.15,
      bounce: 0xc084f0, bounceIntensity: 0.7,
    },
    // Night: a soft violet (the mushrooms and the moss shine in it).
    night: { sky: 0x2f2850, glow: 0x8f7cc4 },
    background: 'radial-gradient(circle at 50% 45%, #56327e 0%, #2f1d52 35%, #150e2b 68%, #06040e 100%)',
    effects: {
      // The mushroom caps are small and bright: a wide, soft bloom (radius 1)
      // spreads their light instead of a tight hot spot on each cap.
      bloom: { strength: 0.5, radius: 1.0 },
      // Glowing spores rising slowly, twinkling, up over the mesa tops.
      particles: { colors: [0x6dffc4, 0xe59bff], count: 30, size: 3.4, velocity: [0.03, 0.22, 0.02], opacity: 0.9, twinkle: 0.8, additive: true, bloom: true, above: 2.5 },
    },
  },
  terra: {
    palette: {
      // Earth-like: grass in three close greens.
      ground: [0x6aa843, 0x5c9a3b, 0x7bb54e],
      groundEdge: 0x4d8033, // darker grass along the edge (and the grass lip of the cliff)
      cliff: [0x6e4b30, 0x85603e, 0x6c4a31, 0x4a3323], // mud: dark topsoil, clay, deep earth
      strata: 0x9a7550, // lighter clay layers in the cliff
      topLedgesOnly: true, // grass on the cliff ledges near the top only, earth below
      mountain: [0x7a6a56, 0x85796b, 0x9a948c], // bare rock from the foot up: brown to grey
      grass: [0x5c9a3b, 0x4f8c34], // grassy foothills
      snow: 0xf4f7fa, // snow caps on the summits
      rock: [0x8e8983, 0x77726d], // grey boulders
      tree: {
        trunk: [0x6b4a2f, 0x5b3e28],
        pine: [0x2f6b3a, 0x3a7a40, 0x295d33], // conifers
        leaf: [0x5f9e3c, 0x75b049, 0x4d8a35], // round broadleaf trees
      },
      // A blue pond in its basin (render/islandMesh.js buildLakes): shallow
      // turquoise at the edge, deep blue in the middle, an earth bank on the
      // far side, a sandy shore. The water glints a little, the sand not at all.
      lake: {
        depth: 0.08, // how far the water lies below the ground (tiles): a thin bank on the far side
        water: [0x6cc4d0, 0x3d8fd1, 0x2a69ad, 0x1d4e8a],
        bank: [0x86643f, 0x4a3524],
        shore: 0xd9c98f,
        glow: [0.06, 0],
      },
      tile: 0xd8f0b0,
    },
    lights: {
      sky: 0xc4e2ff, ground: 0x3b4a2c, hemi: 1.2, // blue sky above, grass bounce below
      sun: 0xfff1da, sunIntensity: 2.4, // warm daylight
      rim: 0xf0ecc8, rimIntensity: 1.0,
      glow: 0xa3ad74, // soft sunlit glow on the edges (a bright green one made the mud look grassy)
      environment: 0.5, exposure: 1.05,
      bounce: 0xb89a70, bounceIntensity: 0.6, // warm light from below on the mud
    },
    // Its night: moonlit blue, the edges lit by the moon.
    night: { sky: 0x1d2a58, ground: 0x05070d, hemi: 0.4, moon: 0x8ea6ff, sun: 0.22, rim: 0.65, bounce: 0.4, environment: 0.22, exposure: 0.9, glow: 0x5f7cff, glowMix: 0.55, edges: 1, selfGlow: 0.5 },
    // A deep green-teal glow, like a living atmosphere.
    background: 'radial-gradient(circle at 50% 45%, #3d7a48 0%, #1e4232 35%, #0c1f1b 68%, #040a0a 100%)',
    effects: {
      bloom: { strength: 0.35, radius: 0.5 },
      // A little pollen in the sunlight.
      particles: { colors: [0xfff6c8, 0xeaffd2], count: 18, size: 2.2, velocity: [0.18, 0.04, 0.1], opacity: 0.6, twinkle: 0.4, additive: true, bloom: false, above: 1.5 },
      // White clouds drifting slowly above the island, a bit see-through, with
      // the wind: to the right, turned 22 degrees towards the viewer.
      clouds: { count: 3, speed: 0.008, heading: 22, opacity: 0.85, color: 0xffffff, shade: 0xc6d6ea },
    },
  },
};

// The Moon: grey-blue dust and harsh sunlight (no air: hard shadows, little
// ambient light), old craters everywhere, the Earth hanging in a black sky.
PLANET_LOOKS.luna = {
  palette: {
    // Cool grey regolith (a touch of blue), with darker "seas" (maria).
    ground: [0x8f959d, 0x858b94, 0x989da5],
    patches: { color: 0x676d77, scale: 2.8, cover: 0.38, strength: 0.65 },
    groundEdge: 0x6b717a,
    cliff: [0x7e848d, 0x666c76, 0x51575f, 0x3d424b],
    mountain: [0x7b818a, 0x8e949c, 0xa9aeb5], // old crater highlands: lighter towards the rims
    rock: [0x757b84, 0x60666f],
    // Craters (the marks on the ground, the bowls on tiles, the highland floors).
    crater: { rim: 0xb6bbc2, wall: 0x8b9199, floor: 0x6a707a },
    tile: 0xd5dbe4,
  },
  lights: {
    sky: 0x8a96ab, ground: 0x262b36, hemi: 0.9,
    sun: 0xffffff, sunIntensity: 2.6, // harsh white sunlight
    rim: 0xb8cff5, rimIntensity: 0.9,
    glow: 0xa6c6f0, // a faint cold blue on the edges
    environment: 0.3, exposure: 0.95,
    bounce: 0x8795ad, bounceIntensity: 0.65,
  },
  background: 'radial-gradient(circle at 50% 45%, #263040 0%, #141a26 35%, #080b12 68%, #020305 100%)',
  // Stars, and the Earth (blue oceans, green land, white clouds) lit from the left.
  sky: {
    stars: 90,
    planet: {
      x: 0.84, y: 0.14, radius: 0.055, // share of the frame
      ocean: ['#5fb0ec', '#1d4f9a'], land: ['#5f9f4a', '#78a957', '#5f9f4a', '#b8ab7a'], clouds: '#ffffff',
      halo: 'rgba(120, 180, 255, 0.35)', night: 'rgba(4, 8, 20, 0.88)', seed: 3,
    },
  },
  effects: {
    bloom: { strength: 0.3, radius: 0.4 },
    // No air: specks of dust glinting in the sun, barely moving, most of them
    // hanging low over the ground (low: gathered near the ground; fadeLow:
    // only the very bottom of the box fades out).
    particles: { colors: [0xffffff, 0xe2ecff], count: 36, size: 3.2, velocity: [0.02, 0.012, 0.015], opacity: 0.95, twinkle: 0.45, additive: true, bloom: true, above: 1, low: 2.2, fadeLow: 0.03 },
  },
};

// The beach world, hot and colourful: warm golden sand, sandstone cliffs
// turning terracotta, a turquoise lagoon pouring off the island in a
// waterfall, limestone sea stacks with grassy flowering tops, palm trees and
// flowering bushes, golden light from a low sun, small clouds.
PLANET_LOOKS.thalassa = {
  palette: {
    ground: [0xf4dfa6, 0xedd096, 0xf8e7bd], // warm golden sand
    groundEdge: 0xdab77c, // wet sand along the edge
    cliff: [0xe8c690, 0xd69f68, 0xb7744f, 0x7a4a45], // sand, apricot sandstone, terracotta
    strata: 0xf0c9a8, // rosy sandstone layers (cliff and stacks)
    mountain: [0xe3d6c4, 0xeee5d7, 0xf8f2e8], // pale warm limestone stacks
    tops: [0x5cbf4f, 0x3fa64a], // lush grass on the flat stack tops...
    topFlowers: [0xff4f9a, 0xffa53d, 0xfff06a], // ...dotted with flowers
    rock: [0xd9c4a4, 0xc0a886], // pale beach rocks
    palm: { trunk: [0xa07d52, 0x8b6a44], leaf: [0x3fae5a, 0x57c16a, 0x2f9950], coconut: 0x6b4a2b },
    // Flowering bushes (hibiscus, bougainvillea).
    bush: { leaf: [0x3f9f45, 0x2f8a3f, 0x56b357], flowers: [0xff4f9a, 0xff7ac8, 0xffa53d, 0xfff06a, 0xd94fff] },
    // The lagoon: pale turquoise shallows, deep blue-green middle, a white
    // foam line on the far bank, a sandy bank and shore.
    lake: {
      depth: 0.08, // how far the water lies below the ground (tiles)
      water: [0x7fe6dc, 0x2fc8cc, 0x189fc0, 0x10789f],
      bank: [0xd6b680, 0x9a7448],
      shore: 0xfff2d0,
      foam: 0xffffff,
      glow: [0.08, 0.02],
    },
    // The waterfall pouring off the lagoon's lip (animated, see buildWaterfall).
    waterfall: { color: 0x7fe6dc, foam: 0xffffff, opacity: 0.88 },
    tile: 0xc9a064, // darker than the sand, so the grid shows
  },
  lights: {
    sky: 0xffe2c4, ground: 0x6a4a3a, hemi: 1.25, // warm sky, warm sand bounce
    sun: 0xffe6c2, sunIntensity: 2.7, // golden afternoon sun
    rim: 0xffa66e, rimIntensity: 1.1, // coral back light
    glow: 0xeccb9a, // a soft sandy glow on the edges
    environment: 0.45, exposure: 1.0,
    bounce: 0xffb08a, bounceIntensity: 0.6, // warm light bounced off the sand
  },
  // A soft warm haze: muted sand and amber behind the island, dimming to a
  // warm dark brown (no violet: calm, not saturated).
  background: 'radial-gradient(circle at 50% 45%, #a3835f 0%, #5a4533 35%, #241b15 68%, #0b0806 100%)',
  effects: {
    bloom: { strength: 0.35, radius: 0.5 },
    // Golden sparkles and a few pink petals drifting in the warm breeze.
    particles: { colors: [0xfff0b8, 0xff9ec8], count: 26, size: 2.6, velocity: [0.2, -0.03, 0.12], opacity: 0.85, twinkle: 0.4, additive: false, bloom: false, above: 1.5 },
    // Small, cute clouds (smaller than Terra's: size = share of the frame
    // height), lit warm by the low sun.
    clouds: { count: 4, speed: 0.01, heading: 22, opacity: 0.85, color: 0xfffaf2, shade: 0xf3c9bb, size: [0.075, 0.11] },
  },
};

// The rose-quartz world: pearl-pink ground, mauve cliffs turning plum, low
// pearly hills crowned with clusters of giant crystal spires (rose, lilac,
// pearl, a touch of ice blue), small crystals and geodes, a milky quartz
// spring; soft light, prismatic glints in the air, a muted mauve sky.
PLANET_LOOKS.quartzia = {
  palette: {
    ground: [0xc993ad, 0xd4a2ba, 0xbe89a4], // dusty rose, not too saturated
    groundEdge: 0xa27390,
    cliff: [0xc890aa, 0xa96f90, 0x83527a, 0x5a3860], // mauve to plum
    strata: 0xf1dbe6, // pearly layers in the cliff
    mountain: [0xc897b0, 0xd8b0c4, 0xecd2df], // pearly hills, lighter at the top
    rock: [0x8a7390, 0x75607c], // grey-violet rock of the geodes
    // Crystals: rose, lilac, pearl, ice blue.
    crystal: [0xff8cc6, 0xc58cff, 0xffe2f1, 0x8fe0ff],
    // A milky quartz spring: pale lilac, deeper violet in the middle.
    lake: {
      depth: 0.07,
      water: [0xf5e1f1, 0xdcb7ea, 0xb78ddb, 0x9a70c9],
      bank: [0xc98fb0, 0x8f5f86],
      shore: 0xfbeaf2,
      glow: [0.18, 0.05],
    },
    tile: 0xa9718d, // darker than the ground, so the grid shows
  },
  lights: {
    sky: 0xffe6f4, ground: 0x4a2a45, hemi: 1.0,
    sun: 0xfff0f6, sunIntensity: 2.4, // soft pearly light
    rim: 0xffb8e0, rimIntensity: 1.1,
    glow: 0xeea6c8,
    environment: 0.4, exposure: 0.9,
    bounce: 0xd99bd0, bounceIntensity: 0.6,
  },
  // A muted mauve sky (calm, not saturated).
  // Its night: moonlit blue, its crystals glowing (the first night, kept as it was).
  night: { sky: 0x1d2a58, ground: 0x05070d, hemi: 0.4, moon: 0x8ea6ff, sun: 0.22, rim: 0.65, bounce: 0.4, environment: 0.22, exposure: 0.9, glow: 0x5f7cff, glowMix: 0.55, edges: 1, selfGlow: 0.5, boost: 1 },
  background: 'radial-gradient(circle at 50% 45%, #6e4a64 0%, #3e2a44 35%, #1a1226 68%, #07050c 100%)',
  effects: {
    // The crystal tips are small and bright: a wide, soft bloom.
    bloom: { strength: 0.5, radius: 0.8 },
    // Prismatic glints: tiny sparkles, pink and ice blue, twinkling strongly.
    particles: { colors: [0xffd6ec, 0xb8f4ff], count: 30, size: 2.6, velocity: [0.03, 0.12, 0.02], opacity: 0.95, twinkle: 0.9, additive: true, bloom: true, above: 2 },
  },
};

// The volcanic world: black basalt and grey ash, a volcano with lava glowing
// in its crater and lava rivers down its slopes, smaller cinder cones, a lava
// pool with a dark crust, glowing cracks on the rim, molten veins in the
// cliff, basalt columns, obsidian and ember rocks; embers rising in a red-black sky.
PLANET_LOOKS.pyros = {
  palette: {
    theme: 0xff6a2a, // a lava world (the ground is black basalt)
    ground: [0x2e2829, 0x38302f, 0x282324], // black basalt
    patches: { color: 0x5b5250, scale: 2.2, cover: 0.3, strength: 0.5 }, // grey ash
    groundEdge: 0x2a2424,
    cliff: [0x3b3232, 0x2e2628, 0x241e20, 0x1b1517],
    veins: { color: 0xff6a1c, share: 0.07, glow: 0.9 }, // molten veins deep in the cliff
    mountain: [0x3a3030, 0x2f2829, 0x4a3c38], // dark cones, ash towards the top
    rock: [0x3c3434, 0x2e2828],
    basalt: [0x3a3436, 0x2f2a2c, 0x45393a], // basalt columns
    obsidian: [0x16131a, 0x2a2230], // black glass
    ember: 0xff7a22,
    // Lava: its glowing colour, the darker crust of the rivers, how much it
    // glows; the colour of the cracks on the rim.
    lava: { hot: 0xffa23a, crust: 0xd8420f, glow: 0.9, crack: 0xff7a22 },
    // The lava pool: a dark crust at the edge, bright yellow-orange in the
    // middle (hottest), dark cracks of crust across it.
    lake: {
      depth: 0.05,
      water: [0xb8360c, 0xff6a1a, 0xffa030, 0xffd060],
      bank: [0x2a1f1e, 0x5a1c0a],
      shore: 0x1c1616,
      cracks: 0x4a1a0c,
      glow: [0.85, 0],
    },
    tile: 0x8a6a60,
  },
  lights: {
    sky: 0x6a4040, ground: 0x2a0a05, hemi: 0.8,
    sun: 0xffe2cc, sunIntensity: 1.8, // a hazy sun through the smoke
    rim: 0xff6a2a, rimIntensity: 1.1, // lava light on the edges
    glow: 0xd9561f, // lava light on the silhouettes
    environment: 0.25, exposure: 1.0,
    bounce: 0xff5a1a, bounceIntensity: 0.9, // lava light from below
  },
  // Deep red and black: smoke lit by the lava.
  background: 'radial-gradient(circle at 50% 45%, #5a2018 0%, #2e1010 35%, #120606 68%, #050202 100%)',
  effects: {
    bloom: { strength: 0.6, radius: 0.6 },
    // Embers rising from the lava, flickering.
    particles: { colors: [0xffc04a, 0xff5a1f], count: 40, size: 2.8, velocity: [0.06, 0.45, 0.03], opacity: 0.9, twinkle: 0.7, additive: true, bloom: true, above: 2 },
  },
};

// The far north at night: dark teal tundra with snow, black needle peaks with
// snowy couloirs, snow-dusted pines, a still dark lake mirroring the aurora,
// and the aurora itself: curtains of green and violet light waving over the
// island (render/effects.js), lighting every edge green from behind.
PLANET_LOOKS.aurora = {
  palette: {
    theme: 0x45e6a0, // an aurora-green world (the ground is dark tundra)
    ground: [0x35605a, 0x3d6a5e, 0x2f5856], // tundra moss, blue-green in the night
    patches: { color: 0xc9d8ea, scale: 1.9, cover: 0.22, strength: 0.4 }, // snow patches
    groundEdge: 0x2a4a4a,
    cliff: [0x34495a, 0x2a3a4e, 0x212c42, 0x1a2036], // dark slate
    mountain: [0x33404f, 0x3d4a5c, 0x4b586c], // dark rock
    grass: [0x33594f, 0x2c5049], // tundra at the foot of the peaks
    snow: 0xe4edfb,
    snowLine: 0.42, // snow lower down than on Terra, in the couloirs
    snowGlow: 0.16, // the snow catches the aurora light
    rock: [0x4a5568, 0x3b4456],
    rockSnow: 0xe4edfb, // snow on the boulders
    tree: { trunk: [0x4a3a30, 0x3e3028], pine: [0x1f4a45, 0x245449, 0x1b3f3c], snow: 0xeef4ff },
    // A still, dark lake mirroring the aurora (glowing streaks), a snowy shore.
    lake: {
      depth: 0.08,
      water: [0x2f6f78, 0x1b4a63, 0x10304a, 0x0a2036],
      bank: [0x2a4a4a, 0x16292b],
      shore: 0xd8e4f2,
      reflections: [0x5dffb0, 0x3de0ff, 0xc77bff],
      glow: [0.1, 0.04],
    },
    tile: 0xbfe9dc,
  },
  lights: {
    sky: 0x3a4f8a, ground: 0x0d1a1a, hemi: 1.0, // night sky above, dark tundra below
    sun: 0xb8c8ff, sunIntensity: 1.8, // moonlight
    rim: 0x5dffb0, rimIntensity: 1.3, // the aurora behind the island: green edges
    glow: 0x33c98c, // aurora green on the edges (darker: the back light is green already)
    environment: 0.35, exposure: 1.12,
    bounce: 0x9a6bff, bounceIntensity: 0.55, // violet from the aurora's upper curtains
  },
  // Night sky: a faint green glow behind the island, deep indigo around it.
  background: 'radial-gradient(circle at 50% 45%, #123c3c 0%, #0f1d3a 38%, #070a1f 70%, #020208 100%)',
  // Stars, and the aurora (drawn live: render/effects.js buildAurora):
  // colours from its lower edge up, how bright, how fast it waves, and where
  // it hangs (share of the frame height, from the bottom).
  sky: {
    stars: 110,
    aurora: { colors: [0x3dff9c, 0x35d8ff, 0xb26bff], strength: 0.8, speed: 1.0, height: [0.6, 0.95] },
  },
  effects: {
    bloom: { strength: 0.55, radius: 0.7 },
    // Slow snow, some flakes catching the green light.
    particles: { colors: [0xf2f8ff, 0x9dffd4], count: 45, size: 2.6, velocity: [0.05, -0.28, 0.03], opacity: 0.85, twinkle: 0.4, additive: true, bloom: false, above: 2.5 },
  },
};

// How the buildings look on each planet (render/buildingLook.js): one palette
// for every model of the base, so a base looks of a piece, and each planet has
// its own style. Roles: hull (the white shell), metal (light grey parts), dark
// (dark grey parts), deep (near black), accent (bands, tanks, pad rims),
// accent2 (crates, boxes, second colour), solar (the cells of the solar
// panels: not always blue, for fun), light (windows, indicator lights,
// lamps: what glows). lightLevel 0..1: how much the base's lights shine (a
// little by day, much more on the dark worlds). Not the planet's own colour:
// a look that goes well with it.
const BUILDINGS = {
  // White with a warm signal red and a sunny gold (red pops on the green),
  // graphite solar cells, warm lights.
  terra: { hull: 0xf3f1ed, metal: 0xc8c6c2, dark: 0x4f5359, deep: 0x2b2d31, accent: 0xe0503e, accent2: 0xf2b632, light: 0xffd68a, solar: 0x3b4350, lightLevel: 0.35 },
  // Apollo: silver and gold foil, cold white lights.
  luna: { hull: 0xeceff3, metal: 0xb8bec7, dark: 0x4b515b, deep: 0x23272e, accent: 0xd9a441, accent2: 0x8b96a6, light: 0xe6f4ff, solar: 0xb08a3a, lightLevel: 0.85 },
  // Off-white with teal and ocean blue: cool against the red planet, cyan lights.
  ares: { hull: 0xf0ebe5, metal: 0xc4c0bb, dark: 0x444a54, deep: 0x252a31, accent: 0x1fb5a8, accent2: 0x2b7fa8, light: 0x9ff6ff, solar: 0x1c7f78, lightLevel: 0.5 },
  // Holiday: warm white, coral and turquoise, warm lights.
  thalassa: { hull: 0xfcf8f0, metal: 0xd3cec4, dark: 0x5b6470, deep: 0x2f353d, accent: 0xff7a59, accent2: 0x2bb3b1, light: 0xffdcaa, solar: 0xd0654a, lightLevel: 0.35 },
  // Lilac-grey with neon mint and violet, mint lights.
  nyxara: { hull: 0xdcd6ea, metal: 0xa49dbd, dark: 0x3b3552, deep: 0x1f1a2e, accent: 0x3ee6a0, accent2: 0x9d5cff, light: 0x7dffcf, solar: 0x5a3aa8, lightLevel: 0.9 },
  // White with high-visibility orange and red, warm cosy lights in the cold.
  glacius: { hull: 0xf5f8fc, metal: 0xc2ccd8, dark: 0x3d4d63, deep: 0x1f2a38, accent: 0xff8a2a, accent2: 0xd64a36, light: 0xffdfa6, solar: 0x34506e, lightLevel: 0.8 },
  // Pearl with gold and amethyst, pink lights.
  quartzia: { hull: 0xfbf5f7, metal: 0xd7ccd4, dark: 0x4d4258, deep: 0x2a2232, accent: 0xcfa64e, accent2: 0x7d5cc0, light: 0xffd7f0, solar: 0x6a4aa8, lightLevel: 0.65 },
  // Heat-proof ceramic and graphite, amber accents, orange lights.
  pyros: { hull: 0xd9d3cd, metal: 0x8e8984, dark: 0x33302f, deep: 0x1c1a1a, accent: 0xffae1f, accent2: 0x3a3a40, light: 0xffa450, solar: 0x262326, lightLevel: 1 },
  // Polar research: white, aurora green and violet, green lights.
  aurora: { hull: 0xe9eff6, metal: 0xb5bfcc, dark: 0x2e3a4c, deep: 0x1a2230, accent: 0x2fd98f, accent2: 0x7a66ff, light: 0xa8ffd8, solar: 0x176b4f, lightLevel: 1 },
};
// The crew on each planet (render/crew.js): its suit (white, orange, dark),
// the colour of its helmet lamps (cold: white, blue, green; red on Pyros;
// never orange), and the colour its names are written in over the island
// (main.js: light, and in the planet's mood, to read on its ground).
const CREW = {
  terra: { suit: 'white', lamp: 0xeef4ff, name: '#fff3c4' },
  luna: { suit: 'white', lamp: 0xe6f0ff, name: '#cfe6ff' },
  ares: { suit: 'white', lamp: 0xc6f2ff, name: '#aef6ff' },
  thalassa: { suit: 'dark', lamp: 0xf2f6ff, name: '#fff0d6' },
  nyxara: { suit: 'dark', lamp: 0x9cffe0, name: '#9cffd6' },
  glacius: { suit: 'orange', lamp: 0xd2e6ff, name: '#ffd9a8' },
  quartzia: { suit: 'white', lamp: 0xffe0f4, name: '#ffd6f0' },
  pyros: { suit: 'orange', lamp: 0xff6a5c, name: '#ffc48a' },
  aurora: { suit: 'dark', lamp: 0x7ff0e0, name: '#a8ffd8' },
};
// Lamp posts in another colour than the other lights (optional): Aurora's
// blue-green, more coloured.
const LAMPS = { aurora: 0x5fe6d0 };
for (const [id, look] of Object.entries(PLANET_LOOKS)) look.crew = CREW[id];

// With the planet's rock (rubble around the drill's pit) and a crystal colour.
for (const [id, look] of Object.entries(PLANET_LOOKS)) {
  look.buildings = { id, ...BUILDINGS[id], rock: look.palette.rock[0], crystal: look.palette.crystal?.[1] ?? BUILDINGS[id].light, ...(LAMPS[id] ? { lamp: LAMPS[id] } : {}) };
}

export function getLook(planetId) {
  return PLANET_LOOKS[planetId] ?? PLANET_LOOKS.ares;
}
