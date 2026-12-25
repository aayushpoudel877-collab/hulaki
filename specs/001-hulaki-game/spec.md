# Feature Specification: Hulaki, a story game set in real Nepal

**Feature Branch**: `main` (new repository)

**Created**: 2026-12-26

**Status**: Ready for planning

**Input**: User description: "Make a new GitHub repo and make a game where you can explore real Nepal, pull the real view from the map, make it playable in the browser and make it real. Keep it purely in GitHub, not on the local device, and host it on Vercel. Include procedural modeling, PBR materials, instancing, shadow mapping, a water shader, emissive lighting, particle systems, bloom and colour grading where they are needed, proper levels, a story mode and a proper story. Don't make it a lame AI game."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Play one chapter from start to finish (Priority: P1)

A player opens the web address, presses Begin and is standing on the Sarangkot ridge above Pokhara. The hills, the lake and the snow peaks are where they are in real life. They fly down to the lake, row across it, work out who an old letter belongs to, and deliver it.

**Why this priority**: One finished chapter is already a game. Everything else repeats its parts.

**Independent Test**: Start a new game and finish chapter 1 with only what the screen tells you.

**Acceptance Scenarios**:

1. **Given** a first visit, **When** the player presses Begin, **Then** they control the character within one loading screen and no install.
2. **Given** the player has a letter, **When** they open it, **Then** its text holds enough clues to find the right house, and those clues match the real geography.
3. **Given** the player stands on the ridge, **When** they survey the horizon, **Then** the named peaks appear in their true directions with true heights.
4. **Given** the letter is delivered, **When** the scene ends, **Then** the next chapter opens and progress is kept.

---

### User Story 2 - Follow the whole story across five places (Priority: P1)

The player carries five letters to Pokhara, Bhaktapur, Kagbeni, Langtang and Kala Patthar. Each place looks different, asks for a different skill, and gives away a little more about why the letters were never delivered.

**Why this priority**: The request asks for levels, a story mode and a proper story.

**Independent Test**: Play the chapters in order. Each one can be finished, and the last one answers the question raised by the first.

**Acceptance Scenarios**:

1. **Given** chapter N is finished, **When** the player returns to the map, **Then** chapter N+1 is open.
2. **Given** a player reloads the page mid-chapter, **When** they press Continue, **Then** they resume at the last resting place.
3. **Given** the player answers a recipient's question in one way or another, **When** the last chapter plays, **Then** that recipient's reply reflects the answer.

---

### User Story 3 - Wander freely (Priority: P2)

The player picks any place they have reached, sets the hour, walks or flies anywhere on the map, and keeps views as postage stamps.

**Why this priority**: The first line of the request is to explore real Nepal. The story guides; wandering lets go.

**Independent Test**: Open Wander, change the time of day, launch the glider, make a stamp, find it in the album after a reload.

**Acceptance Scenarios**:

1. **Given** Wander mode, **When** the hour is changed, **Then** the sun, shadows, sky and lamps change to match.
2. **Given** a viewpoint, **When** the player makes a stamp, **Then** it shows the view they framed and stays in the album.

---

### User Story 4 - Play on a phone or a modest laptop (Priority: P2)

Someone opens the shared link on a phone or an old laptop. The game picks settings that run smoothly and shows touch controls when there is no keyboard.

**Why this priority**: Most people in Nepal will open the link on a phone.

**Independent Test**: Load on a phone-sized touch screen and finish the first ten minutes.

**Acceptance Scenarios**:

1. **Given** a touch device, **When** a chapter starts, **Then** on-screen controls appear and every action has a button.
2. **Given** a slow graphics chip, **When** frames take too long, **Then** the picture gets softer before the motion gets rough.

### Edge Cases

- The player walks into deep water, off the playable square, or falls: they are returned to the last safe spot with nothing lost.
- The browser has no WebGL 2, or loading fails: a plain message says what is wrong and what to try.
- Browser storage is blocked: the game still plays and says progress will not be kept.
- The tab loses focus: the game pauses and sound stops.
- The player asks for reduced motion: camera sway and shakes are off.
- The player skips dialogue: every fact needed to continue is in the journal.

## Requirements *(mandatory)*

### Functional Requirements

**The real place**

- **FR-001**: Land shape MUST come from measured elevation data and ground colour from satellite images of the same place.
- **FR-002**: Lakes, rivers, paths, building footprints, forests and named peaks MUST come from mapped data at their real positions.
- **FR-003**: Distant mountains MUST appear in the right direction, at the right size, including the curve of the Earth.
- **FR-004**: The credits MUST name every data source with its licence.

**The game**

- **FR-005**: Players MUST be able to walk, run, jump, ring the runner's bell, read letters, survey the horizon and talk to people.
- **FR-006**: Each chapter MUST have its own way of moving or its own danger: flight and rowing, carrying a flame, sheltering from wind, crossing unstable ground, climbing in thin air.
- **FR-007**: Ringing the bell MUST send a visible wave over the land that points out nearby paths and people.
- **FR-008**: Every chapter MUST save at resting places, and the game MUST resume from the last one.
- **FR-009**: Finishing a chapter MUST unlock the next; finished chapters MUST stay open for replay and for wandering.
- **FR-010**: Each chapter MUST hide viewpoints where the player can make a postage stamp of the view.

**The story**

- **FR-011**: The story MUST have a beginning, a turn and an ending, told through letters, conversation and place.
- **FR-012**: Each letter MUST have a sender, a recipient, a reason it matters and a consequence for being late.
- **FR-013**: The 2015 Langtang avalanche MUST be treated as fact and with respect: no real victims named, no spectacle made of it.

**The look and sound**

- **FR-014**: Buildings, temples, trees, people and props MUST be generated by code; repeated objects MUST be drawn as instances.
- **FR-015**: Surfaces MUST respond to light physically; the sun MUST cast shadows from both nearby objects and mountains.
- **FR-016**: Water, lamps, dust, snow, mist and smoke MUST each have their own treatment, with glow and colour grading set per chapter.
- **FR-017**: Every place MUST have its own ambient sound and music, and the bell MUST be the recurring sound.

**Reach**

- **FR-018**: The game MUST run in current Chrome, Edge, Firefox and Safari with no install, no account and no cost.
- **FR-019**: Players MUST be able to change picture quality, volume, look sensitivity, text size and motion, and to play by keyboard and mouse, gamepad or touch.
- **FR-020**: Source, data, specs and build steps MUST live in the GitHub repository, with nothing needed from the author's computer.

### Key Entities

- **Region**: a real place with land, colour, cover, water, paths, buildings, peaks.
- **Chapter**: a region, an hour, weather, a thread colour, a letter and an ordered list of beats.
- **Beat**: one step of the story with a goal, a place to resume from and an end condition.
- **Letter**: thread colour, sender, recipient, text, what the damage hides.
- **Stamp**: a viewpoint, the picture the player framed, and one fact about the place.
- **Progress**: finished chapters, last resting place, answers given, stamps, settings.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new player controls the character within 40 seconds of opening the link on a 20 Mbit/s connection.
- **SC-002**: The game holds 30 frames a second or better on a 2021 laptop with built-in graphics at the automatic setting.
- **SC-003**: All five chapters can be finished in order in 45 to 75 minutes with no dead ends.
- **SC-004**: The direction of at least five named peaks per mountain chapter is within 1 degree of the true bearing.
- **SC-005**: Reloading at any point costs the player less than three minutes of progress.
- **SC-006**: Each graphics technique named in the request is visible in at least one chapter where it does real work.

## Assumptions

- English text with Nepali titles, names and the last letter in Devanagari.
- The repository starts private; the owner can make it public. The hosted game is public.
- No server, accounts or tracking. Progress stays in the player's browser.
- Real places keep their names. All people are invented.
- Only open data and original or openly licensed assets are used.
