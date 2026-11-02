# Roadmap

What comes next for Space Cadet, roughly in order. The list grows as new ideas come up.

## Calibration

- [ ] **Mission difficulty.** Each module's load, the mission's target load and the per-module rhythms (e.g. "a
  panel every 22 s") are first guesses. Playtest them, then pin the values in tests (see the open decisions in
  [`scripts/missions/README.md`](scripts/missions/README.md)).
- [ ] **Daily game difficulty.** Tune each daily game's progression (speeds, sizes, stages) so that a typical
  player lands in a sensible score range and the best players are still challenged.
- [ ] **Mission scores.** Settle how module performances are weighed into the mission score and how a mission feeds
  the Cadet Score.

## Statistics across the app

- [ ] **No more statistics after each game.** A game ends on its result; the numbers live in the Statistics page.
- [ ] **Screens that react to each other.** Finishing a mission updates the Cadet Score on Home; finishing a daily
  game lights its dot on the Daily Training card and moves the radar; streak, weekly view and rankings follow.

## Accounts and backend

- [ ] **Supabase.** Connect the storage layer (`src/stats/storage.js`, already written behind a `backend`) to
  Supabase.
- [ ] **Accounts.** Sign-up and sign-in, with statistics kept from one device to another.

## Profile

- [ ] **Profile page.** Personalisation and settings (sound, voice, haptics…).

## Look and sound

- [ ] **Visual polish.** Refine the interface and its animations across every screen.
- [ ] **Sound design.** Taps, points, success and failure sounds, and the transitions between screens.
