// Single source of truth for the printed form: the generator draws it, the reader samples it.
import type { SetId } from './sets';

export type SheetConfig = { questions: number; choices: 5; paper: 'short' | 'long'; perPage: 4 };
export type Pt = { x: number; y: number };
export type BubbleCell = { q: number; choice: 0 | 1 | 2 | 3 | 4; center: Pt; r: number };
export type FormLayout = {
  widthMm: number;
  heightMm: number;
  marks: Pt[]; // centres, clockwise from top-left
  nameLine: { from: Pt; to: Pt };
  bubbles: BubbleCell[];
};

export const MAX_QUESTIONS = 50;
export const MARK_MM = 6;
export const BUBBLE_R_MM = 1.7;
export const ROWS = 25; // items per column
const MARK_INSET = 9; // mark centre from form edge; clears printers' unprintable margin

const PAPER = { short: { w: 216, h: 279 }, long: { w: 216, h: 330 } };

export function pageForms(cfg: SheetConfig): { pageWmm: number; pageHmm: number; origins: Pt[] } {
  const { w, h } = PAPER[cfg.paper];
  return {
    pageWmm: w,
    pageHmm: h,
    origins: [
      { x: 0, y: 0 },
      { x: w / 2, y: 0 },
      { x: 0, y: h / 2 },
      { x: w / 2, y: h / 2 },
    ],
  };
}

/** Maps a point authored on the short-bond quarter (108×139.5 mm) onto this paper, relative to the marks. */
export function place(cfg: SheetConfig, x: number, y: number): Pt {
  const stretch = (PAPER[cfg.paper].h / 2 - 2 * MARK_INSET) / (PAPER.short.h / 2 - 2 * MARK_INSET);
  return { x, y: MARK_INSET + (y - MARK_INSET) * stretch };
}

export function layout(cfg: SheetConfig): FormLayout {
  if (!Number.isInteger(cfg.questions) || cfg.questions < 1 || cfg.questions > MAX_QUESTIONS)
    throw new Error(`questions must be 1-${MAX_QUESTIONS}`);
  const widthMm = PAPER[cfg.paper].w / 2;
  const heightMm = PAPER[cfg.paper].h / 2;
  const right = widthMm - MARK_INSET;
  const bottom = heightMm - MARK_INSET;

  const bubbles: BubbleCell[] = [];
  // Slot positions never depend on the question count, so a short quiz reads with the same grid.
  for (let i = 0; i < cfg.questions; i++) {
    const x0 = i < ROWS ? 23 : 66;
    const y = 27 + (i % ROWS) * ((124 - 27) / (ROWS - 1));
    for (const choice of [0, 1, 2, 3, 4] as const)
      bubbles.push({ q: i + 1, choice, center: place(cfg, x0 + choice * 6, y), r: BUBBLE_R_MM });
  }

  return {
    widthMm,
    heightMm,
    marks: [
      { x: MARK_INSET, y: MARK_INSET },
      { x: right, y: MARK_INSET },
      { x: right, y: bottom },
      { x: MARK_INSET, y: bottom },
    ],
    nameLine: { from: place(cfg, 25, 18), to: place(cfg, 94, 18) },
    bubbles,
  };
}

/** Printed filled on one side, so the reader knows which set a sheet is. In the clear strip below the answers. */
export function setBubbles(cfg: SheetConfig): { set: SetId; center: Pt; r: number }[] {
  return [
    { set: 'A', center: place(cfg, 62, 131), r: BUBBLE_R_MM },
    { set: 'B', center: place(cfg, 74, 131), r: BUBBLE_R_MM },
  ];
}

/** Solid bar beside the top-left mark: tells the reader which way up the sheet is. */
export function orientationBlock(cfg: SheetConfig): { center: Pt; w: number; h: number } {
  return { center: place(cfg, 21, MARK_INSET), w: 10, h: 4 };
}
