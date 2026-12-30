# Production plan

Hulaki is a single premium narrative adventure, not a collection of shallow prototypes. Preserve the five letters, real geography, original characters and final reveal in notes.md.

## Milestones and release gates

1. World foundation: menu, recoverable load failures, five-location visual review, water, vegetation, scene cleanup. Compare with Phewa baseline; do not regress below the frame budget. Verify shoreline and peak bearings independently.
2. Pokhara vertical slice: third-person character, calibrated ground movement and collisions, accessible input, boat and glider, journal, checkpoint persistence, all chapter 1 beats. No chapter declared playable before a fresh player completes it unaided.
3. Art and atmosphere: model distinctive landmarks from licensed references, layered materials, trees and grass with instancing and LOD, real planar lake reflection, scene-specific wind/fog/snow and grading. Capture near/mid/far comparisons in each region.
4. Chapters 2–5: flame, wind, unstable ground, altitude and stamina; script existing dialogue and letter choices; verify story continuity and save migration. Treat Langtang respectfully.
5. Polish: original or licensed sound and music, camera choreography, audio/motion settings, input remapping, mobile and desktop quality tuning. Credits mandatory.
6. Release: deterministic unit checks and browser smoke tests, real device performance, five full playthroughs, private repo review, static-host deployment, separate Playables release only if format and policy requirements pass.

## Engineering decisions

- Keep Three.js and the baked region data. No replacement engine.
- Keep the private repository and use branch/PR review. Run baking/builds in GitHub Actions.
- Retain a developer camera separately from story mode; never represent the camera as a finished chapter.
- Keep save data local and versioned; no secrets, analytics or remote arbitrary scripts.
- Target at least 30 FPS on the reference integrated GPU; measure before claiming it.
- Use the same data formats and known coordinate system in notes.md; avoid invented location coordinates.
