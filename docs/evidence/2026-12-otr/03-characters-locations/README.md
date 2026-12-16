# OTR slice 3: Characters, factions and Locations (2026-12-14 to 2026-12-15)

Linear: under [V1S-621](https://linear.app/v1su4/issue/V1S-621).
Project: "OTR — Romeo & Juliet (future)", revision 73 at the end of this slice.

## What the app gained

- **Locations:** a Location carries a Location plate (exact references) and its own approval, like a Character's Look. Changing a Location drops its approval; production approval is blocked until every plate is approved. Domain: `crates/domain/src/lib.rs`; screen: `apps/web/src/lib/CastLocations.svelte`.
- **Characters and Looks screens** on the References screen, over the existing backend.
- **Removing references:** each reference card has Remove, then Confirm remove. A reference still listed by a Character sheet or Location plate can't be removed; its card names what uses it (`referenceUsers` in `apps/web/src/lib/references.ts`, mirrored by the `RemoveReference` domain rule).
- Tests: 21 domain tests, 65 web tests, type check clean.

## Result in the app

| Kind | Items, all approved in the app |
| --- | --- |
| Characters | Romeo (White tee, Red Room), Juliet (Teal slip dress), Tybalt (Red satin) |
| Factions | Red House v2 (crew, faces showing), The Order v3 (masked, no red) |
| Locations | Red Room, Tub Room, Car & Neon Road, Masquerade, Throne Room, Garage Roof, Bridge (tall), Underground, Moonlit Wasteland, Field of Crosses, Red Chapel |
| Keyframes | Creation touch v5, Juliet's bloodshot eye v3 |

18 references remain after removing nine early crops, two mood images, the first two keyframes and the generic bridge.

## How it was made

- **Stills:** GPT Image 2.6 on Higgsfield, called from the agent session through the Higgsfield connector (not from the app). No Nano Banana after the owner's switch.
- **Character sheets:** the global `house-character-sheet-v1` skill, created this slice from the owner's formula: one prompt, one image, headless front, full back, approved headshot, black label, neck-to-neck line.
- **Plates:** `scenecraft-v1`, then colour-matched locally to the owner's originals (no credits).
- Prompts: `prompts/`.
- Credits: about 120 of the 750 cap across slices 3–6.

## Done by hand, outside the app's UI

- Image uploads through the coordinator's upload API (the browser upload tool caps at 10 MB).
- Removing the nine old references and the bridge swap went through the coordinator's action API, the same actions the buttons send.
- Owner approvals were given in chat, then recorded in the app.

## Screen recordings (local, not in Git)

`.runtime/evidence-media/2026-12-otr/`, sha256 prefixes:

| File | sha256 |
| --- | --- |
| 03a-references.gif | 527786a43d3e7473 |
| 03b-romeo-sheet-approved.gif | 47a6fd01e3acbe0f |
| 03c-juliet-sheet-approved.gif | d126c086863446cc |
| 03d-sheets-locations-in-app.gif | e01d66c9b450bf95 |
| 03e-treatment-v2.gif | 06d521cc3de6297f |
| 03f-keyframes-order-approved.gif | 434c6d8667563164 |
| 03f-remove-reference.gif | 5412788c201b2d3a |

## Known gaps

- Opening a project downloads every WAV first; the app shows "Saving…" for about 40 s.
- The app has nowhere to record a treatment approval.

## The Prince (2026-12-15)

New Character from the owner's ram-lounge still: the Prince (Escalus), ruler above both houses. Face lock on GPT Image 2.6 (job 357e8eab), then a house sheet with `house-character-sheet-v1` (job c6b3b238), prompt in `prompts/prince-house-sheet-v1.md`. Owner approved it as generated, with two known misses: the front view is cut at the jaw rather than mid-neck, and the coat has notch lapels instead of a shawl collar. Added as an exact reference with the Look "Black coat" and approved in the app (revision 115). Screenshot of the sheet: `15-prince-house-sheet.jpg`.

## Mercutio (2026-12-16)

New Character from two owner stills (red shearling, bloodied in the car): Mercutio, Romeo's friend and the Prince's kin. Face lock on GPT Image 2.6 from both stills, wounds and rain left out (job eda026f8), then a house sheet with `house-character-sheet-v1` (job 8d6baa22), prompt in `prompts/mercutio-house-sheet-v1.md`. Passed every QC line. Added as an exact reference with the Look "Red shearling" and approved in the app (revision 118). Screenshot: `16-mercutio-house-sheet.jpg`.
