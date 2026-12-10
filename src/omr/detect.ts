// Find the four corner marks and warp the photo to the normalized form.
import { MARK_MM, layout, orientationBlock, type Pt, type SheetConfig } from '../geometry';
import { getCv } from './opencv';
import { inkMeter, type Gray } from './read';

export type ImageDataLike = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };

const PX_PER_MM = 8;
const MAX_SIDE = 2000;
const MAX_CANDIDATES = 24;
const MAX_TRIES = 40; // a cluttered photo must not stall the page

type Square = { center: Pt; area: number };

function findSquares(gray: any): Square[] {
  const cv = getCv();
  const side = Math.max(gray.cols, gray.rows);
  const bin = new cv.Mat(), contours = new cv.MatVector(), hierarchy = new cv.Mat();
  // Local threshold, so shadows and dim light do not swallow the marks.
  cv.adaptiveThreshold(gray, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, Math.round(side / 16) * 2 + 1, 10);
  cv.findContours(bin, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

  const out: Square[] = [];
  const poly = new cv.Mat();
  for (let i = 0; i < contours.size(); i++) {
    const c = contours.get(i);
    const area = cv.contourArea(c);
    const box = cv.boundingRect(c);
    // A mark clipped by the photo edge has a shifted centre and would skew the whole grid.
    const clipped = box.x <= 1 || box.y <= 1 || box.x + box.width >= gray.cols - 1 || box.y + box.height >= gray.rows - 1;
    if (!clipped && area >= (side * 0.012) ** 2 && area <= (side * 0.12) ** 2) {
      const { width, height } = cv.minAreaRect(c).size;
      cv.approxPolyDP(c, poly, 0.06 * cv.arcLength(c, true), true);
      const squarish = Math.max(width, height) <= 1.7 * Math.min(width, height) && area >= 0.75 * width * height;
      // Four corners cover nearly all of a square mark but only ~64% of a shaded bubble.
      if (squarish && poly.rows === 4 && cv.isContourConvex(poly) && cv.contourArea(poly) >= 0.85 * area) {
        const m = cv.moments(c);
        out.push({ center: { x: m.m10 / m.m00, y: m.m01 / m.m00 }, area });
      }
    }
    c.delete();
  }
  [bin, contours, hierarchy, poly].forEach((m) => m.delete());
  return out.sort((a, b) => b.area - a.area).slice(0, MAX_CANDIDATES);
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Groups of four squares that could be one form's marks, largest first, each ordered clockwise. */
function quads(squares: Square[]): Pt[][] {
  const found: { pts: Pt[]; size: number }[] = [];
  const n = squares.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++) {
          const four = [squares[a], squares[b], squares[c], squares[d]];
          if (four[0].area > 2.5 * four[3].area) continue; // squares are sorted by area
          const cx = four.reduce((s, q) => s + q.center.x, 0) / 4;
          const cy = four.reduce((s, q) => s + q.center.y, 0) / 4;
          const p = four
            .map((q) => q.center)
            .sort((u, v) => Math.atan2(u.y - cy, u.x - cx) - Math.atan2(v.y - cy, v.x - cx));

          const convex = p.every((u, i) => {
            const v = p[(i + 1) % 4], w = p[(i + 2) % 4];
            return (v.x - u.x) * (w.y - v.y) - (v.y - u.y) * (w.x - v.x) > 0;
          });
          if (!convex) continue;

          const [s0, s1, s2, s3] = p.map((u, i) => dist(u, p[(i + 1) % 4]));
          const even = (u: number, v: number) => Math.max(u, v) <= 1.35 * Math.min(u, v);
          if (!even(s0, s2) || !even(s1, s3)) continue;
          const short = Math.min(s0 + s2, s1 + s3) / 2, long = Math.max(s0 + s2, s1 + s3) / 2;
          if (short / long < 0.45 || short / long > 0.92) continue;
          // A real mark has a fixed size relative to the form (6 mm against 90 mm).
          const mark = Math.sqrt(four.reduce((s, q) => s + q.area, 0) / 4) / short;
          if (mark < (MARK_MM / 90) * 0.65 || mark > (MARK_MM / 90) * 1.45) continue;

          found.push({ pts: p, size: short * long });
        }
  return found.sort((x, y) => y.size - x.size).map((f) => f.pts);
}

function warp(gray: any, from: Pt[], cfg: SheetConfig): Gray {
  const cv = getCv();
  const L = layout(cfg);
  const w = Math.round(L.widthMm * PX_PER_MM), h = Math.round(L.heightMm * PX_PER_MM);
  const a = cv.matFromArray(4, 1, cv.CV_32FC2, from.flatMap((p) => [p.x, p.y]));
  const b = cv.matFromArray(4, 1, cv.CV_32FC2, L.marks.flatMap((p) => [(p.x * w) / L.widthMm, (p.y * h) / L.heightMm]));
  const m = cv.getPerspectiveTransform(a, b);
  const out = new cv.Mat();
  cv.warpPerspective(gray, out, m, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255));
  const image = { w, h, data: new Uint8Array(out.data) };
  [a, b, m, out].forEach((x) => x.delete());
  return image;
}

/** True when the printed circles sit where this warp says they should. */
function gridFits(image: Gray, cfg: SheetConfig): boolean {
  const L = layout(cfg);
  const sx = image.w / L.widthMm, sy = image.h / L.heightMm;
  const at = (x: number, y: number) => image.data[Math.round(y * sy) * image.w + Math.round(x * sx)] ?? 255;
  let fits = 0;
  for (const { center: c, r } of L.bubbles) {
    const paper = Math.max(at(c.x + 3, c.y - 0.4), at(c.x + 3, c.y), at(c.x + 3, c.y + 0.4)); // beside the circle
    let dark = 0;
    for (let a = 0; a < 12; a++) {
      const cos = Math.cos((a * Math.PI) / 6), sin = Math.sin((a * Math.PI) / 6);
      // a few radii, so slight blur, curl or the other paper size still land on the ring
      if ([0.82, 0.9, 1, 1.08].some((k) => at(c.x + r * k * cos, c.y + r * k * sin) < paper * 0.82)) dark++;
    }
    if (dark >= 9) fits++;
  }
  return fits >= L.bubbles.length * 0.8;
}

function uprightAt(image: Gray, cfg: SheetConfig): boolean {
  const L = layout(cfg);
  const { center } = orientationBlock(cfg);
  const meter = inkMeter(image, cfg);
  const there = meter(center, 1.5);
  const opposite = meter({ x: L.widthMm - center.x, y: L.heightMm - center.y }, 1.5);
  return there !== null && there > 0.6 && (opposite === null || opposite < 0.3) && gridFits(image, cfg);
}

export function toGrayMat(src: ImageDataLike): any {
  const cv = getCv();
  const rgba = new cv.Mat(src.height, src.width, cv.CV_8UC4);
  rgba.data.set(src.data);
  const gray = new cv.Mat();
  cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
  rgba.delete();
  const scale = MAX_SIDE / Math.max(src.width, src.height);
  if (scale < 1) cv.resize(gray, gray, new cv.Size(0, 0), scale, scale, cv.INTER_AREA);
  return gray;
}

/** The form inside these four marks, turned the right way up, or null if they are not a form. */
function readUpright(gray: any, p: Pt[], cfg: SheetConfig): Gray | null {
  // The sheet may be turned any way; the orientation bar settles which corner is top-left.
  for (let r = 0; r < 4; r++) {
    const from = [0, 1, 2, 3].map((i) => p[(r + i) % 4]);
    if (dist(from[0], from[1]) > dist(from[1], from[2])) continue; // the top edge is the short one
    const image = warp(gray, from, cfg);
    if (uprightAt(image, cfg)) return image;
  }
  return null;
}

export function detectAndNormalize(src: ImageDataLike, cfg: SheetConfig): Gray | null {
  const gray = toGrayMat(src);
  try {
    const all = quads(findSquares(gray));
    for (const p of all.slice(0, MAX_TRIES)) {
      const image = readUpright(gray, p, cfg);
      if (!image) continue;
      // A second sheet in the picture would be silently left out, so ask for one at a time.
      const others = all.filter((q) => q.every((pt) => !p.includes(pt))).slice(0, MAX_TRIES);
      return others.some((q) => readUpright(gray, q, cfg)) ? null : image;
    }
    return null;
  } finally {
    gray.delete();
  }
}
