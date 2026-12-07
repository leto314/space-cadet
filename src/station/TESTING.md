# Testing

There are 5 test files, run together by `tests/run.js`. Each one can also be
run alone (`node tests/run.js environment`, `... game`, and so on): its last
line is then the one in the third column.

|File|Tests|Expected result (run alone)|What it checks|
|-|-|-|-|
|`tests/environment.test.js`|20|`ALL 20 TESTS PASSED`|The project can run here: Node version (18.19+ or 20.6+), three.js, model files, licences, asset list, buildings that fit on their footprint (vehicles on their pad, roofs covering the module roof, the farm under its dome), landers without their legs, building palettes and lights, models built in code (the astronaut too), a vehicle of its own per planet (tall rockets), the fixed pool of lights, engine independent from the browser|
|`tests/game.test.js`|16|`ALL 16 TESTS PASSED`|The game as the player plays it (`game/controller.js`), in Node with a fake view and page: a new base, building, waking the crew, moving buildings with a mouse and with a finger, naming the crew and the names over the heads, the time of day, the day paused, everything stopped, the flight to the next planet (boarding, take-off, cruise with the landing got ready meanwhile, landing)|
|`tests/generation.test.js`|68|`ALL 68 TESTS PASSED`|The generated islands match what was asked: grid, shape, mountains, decorations, planet colours, meshes, what fits in the frame (also while the camera sways or is dragged), atmosphere (effect settings, clouds), lighting, seeds; and the looks of the day and night, the crew and the trails|
|`tests/platform.test.js`|51|`ALL 51 TESTS PASSED`|The game reaches the device only through the platform (`platform/`): storage and settings, assets, the game's clock and its modes, input and gestures (tap, drag, long press), the screen; the textures drawn in plain JavaScript (`render/pixels.js`), three.js imported one way (see below)|
|`tests/progression.test.js`|62|`ALL 62 TESTS PASSED`|The journey: planet order, the site plan, the planet trees in levels, building, clearing the tiles, lamp posts, moving buildings, the launch checklist, flying; the crew (roles, how it grows, waking it up, where it stands), the time of day, walking (ways, trails), the crew's life (work spots, its day, the night watch, gravity), the crew's names, boarding the vehicle|
|All of them (`node tests/run.js`)|217|`ALL 217 TESTS PASSED`||

`tests/run.js` prints a plain report that ends with `ALL N TESTS PASSED` or
`X TESTS PASSED, Y TESTS FAILED` (plus the list of failed tests and why).
Nothing to install: only Node 18.19 or newer (20.6 or newer for Node 20).
The files run side by side (about 50 seconds for all of them on 4 cores);
the results are printed file by file at the end.

### What came with the crew, the time of day and the walks

These tests came with the crew (astronauts, their names), the day and night
cycle, the paths and the walks. Nothing changed in the environment file (its
test of the models built in code now also builds the astronaut).

|File|Group|Tests|About|
|-|-|-|-|
|`generation.test.js`|`\[night]`|3|Which planets have a night; soft nights (not too saturated, not black); the base's lights not too concentrated at night|
|`generation.test.js`|`\[crew]`|1|The crew's look per planet: suits, helmet lamps never orange, names in a light colour|
|`generation.test.js`|`\[trails]`|1|The paths look trodden into the ground (floor, far bank, near lip), lying on the ground along the ways|
|`progression.test.js`|`\[crew]`|6|Roles, where the crew stands, making way for a building put down, how the crew grows, newcomers, helmets where there is no air|
|`progression.test.js`|`\[time]`|2|The length of a day, which planets have day and night, the light following the hours smoothly|
|`progression.test.js`|`\[walk]`|3|Every building reached on foot (the site plan's walking rule), the ways (never through a building or a lamp post), the trails|
|`progression.test.js`|`\[life]`|5|Work spots, the crew's day, the night watch, its lamp only in the dark, gravity|
|`progression.test.js`|`\[names]`|2|Naming the crew (15 characters at most, tidied, "Crew Member n" by default), names kept by crew number and taken to the next planet|

That is 23 tests (5 in `generation.test.js`, 18 in `progression.test.js`).

### The platform

`tests/platform.test.js`, by group (the name of each test starts with it):

|Group|Tests|What it checks|
|-|-|-|
|`\[platform]`|3|The five parts, complete in the browser and memory versions; the game and the lab page start with the browser's|
|`\[storage]`|7|Only the platform touches localStorage; the settings keep their keys, defaults and values; a storage that fails never stops the game|
|`\[assets]`|5|Only the platform loads files; JSON, images, models; the models read through it (once each)|
|`\[clock]`|9|Only the platform reads the time; one time per picture; the world's time, the day's and the real time, and the modes (the day paused, everything stopped); the page starts the game, whose loop reads the clock; the crew's lights, the waterfall and the beacons blink and flow with the world's time|
|`\[input]`, `\[display]`|15|Only the platform listens to the pointer and keys; frame pixels; right click, keys; tap, drag, long press, a second finger ignored|
|`\[textures]`|10|No browser canvas left in the textures; drawing in plain JavaScript (colours, gradients, shapes with smooth edges, clipping, see-through paint, the texture out); the halos, the frame background (gradient, stars, the Earth), the night sky, the recoloured atlas, the light masks|
|`\[imports]`|2|three.js imported one way (`'three'`) everywhere; every file of `render/` loads in Node|

A scan test that fails says what is left and where (file and line), for
example `1 clocks outside the platform left: main.js:688: ...`.

### The game as the player plays it

`tests/game.test.js`, by group:

|Group|Tests|What it checks|
|-|-|-|
|`\[game]`|2|A new base (its planet, island, journey box, yard hint, the morning hour); building (the message, the building dropping in)|
|`\[wake]`|2|Who can be woken (the message), waking one (it comes out); Terra to the launch, waking the crew on the way|
|`\[flight]`|3|"Fly to": boarding, take-off, cruise (the landing got ready meanwhile), nothing else played; "Land on": the new planet; a dropship flies away; a new base ends a flight|
|`\[mouse]`|3|Right-click, a click on a waiting building turns it, dragging it; its name in the bar, R, Escape; dragging the camera|
|`\[touch]`|3|A long press picks up and carries (landing above the finger, floating); let go without moving, a tap turns, red: back to the yard; a quick tap is not a long press, the bar's buttons|
|`\[names]`|1|Naming an astronaut; the names over the heads (not on the way home, not while being named)|
|`\[time]`|2|The hours, the slider, the day paused, everything stopped, and back; a new base starts at its morning hour|

### Also new

|File|Group|Tests|What it checks|
|-|-|-|-|
|`progression.test.js`|`\[move]`|1|Turning a waiting building (a tap or a click on it in the yard): its next turn, round and back, its footprint with it; it goes down turned so|
|`progression.test.js`|`\[names]`|1|On its way home a crew member is "homeward" (its name is hidden then); never on its way out, at work or on the night watch's rounds|
|`progression.test.js`|`\[flight]`|2|Rockets go up, dropships fly away; boarding: everyone walks to the pad over free ground (out of a door when home, through home when cut off) and goes in, all within a few seconds|
|`progression.test.js`|`\[wake]`|3|Two land awake, the buildings bring room, the crew wakes one at a time (in order), a new planet starts with two; buildings ask for crew awake (locked until woken); those numbers never block the player and each vehicle needs more than two|

## Run the tests

### On Linux

1. Open a terminal.
2. Go to the project folder:

```
   cd /workspace/space-station
   ```

3. Run all the tests:

```
   node tests/run.js
   ```

4. Or run only one file:

```
   node tests/run.js environment
   node tests/run.js game
   node tests/run.js generation
   node tests/run.js platform
   node tests/run.js progression
   ```

5. Read the last lines:

   * all the tests: `ALL 217 TESTS PASSED`;
   * `environment`: `ALL 20 TESTS PASSED`;
   * `game`: `ALL 16 TESTS PASSED`;
   * `generation`: `ALL 68 TESTS PASSED`;
   * `platform`: `ALL 51 TESTS PASSED`;
   * `progression`: `ALL 62 TESTS PASSED`.

   (The whole run takes about a minute: the generation and progression tests
build hundreds of islands and bases; the files run side by side.)

### On Windows

1. Open PowerShell (Start menu, type `powershell`, press Enter).
2. Go to the project folder (use your own path):

```
   cd C:\\path\\to\\space-station
   ```

3. Run all the tests:

```
   node tests/run.js
   ```

4. Or run only one file:

```
   node tests/run.js environment
   node tests/run.js game
   node tests/run.js generation
   node tests/run.js platform
   node tests/run.js progression
   ```

5. Read the last lines: the same results as on Linux (`ALL 217 TESTS PASSED`
for all of them; 20, 16, 68, 51 and 62 for each file).

(`npm test` does the same as step 3, but PowerShell sometimes blocks `npm`: use `node`.)

## Check the progression only

To test only the journey, the build menu and the crew (the progression), type
the word `progression` after `node tests/run.js`:

1. Open a terminal (Linux) or PowerShell (Windows).
2. Go to the project folder (`cd /workspace/space-station`, or your own path on Windows).
3. Type:

```
   node tests/run.js progression
   ```

4. Read the last lines: `ALL 62 TESTS PASSED` means the progression is fine.
The tests are listed by group: `\[route]` (order of the planets), `\[tree]` (the
trees of the planets, in levels), `\[plan]` (where every building goes),
`\[start]`, `\[build]` (building, clearing, lamp posts), `\[move]` (moving
buildings, turning a waiting one), `\[travel]`, `\[crew]` (the crew: roles, how
it grows, where it stands, making way for a building put down, helmets),
`\[time]` (the time of day), `\[walk]` (every building reached on foot, the
ways, the trails), `\[life]` (work spots, the crew's day, the night watch,
gravity), `\[names]` (the crew's names, hidden on the way home), `\[wake]`
(waking the crew, the crew the buildings ask for), `\[flight]` (how each
vehicle leaves, boarding).

What the main checks are, and which test does it:

|Check|Test (name in the report)|
|-|-|
|No blockage: the island can always be filled with what is needed, and the base is ready to leave|`\[build] no blockage: on every island, everything planned can be built, every spot gets filled, and the base is ready to leave` (30 islands per planet)<br>`\[build] never stuck: whatever the player builds, in any order, the vehicle can still be built (the roofs are the only lasting choice)` (every way of filling the roofs, on every planet)<br>`\[travel] the whole journey, Terra to Aurora; it ends there, with the starship built`|
|A longer, harder tree planet after planet|`\[build] each planet takes a little longer: 5 builds to launch on Terra, then more and more, 17 on Aurora` (the fewest builds, found by a search, `engine/solver.js`)<br>`\[tree] the bases grow with upgrades, not over the island...`<br>`\[build] levels open one after the other...`<br>`\[build] upgrades happen in place...`|
|A fixed organisation of the buildings, decided before anything is built (roofs excepted: any roof goes on any built module)|`\[plan] every island gets a spot for everything its planet allows, on buildable tiles, never shared`<br>`\[plan] the same seed gives the same plan; it is plain JSON`<br>`\[build] fixed organisation: the plan is made before anything is built, never changes, and each building lands on its planned spot whatever the order`|
|The cleaning button works|`\[build] clearing the decorations off the tiles frees them for later; the plan and the rest stay` (what the button does, and the number of tiles it shows; the click itself needs a browser and is not tested)|
|Moving buildings: picked up with what stands on them, put down only where they fit, nothing planned lost, the base never blocked|`\[move] picking a building up...`<br>`\[move] putting a building down: only on free buildable tiles, in its turns, never across a tunnel in use; back on its spot gives the same plan`<br>`\[move] moving buildings around never blocks the base...` (random moves on 27 islands, then everything is built)<br>`\[move] a tunnel is laid again when a module comes back in line with the hub...`|
|While buildings wait to be put down, nothing else happens (no building, upgrading, clearing, flying)|`\[move] picking a building up...`|
|Lamp posts come with the base, never inside a building|`\[build] lamp posts come with the base: none on a new base, one more every two buildings, each by a building that stands, on free tile corners`|
|Habitat first, tunnels, cables, close together, facing the viewer|`\[build] where the crew arrives by lander, the habitat comes first...`, `\[plan] the network...`, `\[plan] cables...`, `\[plan] close together...`, `\[plan] every building shows its front to the viewer...`|
|The crew: every building it looks after has a role; it stands on free tiles next to the buildings, never on a spot of the plan or a tunnel; a building put down where crew members stand (or walling them in) sends them to the nearest free tile reached on foot, the others stay|`\[crew] every building the crew looks after has one role...`<br>`\[crew] where the crew stands...`<br>`\[crew] a building put down where crew members stand...`|
|The crew grows with the base: two land, each role with its first station, free crew with the modules; never more than the planet allows, nobody leaves; newcomers next to their station, at most two on a tile; no helmet where there is air|`\[crew] the crew grows with the base...`<br>`\[crew] newcomers...`<br>`\[crew] the crew breathes without a helmet...`|
|The time of day: a day lasts 3 minutes; day and night on five planets, fixed light on Luna, Thalassa, Pyros (day) and Aurora (night), hours counting everywhere; the light changes smoothly|`\[time] a day lasts 3 minutes...`<br>`\[time] the light follows the hours...`|
|Walking: every building can be reached on foot from the modules (the walking rule of the site plan, kept on nearly every island); the ways start at a door of home, end at the post, go over free ground only, never closer than a margin to a building or a lamp post (also after the player moves buildings); the trails follow them|`\[walk] generation...`<br>`\[walk] ways...`<br>`\[walk] trails...`|
|The crew's life: work spots close to its building and facing it (on top of the water tank and the cargo stack, on the small pad, inside the farm through its tunnel; never on another building); its day (out between 6:00 and 8:00, moving between its spots, home between 17:30 and 19:30; never faster than its pace, no jump from place to place, clear of the buildings on its way; the crew follows a building that is moved); the night watch (two or three, free crew first, a loop clear of the buildings, home before dawn and work; a lamp only in the dark: never on Luna, Thalassa, Pyros); gravity (the Moon lowest, jumps higher and slower)|`\[life] work spots...`<br>`\[life] the day...`<br>`\[life] the night watch...`<br>`\[life] the night watch lights its lamp only in the dark...`<br>`\[life] gravity...`|
|The crew's names: at most 15 characters, tidied, "Crew Member n" by default (never shown over the island); kept by crew number; they go to the next planet with the crew, whatever the role there|`\[names] a name...`<br>`\[names] names are kept by crew number...`|

## Make a test fail on purpose

Change one line, run the tests, see them fail, then put the line back and
check that everything passes again (`ALL 217 TESTS PASSED`). Use a text
editor (VS Code, Notepad...). Each example below breaks tests in two files
with a single line: what the player sees is checked in `game.test.js`, the
rule behind it in `progression.test.js` or `platform.test.js`.

### Example 1 (waking the crew): everyone awake from the start

1. Open `engine/progression.js`.
2. Go to line 60 (in `startBase`, the function that makes a new base):
`  base.awake = CREW_GROWTH.start.length;`
3. Put `//` in front of it (it becomes a comment, not run):
`  // base.awake = CREW_GROWTH.start.length;`
and save.
4. Run `node tests/run.js`.
5. Result: `213 TESTS PASSED, 4 TESTS FAILED` (alone: `game` 14 passed and 2
failed, `progression` 60 passed and 2 failed), failed tests:

   * `[game.test.js] \[wake] a building bringing room for crew: the message says who can be woken; waking: one crew member comes out (the message, the crew box, the view)`,
reason `nobody to wake up: "Cargo Stack built."`;
   * `[game.test.js] \[wake] Terra to the launch: the landing pad needs 4 awake, the rocket 5; the player wakes them up on the way`,
reason `the landing pad was built without waking anyone`;
   * `[progression.test.js] \[wake] two land awake; the buildings bring room for more, who sleep until woken one at a time (in the order they came); only the awake are out; a new planet starts with two again, names kept`,
reason `cargo-1 came out without being woken`;
   * `[progression.test.js] \[wake] buildings ask for crew awake: locked until enough are woken (the card says so), open once they are; the launch needs the whole crew on Terra`,
reason `the landing pad can be built with 4 awake`.

   Why: this line says how many crew members are awake on a new base: the
two who land (`CREW_GROWTH.start`: the commander and an engineer). Without
it, the base has no count of who is awake, and `awakeCount` then takes the
whole room the buildings bring (a base that never counted is all awake):
every newcomer comes out at once, as before the waking was added. So the
Cargo Stack brings its cargo handler straight out (nobody is left to wake up:
the message no longer says "can be woken up"), and the landing pad, which
needs 4 awake, can be built without pressing "Wake up" once. The game tests
see it from the player's side (the message, the build), the progression
tests from the rules' side (who is out, what can be built).
6. Remove the `//` and save.

### Example 2 (time stop): "Stop everything" stops the wrong thing

1. Open `platform/clock.js`.
2. Go to line 37 (in `tick`, read once per picture):
`      if (mode === 'stop') held.time += realDt;`
3. Change `'stop'` to `'day'`:
`      if (mode === 'day') held.time += realDt;`
and save.
4. Run `node tests/run.js`.
5. Result: `215 TESTS PASSED, 2 TESTS FAILED` (alone: `game` 15 passed and 1
failed, `platform` 50 passed and 1 failed), failed tests:

   * `[game.test.js] \[time] the hours go by (a day is 3 minutes); the slider jumps to an hour; the day paused: the hour stays, the world goes on; everything stopped: the world too; and back`,
reason `the world stood still (7.5 s) while only the day was paused`;
   * `[platform.test.js] \[clock] modes: the day paused (the hour stays, the world goes on), everything stopped (only the real time goes on), and back: no jump, each time goes on from where it stopped`,
reason `the day paused, yet the world's time stood still at 1`.

   Why: the clock keeps three times. `time` is the world's (clouds,
particles, turbines, the crew's moves, the flight); `day` is the hour's; `real`
always runs (the camera). This line holds the world's time back while its
mode is `'stop'` (the "Stop everything" button, ■). With `'day'`, it is held
back when only the day is paused (❚❚): pausing the day would freeze the
whole base instead of letting it live on, and "Stop everything" would let the
world go on. The platform test checks the clock alone, second by second; the
game test presses the buttons as the player does and looks at what the
picture would get (the world's time).
6. Put `'stop'` back and save.

### Example 3 (touch screen): a long press that takes too long

1. Open `platform/gestures.js`.
2. Go to line 25 (the rules of the gestures, `GESTURES`):
`  longPress: 0.5, // seconds`
3. Change `0.5` to `1.5` and save.
4. Run `node tests/run.js`.
5. Result: `215 TESTS PASSED, 2 TESTS FAILED` (alone: `game` 14 passed and 2
failed), failed tests:

   * `[game.test.js] \[touch] a long press let go without moving: it waits in the yard; a tap on it there turns it; dragged from there onto a building: red, back in the yard (it says why)`,
reason `a finger held 0.67 s did not pick the building up`;
   * `[game.test.js] \[touch] a quick tap is not a long press; a finger dragging empty ground turns the camera; the bar has Turn and Put aside while placing`,
reason `a finger held 0.67 s did not pick the building up`.

   Why: this is how long a finger must stay still on a building to pick it
up on a touch screen. The game tests hold a finger down for 40 pictures (two
thirds of a second, what a player does for a "long press") and expect the
building to be picked up. At 1.5 seconds, it is not: the player would think
the long press does not work. The gesture tests of `platform.test.js` still
pass: they read the value from `GESTURES` and follow it (they check how a
long press works, whatever its length; the game tests check that it feels
right).
6. Put `0.5` back and save.
