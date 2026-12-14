# OTR slice 2: treatment and story beats (2026-12-14)

Linear: [V1S-623](https://linear.app/v1su4/issue/V1S-623) under [V1S-621](https://linear.app/v1su4/issue/V1S-621).
Project: "OTR — Romeo & Juliet (future)", saved as project revision 7.

## Result

- **Treatment:** 307 words, written in the app's Story treatment field. It covers the premise, the beats, the cast, three Locations and the look.
- **Story sections:** 8 sections, created from the detected analysis sections with "Use as editable story sections". The 0.42 s `start` section was removed, so section 1 begins at 0. Each section has a name and a story beat.
- **Approval:** the owner approved the treatment in chat on 2026-12-14. The app has no treatment-approval control yet. Its production approval only applies later, to the timed preview.

| # | Start–end (s) | Section |
| --- | --- | --- |
| 1 | 0.00–16.36 | Cold open: on the run |
| 2 | 16.36–39.59 | How they met: the drowned pool |
| 3 | 39.59–55.07 | The world against them: the Red Room |
| 4 | 55.07–70.53 | Chorus: the run |
| 5 | 70.53–86.01 | The net closes |
| 6 | 86.01–101.50 | The fall (the unsung bridge) |
| 7 | 101.50–116.98 | Final chorus: rewrite the story |
| 8 | 116.98–118.50 | Tag: come back to me |

## Decisions

- **Singer:** Juliet. The vocal stem's median pitch is about 357 Hz, measured with librosa pyin, which reads as a female lead.
- **Casualty:** Romeo falls as the decoy in section 6. The lyric sheet's bridge isn't sung, so the loss is shown in the pictures alone and stays stylised (flare, opening hand, Pietà frame).
- **Cast:** two Characters, Romeo and Juliet. The families stay faceless.
- **Locations:** The Red Room, The Drowned Pool, The Car & the Neon Road.

## Screenshots

1. `01-treatment-saved.jpg`: "Story saved"; the timeline shows the 8 named sections.
2. `02-treatment-cast-locations-look.jpg`: the cast, Locations and look paragraphs.
3. `03-sections-1-3.jpg`: section cards 1–3 with their timed lyrics and beats.
4. `04-sections-4-8.jpg`: section cards 4–8.

## Screen recording (kept out of Git)

- `.runtime/evidence-media/2026-12-otr/02-treatment.gif` (17 frames): sha256 `c627bc86…424630`

## Done in the app vs by hand

- **In the app (UI):** section creation from the analysis, section edits, beat and treatment entry, and the save. All of it was typed into the UI through Claude in Chrome.
- **By the agent, outside the UI:** wrote the treatment text (the app has no director agent yet) and measured the singer's pitch.
- **Gap for a later slice:** the app has no treatment approval or story revision note, so the approval lives only in this README and in Linear.
