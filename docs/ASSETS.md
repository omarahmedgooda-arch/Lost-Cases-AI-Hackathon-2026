# Assets and licences

Nothing in the game is taken from a third party except the fonts and the npm libraries below.

| What | How it is made | Licence |
|---|---|---|
| Tomb, tunnel, chambers, props | Built in code from a 1 m grid (`src/world/Level.ts`) | Ours |
| Stone, plaster, masonry, mud-brick, linen, charred wood textures | Generated in code at load (`src/world/textures.ts`) | Ours |
| People (Amenpanefer, the Medjay guards) | Built in code and drawn as "echoes" of light and sand with custom shaders (`src/world/Figures.ts`) | Ours |
| Thoth | Gold line drawing generated in code | Ours |
| Sky, moon, stars, dust, lamp flames | Shaders and sprites generated in code (`src/world/Atmosphere.ts`) | Ours |
| Music, ambience, sound effects | Synthesised live with the Web Audio API (`src/audio/AudioManager.ts`) | Ours |
| Voices | Gemini text-to-speech (only when a key is set), cached on the player's own machine | Generated per player |
| Fonts | IBM Plex Sans Arabic, Amiri, Cormorant Garamond via `@fontsource` | SIL Open Font License 1.1 |
| 3D engine | three.js | MIT |
| Server | Express, zod, dotenv, tsx | MIT |
| Tests | Vitest, Playwright (playwright-core) | MIT, Apache-2.0 |

Historical sources are listed in [RESEARCH.md](RESEARCH.md). Museum photographs are not included in the game or the repository.
