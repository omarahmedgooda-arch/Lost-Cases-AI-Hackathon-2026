# LOST CASES: THE EGYPTIAN ARCHIVE

**History leaves traces. AI follows them.**

An AI-driven 3D detective game built on real, forgotten cases from Egyptian history.

**AI Hackathon 2026 · AI Summit 2026 (Arab Open University, Egypt)**
Track 1: AI-Driven Game Development & Immersive Experiences

<p align="center">
  <a href="https://drive.google.com/file/d/1k8sJSLAbbPfBOO-XxlY801W3Abs65JyF/view"><img src="docs/teaser-poster.jpg" width="860" alt="Watch the LOST CASES teaser"></a>
</p>

<p align="center">
  <b><a href="https://lost-cases-lovat.vercel.app">▶ Play the demo</a></b>
  &nbsp;·&nbsp;
  <b><a href="https://drive.google.com/file/d/1k8sJSLAbbPfBOO-XxlY801W3Abs65JyF/view">🎬 Watch the teaser (4 min)</a></b>
  &nbsp;·&nbsp;
  <a href="docs/proposal/AIH26_T1_SUTech_LostCases.pdf">📄 Proposal (PDF)</a>
  &nbsp;·&nbsp;
  <a href="https://drive.google.com/drive/folders/1SipP1JCi5lE7zGuZ_UHdcT7v4iGyTgRF">📁 Project folder</a>
</p>

> **This is an MVP:** a scaled-down preview of the final graphics and performance, not the final look. Some details are kept for the event.

## The archive: seven real cases

Cairo, today. Saleem opens his late grandfather's book and finds cases that history forgot, from more than three thousand years. Thoth, the ancient Egyptian god of wisdom and writing, hands him the archive: every case he solves opens the next one.

| # | Case | When and where | Status |
|---|---|---|---|
| 1 | The Royal Tomb Robberies | Thebes · Year 16 of Ramesses IX | **Playable now** |
| 2 | The First Recorded Workers' Strike | Deir el-Medina · Year 29 of Ramesses III | Coming soon |
| 3 | The Harem Conspiracy | Thebes · Late reign of Ramesses III | Coming soon |
| 4 | The Zannanza Affair | Egypt and Hatti · 14th century BC | Coming soon |
| 5 | The Last Day of Shajar al-Durr | Cairo · 1257 | Coming soon |
| 6 | The Royal Mummies Cache | Deir el-Bahari · 1881 | Coming soon |
| 7 | The Missing Poppy Flowers | Cairo · 2010 | Coming soon |

Episode 1 puts you inside the oldest surviving police investigation of a royal tomb robbery: the pyramid of King Sobekemsaf II at Thebes, about 1110 BC.

<p align="center"><img src="docs/teaser-preview.gif" width="560" alt="A few seconds of the teaser: the AI interrogation and the archive"></p>

## What you do

1. **Explore.** Walk the tomb of Nebamun beside the pyramid, through the thieves' tunnel, into the robbed burial chamber (WASD + mouse).
2. **Discover.** Five evidence points, each tied to the written record: the commission's inspection, the forced passage, chisel marks, the burned coffins, the queen's emptied burial.
3. **Question.** Interrogate the stonemason Amenpanefer in Egyptian Arabic, Modern Standard Arabic or English, by keyboard or by voice. Show him evidence.
4. **Analyse.** Every historical claim he makes is tagged DOCUMENTED, INFERRED, DISPUTED or UNKNOWN and linked to its source.
5. **Conclude.** Sort the case's claims on the investigation board. Thoth checks your report against the record.

A complete playthrough takes about 5 to 10 minutes.

![The AI interrogation](docs/screenshots/interrogation.jpg)

| | |
|---|---|
| ![Title screen](docs/screenshots/menu.jpg) | ![The robbers' tunnel](docs/screenshots/robbers-tunnel.jpg) |
| ![An evidence card](docs/screenshots/evidence-card.jpg) | ![The suspect appears](docs/screenshots/suspect-arrives.jpg) |
| ![Investigation board](docs/screenshots/investigation-board.jpg) | ![Thoth's report](docs/screenshots/report.jpg) |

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
git clone https://github.com/omarahmedgooda-arch/Lost-Cases-AI-Hackathon-2026.git
cd Lost-Cases-AI-Hackathon-2026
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
| `GEMINI_FAST_MODEL` | `gemini-3.5-flash-lite` | Dialogue model tried first. If it is slow, busy or missing, the server moves on within seconds to `gemini-3.1-flash-lite`, then `GEMINI_MODEL` and the larger Flash models. |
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
npm test          # 39 unit tests: decision gates, memory, validator, retrieval, report, live AI path against a mock Gemini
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
scripts/           browser playthrough (Playwright), a mock Gemini server, and the trailer capture tools
docs/              research notes, architecture, assets and licences
```

## Honesty about history

- Amenpanefer is real: his confession survives in the Leopold II–Amherst Papyrus, and the commission's inspection of the tombs in the Abbott Papyrus. His dialogue here is a dramatised reconstruction; what he may admit comes only from the recorded confession.
- The confessions were recorded after beatings with the stick. The game says so, and the board treats them as testimony, not proof.
- Saleem and the investigator you play are invented. The Paweraa–Paser dispute is presented as disputed, not settled.
- Visual reconstructions of the tomb are approximate and labelled as such.

See [docs/RESEARCH.md](docs/RESEARCH.md) for every fact and its source.

## Team

| Member | Role |
|---|---|
| Omar Ahmed Gooda (team leader) | AI & game development |
| Youssef Gamal Mohamed Mahmoud | Game development & 3D |
| Mohamed Ashraf Abou El-Saoud Hassan | Story & historical research |
| Khadija Yasser Ahmed Mahmoud | Design, video & presentation |

Supervisor: Dr. Ahmed Said Aboella Mohamed, El Sewedy University of Technology (SUTech).

## Licence and credits

Fonts: IBM Plex Sans Arabic, Amiri, Cormorant Garamond, Cinzel (SIL Open Font License). All 3D geometry, textures, sound effects and the in-game score are generated in code; the title-screen theme was generated with Lyria. Archival photographs and AI-generated images are listed in [public/media/CREDITS.md](public/media/CREDITS.md). The voices were recorded with Gemini text-to-speech. See [docs/ASSETS.md](docs/ASSETS.md).

Teaser: archival photographs are credited on screen; reconstructions were made with Google Flow and Gemini; voices with Gemini text-to-speech; music from Pixabay (_musicdream_) and Lyria.

The team has not chosen a code licence yet.
