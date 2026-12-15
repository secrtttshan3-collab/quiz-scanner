// Single source of truth for the printed form: the generator draws it, the reader samples it.
import type { SetId } from './sets';

export type SheetConfig = { questions: number; choices: 4; paper: 'short' | 'long'; perPage: 4 };
export type Pt = { x: number; y: number };
export type BubbleCell = { q: number; choice: 0 | 1 | 2 | 3; center: Pt; r: number };
export type FormLayout = {
  widthMm: number;
  heightMm: number;
  marks: Pt[]; // centres, clockwise from top-left
  nameLine: { from: Pt; to: Pt };
  bubbles: BubbleCell[];
};

export const MAX_QUESTIONS = 51;
export const MARK_MM = 6;
export const EDGE_MARK_MM = 2.8;
export const BUBBLE_R_MM = 1.8;
export const RING_MM = 0.45; // printed ring thickness
export const ROWS = 17; // items per column
const MARK_INSET = 9; // mark centre from form edge; clears printers' unprintable margin

const PAPER = { short: { w: 216, h: 279 }, long: { w: 216, h: 330 } };

// Measured from the department's own form, in thousandths of the rectangle between the corner marks.
const COLUMN_U = [108.8, 445.3, 778.6]; // choice A of each column
const CHOICE_U = 58.5;
const ROW_V = 163;
const PITCH_V = 48;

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

/** A point given as thousandths across and down the rectangle between the corner marks. */
export function at(cfg: SheetConfig, u: number, v: number): Pt {
  const { w, h } = PAPER[cfg.paper];
  return { x: MARK_INSET + (u / 1000) * (w / 2 - 2 * MARK_INSET), y: MARK_INSET + (v / 1000) * (h / 2 - 2 * MARK_INSET) };
}

/** Where the column letters are printed. */
export const columnHeads = (cfg: SheetConfig): Pt[][] =>
  COLUMN_U.slice(0, Math.ceil(cfg.questions / ROWS)).map((u) => [0, 1, 2, 3].map((c) => at(cfg, u + c * CHOICE_U, 132)));

export function layout(cfg: SheetConfig): FormLayout {
  if (!Number.isInteger(cfg.questions) || cfg.questions < 1 || cfg.questions > MAX_QUESTIONS)
    throw new Error(`questions must be 1-${MAX_QUESTIONS}`);

  const bubbles: BubbleCell[] = [];
  // Slot positions never depend on the question count, so a short quiz reads with the same grid.
  for (let i = 0; i < cfg.questions; i++) {
    const u = COLUMN_U[Math.floor(i / ROWS)];
    const v = ROW_V + (i % ROWS) * PITCH_V;
    for (const choice of [0, 1, 2, 3] as const)
      bubbles.push({ q: i + 1, choice, center: at(cfg, u + choice * CHOICE_U, v), r: BUBBLE_R_MM });
  }

  return {
    widthMm: PAPER[cfg.paper].w / 2,
    heightMm: PAPER[cfg.paper].h / 2,
    marks: [at(cfg, 0, 0), at(cfg, 1000, 0), at(cfg, 1000, 1000), at(cfg, 0, 1000)],
    nameLine: { from: at(cfg, 200, 76), to: at(cfg, 945, 76) },
    bubbles,
  };
}

/** The small squares along the edges, as on the department's form. The reader does not use them. */
export const edgeMarks = (cfg: SheetConfig): Pt[] =>
  [[500, 0], [500, 1000], [0, 499], [1000, 496], [0, 748], [0, 788]].map(([u, v]) => at(cfg, u, v));

/** Printed filled on one side, so the reader knows which set a sheet is. In the slot that item 51 would use,
 *  so a two-set quiz tops out at 50 items; a single-set quiz uses all 51 and never prints these. */
export function setBubbles(cfg: SheetConfig): { set: SetId; center: Pt; r: number }[] {
  const v = ROW_V + (ROWS - 1) * PITCH_V;
  return [
    { set: 'A', center: at(cfg, 836.5, v), r: BUBBLE_R_MM },
    { set: 'B', center: at(cfg, 952.8, v), r: BUBBLE_R_MM },
  ];
}

/** Dot beside the top-left mark: tells the reader which way up the sheet is. */
export function orientationDot(cfg: SheetConfig): { center: Pt; r: number } {
  return { center: at(cfg, 64, -4), r: 1.2 };
}
