# OTR video tests (2026-12-15)

**Not in the app yet.** Clips were generated from the agent session through the Higgsfield connector; the app's generation capability is off.

- Beat 1 (0:00–0:15.5), Seedance 2.5 at 480p, prompts in Ghost structure, each passed `video-prompt-lint` (one recorded exception: 16 s length).
- v1: 7 shots, too slow and flat; wrong window, wrong exterior car. Frames: `beat01-v1-frames.jpg`.
- v2: 14 shots, joyride, three lines, flash cuts, hand grab moved off the lyric. Frames: `beat01-v2-frames.jpg`. Open issues: Romeo's tee drifts to a tank, one odd reclining shot, a floating car, curtains bleeding into the last shot.
- Paid from Seedance cashback; no capped credits used.
- Status: **on hold** at the owner's request.

## Cut timing wired into the project (2026-12-15)

The beat 1 tests and the trailer did **not** follow the app's cut map: their cut times were picked by hand. Now:

- **Saved with the project:** the Story screen's density slider has **Save cut timing**, which stores the density and every shot (`CutPlan`) in the project. Any device opening the project gets the same timing; it is part of what production approval covers.
- **Per-section shot timing:** each Storyboard shows a bar of that section's shots (lengths in seconds) and **Copy shot timing for the prompt**, which copies a `SHOT n | start–end s` list to start a video prompt's TIMELINE. Slivers under 0.5 s at a section edge join their neighbour.
- OTR saved at the default **45%**: 60 shots across the song, average 2.0 s; the cold open gets 7 shots.
- Still to do in the video slice: the edit itself cutting on the same timings.

Also in this change: tempo shown as a whole number (124 BPM, 123.97 on hover); slider handles are tall rectangles; the Dramatic audio breaks panel has proper padding; the left sidebar collapses to an icon rail.

**Incident:** at 17:16:55 EST the project's 8 story sections were replaced by the 9 detected sections and saved (revision 94), which also dropped all 8 storyboards. Cause not determined; it takes the "Replace draft with detected sections" button plus Save story. Restored exactly from revision 93's stored document (revision 111). That button now asks for a second click and says what would be lost.

Screenshots `01`–`04`; recording `.runtime/evidence-media/2026-12-otr/05a-cut-timing-and-ui.gif` (sha256 39e1a4c00d94bd01).
