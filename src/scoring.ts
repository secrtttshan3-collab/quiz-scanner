export type Mark = 'A' | 'B' | 'C' | 'D' | 'E' | 'blank' | 'ambiguous';
export type AnswerKey = Mark[]; // index = question - 1, values A-E only
export type Grade = { score: number; perItem: ('correct' | 'wrong' | 'flagged')[] };

export function score(answers: Mark[], key: AnswerKey): Grade {
  const perItem = key.map((want, i) => {
    const got = answers[i];
    if (!got || got === 'blank' || got === 'ambiguous') return 'flagged' as const;
    return got === want ? ('correct' as const) : ('wrong' as const);
  });
  return { score: perItem.filter((p) => p === 'correct').length, perItem };
}
