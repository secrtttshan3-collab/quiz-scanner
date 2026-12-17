import { jpegsInPdf } from '../../pdfScans';

export const MAX_PAGES = 100; // per scanned PDF
// A scanner app crops its pages right up to the corner squares; a white border keeps them from being taken as cut off.
const PDF_BORDER = 0.03;

export type Page = { label: string; image: Blob; source: string; border?: number };

/** The files chosen, with each scanned PDF split into its pages (capped at MAX_PAGES per PDF). */
export async function pagesOf(files: File[], report: (text: string) => void): Promise<Page[]> {
  const out: Page[] = [];
  for (const file of files) {
    if (!/\.pdf$/i.test(file.name)) {
      out.push({ label: file.name, image: file, source: file.name });
      continue;
    }
    const scans = jpegsInPdf(new Uint8Array(await file.arrayBuffer()));
    if (!scans.length) report(`${file.name}: no scanned pages found. Export the scans as JPG instead.`);
    if (scans.length > MAX_PAGES) report(`${file.name}: only the first ${MAX_PAGES} pages were read.`);
    out.push(
      ...scans.slice(0, MAX_PAGES).map((jpg, i) => ({
        label: `${file.name} page ${i + 1}`,
        image: new Blob([jpg as BlobPart], { type: 'image/jpeg' }),
        source: file.name,
        border: PDF_BORDER,
      })),
    );
  }
  return out;
}
