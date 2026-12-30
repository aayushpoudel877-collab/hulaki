# Handoff: Hulaki

A five-chapter 3D story game set in real Nepal, for the browser. Written 30 December 2026.
Work is paused. It is not playable yet and not on Vercel.

Read next: [notes.md](specs/001-hulaki-game/notes.md) has the design, data formats, real coordinates, known problems and the full story script. [spec.md](specs/001-hulaki-game/spec.md) has the requirements.

## Run it

```
npm install
npm run dev
```

Open `http://localhost:5199/?fly=phewa&at=226,-2632,3,180,-8&t=2026-10-29T08:30&steady`. This is a free camera (click, then WASD, Shift for speed). Opening the page without `?fly=` shows an empty screen, because there is no title screen yet.

## State

| Part | State |
|---|---|
| Map data for all five places | Baked, in `public/data` |
| 13 characters and 10 movement clips | Baked, not loaded by the game yet |
| Land, sky, houses, post effects | Working, seen only at Phewa |
| Water, trees, grass, props, landmarks | Not started in the renderer |
| Player, boat, glider, chapters, UI, sound | Not started |
| Tests, CI, README, Vercel | Not started |
| `plan.md`, `tasks.md` | Not written |

Speed at Phewa: about 21 ms a frame at 1280 x 960 on an integrated Radeon. The type check passed on 26 December.

## Where things are

- `src/core`: engine loop, height lookups, maths
- `src/gfx`: sky, shared shader code, textures, post effects
- `src/world`: places, terrain, houses, and the worker that builds the ground
- `src/dev.ts`: the free camera
- `tools` and `.github/workflows`: `bake.yml` makes the maps, `cast.yml` makes the people (about 14 minutes)

## Next steps

1. Write `plan.md` and `tasks.md`.
2. Fix what the first look showed (listed in `notes.md`): grey picture, smooth middle distance, coarse Machhapuchhre, dotted terraces, and the characters' hair, skin, teeth and skirts.
3. Open the other four places and check them.
4. Add water, plants, grass, props and landmarks.
5. Add people, movement, boat and glider, then the five chapters, UI and sound.
6. Add tests, CI and the README with credits, play through every chapter, and deploy to Vercel.

## Rules

- Keep heavy downloads and baking in GitHub Actions.
- Use free services only, and only content whose licence allows it, with credit.
- No AI attribution in commits or pull requests.
- The repo is private. Ask the owner before making it public.
- Aim for 30 frames a second or better on integrated graphics at 1080p.
- `patch` is a reserved word in GLSL ES 3, and a fragment shader can use 16 textures at most.
