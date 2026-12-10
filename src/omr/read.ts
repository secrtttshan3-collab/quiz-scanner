import { layout, type Pt, type SheetConfig } from '../geometry';
import type { Mark } from '../scoring';

/** One form, normalized so layout() millimetres map linearly onto pixels. */
export type Gray = { w: number; h: number; data: Uint8Array };

// Darkness is relative: 0 = the paper around the bubble, 1 = the printed corner marks.
const FILL = 0.45; // at or above: shaded
const FAINT = 0.25; // between FAINT and FILL: too weak to trust
const RIVAL = 0.5; // a second mark this close to the first makes the item ambiguous
const MIN_CONTRAST = 40; // grey levels between paper and ink below which nothing is readable

/** Sorted grey levels of the pixels in a disc (or square) around a point given in mm. */
function sample(img: Gray, sx: number, sy: number, c: Pt, rMm: number, disc: boolean): number[] {
  const cx = c.x * sx, cy = c.y * sy, rx = rMm * sx, ry = rMm * sy;
  const out: number[] = [];
  for (let y = Math.max(0, Math.ceil(cy - ry)); y <= Math.min(img.h - 1, Math.floor(cy + ry)); y++)
    for (let x = Math.max(0, Math.ceil(cx - rx)); x <= Math.min(img.w - 1, Math.floor(cx + rx)); x++)
      if (!disc || ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) out.push(img.data[y * img.w + x]);
  return out.sort((a, b) => a - b);
}

const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / (v.length || 1);

/** Returns how dark a patch is, compensating for uneven light across the sheet. */
export function inkMeter(img: Gray, cfg: SheetConfig) {
  const L = layout(cfg);
  const sx = img.w / L.widthMm, sy = img.h / L.heightMm;
  const black = L.marks.map((m) => mean(sample(img, sx, sy, m, 2, true)));
  const [tl, , br] = L.marks;

  return (c: Pt, rMm: number): number | null => {
    const u = (c.x - tl.x) / (br.x - tl.x), v = (c.y - tl.y) / (br.y - tl.y);
    const ink =
      black[0] * (1 - u) * (1 - v) + black[1] * u * (1 - v) + black[2] * u * v + black[3] * (1 - u) * v;
    const around = sample(img, sx, sy, c, 3, false);
    const paper = around[Math.floor(around.length * 0.9)];
    if (!(paper - ink >= MIN_CONTRAST)) return null;
    return Math.min(1, Math.max(0, (paper - mean(sample(img, sx, sy, c, rMm, true))) / (paper - ink)));
  };
}

export function readForm(img: Gray, cfg: SheetConfig): { answers: Mark[]; filledRatio: number[] } {
  const meter = inkMeter(img, cfg);
  const ratios = layout(cfg).bubbles.map((b) => meter(b.center, b.r * 0.65)); // inside the printed ring

  const answers: Mark[] = [];
  for (let q = 0; q < cfg.questions; q++) {
    const row = ratios.slice(q * 5, q * 5 + 5);
    if (row.some((r) => r === null)) {
      answers.push('ambiguous');
      continue;
    }
    const [first, second] = (row as number[]).map((r, i) => ({ r, i })).sort((a, b) => b.r - a.r);
    if (first.r < FAINT) answers.push('blank');
    else if (first.r < FILL || second.r >= FILL || (second.r >= FAINT && second.r >= first.r * RIVAL))
      answers.push('ambiguous');
    else answers.push('ABCDE'[first.i] as Mark);
  }
  return { answers, filledRatio: ratios.map((r) => r ?? 0) };
}
