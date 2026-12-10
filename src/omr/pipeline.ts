import type { SheetConfig } from '../geometry';
import { score, type AnswerKey, type Grade, type Mark } from '../scoring';
import { detectAndNormalize, type ImageDataLike } from './detect';
import { readForm, type Gray } from './read';

export type { ImageDataLike };
export type GradeResult = { answers: Mark[]; grade: Grade; image: Gray } | { error: 'not_detected' };

/** Requires loadOpenCv() to have resolved. */
export function gradeImage(src: ImageDataLike, cfg: SheetConfig, key: AnswerKey): GradeResult {
  if (key.length !== cfg.questions) throw new Error(`The key has ${key.length} answers but the sheet has ${cfg.questions}`);
  const image = detectAndNormalize(src, cfg);
  if (!image) return { error: 'not_detected' };
  const { answers } = readForm(image, cfg);
  return { answers, grade: score(answers, key), image };
}
