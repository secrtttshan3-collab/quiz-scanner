// A scanner app's PDF is one JPEG per page: take those out as they are.
// shortcut: only JPEG page images (CamScanner and most scanners); use pdf.js if other PDFs must work.
const MIN_SIDE = 600; // smaller images are logos and watermarks

export function jpegsInPdf(pdf: Uint8Array): Uint8Array[] {
  const text = new TextDecoder('latin1').decode(pdf);
  const objects = /<<((?:(?!endobj)[\s\S])*?)>>\s*stream\r?\n/g;
  const out: Uint8Array[] = [];
  for (let m; (m = objects.exec(text)); ) {
    const [dict, start] = [m[1], m.index + m[0].length];
    let end = text.indexOf('endstream', start);
    if (end < 0) break;
    objects.lastIndex = end;
    const side = (name: string) => Number(dict.match(new RegExp(`/${name}\\s+(\\d+)`))?.[1]);
    if (!/\/Subtype\s*\/Image/.test(dict) || !/\/Filter\s*\[?\s*\/DCTDecode\s*\]?/.test(dict)) continue;
    if (side('Width') < MIN_SIDE || side('Height') < MIN_SIDE) continue;
    while (end > start && (text[end - 1] === '\n' || text[end - 1] === '\r')) end--;
    out.push(pdf.subarray(start, end));
  }
  return out;
}
