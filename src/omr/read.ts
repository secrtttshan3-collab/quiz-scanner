import { BUBBLE_R_MM, RING_MM, ROWS, layout, setBubbles, type BubbleCell, type Pt, type SheetConfig } from '../geometry';
import type { Mark } from '../scoring';
import type { SetId } from '../sets';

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
  const marks = L.marks.map((m) => mean(sample(img, sx, sy, m, 2, true)));
  const darkest = Math.min(...marks);
  const black = marks.map((v) => (v - darkest > 60 ? darkest : v)); // a cropped-off mark is no measure of ink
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

// Paper is rarely flat, so each item's circles are looked for around where they should be.
const REACH = 6; // search steps each way, 1.5 mm: under half the row spacing
const STEP = 0.25; // mm
const MAX_JUMP = 0.75; // mm between neighbouring items; paper bends gradually, so more means a wrong match
const AROUND = Array.from({ length: 12 }, (_, a) => [Math.cos((a * Math.PI) / 6), Math.sin((a * Math.PI) / 6)]);

/** Where every bubble really is, or null if this image does not hold this sheet's grid. */
export function locate(img: Gray, cfg: SheetConfig): Pt[] | null {
  const L = layout(cfg);
  const sx = img.w / L.widthMm, sy = img.h / L.heightMm;
  const at = (x: number, y: number) => img.data[Math.round(y * sy) * img.w + Math.round(x * sx)] ?? 255;
  /** How many of 12 points round the printed circle are dark, for a circle moved by (dx, dy). */
  const ring = ({ center, r }: BubbleCell, dx: number, dy: number) => {
    const x = center.x + dx, y = center.y + dy;
    const paper = Math.max(at(x + 2.65, y - 0.4), at(x + 2.65, y), at(x + 2.65, y + 0.4)); // in the gap beside the circle
    return AROUND.filter(([cos, sin]) => [0.84, 0.92, 1, 1.08, 1.18].some((k) => at(x + r * k * cos, y + r * k * sin) < paper * 0.82)).length;
  };

  const centers: Pt[] = [];
  let last = { x: 0, y: 0 };
  for (let q = 0; q < cfg.questions; q++) {
    const row = L.bubbles.slice(q * 4, q * 4 + 4);
    let best = -1, found: Pt[] = [];
    for (let i = -REACH; i <= REACH; i++)
      for (let j = -REACH; j <= REACH; j++) {
        const total = row.reduce((sum, b) => sum + ring(b, i * STEP, j * STEP), 0);
        if (total > best) (best = total), (found = []);
        if (total === best) found.push({ x: i * STEP, y: j * STEP });
      }
    // Several offsets usually tie; their middle is the circle's centre.
    const off = { x: mean(found.map((p) => p.x)), y: mean(found.map((p) => p.y)) };
    if (row.filter((b) => ring(b, off.x, off.y) >= 9).length < 3) return null;
    if (q % ROWS && Math.hypot(off.x - last.x, off.y - last.y) > MAX_JUMP) return null;
    last = off;
    centers.push(...row.map((b) => ({ x: b.center.x + off.x, y: b.center.y + off.y })));
  }
  return centers;
}

const OUTER = BUBBLE_R_MM + RING_MM / 2;
const DIAGONALS = [45, 135, 225, 315];

/** An X drawn over a bubble sticks out past the ring in the diagonals, with gaps above or below; a spilled shade has none. */
function crossed(img: Gray, sx: number, sy: number, c: Pt): boolean {
  const around = sample(img, sx, sy, c, 3.5, false);
  const paper = around[Math.floor(around.length * 0.9)];
  const dark = (x: number, y: number) => (img.data[Math.round(y * sy) * img.w + Math.round(x * sx)] ?? 255) < paper * 0.6;
  const sticksOut = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return [0.6, 0.9, 1.2].some((k) => dark(c.x + (OUTER + k) * Math.cos(a), c.y + (OUTER + k) * Math.sin(a)));
  };
  if (sticksOut(90) && sticksOut(270)) return false;
  return DIAGONALS.filter((mid) => [-20, -10, 0, 10, 20].some((d) => sticksOut(mid + d))).length >= 3;
}

export function readForm(img: Gray, cfg: SheetConfig): { answers: Mark[]; filledRatio: number[]; centers: Pt[] } {
  const meter = inkMeter(img, cfg);
  const L = layout(cfg);
  const { bubbles } = L;
  const sx = img.w / L.widthMm, sy = img.h / L.heightMm;
  const centers = locate(img, cfg) ?? bubbles.map((b) => b.center);
  const ratios = bubbles.map((b, i) => meter(centers[i], b.r * 0.65)); // inside the printed ring

  const answers: Mark[] = [];
  for (let q = 0; q < cfg.questions; q++) {
    const row = ratios.slice(q * 4, q * 4 + 4);
    if (row.some((r) => r === null)) {
      answers.push('ambiguous');
      continue;
    }
    const struck = (row as number[]).map((r, i) => r >= FILL && crossed(img, sx, sy, centers[q * 4 + i]));
    const [first, second] = (row as number[])
      .map((r, i) => ({ r: struck[i] ? 0 : r, i })) // a crossed-out bubble no longer counts
      .sort((a, b) => b.r - a.r);
    if (struck.includes(true) && first.r < FILL) answers.push('ambiguous');
    else if (first.r < FAINT) answers.push('blank');
    else if (first.r < FILL || second.r >= FILL || (second.r >= FAINT && second.r >= first.r * RIVAL))
      answers.push('ambiguous');
    else answers.push('ABCD'[first.i] as Mark);
  }
  return { answers, filledRatio: ratios.map((r) => r ?? 0), centers };
}

/** The pre-filled set bubble, or null unless exactly one is clearly filled and the other clearly empty. */
export function readSet(img: Gray, cfg: SheetConfig): SetId | null {
  const meter = inkMeter(img, cfg);
  const [a, b] = setBubbles(cfg).map((s) => meter(s.center, s.r * 0.65));
  if (a === null || b === null) return null;
  if (a >= FILL && b < FAINT) return 'A';
  return b >= FILL && a < FAINT ? 'B' : null;
}
