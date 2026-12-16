# Slice 5: References by section, see-before-approve, autosave, section-change map (2026-12-16)

Linear: V1S-625 (under V1S-621). Checked in the in-app browser against the local coordinator and Convex.

Two projects were used:

- **OTR** (`3f547e5d-…`), read only. Revision 119 before and after; no review marks, approvals or sections written.
- **Slice 5 check: review gate (synthetic)** (`e8df1924-…`), a throwaway project with a silent 60 s master, copies of one sheet, one plate and one keyframe, and a locked board on its first section. Every write in this check went here.

## What was checked

| # | Screenshot | What it shows |
| --- | --- | --- |
| 01 | `01-otr-references-sections.jpg` | OTR References split into Character sheets, Location plates, Keyframes and other references; review alert at the top |
| 02 | `02-otr-character-drawer-hover.jpg` | Hovering a headshot opens the drawer: full sheet, description, each Look with its approval |
| 03 | `03-otr-keyboard-focus-drawer.jpg` | Tab from "+ Add" focuses Romeo's card (violet ring) and opens the drawer; Escape closes it |
| 04 | `04-otr-references-mobile.jpg` | 375 px width: two headshot columns, alert and Add button fit |
| 05 | `05-test-review-alert.jpg` | Test project: "3 waiting for your review · 1 sheet · 1 plate · 1 keyframe · 3 not opened at full size yet" |
| 06–08 | `06…08-test-batch-*.jpg` | "Review all" steps through sheet, plate, keyframe at full size. Each is marked seen when its full image loads; Approve is enabled only then |
| 09 | `09-test-section-change-blocked.jpg` | Removing Cold open, which has a locked board: red segment on the map, "not saved", Undo / Open the Storyboard screen. Revision stayed 13 |
| 10 | `10-test-section-change-confirm.jpg` | After unlocking that board: amber segment, "draft storyboard, 1 frame, will be deleted", Save and delete these |
| 11 | `11-test-saved-after-confirm.jpg` | Confirmed: saved as revision 16 with 2 sections |
| 12 | `12-otr-section-change-blocked.jpg` | Same map on OTR: Cold open's locked 9-frame board blocks the change; undone, revision still 119 |

Recording (not in Git): `.runtime/evidence-media/2026-12-otr/slice5-otr-drawer-and-section-map.gif`, 16 frames, sha256 `95f442879cf1cef8e30066fab0d951dd4dbde3bb529272918a7f1d1c24901d91`. Hovering headshots, then the blocked section change on OTR and its undo.

## API checks (test project)

- `approveLook` before the sheet was opened: **422** "Open the Character sheet at full size before approving it."
- After review: approve worked; the server showed 3 references reviewed, the Look approved, the Location still waiting.
- `setSections` dropping a section with a locked board: **422** "This change would delete the locked storyboard for Verse (0:12–0:40). Unlock it on the Storyboard screen, or keep that section." Revision 19 before and after; locked board kept.

## Autosave

- Treatment: typed two phrases a second apart; saved as one revision (17), focus and the full text kept, no Save button.
- Storyboard note: "Unsaved changes…" then "Board saved" (revision 15) with focus kept in the field.
- Characters, Locations, cut density: autosave on change, same status line. "Replace draft with detected sections" keeps its confirm.

## Mechanical checks

- `cargo test -p mvvm-domain`: 30 pass (3 new: review gate, legacy load, locked-board refusal).
- `bun test ./src/lib`: review, section-impact and autosave tests pass.
- `bun run check`: 0 errors, 0 warnings.
- `scripts/verify.sh`: see the PR.

## Not covered

- Physical devices and Windows WebView2: not tested; only browser emulation at 375 px.
- The review mark proves the full image loaded in the viewer, not that a person looked at it.
- Production's Save buttons talk to `/pilot-api`, which moves to Convex in slice 6.

## For Robert

- **The Tub Room plate is 2688×1512**, every other sheet and plate is 2688×1520. The viewer flags sheets that differ; plates are shown with their size.
- The Red House and The Order sheets are line-ups with no headshot panel, so they show as wide group cards (matched by name: faction, group, crew, line-up).
- Editing an approved Look or Location now un-approves it as soon as the change autosaves (the existing rule, without a Save click).
- Keyframes get a review mark but no approval of their own.
- OTR's keyframe is still unreviewed: it is yours to open.
