// Per-item results of a quiz: how many got it, what they chose, and the discrimination index.
import { toCsv as csv } from './csv';
import type { Mark } from './scoring';

export type ItemStat = {
  item: number;
  key: Mark;
  correct: number; // share of sheets, 0..1
  counts: { A: number; B: number; C: number; D: number; E: number; blank: number };
  discrimination: number | null;
};

export const RETEACH_BELOW = 0.5;
const MIN_SHEETS = 10; // fewer give an index that means nothing
const GROUP = 0.27;

export function analyze(sheets: Mark[][], key: Mark[]): ItemStat[] {
  const total = (answers: Mark[]) => key.filter((want, i) => answers[i] === want).length;
  // Ties are ordered by the answers themselves, so the scan order never changes the result.
  const ranked = [...sheets].sort((a, b) => total(b) - total(a) || a.join().localeCompare(b.join()));
  const size = sheets.length >= MIN_SHEETS ? Math.round(GROUP * sheets.length) : 0;
  const top = ranked.slice(0, size);
  const bottom = ranked.slice(ranked.length - size);

  return key.map((want, i) => {
    const counts = { A: 0, B: 0, C: 0, D: 0, E: 0, blank: 0 };
    for (const answers of sheets) {
      const mark = answers[i];
      counts[mark && mark !== 'ambiguous' ? mark : 'blank']++;
    }
    const right = (group: Mark[][]) => group.filter((a) => a[i] === want).length;
    return {
      item: i + 1,
      key: want,
      correct: sheets.length ? right(sheets) / sheets.length : 0,
      counts,
      discrimination: size ? Math.round(((right(top) - right(bottom)) / size) * 100) / 100 : null,
    };
  });
}

export function verdict(d: number): 'very good' | 'good' | 'marginal' | 'poor' | 'check the key' {
  if (d < 0) return 'check the key';
  if (d >= 0.4) return 'very good';
  if (d >= 0.3) return 'good';
  return d >= 0.2 ? 'marginal' : 'poor';
}

export function toCsv(stats: ItemStat[]): string {
  return csv(
    'Item,Key,Correct %,A,B,C,D,E,Blank,Discrimination,Verdict,Reteach',
    stats.map(({ item, key, correct, counts: c, discrimination: d }) => [
      item, key, Math.round(correct * 100), c.A, c.B, c.C, c.D, c.E, c.blank,
      d === null ? '' : d.toFixed(2), d === null ? '' : verdict(d), correct < RETEACH_BELOW ? 'reteach' : '',
    ]),
  );
}
