# OTR slice 1: song intake (2026-12-14)

Linear: [V1S-622](https://linear.app/v1su4/issue/V1S-622) under [V1S-621](https://linear.app/v1su4/issue/V1S-621).
App: local web (5198) and coordinator (5199) on M5, against the homelab Convex (13210) and the RustFS bucket `mvvm`.
Project: "OTR — Romeo & Juliet (future)", `3f547e5d-074d-431b-bb0e-59ebad4e8f54`.

## Result

| Item | Value |
| --- | --- |
| Source song | `OTR.wav`, 134.000 s, 48 kHz/16-bit, sha256 `c971ede7…6c12f1` |
| Approved production master | `OTR-master-1m58.wav`, 118.496 s, sha256 `27178715…5427278`, approved in the app by the user |
| Cut | Removed 69.582–85.066 s of the source (exactly 8 bars, the first half of verse 2), 20 ms crossfade. The join falls between "…your life." and "You promised me…" |
| Analysis (app, Essentia allin1) | 123.97 BPM, 243 beats, 9 sections, 1:58 |
| Lyric wording | m4a embedded lyric track, exported to text, imported as the wording reference |
| Lyric timing | Deepgram Nova-3 on the aligned vocal stem `OTR-vocals-1m58.wav` (sha256 `9c87fa8a…ce61a7`): 181 words, 16 timed lines |

## Screenshots

1. `01-connected.jpg`: app connected to the homelab studio.
2. `02-project-created.jpg`: OTR project created.
3. `03-master-selected-analyzing.jpg`: source WAV selected, analysis running.
4. `04-analysis-ready.jpg`: source analysis (2:14, 10 sections).
5. `05-sections-and-sources.jpg`: detected sections and source files.
6. `06-full-mix-no-words.jpg`: Nova-3 on the full mix returned no words (recovered from saved responses, no new paid call).
7. `07-vocal-stem-timed-lyrics.jpg`: timed lyrics from the separated vocal stem.
8. `08-cut-master-selected.jpg`: 1:58 cut selected as master.
9. `09-master-approved-analysis.jpg`: master approved; analysis 1:58, 9 sections.
10. `10-cut-stem-timed-lyrics.jpg`: aligned cut stem confirmed; 181 words, 16 lines.

## Screen recordings (kept out of Git)

Claude in Chrome GIF recordings, stored locally:

- `.runtime/evidence-media/2026-12-otr/01-intake-part1.gif` (42 frames): sha256 `af8847dd…0953cb`
- `.runtime/evidence-media/2026-12-otr/01-intake-part2.gif` (17 frames): sha256 `2d4aa4d3…5ee37`

## Done in the app vs by hand

- **In the app (UI):** project creation, master selection, master approval, analysis, lyric-wording import, lyrics source selection, alignment confirmation, transcription and recovery, story save.
- **By the agent, outside the UI:**
  - The three WAV uploads went through the app's own `POST /api/v1/projects/{id}/assets`, because the browser automation upload limit is 10 MB.
  - The 1:58 cut was made with FFmpeg and proposed to the user, who approved it before it was imported.
  - The vocal stem was separated locally with Demucs `htdemucs` (two stems), then resampled and padded to 48 kHz and the master's length.
- **Not available:** a native macOS screen recording. The terminal has no Screen Recording permission, so the proof uses browser GIFs.

## Findings for later slices

- On this mix, sung lyrics need a vocal stem. Nova-3 returned nothing on the full mix. The app has no built-in stem separation; this is a candidate feature.
- The lyric sheet's bridge and outro ("They took you down…", "Romeo, Juliet, lost in time") are **not sung** in the recording. The song ends on the final chorus.
- The asset list doesn't refresh after an upload made outside the UI; a page reload is needed.
