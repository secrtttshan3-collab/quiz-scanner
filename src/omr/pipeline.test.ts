import { Resvg } from '@resvg/resvg-js';
import { beforeAll, describe, expect, test } from 'vitest';
import { layout, type SheetConfig } from '../geometry';
import type { Mark } from '../scoring';
import { renderSheetSvg } from '../sheet/generator';
import { getCv, loadOpenCv } from './opencv';
import { gradeImage, type GradeResult } from './pipeline';
import { renderFilledForm, type Rgba } from './testFixtures';

const cfg: SheetConfig = { questions: 50, choices: 4, paper: 'short', perPage: 4 };
const key = Array.from({ length: 50 }, (_, i) => 'ABCD'[(i * 3) % 4]) as Mark[];
// Items 1-47 answered correctly, 48 wrong, 49 double-marked, 50 left blank.
const fills = [
  ...key.slice(0, 47).map((choice, i) => ({ q: i + 1, choice })),
  { q: 48, choice: key[47] === 'A' ? 'B' : 'A' },
  { q: 49, choice: 'A' },
  { q: 49, choice: 'C' },
];
const expected = [...key.slice(0, 47), fills[47].choice, 'ambiguous', 'blank'];

type Quad = [number, number][]; // where the form's TL, TR, BR, BL land

/** Photograph the rendered form: place its corners at `to` on a dark table. */
function shoot(img: Rgba, width: number, height: number, to: Quad, blur = 0): Rgba {
  const cv = getCv();
  const src = new cv.Mat(img.height, img.width, cv.CV_8UC4);
  src.data.set(img.data);
  const a = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, img.width, 0, img.width, img.height, 0, img.height]);
  const b = cv.matFromArray(4, 1, cv.CV_32FC2, to.flat());
  const m = cv.getPerspectiveTransform(a, b);
  const out = new cv.Mat();
  cv.warpPerspective(src, out, m, new cv.Size(width, height), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(70, 60, 50, 255));
  if (blur) cv.GaussianBlur(out, out, new cv.Size(0, 0), blur);
  const shot = { width, height, data: new Uint8ClampedArray(out.data) };
  [src, a, b, m, out].forEach((x) => x.delete());
  return shot;
}

const answersOf = (img: Rgba, c = cfg) => {
  const r = gradeImage(img, c, key);
  if ('error' in r) throw new Error(r.error);
  return r;
};

describe('gradeImage', () => {
  let form: Rgba;
  beforeAll(async () => {
    await loadOpenCv();
    form = renderFilledForm(cfg, fills);
  });

  const { w, h } = { w: 864, h: 1116 };

  test('grades an axis-aligned photo', () => {
    const r = answersOf(form);
    expect(r.answers).toEqual(expected);
    expect(r.grade.score).toBe(47);
    expect([r.image.w, r.image.h]).toEqual([w, h]);
  });

  test('grades a rotated and skewed photo', () => {
    const photo = shoot(form, 1200, 1500, [[250, 90], [1040, 190], [940, 1330], [70, 1180]]);
    expect(answersOf(photo).answers).toEqual(expected);
  });

  test('grades a slightly blurred photo', () => {
    const photo = shoot(form, 1000, 1300, [[60, 70], [930, 80], [940, 1220], [55, 1210]], 1.5);
    expect(answersOf(photo).answers).toEqual(expected);
  });

  test.each([
    ['upside down', [[950, 1200], [50, 1200], [50, 50], [950, 50]] as Quad, 1000, 1250],
    ['turned a quarter', [[1200, 50], [1200, 950], [50, 950], [50, 50]] as Quad, 1250, 1000],
  ])('grades a sheet photographed %s', (_name, to, width, height) => {
    expect(answersOf(shoot(form, width, height, to)).answers).toEqual(expected);
  });

  test('a dim, unevenly lit photo is right or flagged, never wrong', () => {
    const photo = shoot(form, 1000, 1300, [[60, 70], [930, 80], [940, 1220], [55, 1210]]);
    for (let i = 0; i < photo.data.length; i += 4) {
      const p = i / 4;
      const light = 0.55 + (0.45 * (p % photo.width)) / photo.width;
      const noise = ((p * 7919) % 11) - 5;
      for (let c = 0; c < 3; c++) photo.data[i + c] = (40 + photo.data[i + c] * 0.45) * light + noise;
    }
    answersOf(photo).answers.forEach((a, i) => expect([expected[i], 'ambiguous']).toContain(a));
  });

  test('grades a skewed photo of a sheet with an exam title', () => {
    const titled = renderFilledForm(cfg, fills, 8, 'PRELIMINARY EXAMINATION IN MATHEMATICS');
    const photo = shoot(titled, 1200, 1500, [[250, 90], [1040, 190], [940, 1330], [70, 1180]]);
    expect(answersOf(photo).answers).toEqual(expected);
  });

  test('reads long-bond sheets', () => {
    const long = { ...cfg, paper: 'long' as const };
    expect(answersOf(renderFilledForm(long, fills), long).answers).toEqual(expected);
  });

  test('reads a long-bond photo without being told the paper size', () => {
    const photo = shoot(renderFilledForm({ ...cfg, paper: 'long' }, fills), 1000, 1500, [[60, 70], [930, 90], [920, 1420], [55, 1400]]);
    expect(answersOf(photo, cfg).answers).toEqual(expected);
  });

  test('reads a sheet held up in a small landscape camera frame', () => {
    const photo = shoot(form, 1000, 562, [[340, 40], [660, 40], [660, 520], [340, 520]]);
    expect(answersOf(photo).answers).toEqual(expected);
  });

  test('returns not_detected for a blank image', () => {
    const blank = { width: 600, height: 800, data: new Uint8ClampedArray(600 * 800 * 4).fill(255) };
    expect(gradeImage(blank, cfg, key)).toEqual({ error: 'not_detected' });
  });

  test('returns not_detected when a corner is cut off', () => {
    const cropped = shoot(form, 800, 1300, [[-60, 70], [790, 80], [795, 1220], [-60, 1210]]);
    expect(gradeImage(cropped, cfg, key)).toEqual({ error: 'not_detected' });
  });

  test.each([0.6, 1])('shaded bubbles never stand in for a missing corner (darkness %s)', (darkness) => {
    // Every bubble shaded: the worst case for mistaking bubbles for corner marks.
    const all = Array.from({ length: 200 }, (_, i) => ({ q: Math.floor(i / 4) + 1, choice: 'ABCD'[i % 4], darkness }));
    const cropped = shoot(renderFilledForm(cfg, all), 800, 1300, [[-60, 70], [790, 80], [795, 1220], [-60, 1210]]);
    expect(gradeImage(cropped, cfg, key)).toEqual({ error: 'not_detected' });
  });

  test('returns not_detected for a mirrored image', () => {
    const mirrored = shoot(form, w, h, [[w, 0], [0, 0], [0, h], [w, h]]);
    expect(gradeImage(mirrored, cfg, key)).toEqual({ error: 'not_detected' });
  });

  test('rejects an uncut page rather than reading one sheet and dropping the rest', () => {
    const svg = renderSheetSvg(cfg).replace('width="216mm" height="279mm"', 'width="216" height="279"');
    const page = new Resvg(svg, { fitTo: { mode: 'width', value: 1300 } }).render();
    const photo = { width: page.width, height: page.height, data: new Uint8ClampedArray(page.pixels) };
    expect(gradeImage(photo, cfg, key)).toEqual({ error: 'not_detected' });
  });

  test('refuses a key whose length does not match the sheet', () => {
    expect(() => gradeImage(form, cfg, key.slice(0, 10))).toThrow();
  });
});

/** Bows the middle of the sheet by up to \`mm\`, as paper that is not lying flat does. */
function bend(img: Rgba, mmX: number, mmY: number): Rgba {
  const out = new Uint8ClampedArray(img.data.length).fill(255);
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const k = Math.sin((Math.PI * x) / img.width) * Math.sin((Math.PI * y) / img.height) * 8; // 8 px per mm
      const from = (Math.round(y + mmY * k) * img.width + Math.round(x + mmX * k)) * 4;
      if (from >= 0 && from + 4 <= img.data.length) out.set(img.data.subarray(from, from + 4), (y * img.width + x) * 4);
    }
  return { ...img, data: out };
}

describe('a sheet that is not flat', () => {
  let form: Rgba;
  beforeAll(async () => {
    await loadOpenCv();
    form = renderFilledForm(cfg, fills);
  });
  const framed = (img: Rgba) => shoot(img, 1000, 1300, [[60, 70], [930, 80], [940, 1220], [55, 1210]]);

  test.each([[1.2, 0], [0, 1.2], [0, -1.2], [-1, 1]])('reads a gently bowed sheet (%s mm, %s mm)', (x, y) => {
    expect(answersOf(framed(bend(form, x, y))).answers).toEqual(expected);
  });

  // 4 mm is a whole row down: the reader must never take one item for its neighbour.
  test.each([[0, 4], [0, -4], [6, 0], [0, 2.5]])('a badly bowed sheet is right, flagged or rejected (%s mm, %s mm)', (x, y) => {
    const r = gradeImage(framed(bend(form, x, y)), cfg, key);
    if ('error' in r) return;
    r.answers.forEach((a, i) => expect([expected[i], 'ambiguous', 'blank']).toContain(a));
  });
});

describe('a sheet that does not match the key', () => {
  test('is rejected when it has fewer items than the key', async () => {
    await loadOpenCv();
    const printed = renderFilledForm({ ...cfg, questions: 20 }, [{ q: 1, choice: 'A' }]);
    expect(gradeImage(printed, cfg, key)).toEqual({ error: 'not_detected' });
  });

  test('is rejected even when only a few items short', async () => {
    await loadOpenCv();
    const printed = renderFilledForm({ ...cfg, questions: 45 }, [{ q: 1, choice: 'A' }]);
    expect(gradeImage(printed, cfg, key)).toEqual({ error: 'not_detected' });
  });
});

describe('a quiz with two sets', () => {
  const order = Array.from({ length: 50 }, (_, i) => 50 - i);
  const photo = (img: Rgba) => shoot(img, 1200, 1500, [[250, 90], [1040, 190], [940, 1330], [70, 1180]]);
  const graded = (img: Rgba) => gradeImage(img, cfg, key, order) as Extract<GradeResult, { image: unknown }>;
  const a = order.map((_, i) => ({ q: i + 1, choice: key[i] as string }));
  const b = order.map((q, i) => ({ q: i + 1, choice: key[q - 1] as string }));
  beforeAll(() => loadOpenCv());

  test.each(['short', 'long'] as const)('a Set B sheet scores the same as Set A (%s bond)', (paper) => {
    const sheet = { ...cfg, paper };
    const ra = graded(photo(renderFilledForm(sheet, a, 8, 'PRELIM', 'A')));
    const rb = graded(photo(renderFilledForm(sheet, b, 8, 'PRELIM', 'B')));
    expect([ra.set, rb.set]).toEqual(['A', 'B']);
    expect(rb.answers).toEqual(ra.answers);
    expect(rb.grade.score).toBe(50);
  });

  test('carries the bubble centers on the result', () => {
    expect(graded(renderFilledForm(cfg, [{ q: 1, choice: 'A' }])).centers).toHaveLength(cfg.questions * 4);
  });

  test('a sheet without a set bubble is not taken as Set A', () => {
    expect(graded(renderFilledForm(cfg, [{ q: 1, choice: 'A' }])).set).toBeNull();
  });
});

test('a short-bond photo reads in the long-bond frame the app uses, X changes included', async () => {
  await loadOpenCv();
  const changed = renderFilledForm(cfg, [...fills, { q: 5, choice: key[4] === 'A' ? 'B' : 'A', crossed: true }]);
  const photo = shoot(changed, 1200, 1500, [[250, 90], [1040, 190], [940, 1330], [70, 1180]]);
  expect(answersOf(photo, { ...cfg, paper: 'long' }).answers).toEqual(expected);
});

describe('a scan whose corner squares were cropped off', () => {
  let form: Rgba, bare: Rgba;
  const slightly = (img: Rgba) => shoot(img, 900, 1500, [[20, 25], [880, 35], [872, 1480], [12, 1470]]);
  /** Paints over three corner squares and the orientation dot, as a tight crop does. */
  const crop = (img: Rgba) => {
    const out = { ...img, data: new Uint8ClampedArray(img.data) };
    const blot = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y < y1; y++) out.data.fill(255, (y * img.width + x0) * 4, (y * img.width + x1) * 4);
    };
    const edge = 13 * 8; // 8 px per mm
    blot(0, 0, 17 * 8, edge);
    blot(img.width - edge, 0, img.width, edge);
    blot(0, img.height - edge, edge, img.height);
    return out;
  };
  const long = { ...cfg, paper: 'long' as const };
  const scan = (img: Rgba, c = long) => gradeImage(img, c, key.slice(0, c.questions), undefined, true);
  beforeAll(async () => {
    await loadOpenCv();
    form = renderFilledForm(long, fills);
    bare = crop(form);
  });

  test('is lined up by its bubbles', () => {
    const r = scan(slightly(bare));
    expect('answers' in r && r.answers).toEqual(expected);
  });

  test.each([true, false])('reads through the white streaks of a bad printer (corners cropped: %s)', (cropped) => {
    const out = { ...form, data: new Uint8ClampedArray((cropped ? bare : form).data) };
    const { bubbles } = layout(long);
    for (const [q, from, to] of [[5, -1.9, -1.2], [12, -0.3, 0.3]]) {
      const y = bubbles[(q - 1) * 4].center.y;
      out.data.fill(255, Math.round((y + from) * 8) * out.width * 4, Math.round((y + to) * 8) * out.width * 4);
    }
    const r = scan(slightly(out));
    expect('answers' in r && r.answers).toEqual(expected);
  });

  test('is still refused from the live camera', () => {
    expect(gradeImage(slightly(bare), long, key)).toEqual({ error: 'not_detected' });
  });

  test('is refused upside down rather than read backwards', () => {
    const turned = shoot(bare, 900, 1500, [[880, 1480], [20, 1470], [25, 25], [875, 30]]);
    expect(scan(turned)).toEqual({ error: 'not_detected' });
  });

  test('is refused when the bubbles do not match the key', () => {
    expect(scan(slightly(crop(renderFilledForm({ ...long, questions: 40 }, [{ q: 1, choice: 'A' }]))))).toEqual({ error: 'not_detected' });
  });
});
