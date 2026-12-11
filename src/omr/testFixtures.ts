// Test-only: rasterize a generated form with chosen bubbles shaded.
import { Resvg } from '@resvg/resvg-js';
import { layout, type SheetConfig } from '../geometry';
import type { SetId } from '../sets';
import { renderForm } from '../sheet/generator';

/** darkness: 0 = paper, 1 = solid black. radiusMm defaults to a nearly full bubble. */
export type Fill = { q: number; choice: string; darkness?: number; radiusMm?: number };
export type Rgba = { width: number; height: number; data: Uint8ClampedArray };

export function renderFilledForm(cfg: SheetConfig, fills: Fill[], pxPerMm = 8, title = '', set?: SetId): Rgba {
  const L = layout(cfg);
  const marks = fills.map((f) => {
    const b = L.bubbles.find((c) => c.q === f.q && c.choice === 'ABCDE'.indexOf(f.choice))!;
    const v = Math.round(255 * (1 - (f.darkness ?? 0.8)));
    return `<circle cx="${b.center.x}" cy="${b.center.y}" r="${f.radiusMm ?? 1.55}" fill="rgb(${v},${v},${v})"/>`;
  });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${L.widthMm}" height="${L.heightMm}" viewBox="0 0 ${L.widthMm} ${L.heightMm}">` +
    `<rect width="100%" height="100%" fill="#fff"/>${renderForm(cfg, title, set)}${marks.join('')}</svg>`;
  const img = new Resvg(svg, { fitTo: { mode: 'width', value: Math.round(L.widthMm * pxPerMm) } }).render();
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.pixels) };
}

export const toGray = (img: Rgba) => ({
  w: img.width,
  h: img.height,
  data: Uint8Array.from({ length: img.width * img.height }, (_, i) => img.data[i * 4]),
});
