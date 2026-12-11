# LOST CASES: THE EGYPTIAN ARCHIVE

**History leaves traces. AI follows them.**

An AI-driven 3D detective game built on real, forgotten cases from Egyptian history.
Episode 1 puts you inside the oldest surviving police investigation of a royal tomb robbery: the pyramid of King Sobekemsaf II at Thebes, about 1110 BC, in the reign of Ramesses IX.

AI Hackathon 2026, AI Summit (Arab Open University, Egypt), Track 1: AI-Driven Game Development & Immersive Experiences.
Team: Lost Cases, El Sewedy University of Technology (SUTech).

![Interrogation](docs/screenshots/interrogation.jpg)

## What you do

1. **Explore.** Walk the tomb of Nebamun beside the pyramid, through the thieves' tunnel, into the robbed burial chamber (WASD + mouse).
2. **Discover.** Five evidence points, each tied to the written record: the commission's inspection, the forced passage, chisel marks, the burned coffins, the queen's emptied burial.
3. **Question.** Interrogate the stonemason Amenpanefer in free Egyptian Arabic, Modern Standard Arabic or English, by keyboard or by voice. Show him evidence.
4. **Analyse.** Every historical claim he makes is tagged DOCUMENTED, INFERRED, DISPUTED or UNKNOWN and linked to its source.
5. **Conclude.** Sort the case's claims on the investigation board. Thoth checks your report against the record.

A complete playthrough takes about 5 to 10 minutes.

| | |
|---|---|
| ![Menu](docs/screenshots/menu.jpg) | ![Tomb hall](docs/screenshots/tomb-hall.jpg) |
| ![Tunnel](docs/screenshots/robbers-tunnel.jpg) | ![Report](docs/screenshots/report.jpg) |

## How the AI works

The suspect is not a chatbot with a costume. Each turn goes through a pipeline the game controls:

1. **Hear.** Typed text, or recorded speech transcribed by Gemini (audio in, text out).
2. **Analyse.** Intent (question, accusation, threat, empathy, evidence), topics, tone, repetition, contradiction with his earlier story. Keyword rules always run; Gemini refines them.
3. **Feel.** His emotional state (fear, trust, resolve, suspicion, cooperation) moves by fixed rules.
4. **Decide.** A utility system picks his strategy: denial, deflection, partial cooperation, plea, pushback, partial confession, full admission, or "I don't know". Confessions are gated: a partial confession needs the matching evidence on the table and his resolve already cracking; the full admission needs three pieces of evidence and three earlier admissions. Repeating a question or threatening him never forces one.
5. **Ground.** Only facts he could know, and only secrets he has been forced to give up, are passed to the model (a small retrieval layer over a curated, sourced knowledge base).
6. **Speak.** Gemini writes his line in Egyptian Arabic as structured JSON.
7. **Check.** The server validates the reply: right strategy, right language, no unearned secrets, no invented numbers, no blaming officials, claims cite only allowed facts. It retries once, then falls back to written lines, labelled as such.

The game is fully playable without a key (offline mode uses the same decision engine with written lines). The API key never leaves the server.

## Run it (Windows)

Install Node.js and Git once (PowerShell):

```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Git.Git
```

Close and reopen PowerShell, then:

```powershell
git clone https://github.com/omarahmedgooda-arch/lost-cases.git
cd lost-cases
npm install
copy .env.example .env
notepad .env
```

In Notepad, put your Gemini key after `GEMINI_API_KEY=` (from Google AI Studio) and save. Leave it empty to play offline.

```powershell
npm start
```

Open http://localhost:8787 in Chrome or Edge. Use headphones for the voices.

For development with hot reload: `npm run dev`, then open http://localhost:5173.

## Environment variables (`.env`)

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | empty | Enables live AI (dialogue, voice transcription, Thoth's answers, voices). Empty = offline mode. |
| `GEMINI_MODEL` | `gemini-3.5-flash` | Dialogue model. Falls back to `gemini-2.5-flash` if not available to the key. |
| `GEMINI_ANALYSIS_MODEL` | `gemini-3.5-flash-lite` | Fast model for classifying what the player said. |
| `GEMINI_TTS_MODEL` | `gemini-3.1-flash-tts-preview` | Speech model for the voices. |
| `AI_MODE` | `auto` | `offline` forces offline mode even with a key. |
| `PORT` | `8787` | Server port. |

## Test the AI interrogation

1. Start the game, choose **New investigation**, skip the intro with Esc if you like.
2. Find at least three pieces of evidence (look for the faint glints, press E). Tab opens the notebook.
3. Go back to the entrance of the hall and press E on Amenpanefer.
4. Try: `انت مين وبتشتغل إيه؟` then `إزاي دخلتوا المقبرة؟` (he denies), `انت الحرامي` (he pushes back: no evidence), then **Show evidence → The forced passage** with `والنفق ده؟` (his cover story breaks). Ask the same thing again: he repeats what he admitted instead of denying it.
5. Ask something outside the case, like `مين بنى أهرامات الجيزة؟`: he does not know.
6. Open "Why did he answer this way?" in the side panel to see his state and the utility of each strategy.
7. The badge at the top of the side panel says whether the reply came from the live AI or the offline fallback.

## Automated checks

```powershell
npm test          # 34 unit tests: decision gates, memory, validator, retrieval, report, live AI path against a mock Gemini
npm run e2e       # full playthrough in Chrome (offline): menu → walk into the tomb → evidence → notebook → interrogation → board → ending
```

`E2E_LIVE_MOCK=1 npm run e2e` runs the same playthrough with the live AI path switched on against a local mock of the Gemini API, including a simulated outage. Screenshots and a JSON report go to `test-results/`.

## Project structure

```
data/episode1/     knowledge base (sources, facts, evidence, NPC, board), all hand-written from the sources
server/            Express API: sessions, NPC brain, retrieval, Gemini client, validator, report, speech
shared/types.ts    types shared by server and client
src/               the game (three.js): world, player, figures, UI, audio
tests/             unit tests (Vitest)
scripts/           browser playthrough (Playwright) and a mock Gemini server
docs/              research notes, architecture, assets and licences
```

## Honesty about history

- Amenpanefer is real: his confession survives in the Leopold II–Amherst Papyrus, and the commission's inspection of the tombs in the Abbott Papyrus. His dialogue here is a dramatised reconstruction; what he may admit comes only from the recorded confession.
- The confessions were recorded after beatings with the stick. The game says so, and the board treats them as testimony, not proof.
- The investigator you play is invented. The Paweraa–Paser dispute is presented as disputed, not settled.
- Visual reconstructions of the tomb are approximate and labelled as such.

See [docs/RESEARCH.md](docs/RESEARCH.md) for every fact and its source.

## Licence and credits

Fonts: IBM Plex Sans Arabic, Amiri, Cormorant Garamond, Cinzel (SIL Open Font License). All 3D geometry, textures, sound effects and the in-game score are generated in code; the title-screen theme was generated with Lyria. Archival photographs and AI-generated images are listed in [public/media/CREDITS.md](public/media/CREDITS.md). Voices are generated by Gemini text-to-speech when a key is set. See [docs/ASSETS.md](docs/ASSETS.md). The team has not chosen a code licence yet.
