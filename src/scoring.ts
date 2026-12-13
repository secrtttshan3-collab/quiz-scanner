export type Mark = 'A' | 'B' | 'C' | 'D' | 'E' | 'blank' | 'ambiguous';
export type AnswerKey = Mark[]; // index = question - 1, values A-E only
export type Grade = { score: number; perItem: ('correct' | 'wrong' | 'flagged')[] };

/** Bonus item numbers typed by the teacher, e.g. "19, 20", or why they cannot be used. */
export function parseBonus(text: string, count: number): number[] | string {
  const nums = text.split(/[\s,;]+/).filter(Boolean).map(Number);
  const bad = nums.find((n) => !Number.isInteger(n) || n < 1 || n > count);
  if (bad !== undefined) return `Bonus item ${bad} is not an item from 1 to ${count}.`;
  const list = [...new Set(nums)].sort((a, b) => a - b);
  return list.length >= count ? 'At least one item must count toward the total.' : list;
}

// Bonus items (1-based) are correct whatever was marked, blank or wrong, and count in the total.
export function score(answers: Mark[], key: AnswerKey, bonus: number[] = []): Grade {
  const perItem = key.map((want, i) => {
    const got = answers[i];
    if (bonus.includes(i + 1)) return 'correct' as const;
    if (!got || got === 'blank' || got === 'ambiguous') return 'flagged' as const;
    return got === want ? ('correct' as const) : ('wrong' as const);
  });
  return { score: perItem.filter((p) => p === 'correct').length, perItem };
}
