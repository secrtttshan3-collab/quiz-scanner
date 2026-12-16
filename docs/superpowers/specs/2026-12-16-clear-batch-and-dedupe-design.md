# Clear a finished batch, and warn on re-scoring a student

**Date:** 2026-12-16
**Status:** Approved (short design — small change)

## Intent and why

The teacher scans one PDF at a time: scan → encode names in Review → write scores to the
class record → scan the next PDF. Today every scanned sheet lives in one running list
(`state.sheets`) that both Review and Class record show in full, and nothing ever removes a
sheet except the per-card **Remove sheet** button. So the next PDF's sheets pile up under the
last batch, and the teacher scrolls past students already handled.

Two things follow from working one PDF at a time:

1. Finished sheets should leave Review so it shows only the batch in hand.
2. Clearing finished sheets makes the app forget who was scored, so the same student could be
   scored again in a later PDF and silently overwrite their first score. The teacher wants a
   warning when that happens.

## Goals

- A manual **"Done with this batch"** button that removes the sheets already written to the
  class record and keeps every unfinished sheet.
- A session-long memory of scored names that warns, on Review, when a sheet is assigned to a
  student already scored this session.

## Non-goals / anti-goals

- No automatic clearing on write — the teacher presses the button when they decide a PDF is done.
- The re-scoring check only **warns**; it never blocks the write. (Overwriting a score can be
  legitimate — a re-scan of a bad photo.)
- It does not replace the existing within-one-batch duplicate rule, which still **blocks** the
  write when two sheets in the current list carry the same name.
- No cross-session or cross-device persistence; the memory is in RAM, like the scanned sheets.

## Constraints

- Session state is in-memory (`src/ui/state.ts`); the quiz survives reload, scanned sheets do not.
- A write can partially succeed: some names are skipped (not on a roster, collision, write
  failure). Only names whose score actually landed count as written/scored.

## Approaches considered

The two real forks were settled in the brainstorm:

- **Clear trigger:** automatic on write vs. a manual button → **manual button** (the teacher owns
  the "this PDF is done" decision).
- **Re-scoring:** block vs. warn, and within-batch vs. whole-session → **warn, whole-session**
  (the within-batch block already exists; the gap is across batches once sheets are cleared).

Given those, the build is determined; no competing implementation approaches remain.

## The how (decided)

**State (`src/ui/state.ts`)**
- Add `written?: boolean` to `SessionSheet`.
- Add `scored: Set<string>` to `state` (normalized names scored this session).
- Reset `scored` and drop `written` flags wherever sheets reset today: in `setQuiz` when the
  batch is discarded for a different quiz, and in `clearQuiz`.

**Write (`src/ui/screens/write.ts`)**
- In the write loop, for each name whose score actually landed (in `items`, not in `missed`,
  no throw), mark its sheet `written = true` and add `normalizeName(name)` to `state.scored`.
- Show a **"Done with this batch"** button only when `state.sheets.some(s => s.written)`.
  It sets `state.sheets = state.sheets.filter(s => !s.written)` and redraws.

**Review (`src/ui/screens/review.ts`)**
- On a sheet whose assigned student is in `state.scored`, show a warning line:
  *"Already scored this session — writing again overwrites the first score."* (alongside the
  existing "also on another sheet" warning).

## Left to the builder

- Exact button label/placement on Class record and warning copy wording (keep the sense above).
- Whether to map written names back to sheets by name or carry sheet references through the
  write loop — builder's call; result must be: only truly-written sheets get `written`.
