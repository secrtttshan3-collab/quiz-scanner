# Camera auto-capture with a green frame

## Why
The teacher checks late students' sheets one at a time with the camera on Scan sheets. Today it seems to never capture: Capture now only appears after the reader loads (seconds on a phone), the button and status sit above the video while results sit below it, and nothing captures without a tap or signals that it did.

## Goal
Hold the sheet up, see the score, hand it back. No hunting for a button.

## Non-goals
- Naming the student at capture time (still in Review).
- Keeping the batch across a reload.
- Moving reading to a worker (later, only if old phones lag).

## Approaches
- **Reuse gradeImage in a loop (picked):** seeing a sheet is reading it, so no new detector.
- Separate cheap corner finder: more code, same outcome.
- Manual tap with better feedback: user chose automatic.

## Design (approved 2026-12-17)
- Video wrapped in a border: grey + "Looking for the sheet…" while searching, green + "Hold still…" when gradeImage finds the sheet.
- Loop: ~every 300 ms, grade a downscaled frame; next tick scheduled only after the read finishes (setTimeout chain, no pile-up).
- Capture when two consecutive found frames give identical answers. Then grade one full-size frame and use it (fall back to the small-frame result if the full read fails), add via existing addSheet as "Camera sheet N".
- On capture: navigator.vibrate where available, brief flash, result in large text overlaid on the video.
- Re-arm only after the sheet has left view (not found on consecutive ticks), so a sheet is never counted twice.
- Capture now sits directly under the video, visible from the start, disabled and labelled "Loading reader…" until OpenCV is ready; it stays as a manual backup.
- Loop stops when the screen is left or the quiz changes.

## Left to the builder
Exact tick interval, downscale size, number of "gone" ticks, flash styling.
