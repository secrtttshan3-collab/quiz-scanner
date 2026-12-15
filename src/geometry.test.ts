import { describe, expect, test } from 'vitest';
import { layout, pageForms, setBubbles, type SheetConfig } from './geometry';

const short: SheetConfig = { questions: 50, choices: 4, paper: 'short', perPage: 4 };
const long: SheetConfig = { ...short, paper: 'long' };

describe('layout', () => {
  test('returns questions×4 bubbles', () => {
    expect(layout(short).bubbles.length).toBe(200);
    expect(layout({ ...short, questions: 20 }).bubbles.length).toBe(80);
  });

  test('runs down three columns of 17', () => {
    const first = (q: number) => layout(short).bubbles[(q - 1) * 4].center;
    expect([first(18).y, first(35).y]).toEqual([first(1).y, first(1).y]);
    expect(first(17).x).toBe(first(1).x);
    expect(first(35).x).toBeGreaterThan(first(18).x);
  });

  test('has four corner marks', () => {
    expect(layout(short).marks.length).toBe(4);
  });

  test.each([short, long])('bubbles never overlap ($paper)', (cfg) => {
    const b = layout(cfg).bubbles;
    for (let i = 0; i < b.length; i++)
      for (let j = i + 1; j < b.length; j++)
        expect(Math.hypot(b[i].center.x - b[j].center.x, b[i].center.y - b[j].center.y)).toBeGreaterThanOrEqual(2 * b[i].r);
  });

  test('50 items fit one short-bond quarter', () => {
    const page = pageForms(short);
    expect(page.origins.length).toBe(4);
    for (const { center, r } of layout(short).bubbles) {
      expect(center.x - r).toBeGreaterThan(0);
      expect(center.y - r).toBeGreaterThan(0);
      expect(center.x + r).toBeLessThan(page.pageWmm / 2);
      expect(center.y + r).toBeLessThan(page.pageHmm / 2);
    }
  });

  test('long paper is taller than short', () => {
    expect(layout(long).heightMm).toBeGreaterThan(layout(short).heightMm);
  });

  test('positions are the same fraction of the mark rectangle on both papers', () => {
    const frac = (cfg: SheetConfig) => {
      const L = layout(cfg);
      const [tl, , br] = L.marks;
      return L.bubbles.map((b) => ((b.center.y - tl.y) / (br.y - tl.y)).toFixed(4));
    };
    expect(frac(long)).toEqual(frac(short));
  });

  test('the set bubbles sit clear of the answers', () => {
    for (const s of setBubbles(short))
      for (const b of layout(short).bubbles) expect(Math.hypot(s.center.x - b.center.x, s.center.y - b.center.y)).toBeGreaterThan(s.r + b.r);
  });

  test('accepts 51 but rejects more', () => {
    expect(() => layout({ ...short, questions: 51 })).not.toThrow();
    expect(() => layout({ ...short, questions: 52 })).toThrow();
  });
});
