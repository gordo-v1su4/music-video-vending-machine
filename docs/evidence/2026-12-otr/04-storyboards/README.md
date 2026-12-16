# OTR storyboards (2026-12-15)

## Slice 4: the Storyboard stage in the app

A **Storyboard** step now sits between References and Production.

- One board per story section. Frames read left to right, top to bottom, with a layout of 2, 3 or 4 across and up to 16 frames.
- Each frame has its image, an action caption and your note.
- Reorder by drag and drop or the ← → buttons; remove a frame with ×; add stills from the project's images by clicking or dragging from the tray.
- **Lock** is the approval. A locked board can't be edited until it is unlocked, and any edit (even a note) unlocks it in the rules. Once any board exists, production approval waits for every section's board to be locked.
- The screen says boards are for the owner's check only and never go to a video model.
- Domain: `Storyboard`, `SetStoryboard`, `ApproveStoryboard` in `crates/domain/src/lib.rs`; backend checks frames are uploaded images; screen `apps/web/src/lib/Storyboards.svelte`, logic `apps/web/src/lib/storyboards.ts`.
- Tests: 25 domain, 69 web, type check clean.

**OTR in the app:** the 72 approved v2 frames were uploaded and arranged into all 8 boards in the approved order, captions taken from the storyboard prompts, and locked (owner approved v2 earlier). Revision 93.

**Checked in the browser** (recording `.runtime/evidence-media/2026-12-otr/04b-storyboard-stage.gif`, sha256 7af85ed8277d6cc5): unlock, move a frame, add a note, remove a frame, switch to 4 across, save, add a still from the tray. Board 1 was then restored exactly and relocked. Screenshots `01`–`03` here.

- The automated mouse drag can't fire native drag-and-drop events; the drop handlers were exercised with real `DragEvent`s in the page instead (frame 4 moved to slot 1).
- Captions on reordered v2 boards come from each frame's original prompt, so a few may describe the v1 position; edit them on the board.

## How the frames were made

These grids were made from the agent session for the owner's check, before the stage existed.

- One 3×3 grid per story beat, 8 grids. v1 was generated as grids; v2 was cut into its 72 frames, reordered for treatment v3, with 18 new single 1K shots, and graded locally to the owner's originals (`grade-to-originals.py`, `layout-v2.json`).
- Model: GPT Image 2.6 on Higgsfield. Prompts: `prompts/`.
- **Owner approved v2** on 2026-12-15.
- Rule from the owner: storyboard grids are only for his check and are never sent to a video model.
- Treatment v3 (the new ending) was saved in the app's Story screen: `00-treatment-v3-saved.jpg`, recording `.runtime/evidence-media/2026-12-otr/04a-treatment-v3.gif`.
