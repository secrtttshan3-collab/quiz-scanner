import { describe, expect, test } from 'vitest';
import { jpegsInPdf } from './pdfScans';

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const image = (w: number, h: number, filter: string, data: string) =>
  `1 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /Filter ${filter} /Length ${data.length} >>\nstream\n${data}\nendstream\nendobj\n`;

describe('jpegsInPdf', () => {
  test('returns the page scans and skips logos and other kinds of image', () => {
    const pdf =
      '%PDF-1.4\n' +
      image(234, 234, '/DCTDecode', 'LOGO') +
      image(1800, 3000, '/DCTDecode', '\xff\xd8page1\xff\xd9') +
      image(1800, 3000, '/FlateDecode', 'zzz') +
      image(1700, 2900, '[/DCTDecode]', '\xff\xd8page2\xff\xd9');
    expect(jpegsInPdf(bytes(pdf)).map((p) => String.fromCharCode(...p))).toEqual(['\xff\xd8page1\xff\xd9', '\xff\xd8page2\xff\xd9']);
  });

  test('finds nothing in a PDF without scans', () => {
    expect(jpegsInPdf(bytes('%PDF-1.4\n1 0 obj << /Type /Page >> endobj'))).toEqual([]);
  });
});
