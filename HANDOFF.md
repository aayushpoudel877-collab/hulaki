# Hulaki — development handoff

Updated 31 December 2026. The original five-chapter game is now a compact browser-delivery campaign and public hosted preview. Source integration is on the development branch; the existing main branch has not been overwritten.

## Play

Hosted preview: https://hulaki-nepal-world.coiledlodge32.chatgpt.site

Development:
```
npm ci
npm run test
npm run build
npm run dev
```

Choose Urban free roam (drive in Pokhara, F to exit/re-enter, Space to brake, C to cycle camera, H to hide HUD). Choose Story mode (five letter deliveries, local save), Free walking (choose any region), or Free camera (landscape inspection). WASD / arrows walk; Shift jogs; drag orbits; E delivers the letter when close; B rings the postal bell; M changes weather. On touch devices use the on-screen movement and delivery controls.

## Current implementation

- Five genuinely mapped Himalayan/Nepal regions, terrain and road/footpath data, house footprints, regional time and weather.
- Original textured skinned Nisha model, animation, walking, jogging, terrain height and basic environment collision.
- Five short campaign chapters with the original letters, recipient models in the first four, choices, replies, local resume and end credits narrative. Free walking is independent of campaign progress.
- Procedural and instanced architecture kit geometry (windows, doors, shutters, roof tanks, firewood, poles, laundry, solar panels); approximate original geometric interpretations of real Nepal landmarks, regional prayer flags, pots, benches, street lighting fixtures, ground cover, trees and stones.
- Shared PBR lighting, normal maps, weathering, directional shadow mapping, mapped water, particles, bloom, AO, volumetric haze, temporal antialiasing and color grading. WebGL 2, not Unreal Engine 5, Nanite or Lumen. Dynamic resolution adapts to performance.
- Original synthesized wind, footstep, bell, engine RPM, road tire and rain sound effects.
- Satellite atlas uses the retained real Pokhara terrain imagery, mapped road centerlines and nine verified location names/coordinates from the bundled OSM snapshot (including Hallan Chowk, Ratna Mandir, Taal Barahi Temple Island, World Peace Pagoda). Mark a waypoint from the map; distance is straight-line only. Actual footprint geometry honors mapped height and level tags where present. Missing roof, façade and height details are inferred rather than surveyed. Added instanced balconies and shop awnings along mapped footprints. No proprietary street-view images or 3D scans are copied.
- Original city sandbox with vehicle controls, traffic, animated pedestrians, real road centerlines, road surfacing, signage and minimap. Three live camera modes (35 mm chase, shoulder, 24 mm dashboard/body camera); weather/time controls and a capture HUD toggle.
- Self-contained, tileable PBR road textures generated deterministically from aggregate and fissure height fields, with normal and roughness maps; optional CC0 Poly Haven material remains a build enhancement. Wetness varies roughness, darkening and reflectivity. ACES fitted color curve, existing AO/bloom/fog, subtle optical effects. Skin material uses an approximate warm backlight and micro-roughness, not a full subsurface-scattering renderer. No external audio or microphone permissions.
- GitHub workflows build and test the package, plus regional browser smoke tests. The latest smoke workflow tests real movement in the first region and stages the player near each recipient to test letter UI and local progress; this is not a full human playthrough.

## Remaining work

The compact five-chapter version does not yet implement the original spec's entire mission chain: glider, rowboat, multi-party encounters, flame game, rockfall puzzle, stamina, photo album or fully simulated vehicles and traffic (the original city sandbox is functional but still a simplified model). Landmark meshes are approximate handmade geometry, not licensed photogrammetry/scan assets. Better animations, curated high-resolution local assets, collision geometry, traffic AI and performance optimization for low-end phones remain. The game is browser-hosted, not approved or published as a YouTube Playable. No third-party ad code is injected.

Original detailed narrative, coordinates, credits and data formats: [notes.md](specs/001-hulaki-game/notes.md). Original requirements: [spec.md](specs/001-hulaki-game/spec.md).

Keep heavy baking and tests on GitHub Actions. Use redistributable licensed assets and retain their credits. Never commit tokens or secrets. Public hosting is separate from GitHub repository visibility.

## Surface rendering and data provenance
- Road strips follow the existing mapped centerlines, subdivided along and across their width to match terrain; layered wet clearcoat, normal and roughness maps.
- Terrain uses DEM vertex displacement plus a small visual-only relief field away from roads and the player. Continuous triplanar slope masking replaces temporal dithering, with snow preferentially on shallower slopes. Khardung La, Ladakh, is a separate region not present in this Nepal build.
- The largest mapped lake receives a lower-resolution mirrored-camera planar reflection on balanced/high; low quality retains the analytical sky reflection. Weather-aware HDR environment lighting remains procedural rather than a photographed HDRI.
- Optional open satellite refresh: tools/refresh-sentinel.py queries recent Copernicus Sentinel-2 L2A scenes via Earth Search, checks full bounding box and scene classification, and produces date/provenance plus a 10 m-resolution atlas overlay. It does not modify building geometry or collision data. Failure preserves the bundled atlas. Run the Refresh open satellite atlas workflow independently, or build a new preview package to attempt a refresh. Satellite scenes are periodic observations, not continuous live coverage. Google Earth/Maps and Copernicus Browser are external reference links; no proprietary Google tiles are extracted or redistributed. Building elevations and facades are still approximated when map tags don't provide them.

- The verified recent Sentinel image is also sampled as near-terrain albedo; DEM and collision heights stay unchanged. Optional Overpass refresh matches current tagged building height, levels, roof and materials to existing real footprints by centroid and area (no fake tags). The build records matched counts and timestamp, and preserves the bundled map on failure.

## R1 driving revision
- Fixed 120 Hz vehicle integration, speed-dependent steering, automatic gears and RPM, service brake, handbrake slide, reverse, wet traction, road-boundary and traffic checks.
- Original sculpted touring coupé, clearcoated paint, layered glazing, detailed wheels, wheel height sampling, separate brake/reverse lights, chassis acceleration and cornering load transfer.
- Follow-camera yaw damping, speed-responsive lens, compact gear/rev display, touch braking, RPM and slip-driven audio. All geometry and dynamics are original; not an Asphalt reproduction. Browser performance and realism remain constrained by asset and device budgets.
- Verify using the existing browser smoke test plus the new deterministic dynamics unit tests.

## Grounded city and vehicle revision
- Replaces the player vehicle with the pinned Car Concept glTF (Eric Chadwick / Darmstadt Graphics Group GmbH, CC BY 4.0); credits in menu and bundled text. Wheel transforms are independently animated; original procedural car remains emergency runtime fallback. Release build refuses to omit the licensed model.
- Fixes failed road texture downloads via direct Poly Haven CDN and API fallback. Continuous road joins, actual lane marking distances, sidewalk geometry, utility cables, street furniture and road-contact shadow are generated locally.
- Two-axle lateral tyre forces, ground grade/off-road rolling resistance, footprint-polygon collision and controlled rebound, real wheel contact, bounded tyre marks/dust/spray; no arbitrary fence at road edges. Building exteriors and terrain use mapped footprints, but their facade designs are procedural approximations.
- Dedicated driving browser QA checks actual detailed model load, movement, brake, cameras and enter/exit; unit tests cover corner collisions. Public preview remains a browser-scale original game, not a recreation of a commercial title.

Visual QA passed and showed shadow acne/banding. Follow-up corrects the shadow bias sign for reversed-depth rendering and slightly softens the vehicle paint highlights.
