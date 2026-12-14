// One CSV writer for the whole app. A field is quoted only when it holds a comma, quote or newline,
// with inner quotes doubled; the header is a ready-made line passed through unchanged.
const field = (v: string | number): string => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export const toCsv = (header: string, rows: (string | number)[][]): string =>
  [header, ...rows.map((r) => r.map(field).join(','))].join('\n');
