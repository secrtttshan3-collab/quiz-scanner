import type { Pt, SheetConfig } from '../geometry';
import { score, type AnswerKey, type Grade, type Mark } from '../scoring';
import { toA, type SetId } from '../sets';
import { detectAndNormalize, type ImageDataLike } from './detect';
import { readForm, readSet, type Gray } from './read';

export type { ImageDataLike };
// set: only for a two-set quiz; null = could not be read, answers are still in printed order
export type GradeResult = { answers: Mark[]; grade: Grade; image: Gray; centers: Pt[]; set?: SetId | null } | { error: 'not_detected' };

/** Requires loadOpenCv() to have resolved. */
export function gradeImage(src: ImageDataLike, cfg: SheetConfig, key: AnswerKey, orderB?: number[], scan = false, bonus?: number[]): GradeResult {
  if (key.length !== cfg.questions) throw new Error(`The key has ${key.length} answers but the sheet has ${cfg.questions}`);
  const image = detectAndNormalize(src, cfg, scan);
  if (!image) return { error: 'not_detected' };
  const { answers: printed, centers } = readForm(image, cfg);
  if (!orderB) return { answers: printed, grade: score(printed, key, bonus), image, centers };
  const set = readSet(image, cfg);
  const answers = [...printed]; // put back into Set A order
  printed.forEach((mark, i) => (answers[toA(i, set, orderB)] = mark));
  return { answers, grade: score(answers, key, bonus), image, centers, set };
}
