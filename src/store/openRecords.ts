// The current class record and term, so the next visit starts where this one ended. File links live in files.ts.
import type { Term } from '../excel/classRecord';
import { get, put } from './db';

export type Remembered = { current: string; term: Term };

export const remember = async (r: Remembered) => void (await put('opened', 'open', r));
export const recall = () => get<Remembered>('opened', 'open');
