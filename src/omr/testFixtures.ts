// Test-only: rasterize a generated form with chosen bubbles shaded.
import { Resvg } from '@resvg/resvg-js';
import { layout, type SheetConfig } from '../geometry';
import type { SetId } from '../sets';
import { renderForm } from '../sheet/generator';

/** darkness: 0 = paper, 1 = solid black. radiusMm defaults to a nearly full bubble. */
export type Fill = { q: number; choice: string; darkness?: number; radiusMm?: number; crossed?: boolean };
export type Rgba = { width: number; height: number; data: Uint8ClampedArray };

export function renderFilledForm(cfg: SheetConfig, fills: Fill[], pxPerMm = 8, title = '', set?: SetId): Rgba {
  const L = layout(cfg);
  const marks = fills.map((f) => {
    const b = L.bubbles.find((c) => c.q === f.q && c.choice === 'ABCD'.indexOf(f.choice))!;
    const v = Math.round(255 * (1 - (f.darkness ?? 0.8)));
    const { x, y } = b.center;
    const cross = f.crossed
      ? `<path d="M${x - 2.5} ${y - 2.6}L${x + 2.4} ${y + 2.7}M${x + 2.6} ${y - 2.5}L${x - 2.3} ${y + 2.5}" stroke="#111" stroke-width="0.4"/>`
      : '';
    return `<circle cx="${x}" cy="${y}" r="${f.radiusMm ?? 1.6}" fill="rgb(${v},${v},${v})"/>${cross}`;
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
