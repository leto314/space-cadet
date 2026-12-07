# Roadmap

What comes next for Space Cadet, roughly in order. The list grows as new ideas come up.

## Calibration

- [ ] **Mission difficulty.** Each module's load, the mission's target load and the per-module rhythms (e.g. "a
  panel every 22 s") are first guesses. Some missions are currently too hard. Playtest them, then pin the values in
  tests (see the open decisions in [`scripts/missions/README.md`](scripts/missions/README.md)).
- [ ] **Daily game difficulty.** Tune each daily game's progression (speeds, sizes, stages) so that a typical
  player lands in a sensible score range and the best players are still challenged. Some daily games are currently
  too easy.
- [ ] **Scores.** Settle how each daily game turns a play into its 0–1000 score, how module performances are weighed
  into the mission score, and how both feed the Cadet Score.

## Statistics across the app

- [ ] **No more statistics after each game.** A game ends on its result; the numbers live in the Statistics page.
- [ ] **A richer Statistics page.** More detail per competence and per game: trends, strengths and weaknesses,
  personal bests.
- [ ] **Screens that react to each other.** Finishing a mission updates the Cadet Score on Home; finishing a daily
  game lights its dot on the Daily Training card and moves the radar; streak, weekly view and rankings follow.

## Accounts and backend

- [ ] **Database.** Connect the storage layer (`src/stats/storage.js`, already written behind a `backend`) to
  Supabase, with a reliable sync when the connection comes and goes.
- [ ] **Accounts.** Sign-up and sign-in, with statistics kept from one device to another.
- [ ] **Server-side checks.** The server regenerates each day's content from its seed, recomputes scores from the
  raw answers and rejects implausible results before they reach the leaderboards.

## Profile

- [ ] **Profile page.** Account, saved progress, personalisation and settings (sound, voice, haptics…).

## Space Station

The Space Station, a floating-island space base, becomes Space Cadet's long-term motivation: training earns
rewards, rewards build the base, and the base travels from planet to planet. It now lives in
[`src/station`](src/station/README.md).

- [x] **Bring it into the app.** The island scene runs inside the React Native app through expo-gl and a vendored
  three.js; the engine and its progression tests carried over as is.
- [x] **A new Home screen.** The player's island takes the place of today's header on Home, with the Cadet Score
  and the planet name over its sky and the training cards below. Tapping it opens the Base page (Build, Crew,
  Journey), with pinch zoom, building ghosts and flights.
- [ ] **A native renderer: Filament.** On the phone, three.js draws from the JavaScript thread (expo-gl, no JIT, no
  MSAA): the island is heavier than it should be and the phone warms up. Move the station's rendering to
  [react-native-filament](https://github.com/margelo/react-native-filament) (Google's Filament engine: Metal, its
  own render thread, PBR, shadows, bloom, MSAA, ambient occlusion). The game logic stays as is; the procedural meshes
  go through glTF, and the custom effects (sky, clouds, aurora, particles, lakes, halos, roads, glow, tilt-shift)
  become Filament materials. Steps:
  - [ ] Build the Filament version of the island in the browser (Filament's web build, same engine and materials),
    next to the three.js one, and go back and forth until they match. Use the occasion for the planned visual
    changes: the suits' lights, the roads, some halos.
  - [ ] A development build of the app (EAS Build, Apple Developer account), needed for any native module.
  - [ ] Swap the renderer in the app, then compare smoothness, heat and battery with today's on the iPhone.
- [ ] **Coins for buildings.** Daily training and missions earn coins; coins buy and upgrade buildings, and a full
  base flies on to the next planet (Terra, Luna, Ares Prime… up to Aurora).
- [ ] **A second currency for the crew.** A separate reward buys personalisation for the station's astronauts:
  badges, suits, accessories.
- [ ] **Balance.** Earnings tied to effort and regularity rather than raw scores, so that every player progresses
  and no one is locked out.

## Look and sound

- [ ] **Visual polish.** Refine the interface and its animations across every screen.
- [ ] **Sound design.** Taps, points, success and failure sounds, and the transitions between screens.
