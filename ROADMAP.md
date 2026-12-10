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
- [ ] **Lighter on the phone, with the tricks small mobile games use.** Still with three.js and Expo Go, before any
  engine change. Done so far: about 65 % fewer drawing calls a picture on a full base (the astronauts merged, the
  halos drawn at once, the glow buffer every other picture when nothing moves), the sun's shadows drawn only when
  something changes (2048, fitted to the island) with soft shadows at the crew's feet, one full-screen pass less,
  and a smoother view on the Base page (rubber band, glide, settling on the framing; see
  [`src/station/README.md`](src/station/README.md)). Still to do:
  - Measure on the iPhone with `npx expo start --no-dev --minify` (Station lab: pictures a second, milliseconds
    of JavaScript) and check its warmth after 10 minutes on Home and on the Base page.
  - Cheaper materials where the difference does not show (lit per vertex instead of per pixel), ambient occlusion
    baked into the island's colours, fewer point lights.
  - The buildings' small lights (beacons) merged per building, the dust puffs drawn at once like the halos.
  - A lower resolution while the island moves (pinch, turn, flight), only if the measures show the phone's
    graphics chip is the limit.
- [ ] **A native renderer, only if still needed: Filament.** Decided once the app runs as a real build (see
  "First release"): if the island is still too heavy, move its rendering to
  [react-native-filament](https://github.com/margelo/react-native-filament) (Google's Filament engine: Metal, its own
  render thread, PBR, shadows, bloom, MSAA, ambient occlusion). The game logic and the rest of the app stay as is;
  the procedural meshes go through glTF, and the custom effects (sky, clouds, aurora, particles, lakes, halos, roads,
  glow, tilt-shift) become Filament materials, compiled once on the computer and shipped with the app. Steps:
  - [ ] Build the Filament version of the island in the browser (Filament's web build, same engine and materials,
    in a phone-sized view), next to the three.js one, and go back and forth until they match.
  - [ ] Swap the renderer in the app (the web version keeps three.js), then compare smoothness, heat and battery
    with today's on the iPhone.
- [ ] **New Build menu pictures.** Redo the buildings' thumbnails (today's are not pretty enough).
- [ ] **Visual changes.** The suits' lights, the roads, some halos.
- [ ] **Coins for buildings.** Daily training and missions earn coins; coins buy and upgrade buildings, and a full
  base flies on to the next planet (Terra, Luna, Ares Prime… up to Aurora).
- [ ] **A second currency for the crew.** A separate reward buys personalisation for the station's astronauts:
  badges, suits, accessories.
- [ ] **Balance.** Earnings tied to effort and regularity rather than raw scores, so that every player progresses
  and no one is locked out.

## Look and sound

- [ ] **Visual polish.** Refine the interface and its animations across every screen.
- [ ] **Sound design.** Taps, points, success and failure sounds, and the transitions between screens.

## A professional app

What separates a finished personal project from an app run like a professional one, once the core is done. To set
up over time, most of it once and for all.

- [ ] **Workflow.** Tests run automatically on every push (GitHub Actions, with the existing suites); work on
  branches merged through pull requests instead of straight to `main`; a linter and a formatter (ESLint, Prettier);
  numbered versions and release notes.
- [ ] **Monitoring.** Crash reports (Sentry or similar), privacy-friendly usage analytics, performance measured on
  real devices.
- [ ] **Updates.** EAS Update to ship JavaScript fixes without a new App Store review; separate channels
  (development, preview, production); beta testers on TestFlight.
- [ ] **A solid backend.** Supabase Row Level Security (each player only reaches their own data), versioned database
  migrations, separate development and production projects, backups, scores checked on the server.
- [ ] **Legal.** Privacy policy and terms of use; GDPR (export and deletion of a player's data); account deletion
  in the app (required by Apple); the App Store privacy labels; no medical promises ("improves your memory").
- [ ] **Product finish.** Accessibility (VoiceOver, text sizes, reduced motion), French and English, streak
  notifications, testing on older phones and on Android, the App Store page (icon, screenshots, description).
- [ ] **Readable code.** Split the longest and densest lines and components (some game screens) so the code stays
  easy to change in a year or with someone else.

## First release

- [ ] **A development build.** Apple Developer account and EAS Build: the app gets its own icon on the phone, built
  once; changes to the code then reach it instantly from `npx expo start`, as in Expo Go. A new build is only needed
  when a native module is added or Expo is upgraded.
- [ ] **TestFlight, then the App Store.** A first alpha/beta for testers once the core and the points above are in.
