# Tasks: Hulaki

Done earlier: map data, cast, terrain, sky, post effects, houses, windows and doors, landmarks, water with mirror, plants, weather, city drive.

## Foundation
- [x] T001 Paths network and route finding, `src/core/paths.ts`, `tests/paths.test.ts`
- [ ] T002 Saves and settings, `src/core/save.ts`, `tests/save.test.ts`
- [ ] T003 Input for keyboard, mouse, gamepad and touch, `src/core/input.ts`
- [ ] T004 Particle pool, `src/gfx/particles.ts`
- [ ] T005 Better leaves and grass, `src/world/vegetation.ts`, `src/world/ground-detail.ts`
- [ ] T006 Faces that blink and talk, sitting and memory figures, `src/world/person.ts`

## Movement
- [ ] T007 Walk, run, jump, camera, recovery, `src/world/player.ts`
- [ ] T008 Glider and boat, `src/world/craft.ts`, `tests/craft.test.ts`

## Story (US1, US2)
- [ ] T009 Director, letters, speech, choices, checkpoints, `src/story/director.ts`
- [ ] T010 Bell, guide trail, memory figure, peak survey
- [ ] T011 Chapter 1, flight and rowing, `src/story/ch1.ts`
- [ ] T012 Lamp light and chapter 2, `src/world/lamps.ts`, `src/story/ch2.ts`
- [ ] T013 Gusts and chapter 3, `src/story/ch3.ts`
- [ ] T014 Rockfall, old village outlines and chapter 4, `src/story/ch4.ts`
- [ ] T015 Breath, cairns, sunrise and chapter 5, `src/story/ch5.ts`

## Wander and comfort (US3, US4)
- [ ] T016 Title map, chapters, settings, credits, `src/ui`
- [ ] T017 Wander mode: hour, weather, glider, stamps and album
- [ ] T018 Ambience and music for each place, `src/gfx/music.ts`

## Release
- [ ] T019 Bot playthrough of every chapter, `src/story/bot.ts`, `tools/browser-smoke.mjs`
- [ ] T020 CI, README, credits
- [ ] T021 Look and play through each chapter in a browser, fix, measure speed
- [ ] T022 Vercel
