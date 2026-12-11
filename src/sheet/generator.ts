import {
  EDGE_MARK_MM, MARK_MM, RING_MM, at, columnHeads, edgeMarks, layout, orientationDot, pageForms, setBubbles,
  type SheetConfig,
} from '../geometry';
import type { SetId } from '../sets';

const n = (v: number) => +v.toFixed(3);

/** One form's contents in mm, origin at its top-left. */
export function renderForm(cfg: SheetConfig, title = '', set?: SetId): string {
  const L = layout(cfg);
  const dot = orientationDot(cfg);
  const rect = (cls: string, cx: number, cy: number, size: number) =>
    `<rect class="${cls}" x="${n(cx - size / 2)}" y="${n(cy - size / 2)}" width="${size}" height="${size}" fill="#000"/>`;
  const text = (x: number, y: number, size: number, body: string, extra = '') =>
    `<text x="${n(x)}" y="${n(y)}" font-family="Arial, Helvetica, sans-serif" font-weight="bold" font-size="${size}" ${extra}>${body}</text>`;
  const circle = (data: string, x: number, y: number, r: number, filled = false) =>
    `<circle ${data} cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${filled ? '#000' : 'none'}" stroke="#000" stroke-width="${RING_MM}"/>`;
  const line = (cls: string, u1: number, u2: number, v: number) => {
    const a = at(cfg, u1, v), b = at(cfg, u2, v);
    return `<line class="${cls}" x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="#000" stroke-width="0.3"/>`;
  };
  const label = (u: number, v: number, body: string) => text(at(cfg, u, v).x, at(cfg, u, v).y, 3.2, body);

  const heading = title.trim();
  const note = at(cfg, 480, 972);
  const out = [
    ...(heading
      ? [
          text(
            at(cfg, 440, 36).x,
            at(cfg, 440, 36).y,
            n(Math.min(4.2, 72 / (heading.length * 0.62))), // long titles shrink so they miss the marks
            heading.replace(/&/g, '&amp;').replace(/</g, '&lt;'),
            'class="title" text-anchor="middle"',
          ),
        ]
      : []),
    ...L.marks.map((m) => rect('mark', m.x, m.y, MARK_MM)),
    ...edgeMarks(cfg).map((m) => rect('edge-mark', m.x, m.y, EDGE_MARK_MM)),
    `<circle class="orientation" cx="${n(dot.center.x)}" cy="${n(dot.center.y)}" r="${dot.r}" fill="#000"/>`,
    label(54, 76, 'Name:'),
    line('name-line', 200, 945, 76),
    label(54, 110, 'Section:'),
    line('section-line', 225, 600, 110),
    label(635, 110, 'Year:'),
    line('year-line', 760, 945, 110),
    ...columnHeads(cfg).flatMap((column) =>
      column.map((p, i) => text(p.x, p.y, 2.8, 'ABCD'[i], 'class="choice" text-anchor="middle"')),
    ),
    `<text x="${n(note.x)}" y="${n(note.y)}" font-family="Arial, Helvetica, sans-serif" font-size="2.3" text-anchor="middle">To change an answer, put an X on the wrong bubble and shade the new one.</text>`,
  ];
  for (const { q, choice, center: c, r } of L.bubbles) {
    if (choice === 0) out.push(text(c.x - 2.9, c.y + 0.9, 2.5, String(q), 'text-anchor="end"'));
    out.push(circle(`data-q="${q}" data-choice="${choice}"`, c.x, c.y, r));
  }
  if (set) {
    const bubbles = setBubbles(cfg);
    out.push(text(at(cfg, 765, 0).x, bubbles[0].center.y + 1.2, 3.4, `SET ${set}`, 'text-anchor="end"'));
    for (const b of bubbles)
      out.push(
        circle(`data-set="${b.set}"`, b.center.x, b.center.y, b.r, b.set === set),
        text(b.center.x - 2.7, b.center.y + 0.9, 2.5, b.set, 'text-anchor="end"'),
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
