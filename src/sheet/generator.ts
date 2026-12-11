import { BUBBLE_R_MM, MARK_MM, layout, orientationBlock, pageForms, place, setBubbles, type SheetConfig } from '../geometry';
import type { SetId } from '../sets';

const n = (v: number) => +v.toFixed(3);

/** One form's contents in mm, origin at its top-left. */
export function renderForm(cfg: SheetConfig, title = '', set?: SetId): string {
  const L = layout(cfg);
  const o = orientationBlock(cfg);
  const rect = (cls: string, cx: number, cy: number, w: number, h: number) =>
    `<rect class="${cls}" x="${n(cx - w / 2)}" y="${n(cy - h / 2)}" width="${w}" height="${h}" fill="#000"/>`;
  const text = (x: number, y: number, size: number, body: string, extra = '') =>
    `<text x="${n(x)}" y="${n(y)}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" ${extra}>${body}</text>`;

  const name = L.nameLine;
  const section = place(cfg, 39, 23); // below the name line, clear of the review screen's name crop
  const heading = title.trim();
  const info = place(cfg, 61, heading ? 13 : 10); // top edge, between the orientation bar and the right mark
  const out = [
    ...(heading
      ? [
          text(
            info.x,
            place(cfg, 61, 9).y,
            n(Math.min(3.6, 66 / (heading.length * 0.72))), // long titles shrink so they miss the marks
            heading.replace(/&/g, '&amp;').replace(/</g, '&lt;'),
            'class="title" font-weight="bold" text-anchor="middle"',
          ),
        ]
      : []),
    ...L.marks.map((m) => rect('mark', m.x, m.y, MARK_MM, MARK_MM)),
    rect('orientation', o.center.x, o.center.y, o.w, o.h),
    text(name.from.x - 11, name.from.y, 3.2, 'Name:'),
    `<line class="name-line" x1="${n(name.from.x)}" y1="${n(name.from.y)}" x2="${n(name.to.x)}" y2="${n(name.to.y)}" stroke="#000" stroke-width="0.25"/>`,
    text(name.from.x - 11, section.y, 3.2, 'Year &amp; Section:'),
    `<line class="section-line" x1="${n(section.x)}" y1="${n(section.y)}" x2="${n(name.to.x)}" y2="${n(section.y)}" stroke="#000" stroke-width="0.25"/>`,
    text(info.x, info.y, 2.4, `${cfg.questions} items · shade one circle per item`, 'text-anchor="middle"'),
  ];
  for (const { q, choice, center: c } of L.bubbles) {
    if (choice === 0) out.push(text(c.x - 3.4, c.y + 0.9, 2.5, String(q), 'text-anchor="end"'));
    out.push(
      `<circle data-q="${q}" data-choice="${choice}" cx="${n(c.x)}" cy="${n(c.y)}" r="${BUBBLE_R_MM}" fill="none" stroke="#333" stroke-width="0.25"/>`,
      // light grey so the printed letter barely counts as ink
      text(c.x, c.y + 0.75, 2.1, 'ABCDE'[choice], 'class="choice" fill="#999" text-anchor="middle"'),
    );
  }
  if (set) {
    out.push(text(55, place(cfg, 55, 131).y + 1.8, 5, `SET ${set}`, 'font-weight="bold" text-anchor="end"'));
    for (const b of setBubbles(cfg))
      out.push(
        `<circle data-set="${b.set}" cx="${n(b.center.x)}" cy="${n(b.center.y)}" r="${b.r}" fill="${b.set === set ? '#000' : 'none'}" stroke="#333" stroke-width="0.25"/>`,
        text(b.center.x + 3.2, b.center.y + 0.9, 2.5, b.set),
      );
  }
  return out.join('');
}

/** A printable page: four forms with dashed cut lines. */
export function renderSheetSvg(cfg: SheetConfig, title = '', set?: SetId): string {
  const { pageWmm: w, pageHmm: h, origins } = pageForms(cfg);
  const cut = 'stroke="#999" stroke-width="0.2" stroke-dasharray="2 2"';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}">` +
    `<rect width="${w}" height="${h}" fill="#fff"/>` +
    `<line x1="${w / 2}" y1="0" x2="${w / 2}" y2="${h}" ${cut}/><line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" ${cut}/>` +
    origins.map((o) => `<g transform="translate(${o.x} ${o.y})">${renderForm(cfg, title, set)}</g>`).join('') +
    `</svg>`
  );
}
