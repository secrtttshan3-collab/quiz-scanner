import { describe, expect, test } from 'vitest';
import { renderSheetSvg } from './generator';
import type { SheetConfig } from '../geometry';

const cfg: SheetConfig = { questions: 20, choices: 4, paper: 'short', perPage: 4 };
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('renderSheetSvg', () => {
  const svg = renderSheetSvg(cfg);

  test('renders perPage forms', () => {
    expect(count(svg, /class="name-line"/g)).toBe(4);
    expect(count(svg, /class="section-line"/g)).toBe(4);
  });

  test('prints the exam title on every form, escaped', () => {
    expect(count(renderSheetSvg(cfg, 'Quiz <1> & 2'), />Quiz &lt;1> &amp; 2</g)).toBe(4);
    expect(svg).not.toContain('class="title"');
  });

  test('renders every bubble on every form', () => {
    expect(count(svg, /<circle data-q/g)).toBe(20 * 4 * 4);
    expect(count(svg, /<circle data-q="20" data-choice="3"/g)).toBe(4);
  });

  test('renders four marks per form', () => {
    expect(count(svg, /class="mark"/g)).toBe(16);
    expect(count(svg, /class="orientation"/g)).toBe(4);
  });

  test('heads each used column with A-D, and says how to change an answer', () => {
    // 20 items use two columns, on four forms
    for (const letter of 'ABCD') expect(count(svg, new RegExp(`class="choice"[^>]*>${letter}<`, 'g'))).toBe(2 * 4);
    expect(count(svg, />To change an answer, put an X on the wrong bubble and shade the new one\.</g)).toBe(4);
    expect(count(svg, />Section:</g)).toBe(4);
    expect(count(svg, />Year:</g)).toBe(4);
  });

  test('marks the set only when asked', () => {
    expect(count(renderSheetSvg(cfg, '', 'B'), />SET B</g)).toBe(4);
    expect(count(renderSheetSvg(cfg, '', 'B'), /data-set="B"[^>]*fill="#000"/g)).toBe(4);
    expect(svg).not.toContain('data-set');
  });

  test('is sized in real millimetres so it prints at scale', () => {
    expect(svg).toContain('width="216mm" height="279mm" viewBox="0 0 216 279"');
  });
});
