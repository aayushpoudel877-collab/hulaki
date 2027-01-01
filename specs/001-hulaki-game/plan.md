# Implementation Plan: Hulaki

**Branch**: `full-story` | **Date**: 2027-01-01 | **Spec**: [spec.md](spec.md)

## Summary

Turn the finished world (five mapped regions, sky, houses, water, plants, people, a drivable Pokhara) into the game the spec asks for: five chapters with their own way of moving, a guide built on the runner's bell, and free wandering. The city drive and the free camera from the development branch stay as they are.

## Technical Context

**Language**: TypeScript, strict. **Dependencies**: three.js, plus three open-licence fonts bundled with the site. **Storage**: the player's browser (localStorage). **Testing**: vitest for rules and data, plus a bot that plays every chapter in a real browser. **Target**: browsers with WebGL 2. **Speed goal**: 30 frames a second on a Ryzen 7 5700U with integrated Radeon at 1080p. **Constraints**: no server, no account, no paid service, heavy baking only in GitHub Actions.

## Constitution Check

| Principle | How this plan meets it |
|---|---|
| I. Smallest complete change | One script runner for all chapters. Chapters are data and short async functions. No UI framework. |
| II. Checked before shipped | Unit tests for paths, flight, boat, gusts, saves and the script; the bot playthrough runs in CI. |
| III. Free AI only | The game uses no AI service. |
| IV. Licensed content only | Map, photo, character, motion and car sources are listed with their licences in the credits screen and README. |
| V. Green CI before merge | Work happens on a branch and reaches `main` when CI is green. |

No principle is bent.

## Design

- `src/core`: engine, maths, `paths.ts` (shortest walk over mapped paths), `input.ts` (keyboard, mouse, gamepad, touch), `save.ts` (progress, settings, stamps).
- `src/gfx`: sky, water, post effects, weather, `particles.ts` (one GPU particle pool), `sound.ts`, `music.ts`.
- `src/world`: terrain to landmarks, `player.ts` (walk, glide, row), `craft.ts` (glider and boat), `lamps.ts` (hundreds of clay lamps gathered into one light picture).
- `src/story`: `director.ts` runs a chapter as a list of beats; each beat is a resting place the game can resume from. `ch1.ts` to `ch5.ts` hold the scripts. `bot.ts` plays them.
- `src/ui`: title map, letters, speech, journal, settings, stamp album.

The bell is the guide. Ringing it sends a wave over the land, draws the mapped path to the goal in light, and for a few seconds shows Hajurba walking it.

## Where each graphics technique earns its place

| Technique | Job in the game |
|---|---|
| Procedural modelling | Houses from footprints, temples, trees, glider, boat, lamps |
| PBR materials | Every surface; wet and snowy states |
| Instancing | Trees, grass, stones, windows, lamps, falling rocks |
| Shadow mapping | Near shadows, plus ray-marched mountain shadows that set the light of each hour |
| Water shader | The lake in chapter 1: the mirrored mountain is the clue |
| Emissive light | The lamps and windows of chapter 2, the headlamp in chapter 5 |
| Particles | Gusts that warn of wind, rock dust, spindrift, spray, the bell's trail |
| Bloom | Flames, sunrise, the bell |
| Colour grading | One grade for each chapter |
