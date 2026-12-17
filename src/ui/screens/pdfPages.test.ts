import { describe, expect, test } from 'vitest';
import { MAX_PAGES, pagesOf } from './pdfPages';

const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

// A scanner PDF: n DCTDecode page images big enough to pass jpegsInPdf's MIN_SIDE filter.
const scanPdf = (n: number) =>
  enc(
    '%PDF-1.4\n' +
      Array.from(
        { length: n },
        (_, i) =>
          `1 0 obj\n<< /Type /XObject /Subtype /Image /Width 1800 /Height 3000 /Filter /DCTDecode /Length 6 >>\nstream\n\xff\xd8pg${i % 10}\xff\xd9\nendstream\nendobj\n`,
      ).join(''),
  );

const file = (name: string, bytes: Uint8Array): File =>
  ({ name, arrayBuffer: async () => bytes.buffer }) as unknown as File;

describe('pagesOf', () => {
  test('reads every page across multiple PDFs, labelled per file and page', async () => {
    const msgs: string[] = [];
    const pages = await pagesOf([file('a.pdf', scanPdf(2)), file('b.pdf', scanPdf(3))], (t) => msgs.push(t));
    expect(pages.map((p) => p.label)).toEqual([
      'a.pdf page 1',
      'a.pdf page 2',
      'b.pdf page 1',
      'b.pdf page 2',
      'b.pdf page 3',
    ]);
    expect(msgs).toEqual([]);
    expect(pages.map((p) => p.source)).toEqual(['a.pdf', 'a.pdf', 'b.pdf', 'b.pdf', 'b.pdf']);
  });

  test('caps a PDF at MAX_PAGES and reports the overflow', async () => {
    const msgs: string[] = [];
    const pages = await pagesOf([file('big.pdf', scanPdf(MAX_PAGES + 5))], (t) => msgs.push(t));
    expect(pages).toHaveLength(MAX_PAGES);
    expect(pages.at(-1)?.label).toBe(`big.pdf page ${MAX_PAGES}`);
    expect(msgs).toContain(`big.pdf: only the first ${MAX_PAGES} pages were read.`);
  });

  test('passes a non-PDF image file through unchanged', async () => {
    const photo = file('photo.jpg', enc('x'));
    const pages = await pagesOf([photo], () => {});
    expect(pages).toEqual([{ label: 'photo.jpg', image: photo, source: 'photo.jpg' }]);
  });
});
